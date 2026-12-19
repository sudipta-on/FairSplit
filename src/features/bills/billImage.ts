/**
 * Draws a bill statement as a PNG (to share on WhatsApp, copy or download). It follows the
 * on-screen statement in BillView.tsx: same sections, same fixed colours, same wording, so the
 * image looks the same whatever theme the sender uses.
 *
 * Drawn on a tall scratch canvas, then cropped to the height actually used.
 */
import QRCode from 'qrcode';
import { dayLabel, monthLabel, paymentMethodLabel, type Bill } from '@/features/groups/api';
import { formatPaise } from '@/lib/money';
import { paper } from './paper';
import { generatedLabel, statementNumber, statementTiles, summarizeBill } from './summary';

const W = 1080;
const PAD = 64;
const MAX_LINES = 30;
const sans =
  "'Instrument Sans Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";
const display = `'Bricolage Grotesque Variable', ${sans}`;
const font = (size: number, weight = 400, family = sans) => `${String(weight)} ${String(size)}px ${family}`;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('image_failed'));
    };
    img.src = src;
  });
}

function fit(ctx: CanvasRenderingContext2D, value: string, max: number) {
  if (ctx.measureText(value).width <= max) return value;
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut}…`;
}

interface TextOptions {
  size: number;
  weight?: number;
  color: string;
  align?: CanvasTextAlign;
  family?: string;
  max?: number;
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, o: TextOptions) {
  ctx.font = font(o.size, o.weight ?? 400, o.family ?? sans);
  ctx.fillStyle = o.color;
  ctx.textAlign = o.align ?? 'left';
  ctx.fillText(o.max !== undefined ? fit(ctx, value, o.max) : value, x, y);
  ctx.textAlign = 'left';
}

function rule(ctx: CanvasRenderingContext2D, y: number, color = paper.line, width = 2, dash: number[] = []) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  ctx.setLineDash([]);
}

export async function drawBillImage(bill: Bill): Promise<Blob> {
  // The statement's web fonts, when the page has them; otherwise the system font.
  await document.fonts.ready.catch(() => undefined);
  const s = summarizeBill(bill);
  const tiles = statementTiles(bill);
  const due = s.outcome.kind === 'due';
  const outcomeColor = due ? paper.owe : s.outcome.kind === 'receive' ? paper.receive : paper.accent;
  const outcomeBg = due ? paper.oweSoft : s.outcome.kind === 'receive' ? paper.receiveSoft : paper.tint;
  const lines = bill.lines.slice(0, MAX_LINES);
  const qr =
    due && s.upi
      ? await loadImage(await QRCode.toDataURL(s.upi, { margin: 1, width: 400, errorCorrectionLevel: 'M' }))
      : null;

  const scratch = document.createElement('canvas');
  scratch.width = W;
  scratch.height = 2400 + lines.length * 72 + bill.payments.length * 72;
  const ctx = scratch.getContext('2d');
  if (!ctx) throw new Error('canvas_unavailable');
  ctx.fillStyle = paper.paper;
  ctx.fillRect(0, 0, W, scratch.height);

  // Header band
  const bandH = 236;
  ctx.fillStyle = paper.band;
  ctx.fillRect(0, 0, W, bandH);
  text(ctx, 'Monthly statement', PAD, 70, { size: 24, weight: 500, color: paper.bandSoft });
  text(ctx, 'FairSplit', W - PAD, 70, { size: 24, weight: 600, color: paper.bandSoft, align: 'right' });
  text(ctx, bill.groupName, PAD, 126, {
    size: 50,
    weight: 650,
    color: '#ffffff',
    family: display,
    max: W - PAD * 2,
  });
  const pill = due ? `Due ${s.outcome.value}` : s.outcome.label;
  ctx.font = font(26, 650);
  const pillW = ctx.measureText(pill).width + 44;
  ctx.fillStyle = due ? paper.owe : outcomeBg;
  ctx.beginPath();
  ctx.roundRect(PAD, 160, pillW, 50, 25);
  ctx.fill();
  text(ctx, pill, PAD + 22, 194, { size: 26, weight: 650, color: due ? '#ffffff' : outcomeColor });
  text(ctx, `Period: ${monthLabel(bill.month)}${bill.monthClosed ? ', closed' : ''}`, PAD + pillW + 28, 194, {
    size: 26,
    color: paper.bandSoft,
  });

  // Prepared for
  let y = bandH + 70;
  text(ctx, 'Prepared for', PAD, y, { size: 22, weight: 500, color: paper.muted });
  text(ctx, `Statement ${statementNumber(bill)}`, W - PAD, y, {
    size: 22,
    color: paper.muted,
    align: 'right',
  });
  y += 46;
  text(ctx, bill.memberName, PAD, y, { size: 38, weight: 650, color: paper.ink, family: display, max: 620 });
  text(ctx, `Group code ${bill.groupCode}`, W - PAD, y, { size: 22, color: paper.muted, align: 'right' });

  // Figure tiles, 2 × 2
  y += 40;
  const tileW = (W - PAD * 2) / 2;
  const tileH = 136;
  ctx.fillStyle = paper.line;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, tileH * 2, 22);
  ctx.fill();
  tiles.forEach((t, i) => {
    const x = PAD + (i % 2) * tileW;
    const ty = y + Math.floor(i / 2) * tileH;
    ctx.fillStyle = paper.paper;
    ctx.beginPath();
    ctx.roundRect(x + 2, ty + 2, tileW - 4, tileH - 4, [
      i === 0 ? 20 : 0,
      i === 1 ? 20 : 0,
      i === 3 ? 20 : 0,
      i === 2 ? 20 : 0,
    ]);
    ctx.fill();
    text(ctx, t.label, x + 26, ty + 44, { size: 22, weight: 500, color: paper.muted });
    text(ctx, t.value, x + 26, ty + 88, {
      size: 32,
      weight: 650,
      color: t.tone === 'owe' ? paper.owe : t.tone === 'receive' ? paper.receive : paper.ink,
    });
    text(ctx, t.note, x + 26, ty + 118, { size: 20, color: paper.muted, max: tileW - 52 });
  });
  y += tileH * 2 + 28;

  // Net balance
  ctx.fillStyle = outcomeBg;
  ctx.beginPath();
  ctx.roundRect(PAD, y, W - PAD * 2, 96, 20);
  ctx.fill();
  text(ctx, due ? 'Net balance due' : s.outcome.label, PAD + 30, y + 60, {
    size: 30,
    weight: 650,
    color: outcomeColor,
  });
  text(ctx, s.outcome.value, W - PAD - 30, y + 64, {
    size: 46,
    weight: 700,
    color: outcomeColor,
    family: display,
    align: 'right',
  });
  y += 96;

  // Pay slip
  if (due) {
    y += 52;
    rule(ctx, y, paper.line, 3, [14, 10]);
    ctx.fillStyle = paper.paper;
    ctx.fillRect(PAD - 4, y - 16, 44, 32);
    text(ctx, '✂', PAD, y + 9, { size: 26, color: paper.muted });
    y += 40;
    if (qr && s.payTo && bill.collector?.upi) {
      const size = 300;
      ctx.strokeStyle = paper.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(PAD, y, size + 32, size + 32, 20);
      ctx.stroke();
      ctx.drawImage(qr, PAD + 16, y + 16, size, size);
      const tx = PAD + size + 76;
      const maxW = W - PAD - tx;
      text(ctx, 'Scan to pay with any UPI app', tx, y + 52, {
        size: 24,
        weight: 650,
        color: paper.accent,
        max: maxW,
      });
      text(ctx, s.outcome.value, tx, y + 118, {
        size: 56,
        weight: 700,
        color: paper.owe,
        family: display,
        max: maxW,
      });
      text(ctx, `To ${s.payTo}`, tx, y + 170, { size: 28, weight: 600, color: paper.ink, max: maxW });
      text(ctx, `UPI: ${bill.collector.upi}`, tx, y + 210, { size: 24, color: paper.muted, max: maxW });
      text(ctx, 'The amount is filled in when you scan.', tx, y + 262, {
        size: 21,
        color: paper.muted,
        max: maxW,
      });
      text(ctx, 'Check the name before you pay.', tx, y + 292, { size: 21, color: paper.muted, max: maxW });
      y += size + 32;
    } else {
      text(
        ctx,
        bill.collector
          ? `Pay ${bill.collector.name}. They haven't added a UPI ID yet.`
          : 'Ask your moderator who to pay.',
        PAD,
        y + 20,
        { size: 26, color: paper.muted, max: W - PAD * 2 },
      );
      y += 30;
    }
  }

  // Expenses table
  if (lines.length > 0) {
    y += 70;
    text(ctx, 'Expenses this month', PAD, y, { size: 22, weight: 650, color: paper.muted });
    y += 46;
    const colTotal = W - PAD - 230;
    text(ctx, 'Date', PAD, y, { size: 20, weight: 500, color: paper.muted });
    text(ctx, 'Description', PAD + 120, y, { size: 20, weight: 500, color: paper.muted });
    text(ctx, 'Total bill', colTotal, y, { size: 20, weight: 500, color: paper.muted, align: 'right' });
    text(ctx, 'Your share', W - PAD, y, { size: 20, weight: 500, color: paper.muted, align: 'right' });
    y += 18;
    for (const l of lines) {
      rule(ctx, y);
      y += 44;
      text(ctx, dayLabel(l.date), PAD, y, { size: 24, color: paper.muted });
      text(ctx, l.title, PAD + 120, y, { size: 26, color: paper.ink, max: colTotal - PAD - 120 - 180 });
      text(ctx, formatPaise(l.total), colTotal, y, { size: 24, color: paper.muted, align: 'right' });
      text(ctx, formatPaise(l.share), W - PAD, y, {
        size: 26,
        weight: 650,
        color: paper.ink,
        align: 'right',
      });
      y += 20;
    }
    if (bill.lines.length > lines.length) {
      rule(ctx, y);
      y += 40;
      text(ctx, `and ${String(bill.lines.length - lines.length)} more on the online bill`, PAD + 120, y, {
        size: 22,
        color: paper.muted,
      });
      y += 18;
    }
    rule(ctx, y, paper.ink, 3);
    y += 46;
    text(ctx, 'Total', PAD, y, { size: 26, weight: 650, color: paper.ink });
    text(ctx, formatPaise(bill.lines.reduce((sum, l) => sum + l.total, 0n)), colTotal, y, {
      size: 24,
      weight: 500,
      color: paper.muted,
      align: 'right',
    });
    text(ctx, formatPaise(bill.monthShare), W - PAD, y, {
      size: 28,
      weight: 700,
      color: paper.ink,
      align: 'right',
    });
  }

  // Payments
  if (bill.payments.length > 0) {
    y += 70;
    text(ctx, 'Payments recorded this month', PAD, y, { size: 22, weight: 650, color: paper.muted });
    y += 18;
    for (const p of bill.payments) {
      rule(ctx, y);
      y += 42;
      text(ctx, dayLabel(p.date), PAD, y, { size: 24, color: paper.muted });
      text(
        ctx,
        `${p.direction === 'sent' ? `To ${p.other}` : `From ${p.other}`}, ${paymentMethodLabel[p.method]}`,
        PAD + 120,
        y,
        { size: 26, color: paper.ink, max: W - PAD * 2 - 120 - 200 },
      );
      text(ctx, `${p.direction === 'sent' ? '' : '−'}${formatPaise(p.amount)}`, W - PAD, y, {
        size: 26,
        weight: 650,
        color: p.direction === 'sent' ? paper.receive : paper.owe,
        align: 'right',
      });
      y += 18;
    }
  }

  // Footer
  y += 60;
  ctx.fillStyle = paper.tint;
  ctx.fillRect(0, y, W, 84);
  rule(ctx, y);
  text(ctx, "Worked out from the group's records in FairSplit", PAD, y + 52, {
    size: 21,
    color: paper.muted,
  });
  text(ctx, `Generated ${generatedLabel(bill)}`, W - PAD, y + 52, {
    size: 21,
    color: paper.muted,
    align: 'right',
  });
  y += 84;

  const out = document.createElement('canvas');
  out.width = W;
  out.height = y;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('canvas_unavailable');
  octx.drawImage(scratch, 0, 0);
  return new Promise((resolve, reject) => {
    out.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('image_failed'));
    }, 'image/png');
  });
}
