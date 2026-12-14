"""Estado do Fio em disco: conversas acompanhadas (com as mensagens e o que o
Claude extraiu), marcações, conversas recentes, reuniões e a atividade.
Um arquivo JSON, com lock, gravação atômica.
"""
from __future__ import annotations

import json
import math
import os
import threading
import time
from typing import Any

from . import pendencias, pessoais, sistema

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
    "agenda": {},     # estado da leitura e último horário confirmado
    "feitos": {},     # chave -> timestamp (tarefas/pendências dispensadas)
    "pessoais": {},   # chave -> tarefa criada no Fio, independente da conversa acompanhada
    "eventos": [],    # [{t, texto, chave}]  (a "Atividade" da barra de baixo)
    "me": {},         # {userId, userName, teamName, avatar}
    # descoberto sem o Claude (fio/pendencias.py): {voce[], outros[], promessas[], minhas_hoje, atualizado}
    "pendencias": {},
    "pend_cache": {},  # o que a varredura já leu (não vai para a janela)
    "adiados": {},     # chave -> {ate, titulo, n, ts}  (ts da mensagem adiada)
    "avisados": {},    # chave -> quando avisei (lembrete de promessa, volta de adiado)
    "dia": {},         # {data, respondidas:[{titulo,t}]}  (para "Fechar o dia")
    "rascunhos": {},   # conversa, thread ou pendência -> texto, autor, revisão e hora de edição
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
    "segundo_plano": True,   # ao fechar, manter o Fio na bandeja se ela estiver disponível
    "avisos": True,          # notificações na área de trabalho
    "avisar_tarefa": True,   # tarefa nova que alguém te passou numa conversa acompanhada
    "avisar_promessa": True, # 30 min antes do prazo de uma tarefa ou promessa
    "avisar_adiado": True,   # item adiado voltou
    "avisar_cobrar": True,   # você pediu "me lembre se ninguém responder" e ninguém respondeu
    "claude_auto": True,     # o Haiku lê sozinho as novidades das conversas acompanhadas
    "estilo_auto": False,    # aprender o seu jeito sozinho: desligado (o Claude só por clique, em "Aprender agora")
    "texto": "normal",       # normal | grande
    "aparencia": "claro",    # claro | grafite | zed
    "expediente": None,      # dia local inteiro, ou [hora inicial, hora final] por escolha da pessoa
    "fuso_extra": "",        # segundo relógio opcional, com o nome do fuso IANA
    "modo_lider": False,     # acompanhar as entregas das pessoas da sua equipe
    "atualizacoes_pasta": None,  # onde procurar Fio-<versão>-setup.exe (None = a pasta que gerou o instalado)
}


def _novo(v):
    return type(v)() if isinstance(v, (dict, list)) else v


def _pedido_mais_novo(pedido: dict, ts, n: int) -> bool:
    atual = pedido.get("ultima_ts") or pedido.get("ts")
    if atual and ts:
        return float(atual) > float(ts)
    return (pedido.get("n") or 0) > n


def _unificar_grupos(d):
    """Corrige a fila salva antes de exibi-la e de contar as respostas do dia."""
    p = d.get("pendencias") or {}
    if not p.get("voce"):
        return
    marcadas = pendencias.mencoes_por_mensagem(p["voce"])
    fila = []
    for x in p["voce"]:
        ts = x.get("ultima_ts")
        alvo = marcadas.get((x.get("channel"), ts)) if x.get("tipo") == "grupo" else None
        if not alvo:
            fila.append(x)
            continue
        antiga, nova = x.get("key"), alvo.get("key")
        if not antiga or not nova:
            continue
        # Uma marcação posterior na mesma thread reabre o pedido.
        adiado = d["adiados"].pop(antiga, None)
        if ts == alvo.get("ultima_ts"):
            ok = f"ok:{antiga}:{ts}"
            if ok in d["feitos"]:
                d["feitos"].setdefault(f"ok:{nova}:{ts}", d["feitos"][ok])
            if adiado:
                d["adiados"].setdefault(nova, {**adiado, "n": alvo.get("n", 1)})
            if antiga in d["rascunhos"]:
                d["rascunhos"].setdefault(nova, d["rascunhos"][antiga])
    p["voce"] = fila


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
            _unificar_grupos(d)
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
                        return False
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

    def set_reunioes(self, reunioes: list[dict], estado="ok"):
        with self._lock:
            # Uma falha temporária não deve apagar os compromissos já conhecidos.
            atualizada = self.data["agenda"].get("atualizada")
            if estado == "ok":
                atualizada = time.time()
            elif estado == "erro":
                reunioes = self.data["reunioes"]
            else:
                atualizada = None
            self._gravar({"reunioes": reunioes, "agenda": {"estado": estado, "atualizada": atualizada}})

    def set_me(self, me: dict):
        with self._lock:
            self.data["me"] = me

    def set_slack_ok(self, ok: bool):
        with self._lock:
            self.data["slack_ok"] = ok

    def planejar(self, msg: dict) -> str:
        """Cria ou edita uma tarefa pessoal, ou muda o foco do dia de uma ação."""
        with self._lock:
            d = self.data
            dia = self._dia()
            tarefas = d["pessoais"]
            chave = msg.get("key")
            acao = msg["action"]
            mudancas = {}
            if acao == "tarefa_salvar":
                t = pessoais.preparar(msg, tarefas)
                chave = t["key"]
                mudancas["pessoais"] = {**tarefas, chave: t}
            elif acao == "tarefa_excluir":
                if not isinstance(chave, str) or chave not in tarefas:
                    raise ValueError("Tarefa não encontrada.")
                for campo in ("pessoais", "adiados", "feitos"):
                    mudancas[campo] = {k: v for k, v in d[campo].items() if k != chave}
                dia = {**dia, "resolvidas": [r for r in dia.get("resolvidas", []) if r.get("key") != chave]}
            elif acao != "priorizar" or not isinstance(chave, str) or not 0 < len(chave) <= 256:
                raise ValueError("Escolha uma pendência.")
            foco = [k for k in dia.get("prioridades", []) if k != chave]
            if msg.get("prioridade") and acao != "tarefa_excluir":
                foco.append(chave)
            mudancas["dia"] = {**dia, "prioridades": foco}
            self._gravar(mudancas)
            return chave

    def _gravar(self, mudancas: dict):
        """Sob o lock do Store, publique tudo de uma vez ou restaure o estado."""
        antes = {k: self.data[k] for k in mudancas}
        self.data.update(mudancas)
        try:
            if self.save() is False:
                raise OSError
        except OSError:
            self.data.update(antes)
            raise

    def dispensar(self, chave: str, desfazer: bool = False, titulo: str | None = None):
        with self._lock:
            dia = self._dia()
            resolvidas = [r for r in dia.get("resolvidas", []) if r.get("key") != chave]
            feitos = dict(self.data["feitos"])
            mudancas = {"feitos": feitos}
            if desfazer:
                feitos.pop(chave, None)
            else:
                feitos[chave] = time.time()
                if titulo:
                    resolvidas.append({"key": chave, "titulo": titulo, "t": feitos[chave]})
                # Os pedidos são resolvidos por versão, mas adiados pela chave da conversa.
                key = chave[3:].rsplit(":", 1)[0] if chave.startswith("ok:") else chave
                a = self.data["adiados"].get(key)
                if a and (key == chave or not a.get("ts") or chave == f"ok:{key}:{a['ts']}"):
                    mudancas["adiados"] = {k: v for k, v in self.data["adiados"].items() if k != key}
            mudancas["dia"] = {**dia, "resolvidas": resolvidas[-80:]}
            self._gravar(mudancas)

    def evento(self, texto: str, chave: str | None = None):
        with self._lock:
            self.data["eventos"] = (self.data["eventos"] + [{"t": time.time(), "texto": texto, "chave": chave}])[-MAX_EVENTOS:]

    # ---- pendências (sem o Claude) ----
    def set_pendencias(self, p: dict, respondidas: list[str] | None = None):
        with self._lock:
            # A mesma pessoa pode cobrar duas vezes dentro de uma única rajada.
            # A contagem não muda, mas o ts da mensagem muda.
            antes = self._pedidos_por_chave()
            agora = self._pedidos_por_chave(p)
            for key, a in list(self.data["adiados"].items()):
                if not key.startswith(("aw:", "ao:")):
                    continue
                x, anterior = agora.get(key), antes.get(key, {})
                ts = a.get("ts") or anterior.get("ultima_ts") or anterior.get("ts")
                if not x or _pedido_mais_novo(x, ts, a.get("n", 0)):
                    self.data["adiados"].pop(key, None)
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
            self.data["adiados"].pop(key, None)
            if titulo and len(p["voce"]) < antes:
                d = self._dia()
                d["respondidas"].append({"titulo": titulo, "t": time.time()})
            self.save()

    def _pedidos_por_chave(self, pendencias=None):
        p = (self.data.get("pendencias") if pendencias is None else pendencias) or {}
        return {x["key"]: x for campo in ("voce", "outros") for x in p.get(campo) or [] if x.get("key")}

    def adiar(self, key: str, ate: float | None, titulo: str = "", n: int = 0, ts=None):
        self.adiar_varios([{"key": key, "ate": ate, "titulo": titulo, "n": n, "ts": ts}])

    def adiar_varios(self, itens: list[dict]):
        """Uma gravação para o fechamento do dia inteiro, incluindo desfazer."""
        with self._lock:
            adiados = dict(self.data["adiados"])
            avisados = dict(self.data["avisados"])
            pedidos = self._pedidos_por_chave()
            for item in itens:
                key, ate = item.get("key"), item.get("ate")
                if not isinstance(key, str) or not key:
                    raise ValueError("Escolha uma pendência.")
                if ate is None:
                    adiados.pop(key, None)
                    continue
                if not isinstance(ate, (int, float)) or not math.isfinite(ate) or ate <= 0:
                    raise ValueError("Escolha uma data e hora válidas.")
                pedido = pedidos.get(key, {})
                ts = item.get("ts") or pedido.get("ultima_ts") or pedido.get("ts")
                n = int(item.get("n") or 0)
                if pedido and _pedido_mais_novo(pedido, ts, n):
                    raise ValueError("Chegou outra mensagem. Confira o pedido antes de adiar.")
                a = {"ate": ate, "titulo": item.get("titulo") or "", "n": n}
                if ts:
                    a["ts"] = str(ts)
                adiados[key] = a
                avisados.pop("adiado:" + key, None)
            self._gravar({"adiados": adiados, "avisados": avisados})

    def sincronizar_agendadas(self, anterior: dict, itens: list[dict]) -> bool:
        """O retorno de uma listagem antiga não deve ressuscitar um envio cancelado."""
        with self._lock:
            if self.data["agendadas"] is not anterior:
                return False
            self.data["agendadas"] = {"itens": itens, "t": time.time()}
            return True

    def confirmar_agendamento(self, mid: str, novo: dict | None = None):
        """A ação já aconteceu no Slack. Mantenha o resultado mesmo sem conseguir gravar."""
        with self._lock:
            anteriores = self.data["agendadas"].get("itens") or []
            itens = [x for x in anteriores if x.get("id") != mid]
            if novo:
                itens.append(novo)
            self.data["agendadas"] = {"itens": itens, "t": time.time()}
            if self.save() is False:
                raise OSError

    def gravar_cobranca(self, key: str, valor: dict | None, anterior: dict | None = None) -> bool:
        """Uma consulta em andamento não pode desfazer um cancelamento ou reagendamento."""
        with self._lock:
            cobrancas = dict(self.data["cobrar"])
            if anterior is not None and cobrancas.get(key) is not anterior:
                return False
            if valor is None:
                cobrancas.pop(key, None)
            else:
                cobrancas[key] = valor
            self._gravar({"cobrar": cobrancas})
            return True

    def set_rascunho_item(self, key: str, texto: str | None, do_claude: bool = False, *,
                          revisao=None, se_revisao=None, mencoes=None, nome="") -> bool:
        """Resultados assíncronos só podem substituir a edição que os originou."""
        with self._lock:
            rascunhos = dict(self.data["rascunhos"])
            atual = rascunhos.get(key) or {}
            if se_revisao is not None and atual.get("revisao", "") != se_revisao:
                return False
            if texto:
                r = {"texto": texto, "do_claude": do_claude, "t": time.time(),
                     "revisao": revisao or str(time.time_ns()), "nome": nome or atual.get("nome", "")}
                if mencoes:
                    r["mencoes"] = {n: uid for n, uid in mencoes.items() if "@"+n in texto}
                rascunhos[key] = r
            elif key in rascunhos:
                rascunhos.pop(key)
            else:
                return True
            self._gravar({"rascunhos": rascunhos})
            return True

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

    def promessas_avulsas(self) -> list[dict]:
        """Acompanhar uma thread não substitui as promessas de outras no mesmo canal."""
        with self._lock:
            seguidas = self.data["seguidas"]
            avulsas = []
            for p in self.data["pendencias"].get("promessas") or []:
                ch = p.get("channel")
                raiz = p.get("thread_ts") or p.get("ts")
                # Até a primeira leitura, ainda não há tarefas do caderno para mostrar.
                if not any((seguidas.get(k) or {}).get("analise") for k in (ch, f"{ch}:{raiz}")):
                    avulsas.append(p)
            return avulsas

    def snapshot(self) -> dict:
        with self._lock:
            self._dia()
            d = {k: v for k, v in self.data.items() if k not in ("pend_cache", "equipe_cache")}
            d["config"] = {**CONFIG_PADRAO, **(self.data.get("config") or {})}
            if d["pendencias"].get("promessas"):
                d["pendencias"] = {**d["pendencias"], "promessas": self.promessas_avulsas()}
            return json.loads(json.dumps(d))

    def get(self, k: str) -> dict[str, Any] | None:
        with self._lock:
            c = self.data["seguidas"].get(k)
            return json.loads(json.dumps(c)) if c else None
