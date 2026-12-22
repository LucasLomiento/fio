"""Reuniões de hoje, lidas do cache offline do Thunderbird (com o Google Calendar do trabalho).

Usa a cópia que vem com o Fio (fio/agenda_thunderbird.py), que saiu do plugin do relógio do Omarchy
e recebe as correções do Fio; o script do plugin só entra se a cópia faltar.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys

from .idioma import T

PLUGIN = os.path.expanduser("~/.config/omarchy/plugins/lucaslomiento.clock/calendar_events.py")
PROPRIO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "agenda_thunderbird.py")
SCRIPT = PROPRIO if os.path.exists(PROPRIO) or not os.path.exists(PLUGIN) else PLUGIN


def _tem_thunderbird() -> bool:
    if sys.platform == "win32":
        return os.path.exists(os.path.join(os.environ.get("APPDATA", ""), "Thunderbird", "profiles.ini"))
    # o comum, o antigo, o do Snap (Ubuntu) e o do Flatpak
    return any(os.path.exists(os.path.expanduser(p)) for p in
               ("~/.config/thunderbird/profiles.ini", "~/.thunderbird/profiles.ini",
                "~/snap/thunderbird/common/.thunderbird/profiles.ini",
                "~/.var/app/org.mozilla.Thunderbird/.thunderbird/profiles.ini"))


def _falsa() -> dict:
    """FIO_AGENDA_FALSA=1 (os testes): uma reunião de mentira hoje, para a agenda real nunca aparecer num print."""
    hoje = dt.datetime.combine(dt.date.today(), dt.time(10, 30))
    ms = int(hoje.timestamp() * 1000)
    return {"ok": True, "events": [{"title": "Daily da equipe", "start": ms, "end": ms + 15 * 60000,
                                    "calendarName": "Trabalho"}]}


def _leitor_interno() -> bool:
    # No pacote do Windows o módulo fica dentro do executável, sem o .py ao lado.
    return sys.platform == "win32" or (SCRIPT == PROPRIO and bool(getattr(sys, "frozen", False)))


def _ler() -> dict:
    if os.environ.get("FIO_AGENDA_FALSA") == "1":
        return _falsa()
    if _leitor_interno():
        # no Windows não há outro Python para chamar: lê aqui mesmo
        from . import agenda_thunderbird
        return agenda_thunderbird.ler()
    # o mesmo Python do Fio (o do PATH pode ser o do conda ou do pyenv)
    p = subprocess.run([sys.executable or "python3", SCRIPT], capture_output=True, text=True, timeout=25)
    return json.loads(p.stdout or "{}")


def consultar_hoje() -> tuple[str, list[dict]]:
    """Uma leitura vazia é diferente de não conseguir consultar o calendário."""
    if not disponivel():
        return "ausente", []
    try:
        data = _ler()
    except Exception:
        return "erro", []
    if not isinstance(data, dict) or not data.get("ok") or not isinstance(data.get("events"), list):
        return "erro", []
    if not data["events"] and "calendars" in data and not any(
        c.get("offline") is not False for c in (data["calendars"] or []) if isinstance(c, dict)
    ):
        return "ausente", []
    hoje = dt.date.today()
    meia_noite = dt.datetime.combine(hoje, dt.time()).timestamp()
    amanha = dt.datetime.combine(hoje + dt.timedelta(days=1), dt.time()).timestamp()
    # a conta de cada calendário: o que tem o nome da própria conta é a sua agenda (ver bridge._donos_agenda)
    contas = {c.get("id"): c.get("account") for c in data.get("calendars") or [] if isinstance(c, dict)}
    out = []
    for e in data.get("events", []):
        try:
            if e.get("allDay"):
                d = dt.date.fromisoformat(e["startDate"])
                fim = dt.date.fromisoformat(e["endDate"]) if e.get("endDate") else d + dt.timedelta(days=1)
                if not d <= hoje < fim:
                    continue
                inicio_label, ordem = "dia inteiro", 0
                hora_iso = fim_iso = None
            else:
                ini = e["start"] / 1000
                fim = e["end"] / 1000 if e.get("end") else ini + 1800
                if fim <= ini:
                    fim = ini + 1800   # sem duração (convite sem fim, marco de 0 min): meia hora, como na janela
                if ini >= amanha or fim <= meia_noite:
                    continue
                start = dt.datetime.fromtimestamp(ini).astimezone()
                inicio_label = start.strftime("%H:%M")
                ordem = e["start"]
                hora_iso = start.isoformat(timespec="seconds")
                fim_iso = dt.datetime.fromtimestamp(fim).astimezone().isoformat(timespec="seconds")
        except Exception:
            continue
        titulo = e.get("title")
        out.append({
            "titulo": T("(sem título)") if not titulo or titulo == "(no title)" else titulo,
            "dia": hoje.isoformat(),
            "inicio": inicio_label,
            "inicio_iso": hora_iso,
            "fim_iso": fim_iso,
            "ordem": ordem,
            "url": e.get("url"),
            "urlLabel": e.get("urlLabel"),
            "agenda": e.get("calendarName"),   # de qual calendário (modo líder: a agenda de alguém da equipe)
            "conta": contas.get(e.get("calendar")) or None,   # a conta do Thunderbird que lê esse calendário
        })
    out.sort(key=lambda x: x["ordem"])
    return "ok", out


def reunioes_hoje() -> list[dict]:
    return consultar_hoje()[1]


def disponivel() -> bool:
    """Há de onde ler a agenda? (o Thunderbird com o calendário em modo offline)"""
    if os.environ.get("FIO_AGENDA_FALSA") == "1":
        return True
    return (_leitor_interno() or os.path.exists(SCRIPT)) and _tem_thunderbird()


if __name__ == "__main__":
    for r in reunioes_hoje():
        print(r["inicio"], "·", r["titulo"], ("· " + r["url"]) if r.get("url") else "")
