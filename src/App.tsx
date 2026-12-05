import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { activeSession, finishedSessions } from './store'
import { currentUser, pb, refreshAuth } from './pb'
import { SyncStore, type ConflictInfo } from './sync'
import { downloadJson, formatDate } from './format'
import type { AppData } from './types'
import TrainingView from './views/TrainingView'
import PlanView from './views/PlanView'
import ProgressView from './views/ProgressView'
import DataView from './views/DataView'
import LoginView from './views/LoginView'
import Icon, { type IconName } from './components/Icon'

type Tab = 'training' | 'plan' | 'progress' | 'data'

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'training', label: 'Training', icon: 'dumbbell' },
  { id: 'plan', label: 'Plan', icon: 'plan' },
  { id: 'progress', label: 'Fortschritt', icon: 'chart' },
  { id: 'data', label: 'Daten', icon: 'data' },
]

export default function App() {
  const [userId, setUserId] = useState<string | null>(() => currentUser()?.id ?? null)
  const [notice, setNotice] = useState('')

  // Persistenten Speicher anfragen, damit der Browser den Offline-Cache nicht automatisch löscht
  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {})
  }, [])

  // Beim Start die Anmeldung verlängern; ohne Netz bleibt man angemeldet
  useEffect(() => {
    if (!userId) return
    refreshAuth().then((ok) => {
      if (!ok) {
        pb.authStore.clear()
        setNotice('Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an – deine Daten auf diesem Gerät bleiben erhalten.')
        setUserId(null)
      }
    })
    // nur beim Start bzw. Nutzerwechsel
  }, [userId])

  if (!userId) {
    return (
      <LoginView
        notice={notice}
        onLogin={() => {
          setNotice('')
          setUserId(currentUser()?.id ?? null)
        }}
      />
    )
  }
  return (
    <Main
      key={userId}
      userId={userId}
      onLogout={() => {
        pb.authStore.clear()
        setUserId(null)
      }}
      onAuthExpired={() => {
        pb.authStore.clear()
        setNotice('Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an – deine Daten auf diesem Gerät bleiben erhalten.')
        setUserId(null)
      }}
    />
  )
}

function Main({ userId, onLogout, onAuthExpired }: { userId: string; onLogout: () => void; onAuthExpired: () => void }) {
  const store = useMemo(() => new SyncStore(userId), [userId])
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [tab, setTab] = useState<Tab>('training')

  useEffect(() => {
    store.start()
    return () => store.stop()
  }, [store])

  useEffect(() => {
    if (snap.status === 'auth') onAuthExpired()
  }, [snap.status, onAuthExpired])

  const data = snap.data
  const update = store.update
  const running = activeSession(data)
  const unsynced = snap.dirty && snap.status !== 'syncing'

  const logout = () => {
    const msg = snap.dirty
      ? 'Es gibt Änderungen, die noch nicht auf dem Server gespeichert sind. Beim Abmelden gehen sie verloren. Trotzdem abmelden?'
      : 'Abmelden? Die Daten bleiben auf dem Server gespeichert.'
    if (!confirm(msg)) return
    store.clearLocal()
    onLogout()
  }

  return (
    <div className="app">
      <main className="content">
        {tab === 'training' && <TrainingView data={data} update={update} goToPlan={() => setTab('plan')} />}
        {tab === 'plan' && <PlanView data={data} update={update} />}
        {tab === 'progress' && <ProgressView data={data} update={update} />}
        {tab === 'data' && (
          <DataView
            data={data}
            update={update}
            sync={snap}
            email={currentUser()?.email ?? ''}
            onSyncNow={store.syncNow}
            onLogout={logout}
          />
        )}
      </main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={'tab' + (tab === t.id ? ' active' : '')}
            onClick={() => {
              setTab(t.id)
              window.scrollTo(0, 0)
            }}
          >
            <span className="tab-icon"><Icon name={t.icon} size={24} /></span>
            <span>{t.label}</span>
            {t.id === 'training' && running && <span className="dot" />}
            {t.id === 'data' && (snap.status === 'error' || unsynced) && (
              <span className={'dot ' + (snap.status === 'error' ? 'dot-error' : 'dot-pending')} />
            )}
          </button>
        ))}
      </nav>
      {snap.conflict && <ConflictDialog conflict={snap.conflict} onResolve={store.resolveConflict} />}
    </div>
  )
}

function summary(d: AppData) {
  const done = finishedSessions(d)
  const last = done[0]
  return `${d.days.length} Trainingstage · ${done.length} Trainings${last ? ` · zuletzt ${formatDate(last.startedAt)}` : ''}`
}

function ConflictDialog({ conflict, onResolve }: { conflict: ConflictInfo; onResolve: (keep: 'server' | 'local') => void }) {
  return (
    <div className="modal-backdrop">
      <div className="modal card">
        <h3>Welche Daten sollen gelten?</h3>
        <p className="small">
          Auf diesem Gerät und in deinem Konto liegen unterschiedliche Daten. Wähle, welcher Stand übernommen wird.
          Der andere wird überschrieben.
        </p>
        <div className="stack">
          <button className="btn primary" onClick={() => onResolve('server')}>
            Daten aus dem Konto verwenden
            <div className="small modal-sub">{summary(conflict.server)}</div>
          </button>
          <button className="btn" onClick={() => onResolve('local')}>
            Daten dieses Geräts hochladen
            <div className="small modal-sub">{summary(conflict.local)}</div>
          </button>
        </div>
        <button className="link small" onClick={() => downloadJson(conflict.local, 'fitnessprogress-geraet')}>
          Zur Sicherheit: Daten dieses Geräts als Backup herunterladen
        </button>
      </div>
    </div>
  )
}
