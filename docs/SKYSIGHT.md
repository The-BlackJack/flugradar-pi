# SkySight verbinden (freiwillig)

[SkySight](https://skysight.io) ist ein kostenpflichtiger Wetterdienst für Segelflieger. Mit einem Abo zeigt die Seite „Segelflug“ dessen Werte: mögliche Strecke, Thermikhöhe, Steigen, Basis und Wind. **Ohne** SkySight erscheint eine eigene Schätzung aus freien DWD-Daten.

## 1. Client-ID beantragen

SkySight vergibt für jede Anwendung eine eigene Client-ID. Du beantragst sie einmal über <https://skysight.io/api>. Diese Angaben helfen:

| Frage | Antwort |
|---|---|
| Art der Anmeldung | Device Flow (öffentlicher Client ohne Client-Secret) |
| Callback-Adresse | wird nicht gebraucht |
| Berechtigungen | `forecast:tiles` und `forecast:point:read` |

Als Beschreibung kannst du diesen Text anpassen:

> I run a private Raspberry Pi display with a touchscreen at home. It shows air traffic and aviation weather. I would like to show SkySight forecasts for my home gliding site from my own subscription: potential flight distance, thermal height and strength, cloud base and wind. The display signs in with the OAuth device flow. The browser on the device requests the data directly from SkySight; no other server is involved. Data is cached on the device for at most 24 hours, is not archived and is not shared. The software is open source: https://github.com/The-BlackJack/flugradar-pi

## 2. Eintragen und verbinden

1. **Menü → Einstellungen** öffnen und am Handy unter **Segelflugwetter** die Client-ID eintragen. Speichern.
2. Als **Hauptplatz** deinen Segelflugplatz wählen. Nur für ihn gibt es Steigen, Basis und Wind.
3. Am Bildschirm **Menü → SkySight → Verbinden** antippen und den QR-Code scannen.
4. Bei SkySight anmelden, den Code vergleichen und zustimmen.

Dein Passwort gibst du nur auf der SkySight-Seite ein. Das Flugradar bekommt es nie zu sehen.

## Gut zu wissen

- **„ab 600 m“:** Die Karten von SkySight bestehen aus Farbstufen. Angezeigt wird die Untergrenze der Stufe, der echte Wert kann höher sein.
- **Tageslimit:** SkySight erlaubt 24 Punktabfragen am Tag, für alle Apps zusammen. Das Flugradar nutzt höchstens 16.
- **Nutzungsbedingungen:** Die Werte sind nur für dich bestimmt. Zeig sie nicht öffentlich an und gib sie nicht weiter, zum Beispiel als Bildschirmfoto im Internet.
- **Trennen:** **Menü → SkySight → Verbindung trennen** löscht Zugang und Werte vom Gerät.

Technische Einzelheiten stehen oben in `web/js/skysight.js`.
