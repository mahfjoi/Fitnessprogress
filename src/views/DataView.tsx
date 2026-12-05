import { useRef, useState } from 'react'
import type { AppData } from '../types'
import { emptyData, finishedSessions, validate } from '../store'
import { applyPlanImport, historyCount, parsePlanText, type ImportedDay } from '../planImport'
import { downloadJson, formatDate, formatKg } from '../format'
import type { SyncSnapshot } from '../sync'

interface Props {
  data: AppData
  update: (fn: (d: AppData) => AppData) => void
  sync: SyncSnapshot
  email: string
  onSyncNow: () => void
  onLogout: () => void
}

function syncText(s: SyncSnapshot) {
  const time = s.lastSync ? new Date(s.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''
  switch (s.status) {
    case 'syncing':
      return 'Wird abgeglichen …'
    case 'offline':
      return s.dirty ? 'Offline – Änderungen sind auf dem Gerät gespeichert und werden übertragen, sobald Internet da ist.' : 'Offline'
    case 'error':
      return 'Fehler beim Abgleich: ' + s.error
    case 'auth':
      return s.error
    default:
      if (s.dirty) return 'Änderungen werden gleich übertragen …'
      return time ? `Alles gespeichert (Abgleich ${time} Uhr)` : 'Alles gespeichert'
  }
}

export default function DataView({ data, update, sync, email, onSyncNow, onLogout }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const planFileRef = useRef<HTMLInputElement>(null)
  const [planText, setPlanText] = useState('')
  const [preview, setPreview] = useState<ImportedDay[] | null>(null)
  const [planError, setPlanError] = useState('')

  const exportData = () => downloadJson(data)

  const importData = async (file: File) => {
    try {
      const parsed = validate(JSON.parse(await file.text()))
      if (!confirm(`Backup laden? ${parsed.sessions.length} Trainings, ${parsed.days.length} Trainingstage. Aktuelle Daten werden ersetzt.`)) return
      update(() => parsed)
      alert('Backup geladen.')
    } catch (e) {
      alert('Import fehlgeschlagen: ' + (e as Error).message)
    }
  }

  const checkPlan = (text: string) => {
    setPlanText(text)
    try {
      setPreview(parsePlanText(text))
      setPlanError('')
    } catch (e) {
      setPreview(null)
      setPlanError((e as Error).message)
    }
  }

  const importPlan = () => {
    if (!preview) return
    const replaced = preview.filter((p) => data.days.some((d) => d.name.trim().toLowerCase() === p.name.trim().toLowerCase()))
    if (replaced.length > 0 && !confirm(`Folgende Trainingstage gibt es schon und werden ersetzt: ${replaced.map((r) => r.name).join(', ')}. Dein Trainingsverlauf bleibt erhalten. Fortfahren?`)) return
    update((d) => applyPlanImport(d, preview))
    const h = historyCount(preview)
    alert(`${preview.length} Trainingstag(e) importiert${h ? `, inkl. letzter Werte für ${h} Übungen` : ''}.`)
    setPlanText('')
    setPreview(null)
  }

  const reset = () => {
    if (!confirm('Wirklich ALLE Daten löschen – auch in deinem Konto auf dem Server? Das kann nicht rückgängig gemacht werden.')) return
    update(() => emptyData())
  }

  return (
    <div>
      <div className="eyebrow">Konto & Backup</div>
      <h1>Daten</h1>

      <div className="card">
        <h3>Konto</h3>
        <p className="small">Angemeldet als <strong>{email}</strong></p>
        <p className={'small sync-status sync-' + sync.status + (sync.dirty ? ' sync-dirty' : '')}>{syncText(sync)}</p>
        <div className="stack">
          <button className="btn" onClick={onSyncNow} disabled={sync.status === 'syncing'}>Jetzt abgleichen</button>
          <button className="btn" onClick={onLogout}>Abmelden</button>
        </div>
      </div>

      <div className="card">
        <h3>Plan importieren</h3>
        <p className="muted small">
          Plantext einfügen oder Textdatei wählen. Vorhandene Trainingstage mit gleichem Namen werden ersetzt, alles andere bleibt.
        </p>
        <textarea
          className="plan-text"
          rows={8}
          placeholder={'Tag: Tag 1\nBankdrücken | 3 | 8-10 | 120\nKlimmzüge | 3 | 6-8 | 120'}
          value={planText}
          onChange={(e) => checkPlan(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {planError && planText.trim() && <p className="error small">{planError}</p>}
        {preview && (
          <div className="import-preview small">
            {preview.map((day, i) => (
              <div key={i}>
                <strong>{day.name}</strong>
                {day.lastDate && historyCount([day]) > 0 && (
                  <span className="muted"> · letztes Training {formatDate(day.lastDate)}</span>
                )}
                <ul>
                  {day.items.map((it, j) => (
                    <li key={j}>
                      {it.exercise} – {it.sets} × {it.targetReps || '?'}{it.restSec ? `, ${it.restSec}s Pause` : ''}
                      {it.history.length > 0 && (
                        <div className="muted">
                          zuletzt: {it.history.map((h) => (h.weight === null ? `${h.reps} Wdh.` : `${formatKg(h.weight)}×${h.reps}`)).join(', ')}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        <div className="stack">
          <button className="btn primary" disabled={!preview} onClick={importPlan}>Plan importieren</button>
          <button className="btn" onClick={() => planFileRef.current?.click()}>Textdatei wählen</button>
          <input
            ref={planFileRef}
            type="file"
            accept=".txt,text/plain"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) checkPlan(await f.text())
              e.target.value = ''
            }}
          />
        </div>
      </div>

      <div className="card">
        <h3>Backup</h3>
        <p className="small">
          Deine Daten werden in deinem Konto auf dem Server gespeichert und zusätzlich auf diesem Gerät,
          damit die App auch ohne Internet funktioniert. Ein Backup als Datei schadet trotzdem nicht.
        </p>
        <p className="muted small">
          {data.days.length} Trainingstage · {data.exercises.length} Übungen · {finishedSessions(data).length} Trainings
        </p>
        <div className="stack">
          <button className="btn primary" onClick={exportData}>Backup exportieren (JSON)</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>Backup importieren</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) importData(f)
              e.target.value = ''
            }}
          />
        </div>
      </div>
      <button className="btn danger-outline" onClick={reset}>Alle Daten löschen</button>
    </div>
  )
}
