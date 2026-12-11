#!/usr/bin/env python3
"""Um Slack de mentira para testar o Fio sem a conta real dele.

Serve uma página que imita a estrutura do cliente web do Slack (o
`localConfig_v2` no localStorage, com time/usuário/token, e um DOM de mensagens)
e responde às chamadas `/api/*` que o leitor do Fio usa, com dados de roteiro.

Rodar:  python3 server.py [porta]   (padrão 8777)
"""
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8777
NOW = time.time()

ME = {"id": "U0ME001", "name": "lucas", "real_name": "Lucas Lomiento"}
USERS = {
    "U0ME001": ME,
    "U0ANA01": {"id": "U0ANA01", "name": "ana", "real_name": "Ana Prado"},
    "U0RUI01": {"id": "U0RUI01", "name": "rui", "real_name": "Rui Campos"},
    "U0BIA01": {"id": "U0BIA01", "name": "bia", "real_name": "Bia Nunes"},
}
CHANNELS = {
    "C0AURO1": {"id": "C0AURO1", "name": "proj-aurora", "is_member": True},
    "C0SALES": {"id": "C0SALES", "name": "sales-system", "is_member": True},
    "C0GERAL": {"id": "C0GERAL", "name": "geral", "is_member": True},
    "D0ANA01": {"id": "D0ANA01", "is_im": True, "user": "U0ANA01"},
    "D0RUI01": {"id": "D0RUI01", "is_im": True, "user": "U0RUI01"},
    "D0BIA01": {"id": "D0BIA01", "is_im": True, "user": "U0BIA01"},
    "G0GRUPO1": {"id": "G0GRUPO1", "is_mpim": True, "name": "mpdm-ana--bia--lucas-1"},
}


def canal_busca(ch):
    """Como a busca do Slack descreve a conversa de uma mensagem."""
    c = CHANNELS[ch]
    if c.get("is_im"):
        return {"id": ch, "is_im": True, "name": c["user"]}
    if c.get("is_mpim"):
        return {"id": ch, "is_mpim": True, "name": c["name"]}
    return {"id": ch, "name": c["name"]}


def m(ts_offset, user, text, channel, thread=None):
    x = {"type": "message", "ts": f"{NOW + ts_offset:.6f}", "user": user,
         "text": text, "channel": channel}
    if thread is not None:
        x["thread_ts"] = f"{NOW + thread:.6f}"
    return x


# roteiro: conversas com coisas que o Claude deve destacar
HISTORY = {
    "C0AURO1": [
        m(-7200, "U0ANA01", "Pessoal, a migração do GitBook da Aurora trava na sexta.", "C0AURO1"),
        m(-3600, "U0RUI01", "<@U0ME001> consegue revisar a seção de onboarding até quinta 17h? É bloqueante pro deploy.", "C0AURO1"),
        m(-1800, "U0ANA01", "boa. <@U0ME001> manda o link quando terminar 🙏", "C0AURO1"),
    ],
    "C0SALES": [
        m(-5400, "U0BIA01", "Subi a fase 8 do dashboard. Falta alguém rodar o db/23.", "C0SALES"),
        m(-900, "U0BIA01", "<@U0ME001> você consegue rodar o db/23 hoje? Senão a budget page não abre.", "C0SALES"),
    ],
    "C0GERAL": [
        m(-600, "U0RUI01", "Reunião de planning amanhã 10h, todo mundo.", "C0GERAL"),
        m(-300, "U0BIA01", "<@U0ME001> lembra de olhar o PR #13 do Norte quando puder 🙏", "C0GERAL"),
    ],
    "D0ANA01": [
        m(-200, "U0ANA01", "oi! <@U0ME001> você me manda o orçamento do GitBook até amanhã?", "D0ANA01"),
    ],
}
# conversas antigas (dias atrás) com respostas "minhas": o Fio aprende o jeito de escrever com elas
ANTIGAS = [
    ("D0ANA01", -3*86400, "U0ANA01", "Lucas, consegue me mandar o relatório da migração hoje?"),
    ("D0ANA01", -3*86400+120, "U0ME001", "opa, consigo sim\nte mando até umas 17h blz?"),
    ("D0ANA01", -3*86400+400, "U0ANA01", "perfeito, obrigada!"),
    ("D0ANA01", -3*86400+460, "U0ME001", "tmj 👍"),
    ("C0GERAL", -2*86400, "U0RUI01", "alguém sabe se o deploy de ontem subiu?"),
    ("C0GERAL", -2*86400+300, "U0ME001", "subiu sim, conferi agora cedo"),
    ("C0AURO1", -2*86400+600, "U0ANA01", "<@U0ME001> o cliente pediu pra trocar a ordem das seções, dá pra fazer até sexta?"),
    ("C0AURO1", -2*86400+700, "U0ME001", "dá sim, sem stress\nsó preciso que ele confirme qual seção vai primeiro, pode perguntar pra ele?"),
    ("C0SALES", -86400, "U0BIA01", "Lucas, você viu o erro no dashboard de ontem?"),
    ("C0SALES", -86400+200, "U0ME001", "vi sim, já to olhando\nera o filtro de datas, subo a correção hoje ainda"),
    ("C0SALES", -86400+900, "U0BIA01", "show, valeu!"),
    ("C0SALES", -86400+960, "U0ME001", "show, qualquer coisa me chama"),
    ("D0ANA01", -5*86400, "U0ANA01", "Hi Lucas! Could you share the GitBook import status with the client?"),
    ("D0ANA01", -5*86400+300, "U0ME001", "Hi! sure, I'll send them a quick update today 👍"),
    ("C0GERAL", -4*86400, "U0BIA01", "pessoal, quem consegue cobrir a daily amanhã?"),
    ("C0GERAL", -4*86400+200, "U0ME001", "eu cubro, pode deixar"),
    ("C0AURO1", -4*86400+500, "U0RUI01", "<@U0ME001> revisou o PR do importador?"),
    ("C0AURO1", -4*86400+800, "U0ME001", "ainda não 😅 olho depois do almoço e te falo"),
    ("C0SALES", -3*86400+100, "U0BIA01", "Lucas, dá pra adiantar a fase 7 pra essa semana?"),
    ("C0SALES", -3*86400+300, "U0ME001", "essa semana fica apertado\nconsigo segunda que vem, pode ser?"),
    ("D0ANA01", -6*86400, "U0ANA01", "bom dia! tudo certo pra call com o cliente às 15h?"),
    ("D0ANA01", -6*86400+90, "U0ME001", "bom dia!! tudo certo sim"),
    ("C0GERAL", -6*86400+400, "U0RUI01", "subi as credenciais novas no 1password"),
    ("C0GERAL", -6*86400+500, "U0ME001", "valeu Rui 🙏"),
]
for ch, off, u, txt in ANTIGAS:
    HISTORY.setdefault(ch, []).insert(0, m(off, u, txt, ch))
for ch in HISTORY:
    HISTORY[ch].sort(key=lambda x: float(x["ts"]))

# pendências (o Fio descobre sem o Claude): quem está esperando quem
PENDENCIAS = [
    # Rui pediu ontem, você prometeu "amanhã até as 16h" (= hoje), e ele cobrou duas vezes hoje
    ("D0RUI01", -26*3600, "U0RUI01", "Lucas, pode me passar o acesso do staging amanhã?"),
    ("D0RUI01", -25*3600, "U0ME001", "passo sim, te mando amanhã até as 16h blz?"),
    ("D0RUI01", -3*3600, "U0RUI01", "e aí, conseguiu o acesso?"),
    ("D0RUI01", -3*3600+40, "U0RUI01", "é pro hotfix"),
    ("D0RUI01", -3600, "U0RUI01", "preciso pra subir o hotfix ainda hoje 🙏"),
    # você perguntou à Bia e ela não respondeu (esperando dos outros)
    ("D0BIA01", -6*3600, "U0BIA01", "subi o fix do filtro"),
    ("D0BIA01", -2*3600, "U0ME001", "boa! já dá pra testar no staging?"),
    # grupo: pergunta no ar
    ("G0GRUPO1", -40*60, "U0ANA01", "alguém viu o contrato novo da Aurora?"),
    # sua pergunta ao Rui num canal, sem resposta
    ("C0AURO1", -4*3600, "U0ME001", "<@U0RUI01> consegue revisar o PR #12 hoje?"),
]
for ch, off, u, txt in PENDENCIAS:
    HISTORY.setdefault(ch, []).append(m(off, u, txt, ch))
# marcação que você já agradeceu com uma reação: não está esperando você
_r = m(-20*3600, "U0RUI01", "<@U0ME001> valeu pela ajuda no deploy ontem!", "C0GERAL")
_r["reactions"] = [{"name": "pray", "users": ["U0ME001"], "count": 1}]
HISTORY["C0GERAL"].append(_r)
for ch in HISTORY:
    HISTORY[ch].sort(key=lambda x: float(x["ts"]))

# threads (como no Slack real: o pai fica no histórico com reply_count/latest_reply,
# as respostas só saem em conversations.replies)
THREADS = {
    ("C0SALES", next(x["ts"] for x in HISTORY["C0SALES"] if "fase 8" in x["text"])): [
        m(-5000, "U0RUI01", "rodo eu se o <@U0ME001> não puder", "C0SALES", thread=-5400),
        m(-700, "U0BIA01", "<@U0ME001> fechou? preciso do db/23 antes das 18h", "C0SALES", thread=-5400),
    ],
}
for (ch, pts), reps in THREADS.items():
    pai = next(x for x in HISTORY[ch] if x["ts"] == pts)
    pai["thread_ts"] = pts
    pai["reply_count"] = len(reps)
    pai["latest_reply"] = reps[-1]["ts"]


# ---- arquivos, reações, apps e seções (o chat completo do Fio) ---------------------------
import struct
import zlib


def png(w, h, cor1, cor2, faixas=()):
    """Um PNG simples (degradê com faixas), sem depender de biblioteca."""
    linhas = []
    for y in range(h):
        t = y / max(1, h - 1)
        base = bytes(int(a + (b - a) * t) for a, b in zip(cor1, cor2))
        row = bytearray(base * w)
        for (y0, y1, x0, x1, c) in faixas:
            if y0 <= y < y1:
                row[x0 * 3:x1 * 3] = bytes(c) * (x1 - x0)
        linhas.append(b"\x00" + bytes(row))
    raw = zlib.compress(b"".join(linhas), 6)
    def chunk(tag, dados):
        return struct.pack(">I", len(dados)) + tag + dados + struct.pack(">I", zlib.crc32(tag + dados) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", raw) + chunk(b"IEND", b""))


ARQUIVOS = {
    "tela-onboarding.png": png(960, 600, (36, 41, 56), (18, 20, 28), [
        (0, 56, 0, 960, (52, 58, 78)), (90, 120, 60, 520, (120, 160, 230)), (140, 160, 60, 760, (90, 96, 116)),
        (172, 192, 60, 700, (90, 96, 116)), (230, 420, 60, 900, (44, 50, 68)), (460, 500, 60, 260, (153, 211, 153))]),
    "fluxo-importador.png": png(720, 720, (240, 236, 226), (214, 208, 196), [
        (80, 180, 80, 640, (226, 222, 186)), (260, 360, 80, 340, (138, 180, 224)), (260, 360, 380, 640, (224, 138, 138)),
        (440, 540, 80, 640, (153, 211, 153))]),
    "parrot.png": png(64, 64, (230, 90, 120), (90, 200, 120)),
    "contrato-aurora.pdf": b"%PDF-1.4\n% contrato de mentira para o teste do Fio\n" + b"0" * 182000,
    "orcamento-gitbook.xlsx": b"PK\x03\x04" + b"1" * 48200,
}


def arquivo(fid, nome, titulo, mime, tipo, w=None, h=None):
    url = f"http://127.0.0.1:{PORT}/files/{nome}"
    f = {"id": fid, "name": nome, "title": titulo, "mimetype": mime, "filetype": tipo,
         "size": len(ARQUIVOS.get(nome, b"")), "url_private": url, "url_private_download": url + "?download=1",
         "permalink": f"http://127.0.0.1:{PORT}/files/U0ANA01/{fid}/{nome}"}
    if mime.startswith("image/"):
        f.update({"thumb_480": url, "thumb_480_w": min(480, w), "thumb_480_h": int(h * min(480, w) / w),
                  "original_w": w, "original_h": h})
    return f


def _msg_com(ch, off, user, text, **extra):
    x = m(off, user, text, ch); x.update(extra)
    HISTORY.setdefault(ch, []).append(x)
    return x


_msg_com("C0AURO1", -3300, "U0ANA01", "Tela nova do onboarding, como ficou no staging:",
         files=[arquivo("F0IMG01", "tela-onboarding.png", "tela-onboarding.png", "image/png", "png", 960, 600)],
         reactions=[{"name": "fire", "users": ["U0RUI01", "U0BIA01"], "count": 2},
                    {"name": "+1", "users": ["U0ME001"], "count": 1}])
_msg_com("C0AURO1", -3000, "U0RUI01", "Contrato assinado e o fluxo do importador, pra referência",
         files=[arquivo("F0PDF01", "contrato-aurora.pdf", "Contrato Aurora 2027.pdf", "application/pdf", "pdf"),
                arquivo("F0IMG02", "fluxo-importador.png", "fluxo-importador.png", "image/png", "png", 720, 720)])
_msg_com("C0AURO1", -2500, "U0BIA01", "", subtype="channel_join")
_msg_com("C0AURO1", -2400, None, "", subtype="bot_message", bot_id="B0GH", username="GitHub",
         attachments=[{"title": "PR #12 · importador: corrige links relativos", "title_link": "https://github.com/",
                       "text": "Aprovado por Rui Campos · 3 arquivos alterados", "service_name": "GitHub"}])
_e = _msg_com("C0AURO1", -2100, "U0RUI01", "Lembrando: deploy na sexta às 10h :partyparrot:", edited={"user": "U0RUI01"},
              reactions=[{"name": "partyparrot", "users": ["U0ANA01"], "count": 1}])
_msg_com("D0ANA01", -150, "U0ANA01", "segue a planilha do orçamento que o cliente mandou",
         files=[arquivo("F0XLS01", "orcamento-gitbook.xlsx", "orcamento-gitbook.xlsx",
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx")])
for ch in HISTORY:
    HISTORY[ch].sort(key=lambda x: float(x["ts"]))
USERS["U0ANA01"]["profile"] = {"display_name": "ana"}
EMOJIS = {"partyparrot": f"http://127.0.0.1:{PORT}/files/parrot.png", "shipit": "alias:rocket"}
SECOES = [
    {"channel_section_id": "S0PROJ", "name": "Projetos", "type": "standard", "emoji": "rocket",
     "channel_ids_page": {"channel_ids": ["C0AURO1", "C0SALES"]}, "next_channel_section_id": "S0CANAIS"},
    {"channel_section_id": "S0CANAIS", "name": "", "type": "channels", "next_channel_section_id": "S0DMS"},
    {"channel_section_id": "S0DMS", "name": "", "type": "direct_messages", "next_channel_section_id": None},
]
INFO = {
    "C0AURO1": {"topic": {"value": "Migração do GitBook da Aurora · deploy sexta"},
                "purpose": {"value": "Tudo do projeto Aurora"}, "num_members": 4, "created": NOW - 90 * 86400},
    "C0SALES": {"topic": {"value": "Dashboard de vendas"}, "num_members": 3, "created": NOW - 60 * 86400},
    "C0GERAL": {"topic": {"value": "Avisos da equipe"}, "num_members": 12, "created": NOW - 400 * 86400},
}
LIDO = {"C0AURO1": f"{NOW - 3400:.6f}", "C0SALES": f"{NOW - 5000:.6f}"}
SUBIDOS = {}   # file_id -> {nome, bytes}


def achar_msg(ch, ts):
    for x in HISTORY.get(ch, []):
        if x["ts"] == ts:
            return HISTORY[ch], x
    for (tch, _), reps in THREADS.items():
        if tch == ch:
            for x in reps:
                if x["ts"] == ts:
                    return reps, x
    return None, None


ENVIADAS = []  # o que o Fio mandou (o teste confere)


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):  # silencioso
        pass

    def _send(self, obj, ctype="application/json"):
        body = (obj if isinstance(obj, (bytes,)) else json.dumps(obj)).encode() if not isinstance(obj, str) else obj.encode()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/_enviadas":
            return self._send(ENVIADAS)
        if self.path.startswith("/files/"):
            nome = self.path.split("?")[0].rsplit("/", 1)[-1]
            dados = ARQUIVOS.get(nome)
            if dados is None:
                self.send_response(404); self.end_headers(); return
            self.send_response(200)
            self.send_header("Content-Type", "image/png" if nome.endswith(".png") else "application/octet-stream")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers(); self.wfile.write(dados); return
        if self.path == "/" or self.path.startswith("/ssb") or self.path.startswith("/client"):
            self._send(PAGE, "text/html; charset=utf-8")
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        if self.path.startswith("/upload/"):
            fid = self.path.rsplit("/", 1)[-1]
            dados = self.rfile.read(n)
            if fid in SUBIDOS:
                SUBIDOS[fid]["bytes"] = dados
            return self._send("OK - " + str(len(dados)), "text/plain")
        raw = self.rfile.read(n).decode()
        form = {k: v[0] for k, v in parse_qs(raw).items()}
        path = self.path.split("?")[0]
        self._send(self.api(path, form))

    def api(self, path, form):
        if path == "/api/conversations.history":
            ch = form.get("channel", "")
            o = str(form.get("oldest", "") or "")
            if "." in o and len(o.split(".")[1]) > 6:   # igual ao Slack real: ts com mais de 6 casas não casa com nada
                return {"ok": True, "messages": [], "has_more": False}
            oldest = float(o or 0)
            latest = float(form.get("latest", 0) or 0) or 9e12
            msgs = [x for x in HISTORY.get(ch, []) if oldest < float(x["ts"]) < latest]
            msgs = sorted(msgs, key=lambda x: float(x["ts"]), reverse=True)
            return {"ok": True, "messages": msgs, "has_more": False}
        if path == "/api/conversations.replies":
            ch, ts = form.get("channel", ""), form.get("ts", "")
            for (tch, pts), reps in THREADS.items():
                if tch != ch:
                    continue
                if ts == pts:
                    pai = next(x for x in HISTORY[ch] if x["ts"] == pts)
                    return {"ok": True, "messages": ([pai] + reps)[: int(form.get("limit", 100))]}
                hit = [x for x in reps if x["ts"] == ts]
                if hit:
                    return {"ok": True, "messages": hit}
            alvo = [x for x in HISTORY.get(ch, []) if x["ts"] == ts]
            return {"ok": True, "messages": alvo} if alvo else {"ok": False, "error": "thread_not_found"}
        if path == "/api/client.counts":
            def ult(ch):
                todas = HISTORY.get(ch, []) + [x for (c, _), r in THREADS.items() if c == ch for x in r]
                return max((x["ts"] for x in todas), key=float) if todas else "0"
            lista = [{"id": ch, "latest": ult(ch), "has_unreads": ch in ("C0SALES", "D0ANA01"),
                      "mention_count": 1 if ch == "D0ANA01" else 0} for ch in CHANNELS]
            return {"ok": True, "channels": [x for x in lista if x["id"][0] == "C"],
                    "ims": [x for x in lista if x["id"][0] == "D"],
                    "mpims": [x for x in lista if x["id"][0] == "G"], "threads": {}}
        if path == "/api/users.conversations":
            return {"ok": True, "channels": list(CHANNELS.values()), "response_metadata": {"next_cursor": ""}}
        if path == "/api/chat.postMessage":
            ch, th = form.get("channel", ""), form.get("thread_ts")
            x = m(time.time() - NOW, "U0ME001", form.get("text", ""), ch,
                  thread=(float(th) - NOW) if th else None)
            if th:
                x["thread_ts"] = th
            if th:
                for (tch, pts), reps in THREADS.items():
                    if tch == ch and pts == th:
                        reps.append(x)
                        pai = next(p for p in HISTORY[ch] if p["ts"] == pts)
                        pai["reply_count"] = len(reps); pai["latest_reply"] = x["ts"]
            else:
                HISTORY.setdefault(ch, []).append(x)
            ENVIADAS.append({"channel": ch, "thread_ts": th, "text": x["text"]})
            return {"ok": True, "ts": x["ts"], "channel": ch}
        if path == "/api/users.channelSections.list":
            return {"ok": True, "channel_sections": SECOES}
        if path == "/api/users.list":
            membros = [{"id": u["id"], "name": u["name"], "real_name": u["real_name"],
                        "profile": {"display_name": u["name"], "real_name": u["real_name"]}} for u in USERS.values()]
            membros.append({"id": "U0BOT01", "name": "github", "is_bot": True, "profile": {}})
            return {"ok": True, "members": membros, "response_metadata": {"next_cursor": ""}}
        if path == "/api/emoji.list":
            return {"ok": True, "emoji": EMOJIS}
        if path in ("/api/reactions.add", "/api/reactions.remove"):
            _, x = achar_msg(form.get("channel", ""), form.get("timestamp", ""))
            if not x:
                return {"ok": False, "error": "message_not_found"}
            rs = x.setdefault("reactions", [])
            r = next((r for r in rs if r["name"] == form.get("name")), None)
            if path.endswith("add"):
                if r and "U0ME001" in r["users"]:
                    return {"ok": False, "error": "already_reacted"}
                if not r:
                    r = {"name": form.get("name"), "users": [], "count": 0}; rs.append(r)
                r["users"].append("U0ME001"); r["count"] += 1
            else:
                if not r or "U0ME001" not in r["users"]:
                    return {"ok": False, "error": "no_reaction"}
                r["users"].remove("U0ME001"); r["count"] -= 1
                if not r["count"]:
                    rs.remove(r)
            ENVIADAS.append({"reacao": form.get("name"), "tirar": path.endswith("remove"), "ts": form.get("timestamp")})
            return {"ok": True}
        if path == "/api/chat.update":
            _, x = achar_msg(form.get("channel", ""), form.get("ts", ""))
            if not x or x.get("user") != "U0ME001":
                return {"ok": False, "error": "cant_update_message"}
            x["text"] = form.get("text", ""); x["edited"] = {"user": "U0ME001"}
            ENVIADAS.append({"editada": form.get("ts"), "text": x["text"]})
            return {"ok": True}
        if path == "/api/chat.delete":
            lista, x = achar_msg(form.get("channel", ""), form.get("ts", ""))
            if not x or x.get("user") != "U0ME001":
                return {"ok": False, "error": "cant_delete_message"}
            lista.remove(x)
            ENVIADAS.append({"apagada": form.get("ts")})
            return {"ok": True}
        if path == "/api/conversations.mark":
            LIDO[form.get("channel", "")] = form.get("ts", "")
            return {"ok": True}
        if path == "/api/files.getUploadURLExternal":
            fid = f"F0UP{len(SUBIDOS) + 1:03d}"
            SUBIDOS[fid] = {"nome": form.get("filename", "arquivo"), "bytes": None, "length": int(form.get("length", 0))}
            return {"ok": True, "upload_url": f"http://127.0.0.1:{PORT}/upload/{fid}", "file_id": fid}
        if path == "/api/files.completeUploadExternal":
            ch, th = form.get("channel_id", ""), form.get("thread_ts")
            files = []
            for f in json.loads(form.get("files", "[]")):
                up = SUBIDOS.get(f.get("id"))
                if not up or up["bytes"] is None:
                    return {"ok": False, "error": "file_not_uploaded"}
                nome = up["nome"]; ARQUIVOS[nome] = up["bytes"]
                mime = "image/png" if nome.lower().endswith(".png") else "application/octet-stream"
                files.append(arquivo(f["id"], nome, f.get("title") or nome, mime, nome.rsplit(".", 1)[-1].lower(), 480, 300))
            x = m(time.time() - NOW, "U0ME001", form.get("initial_comment", "") or "", ch,
                  thread=(float(th) - NOW) if th else None)
            x["files"] = files
            if th:
                x["thread_ts"] = th
                for (tch, pts), reps in THREADS.items():
                    if tch == ch and pts == th:
                        reps.append(x)
            else:
                HISTORY.setdefault(ch, []).append(x)
            ENVIADAS.append({"channel": ch, "thread_ts": th, "text": x["text"],
                             "arquivos": [(f["name"], f["size"]) for f in files]})
            return {"ok": True, "files": [{"id": f["id"]} for f in files]}
        if path == "/api/conversations.info":
            cid = form.get("channel", "")
            ch = {**CHANNELS.get(cid, {}), **INFO.get(cid, {}), "last_read": LIDO.get(cid, f"{NOW - 60:.6f}")}
            return {"ok": True, "channel": ch}
        if path == "/api/users.info":
            u = USERS.get(form.get("user", ""))
            return {"ok": bool(u), "user": u} if u else {"ok": False, "error": "user_not_found"}
        if path == "/api/conversations.list":
            return {"ok": True, "channels": list(CHANNELS.values())}
        if path == "/api/search.messages" and form.get("query", "").startswith("from:"):
            todas = [(ch, x) for ch, msgs in HISTORY.items() for x in msgs] + \
                    [(ch, x) for (ch, _), reps in THREADS.items() for x in reps]
            mine = sorted([(ch, x) for ch, x in todas if x["user"] == "U0ME001"], key=lambda p: -float(p[1]["ts"]))
            matches = []
            for ch, x in mine:
                canal = canal_busca(ch)
                pl = f"http://127.0.0.1:{PORT}/archives/{ch}/p{x['ts'].replace('.', '')}"
                if x.get("thread_ts") and x["thread_ts"] != x["ts"]:
                    pl += f"?thread_ts={x['thread_ts']}&cid={ch}"
                matches.append({**x, "channel": canal, "permalink": pl})
            return {"ok": True, "messages": {"matches": matches, "total": len(matches),
                                             "paging": {"pages": 1, "page": 1}}}
        if path == "/api/search.messages":
            # devolve as mensagens que mencionam <@U0ME001>
            matches = []
            todas = [(ch, x) for ch, msgs in HISTORY.items() for x in msgs] + \
                    [(ch, x) for (ch, _), reps in THREADS.items() for x in reps]
            for ch, x in todas:
                if "<@U0ME001>" in x["text"]:
                    canal = canal_busca(ch)
                    pl = f"http://127.0.0.1:{PORT}/archives/{ch}/p{x['ts'].replace('.', '')}"
                    if x.get("thread_ts") and x["thread_ts"] != x["ts"]:
                        pl += f"?thread_ts={x['thread_ts']}&cid={ch}"
                    matches.append({**x, "channel": canal, "permalink": pl})
            matches.sort(key=lambda x: float(x["ts"]), reverse=True)
            return {"ok": True, "messages": {"matches": matches, "total": len(matches)}}
        if path == "/api/chat.getPermalink":
            ch = form.get("channel", ""); ts = form.get("message_ts", "")
            return {"ok": True, "permalink": f"http://127.0.0.1:{PORT}/archives/{ch}/p{ts.replace('.', '')}"}
        return {"ok": False, "error": "unknown_method", "method": path}


PAGE = """<!doctype html><html><head><meta charset=utf-8><title>Slack (fake)</title>
<style>body{font:14px system-ui;background:#1a1d21;color:#d1d2d3;margin:0}
.p-workspace__primary_view_body{padding:16px}
[data-qa=message_container]{padding:8px 16px;position:relative;min-height:36px}
.c-message_kit__gutter__right{display:inline}
.c-message__sender_button{font-weight:700;color:#e8e8e8}
.c-message_kit__text{display:block}</style></head>
<body>
<div class="p-client_container">
 <div class="p-workspace__primary_view_body" data-qa="slack_kit_list">
""" + "".join(
    f'''<div class="c-virtual_list__item" data-item-key="{x['ts']}" id="message-list_{x['ts']}" role="listitem">
      <div class="c-message_kit__background p-message_pane_message__message" role="presentation"
           data-qa="message_container" data-msg-ts="{x['ts']}" data-msg-channel-id="{ch}">
        <div class="c-message_kit__gutter__right">
          <button class="c-message__sender_button" data-message-sender="{x.get('user') or ''}">{USERS.get(x.get('user'), {}).get('real_name', 'app')}</button>
          <div class="c-message_kit__blocks"><div class="c-message_kit__text">{x['text']}</div></div>
        </div>
      </div></div>'''
    for ch, msgs in HISTORY.items() for x in msgs
) + """
 </div>
</div>
<script>
localStorage.setItem('localConfig_v2', JSON.stringify({
  teams: { T_WC: { token: 'xoxc-fake-token', user_id: 'U0ME001', name: 'WriteChoice',
                   url: location.origin + '/' } },
  lastActiveTeamId: 'T_WC'
}));
</script>
</body></html>"""


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    print(f"fake-slack em http://127.0.0.1:{PORT}  (me=U0ME001)", flush=True)
    srv.serve_forever()
