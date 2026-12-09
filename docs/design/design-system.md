# Fleqi design system (from the founder PDF)

> Source of truth: `Fleqi — Evidence in Motion.pdf` (Figma export, one 12560 x
> 22910 pt page holding 38 frames at 1440 px wide). Extracted text, glyph boxes,
> fill rectangles and rendered crops live outside the repo in
> `%TEMP%/opencode/fleqi-pdf/out`. This file records what the product
> implements; it is not a claim that the PDF is a complete spec.

## 1. Palette

Literal fills used by the board:

| Token | Value | Use |
|---|---|---|
| BLACK | `#000000` | ink, rules, primary button, active nav |
| WHITE | `#ffffff` | cards, nav rail |
| CANVAS | `#e5e5e5` | page background |
| MIST | `#f3f3f3` | secondary surface, hover |
| ASH | `#c6c6c6` | hairlines, table rules, inert badges |
| SMOKE | `#979797` | disabled, placeholder |
| SLATE | `#444444` | secondary text, mono labels |
| GRAPHITE | `#2f2f2f` | body text on white |
| MINT | `#d1ffca` | positive / simulated labels |
| YELLOW | `#fff100` | warning / refusal callouts |

Concept line in the board: “Editorial product system / warm gray · black ·
white · mint”. Square corners everywhere (`--fq-radius: 0`).

## 2. Type

The PDF outlines all text as Type3 glyphs (`/FigmaGlyphs`) and embeds no family
name, so the original face is not recoverable from the file. Measured from the
vector widths:

- display: condensed grotesk, ~0.43 em average cap advance, tight tracking;
- body: neutral grotesk, ~0.475 em average at 16 px;
- labels and receipts: monospaced, 10.5–12 px, uppercase, letter-spaced.

Implementation: self-hosted **Archivo** variable (width axis 62–125 %) at 70 %
for display and 78 % for the wordmark, 100 % for UI text, plus **IBM Plex
Mono** for receipts and labels. Licence files sit next to the woff2 in
`apps/web/public/fonts`. Swap through `--fq-font-display`, `--fq-font-ui`,
`--fq-font-mono` if the founder supplies the original family.

Scale observed on the board:

| Role | Size | Notes |
|---|---|---|
| wordmark `fleqi.` | 56 | lowercase, bold, tight |
| screen title | 92 (84 for the hero) | uppercase, 1–2 lines |
| metric hero | 112–130 | e.g. `21.0%`, `+6` |
| secondary headline | 28 | card titles |
| body | 16 | max ~68 ch |
| eyebrow / mono label | 12–15.6 | uppercase, tracking 0.06–0.08 em |

## 3. Shell geometry

- 1440 board, page background CANVAS; content column max 1120.
- Left rail 224–240 px, white, full height: wordmark, three mono metadata
  lines (`KESTREL / SAMPLE WORKSPACE / NN OF 10`, `WORKSPACE · REV n`,
  `FROZEN AS-OF ...`), 10 nav items, footer `ASK MODE / SIMULATED` +
  `EVIDENCE IN MOTION`.
- Active nav item is black with white text and a filled marker.
- Screen head: persistent Simulated label, title block left, status badge /
  primary action right, hairline rule under the head.
- Cards are white, square, 24–28 px padding, no shadow.
- Tables: black top rule, ASH row rules, mono uppercase column heads.
- Drawers slide from the right with a black left rule; confirm sheets are
  centred, white, square, black border.

## 4. Screen frames in the PDF

| # | Screen | Distinguishing state |
|---|---|---|
| 01 | Today | hero `FIND THE STALL. / CHOOSE THE NUDGE.`, evidence index |
| 02 | Setup | source rows with match rate and as-of |
| 03 | Knowledge | fact cards, Confirm/Edit/Reject, freeze action |
| 04 | Findings | hero `21.0%`, proposed mission |
| 05 | Mission | trace fields, contract, cost/limits |
| 06 | Leads | empty state `NO EXPERIMENT` |
| 07 | Draft review | exact draft, claim ledger, verdict |
| 08 | Approve email | `APPROVE THE EXACT EMAIL`, approval + undo |
| 09 | Settings | policy, caps, reset |
| 10 | Results | hero `+6`, arms, interval, post-touch |
| 11–12 | Loading / load error | skeleton and retry copy |
| 13–16 | Knowledge rev 2/3/4/0 | edit, reject, freeze, reset |
| 17–18 | Findings/Approve rev 4/7 | populated approval |
| 19–21 | Mission rev 4/5/5 | confirmed/declined variants |
| 22–24 | Leads rev 5, Results rev 0, Approve rev 0 | empty/refused |
| 25–35 | Revision variants | reset and re-run states |
| 36 | Approve | `THERE IS NOTHING TO APPROVE` |
| 37–38 | Approve/Results rev 0 | empty result |

## 5. Rules the visual pass must not break

- Persistent `Simulated` header on every screen and a badge on every
  sample-derived value (INV-29 / rendering contract).
- No business metric computed in the UI: values come from `WorkspaceView`.
- No new colour outside this palette; no rounded corners, gradients or
  stock imagery.
