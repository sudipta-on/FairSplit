/**
 * Property-based tests for the guarantees in architecture §6.4, plus proofs that the documented
 * non-guarantees (Alabama and population paradoxes) really occur, so nobody "fixes" them by accident.
 */
import * as fc from 'fast-check';
import { scaleDecimal } from '../money.ts';
import { allocate, PERCENT_DECIMALS, SHARE_DECIMALS } from './allocate.ts';
import type { AllocationLine, AllocationSpec, Candidate } from './types.ts';
import { verifyAllocation } from './verify.ts';

// FC_RUNS lets a quick local run use fewer cases; CI uses the full 100,000.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.FC_RUNS ?? 100_000);
const MAX_TOTAL = 10_00_000_00n;

type Role = 'fixed' | 'pool' | 'excluded';

interface Scenario {
  spec: AllocationSpec;
  candidates: Candidate[];
}

/** Random but always-valid allocation problems. */
const scenarioArb: fc.Arbitrary<Scenario> = fc
  .record({
    size: fc.integer({ min: 1, max: 9 }),
    total: fc.bigInt({ min: 1n, max: MAX_TOTAL }),
    mode: fc.constantFrom<'shares' | 'percent'>('shares', 'percent'),
    seed: fc.array(
      fc.tuple(
        fc.constantFrom<Role>('fixed', 'pool', 'pool', 'excluded'),
        fc.integer({ min: 1, max: 50_000 }),
        fc.nat(9),
      ),
      {
        minLength: 9,
        maxLength: 9,
      },
    ),
    sortOrders: fc.shuffledSubarray([0, 1, 2, 3, 4, 5, 6, 7, 8], { minLength: 9, maxLength: 9 }),
  })
  .map(({ size, total, mode, seed, sortOrders }) => {
    const candidates: Candidate[] = Array.from({ length: size }, (_, index) => ({
      id: `m${String(index)}`,
      sortOrder: sortOrders[index] ?? index,
      active: true,
    }));
    const roles = candidates.map((_, index) => seed[index]?.[0] ?? 'pool');
    // Guarantee a pool member so any remainder has somewhere to go.
    if (!roles.includes('pool')) roles[0] = 'pool';
    const fixedIds = candidates
      .filter((_, index) => roles[index] === 'fixed')
      .map((candidate) => candidate.id);
    const poolIds = candidates.filter((_, index) => roles[index] === 'pool').map((candidate) => candidate.id);
    const excluded = candidates
      .filter((_, index) => roles[index] === 'excluded')
      .map((candidate) => candidate.id);

    // Fixed amounts: each at most total / (k + 1), so their sum never exceeds the total.
    const fixed: Record<string, bigint> = {};
    fixedIds.forEach((id, index) => {
      const cap = total / BigInt(fixedIds.length + 1);
      fixed[id] = cap === 0n ? 0n : (BigInt(seed[index]?.[1] ?? 1) * 7919n) % (cap + 1n);
    });

    const weights: Record<string, string> = {};
    if (mode === 'percent') {
      // Positive basis points summing to exactly 10000.
      const raw = poolIds.map((_, index) => BigInt(seed[index]?.[1] ?? 1));
      const rawTotal = raw.reduce((sum, value) => sum + value, 0n);
      const budget = 10000n - BigInt(poolIds.length);
      const bp = raw.map((value) => 1n + (value * budget) / rawTotal);
      const firstBp = bp[0] ?? 0n;
      bp[0] = firstBp + 10000n - bp.reduce((sum, value) => sum + value, 0n);
      poolIds.forEach((id, index) => {
        const value = bp[index] ?? 0n;
        weights[id] = `${(value / 100n).toString()}.${(value % 100n).toString().padStart(2, '0')}`;
      });
    } else {
      poolIds.forEach((id, index) => {
        const value = seed[index]?.[1] ?? 1;
        const decimals = seed[index]?.[2] ?? 0;
        // Mix whole and fractional shares, e.g. "3", "1.5", "0.0007".
        weights[id] =
          decimals % 3 === 0 ? String((value % 9) + 1) : (value / 10 ** (decimals % 5)).toFixed(decimals % 5);
      });
    }
    return { spec: { totalPaise: total, fixed, pool: { mode, weights }, excluded }, candidates };
  });

function mustAllocate({ spec, candidates }: Scenario): AllocationLine[] {
  const result = allocate(spec, candidates);
  if (!result.ok) throw new Error(`Generator produced an invalid spec: ${JSON.stringify(result.errors)}`);
  return result.lines;
}

const params = { numRuns: RUNS };
/** 100,000 cases take a few seconds here and several times that on a shared CI runner. */
const PROPERTY_TIMEOUT = 120_000;

describe('allocation guarantees (property-based)', () => {
  it(
    'exactness, non-negativity, quota, fixed fidelity, exclusion — checked by the independent verifier',
    async () => {
      await fc.assert(
        fc.property(scenarioArb, (scenario) => {
          expect(verifyAllocation(scenario.spec, mustAllocate(scenario))).toEqual([]);
        }),
        params,
      );
    },
    PROPERTY_TIMEOUT,
  );

  it(
    'is deterministic regardless of key, array or candidate order',
    async () => {
      await fc.assert(
        fc.property(scenarioArb, fc.integer(), (scenario, salt) => {
          // Seeded Fisher–Yates shuffle (deterministic per generated salt, so failures replay).
          let state = salt >>> 0 || 1;
          const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);
          const shuffle = <T>(items: readonly T[]): T[] => {
            const out = [...items];
            for (let i = out.length - 1; i > 0; i--) {
              const j = next() % (i + 1);
              [out[i], out[j]] = [out[j] as T, out[i] as T];
            }
            return out;
          };
          const reordered: Scenario = {
            candidates: shuffle(scenario.candidates),
            spec: {
              ...scenario.spec,
              fixed: Object.fromEntries(shuffle(Object.entries(scenario.spec.fixed))),
              pool: {
                ...scenario.spec.pool,
                weights: Object.fromEntries(shuffle(Object.entries(scenario.spec.pool.weights))),
              },
              excluded: shuffle(scenario.spec.excluded),
            },
          };
          expect(mustAllocate(reordered)).toEqual(mustAllocate(scenario));
        }),
        { numRuns: Math.min(RUNS, 20_000) },
      );
    },
    PROPERTY_TIMEOUT,
  );

  it(
    'within one allocation, a strictly larger weight never receives less',
    async () => {
      await fc.assert(
        fc.property(scenarioArb, (scenario) => {
          const decimals = scenario.spec.pool.mode === 'percent' ? PERCENT_DECIMALS : SHARE_DECIMALS;
          const weighted = mustAllocate(scenario)
            .filter((line) => line.kind === 'weighted')
            .map((line) => ({
              amount: line.amountPaise,
              weight: scaleDecimal(line.weight ?? '', decimals) ?? 0n,
            }));
          // Plain comparisons, not one expect() per pair: with 100,000 cases those calls alone took
          // longer than the time limit on CI's runners.
          for (const a of weighted) {
            for (const b of weighted) {
              if (a.weight > b.weight && a.amount < b.amount)
                throw new Error(`weight ${String(a.weight)} got ${String(a.amount)} < ${String(b.amount)}`);
            }
          }
        }),
        params,
      );
    },
    PROPERTY_TIMEOUT,
  );

  it(
    'equal weights differ by at most one paisa',
    async () => {
      await fc.assert(
        fc.property(
          fc.bigInt({ min: 1n, max: MAX_TOTAL }),
          fc.integer({ min: 1, max: 12 }),
          (total, size) => {
            const candidates = Array.from({ length: size }, (_, index) => ({
              id: `m${String(index)}`,
              sortOrder: index,
              active: true,
            }));
            const lines = mustAllocate({
              candidates,
              spec: {
                totalPaise: total,
                fixed: {},
                pool: {
                  mode: 'shares',
                  weights: Object.fromEntries(candidates.map((candidate) => [candidate.id, '1'])),
                },
                excluded: [],
              },
            });
            const amounts = lines.map((line) => line.amountPaise);
            const max = amounts.reduce((a, b) => (a > b ? a : b));
            const min = amounts.reduce((a, b) => (a < b ? a : b));
            expect(max - min <= 1n).toBe(true);
          },
        ),
        params,
      );
    },
    PROPERTY_TIMEOUT,
  );
});

describe('documented non-guarantees (these paradoxes are expected)', () => {
  const three = ['A', 'B', 'C'].map((id, index) => ({ id, sortOrder: index, active: true }));
  const shareOf = (total: bigint, weights: Record<string, string>, id: string) => {
    const result = allocate(
      { totalPaise: total, fixed: {}, pool: { mode: 'shares', weights }, excluded: [] },
      three,
    );
    if (!result.ok) throw new Error('unexpected');
    return result.lines.find((line) => line.memberId === id)?.amountPaise ?? -1n;
  };

  it('Alabama paradox: raising the total can lower one share by a paisa', () => {
    let found: string | null = null;
    search: for (let a = 1; a <= 12; a++) {
      for (let b = 1; b <= 12; b++) {
        for (let total = 1n; total <= 60n; total++) {
          const weights = { A: String(a), B: String(b), C: '1' };
          for (const id of ['A', 'B', 'C']) {
            if (shareOf(total + 1n, weights, id) < shareOf(total, weights, id)) {
              found = `weights ${String(a)}:${String(b)}:1, total ${total.toString()}→${(total + 1n).toString()}, member ${id}`;
              break search;
            }
          }
        }
      }
    }
    expect(found).not.toBeNull();
  });

  it('population paradox: raising one weight can lower that member’s share by a paisa', () => {
    let found: string | null = null;
    search: for (let total = 2n; total <= 40n; total++) {
      for (let a = 1; a <= 10; a++) {
        for (let b = 1; b <= 10; b++) {
          for (let c = 1; c <= 10; c++) {
            // A's weight goes up by 1, B's goes up by more, C is unchanged.
            const before = shareOf(total, { A: String(a), B: String(b), C: String(c) }, 'A');
            const after = shareOf(total, { A: String(a + 1), B: String(b * 3), C: String(c) }, 'A');
            if (after < before) {
              found = `total ${total.toString()}, A ${String(a)}→${String(a + 1)}, B ${String(b)}→${String(b * 3)}, C ${String(c)}`;
              break search;
            }
          }
        }
      }
    }
    expect(found).not.toBeNull();
  });
});
