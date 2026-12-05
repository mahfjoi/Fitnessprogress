# Fitnessprogress

Schlanke Trainings-Web-App: Trainingsplan erstellen und Fortschritt tracken – sonst nichts.

## Funktionen

- **Plan**: mehrere Trainingstage, Übungen aus einem Katalog (filterbar nach Körperregion, mit Suche) oder eigene; je Übung Sätze, Ziel-Wiederholungen und Pausenzeit
- **Training**: zeigt pro Übung die Gewichte und Wiederholungen vom letzten Mal und füllt die Sätze damit vor; Satz abhaken startet den Pausentimer (Vibration + Ton)
- **Fortschritt**: Diagramm pro Übung (max. Gewicht, geschätztes 1RM, Volumen, max. Wdh.) und kompletter Verlauf
- **Konto & Daten**: Login (Zugänge vergibt der Admin), Speicherung pro Nutzer auf dem Server; lokaler Cache, damit die App offline funktioniert; Backup als JSON exportieren/importieren

## Entwicklung

```bash
npm install
npm run dev      # Entwicklungsserver
npm run build    # Produktions-Build nach dist/
npm run test:e2e # Playwright-Tests gegen eine Mock-PocketBase
```

Details zu Backend, Deployment und Server: siehe `CLAUDE.md`.

## Auf dem Handy nutzen

Die App wird bei jedem Push auf `master` automatisch auf den eigenen Server ausgerollt:
**https://fitness.mahlerapps.de**

- **iPhone (Safari):** Teilen → „Zum Home-Bildschirm“
- **Android (Chrome):** Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“

Danach startet sie wie eine normale App und funktioniert auch offline (einmal angemeldet).
