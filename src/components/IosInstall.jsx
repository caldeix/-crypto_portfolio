import { useState } from 'react'
import { useApp } from '../context/AppContext'
import { load, save } from '../utils/storage'
import { isAppleMobile, isInstalled } from '../utils/device'

// Android and desktop browsers offer to install the app by themselves. Safari
// never does, so on iPhone and iPad the steps have to be spelled out.
export const canInstallOnIos = () => isAppleMobile() && !isInstalled()

export function IosInstallSteps() {
  const { transactions } = useApp()
  return (
    <div style={{ fontSize: '.82rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
      <ol style={{ paddingLeft: '18px' }}>
        <li>Abre esta página en Safari.</li>
        <li>Pulsa Compartir (el cuadrado con la flecha hacia arriba).</li>
        <li>Elige «Añadir a pantalla de inicio».</li>
      </ol>
      {transactions.length > 0 && (
        <p style={{ marginTop: '8px', color: 'var(--warning)' }}>
          La app instalada empieza vacía: el iPhone no le pasa los datos de Safari. Antes de
          instalarla, exporta tu portafolio desde Ajustes e impórtalo después en la app.
        </p>
      )}
    </div>
  )
}

// Shown once at the top of the app; the steps stay available in Ajustes.
export function IosInstallNotice() {
  const [show, setShow] = useState(() => canInstallOnIos() && !load('iosInstallDismissed', false))
  if (!show) return null
  return (
    <div className="install-notice">
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: '.85rem', fontWeight: 600, marginBottom: '4px' }}>📲 Instala la app en tu iPhone o iPad</div>
        <IosInstallSteps />
      </div>
      <button
        className="btn-icon"
        aria-label="Cerrar el aviso"
        onClick={() => { save('iosInstallDismissed', true); setShow(false) }}
      >✕</button>
    </div>
  )
}
