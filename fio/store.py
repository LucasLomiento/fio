"""Estado do Fio em disco: conversas acompanhadas (com as mensagens e o que o
Claude extraiu), marcações, conversas recentes, reuniões e a atividade.
Um arquivo JSON, com lock, gravação atômica.
"""
from __future__ import annotations

import json
import math
import os
import re
import shutil
import threading
import time
from typing import Any

from . import agentes, caderno, historico, idioma, itens, pendencias, pessoais, porprojeto, rotinas, sistema
from .idioma import T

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
    "agenda": {},     # estado da leitura, último horário confirmado e a direta com o app Google Calendar
    "feitos": {},     # chave -> timestamp (tarefas/pendências dispensadas)
    "pessoais": {},   # chave -> tarefa criada no Fio, independente da conversa acompanhada
    "rotinas": {},    # id -> mensagem que a pessoa manda de tempos em tempos (ver fio/rotinas.py)
    "eventos": [],    # [{t, texto, chave}]  (a "Atividade" da barra de baixo)
    "me": {},         # {userId, userName, teamName, avatar}
    # descoberto sem o Claude (fio/pendencias.py): {voce[], outros[], promessas[], minhas_hoje, atualizado}
    "pendencias": {},
    "pend_cache": {},  # o que a varredura já leu (não vai para a janela)
    "adiados": {},     # chave -> {ate, titulo, n, ts}  (ts da mensagem adiada)
    "historico": {},   # chave -> o que já foi feito fora dos cadernos (ver fio/historico.py)
    "projeto_de": {},  # assunto -> {nome, em, seu?}: de que projeto é cada pendência (ver fio/porprojeto.py)
    "contextos": {},   # oferta de "Parece que você assumiu" -> {titulo, resumo, t}: o que o Claude contou ao abrir o cartão
    "andamento": {},   # chave -> quando você marcou "Fazendo" (a etapa do meio nos quadros)
    "avisados": {},    # chave -> quando avisei (lembrete de promessa, volta de adiado)
    "dia": {},         # {data, respondidas:[{titulo,t}]}  (para "Fechar o dia")
    "rascunhos": {},   # conversa, thread ou pendência -> texto, autor, revisão e hora de edição
    "secoes": [],      # as seções da barra lateral do seu Slack [{id,nome,tipo,emoji,ids[]}]
    "favoritos": [],   # conversas fixadas no Fio (ids)
    "prontas": [],     # respostas prontas [{id, titulo, texto}]
    "cobrar": {},      # "me lembre se ninguém responder": canal:ts -> {channel, ts, thread_ts, ate, texto, onde, avisado}
    "agendadas": {},   # mensagens agendadas no Slack {itens:[{id, channel, post_at, text, thread_ts}], t}
    "equipe": [],      # modo líder: [{id, nome, avatar}]
    "equipe_dados": {},  # id -> {info, promessas, esperam, espera, ultima, msgs_hoje, resumo, entendido, atualizado}
    "equipe_cache": {},  # id -> o que a varredura da pessoa já leu (não vai para a janela)
    "config": {},      # preferências (ver CONFIG_PADRAO)
    "claude_pausa": None,  # {ate, t}: o Claude chegou no limite do plano; leitura automática parada até "ate"
    "slack_ok": False,
    "ultimo_ciclo": 0,
}


CONFIG_PADRAO = {
    "boas_vindas": False,    # já passou pelas boas-vindas
    "segundo_plano": True,   # ao fechar, manter o Fio na bandeja se ela estiver disponível
    "janela_ao_iniciar": False,  # abrir a janela junto com o Fio (no Linux; sem isto, ele começa só dentro do Slack)
    "avisos": True,          # notificações na área de trabalho
    "avisar_tarefa": True,   # tarefa nova que alguém te passou numa conversa acompanhada
    "avisar_promessa": True, # 30 min antes do prazo de uma tarefa ou promessa
    "avisar_adiado": True,   # item adiado voltou
    "avisar_rotina": True,   # chegou a hora de uma rotina sua
    "avisar_cobrar": True,   # você pediu "me lembre se ninguém responder" e ninguém respondeu
    "slack_sozinho": True,    # Windows: ao abrir o Fio, o Slack abre junto, já conectado (nucleo._slack_sozinho)
    "mostrar_no_slack": True, # quantas mensagens esperam você e o que é para hoje, na barra do topo do Slack
    "notas": True,           # a sua conversa com você mesmo no Slack vira tarefas (o Claude lê sozinho se claude_auto)
    "claude_auto": True,     # o agente lê sozinho as novidades das conversas acompanhadas
    "agente": agentes.normalizar(None),
    "cruzar_tarefas": True,  # confirmações entre conversas acompanhadas
    "estilo_auto": False,    # aprender o seu jeito sozinho: desligado (o Claude só por clique, em "Aprender agora")
    "idioma": "pt",          # pt | en | es: os textos do Fio e a língua em que o Claude resume (o que ele escreve segue a conversa)
    "texto": "normal",       # normal | grande
    "aparencia": "claro",    # claro | grafite | zed
    "expediente": None,      # dia local inteiro, ou [hora inicial, hora final] por escolha da pessoa
    "fuso_extra": "",        # segundo relógio opcional, com o nome do fuso IANA
    "vista": {},             # como você deixou as listas (ui/js/base.js, lerVista): vale na janela e dentro do Slack
    "modo_lider": False,     # acompanhar as entregas das pessoas da sua equipe
    "atualizacoes_pasta": None,  # Windows pode usar uma pasta local no lugar do GitHub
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


def _interpretar(texto: str) -> dict:
    """O state.json lido. ValueError se não for um estado do Fio; uma chave com o tipo errado (arquivo
    editado à mão) volta ao padrão em vez de impedir o Fio de abrir."""
    d = json.loads(texto)
    if not isinstance(d, dict):
        raise ValueError("o state.json não tem um objeto")
    # quem já usava o Fio antes das boas-vindas (arquivo sem "config") não precisa passar por elas
    antigo = "config" not in d
    for k, v in _VAZIO.items():
        if k not in d or (isinstance(v, (dict, list)) and not isinstance(d[k], type(v))):
            d[k] = _novo(v)
    if antigo and d["me"].get("userId"):
        d["config"]["boas_vindas"] = True
    if "agente" in d["config"]:
        a = agentes.normalizar(d["config"]["agente"])
        d["config"]["agente"] = agentes.normalizar({"tipo": "invalido"}) if agentes.validar(a) else a
    if "perfis_agentes" in d["config"]:
        d["config"]["perfis_agentes"] = agentes.perfis_salvos(d["config"]["perfis_agentes"])
    d["rotinas"] = {k: r for k, r in d["rotinas"].items() if rotinas.valida(r) and r.get("id") == k}
    try:
        _unificar_grupos(d)
    except Exception:
        pass   # só arruma a fila salva: a próxima varredura refaz as pendências
    for k, c in list(d["seguidas"].items()):
        if not isinstance(c, dict):
            del d["seguidas"][k]
            continue
        for campo in ("mensagens", "chat", "pendentes"):
            if not isinstance(c.get(campo), list):
                c[campo] = []
        a = c.get("analise")
        if isinstance(a, dict) and a.get("pergunta"):   # lida antes de o número interno da mensagem sair do texto
            a["pergunta"] = caderno.sem_numero(a["pergunta"])
        c.setdefault("rascunho", None)
        c.setdefault("lido_ts", 0)
    return d


def _pend_estavel(d):
    """O "Esperam de você" de uma conversa acompanhada tinha a chave pend:<conversa>:<hash do texto do
    Claude>, que mudava a cada leitura; agora é pend:<conversa>. O adiamento guardado passa para a nova."""
    seg = d["seguidas"]
    for dic, pre in ((d["adiados"], "pend:"), (d["avisados"], "adiado:pend:")):
        for chave in [x for x in dic if x.startswith(pre) and x[len(pre):] not in seg]:
            k, fim = chave[len(pre):].rsplit(":", 1)[0], chave.rsplit(":", 1)[-1]
            # pend:<canal>:<ts> já é a chave nova, de uma thread que deixou de ser acompanhada
            if k in seg and not re.fullmatch(r"\d+\.\d+", fim):
                dic.setdefault(pre + k, dic.pop(chave))


def _ler(caminho: str) -> str | None:
    """O texto do arquivo, ou None se ele não existe. Outro programa segurando o arquivo por um instante
    (antivírus no Windows) não é dano: tenta de novo antes de desistir."""
    for tentativa in range(3):
        try:
            with open(caminho, encoding="utf-8") as f:
                return f.read()
        except FileNotFoundError:
            return None
        except OSError:
            if tentativa == 2:
                raise
            time.sleep(0.2)


def _de_lado(caminho: str) -> str | None:
    """Tira do caminho das gravações um arquivo que não deu para ler; devolve onde ele ficou."""
    guardado = caminho + time.strftime(".corrompido-%Y%m%d-%H%M%S")
    try:
        os.replace(caminho, guardado)
        return guardado
    except OSError:
        return None


def _idioma_do_aviso(texto: str | None):
    """O state.json não abriu: o aviso disso já sai no idioma da pessoa, lido do que sobrou dele ou da cópia."""
    achou = None
    try:
        achou = re.search(r'"idioma": ?"(\w\w)"', texto or "") or re.search(r'"idioma": ?"(\w\w)"', _ler(STATE_FILE + ".bak") or "")
    except (OSError, ValueError):
        pass
    idioma.usar(achou and achou[1])


def conversa_nova(channel, name, thread_ts=None, titulo=None, passada=None):
    """Referência de uma conversa que ainda precisa da primeira leitura."""
    return {
        "channel": channel, "thread_ts": thread_ts, "name": name, "titulo": titulo,
        "last_ts": 0, "analise": None, "atualizado": 0, "novas": 0,
        "mensagens": [], "chat": [], "rascunho": None, "lido_ts": 0,
        "adicionado": time.time(), "pendentes": [], "caderno": None, "lido_claude_em": 0,
        **({"passada": passada} if passada else {}),
    }


class Store:
    def __init__(self):
        self._lock = threading.RLock()
        self.data = {k: _novo(v) for k, v in _VAZIO.items()}
        self._copia_em = 0.0   # quando o state.json.bak foi gravado
        self._guardar_antes = False   # o state.json que não abriu ficou no lugar: guardar uma cópia antes de trocá-lo
        self._parada = None           # (chave, conversa, marcas) da última que você parou de acompanhar, para o "Desfazer"
        self._pend_gravado = 0.0      # quando set_pendencias gravou por último (o cache da varredura vai junto)
        self.novo = not any(os.path.exists(c) for c in (STATE_FILE, STATE_FILE + ".bak"))   # primeira vez neste computador
        self._load()
        idioma.usar(self.config()["idioma"])
        agentes.configurar(self.config()["agente"])
        idioma.definir_agente(agentes.nome())

    def _load(self):
        aviso, d, texto, bak = None, None, None, STATE_FILE + ".bak"
        try:
            texto = _ler(STATE_FILE)
            if texto is not None:
                d = _interpretar(texto)
        except ValueError:
            _idioma_do_aviso(texto)
            aviso = T("Os dados salvos estavam danificados")
        except OSError:   # outro programa continuou segurando o arquivo
            _idioma_do_aviso(texto)
            aviso = T("Os dados salvos estavam bloqueados por outro programa")
        if d is not None:
            self._guardar_copia(texto)   # uma cópia boa por início (e uma por dia, no save)
        elif aviso or os.path.exists(bak):
            # sem um state.json bom (nem primeiro uso, já que há cópia): o arquivo fica de lado e volta a cópia
            if not aviso:
                _idioma_do_aviso(texto)
                aviso = T("Os dados salvos tinham sumido")
            guardado = _de_lado(STATE_FILE)
            if guardado is None and os.path.exists(STATE_FILE):
                self._guardar_antes = True
            try:
                copia = _interpretar(_ler(bak) or "")
                aviso += T(" e voltaram da cópia de {quando}", quando=time.strftime("%d/%m %H:%M", time.localtime(os.path.getmtime(bak))))
                d = copia
                self._copia_em = time.time()   # a primeira gravação não troca a cópia que acabou de voltar
            except (OSError, ValueError):
                aviso += T(" e o Fio começou do zero")
                if _de_lado(bak) is None and os.path.exists(bak):
                    self._copia_em = time.time()   # a cópia que não abriu também não é trocada
            if guardado:
                aviso += T(". O arquivo antigo ficou em {caminho}", caminho=guardado)
        if d is not None:
            for arrumar in (_pend_estavel, self._limpar_feitos):
                try:
                    arrumar(d)
                except Exception:
                    pass
            # o Slack conectado e a hora da última resposta dele valem só com o Fio aberto: até o primeiro ciclo, a
            # barra não mostra o aviso "sem resposta desde" com a hora da última vez
            d["slack_ok"], d["ultimo_ciclo"] = False, 0
            self.data = d
        if aviso:
            self.evento(aviso)
            try:
                self.save()   # já no disco: fechar antes da primeira gravação não volta a começar sem nada
            except OSError:
                pass

    def _guardar_copia(self, texto: str):
        """state.json.bak: o que volta se o state.json se perder (queda de energia logo depois de gravar)."""
        bak = STATE_FILE + ".bak"
        try:
            with open(bak + ".tmp", "w", encoding="utf-8", errors="backslashreplace") as f:
                f.write(texto)
                f.flush()
                os.fsync(f.fileno())
            sistema.trocar_arquivo(bak + ".tmp", bak)
            self._copia_em = time.time()
        except OSError:
            try:
                os.remove(bak + ".tmp")   # o pedaço gravado não fica ocupando o disco (cheio, talvez)
            except OSError:
                pass
            self._copia_em = time.time() - 86400 + 3600   # tenta de novo daqui a uma hora, não em toda gravação

    def save(self):
        with self._lock:
            os.makedirs(DATA_DIR, exist_ok=True)
            if self._guardar_antes:
                # o state.json que não abriu no início só é trocado depois de guardado ao lado
                try:
                    shutil.copy2(STATE_FILE, STATE_FILE + time.strftime(".corrompido-%Y%m%d-%H%M%S"))
                except FileNotFoundError:
                    pass
                except OSError:
                    return False
                self._guardar_antes = False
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
            # backslashreplace: um emoji cortado ao meio na página (metade solta) vira \udXXX dentro do JSON
            # e volta igual ao ler; sem isso, nenhuma gravação passaria mais
            with open(tmp, "w", encoding="utf-8", errors="backslashreplace") as f:
                f.write(texto)
            sistema.trocar_arquivo(tmp, STATE_FILE)
            if time.time() - self._copia_em > 86400:   # sem fsync em toda gravação: só na cópia, uma vez por dia
                self._guardar_copia(texto)

    # ---- acompanhar ----
    @staticmethod
    def chave(channel: str, thread_ts: str | None = None) -> str:
        return f"{channel}:{thread_ts}" if thread_ts else channel

    def seguindo(self, channel: str, thread_ts: str | None = None) -> bool:
        s = self.data["seguidas"]
        return channel in s or (bool(thread_ts) and self.chave(channel, thread_ts) in s)

    def seguir(self, channel: str, name: str, thread_ts: str | None = None,
               titulo: str | None = None, passada: dict | None = None) -> str | None:
        """Começa a acompanhar; devolve a chave, ou None se já acompanhava."""
        with self._lock:
            k = self.chave(channel, thread_ts)
            if k in self.data["seguidas"]:
                return None
            self.data["seguidas"][k] = conversa_nova(channel, name, thread_ts, titulo, passada)
            self.evento(T("Acompanhando {nome}", nome=name) + (" (thread)" if thread_ts else ""), k)
            self.save()
            return k

    def guardar_historico(self, novas: list[dict]) -> bool:
        with self._lock:
            h = historico.juntar(self.data["historico"], novas)
            if h is not None:
                self._gravar({"historico": h})
            return h is not None

    _ficaram: tuple = (None, set())

    def parar(self, k: str):
        with self._lock:
            self._ficaram = (None, set())
            c = self.data["seguidas"].pop(k, None)
            if c:
                self.data["historico"] = historico.juntar(self.data["historico"], historico.da_conversa(k, c, self.data["feitos"])) or self.data["historico"]
                antes = {campo: dict(self.data.get(campo) or {}) for campo in ("feitos", "adiados", "avisados", "andamento")}
                self.evento(T("Parou de acompanhar {nome}", nome=c.get('name', k)))
                # acompanhar de novo começa um caderno novo: a tarefa 1 de lá não pode nascer "feita"
                self._limpar_feitos(self.data)
                # o adiamento do "Esperam de você" dela sai junto (não passa para o canal da thread)
                for campo, chave in (("adiados", "pend:" + k), ("avisados", "adiado:pend:" + k)):
                    if chave in self.data[campo]:
                        self.data[campo] = {x: v for x, v in self.data[campo].items() if x != chave}
                # o "Desfazer" devolve a conversa com o caderno, sem o Claude ler tudo de novo
                self._parada = (k, c, {campo: {x: v for x, v in marcas.items() if x not in self.data[campo]}
                                       for campo, marcas in antes.items()})
            self.save()

    def guardar_projetos(self, novos: dict):
        with self._lock:
            self.data["projeto_de"] = porprojeto.juntar(self.data["projeto_de"], novos)
            self.save()

    def guardar_contexto(self, key: str, contexto: dict):
        """O resumo de uma oferta. Sai quando a oferta sai."""
        with self._lock:
            abertas = {x.get("key") for x in self.data["pendencias"].get("assumidas") or []} | {key}
            self._gravar({"contextos": {**{k: v for k, v in self.data["contextos"].items() if k in abertas}, key: contexto}})

    def tarefa_da_oferta(self, key: str, texto: str | None):
        """"Criar tarefa" em "Parece que você assumiu". ValueError se a mensagem já tem uma."""
        with self._lock:
            x = next((x for x in self.data["pendencias"].get("assumidas") or [] if x["key"] == key), None)
            if not x:
                raise ValueError(T("Tarefa não encontrada."))
            t = pessoais.da_oferta(x, texto, self.data["contextos"].get(key), self.data["pessoais"])
            self._gravar({"pessoais": {**self.data["pessoais"], t["key"]: t}, "feitos": {**self.data["feitos"], key: time.time()}})

    def completar_tarefa(self, key: str, contexto: dict):
        """O resumo chegou depois de você criar a tarefa."""
        with self._lock:
            t = next((t for t in self.data["pessoais"].values() if t.get("oferta") == key), None)
            if t and not t.get("resumo"):
                self._gravar({"pessoais": {**self.data["pessoais"], t["key"]: pessoais.completar(t, contexto)}})

    def tirar_tarefa_da_oferta(self, key: str):
        with self._lock:
            fica = {k: t for k, t in self.data["pessoais"].items() if t.get("oferta") != key}
            if len(fica) < len(self.data["pessoais"]):
                self._gravar({"pessoais": fica})

    def ficar_com_tarefas(self, k: str):
        """Para de acompanhar a conversa e deixa as suas tarefas abertas dela na lista, como tarefas suas."""
        with self._lock:
            c = self.data["seguidas"].get(k)
            if not c or c.get("notas"):
                return
            novas, foco = {}, list(self._dia().get("prioridades", []))
            for t in (c.get("caderno") or {}).get("tarefas") or []:
                if t.get("dono") != "eu" or caderno.feita(k, t, self.data["feitos"]):
                    continue
                nova, antes = pessoais.do_caderno(k, c, t), caderno.chave_tarefa(k, t)
                novas[nova["key"]] = nova
                for campo in ("adiados", "andamento"):
                    if antes in self.data[campo]:
                        self.data[campo] = {**self.data[campo], nova["key"]: self.data[campo][antes]}
                if antes in foco:
                    foco.append(nova["key"])
            self.data["pessoais"] = {**self.data["pessoais"], **novas}
            self.data["dia"] = {**self.data["dia"], "prioridades": foco}
            self.parar(k)
            self._ficaram = (k, set(novas))

    def projeto_de(self, assunto: str, nome, desfazer=False) -> bool:
        """Você disse de que projeto é um assunto (vazio: de nenhum). desfazer: volta a valer o que o Claude disser."""
        if not isinstance(assunto, str) or not assunto or len(assunto) > 200:
            return False
        if desfazer:
            with self._lock:
                self.data["projeto_de"].pop(assunto, None)
                self.save()
        else:
            self.guardar_projetos({assunto: {"nome": porprojeto.nome(nome), "em": time.time(), "seu": True}})
        return True

    def projeto_da_nota(self, k: str, tid, projeto, duvida=None) -> bool:
        """Você disse de que projeto é uma tarefa das suas notas (vazio: de nenhum). duvida: os nomes, para voltar a perguntar."""
        with self._lock:
            c = self.data["seguidas"].get(k) or {}
            t = next((t for t in (c.get("caderno") or {}).get("tarefas") or [] if t.get("id") == tid), None)
            if not t:
                return False
            t.pop("duvida", None)
            if isinstance(projeto, str) and projeto.strip():
                t["projeto"] = projeto.strip()[:60]
            else:
                t.pop("projeto", None)
            if isinstance(duvida, list) and duvida:
                t["duvida"] = [str(p)[:60] for p in duvida[:3]]
            a = c.get("analise") or {}
            for x in [*(a.get("tarefas") or []), *(a.get("feitas") or [])]:   # a janela mostra a visão, não o caderno
                if x.get("id") == tid:
                    x.pop("duvida", None)
                    x["projeto"] = t.get("projeto")
                    if t.get("duvida"):
                        x["duvida"] = t["duvida"]
            self.save()
            return True

    def voltar_a_acompanhar(self, k: str) -> bool:
        """Desfaz o último "parar": a conversa volta como estava, com as tarefas e o que você já tinha fechado."""
        with self._lock:
            parada, self._parada = self._parada, None
            if not parada or parada[0] != k or k in self.data["seguidas"]:
                return False
            _, c, marcas = parada
            self.data["seguidas"][k] = c
            if self._ficaram[0] == k:   # as tarefas voltam a ser as do caderno dela
                self.data["pessoais"] = {x: t for x, t in self.data["pessoais"].items() if x not in self._ficaram[1]}
            self.data["historico"] = {x: v for x, v in self.data["historico"].items() if v.get("de") != k}
            for campo, itens in marcas.items():
                self.data[campo] = {**itens, **self.data[campo]}
            self.evento(T("Acompanhando {nome}", nome=c.get("name", k)) + (" (thread)" if c.get("thread_ts") else ""), k)
            self.save()
            return True

    def juntar_mensagens(self, k: str, msgs: list[dict]) -> list[dict]:
        """Acrescenta as mensagens novas (sem repetir); devolve só as que eram novas."""
        with self._lock:
            c = self.data["seguidas"].get(k)
            if not c:
                return []
            tem = {m["ts"] for m in c["mensagens"]}
            novas = [m for m in msgs if m["ts"] not in tem]
            if novas:
                todas = sorted(c["mensagens"] + novas, key=lambda m: float(m["ts"]))
                # o que já esperava o Claude não sai no corte (um lote grande depois de uma noite fechado
                # apagaria o anterior antes de ser lido); teto de segurança em 3× para não crescer sem fim. Alerta de
                # app que não marca você não segura o corte: num canal onde quase só app escreve, encheria o arquivo
                pend = set(c.get("pendentes") or [])
                esperando = {m["ts"] for m in todas if m["ts"] in pend and (not m.get("bot") or m.get("mencionaMe"))}
                corte = len(todas) - MAX_MSGS
                c["mensagens"] = [m for i, m in enumerate(todas) if i >= corte or m["ts"] in esperando][-MAX_MSGS * 3:]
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

    def trocar_editadas(self, k: str, msgs: list[dict]) -> int:
        """Mensagens já guardadas que alguém editou no Slack: troca o texto e põe de volta na fila do Claude, para
        a próxima leitura do caderno ver a correção. ts que não está guardado fica de fora. Devolve quantas."""
        with self._lock:
            c = self.data["seguidas"].get(k)
            if not c:
                return 0
            editadas, tem, trocadas, voltam = {m["ts"]: m for m in msgs}, set(c.get("pendentes") or []), 0, []
            for m in c["mensagens"]:
                e = editadas.get(m["ts"])
                # A URL pode mudar sem que o rótulo visível do link mude.
                if e is None or all(e.get(campo) == m.get(campo) for campo in ("text", "comentario", "partilha")):
                    continue
                m["text"], trocadas = e.get("text") or "", trocadas + 1
                for campo in ("comentario", "partilha"):
                    if campo in e:
                        m[campo] = e[campo]
                    else:
                        m.pop(campo, None)
                if "mencionaMe" in e:
                    m["mencionaMe"] = bool(e["mencionaMe"])
                if m["ts"] not in tem:   # o Claude já leu a versão antiga: a leitura vê que é uma correção
                    m["editada"] = e.get("editada")
                    voltam.append(m["ts"])
            if voltam:
                c["pendentes"] = list(c.get("pendentes") or []) + voltam
                c["novas"] = len(c["pendentes"])
            return trocadas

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

    def chat_add(self, k: str, papel: str, texto: str, resumo_chat: str | None = None, **extra):
        with self._lock:
            c = self.data["seguidas"].get(k)
            if c is None:
                return
            if papel == "claude" and isinstance(resumo_chat, str) and resumo_chat.strip():
                c["resumo_chat"] = " ".join(resumo_chat.split())[:1000]
            c["chat"] = (c["chat"] + [{"papel": papel, "texto": texto, "t": time.time(), **extra}])[-MAX_CHAT:]
            self.save()

    # ---- resto ----
    # o que o ciclo relê do Slack: grava só quando mudou (devolve se mudou); sem novidade, o state.json fica
    def set_mencoes(self, mencoes: list[dict]) -> bool:
        with self._lock:
            vistos = {m["ts"] for m in self.data["mencoes"] if m.get("visto")}
            for m in mencoes:
                m["visto"] = m["ts"] in vistos
            if mencoes == self.data["mencoes"]:
                return False
            self.data["mencoes"] = mencoes
            self.save()
            return True

    def set_recentes(self, conversas: list[dict]) -> bool:
        with self._lock:
            if conversas == self.data["recentes"]:
                return False
            self.data["recentes"] = conversas
            self.save()
            return True

    def set_reunioes(self, reunioes: list[dict], estado="ok", canal=None):
        with self._lock:
            # Uma falha temporária não deve apagar os compromissos já conhecidos.
            atualizada = self.data["agenda"].get("atualizada")
            if estado == "ok":
                atualizada = time.time()
            elif estado == "erro":
                reunioes = self.data["reunioes"]
            else:
                atualizada = None
            self._gravar({"reunioes": reunioes, "agenda": {"estado": estado, "atualizada": atualizada,
                                                                    "canal": canal or self.data["agenda"].get("canal")}})

    def set_me(self, me: dict):
        with self._lock:
            self.data["me"] = me

    def set_slack_ok(self, ok: bool) -> bool:
        """Devolve se mudou (a janela fica sabendo na hora, sem esperar o fim do ciclo)."""
        with self._lock:
            mudou = self.data.get("slack_ok") != ok
            self.data["slack_ok"] = ok
            return mudou

    def planejar(self, msg: dict) -> str:
        """Cria ou edita uma tarefa pessoal, ou muda o foco do dia de uma ação."""
        with self._lock:
            d = self.data
            dia = self._dia()
            tarefas = d["pessoais"]
            chave = msg.get("key")
            acao = msg["action"]
            mudancas, voltar = {}, None
            if acao == "tarefa_salvar" and isinstance(chave, str) and chave.startswith("tar:"):
                voltar = self._editar_do_caderno(chave, msg)
            elif acao == "tarefa_salvar":
                t = pessoais.preparar(msg, tarefas)
                chave = t["key"]
                mudancas["pessoais"] = {**tarefas, chave: t}
            elif acao == "tarefa_excluir":
                if not isinstance(chave, str) or chave not in tarefas:
                    raise ValueError(T("Tarefa não encontrada."))
                for campo in ("pessoais", "adiados", "feitos", "andamento"):
                    mudancas[campo] = {k: v for k, v in d[campo].items() if k != chave}
                dia = {**dia, "resolvidas": [r for r in dia.get("resolvidas", []) if r.get("key") != chave]}
            elif acao != "priorizar" or not isinstance(chave, str) or not 0 < len(chave) <= 256:
                raise ValueError(T("Escolha uma pendência."))
            foco = [k for k in dia.get("prioridades", []) if k != chave]
            if msg.get("prioridade") and acao != "tarefa_excluir":
                foco.append(chave)
            mudancas["dia"] = {**dia, "prioridades": foco}
            try:
                self._gravar(mudancas)
            except OSError:
                if voltar:
                    voltar()
                raise
            return chave

    def _editar_do_caderno(self, chave: str, msg: dict):
        """Você mudou o título, o prazo ou o próximo passo de uma tarefa que o Claude anotou: o que é seu ele não troca de
        volta (caderno.aplicar). Devolve como desfazer, se não der para gravar."""
        c, t = self._tarefa_do_caderno(chave)
        if not t:
            raise ValueError(T("Tarefa não encontrada."))
        novo, antes = pessoais.campos(msg), dict(t)
        mudou = [x for x in ("texto", "prazo") if novo[x] != t.get(x)]
        if "texto" in mudou:
            novo["era"] = t.get("era") or t["texto"]   # numa releitura, o Claude reconhece a mesma tarefa pelo nome antigo
            t.pop("incerto", None)
        t.update(novo, visto=time.time(), seu=sorted({*(t.get("seu") or []), *mudou}))
        self._na_janela(c, t)

        def voltar():
            t.clear()
            t.update(antes)
            self._na_janela(c, t)
        return voltar

    @staticmethod
    def _na_janela(c: dict, t: dict):
        """A janela mostra a visão, não o caderno."""
        for x in (c.get("analise") or {}).get("tarefas") or []:
            if x.get("id") == t["id"]:
                x.update({campo: t.get(campo) for campo in ("texto", "prazo", "passo", "incerto")})

    def tarefa_certa(self, chave: str, motivo=None) -> bool:
        """"Está certo": tira o Incerto da tarefa. motivo: o que o Desfazer põe de volta."""
        with self._lock:
            c, t = self._tarefa_do_caderno(chave)
            pessoal = self.data["pessoais"].get(chave) if isinstance(chave, str) else None
            if not t and not pessoal:
                return False
            nova = t or dict(pessoal)   # a do caderno é a mesma que uma leitura em andamento tem na mão
            nova.pop("incerto", None)
            if itens.incerto(motivo):
                nova["incerto"] = itens.incerto(motivo)
            if pessoal:
                self._gravar({"pessoais": {**self.data["pessoais"], chave: nova}})
                return True
            self._na_janela(c, t)
            self.save()
            return True

    # ---- rotinas ----
    def rotina_salvar(self, msg: dict) -> str:
        with self._lock:
            r = rotinas.preparar(msg, self.data["rotinas"])
            self._gravar({"rotinas": {**self.data["rotinas"], r["id"]: r}})
            return r["id"]

    def rotina_excluir(self, rid: str):
        with self._lock:
            if rid not in self.data["rotinas"]:
                raise ValueError(T("Esta rotina já foi removida."))
            self._gravar({"rotinas": {k: r for k, r in self.data["rotinas"].items() if k != rid},
                          "rascunhos": {k: v for k, v in self.data["rascunhos"].items() if k != "r:" + rid}})

    def rotina_pausar(self, rid: str, sim: bool):
        """Ao voltar, conta de agora: o que passou durante a pausa não vira atraso."""
        with self._lock:
            r = self.data["rotinas"].get(rid)
            if not r:
                raise ValueError(T("Esta rotina já foi removida."))
            r = {**r, "pausada": bool(sim), **({} if sim else {"desde": time.time()})}
            self._gravar({"rotinas": {**self.data["rotinas"], rid: r}})

    def rotina_vez(self, rid: str, data: str, como: str | None, **extra):
        """Enviada, agendada, feita ou pulada (None desfaz). Resolvida a vez, o rascunho dela sai."""
        if como not in (None, "enviada", "agendada", "feita", "pulada"):
            raise ValueError(T("Escolha uma ação da rotina."))
        with self._lock:
            r = self.data["rotinas"].get(rid)
            if not r:
                raise ValueError(T("Esta rotina já foi removida."))
            if isinstance(data, str) and r["vezes"].get(data, {}).get("como") == "agendada":
                raise ValueError(T("Confira o envio em Rascunhos e agendadas."))
            mudancas = {"rotinas": {**self.data["rotinas"], rid: rotinas.marcar(r, data, como, **extra)}}
            if como in ("feita", "pulada"):
                mudancas["rascunhos"] = {k: v for k, v in self.data["rascunhos"].items() if k != "r:" + rid}
            self._gravar(mudancas)

    def rotina_desagendada(self, mid: str):
        """O envio agendado por uma rotina foi cancelado: a vez volta a esperar."""
        with self._lock:
            for r in self.data["rotinas"].values():
                for data, v in r["vezes"].items():
                    if mid and v.get("como") == "agendada" and v.get("mid") == mid:
                        self._gravar({"rotinas": {**self.data["rotinas"], r["id"]: rotinas.marcar(r, data, None)}})
                        return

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

    def etapa(self, chave: str, fazendo: bool):
        """Marca que você começou uma tarefa (ou volta para "a fazer"). Quem marca é você, nunca o Claude."""
        if not isinstance(chave, str) or not 0 < len(chave) <= 256:
            raise ValueError(T("Escolha uma pendência."))
        with self._lock:
            andamento = {k: v for k, v in self.data["andamento"].items() if k != chave}
            if fazendo:
                andamento[chave] = time.time()
            self._gravar({"andamento": andamento})

    def _tarefa_do_caderno(self, chave: str) -> tuple:
        """"tar:<conversa>:t<número>" -> (a conversa, a tarefa no caderno dela), ou (None, None)."""
        k, _, numero = str(chave)[4:].rpartition(":t") if str(chave).startswith("tar:") else ("", "", "")
        c = self.data["seguidas"].get(k) or {}
        return next(((c, t) for t in (c.get("caderno") or {}).get("tarefas") or [] if str(t.get("id")) == numero), (None, None))

    def item(self, chave: str, op: str, dados: dict):
        """Você mexeu num item de uma tarefa sua, do caderno ou criada por você (fio/itens.py)."""
        with self._lock:
            c, t = self._tarefa_do_caderno(chave)
            pessoal = self.data["pessoais"].get(chave) if isinstance(chave, str) else None
            if not t and not pessoal:
                raise ValueError(T("Tarefa não encontrada."))
            nova = dict(t or pessoal)
            # começar uma parte é começar o trabalho
            mudancas = {"andamento": {chave: time.time(), **self.data["andamento"]}
                        if op == "marcar" and dados.get("fazendo") else self.data["andamento"]}
            if pessoal:
                itens.mudar(nova, op, dados, itens.proximo(nova))
                return self._gravar({**mudancas, "pessoais": {**self.data["pessoais"], chave: nova}})
            cad, antes = c["caderno"], (dict(t), c["caderno"].get("prox"))
            cad["prox"] = itens.mudar(nova, op, dados, int(cad.get("prox") or 1))
            na_janela = next((x for x in (c.get("analise") or {}).get("tarefas") or [] if x.get("id") == t["id"]), {})
            t.update(nova, visto=time.time())   # a mesma tarefa que uma leitura em andamento tem na mão
            na_janela["itens"] = itens.da_janela(t)
            try:
                self._gravar(mudancas)
            except OSError:
                t.clear()
                t.update(antes[0])
                cad["prox"], na_janela["itens"] = antes[1], itens.da_janela(t)
                raise

    def tarefa_voltou(self, k: str, tarefas: list[dict]):
        """O Claude pôs um item novo nestas tarefas: a concluída volta a abrir e a adiada volta para a lista."""
        chaves = {f"tar:{k}:t{t['id']}" for t in tarefas}
        with self._lock:
            mudancas = {campo: {x: v for x, v in self.data[campo].items() if x not in chaves} for campo in ("feitos", "adiados")}
            dia = self._dia()
            mudancas["dia"] = {**dia, "resolvidas": [r for r in dia.get("resolvidas", []) if r.get("key") not in chaves]}
            self._gravar(mudancas)

    def dispensar(self, chave: str, desfazer: bool = False, titulo: str | None = None,
                  lembrete: dict | None = None):
        with self._lock:
            dia = self._dia()
            resolvidas = [r for r in dia.get("resolvidas", []) if r.get("key") != chave]
            feitos = dict(self.data["feitos"])
            mudancas = {"feitos": feitos}
            if desfazer:
                feitos.pop(chave, None)
                if chave.startswith("ok:") and (self.data["historico"].get("re:" + chave[3:]) or {}).get("marcada"):
                    mudancas["historico"] = {k: v for k, v in self.data["historico"].items() if k != "re:" + chave[3:]}
                if chave in self.data["historico"]:
                    h = dict(self.data["historico"])
                    x = h.pop(chave)
                    if chave.startswith("as:"):   # volta a ser oferta, e o "pronto" que você já tinha dito não conta mais
                        h[chave] = {**x, "reaberta": time.time()}
                    mudancas["historico"] = h
            else:
                feitos[chave] = time.time()
                promessa = chave.startswith("pr:") and next(
                    (x for x in self.data["pendencias"].get("promessas") or [] if x.get("key") == chave), None)
                guarda = [historico.da_promessa(promessa, feitos[chave])] if promessa else []
                if chave.startswith("ok:"):
                    guarda += historico.marcadas(self.data["pendencias"].get("voce") or [], {chave: feitos[chave]})
                if guarda:
                    mudancas["historico"] = historico.juntar(self.data["historico"], guarda) or self.data["historico"]
                if titulo:
                    r = {"key": chave, "titulo": titulo, "t": feitos[chave]}
                    # o Desfazer do "Fechar o dia" devolve o lembrete que o item tinha
                    if isinstance(lembrete, dict) and lembrete.get("channel") and lembrete.get("ts"):
                        r["lembrete"] = {k: lembrete[k] for k in ("channel", "ts", "thread_ts", "ate", "texto", "onde",
                                                                  "avisado", "inconclusivo", "criado") if k in lembrete}
                    resolvidas.append(r)
                # Os pedidos são resolvidos por versão, mas adiados pela chave da conversa.
                key = chave[3:].rsplit(":", 1)[0] if chave.startswith("ok:") else chave
                a = self.data["adiados"].get(key)
                if a and (key == chave or not a.get("ts") or chave == f"ok:{key}:{a['ts']}"):
                    mudancas["adiados"] = {k: v for k, v in self.data["adiados"].items() if k != key}
            mudancas["dia"] = {**dia, "resolvidas": resolvidas[-80:]}
            self._gravar(mudancas)

    def promessa_no_caderno(self, k: str, tarefas: list[dict]):
        """O Claude leu uma promessa que já estava na tela: o que você marcou nela vale para a tarefa do caderno."""
        with self._lock:
            feitos, avisados = dict(self.data["feitos"]), dict(self.data.get("avisados") or {})
            adiados = dict(self.data["adiados"])
            for t in tarefas:
                antes, nova = f"pr:{k.split(':')[0]}:{(t.get('origem') or {}).get('ts')}", f"tar:{k}:t{t['id']}"
                if t.get("tipo") != "prometi":
                    continue
                if antes in feitos:
                    feitos.setdefault(nova, feitos[antes])
                # Uma mensagem pode originar mais de uma tarefa. Preserve a volta em cada uma.
                if antes in self.data["adiados"]:
                    adiados.pop(antes, None)
                    if nova not in feitos and nova not in adiados:
                        adiados[nova] = self.data["adiados"][antes]
                        if "adiado:" + antes in avisados:
                            avisados["adiado:" + nova] = avisados["adiado:" + antes]
                        else:
                            avisados.pop("adiado:" + nova, None)
                for av in [a for a in avisados if a.startswith(f"prom:{antes}:")]:
                    avisados.setdefault(av.replace(antes, nova, 1), avisados[av])
            self._gravar({"feitos": feitos, "avisados": avisados, "adiados": adiados})

    def limpar_feitos(self) -> bool:
        with self._lock:
            return self._limpar_feitos(self.data)

    @staticmethod
    def _limpar_feitos(d: dict) -> bool:
        """Tira de "feitos" o que não volta mais a aparecer (senão o state.json só cresce): pendência
        resolvida há mais de 30 dias (a varredura só olha 7), tarefa de conversa que você parou de acompanhar,
        "Já resolvi" de um pedido que o Claude já não vê e tarefa pessoal que não existe mais."""
        seg, velho = d["seguidas"], time.time() - 30 * 86400

        def conversa(resto: str) -> str:   # "C1:t3" -> "C1"; "C1:1765.0001:t3" -> "C1:1765.0001"
            return resto.rsplit(":", 1)[0]

        def fica(chave: str, quando) -> bool:
            for pre in ("ok:pend:", "pend:"):   # "Já resolvi": vale enquanto o Claude vir o mesmo pedido
                if chave.startswith(pre):
                    c = seg.get(conversa(chave[len(pre):])) or {}
                    return bool((c.get("analise") or {}).get("pendente_resposta") or c.get("esperando"))
            if chave.startswith(("ok:", "eq:", "as:")):
                return not isinstance(quando, (int, float)) or quando > velho
            for pre in ("tar:", "ag:"):
                if chave.startswith(pre):
                    return conversa(chave[len(pre):]) in seg
            if chave.startswith("local:"):
                return chave in d["pessoais"]
            return True

        def segue(chave: str, quando) -> bool:   # "Fazendo" de algo já concluído ou esquecido há dois meses
            return fica(chave, quando) and quando > time.time() - 60 * 86400 and not (
                chave in d["feitos"] and d["feitos"][chave] < time.time() - 86400)

        feitos = {k: v for k, v in d["feitos"].items() if fica(k, v)}
        andamento = {k: v for k, v in d["andamento"].items() if isinstance(v, (int, float)) and segue(k, v)}
        if len(feitos) == len(d["feitos"]) and len(andamento) == len(d["andamento"]):
            return False
        # dicionários novos, como em dispensar (a janela pode estar lendo os antigos)
        d["feitos"], d["andamento"] = feitos, andamento
        return True

    def evento(self, texto: str, chave: str | None = None):
        with self._lock:
            self.data["eventos"] = (self.data["eventos"] + [{"t": time.time(), "texto": texto, "chave": chave}])[-MAX_EVENTOS:]

    # ---- pendências (sem o Claude) ----
    def _respondeu(self, key: str | None, titulo: str, ts=None):
        """Conta no "Fechar o dia" uma vez por pedido (o mesmo pedido saindo duas vezes no dia conta uma)."""
        d = self._dia()
        if key and any(r.get("key") == key and r.get("ts") == ts for r in d["respondidas"]):
            return
        d["respondidas"] = (d["respondidas"] + [{"titulo": titulo, "t": time.time(), "key": key, "ts": ts}])[-80:]

    def set_pendencias(self, p: dict, respondidas: list | None = None) -> bool:
        """Devolve se a lista mudou (a hora da varredura não conta). Sem mudança, o state.json só é regravado
        a cada 10 min, pelo cache da varredura."""
        with self._lock:
            def sem_hora(x):
                return {k: v for k, v in (x or {}).items() if k not in ("atualizado", "lidas")}
            mudou = bool(respondidas) or sem_hora(p) != sem_hora(self.data.get("pendencias"))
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
                    mudou = True
            self.data["pendencias"] = p
            for r in respondidas or []:
                if isinstance(r, dict):
                    self._respondeu(r.get("key"), r.get("titulo") or "", r.get("ts"))
                else:
                    self._respondeu(None, r)
            if mudou or time.time() - self._pend_gravado > 600:
                self.save()
                self._pend_gravado = time.time()
            return mudou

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
            tirados = [x for x in p.get("voce") or [] if x.get("key") == key]
            p["voce"] = [x for x in p.get("voce") or [] if x.get("key") != key]
            self.data["adiados"].pop(key, None)
            if titulo and tirados:
                self._respondeu(key, titulo, tirados[0].get("ultima_ts"))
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
                    raise ValueError(T("Escolha uma pendência."))
                if ate is None:
                    if adiados.pop(key, None) and key.startswith("pr:"):
                        avisados["adiado:" + key] = time.time()  # "Trazer de volta" também inicia as 48h de revisão
                    continue
                if not isinstance(ate, (int, float)) or not math.isfinite(ate) or ate <= 0:
                    raise ValueError(T("Escolha uma data e hora válidas."))
                pedido = pedidos.get(key, {})
                ts = item.get("ts") or pedido.get("ultima_ts") or pedido.get("ts")
                n = int(item.get("n") or 0)
                if pedido and _pedido_mais_novo(pedido, ts, n):
                    raise ValueError(T("Chegou outra mensagem. Confira o pedido antes de adiar."))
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
            with open(tmp, "w", encoding="utf-8", errors="backslashreplace") as f:
                json.dump(estilo, f, ensure_ascii=False, indent=1)
            sistema.trocar_arquivo(tmp, ESTILO_FILE)

    # ---- preferências, seções do Slack, favoritos ----
    def config(self) -> dict:
        with self._lock:
            return {**CONFIG_PADRAO, **(self.data.get("config") or {})}

    def set_config(self, mudancas: dict):
        with self._lock:
            c = dict(self.data["config"])
            for k, v in (mudancas or {}).items():
                if k in CONFIG_PADRAO:
                    c[k] = v
            if "agente" in (mudancas or {}):
                erro = agentes.validar(c["agente"])
                if erro:
                    raise ValueError(erro)
                c["agente"] = agentes.normalizar(c["agente"])
                # Ao voltar a outro agente, o editor recupera as escolhas dele, inclusive o modelo geral.
                anterior = self.config()["agente"]
                perfis = dict(c.get("perfis_agentes") or {})
                if not agentes.validar(anterior):
                    perfis[anterior["tipo"]] = anterior
                perfis[c["agente"]["tipo"]] = c["agente"]
                c["perfis_agentes"] = perfis
                # A pausa por login ou cota pertence ao agente anterior.
                pausadas = []
                for conversa in self.data["seguidas"].values():
                    if conversa.get("falhas") or conversa.get("falhou_em"):
                        anterior = {k: conversa.pop(k) for k in ("falhas", "falhou_em", "erro_passageiro") if k in conversa}
                        pausadas.append((conversa, anterior))
                try:
                    self._gravar({"config": c, "claude_pausa": None})
                except OSError:
                    for conversa, estado in pausadas:
                        conversa.update(estado)
                    raise
                agentes.configurar(c["agente"])
                idioma.definir_agente(agentes.nome())
            else:
                self.data["config"] = c
                self.save()
            idioma.usar(c.get("idioma"))

    def set_secoes(self, secoes: list[dict]) -> bool:
        with self._lock:
            if secoes == self.data["secoes"]:
                return False
            self.data["secoes"] = secoes
            self.save()
            return True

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
            self.evento(T("{nome} entrou na sua equipe no Fio", nome=nome or uid))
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
            for campo in ("resumo", "entendido"):   # o que o Claude escreveu dela não sai com a varredura
                if campo not in dados and velho.get(campo):
                    dados[campo] = velho[campo]
            self.data["equipe_dados"][uid] = dados
            # nome e foto atualizados na lista
            info = dados.get("info") or {}
            for p in self.data["equipe"]:
                if p["id"] == uid:
                    p["nome"] = info.get("nome") or p["nome"]
                    p["avatar"] = info.get("avatar") or p.get("avatar")

    def promessas_avulsas(self) -> list[dict]:
        """As promessas que o caderno ainda não tem. Acompanhar uma thread não substitui as de outras no mesmo canal, e
        uma mensagem só sua não chama o Claude: até ele ler, a promessa continua valendo pelo que você escreveu."""
        def leu(c: dict, ts) -> bool:
            msgs = c.get("mensagens") or []
            return bool(c.get("analise")) and ts not in (c.get("pendentes") or []) and (
                not msgs or float(ts or 0) < float(msgs[0]["ts"]) or any(m["ts"] == ts for m in msgs))

        with self._lock:
            seguidas = self.data["seguidas"]
            manter = pendencias.promessas_adiadas(self.data)
            avulsas = []
            for p in self.data["pendencias"].get("promessas") or []:
                ch = p.get("channel")
                raiz = p.get("thread_ts") or p.get("ts")
                conversas = [seguidas.get(k) or {} for k in (ch, f"{ch}:{raiz}")]
                if p.get("key") in manter:
                    # Se a leitura não criou tarefa, ainda vale o retorno que a pessoa escolheu.
                    anotada = any((t.get("origem") or {}).get("ts") == p.get("ts")
                                  for c in conversas for campo in ("tarefas", "feitas")
                                  for t in (c.get("analise") or {}).get(campo) or [])
                else:
                    anotada = any(leu(c, p.get("ts")) for c in conversas)
                if not anotada:
                    avulsas.append(p)
            return avulsas

    def snapshot(self) -> dict:
        with self._lock:
            self._dia()
            d = {k: v for k, v in self.data.items() if k not in ("pend_cache", "equipe_cache")}
            d["config"] = {**CONFIG_PADRAO, **(self.data.get("config") or {})}
            d["rotinas"] = {k: rotinas.resumo(r) for k, r in self.data["rotinas"].items()}
            if d["pendencias"].get("promessas"):
                d["pendencias"] = {**d["pendencias"], "promessas": self.promessas_avulsas()}
            return json.loads(json.dumps(d))

    def get(self, k: str) -> dict[str, Any] | None:
        with self._lock:
            c = self.data["seguidas"].get(k)
            return json.loads(json.dumps(c)) if c else None
