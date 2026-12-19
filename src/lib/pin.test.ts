import { describe, expect, it } from 'vitest';
import { pinProblem } from './pin';

describe('pinProblem', () => {
  it('accepts an ordinary 6-digit MPIN', () => {
    expect(pinProblem('482915')).toBeUndefined();
    expect(pinProblem('190827')).toBeUndefined();
  });
  it('needs exactly six digits', () => {
    expect(pinProblem('12345')).toMatch(/6 digits/);
    expect(pinProblem('1234567')).toMatch(/6 digits/);
    expect(pinProblem('12a456')).toMatch(/6 digits/);
  });
  it('rejects repeats and patterns', () => {
    for (const pin of ['111111', '121212', '123123', '907907']) expect(pinProblem(pin)).toMatch(/guess/);
  });
  it('rejects runs up or down, wrapping past 9', () => {
    for (const pin of ['123456', '654321', '789012', '210987']) expect(pinProblem(pin)).toMatch(/runs/);
  });
});
