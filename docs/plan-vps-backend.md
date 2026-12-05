# Plan: Umzug auf den VPS mit Login und Speicherung (PocketBase)

**Status: umgesetzt am 05.12.2026.** Aktueller Stand und Arbeitsweise stehen in `CLAUDE.md` – dieses Dokument ist
nur noch der ursprüngliche Plan.

## Ziel

Fitnessprogress läuft künftig auf dem eigenen Hetzner-VPS unter **https://fitness.mahlerapps.de**, mit
Nutzerkonten und serverseitiger Speicherung. GitHub Pages wird danach abgeschaltet.

## Entscheidungen (vom Nutzer bestätigt)

- **Backend:** PocketBase, eigener Container – analog zu den anderen Apps auf dem VPS. Kein Supabase/Firebase.
- **Login ist Pflicht.** Ohne Login keine Nutzung (außer Login-Bildschirm).
- **Nur eingeladene Nutzer** (wenige, persönlich bekannt): keine Selbstregistrierung. Nutzer werden vom Admin im
  PocketBase-Dashboard (`/_/`) angelegt. Login mit E-Mail + Passwort.
- **Jeder hat nur seine eigenen Daten.** Teilen/Fortschritt anderer ansehen ist ein späteres Feature – Datenmodell
  so wählen, dass das später ergänzt werden kann, aber jetzt nicht bauen.
- **Offline im Studio muss weiter funktionieren:** localStorage bleibt lokaler Cache, Abgleich mit dem Server im
  Hintergrund, sobald Netz da ist. Konflikte: neuerer Stand gewinnt (Last-Write-Wins), reicht, weil jeder nur seine
  eigenen Daten bearbeitet.
- **Übernahme bestehender Daten:** Beim ersten Login wird der lokale Stand hochgeladen, wenn auf dem Server noch
  nichts liegt. Liegt auf beiden Seiten etwas, den Nutzer fragen statt still zu überschreiben.
- **Die alte Jahrmarkt-App auf dem VPS darf gelöscht werden** (siehe unten).

## Ist-Zustand der App

- Vite + React + TypeScript, keine weiteren Laufzeit-Abhängigkeiten. Deutsche Oberfläche.
- Alle Daten in `localStorage` unter dem Schlüssel `fitnessprogress:v1` als ein JSON-Objekt `AppData`
  (`src/types.ts`): `exercises`, `days` (Trainingsplan), `sessions` (Trainings mit Sätzen).
- Zustand und Persistenz: `src/store.ts` (`useAppData`), Ansichten in `src/views/`, Plan-Import in
  `src/planImport.ts`, Übungskatalog in `src/catalog.ts`.
- PWA: `public/manifest.webmanifest`, Service Worker `public/sw.js` (network-first, Offline-Fallback),
  Fehleranzeige/Cache-Reset in `index.html`.
- `vite.config.ts`: `base` ist `/Fitnessprogress/` nur wenn `GITHUB_PAGES` gesetzt ist, sonst `/`.
- Deployment aktuell: `.github/workflows/deploy.yml` → GitHub Pages bei Push auf `master`.

## VPS-Fakten (ausgelesen mit `.github/workflows/vps-check.yml`)

- Host `pwa-core-01`, IP `46.224.218.184`, Ubuntu 26.04, Festplatte 83 % belegt (6,4 GB frei).
- **Caddy** läuft als Container `pwa-caddy` (caddy:2-alpine) im Docker-Netz `pwa-net`, Ports 80/443.
  Konfiguration: `/opt/pwa-platform/caddy/Caddyfile` (gehört root) → im Container `/etc/caddy/Caddyfile`.
  Neu laden: `docker exec pwa-caddy caddy reload --config /etc/caddy/Caddyfile`.
- Apps liegen unter `/opt/pwa-platform/apps/<name>`. Container erreichen sich über ihren Namen im Netz `pwa-net`.
- Belegte Ports: 3001 emtraining-web, 3002 catchlog-web, 3003 jahrmarkt-web, 8091 emtraining-pocketbase,
  8092 catchlog-pocketbase, 8093 jahrmarkt-pocketbase.
- **Für Fitnessprogress vorgesehen:** `fitnessprogress-web` auf `127.0.0.1:3004`, `fitnessprogress-pocketbase` auf
  `127.0.0.1:8094`. PocketBase-Image wie bei Jahrmarkt: `ghcr.io/muchobien/pocketbase:0.39.9`.
- Vorbild für den Caddy-Block ist Jahrmarkt (eine Domain, API und Admin über denselben Host):

  ```caddy
  fitness.mahlerapps.de {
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
  ```

## Zugang vom Agenten zum VPS

- **Kein direktes SSH aus der Cloud-Session** (Netzwerk lässt Port 22 nicht zu). Alles läuft über
  **GitHub Actions** mit SSH.
- Repository-Secrets sind gesetzt: `VPS_HOST`, `VPS_USER` (= `deploy`), `VPS_SSH_KEY`.
- Nutzer **`deploy`** existiert (Gruppe `docker`), besitzt `/opt/pwa-platform/apps/fitnessprogress`.
  Eingerichtet über `deploy/setup.sh`, öffentlicher Schlüssel in `deploy/fitnessprogress_deploy.pub`.
- `deploy` hat bewusst **keine Schreibrechte auf das Caddyfile** und auf die Ordner der anderen Apps (gehören root).
  Änderungen dort macht der Nutzer als root (siehe nächster Punkt).
- Workflows starten und Logs lesen aus der Session: `gh api` (REST) funktioniert, z. B.
  `gh api -X POST repos/mahfjoi/Fitnessprogress/actions/workflows/<datei>.yml/dispatches -f ref=master` und
  `gh api repos/mahfjoi/Fitnessprogress/actions/jobs/<job_id>/logs`. `gh auth status` meldet fälschlich einen
  Fehler – ignorieren.

## Root-Schritte durch den Nutzer (wichtig: Hetzner-Web-Konsole)

Der Nutzer kommt nur über die **Hetzner-Web-Konsole** als root auf den Server. Dort gehen **kein Kopieren/Einfügen**,
und es gilt ein **englisches Tastaturlayout** auf einer deutschen Mac-Tastatur. Deshalb:

- Root-Schritte als Skript ins Repo legen (`deploy/*.sh`) und den Nutzer nur zwei kurze Zeilen tippen lassen:
  ```bash
  curl -fsSLo x.sh raw.githubusercontent.com/mahfjoi/Fitnessprogress/master/deploy/<skript>.sh
  bash x.sh
  ```
- **Kein `:`** (kommt als `;` an → darum URL ohne `https://`), **kein `|`**, möglichst kein `~`, `y`/`z` vermeiden
  oder auf die Vertauschung hinweisen. `-` liegt auf ß, `/` auf -, `>` auf Shift+. , `_` auf Shift+ß.
- Skripte idempotent, mit Sicherung vor Änderungen (z. B. Caddyfile kopieren, `caddy validate` vor `reload`), und
  sie sollen am Ende klar „Fertig.“ bzw. den Fehler ausgeben.
- SSH vom Mac des Nutzers auf den Server als root funktioniert derzeit nicht (Grund ungeklärt, nicht weiter verfolgen).

## Umsetzungsschritte (Vorschlag)

1. **Jahrmarkt entfernen** (vorher kurz beim Nutzer bestätigen):
   Container `jahrmarkt-web` und `jahrmarkt-pocketbase` stoppen und entfernen, Netz `jahrmarkt-web_default`,
   Ordner `/opt/pwa-platform/apps/jahrmarkt` und `/opt/pwa-platform/apps/jahrmarkt-web`, Block
   `jahrmarkt.mahlerapps.de` im Caddyfile. **Vorher `pb_data` von Jahrmarkt als Archiv nach
   `/opt/pwa-platform/backups/` sichern.** Ordner gehören root → als Root-Skript (siehe oben). Das GitHub-Repo
   `mahfjoi/jahrmarkt` nicht anfassen. Danach `docker image prune` spart Platz.
2. **PocketBase für Fitnessprogress:** `docker-compose.yml` unter `/opt/pwa-platform/apps/fitnessprogress/`
   (Volumes `pb_data`, `pb_migrations`, `pb_hooks`, Netz `pwa-net`, Port `127.0.0.1:8094:8090`).
   Migrationen im Repo unter `pb_migrations/` versionieren und per Workflow hochkopieren.
   - Collection `users` (Auth): `createRule` = null (keine Selbstregistrierung).
   - Collection z. B. `fitness_data`: `user` (Relation → users, eindeutig), `data` (JSON, **maxSize hoch genug**
     setzen, der Verlauf wächst), `client_updated` (Zahl/Datum für Last-Write-Wins).
     Regeln: list/view/update `user = @request.auth.id`, create `@request.auth.id != "" && user = @request.auth.id`,
     delete null.
   - Ersten Superuser anlegen: per `docker exec fitnessprogress-pocketbase pocketbase superuser upsert …` im
     Workflow ist ungünstig (Passwort im Log) – besser dem Nutzer den Installations-Link aus den Container-Logs geben
     oder ein Root-Skript, das nach dem Passwort fragt.
3. **Frontend:** PocketBase-JS-SDK, Login-Bildschirm, Abmelden (z. B. im Reiter „Daten“), Abgleich-Logik
   (lokal speichern → im Hintergrund hochladen, beim Start/Login/Online-werden abrufen), Sync-Status sichtbar
   machen, Übernahme der lokalen Daten beim ersten Login. Basis-URL der API = `window.location.origin`
   (gleiche Domain). `vite.config.ts` auf `base: '/'`.
4. **Web-Container + Deploy-Workflow** nach Vorbild `mahfjoi/EMtraining/.github/workflows/deploy.yml`
   (Image bauen → GHCR → SSH → `docker-compose.yml` schreiben → `docker compose pull && up -d`). Für eine statische
   Vite-App reicht ein kleines nginx- oder caddy-Image. Container-Name `fitnessprogress-web`, Port
   `127.0.0.1:3004:3000` (oder passend zum Image), Netz `pwa-net`. GHCR-Paket: entweder öffentlich machen oder
   `GHCR_TOKEN` als Secret nötig – mit dem Nutzer klären.
5. **DNS:** A-Record `fitness.mahlerapps.de` → `46.224.218.184`. **Offen:** Wo der Nutzer die DNS-Einträge für
   mahlerapps.de verwaltet – nachfragen und passende Anleitung geben. DNS muss stehen, bevor Caddy den Block lädt
   (sonst schlägt das HTTPS-Zertifikat fehl).
6. **Caddy-Block** per Root-Skript anhängen (Sicherung, `caddy validate`, `reload`).
7. **Nutzer anlegen** im PocketBase-Dashboard `https://fitness.mahlerapps.de/_/` – Anleitung für den Nutzer.
8. **Umzug abschließen:** Nutzer öffnet die neue Domain, meldet sich an, lokale Daten werden übernommen.
   Achtung: localStorage ist pro Domain – die Daten der alten GitHub-Pages-Adresse sind auf der neuen Domain nicht
   sichtbar. Lösung: vor dem Umzug auf der alten Seite **Backup exportieren** (Reiter „Daten“) und auf der neuen
   Seite importieren, oder auf der alten Seite einen Hinweis/Export-Knopf einbauen.
9. **GitHub Pages abschalten** (Workflow entfernen, Pages in den Repo-Einstellungen deaktivieren lassen) und auf der
   alten Adresse ggf. einen Hinweis auf die neue Domain hinterlassen.

## Arbeitsweise mit dem Nutzer

- Antworten auf Deutsch, kurz und konkret. Bei Unklarheiten **nachfragen statt raten** (ausdrücklicher Wunsch).
- Der Nutzer nutzt die App auf dem **iPhone (Safari, als Home-Bildschirm-App)**.
- Bisher wurde direkt auf `master` committet und gepusht.
- Änderungen vor dem Push lokal bauen und im Browser (Playwright) testen.
