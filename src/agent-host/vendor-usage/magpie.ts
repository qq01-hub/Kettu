import { createHash } from 'node:crypto'
import type { MagpieQuota, PlanLimit } from '@shared/agent-host'
import type { ProviderLibrary } from '../providers/library'
import { activeCodexProvider } from '../codex/account'
import { isObject } from '../settings-file'

const local = 'http://127.0.0.1:3425'

export function magpieOrigin(address: unknown, explicit: boolean): string | null {
  if (typeof address !== 'string') return null
  try {
    const url = new URL(address)
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/(v1\/?)?$/.test(url.pathname)
    )
      return null
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if (!explicit && !(loopback && url.port === '3425')) return null
    if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return null
    return url.origin
  } catch {
    return null
  }
}

function timestamp(value: unknown) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(time) ? time : null
}

export function magpieAccounts(
  body: unknown,
  origin: string,
  nativeAgy?: ReadonlySet<string>,
): MagpieQuota[] {
  if (!isObject(body) || !Array.isArray(body.data)) throw new Error('Invalid quota response')
  const accounts = new Map<string, MagpieQuota>()
  for (const row of body.data) {
    if (!isObject(row) || typeof row.provider !== 'string' || !Array.isArray(row.windows)) continue
    const provider = row.provider.trim().toLowerCase()
    if (!provider) continue
    if (
      (provider === 'agy' || provider === 'antigravity') &&
      typeof row.user === 'string' &&
      nativeAgy?.has(row.user.trim().toLowerCase())
    )
      continue
    const id = createHash('sha256')
      .update(JSON.stringify([origin, provider, row.user || row.name || accounts.size]))
      .digest('hex')
      .slice(0, 16)
    const observedAt = timestamp(row.readAt) ?? Date.now()
    const limits: PlanLimit[] = []
    for (const item of row.windows) {
      if (!isObject(item) || typeof item.name !== 'string') continue
      const used = item.used ?? (typeof item.remaining === 'number' ? 100 - item.remaining : null)
      if (typeof used !== 'number' || !Number.isFinite(used)) continue
      const window = 'magpie:' + id + ':' + item.name
      if (limits.some((limit) => limit.window === window)) continue
      limits.push({
        window,
        label: item.name,
        usedPercent: Math.max(0, Math.min(100, used)),
        resetsAt: timestamp(item.resetsAt),
        observedAt,
        state: used >= 100 ? 'reached' : used >= 80 ? 'warning' : 'ok',
        ...(typeof item.limit === 'number' && item.limit > 0 && typeof item.unit === 'string'
          ? {
              amount: {
                used: typeof item.amount === 'number' ? item.amount : (item.limit * used) / 100,
                total: item.limit,
                unit: item.unit,
              },
            }
          : {}),
      })
    }
    if (!limits.length || (accounts.get(id)?.limits[0]?.observedAt ?? 0) > observedAt) continue
    accounts.set(id, {
      id,
      provider,
      name: 'Magpie · ' + provider + ' · ' + id.slice(0, 6),
      plan: typeof row.plan === 'string' ? row.plan : null,
      limits,
    })
  }
  return [...accounts.values()]
}

export async function readMagpie(
  library: Pick<ProviderLibrary, 'list' | 'getSecretKey'>,
  options: { force: boolean; local: boolean },
  config: Record<string, unknown>,
  request: typeof fetch = fetch,
  nativeAgy?: ReadonlySet<string>,
) {
  const sources = new Map<string, Set<string>>()
  function addSource(origin: string, token: unknown) {
    const tokens = sources.get(origin) ?? new Set<string>()
    if (typeof token === 'string' && token.trim()) tokens.add(token.trim())
    sources.set(origin, tokens)
    return tokens
  }
  let codexOrigin: string | null = null
  let error: 'denied' | 'offline' | null = null
  for (const entry of library.list()) {
    const { responses, chat, anthropic } = entry.endpoints
    const address = [responses, chat, anthropic].find((value) => value?.trim())
    const origin = magpieOrigin(address, !options.local && entry.presetId === 'magpie')
    if (origin) addSource(origin, library.getSecretKey(entry.id))
  }
  const { provider, providerEntry: active } = activeCodexProvider(config)
  if (active) {
    const origin = magpieOrigin(
      active.base_url,
      !options.local && (provider.toLowerCase() === 'magpie' || active.name === 'Magpie'),
    )
    if (origin && active.requires_openai_auth !== true) {
      codexOrigin = origin
      const tokens = addSource(origin, active.experimental_bearer_token)
      if (!tokens.size && (active.env_key || active.env_http_headers || active.http_headers)) {
        sources.delete(origin)
        error = 'denied'
      }
    }
  }
  const localOrigins = [...sources.keys()].filter((origin) => magpieOrigin(origin, false) !== null)
  // Never send credentials to another loopback alias or probe it anonymously.
  const localAuthRequired =
    (codexOrigin && magpieOrigin(codexOrigin, false) && error === 'denied') ||
    localOrigins.some((origin) => sources.get(origin)!.size > 0)
  if (localAuthRequired) {
    for (const origin of localOrigins) if (!sources.get(origin)!.size) sources.delete(origin)
  }
  if (
    !sources.size &&
    options.local &&
    !error &&
    !(active?.requires_openai_auth === true && magpieOrigin(active.base_url, false))
  )
    addSource(local, null)
  const accounts = new Map<string, MagpieQuota>()
  const requests = [...sources].flatMap(([origin, tokens]) =>
    (tokens.size ? [...tokens] : [null]).map((token) => ({ origin, token })),
  )
  await Promise.all(
    requests.map(async ({ origin, token }) => {
      try {
        const response = await request(
          origin + '/v1/magpie/quotas' + (options.force ? '' : '?kept=1'),
          {
            headers: token ? { Authorization: 'Bearer ' + token } : {},
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
          },
        )
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) error = 'denied'
          else error ??= 'offline'
          return
        }
        for (const account of magpieAccounts(await response.json(), origin, nativeAgy)) {
          if (
            (accounts.get(account.id)?.limits[0]?.observedAt ?? 0) > account.limits[0]!.observedAt
          )
            continue
          const fromCodexGateway = origin === codexOrigin
          accounts.set(account.id, {
            ...account,
            fromCodexGateway,
            codexGateway: fromCodexGateway && account.provider === 'codex',
          })
        }
      } catch {
        error ??= 'offline'
      }
    }),
  )
  return { accounts: [...accounts.values()].sort((a, b) => a.name.localeCompare(b.name)), error }
}
