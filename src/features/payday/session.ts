// Wallet sign-in for the app: the wallet signs one free message (not a transaction) proving the
// person owns it; the server answers with a session token that settings changes must carry.
// The token is kept on this phone only, per wallet.

import { useStore } from '@nanostores/react'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { atom } from 'nanostores'
import { useCallback, useState } from 'react'
import { createMMKV } from 'react-native-mmkv'

import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'
import { formatError } from '@/features/wallet/util/format-error'

import { api, setAuthToken, setOnAuthLost } from './api'

const storage = createMMKV({ id: 'payday-session' })
const $session = atom<{ owner: string; token: string; expiresAtMs: number } | null>(null)

function load(owner: string) {
  const raw = storage.getString(`session:${owner}`)
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as { token: string; expiresAtMs: number }
    return s.expiresAtMs > Date.now() + 60_000 ? { owner, ...s } : null
  } catch {
    return null
  }
}

/** Use the stored session for this wallet, if it has one. */
export function restoreSession(owner: string | null) {
  const s = owner ? load(owner) : null
  $session.set(s)
  setAuthToken(s?.token ?? null)
  return s
}

/** The server said the session is gone (expired or the server's secret changed). */
export function dropSession() {
  const s = $session.get()
  if (s) storage.remove(`session:${s.owner}`)
  $session.set(null)
  setAuthToken(null)
}

setOnAuthLost(dropSession)

export function useSession(owner: string | null) {
  const s = useStore($session)
  const { signMessages } = useMobileWallet()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const signedIn = Boolean(owner && s?.owner === owner)

  const signIn = useCallback(
    async (who: string | null = owner) => {
      if (!who) return false
      setBusy(true)
      setError(null)
      try {
        const { message } = await api.authNonce(who)
        const signature = await executeWalletSignMessage({ text: message, signMessages })
        const { token, expiresAtMs } = await api.authVerify(who, signature)
        storage.set(`session:${who}`, JSON.stringify({ token, expiresAtMs }))
        $session.set({ owner: who, token, expiresAtMs })
        setAuthToken(token)
        return true
      } catch (e) {
        const msg = formatError(e)
        setError(/cancel|declin|reject/i.test(msg) ? 'You closed the wallet before signing. Sign in when ready.' : msg)
        return false
      } finally {
        setBusy(false)
      }
    },
    [owner, signMessages],
  )

  return { signedIn, signIn, busy, error }
}
