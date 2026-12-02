# Ally — design guidelines

**Status:** derived, not authored. PRD section 7 refers to a design system file called `ally-design.md`
"in the project". That file was not supplied. Everything below is reverse-engineered from the one
authoritative styling artifact that does exist: `mockups/screens/ally.css`, the stylesheet every
artboard on the [Ally — screens and navigation](https://claude.ai/code/artifact/79c438f6-8e8f-49fe-b122-0b02ebde136f)
canvas links. Treat it as the implementation contract until `ally-design.md` is produced; if the two
ever disagree, `ally-design.md` wins and this file must be regenerated.

## 1. Colour

| Token | Value | Used for |
| --- | --- | --- |
| `--ally-ink` | `#121A2B` | Primary text, headings |
| `--ally-ink-muted` | `#5F6877` | Secondary text, labels, metadata |
| `--ally-surface` | `#FFFFFF` | Cards, side nav, bottom nav, inputs |
| `--ally-bg-from` | `#FFFFFF` | App background gradient, top |
| `--ally-bg-to` | `#F7F7F9` | App background gradient, bottom |
| `--ally-border` | `#ECECEF` | Card and nav borders, dividers |
| `--ally-border-strong` | `#DEDEE3` | Secondary button and chip borders |
| `--ally-accent` | `#F2A7B8` | Primary button fill, active chip border |
| `--ally-accent-ink` | `#4A1A2C` | Text on the accent fill, link hover |
| `--ally-accent-soft` | `#FDE6EC` | Selected chip fill |
| `--ally-accent-deep` | `#8C2F4B` | Links, selected chip text, "See" affordances |
| `--ally-danger` | `#B42318` | Destructive and emergency actions, borders and text |
| `--ally-safe-bg` | `#E3F4EC` | "Safe at night" flag pill background |
| `--ally-safe-ink` | `#17603F` | "Safe at night" flag pill text |

App background is a vertical gradient: `linear-gradient(180deg, #FFFFFF 0%, #F7F7F9 100%)`.

**Contrast.** The accent `#F2A7B8` is a light pink and is never used as a text colour. Button labels on
it are `#4A1A2C`, which clears 4.5:1. Links use `#8C2F4B` on white. Do not place `#F2A7B8` text on white
and do not use `--ally-ink-muted` below 12px, since NFR 9.6 requires 4.5:1 throughout.

## 2. Typography

Two families, loaded from Google Fonts in each artboard's `<helmet>`:

- **Plus Jakarta Sans** (500, 700, 800) for headings only.
- **Inter** (400, 500) for body text, buttons, chips, navigation.

| Role | Family | Size | Weight | Tracking |
| --- | --- | --- | --- | --- |
| `h1` page title | Plus Jakarta Sans | 32px, 25px below 860px | 700 | `-0.03em` |
| `h2` card title | Plus Jakarta Sans | 17px, often overridden to 15px in cards | 700 | `-0.02em` |
| Body | Inter | 14–16px | 400 | normal |
| Button | Inter | 15px | 500 | normal |
| Chip | Inter | 13px | 400 | normal |
| Label / eyebrow | Inter | 12px | 500 | normal |
| Metadata under a card title | Inter | 13px | 400 | normal |
| Flag pill | Inter | 11px | 500 | normal |

Line height is 1.15 for `h1` and 1.3 for `h2`. Give every family a real fallback stack: `'Inter', sans-serif`
and `'Plus Jakarta Sans', sans-serif` as the stylesheet does.

## 3. Spacing, radius and elevation

- **Spacing scale in use:** 4, 6, 8, 10, 12, 14, 16, 18, 24, 32, 40, 48, 56px. Vertical rhythm inside a
  column is `gap: 14px`; between stacked blocks in the page wrapper it is `gap: 16px`; between the two
  columns of a two-column screen it is `gap: 24px`, and `56px` for the marketing-style split on S1.
- **Radius:** 12px for buttons, secondary buttons and the danger button; 20px for cards; 999px for chips,
  the Ask bar and flag pills; 50% for the avatar.
- **Elevation:** cards carry `0 1px 2px rgba(18,26,43,.04), 0 10px 28px rgba(18,26,43,.05)`. A `.flat`
  card has no shadow and is the default for list rows; reserve the shadow for the first or primary card
  in a group and for the Ask bar.
- **Page padding:** 32px top / 40px sides on laptop, 28px at ≤1100px, 20px top / 18px sides at ≤860px.

## 4. Layout and breakpoints

One responsive web app, three widths, from one codebase (PRD 9.1).

| Breakpoint | Navigation | Columns |
| --- | --- | --- |
| > 1100px | Left side nav, 232px | Two columns via `.cols` (1.5fr / 1fr), `.cols-r` (1fr / 1.5fr) or `.cols-even` |
| 861–1100px | Left side nav, 200px | Same two-column grids |
| ≤ 860px | Bottom tab bar, side nav hidden | Single column, all grids collapse to `1fr`, gap drops to 16px |

Content widths: `.wrap` caps at 1040px, `.mid` at 760px, `.narrow` at 560px. At ≤860px the app becomes
`height: 100vh` with the main region scrolling, so the bottom tab bar stays fixed in view.

`.hide-sm` and `.show-sm` toggle elements between the two layouts; the avatar link in the Home header is
the canonical example, visible only on phones because the side nav carries it otherwise.

## 5. Components

- **Card** `.card`: white, 1px `--ally-border`, 20px radius, 16px padding. `.flat` removes the shadow.
- **Primary button** `.btn`: accent fill, `--ally-accent-ink` text, min-height 46px.
- **Secondary button** `.btn2`: white, `--ally-border-strong` border, min-height 44px.
- **Danger button** `.danger`: white, `--ally-danger` border and text, min-height 44px. Used for Block,
  Report and Call 112.
- **Chip** `.chip` / `.chip-on`: pill, min-height 38px. The selected state uses `--ally-accent-soft` fill,
  `--ally-accent` border and `--ally-accent-deep` text. Chips carry the Ask-screen mode switch
  (Answer / Find a place / Find company), the location choice and the audience choice.
- **Ask bar**: 54px tall pill, white, card shadow, placeholder "Ask anything, or tap the mic", with a
  40px accent pill labelled Ask on the right. Lives at the top of Home, not in a tab of its own.
- **Flag pill**: 11px, 999px radius, `--ally-safe-bg` on `--ally-safe-ink`. Only ever rendered when a
  real safety percentage exists (PRD 8.3); absence of a flag is not a negative signal.
- **Row** `.row`: space-between flex with 12px gap, for a title plus a trailing action or badge.
- **Label** `.label`: the 12px eyebrow above a list section ("For you", "History · last 90 days").

## 6. Accessibility

NFR 9.6 sets WCAG 2.1 AA as the bar, via India's GIGW and BIS IS 17802.

- Minimum interactive height is 44px, and the stylesheet already enforces it on `.btn`, `.btn2`,
  `.danger`, `.chip`, `.back` and the avatar. Keep it; do not shrink a control below 44px.
- Text contrast at least 4.5:1. See the warning in section 1 about the accent and muted ink.
- Everything reachable and operable by keyboard and screen reader. The mockups use real `<a>` elements
  and `aria-label` on icon-only controls; keep both when porting to React.
- Support the last two versions of Chrome, Safari, Edge and Firefox. Firefox has no built-in speech
  recognition, which is why speech-to-text is a server-side API call and not a browser feature (PRD 10.4).

## 7. Tone of voice

PRD 8.4 sets it: a thoughtful local friend, warm, plain, short. Ally suggests, the person decides.
When unsure it says so and offers locals. All ten prompts carry the same voice paragraph (PRD 12.6), so
UI copy and model output must read as one person. Specific copy rules that show up in the screens:

- Never state a fact without a Source link beside it.
- Never show a pick without distance and a reason.
- "I don't know, shall I ask locals?" is a correct answer, not a failure message.
- Blocked chat message copy is fixed: "You can't send this on Ally."

## 8. Assets

`assets/logos/` and `assets/favicon/` are empty. No logo, wordmark or favicon was supplied with the PRD
or the canvas. See the README in each folder for what is needed before the first public build.
