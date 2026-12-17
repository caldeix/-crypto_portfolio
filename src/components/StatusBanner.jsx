import { useApp } from '../context/AppContext'

const timeAgo = (ts) => {
  if (!ts) return 'nunca'
  const diff = Math.floor((Date.now() - ts) / 1000)
  if (diff < 60) return 'ahora mismo'
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`
  return `hace ${Math.floor(diff / 86400)} d`
}

export default function StatusBanner() {
  const { lastUpdated, isLoading, priceError, refreshPrices, online } = useApp()
  // Age first: on a phone the end of the line gets cut off.
  const pricesAge = lastUpdated ? timeAgo(lastUpdated) : 'sin precios'

  const dotClass = !online ? 'status-dot offline' : isLoading ? 'status-dot loading' : priceError ? 'status-dot error' : 'status-dot'

  return (
    <div className="status-banner">
      <div className="status-left">
        <div className={dotClass} />
        <span className="status-text">
          {!online
            ? <span>Sin conexión · <strong>{pricesAge}</strong></span>
            : priceError
            ? <span style={{ color: 'var(--danger)', fontSize: '.75rem' }} title={priceError}>⚠️ {pricesAge} · {priceError}</span>
            : isLoading
            ? <span>Actualizando precios…</span>
            : <span>Actualizado: <strong>{timeAgo(lastUpdated)}</strong></span>
          }
        </span>
      </div>
      <a
        className="status-credit"
        href="https://caldeix.github.io/me"
        target="_blank"
        rel="noopener noreferrer"
        title="Desarrollado por caldeix"
      >
        <span className="status-credit-by">desarrollado por </span>
        <strong>caldeix</strong>
        <span className="status-credit-dash">—</span>
        <span>v{__APP_VERSION__}</span>
      </a>
      <button
        className="btn-icon"
        onClick={refreshPrices}
        disabled={isLoading || !online}
        title="Refrescar precios"
        style={{ fontSize: '1.15rem', opacity: isLoading || !online ? 0.4 : 0.7 }}
      >↻</button>
    </div>
  )
}
