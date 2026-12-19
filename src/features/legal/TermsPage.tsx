import { Link } from 'react-router';
import { brand } from '@/app/brand';
import { LegalLayout, LegalSection } from './LegalLayout';

export function TermsPage() {
  return (
    <LegalLayout
      title="Terms and conditions"
      intro={`These terms cover your use of ${brand.name}. By signing in or requesting a group, you agree to them.`}
      updated="19 December 2026"
    >
      <LegalSection title="What FairSplit is">
        <p>
          {brand.name} is a free tool that keeps a shared record of a group&apos;s expenses and works out who
          owes what. It is a record-keeping tool only: it doesn&apos;t hold, send or receive money, and it
          isn&apos;t a bank, wallet or payment service.
        </p>
      </LegalSection>

      <LegalSection title="Groups and accounts">
        <ul>
          <li>Groups are invite-only. A request for a new group may be accepted or declined.</li>
          <li>
            Each group&apos;s <strong>moderator</strong> adds its members, records its expenses and payments,
            and is responsible for keeping them accurate.
          </li>
          <li>
            Keep your MPIN and password to yourself. Use <strong>Remember me</strong> only on your own device,
            and sign out on shared computers.
          </li>
          <li>Tell your moderator straight away if you think someone else has signed in as you.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Money and payments">
        <ul>
          <li>
            Amounts are worked out from what the group records. If a record is wrong, the result will be too,
            so check your bill and ask your moderator to fix any mistakes.
          </li>
          <li>
            A payment counts only once it has been recorded. Opening a UPI app from {brand.name} doesn&apos;t
            mean a payment was made.
          </li>
          <li>
            Settling up is between the members of a group. {brand.name} isn&apos;t a party to any debt between
            them and can&apos;t collect money for anyone.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Fair use">
        <p>Please don&apos;t:</p>
        <ul>
          <li>record expenses or payments you know are false;</li>
          <li>try to see another group&apos;s records, or another member&apos;s private details;</li>
          <li>try to break, overload or get around the site&apos;s security;</li>
          <li>use the site to harass anyone, or for anything unlawful.</li>
        </ul>
        <p>Accounts or groups that break these rules may be suspended or removed.</p>
      </LegalSection>

      <LegalSection title="Your records">
        <p>
          The records belong to the group. Moderators can back them up to a Google Sheet they own and restore
          from it. How your information is handled is set out in the <Link to="/privacy">privacy policy</Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          {brand.name} is offered free of charge and as it is. We work to keep it running and its numbers
          right, but we can&apos;t promise it will always be available or free of mistakes. Keep your own copy
          of anything important, for example with the Google Sheets backup.
        </p>
      </LegalSection>

      <LegalSection title="Responsibility">
        <p>
          As far as the law allows, the people who run {brand.name} aren&apos;t responsible for losses from
          wrong records, disagreements between members, missed payments or the site being unavailable.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          These terms may change as {brand.name} changes. When they do, the date at the top of this page is
          updated. If you keep using the site after a change, the new terms apply.
        </p>
      </LegalSection>
    </LegalLayout>
  );
}
