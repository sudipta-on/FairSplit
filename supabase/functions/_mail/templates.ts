/**
 * FairSplit email templates: edit the wording and design here.
 *
 * Pure functions (no database, no Deno APIs), so they can be unit-tested and previewed locally:
 *   npm run email:preview   (scripts/preview-emails.mjs) writes one HTML file per template to email-previews/
 *
 * Every value that came from a person (names, group names, notes) is escaped before it goes into
 * HTML. The layout is table-based with inline styles because many mail apps (Gmail, Outlook)
 * ignore <style> blocks and modern CSS layout.
 */

export interface Rendered {
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

const colors = {
  page: '#f2f5f4',
  card: '#ffffff',
  border: '#d9e3e0',
  ink: '#102120',
  muted: '#4c605d',
  subtle: '#7b8c89',
  accent: '#0b6e79',
  accentSoft: '#e6f3f3',
  warn: '#9a5b00',
  warnSoft: '#fdf4e1',
};

const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

/** A labelled box for the one thing the reader must notice (a password, a note from the admin). */
interface Callout {
  label: string;
  /** Already-escaped HTML. */
  body: string;
  tone?: 'accent' | 'warn';
  monospace?: boolean;
}

interface LayoutInput {
  /** Hidden preview line shown next to the subject in the inbox list. */
  preheader: string;
  /** Plain text; escaped here. */
  heading: string;
  /** Already-escaped HTML paragraphs. */
  paragraphs: string[];
  /** Label → already-escaped value. */
  details?: [string, string][];
  callout?: Callout;
  button?: { label: string; url: string };
  /** Small print under the button, already escaped. */
  note?: string;
  /** Why the reader got this email. */
  reason: string;
}

function detailsTable(rows: [string, string][]) {
  const cells = rows
    .map(
      ([label, value], i) => `<tr>
<td style="padding:11px 0;${i ? `border-top:1px solid ${colors.border};` : ''}color:${colors.muted};font-size:14px;width:38%;vertical-align:top">${label}</td>
<td style="padding:11px 0;${i ? `border-top:1px solid ${colors.border};` : ''}color:${colors.ink};font-size:14px;font-weight:600;vertical-align:top">${value}</td>
</tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 24px;border-top:1px solid ${colors.border};border-bottom:1px solid ${colors.border}">${cells}</table>`;
}

function calloutBox({ label, body, tone = 'accent', monospace = false }: Callout) {
  const bg = tone === 'warn' ? colors.warnSoft : colors.accentSoft;
  const edge = tone === 'warn' ? colors.warn : colors.accent;
  const bodyStyle = monospace
    ? `font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:18px;letter-spacing:0.5px;font-weight:600`
    : 'font-size:15px';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr>
<td style="background:${bg};border-left:3px solid ${edge};border-radius:8px;padding:14px 16px">
<p style="margin:0 0 4px;font-size:12px;font-weight:600;color:${edge}">${label}</p>
<p style="margin:0;color:${colors.ink};${bodyStyle}">${body}</p>
</td></tr></table>`;
}

function buttonHtml({ label, url }: { label: string; url: string }) {
  const href = escapeHtml(url);
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr>
<td style="border-radius:8px;background:${colors.accent}">
<a href="${href}" style="display:inline-block;padding:12px 22px;font-family:${font};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${escapeHtml(label)}</a>
</td></tr></table>
<p style="margin:0 0 20px;font-size:12px;color:${colors.subtle}">Button not working? Paste this link into your browser:<br><a href="${href}" style="color:${colors.accent};word-break:break-all">${href}</a></p>`;
}

export function layout(input: LayoutInput) {
  const paragraphs = input.paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${colors.ink}">${p}</p>`)
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${escapeHtml(input.heading)}</title></head>
<body style="margin:0;padding:0;background:${colors.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${colors.page}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:${font}">
<tr><td style="padding:0 4px 16px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="background:${colors.accent};border-radius:8px;width:28px;height:28px;text-align:center;color:#ffffff;font-weight:700;font-size:14px">&#8377;</td>
<td style="padding-left:10px;font-size:16px;font-weight:700;color:${colors.ink}">FairSplit</td>
</tr></table>
</td></tr>
<tr><td style="background:${colors.card};border:1px solid ${colors.border};border-radius:12px;padding:32px 28px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:30px;font-weight:700;color:${colors.ink}">${escapeHtml(input.heading)}</h1>
${paragraphs}
${input.details?.length ? detailsTable(input.details) : ''}
${input.callout ? calloutBox(input.callout) : ''}
${input.button ? buttonHtml(input.button) : ''}
${input.note ? `<p style="margin:0;font-size:13px;line-height:20px;color:${colors.muted}">${input.note}</p>` : ''}
</td></tr>
<tr><td style="padding:20px 4px 0;font-size:12px;line-height:18px;color:${colors.subtle}">
${input.reason}<br>FairSplit, shared expenses for student groups.
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const plain = (lines: (string | false | null | undefined)[]) =>
  lines.filter((line): line is string => typeof line === 'string').join('\n');

// ---------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------

export interface GroupRequestData {
  reference: string;
  fullName: string;
  email: string;
  groupName: string;
  message: string | null;
  /** Link to the admin console's pending requests, when APP_URL is set. */
  adminUrl: string | null;
}

/** To the administrator: someone asked for a new group. */
export function groupRequestEmail(d: GroupRequestData): Rendered {
  const details: [string, string][] = [
    ['Requested by', escapeHtml(d.fullName)],
    ['Email', escapeHtml(d.email)],
    ['Group name', escapeHtml(d.groupName)],
    ['Reference', escapeHtml(d.reference)],
  ];
  return {
    subject: `New group request: ${d.groupName}`,
    replyTo: d.email,
    html: layout({
      preheader: `${d.fullName} asked for a group called ${d.groupName}.`,
      heading: 'New group request',
      paragraphs: [
        `<strong>${escapeHtml(d.fullName)}</strong> has asked for a new group. Review it in the admin console, where you can approve it, ask for more information or decline it.`,
      ],
      details,
      ...(d.message
        ? { callout: { label: 'Their message', body: escapeHtml(d.message).replace(/\n/g, '<br>') } }
        : {}),
      ...(d.adminUrl ? { button: { label: 'Review request', url: d.adminUrl } } : {}),
      note: 'Reply to this email to contact the requester directly.',
      reason: 'You are receiving this because you administer FairSplit.',
    }),
    text: plain([
      'New group request',
      '',
      `${d.fullName} has asked for a new group.`,
      '',
      `Requested by: ${d.fullName}`,
      `Email: ${d.email}`,
      `Group name: ${d.groupName}`,
      `Reference: ${d.reference}`,
      d.message && `\nTheir message:\n${d.message}`,
      d.adminUrl && `\nReview request: ${d.adminUrl}`,
      '',
      'Reply to this email to contact the requester directly.',
    ]),
  };
}

export interface RequestUpdateData {
  status: 'needs_info' | 'rejected';
  fullName: string;
  groupName: string;
  reference: string;
  note: string;
}

/** To the requester: the admin needs more information, or declined the request. */
export function requestUpdateEmail(d: RequestUpdateData): Rendered {
  const rejected = d.status === 'rejected';
  const heading = rejected ? 'Your group request was declined' : 'We need a few more details';
  const intro = rejected
    ? `Thank you for requesting <strong>${escapeHtml(d.groupName)}</strong>. After review, the administrator has declined this request.`
    : `Thank you for requesting <strong>${escapeHtml(d.groupName)}</strong>. Before the group can be created, the administrator has a question for you.`;
  return {
    subject: rejected
      ? `Your request for ${d.groupName} was declined`
      : `More details needed for ${d.groupName}`,
    html: layout({
      preheader: rejected
        ? `Your request for ${d.groupName} was declined.`
        : `The administrator has a question about ${d.groupName}.`,
      heading,
      paragraphs: [`Hi ${escapeHtml(d.fullName)},`, intro],
      ...(d.note
        ? {
            callout: {
              label: rejected ? 'Reason' : 'Question from the administrator',
              body: escapeHtml(d.note).replace(/\n/g, '<br>'),
              tone: rejected ? ('warn' as const) : ('accent' as const),
            },
          }
        : {}),
      details: [
        ['Group name', escapeHtml(d.groupName)],
        ['Reference', escapeHtml(d.reference)],
      ],
      note: rejected
        ? 'If you think this was a mistake, reply to this email with more context.'
        : 'Reply to this email with the details and quote the reference above.',
      reason: 'You are receiving this because you requested a group on FairSplit.',
    }),
    text: plain([
      `Hi ${d.fullName},`,
      '',
      rejected
        ? `Thank you for requesting ${d.groupName}. After review, the administrator has declined this request.`
        : `Thank you for requesting ${d.groupName}. Before the group can be created, the administrator has a question for you.`,
      d.note && `\n${rejected ? 'Reason' : 'Question from the administrator'}: ${d.note}`,
      '',
      `Reference: ${d.reference}`,
      rejected
        ? 'If you think this was a mistake, reply to this email with more context.'
        : 'Reply to this email with the details.',
    ]),
  };
}

export interface RequestApprovedData {
  fullName: string;
  groupName: string;
  moderatorName: string;
  groupCode: string;
  reference: string;
}

/** To the requester, when someone else was made moderator: the group exists. */
export function requestApprovedEmail(d: RequestApprovedData): Rendered {
  return {
    subject: `${d.groupName} is ready on FairSplit`,
    html: layout({
      preheader: `Your request was approved. ${d.moderatorName} will manage the group.`,
      heading: 'Your group is ready',
      paragraphs: [
        `Hi ${escapeHtml(d.fullName)},`,
        `Your request was approved and <strong>${escapeHtml(d.groupName)}</strong> has been created. <strong>${escapeHtml(d.moderatorName)}</strong> will manage it as moderator and has been sent sign-in details.`,
      ],
      details: [
        ['Group', escapeHtml(d.groupName)],
        ['Group code', escapeHtml(d.groupCode)],
        ['Moderator', escapeHtml(d.moderatorName)],
        ['Reference', escapeHtml(d.reference)],
      ],
      note: 'Ask your moderator to add you to the group.',
      reason: 'You are receiving this because you requested a group on FairSplit.',
    }),
    text: plain([
      `Hi ${d.fullName},`,
      '',
      `Your request was approved and ${d.groupName} has been created. ${d.moderatorName} will manage it as moderator.`,
      '',
      `Group code: ${d.groupCode}`,
      `Reference: ${d.reference}`,
    ]),
  };
}

export interface ModeratorInviteData {
  moderatorName: string;
  groupName: string;
  groupCode: string;
  email: string;
  /** Set only for a new account (or one that never chose its own password). */
  password: string | null;
  signInUrl: string | null;
  /** True when the administrator reset their password (rather than a first invite). */
  reset?: boolean;
}

/** To the moderator: you manage this group; here is how to sign in. */
export function moderatorInviteEmail(d: ModeratorInviteData): Rendered {
  const how = d.signInUrl
    ? 'Select <strong>Sign in</strong> below, choose <strong>Moderator</strong>, and sign in with the details shown.'
    : 'Open FairSplit, select <strong>Sign in</strong>, then choose <strong>Moderator</strong>.';
  return {
    subject: d.reset ? 'Your FairSplit password was reset' : `You're the moderator of ${d.groupName}`,
    html: layout({
      preheader: d.reset
        ? 'Here is a temporary password to sign in with.'
        : `${d.groupName} is ready. Sign in to start managing it.`,
      heading: d.reset ? `Hi ${d.moderatorName}` : `Welcome, ${d.moderatorName}`,
      paragraphs: [
        d.reset
          ? `The FairSplit administrator reset your password for <strong>${escapeHtml(d.groupName)}</strong>.`
          : `<strong>${escapeHtml(d.groupName)}</strong> has been created on FairSplit and you are its moderator. You can add members, record expenses and confirm payments.`,
        how,
      ],
      details: [
        ['Group', escapeHtml(d.groupName)],
        ['Group code', escapeHtml(d.groupCode)],
        ['Sign in with', escapeHtml(d.email)],
      ],
      ...(d.password
        ? { callout: { label: 'Temporary password', body: escapeHtml(d.password), monospace: true } }
        : {}),
      ...(d.signInUrl ? { button: { label: 'Sign in to FairSplit', url: d.signInUrl } } : {}),
      note: d.password
        ? 'This password is for your first sign-in only. You will be asked to choose your own straight away. Do not forward this email.'
        : 'Sign in with the password you already use for FairSplit.',
      reason: 'You are receiving this because you were made the moderator of a FairSplit group.',
    }),
    text: plain([
      d.reset ? `Hi ${d.moderatorName}` : `Welcome, ${d.moderatorName}`,
      '',
      d.reset
        ? `The FairSplit administrator reset your password for ${d.groupName}.`
        : `${d.groupName} has been created on FairSplit and you are its moderator.`,
      '',
      `Group code: ${d.groupCode}`,
      `Sign in with: ${d.email}`,
      d.password
        ? `Temporary password: ${d.password}\n(First sign-in only. You will choose your own straight away.)`
        : 'Use the password you already use for FairSplit.',
      d.signInUrl && `\nSign in: ${d.signInUrl}`,
    ]),
  };
}

export interface MemberInviteData {
  memberName: string;
  moderatorName: string;
  groupName: string;
  /** The username they sign in with. */
  username: string;
  /** A fresh temporary MPIN, set only when the account has no MPIN of its own yet. */
  pin: string | null;
  /** True when their sign-in was reset (rather than a first invite). */
  reset: boolean;
  signInUrl: string | null;
}

/** To a member: you were added to a group (or your sign-in was reset); here is how to sign in. */
export function memberInviteEmail(d: MemberInviteData): Rendered {
  const how = d.signInUrl
    ? 'Select <strong>Sign in</strong> below, choose <strong>Member</strong>, and enter your username and MPIN.'
    : 'Open FairSplit, select <strong>Sign in</strong>, choose <strong>Member</strong>, and enter your username and MPIN.';
  const intro = d.reset
    ? `Your FairSplit sign-in for <strong>${escapeHtml(d.groupName)}</strong> was reset. Use the temporary MPIN below to sign in.`
    : `<strong>${escapeHtml(d.moderatorName)}</strong> added you to <strong>${escapeHtml(d.groupName)}</strong> on FairSplit. Sign in to see the group's expenses, what you've paid and your share each month.`;
  return {
    subject: d.reset
      ? `Your FairSplit sign-in was reset`
      : `You've been added to ${d.groupName} on FairSplit`,
    html: layout({
      preheader: d.reset
        ? 'Here is a temporary MPIN to sign in with.'
        : `${d.moderatorName} added you to ${d.groupName}. Sign in to see your share.`,
      heading: `Hi ${d.memberName}`,
      paragraphs: [intro, how],
      details: [
        ['Group', escapeHtml(d.groupName)],
        ['Username', escapeHtml(d.username)],
      ],
      ...(d.pin ? { callout: { label: 'Temporary MPIN', body: escapeHtml(d.pin), monospace: true } } : {}),
      ...(d.signInUrl ? { button: { label: 'Sign in to FairSplit', url: d.signInUrl } } : {}),
      note: d.pin
        ? 'This MPIN is for your next sign-in only. You will be asked to choose your own 6-digit MPIN straight away. Do not forward this email.'
        : 'Sign in with the MPIN (or password) you already use for FairSplit.',
      reason: 'You are receiving this because a group moderator manages your FairSplit sign-in.',
    }),
    text: plain([
      `Hi ${d.memberName},`,
      '',
      d.reset
        ? `Your FairSplit sign-in for ${d.groupName} was reset.`
        : `${d.moderatorName} added you to ${d.groupName} on FairSplit.`,
      '',
      `Username: ${d.username}`,
      d.pin
        ? `Temporary MPIN: ${d.pin}\n(Next sign-in only. You will choose your own straight away.)`
        : 'Use the MPIN (or password) you already use for FairSplit.',
      d.signInUrl && `\nSign in: ${d.signInUrl}`,
    ]),
  };
}

export interface EmailVerifyData {
  name: string;
  /** The 6-digit code. Only its hash is stored. */
  code: string;
}

/** To a new address someone wants to add to their FairSplit account. */
export function emailVerifyEmail(d: EmailVerifyData): Rendered {
  return {
    subject: `Your FairSplit code: ${d.code}`,
    html: layout({
      preheader: 'Enter this code in FairSplit to add this email to your account.',
      heading: `Hi ${d.name}`,
      paragraphs: [
        'You asked to use this email address for your FairSplit account. Enter the code below on your Account page to confirm it.',
      ],
      callout: { label: 'Confirmation code', body: escapeHtml(d.code), monospace: true },
      note: 'The code works for 15 minutes. If you did not ask for this, ignore this email and nothing changes.',
      reason: 'You are receiving this because this address was entered on a FairSplit account.',
    }),
    text: plain([
      `Hi ${d.name},`,
      '',
      'Enter this code on your FairSplit Account page to confirm this email address:',
      '',
      d.code,
      '',
      'The code works for 15 minutes. If you did not ask for this, ignore this email.',
    ]),
  };
}
