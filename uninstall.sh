#!/bin/bash
# Entfernt das Flugradar. FR24-Feeder und Empfangsprogramme bleiben unberührt.
#
#   sudo ./uninstall.sh           Einstellungen bleiben für später erhalten
#   sudo ./uninstall.sh --alles   löscht auch Einstellungen und SkySight-Zugang
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo starten: sudo ./uninstall.sh"; exit 1; }
case "${1:-}" in ""|--alles) ;; *) echo "Unbekannte Angabe: $1"; exit 1 ;; esac

for dienst in flugradar-bildschirm flugradar readsb-flugradar; do
    if [ -e "/etc/systemd/system/$dienst.service" ]; then
        systemctl disable --now "$dienst.service"
        rm "/etc/systemd/system/$dienst.service"
    fi
done
systemctl daemon-reload
rm -rf /opt/flugradar
rm -f /etc/xdg/autostart/flugradar.desktop /etc/modprobe.d/flugradar-stick.conf
if [ -e /var/lib/flugradar/fr24gui-war-an ]; then
    rm /var/lib/flugradar/fr24gui-war-an
    systemctl enable --now fr24gui.service
else
    systemctl start getty@tty1.service 2>/dev/null || true      # normale Anmeldung zurück auf den Bildschirm
fi
if [ "${1:-}" = --alles ]; then
    rm -rf /etc/flugradar /var/lib/flugradar
    for nutzer in flugradar flugradar-empfang; do
        if id "$nutzer" >/dev/null 2>&1; then
            # Die Anmeldung am Bildschirm läuft sonst noch kurz nach und verhindert das Löschen
            systemctl stop "user@$(id -u "$nutzer").service" 2>/dev/null || true
            userdel "$nutzer"
        fi
    done
    echo "Das Flugradar ist vollständig entfernt."
else
    echo "Das Flugradar ist entfernt. Die Einstellungen liegen noch in /etc/flugradar."
fi
