import { useEffect, useRef, useState, type RefObject } from 'react'
import type { AppData, Session, SessionEntry, SetEntry } from '../types'
import { ensureExercise, exerciseName, lastSets, updateSession } from '../store'
import { formatKg, formatSet, formatTimer } from '../format'
import NumInput from '../components/NumInput'
import ExercisePicker from '../components/ExercisePicker'
import Icon from '../components/Icon'

interface Props {
  data: AppData
  update: (fn: (d: AppData) => AppData) => void
  session: Session
}

interface Rest {
  endAt: number
  total: number
}

/** Schrittweite der −/+-Knöpfe */
const KG_STEP = 2.5

const isComplete = (e: SessionEntry) => e.sets.length > 0 && e.sets.every((x) => x.done)
const firstUndone = (e: SessionEntry | undefined) => {
  const i = e ? e.sets.findIndex((x) => !x.done) : -1
  return i < 0 ? null : i
}

export default function WorkoutView({ data, update, session }: Props) {
  const [rest, setRest] = useState<Rest | null>(null)
  const [picking, setPicking] = useState(false)
  // Aufgeklappte Übung und darin der Satz, der gerade bearbeitet wird
  const [open, setOpen] = useState<number | null>(() => {
    const i = session.entries.findIndex((e) => !isComplete(e))
    return i < 0 ? null : i
  })
  const [sel, setSel] = useState<number | null>(() => {
    const i = session.entries.findIndex((e) => !isComplete(e))
    return i < 0 ? null : firstUndone(session.entries[i])
  })
  const sectionRefs = useRef<(HTMLElement | null)[]>([])
  const scrollPending = useRef(false)
  const audioRef = useRef<AudioContext | null>(null)
  const elapsed = useNow(1000) - session.startedAt

  const openIdx = open !== null && open < session.entries.length ? open : null
  const selIdx = openIdx !== null && sel !== null && sel < session.entries[openIdx].sets.length ? sel : null

  // Nach dem Weiterspringen zur nächsten Übung diese in den Blick holen
  useEffect(() => {
    if (!scrollPending.current || openIdx === null) return
    scrollPending.current = false
    const el = sectionRefs.current[openIdx]
    setTimeout(() => el?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }, [openIdx])

  const patch = (fn: (s: Session) => Session) => update((d) => updateSession(d, session.id, fn))

  const patchEntry = (ei: number, fn: (e: SessionEntry) => SessionEntry) =>
    patch((s) => ({ ...s, entries: s.entries.map((e, i) => (i === ei ? fn(e) : e)) }))

  const patchSet = (ei: number, si: number, p: Partial<SetEntry>) =>
    patchEntry(ei, (e) => ({ ...e, sets: e.sets.map((x, i) => (i === si ? { ...x, ...p } : x)) }))

  const toggleExercise = (ei: number) => {
    if (openIdx === ei) {
      setOpen(null)
      return
    }
    setOpen(ei)
    setSel(firstUndone(session.entries[ei]))
    scrollPending.current = true
  }

  const startRest = (sec: number) => {
    if (sec <= 0) return
    // AudioContext muss in einer Nutzeraktion erzeugt werden
    if (!audioRef.current) {
      try {
        audioRef.current = new AudioContext()
      } catch {
        /* kein Audio */
      }
    }
    setRest({ endAt: Date.now() + sec * 1000, total: sec })
  }

  const completeSet = (ei: number, si: number) => {
    const entry = session.entries[ei]
    const set = entry.sets[si]
    patchSet(ei, si, { done: true, reps: set.reps ?? parseFirstNumber(entry.targetReps) })
    startRest(entry.restSec)

    // Nächster offener Satz dieser Übung …
    const done = entry.sets.map((x, i) => i === si || x.done)
    let next = done.findIndex((d, i) => !d && i > si)
    if (next < 0) next = done.indexOf(false)
    if (next >= 0) {
      setSel(next)
      return
    }
    // … sonst die nächste unfertige Übung aufklappen
    const n = session.entries.length
    const order = [...Array(n).keys()].map((k) => (ei + 1 + k) % n).filter((i) => i !== ei)
    const nextEi = order.find((i) => !isComplete(session.entries[i]) && session.entries[i].sets.length > 0)
    if (nextEi === undefined) {
      setOpen(null)
      setSel(null)
    } else {
      setOpen(nextEi)
      setSel(firstUndone(session.entries[nextEi]))
      scrollPending.current = true
    }
  }

  const keepSet = (ei: number) => setSel(firstUndone(session.entries[ei]))

  const addSet = (ei: number) => {
    const e = session.entries[ei]
    const last = e.sets[e.sets.length - 1]
    patchEntry(ei, (x) => ({ ...x, sets: [...x.sets, { weight: last?.weight ?? null, reps: last?.reps ?? null, done: false }] }))
    setSel(e.sets.length)
  }

  const removeSet = (ei: number) => patchEntry(ei, (e) => ({ ...e, sets: e.sets.slice(0, -1) }))

  const addExercise = (name: string, region: string | undefined) => {
    const known = session.entries.some((e) => exerciseName(data, e.exerciseId).toLowerCase() === name.trim().toLowerCase())
    update((d) => {
      const [d2, ex] = ensureExercise(d, name, region)
      const current = d2.sessions.find((s) => s.id === session.id)
      if (current?.entries.some((e) => e.exerciseId === ex.id)) return d2 // schon im Training
      const last = lastSets(d2, ex.id)
      const sets: SetEntry[] = (last?.sets ?? [null, null, null]).map((p) => ({
        weight: p?.weight ?? null,
        reps: p?.reps ?? null,
        done: false,
      }))
      return updateSession(d2, session.id, (s) => ({
        ...s,
        entries: [...s.entries, { exerciseId: ex.id, restSec: 90, targetReps: '', sets }],
      }))
    })
    if (!known) {
      setOpen(session.entries.length)
      setSel(0)
    }
  }

  const finish = () => {
    const done = session.entries.some((e) => e.sets.some((x) => x.done))
    if (!done) {
      if (confirm('Noch kein Satz abgehakt. Training verwerfen?')) discard(true)
      return
    }
    if (!confirm('Training beenden und speichern?')) return
    patch((s) => ({ ...s, finishedAt: Date.now() }))
    setRest(null)
  }

  const discard = (skipConfirm = false) => {
    if (!skipConfirm && !confirm('Training abbrechen? Die Eingaben gehen verloren.')) return
    update((d) => ({ ...d, sessions: d.sessions.filter((s) => s.id !== session.id) }))
    setRest(null)
  }

  const totalSets = session.entries.reduce((n, e) => n + e.sets.length, 0)
  const doneSets = session.entries.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0)
  const volume = session.entries.reduce(
    (sum, e) => sum + e.sets.reduce((v, x) => v + (x.done ? Math.max(0, x.weight ?? 0) * (x.reps ?? 0) : 0), 0),
    0,
  )
  const allDone = totalSets > 0 && doneSets === totalSets

  return (
    <div className={rest ? 'with-timer' : ''}>
      <div className="wk-head">
        <div className="grow">
          <div className="eyebrow">
            Training läuft · <span className="wk-time num">{formatTimer(elapsed / 1000)}</span>
          </div>
          <h1>{session.dayName}</h1>
        </div>
        <button className="btn primary" onClick={finish}>Fertig</button>
      </div>

      <div className="wk-progress">
        <div className="wk-progress-bar"><div style={{ width: `${totalSets ? (doneSets / totalSets) * 100 : 0}%` }} /></div>
        <div className="wk-progress-label">
          <span><span className="num">{doneSets}/{totalSets}</span> Sätze</span>
          <span><span className="num">{Math.round(volume).toLocaleString('de-DE')}</span> kg bewegt</span>
        </div>
      </div>

      {allDone && (
        <div className="card all-done">
          <div className="eyebrow accent">Alle Sätze erledigt</div>
          <div className="hero-name">Stark!</div>
          <p className="muted small" style={{ margin: '0 0 14px' }}>
            {formatTimer(elapsed / 1000)} min · {Math.round(volume).toLocaleString('de-DE')} kg
          </p>
          <button className="btn primary big block" onClick={finish}>Training beenden</button>
        </div>
      )}

      {session.entries.map((entry, ei) => {
        const last = lastSets(data, entry.exerciseId, session.id)
        const isOpen = openIdx === ei
        const complete = isComplete(entry)
        const done = entry.sets.filter((x) => x.done).length
        const plan = entry.targetReps ? `${entry.sets.length} × ${entry.targetReps}` : `${entry.sets.length} Sätze`
        return (
          <section
            key={ei}
            ref={(el) => {
              sectionRefs.current[ei] = el
            }}
            className={'ex' + (isOpen ? ' open' : '') + (complete ? ' complete' : '')}
            style={{ scrollMarginTop: 12 }}
          >
            <button className="ex-head" onClick={() => toggleExercise(ei)} aria-expanded={isOpen}>
              <Ring done={done} total={entry.sets.length} label={ei + 1} />
              <span className="ex-title">
                <span className="ex-name">{exerciseName(data, entry.exerciseId)}</span>
                <span className="ex-meta">
                  {plan} · {last ? `zuletzt ${formatSet(last.sets[0])}` : 'erstes Mal'}
                </span>
              </span>
              <span className="ex-count">{done}/{entry.sets.length}</span>
            </button>

            {isOpen && (
              <div className="ex-body">
                {entry.sets.map((set, si) =>
                  si === selIdx ? (
                    <SetEditor
                      key={si}
                      index={si}
                      set={set}
                      prev={last?.sets[si] ?? last?.sets[last.sets.length - 1]}
                      targetReps={entry.targetReps}
                      onChange={(p) => patchSet(ei, si, p)}
                      onComplete={() => completeSet(ei, si)}
                      onKeep={() => keepSet(ei)}
                      onUndo={() => patchSet(ei, si, { done: false })}
                    />
                  ) : (
                    <button key={si} className={'set-line' + (set.done ? ' done' : '')} onClick={() => setSel(si)}>
                      <span className="set-idx">{si + 1}</span>
                      <span className="set-val">{setText(set)}</span>
                      {set.done ? <span className="set-state"><Icon name="check" size={20} /></span> : <Icon name="chevronRight" size={16} className="muted" />}
                    </button>
                  ),
                )}
                <div className="ex-foot">
                  <button className="btn ghost small" onClick={() => addSet(ei)}><Icon name="plus" size={16} /> Satz</button>
                  <button className="btn ghost small" disabled={entry.sets.length === 0} onClick={() => removeSet(ei)}><Icon name="minus" size={16} /> Satz</button>
                  <span className="grow" />
                  {entry.restSec > 0 && <span className="muted small" style={{ alignSelf: 'center' }}>{formatTimer(entry.restSec)} Pause</span>}
                </div>
              </div>
            )}
          </section>
        )
      })}

      <button className="add-ex" onClick={() => setPicking(true)}><Icon name="plus" size={18} /> Übung hinzufügen</button>
      {picking && (
        <ExercisePicker
          data={data}
          addedNames={session.entries.map((e) => exerciseName(data, e.exerciseId))}
          onPick={addExercise}
          onClose={() => setPicking(false)}
        />
      )}

      <button className="link discard" onClick={() => discard()}>Training abbrechen</button>

      {rest && <RestTimer rest={rest} setRest={setRest} audioRef={audioRef} />}
    </div>
  )
}

const setText = (s: SetEntry) => {
  if (s.weight === null && s.reps === null) return '–'
  if (s.weight === null) return `${s.reps} Wdh.`
  return `${formatKg(s.weight)} kg × ${s.reps ?? '–'}`
}

function SetEditor({
  index,
  set,
  prev,
  targetReps,
  onChange,
  onComplete,
  onKeep,
  onUndo,
}: {
  index: number
  set: SetEntry
  prev: SetEntry | undefined
  targetReps: string
  onChange: (p: Partial<SetEntry>) => void
  onComplete: () => void
  onKeep: () => void
  onUndo: () => void
}) {
  const target = parseFirstNumber(targetReps)
  return (
    <div className="set-editor">
      <div className="se-head">
        <span className="eyebrow accent">Satz {index + 1}</span>
        <span className="se-last">
          {prev ? <>Letztes Mal <b>{setText(prev)}</b></> : targetReps ? <>Ziel <b>{targetReps} Wdh.</b></> : 'Erstes Mal'}
        </span>
      </div>
      <div className="se-fields">
        <Stepper label="kg" decimal step={KG_STEP} value={set.weight} placeholder="–" onChange={(v) => onChange({ weight: v })} />
        <Stepper label="Wdh." step={1} min={0} value={set.reps} placeholder={target?.toString() ?? '–'} onChange={(v) => onChange({ reps: v })} />
      </div>
      {set.done ? (
        <div className="se-actions">
          <button className="btn outline" onClick={onUndo}>Haken weg</button>
          <button className="btn primary big" onClick={onKeep}><Icon name="check" size={22} /> Übernehmen</button>
        </div>
      ) : (
        <button className="btn primary big block" onClick={onComplete}><Icon name="check" size={22} /> Satz erledigt</button>
      )}
    </div>
  )
}

function Stepper({
  label,
  value,
  step,
  min,
  decimal = false,
  placeholder,
  onChange,
}: {
  label: string
  value: number | null
  step: number
  min?: number
  decimal?: boolean
  placeholder?: string
  onChange: (v: number | null) => void
}) {
  const bump = (d: number) => {
    let v = Math.round(((value ?? 0) + d) * 100) / 100
    if (min !== undefined) v = Math.max(min, v)
    onChange(v)
  }
  return (
    <div className="stepper">
      <div className="stepper-row">
        <button className="step-btn" onClick={() => bump(-step)} aria-label={`${label} weniger`}><Icon name="minus" size={18} /></button>
        <NumInput
          className={value !== null && formatKg(value).length >= 5 ? 'long' : undefined}
          decimal={decimal}
          value={value}
          placeholder={placeholder}
          onChange={onChange}
        />
        <button className="step-btn" onClick={() => bump(step)} aria-label={`${label} mehr`}><Icon name="plus" size={18} /></button>
      </div>
      <span className="stepper-label">{label}</span>
    </div>
  )
}

function Ring({ done, total, label }: { done: number; total: number; label: number }) {
  const r = 15
  const c = 2 * Math.PI * r
  if (total > 0 && done === total) {
    return (
      <svg className="ring" width={34} height={34} viewBox="0 0 34 34" aria-hidden="true">
        <circle cx={17} cy={17} r={17} fill="var(--accent)" />
        <path d="M10.5 17.5l4.5 4.5 8.5-9" fill="none" stroke="var(--accent-ink)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  return (
    <svg className="ring" width={34} height={34} viewBox="0 0 34 34" aria-hidden="true">
      <circle className="ring-bg" cx={17} cy={17} r={r} fill="none" strokeWidth={3} />
      <circle
        className="ring-fg"
        cx={17}
        cy={17}
        r={r}
        fill="none"
        strokeWidth={3}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - (total ? done / total : 0))}
        transform="rotate(-90 17 17)"
        opacity={done ? 1 : 0}
      />
      <text x={17} y={17} dy="0.36em" textAnchor="middle" fill="var(--text-2)" style={{ font: '700 14px var(--display)' }}>
        {label}
      </text>
    </svg>
  )
}

function RestTimer({ rest, setRest, audioRef }: { rest: Rest; setRest: (r: Rest | null) => void; audioRef: RefObject<AudioContext | null> }) {
  const now = useNow(250)
  const left = (rest.endAt - now) / 1000
  const firedRef = useRef(false)

  useEffect(() => {
    firedRef.current = false
  }, [rest.endAt])

  useEffect(() => {
    if (left <= 0 && !firedRef.current) {
      firedRef.current = true
      navigator.vibrate?.([300, 150, 300])
      beep(audioRef.current)
    }
  }, [left])

  const over = left <= 0
  return (
    <div className={'rest-timer' + (over ? ' over' : '')}>
      <div className="rest-bar" style={{ width: `${Math.max(0, Math.min(1, left / rest.total)) * 100}%` }} />
      <div className="rest-content">
        <span className="rest-label">
          <span className="eyebrow">{over ? 'Pause vorbei – weiter!' : 'Pause'}</span>
          <span className="rest-time">{over ? `+${formatTimer(-left)}` : formatTimer(left)}</span>
        </span>
        <button className="btn small" onClick={() => setRest({ endAt: rest.endAt - 15000, total: rest.total })}>−15</button>
        <button className="btn small" onClick={() => setRest({ endAt: rest.endAt + 15000, total: rest.total + 15 })}>+15</button>
        <button className="btn small" onClick={() => setRest(null)} aria-label="Pause beenden"><Icon name="close" size={18} /></button>
      </div>
    </div>
  )
}

function useNow(interval: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(t)
  }, [interval])
  return now
}

function beep(ctx: AudioContext | null) {
  if (!ctx) return
  try {
    ctx.resume()
    ;[0, 0.25, 0.5].forEach((offset) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.frequency.value = 880
      gain.gain.setValueAtTime(0.25, ctx.currentTime + offset)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.18)
      osc.connect(gain).connect(ctx.destination)
      osc.start(ctx.currentTime + offset)
      osc.stop(ctx.currentTime + offset + 0.2)
    })
  } catch {
    /* ignorieren */
  }
}

function parseFirstNumber(s: string): number | null {
  const m = s.match(/\d+/)
  return m ? parseInt(m[0]) : null
}
