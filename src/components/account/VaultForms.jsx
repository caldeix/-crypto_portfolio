import { useState } from 'react'
import { MIN_MASTER_PASSWORD } from '../../services/vault'
import { useTask } from './useTask'

const SecretInput = ({ id, label, ...props }) => (
  <div className="form-group">
    <label htmlFor={id}>{label}</label>
    <input id={id} type="password" autoComplete="off" required {...props}
      onChange={e => props.onChange(e.target.value)} />
  </div>
)

// Chooses a master password, shows the recovery code and only then stores it.
// `secret` is what opens the current vault: nothing when creating it, the master
// password when changing it, the recovery code when it was forgotten.
export function MasterPasswordForm({ service, secret = null, onDone, onCancel }) {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [pending, setPending] = useState(null)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const { busy, error, setError, run } = useTask()

  const prepare = (e) => {
    e.preventDefault()
    if (password.length < MIN_MASTER_PASSWORD) return setError(`La contraseña maestra debe tener al menos ${MIN_MASTER_PASSWORD} caracteres.`)
    if (password !== repeat) return setError('Las contraseñas no coinciden.')
    run(async () => {
      setPending(secret
        ? await service.prepareReseal(secret, current, password)
        : await service.prepareVault(password))
      setCurrent(''); setPassword(''); setRepeat('')
    })
  }

  const copy = async () => {
    try { await navigator.clipboard.writeText(pending.recoveryCode); setCopied(true) }
    catch { setError('No se ha podido copiar. Selecciona el código y cópialo a mano.') }
  }

  if (pending) {
    return (
      <div className="account-form">
        <p className="account-text">
          <strong>Guarda este código de recuperación.</strong> Es lo único que abre tus datos si olvidas la
          contraseña maestra, y no se volverá a mostrar.
          {secret && ' El código anterior dejará de servir.'}
        </p>
        <div className="recovery-code">{pending.recoveryCode}</div>
        <button type="button" className="btn btn-ghost" onClick={copy}>{copied ? '✓ Copiado' : 'Copiar código'}</button>
        <label className="account-check">
          <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} />
          <span className="account-text">
            Lo he guardado. Entiendo que si pierdo la contraseña maestra y este código, nadie podrá recuperar mis datos.
          </span>
        </label>
        {error && <div className="account-error" role="alert">{error}</div>}
        <button type="button" className="btn btn-primary" disabled={busy || !saved}
          onClick={() => run(async () => { await pending.store(); onDone?.() })}>
          {busy ? 'Guardando…' : 'Terminar'}
        </button>
        <p className="account-text">Hasta que pulses Terminar no se guarda ningún cambio.</p>
      </div>
    )
  }

  return (
    <form className="account-form" onSubmit={prepare}>
      {!secret && (
        <p className="account-text">
          Tus datos se cifran en este dispositivo antes de subir, con una <strong>contraseña maestra</strong> que
          solo conoces tú. No se guarda ni se envía a ningún sitio. Elige una distinta de la de tu cuenta.
        </p>
      )}
      {secret === 'master' && <SecretInput id="vault-current" label="Contraseña maestra actual" value={current} onChange={setCurrent} />}
      {secret === 'recovery' && (
        <SecretInput id="vault-current" label="Código de recuperación" type="text" autoCapitalize="characters"
          spellCheck={false} value={current} onChange={setCurrent} />
      )}
      <SecretInput id="vault-new" label={`Nueva contraseña maestra (mínimo ${MIN_MASTER_PASSWORD} caracteres)`}
        autoComplete="new-password" value={password} onChange={setPassword} />
      <SecretInput id="vault-repeat" label="Repítela" autoComplete="new-password" value={repeat} onChange={setRepeat} />
      {error && <div className="account-error" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Cifrando…' : 'Continuar'}</button>
      {onCancel && <button type="button" className="account-link" onClick={onCancel}>Cancelar</button>}
    </form>
  )
}

export function UnlockForm({ service }) {
  const [recovering, setRecovering] = useState(false)
  const [password, setPassword] = useState('')
  const { busy, error, run } = useTask()

  if (recovering) return <MasterPasswordForm service={service} secret="recovery" onCancel={() => setRecovering(false)} />

  return (
    <form className="account-form" onSubmit={e => { e.preventDefault(); run(() => service.unlock(password)) }}>
      <p className="account-text">
        Escribe tu contraseña maestra para abrir tus datos. Solo se pide una vez en cada dispositivo, hasta que cierres sesión.
      </p>
      <SecretInput id="vault-master" label="Contraseña maestra" value={password} onChange={setPassword} />
      {error && <div className="account-error" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Abriendo…' : 'Desbloquear'}</button>
      <button type="button" className="account-link" onClick={() => setRecovering(true)}>
        La he olvidado: usar el código de recuperación
      </button>
    </form>
  )
}
