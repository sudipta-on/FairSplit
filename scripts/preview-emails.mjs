/**
 * Writes every email template to email-previews/<name>.html (and .txt) with sample data,
 * so you can open them in a browser while editing supabase/functions/_mail/templates.ts.
 *
 *   npm run email:preview
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  emailVerifyEmail,
  groupRequestEmail,
  memberInviteEmail,
  moderatorInviteEmail,
  requestApprovedEmail,
  requestUpdateEmail,
} from '../supabase/functions/_mail/templates.ts';

const out = join(process.cwd(), 'email-previews');
mkdirSync(out, { recursive: true });

/** @type {Record<string, import('../supabase/functions/_mail/templates.ts').Rendered>} */
const samples = {
  'email-verify': emailVerifyEmail({ name: 'Riya', code: '482915' }),
  'group-request': groupRequestEmail({
    reference: 'A1B2C3D4',
    fullName: 'Hostel block C rep',
    email: 'rep@example.com',
    groupName: 'Block C mess',
    message:
      'We are 14 students sharing mess and grocery costs this semester.\nWe need one place to track it.',
    adminUrl: 'https://fairsplit.example/admin/requests',
  }),
  'request-needs-info': requestUpdateEmail({
    status: 'needs_info',
    fullName: 'Hostel block C rep',
    groupName: 'Block C mess',
    reference: 'A1B2C3D4',
    note: 'Who will be the moderator for this group?',
  }),
  'request-declined': requestUpdateEmail({
    status: 'rejected',
    fullName: 'Hostel block C rep',
    groupName: 'Block C mess',
    reference: 'A1B2C3D4',
    note: 'A group with this name already exists for your hostel.',
  }),
  'request-approved': requestApprovedEmail({
    fullName: 'Hostel block C rep',
    groupName: 'Block C mess',
    moderatorName: 'Mess secretary',
    groupCode: 'BLKC-7Q2M',
    reference: 'A1B2C3D4',
  }),
  'moderator-invite': moderatorInviteEmail({
    moderatorName: 'Mess secretary',
    groupName: 'Block C mess',
    groupCode: 'BLKC-7Q2M',
    email: 'secretary@example.com',
    password: 'Sample-Only-9xQ2',
    signInUrl: 'https://fairsplit.example/?signin=staff',
  }),
  'moderator-invite-existing-account': moderatorInviteEmail({
    moderatorName: 'Mess secretary',
    groupName: 'Block C mess',
    groupCode: 'BLKC-7Q2M',
    email: 'secretary@example.com',
    password: null,
    signInUrl: null,
  }),
  'member-invite': memberInviteEmail({
    memberName: 'Flatmate',
    moderatorName: 'Mess secretary',
    groupName: 'Block C mess',
    username: 'flatmate42',
    pin: '000000',
    reset: false,
    signInUrl: 'https://fairsplit.example/?signin=member',
  }),
  'member-pin-reset': memberInviteEmail({
    memberName: 'Flatmate',
    moderatorName: 'Mess secretary',
    groupName: 'Block C mess',
    username: 'flatmate42',
    pin: '000000',
    reset: true,
    signInUrl: 'https://fairsplit.example/?signin=member',
  }),
};

for (const [name, mail] of Object.entries(samples)) {
  writeFileSync(join(out, `${name}.html`), mail.html);
  writeFileSync(join(out, `${name}.txt`), `Subject: ${mail.subject}\n\n${mail.text}\n`);
}
console.log(`Wrote ${String(Object.keys(samples).length)} previews to ${out}`);
