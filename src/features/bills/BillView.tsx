import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { Scissors } from 'lucide-react';
import { formatPaise } from '@/lib/money';
import { dayLabel, monthLabel, paymentMethodLabel, type Bill } from '@/features/groups/api';
import { paper } from './paper';
import { generatedLabel, statementNumber, statementTiles, summarizeBill } from './summary';

/** The QR code for a UPI link, drawn locally (the link never leaves the browser). */
export function UpiQr({ link, label, size = 184 }: { link: string; label: string; size?: number }) {
  const [src, setSrc] = useState<{ link: string; data: string } | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(link, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' }).then(
      (data) => {
        if (live) setSrc({ link, data });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [link, size]);
  return src?.link === link ? (
    <img src={src.data} alt={label} width={size} height={size} className="block" />
  ) : (
    <div style={{ width: size, height: size, background: paper.tint }} aria-hidden="true" />
  );
}

/**
 * A member's monthly statement, shared by the bill sheet, the member's Bills page and the public
 * link page. `actions` sit in the top corner (copy PNG and download).
 */
export function BillView({ bill, actions }: { bill: Bill; actions?: ReactNode }) {
  const s = summarizeBill(bill);
  const tiles = statementTiles(bill);
  const due = s.outcome.kind === 'due';
  const outcomeColor = due ? paper.owe : s.outcome.kind === 'receive' ? paper.receive : paper.accent;
  const outcomeBg = due ? paper.oweSoft : s.outcome.kind === 'receive' ? paper.receiveSoft : paper.tint;
  const totalBills = bill.lines.reduce((sum, l) => sum + l.total, 0n);

  return (
    <article
      aria-label={`Statement for ${bill.memberName}, ${monthLabel(bill.month)}`}
      className="overflow-hidden rounded-[18px] border shadow-[0_1px_0_rgba(13,61,66,0.04),0_12px_32px_-18px_rgba(13,61,66,0.35)]"
      style={{ background: paper.paper, borderColor: paper.line, color: paper.ink }}
    >
      {/* Header band */}
      <header className="px-5 pt-5 pb-6 sm:px-7" style={{ background: paper.band, color: '#ffffff' }}>
        <div className="flex min-h-9 items-center justify-between gap-3">
          <p className="text-caption font-medium" style={{ color: paper.bandSoft }}>
            Monthly statement
          </p>
          {actions !== undefined && <div className="-mr-1 flex shrink-0 gap-1.5">{actions}</div>}
        </div>
        <h2 className="font-display mt-1 text-[1.5rem] leading-tight font-semibold sm:text-[1.75rem]">
          {bill.groupName}
        </h2>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span
            className="tabular rounded-full px-3 py-1 text-[0.8125rem] font-semibold"
            style={{ background: due ? paper.owe : outcomeBg, color: due ? '#ffffff' : outcomeColor }}
          >
            {due ? `Due ${s.outcome.value}` : s.outcome.label}
          </span>
          <span className="text-small" style={{ color: paper.bandSoft }}>
            Period: {monthLabel(bill.month)}
            {bill.monthClosed ? ', closed' : ''}
          </span>
        </div>
      </header>

      <div className="flex flex-col gap-6 px-5 py-6 sm:px-7">
        {/* Prepared for */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-caption font-medium" style={{ color: paper.muted }}>
              Prepared for
            </p>
            <p className="font-display truncate text-[1.25rem] font-semibold">{bill.memberName}</p>
          </div>
          <p className="text-caption tabular text-right" style={{ color: paper.muted }}>
            Statement {statementNumber(bill)}
            <br />
            Group code {bill.groupCode}
          </p>
        </div>

        {/* Figures */}
        <dl
          className="grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border"
          style={{ background: paper.line, borderColor: paper.line }}
        >
          {tiles.map((t) => (
            <div key={t.label} className="flex flex-col gap-0.5 p-3.5" style={{ background: paper.paper }}>
              <dt className="text-caption font-medium" style={{ color: paper.muted }}>
                {t.label}
              </dt>
              <dd
                className="tabular text-[1.0625rem] font-semibold"
                style={{
                  color: t.tone === 'owe' ? paper.owe : t.tone === 'receive' ? paper.receive : paper.ink,
                }}
              >
                {t.value}
              </dd>
              <dd className="text-caption" style={{ color: paper.muted }}>
                {t.note}
              </dd>
            </div>
          ))}
        </dl>

        <div
          className="flex items-center justify-between gap-4 rounded-[12px] px-4 py-3.5"
          style={{ background: outcomeBg, color: outcomeColor }}
        >
          <span className="font-semibold">{due ? 'Net balance due' : s.outcome.label}</span>
          <span className="font-display tabular text-[1.5rem] font-bold">{s.outcome.value}</span>
        </div>

        {/* Pay slip */}
        {due && (
          <section aria-label="Pay slip" className="relative">
            <div className="relative mb-4 border-t-2 border-dashed" style={{ borderColor: paper.line }}>
              <Scissors
                className="absolute -top-[9px] left-3 size-4 px-0.5"
                style={{ color: paper.muted, background: paper.paper }}
                aria-hidden="true"
              />
            </div>
            {s.upi && s.payTo && bill.collector?.upi ? (
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
                <div className="shrink-0 rounded-[12px] border p-2" style={{ borderColor: paper.line }}>
                  <UpiQr link={s.upi} label={`UPI QR code to pay ${s.outcome.value} to ${s.payTo}`} />
                </div>
                <div className="min-w-0 text-center sm:text-left">
                  <p className="text-caption font-semibold" style={{ color: paper.accent }}>
                    Scan to pay with any UPI app
                  </p>
                  <p
                    className="font-display tabular mt-1 text-[1.75rem] leading-none font-bold"
                    style={{ color: paper.owe }}
                  >
                    {s.outcome.value}
                  </p>
                  <p className="text-small mt-2">
                    To <strong className="font-semibold">{s.payTo}</strong>
                  </p>
                  <p className="text-small tabular break-all" style={{ color: paper.muted }}>
                    UPI: {bill.collector.upi}
                  </p>
                  <p className="text-caption mt-2" style={{ color: paper.muted }}>
                    The amount is filled in when you scan. Check the name before you pay. It counts once your
                    moderator records the payment.
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-small" style={{ color: paper.muted }}>
                {bill.collector
                  ? `Pay ${bill.collector.name}. They haven't added a UPI ID yet, so there's no QR code.`
                  : 'Ask your moderator who to pay.'}
              </p>
            )}
          </section>
        )}

        {/* Expenses */}
        {bill.lines.length > 0 && (
          <section aria-label="Expenses this month">
            <h3 className="text-caption mb-2 font-semibold" style={{ color: paper.muted }}>
              Expenses this month
            </h3>
            <table className="text-small w-full border-collapse">
              <thead>
                <tr className="text-caption text-left" style={{ color: paper.muted }}>
                  <th scope="col" className="w-16 py-2 pr-2 font-medium">
                    Date
                  </th>
                  <th scope="col" className="py-2 pr-2 font-medium">
                    Description
                  </th>
                  <th scope="col" className="hidden py-2 pr-2 text-right font-medium sm:table-cell">
                    Total bill
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Your share
                  </th>
                </tr>
              </thead>
              <tbody>
                {bill.lines.map((l, i) => (
                  <tr key={`${l.date}-${String(i)}`} className="border-t" style={{ borderColor: paper.line }}>
                    <td className="tabular py-2.5 pr-2 align-top" style={{ color: paper.muted }}>
                      {dayLabel(l.date)}
                    </td>
                    <td className="py-2.5 pr-2 align-top">
                      <span className="line-clamp-2">{l.title}</span>
                      {l.paid > 0n && (
                        <span className="text-caption tabular block" style={{ color: paper.receive }}>
                          You paid {formatPaise(l.paid)}
                        </span>
                      )}
                      <span className="text-caption tabular block sm:hidden" style={{ color: paper.muted }}>
                        of {formatPaise(l.total)}
                      </span>
                    </td>
                    <td
                      className="tabular hidden py-2.5 pr-2 text-right align-top sm:table-cell"
                      style={{ color: paper.muted }}
                    >
                      {formatPaise(l.total)}
                    </td>
                    <td className="tabular py-2.5 text-right align-top font-semibold">
                      {formatPaise(l.share)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2" style={{ borderColor: paper.ink }}>
                  <th scope="row" colSpan={2} className="py-2.5 text-left font-semibold">
                    Total
                  </th>
                  <td
                    className="tabular hidden py-2.5 pr-2 text-right font-medium sm:table-cell"
                    style={{ color: paper.muted }}
                  >
                    {formatPaise(totalBills)}
                  </td>
                  <td className="tabular py-2.5 text-right font-bold">{formatPaise(bill.monthShare)}</td>
                </tr>
              </tfoot>
            </table>
          </section>
        )}

        {bill.payments.length > 0 && (
          <section aria-label="Payments recorded this month">
            <h3 className="text-caption mb-2 font-semibold" style={{ color: paper.muted }}>
              Payments recorded this month
            </h3>
            <ul>
              {bill.payments.map((p, i) => (
                <li
                  key={`${p.date}-${String(i)}`}
                  className="text-small flex items-center gap-3 border-t py-2.5"
                  style={{ borderColor: paper.line }}
                >
                  <span className="tabular w-16 shrink-0" style={{ color: paper.muted }}>
                    {dayLabel(p.date)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {p.direction === 'sent' ? `To ${p.other}` : `From ${p.other}`}
                    <span style={{ color: paper.muted }}>, {paymentMethodLabel[p.method]}</span>
                  </span>
                  <span
                    className="tabular font-semibold"
                    style={{ color: p.direction === 'sent' ? paper.receive : paper.owe }}
                  >
                    {p.direction === 'sent' ? '' : '−'}
                    {formatPaise(p.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer
        className="text-caption flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3.5 sm:px-7"
        style={{ background: paper.tint, borderColor: paper.line, color: paper.muted }}
      >
        <span>Worked out from the group&apos;s records in FairSplit</span>
        <span className="tabular">Generated {generatedLabel(bill)}</span>
      </footer>
    </article>
  );
}
