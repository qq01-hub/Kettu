import { describe, expect, it } from 'vitest'
import {
  currencySymbolPrefix,
  disambiguateProviderLabels,
  formatContextWindowCompact,
  formatInlineModelPrice,
  formatModelPriceAmount,
  groupModelsByNamespace,
  hasMultipleModelNamespaces,
  providerModelNamespace,
  resolveModelRowAction,
  resolveMoreModelDisambiguation,
} from './provider-model-display'

describe('provider-model-display', () => {
  describe('currencySymbolPrefix', () => {
    it('maps common currency codes to compact symbols and preserves unknown ISO codes', () => {
      expect(currencySymbolPrefix('USD')).toBe('$')
      expect(currencySymbolPrefix('usd')).toBe('$')
      expect(currencySymbolPrefix('')).toBe('$')
      expect(currencySymbolPrefix(null)).toBe('$')
      expect(currencySymbolPrefix('CNY')).toBe('¥')
      expect(currencySymbolPrefix('RMB')).toBe('¥')
      expect(currencySymbolPrefix('JPY')).toBe('¥')
      expect(currencySymbolPrefix('EUR')).toBe('€')
      expect(currencySymbolPrefix('GBP')).toBe('£')
      expect(currencySymbolPrefix('chf')).toBe('CHF')
    })
  })

  describe('formatModelPriceAmount', () => {
    it('formats integers, decimals, sub-unit pricing, and zero cleanly', () => {
      expect(formatModelPriceAmount(0, 'USD')).toBe('$0')
      expect(formatModelPriceAmount(-0, 'USD')).toBe('$0')
      expect(formatModelPriceAmount(10, 'USD')).toBe('$10')
      expect(formatModelPriceAmount(2.5, 'USD')).toBe('$2.5')
      expect(formatModelPriceAmount(0.075, 'USD')).toBe('$0.075')
      expect(formatModelPriceAmount(0.15, 'USD')).toBe('$0.15')
      expect(formatModelPriceAmount(1, 'CNY')).toBe('¥1')
      expect(formatModelPriceAmount(4, 'CNY')).toBe('¥4')
      expect(formatModelPriceAmount(1.25, 'CHF')).toBe('CHF 1.25')
    })

    it('returns empty string for invalid or negative prices', () => {
      expect(formatModelPriceAmount(-1, 'USD')).toBe('')
      expect(formatModelPriceAmount(Number.NaN, 'USD')).toBe('')
      expect(formatModelPriceAmount(Number.POSITIVE_INFINITY, 'USD')).toBe('')
    })
  })

  describe('formatInlineModelPrice', () => {
    it('formats configured input/output prices in USD, CNY, and custom currencies', () => {
      expect(formatInlineModelPrice({ input: 2.5, output: 10, currency: 'USD' })).toBe('$2.5 / $10')
      expect(formatInlineModelPrice({ input: 1, output: 4, currency: 'CNY' })).toBe('¥1 / ¥4')
      expect(formatInlineModelPrice({ input: 0.075, output: 0.3, currency: 'USD' })).toBe(
        '$0.075 / $0.3',
      )
      expect(formatInlineModelPrice({ input: 0, output: 0, currency: 'USD' })).toBe('$0 / $0')
      expect(formatInlineModelPrice({ input: 1.5, output: 6, currency: 'CHF' })).toBe(
        'CHF 1.5 / CHF 6',
      )
    })

    it('returns null when unpriced or malformed', () => {
      expect(formatInlineModelPrice(null)).toBeNull()
      expect(formatInlineModelPrice(undefined)).toBeNull()
      expect(formatInlineModelPrice({ input: -1, output: 4, currency: 'USD' })).toBeNull()
      expect(formatInlineModelPrice({ input: Number.NaN, output: 4, currency: 'USD' })).toBeNull()
    })
  })

  describe('formatContextWindowCompact', () => {
    it('formats K and M token sizes and rejects empty or non-positive values', () => {
      expect(formatContextWindowCompact(256_000)).toBe('256K')
      expect(formatContextWindowCompact(128_000)).toBe('128K')
      expect(formatContextWindowCompact(1_000_000)).toBe('1M')
      expect(formatContextWindowCompact(1_500_000)).toBe('1.5M')
      expect(formatContextWindowCompact(512)).toBe('512')
      expect(formatContextWindowCompact(null)).toBeNull()
      expect(formatContextWindowCompact(undefined)).toBeNull()
      expect(formatContextWindowCompact(0)).toBeNull()
      expect(formatContextWindowCompact(-1000)).toBeNull()
    })
  })

  describe('resolveModelRowAction', () => {
    it('always provides an edit entry for models with a known context length', () => {
      expect(resolveModelRowAction({ contextWindow: 256_000, price: null }, true)).toEqual({
        showEditAction: true,
        editKind: 'edit',
        contextLabel: '256K',
        priceLabel: null,
      })
    })

    it('exposes both context and inline price tags when configured', () => {
      expect(
        resolveModelRowAction(
          { contextWindow: 256_000, price: { input: 2.5, output: 10, currency: 'USD' } },
          true,
        ),
      ).toEqual({
        showEditAction: true,
        editKind: 'edit',
        contextLabel: '256K',
        priceLabel: '$2.5 / $10',
      })
    })

    it('keeps the fill-context prompt when context length is unknown', () => {
      expect(resolveModelRowAction({ contextWindow: null, price: null }, true)).toEqual({
        showEditAction: true,
        editKind: 'fill-context',
        contextLabel: null,
        priceLabel: null,
      })
      expect(
        resolveModelRowAction(
          { contextWindow: null, price: { input: 1, output: 4, currency: 'CNY' } },
          true,
        ),
      ).toEqual({
        showEditAction: true,
        editKind: 'fill-context',
        contextLabel: null,
        priceLabel: '¥1 / ¥4',
      })
    })

    it('hides the edit trigger when the picker is not editable', () => {
      expect(
        resolveModelRowAction(
          { contextWindow: 256_000, price: { input: 2.5, output: 10, currency: 'USD' } },
          false,
        ),
      ).toEqual({
        showEditAction: false,
        editKind: 'edit',
        contextLabel: '256K',
        priceLabel: '$2.5 / $10',
      })
    })
  })

  describe('providerModelNamespace & hasMultipleModelNamespaces', () => {
    it('extracts upstream namespace prefixes including nested gateways and ignores bare/malformed ids', () => {
      expect(providerModelNamespace('sjb-cpa/minimax-m4')).toBe('sjb-cpa')
      expect(providerModelNamespace('remote-magpie/sjb-cpa/minimax-m4')).toBe(
        'remote-magpie/sjb-cpa',
      )
      expect(providerModelNamespace('deepseek-chat')).toBe('')
      expect(providerModelNamespace('/leading')).toBe('')
      expect(providerModelNamespace('trailing/')).toBe('')
      expect(providerModelNamespace('   /model')).toBe('')
    })

    it('detects multi-upstream gateways while keeping uniform single-prefix catalogs unsplit', () => {
      expect(hasMultipleModelNamespaces(['sjb-cpa/minimax-m4', 'cpa-2/minimax-m4'])).toBe(true)
      expect(hasMultipleModelNamespaces(['auto', 'sjb-cpa/minimax-m4'])).toBe(true)
      expect(hasMultipleModelNamespaces(['deepseek-chat', 'deepseek-reasoner'])).toBe(false)
      expect(
        hasMultipleModelNamespaces([
          'accounts/fireworks/models/deepseek-r1',
          'accounts/fireworks/models/llama-v3',
        ]),
      ).toBe(false)
      expect(hasMultipleModelNamespaces(['sjb-cpa/gpt-6.1-sol', 'sjb-cpa/minimax-m4'])).toBe(false)
    })
  })

  describe('groupModelsByNamespace', () => {
    it('stably buckets interleaved upstream models by first-seen namespace', () => {
      const models = [
        { id: 'sjb-cpa/gpt-6.2-sol' },
        { id: 'cpa-2/minimax-m4' },
        { id: 'sjb-cpa/minimax-m4' },
        { id: 'cpa-2/glm-5.4' },
        { id: 'sjb-cpa/qwen4-max' },
      ]
      expect(groupModelsByNamespace(models).map((m) => m.id)).toEqual([
        'sjb-cpa/gpt-6.2-sol',
        'sjb-cpa/minimax-m4',
        'sjb-cpa/qwen4-max',
        'cpa-2/minimax-m4',
        'cpa-2/glm-5.4',
      ])
    })

    it('preserves exact order when models do not span multiple namespaces', () => {
      const models = [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }]
      expect(groupModelsByNamespace(models).map((m) => m.id)).toEqual([
        'deepseek-reasoner',
        'deepseek-chat',
      ])
    })
  })

  describe('disambiguateProviderLabels', () => {
    it('keeps unique names untouched and disambiguates duplicate provider names by host or index', () => {
      expect(
        disambiguateProviderLabels([
          { id: 'p1', name: 'Magpie', host: '127.0.0.1:3425' },
          { id: 'p2', name: 'DeepSeek', host: 'api.deepseek.com' },
        ]),
      ).toEqual(
        new Map([
          ['p1', 'Magpie'],
          ['p2', 'DeepSeek'],
        ]),
      )

      expect(
        disambiguateProviderLabels([
          { id: 'p1', name: 'Magpie', host: '127.0.0.1:3425' },
          { id: 'p2', name: 'Magpie', host: '172.18.20.45:3425' },
          { id: 'p3', name: 'Magpie', host: '172.18.20.45:3425' },
        ]),
      ).toEqual(
        new Map([
          ['p1', 'Magpie (127.0.0.1:3425)'],
          ['p2', 'Magpie (172.18.20.45:3425)'],
          ['p3', 'Magpie (172.18.20.45:3425) #2'],
        ]),
      )
    })
  })

  describe('resolveMoreModelDisambiguation', () => {
    it('groups Magpie multi-upstream models and adds raw model id subtitles for duplicate names (#6660)', () => {
      const map = resolveMoreModelDisambiguation([
        {
          id: 'prov:magpie:sjb-cpa/gpt-6.2-sol',
          name: 'GPT-6.2 Sol',
          rawModelId: 'sjb-cpa/gpt-6.2-sol',
          sourceLabel: 'Magpie',
          namespace: 'sjb-cpa',
        },
        {
          id: 'prov:magpie:sjb-cpa/minimax-m4',
          name: 'MiniMax-M4',
          rawModelId: 'sjb-cpa/minimax-m4',
          sourceLabel: 'Magpie',
          namespace: 'sjb-cpa',
        },
        {
          id: 'prov:magpie:cpa-2/minimax-m4',
          name: 'MiniMax-M4',
          rawModelId: 'cpa-2/minimax-m4',
          sourceLabel: 'Magpie',
          namespace: 'cpa-2',
        },
        {
          id: 'prov:magpie:cpa-2/glm-5.4',
          name: 'GLM-5.4',
          rawModelId: 'cpa-2/glm-5.4',
          sourceLabel: 'Magpie',
          namespace: 'cpa-2',
        },
      ])

      expect(map.get('prov:magpie:sjb-cpa/gpt-6.2-sol')).toEqual({
        group: 'Magpie · sjb-cpa',
      })
      expect(map.get('prov:magpie:sjb-cpa/minimax-m4')).toEqual({
        group: 'Magpie · sjb-cpa',
        flySubtitle: 'sjb-cpa/minimax-m4',
      })
      expect(map.get('prov:magpie:cpa-2/minimax-m4')).toEqual({
        group: 'Magpie · cpa-2',
        flySubtitle: 'cpa-2/minimax-m4',
      })
      expect(map.get('prov:magpie:cpa-2/glm-5.4')).toEqual({
        group: 'Magpie · cpa-2',
      })
    })

    it('includes source labels when duplicate names come from different Kettu providers', () => {
      const map = resolveMoreModelDisambiguation([
        {
          id: 'claude-sonnet-4-6',
          name: 'Claude Sonnet 4.6',
          rawModelId: 'claude-sonnet-4-6',
          sourceLabel: 'Official',
          namespace: '',
        },
        {
          id: 'prov:magpie:sjb-cpa/claude-sonnet-4-6',
          name: 'Claude Sonnet 4.6',
          rawModelId: 'sjb-cpa/claude-sonnet-4-6',
          sourceLabel: 'Magpie',
          namespace: 'sjb-cpa',
        },
        {
          id: 'prov:a:minimax-m4',
          name: 'MiniMax-M4',
          rawModelId: 'minimax-m4',
          sourceLabel: 'Relay A',
          namespace: '',
        },
        {
          id: 'prov:b:minimax-m4',
          name: 'MiniMax-M4',
          rawModelId: 'minimax-m4',
          sourceLabel: 'Relay B',
          namespace: '',
        },
      ])

      expect(map.get('claude-sonnet-4-6')).toEqual({
        group: 'Official',
        flySubtitle: 'Official · claude-sonnet-4-6',
      })
      expect(map.get('prov:magpie:sjb-cpa/claude-sonnet-4-6')).toEqual({
        group: 'Magpie · sjb-cpa',
        flySubtitle: 'Magpie · sjb-cpa/claude-sonnet-4-6',
      })
      expect(map.get('prov:a:minimax-m4')).toEqual({
        group: 'Relay A',
        flySubtitle: 'Relay A',
      })
      expect(map.get('prov:b:minimax-m4')).toEqual({
        group: 'Relay B',
        flySubtitle: 'Relay B',
      })
    })

    it('omits group headings for a single-source single-namespace catalog while still disambiguating duplicate names', () => {
      const uniqueOnly = resolveMoreModelDisambiguation([
        {
          id: 'prov:ds:deepseek-chat',
          name: 'DeepSeek Chat',
          rawModelId: 'deepseek-chat',
          sourceLabel: 'DeepSeek',
          namespace: '',
        },
        {
          id: 'prov:ds:deepseek-reasoner',
          name: 'DeepSeek Reasoner',
          rawModelId: 'deepseek-reasoner',
          sourceLabel: 'DeepSeek',
          namespace: '',
        },
      ])
      expect(uniqueOnly.size).toBe(0)

      const sameNsDup = resolveMoreModelDisambiguation([
        {
          id: 'prov:magpie:sjb-cpa/minimax-m4',
          name: 'MiniMax-M4',
          rawModelId: 'sjb-cpa/minimax-m4',
          sourceLabel: 'Magpie',
          namespace: '',
        },
        {
          id: 'prov:magpie:sjb-cpa/minimax-m4-fast',
          name: 'MiniMax-M4',
          rawModelId: 'sjb-cpa/minimax-m4-fast',
          sourceLabel: 'Magpie',
          namespace: '',
        },
      ])
      expect(sameNsDup.get('prov:magpie:sjb-cpa/minimax-m4')).toEqual({
        flySubtitle: 'sjb-cpa/minimax-m4',
      })
      expect(sameNsDup.get('prov:magpie:sjb-cpa/minimax-m4-fast')).toEqual({
        flySubtitle: 'sjb-cpa/minimax-m4-fast',
      })
    })
  })
})
