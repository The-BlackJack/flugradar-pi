# Hilfe, wenn etwas nicht geht

## Zuerst: Was läuft gerade?

```
systemctl status flugradar flugradar-bildschirm
```

Bei beiden sollte grün `active (running)` stehen. Meldungen des Programms zeigt:

```
sudo journalctl -u flugradar -u flugradar-bildschirm -n 50
```

Neu starten ohne den ganzen Raspberry:

```
sudo systemctl restart flugradar flugradar-bildschirm
```

## Der Bildschirm

| Problem | Lösung |
|---|---|
| Bildschirm bleibt schwarz | Meldungen ansehen (oben). Geht `http://raspberrypi.local:8090` am Laptop, liegt es nur an der Anzeige. Dann den Raspberry neu starten. |
| Immer noch die FR24-Seite | `sudo ./install.sh` noch einmal ausführen. |
| Bild füllt den Schirm nicht | Bildschirm im Menü auf seine eigene Auflösung stellen, dann `sudo systemctl restart flugradar-bildschirm`. |
| Finger tippt an der falschen Stelle | Der Bildschirm ist gedreht. Beim offiziellen Display hilft die [Anleitung von Raspberry Pi](https://www.raspberrypi.com/documentation/accessories/display.html). |
| Raspberry Pi OS mit Desktop | Das Flugradar startet nach der Anmeldung. Die automatische Anmeldung schaltest du mit `sudo raspi-config` ein. |

## Die Einstellungsseite

| Problem | Lösung |
|---|---|
| Handy findet die Seite nicht | Das Handy muss im **selben WLAN** sein, nicht im Gastnetz und nicht über Mobilfunk. |
| PIN stimmt nicht | Sie wechselt bei jedem Neustart. Am Bildschirm **Menü → Einstellungen** neu öffnen. Nach fünf Fehlern eine Minute warten. |
| Kein Bildschirm angeschlossen | PIN auf dem Raspberry anzeigen: `curl http://127.0.0.1:8090/api/setup` |
| Programm startet nach Handarbeit nicht mehr | In der Einstellungsdatei steckt ein Tippfehler. Zeile und Grund stehen in den Meldungen. |

## Keine oder wenige Flugzeuge

1. **Menü → Status** öffnen.
2. Steht bei **Nachrichten** „keine Daten“, läuft das Empfangsprogramm nicht:

   | Betriebsart | Befehl |
   |---|---|
   | FR24 | `systemctl status fr24feed` |
   | Stick, Debian 12 | `systemctl status dump1090-mutability` |
   | Stick, Debian 13 | `systemctl status readsb-flugradar` |

3. Steckt der Stick? `lsusb` sollte einen Eintrag mit „Realtek“ und „RTL28…“ zeigen. Nach der ersten Installation hilft oft ein Neustart, damit Linux den Stick freigibt.
4. Sind Nachrichten da, aber nur wenige Flugzeuge, liegt es meist an der Antenne:
   - Der Standort bringt am meisten: hoch, am besten draußen, mit freier Sicht zum Himmel.
   - Alle Schraubverbindungen prüfen. Schmutz oder eine lose Verbindung im Stecker reicht für sehr schlechten Empfang.
   - Das Kabel zwischen Antenne und Stick kurz halten.
   - Steht bei **Rauschen** „zu hoch“, den Stick mit einem USB-Verlängerungskabel vom Raspberry entfernen.

In der Betriebsart Internet hängt es an adsb.lol. Dort kann es kurze Ausfälle geben.

## Wetter

| Problem | Lösung |
|---|---|
| „liegt gerade keine Meldung vor“ | Kleine und militärische Plätze melden nicht rund um die Uhr. |
| Wolken: „keine Angabe“ | Die Wetterstation hat keine Wolken gemeldet. |
| Segelflug zeigt „keine“ | Im Winter und bei Regen normal: Es gibt keine nutzbare Thermik. |

## Stromversorgung

Zeigt **Menü → Status** „zu schwach“, bekommt der Raspberry zu wenig Spannung. Das führt zu Abstürzen und beschädigten SD-Karten. Nimm das Originalnetzteil und ein kurzes, dickes USB-Kabel.

## Bekannte Besonderheiten

**FR24-Image und Systemupdates:** Auf manchen fertigen FR24-Images bricht `sudo apt upgrade` mit `raspi-firmware: missing /boot/firmware` ab. Das liegt am Image, nicht am Flugradar. Der Installer lädt deshalb nur fehlende Pakete und aktualisiert keine vorhandenen.

**Hohe Last durch `dump978-fr24`:** Dieser Dienst empfängt 978 MHz, das nur in den USA benutzt wird. Außerhalb der USA kannst du ihn abschalten: `sudo systemctl disable --now dump978-fr24`

## Hilfe holen

Öffne ein [Issue auf GitHub](https://github.com/The-BlackJack/flugradar-pi/issues). Schreib dazu, welchen Raspberry und welche Betriebsart du nutzt, und füge die Meldungen von oben an. **Lösche vorher** deinen Standort, PINs und Schlüssel daraus. Die Datei `/etc/fr24feed.ini` enthält deinen geheimen FR24-Schlüssel, veröffentliche sie nie.
