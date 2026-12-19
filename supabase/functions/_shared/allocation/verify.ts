/**
 * Independent check of a finished allocation against its spec. It never re-runs the rounding;
 * it only checks properties every correct answer must have. The database applies the same checks
 * in api.post_expense (architecture §6.5), so a bug in the engine can never reach the ledger.
 */
import { scaleDecimal } from '../money.ts';
import { PERCENT_DECIMALS, SHARE_DECIMALS } from './allocate.ts';
import type { AllocationLine, AllocationSpec } from './types.ts';

export type VerificationProblem =
  | 'SUM_MISMATCH'
  | 'NEGATIVE_LINE'
  | 'DUPLICATE_LINE'
  | 'FIXED_MISMATCH'
  | 'POOL_MISMATCH'
  | 'EXCLUDED_HAS_LINE'
  | 'OUTSIDE_QUOTA';

export function verifyAllocation(
  spec: AllocationSpec,
  lines: readonly AllocationLine[],
): VerificationProblem[] {
  const problems = new Set<VerificationProblem>();
  const byMember = new Map<string, AllocationLine>();
  let sum = 0n;
  for (const line of lines) {
    if (byMember.has(line.memberId)) problems.add('DUPLICATE_LINE');
    byMember.set(line.memberId, line);
    if (line.amountPaise < 0n) problems.add('NEGATIVE_LINE');
    sum += line.amountPaise;
  }
  if (sum !== spec.totalPaise) problems.add('SUM_MISMATCH');

  for (const id of spec.excluded) if (byMember.has(id)) problems.add('EXCLUDED_HAS_LINE');

  let fixedTotal = 0n;
  for (const [id, amount] of Object.entries(spec.fixed)) {
    fixedTotal += amount;
    const line = byMember.get(id);
    if (line?.kind !== 'fixed' || line.amountPaise !== amount) problems.add('FIXED_MISMATCH');
  }

  const decimals = spec.pool.mode === 'percent' ? PERCENT_DECIMALS : SHARE_DECIMALS;
  const weights = Object.entries(spec.pool.weights).map(
    ([id, text]) => [id, scaleDecimal(text, decimals) ?? 0n] as const,
  );
  const weightTotal = weights.reduce((total, [, weight]) => total + weight, 0n);
  const remainder = spec.totalPaise - fixedTotal;
  const weightedLines = lines.filter((line) => line.kind === 'weighted');
  if (weightedLines.length !== weights.length) problems.add('POOL_MISMATCH');

  for (const [id, weight] of weights) {
    const line = byMember.get(id);
    if (line?.kind !== 'weighted') {
      problems.add('POOL_MISMATCH');
      continue;
    }
    // |aᵢ·W − R·wᵢ| < W  ⇔  aᵢ is the floor or ceiling of the exact share R·wᵢ/W.
    const gap = line.amountPaise * weightTotal - remainder * weight;
    if ((gap < 0n ? -gap : gap) >= weightTotal) problems.add('OUTSIDE_QUOTA');
  }
  return [...problems];
}
