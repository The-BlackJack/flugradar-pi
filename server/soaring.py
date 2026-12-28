"""Segelflugwetter aus freien Modelldaten (DWD ICON über open-meteo.com).

Eigene Näherung, KEINE SkySight-Werte: Ein am Boden erwärmtes Luftpaket
steigt trockenadiabatisch, bis es so kalt ist wie die Umgebung. Aus Höhe und
Wärmestrom folgt das Steigen, daraus die mögliche Strecke eines
Standardklasse-Flugzeugs. Verschickt werden nur Koordinaten von Flugplätzen
und eines festen Rasters.
"""
import math
from urllib.parse import urlencode

URL = "https://api.open-meteo.com/v1/forecast?forecast_days=4"
LEVELS = (1000, 975, 950, 925, 900, 850, 800, 700)
CLOUD_LEVELS = LEVELS + (600, 500, 400, 300)
SURFACE = ("temperature_2m", "dew_point_2m", "sensible_heat_flux", "precipitation")
EXTRA = ("wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "cloud_cover",
         "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high")
ROWS, COLUMNS = 9, 10          # Raster der Karte
LAT_STEP, LON_STEP = 0.27, 0.279  # Grad; die Länge gilt am Äquator und wird unten umgerechnet
MIN_TOP = 600      # m über Grund: darunter kein Streckenflug
SINK = 0.7         # m/s Eigensinken beim Kreisen


def thermal(elev, t, td, flux, rain, profile):
    """-> (Steigen m/s, Obergrenze m MSL, Quellwolken ja/nein)"""
    heat = -flux                              # Modell: nach oben gerichtet ist negativ
    if heat < 20 or rain > 0.2:
        return 0.0, None, False
    h0, d0, top = elev, 0.0, None
    for h, te in profile:                     # (Höhe, Umgebungstemperatur) aufsteigend
        if h <= elev + 50:
            continue
        diff = t - 0.0098 * (h - elev) - te   # > 0: Paket ist noch wärmer
        if diff <= 0:
            top = h0 + (h - h0) * d0 / (d0 - diff) if d0 > 0 else h0
            break
        h0, d0 = h, diff
    if top is None:
        top = h0
    base = elev + 125 * max(0, t - td)
    cumulus = base < top
    top = min(top, base)
    depth = top - elev
    if depth < 150:
        return 0.0, None, False
    w = (9.81 / (t + 273) * heat / 1200 * depth) ** (1 / 3)
    return max(0.0, w - SINK), top, cumulus


def cross_country(climb):
    """Reisegeschwindigkeit km/h nach McCready, Polare grob wie LS4."""
    if climb < 0.3:
        return 0.0
    best = 0
    for v in range(90, 201, 5):
        sink = 0.60 + 0.0053 * (v - 90) + 0.000145 * (v - 90) ** 2
        best = max(best, v * climb / (climb + sink))
    return best


def hours(loc):
    h, elev = loc["hourly"], loc["elevation"]
    out = []
    for i in range(len(h["time"])):
        v = [h[k][i] for k in SURFACE]
        prof = [(h[f"geopotential_height_{p}hPa"][i], h[f"temperature_{p}hPa"][i]) for p in LEVELS]
        if None in v or any(None in p for p in prof):
            out.append(None)
            continue
        climb, top, cu = thermal(elev, *v, prof)
        km = cross_country(climb) if top and top - elev >= MIN_TOP else 0
        out.append({"climb": round(climb, 2), "top": top and round(top), "cu": cu, "km": km})
    return out


def day_sums(hrs):
    days = []
    for d in range(0, len(hrs), 24):
        part = [x for x in hrs[d:d + 24] if x]
        good = [i for i, x in enumerate(hrs[d:d + 24]) if x and x["km"]]
        days.append({"km": round(sum(x["km"] for x in part)) if part else None,
                     "climb": max((x["climb"] for x in part), default=None),
                     "top": max((x["top"] or 0 for x in part), default=0) or None,
                     "from": good[0] if good else None, "to": good[-1] + 1 if good else None})
    return days


def layers(loc, i):
    """Wolkenschichten eines Zeitpunkts: Untergrenze in ft über Grund und Bedeckung."""
    h, out, open_ = loc["hourly"], [], False
    for p in CLOUD_LEVELS:
        z, c = h[f"geopotential_height_{p}hPa"][i], h[f"cloud_cover_{p}hPa"][i]
        if z is None or c is None or z < loc["elevation"] + 30:
            continue
        if c < 10:
            open_ = False
        elif open_:
            out[-1][1] = max(out[-1][1], c)
        else:
            out.append([round((z - loc["elevation"]) * 3.28084), c])
            open_ = True
    return out


def area(center):
    """Ränder der Karte rund um den Hauptplatz: {"lat": [Süd, Nord], "lon": [West, Ost]}"""
    lat, lon = center
    dlat = LAT_STEP * (ROWS - 1) / 2
    dlon = LON_STEP / max(0.1, math.cos(math.radians(lat))) * (COLUMNS - 1) / 2
    return {"lat": [lat - dlat, lat + dlat], "lon": [lon - dlon, lon + dlon]}


def spread(ends, n):
    """n gleichmäßig verteilte Werte zwischen den beiden Enden"""
    return [ends[0] + i * (ends[1] - ends[0]) / (n - 1) for i in range(n)]


def load(fetch, fields, tz, center=None):
    """Vorhersage für alle Plätze und, wenn center angegeben ist, für die Karte."""
    def query(points, names):
        q = {"latitude": ",".join(f"{p[0]:.4f}" for p in points),
             "longitude": ",".join(f"{p[1]:.4f}" for p in points),
             "models": "icon_seamless", "timezone": tz, "wind_speed_unit": "kn",
             "hourly": ",".join(names)}
        res = fetch(URL + "&" + urlencode(q, safe=",/"), 30)
        return res if isinstance(res, list) else [res]

    prof = [f"{k}_{p}hPa" for p in LEVELS for k in ("temperature", "geopotential_height")]
    cloud = [f"cloud_cover_{p}hPa" for p in CLOUD_LEVELS] + \
            [f"geopotential_height_{p}hPa" for p in CLOUD_LEVELS if p not in LEVELS]
    out = {}
    places = query([(f["lat"], f["lon"]) for f in fields], [*SURFACE, *EXTRA, *prof, *cloud])
    for f, loc in zip(fields, places):
        hrs, h = hours(loc), loc["hourly"]
        out[f["id"]] = {"elev": loc["elevation"], "days": day_sums(hrs), "hours": [
            dict(x or {}, temp=h["temperature_2m"][i], dew=h["dew_point_2m"][i],
                 rain=h["precipitation"][i], wspd=h["wind_speed_10m"][i],
                 wdir=h["wind_direction_10m"][i], wgst=h["wind_gusts_10m"][i],
                 cover=h["cloud_cover"][i], low=h["cloud_cover_low"][i],
                 mid=h["cloud_cover_mid"][i], high=h["cloud_cover_high"][i],
                 layers=layers(loc, i)) for i, x in enumerate(hrs)]}
    dates = [t[:10] for t in places[0]["hourly"]["time"][::24]]
    result = {"dates": dates, "fields": out, "map": None}
    if center:
        box = area(center)
        points = [(a, b) for a in spread(box["lat"], ROWS) for b in spread(box["lon"], COLUMNS)]
        grid = [day_sums(hours(x)) for x in query(points, [*SURFACE, *prof])]
        result["map"] = dict(box, ny=ROWS, nx=COLUMNS,
                             km=[[g[d]["km"] for g in grid] for d in range(len(dates))],
                             climb=[[g[d]["climb"] for g in grid] for d in range(len(dates))])
    return result
