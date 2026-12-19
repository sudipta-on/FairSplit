/**
 * The same MPIN rules the database enforces (private.pin_problem), checked first so people see the
 * problem before anything is sent. The server checks again; this is only for feedback.
 */
export function pinProblem(pin: string): string | undefined {
  if (!/^\d{6}$/.test(pin)) return 'An MPIN is exactly 6 digits.';
  if (/^(.)\1{5}$/.test(pin) || /^(..)\1\1$/.test(pin) || /^(...)\1$/.test(pin))
    return 'That MPIN is too easy to guess. Avoid repeated digits or patterns.';
  let ascending = true;
  let descending = true;
  for (let i = 1; i < 6; i += 1) {
    const a = pin.charCodeAt(i - 1);
    const b = pin.charCodeAt(i);
    if ((b - a + 10) % 10 !== 1) ascending = false;
    if ((a - b + 10) % 10 !== 1) descending = false;
  }
  if (ascending || descending) return 'That MPIN is too easy to guess. Avoid runs like 123456.';
  return undefined;
}
