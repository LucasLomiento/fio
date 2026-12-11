"""Reuniões de hoje, lidas do cache offline do Thunderbird (com o Google Calendar do trabalho).

Usa o script do plugin do relógio do Omarchy, se ele existir (é o mesmo que a barra mostra), e
senão a cópia que vem com o Fio (fio/agenda_thunderbird.py), para quem não tem o plugin.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys

PLUGIN = os.path.expanduser("~/.config/omarchy/plugins/lucaslomiento.clock/calendar_events.py")
PROPRIO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "agenda_thunderbird.py")
SCRIPT = PLUGIN if os.path.exists(PLUGIN) else PROPRIO


def _tem_thunderbird() -> bool:
    if sys.platform == "win32":
        return os.path.exists(os.path.join(os.environ.get("APPDATA", ""), "Thunderbird", "profiles.ini"))
    return any(os.path.exists(os.path.expanduser(p)) for p in
               ("~/.config/thunderbird/profiles.ini", "~/.thunderbird/profiles.ini"))


def _falsa() -> dict:
    """FIO_AGENDA_FALSA=1 (os testes): uma reunião de mentira hoje, para a agenda real nunca aparecer num print."""
    hoje = dt.datetime.combine(dt.date.today(), dt.time(10, 30))
    ms = int(hoje.timestamp() * 1000)
    return {"ok": True, "events": [{"title": "Daily da equipe", "start": ms, "end": ms + 15 * 60000,
                                    "calendarName": "Trabalho"}]}


def _ler() -> dict:
    if os.environ.get("FIO_AGENDA_FALSA") == "1":
        return _falsa()
    if sys.platform == "win32" or SCRIPT == PROPRIO and getattr(sys, "frozen", False):
        # no Windows não há outro Python para chamar: lê aqui mesmo
        from . import agenda_thunderbird
        return agenda_thunderbird.ler()
    p = subprocess.run(["python3", SCRIPT], capture_output=True, text=True, timeout=25)
    return json.loads(p.stdout or "{}")


def reunioes_hoje() -> list[dict]:
    if not disponivel():
        return []
    try:
        data = _ler()
    except Exception:
        return []
    if not data.get("ok"):
        return []
    hoje = dt.date.today()
    out = []
    for e in data.get("events", []):
        try:
            if e.get("allDay"):
                d = dt.date.fromisoformat(e["startDate"])
                if d != hoje:
                    continue
                inicio_label, ordem = "dia inteiro", 0
                hora_iso = fim_iso = None
            else:
                start = dt.datetime.fromtimestamp(e["start"] / 1000)
                if start.date() != hoje:
                    continue
                inicio_label = start.strftime("%H:%M")
                ordem = e["start"]
                hora_iso = start.isoformat(timespec="minutes")
                fim_iso = (dt.datetime.fromtimestamp(e["end"] / 1000).isoformat(timespec="minutes")
                           if e.get("end") else None)
        except Exception:
            continue
        out.append({
            "titulo": e.get("title", "(sem título)"),
            "inicio": inicio_label,
            "inicio_iso": hora_iso,
            "fim_iso": fim_iso,
            "ordem": ordem,
            "url": e.get("url"),
            "urlLabel": e.get("urlLabel"),
            "agenda": e.get("calendarName"),   # de qual calendário (modo líder: a agenda de alguém da equipe)
        })
    out.sort(key=lambda x: x["ordem"])
    return out


if __name__ == "__main__":
    for r in reunioes_hoje():
        print(r["inicio"], "·", r["titulo"], ("· " + r["url"]) if r.get("url") else "")


def disponivel() -> bool:
    """Há de onde ler a agenda? (o Thunderbird com o calendário em modo offline)"""
    if os.environ.get("FIO_AGENDA_FALSA") == "1":
        return True
    return os.path.exists(SCRIPT) and _tem_thunderbird()
