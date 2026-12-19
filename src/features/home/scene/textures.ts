/**
 * Canvas-drawn textures for the café scene. Drawing them here (rather than loading 3D text)
 * keeps the scene free of network font fetches: it uses the fonts the page already loaded.
 */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { formatPaise } from '@/lib/money';
import {
  cafeName,
  cafePlace,
  gstPaise,
  receiptItems,
  subtotalPaise,
  totalPaise,
  waterPaise,
  type Friend,
} from '../story';

const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const SANS = "'Instrument Sans Variable', system-ui, sans-serif";
const DISPLAY = "'Bricolage Grotesque Variable', system-ui, sans-serif";

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas unavailable');
  return { canvas, context };
}

function finish(canvas: HTMLCanvasElement) {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Thermal-paper café bill. Aspect 0.58 (width / height). By day it's an afternoon bill. */
export function receiptTexture(daytime = false) {
  const W = 580;
  const H = 1000;
  const { canvas, context: ctx } = makeCanvas(W, H);

  ctx.fillStyle = '#f4f6f5';
  ctx.fillRect(0, 0, W, H);
  // Torn edge at the bottom.
  ctx.fillStyle = 'rgba(0,0,0,0)';
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  for (let x = 0; x <= W; x += 20) {
    ctx.lineTo(x, H - (x % 40 === 0 ? 0 : 14));
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  const ink = '#1d2423';
  const faint = '#6a7472';
  const left = 44;
  const right = W - 44;
  let y = 92;

  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = `700 44px ${MONO}`;
  ctx.fillText(cafeName.toUpperCase(), W / 2, y);
  y += 40;
  ctx.font = `400 24px ${MONO}`;
  ctx.fillStyle = faint;
  ctx.fillText(cafePlace, W / 2, y);
  y += 34;
  ctx.fillText(daytime ? 'Table 6   18 Dec   4:20 pm' : 'Table 6   18 Dec   9:41 pm', W / 2, y);
  y += 30;

  const rule = () => {
    ctx.fillStyle = faint;
    ctx.font = `400 24px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText('- '.repeat(21), left, y);
    y += 46;
  };
  const row = (label: string, amount: bigint, weight = 400, size = 27) => {
    ctx.fillStyle = ink;
    ctx.font = `${String(weight)} ${String(size)}px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillText(label, left, y);
    ctx.textAlign = 'right';
    ctx.fillText(formatPaise(amount, { symbol: false }), right, y);
    y += size + 22;
  };

  rule();
  for (const item of receiptItems) row(item.name, item.paise);
  rule();
  row('Subtotal', subtotalPaise);
  row('GST 5%', gstPaise);
  row('Water (MRP)', waterPaise);
  rule();
  row('TOTAL ₹', totalPaise, 700, 38);
  y += 18;
  ctx.textAlign = 'center';
  ctx.fillStyle = faint;
  ctx.font = `400 24px ${MONO}`;
  ctx.fillText('Paid by card. Thank you!', W / 2, y);

  return finish(canvas);
}

export const CARD_ASPECT = 512 / 300;

/** One person's share of the bill, as a floating card. */
export function shareCardTexture(friend: Friend, amount: bigint, label: string) {
  const W = 512;
  const H = 300;
  const { canvas, context: ctx } = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  roundRect(ctx, 4, 4, W - 8, H - 8, 34);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Colour tab matching the person's figure.
  ctx.save();
  ctx.clip();
  ctx.fillStyle = friend.colour;
  ctx.fillRect(0, 0, 18, H);
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#102120';
  ctx.font = `600 46px ${DISPLAY}`;
  ctx.fillText(friend.name, 52, 82);
  ctx.fillStyle = '#4c605d';
  ctx.font = `500 26px ${SANS}`;
  ctx.fillText(label, 52, 124);
  ctx.fillStyle = '#102120';
  ctx.font = `650 78px ${DISPLAY}`;
  ctx.fillText(formatPaise(amount), 48, 236);

  return finish(canvas);
}

/** Green "settled" badge with a tick. */
export function settledBadgeTexture() {
  const S = 256;
  const { canvas, context: ctx } = makeCanvas(S, S);
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 6, 0, Math.PI * 2);
  ctx.fillStyle = '#5fd08f';
  ctx.fill();
  ctx.strokeStyle = '#0b2a18';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(74, 132);
  ctx.lineTo(112, 170);
  ctx.lineTo(184, 92);
  ctx.stroke();
  return finish(canvas);
}

/** The view through the window: flats with a few lights on at night, or a bright sky by day. */
export function windowTexture(daytime = false, seed = 7) {
  const W = 512;
  const H = 320;
  const { canvas, context: ctx } = makeCanvas(W, H);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, daytime ? '#8fcbe3' : '#0d2b3a');
  sky.addColorStop(1, daytime ? '#e3f2f2' : '#1c4a55');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  let state = seed;
  const random = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };

  const buildings = [
    { x: 10, w: 130, h: 220 },
    { x: 150, w: 110, h: 280 },
    { x: 270, w: 140, h: 190 },
    { x: 420, w: 90, h: 250 },
  ];
  if (daytime) {
    // A soft sun and a couple of clouds.
    ctx.fillStyle = 'rgba(255, 244, 214, 0.9)';
    ctx.beginPath();
    ctx.arc(392, 64, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    for (const [x, y, r] of [
      [90, 70, 26],
      [120, 62, 32],
      [152, 72, 24],
      [250, 44, 18],
      [272, 40, 22],
    ] as const) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const b of buildings) {
    ctx.fillStyle = daytime ? '#9fb3b5' : '#0a1c22';
    ctx.fillRect(b.x, H - b.h, b.w, b.h);
    for (let wy = H - b.h + 16; wy < H - 10; wy += 26) {
      for (let wx = b.x + 12; wx < b.x + b.w - 14; wx += 22) {
        const r = random();
        if (daytime) {
          // Windows reflect the sky.
          ctx.fillStyle = r > 0.7 ? '#d7ecf0' : '#7f9799';
          ctx.fillRect(wx, wy, 11, 13);
        } else if (r > 0.62) {
          ctx.fillStyle = r > 0.9 ? '#9fe3e6' : '#f5b53d';
          ctx.globalAlpha = 0.55 + r * 0.4;
          ctx.fillRect(wx, wy, 11, 13);
          ctx.globalAlpha = 1;
        }
      }
    }
  }
  return finish(canvas);
}
