#!/usr/bin/env bash
# Entfernt die alte Jahrmarkt-App vom VPS – nach einer vollständigen Sicherung.
# Als root in der Hetzner-Konsole:
#   curl -fsSLo x.sh raw.githubusercontent.com/mahfjoi/Fitnessprogress/master/deploy/jm-weg.sh
#   bash x.sh
#
# Ablauf:
#  1. Container jahrmarkt-web und jahrmarkt-pocketbase stoppen (Daten bleiben konsistent)
#  2. Sicherung: beide App-Ordner (inkl. pb_data) als Archiv nach /opt/pwa-platform/backups/ und Archiv prüfen
#  3. Nach Rückfrage (JA tippen): Container, Netz, Image, Ordner, Caddy-Block und Backup-Eintrag entfernen
# Andere Apps werden nicht angefasst. Mehrfach ausführen ist unschädlich.
set -euo pipefail

APPS=/opt/pwa-platform/apps
BACKUPS=/opt/pwa-platform/backups
CADDYFILE=/opt/pwa-platform/caddy/Caddyfile
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE="$BACKUPS/jahrmarkt-final-$STAMP.tar.gz"

fail() { echo; echo "FEHLER: $*"; echo "Es wurde abgebrochen. Bitte die Ausgabe an Claude weitergeben."; exit 1; }
trap 'fail "Befehl in Zeile $LINENO ist fehlgeschlagen."' ERR

echo "jm-weg.sh Version 3"
[ "$(id -u)" -eq 0 ] || fail "Bitte als root ausführen."

echo "== 1. Container stoppen"
for c in jahrmarkt-web jahrmarkt-pocketbase; do
  if grep -qx "$c" <<<"$(docker ps -a --format '{{.Names}}')"; then docker stop "$c" >/dev/null; echo "  gestoppt: $c"; else echo "  nicht vorhanden: $c"; fi
done

echo "== 2. Sicherung"
mkdir -p "$BACKUPS"
DIRS=()
for d in jahrmarkt jahrmarkt-web; do [ -d "$APPS/$d" ] && DIRS+=("$d"); done
if [ "${#DIRS[@]}" -gt 0 ]; then
  tar -C "$APPS" --exclude='node_modules' --exclude='.next' -czf "$ARCHIVE" "${DIRS[@]}"
  chmod 600 "$ARCHIVE"
  LIST="$(tar -tzf "$ARCHIVE")" || fail "Archiv ist beschädigt: $ARCHIVE"
  if [ -d "$APPS/jahrmarkt/pb_data" ]; then
    tar -tzf "$ARCHIVE" jahrmarkt/pb_data/data.db >/dev/null 2>&1 || fail "data.db fehlt im Archiv – nichts wurde gelöscht."
  fi
  echo "  Archiv: $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1))"
else
  echo "  Keine Jahrmarkt-Ordner mehr vorhanden – Sicherung übersprungen."
fi
echo "  Vorhandene Jahrmarkt-Sicherungen:"
ls -1 "$BACKUPS" | grep '^jahrmarkt-' | sed 's/^/    /' || true

echo
echo "Jetzt wird Jahrmarkt endgültig entfernt (Container, Ordner, Caddy-Block, Backup-Eintrag)."
read -r -p "Zum Fortfahren JA tippen: " ANTWORT
if [ "$ANTWORT" != "JA" ]; then
  echo "Abgebrochen. Container starten wieder ..."
  for c in jahrmarkt-pocketbase jahrmarkt-web; do docker start "$c" >/dev/null 2>&1 || true; done
  exit 0
fi

echo "== 3. Container, Netz und Image entfernen"
for c in jahrmarkt-web jahrmarkt-pocketbase; do docker rm -f "$c" >/dev/null 2>&1 && echo "  entfernt: $c" || true; done
docker network rm jahrmarkt-web_default >/dev/null 2>&1 && echo "  Netz entfernt: jahrmarkt-web_default" || true
docker image rm jahrmarkt-web-web >/dev/null 2>&1 && echo "  Image entfernt: jahrmarkt-web-web" || true

echo "== 4. Ordner entfernen"
for d in jahrmarkt jahrmarkt-web; do
  if [ -d "$APPS/$d" ]; then rm -rf "${APPS:?}/$d"; echo "  entfernt: $APPS/$d"; fi
done

echo "== 5. Caddy-Block entfernen"
if grep -q '^jahrmarkt\.mahlerapps\.de *{' "$CADDYFILE"; then
  cp -p "$CADDYFILE" "$CADDYFILE.bak-$STAMP"
  NEW="$(mktemp)"
  # Block von "jahrmarkt.mahlerapps.de {" bis zur passenden schließenden Klammer weglassen
  awk '
    !skip && /^jahrmarkt\.mahlerapps\.de *\{/ { skip=1; depth=0 }
    skip {
      n=gsub(/\{/,"{"); m=gsub(/\}/,"}"); depth+=n-m
      if (depth<=0) { skip=0; dropblank=1 }
      next
    }
    dropblank && /^[ \t]*$/ { next }
    { dropblank=0; print }
  ' "$CADDYFILE" > "$NEW"
  # In-place schreiben: das Caddyfile ist als einzelne Datei in den Container gemountet
  cat "$NEW" > "$CADDYFILE"; rm -f "$NEW"
  if ! docker exec pwa-caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
    cat "$CADDYFILE.bak-$STAMP" > "$CADDYFILE"
    fail "Caddyfile ungültig – alter Stand wiederhergestellt."
  fi
  docker exec pwa-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
    || { cat "$CADDYFILE.bak-$STAMP" > "$CADDYFILE"; fail "Caddy-Reload fehlgeschlagen – alter Stand wiederhergestellt."; }
  echo "  Block entfernt, Caddy neu geladen. Sicherung: $CADDYFILE.bak-$STAMP"
else
  echo "  Kein Jahrmarkt-Block im Caddyfile."
fi

echo "== 6. Nächtliches Backup"
CRON="$(crontab -l 2>/dev/null || true)"
echo "  Root-Crontab (Backup-Zeilen) vorher:"
printf '%s\n' "$CRON" | grep -n 'backup' | sed 's/^/    /' || echo "    (keine)"
if grep 'backup-pocketbase' <<<"$CRON" | grep -w 'jahrmarkt' >/dev/null; then
  printf '%s\n' "$CRON" | sed '/backup-pocketbase/ s/[[:space:]]jahrmarkt\b//g' | crontab -
  echo "  nachher:"
  crontab -l | grep -n 'backup' | sed 's/^/    /'
else
  echo "  Kein jahrmarkt-Eintrag in der Backup-Zeile gefunden – nichts geändert."
  grep -n 'jahrmarkt' /opt/pwa-platform/scripts/backup-pocketbase.sh 2>/dev/null | sed 's/^/    Hinweis Skript: /' || true
fi

echo "== 7. Aufräumen"
docker image prune -f >/dev/null && echo "  Ungenutzte Image-Reste entfernt."
df -h / | tail -1 | awk '{print "  Platte: " $3 " belegt, " $4 " frei (" $5 ")"}'

echo
echo "Fertig."
