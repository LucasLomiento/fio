"""Estado do Fio em disco: conversas acompanhadas (com as mensagens e o que o
Claude extraiu), marcações, conversas recentes, reuniões e a atividade.
Um arquivo JSON, com lock, gravação atômica.
"""
from __future__ import annotations

import json
import os
import threading
import time
from typing import Any

from . import sistema

DATA_DIR = sistema.pasta_dados()
STATE_FILE = os.path.join(DATA_DIR, "state.json")
ESTILO_FILE = os.path.join(DATA_DIR, "estilo.json")  # o seu jeito de escrever (aprendido das suas mensagens)

MAX_MSGS = 150     # mensagens guardadas por conversa
MAX_CHAT = 40      # perguntas e respostas do Claude por conversa
MAX_EVENTOS = 60

_VAZIO = {
    # chave = "C123" (canal/DM inteiro) ou "C123:1765.0001" (uma thread)
    # chave -> {channel, thread_ts, name, titulo, last_ts, analise, atualizado, novas,
    #           mensagens[], chat[], rascunho, lido_ts, adicionado}
    "seguidas": {},
    "mencoes": [],    # [{ts,userName,avatar,text,channel,channelName,thread_ts,permalink,visto}]
    "recentes": [],   # [{id,label,tipo,avatar,latest,unread,mentions}]
    "reunioes": [],   # [{titulo,inicio,inicio_iso,url}]
    "feitos": {},     # chave -> timestamp (tarefas/pendências dispensadas)
    "eventos": [],    # [{t, texto, chave}]  (a "Atividade" da barra de baixo)
    "me": {},         # {userId, userName, teamName, avatar}
    # descoberto sem o Claude (fio/pendencias.py): {voce[], outros[], promessas[], minhas_hoje, atualizado}
    "pendencias": {},
    "pend_cache": {},  # o que a varredura já leu (não vai para a janela)
    "adiados": {},     # chave -> {ate, titulo, n}  ("me lembra às 14h")
    "avisados": {},    # chave -> quando avisei (lembrete de promessa, volta de adiado)
    "dia": {},         # {data, respondidas:[{titulo,t}]}  (para "Fechar o dia")
    "rascunhos": {},   # chave de pendência -> {texto, do_claude}  (responder sem acompanhar)
    "secoes": [],      # as seções da barra lateral do seu Slack [{id,nome,tipo,emoji,ids[]}]
    "favoritos": [],   # conversas fixadas no Fio (ids)
    "prontas": [],     # respostas prontas [{id, titulo, texto}]
    "cobrar": {},      # "me lembre se ninguém responder": canal:ts -> {channel, ts, thread_ts, ate, texto, onde, avisado}
    "agendadas": {},   # mensagens agendadas no Slack {itens:[{id, channel, post_at, text, thread_ts}], t}
    "equipe": [],      # modo líder: [{id, nome, avatar}]
    "equipe_dados": {},  # id -> {info, promessas, esperam, espera, ultima, msgs_hoje, resumo, atualizado}
    "equipe_cache": {},  # id -> o que a varredura da pessoa já leu (não vai para a janela)
    "config": {},      # preferências (ver CONFIG_PADRAO)
    "claude_pausa": None,  # {ate, t}: o Claude chegou no limite do plano; leitura automática parada até "ate"
    "slack_ok": False,
    "ultimo_ciclo": 0,
}


CONFIG_PADRAO = {
    "boas_vindas": False,    # já passou pelas boas-vindas
    "avisos": True,          # notificações na área de trabalho
    "avisar_tarefa": True,   # tarefa nova que alguém te passou numa conversa acompanhada
    "avisar_promessa": True, # 30 min antes do prazo de uma tarefa ou promessa
    "avisar_adiado": True,   # item adiado voltou
    "avisar_cobrar": True,   # você pediu "me lembre se ninguém responder" e ninguém respondeu
    "claude_auto": True,     # o Haiku lê sozinho as novidades das conversas acompanhadas
    "estilo_auto": False,    # aprender o seu jeito sozinho: desligado (o Claude só por clique, em "Aprender agora")
    "texto": "normal",       # normal | grande
    "expediente": [9, 18],   # para as janelas livres da linha do dia
    "modo_lider": False,     # acompanhar as entregas das pessoas da sua equipe
    "atualizacoes_pasta": None,  # onde procurar Fio-<versão>-setup.exe (None = a pasta que gerou o instalado)
}


def _novo(v):
    return type(v)() if isinstance(v, (dict, list)) else v


class Store:
    def __init__(self):
        self._lock = threading.RLock()
        self.data = {k: _novo(v) for k, v in _VAZIO.items()}
        self._load()

    def _load(self):
        try:
            with open(STATE_FILE, encoding="utf-8") as f:
                d = json.load(f)
            # quem já usava o Fio antes das boas-vindas (arquivo sem "config") não precisa passar por elas
            antigo = "config" not in d and bool(d.get("me", {}).get("userId"))
            for k, v in _VAZIO.items():
                d.setdefault(k, _novo(v))
            if antigo:
                d["config"]["boas_vindas"] = True
            for c in d["seguidas"].values():
                c.setdefault("mensagens", [])
                c.setdefault("chat", [])
                c.setdefault("rascunho", None)
                c.setdefault("lido_ts", 0)
                c.setdefault("pendentes", [])
            self.data = d
        except (OSError, ValueError):
            pass

    def save(self):
        with self._lock:
            os.makedirs(DATA_DIR, exist_ok=True)
            tmp = STATE_FILE + ".tmp"
            # monta o texto inteiro de uma vez (o json.dump em pedaços quebra se outra thread mexe no meio)
            for tentativa in range(3):
                try:
                    texto = json.dumps(self.data, ensure_ascii=False)
                    break
                except RuntimeError:
                    if tentativa == 2:
                        return
                    time.sleep(0.05)
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(texto)
            os.replace(tmp, STATE_FILE)

    # ---- acompanhar ----
    @staticmethod
    def chave(channel: str, thread_ts: str | None = None) -> str:
        return f"{channel}:{thread_ts}" if thread_ts else channel

    def seguindo(self, channel: str, thread_ts: str | None = None) -> bool:
        s = self.data["seguidas"]
        return channel in s or (bool(thread_ts) and self.chave(channel, thread_ts) in s)

    def seguir(self, channel: str, name: str, thread_ts: str | None = None,
               titulo: str | None = None) -> str | None:
        """Começa a acompanhar; devolve a chave, ou None se já acompanhava."""
        with self._lock:
            k = self.chave(channel, thread_ts)
            if k in self.data["seguidas"]:
                return None
            self.data["seguidas"][k] = {
                "channel": channel, "thread_ts": thread_ts, "name": name, "titulo": titulo,
                "last_ts": 0, "analise": None, "atualizado": 0, "novas": 0,
                "mensagens": [], "chat": [], "rascunho": None, "lido_ts": 0,
                "adicionado": time.time(), "pendentes": [], "caderno": None, "lido_claude_em": 0,
            }
            self.evento(f"Acompanhando {name}" + (" (thread)" if thread_ts else ""), k)
            self.save()
            return k

    def parar(self, k: str):
        with self._lock:
            c = self.data["seguidas"].pop(k, None)
            if c:
                self.evento(f"Parou de acompanhar {c.get('name', k)}")
            self.save()

    def juntar_mensagens(self, k: str, msgs: list[dict]) -> list[dict]:
        """Acrescenta as mensagens novas (sem repetir); devolve só as que eram novas."""
        with self._lock:
            c = self.data["seguidas"].get(k)
            if not c:
                return []
            tem = {m["ts"] for m in c["mensagens"]}
            novas = [m for m in msgs if m["ts"] not in tem]
            if novas:
                c["mensagens"] = sorted(c["mensagens"] + novas, key=lambda m: float(m["ts"]))[-MAX_MSGS:]
            return novas

    def coletou(self, k: str, last_ts: float, novas: list[dict]):
        """Mensagens novas que o Claude ainda não leu (o ritmo decide quando ele lê)."""
        with self._lock:
            c = self.data["seguidas"].get(k)
            if not c:
                return
            c["last_ts"] = max(float(c.get("last_ts") or 0), float(last_ts))
            if novas:
                tem = set(c.get("pendentes") or [])
                guardadas = {m["ts"] for m in c.get("mensagens") or []}
                c["pendentes"] = [t for t in list(c.get("pendentes") or []) + [m["ts"] for m in novas if m["ts"] not in tem]
                                  if t in guardadas]
                c["novas"] = len(c["pendentes"])

    def atualizar_conversa(self, k: str, last_ts: float, analise: dict | None, novas: int):
        with self._lock:
            c = self.data["seguidas"].get(k)
            if not c:
                return
            c["last_ts"] = max(float(c.get("last_ts") or 0), float(last_ts))
            if analise is not None:
                velha = (c.get("analise") or {}).get("sugestao_resposta")
                c["analise"] = analise
                if analise.get("sugestao_resposta") != velha:
                    c["rascunho"] = None  # sugestão nova substitui o rascunho antigo
            c["atualizado"] = time.time()
            c["novas"] = novas
            self.save()

    def marcar_lido(self, k: str):
        with self._lock:
            c = self.data["seguidas"].get(k)
            if c and c["mensagens"]:
                c["lido_ts"] = float(c["mensagens"][-1]["ts"])
                self.save()

    def set_rascunho(self, k: str, texto: str | None, do_claude: bool = False):
        with self._lock:
            c = self.data["seguidas"].get(k)
            if c is not None:
                c["rascunho"] = texto
                c["rascunho_claude"] = bool(do_claude and texto)
                self.save()

    def chat_add(self, k: str, papel: str, texto: str, **extra):
        with self._lock:
            c = self.data["seguidas"].get(k)
            if c is None:
                return
            c["chat"] = (c["chat"] + [{"papel": papel, "texto": texto, "t": time.time(), **extra}])[-MAX_CHAT:]
            self.save()

    # ---- resto ----
    def set_mencoes(self, mencoes: list[dict]):
        with self._lock:
            vistos = {m["ts"] for m in self.data["mencoes"] if m.get("visto")}
            for m in mencoes:
                m["visto"] = m["ts"] in vistos
            self.data["mencoes"] = mencoes
            self.save()

    def marcar_visto(self, ts: str):
        with self._lock:
            for m in self.data["mencoes"]:
                if m["ts"] == ts:
                    m["visto"] = True
            self.save()

    def set_recentes(self, conversas: list[dict]):
        with self._lock:
            self.data["recentes"] = conversas
            self.save()

    def set_reunioes(self, reunioes: list[dict]):
        with self._lock:
            self.data["reunioes"] = reunioes
            self.save()

    def set_me(self, me: dict):
        with self._lock:
            self.data["me"] = me

    def set_slack_ok(self, ok: bool):
        with self._lock:
            self.data["slack_ok"] = ok

    def dispensar(self, chave: str, desfazer: bool = False, titulo: str | None = None):
        with self._lock:
            d = self._dia()
            d.setdefault("resolvidas", [])
            if desfazer:
                self.data["feitos"].pop(chave, None)
                d["resolvidas"] = [x for x in d["resolvidas"] if x.get("key") != chave]
            else:
                self.data["feitos"][chave] = time.time()
                if titulo:
                    d["resolvidas"] = (d["resolvidas"] + [{"key": chave, "titulo": titulo, "t": time.time()}])[-80:]
            self.save()

    def evento(self, texto: str, chave: str | None = None):
        with self._lock:
            self.data["eventos"] = (self.data["eventos"] + [{"t": time.time(), "texto": texto, "chave": chave}])[-MAX_EVENTOS:]

    # ---- pendências (sem o Claude) ----
    def set_pendencias(self, p: dict, respondidas: list[str] | None = None):
        with self._lock:
            self.data["pendencias"] = p
            if respondidas:
                d = self._dia()
                d["respondidas"] = (d["respondidas"] + [{"titulo": t, "t": time.time()} for t in respondidas])[-80:]
            self.save()

    def _dia(self) -> dict:
        hoje = time.strftime("%Y-%m-%d")
        d = self.data.get("dia") or {}
        if d.get("data") != hoje:
            d = {"data": hoje, "respondidas": [], "resolvidas": []}
            self.data["dia"] = d
        return d

    def tirar_pendencia(self, key: str, titulo: str | None = None):
        """Você respondeu pelo Fio: some da lista na hora (a próxima varredura confirma)."""
        with self._lock:
            p = self.data.get("pendencias") or {}
            antes = len(p.get("voce") or [])
            p["voce"] = [x for x in p.get("voce") or [] if x.get("key") != key]
            if titulo and len(p["voce"]) < antes:
                d = self._dia()
                d["respondidas"].append({"titulo": titulo, "t": time.time()})
            self.save()

    def adiar(self, key: str, ate: float | None, titulo: str = "", n: int = 0):
        with self._lock:
            if ate is None:
                self.data["adiados"].pop(key, None)
            else:
                self.data["adiados"][key] = {"ate": ate, "titulo": titulo, "n": n}
                self.data["avisados"].pop("adiado:" + key, None)
            self.save()

    def set_rascunho_item(self, key: str, texto: str | None, do_claude: bool = False):
        with self._lock:
            if texto:
                self.data["rascunhos"][key] = {"texto": texto, "do_claude": do_claude}
            else:
                self.data["rascunhos"].pop(key, None)
            self.save()

    # ---- estilo ----
    def get_estilo(self) -> dict | None:
        try:
            with open(ESTILO_FILE, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    def set_estilo(self, estilo: dict | None):
        with self._lock:
            if estilo is None:
                try:
                    os.remove(ESTILO_FILE)
                except OSError:
                    pass
                return
            os.makedirs(DATA_DIR, exist_ok=True)
            tmp = ESTILO_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(estilo, f, ensure_ascii=False, indent=1)
            os.replace(tmp, ESTILO_FILE)

    # ---- preferências, seções do Slack, favoritos ----
    def config(self) -> dict:
        with self._lock:
            return {**CONFIG_PADRAO, **(self.data.get("config") or {})}

    def set_config(self, mudancas: dict):
        with self._lock:
            c = self.data.setdefault("config", {})
            for k, v in (mudancas or {}).items():
                if k in CONFIG_PADRAO:
                    c[k] = v
            self.save()

    def set_secoes(self, secoes: list[dict]):
        with self._lock:
            self.data["secoes"] = secoes
            self.save()

    def favoritar(self, cid: str, sim: bool):
        with self._lock:
            f = [x for x in self.data.setdefault("favoritos", []) if x != cid]
            if sim:
                f.append(cid)
            self.data["favoritos"] = f
            self.save()

    # ---- respostas prontas ----
    def pronta_salvar(self, item: dict):
        with self._lock:
            ps = [p for p in self.data.setdefault("prontas", []) if p.get("id") != item.get("id")]
            ps.append(item)
            self.data["prontas"] = ps[-50:]
            self.save()

    def pronta_apagar(self, pid: str):
        with self._lock:
            self.data["prontas"] = [p for p in self.data.get("prontas") or [] if p.get("id") != pid]
            self.save()

    # ---- modo líder ----
    def equipe(self) -> list[dict]:
        with self._lock:
            return list(self.data.get("equipe") or [])

    def equipe_add(self, uid: str, nome: str, avatar: str | None = None) -> bool:
        with self._lock:
            eq = self.data.setdefault("equipe", [])
            if not uid or any(p["id"] == uid for p in eq):
                return False
            eq.append({"id": uid, "nome": nome or uid, "avatar": avatar})
            self.evento(f"{nome or uid} entrou na sua equipe no Fio")
            self.save()
            return True

    def equipe_remover(self, uid: str):
        with self._lock:
            self.data["equipe"] = [p for p in self.data.get("equipe") or [] if p["id"] != uid]
            self.data.setdefault("equipe_dados", {}).pop(uid, None)
            self.data.setdefault("equipe_cache", {}).pop(uid, None)
            self.save()

    def set_equipe_dados(self, uid: str, dados: dict):
        with self._lock:
            if not any(p["id"] == uid for p in self.data.get("equipe") or []):
                return
            velho = self.data.setdefault("equipe_dados", {}).get(uid) or {}
            if "resumo" not in dados and velho.get("resumo"):
                dados["resumo"] = velho["resumo"]
            self.data["equipe_dados"][uid] = dados
            # nome e foto atualizados na lista
            info = dados.get("info") or {}
            for p in self.data["equipe"]:
                if p["id"] == uid:
                    p["nome"] = info.get("nome") or p["nome"]
                    p["avatar"] = info.get("avatar") or p.get("avatar")

    def snapshot(self) -> dict:
        with self._lock:
            self._dia()
            d = {k: v for k, v in self.data.items() if k not in ("pend_cache", "equipe_cache")}
            d["config"] = {**CONFIG_PADRAO, **(self.data.get("config") or {})}
            return json.loads(json.dumps(d))

    def get(self, k: str) -> dict[str, Any] | None:
        with self._lock:
            c = self.data["seguidas"].get(k)
            return json.loads(json.dumps(c)) if c else None
