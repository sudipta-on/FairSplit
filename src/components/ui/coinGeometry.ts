/** The FairSplit coin: four quarters in the four friends' colours around a ₹. */
export const COIN_PIECES = ['#1aa3ad', '#e0a028', '#d0574e', '#7f8fd6'];
export const COIN_C = 32;
export const COIN_R = 25;

function quarter(index: number) {
  const a0 = (index * Math.PI) / 2 - Math.PI / 2;
  const a1 = a0 + Math.PI / 2;
  const mid = (a0 + a1) / 2;
  const point = (a: number) =>
    `${(COIN_C + COIN_R * Math.cos(a)).toFixed(2)} ${(COIN_C + COIN_R * Math.sin(a)).toFixed(2)}`;
  return {
    d: `M${String(COIN_C)} ${String(COIN_C)} L${point(a0)} A${String(COIN_R)} ${String(COIN_R)} 0 0 1 ${point(a1)} Z`,
    dx: Math.cos(mid),
    dy: Math.sin(mid),
  };
}

export const coinQuarters = COIN_PIECES.map((colour, index) => ({ colour, ...quarter(index) }));
