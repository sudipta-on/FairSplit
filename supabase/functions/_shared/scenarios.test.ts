/**
 * End-to-end money flows using only the shared modules, written as the product owner described them:
 *  - whoever paid for an expense is credited in their balance;
 *  - in collector mode, payments default to the group's collector but can be sent to someone else
 *    manually, and balances settle accordingly.
 */
import { allocate } from './allocation/allocate.ts';
import { equalSplit, fixedSplit } from './allocation/presets.ts';
import type { Candidate } from './allocation/types.ts';
import {
  balancesFrom,
  expensePosting,
  paymentPosting,
  reversalOf,
  type LedgerEntry,
} from './ledger/ledger.ts';
import {
  suggestPayment,
  suggestTransfers,
  type MemberBalance,
  type SettlementMode,
} from './settlement/settlement.ts';

const flat: Candidate[] = ['priya', 'arjun', 'kavya', 'rahul'].map((id, sortOrder) => ({
  id,
  sortOrder,
  active: true,
}));
const everyone = flat.map((member) => member.id);

function addExpense(ledger: LedgerEntry[][], paidBy: string, spec: Parameters<typeof allocate>[0]) {
  const result = allocate(spec, flat);
  if (!result.ok) throw new Error(result.errors.map((error) => error.code).join());
  const posting = expensePosting(paidBy, spec.totalPaise, result.lines);
  ledger.push(posting);
  return posting;
}

function balanceList(ledger: LedgerEntry[][]): MemberBalance[] {
  const map = balancesFrom(ledger);
  return flat.map((member) => ({
    memberId: member.id,
    balancePaise: map.get(member.id) ?? 0n,
    sortOrder: member.sortOrder,
  }));
}

const rupees = (list: MemberBalance[]) =>
  Object.fromEntries(list.map((balance) => [balance.memberId, Number(balance.balancePaise) / 100]));

describe('the person who paid is credited', () => {
  it('a month of expenses paid by different members', () => {
    const ledger: LedgerEntry[][] = [];
    addExpense(ledger, 'priya', equalSplit(240000n, everyone, flat)); // groceries ₹2,400, Priya paid
    addExpense(ledger, 'arjun', equalSplit(89900n, everyone, flat)); // Wi-Fi ₹899, Arjun paid
    addExpense(ledger, 'kavya', fixedSplit(150000n, { kavya: 60000n }, ['priya', 'arjun', 'rahul'], flat)); // ₹1,500, Kavya ₹600 fixed

    expect(rupees(balanceList(ledger))).toEqual({
      priya: 2400 - 600 - 224.75 - 300, // paid 2400; shares 600 + 224.75 + 300
      arjun: 899 - 600 - 224.75 - 300,
      kavya: 1500 - 600 - 224.75 - 600,
      rahul: -600 - 224.75 - 300,
    });
    expect(balanceList(ledger).reduce((sum, balance) => sum + balance.balancePaise, 0n)).toBe(0n);
  });

  it('changing who paid (edit = reverse + repost) moves the credit to the new payer', () => {
    const ledger: LedgerEntry[][] = [];
    const original = addExpense(ledger, 'priya', equalSplit(100000n, everyone, flat));
    ledger.push(reversalOf(original));
    addExpense(ledger, 'rahul', equalSplit(100000n, everyone, flat));
    expect(rupees(balanceList(ledger))).toEqual({ priya: -250, arjun: -250, kavya: -250, rahul: 750 });
  });
});

describe('collector mode: default collector, manual override', () => {
  const mode: SettlementMode = { mode: 'collector', collectorId: 'kavya' };

  it('pays the default collector, then settles everything through them', () => {
    const ledger: LedgerEntry[][] = [];
    addExpense(ledger, 'priya', equalSplit(100000n, everyone, flat)); // Priya +750, others −250

    // Arjun opens "Record payment": recipient defaults to the collector, Kavya.
    const suggestion = suggestPayment('arjun', balanceList(ledger), mode);
    expect(suggestion).toEqual({ toMemberId: 'kavya', amountPaise: 25000n });
    ledger.push(paymentPosting('arjun', suggestion?.toMemberId ?? '', suggestion?.amountPaise ?? 0n));

    expect(rupees(balanceList(ledger))).toEqual({ priya: 750, arjun: 0, kavya: -500, rahul: -250 });
    // Kavya now holds Arjun's ₹250 and owes her own ₹250: she should pass ₹500 on to Priya.
    expect(suggestTransfers(balanceList(ledger), mode)).toEqual([
      { fromMemberId: 'kavya', toMemberId: 'priya', amountPaise: 75000n },
      { fromMemberId: 'rahul', toMemberId: 'kavya', amountPaise: 25000n },
    ]);
  });

  it('a manually chosen recipient is settled from balances just the same', () => {
    const ledger: LedgerEntry[][] = [];
    addExpense(ledger, 'priya', equalSplit(100000n, everyone, flat));

    // Rahul pays Priya directly instead of the collector.
    ledger.push(paymentPosting('rahul', 'priya', 25000n));
    expect(rupees(balanceList(ledger))).toEqual({ priya: 500, arjun: -250, kavya: -250, rahul: 0 });

    // Suggestions adapt: Rahul has nothing left to pay; the collector still gathers the rest.
    expect(suggestPayment('rahul', balanceList(ledger), mode)).toBeNull();
    expect(suggestTransfers(balanceList(ledger), mode)).toEqual([
      { fromMemberId: 'kavya', toMemberId: 'priya', amountPaise: 50000n },
      { fromMemberId: 'arjun', toMemberId: 'kavya', amountPaise: 25000n },
    ]);
  });

  it('changing the group’s collector only changes future suggestions, never balances', () => {
    const ledger: LedgerEntry[][] = [];
    addExpense(ledger, 'priya', equalSplit(100000n, everyone, flat));
    ledger.push(paymentPosting('arjun', 'kavya', 25000n)); // paid the old collector
    const before = balanceList(ledger);

    const withNewCollector = suggestTransfers(before, { mode: 'collector', collectorId: 'rahul' });
    expect(balanceList(ledger)).toEqual(before);
    expect(withNewCollector).toEqual([
      { fromMemberId: 'rahul', toMemberId: 'priya', amountPaise: 75000n },
      { fromMemberId: 'kavya', toMemberId: 'rahul', amountPaise: 50000n },
    ]);
  });

  it('after every suggested payment is made, all balances are zero', () => {
    const ledger: LedgerEntry[][] = [];
    addExpense(ledger, 'priya', equalSplit(240000n, everyone, flat));
    addExpense(ledger, 'arjun', equalSplit(89900n, ['arjun', 'kavya', 'rahul'], flat));
    ledger.push(paymentPosting('rahul', 'priya', 10000n)); // a manual partial payment
    for (const transfer of suggestTransfers(balanceList(ledger), mode)) {
      ledger.push(paymentPosting(transfer.fromMemberId, transfer.toMemberId, transfer.amountPaise));
    }
    expect(balanceList(ledger).every((balance) => balance.balancePaise === 0n)).toBe(true);
  });
});
