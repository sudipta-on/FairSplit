import { describe, expect, it } from 'vitest';
import { groupRequestEmail, moderatorInviteEmail, requestUpdateEmail } from './templates.ts';

describe('email templates', () => {
  it('escapes values people typed', () => {
    const mail = groupRequestEmail({
      reference: 'REF1',
      fullName: '<script>alert(1)</script>',
      email: 'a@example.com',
      groupName: 'Flat "4B" & co',
      message: null,
      adminUrl: null,
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).toContain('Flat &quot;4B&quot; &amp; co');
    expect(mail.replyTo).toBe('a@example.com');
    // No button without a link to point it at.
    expect(mail.html).not.toContain('Review request');
  });

  it('shows the temporary password only when one was set', () => {
    const base = {
      moderatorName: 'Mod',
      groupName: 'G',
      groupCode: 'CODE',
      email: 'm@example.com',
      signInUrl: 'https://app.example/?signin=staff',
    };
    const withPassword = moderatorInviteEmail({ ...base, password: 'Pw-123' });
    expect(withPassword.html).toContain('Temporary password');
    expect(withPassword.text).toContain('Pw-123');
    expect(withPassword.html).toContain('href="https://app.example/?signin=staff"');

    const without = moderatorInviteEmail({ ...base, password: null });
    expect(without.html).not.toContain('Temporary password');
    expect(without.text).toContain('password you already use');
  });

  it('words a declined request differently from a question', () => {
    const data = { fullName: 'R', groupName: 'G', reference: 'X', note: 'Why?' };
    expect(requestUpdateEmail({ ...data, status: 'rejected' }).subject).toMatch(/declined/);
    const question = requestUpdateEmail({ ...data, status: 'needs_info' });
    expect(question.subject).toMatch(/More details/);
    expect(question.html).toContain('Question from the administrator');
  });
});
