#!/bin/bash
# Installiert oder aktualisiert das Flugradar auf einem Raspberry Pi.
#
#   sudo ./install.sh                      fragt, woher die Flugzeugdaten kommen
#   sudo ./install.sh --modus fr24         FR24-Feeder läuft schon auf diesem Raspberry
#   sudo ./install.sh --modus stick        eigener USB-Stick, ohne FR24
#   sudo ./install.sh --modus internet     ohne Stick, Flugzeuge aus dem Internet
#   ... --ohne-bildschirm                  nur Webserver, Ansicht mit Handy oder Laptop
#
# Noch einmal ausführen = aktualisieren. Einstellungen bleiben dabei erhalten.
set -euo pipefail

CONFIG=/etc/flugradar/config.json
READSB_VERSION=v3.16.23          # nur für Systeme ohne passendes Paket
export DEBIAN_FRONTEND=noninteractive

sagen() { printf '\n\033[1m%s\033[0m\n' "$*"; }
abbruch() { printf '\nABBRUCH: %s\n' "$*" >&2; exit 1; }
# "apt-cache show" reicht nicht: Es kennt auch Namen von Paketen, die es nicht mehr gibt
paket_da() { grep -q 'Candidate: [^(]' <<< "$(LC_ALL=C apt-cache policy "$1" 2>/dev/null)"; }
laeuft() { systemctl is-active --quiet "$1"; }
# Installiert nur, was fehlt. Vorhandene Pakete werden bewusst nicht aktualisiert:
# Das könnte auf fertigen Images (z. B. von FR24) nebenbei Systempakete anfassen.
apt_frisch=""
installieren() {
    local fehlt=() p
    for p in "$@"; do
        [ "$(dpkg-query -W -f '${db:Status-Status}' "$p" 2>/dev/null)" = installed ] || fehlt+=("$p")
    done
    [ ${#fehlt[@]} -gt 0 ] || return 0
    paketliste
    apt-get install -y --no-install-recommends --no-upgrade "${fehlt[@]}"
}
paketliste() {
    [ -z "$apt_frisch" ] || return 0
    apt-get update -qq
    apt_frisch=ja
}

# ---------- Aufruf prüfen ----------
modus="" bildschirm=ja
while [ $# -gt 0 ]; do
    case "$1" in
        --modus) modus="${2:-}"; shift 2 || abbruch "Nach --modus fehlt fr24, stick oder internet." ;;
        --ohne-bildschirm) bildschirm=nein; shift ;;
        -h|--hilfe|--help) sed -n '2,10p' "$0" | cut -c3-; exit 0 ;;
        *) abbruch "Unbekannte Angabe: $1 (Hilfe: ./install.sh --hilfe)" ;;
    esac
done
[ "$(id -u)" = 0 ] || abbruch "Bitte mit sudo starten: sudo ./install.sh"
if ! command -v apt-get >/dev/null || ! command -v systemctl >/dev/null; then abbruch "Das Skript braucht Raspberry Pi OS oder Debian."; fi
cd "$(dirname "$(readlink -f "$0")")"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null || abbruch "Python 3.9 oder neuer fehlt. Bitte ein aktuelles Raspberry Pi OS verwenden."

if [ -z "$modus" ] && [ ! -e "$CONFIG" ]; then
    [ -t 0 ] || abbruch "Bitte --modus fr24, --modus stick oder --modus internet angeben."
    cat <<'FRAGE'

Woher sollen die Flugzeuge kommen?

  1  FR24-Feeder: Auf diesem Raspberry läuft schon der Feeder von Flightradar24
  2  USB-Stick:   Eigener Empfang mit SDR-Stick und Antenne, ohne FR24
  3  Internet:    Kein Stick nötig, die Daten kommen von adsb.lol

FRAGE
    read -rp "Bitte 1, 2 oder 3 eingeben: " antwort
    case "$antwort" in 1) modus=fr24 ;; 2) modus=stick ;; 3) modus=internet ;; *) abbruch "Es wurde nichts verändert." ;; esac
fi
fr24_da=nein
if systemctl cat fr24feed.service >/dev/null 2>&1; then fr24_da=ja; fi
case "$modus" in
    ""|internet) ;;
    fr24) [ $fr24_da = ja ] || abbruch "Der FR24-Feeder ist hier noch nicht installiert.
Richte ihn zuerst nach der Anleitung von Flightradar24 ein: https://www.flightradar24.com/share-your-data
Starte danach dieses Skript noch einmal. Es wurde nichts verändert." ;;
    stick) [ $fr24_da = nein ] || abbruch "Hier läuft schon der FR24-Feeder, und der Stick kann nur ein Programm bedienen.
Nimm --modus fr24, dann nutzen beide denselben Stick. Es wurde nichts verändert." ;;
    *) abbruch "Unbekannter Modus: $modus. Erlaubt sind fr24, stick und internet." ;;
esac

# ---------- Pakete ----------
desktop=nein
if systemctl is-active --quiet display-manager.service; then desktop=ja; fi
pakete=()
if [ $bildschirm = ja ]; then
    if ! command -v firefox >/dev/null && ! command -v firefox-esr >/dev/null; then pakete+=(firefox-esr); fi
    if [ $desktop = nein ]; then
        pakete+=(xserver-xorg-core xserver-xorg-input-libinput xserver-xorg-video-fbdev xinit libpam-systemd dbus-user-session fonts-dejavu-core)
    fi
fi
sagen "Pakete werden geprüft …"
installieren ${pakete[@]+"${pakete[@]}"}
# Raspberry Pi 4 und 5: wählt den richtigen Grafikausgang. Gibt es nur in Raspberry Pi OS.
if [ $bildschirm = ja ] && [ $desktop = nein ] && paket_da gldriver-test; then installieren gldriver-test; fi

# ---------- Empfang mit eigenem Stick ----------
if [ "$modus" = stick ]; then
    # Linux hält den Stick sonst für einen Fernsehempfänger
    echo "blacklist dvb_usb_rtl28xxu" > /etc/modprobe.d/flugradar-stick.conf
    modprobe -r dvb_usb_rtl28xxu 2>/dev/null || true
    paketliste
    if laeuft readsb-flugradar || laeuft readsb || laeuft dump1090-fa || laeuft dump1090-mutability; then
        sagen "Ein Empfangsprogramm läuft schon und wird weiter benutzt."
    elif paket_da dump1090-mutability; then
        sagen "Empfangsprogramm dump1090 wird installiert …"
        echo "dump1090-mutability dump1090-mutability/auto-start boolean true" | debconf-set-selections
        installieren dump1090-mutability
        sed -i 's/^START_DUMP1090=.*/START_DUMP1090="yes"/' /etc/default/dump1090-mutability
        systemctl enable dump1090-mutability
        systemctl restart dump1090-mutability
    else
        # Debian 13: Das dortige Paket readsb kann keine USB-Sticks, daher aus der Originalquelle bauen
        sagen "Empfangsprogramm readsb wird gebaut (auf einem Raspberry Pi 3 einige Minuten) …"
        installieren git ca-certificates build-essential pkg-config librtlsdr-dev libusb-1.0-0-dev libncurses-dev zlib1g-dev libzstd-dev rtl-sdr
        bau=$(mktemp -d)
        git clone --quiet --depth 1 --branch "$READSB_VERSION" https://github.com/wiedehopf/readsb "$bau"
        make -C "$bau" -j2 RTLSDR=yes readsb
        install -d /opt/flugradar
        install -m 755 "$bau/readsb" /opt/flugradar/readsb
        rm -rf "${bau:?}"
        id flugradar-empfang >/dev/null 2>&1 || useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin flugradar-empfang
        usermod -aG plugdev flugradar-empfang
        install -m 644 system/readsb-flugradar.service /etc/systemd/system/
        systemctl daemon-reload
        systemctl enable readsb-flugradar
        systemctl restart readsb-flugradar
    fi
fi

# ---------- Programm ----------
sagen "Flugradar wird installiert …"
id flugradar >/dev/null 2>&1 || useradd --system --user-group --home-dir /var/lib/flugradar --shell /usr/sbin/nologin flugradar
install -d -o flugradar -g flugradar -m 700 /var/lib/flugradar
install -d -o flugradar -g flugradar -m 755 /etc/flugradar
for gruppe in video render input; do
    if getent group $gruppe >/dev/null; then usermod -aG $gruppe flugradar; fi
done
install -d /opt/flugradar
rm -rf /opt/flugradar/server /opt/flugradar/web /opt/flugradar/system      # keine Reste alter Versionen
cp -R server web system /opt/flugradar/
chown -R root:root /opt/flugradar
chmod -R u=rwX,go=rX /opt/flugradar
chmod 755 /opt/flugradar/system/bildschirm.sh

# Neue Einstellungen anlegen oder in vorhandenen nur den Modus ändern
if [ -n "$modus" ]; then
    zeitzone=$(cat /etc/timezone 2>/dev/null || echo Europe/Berlin)
    python3 -I - "$CONFIG" "$modus" "$zeitzone" <<'PYTHON'
import os, sys
sys.path.insert(0, "/opt/flugradar/server")
sys.dont_write_bytecode = True
import settings
path, mode, zone = sys.argv[1:]
new = not os.path.exists(path)
cfg = settings.load(path)
if new and "/" in zone and not zone.startswith("Etc/"):
    cfg["timezone"] = zone
cfg["source"] = "internet" if mode == "internet" else "receiver"
cfg["fr24"]["enabled"] = mode == "fr24"
settings.save(path, settings.clean(cfg))
PYTHON
    chown flugradar:flugradar "$CONFIG"
fi

install -m 644 system/flugradar.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable flugradar.service
systemctl restart flugradar.service
port=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("port", 8090))' "$CONFIG")
ok=""
for _ in $(seq 30); do
    if python3 -c "import urllib.request as u; u.urlopen('http://127.0.0.1:$port/api/config', timeout=5)" 2>/dev/null; then ok=ja; break; fi
    sleep 1
done
if [ -z "$ok" ]; then
    journalctl -u flugradar -n 20 --no-pager
    abbruch "Der Webserver antwortet nicht. Der Bildschirm wurde nicht verändert."
fi

# ---------- Bildschirm (erst jetzt, wenn alles andere läuft) ----------
if [ $bildschirm = ja ] && [ $desktop = ja ]; then
    install -d /etc/xdg/autostart
    install -m 644 system/flugradar.desktop /etc/xdg/autostart/
    hinweis="Der Bildschirm zeigt das Flugradar nach dem nächsten Neustart (sudo reboot)."
elif [ $bildschirm = ja ]; then
    # Die Anzeige von FR24 macht Platz; uninstall.sh schaltet sie wieder ein
    if systemctl is-enabled --quiet fr24gui.service 2>/dev/null; then
        touch /var/lib/flugradar/fr24gui-war-an
        systemctl disable --now fr24gui.service
    fi
    install -m 644 system/flugradar-bildschirm.service /etc/systemd/system/
    systemctl daemon-reload
    systemctl enable flugradar-bildschirm.service
    systemctl restart flugradar-bildschirm.service
    hinweis="Der Bildschirm zeigt gleich das Flugradar."
else
    hinweis="Installiert ohne Bildschirm."
fi

sagen "Fertig. $hinweis"
python3 - "$port" <<'PYTHON'
import json, sys, urllib.request
d = json.load(urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/api/setup", timeout=5))
print("Einstellungen vom Handy oder Laptop im selben WLAN:")
for url in d["urls"]:
    print("   ", url)
print("    PIN:", d["pin"])
PYTHON
