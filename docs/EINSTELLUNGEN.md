# Alle Einstellungen

Es gibt zwei Wege. Beide ändern dieselbe Datei.

**Am Handy oder Laptop (empfohlen):** Am Bildschirm **Menü → Einstellungen** antippen, QR-Code scannen. Die Seite prüft alle Eingaben. Die PIN wechselt bei jedem Start des Programms.

**Von Hand:** Auf dem Raspberry die Datei bearbeiten und das Programm neu starten:

```
sudo nano /etc/flugradar/config.json
sudo systemctl restart flugradar
```

In nano speicherst du mit `Strg+O`, `Enter` und beendest mit `Strg+X`.

Regeln für die Datei: Texte stehen in `"Anführungszeichen"`, Zahlen haben einen **Punkt** statt Komma, ja und nein heißen `true` und `false`, und nach dem letzten Eintrag einer Liste steht **kein** Komma. Was fehlt, bekommt den Standardwert. Bei einem Fehler startet das Programm nicht und nennt den Grund:

```
sudo journalctl -u flugradar -n 20
```

Zum Abschauen: [kleinste Datei](beispiel-minimal.json) und [ausführliches Beispiel](beispiel-flugradar.json).

## Standort

| Eintrag | Bedeutung | Standard |
|---|---|---|
| `home.name` | Name, nur für dich | leer |
| `home.lat`, `home.lon` | Breite und Länge in Grad, z. B. `50.9331` und `6.95`. Mitte der Karte und der Entfernungsringe | leer |
| `timezone` | Zeitzone für alle Uhrzeiten | `Europe/Berlin` |

## Flugzeuge

| Eintrag | Bedeutung | Standard |
|---|---|---|
| `source` | `receiver` = eigener Empfang (auch mit FR24), `internet` = adsb.lol, `none` = keine Flugzeuge | `receiver` |
| `routes` | Flugroute beim Antippen zeigen | `true` |
| `receiver.url` | `auto` findet dump1090 und readsb auf diesem Raspberry. Läuft der Empfänger auf einem anderen Gerät, dessen Adresse eintragen, z. B. `http://192.168.1.50/dump1090` oder `http://192.168.1.50/tar1090` | `auto` |
| `internet.radius_km` | Umkreis bei `source: internet`, 10 bis 460 km | `200` |
| `internet.seconds` | Abstand der Abfragen in Sekunden, mindestens 5 | `10` |
| `fr24.enabled` | Status des FR24-Feeders unter **Menü → Status** zeigen | `false`, mit FR24 `true` |
| `fr24.url` | Statusadresse des Feeders | `http://127.0.0.1:8754/monitor.json` |

`fr24.enabled` schaltet nur die **Anzeige** des Status. Der Feeder selbst läuft davon unabhängig.

## Flughäfen (`airports`)

Bis zu sechs Flughäfen für METAR, TAF und Dichtehöhe.

| Eintrag | Bedeutung |
|---|---|
| `id` | ICAO-Kennung, z. B. `EDDK` |
| `name` | eigener Name, darf leer sein |
| `clouds` | `true` zeigt den Flughafen auch in der Wolkenansicht |

## Eigene Plätze (`fields`)

Bis zu vier Plätze für die Ansichten Pisten, Wolken und Segelflug.

| Eintrag | Bedeutung |
|---|---|
| `id` | ICAO-Kennung oder eigenes Kürzel, höchstens 12 Zeichen |
| `name` | voller Name |
| `lat`, `lon` | Breite und Länge in Grad |
| `elev` | Platzhöhe in Metern, darf fehlen |
| `rwy` | beide Pistenkennungen, z. B. `["07", "25"]` |
| `hdg` | genaue, rechtweisende Richtung der **ersten** Kennung in Grad, z. B. `72` |
| `len` | Pistenlänge in Metern |
| `grass` | `true` für Gras |
| `glider` | `true` für einen Segelflugplatz ohne ICAO-Kennung, unter dem Namen steht dann „Segelflug“ |

Gibt es am Platz eine aktuelle Wettermeldung, zeigt die Anzeige gemessenen Wind. Sonst nimmt sie das Wettermodell und schreibt „Modell“ dazu.

## Segelflugwetter

| Eintrag | Bedeutung | Standard |
|---|---|---|
| `soaring.enabled` | Seite „Segelflug“ anzeigen | `true` |
| `soaring.field` | Hauptplatz (`id` aus der Platzliste), Mitte der Thermikkarte | erster Segelflugplatz |
| `skysight.client_id` | freiwillig, siehe [SKYSIGHT.md](SKYSIGHT.md) | leer |

## Bildschirmschoner

| Eintrag | Bedeutung | Standard |
|---|---|---|
| `screensaver.enabled` | Ansichten automatisch wechseln | `true` |
| `screensaver.idle_seconds` | Start nach so vielen Sekunden ohne Berührung | `60` |
| `screensaver.step_seconds` | Wechsel alle … Sekunden | `8` |
| `screensaver.views` | gezeigte Ansichten: `radar`, `runway` (Pisten), `clouds` (Wolken), `metar`, `taf`, `days` (Segelflug Vorschau), `detail` (Segelflug Tag), `map` (Segelflug Karte) | alle |

Der Wechsel läuft nur auf dem Bildschirm des Raspberry. Soll auch ein Laptop so wechseln, öffne dort `http://raspberrypi.local:8090/?kiosk`.

## Karte und Netzwerk

| Eintrag | Bedeutung | Standard |
|---|---|---|
| `map.zoom` | Kartenausschnitt beim Start, 5 (weit) bis 13 (nah) | `7.6` |
| `map.tiles` | Adresse der Kartenbilder mit `{z}`, `{x}` und `{y}` | OpenStreetMap |
| `map.attribution` | Herkunftshinweis auf der Karte, bei OpenStreetMap Pflicht | OpenStreetMap |
| `bind` | `0.0.0.0` = im Heimnetz erreichbar, `127.0.0.1` = nur am Raspberry selbst | `0.0.0.0` |
| `port` | Port der Webseite, 1024 bis 65535 | `8090` |

Nach einer Änderung von `bind` oder `port` den Raspberry neu starten: `sudo reboot`

## Empfang einstellen (nur eigener Stick)

Die Verstärkung gehört zum Empfangsprogramm, nicht zum Flugradar:

| System | Datei | Danach |
|---|---|---|
| Debian 12 („Bookworm“) | `/etc/default/dump1090-mutability`, Zeile `GAIN` | `sudo systemctl restart dump1090-mutability` |
| Debian 13 („Trixie“) | `sudo systemctl edit --full readsb-flugradar`, Angabe `--gain` | `sudo systemctl restart readsb-flugradar` |

Welches System läuft, zeigt `cat /etc/os-release`. Mit FR24 stellst du den Empfang in den Einstellungen des Feeders ein.
