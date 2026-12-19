import { describe, expect, it } from 'vitest';
import { buildSplit, defaultSplit } from './split';

describe('defaultSplit', () => {
  it('is an equal split when every ratio is the same', () => {
    const s = defaultSplit([
      { id: 'a', defaultShare: '1' },
      { id: 'b', defaultShare: '1' },
    ]);
    expect(s.mode).toBe('equal');
    expect(s.included).toEqual(['a', 'b']);
  });
  it('uses the ratios as shares otherwise, and splits by them', () => {
    const members = [
      { id: 'a', defaultShare: '2' },
      { id: 'b', defaultShare: '1' },
      { id: 'c', defaultShare: '1' },
    ];
    const s = defaultSplit(members);
    expect(s.mode).toBe('shares');
    expect(s.shares).toEqual({ a: '2', b: '1', c: '1' });
    const result = buildSplit(100000n, s, ['a', 'b', 'c']);
    expect(result.ok && result.lines.map((l) => l.amountPaise)).toEqual([50000n, 25000n, 25000n]);
  });
});
