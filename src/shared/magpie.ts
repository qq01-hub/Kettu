import type { MagpieQuota } from './agent-host'

/** Only accounts from the configured Codex gateway can describe this session. */
export function magpieForModel(accounts: readonly MagpieQuota[], model: string | null) {
  const name = model?.trim().toLowerCase() ?? ''
  if (!name || /(?:^|[^a-z0-9])(?:gpt|o\d+|codex)(?:[^a-z]|$)/.test(name)) {
    return accounts.filter((a) => a.codexGateway && a.provider === 'codex')
  }
  const parts = name.split(/[\s/:]+/)
  const gateway = accounts.filter((a) => a.fromCodexGateway)
  for (const part of parts) {
    const match = gateway.find((a) => part === a.provider || part.startsWith(a.provider + '-'))
    if (match) return gateway.filter((a) => a.provider === match.provider)
  }
  return []
}
