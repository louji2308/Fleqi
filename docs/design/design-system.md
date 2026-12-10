# Fleqi design system

> Source of truth: the founder's single-file prototype `fleqi-demo.html`
> (spec §2 tokens, §2.3 type scale, §2.4 components, §8 shell). The embedded
> fonts were extracted from it; the CSS lives outside the repo in
> `%TEMP%/opencode/fleqi-html`. The earlier Figma-export PDF
> (`Fleqi — Evidence in Motion.pdf`) still describes the screen sequence, but
> its outlined type and square-corner styling are superseded by the prototype.
> This file records what the product implements.

## 1. Fonts

| Role | Family | Source |
|---|---|---|
| UI, display, body | **Figtree** (variable 300–700) | embedded in the prototype, self-hosted at `apps/web/public/fonts/figtree-300-700.woff2` |
| Receipts, ids, code, mono labels | **Red Hat Mono** (variable 300–700) | embedded in the prototype, self-hosted at `apps/web/public/fonts/red-hat-mono-300-700.woff2` |

Both are licensed under the SIL Open Font License 1.1 (`OFL.txt` beside the
woff2 files). Swap through `--fq-font-ui`, `--fq-font-display` and
`--fq-font-mono` in `packages/ui/src/tokens.css`.

## 2. Palette

Peacock means Fleqi; ink means the user; grey is context.

| Token | Value | Use |
|---|---|---|
| peacock-900 | `#024455` | deepest brand ink |
| peacock-700 | `#006881` | evidence links, agent dot, bars |
| peacock-500 | `#2494b3` | brand mid |
| peacock-300 | `#7abcd3` | brand light, interval segment |
| peacock-100 | `#d6f0fa` | brand wash, info chips |
| ink-900 | `#101819` | text, primary button, active nav |
| ink-700 | `#464f50` | secondary text |
| ink-600 | `#626b6c` | tertiary text, labels |
| ink-500 | `#747c7d` | hint text |
| ink-400 | `#868e8f` | input border, disabled |
| line-200 | `#dce3e4` | hairlines, table rules |
| mist-50 | `#f3f8f8` | cards, sidebar, hover |
| paper | `#ffffff` | page, active nav |
| good | `#1d7d3e` on `#e8fbeb` | pass / positive |
| warn | `#81520a` on `#fff4de` (icon `#e8a127`) | caution, simulated header |
| crit | `#ba2c25` on `#fff2f0` | refusal, danger |

No gradients or stock imagery; status always pairs a word with the colour.

## 3. Type scale (§2.3)

| Role | Size / line | Weight | Tracking |
|---|---|---|---|
| display XL | `clamp(56px, min(7.5vw, 12.5vh), 104px)` / 1 | 450 | −0.03em |
| display L (screen title) | `clamp(40px, 6vw, 64px)` / 1.06 | 450 | −0.025em |
| display S (hero) | `clamp(28px, 4vw, 40px)` / 1.1 | 450 | −0.015em |
| figure | 48 / 52 | 500 | tabular numerals |
| title L | 28 / 36 | 500 | |
| title M | 22 / 30 | 500 | |
| title S (card title) | 17 / 24 | 600 | |
| body L (lede) | 18 / 28 | 400 | |
| body | 15 / 22 | 400 | |
| small | 13 / 18 | 400 | |
| eyebrow | 12 / 16 | 600 | 0.08em uppercase |
| mono | 13 / 18 (Red Hat Mono) | 500 | |

## 4. Space, radii, motion

- Space scale: 4, 8, 12, 16, 24, 32, 48, 64, 96, 128 px (`--fq-s1`…`--fq-s10`).
- Radii: inputs 12, cards 16, modals 24; buttons and chips are full pills.
- Motion: quick 120 ms, standard 200 ms, travel 320 ms, out 220 ms, data
  400 ms, wash 1200 ms, easing `cubic-bezier(0.2, 0, 0, 1)`. Reduced-motion is
  honoured globally.

## 5. Components (§2.4)

- **Buttons** are pills, 40 px tall (52 px large, 32 px small), 0 24 px padding,
  weight 600. Primary is ink-on-white and appears once per view; outline is a
  1.5 px ink border; ghost and text are secondary.
- **Cards** are mist surfaces, 16 px radius, 24 px padding, no border or shadow.
- **Inputs** are 40 px, 1.5 px `ink-400` border, 12 px radius; focus turns the
  border ink.
- **Chips / badges** are 26 px pills at 13 px / 500 with a word, never colour
  alone.
- **Status glyphs** always pair a glyph and a word.
- **Receipt underlines** are 2 px dotted ink-500 and open the source.
- **Tables**: 12 px uppercase `ink-600` heads, 14 px `ink-700` cells, hairline
  row rules, mist hover.
- **Drawers** slide from the right (560 px); **sheets/modals** are centred,
  520 px, 24 px radius.

## 6. App shell (§8)

- Sidebar 248 px, mist background, full height: wordmark (`fleqi.` 26 px /
  600), mono metadata lines, ten nav items in 10 px-radius rows with a white
  active pill, footer with mode and a sign-out control.
- Main content: 32 px padding, max width 1200 px.
- Screen head: editorial title left, badges/actions right, hairline below.
- Mobile: the sidebar stacks above the content and nav items wrap.

## 7. Screen sequence

The ten routes and their states come from the PDF frame inventory (see
`PRODUCT-TODO.md` P-6.9): Today, Setup, Knowledge, Findings, Mission, Leads,
Draft review, Approve email, Settings, Results. The prototype supplies the
visual language for them; it does not add business behaviour.

## 8. Rules the visual pass must not break

- Persistent `Simulated` header on every sample screen and a badge on every
  sample-derived value (INV-29 / rendering contract); live workspaces show
  neither.
- No business metric computed in the UI: values come from `WorkspaceView`.
- No colour outside this palette.
