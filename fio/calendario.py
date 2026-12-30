"""As suas reuniões, lidas do app Google Calendar do Slack (a tela inicial dele e a mensagem "Today" da manhã).

Quem busca é a página do Slack (`agenda`, em fio/pagejs/agent.js), que devolve o texto de cada evento como o app
escreveu. Aqui o texto vira reunião. Sem rede e sem Claude.
"""
from __future__ import annotations

import datetime as dt
import html
import re

from .idioma import T

# <!date^1797600000^{time}|10:30 AM>: o começo e, depois do traço, o fim
_HORA = re.compile(r"<!date\^(\d+)\^\{time[^>]*>")
# *<https://www.google.com/calendar/…|Título>*  (os que já passaram vêm sem o link: *Título* (conta))
_LIGADO = re.compile(r"\*<https://[^|>\s]+\|([^\n]*?)>\*")
_NEGRITO = re.compile(r"\*([^\n]+)\*")
_SALA = re.compile(r"<(https://(?:[\w-]+\.)*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com)"
                   r"/[^|>\s]+)")
_RECUSEI = re.compile(r"\*Going\?\*\s*No\b")
_LINK = re.compile(r"https://[^\s<>\"]+")


def limites(dia: dt.date) -> tuple[float, float]:
    """Começo e fim do dia no fuso do computador (nem todo dia tem 24 horas)."""
    return (dt.datetime.combine(dia, dt.time()).timestamp(),
            dt.datetime.combine(dia + dt.timedelta(days=1), dt.time()).timestamp())


def _evento(item: dict, dia: dt.date) -> dict | None:
    texto = str(item.get("texto") or "")
    horas = [int(h) for h in _HORA.findall(texto)]
    ligado = _LIGADO.search(texto)
    if not ligado and not horas:
        return None   # o cabeçalho do dia e o "nada marcado" do app não são eventos
    if item.get("resposta") == "DECLINED" or _RECUSEI.search(texto):
        return None
    titulo = ligado or _NEGRITO.search(texto.strip().split("\n")[0])
    titulo = html.unescape(titulo.group(1)).strip() if titulo else ""
    sala = str(item.get("entrar") or "")
    if not _LINK.fullmatch(sala):
        achada = _SALA.search(texto)
        sala = html.unescape(achada.group(1)) if achada else None
    r = {"titulo": titulo or T("(sem título)"), "dia": dia.isoformat(), "inicio": "dia inteiro",
         "inicio_iso": None, "fim_iso": None, "url": sala}
    if not horas:
        return r
    ini, fim = horas[0], horas[1] if len(horas) > 1 else 0
    if fim <= ini:
        fim = ini + 1800   # sem duração: meia hora, como na janela
    de, ate = limites(dia)
    if ini >= ate or fim <= de:
        return None
    comeco = dt.datetime.fromtimestamp(ini).astimezone()
    r.update(inicio=comeco.strftime("%H:%M"), inicio_iso=comeco.isoformat(timespec="seconds"),
             fim_iso=dt.datetime.fromtimestamp(fim).astimezone().isoformat(timespec="seconds"))
    return r


def ler(itens: list, dia: dt.date) -> list[dict]:
    """Os eventos de um dia, na ordem do dia. O mesmo evento em duas agendas suas aparece uma vez."""
    vistos, out = set(), []
    for item in itens or []:
        r = _evento(item, dia) if isinstance(item, dict) else None
        chave = r and (r["titulo"], r["inicio_iso"], r["fim_iso"])
        if r and chave not in vistos:
            vistos.add(chave)
            out.append(r)
    return sorted(out, key=lambda r: r["inicio_iso"] and dt.datetime.fromisoformat(r["inicio_iso"]).timestamp() or 0)
