"""Extras do Fio, sem Claude: buscar em todas as mensagens, agendar envio, respostas prontas
e "me lembre se ninguém responder". Misturado na Bridge (usa self._call, self.store, self.emit…)."""
from __future__ import annotations

import datetime as dt
import json
import threading
import time
import uuid
from typing import Optional

from .chat import chave_chat, talvez_enviou
from .idioma import T, dia_mes


# a mensagem (ou a conversa) não existe mais para você: o lembrete não tem como valer
_SUMIU = {"thread_not_found", "message_not_found", "channel_not_found", "not_in_channel", "is_archived"}


class ExtrasMixin:
    # ---- busca ------------------------------------------------------------------
    def buscar(self, q: str, pagina: int = 1):
        q = (q or "").strip()
        if not q:
            return
        if not self._slack():
            self.emit("__busca", {"q": q, "ok": False, "error": T("o Slack não está conectado")})
            return
        try:
            r = self._call(f"window.__FIO.buscar({json.dumps(q)}, {int(pagina or 1)})", timeout=45) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:160]}
        if r.get("ok"):
            r["itens"] = self._preparar(r.get("itens") or [])
        self.emit("__busca", {"q": q, "pagina": int(pagina or 1), **r})

    # ---- agendar envio ---------------------------------------------------------------
    def agendar(self, ch: str, th: Optional[str], texto: str, quando: float, revisao=None, exibicao=None) -> dict:
        texto = (texto or "").strip()
        if not texto:
            return {"ok": False, "error": T("nada para mandar")}
        if quando < time.time() + 60:
            return {"ok": False, "error": T("escolha um horário daqui a pelo menos 1 minuto")}
        if not self._slack():
            return {"ok": False, "error": T("o Slack não está conectado")}
        try:
            r = self._call(f"window.__FIO.agendar({json.dumps(ch)}, {json.dumps(texto)}, {float(quando)}, "
                           f"{json.dumps(th)})", timeout=30) or {}
        except Exception as e:
            if talvez_enviou(e):
                # o tempo acabou, mas o Slack pode ter agendado: "não foi" levaria a agendar duas vezes.
                # A página ainda pode estar tentando (espera do limite do Slack): relê as agendadas depois disso
                for espera in (10, 60):
                    t = threading.Timer(espera, self.agendadas)
                    t.daemon = True
                    t.start()
                return {"ok": False, "incerto": True,
                        "error": T("O Slack demorou para responder. Em um minuto, confira as mensagens agendadas "
                                 "antes de agendar de novo.")}
            r = {"ok": False, "error": str(e)[:160]}
        if r.get("ok"):
            if revisao is not None:
                try:
                    self.store.set_rascunho_item(chave_chat(ch, th), None, se_revisao=revisao)
                except OSError:
                    r["aviso_local"] = T("Mensagem agendada. Não consegui limpar o rascunho deste computador.")
            d = dt.datetime.fromtimestamp(quando)
            self.store.evento(T("Mensagem agendada para {quando}", quando=f"{dia_mes(d)} {d:%H:%M}"))
            if r.get("id"):
                item = {"id": r["id"], "channel": ch, "thread_ts": th, "text": exibicao or texto,
                        "post_at": r.get("post_at") or quando}
                try:
                    self.store.confirmar_agendamento(r["id"], item)
                except OSError:
                    r["aviso_local"] = T("Mensagem agendada. Não consegui gravar a alteração no computador.")
                self.on_change()
            else:
                self.agendadas()
        return r

    def agendadas(self):
        anterior = self.store.data["agendadas"]
        if not self._slack():
            return
        try:
            r = self._call("window.__FIO.agendadas()", timeout=30) or {}
        except Exception:
            return
        if r.get("ok"):
            itens = r.get("itens") or []
            for x in itens:
                x["text"] = self._preparar([{"text": x.get("text", "")}])[0]["text"]
            if self.store.sincronizar_agendadas(anterior, itens):
                self.on_change()

    def desagendar(self, ch: str, mid: str) -> dict:
        try:
            r = self._call(f"window.__FIO.desagendar({json.dumps(ch)}, {json.dumps(mid)})", timeout=30) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:160]}
        if r.get("ok"):
            try:
                self.store.confirmar_agendamento(mid)
            except OSError:
                r["aviso_local"] = T("Envio cancelado. Não consegui gravar a alteração no computador.")
            self.on_change()
        return r

    # ---- "me lembre se ninguém responder" -------------------------------------------
    def cobrar(self, ch: str, ts: str, th: Optional[str], ate: float, texto: str, onde: str = "",
               avisado=None, inconclusivo=False):
        x = {"channel": ch, "ts": ts, "thread_ts": th, "ate": float(ate), "texto": (texto or "")[:200],
             "onde": onde, "criado": time.time()}
        if avisado:  # desfazer a remoção de um lembrete que já avisou
            x.update(avisado=avisado, inconclusivo=bool(inconclusivo))
        self.store.gravar_cobranca(f"{ch}:{ts}", x)
        self.on_change()

    def descobrar(self, key: str):
        self.store.gravar_cobranca(key, None)
        self.on_change()

    def _responderam(self, x: dict) -> tuple[bool, Optional[str]]:
        """Em grupos e DMs confira também a conversa. Uma falha não confirma silêncio."""
        ch, ts = x["channel"], x["ts"]
        tipo = next((c.get("tipo") for c in self.store.data.get("recentes") or [] if c.get("id") == ch),
                    "dm" if ch.startswith("D") else None)
        consultas = [(x.get("thread_ts") or ts, None, 100)]
        if not x.get("thread_ts") and tipo in ("dm", "grupo"):
            consultas.append((None, ts, 20))
        me = self._me.get("userId")
        for raiz, desde, limite in consultas:
            try:
                r = self._call(f"window.__FIO.ler({json.dumps(ch)}, {json.dumps(raiz)}, "
                               f"{json.dumps(desde)}, {limite})", timeout=30) or {}
            except Exception:
                return False, "sem Slack"
            if not r.get("ok"):
                return False, r.get("error") or T("falha de leitura")
            if any(m.get("user") and m["user"] != me and not m.get("bot") and float(m["ts"]) > float(ts)
                   for m in r.get("messages") or []):
                return True, None
        return False, None

    def _ver_cobrancas(self) -> bool:
        """Na hora marcada, avise uma vez. Dê tempo de reconectar se a leitura falhar."""
        agora = time.time()
        mudou = False
        for key, x in list(self.store.data.get("cobrar", {}).items()):
            if x.get("avisado"):
                if agora - x["avisado"] > 3 * 86400:
                    mudou |= self.store.gravar_cobranca(key, None, x)
                continue
            if x.get("ate", 0) > agora or agora - float(x.get("tentou") or 0) < 60:
                continue
            resposta, erro = self._responderam(x)
            if resposta or erro in _SUMIU:
                if self.store.gravar_cobranca(key, None, x):
                    mudou = True
                    evento = T("Responderam") if resposta else T("Lembrete cancelado porque a mensagem não está disponível")
                    self.store.evento(evento + " · " + (x.get("texto") or "")[:60])
                continue
            falhas = int(x.get("falhas") or 0) + 1
            if erro and falhas < 5:
                mudou |= self.store.gravar_cobranca(key, dict(x, tentou=agora, falhas=falhas), x)
                continue
            if not self.store.gravar_cobranca(key, dict(x, avisado=agora, inconclusivo=bool(erro)), x):
                continue
            mudou = True
            titulo = T("Confira se responderam") if erro else T("Ninguém respondeu ainda")
            self._notificar(titulo, (x.get("texto") or "")[:100] + (f" · {x['onde']}" if x.get("onde") else ""),
                            "cobrar", abrir=f"{x['channel']}:{x['thread_ts']}" if x.get("thread_ts") else x["channel"])
            self.store.evento(titulo + " · " + (x.get("texto") or "")[:60])
        return mudou

    def abrir_dm(self, uid: str) -> dict:
        """A DM com alguém que ainda não aparece nas recentes (só pega o id da conversa)."""
        try:
            r = self._call(f"window.__FIO.dmCom({json.dumps(uid)})", timeout=20) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:120]}
        return {"acao": "abrir_dm", "uid": uid, **r}


def nova_pronta(titulo: str, texto: str) -> dict:
    return {"id": uuid.uuid4().hex[:8], "titulo": (titulo or texto or "")[:60].strip(), "texto": (texto or "")[:4000]}
