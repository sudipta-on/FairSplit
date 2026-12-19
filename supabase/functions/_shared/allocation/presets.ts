/**
 * The four split methods people choose in the UI. Each one only builds an AllocationSpec;
 * the single engine in allocate.ts does the arithmetic.
 */
import type { Paise } from '../money.ts';
import type { AllocationSpec, Candidate, MemberId, PoolMode } from './types.ts';

export type SplitMethod = 'equal' | 'ratio' | 'fixed' | 'hybrid';

/** Active candidates who are not in `included`: they are explicitly left out. */
export function excludedFrom(candidates: readonly Candidate[], included: Iterable<MemberId>): MemberId[] {
  const inSet = new Set(included);
  return candidates
    .filter((candidate) => candidate.active && !inSet.has(candidate.id))
    .map((candidate) => candidate.id);
}

/** Everyone in `participants` pays the same (to the paisa). */
export function equalSplit(
  totalPaise: Paise,
  participants: readonly MemberId[],
  candidates: readonly Candidate[],
): AllocationSpec {
  return {
    totalPaise,
    fixed: {},
    pool: { mode: 'shares', weights: Object.fromEntries(participants.map((id) => [id, '1'])) },
    excluded: excludedFrom(candidates, participants),
  };
}

/** Split by percentages (must total 100) or by shares (e.g. 2 : 1 : 1). */
export function ratioSplit(
  totalPaise: Paise,
  weights: Readonly<Record<MemberId, string>>,
  mode: PoolMode,
  candidates: readonly Candidate[],
): AllocationSpec {
  return {
    totalPaise,
    fixed: {},
    pool: { mode, weights: { ...weights } },
    excluded: excludedFrom(candidates, Object.keys(weights)),
  };
}

/** Some members pay exact amounts; `sharers` split what remains equally. */
export function fixedSplit(
  totalPaise: Paise,
  fixed: Readonly<Record<MemberId, Paise>>,
  sharers: readonly MemberId[],
  candidates: readonly Candidate[],
): AllocationSpec {
  return {
    totalPaise,
    fixed: { ...fixed },
    pool: { mode: 'shares', weights: Object.fromEntries(sharers.map((id) => [id, '1'])) },
    excluded: excludedFrom(candidates, [...Object.keys(fixed), ...sharers]),
  };
}

/** Some members pay exact amounts; the rest is split by percentages or shares. */
export function hybridSplit(
  totalPaise: Paise,
  fixed: Readonly<Record<MemberId, Paise>>,
  weights: Readonly<Record<MemberId, string>>,
  mode: PoolMode,
  candidates: readonly Candidate[],
): AllocationSpec {
  return {
    totalPaise,
    fixed: { ...fixed },
    pool: { mode, weights: { ...weights } },
    excluded: excludedFrom(candidates, [...Object.keys(fixed), ...Object.keys(weights)]),
  };
}

/** The label stored with an expense (expenses.allocation_method), derived from its spec. */
export function detectMethod(spec: AllocationSpec): SplitMethod {
  const hasFixed = Object.keys(spec.fixed).length > 0;
  const weights = Object.values(spec.pool.weights);
  const equalShares = spec.pool.mode === 'shares' && weights.every((weight) => weight.trim() === '1');
  if (!hasFixed) return equalShares ? 'equal' : 'ratio';
  return equalShares ? 'fixed' : 'hybrid';
}
