import { useEffect, useState } from 'react'
import { useAccount } from '../../context/AccountContext'
import { useApp } from '../../context/AppContext'
import { useTask } from './useTask'
import { CloudStatus } from './CloudStatus'
import AuthForms from './AuthForms'
import { MasterPasswordForm, UnlockForm } from './VaultForms'

const TITLES = { needsVault: 'Contraseña maestra', locked: 'Desbloquear', unverified: 'Verifica tu email' }

function VerifyEmail({ service, email }) {
  const [notice, setNotice] = useState('')
  const { busy, error, run } = useTask()
  return (
    <div className="account-form">
      <p className="account-text">
        Abre el enlace que enviamos a <strong>{email}</strong> y vuelve aquí. Si no lo encuentras, mira en spam.
      </p>
      {notice && <div className="account-notice" role="status">{notice}</div>}
      {error && <div className="account-error" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
        await service.refresh()
        setNotice('Si acabas de verificarlo y esto no cambia, espera unos segundos y vuelve a pulsar.')
      })}>
        Ya lo he verificado
      </button>
      <button className="account-link" disabled={busy} onClick={() => run(async () => {
        await service.resendVerification()
        setNotice('Enlace enviado de nuevo.')
      })}>
        Enviar otro enlace
      </button>
    </div>
  )
}

function DeleteAccount({ service, usesPassword, onCancel }) {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useTask()
  return (
    <form className="account-form" onSubmit={e => {
      e.preventDefault()
      run(() => service.deleteAccount(usesPassword ? password : undefined))
    }}>
      <p className="account-text">
        Se borrarán tu cuenta y todo lo que tiene guardado en la nube. <strong>No se puede deshacer.</strong> Lo
        que ya está guardado en tus dispositivos no se toca.
      </p>
      {usesPassword ? (
        <div className="form-group">
          <label htmlFor="delete-password">Contraseña de tu cuenta, para confirmar</label>
          <input id="delete-password" type="password" autoComplete="current-password" required
            value={password} onChange={e => setPassword(e.target.value)} />
        </div>
      ) : <p className="account-text">Para confirmar, Google te pedirá que elijas tu cuenta.</p>}
      {error && <div className="account-error" role="alert">{error}</div>}
      <button className="btn btn-danger" disabled={busy}>{busy ? 'Borrando…' : 'Eliminar mi cuenta'}</button>
      <button type="button" className="account-link" onClick={onCancel}>Cancelar</button>
    </form>
  )
}

// Only asked when this device is linked to the account: otherwise its portfolio
// has nothing to do with it and stays.
function SignOut({ service, pending, onCancel }) {
  const { busy, error, run } = useTask()
  return (
    <div className="account-form">
      <p className="account-text">
        ¿Qué hacemos con el portafolio de este dispositivo? En tu cuenta seguirá guardado.
      </p>
      {pending > 0 && (
        <div className="account-error" role="alert">
          Hay cambios sin subir ({pending}). Hasta que se suban no se puede borrar, porque se perderían.
        </div>
      )}
      {error && <div className="account-error" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={busy || pending > 0} onClick={() => run(() => service.leave({ removePortfolio: true }))}>
        Salir y borrarlo de aquí
      </button>
      <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => service.leave())}>
        Salir y dejar una copia
      </button>
      <button type="button" className="account-link" onClick={onCancel}>Cancelar</button>
    </div>
  )
}

export default function AccountModal({ onClose }) {
  const { account, service, start } = useAccount()
  const { cloud } = useApp()
  const [view, setView] = useState('main') // main | changeMaster | signOut | delete
  const [notice, setNotice] = useState('')
  const leaving = useTask()
  const { status, email, usesPassword } = account

  useEffect(() => { if (status === 'idle') start() }, [status, start])

  const body = () => {
    if (status === 'failed') return (
      <div className="account-form">
        <div className="account-error" role="alert">No se ha podido conectar. Comprueba tu conexión.</div>
        <button className="btn btn-primary" onClick={start}>Reintentar</button>
      </div>
    )
    if (!service || status === 'idle' || status === 'loading') return <p className="account-text">Conectando…</p>
    if (status === 'signedOut') return <AuthForms service={service} />
    if (view === 'delete') return <DeleteAccount service={service} usesPassword={usesPassword} onCancel={() => setView('main')} />
    if (view === 'signOut') return <SignOut service={service} pending={cloud.pending} onCancel={() => setView('main')} />
    if (status === 'unverified') return <VerifyEmail service={service} email={email} />
    if (status === 'needsVault') return <MasterPasswordForm service={service} />
    if (status === 'locked') return <UnlockForm service={service} />
    if (status === 'unavailable') return (
      <div className="account-form">
        <div className="account-error" role="alert">No se ha podido abrir tu cuenta. Comprueba tu conexión.</div>
        <button className="btn btn-primary" onClick={() => leaving.run(service.refresh)}>Reintentar</button>
      </div>
    )
    if (view === 'changeMaster') return (
      <MasterPasswordForm service={service} secret="master" onCancel={() => setView('main')}
        onDone={() => { setView('main'); setNotice('Contraseña maestra cambiada.') }} />
    )
    return (
      <div className="account-form">
        <p className="account-text">Has entrado como <strong>{email}</strong>.</p>
        {notice && <div className="account-notice" role="status">{notice}</div>}
        <CloudStatus />
        <button className="btn btn-ghost" onClick={() => { setNotice(''); setView('changeMaster') }}>Cambiar la contraseña maestra</button>
      </div>
    )
  }

  const canDelete = ['needsVault', 'locked', 'ready'].includes(status)

  return (
    <div className="modal-overlay">
      <div className="modal">
        <div className="modal-header">
          <span className="modal-title">👤 {{ delete: 'Eliminar cuenta', signOut: 'Cerrar sesión' }[view] || TITLES[status] || 'Cuenta'}</span>
          <button className="btn-icon" aria-label="Cerrar" onClick={onClose}>✕</button>
        </div>

        {body()}

        {email && view === 'main' && (
          <>
            <hr className="divider" />
            <div className="account-form" style={{ gap: '4px' }}>
              {leaving.error && <div className="account-error" role="alert">{leaving.error}</div>}
              <button className="btn btn-ghost" disabled={leaving.busy} onClick={() => (cloud.phase === 'on' ? setView('signOut') : leaving.run(() => service.leave()))}>Cerrar sesión</button>
              {canDelete && <button className="account-link" style={{ color: 'var(--danger)' }} onClick={() => setView('delete')}>Eliminar cuenta</button>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
