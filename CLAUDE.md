# Fitnessprogress – Hinweise für Claude

Trainings-PWA (Vite + React + TypeScript) mit PocketBase-Backend. Live: **https://fitness.mahlerapps.de**.
Antworten an den Nutzer auf Deutsch, kurz und konkret. Bei Unklarheiten **nachfragen statt raten**.
Der Nutzer nutzt die App auf dem iPhone (Safari, Home-Bildschirm-App). Es wird direkt auf `master` gearbeitet und gepusht.

## Architektur

- `src/store.ts`: Datentypen-Helfer, Abfragen und Mutationen auf `AppData` (`src/types.ts`).
- `src/sync.ts`: `SyncStore` pro Nutzer. localStorage `fitnessprogress:v1:user:<id>` ist der Offline-Cache,
  Abgleich mit PocketBase im Hintergrund (Last-Write-Wins über `client_updated`). Beim ersten Abgleich eines Geräts
  mit Daten auf beiden Seiten: Rückfrage-Dialog. Alter Schlüssel `fitnessprogress:v1` (vor dem Login) wird übernommen.
- `src/pb.ts`: PocketBase-Client, Basis-URL = `window.location.origin` (API unter `/api/`, Admin unter `/_/`).
- `src/App.tsx`: Login-Pflicht (`LoginView`), danach `Main` mit Reitern; Konto/Sync-Status/Abmelden im Reiter „Daten“.
- Ohne Netz bleibt man angemeldet (Token 90 Tage, wird beim Start verlängert); nur HTTP 401 meldet ab.
- `public/sw.js`: Service Worker, network-first für App-Dateien, `/api/` und `/_/` werden nie gecacht.
  Bei Änderungen am SW die Cache-Version (`CACHE`) erhöhen.

## Backend (PocketBase 0.39.9)

- Migrationen in `pb_migrations/` (JS, PocketBase ≥ 0.23-API). Werden beim Deploy hochkopiert, PocketBase startet dann neu.
- Collection `fitness_data`: ein Datensatz pro Nutzer (`user` eindeutig, `data` JSON bis 20 MB, `client_updated`).
  Regeln: nur eigener Datensatz; Löschen gesperrt. `users`: keine Selbstregistrierung (createRule null).
- Nutzer legt der Admin im Dashboard https://fitness.mahlerapps.de/_/ an (users → New record, „verified“ an).
  Admin-Zugang kommt aus den Repo-Secrets `PB_ADMIN_EMAIL` / `PB_ADMIN_PASSWORD` (Deploy setzt ihn per `superuser upsert`).

## Entwicklung und Tests

```bash
npm install
npm run dev        # Vite; /api und /_ werden an PocketBase auf 127.0.0.1:8090 weitergeleitet (falls lokal vorhanden)
npm run build
npm run lint
npm run test:e2e   # Build + Playwright-Tests gegen Mock-PocketBase (tests/e2e/), inkl. Offline-Neustart
```

Vor jedem Push bauen und `npm run test:e2e` laufen lassen. Bei Änderungen an der Sync-Logik die Tests erweitern.

## Deployment

- Push auf `master` → `.github/workflows/deploy-vps.yml`: Build → per SSH (Nutzer `deploy`) nach
  `/opt/pwa-platform/apps/fitnessprogress/` → `site/releases/<sha>`, Symlink `site/current` wird umgeschaltet
  (letzte 5 Releases bleiben) → `docker compose up -d` mit `deploy/vps/docker-compose.yml` und `deploy/vps/nginx.conf`.
  Der Workflow prüft am Ende Health, `fitness_data` (200) und gesperrte Registrierung (403).
- Container: `fitnessprogress-web` (nginx, 127.0.0.1:3004) und `fitnessprogress-pocketbase` (127.0.0.1:8094), Netz `pwa-net`.
- Caddy (`pwa-caddy`, Caddyfile `/opt/pwa-platform/caddy/Caddyfile`, gehört root) leitet `fitness.mahlerapps.de`
  weiter: `/api/*` und `/_/*` → PocketBase, Rest → web. Ist eingerichtet.
- Nächtliches Backup (root-Crontab, 03:17): `/opt/pwa-platform/scripts/backup-pocketbase.sh fitnessprogress emtraining catchlog`
  → `/opt/pwa-platform/backups/<app>-<zeit>.tar.gz`, 14 Tage aufbewahrt.
- DNS bei netcup (A-Record `fitness` → VPS-IP).

## Zugang zum VPS (wichtig)

- **Kein direktes SSH aus der Cloud-Session.** Alles über GitHub Actions mit den Secrets `VPS_HOST`, `VPS_USER` (= deploy),
  `VPS_SSH_KEY`. Workflows starten/Logs lesen mit `gh api` (REST), z. B.
  `gh api -X POST repos/mahfjoi/Fitnessprogress/actions/workflows/<datei>.yml/dispatches -f ref=master` und
  `gh api repos/mahfjoi/Fitnessprogress/actions/jobs/<job_id>/logs`.
- `.github/workflows/vps-check.yml`: nur lesende Prüfung (Container, Ports, Caddyfile, Backups, DNS, HTTPS-Status).
- **Das Repo ist öffentlich, Actions-Logs auch.** Nie Dateien ausgeben, die Secrets enthalten können (docker-compose.yml
  anderer Apps, .env, Crontab-Inhalte ungefiltert, PocketBase-Installer-Links/Tokens). In Remote-Skripten, die über stdin
  laufen (`ssh … bash -s`), dürfen Befehle stdin nicht lesen (`docker exec -i`, `docker compose exec`) → `</dev/null`
  oder Skript als Datei hochladen.
- `deploy` hat bewusst **keine Rechte auf Caddyfile, Crontab und andere Apps** (gehören root). Root-Schritte als Skript
  unter `deploy/*.sh` ablegen; der Nutzer führt sie in der Hetzner-Web-Konsole aus (nur am Mac, nicht vom Handy):
  `curl -fsSLo x.sh raw.githubusercontent.com/mahfjoi/Fitnessprogress/master/deploy/<skript>.sh` und `bash x.sh`.
  Konsole: kein Einfügen, englisches Layout auf deutscher Mac-Tastatur → kein `:` und `|` in den Befehlen,
  y/z vermeiden, `-` liegt auf ß, `/` auf -. Skripte idempotent, mit Sicherung, Versionszeile am Anfang,
  „Fertig.“ bzw. „FEHLER“ am Ende. raw.githubusercontent.com cached bis ~5 Min: bei Korrekturen neuen Dateinamen wählen.
- Root-Zugriff über die Docker-Rechte von `deploy` (Hilfscontainer mit Host-Mount) nur mit ausdrücklicher Erlaubnis
  des Nutzers für den konkreten Schritt, danach den Workflow wieder entfernen.

## Verlauf

- Umzug von GitHub Pages auf den VPS: siehe `docs/plan-vps-backend.md` (umgesetzt am 05.12.2026).
  GitHub Pages ist abgeschaltet (Workflow entfernt, Pages in den Repo-Einstellungen deaktiviert).
  Die Jahrmarkt-App wurde dabei entfernt (Sicherung: `/opt/pwa-platform/backups/jahrmarkt-final-*.tar.gz`).
