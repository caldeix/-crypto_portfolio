import { useState } from 'react'
import { useApp } from '../../context/AppContext'
import ImportExportModal from './ImportExportModal'
import AccountModal from '../account/AccountModal'
import { cloudWarning } from '../account/CloudStatus'
import { useAccount } from '../../context/AccountContext'
import { IosInstallSteps, canInstallOnIos } from '../IosInstall'

export const ACCOUNT_SUMMARY = {
  unverified: 'Falta verificar el email',
  needsVault: 'Falta crear la contraseña maestra',
  locked: 'Falta la contraseña maestra en este dispositivo',
  unavailable: 'Sin conexión con tu cuenta',
}

export default function ConfigModal({ onClose }) {
  const { cgApiKey, setCgApiKey, cloud } = useApp()
  const { account } = useAccount()
  const accountWarning = ACCOUNT_SUMMARY[account.status] || cloudWarning(cloud)

  const [keyInput, setKeyInput] = useState(cgApiKey)
  const [showKey, setShowKey] = useState(false)
  const [showAccount, setShowAccount] = useState(false)
  const [showImportExport, setShowImportExport] = useState(false)

  const handleSave = () => { setCgApiKey(keyInput.trim()); onClose() }

  if (showImportExport) return <ImportExportModal onClose={() => setShowImportExport(false)} />

  if (showAccount) return <AccountModal onClose={() => setShowAccount(false)} />

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-header">
          <span className="modal-title">⚙️ Ajustes</span>
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>

        {account.status !== 'off' && (
          <div className="settings-section">
            <div className="settings-section-title">Cuenta</div>
            {account.email && (
              <div style={{ fontSize: '.85rem', overflowWrap: 'anywhere' }}>
                {account.email}
                {accountWarning && (
                  <div style={{ fontSize: '.78rem', color: 'var(--warning)' }}>{accountWarning}</div>
                )}
              </div>
            )}
            <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setShowAccount(true)}>
              👤 {account.email ? 'Gestionar cuenta' : 'Entrar o crear cuenta'}
            </button>
          </div>
        )}

        <div className="settings-section">
          <div className="settings-section-title">CoinGecko API (opcional)</div>
          <div className="form-group">
            <label>Demo API Key — para mayor límite de peticiones</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="CG-xxxx (opcional, gratis en coingecko.com)"
                value={keyInput}
                onChange={e => setKeyInput(e.target.value)}
                autoComplete="off"
              />
              <button className="btn btn-ghost btn-sm" style={{ flexShrink: 0 }} onClick={() => setShowKey(s => !s)}>
                {showKey ? '🙈' : '👁️'}
              </button>
            </div>
            <span style={{ fontSize: '.72rem', color: 'var(--text-muted)' }}>
              Sin key funciona igual (30 req/min gratis). Se guarda solo en este dispositivo.
            </span>
          </div>
        </div>

        <hr className="divider" />

        <div className="settings-section">
          <div className="settings-section-title">Datos</div>
          <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center' }} onClick={() => setShowImportExport(true)}>
            📦 Importar / Exportar portafolio
          </button>
        </div>

        {canInstallOnIos() && (
          <div className="settings-section">
            <div className="settings-section-title">Instalar en iPhone o iPad</div>
            <IosInstallSteps />
          </div>
        )}

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleSave}>Guardar</button>
        </div>
      </div>
    </div>
  )
}
