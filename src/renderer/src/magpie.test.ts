import { expect, it } from 'vitest'
import { cardWindows, ringCard, type PlanCard } from './features/account/model'
import { magpieForModel } from '@shared/magpie'
import type { MagpieQuota } from '@shared/agent-host'

const accounts: MagpieQuota[] = ['agy', 'claude', 'codex', 'qoder'].map((provider) => ({
  id: provider,
  name: provider,
  provider,
  plan: null,
  fromCodexGateway: true,
  codexGateway: provider === 'codex',
  limits: [
    {
      window: 'magpie:' + provider + ':Daily',
      label: 'Daily',
      usedPercent: provider === 'codex' ? 20 : 95,
      observedAt: 1,
      resetsAt: null,
      state: 'ok',
    },
  ],
}))

it.each(['gpt-5.4', 'o3', 'o4-mini', 'openai/gpt-5.4', 'codex-mini', null])(
  'isolates the sidebar and compact windows for %s',
  (model) => {
    const matched = magpieForModel(accounts, model)
    expect(matched[0]?.provider).toBe('codex')
    expect(matched.flatMap((a) => a.limits).map((l) => [l.label, l.usedPercent])).toEqual([
      ['Daily', 20],
    ])
    expect(
      magpieForModel(
        accounts.filter((a) => !a.codexGateway),
        model,
      ),
    ).toEqual([])
  },
)

it('matches explicit providers only on the active gateway', () => {
  expect(magpieForModel(accounts, 'qoder/model').map((a) => a.provider)).toEqual(['qoder'])
  expect(magpieForModel(accounts, 'unknown')).toEqual([])
  expect(
    magpieForModel(
      accounts.map((a) => ({ ...a, fromCodexGateway: false })),
      'qoder/model',
    ),
  ).toEqual([])
})

it.each([
  ['magpie:one', 'local/codex'],
  ['local/codex', 'magpie:one'],
  ['magpie:one', 'magpie:two'],
])('never substitutes %s with %s', (key, other) => {
  const kept = { key, hostId: null, agentId: 'codex' as const, email: null }
  const limits = accounts[2]!.limits
  const windows = cardWindows(limits, 2)
  const card: PlanCard = {
    key: other,
    hostId: null,
    hostIds: [null],
    agentId: 'codex',
    harnessId: 'codex',
    agentName: 'Codex',
    name: other,
    tier: null,
    windows,
    ringWindows: windows,
    exhaustedSecondary: [],
    limits,
    balances: [],
    account: null,
    resets: null,
    hostScoped: false,
  }
  expect(ringCard([card], null, kept, false)).toBeNull()
})

it('keeps distinct Magpie windows and their labels in the sidebar', () => {
  const limits = ['Credits', 'Add-on credits'].map((label, index) => ({
    window: 'magpie:account:' + label,
    label,
    usedPercent: 42,
    resetsAt: index === 0 ? 100 : null,
    observedAt: 50,
    state: 'ok' as const,
  }))
  const rings = cardWindows(limits, 101)
  expect(rings).toHaveLength(2)
  expect(rings).toEqual(
    expect.arrayContaining(
      limits.map((limit, index) =>
        expect.objectContaining({
          id: limit.window,
          label: limit.label,
          percent: index === 0 ? 0 : 42,
        }),
      ),
    ),
  )
})
