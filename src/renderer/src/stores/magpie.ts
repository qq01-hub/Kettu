import { useEffect } from 'react'
import { create } from 'zustand'
import type { MagpieQuota } from '@shared/agent-host'
import { host } from '@renderer/lib/host'
import { readJson, writeJson } from '@renderer/lib/storage'
import { toast } from '@renderer/components/ui/toast'

export type MagpieMode = 'auto' | 'local' | 'off'
const preference = 'magpie-usage-mode'
interface State {
  mode: MagpieMode
  accounts: MagpieQuota[]
  error: 'offline' | 'denied' | null
  loading: boolean
}
export const useMagpie = create<State>(() => ({
  mode: readJson<MagpieMode>(preference, 'auto'),
  accounts: [],
  error: null,
  loading: false,
}))

let revision = 0
const notified = new Map<string, string>()
export async function refreshMagpie(force = false) {
  const { mode, loading } = useMagpie.getState()
  if (mode === 'off' || (loading && !force)) return
  const current = ++revision
  useMagpie.setState({ loading: true })
  try {
    const result = await host('providers.magpieQuotas', { force, local: mode === 'local' })
    if (current !== revision) return
    useMagpie.setState({ ...result, loading: false })
    if (!result.error) {
      const present = new Set(result.accounts.flatMap((a) => a.limits.map((l) => l.window)))
      for (const key of notified.keys()) if (!present.has(key)) notified.delete(key)
    }
    for (const account of result.accounts) {
      const warnings = account.limits.filter((limit) => {
        if (
          limit.state === 'ok' ||
          limit.usedPercent === null ||
          (limit.resetsAt !== null && limit.resetsAt <= Date.now())
        ) {
          notified.delete(limit.window)
          return false
        }
        const signature = limit.state + ':' + limit.resetsAt
        if (notified.get(limit.window) === signature) return false
        notified.set(limit.window, signature)
        return true
      })
      if (warnings.length)
        toast(
          account.name +
            ' · ' +
            warnings.map((l) => l.label + ' ' + Math.round(l.usedPercent!) + '%').join(' · '),
        )
    }
  } catch {
    if (current === revision) useMagpie.setState({ accounts: [], loading: false, error: 'offline' })
  }
}

export function setMagpieMode(mode: MagpieMode) {
  revision++
  notified.clear()
  writeJson(preference, mode)
  useMagpie.setState({ mode, accounts: [], loading: false, error: null })
  void refreshMagpie()
}

let subscribers = 0
let timer: ReturnType<typeof setInterval>
export function useMagpieAccounts() {
  useEffect(() => {
    if (++subscribers === 1) {
      void refreshMagpie()
      timer = setInterval(() => void refreshMagpie(), 60000)
    }
    return () => {
      if (--subscribers === 0) clearInterval(timer)
    }
  }, [])
  return useMagpie((s) => s.accounts)
}
