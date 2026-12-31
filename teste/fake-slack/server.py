#!/usr/bin/env python3
"""Um Slack de mentira para testar o Fio sem a conta real dele.

Serve uma página que imita a estrutura do cliente web do Slack (o
`localConfig_v2` no localStorage, com time/usuário/token, e um DOM de mensagens)
e responde às chamadas `/api/*` que o leitor do Fio usa, com dados de roteiro.

Rodar:  python3 server.py [porta]   (padrão 8777)

Para os testes:
  POST /_injetar  {"channel": "C0SALES", "user": "U0RUI01", "text": "...", "thread_ts": null}
                  alguém escreve AGORA (na thread, se thread_ts); devolve {ok, ts}. O client.counts
                  passa a mostrar a conversa como não lida (e com menção, se marcar você ou for DM).
  GET  /_enviadas o que o Fio mandou (mensagens, reações, edições, agendadas que saíram).
"""
import datetime as dt
import itertools
import json
import math
import re
import sys
import threading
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
    "U0GCAL1": {"id": "U0GCAL1", "name": "googlecalendar", "real_name": "Google Calendar", "is_bot": True},
}
# perfil do Slack (users.info / users.list): e-mail, cargo e status ("Em reunião" até tal hora)
PERFIS = {
    "U0ME001": {"display_name": "lucas", "email": "lucas@exemplo.com", "title": "Desenvolvedor"},
    "U0ANA01": {"display_name": "ana", "email": "ana@exemplo.com", "title": "Gerente de projetos",
                "status_text": "Almoço", "status_emoji": ":fork_and_knife:"},
    "U0RUI01": {"display_name": "rui", "email": "rui@exemplo.com", "title": "Engenheiro de software"},
    "U0BIA01": {"display_name": "bia", "email": "bia@exemplo.com", "title": "Analista de dados",
                "status_text": "Em reunião", "status_emoji": ":calendar:", "status_expiration": "1h"},
}
PRESENCA = {"U0ME001": "active", "U0ANA01": "active", "U0RUI01": "away", "U0BIA01": "active"}


def usuario(uid):
    """O usuário como o Slack devolve em users.info: perfil completo, fuso e status."""
    u = USERS[uid]
    pf = PERFIS.get(uid, {})
    ate = 0
    if pf.get("status_expiration") == "1h":
        # "até daqui a ~1 h", contado da subida do servidor e empurrado de hora em hora (nunca vence no teste)
        ate = int(NOW + 3600 * (int((time.time() - NOW) // 3600) + 1))
    perfil = {"real_name": u["real_name"], "display_name": pf.get("display_name", u["name"]),
              "email": pf.get("email"), "title": pf.get("title", ""), "status_text": pf.get("status_text", ""),
              "status_emoji": pf.get("status_emoji", ""), "status_expiration": ate, "image_72": None}
    return {**u, "profile": perfil, "deleted": False, "is_bot": bool(u.get("is_bot")), "tz": "America/Sao_Paulo",
            "tz_label": "Horário de Brasília", "tz_offset": -10800}
CHANNELS = {
    "C0AURO1": {"id": "C0AURO1", "name": "proj-aurora", "is_member": True},
    "C0SALES": {"id": "C0SALES", "name": "sales-system", "is_member": True},
    "C0GERAL": {"id": "C0GERAL", "name": "geral", "is_member": True},
    "D0ANA01": {"id": "D0ANA01", "is_im": True, "user": "U0ANA01"},
    "D0RUI01": {"id": "D0RUI01", "is_im": True, "user": "U0RUI01"},
    "D0BIA01": {"id": "D0BIA01", "is_im": True, "user": "U0BIA01"},
    "D0GCAL1": {"id": "D0GCAL1", "is_im": True, "user": "U0GCAL1"},
    "G0GRUPO1": {"id": "G0GRUPO1", "is_mpim": True, "name": "mpdm-ana--bia--lucas-1"},
}


# o app Google Calendar: a tela inicial mostra um dia, trocado pelo seletor de data (blocks.actions)
AGENDA = {"dia": dt.date.today() + dt.timedelta(days=1), "hash": 1, "pedidos": []}


def _hora(dia, h, m=0):
    return int(dt.datetime.combine(dia, dt.time(h, m)).timestamp())


def eventos_agenda(dia):
    """(início, fim, título, resposta, sala) de cada evento do dia."""
    n = (dia - dt.date.today()).days
    if n == 0:
        return [(_hora(dia, 10, 30), _hora(dia, 10, 45), "Daily da equipe", "ACCEPTED", "https://meet.google.com/abc-defg-hij"),
                (_hora(dia, 12), _hora(dia, 13), "Almoço com o fornecedor", "DECLINED", None)]
    if n == 1:
        return [(_hora(dia, 14), _hora(dia, 14, 30), "Revisão do guia &amp; exemplos", "NEEDS_ACTION", None),
                (_hora(dia, 9), _hora(dia, 10), "Planejamento da Aurora", "ACCEPTED", "https://meet.google.com/klm-nopq-rst")]
    return []


def tela_agenda():
    dia, blocos = AGENDA["dia"], []
    for ini, fim, titulo, resposta, sala in eventos_agenda(dia):
        # os que já passaram vêm sem o link
        nome = f"<https://www.google.com/calendar/event?eid=e{ini}|{titulo}>" if fim > time.time() else titulo
        vai = {"ACCEPTED": "\n*Going?* Yes", "DECLINED": "\n*Going?* No"}.get(resposta, "\n*Going?*") if fim > time.time() else ""
        blocos.append({"type": "section", "block_id": f"s{ini}", "text": {"type": "mrkdwn", "text":
                       f" *{nome}* (lucas@exemplo.com)\n<!date^{ini}^{{time}}|x>–<!date^{fim}^{{time}}|x>{vai}"},
                       "accessory": {"type": "overflow", "action_id": f"calendar_event_overflow:e{ini}:RSVP_{resposta}", "options": []}})
        if sala and fim > time.time():
            blocos.append({"type": "actions", "elements": [{"type": "button", "action_id": f"calendar_event_join:e{ini}", "url": sala,
                                                            "text": {"type": "plain_text", "text": "Join Google Meet meeting"}}]})
        blocos.append({"type": "divider"})
    if not blocos:
        blocos = [{"type": "section", "text": {"type": "mrkdwn", "text": f"Your schedule for *{dia:%A, %B %d}* is clear"}}]
    botao = lambda k, t: {"type": "button", "action_id": "calendar_agenda_" + k, "text": {"type": "plain_text", "text": t}}
    return {"id": "V0GCAL1", "type": "home", "bot_id": "B0GCAL1", "app_installed_team_id": "T0AURORA", "state": {"values": {}},
            "hash": f"{int(NOW)}.{AGENDA['hash']}", "blocks": [
                {"type": "section", "text": {"type": "mrkdwn", "text": f"*<!date^{_hora(dia, 0)}^{{date_long_pretty}}|x>*"}},
                {"type": "actions", "block_id": "barra", "elements": [botao("today", "Today"), botao("tomorrow", "Tomorrow"),
                 {"type": "datepicker", "action_id": "calendar_agenda_datepicker"}]}, {"type": "divider"}, *blocos]}


def mensagem_agenda():
    """A mensagem "Today" que o app manda de manhã."""
    hoje = dt.date.today()
    return {"type": "message", "ts": f"{_hora(hoje, 0) + 60:.6f}", "user": "U0GCAL1", "bot_id": "B0GCAL1", "channel": "D0GCAL1",
            "text": f"*Today* | <!date^{_hora(hoje, 0)}^{{date_long}}|x>", "attachments": [
                {"id": n + 1, "blocks": [{"type": "section", "text": {"type": "mrkdwn", "text":
                 f"<!date^{ini}^{{time}}|x>–<!date^{fim}^{{time}}|x> *<https://www.google.com/calendar/event?eid=e{ini}|{titulo}>* (lucas@exemplo.com)"}},
                 {"type": "section", "text": {"type": "mrkdwn", "text": "*Going?* " + ("No" if r == "DECLINED" else "Yes")}}]}
                for n, (ini, fim, titulo, r, _) in enumerate(eventos_agenda(hoje))]}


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
        m(-300, "U0BIA01", "<@U0ME001> lembra de olhar o PR #13 do importador quando puder 🙏", "C0GERAL"),
    ],
    "D0ANA01": [
        m(-200, "U0ANA01", "oi! <@U0ME001> você me manda o orçamento do GitBook até amanhã?", "D0ANA01"),
    ],
}
HISTORY["D0GCAL1"] = [mensagem_agenda()]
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


# ---- modo líder: o dia da Bia e do Rui, nos canais que você também vê --------------------------
def _com_thread(ch, off, user, text, respostas=()):
    """Uma mensagem no canal e a thread dela (respostas: [(off, user, text)])."""
    pai = m(off, user, text, ch)
    HISTORY.setdefault(ch, []).append(pai)
    if respostas:
        reps = [m(o, u, t, ch, thread=off) for o, u, t in respostas]
        THREADS[(ch, pai["ts"])] = reps
        pai.update(thread_ts=pai["ts"], reply_count=len(reps), latest_reply=reps[-1]["ts"])
    return pai


if "--previa" in sys.argv[2:]:
    # Histórico longo para rolar e uma mesma pendência no grupo e na busca de menções.
    for i in range(90):
        _com_thread("G0GRUPO1", -86400 - i * 300, "U0ANA01" if i % 2 else "U0BIA01",
                    f"Contrato {190-i} · " + ("Conferi os valores e atualizei a planilha do projeto."
                                              if i % 2 else "Recebemos a versão assinada. Já está na pasta da equipe."))
    _com_thread("G0GRUPO1", -2300, "U0ME001", "Vi o contrato da Aurora, está tudo certo.")
    _com_thread("G0GRUPO1", -2100, "U0ANA01",
                "[Integração do portal] <@U0ME001> vamos reunir as etapas de pré-venda, venda e pós-venda "
                "no painel de contratos. Você consegue conferir se os filtros estão certos?", [
                    (-900, "U0BIA01", "Deixei os exemplos na planilha da equipe."),
                    (-300, "U0ANA01", "<@U0ME001> conseguiu revisar os filtros do portal?"),
                ])

# o Rui pediu à Bia numa thread e ela não respondeu depois (esperam dela)
_com_thread("C0AURO1", -6 * 3600, "U0BIA01", "Terminei a importação das páginas de referência da API no GitBook.", [
    (-5 * 3600, "U0RUI01", "<@U0BIA01> os diagramas sumiram em umas 4 páginas da importação, consegue ver isso hoje? "
                           "sem eles o cliente não aprova"),
])
# a Bia perguntou ao Rui numa thread, há mais de 1 h, e ninguém respondeu (ela espera dele)
_com_thread("C0SALES", -4 * 3600, "U0RUI01", "Atualizei as metas de dezembro na planilha de forecast.", [
    (-3.5 * 3600, "U0BIA01", "<@U0RUI01> a meta de dezembro já inclui os dois contratos novos?"),
])
# a Bia promete com prazo, nas palavras dela
_com_thread("C0GERAL", -3 * 3600, "U0RUI01",
            "<@U0BIA01> consegue me passar o relatório de horas de novembro? preciso pra fechar a fatura", [
    (-2.8 * 3600, "U0BIA01", "consigo sim, te mando o relatório de horas amanhã até as 17h"),
])
# um pedido de ontem que a Bia já entregou ("subi o hotfix, pode testar")
_com_thread("C0GERAL", -29 * 3600, "U0RUI01",
            "<@U0BIA01> o login do staging tá dando erro 500 depois do deploy, consegue subir um hotfix?", [
    (-28.5 * 3600, "U0BIA01", "deixa comigo"),
    (-26 * 3600, "U0BIA01", "subi o hotfix, pode testar"),
    (-25.5 * 3600, "U0RUI01", "testei aqui, funcionou 👍"),
])
for ch in HISTORY:
    HISTORY[ch].sort(key=lambda x: float(x["ts"]))
EMOJIS = {"partyparrot": f"http://127.0.0.1:{PORT}/files/parrot.png", "shipit": "alias:rocket",
          "norte": f"http://127.0.0.1:{PORT}/files/parrot.png"}
SECOES = [
    {"channel_section_id": "S0PROJ", "name": "Projetos", "type": "standard", "emoji": "rocket",
     "channel_ids_page": {"channel_ids": ["C0SALES", "C0AURO1"]}, "next_channel_section_id": "S0EQUIPE"},
    {"channel_section_id": "S0EQUIPE", "name": "Equipe", "type": "standard", "emoji": "norte",
     "channel_ids_page": {"channel_ids": ["G0GRUPO1", "D0BIA01"]}, "next_channel_section_id": "S0DMS"},
    {"channel_section_id": "S0CANAIS", "name": "", "type": "channels", "next_channel_section_id": "S0APPS"},
    {"channel_section_id": "S0DMS", "name": "", "type": "direct_messages", "next_channel_section_id": "S0CANAIS"},
    {"channel_section_id": "S0APPS", "name": "", "type": "recent_apps", "next_channel_section_id": None},
]
# os ajustes da barra lateral, como o Slack devolve ao abrir (client.userBoot)
AJUSTES_LATERAL = {"sidebar_behavior": "hide_read_channels_unless_starred", "channel_sort": "default",
                   "channel_sections": json.dumps({"S0PROJ": {"sidebar": "all", "c": "0"}, "S0EQUIPE": {"sidebar": "all"},
                                                   "S0DMS": {"sidebar": "all"}, "S0CANAIS": {"sidebar": "all", "c": "1"}})}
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


def tombstone(ch, ts):
    """O que o Slack põe no lugar da raiz apagada de uma thread com respostas (as respostas continuam)."""
    reps = THREADS.get((ch, ts)) or []
    x = {"type": "message", "subtype": "tombstone", "user": "USLACKBOT", "hidden": True,
         "text": "This message was deleted.", "ts": ts, "thread_ts": ts, "channel": ch, "reply_count": len(reps)}
    if reps:
        x["latest_reply"] = reps[-1]["ts"]
    return x


ENVIADAS = []  # o que o Fio mandou (o teste confere)
NAO_LIDAS = set()      # conversas com mensagem injetada que você ainda não marcou como lida
MENCOES_EXTRA = {}     # menções a você injetadas, por conversa (somam no client.counts)
AGENDADAS = []         # chat.scheduleMessage: [{id, channel, post_at, text, thread_ts, date_created}]
_SEQ_AGENDADA = itertools.count(1)
TRAVA = threading.Lock()   # o servidor atende em paralelo; os dados são mexidos um pedido por vez


def na_thread(ch, pts, x):
    """Põe a resposta x na thread (pts) e atualiza o pai como o Slack (reply_count/latest_reply).
    Thread nova (pai sem respostas) também vale. Devolve False se o pai não existe."""
    pai = next((p for p in HISTORY.get(ch, []) if p["ts"] == pts), None)
    if pai is None:
        return False
    reps = THREADS.setdefault((ch, pts), [])
    reps.append(x)
    pai.update(thread_ts=pts, reply_count=len(reps), latest_reply=x["ts"])
    return True


def ts_novo(ch):
    """Agora, mas sempre depois da última mensagem da conversa (o ts é a chave da mensagem)."""
    todas = HISTORY.get(ch, []) + [x for (c, _), r in THREADS.items() if c == ch for x in r]
    t = max([time.time()] + [float(x["ts"]) + 0.00001 for x in todas])
    return t - NOW


def entregar_agendadas():
    """Manda as mensagens agendadas cuja hora chegou (como você, na conversa/thread delas)."""
    agora = time.time()
    for a in [a for a in AGENDADAS if a["post_at"] <= agora]:
        AGENDADAS.remove(a)
        ch, th = a["channel"], a.get("thread_ts")
        x = m(ts_novo(ch), "U0ME001", a["text"], ch)
        if th:
            x["thread_ts"] = th
            na_thread(ch, th, x)
        else:
            HISTORY.setdefault(ch, []).append(x)
        ENVIADAS.append({"channel": ch, "thread_ts": th, "text": a["text"], "agendada": a["id"]})


def injetar(dados):
    """POST /_injetar {channel, user, text, thread_ts?, attachments?}: alguém escreve agora (testes do ritmo)."""
    ch, u, txt, th = dados.get("channel"), dados.get("user"), dados.get("text"), dados.get("thread_ts")
    if ch == "D0EU001":   # a conversa com você mesmo só existe quando um teste escreve nela
        CHANNELS.setdefault(ch, {"id": ch, "is_im": True, "user": "U0ME001"})
    if ch not in CHANNELS:
        return {"ok": False, "error": "channel_not_found"}
    if u not in USERS:
        return {"ok": False, "error": "user_not_found"}
    if not isinstance(txt, str) or not (txt or dados.get("attachments")):
        return {"ok": False, "error": "no_text"}
    x = m(ts_novo(ch), u, txt, ch)
    if dados.get("attachments"):
        x["attachments"] = dados["attachments"]
    if th:
        th = f"{float(th):.6f}"
        x["thread_ts"] = th
        if not na_thread(ch, th, x):
            return {"ok": False, "error": "thread_not_found"}
    else:
        HISTORY.setdefault(ch, []).append(x)
    if u != "U0ME001":
        NAO_LIDAS.add(ch)
        if "<@U0ME001>" in txt or ch.startswith("D"):
            MENCOES_EXTRA[ch] = MENCOES_EXTRA.get(ch, 0) + 1
    return {"ok": True, "ts": x["ts"], "channel": ch, "thread_ts": th or None}


def buscar(form):
    """search.messages como o Slack: `from:<@U…>` (de qualquer pessoa; `from:me` = você), `<@U…>` (quem foi
    marcado), palavras soltas (no texto) e `in:`/`after:`… ignorados. Sem nada disso: as menções a você.
    Mais nova primeiro, com paginação (count/page) e o canal descrito por canal_busca()."""
    q = form.get("query", "") or ""
    de = None
    mf = re.search(r"\bfrom:\s*(\S+)", q)
    if mf:
        alvo = mf.group(1)
        mu = re.match(r"<@([A-Z0-9]+)(?:\|[^>]*)?>", alvo)
        if mu:
            de = mu.group(1)
        elif alvo.lower() in ("me", "@me"):
            de = "U0ME001"
        else:
            nome = alvo.lstrip("@").lower()
            de = next((u["id"] for u in USERS.values()
                       if nome in (u["name"], u["real_name"].lower(), u["real_name"].split()[0].lower())), "?")
        q = q.replace(mf.group(0), " ")
    marcados = re.findall(r"<@([A-Z0-9]+)(?:\|[^>]*)?>", q)
    q = re.sub(r"<@[A-Z0-9]+(?:\|[^>]*)?>", " ", q)
    termos = [t.lower() for t in q.split() if ":" not in t]
    if not de and not marcados and not termos:
        marcados = ["U0ME001"]     # como antes: a busca sem filtro devolve as suas menções
    todas = [(ch, x) for ch, msgs in HISTORY.items() for x in msgs] + \
            [(ch, x) for (ch, _), reps in THREADS.items() for x in reps]
    achadas = []
    for ch, x in todas:
        if x.get("subtype") in ("channel_join", "channel_leave"):
            continue
        txt = x.get("text") or ""
        if de and x.get("user") != de:
            continue
        if any(f"<@{u}>" not in txt for u in marcados):
            continue
        if any(t not in txt.lower() for t in termos):
            continue
        pl = f"http://127.0.0.1:{PORT}/archives/{ch}/p{x['ts'].replace('.', '')}"
        if x.get("thread_ts") and x["thread_ts"] != x["ts"]:
            pl += f"?thread_ts={x['thread_ts']}&cid={ch}"
        achadas.append({**x, "channel": canal_busca(ch), "permalink": pl})
    achadas.sort(key=lambda x: float(x["ts"]), reverse=form.get("sort_dir", "desc") != "asc")
    try:
        count = max(1, min(100, int(form.get("count") or 20)))
        page = max(1, int(form.get("page") or 1))
    except ValueError:
        count, page = 20, 1
    total = len(achadas)
    pages = max(1, math.ceil(total / count))
    return {"ok": True, "query": form.get("query", ""),
            "messages": {"matches": achadas[(page - 1) * count:page * count], "total": total,
                         "paging": {"count": count, "total": total, "page": page, "pages": pages}}}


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
            with TRAVA:
                html = pagina()
            self._send(html, "text/html; charset=utf-8")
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
        if self.path.split("?")[0] == "/_injetar":
            try:
                dados = json.loads(raw or "{}")
            except ValueError:
                return self._send({"ok": False, "error": "invalid_json"})
            with TRAVA:
                res = injetar(dados if isinstance(dados, dict) else {})
            return self._send(res)
        form = {k: v[0] for k, v in parse_qs(raw).items()}
        path = self.path.split("?")[0]
        with TRAVA:
            res = self.api(path, form)
        self._send(res)

    def api(self, path, form):
        entregar_agendadas()
        if path == "/api/conversations.history":
            ch = form.get("channel", "")
            o = str(form.get("oldest", "") or "")
            if "." in o and len(o.split(".")[1]) > 6:   # igual ao Slack real: ts com mais de 6 casas não casa com nada
                return {"ok": True, "messages": [], "has_more": False}
            oldest = float(o or 0)
            latest = float(form.get("latest", 0) or 0) or 9e12
            msgs = [x for x in HISTORY.get(ch, []) if oldest < float(x["ts"]) < latest]
            msgs = sorted(msgs, key=lambda x: float(x["ts"]), reverse=True)
            # igual ao Slack: as mais novas primeiro, "limit" por página, cursor para as anteriores
            lim = max(1, int(form.get("limit", 100) or 100))
            cur = int(form.get("cursor") or 0)
            pagina, mais = msgs[cur:cur + lim], cur + lim < len(msgs)
            if oldest and not form.get("latest"):   # só com "oldest", as páginas começam pelas mais antigas
                fim = len(msgs) - cur
                pagina = msgs[max(0, fim - lim):fim]
            return {"ok": True, "messages": pagina, "has_more": mais,
                    "response_metadata": {"next_cursor": str(cur + lim) if mais else ""}}
        if path == "/api/conversations.replies":
            ch, ts = form.get("channel", ""), form.get("ts", "")
            for (tch, pts), reps in THREADS.items():
                if tch != ch:
                    continue
                if ts == pts:
                    pai = next((x for x in HISTORY.get(ch, []) if x["ts"] == pts), None) or tombstone(ch, pts)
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
            lista = [{"id": ch, "latest": ult(ch), "has_unreads": ch in ("C0SALES", "D0ANA01") or ch in NAO_LIDAS,
                      "mention_count": (1 if ch == "D0ANA01" else 0) + MENCOES_EXTRA.get(ch, 0)} for ch in CHANNELS]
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
                na_thread(ch, th, x)
            else:
                HISTORY.setdefault(ch, []).append(x)
            ENVIADAS.append({"channel": ch, "thread_ts": th, "text": x["text"]})
            return {"ok": True, "ts": x["ts"], "channel": ch}
        if path == "/api/client.userBoot":
            return {"ok": True, "prefs": AJUSTES_LATERAL, "starred": [], "is_open": list(CHANNELS)}
        if path == "/api/users.channelSections.list":
            return {"ok": True, "channel_sections": SECOES}
        if path == "/api/users.list":
            membros = [usuario(uid) for uid in USERS]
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
            if THREADS.get((form.get("channel", ""), x["ts"])):
                # como o Slack: a raiz de uma thread com respostas vira um "tombstone" e as respostas ficam
                for k in ("files", "reactions", "edited", "attachments"):
                    x.pop(k, None)
                x.update(tombstone(form.get("channel", ""), x["ts"]))
            else:
                lista.remove(x)
            ENVIADAS.append({"apagada": form.get("ts")})
            return {"ok": True}
        if path == "/api/conversations.mark":
            LIDO[form.get("channel", "")] = form.get("ts", "")
            NAO_LIDAS.discard(form.get("channel", ""))
            MENCOES_EXTRA.pop(form.get("channel", ""), None)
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
                na_thread(ch, th, x)
            else:
                HISTORY.setdefault(ch, []).append(x)
            ENVIADAS.append({"channel": ch, "thread_ts": th, "text": x["text"],
                             "arquivos": [(f["name"], f["size"]) for f in files]})
            return {"ok": True, "files": [{"id": f["id"]} for f in files]}
        if path == "/api/blocks.actions":
            a = json.loads(form.get("actions") or "[]")[0]
            if a.get("action_id") != "calendar_agenda_datepicker" or not a.get("selected_date") or a.get("block_id") != "barra" \
                    or form.get("service_id") != "B0GCAL1" or json.loads(form.get("container") or "{}").get("view_id") != "V0GCAL1":
                return {"ok": False, "error": "invalid_arguments"}
            AGENDA.update(dia=dt.date.fromisoformat(a["selected_date"]), hash=AGENDA["hash"] + 1)
            AGENDA["pedidos"].append(a["selected_date"])
            return {"ok": True}
        if path == "/api/conversations.info":
            cid = form.get("channel", "")
            ch = {**CHANNELS.get(cid, {}), **INFO.get(cid, {}), "last_read": LIDO.get(cid, f"{NOW - 60:.6f}")}
            if cid == "D0GCAL1" and form.get("return_app_home"):
                return {"ok": True, "channel": ch, "app_home": {"home_tab_enabled": True}, "home_view": tela_agenda()}
            return {"ok": True, "channel": ch}
        if path == "/api/users.info":
            uid = form.get("user", "")
            return {"ok": True, "user": usuario(uid)} if uid in USERS else {"ok": False, "error": "user_not_found"}
        if path == "/api/conversations.open":
            uid = form.get("users", "")
            dm = next((c for c in CHANNELS.values() if c.get("is_im") and c.get("user") == uid), None)
            return {"ok": True, "channel": {"id": dm["id"] if dm else "D0" + uid[2:]}} if uid else {"ok": False, "error": "invalid_arguments"}
        if path == "/api/users.getPresence":
            uid = form.get("user", "") or "U0ME001"
            if uid not in USERS:
                return {"ok": False, "error": "user_not_found"}
            pr = PRESENCA.get(uid, "away")
            return {"ok": True, "presence": pr, "online": pr == "active", "auto_away": False,
                    "manual_away": False, "connection_count": 1 if pr == "active" else 0}
        if path == "/api/conversations.list":
            return {"ok": True, "channels": list(CHANNELS.values())}
        if path == "/api/search.messages":
            return buscar(form)
        if path == "/api/chat.scheduleMessage":
            ch, txt = form.get("channel", ""), form.get("text", "")
            try:
                quando = int(float(form.get("post_at", "")))
            except ValueError:
                return {"ok": False, "error": "invalid_time"}
            if ch not in CHANNELS:
                return {"ok": False, "error": "channel_not_found"}
            if not txt:
                return {"ok": False, "error": "no_text"}
            if quando <= time.time():
                return {"ok": False, "error": "time_in_past"}
            a = {"id": f"Q0AGENDA{next(_SEQ_AGENDADA):04d}",
                 "channel": ch, "post_at": quando, "text": txt, "thread_ts": form.get("thread_ts") or None,
                 "date_created": int(time.time())}
            AGENDADAS.append(a)
            return {"ok": True, "channel": ch, "scheduled_message_id": a["id"], "post_at": quando,
                    "message": {"text": txt, "type": "message", "user": "U0ME001"}}
        if path == "/api/chat.scheduledMessages.list":
            ch = form.get("channel")
            itens = [{"id": a["id"], "channel_id": a["channel"], "post_at": a["post_at"], "text": a["text"],
                      "date_created": a["date_created"], **({"thread_ts": a["thread_ts"]} if a["thread_ts"] else {})}
                     for a in sorted(AGENDADAS, key=lambda a: a["post_at"]) if not ch or a["channel"] == ch]
            return {"ok": True, "scheduled_messages": itens, "response_metadata": {"next_cursor": ""}}
        if path == "/api/chat.deleteScheduledMessage":
            a = next((a for a in AGENDADAS if a["id"] == form.get("scheduled_message_id")
                      and a["channel"] == form.get("channel")), None)
            if not a:
                return {"ok": False, "error": "invalid_scheduled_message_id"}
            AGENDADAS.remove(a)
            return {"ok": True}
        if path == "/api/chat.getPermalink":
            ch = form.get("channel", ""); ts = form.get("message_ts", "")
            return {"ok": True, "permalink": f"http://127.0.0.1:{PORT}/archives/{ch}/p{ts.replace('.', '')}"}
        return {"ok": False, "error": "unknown_method", "method": path}


def pagina():
    return """<!doctype html><html><head><meta charset=utf-8><title>Slack (fake)</title>
<style>body{font:14px system-ui;background:#1a1d21;color:#d1d2d3;margin:0}
.p-workspace__primary_view_body{padding:16px}
[data-qa=message_container]{padding:8px 16px;position:relative;min-height:36px}
.c-message_kit__gutter__right{display:inline}
.c-message__sender_button{font-weight:700;color:#e8e8e8}
.c-message_kit__text{display:block}
/* a barra do topo com os mesmos nomes e espaços do Slack 4.53 */
.p-ia4_top_nav{display:flex;align-items:center;height:40px;padding-right:4px;position:sticky;top:0;background:#0e0e0e;z-index:2}
.p-ia4_top_nav__native_ui_spacer{width:76px}
.p-ia4_top_nav__container_wrapper{display:flex;align-items:center;flex:1 1 auto}
.p-ia4_top_nav__left_container{flex:0 0 280px}
.p-ia4_top_nav__middle_container{flex:2 1 0;min-width:64px;max-width:1000px}
.p-ia4_top_nav__right_container{display:flex;align-items:center;justify-content:flex-end;flex:1 0 auto;margin-right:4px}
.p-ia4_top_nav__right_container--start{margin:0 auto 0 8px;width:36px}
.p-ia4_top_nav button{background:none;border:0;color:#f8f8f8;font:13px system-ui;height:28px}
.p-ia4_top_nav__middle_container button{width:100%;background:rgba(246,246,246,.25);border-radius:4px;text-align:left}
#controles{display:flex;gap:4px;margin-right:4px}
/* a barra da esquerda e a área de trabalho, também com os nomes e as medidas dele */
.p-tab_rail{position:fixed;left:0;top:40px;bottom:0;width:70px;padding-top:62px;box-sizing:border-box;background:#0e0e0e;color:#f8f8f8;z-index:1000}
.p-tab_rail__tab_menu{display:flex;flex-direction:column;align-items:center}
.p-tab_rail__button{width:52px;height:68px;padding:0;border:0;background:none;color:inherit;cursor:pointer}
.p-tab_rail__button .c-tabs__tab_content{display:flex;flex-direction:column;align-items:center;justify-content:center;row-gap:4px;height:100%;font:700 11px/12px system-ui}
.p-tab_rail__button__icon{display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:8px}
.p-tab_rail__button--active .p-tab_rail__button__icon,.p-tab_rail__button:hover .p-tab_rail__button__icon{background:rgba(246,246,246,.25)}
.p-control_strip{position:fixed;left:0;bottom:0;width:70px;height:120px}
.p-client_workspace__layout{position:fixed;left:70px;top:40px;right:4px;bottom:4px;overflow:auto;background:#1a1d21}
.p-view_contents{min-height:100%;background:rgb(26,29,33);color:rgb(209,210,211)}</style></head>
<body class="sk-client-theme--dark">
<div class="p-ia4_top_nav" data-qa="top-nav"><div class="p-ia4_top_nav__native_ui_spacer"></div>
 <div class="p-ia4_top_nav__container_wrapper"><div class="p-ia4_top_nav__left_container"><button data-qa="history_back_button" onclick="history.back()">‹</button><button data-qa="history_forward_button" onclick="history.forward()">›</button></div>
  <div class="p-ia4_top_nav__middle_container"><button data-qa="top_nav_search">Pesquisar em Estúdio Norte</button></div>
  <div class="p-ia4_top_nav__right_container"><div class="p-ia4_top_nav__right_container--start"><button data-qa="slackbot-ai-button">◆</button></div>
   <div id="controles"><button>Agentes ▾</button><button>?</button></div></div></div></div>
<div class="p-client_container">
 <div class="p-tab_rail" data-qa="tab_rail_desktop"><div class="p-tab_rail__tab_menu" role="tablist">
 """ + "".join(
    f'''<div class="p-peek_trigger" role="none"><button class="p-tab_rail__button c-tabs__tab{' p-tab_rail__button--active c-tabs__tab--active' if q == 'home' else ''}" role="tab" data-qa="tab_rail_{q}_button">
      <span class="c-tabs__tab_content"><div class="p-tab_rail__button__icon"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="{d}"/></svg></div>
      <div class="p-tab_rail__button__label">{t}</div></span></button></div>'''
    for q, t, d in (("home", "Início", "M3 9l7-6 7 6v8H3z"), ("dms", "DMs", "M3 4h14v9H8l-4 4v-4H3z"), ("activity", "Atividade", "M5 13V8a5 5 0 0 1 10 0v5l1 2H4zM8 17h4"))
) + """
 </div><div class="p-control_strip"></div></div>
 <div class="p-client_workspace__layout"><div class="p-view_contents p-view_contents--primary">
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
 </div></div></div>
</div>
<script>
// as abas, como no Slack: a barra guarda a função do clique dos ícones, cada lugar é um ponto do histórico com a aba
// dele, e o desenho vem um instante depois. "agents" existe e não tem ícone
const barra = document.querySelector('.p-tab_rail [role=tablist]'), icones = () => [...document.querySelectorAll('.p-peek_trigger > button')];
const acender = (qual) => { for (const x of icones()) for (const c of ['p-tab_rail__button--active', 'c-tabs__tab--active']) x.classList.toggle(c, x === qual); };
const daAba = (id) => document.querySelector(`[data-qa=tab_rail_${id}_button]`);
const estado = (id, v) => ({ isIA4: true, teamId: 'T1', id: String(Math.random()), activeTab: id, state: { ['v2::main::' + id + '::primary']: { id: v, viewType: v } } });
const desenhar = () => setTimeout(() => {
  const aba = (history.state || {}).activeTab; if (!aba) return;
  acender(daAba(aba));
  document.querySelector('.p-view_contents--primary').dataset.aba = aba;
  document.body.append(document.createElement('i'));
}, 60);
window.irParaAba = async (id, e, canal) => {
  await null;
  if ((history.state || {}).activeTab === id && !canal) return;
  history.pushState(estado(id, id === 'agents' ? 'Agents' : 'Channel'), '', '/client/T1/' + (canal || id));
  desenhar();
};
addEventListener('popstate', desenhar);
if (!(history.state || {}).isIA4) history.replaceState(estado('home', 'Channel'), '', location.href); else desenhar();
barra.__reactFiber$falso = { memoizedProps: null, return: { memoizedProps: { tabs: ['home', 'dms', 'activity'].map((id) => ({ id, onClick: window.irParaAba })) } } };
// um Slack em que nada disso existe mais
window.semAbas = () => { delete barra.__reactFiber$falso; history.replaceState({}, '', location.href); };
document.querySelector('.p-tab_rail').addEventListener('click', (e) => {
  const b = e.target.closest('.p-tab_rail__button'); if (!b) return;
  if ((history.state || {}).isIA4) window.irParaAba(b.dataset.qa.split('_')[2]); else acender(b);
});
localStorage.setItem('localConfig_v2', JSON.stringify({
  teams: { T_NORTE: { token: 'xoxc-fake-token', user_id: 'U0ME001', name: 'Estúdio Norte',
                      url: location.origin + '/' } },
  lastActiveTeamId: 'T_NORTE'
}));
</script>
</body></html>"""


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), H)
    print(f"fake-slack em http://127.0.0.1:{PORT}  (me=U0ME001)", flush=True)
    srv.serve_forever()
