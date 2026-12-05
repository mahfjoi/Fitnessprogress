import type { AppData } from './types'
import { emptyData, validate } from './store'
import { isAuthError, isNetworkError, pb } from './pb'

/**
 * Lokaler Cache + Abgleich mit PocketBase.
 *
 * - Jede Änderung wird sofort in localStorage gespeichert (funktioniert offline) und als "dirty" markiert.
 * - Im Hintergrund wird hochgeladen, sobald Netz da ist. Beim Start, beim Online-Werden und beim
 *   Zurückkehren in die App wird abgerufen.
 * - Konflikte: neuerer Stand gewinnt (Last-Write-Wins über client_updated).
 * - Erster Abgleich eines Geräts: liegt nur auf einer Seite etwas, wird es übernommen; liegt auf beiden Seiten
 *   etwas, wird der Nutzer gefragt.
 */

export const LEGACY_KEY = 'fitnessprogress:v1'
const COLLECTION = 'fitness_data'
const keyFor = (userId: string) => `fitnessprogress:v1:user:${userId}`

interface Local {
  data: AppData
  /** Zeitpunkt der letzten Änderung (ms), maßgeblich für Last-Write-Wins */
  updatedAt: number
  /** client_updated des Server-Stands, auf dem dieser Stand aufbaut; null = noch nie abgeglichen */
  syncedAt: number | null
  /** lokale Änderungen, die noch nicht hochgeladen sind */
  dirty: boolean
  recordId?: string
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'auth'

export interface ConflictInfo {
  local: AppData
  localUpdated: number
  server: AppData
  serverUpdated: number
}

export interface SyncSnapshot {
  data: AppData
  dirty: boolean
  status: SyncStatus
  lastSync: number | null
  error: string
  conflict: ConflictInfo | null
}

interface ServerRecord {
  id: string
  data: unknown
  client_updated: number
}

export const isEmpty = (d: AppData) => d.exercises.length === 0 && d.days.length === 0 && d.sessions.length === 0

function loadLocal(userId: string): Local {
  try {
    const raw = localStorage.getItem(keyFor(userId))
    if (raw) {
      const l = JSON.parse(raw) as Local
      return { ...l, data: validate(l.data) }
    }
  } catch {
    /* beschädigt oder nicht verfügbar */
  }
  // Noch kein Cache für diesen Nutzer: Daten aus der Zeit vor dem Login übernehmen (falls vorhanden)
  try {
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy) {
      const data = validate(JSON.parse(legacy))
      if (!isEmpty(data)) return { data, updatedAt: Date.now(), syncedAt: null, dirty: true }
    }
  } catch {
    /* ignorieren */
  }
  return { data: emptyData(), updatedAt: 0, syncedAt: null, dirty: false }
}

export class SyncStore {
  private local: Local
  private rev = 0
  private snapshot: SyncSnapshot
  private listeners = new Set<() => void>()
  private status: SyncStatus = 'idle'
  private lastSync: number | null = null
  private error = ''
  private conflict: ConflictInfo | null = null
  private running = false
  private again = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopFns: (() => void)[] = []
  readonly userId: string

  constructor(userId: string) {
    this.userId = userId
    this.local = loadLocal(userId)
    this.snapshot = this.makeSnapshot()
  }

  // ---------- React-Anbindung (useSyncExternalStore) ----------

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getSnapshot = () => this.snapshot

  private makeSnapshot(): SyncSnapshot {
    return {
      data: this.local.data,
      dirty: this.local.dirty,
      status: this.status,
      lastSync: this.lastSync,
      error: this.error,
      conflict: this.conflict,
    }
  }

  private emit() {
    this.snapshot = this.makeSnapshot()
    this.listeners.forEach((l) => l())
  }

  private setLocal(l: Local) {
    this.local = l
    this.rev++
    try {
      localStorage.setItem(keyFor(this.userId), JSON.stringify(l))
    } catch {
      // Speicher nicht verfügbar – Daten bleiben bis zum Neuladen im Speicher und gehen an den Server
    }
    this.emit()
  }

  private setStatus(status: SyncStatus, error = '') {
    this.status = status
    this.error = error
    if (status === 'synced') this.lastSync = Date.now()
    this.emit()
  }

  // ---------- Änderungen ----------

  update = (fn: (d: AppData) => AppData) => {
    const data = fn(this.local.data)
    if (data === this.local.data) return
    this.setLocal({ ...this.local, data, updatedAt: Math.max(Date.now(), this.local.updatedAt + 1), dirty: true })
    this.schedule(1500)
  }

  // ---------- Lebenszyklus ----------

  start() {
    const onOnline = () => this.schedule(0)
    const onVisible = () => document.visibilityState === 'visible' && this.schedule(0)
    const onHide = () => document.visibilityState === 'hidden' && this.local.dirty && this.schedule(0)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    document.addEventListener('visibilitychange', onHide)
    const interval = setInterval(() => document.visibilityState === 'visible' && this.schedule(0), 120_000)
    this.stopFns.push(() => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      document.removeEventListener('visibilitychange', onHide)
      clearInterval(interval)
      clearTimeout(this.timer)
    })
    this.schedule(0)
  }

  stop() {
    this.stopFns.forEach((f) => f())
    this.stopFns = []
  }

  /** Lokalen Cache dieses Nutzers entfernen (beim Abmelden) */
  clearLocal() {
    this.stop()
    try {
      localStorage.removeItem(keyFor(this.userId))
    } catch {
      /* ignorieren */
    }
  }

  schedule(delay: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.sync(), delay)
  }

  syncNow = () => this.schedule(0)

  // ---------- Abgleich ----------

  async sync() {
    if (this.conflict) return
    if (this.running) {
      this.again = true
      return
    }
    if (!pb.authStore.record) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus('offline')
      return
    }
    this.running = true
    this.setStatus('syncing')
    try {
      await this.syncOnce()
      this.setStatus(this.conflict || this.local.dirty ? 'idle' : 'synced')
    } catch (e) {
      if (isAuthError(e)) this.setStatus('auth', 'Anmeldung abgelaufen – bitte neu anmelden.')
      else if (isNetworkError(e)) this.setStatus('offline')
      else this.setStatus('error', (e as Error).message || 'Unbekannter Fehler')
    } finally {
      this.running = false
      if (this.again) {
        this.again = false
        this.schedule(0)
      } else if (this.local.dirty && this.status === 'idle') {
        this.schedule(1500)
      }
    }
  }

  private async fetchRecord(): Promise<ServerRecord | null> {
    const res = await pb.collection(COLLECTION).getList<ServerRecord>(1, 1, {
      filter: pb.filter('user = {:u}', { u: this.userId }),
    })
    return res.items[0] ?? null
  }

  private async push(snap: Local, rev: number, recordId: string | undefined) {
    const body = { data: snap.data, client_updated: snap.updatedAt }
    const rec = recordId
      ? await pb.collection(COLLECTION).update<ServerRecord>(recordId, body)
      : await pb.collection(COLLECTION).create<ServerRecord>({ ...body, user: this.userId })
    if (this.rev === rev) {
      this.setLocal({ ...this.local, syncedAt: snap.updatedAt, dirty: false, recordId: rec.id })
    } else {
      // Während des Hochladens wurde weiter geändert: Basis merken, gleich erneut hochladen
      this.setLocal({ ...this.local, syncedAt: snap.updatedAt, recordId: rec.id })
      this.again = true
    }
  }

  private takeServer(rec: ServerRecord, rev: number) {
    if (this.rev !== rev) {
      this.again = true
      return
    }
    this.setLocal({
      data: validate(rec.data),
      updatedAt: rec.client_updated,
      syncedAt: rec.client_updated,
      dirty: false,
      recordId: rec.id,
    })
    this.dropLegacy()
  }

  private dropLegacy() {
    try {
      const legacy = localStorage.getItem(LEGACY_KEY)
      if (legacy) {
        localStorage.setItem(LEGACY_KEY + ':backup', legacy)
        localStorage.removeItem(LEGACY_KEY)
      }
    } catch {
      /* ignorieren */
    }
  }

  private async syncOnce() {
    const snap = this.local
    const rev = this.rev
    const rec = await this.fetchRecord()

    if (!rec) {
      await this.push(snap, rev, undefined)
      this.dropLegacy()
      return
    }

    let serverData: AppData
    try {
      serverData = validate(rec.data)
    } catch {
      serverData = emptyData()
    }
    const serverTs = rec.client_updated || 0

    if (snap.syncedAt === null) {
      // Erster Abgleich dieses Geräts mit dem Konto
      if (isEmpty(snap.data)) return this.takeServer({ ...rec, data: serverData }, rev)
      if (isEmpty(serverData)) {
        await this.push(snap, rev, rec.id)
        this.dropLegacy()
        return
      }
      this.conflict = { local: snap.data, localUpdated: snap.updatedAt, server: serverData, serverUpdated: serverTs }
      this.emit()
      return
    }

    if (serverTs === snap.syncedAt) {
      if (snap.dirty) await this.push(snap, rev, rec.id)
      else if (snap.recordId !== rec.id) this.setLocal({ ...this.local, recordId: rec.id })
      return
    }

    // Server wurde inzwischen von einem anderen Gerät geändert
    if (!snap.dirty || serverTs >= snap.updatedAt) this.takeServer({ ...rec, data: serverData }, rev)
    else await this.push(snap, rev, rec.id)
  }

  /** Antwort des Nutzers auf den Konflikt beim ersten Abgleich */
  resolveConflict = async (keep: 'server' | 'local') => {
    const c = this.conflict
    if (!c) return
    this.conflict = null
    if (keep === 'server') {
      this.setLocal({ data: c.server, updatedAt: c.serverUpdated, syncedAt: c.serverUpdated, dirty: false, recordId: this.local.recordId })
    } else {
      // Lokaler Stand gewinnt: als neuer Stand hochladen
      this.setLocal({ ...this.local, data: c.local, updatedAt: Math.max(Date.now(), c.serverUpdated + 1), syncedAt: c.serverUpdated, dirty: true })
    }
    this.dropLegacy()
    this.schedule(0)
  }
}
