"""Datenquellen: Flugzeuge, Wetter, Flugrouten, FR24-Status, Raspberry und Ortssuche.

Es wird überall nur gelesen. Jede Quelle liegt in einem Zwischenspeicher
(Cached), damit fremde Server nicht unnötig oft gefragt werden.
"""
import glob
import hashlib
import json
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlencode

import soaring

USER_AGENT = "flugradar-pi/1.0"
AVIATION_WEATHER = "https://aviationweather.gov/api/data/"
ADSBDB = "https://api.adsbdb.com/v0/"
ADSB_LOL = "https://api.adsb.lol/v2/point/"
GEOCODING = "https://geocoding-api.open-meteo.com/v1/search?"
# Hier legen die üblichen Empfangsprogramme ihre Daten ab (für receiver.url = "auto")
RECEIVER_FOLDERS = ("/run/readsb", "/run/dump1090-fa", "/run/dump1090-mutability")
DATABASE_FOLDER = "/usr/share/dump1090-mutability/html/db"   # Kennzeichen und Typen
ICAO_HEX = re.compile(r"[0-9A-F]{6}")
CALLSIGN = re.compile(r"[A-Z]{3}[0-9][A-Z0-9]{0,4}")


def fetch_json(where, timeout=6):
    """Liest JSON von einer Internetadresse oder aus einer Datei."""
    if where.startswith("/"):
        with open(where, "rb") as fh:
            return json.load(fh)
    request = urllib.request.Request(where, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=timeout) as answer:
        body = answer.read()
    return json.loads(body) if body.strip() else None


class Cached:
    """Hält den letzten guten Wert; bei Fehlern bleibt er mit seiner Uhrzeit erhalten."""

    def __init__(self, load, seconds, retry):
        self.load, self.seconds, self.retry = load, seconds, retry
        self.lock = threading.Lock()
        self.data, self.time, self.next, self.error = None, 0, 0, None

    def get(self):
        with self.lock:
            if time.time() >= self.next:
                try:
                    self.data = self.load()
                    self.time, self.error = time.time(), None
                    self.next = self.time + self.seconds
                except Exception as e:     # Netz weg, Dienst gestört, kaputtes JSON
                    self.error = str(e) or type(e).__name__
                    self.next = time.time() + self.retry
            return {"data": self.data, "time": self.time, "error": self.error}


def normalize(a):
    """Bringt die Feldnamen von dump1090, readsb und adsb.lol auf einen Stand."""
    def first(*names):
        return next((a[n] for n in names if a.get(n) is not None), None)
    out = {"hex": str(a.get("hex", "")).lstrip("~"), "flight": a.get("flight"), "squawk": a.get("squawk"),
           "lat": a.get("lat"), "lon": a.get("lon"), "track": a.get("track"), "rssi": a.get("rssi"),
           "seen": a.get("seen", 999), "seen_pos": a.get("seen_pos"),
           "altitude": first("altitude", "alt_baro", "alt_geom"), "speed": first("speed", "gs"),
           "vert_rate": first("vert_rate", "baro_rate", "geom_rate"),
           "reg": a.get("r"), "type": a.get("t")}
    return {k: v for k, v in out.items() if v is not None}


class Sources:
    """Alle Daten für eine bestimmte Einstellung. Nach dem Speichern entsteht ein neues Objekt."""

    def __init__(self, cfg, old=None):
        self.cfg = cfg
        # Kurzzeichen der Einstellungen: Ändert es sich, lädt die Anzeige neu
        self.version = hashlib.sha256(json.dumps(cfg, sort_keys=True).encode()).hexdigest()[:12]
        internet = cfg["source"] == "internet"
        self.aircraft = Cached(self.load_internet if internet else self.load_receiver,
                               cfg["internet"]["seconds"] if internet else 0.8, 15 if internet else 2)
        self.stats = Cached(lambda: fetch_json(self.receiver() + "/stats.json", 3), 10, 10)
        self.fr24 = Cached(lambda: fetch_json(cfg["fr24"]["url"], 3), 5, 5)
        self.metar = Cached(lambda: self.load_weather("metar"), 300, 60)
        self.taf = Cached(lambda: self.load_weather("taf"), 900, 60)
        self.soar = Cached(self.load_soaring, 3 * 3600, 60)
        self.database, self.known = {}, {}
        self.details, self.details_lock = {}, threading.Lock()
        if old:
            self.keep_from(old)

    def keep_from(self, old):
        """Übernimmt nach dem Speichern alles, was von der Änderung nicht betroffen ist."""
        depends_on = {"aircraft": ("source", "receiver", "internet", "home"), "stats": ("receiver",), "fr24": ("fr24",),
                      "metar": ("airports", "fields"), "taf": ("airports", "fields"),
                      "soar": ("fields", "soaring", "timezone", "home")}
        for name, keys in depends_on.items():
            if all(old.cfg[k] == self.cfg[k] for k in keys):
                setattr(self, name, getattr(old, name))

    # ---------- Flugzeuge ----------
    def receiver(self):
        """Ordner oder Adresse, unter der aircraft.json liegt."""
        where = self.cfg["receiver"]["url"].rstrip("/")
        if where == "auto":
            def age(folder):
                try:
                    return os.path.getmtime(folder + "/aircraft.json")
                except OSError:
                    return 0
            best = max(RECEIVER_FOLDERS, key=age)
            if not age(best):
                raise RuntimeError("Kein Empfangsprogramm gefunden")
            return best
        # Webseiten von dump1090 und readsb haben die Daten im Unterordner data
        return where if where.startswith("/") or where.endswith("/data") else where + "/data"

    def load_receiver(self):
        where = self.receiver()
        data = fetch_json(where + "/aircraft.json", 3)
        # Eine liegen gebliebene Datei würde sonst alte Flugzeuge als aktuell zeigen
        if where.startswith("/") and time.time() - data.get("now", 0) > 60:
            raise RuntimeError("Das Empfangsprogramm liefert keine neuen Daten")
        out = []
        for a in data.get("aircraft", []):
            a = normalize(a)
            if a["seen"] <= 60:
                if "reg" not in a:
                    a.update(self.lookup(a["hex"]))
                out.append(a)
        return out

    def load_internet(self):
        home = self.cfg["home"]
        if home["lat"] is None:
            return []
        miles = min(250, round(self.cfg["internet"]["radius_km"] / 1.852))
        # Auf zwei Nachkommastellen (etwa 1 km) gerundet: genauer muss den Standort niemand kennen
        data = fetch_json(f"{ADSB_LOL}{home['lat']:.2f}/{home['lon']:.2f}/{miles}", 10)
        return [a for a in map(normalize, data.get("ac") or []) if a["seen"] <= 60]

    def lookup(self, icao):
        """Kennzeichen und Typ aus der Datenbank von dump1090 (falls installiert).

        Die Datenbank ist nach den Anfangszeichen der Kennung auf Dateien verteilt;
        "children" nennt die Dateien, in denen es genauer weitergeht.
        """
        icao = icao.upper()
        if icao in self.known:
            return self.known[icao]
        found = {}
        if ICAO_HEX.fullmatch(icao) and os.path.isdir(DATABASE_FOLDER):
            for length in range(1, 6):
                key, rest = icao[:length], icao[length:]
                if key not in self.database:
                    try:
                        self.database[key] = fetch_json(f"{DATABASE_FOLDER}/{key}.json")
                    except (OSError, ValueError):
                        self.database[key] = {}
                block = self.database[key]
                if rest in block:
                    found = {"reg": block[rest].get("r"), "type": block[rest].get("t")}
                    break
                if key + rest[0] not in block.get("children", []):
                    break
        if len(self.known) > 5000:
            self.known.clear()
        self.known[icao] = found
        return found

    # ---------- Wetter ----------
    def load_weather(self, kind):
        ids = [a["id"] for a in self.cfg["airports"]]
        # Auch für eigene Plätze mit ICAO-Kennung fragen, dort kann es Messwerte geben
        ids += [f["id"] for f in self.cfg["fields"] if re.fullmatch(r"[A-Z]{4}", f["id"]) and f["id"] not in ids]
        if not ids:
            return {}
        rows = fetch_json(f"{AVIATION_WEATHER}{kind}?ids={','.join(ids)}&format=json", 12) or []
        return {r["icaoId"]: r for r in rows}

    def load_soaring(self):
        if not self.cfg["fields"]:
            return None
        return soaring.load(fetch_json, self.cfg["fields"], self.cfg["timezone"],
                            self.map_center() if self.cfg["soaring"]["enabled"] else None)

    def map_center(self):
        main = [f for f in self.cfg["fields"] if f["id"] == self.cfg["soaring"]["field"]]
        place = main[0] if main else self.cfg["home"]
        return None if place["lat"] is None else (place["lat"], place["lon"])

    # ---------- Antworten für die Webseite (api_<name> gehört zu /api/<name>) ----------
    def api_config(self, _q):
        keys = ("home", "timezone", "source", "routes", "airports", "fields", "soaring",
                "skysight", "screensaver", "map")
        center = self.map_center()
        return dict({k: self.cfg[k] for k in keys}, fr24=self.cfg["fr24"]["enabled"], version=self.version,
                    area=soaring.area(center) if center else None)

    def api_aircraft(self, _q):
        if self.cfg["source"] == "none":
            return {"aircraft": [], "error": None, "version": self.version}
        res = self.aircraft.get()
        return {"aircraft": res["data"] or [], "error": res["error"], "version": self.version}

    def api_weather(self, _q):
        return {"metar": self.metar.get(), "taf": self.taf.get()}

    def api_soar(self, _q):
        return self.soar.get()

    def api_details(self, q):
        """Flugroute und, falls unbekannt, Kennzeichen und Typ eines angetippten Flugzeugs."""
        call = q.get("cs", [""])[0].strip().upper()
        icao = q.get("hex", [""])[0].strip().upper()
        out = {"route": None, "aircraft": None}
        if not self.cfg["routes"]:
            return out
        if CALLSIGN.fullmatch(call):
            out["route"] = self.adsbdb("callsign/" + call, self.read_route)
        if ICAO_HEX.fullmatch(icao):
            out["aircraft"] = self.adsbdb("aircraft/" + icao, self.read_aircraft)
        return out

    def adsbdb(self, path, read):
        with self.details_lock:
            hit = self.details.get(path)
            if hit and hit[0] > time.time():
                return hit[1]
            keep, result = 6 * 3600, None
            try:
                result = read(fetch_json(ADSBDB + path, 6)["response"])
            except urllib.error.HTTPError as e:
                if e.code != 404:          # 404 heißt: dort nicht bekannt
                    keep = 60
            except Exception:
                keep = 60
            if len(self.details) > 2000:
                self.details.clear()
            self.details[path] = (time.time() + keep, result)
            return result

    @staticmethod
    def read_route(answer):
        def place(p):
            return {"iata": p["iata_code"], "city": p["municipality"]}
        route = answer["flightroute"]
        return {"from": place(route["origin"]), "to": place(route["destination"]),
                "airline": (route.get("airline") or {}).get("name")}

    @staticmethod
    def read_aircraft(answer):
        return {"reg": answer["aircraft"]["registration"], "type": answer["aircraft"]["icao_type"]}

    def api_status(self, _q):
        out = {"fr24": None, "fr24_error": None, "rx": None, "rx_error": None, "pi": raspberry()}
        if self.cfg["fr24"]["enabled"]:
            fr = self.fr24.get()
            # Bewusst nur ausgewählte Felder: monitor.json enthält auch den geheimen FR24-Schlüssel
            keep = ("feed_status", "feed_alias", "feed_num_ac_tracked")
            out["fr24"] = {k: fr["data"].get(k) for k in keep} if fr["data"] else None
            out["fr24_error"] = fr["error"]
        if self.cfg["source"] == "receiver":
            st = self.stats.get()
            local = (st["data"] or {}).get("last1min", {}).get("local", {})
            if local:
                out["rx"] = {"noise": local.get("noise"), "signal": local.get("signal"),
                             "accepted": sum(local.get("accepted", []))}
            out["rx_error"] = st["error"]
        return out


def raspberry():
    """Temperatur, Laufzeit und Stromversorgung; auf anderen Rechnern bleiben die Werte leer."""
    def read(path):
        try:
            with open(path) as fh:
                return fh.read().strip()
        except OSError:
            return None
    temp, uptime, low = read("/sys/class/thermal/thermal_zone0/temp"), read("/proc/uptime"), None
    for folder in glob.glob("/sys/class/hwmon/hwmon*"):
        if read(folder + "/name") == "rpi_volt":
            low = read(folder + "/in0_lcrit_alarm")
    return {"temp": int(temp) / 1000 if temp else None,
            "uptime": float(uptime.split()[0]) if uptime else None,
            "undervoltage": None if low is None else low != "0"}


# ---------- Suche für die Einstellungsseite ----------
def search_place(name):
    rows = (fetch_json(GEOCODING + urlencode({"name": name, "count": 6, "language": "de"}), 10) or {}).get("results")
    return [{"name": r["name"], "region": ", ".join(x for x in (r.get("admin1"), r.get("country")) if x),
             "lat": round(r["latitude"], 4), "lon": round(r["longitude"], 4), "timezone": r.get("timezone")}
            for r in rows or []]


def distance_km(lat1, lon1, lat2, lon2):
    a, b, c, d = map(math.radians, (lat1, lon1, lat2, lon2))
    h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def search_stations(lat, lon):
    """Die nächsten Flughäfen mit Wettermeldungen, der nächste zuerst."""
    dlat, dlon = 1.2, 1.2 / max(0.1, math.cos(math.radians(lat)))
    box = f"{lat - dlat:.2f},{lon - dlon:.2f},{lat + dlat:.2f},{lon + dlon:.2f}"
    rows = fetch_json(f"{AVIATION_WEATHER}stationinfo?bbox={box}&format=json", 15) or []
    out = [{"id": r["icaoId"], "name": tidy_name(r["site"]), "taf": "TAF" in r["siteType"],
            "km": round(distance_km(lat, lon, r["lat"], r["lon"]))}
           for r in rows if r.get("icaoId") and "METAR" in (r.get("siteType") or [])]
    return sorted(out, key=lambda r: r["km"])[:12]


def tidy_name(name):
    return re.sub(r"\s*\b(Arpt|Intl|Airport|AIRPORT|Airfield|AIRFIELD|AD)\b", "", name).strip(" /,")


def search_airfield(icao):
    """Lage und längste Piste eines Platzes mit ICAO-Kennung; None, wenn unbekannt."""
    if not re.fullmatch(r"[A-Z][A-Z0-9]{3}", icao):
        return None
    rows = fetch_json(f"{AVIATION_WEATHER}airport?ids={icao}&format=json", 12)
    if not rows:
        return None
    a = rows[0]
    out = {"id": icao, "name": tidy_name(a["name"]).title(), "lat": a["lat"], "lon": a["lon"], "elev": a["elev"]}

    def feet(runway):
        m = re.match(r"\d+", runway.get("dimension") or "")
        return int(m[0]) if m else 0
    runways = [r for r in a.get("runways") or [] if re.fullmatch(r"\d{2}[LRC]?/\d{2}[LRC]?", r.get("id") or "")]
    if runways:
        r = max(runways, key=feet)
        ends = r["id"].split("/")
        heading = r.get("alignment")
        out.update(rwy=ends, hdg=heading if isinstance(heading, (int, float)) else int(ends[0][:2]) * 10,
                   len=round(feet(r) * 0.3048) or None, grass=r.get("surface") not in ("H", "A", "C"))
    return out
