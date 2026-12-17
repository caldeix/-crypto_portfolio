import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAccount } from './AccountContext'
import { compareWithCloud, hashOf, unsyncedChanges } from '../utils/syncModel'

// Connects the app state with the cloud while there is an unlocked account.
// `phase`: off | linking | choice | on | failed
export function useCloudSync(state, dispatch, online) {
  const { account, service } = useAccount()
  const uid = account.status === 'ready' ? account.uid : null
  const linked = !!uid && state.sync?.uid === uid

  const [cloud, setCloud] = useState(null)     // what was found, while the user decides
  const [failed, setFailed] = useState(false)
  const [rejected, setRejected] = useState(0)  // changes the server does not accept
  const [channel, setChannel] = useState(null)
  const [attempt, setAttempt] = useState(0)

  const stateRef = useRef(state)
  stateRef.current = state
  const inFlight = useRef(new Map()) // item id -> hash handed to Firestore
  const refused = useRef(new Map())  // item id -> hash the server rejected

  const retry = useCallback(() => {
    refused.current.clear()
    setRejected(0)
    setFailed(false)
    setAttempt(n => n + 1)
  }, [])

  // First time on this device: see what each side has. Only asks if there is
  // something to decide.
  useEffect(() => {
    if (!uid || linked) return
    let cancelled = false
    setCloud(null)
    service.fetchCloud(uid).then((found) => {
      if (cancelled) return
      const { needsChoice, cloudIsEmpty } = compareWithCloud(stateRef.current, found.remote)
      if (needsChoice) setCloud({ ...found, cloudIsEmpty })
      else dispatch({ type: 'SYNC_LINK', payload: { uid, ...found, mode: 'cloud' } })
    }).catch((error) => {
      if (cancelled) return
      console.error('Cloud data could not be read:', error)
      setFailed(true)
    })
    return () => { cancelled = true }
  }, [uid, linked, service, dispatch, attempt])

  const choose = useCallback((mode) => {
    const { remote, cursor } = cloud
    setCloud(null)
    dispatch({ type: 'SYNC_LINK', payload: { uid, remote, cursor, mode } })
  }, [cloud, dispatch, uid])

  useEffect(() => {
    if (!linked) return
    let cancelled = false
    let opened = null
    inFlight.current = new Map()

    const onChanges = (changes, current) => {
      const relevant = []
      for (const change of changes) {
        const uploading = inFlight.current.has(change.id)
        if (change.pending) {
          if (uploading) continue // our own write, on its way
          // Written by another tab, or by this device before it was closed.
          inFlight.current.set(change.id, hashOf(change.value))
        } else {
          inFlight.current.delete(change.id)
        }
        relevant.push({ ...change, uploading })
      }
      if (relevant.length) dispatch({ type: 'SYNC_REMOTE', payload: relevant })
      // Uploads wait for the first answer: it tells what is already queued.
      setChannel(current)
    }

    service.openChannel(uid, {
      since: stateRef.current.sync.cursor,
      onChanges,
      onError: (error) => {
        console.error('Cloud sync stopped:', error)
        setChannel(null)
        setFailed(true)
      },
      onRejected: ({ id, hash }, error) => {
        console.error('The server rejected a change:', id, error)
        refused.current.set(id, hash)
        inFlight.current.delete(id)
        setRejected(refused.current.size)
      },
    }).then((result) => {
      if (cancelled) result.close()
      else opened = result
    }, () => { if (!cancelled) setFailed(true) })

    return () => { cancelled = true; opened?.close(); setChannel(null) }
  }, [uid, linked, service, dispatch, attempt])

  useEffect(() => {
    if (!channel || !linked) return
    const changes = unsyncedChanges(state, inFlight.current).filter(c => refused.current.get(c.id) !== c.hash)
    if (!changes.length) return
    for (const { id, hash } of changes) inFlight.current.set(id, hash)
    channel.send(changes)
  }, [channel, linked, state.sync, state.transactions, state.customBars, state.archivedSymbols, state.customCategories]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (online && failed) retry() }, [online]) // eslint-disable-line react-hooks/exhaustive-deps

  const pending = useMemo(
    () => (linked ? unsyncedChanges(state).length : 0),
    [linked, state.sync, state.transactions, state.customBars, state.archivedSymbols, state.customCategories], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const phase = !uid ? 'off' : failed ? 'failed' : linked ? 'on' : cloud ? 'choice' : 'linking'
  return { phase, pending, rejected, cloudIsEmpty: cloud?.cloudIsEmpty, choose, retry }
}
