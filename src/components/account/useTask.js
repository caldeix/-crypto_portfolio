import { useState } from 'react'
import { accountErrorMessage } from '../../services/accountErrors'

// Runs one operation at a time and keeps its error, already in words.
export const useTask = () => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (task) => {
    setBusy(true)
    setError('')
    try { await task() }
    catch (err) {
      const message = accountErrorMessage(err)
      if (message) console.warn('Account:', err?.code || err)
      setError(message)
    }
    finally { setBusy(false) }
  }
  return { busy, error, setError, run }
}
