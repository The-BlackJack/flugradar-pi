#!/bin/bash
# Startet Firefox bildschirmfüllend mit der Flugradar-Seite.
# Ohne Desktop: vom Dienst flugradar-bildschirm. Mit Desktop: "bildschirm.sh desktop" beim Anmelden.
set -u
CONFIG=/etc/flugradar/config.json

port=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("port", 8090))' "$CONFIG" 2>/dev/null || echo 8090)
url="http://127.0.0.1:$port/?kiosk"
firefox=$(command -v firefox || command -v firefox-esr) || { echo "Firefox fehlt"; exit 1; }

# Warten, bis der Webserver antwortet (höchstens eine Minute)
for _ in $(seq 60); do
    python3 -c 'import sys, urllib.request as u; u.urlopen(sys.argv[1], timeout=2)' "$url" 2>/dev/null && break
    sleep 1
done

# Eigenes Firefox-Profil, damit normales Surfen und Flugradar sich nicht stören
profile="${XDG_STATE_HOME:-$HOME/.local/state}/flugradar-firefox"
mkdir -p "$profile"
cp /opt/flugradar/system/firefox-einstellungen.js "$profile/user.js"

if [ "${1:-}" = desktop ]; then
    exec "$firefox" --no-remote --profile "$profile" --kiosk "$url"
fi

while [ ! -e /dev/fb0 ]; do sleep 1; done
# Ohne Fenstermanager muss Firefox seine Größe gesagt bekommen
IFS=, read -r width height < /sys/class/graphics/fb0/virtual_size
# -s 0 -dpms: Bildschirm bleibt dauerhaft an
exec xinit "$firefox" --no-remote --profile "$profile" --width "$width" --height "$height" --kiosk "$url" \
    -- :1 vt1 -keeptty -nolisten tcp -s 0 -dpms
