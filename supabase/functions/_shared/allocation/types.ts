import type { Paise } from '../money.ts';

export type MemberId = string;

/** A group member who could take part in an expense. Supplied by the server, never by the client. */
export interface Candidate {
  id: MemberId;
  /** Stable per-group order; breaks rounding ties deterministically. */
  sortOrder: number;
  active: boolean;
}

export type PoolMode = 'shares' | 'percent';

/**
 * Engine input. Every active candidate must appear in exactly one of `fixed`, `pool` or `excluded`.
 * - fixed:    members who pay an exact amount.
 * - pool:     members who split whatever remains, by weight.
 *             'shares'  → any positive weights (up to 4 decimals), normalised: "1", "1", "2".
 *             'percent' → percentages (up to 2 decimals) that must total exactly 100.
 * - excluded: members deliberately left out (e.g. the moderator who didn't eat the meal).
 */
export interface AllocationSpec {
  totalPaise: Paise;
  fixed: Readonly<Record<MemberId, Paise>>;
  pool: { mode: PoolMode; weights: Readonly<Record<MemberId, string>> };
  excluded: readonly MemberId[];
}

export interface AllocationLine {
  memberId: MemberId;
  amountPaise: Paise;
  kind: 'fixed' | 'weighted';
  /** The weight as entered, for weighted lines. */
  weight?: string;
}

export type AllocationErrorCode =
  | 'TOTAL_NOT_POSITIVE'
  | 'TOTAL_TOO_LARGE'
  | 'NO_PARTICIPANTS'
  | 'UNKNOWN_MEMBER'
  | 'INACTIVE_MEMBER'
  | 'DUPLICATE_ASSIGNMENT'
  | 'UNASSIGNED_MEMBER'
  | 'FIXED_NEGATIVE'
  | 'FIXED_EXCEEDS_TOTAL'
  | 'NO_POOL_FOR_REMAINDER'
  | 'WEIGHT_INVALID'
  | 'WEIGHT_NOT_POSITIVE'
  | 'PERCENT_NOT_100';

export interface AllocationError {
  code: AllocationErrorCode;
  /** Form field the error belongs to: 'total', 'fixed.<id>', 'pool.<id>', 'pool', 'members'. */
  field: string;
  memberId?: MemberId;
  message: string;
}

export type AllocationWarningCode = 'POOL_GETS_NOTHING';

export interface AllocationWarning {
  code: AllocationWarningCode;
  message: string;
}

export type AllocationResult =
  | { ok: true; lines: AllocationLine[]; warnings: AllocationWarning[] }
  | { ok: false; errors: AllocationError[] };
