import { useState } from 'react'
import { useApp } from '../../context/AppContext'

const count = (n) => `${n} ${n === 1 ? 'cambio' : 'cambios'}`

// Null when everything is fine. Also used by the settings screen and the menu.
export const cloudWarning = (cloud) => {
  if (cloud.phase === 'choice') return 'Tus datos aún no se guardan en tu cuenta'
  if (cloud.phase === 'failed') return 'La sincronización está parada'
  if (cloud.rejected) return 'Hay cambios que no se han podido subir'
  return null
}

function FirstUpload({ cloud, total }) {
  const { exportData } = useApp()
  const [replacing, setReplacing] = useState(false)

  const exportCopy = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportData(), null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `portfolio_config_${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (cloud.cloudIsEmpty) return (
    <>
      <p className="account-text">
        En este dispositivo hay un portafolio con <strong>{total}</strong>. Si lo subes, lo tendrás en todos tus
        dispositivos. Se sube cifrado y aquí no se borra nada.
      </p>
      <button className="btn btn-primary" onClick={() => cloud.choose('join')}>Subir mi portafolio</button>
    </>
  )
  if (replacing) return (
    <>
      <p className="account-text">
        Se borrará de este dispositivo lo que no esté en tu cuenta. <strong>No se puede deshacer.</strong>
      </p>
      <button className="btn btn-ghost" onClick={exportCopy}>Guardar antes una copia</button>
      <button className="btn btn-danger" onClick={() => cloud.choose('cloud')}>Usar solo los de mi cuenta</button>
      <button className="account-link" onClick={() => setReplacing(false)}>Volver</button>
    </>
  )
  return (
    <>
      <p className="account-text">
        En este dispositivo hay <strong>{total}</strong> y en tu cuenta ya hay otros datos. Al juntarlos no se pierde
        ninguna transacción; si una está en los dos sitios y es distinta, vale la de tu cuenta.
      </p>
      <button className="btn btn-primary" onClick={() => cloud.choose('join')}>Juntar los dos</button>
      <button className="btn btn-ghost" onClick={() => setReplacing(true)}>Usar solo los de mi cuenta</button>
    </>
  )
}

export function CloudStatus() {
  const { cloud, online, transactions } = useApp()
  const { phase, pending, rejected, retry } = cloud

  if (phase === 'choice') {
    const n = transactions.length
    return <FirstUpload cloud={cloud} total={`${n} ${n === 1 ? 'transacción' : 'transacciones'}`} />
  }
  if (phase === 'linking') return <p className="account-text">{online ? 'Buscando tus datos…' : 'Sin conexión. Tus datos se buscarán al recuperarla.'}</p>
  if (phase === 'failed') return (
    <>
      <div className="account-error" role="alert">
        No se ha podido conectar con tus datos en la nube. Lo que tienes en este dispositivo sigue aquí.
      </div>
      <button className="btn btn-ghost" onClick={retry}>Reintentar</button>
    </>
  )
  if (rejected) return (
    <>
      <div className="account-error" role="alert">
        {count(rejected)} no se {rejected === 1 ? 'ha' : 'han'} podido subir. Sigue{rejected === 1 ? '' : 'n'} en este dispositivo.
      </div>
      <button className="btn btn-ghost" onClick={retry}>Reintentar</button>
    </>
  )
  if (pending) return <p className="account-text" role="status">{online ? `Subiendo ${count(pending)}…` : `Sin conexión: ${count(pending)} por subir.`}</p>
  return <div className="account-notice" role="status">✓ Todo guardado en tu cuenta</div>
}
