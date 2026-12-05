#!/usr/bin/env bash
# Einmalige Einrichtung des Deploy-Nutzers für Fitnessprogress auf dem VPS.
# Als root ausführen:
#   curl -fsSL https://raw.githubusercontent.com/mahfjoi/Fitnessprogress/master/deploy/setup.sh | bash
#
# Was passiert:
#  - Nutzer "deploy" anlegen (ohne Passwort, nur SSH-Schlüssel) und zur Gruppe "docker" hinzufügen
#  - öffentlichen Schlüssel deploy/fitnessprogress_deploy.pub aus dem Repo als einzigen Login hinterlegen
#  - App-Ordner /opt/pwa-platform/apps/fitnessprogress anlegen und dem Nutzer geben
# Bestehende Apps, Caddy und andere Nutzer werden nicht verändert. Mehrfach ausführen ist unschädlich.
set -euo pipefail

KEY_URL="https://raw.githubusercontent.com/mahfjoi/Fitnessprogress/master/deploy/fitnessprogress_deploy.pub"
APP_DIR="/opt/pwa-platform/apps/fitnessprogress"

[ "$(id -u)" -eq 0 ] || { echo "Bitte als root ausführen."; exit 1; }
getent group docker >/dev/null || { echo "Gruppe 'docker' fehlt – ist Docker installiert?"; exit 1; }

KEY="$(curl -fsSL "$KEY_URL")"
case "$KEY" in
  ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;;
  *) echo "Öffentlicher Schlüssel nicht gefunden oder ungültig: $KEY_URL"; exit 1 ;;
esac

if id deploy >/dev/null 2>&1; then
  echo "Nutzer deploy existiert bereits."
else
  adduser --disabled-password --gecos "" deploy
fi
usermod -aG docker deploy

install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
printf '%s\n' "$KEY" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

mkdir -p "$APP_DIR"
chown deploy:deploy "$APP_DIR"

echo
echo "Fertig."
echo "  Nutzer:     deploy (Gruppe docker)"
echo "  Schlüssel:  $(printf '%s' "$KEY" | awk '{print $1, $3}')"
echo "  App-Ordner: $APP_DIR"
echo
echo "Belegte Ports (zur Info):"
ss -ltnp 2>/dev/null | awk 'NR>1 {print "  " $4}' | sort -u || true
