"""Einstellungen: Vorgaben, Prüfung, Laden und Speichern.

Alle Einstellungen stehen in einer einzigen JSON-Datei (auf dem Raspberry
/etc/flugradar/config.json). Was dort fehlt, kommt aus DEFAULTS.
Jede Einstellung ist in docs/EINSTELLUNGEN.md erklärt.
"""
import copy
import json
import os
import re
import tempfile
from zoneinfo import ZoneInfo

# Ansichten, die der Bildschirmschoner zeigen kann (gleiche Namen wie in web/js/app.js)
VIEWS = ["radar", "runway", "clouds", "metar", "taf", "days", "detail", "map"]

DEFAULTS = {
    "home": {"name": "", "lat": None, "lon": None},
    "timezone": "Europe/Berlin",
    "source": "receiver",                  # receiver, internet oder none
    "receiver": {"url": "auto"},           # auto, ein Ordner oder eine http-Adresse
    "internet": {"radius_km": 200, "seconds": 10},
    "fr24": {"enabled": False, "url": "http://127.0.0.1:8754/monitor.json"},
    "routes": True,
    "airports": [],
    "fields": [],
    "soaring": {"enabled": True, "field": ""},
    "skysight": {"client_id": ""},
    "screensaver": {"enabled": True, "idle_seconds": 60, "step_seconds": 8, "views": VIEWS},
    "map": {"tiles": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
            "attribution": "© OpenStreetMap-Mitwirkende", "zoom": 7.6},
    "bind": "0.0.0.0",
    "port": 8090,
}


class SettingsError(ValueError):
    """Ungültige Einstellung; der Text ist für den Nutzer gedacht."""


# ---------- kleine Prüfhelfer ----------
def number(value, what, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise SettingsError(f"{what}: bitte eine Zahl von {low} bis {high} angeben.")
    return value


def text(value, what, longest=60, empty=True):
    if not isinstance(value, str) or len(value) > longest or (not empty and not value.strip()):
        raise SettingsError(f"{what}: bitte einen Text mit höchstens {longest} Zeichen angeben.")
    return value.strip()


def flag(value, what):
    if not isinstance(value, bool):
        raise SettingsError(f"{what}: bitte ja (true) oder nein (false) angeben.")
    return value


def web_address(value, what):
    value = text(value, what, 300, empty=False)
    if not re.match(r"https?://[^\s/]+", value):
        raise SettingsError(f"{what}: Die Adresse muss mit http:// oder https:// beginnen.")
    return value


def items(value, what, most):
    if not isinstance(value, list) or len(value) > most or not all(isinstance(x, dict) for x in value):
        raise SettingsError(f"{what}: bitte höchstens {most} Einträge angeben.")
    return value


# ---------- Prüfung ----------
def merge(base, changes):
    """Änderungen über die Grundlage legen. Listen werden als Ganzes ersetzt."""
    if not isinstance(changes, dict):
        raise SettingsError("Die Einstellungen müssen ein JSON-Objekt sein.")
    out = copy.deepcopy(base)
    for key, value in changes.items():
        if key not in base:
            raise SettingsError(f"Unbekannte Einstellung: {key}")
        if isinstance(base[key], dict):
            out[key] = merge(base[key], value)
        else:
            out[key] = copy.deepcopy(value)
    return out


def clean_airport(a):
    code = text(a.get("id", ""), "Flughafen-Kennung", 4).upper()
    if not re.fullmatch(r"[A-Z][A-Z0-9]{3}", code):
        raise SettingsError(f"Flughafen „{code}“: Die ICAO-Kennung hat vier Zeichen, zum Beispiel EDDK.")
    return {"id": code, "name": text(a.get("name", ""), f"Name von {code}", 40),
            "clouds": flag(a.get("clouds", False), f"Wolkenansicht für {code}")}


def clean_field(f):
    fid = text(f.get("id", ""), "Kürzel des Platzes", 12, empty=False)
    what = f"Platz {fid}"
    runway = f.get("rwy")
    if not isinstance(runway, list) or len(runway) != 2 or \
            not all(isinstance(r, str) and re.fullmatch(r"\d{2}[LRC]?", r) for r in runway):
        raise SettingsError(f"{what}: Die Piste braucht zwei Kennungen, zum Beispiel 07 und 25.")
    elev = f.get("elev")
    return {
        "id": fid, "name": text(f.get("name", ""), f"{what}, Name", 40, empty=False),
        "lat": number(f.get("lat"), f"{what}, Breite", -85, 85),
        "lon": number(f.get("lon"), f"{what}, Länge", -180, 180),
        "elev": None if elev is None else number(elev, f"{what}, Höhe", -400, 6000),
        "rwy": list(runway), "hdg": number(f.get("hdg"), f"{what}, Pistenrichtung", 0, 360),
        "len": number(f.get("len"), f"{what}, Pistenlänge", 50, 6000),
        "grass": flag(f.get("grass", False), f"{what}, Graspiste"),
        "glider": flag(f.get("glider", False), f"{what}, Segelflugplatz"),
    }


def clean(raw):
    """Prüft alles und gibt vollständige Einstellungen zurück, sonst SettingsError."""
    cfg = merge(DEFAULTS, raw)
    home = cfg["home"]
    text(home["name"], "Name des Standorts", 40)
    if (home["lat"] is None) != (home["lon"] is None):
        raise SettingsError("Standort: Es fehlt die Breite oder die Länge.")
    if home["lat"] is not None:
        number(home["lat"], "Standort, Breite", -85, 85)
        number(home["lon"], "Standort, Länge", -180, 180)
    try:
        ZoneInfo(cfg["timezone"])
    except Exception:
        raise SettingsError("Zeitzone: unbekannter Name. Beispiel: Europe/Berlin") from None
    if cfg["source"] not in ("receiver", "internet", "none"):
        raise SettingsError("Flugzeugdaten: erlaubt sind receiver, internet und none.")
    where = text(cfg["receiver"]["url"], "Empfänger-Adresse", 300, empty=False)
    if where != "auto" and not where.startswith("/"):
        web_address(where, "Empfänger-Adresse")
    number(cfg["internet"]["radius_km"], "Umkreis", 10, 460)
    number(cfg["internet"]["seconds"], "Abstand der Internet-Abfragen", 5, 300)
    flag(cfg["fr24"]["enabled"], "FR24-Status")
    web_address(cfg["fr24"]["url"], "FR24-Adresse")
    flag(cfg["routes"], "Flugrouten")
    cfg["airports"] = [clean_airport(a) for a in items(cfg["airports"], "Flughäfen", 6)]
    cfg["fields"] = [clean_field(f) for f in items(cfg["fields"], "Eigene Plätze", 4)]
    for what, group in (("Flughafen", cfg["airports"]), ("Platz", cfg["fields"])):
        ids = [x["id"] for x in group]
        if len(set(ids)) != len(ids):
            raise SettingsError(f"{what}: Ein Kürzel kommt doppelt vor.")
    flag(cfg["soaring"]["enabled"], "Segelflugwetter")
    text(cfg["soaring"]["field"], "Hauptplatz fürs Segelflugwetter", 12)
    ids = [f["id"] for f in cfg["fields"]]
    if cfg["soaring"]["field"] not in ids:      # Platz gelöscht oder noch keiner gewählt
        glider = [f["id"] for f in cfg["fields"] if f["glider"]]
        cfg["soaring"]["field"] = (glider or ids or [""])[0]
    if not re.fullmatch(r"[\w-]{0,100}", text(cfg["skysight"]["client_id"], "SkySight-Client-ID", 100)):
        raise SettingsError("SkySight-Client-ID: Erlaubt sind nur Buchstaben, Ziffern, _ und -.")
    saver = cfg["screensaver"]
    flag(saver["enabled"], "Bildschirmschoner")
    number(saver["idle_seconds"], "Bildschirmschoner, Wartezeit", 10, 3600)
    number(saver["step_seconds"], "Bildschirmschoner, Wechsel", 3, 600)
    if not isinstance(saver["views"], list) or any(v not in VIEWS for v in saver["views"]):
        raise SettingsError("Bildschirmschoner: unbekannte Ansicht. Erlaubt: " + ", ".join(VIEWS))
    saver["views"] = [v for v in VIEWS if v in saver["views"]]
    tiles = web_address(cfg["map"]["tiles"], "Kartenadresse")
    if not all(k in tiles for k in ("{z}", "{x}", "{y}")):
        raise SettingsError("Kartenadresse: {z}, {x} und {y} müssen darin vorkommen.")
    text(cfg["map"]["attribution"], "Kartenhinweis", 120)
    number(cfg["map"]["zoom"], "Kartenausschnitt", 5, 13)
    text(cfg["bind"], "Netzwerk", 45, empty=False)
    if number(cfg["port"], "Port", 1024, 65535) != int(cfg["port"]):
        raise SettingsError("Port: bitte eine ganze Zahl angeben.")
    return cfg


# ---------- Datei ----------
def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            raw = json.load(fh)
    except FileNotFoundError:
        raw = {}
    except json.JSONDecodeError as e:
        raise SettingsError(f"{path} ist kein gültiges JSON (Zeile {e.lineno}: {e.msg}).") from None
    return clean(raw)


def save(path, cfg):
    """Erst vollständig schreiben, dann umbenennen: So bleibt bei Stromausfall die alte Datei heil."""
    folder = os.path.dirname(os.path.abspath(path))
    fd, tmp = tempfile.mkstemp(dir=folder, prefix=".config-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(cfg, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except BaseException:
        os.unlink(tmp)
        raise
