# Programm verstehen und ändern

Das Projekt braucht bewusst wenig: Python ohne Zusatzpakete, JavaScript ohne Framework, kein Bauschritt. Datei ändern, neu laden, fertig.

## Überblick

```
Empfänger / adsb.lol ─┐
aviationweather.gov ──┼─> server/ (Python, Port 8090) ──> web/ (Seite in Firefox auf dem Bildschirm)
Open-Meteo ───────────┘                                      └─> SkySight und Kartenbilder, direkt aus dem Browser
```

| Datei | Aufgabe |
|---|---|
| `install.sh`, `uninstall.sh` | Einrichten, Aktualisieren, Entfernen |
| **server/** | |
| `server.py` | Webserver, Zugriffsschutz mit PIN |
| `settings.py` | Standardwerte und Prüfung aller Einstellungen |
| `sources.py` | Daten holen und zwischenspeichern |
| `soaring.py` | Thermikschätzung aus Modelldaten |
| **web/** | |
| `index.html`, `style.css` | Anzeige |
| `settings.html`, `settings.css`, `js/settings.js` | Einstellungsseite |
| `js/core.js` | gemeinsamer Zustand und Hilfsfunktionen |
| `js/radar.js` | Karte, Flugzeuge, Detailfeld |
| `js/weather.js` | METAR, TAF, Dichtehöhe |
| `js/fields.js` | Pisten und Wolken |
| `js/soaring.js` | Segelflugseiten und Thermikkarte |
| `js/skysight.js` | SkySight-Anmeldung und -Daten |
| `js/qr.js` | QR-Code |
| `js/menu.js` | Menü, Status, Bildschirmschoner-Seite, Ersteinrichtung |
| `js/app.js` | Seitenwechsel, Bildschirmschoner, regelmäßige Abfragen, Start |
| **system/** | systemd-Dienste und Startskript für den Bildschirm |
| **tests/** | automatische Prüfungen |

## Auf dem eigenen Rechner ausprobieren

Das geht unter Windows, macOS und Linux mit Python ab 3.9, auch ohne Raspberry:

```
git clone https://github.com/The-BlackJack/flugradar-pi.git
cd flugradar-pi
python3 server/server.py
```

Unter Windows heißt der Befehl `py server\server.py`, dort einmalig vorher `py -m pip install tzdata` ausführen. Dann <http://localhost:8090> öffnen und als Datenquelle **Internet** wählen. Die Einstellungen landen in `config.json` im Projektordner, die Git ignoriert.

- Änderungen in `web/`: Seite neu laden.
- Änderungen in `server/`: Server mit `Strg+C` beenden und neu starten.
- So groß wie auf dem Bildschirm: Browser-Fenster auf 800 × 480 stellen. `?kiosk` an der Adresse schaltet den Bildschirmschoner ein.

## Prüfen

```
python3 -m unittest discover tests
```

GitHub prüft bei jeder Änderung zusätzlich Skripte und JavaScript und installiert alles auf frischem Debian 12 und 13 (`.github/workflows/pruefung.yml`).

## Auf den Raspberry bringen

Im Projektordner auf dem Raspberry `sudo ./install.sh` ausführen. Das Skript kopiert alles nach `/opt/flugradar` und startet die Dienste neu. Ändere nichts direkt in `/opt/flugradar`, das nächste Update überschreibt es.

| Ort auf dem Raspberry | Inhalt |
|---|---|
| `/opt/flugradar` | Programm |
| `/etc/flugradar/config.json` | Einstellungen |
| `/var/lib/flugradar` | Firefox-Profil, darin auch der SkySight-Zugang |

| Dienst | Aufgabe |
|---|---|
| `flugradar` | Webserver, darf nur seine Einstellungsdatei schreiben |
| `flugradar-bildschirm` | Firefox im Vollbild, ohne Root-Rechte |
| `readsb-flugradar` | Empfang, nur mit eigenem Stick unter Debian 13 |

## Häufige Änderungen

**Farben und Größen:** Oben in `web/style.css` stehen alle Farben, z. B. `--acc` für das Blau.

**Texte:** Sie stehen direkt in der Datei der jeweiligen Seite. Einfach nach dem Text suchen.

**Neue Seite:**

1. In einer Datei unter `web/js` eine Funktion anlegen, die HTML liefert: `pages.sonne = () => '<h1>Sonnenuntergang</h1>';`
2. Einen Knopf dafür ergänzen: in `web/index.html` in der Leiste (`data-mode="sonne"`) oder in `pages.menu` in `menu.js`.
3. Soll der Bildschirmschoner sie zeigen: in `SLIDES` (`app.js`), `VIEWS` (`server/settings.py`) und `VIEWS` (`settings.js`) eintragen.

Fremde Texte in HTML immer mit `esc(…)` einsetzen, damit sie keinen Code einschleusen können.

**Neue Einstellung:**

1. Standardwert in `DEFAULTS` und eine Prüfung in `clean()` ergänzen (`server/settings.py`).
2. Ein Feld mit `data-key="gruppe.name"` in `web/settings.html` anlegen. Füllen und Speichern geht dann von selbst.
3. Braucht die Anzeige den Wert, die Gruppe in `api_config` (`server/sources.py`) aufnehmen. Er steht dann in `cfg`.
4. In `docs/EINSTELLUNGEN.md` erklären.

**Neue Datenquelle:** In `Sources.__init__` ein `Cached(funktion, Sekunden, Wartezeit nach Fehler)` anlegen und eine Methode `api_name` dazu. Sie ist danach unter `/api/name` erreichbar. Hängt sie von Einstellungen ab, auch in `keep_from` eintragen.

## Schnittstellen des Servers

| Adresse | Liefert | Zugriff |
|---|---|---|
| `/api/config` | Einstellungen für die Anzeige | Heimnetz |
| `/api/aircraft` | Flugzeuge der letzten Minute | Heimnetz |
| `/api/weather` | METAR und TAF | Heimnetz |
| `/api/soar` | Vorhersage | Heimnetz |
| `/api/details?cs=…&hex=…` | Route und Flugzeugtyp | Heimnetz |
| `/api/status` | Empfang, FR24, Raspberry | Heimnetz |
| `/api/setup` | PIN und Adressen | nur der Raspberry selbst |
| `/api/settings` | alle Einstellungen lesen und schreiben | PIN |
| `/api/search` | Suche nach Orten und Flughäfen | PIN |

## Worauf man achten sollte

- **Fremde Server schonen:** Die Abstände in `sources.py` nicht ohne Grund verkürzen. Die Dienste sind kostenlos.
- **SkySight-Daten** dürfen nur im Browser des angemeldeten Nutzers verarbeitet, höchstens 24 Stunden behalten und nicht weitergegeben werden. Also nie über den Python-Server leiten.
- **Kleiner Speicher:** Der Raspberry Pi 3 hat nur 1 GB. Kartenbilder werden deshalb begrenzt zwischengespeichert.
- **FR24-Schlüssel:** `monitor.json` des Feeders enthält ihn. `api_status` gibt deshalb nur ausgewählte Felder weiter.

## Neue Version veröffentlichen

1. Prüfungen laufen lassen und auf einem Raspberry testen.
2. `CHANGELOG.md` ergänzen.
3. `git commit`, `git push`, dann auf GitHub unter **Releases** eine neue Version anlegen.
