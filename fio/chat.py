"""O chat do Fio: qualquer conversa do Slack, ao vivo, sem gastar Claude.

Lê, manda (texto e arquivos), reage, edita, apaga, marca como lida e baixa
arquivos pela sessão do Slack (o agente da página). O histórico do chat fica
em memória. Rascunhos de texto ficam no computador. O Claude só entra quando você clica
("Escrever pra mim", "Resumir").
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import threading
import time
import urllib.request
from typing import Optional

from . import claude, sistema
from .idioma import T

VIVO_A_CADA = 6.0               # segundos entre leituras de uma conversa aberta
MAX_ARQUIVO = 50 * 1024 * 1024  # o mesmo limite que a janela mostra
CACHE_CONVERSAS = 20            # conversas fechadas que o chat guarda na memória (as abertas ficam sempre)
CACHE_IMAGENS = 60_000_000      # imagens guardadas na memória, em bytes (a grande do "Ampliar" chega a 3 MB)

_ROT_MEN = re.compile(r"<@([UW][A-Z0-9]+)(?:\|([^>]*))?>")
_ROT_CH = re.compile(r"<#[CG][A-Z0-9]+(?:\|([^>]*))?>")
_ROT_ESP = re.compile(r"<!(here|channel|everyone)(?:\|[^>]*)?>")
_ROT_SUB = re.compile(r"<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>")
_ROT_DATA = re.compile(r"<!date\^[^|>]*\|([^>]*)>")
_ROT_LINK = re.compile(r"<((?:https?|mailto):[^|>]+)(?:\|([^>]+))?>")


def texto_plano(t: str) -> str:
    """Texto do Slack (com <@U1|Nome>, <url|rótulo>…) em texto simples, para o Claude ler."""
    t = _ROT_MEN.sub(lambda m: "@" + (m.group(2) or "alguém"), t or "")
    t = _ROT_CH.sub(lambda m: "#" + (m.group(1) or "canal"), t)
    t = _ROT_ESP.sub(lambda m: "@" + m.group(1), t)
    t = _ROT_SUB.sub(lambda m: m.group(1) or "@grupo", t)
    t = _ROT_DATA.sub(lambda m: m.group(1), t)
    t = _ROT_LINK.sub(lambda m: m.group(2) or m.group(1), t)
    return t.replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")


def pasta_downloads() -> str:
    teste = os.environ.get("FIO_DOWNLOADS")   # só nos testes
    if teste:
        os.makedirs(teste, exist_ok=True)
        return teste
    return sistema.pasta_downloads()


# no nome escolhido por quem mandou: sem caracteres de controle nem os que invertem o texto (um "…fdp.exe" que
# aparece como "…exe.pdf"), para o aviso e a pasta mostrarem a extensão de verdade
_NOME_INVISIVEL = re.compile(r"[\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")
# no Windows: caracteres que o sistema não aceita no nome (o ":" ainda gravaria num fluxo escondido do arquivo)
_NOME_WINDOWS = re.compile(r'[<>:"/\\|?*]')
_RESERVADO_WINDOWS = re.compile(r"(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?", re.I)


def nome_livre(pasta: str, nome: str, windows: Optional[bool] = None) -> str:
    nome = _NOME_INVISIVEL.sub("", os.path.basename(nome or "")).strip() or "arquivo"
    if sistema.WINDOWS if windows is None else windows:
        nome = _NOME_WINDOWS.sub("_", nome.replace("\\", "/").rsplit("/", 1)[-1]).rstrip(". ") or "arquivo"
        if _RESERVADO_WINDOWS.fullmatch(nome):
            nome = "_" + nome
    base, ext = os.path.splitext(nome)
    alvo, i = os.path.join(pasta, nome), 1
    while os.path.exists(alvo):
        alvo = os.path.join(pasta, f"{base} ({i}){ext}")
        i += 1
    return alvo


INCERTO = T("O Slack demorou para responder. Confira a conversa antes de enviar de novo.")


def talvez_enviou(e: Exception) -> bool:
    """O tempo acabou depois de o pedido sair: a página pode ter mandado mesmo assim (não é "não foi")."""
    return str(e).startswith("timeout em")


def chave_chat(channel: str, thread_ts: Optional[str] = None) -> str:
    """A mesma chave que a janela usa para rascunhos e "ocupado"."""
    return f"t:{channel}:{thread_ts}" if thread_ts else f"c:{channel}"


def _pedido_do_destino(x: dict, ch: str, th: Optional[str]) -> bool:
    """Uma pergunta que pertence a outra thread não participa desta resposta."""
    if x.get("channel") != ch:
        return False
    if not th:
        return not x.get("thread_ts")
    if x.get("tipo") == "mencao":
        return th in {x.get("root"), x.get("thread_ts")}
    return th == x.get("ultima_ts")


class ChatMixin:
    """Misturado na Bridge (usa self._call, self.store, self._me, self.ocupado…)."""

    def _init_chat(self):
        self.emit = lambda nome, dados: None   # o app troca: manda para a janela
        self._abertos: set = set()            # {(channel, thread_ts|None)} abertos na janela agora
        self._chat_cache: dict = {}           # (ch, th) -> {"msgs": [...], "assin": str}
        self._thumbs: dict = {}               # id do arquivo -> data URL (None = não deu)
        self._thumb_falhou: dict = {}         # id -> quando falhou por rede (pede de novo depois de 1 min)
        self._chat_parado = False             # janela escondida: as conversas abertas não são relidas
        self._thumb_fila: list = []
        self._thumb_ev = threading.Event()
        self._usuarios: Optional[list] = None
        self._usuarios_t = 0.0
        self._emojis: Optional[dict] = None
        self._emojis_t = 0.0
        self._resumos: dict = {}
        threading.Thread(target=self._laco_chat, daemon=True).start()
        threading.Thread(target=self._laco_thumbs, daemon=True).start()

    # ---- conexão ----------------------------------------------------------------
    def _slack(self) -> bool:
        if self.cdp and self.cdp._alive and self._me.get("hasToken"):
            return True
        return self._garantir_agente()

    # ---- ler ----------------------------------------------------------------------
    def abrir_chat(self, ch: str, th: Optional[str] = None):
        self._abertos.add((ch, th or None))
        self._ler_chat(ch, th, forcar=True)

    def chat_vivo(self, abertos: list):
        self._abertos = {(a.get("channel"), a.get("thread_ts") or None) for a in abertos or [] if a.get("channel")}

    def chat_visivel(self, visivel: bool):
        """A janela foi para a bandeja (ou voltou). Escondida, o chat não lê o Slack a cada 6 s;
        ao voltar, relê o que está aberto uma vez, na hora."""
        parado = not visivel
        if parado == getattr(self, "_chat_parado", False):
            return
        self._chat_parado = parado
        if visivel and self._abertos:
            threading.Thread(target=self._reler_abertos, daemon=True).start()

    def _reler_abertos(self):
        for ch, th in list(self._abertos):
            try:
                self._ler_chat(ch, th, limite=30, leve=True)
            except Exception:
                pass

    def chat_antigas(self, ch: str, th: Optional[str], antes: str):
        self._ler_chat(ch, th, limite=50, antes=antes, forcar=True)

    def _ler_chat(self, ch: str, th: Optional[str], limite: int = 50, antes: Optional[str] = None,
                  forcar: bool = False, leve: bool = False) -> Optional[dict]:
        if not self._slack():
            self.emit("__chat", {"ok": False, "channel": ch, "thread_ts": th, "error": "slack"})
            return None
        try:
            r = self._call(f"window.__FIO.chat({json.dumps(ch)}, {json.dumps(th)}, {int(limite)}, "
                           f"{json.dumps(antes)}, {json.dumps(leve)})", timeout=45) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:160]}
        if not r.get("ok"):
            if forcar:
                self.emit("__chat", {"ok": False, "channel": ch, "thread_ts": th, "error": r.get("error")})
            return r
        msgs = r.get("mensagens") or []
        if not antes:
            assin = hashlib.md5(json.dumps(msgs[-30:], sort_keys=True, ensure_ascii=False)
                                .encode("utf-8", "backslashreplace")).hexdigest()
            # a usada agora vai para o fim; ficam as abertas na janela e as 20 usadas por último
            # (o Fio aberto a semana inteira não guarda toda thread que já abriu)
            velho = self._chat_cache.pop((ch, th or None), None)
            self._chat_cache[(ch, th or None)] = {"msgs": msgs, "assin": assin}
            abertos = self._abertos
            for chave in [x for x in list(self._chat_cache) if x not in abertos][:-CACHE_CONVERSAS]:
                self._chat_cache.pop(chave, None)
            if velho and velho["assin"] == assin and not forcar:
                return r   # nada mudou: não incomoda a janela
        r["antes"] = antes
        r["leve"] = leve
        self.emit("__chat", r)
        return r

    def _laco_chat(self):
        while not self._stop.is_set():
            time.sleep(VIVO_A_CADA)
            if not getattr(self, "_chat_parado", False):
                self._reler_abertos()

    # ---- imagens --------------------------------------------------------------------
    def pedir_imagens(self, itens: list):
        """A janela pede as miniaturas que está mostrando: [{id, url}]."""
        prontos = {}
        for it in itens or []:
            fid, url = it.get("id"), it.get("url")
            if not fid or not url:
                continue
            if fid in self._thumbs:
                if self._thumbs[fid]:
                    prontos[fid] = self._thumbs[fid]
            elif (fid, url) not in self._thumb_fila and time.time() - self._thumb_falhou.get(fid, 0) > 60:
                self._thumb_fila.append((fid, url))
        if prontos:
            self.emit("__imagens", prontos)
        if self._thumb_fila:
            self._thumb_ev.set()

    def _laco_thumbs(self):
        while not self._stop.is_set():
            self._thumb_ev.wait(10)
            self._thumb_ev.clear()
            lote = {}
            while self._thumb_fila:
                fid, url = self._thumb_fila.pop(0)
                if fid in self._thumbs:
                    continue
                try:
                    r = self._call(f"window.__FIO.imagem({json.dumps(url)}, 3000000)", timeout=30) or {}
                except Exception:
                    r = {}
                erro = str(r.get("error") or "")
                if r.get("ok"):
                    self._thumbs[fid] = lote[fid] = r["dataUrl"]
                elif erro == "grande" or re.fullmatch(r"http 4(?!29)\d\d", erro):
                    self._thumbs[fid] = None      # não vai dar nunca
                else:
                    self._thumb_falhou[fid] = time.time()   # rede, Slack fora: a janela pede de novo depois
                if len(lote) >= 4:
                    self.emit("__imagens", lote)
                    lote = {}
            if lote:
                self.emit("__imagens", lote)
            # até 400 imagens e uns 60 MB: as mais antigas saem primeiro
            total = sum(len(v or "") for v in list(self._thumbs.values()))
            if len(self._thumbs) > 400 or total > CACHE_IMAGENS:
                for k in list(self._thumbs):
                    if len(self._thumbs) <= 280 and total <= CACHE_IMAGENS * 0.7:
                        break
                    total -= len(self._thumbs.pop(k, None) or "")
            if len(self._thumb_falhou) > 400:
                self._thumb_falhou.clear()

    # ---- escrever: pessoas para @menção e emojis do espaço ----------------------------
    def dados_escrita(self):
        if not self._slack():
            # a janela espera uma resposta para poder pedir de novo quando o Slack voltar
            self.emit("__escrita", {"ok": False})
            return
        try:
            if self._usuarios is None or time.time() - self._usuarios_t > 3600:
                r = self._call("window.__FIO.usuarios()", timeout=120) or {}
                if r.get("ok"):
                    self._usuarios, self._usuarios_t = r["usuarios"], time.time()
            # o Fio fica aberto por dias: emojis criados no espaço depois entram na próxima leitura
            if self._emojis is None or time.time() - self._emojis_t > 6 * 3600:
                r = self._call("window.__FIO.emojis()", timeout=60) or {}
                if r.get("ok"):
                    bruto = r.get("emoji") or {}
                    final = {}
                    for nome, v in bruto.items():
                        alvo, n = v, 0
                        while isinstance(alvo, str) and alvo.startswith("alias:") and n < 5:
                            alvo = bruto.get(alvo[6:], alvo); n += 1
                        final[nome] = alvo
                    self._emojis, self._emojis_t = final, time.time()
        except Exception:
            pass
        self.emit("__escrita", {"usuarios": self._usuarios or [], "emojis": self._emojis or {}})

    # ---- mandar -----------------------------------------------------------------------
    def enviar_chat(self, ch: str, th: Optional[str], texto: str, arquivos: list, revisao=None) -> dict:
        texto = (texto or "").strip()
        k = chave_chat(ch, th)
        postando = False   # o pedido que publica a mensagem já saiu
        try:
            if not texto and not arquivos:
                return {"ok": False, "error": T("nada para mandar")}
            if not self._slack():
                return {"ok": False, "error": T("o Slack não está conectado")}
            self._marcar(k, "enviando")
            if not arquivos:
                postando = True
                r = self._call(f"window.__FIO.post({json.dumps(ch)}, {json.dumps(texto)}, {json.dumps(th)})") or {}
            else:
                ids = []
                for a in arquivos:
                    up = self._call(f"window.__FIO.upPedir({json.dumps(a['nome'])}, {int(a['tamanho'])})") or {}
                    if not up.get("ok"):
                        return {"ok": False, "error": T("o Slack recusou {arquivo} ({erro})", arquivo=a["nome"], erro=up.get("error"))}
                    if not self._subir(up["url"], up["id"], a):
                        return {"ok": False, "error": T("não consegui subir {arquivo}", arquivo=a["nome"])}
                    ids.append({"id": up["id"], "title": a["nome"]})
                postando = True
                r = self._call(f"window.__FIO.upConcluir({json.dumps(ids)}, {json.dumps(ch)}, {json.dumps(th)}, "
                               f"{json.dumps(texto)})", timeout=90) or {}
            if r.get("ok"):
                try:
                    self._depois_de_responder(ch, th, revisao)
                except OSError:
                    # O envio já aconteceu. Uma falha ao limpar o estado local não deve sugerir reenvio.
                    r["aviso_local"] = T("Mensagem enviada. Não consegui atualizar os rascunhos deste computador.")
                threading.Thread(target=self._reler_depois, args=(ch, th), daemon=True).start()
            else:
                self.store.evento(T("O Slack não aceitou a mensagem"))   # o motivo, traduzido, vai no aviso da janela
            return r
        except Exception as e:
            if postando and talvez_enviou(e):
                threading.Thread(target=self._reler_depois, args=(ch, th), daemon=True).start()
                return {"ok": False, "incerto": True, "error": INCERTO}
            return {"ok": False, "error": str(e)[:160]}
        finally:
            self._marcar(k, None)
            for a in arquivos or []:
                try:
                    os.remove(a["caminho"])
                except Exception:
                    pass

    def _subir(self, url: str, fid: str, a: dict) -> bool:
        # direto do app: o endereço de envio já é assinado pelo Slack
        try:
            with open(a["caminho"], "rb") as f:
                dados = f.read()
            req = urllib.request.Request(url, data=dados, method="POST",
                                         headers={"Content-Type": a.get("mime") or "application/octet-stream"})
            with urllib.request.urlopen(req, timeout=180) as resp:
                if 200 <= resp.status < 300:
                    return True
        except Exception:
            pass
        # reserva: pela página do Slack, em pedaços
        try:
            with open(a["caminho"], "rb") as f:
                while True:
                    bloco = f.read(512 * 1024)
                    if not bloco:
                        break
                    self._call(f"window.__FIO.upParte({json.dumps(fid)}, "
                               f"{json.dumps(base64.b64encode(bloco).decode())})", timeout=30)
            r = self._call(f"window.__FIO.upSubir({json.dumps(fid)}, {json.dumps(url)}, "
                           f"{json.dumps(a.get('mime'))})", timeout=240) or {}
            return bool(r.get("ok"))
        except Exception:
            return False

    def _reler_depois(self, ch, th):
        time.sleep(0.8)
        self._ler_chat(ch, th, forcar=True)
        if th and (ch, None) in self._abertos:
            self._ler_chat(ch, None, forcar=True)   # o "N respostas" do canal muda

    def _depois_de_responder(self, ch: str, th: Optional[str], revisao=None):
        """Respondeu pelo chat: tira a pendência daqui na hora e apaga o rascunho."""
        k = chave_chat(ch, th)
        self.store.set_rascunho_item(k, None, se_revisao=revisao)
        p = self.store.data.get("pendencias") or {}
        mudou = {"ch": ch, "root": th, "L": None}
        for x in list(p.get("voce") or []):
            if _pedido_do_destino(x, ch, th):
                self.store.tirar_pendencia(x["key"], self._titulo_item(x))
                self.store.evento(T("Você respondeu {nome}", nome=self._titulo_item(x)))
                if x.get("tipo") == "mencao" and not th and x.get("root"):
                    mudou.update(root=x["root"], L=float(x["root"]))   # menção solta respondida no canal
                break
        else:
            nome = next((r.get("label") for r in self.store.data.get("recentes") or [] if r.get("id") == ch), None)
            self.store.evento(T("Você mandou uma mensagem em {nome}", nome=nome or T("uma conversa")))
        self._pendencia_mudou(mudou)
        self.on_change()

    def _pendencia_mudou(self, e: dict):
        """Você respondeu ou reagiu por aqui: a próxima varredura de pendências relê a conversa em vez de usar
        o que guardou dela (que ainda diz que esperam você). Entra no começo da varredura, na thread dela."""
        self.__dict__.setdefault("_pend_mudadas", []).append(e)
        for k in (e["ch"], f"{e['ch']}:{e.get('root')}"):   # acompanhada: a sua resposta em thread não mexe no canal
            if k in self.store.data["seguidas"]:
                self.__dict__.setdefault("_coletar_ja", set()).add(k)
        self.pedir_pendencias()

    # ---- reagir, editar, apagar, marcar como lida ---------------------------------------
    def _acao_msg(self, expr: str, ch: str, th: Optional[str]) -> dict:
        if not self._slack():
            return {"ok": False, "error": T("o Slack não está conectado")}
        try:
            r = self._call(expr) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:160]}
        if r.get("ok"):
            self._ler_chat(ch, th, forcar=True)
        return r

    def reagir(self, ch, ts, nome, tirar, th=None) -> dict:
        r = self._acao_msg(f"window.__FIO.reagir({json.dumps(ch)}, {json.dumps(ts)}, {json.dumps(nome)}, "
                           f"{json.dumps(bool(tirar))})", ch, th)
        if r.get("ok"):
            self._pendencia_mudou({"ch": ch, "root": th or ts, "L": None})   # reagir conta como resposta
        return r

    def editar_msg(self, ch, ts, texto, th=None) -> dict:
        return self._acao_msg(f"window.__FIO.editar({json.dumps(ch)}, {json.dumps(ts)}, {json.dumps(texto)})", ch, th)

    def apagar_msg(self, ch, ts, th=None) -> dict:
        return self._acao_msg(f"window.__FIO.apagar({json.dumps(ch)}, {json.dumps(ts)})", ch, th)

    def marcar_lida(self, ch: str, ts: str):
        if not self._slack():
            return
        try:
            r = self._call(f"window.__FIO.marcarLida({json.dumps(ch)}, {json.dumps(ts)})") or {}
        except Exception:
            return
        if r.get("ok"):
            for c in self.store.data.get("recentes") or []:
                if c.get("id") == ch and float(c.get("latest") or 0) <= float(ts):
                    c["unread"], c["mentions"] = False, 0
            self.on_change()

    # ---- baixar um arquivo para a pasta Downloads ------------------------------------------
    def baixar(self, url: str, nome: str) -> dict:
        if not url:
            return {"ok": False, "error": T("arquivo sem endereço")}
        if not self._slack():
            return {"ok": False, "error": T("o Slack não está conectado")}
        alvo = nome_livre(pasta_downloads(), nome)
        parcial = alvo + ".parcial"
        try:
            self.cdp.call("Network.enable", {"maxTotalBufferSize": 0, "maxResourceBufferSize": 0})
            fr = self.cdp.call("Page.getFrameTree")["frameTree"]["frame"]["id"]
            res = self.cdp.call("Network.loadNetworkResource", {
                "frameId": fr, "url": url, "options": {"disableCache": False, "includeCredentials": True},
            }, timeout=60).get("resource", {})
            if not res.get("success") or not res.get("stream"):
                return {"ok": False, "error": res.get("netErrorName") or f"http {res.get('httpStatusCode')}"}
            with open(parcial, "wb") as f:
                while True:
                    c = self.cdp.call("IO.read", {"handle": res["stream"], "size": 1 << 20}, timeout=60)
                    d = c.get("data", "")
                    f.write(base64.b64decode(d) if c.get("base64Encoded") else d.encode("utf-8"))
                    if c.get("eof"):
                        break
            self.cdp.call("IO.close", {"handle": res["stream"]})
            sistema.trocar_arquivo(parcial, alvo)
            sistema.marcar_da_internet(alvo)   # no Windows, o aviso de arquivo da internet ao abrir
            return {"ok": True, "caminho": alvo, "nome": os.path.basename(alvo)}
        except Exception as e:
            try:
                os.remove(parcial)
            except Exception:
                pass
            return {"ok": False, "error": str(e)[:160]}
        finally:
            try:
                self.cdp.call("Network.disable")
            except Exception:
                pass

    # ---- Claude, só por clique ------------------------------------------------------------
    def _msgs_para_claude(self, ch, th, *, atualizar=False) -> list[dict]:
        c = self._chat_cache.get((ch, th or None))
        if not c or atualizar:
            r = self._ler_chat(ch, th, forcar=False, leve=atualizar) or {}
            msgs = r.get("mensagens") or []
        else:
            msgs = c["msgs"]
        out = []
        for m in msgs:
            if m.get("sistema"):
                continue
            t = texto_plano(m.get("text", ""))
            arqs = [a.get("nome") for a in m.get("arquivos") or [] if a.get("nome")]
            if arqs:
                t += ("\n" if t else "") + "[arquivos: " + ", ".join(arqs) + "]"
            out.append({"ts": m["ts"], "userName": m.get("userName"), "text": t, "eu": m.get("eu"),
                        "thread_ts": None})
        return out

    def _rotulo_chat(self, ch, th) -> str:
        nome = next((r.get("label") for r in self.store.data.get("recentes") or [] if r.get("id") == ch), None) or ch
        return nome + (" (uma thread)" if th else "")

    def _pergunta_aberta(self, ch, th) -> Optional[str]:
        c = self.store.data["seguidas"].get(f"{ch}:{th}" if th else ch)
        a = (c or {}).get("analise") or {}
        if (c or {}).get("esperando"):   # chegou depois da última leitura do Claude
            return texto_plano(c["esperando"].get("texto") or "")
        if a.get("pendente_resposta") and a.get("pergunta"):
            return a["pergunta"]
        for x in (self.store.data.get("pendencias") or {}).get("voce") or []:
            if _pedido_do_destino(x, ch, th):
                return texto_plano(x.get("texto") or "")
        return None

    def rascunhar_chat(self, ch: str, th: Optional[str], instrucao: Optional[str] = None, rascunho: str = "",
                       revisao=None):
        k = chave_chat(ch, th)
        self._marcar(k, "escrevendo")
        try:
            msgs = self._msgs_para_claude(ch, th)
            rotulo = self._rotulo_chat(ch, th)
            if instrucao:
                r = claude.reescrever(self._nome(), rotulo, msgs, rascunho, instrucao)
            else:
                r = claude.rascunhar(self._nome(), rotulo, msgs, self._pergunta_aberta(ch, th))
            if r.get("texto"):
                if not self.store.set_rascunho_item(k, r["texto"], do_claude=True, se_revisao=revisao):
                    self.store.evento(T("Mantive sua edição mais recente no rascunho."))
            else:
                self.store.evento(T("O Claude não conseguiu escrever: {motivo}", motivo=claude.explicar(r.get("_erro") or "")))
        finally:
            self._marcar(k, None)

    def resumir_chat(self, ch: str, th: Optional[str]):
        k = chave_chat(ch, th)
        self._marcar(k, "resumindo")
        try:
            msgs = self._msgs_para_claude(ch, th)
            r = claude.perguntar(self._nome(), self._rotulo_chat(ch, th), msgs, None, [],
                                 "Resuma esta conversa em poucos tópicos curtos: o que foi decidido, o que está "
                                 "pendente e o que esperam de mim (se esperam algo).", funcao="resumos")
            erro = r.get("_erro") and T("Não consegui resumir agora: {motivo}.", motivo=claude.explicar(r["_erro"]))
            self._resumos.pop(k, None)
            self._resumos[k] = {"texto": r.get("texto") or "", "erro": erro, "t": time.time()}
            for velho in list(self._resumos)[:-CACHE_CONVERSAS]:   # só os últimos ficam na memória
                self._resumos.pop(velho, None)
            self.emit("__resumo", {"chave": k, **self._resumos[k]})
        finally:
            self._marcar(k, None)
