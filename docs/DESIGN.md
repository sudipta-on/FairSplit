# FairSplit design system

The tokens live in `src/styles/tokens.css`, the primitives in `src/components/ui`, and the frame in `src/components/layout`. To see everything in both themes, run `npm run dev` and open `/dev/gallery` and `/dev/shell`.

## Direction

FairSplit is for students in Indian shared flats and hostels who keep track of shared money. The visual language borrows from that setting instead of generic fintech:

- **Peacock teal** is the single brand accent. It's distinctive and calm, and it doesn't clash with the money colours.
- **Money colours are semantic and are never decoration:** chili red means *you owe*, leaf green means *you'll receive*, marigold means *waiting for confirmation*.
- **One bold element:** a person's balance, set large in Bricolage Grotesque with the ₹ sign and the paise tucked small, so the whole-rupee figure reads first. Everything around it stays quiet.
- **Glass is only for floating chrome** (bottom nav, sticky header, toasts). Content surfaces are solid with hairline borders.

## Tokens

| Role | Light | Dark |
|---|---|---|
| canvas / surface / sunken | `#f2f5f4` / `#ffffff` / `#e9efed` | `#0a1312` / `#121d1c` / `#0e1817` |
| ink / muted ink | `#102120` / `#4c605d` | `#e7efed` / `#a1b2af` |
| accent (peacock) | `#0b6e79` | `#3fc1c9` |
| owe (chili) | `#b8312a` | `#ff7a70` |
| receive (leaf) | `#1a7340` | `#5fd08f` |
| pending (marigold) | text `#9a5b00`, fill `#f2a516` | `#f5b53d` |

All text tokens meet WCAG AA on their surfaces and on their own soft tints. axe runs in CI against both themes.

**Type:** Bricolage Grotesque (display: headings, balance figures) and Instrument Sans (UI and body). Amounts use `tabular` (tabular, lining figures) so columns line up, and the e2e suite checks that both fonts load and contain the ₹ glyph. Negative amounts use a true minus sign (−), not a hyphen.

**Scale (rem):** caption 0.75 · small 0.875 · body 1 · lead 1.125 · title 1.375 · headline 1.75 · display 2.75 · figure 3.5.

**Radii carry hierarchy:** controls 14 px, cards 20 px, sheets 28 px, pills and avatars fully round.

## Rules

1. Phones first: tap targets of at least 44 px, primary actions in the bottom third, secondary actions in bottom sheets, and safe-area insets respected.
2. Motion responds to what someone did (opening a sheet, confirming). No decorative looping motion in the app, and `prefers-reduced-motion` is always honoured.
3. Copy uses plain verbs and sentence case. A button and its confirmation share a verb ("Save changes" → "Changes saved"). Errors say what happened and how to fix it.
4. Components never compute money. They format values they're given (`lib/money.ts`).
5. Every control does something. Nothing ships as a placeholder.
