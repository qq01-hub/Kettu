// Pure formatting and row-action helpers for Model Provider model lists.
// Shared across desktop/web UI and tests without DOM or Node dependencies.

import type { ModelPrice, ProviderModel } from './providers'

export interface ModelRowAction {
  /** Whether the model row exposes an edit trigger opening the metadata/pricing dialog. */
  readonly showEditAction: boolean
  /** Guides users to fill unknown context length, or offers a general edit entry otherwise. */
  readonly editKind: 'fill-context' | 'edit'
  /** Compact context window badge (e.g. `256K`, `1M`), or null when unknown. */
  readonly contextLabel: string | null
  /** Compact inline input/output price label (e.g. `$2.5 / $10`, `¥1 / ¥4`), or null when unpriced. */
  readonly priceLabel: string | null
}

/** Returns a compact currency symbol for common codes, or the uppercase ISO code otherwise. */
export function currencySymbolPrefix(currency: string | null | undefined): string {
  const upper = (currency ?? '').trim().toUpperCase()
  if (upper === 'CNY' || upper === 'RMB' || upper === 'JPY') return '¥'
  if (upper === 'USD' || !upper) return '$'
  if (upper === 'EUR') return '€'
  if (upper === 'GBP') return '£'
  return upper
}

/**
 * Formats a per-1M-token price amount cleanly without trailing zeros.
 * Preserves up to 4 decimals for sub-unit pricing (e.g. `$0.075`) and 2 decimals otherwise.
 */
export function formatModelPriceAmount(
  amount: number,
  currency: string | null | undefined,
): string {
  if (!Number.isFinite(amount) || amount < 0) return ''
  const normalized = Object.is(amount, -0) ? 0 : amount
  const text = Number.isInteger(normalized)
    ? String(normalized)
    : Math.abs(normalized) < 1
      ? normalized.toFixed(4).replace(/\.?0+$/, '')
      : normalized.toFixed(2).replace(/\.?0+$/, '')
  const prefix = currencySymbolPrefix(currency)
  const needsSpace = prefix.length > 1
  return needsSpace ? `${prefix} ${text}` : `${prefix}${text}`
}

/** Formats a model's input / output price pair for compact inline display (e.g. `$2.5 / $10`). */
export function formatInlineModelPrice(
  price: Pick<ModelPrice, 'input' | 'output' | 'currency'> | null | undefined,
): string | null {
  if (!price) return null
  if (
    !Number.isFinite(price.input) ||
    !Number.isFinite(price.output) ||
    price.input < 0 ||
    price.output < 0
  ) {
    return null
  }
  const inputText = formatModelPriceAmount(price.input, price.currency)
  const outputText = formatModelPriceAmount(price.output, price.currency)
  if (!inputText || !outputText) return null
  return `${inputText} / ${outputText}`
}

/** Formats a token count into a compact context label (`256K`, `1M`, `1.5M`), or null if unknown. */
export function formatContextWindowCompact(tokens: number | null | undefined): string | null {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens) || tokens <= 0) {
    return null
  }
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) return `${tokens / 1_000_000}M`
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`
  return String(Math.round(tokens))
}

/**
 * Resolves the display badges and edit action for any provider model row.
 * Every model exposes an edit action when `editable` is true, regardless of whether its
 * context length is already known, so pricing and metadata can always be configured.
 */
export function resolveModelRowAction(
  model: Pick<ProviderModel, 'contextWindow' | 'price'>,
  editable: boolean,
): ModelRowAction {
  const contextLabel = formatContextWindowCompact(model.contextWindow)
  const priceLabel = formatInlineModelPrice(model.price)
  return {
    showEditAction: editable,
    editKind: contextLabel === null ? 'fill-context' : 'edit',
    contextLabel,
    priceLabel,
  }
}

export interface MoreModelRowMeta {
  /** Unique PickerModel row id (e.g. encoded provider model choice or official model id). */
  readonly id: string
  /** Primary display name shown in the row (e.g. `MiniMax-M4`). */
  readonly name: string
  /** Raw upstream model id (e.g. `sjb-cpa/minimax-m4`), or same as `id` for official models. */
  readonly rawModelId: string
  /** Top-level source label (e.g. `Official`, `Magpie`, `DeepSeek`). */
  readonly sourceLabel: string
  /** Upstream namespace within a multi-namespace provider (e.g. `sjb-cpa`), or `""` when single/none. */
  readonly namespace: string
}

export interface MoreModelRowDisambiguation {
  /** Group heading for the More models flyout card, or undefined when only one group exists. */
  readonly group?: string
  /** Secondary identifier shown under the row title in More models when display names collide. */
  readonly flySubtitle?: string
}

/**
 * Extracts the upstream namespace prefix from a gateway/aggregator model id such as
 * `sjb-cpa/minimax-m4` (`"sjb-cpa"`) or `remote/cpa-a/minimax-m4` (`"remote/cpa-a"`).
 * Returns `""` for bare ids without a `<namespace>/<model>` split.
 */
export function providerModelNamespace(modelId: string): string {
  const trimmed = modelId.trim()
  const slash = trimmed.lastIndexOf('/')
  if (slash <= 0 || slash === trimmed.length - 1) return ''
  return trimmed.slice(0, slash).trim()
}

/**
 * True when a provider's model ids span multiple distinct upstream namespaces (such as a local
 * gateway like Magpie serving `sjb-cpa/*` and `cpa-2/*`, or OpenRouter serving `anthropic/*` and
 * `openai/*`), and false when every model shares one uniform prefix (e.g. Fireworks
 * `accounts/fireworks/models/*`) or has no prefix.
 */
export function hasMultipleModelNamespaces(modelIds: readonly string[]): boolean {
  const namespaces = new Set<string>()
  for (const id of modelIds) {
    namespaces.add(providerModelNamespace(id))
    if (namespaces.size > 1) return true
  }
  return false
}

/**
 * Stably buckets a provider's models by upstream namespace (preserving first-seen namespace order
 * and relative order within each namespace) so More models group headings never fragment.
 */
export function groupModelsByNamespace<T extends { id: string }>(models: readonly T[]): T[] {
  if (models.length <= 1 || !hasMultipleModelNamespaces(models.map((m) => m.id))) {
    return [...models]
  }
  const buckets = new Map<string, T[]>()
  for (const model of models) {
    const ns = providerModelNamespace(model.id)
    const list = buckets.get(ns)
    if (list) list.push(model)
    else buckets.set(ns, [model])
  }
  const out: T[] = []
  for (const list of buckets.values()) out.push(...list)
  return out
}

/**
 * Returns a display label per provider id, appending `(host)` (or `#2`, `#3` fallback) only when
 * multiple providers share the same display name.
 */
export function disambiguateProviderLabels(
  providers: readonly { id: string; name: string; host?: string | null }[],
): Map<string, string> {
  const counts = new Map<string, number>()
  for (const p of providers) {
    const key = p.name.trim().toLocaleLowerCase()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const out = new Map<string, string>()
  const seen = new Map<string, number>()
  for (const p of providers) {
    const key = p.name.trim().toLocaleLowerCase()
    if ((counts.get(key) ?? 0) <= 1) {
      out.set(p.id, p.name)
      continue
    }
    const host = p.host?.trim()
    const candidate = host ? `${p.name} (${host})` : p.name
    const dupKey = candidate.toLocaleLowerCase()
    const idx = (seen.get(dupKey) ?? 0) + 1
    seen.set(dupKey, idx)
    out.set(p.id, idx === 1 && host ? candidate : `${candidate} #${idx}`)
  }
  return out
}

/**
 * Resolves More models group headings and per-row disambiguation subtitles across all picker rows.
 * - Emits `group` headings only when models span more than one source or upstream namespace.
 * - Emits `flySubtitle` only for rows whose display name collides with another row in the picker,
 *   showing the upstream model id and/or source label needed to tell them apart at a glance.
 */
export function resolveMoreModelDisambiguation(
  entries: readonly MoreModelRowMeta[],
): Map<string, MoreModelRowDisambiguation> {
  const groupLabelOf = (entry: MoreModelRowMeta): string => {
    const src = entry.sourceLabel.trim()
    const ns = entry.namespace.trim()
    if (src && ns) return `${src} · ${ns}`
    return src || ns
  }

  const groupLabels = new Map<string, string>()
  const distinctGroups = new Set<string>()
  const byName = new Map<string, MoreModelRowMeta[]>()

  for (const entry of entries) {
    const groupLabel = groupLabelOf(entry)
    groupLabels.set(entry.id, groupLabel)
    if (groupLabel) distinctGroups.add(groupLabel)
    const nameKey = entry.name.trim().toLocaleLowerCase()
    const list = byName.get(nameKey)
    if (list) list.push(entry)
    else byName.set(nameKey, [entry])
  }

  const showGroups = distinctGroups.size > 1
  const out = new Map<string, MoreModelRowDisambiguation>()

  for (const entry of entries) {
    const groupLabel = groupLabels.get(entry.id) ?? ''
    const group = showGroups && groupLabel ? groupLabel : undefined

    const siblings = byName.get(entry.name.trim().toLocaleLowerCase())
    let flySubtitle: string | undefined
    if (siblings && siblings.length > 1) {
      const multiSourceCollision = new Set(siblings.map((s) => s.sourceLabel.trim())).size > 1
      const rawId = entry.rawModelId.trim()
      const idDiffersFromName =
        rawId.length > 0 && rawId.toLocaleLowerCase() !== entry.name.trim().toLocaleLowerCase()
      const src = entry.sourceLabel.trim()
      if (multiSourceCollision) {
        flySubtitle = src
          ? idDiffersFromName
            ? `${src} · ${rawId}`
            : src
          : rawId || groupLabel || undefined
      } else {
        flySubtitle = idDiffersFromName ? rawId : groupLabel || undefined
      }
    }

    if (group || flySubtitle) {
      out.set(entry.id, {
        ...(group ? { group } : {}),
        ...(flySubtitle ? { flySubtitle } : {}),
      })
    }
  }

  return out
}
