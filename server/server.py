#!/usr/bin/env python3
"""Flugradar: kleiner Webserver für die Anzeige und die Einstellungsseite.

Aufruf:  python3 server.py [Pfad zur config.json]
Braucht nur die Python-Standardbibliothek (ab Python 3.9).

Wer darf was?
  * Ansehen darf jeder im Heimnetz.
  * Einstellungen ändern darf nur, wer die PIN kennt. Sie steht auf dem
    Bildschirm des Raspberry und wechselt bei jedem Start.
  * Der Raspberry selbst (127.0.0.1) braucht keine PIN.
"""
import hmac
import json
import os
import secrets
import socket
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)      # der Dienst startet mit "python3 -I", das den eigenen Ordner auslässt
import settings  # noqa: E402
import sources  # noqa: E402

WEB = os.path.join(os.path.dirname(HERE), "web")


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, path, cfg):
        self.path, self.cfg = path, cfg
        self.sources = sources.Sources(cfg)
        self.pin = f"{secrets.randbelow(10 ** 6):06d}"
        self.wrong_pins, self.locked_until = 0, 0
        self.lock = threading.Lock()
        super().__init__((cfg["bind"], cfg["port"]), Handler)

    def check_pin(self, pin):
        """-> None, wenn die PIN stimmt, sonst eine Fehlermeldung. Nach 5 Fehlern 1 Minute Pause."""
        with self.lock:
            if time.time() < self.locked_until:
                return "Zu viele falsche Versuche. Bitte eine Minute warten."
            if hmac.compare_digest(pin.encode(), self.pin.encode()):
                self.wrong_pins = 0
                return None
            self.wrong_pins += 1
            if self.wrong_pins >= 5:
                self.wrong_pins, self.locked_until = 0, time.time() + 60
            return "Die PIN stimmt nicht."

    def change(self, changes):
        with self.lock:
            cfg = settings.clean(settings.merge(self.cfg, changes))
            settings.save(self.path, cfg)
            self.cfg, self.sources = cfg, sources.Sources(cfg, self.sources)

    def addresses(self):
        """Adressen, unter denen die Einstellungsseite vom Handy aus erreichbar ist."""
        if self.cfg["bind"] in ("127.0.0.1", "localhost"):
            return []
        hosts = []
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            try:
                s.connect(("192.0.2.1", 9))      # verschickt nichts, verrät nur die eigene Adresse
                hosts.append(s.getsockname()[0])
            except OSError:
                pass
        hosts.append(socket.gethostname().split(".")[0] + ".local")
        return [f"http://{h}:{self.server_port}/settings.html" for h in hosts]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WEB, **kwargs)

    # ---------- Zugriff ----------
    def is_local(self):
        """Kommt die Anfrage vom Bildschirm des Raspberry selbst?"""
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        return self.client_address[0] == "127.0.0.1" and host in ("127.0.0.1", "localhost")

    def refused(self):
        """-> Fehlermeldung, wenn diese Anfrage nichts ändern darf, sonst None."""
        # Den eigenen Kopf kann eine fremde Webseite im Browser nicht mitschicken
        if self.headers.get("X-Flugradar") != "1":
            return "Die Anfrage kam nicht von der Flugradar-Seite."
        return None if self.is_local() else self.server.check_pin(self.headers.get("X-Pin") or "")

    # ---------- Anfragen ----------
    def do_GET(self):
        url = urlsplit(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        name, query = url.path[5:], parse_qs(url.query)
        if name == "setup":
            if not self.is_local():
                return self.answer({"error": "Nur am Raspberry selbst sichtbar."}, 403)
            return self.answer({"pin": self.server.pin, "urls": self.server.addresses()})
        if name in ("settings", "search"):
            problem = self.refused()
            if problem:
                return self.answer({"error": problem}, 403)
            return self.run(lambda: self.server.cfg if name == "settings" else self.search(query))
        call = getattr(self.server.sources, "api_" + name, None)
        if call is None:
            return self.answer({"error": "Unbekannte Adresse"}, 404)
        if name == "config":
            return self.run(lambda: dict(call(query), local=self.is_local()))
        self.run(lambda: call(query))

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(size) if 0 < size <= 100_000 else b""
        if urlsplit(self.path).path != "/api/settings":
            return self.answer({"error": "Unbekannte Adresse"}, 404)
        problem = self.refused()
        if problem:
            return self.answer({"error": problem}, 403)
        try:
            self.server.change(json.loads(body))
        except (settings.SettingsError, json.JSONDecodeError) as e:
            return self.answer({"error": str(e)}, 400)
        except OSError as e:
            return self.answer({"error": f"Speichern nicht möglich: {e.strerror}"}, 500)
        self.answer({"ok": True})

    @staticmethod
    def search(q):
        if "place" in q:
            return sources.search_place(q["place"][0][:80])
        if "airfield" in q:
            return sources.search_airfield(q["airfield"][0].strip().upper())
        return sources.search_stations(float(q["lat"][0]), float(q["lon"][0]))

    # ---------- Antworten ----------
    def run(self, call):
        try:
            self.answer(call())
        except Exception as e:
            print("API-Fehler", urlsplit(self.path).path, repr(e), file=sys.stderr, flush=True)
            self.answer({"error": type(e).__name__}, 500)

    def answer(self, data, code=200):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *args):      # keine Zeile je Anfrage: schont die SD-Karte
        pass


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(HERE), "config.json")
    try:
        cfg = settings.load(path)
    except settings.SettingsError as e:
        sys.exit(f"Fehler in den Einstellungen: {e}")
    server = Server(path, cfg)
    print(f"Flugradar läuft auf Port {cfg['port']}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
