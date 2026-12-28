# Flugradar für den Raspberry Pi

Macht aus einem Raspberry Pi mit Bildschirm ein Flugradar mit Flugwetter, bedienbar mit dem Finger.
Es funktioniert **mit FR24-Feeder**, **mit eigenem USB-Stick** oder **ganz ohne Empfänger**.

*English: Touchscreen flight radar and aviation weather display for the Raspberry Pi. Works alongside an FR24 feeder, with your own SDR stick, or without any receiver. The interface and documentation are in German.*

![Radaransicht](docs/bilder/radar.jpg)

| Pisten und Wind | Wolkenschichten | METAR im Klartext |
|---|---|---|
| ![Pisten](docs/bilder/pisten.jpg) | ![Wolken](docs/bilder/wolken.jpg) | ![METAR](docs/bilder/metar.jpg) |

Dazu kommen TAF, Dichtehöhe, Segelflugwetter für vier Tage und ein Bildschirmschoner, der die Ansichten durchwechselt.

> **Nicht zur Flugvorbereitung verwenden.** Die Anzeige kann falsch, veraltet oder unvollständig sein.

## Was du brauchst

- Raspberry Pi 3, 4 oder 5 mit Netzteil und SD-Karte (ab 8 GB)
- einen Bildschirm, am besten mit Touch (entwickelt für das offizielle 7-Zoll-Display mit 800 × 480 Punkten)
- Internet über WLAN oder Kabel
- für eigenen Empfang: einen RTL-SDR-USB-Stick mit Antenne für 1090 MHz

## Installation

### 1. Raspberry Pi vorbereiten

**Mit FR24-Feeder:** Läuft der Feeder schon, geht es direkt mit Schritt 2 weiter. Sonst richte ihn zuerst nach der [Anleitung von Flightradar24](https://www.flightradar24.com/share-your-data) ein.

**Ohne Feeder:**

1. Lade den [Raspberry Pi Imager](https://www.raspberrypi.com/software/) auf deinen Computer.
2. Wähle als System **Raspberry Pi OS Lite (64-bit)**. Du findest es unter „Raspberry Pi OS (other)“.
3. Trage in den Einstellungen des Imagers WLAN, Benutzername und Passwort ein und schalte **SSH** ein.
4. Schreibe die SD-Karte, stecke sie in den Raspberry und schalte ihn ein.

### 2. Mit dem Raspberry verbinden

Öffne am Computer ein Terminal (unter Windows: „PowerShell“) und melde dich an. Ersetze `pi` durch deinen Benutzernamen:

```
ssh pi@raspberrypi.local
```

Klappt der Name nicht, nimm die IP-Adresse. Sie steht in der Geräteliste deines Routers.

### 3. Flugradar installieren

Gib diese vier Befehle nacheinander ein:

```
sudo apt update && sudo apt install -y git
git clone https://github.com/The-BlackJack/flugradar-pi.git
cd flugradar-pi
sudo ./install.sh
```

Das Skript fragt, woher die Flugzeuge kommen sollen:

| Auswahl | Wann? |
|---|---|
| **1 FR24-Feeder** | Der Feeder läuft schon auf diesem Raspberry. Er wird nicht verändert und meldet weiter. |
| **2 USB-Stick** | Eigener Empfang, ohne etwas an FR24 weiterzugeben. |
| **3 Internet** | Kein Stick vorhanden. Die Daten kommen von [adsb.lol](https://adsb.lol). |

Je nach Raspberry dauert das einige Minuten.

### 4. Am Handy einstellen

Auf dem Bildschirm erscheint ein QR-Code. Scanne ihn mit dem Handy (im selben WLAN) und such deinen Ort. Nach **Speichern** startet das Radar.

<img src="docs/bilder/einstellungen.jpg" alt="Einstellungsseite am Handy" width="260">

Flughäfen, eigene Plätze und alles andere stellst du auf derselben Seite ein. Später findest du sie unter **Menü → Einstellungen**.

## Im Alltag

| Ich möchte … | So geht es |
|---|---|
| etwas umstellen | Am Bildschirm **Menü → Einstellungen** antippen und den QR-Code scannen |
| Ansichten ausblenden | **Menü → Bildschirmschoner**, dann die Ansicht antippen |
| vom Laptop zuschauen | `http://raspberrypi.local:8090` öffnen (oder mit der IP-Adresse) |
| aktualisieren | `cd ~/flugradar-pi && git pull && sudo ./install.sh` |
| es wieder loswerden | `cd ~/flugradar-pi && sudo ./uninstall.sh` |

Beim Aktualisieren bleiben deine Einstellungen erhalten.

## Weitere Anleitungen

- [Alle Einstellungen erklärt](docs/EINSTELLUNGEN.md), auch zum Ändern von Hand
- [Hilfe, wenn etwas nicht geht](docs/FEHLERSUCHE.md)
- [SkySight verbinden](docs/SKYSIGHT.md) (freiwillig, nur mit Abo)
- [Programm verstehen und ändern](docs/ENTWICKLUNG.md)

## Was ist getestet?

| | Stand |
|---|---|
| Raspberry Pi 3B, 7-Zoll-Touch, FR24-Image (Debian 12) | läuft beim Entwickler im Alltag |
| Installation auf frischem Debian 12 und 13 (64 Bit) | wird bei jeder Änderung automatisch geprüft, aber ohne echten Bildschirm und Stick |
| Raspberry Pi 4 und 5, Raspberry Pi OS **mit** Desktop, andere Bildschirmgrößen | noch nicht am Gerät getestet, Rückmeldungen sind willkommen |

## Datenschutz

Es gibt kein Benutzerkonto und keine Statistik. Diese Dienste werden im Internet abgefragt:

| Dienst | Wofür | Was wird übertragen? |
|---|---|---|
| OpenStreetMap | Kartenbilder | der gezeigte Kartenausschnitt |
| aviationweather.gov | METAR, TAF, Suche nach Flughäfen | Kennungen, bei der Suche die Umgebung |
| Open-Meteo (DWD-Daten) | Wolken, Wind, Segelflugwetter, Ortssuche | Koordinaten deiner Plätze und eines Rasters darum, gesuchter Ort |
| adsb.lol | Flugzeuge, nur in der Betriebsart Internet | dein Standort, auf etwa 1 km gerundet |
| adsbdb.com | Flugroute beim Antippen (abschaltbar) | Rufzeichen und Kennung des Flugzeugs |
| SkySight | nur wenn du es verbindest | siehe [SKYSIGHT.md](docs/SKYSIGHT.md) |

Jeder in deinem Heimnetz kann die Anzeige ansehen. Zum Ändern braucht man die PIN vom Bildschirm. Gib den Port **nicht** im Router fürs Internet frei.

## Lizenz und Dank

Das Programm steht unter der [MIT-Lizenz](LICENSE). Danke an [OpenStreetMap](https://www.openstreetmap.org/copyright), [Open-Meteo](https://open-meteo.com/) (Daten: Deutscher Wetterdienst), [Aviation Weather Center](https://aviationweather.gov/), [adsb.lol](https://adsb.lol), [adsbdb](https://www.adsbdb.com/) und [readsb](https://github.com/wiedehopf/readsb). Für deren Daten gelten eigene Bedingungen, vor allem bei gewerblicher Nutzung.

Dieses Projekt gehört nicht zu Flightradar24 oder SkySight und wird von ihnen nicht unterstützt.
