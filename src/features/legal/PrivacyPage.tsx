import { Link } from 'react-router';
import { brand } from '@/app/brand';
import { LegalLayout, LegalSection } from './LegalLayout';

export function PrivacyPage() {
  return (
    <LegalLayout
      title="Privacy policy"
      intro={`${brand.name} keeps track of shared expenses for flats, hostels and trips. This page explains what it stores, who can see it and how to have it removed.`}
      updated="19 December 2026"
    >
      <LegalSection title="What we store">
        <p>Only what a group needs to split its bills:</p>
        <ul>
          <li>
            <strong>Your profile:</strong> your display name, username, chosen avatar and, if your moderator
            adds one, your email address.
          </li>
          <li>
            <strong>Your sign-in:</strong> your MPIN or password, stored only as a one-way hash. Nobody,
            including the people who run {brand.name}, can read it back.
          </li>
          <li>
            <strong>Group records:</strong> expenses, who they were split between, payments recorded between
            members, monthly bills and requests to be paid back.
          </li>
          <li>
            <strong>A change history:</strong> who added, edited or deleted an expense or payment, and when,
            so the group can check its records.
          </li>
          <li>
            <strong>Group requests:</strong> the name, email and message you send when you ask for a new
            group.
          </li>
        </ul>
        <p>
          We don&apos;t ask for your phone contacts, location, bank details or UPI PIN, and we never take
          payments. Paying by UPI happens entirely in your own UPI app.
        </p>
      </LegalSection>

      <LegalSection title="Who can see it">
        <ul>
          <li>
            <strong>Members</strong> see their own share of each expense, what they paid and their own
            balance. They don&apos;t see what other members paid, owe or are owed.
          </li>
          <li>
            <strong>Moderators</strong> run a group, so they see all of its expenses, payments and balances,
            and the contact details of its members.
          </li>
          <li>
            <strong>Everyone in a group</strong> sees each member&apos;s name, avatar and role.
          </li>
          <li>
            <strong>Bill links:</strong> a moderator can share a member&apos;s bill as a private link. Anyone
            who has that link can open that one bill.
          </li>
        </ul>
        <p>These rules are enforced by the server, not just hidden on the page.</p>
      </LegalSection>

      <LegalSection title="Where it is kept">
        <ul>
          <li>
            <strong>Database:</strong> records are stored with Supabase, in its Mumbai (India) region.
          </li>
          <li>
            <strong>Email:</strong> sign-in details and notices are sent through a Google account using Google
            Apps Script.
          </li>
          <li>
            <strong>Google Sheets backups:</strong> if your moderator links a Google Sheet, a copy of the
            group&apos;s records (names, expenses, shares and payments) is written to that sheet twice a week.
            The sheet belongs to the moderator, and Google&apos;s own privacy terms apply to it.
          </li>
          <li>
            <strong>Error reports:</strong> if error reporting is switched on for this site, technical details
            of crashes are sent to Sentry so they can be fixed.
          </li>
        </ul>
        <p>We don&apos;t sell your information, and we don&apos;t show ads.</p>
      </LegalSection>

      <LegalSection title="In your browser">
        <p>
          {brand.name} doesn&apos;t use advertising or tracking cookies. It keeps a few small items in your
          browser:
        </p>
        <ul>
          <li>your sign-in session, and the time you were last active, so idle sessions sign out;</li>
          <li>
            with <strong>Remember me</strong> on, your username and how you sign in (never your MPIN or
            password), so it can fill in your username next time;
          </li>
          <li>your light or dark theme, and layout choices such as a collapsed sidebar;</li>
          <li>
            a random visitor number for an anonymous visit count: the page, the referring website and whether
            you&apos;re on a phone, tablet or computer. No IP address or browser details are stored, and
            browsers that send Do Not Track or Global Privacy Control aren&apos;t counted.
          </li>
        </ul>
        <p>Clearing your browser&apos;s site data removes all of these.</p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          Group records are kept while the group exists, because balances carry over from month to month and
          the change history has to stay complete. Deleted expenses are hidden rather than erased, so the
          history still adds up. Logs of automatic backups are deleted after 90 days. Anonymous visit counts
          are kept, but they can&apos;t be linked to you.
        </p>
      </LegalSection>

      <LegalSection title="Your choices">
        <ul>
          <li>You can change your display name and avatar at any time in Account → Profile.</li>
          <li>
            To correct a record, ask your group&apos;s moderator. Every change they make is recorded in the
            group&apos;s history.
          </li>
          <li>
            To leave a group or have your details removed, ask your moderator or the site owner. We may keep
            the amounts in old records where other members&apos; balances depend on them, but your contact
            details can be removed.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Changes and contact">
        <p>
          If this policy changes, the date at the top of this page changes too. For questions, contact your
          group&apos;s moderator, or the site owner through the profile linked at the foot of this page. See
          also the <Link to="/terms">terms and conditions</Link>.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
