"""Automatische Prüfungen ohne Internet und ohne Empfänger.

Aufruf im Projektordner:  python3 -m unittest discover tests
"""
import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "server"))
import server  # noqa: E402
import settings  # noqa: E402
import soaring  # noqa: E402
import sources  # noqa: E402

FIELD = {"id": "Test", "name": "Testplatz", "lat": 50.0, "lon": 8.0, "rwy": ["07", "25"], "hdg": 70, "len": 900}


class Settings(unittest.TestCase):
    def test_empty_file_gives_defaults(self):
        self.assertEqual(settings.clean({}), settings.DEFAULTS)

    def test_example_files_are_valid(self):
        for name in ("beispiel-flugradar.json", "beispiel-minimal.json"):
            settings.load(os.path.join(ROOT, "docs", name))

    def test_wrong_values_are_refused(self):
        wrong = [
            {"unbekannt": 1}, {"port": "8090"}, {"port": 80}, {"port": 8090.5}, {"source": "radio"}, {"timezone": "Mond"},
            {"home": {"lat": 50}}, {"home": {"lat": 100, "lon": 0}}, {"airports": [{"id": "KÖLN"}]},
            {"airports": [{"id": "EDDK"}, {"id": "eddk"}]}, {"fields": [dict(FIELD, rwy=["7", "25"])]},
            {"fields": [dict(FIELD, lat=None)]}, {"fields": [dict(FIELD, id=str(i)) for i in range(5)]},
            {"screensaver": {"views": ["kino"]}}, {"map": {"tiles": "https://example.org/karte.png"}},
            {"map": {"tiles": "javascript:{z}{x}{y}"}}, {"skysight": {"client_id": "<b>"}}, {"routes": "ja"}, [], {"home": 5},
        ]
        for raw in wrong:
            with self.subTest(raw=raw), self.assertRaises(settings.SettingsError):
                settings.clean(raw)

    def test_main_field_follows_the_list(self):
        glider = dict(FIELD, id="Segel", glider=True)
        self.assertEqual(settings.clean({"fields": [FIELD, glider], "soaring": {"field": "weg"}})["soaring"]["field"], "Segel")
        self.assertEqual(settings.clean({"soaring": {"field": "weg"}})["soaring"]["field"], "")

    def test_save_and_load(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "config.json")
            cfg = settings.clean({"home": {"name": "Köln", "lat": 50.9, "lon": 7}, "fields": [FIELD]})
            settings.save(path, cfg)
            self.assertEqual(settings.load(path), cfg)
            self.assertEqual(os.listdir(folder), ["config.json"])
            with open(path, "w") as fh:
                fh.write("{ kaputt")
            with self.assertRaisesRegex(settings.SettingsError, "Zeile 1"):
                settings.load(path)


class Sources(unittest.TestCase):
    def test_field_names_of_all_receivers(self):
        old = sources.normalize({"hex": "3c1234", "altitude": 3000, "speed": 200, "vert_rate": -64, "seen": 1})
        new = sources.normalize({"hex": "~3c1234", "alt_baro": 3000, "gs": 200, "baro_rate": -64, "seen": 1, "r": "D-ABCD", "t": "A320"})
        self.assertEqual(old, {k: v for k, v in new.items() if k not in ("reg", "type")})
        self.assertEqual((new["reg"], new["type"]), ("D-ABCD", "A320"))

    def test_receiver_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            before, sources.RECEIVER_FOLDERS = sources.RECEIVER_FOLDERS, (folder,)
            try:
                src = sources.Sources(settings.clean({}))
                self.assertIn("Kein Empfangsprogramm", src.api_aircraft({})["error"])

                def write(now):
                    with open(os.path.join(folder, "aircraft.json"), "w") as fh:
                        json.dump({"now": now, "aircraft": [{"hex": "3c1234", "seen": 2}, {"hex": "3c9999", "seen": 90}]}, fh)
                original = sources.fetch_json      # damit der Test auch unter Windows läuft
                def read(path, timeout=6):
                    with open(path) as fh:
                        return json.load(fh)
                sources.fetch_json = read
                src.receiver = lambda: folder
                try:
                    write(time.time())
                    self.assertEqual([a["hex"] for a in src.load_receiver()], ["3c1234"])
                finally:
                    sources.fetch_json = original
            finally:
                sources.RECEIVER_FOLDERS = before

    def test_internet_rounds_the_position(self):
        asked, original = [], sources.fetch_json
        sources.fetch_json = lambda url, timeout=6: asked.append(url) or {"ac": [{"hex": "3c1234", "seen": 0.1}]}
        try:
            src = sources.Sources(settings.clean({"source": "internet", "home": {"lat": 50.123456, "lon": 7.98765}}))
            self.assertEqual(len(src.api_aircraft({})["aircraft"]), 1)
        finally:
            sources.fetch_json = original
        self.assertEqual(asked, ["https://api.adsb.lol/v2/point/50.12/7.99/108"])

    def test_airfield_data(self):
        original = sources.fetch_json
        sources.fetch_json = lambda url, timeout=6: [{"name": "KOELN AIRPORT", "lat": 50.8, "lon": 7.1, "elev": 92, "runways": [
            {"id": "06/24", "dimension": "8000x148", "surface": "H", "alignment": 63}, {"id": "13L/31R", "dimension": "12500x197", "surface": "H", "alignment": 137}]}]
        try:
            f = sources.search_airfield("EDDK")
        finally:
            sources.fetch_json = original
        self.assertEqual((f["name"], f["rwy"], f["hdg"], f["len"], f["grass"]), ("Koeln", ["13L", "31R"], 137, 3810, False))
        settings.clean_field(f)
        self.assertIsNone(sources.search_airfield("../x"))


class Soaring(unittest.TestCase):
    PROFILE = [(100, 18), (500, 15), (1000, 11), (1500, 8), (2000, 7), (3000, 0)]

    def test_sunny_day_has_thermals(self):
        climb, top, _ = soaring.thermal(100, 25, 8, -250, 0, self.PROFILE)
        self.assertGreater(climb, 1)
        self.assertTrue(1000 < top < 3000)

    def test_rain_or_cold_ground_has_none(self):
        self.assertEqual(soaring.thermal(100, 25, 8, -250, 1, self.PROFILE)[0], 0)
        self.assertEqual(soaring.thermal(100, 25, 8, 30, 0, self.PROFILE)[0], 0)

    def test_map_surrounds_the_field(self):
        box = soaring.area((50.0, 8.0))
        self.assertAlmostEqual(sum(box["lat"]) / 2, 50)
        self.assertAlmostEqual(sum(box["lon"]) / 2, 8)


class Web(unittest.TestCase):
    """Startet den echten Server auf einem freien Port und prüft den Zugriffsschutz."""

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.folder.name, "config.json")
        cfg = dict(settings.clean({"bind": "127.0.0.1", "source": "none"}), port=0)
        self.server = server.Server(self.path, cfg)
        self.server.cfg["port"] = 8090
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.folder.cleanup()

    def ask(self, path, body=None, **headers):
        headers = {k.replace("_", "-"): v for k, v in headers.items()}
        request = urllib.request.Request(f"http://127.0.0.1:{self.server.server_port}{path}", headers=headers,
                                         data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(request, timeout=5) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_pages_and_config(self):
        self.assertEqual(self.ask("/")[0], 200)
        self.assertEqual(self.ask("/settings.html")[0], 200)
        self.assertEqual(self.ask("/api/unsinn")[0], 404)
        self.assertEqual(self.ask("/../config.json")[0], 404)
        self.assertTrue(json.loads(self.ask("/api/config")[1])["local"])

    def test_change_from_the_raspberry(self):
        self.assertEqual(self.ask("/api/settings", {"routes": False})[0], 403)      # ohne eigenen Kopf
        old, forecast = self.server.sources.version, self.server.sources.soar
        self.assertEqual(self.ask("/api/settings", {"routes": False}, X_Flugradar="1")[0], 200)
        self.assertNotEqual(self.server.sources.version, old)
        self.assertIs(self.server.sources.soar, forecast)      # nicht betroffen: nicht neu laden
        self.ask("/api/settings", {"fields": [FIELD]}, X_Flugradar="1")
        self.assertIsNot(self.server.sources.soar, forecast)
        self.assertFalse(settings.load(self.path)["routes"])
        code, body = self.ask("/api/settings", {"port": 1}, X_Flugradar="1")
        self.assertEqual(code, 400)
        self.assertIn("Port", json.loads(body)["error"])

    def test_others_need_the_pin(self):
        other = {"Host": "192.168.1.5", "X_Flugradar": "1"}      # nicht die eigene Adresse
        self.assertEqual(self.ask("/api/setup", **other)[0], 403)
        self.assertEqual(self.ask("/api/settings", **other)[0], 403)
        self.assertEqual(self.ask("/api/search?place=x", **other)[0], 403)
        self.assertEqual(self.ask("/api/settings", X_Pin=self.server.pin, **other)[0], 200)
        for _ in range(5):
            self.ask("/api/settings", X_Pin="falsch", **other)
        self.assertEqual(self.ask("/api/settings", X_Pin=self.server.pin, **other)[0], 403)      # Pause


if __name__ == "__main__":
    unittest.main()
