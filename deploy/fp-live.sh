#!/usr/bin/env bash
# Schaltet https://fitness.mahlerapps.de frei und nimmt Fitnessprogress ins nächtliche Backup auf.
# Als root in der Hetzner-Konsole:
#   curl -fsSLo x.sh raw.githubusercontent.com/mahfjoi/Fitnessprogress/master/deploy/fp-live.sh
#   bash x.sh
#
#  1. Prüft, ob der DNS-Eintrag auf diesen Server zeigt (sonst schlägt das HTTPS-Zertifikat fehl)
#  2. Hängt den Block für fitness.mahlerapps.de ans Caddyfile (Sicherung, validieren, neu laden)
#  3. Trägt fitnessprogress in die Backup-Zeile der Root-Crontab ein
# Mehrfach ausführen ist unschädlich.
set -euo pipefail
echo "fp-live.sh Version 1"

DOMAIN=fitness.mahlerapps.de
CADDYFILE=/opt/pwa-platform/caddy/Caddyfile
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

fail() { echo; echo "FEHLER: $*"; echo "Bitte die Ausgabe an Claude weitergeben."; exit 1; }
trap 'fail "Befehl in Zeile $LINENO ist fehlgeschlagen."' ERR
[ "$(id -u)" -eq 0 ] || fail "Bitte als root ausführen."

echo "== 1. DNS"
DNS_IP="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1 {print $1}' || true)"
MY_IPS="$(hostname -I 2>/dev/null || true)"
echo "  $DOMAIN -> ${DNS_IP:-(nicht gefunden)}"
case " $MY_IPS " in
  *" ${DNS_IP:-x} "*) echo "  zeigt auf diesen Server." ;;
  *) fail "DNS zeigt (noch) nicht auf diesen Server (${MY_IPS}). Bitte später erneut versuchen." ;;
esac

echo "== 2. Container"
for c in fitnessprogress-web fitnessprogress-pocketbase; do
  grep -qx "$c" <<<"$(docker ps --format '{{.Names}}')" || fail "Container $c läuft nicht – erst den Deploy-Workflow ausführen."
  echo "  läuft: $c"
done

echo "== 3. Caddy"
if grep -q "^$DOMAIN *{" "$CADDYFILE"; then
  echo "  Block für $DOMAIN ist schon vorhanden."
else
  cp -p "$CADDYFILE" "$CADDYFILE.bak-$STAMP"
  cat >> "$CADDYFILE" <<CADDY

$DOMAIN {
	handle /api/* {
		reverse_proxy fitnessprogress-pocketbase:8090
	}

	handle /_/* {
		reverse_proxy fitnessprogress-pocketbase:8090
	}

	handle {
		reverse_proxy fitnessprogress-web:3000
	}
}
CADDY
  if ! docker exec pwa-caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    cat "$CADDYFILE.bak-$STAMP" > "$CADDYFILE"
    fail "Caddyfile ungültig – alter Stand wiederhergestellt."
  fi
  docker exec pwa-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
    || { cat "$CADDYFILE.bak-$STAMP" > "$CADDYFILE"; fail "Caddy-Reload fehlgeschlagen – alter Stand wiederhergestellt."; }
  echo "  Block hinzugefügt, Caddy neu geladen. Sicherung: $CADDYFILE.bak-$STAMP"
fi

echo "== 4. HTTPS-Test (Zertifikat kann ein paar Sekunden dauern)"
CODE=000
for i in $(seq 1 20); do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/api/health" || true)"
  [ "$CODE" = 200 ] && break
  sleep 3
done
echo "  https://$DOMAIN/api/health -> $CODE"
[ "$CODE" = 200 ] || echo "  WARNUNG: noch nicht erreichbar. Ggf. in ein paar Minuten erneut prüfen."

echo "== 5. Nächtliches Backup"
grep -q '"\$@"' /opt/pwa-platform/scripts/backup-pocketbase.sh 2>/dev/null \
  || echo "  Hinweis: backup-pocketbase.sh scheint keine App-Namen als Argumente zu nehmen – bitte Claude Bescheid geben."
CRON="$(crontab -l 2>/dev/null || true)"
if ! grep -q 'backup-pocketbase' <<<"$CRON"; then
  echo "  Keine Backup-Zeile in der Root-Crontab gefunden – nichts geändert."
elif grep 'backup-pocketbase' <<<"$CRON" | grep -w 'fitnessprogress' >/dev/null; then
  echo "  fitnessprogress ist schon eingetragen."
else
  sed 's#backup-pocketbase\.sh#backup-pocketbase.sh fitnessprogress#' <<<"$CRON" | crontab -
  echo "  eingetragen."
fi
crontab -l 2>/dev/null | grep 'backup-pocketbase' | sed 's/^/    /' || true

echo
echo "Fertig."
