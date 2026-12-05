import { useState, type FormEvent } from 'react'
import { ClientResponseError } from 'pocketbase'
import { login } from '../pb'
import Icon from '../components/Icon'

export default function LoginView({ onLogin, notice }: { onLogin: () => void; notice?: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(email, password)
      onLogin()
    } catch (err) {
      if (err instanceof ClientResponseError && err.status === 400) setError('E-Mail oder Passwort ist falsch.')
      else if (err instanceof ClientResponseError && err.status === 429) setError('Zu viele Versuche. Bitte kurz warten.')
      else if (!navigator.onLine || (err instanceof ClientResponseError && err.status === 0))
        setError('Keine Verbindung. Für die Anmeldung wird Internet benötigt – danach funktioniert die App auch offline.')
      else setError('Anmeldung fehlgeschlagen: ' + (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <main className="content login">
        <div className="brand">
          <span className="brand-mark"><Icon name="dumbbell" size={32} /></span>
          <span className="brand-name">Fitness<br /><span>Progress</span></span>
        </div>
        {notice && <p className="card small">{notice}</p>}
        <form className="card stack" onSubmit={submit}>
          <label className="field">
            E-Mail
            <input
              type="email"
              autoComplete="username"
              autoCapitalize="off"
              autoCorrect="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="field">
            Passwort
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {error && <p className="error small">{error}</p>}
          <button className="btn primary big" type="submit" disabled={busy}>
            {busy ? 'Anmelden …' : 'Anmelden'}
          </button>
        </form>
        <p className="muted small">Zugänge werden vom Administrator vergeben.</p>
      </main>
    </div>
  )
}
