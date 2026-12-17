import { useState } from 'react'
import { recaptchaSiteKey } from '../../services/cloudConfig'
import { useTask } from './useTask'

const MIN_PASSWORD = 8

const COPY = {
  signIn: { submit: 'Entrar' },
  signUp: { submit: 'Crear cuenta' },
  reset:  { submit: 'Enviar enlace' },
}

export default function AuthForms({ service }) {
  const [mode, setMode] = useState('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [notice, setNotice] = useState('')
  const { busy, error, setError, run } = useTask()

  const go = (next, message = '') => {
    setMode(next); setNotice(message); setError(''); setPassword(''); setRepeat('')
  }

  const submit = (e) => {
    e.preventDefault()
    setNotice('')
    const address = email.trim()
    if (mode === 'signIn') return run(() => service.signIn(address, password))
    if (mode === 'reset') {
      return run(async () => {
        await service.resetPassword(address)
        go('signIn', 'Si hay una cuenta con ese email, te llegará un enlace para cambiar la contraseña. Mira también en spam.')
      })
    }
    if (password.length < MIN_PASSWORD) return setError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`)
    if (password !== repeat) return setError('Las contraseñas no coinciden.')
    run(async () => {
      await service.signUp(address, password)
      go('signIn', 'Te hemos enviado un enlace para verificar el email. Ábrelo y después entra aquí. Si no llega, mira en spam; si ya tenías cuenta, entra o recupera la contraseña.')
    })
  }

  return (
    <form className="account-form" onSubmit={submit}>
      {mode === 'signIn' && (
        <p className="account-text">
          La cuenta es opcional: sin ella, la app funciona igual y tus datos se quedan en este dispositivo.
        </p>
      )}
      {mode === 'reset' && <p className="account-text">Te enviaremos un enlace para elegir otra contraseña.</p>}
      {notice && <div className="account-notice" role="status">{notice}</div>}

      <div className="form-group">
        <label htmlFor="account-email">Email</label>
        <input id="account-email" type="email" autoComplete="username" required
          value={email} onChange={e => setEmail(e.target.value)} />
      </div>
      {mode !== 'reset' && (
        <div className="form-group">
          <label htmlFor="account-password">Contraseña</label>
          <input id="account-password" type="password" required
            autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
            value={password} onChange={e => setPassword(e.target.value)} />
        </div>
      )}
      {mode === 'signUp' && (
        <div className="form-group">
          <label htmlFor="account-repeat">Repite la contraseña</label>
          <input id="account-repeat" type="password" autoComplete="new-password" required
            value={repeat} onChange={e => setRepeat(e.target.value)} />
        </div>
      )}

      {error && <div className="account-error" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Un momento…' : COPY[mode].submit}</button>

      {mode !== 'reset' && (
        <button type="button" className="btn btn-ghost" disabled={busy}
          onClick={() => { setNotice(''); run(service.signInWithGoogle) }}>
          Continuar con Google
        </button>
      )}

      {mode === 'signIn' ? (
        <>
          <button type="button" className="account-link" onClick={() => go('signUp')}>Crear una cuenta</button>
          <button type="button" className="account-link" onClick={() => go('reset')}>He olvidado la contraseña</button>
        </>
      ) : (
        <button type="button" className="account-link" onClick={() => go('signIn')}>Ya tengo cuenta</button>
      )}

      {/* Google requires this notice wherever the reCAPTCHA badge is not visible. */}
      {recaptchaSiteKey && (
        <p className="account-text" style={{ fontSize: '.7rem', textAlign: 'center' }}>
          Protegido por reCAPTCHA. Se aplican la{' '}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">política de privacidad</a> y las{' '}
          <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer">condiciones</a> de Google.
        </p>
      )}
    </form>
  )
}
