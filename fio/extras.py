"""Extras do Fio, sem Claude: buscar em todas as mensagens, agendar envio, respostas prontas
e "me lembre se ninguém responder". Misturado na Bridge (usa self._call, self.store, self.emit…)."""
from __future__ import annotations

import json
import time
import uuid
from typing import Optional


# a mensagem (ou a conversa) não existe mais para você: o lembrete não tem como valer
_SUMIU = {"thread_not_found", "message_not_found", "channel_not_found", "not_in_channel", "is_archived"}


class ExtrasMixin:
    # ---- busca ------------------------------------------------------------------
    def buscar(self, q: str, pagina: int = 1):
        q = (q or "").strip()
        if not q:
            return
        if not self._slack():
            self.emit("__busca", {"q": q, "ok": False, "error": "o Slack não está conectado"})
            return
        try:
            r = self._call(f"window.__FIO.buscar({json.dumps(q)}, {int(pagina or 1)})", timeout=45) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:160]}
        if r.get("ok"):
            r["itens"] = self._preparar(r.get("itens") or [])
        self.emit("__busca", {"q": q, "pagina": int(pagina or 1), **r})

    # ---- agendar envio ---------------------------------------------------------------
    def agendar(self, ch: str, th: Optional[str], texto: str, quando: float) -> dict:
        texto = (texto or "").strip()
        if not texto:
            return {"ok": False, "error": "nada para mandar"}
        if quando < time.time() + 60:
            return {"ok": False, "error": "escolha um horário daqui a pelo menos 1 minuto"}
        if not self._slack():
            return {"ok": False, "error": "o Slack não está conectado"}
        try:
            r = self._call(f"window.__FIO.agendar({json.dumps(ch)}, {json.dumps(texto)}, {float(quando)}, "
                           f"{json.dumps(th)})", timeout=30) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:160]}
        if r.get("ok"):
            self.store.evento("Mensagem agendada para " + time.strftime("%d/%m %H:%M", time.localtime(quando)))
            self.agendadas()
        return r

    def agendadas(self):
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
            self.store.data["agendadas"] = {"itens": itens, "t": time.time()}
            self.on_change()

    def desagendar(self, ch: str, mid: str) -> dict:
        try:
            r = self._call(f"window.__FIO.desagendar({json.dumps(ch)}, {json.dumps(mid)})", timeout=30) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:160]}
        if r.get("ok"):
            ag = self.store.data.get("agendadas") or {}
            ag["itens"] = [x for x in ag.get("itens") or [] if x.get("id") != mid]
            self.store.data["agendadas"] = ag
            self.on_change()
        return r

    # ---- "me lembre se ninguém responder" -------------------------------------------
    def cobrar(self, ch: str, ts: str, th: Optional[str], ate: float, texto: str, onde: str = ""):
        d = self.store.data.setdefault("cobrar", {})
        d[f"{ch}:{ts}"] = {"channel": ch, "ts": ts, "thread_ts": th, "ate": float(ate),
                           "texto": (texto or "")[:200], "onde": onde, "criado": time.time()}
        self.store.save()
        self.on_change()

    def descobrar(self, key: str):
        (self.store.data.setdefault("cobrar", {})).pop(key, None)
        self.store.save()
        self.on_change()

    def _ver_cobrancas(self) -> bool:
        """Na hora marcada: se ninguém respondeu, avisa (é um lembrete que você pediu). Se responderam, some."""
        d = self.store.data.setdefault("cobrar", {})
        agora = time.time()
        mudou = False
        for key, x in list(d.items()):
            if x.get("avisado") or x.get("ate", 0) > agora:
                if x.get("avisado") and agora - x["avisado"] > 3 * 86400:
                    d.pop(key, None)
                    mudou = True
                continue
            if agora - float(x.get("tentou") or 0) < 60:
                continue
            raiz = x.get("thread_ts") or x["ts"]
            try:
                r = self._call(f"window.__FIO.ler({json.dumps(x['channel'])}, {json.dumps(raiz)}, null, 100)",
                               timeout=30) or {}
            except Exception:
                r = {"ok": False, "error": "sem Slack"}
            if not r.get("ok"):
                x["tentou"], x["falhas"] = agora, int(x.get("falhas") or 0) + 1
                mudou = True
                if r.get("error") in _SUMIU:
                    d.pop(key, None)
                    self.store.evento("Lembrete cancelado: a mensagem não está mais lá — " + (x.get("texto") or "")[:50])
                elif x["falhas"] >= 5:
                    # não deu para conferir: lembra assim mesmo (foi você que pediu)
                    x["avisado"] = agora
                    self._notificar("Lembrete: confira se responderam", (x.get("texto") or "")[:100]
                                    + (f" · {x['onde']}" if x.get("onde") else ""), "cobrar",
                                    abrir=f"{x['channel']}:{x['thread_ts']}" if x.get("thread_ts") else x["channel"])
                continue
            me = self._me.get("userId")
            respostas = [m for m in r.get("messages") or [] if m.get("user") != me and not m.get("bot")
                         and float(m["ts"]) > float(x["ts"])]
            tipo = next((c.get("tipo") for c in self.store.data.get("recentes") or [] if c.get("id") == x["channel"]),
                        "dm" if x["channel"].startswith("D") else None)
            if not respostas and not x.get("thread_ts") and tipo in ("dm", "grupo"):
                # DM ou grupo: vale resposta solta na conversa também
                try:
                    r2 = self._call(f"window.__FIO.ler({json.dumps(x['channel'])}, null, {json.dumps(x['ts'])}, 20)",
                                    timeout=30) or {}
                    respostas = [m for m in r2.get("messages") or [] if m.get("user") != me and not m.get("bot")]
                except Exception:
                    pass
            if respostas:
                d.pop(key, None)
                self.store.evento("Responderam: " + (x.get("texto") or "")[:60])
            else:
                x["avisado"] = agora
                self._notificar("Ninguém respondeu ainda", f"{(x.get('texto') or '')[:100]}"
                                + (f" · {x['onde']}" if x.get("onde") else ""), "cobrar",
                                abrir=f"{x['channel']}:{x['thread_ts']}" if x.get("thread_ts") else x["channel"])
                self.store.evento("Ninguém respondeu: " + (x.get("texto") or "")[:60])
            mudou = True
        if mudou:
            self.store.save()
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
