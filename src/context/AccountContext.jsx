import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { isCloudConfigured } from '../services/cloudConfig'
import { load } from '../utils/storage'

const Ctx = createContext(null)

// `status`:
//   off          the app was built without Firebase config
//   idle         no account on this device; Firebase is not loaded
//   loading      finding out
//   signedOut | unverified | needsVault | locked | ready
//   unavailable  signed in, but the profile could not be read (no connection)
//   failed       Firebase itself could not be loaded
export function AccountProvider({ children }) {
  const [account, setAccount] = useState({ status: isCloudConfigured ? 'idle' : 'off' })
  const [service, setService] = useState(null)
  const starting = useRef(false)

  const start = useCallback(async () => {
    if (!isCloudConfigured || starting.current) return
    starting.current = true
    setAccount({ status: 'loading' })
    try {
      const module = await import('../services/account')
      setService(module)
      await module.watchSession(setAccount)
    } catch (error) {
      console.error('Firebase could not be started:', error)
      starting.current = false
      setAccount({ status: 'failed' })
    }
  }, [])

  // Same names as ACCOUNT_FLAG and STALE_CACHE_FLAG, which cannot be imported
  // from there without loading Firebase.
  useEffect(() => {
    if (load('hasAccount', false) || load('cloudCacheToClear', false)) start()
  }, [start])

  // Coming back from the email app after verifying, or getting the connection back.
  useEffect(() => {
    if (!service || !['unverified', 'locked', 'unavailable'].includes(account.status)) return
    const check = () => { if (document.visibilityState === 'visible') service.refresh().catch(() => {}) }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [service, account.status])

  const value = useMemo(() => ({ account, service, start }), [account, service, start])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useAccount = () => useContext(Ctx)
