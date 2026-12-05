import type { AppData, Session } from '../types'
import { activeSession, exerciseName, finishedSessions, startSession } from '../store'
import WorkoutView from './WorkoutView'
import { formatDate } from '../format'
import Icon from '../components/Icon'

interface Props {
  data: AppData
  update: (fn: (d: AppData) => AppData) => void
  goToPlan: () => void
}

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

export default function TrainingView({ data, update, goToPlan }: Props) {
  const running = activeSession(data)
  if (running) return <WorkoutView data={data} update={update} session={running} />

  const history = finishedSessions(data)
  const lastDoneAt = (dayId: string) => history.find((s) => s.dayId === dayId)?.startedAt

  // Vorschlag: der Tag, der am längsten nicht trainiert wurde
  const suggested = [...data.days]
    .filter((d) => d.items.length > 0)
    .sort((a, b) => (lastDoneAt(a.id) ?? 0) - (lastDoneAt(b.id) ?? 0))[0]
  const others = data.days.filter((d) => d.id !== suggested?.id)
  const start = (dayId: string) => {
    const day = data.days.find((d) => d.id === dayId)
    if (day) update((d) => startSession(d, day))
  }

  const today = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div>
      <div className="eyebrow">{today}</div>
      <h1>Training</h1>

      <Week sessions={history} />

      {data.days.length === 0 ? (
        <div className="card empty">
          <p className="muted">Du hast noch keinen Trainingsplan.</p>
          <button className="btn primary" onClick={goToPlan}>Plan erstellen</button>
        </div>
      ) : (
        <>
          {suggested && (
            <section className="card hero">
              <span className="badge">Als Nächstes</span>
              <div className="hero-name">{suggested.name}</div>
              <div className="hero-meta">
                <span><Icon name="dumbbell" size={16} /> {suggested.items.length} Übungen</span>
                <span><Icon name="clock" size={16} /> {lastDoneAt(suggested.id) ? `zuletzt ${formatDate(lastDoneAt(suggested.id)!)}` : 'noch nie trainiert'}</span>
              </div>
              <div className="ex-tags">
                {suggested.items.map((it) => (
                  <span key={it.id} className="ex-tag">{exerciseName(data, it.exerciseId)}</span>
                ))}
              </div>
              <button className="btn primary big block" onClick={() => start(suggested.id)}>
                <Icon name="play" size={18} /> Start
              </button>
            </section>
          )}

          {others.length > 0 && <h2>{suggested ? 'Andere Tage' : 'Trainingstage'}</h2>}
          {others.map((day) => {
            const last = lastDoneAt(day.id)
            return (
              <section key={day.id} className="card compact day-row">
                <div className="grow">
                  <strong>{day.name}</strong>
                  <div className="muted small">
                    {day.items.length} Übungen · {last ? `zuletzt ${formatDate(last)}` : 'noch nie trainiert'}
                  </div>
                </div>
                <button
                  className="play-btn"
                  disabled={day.items.length === 0}
                  onClick={() => start(day.id)}
                  aria-label={`${day.name} starten`}
                >
                  <Icon name="play" size={18} />
                </button>
              </section>
            )
          })}
        </>
      )}

      {history.length > 0 && (
        <>
          <h2>Letzte Trainings</h2>
          {history.slice(0, 10).map((s) => {
            const sets = s.entries.flatMap((e) => e.sets.filter((x) => x.done))
            const volume = sets.reduce((sum, x) => sum + Math.max(0, x.weight ?? 0) * (x.reps ?? 0), 0)
            const mins = s.finishedAt ? Math.round((s.finishedAt - s.startedAt) / 60000) : 0
            const d = new Date(s.startedAt)
            return (
              <div key={s.id} className="card compact hist">
                <div className="hist-date">
                  <span className="num">{d.getDate()}</span>
                  <span className="eyebrow">{d.toLocaleDateString('de-DE', { month: 'short' }).replace('.', '')}</span>
                </div>
                <div className="grow">
                  <strong>{s.dayName}</strong>
                  <div className="muted small">{formatDate(s.startedAt)} · {mins} min · {sets.length} Sätze</div>
                </div>
                <div className="hist-vals">
                  <span className="num">{Math.round(volume).toLocaleString('de-DE')}</span>
                  <div className="muted small">kg</div>
                </div>
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}

/** Diese Woche (Mo–So): an welchen Tagen trainiert wurde */
function Week({ sessions }: { sessions: Session[] }) {
  const now = new Date()
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
  const days = WEEKDAYS.map((label, i) => {
    const from = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i).getTime()
    const to = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i + 1).getTime()
    return {
      label,
      on: sessions.some((s) => s.startedAt >= from && s.startedAt < to),
      today: now.getTime() >= from && now.getTime() < to,
    }
  })
  const count = sessions.filter((s) => s.startedAt >= monday.getTime()).length
  return (
    <div className="card week">
      <div className="week-days">
        {days.map((d) => (
          <div key={d.label} className={'week-day' + (d.on ? ' on' : '') + (d.today ? ' today' : '')}>
            <span className="week-dot">{d.on && <Icon name="check" size={13} />}</span>
            {d.label}
          </div>
        ))}
      </div>
      <div className="week-count">
        <span className="num">{count}</span>
        <div className="eyebrow">{count === 1 ? 'Training' : 'Trainings'}</div>
      </div>
    </div>
  )
}
