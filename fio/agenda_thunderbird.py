#!/usr/bin/env python3
# Reads the events Thunderbird keeps offline (calendar-data/cache.sqlite) and
# prints them as JSON for the clock popup: one entry per occurrence, with
# recurring events expanded over a window around today. Invitations the
# calendar's own account declined are left out.
#
# Only calendars with "Offline Support" turned on are written to that file,
# so a calendar missing here is usually one without it. Events only change
# while Thunderbird is running and syncing.
#
# Output: {"ok": true, "calendars": [...], "events": [...]}
#   timed events carry start/end as epoch milliseconds;
#   all-day events carry startDate/endDate as "yyyy-MM-dd" (end exclusive),
#   so they never slide a day when converted between timezones.
#   "key" names one occurrence stably: calendar, event UID and, for a
#   recurring event, the occurrence it originally was. A moved occurrence
#   keeps its key, so it reads as changed rather than removed and added.
#   "url"/"urlLabel" são o link da chamada, quando o evento tem um: o popup
#   do relógio abre no navegador ao clicar na linha do evento.
#   "reminders" são os minutos antes do início em que o evento pede aviso,
#   como o dono do calendário configurou; o calendar-reminders usa isso.

import configparser
import datetime as dt
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
from zoneinfo import ZoneInfo

from dateutil import rrule

# Onde um link de chamada aparece, em ordem de confiança: a propriedade que o
# Google Agenda escreve, depois o local, depois o corpo do convite.
MEETING_HOSTS = r"(?:meet\.google\.com|(?:[\w-]+\.)?zoom\.us|teams\.microsoft\.com|teams\.live\.com|(?:[\w-]+\.)?webex\.com|whereby\.com|meet\.jit\.si|chime\.aws|bluejeans\.com|app\.gather\.town|call\.discord\.com)"
MEETING_URL_RE = re.compile(r"https://" + MEETING_HOSTS + r"/[^\s<>\"']*", re.IGNORECASE)
ANY_URL_RE = re.compile(r"https?://[^\s<>\"']+")
MEETING_SERVICES = [
    ("meet.google.com", "Google Meet"),
    ("zoom.us", "Zoom"),
    ("teams.microsoft.com", "Teams"),
    ("teams.live.com", "Teams"),
    ("webex.com", "Webex"),
    ("whereby.com", "Whereby"),
    ("meet.jit.si", "Jitsi"),
    ("chime.aws", "Chime"),
    ("bluejeans.com", "BlueJeans"),
    ("app.gather.town", "Gather"),
]

TRIGGER_RE = re.compile(r"^TRIGGER(?:;[^:]*)?:(.+)$", re.MULTILINE)
DURATION_RE = re.compile(r"^(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$")

FLAG_ALLDAY = 8
FLAG_RECURRENCE_ID_ALLDAY = 512
WINDOW_BEFORE_DAYS = 366
WINDOW_AFTER_DAYS = 400
MAX_OCCURRENCES = 2000
UTC = dt.timezone.utc


def profile_dir():
    if sys.platform == "win32":
        base = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~\\AppData\\Roaming"), "Thunderbird")
    else:
        # o comum, o antigo, o do Snap (Ubuntu) e o do Flatpak: o primeiro que tiver perfis
        bases = [os.path.expanduser(p) for p in ("~/.config/thunderbird", "~/.thunderbird",
                                                 "~/snap/thunderbird/common/.thunderbird",
                                                 "~/.var/app/org.mozilla.Thunderbird/.thunderbird")]
        base = next((b for b in bases if os.path.exists(os.path.join(b, "profiles.ini"))), bases[0])
    ini = configparser.ConfigParser()
    ini.read(os.path.join(base, "profiles.ini"))
    # The [Install…] section names the profile Thunderbird actually opens.
    for section in ini.sections():
        if section.startswith("Install") and ini.has_option(section, "Default"):
            return os.path.join(base, ini.get(section, "Default"))
    for section in ini.sections():
        if ini.get(section, "Default", fallback="0") == "1":
            path = ini.get(section, "Path")
            relative = ini.get(section, "IsRelative", fallback="1") == "1"
            return os.path.join(base, path) if relative else path
    return None


PREF_RE = re.compile(r'^user_pref\("calendar\.registry\.([^.]+)\.([^"]+)",\s*(.*)\);$')


def read_calendars(profile):
    calendars = {}
    with open(os.path.join(profile, "prefs.js"), encoding="utf-8") as prefs:
        for line in prefs:
            match = PREF_RE.match(line.strip())
            if not match:
                continue
            cal_id, key, raw = match.groups()
            try:
                value = json.loads(raw)
            except ValueError:
                continue
            calendars.setdefault(cal_id, {"id": cal_id})[key] = value
    out = {}
    for cal_id, cal in calendars.items():
        if cal.get("disabled") or cal.get("type") == "storage":
            continue
        out[cal_id] = {
            "id": cal_id,
            "name": cal.get("name", ""),
            "color": cal.get("color", "#888888"),
            "account": cal.get("username", ""),
            "offline": bool(cal.get("cache.enabled")),
        }
    return out


def copy_db(profile, workdir):
    # Thunderbird keeps the cache in WAL mode under an exclusive lock, so no
    # other process can open it while it runs. A copy of the file plus its
    # WAL opens fine, and SQLite replays the WAL into the copy.
    source = os.path.join(profile, "calendar-data", "cache.sqlite")
    target = os.path.join(workdir, "cache.sqlite")
    shutil.copyfile(source, target)
    if os.path.exists(source + "-wal"):
        shutil.copyfile(source + "-wal", target + "-wal")
    return sqlite3.connect(target)


def zone(name):
    if not name or name in ("floating", "UTC", "utc"):
        return None if name == "floating" else UTC
    try:
        return ZoneInfo(name)
    except Exception:
        return UTC


def from_prtime(value, tzname):
    # PRTime is microseconds since the epoch. Floating times are stored as
    # their wall-clock value read as UTC.
    utc = dt.datetime.fromtimestamp(value / 1_000_000, UTC)
    tz = zone(tzname)
    if tz is None:
        return utc.replace(tzinfo=None)
    return utc.astimezone(tz)


def parse_ical_time(value, params):
    value = value.strip()
    if params.get("VALUE") == "DATE" or re.fullmatch(r"\d{8}", value):
        return dt.datetime.strptime(value[:8], "%Y%m%d")
    if value.endswith("Z"):
        return dt.datetime.strptime(value[:-1], "%Y%m%dT%H%M%S").replace(tzinfo=UTC)
    naive = dt.datetime.strptime(value, "%Y%m%dT%H%M%S")
    if "TZID" in params:
        return naive.replace(tzinfo=zone(params["TZID"]))
    return naive


def split_property(line):
    head, _, value = line.partition(":")
    parts = head.split(";")
    params = {}
    for part in parts[1:]:
        key, _, val = part.partition("=")
        params[key.upper()] = val.strip('"')
    return parts[0].upper(), params, value


def occurrence_key(moment, all_day):
    if all_day:
        return ("d", moment.date())
    if moment.tzinfo is None:
        return ("f", moment)
    return ("t", moment.astimezone(UTC))


def fix_until(rule_text, dtstart):
    # RRULE UNTIL has to match DTSTART: UTC when the start carries a zone,
    # plain when it is floating or a date.
    def repl(match):
        until = match.group(1)
        if dtstart.tzinfo is None:
            if until.endswith("Z"):
                moment = dt.datetime.strptime(until[:-1], "%Y%m%dT%H%M%S")
                return "UNTIL=" + moment.strftime("%Y%m%dT%H%M%S")
            if len(until) == 8:
                return "UNTIL=" + until + "T235959"
            return "UNTIL=" + until
        if until.endswith("Z"):
            return "UNTIL=" + until
        if len(until) == 8:
            moment = dt.datetime.strptime(until, "%Y%m%d").replace(hour=23, minute=59, second=59, tzinfo=dtstart.tzinfo)
        else:
            moment = dt.datetime.strptime(until, "%Y%m%dT%H%M%S").replace(tzinfo=dtstart.tzinfo)
        return "UNTIL=" + moment.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")

    return re.sub(r"UNTIL=([0-9TZ]+)", repl, rule_text)


def expand(dtstart, lines, window_start, window_end, all_day):
    rules = rrule.rruleset()
    has_rule = False
    excluded = set()
    for line in lines:
        name, params, value = split_property(line)
        if name == "RRULE":
            rules.rrule(rrule.rrulestr(fix_until(value, dtstart), dtstart=dtstart))
            has_rule = True
        elif name == "RDATE":
            for item in value.split(","):
                rules.rdate(match_zone(parse_ical_time(item, params), dtstart))
                has_rule = True
        elif name == "EXDATE":
            for item in value.split(","):
                excluded.add(occurrence_key(match_zone(parse_ical_time(item, params), dtstart), all_day))
    if not has_rule:
        return [dtstart]

    lo = match_zone(window_start, dtstart)
    hi = match_zone(window_end, dtstart)
    out = []
    for moment in rules.between(lo, hi, inc=True):
        if occurrence_key(moment, all_day) in excluded:
            continue
        out.append(moment)
        if len(out) >= MAX_OCCURRENCES:
            break
    return out


def match_zone(moment, reference):
    # Comparisons inside rruleset need both sides aware or both naive.
    if reference.tzinfo is None:
        if moment.tzinfo is not None:
            return moment.astimezone(UTC).replace(tzinfo=None)
        return moment
    if moment.tzinfo is None:
        return moment.replace(tzinfo=reference.tzinfo)
    return moment.astimezone(reference.tzinfo)


def occurrence_id(moment, all_day):
    if all_day:
        return moment.date().isoformat()
    if moment.tzinfo is None:
        return moment.strftime("%Y%m%dT%H%M%S")
    return moment.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def reminder_minutes(ical_string):
    # Só gatilhos relativos ao início ("15 minutos antes"). Um gatilho com data
    # fixa vale para uma ocorrência só, e um relativo ao fim do evento
    # dependeria da duração, então ambos ficam de fora.
    found = TRIGGER_RE.search(ical_string or "")
    if not found or "RELATED=END" in ical_string:
        return None
    parts = DURATION_RE.match(found.group(1).strip())
    if not parts:
        return None
    sign, weeks, days, hours, minutes, seconds = parts.groups()
    total = (int(weeks or 0) * 7 * 24 * 60 + int(days or 0) * 24 * 60
             + int(hours or 0) * 60 + int(minutes or 0) + int(seconds or 0) // 60)
    return total if sign else -total


def attendee_emails(ical_string):
    # Os endereços inteiros do convidado ("ana@" não é um pedaço de "mariana@"). A linha pode vir
    # dobrada em várias (RFC 5545): junta antes de procurar.
    unfolded = re.sub(r"\r?\n[ \t]", "", ical_string or "")
    return {m.lower() for m in re.findall(r'(?:mailto:|EMAIL=)"?([^;:,\s"]+)', unfolded, re.IGNORECASE)}


def meeting_url(props):
    conference = (props.get("X-GOOGLE-CONFERENCE") or "").strip()
    if conference.startswith("http"):
        return conference
    for key in ("LOCATION", "URL", "DESCRIPTION"):
        text = props.get(key) or ""
        found = MEETING_URL_RE.search(text)
        if found:
            return found.group(0).rstrip(".,;)>\"'")
    # Um "local" que é só um endereço na web costuma ser a própria chamada.
    location = (props.get("LOCATION") or "").strip()
    if location.startswith("http"):
        found = ANY_URL_RE.search(location)
        if found:
            return found.group(0)
    return ""


def meeting_label(url):
    for host, name in MEETING_SERVICES:
        if host in url:
            return name
    return "Link da chamada"


def emit(cal, row, start, duration, all_day, props, occurrence=""):
    entry = {
        "key": "%s|%s|%s" % (cal["id"], row["id"], occurrence),
        "calendar": cal["id"],
        "calendarName": cal["name"],
        "color": cal["color"],
        "title": row["title"] or "(no title)",
        "allDay": all_day,
        "location": props.get("LOCATION", ""),
    }
    url = meeting_url(props)
    if url:
        entry["url"] = url
        entry["urlLabel"] = meeting_label(url)
    end = start + duration
    if all_day:
        entry["startDate"] = start.date().isoformat()
        entry["endDate"] = max(end.date(), start.date() + dt.timedelta(days=1)).isoformat()
    else:
        if start.tzinfo is None:
            start = start.astimezone()
            end = end.astimezone()
        entry["start"] = int(start.timestamp() * 1000)
        entry["end"] = int(end.timestamp() * 1000)
    return entry


def ler():
    """O mesmo que main(), devolvendo o dicionário (o Fio no Windows chama direto, sem outro Python)."""
    profile = profile_dir()
    if not profile:
        return {"ok": False, "error": "no Thunderbird profile"}
    calendars = read_calendars(profile)
    if not os.path.exists(os.path.join(profile, "calendar-data", "cache.sqlite")):
        # Thunderbird só de e-mail, ou nenhum calendário com a cópia offline: agenda vazia, não erro
        return {"ok": True, "calendars": list(calendars.values()), "events": []}
    runtime = os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
    with tempfile.TemporaryDirectory(prefix="omarchy-calendar-", dir=runtime) as workdir:
        db = copy_db(profile, workdir)
        try:
            return collect(db, calendars)
        finally:
            db.close()


def main():
    print(json.dumps(ler(), ensure_ascii=False))


def collect(db, calendars):
    db.row_factory = sqlite3.Row

    now = dt.datetime.now(UTC)
    window_start = now - dt.timedelta(days=WINDOW_BEFORE_DAYS)
    window_end = now + dt.timedelta(days=WINDOW_AFTER_DAYS)

    props = {}
    wanted = ("LOCATION", "DESCRIPTION", "URL", "X-GOOGLE-CONFERENCE")
    for row in db.execute("SELECT cal_id, item_id, key, value, recurrence_id FROM cal_properties WHERE key IN (?, ?, ?, ?)", wanted):
        key = (row["cal_id"], row["item_id"], row["recurrence_id"])
        props.setdefault(key, {})[row["key"]] = str(row["value"] or "")

    reminders = {}
    for row in db.execute("SELECT cal_id, item_id, recurrence_id, icalString FROM cal_alarms"):
        minutes = reminder_minutes(row["icalString"])
        if minutes is None:
            continue
        key = (row["cal_id"], row["item_id"], row["recurrence_id"])
        if minutes not in reminders.setdefault(key, []):
            reminders[key].append(minutes)

    recurrence = {}
    for row in db.execute("SELECT cal_id, item_id, icalString FROM cal_recurrence"):
        recurrence.setdefault((row["cal_id"], row["item_id"]), []).append(row["icalString"].strip())

    # An invitation the calendar's own account turned down, for the whole
    # series (recurrence_id NULL) or for one occurrence.
    declined = set()
    for row in db.execute("SELECT cal_id, item_id, recurrence_id, icalString FROM cal_attendees WHERE icalString LIKE '%PARTSTAT=DECLINED%'"):
        cal = calendars.get(row["cal_id"])
        account = (cal or {}).get("account", "").lower()
        if account and account in attendee_emails(row["icalString"]):
            declined.add((row["cal_id"], row["item_id"], row["recurrence_id"]))

    rows = [dict(r) for r in db.execute(
        "SELECT cal_id, id, title, flags, ical_status, event_start, event_end, event_start_tz, event_end_tz,"
        " recurrence_id, recurrence_id_tz FROM cal_events")]

    # Overridden occurrences of a recurring event, keyed by what they replace.
    overrides = {}
    for row in rows:
        if row["recurrence_id"] is None:
            continue
        rid_all_day = bool(row["flags"] & FLAG_RECURRENCE_ID_ALLDAY)
        rid = from_prtime(row["recurrence_id"], row["recurrence_id_tz"])
        overrides.setdefault((row["cal_id"], row["id"]), set()).add(occurrence_key(rid, rid_all_day))

    events = []
    for row in rows:
        cal = calendars.get(row["cal_id"])
        if not cal or row["event_start"] is None:
            continue
        if (row["ical_status"] or "").upper() == "CANCELLED":
            continue
        if (row["cal_id"], row["id"], row["recurrence_id"]) in declined:
            continue
        all_day = bool(row["flags"] & FLAG_ALLDAY)
        start = from_prtime(row["event_start"], row["event_start_tz"])
        end_raw = row["event_end"] if row["event_end"] is not None else row["event_start"]
        end = from_prtime(end_raw, row["event_end_tz"] or row["event_start_tz"])
        if end.tzinfo is None and start.tzinfo is not None:
            end = end.replace(tzinfo=start.tzinfo)
        elif end.tzinfo is not None and start.tzinfo is None:
            end = end.astimezone(UTC).replace(tzinfo=None)
        duration = max(end - start, dt.timedelta(0))
        item_props = props.get((row["cal_id"], row["id"], row["recurrence_id"]), {})
        item_reminders = sorted(reminders.get((row["cal_id"], row["id"], row["recurrence_id"]), []), reverse=True)

        recurring = False
        if row["recurrence_id"] is not None:
            starts = [start]
            rid_all_day = bool(row["flags"] & FLAG_RECURRENCE_ID_ALLDAY)
            replaced_id = occurrence_id(from_prtime(row["recurrence_id"], row["recurrence_id_tz"]), rid_all_day)
        else:
            lines = recurrence.get((row["cal_id"], row["id"]), [])
            recurring = bool(lines)
            try:
                starts = expand(start, lines, window_start, window_end, all_day) if lines else [start]
            except Exception as error:
                print("skipping recurrence of %r: %s" % (row["title"], error), file=sys.stderr)
                starts = [start]
            replaced = overrides.get((row["cal_id"], row["id"]), set())
            starts = [s for s in starts if occurrence_key(s, all_day) not in replaced]

        for occurrence in starts:
            finish = occurrence + duration
            lo = match_zone(window_start, occurrence)
            hi = match_zone(window_end, occurrence)
            if finish < lo or occurrence > hi:
                continue
            if row["recurrence_id"] is not None:
                instance = replaced_id
            else:
                instance = occurrence_id(occurrence, all_day) if recurring else ""
            event = emit(cal, row, occurrence, duration, all_day, item_props, instance)
            if item_reminders:
                event["reminders"] = item_reminders
            events.append(event)

    def sort_key(event):
        if event["allDay"]:
            day = dt.datetime.fromisoformat(event["startDate"]).astimezone()
            return (int(day.timestamp() * 1000), 0, event["title"])
        return (event["start"], 1, event["title"])

    events.sort(key=sort_key)
    return {
        "ok": True,
        "generated": int(now.timestamp() * 1000),
        "calendars": list(calendars.values()),
        "events": events,
    }


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}))
