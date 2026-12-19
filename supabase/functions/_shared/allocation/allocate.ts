/**
 * Canonical expense allocation engine (architecture §6).
 *
 * One model covers every split method: fixed amounts are taken first, and whatever remains is
 * divided across the pool by weight. All arithmetic is integer (bigint paise, integer-scaled
 * weights), so results are exact and identical in the browser and in Edge Functions.
 *
 * Rounding policy: largest remainder (Hamilton).
 *   R = total − Σ fixed,  W = Σ wᵢ
 *   qᵢ = ⌊R·wᵢ / W⌋, rᵢ = (R·wᵢ) mod W
 *   The leftover R − Σ qᵢ (always < pool size) goes one paisa at a time to members ordered by
 *   rᵢ desc, then sortOrder asc, then memberId asc.
 *
 * Guaranteed: exact total, non-negative lines, every weighted line within one paisa of its exact
 * share, determinism, fixed amounts honoured, and (within one allocation) a strictly larger weight
 * never receives less. NOT guaranteed: stability across edits — the Alabama and population
 * paradoxes can move a share by 1 paisa when the total or other weights change.
 */
import { MAX_AMOUNT_PAISE, scaleDecimal, type Paise } from '../money.ts';
import type {
  AllocationError,
  AllocationLine,
  AllocationResult,
  AllocationSpec,
  AllocationWarning,
  Candidate,
  MemberId,
} from './types.ts';

/** Decimal places accepted for weights, and the integer scale they are converted to. */
export const SHARE_DECIMALS = 4;
export const PERCENT_DECIMALS = 2;
export const PERCENT_TOTAL = 100n * 10n ** BigInt(PERCENT_DECIMALS); // 100.00% → 10000

export interface AllocateOptions {
  maxTotalPaise?: Paise;
}

interface PoolEntry {
  id: MemberId;
  weight: bigint;
  weightText: string;
  sortOrder: number;
}

/** Deterministic member order: sortOrder, then id (byte order). */
export function compareMembers(
  a: { id: MemberId; sortOrder: number },
  b: { id: MemberId; sortOrder: number },
) {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function allocate(
  spec: AllocationSpec,
  candidates: readonly Candidate[],
  options: AllocateOptions = {},
): AllocationResult {
  const maxTotal = options.maxTotalPaise ?? MAX_AMOUNT_PAISE;
  const errors: AllocationError[] = [];
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));

  // 1. Total.
  if (spec.totalPaise <= 0n) {
    errors.push({
      code: 'TOTAL_NOT_POSITIVE',
      field: 'total',
      message: 'Enter an amount greater than zero.',
    });
  } else if (spec.totalPaise > maxTotal) {
    errors.push({
      code: 'TOTAL_TOO_LARGE',
      field: 'total',
      message: 'This amount is above the limit for one expense.',
    });
  }

  // 2. Membership: each member appears once, belongs to the group, and is active.
  const fixedEntries = Object.entries(spec.fixed);
  const poolEntries = Object.entries(spec.pool.weights);
  const fixedIds = fixedEntries.map(([id]) => id);
  const poolIds = poolEntries.map(([id]) => id);
  const seen = new Map<MemberId, string>();
  const assign = (id: MemberId, field: string) => {
    if (seen.has(id)) {
      errors.push({
        code: 'DUPLICATE_ASSIGNMENT',
        field,
        memberId: id,
        message: 'This member is listed in more than one place. Pick fixed, shared or left out.',
      });
      return;
    }
    seen.set(id, field);
    const candidate = byId.get(id);
    if (candidate === undefined) {
      errors.push({
        code: 'UNKNOWN_MEMBER',
        field,
        memberId: id,
        message: 'This person is not a member of the group.',
      });
    } else if (!candidate.active) {
      errors.push({
        code: 'INACTIVE_MEMBER',
        field,
        memberId: id,
        message: 'This member is no longer active.',
      });
    }
  };
  for (const id of fixedIds) assign(id, `fixed.${id}`);
  for (const id of poolIds) assign(id, `pool.${id}`);
  for (const id of spec.excluded) assign(id, 'members');

  for (const candidate of candidates) {
    if (candidate.active && !seen.has(candidate.id)) {
      errors.push({
        code: 'UNASSIGNED_MEMBER',
        field: 'members',
        memberId: candidate.id,
        message: 'Choose whether this member pays a fixed amount, shares the rest, or is left out.',
      });
    }
  }

  if (fixedIds.length + poolIds.length === 0) {
    errors.push({
      code: 'NO_PARTICIPANTS',
      field: 'members',
      message: 'Add at least one member to this expense.',
    });
  }

  // 3. Fixed amounts.
  let fixedTotal = 0n;
  for (const [id, amount] of fixedEntries) {
    if (amount < 0n) {
      errors.push({
        code: 'FIXED_NEGATIVE',
        field: `fixed.${id}`,
        memberId: id,
        message: 'A fixed amount cannot be negative.',
      });
    } else {
      fixedTotal += amount;
    }
  }
  if (spec.totalPaise > 0n && fixedTotal > spec.totalPaise) {
    errors.push({
      code: 'FIXED_EXCEEDS_TOTAL',
      field: 'fixed',
      message: 'Fixed amounts add up to more than the expense total.',
    });
  }

  // 4. Weights.
  const decimals = spec.pool.mode === 'percent' ? PERCENT_DECIMALS : SHARE_DECIMALS;
  const pool: PoolEntry[] = [];
  let weightTotal = 0n;
  for (const [id, text] of poolEntries) {
    const weight = scaleDecimal(text, decimals);
    if (weight === null) {
      errors.push({
        code: 'WEIGHT_INVALID',
        field: `pool.${id}`,
        memberId: id,
        message:
          spec.pool.mode === 'percent'
            ? 'Enter a percentage with up to 2 decimal places.'
            : 'Enter a number of shares with up to 4 decimal places.',
      });
      continue;
    }
    if (weight === 0n) {
      errors.push({
        code: 'WEIGHT_NOT_POSITIVE',
        field: `pool.${id}`,
        memberId: id,
        message: 'Use a value above zero, or leave this member out of the expense.',
      });
      continue;
    }
    weightTotal += weight;
    pool.push({ id, weight, weightText: text.trim(), sortOrder: 0 });
  }
  if (
    spec.pool.mode === 'percent' &&
    poolIds.length > 0 &&
    pool.length === poolIds.length &&
    weightTotal !== PERCENT_TOTAL
  ) {
    errors.push({
      code: 'PERCENT_NOT_100',
      field: 'pool',
      message: 'Percentages must add up to exactly 100%.',
    });
  }

  const remainder = spec.totalPaise - fixedTotal;
  if (spec.totalPaise > 0n && remainder > 0n && poolIds.length === 0) {
    errors.push({
      code: 'NO_POOL_FOR_REMAINDER',
      field: 'pool',
      message: 'Fixed amounts leave money unassigned. Add members to share the rest, or adjust the amounts.',
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  // Validation guarantees every member below is a known, active candidate.
  const sortOrderOf = new Map(candidates.map((candidate) => [candidate.id, candidate.sortOrder]));
  const withOrder = <T extends { id: MemberId }>(item: T) => ({
    ...item,
    sortOrder: sortOrderOf.get(item.id) as number,
  });

  // 5. Distribute.
  const warnings: AllocationWarning[] = [];
  if (remainder === 0n && pool.length > 0) {
    warnings.push({
      code: 'POOL_GETS_NOTHING',
      message: 'Fixed amounts cover the whole total, so members sharing the rest pay nothing.',
    });
  }

  const lines: AllocationLine[] = fixedEntries.map(([id, amount]) => ({
    memberId: id,
    amountPaise: amount,
    kind: 'fixed',
  }));
  lines.push(...distribute(remainder, pool.map(withOrder)));
  lines.sort((a, b) => compareMembers(withOrder({ id: a.memberId }), withOrder({ id: b.memberId })));
  return { ok: true, lines, warnings };
}

/** Largest-remainder distribution of `remainder` paise across a validated, non-empty-weight pool. */
function distribute(remainder: Paise, pool: readonly PoolEntry[]): AllocationLine[] {
  if (pool.length === 0) return [];
  const weightTotal = pool.reduce((sum, entry) => sum + entry.weight, 0n);
  const parts = pool.map((entry) => {
    const numerator = remainder * entry.weight;
    return { entry, quotient: numerator / weightTotal, fraction: numerator % weightTotal };
  });
  let leftover = remainder - parts.reduce((sum, part) => sum + part.quotient, 0n);

  const ranked = [...parts].sort((a, b) => {
    if (a.fraction !== b.fraction) return a.fraction > b.fraction ? -1 : 1;
    return compareMembers(a.entry, b.entry);
  });
  for (const part of ranked) {
    if (leftover === 0n) break;
    part.quotient += 1n;
    leftover -= 1n;
  }

  return parts.map((part) => ({
    memberId: part.entry.id,
    amountPaise: part.quotient,
    kind: 'weighted' as const,
    weight: part.entry.weightText,
  }));
}
