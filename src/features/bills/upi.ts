/**
 * UPI payment links (NPCI "upi://pay" deep links), which any UPI app opens or scans as a QR code.
 *
 * Opening the link or scanning the code only fills in the payment for the payer to approve in their
 * own app. It never means the payment happened, so nothing here marks anything as paid.
 */
import { paiseToDecimal } from '@shared/money.ts';

export const UPI_ID = /^[a-zA-Z0-9.\-_]{2,200}@[a-zA-Z]{2,64}$/;

export interface UpiPayment {
  upiId: string;
  payeeName: string;
  amount: bigint;
  note: string;
}

/** upi://pay?pa=…&pn=…&am=…&cu=INR&tn=… ; null when the UPI ID is missing or malformed. */
export function upiLink({ upiId, payeeName, amount, note }: UpiPayment): string | null {
  if (!UPI_ID.test(upiId)) return null;
  const params = [
    ['pa', upiId],
    ['pn', payeeName.slice(0, 50)],
    ...(amount > 0n ? [['am', paiseToDecimal(amount)]] : []),
    ['cu', 'INR'],
    ['tn', note.slice(0, 50)],
  ];
  return `upi://pay?${params.map(([k, v]) => `${k ?? ''}=${encodeURIComponent(v ?? '')}`).join('&')}`;
}
