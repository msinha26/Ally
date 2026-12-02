# Frontend implementation

Routes, the component contracts that make product rules unbreakable, and every shared state.

**Location:** `src/frontend/`. Visual tokens are in
[`../design/design-guidelines.md`](../design/design-guidelines.md); the screen-to-route mapping is in
[`../design/design-spec.md`](../design/design-spec.md); the mockups are in
[`../design/mockups/screens/`](../design/mockups/screens/).

---

## 1. Stack decisions that affect how you write code

| Concern | Choice | Consequence |
| --- | --- | --- |
| Rendering | Server Components by default; Client Components only where there is state or an event handler | Home and For-you must paint within 2 s (PRD 9.2), so the first paint must not wait on the AI path |
| Server state | TanStack Query | Request-scoped caching, retry, background refetch |
| Client state | Zustand, one small store per concern | Only three genuinely exist: onboarding progress, the Ask composer, the chat draft |
| Forms | react-hook-form + Zod, **schemas imported from `src/shared/`** | One validation definition, enforced both sides |
| Realtime | Socket.IO client | 2-second chat delivery |
| Styling | Tailwind, tokens from the design guidelines mapped into `tailwind.config.ts` | |
| i18n | next-intl, English only at launch | PRD 9.1 limits the MEP to English, but more languages are planned, so no string is hardcoded in a component |

### 1.1 No AI SDK in the browser, and no streaming chat UI

PRD 10.1: the web app "never calls an AI model or an outside tool directly, and holds no secret keys."

**No token streaming.** Every generation passes the answer checker before anything is shown, so partial
tokens must never reach the screen — an unchecked draft on screen would violate PRD 8.1. Results appear
whole, after the check. The loading state is named and specific instead: "Looking near HSR Layout…".

This is the single most likely thing for a developer to add back out of habit. It would break the product's
central guarantee.

---

## 2. Route tree

```
app/
├─ (public)/
│  ├─ page.tsx                     S1  Welcome and sign in
│  └─ safety/page.tsx                  "How Ally keeps you safe" sheet
├─ (auth)/
│  ├─ consent/page.tsx             S2  Consent gate
│  ├─ onboarding/page.tsx          S4  One question per screen
│  ├─ onboarding/review/page.tsx   S5  Check your profile
│  └─ verify/page.tsx              S6  Verify your ID
├─ (app)/                              layout: SideNav | BottomNav + tab shell
│  ├─ home/page.tsx                S3+S7 pre- and post-onboarding Home
│  ├─ ask/page.tsx                 S8  Ask
│  ├─ picks/[placeId]/page.tsx     S9  Pick details
│  ├─ requests/[requestId]/people/page.tsx   S10 Locals map
│  ├─ chats/page.tsx               S11 Chats list
│  ├─ chats/[threadId]/page.tsx    S12 Chat
│  ├─ plan/page.tsx                S13 Settle-in plan
│  ├─ rhythm/page.tsx              S14 Rhythm
│  └─ me/
│     ├─ page.tsx                  S15 How Ally sees you
│     ├─ reports/page.tsx          S16 Report and My reports
│     ├─ progress/page.tsx         S18 Your progress
│     └─ impact/page.tsx           S19 Your impact
├─ danger/page.tsx                 S17 I'm in danger — OUTSIDE the tab shell
└─ moderator/
   ├─ page.tsx                     S20 Queue
   └─ cases/[caseId]/page.tsx          Case detail
```

### 2.1 Four routing decisions that are requirements

1. **Ask is not a tab.** The Ask bar sits at the top of Home. Asking opens S8; the picks for the latest
   question also persist on Home under "For your latest question" (PRD 7.1).
2. **The map is not a tab.** S10 is always reached with a request id, because it only ever shows the
   people notified for one request. There is no directory of people nearby, because PRD 4.6 forbids
   public profiles. A route like `/people` must not exist.
3. **S17 is outside the tab shell**, statically rendered, exempt from the consent gate, and must work
   offline.
4. **The five tabs are Home, Chats, Plan, Rhythm, Me.** Side nav above 860 px, bottom bar at or below.

---

## 3. Component contracts

These are not style guidelines. Each makes a product rule impossible to break by making the illegal state
unrepresentable in the type system.

### 3.1 `PickCard` — cannot render without distance, reason and source

```ts
interface PickCardProps {
  name: string;
  distanceM: number;          // required, not optional
  reason: string;             // required, non-empty asserted at runtime
  source: SourceRef;          // required. There is no way to omit it
  safetyFlag?: SafetyFlag;    // optional ONLY because absence is meaningful
  onLike(): void;
  onSave(): void;
}
```

PRD 8.1: "Never show a pick without distance, a reason and a 'Source' link." Making the three required
props means a developer who forgets one gets a type error, not a quiet omission in production.

**There is no `confidence` prop.** Confidence appears only inside `SourcePopover`.

### 3.2 `SourcePopover` — the only place confidence appears

```ts
interface SourcePopoverProps {
  sourceName: string;
  sourceDate: string;
  confidence: 'high' | 'medium' | 'low';
  confidenceReason: string;
  openUrl: string;            // "takes the person to the exact page the data came from"
}
```

PRD 11.7. The Open button is required: a source the person cannot visit is not a source.

### 3.3 `SafetyFlag` — renders only from verified-user data

```ts
type SafetyFlag =
  | { kind: 'safe';    percent: number; count: number; google: GoogleContext }
  | { kind: 'caution'; percent: number; count: number; google: GoogleContext };
// null/undefined means NO FLAG, which is NOT a negative signal.

interface GoogleContext { rating: number; reviewCount: number; summary: string; reviewsUrl: string; }
```

`count` is required alongside `percent`, so "80% say it's safe" can never be rendered from four people
without the four being visible. `google` is required, because Google's rating, review count and summary
are shown beside the percentage with Google's credit and a link (PRD 8.1, 10.3).

### 3.4 `PersonSheet` — structurally incapable of leaking

```ts
interface PersonSheetProps {
  displayName: string;
  photoUrl: string | null;
  verified: boolean;
  labels: Label[];              // broker, business
  lanterns: number;
  badge: BadgeCode | null;
  yearsInCity: number;
  languages: Array<{ code: string; level: 'basic' | 'conversational' | 'fluent' }>;
  areas: string[];
  interests: string[];
  topics: string[];
  shared?: string[];            // for company: what the two share
}
// NO gender. NO ageBand. NO phone. NO email. NO coordinate.
// Adding any of them is a privacy review, and the type makes it visible in the diff.
```

### 3.5 `SafetyMenu` — mounted in four places

Report, Block, I'm in danger. Mounted in every chat, every profile sheet, every map pin, and the main
menu (R-27). A test asserts all four mount points.

### 3.6 `LocalsMap` — pins carry no person's location

```ts
interface MapPin {
  helperId: string;
  areaCentroid: { lat: number; lng: number };   // the AREA's centroid
  areaName: string;
  replied: boolean;
}
```

Several helpers in one neighbourhood share an identical centroid. That is the intended behaviour, not a
collision to resolve, and it is what makes the pin neighbourhood-level.

---

## 4. Shared states

Built once in `components/states/` and used everywhere.

| State | Component | Rule |
| --- | --- | --- |
| Loading | `<Working label="Looking near HSR Layout…" />` | **Named and specific. Never a bare spinner** |
| Empty | `<Empty action={…} />` | `action` is a **required** prop: every empty state must offer a way out |
| No good fit | `<NotSure />` | "I'm not sure" plus Ask locals, after two checker failures |
| No one nearby | `<NoLocals area="Indiranagar" />` | Ally's own answer, housing sites where relevant. **Does not render "Tell me when someone joins"** while that feature is undefined |
| Distress | `<SupportResources />` | Tele-MANAS 14416 and 112. **Rendered in place of results, never alongside them** |
| Error | `<TryAgain />` | After one retry. **Never shows a guess** |
| Blocked message | inline in the composer | Fixed copy: "You can't send this on Ally." |
| Offline | banner; `/danger` stays reachable | The emergency screen must not depend on the network |

### 4.1 `<SupportResources />` replaces, never accompanies

```tsx
// Correct
if (result.kind === 'support_resources') return <SupportResources {...result} />;

// WRONG. PRD 8.3: never suggest an outing to someone signalling distress.
return <><SupportResources /><PickList picks={picks} /></>;
```

The API returns the distress response **instead of** a result, so the second shape has nothing to render.
The type union is the enforcement.

---

## 5. Responsive behaviour

From `ally.css` and PRD 7:

| Width | Navigation | Layout |
| --- | --- | --- |
| > 1100 px | Side nav, 232 px | Two columns: `.cols` (1.5fr/1fr), `.cols-r`, `.cols-even` |
| 861–1100 px | Side nav, 200 px | Same grids |
| ≤ 860 px | **Bottom tab bar**, side nav hidden | Single column, grids collapse to `1fr`, gap 16 px, main region scrolls inside a `100vh` shell |

Content widths cap at 1040 px (`.wrap`), 760 px (`.mid`), 560 px (`.narrow`).

**Two-column pairings** (PRD 7): Home shows For-you beside helper questions and the plan; Ask shows its
choices beside the results; the locals map sits beside the profile; the chat list sits beside the open
chat.

**At phone width:** menus stack, toolbars wrap, and wide tables — the moderator queue — **scroll inside
their own container**. The page body never scrolls horizontally.

---

## 6. Accessibility

WCAG 2.1 AA, which India's GIGW and BIS IS 17802 are built on (PRD 9.6). A **build gate**, not a review
item: axe runs on every route at both widths and a serious or critical violation blocks the merge.

| Requirement | Implementation |
| --- | --- |
| 44 px minimum targets | Already in the stylesheet for `.btn`, `.btn2`, `.danger`, `.chip`, `.back`, the avatar. **Do not shrink any control below it** |
| 4.5:1 text contrast | The accent `#F2A7B8` is never a text colour; labels on it are `#4A1A2C` |
| Keyboard operation | Radix primitives for dialog, popover, tabs and switch. Visible focus rings, never removed |
| Screen reader | Real `<a>` and `<button>` elements, `aria-label` on icon-only controls, live regions for the Ask result and incoming messages |
| Reduced motion | `prefers-reduced-motion` respected; the blinking verification item becomes a static badge |
| Browsers | The last two versions of Chrome, Safari, Edge and Firefox |

**The blinking verification item** (PRD Journey 1 step 4, S3) needs the reduced-motion alternative
spelled out, because a blinking element is both a requirement and an accessibility hazard. Under reduced
motion it is a static high-contrast badge with the days remaining.

---

## 7. Performance

| Target | Budget |
| --- | --- |
| Home and For-you (PRD 9.2) | **2 s.** Server-render the shell and the plan card; stream the picks in |
| Ask answer (PRD 9.2) | **5 s**, server-side. The client shows `<Working>` with the area name |
| Chat delivery (PRD 9.2) | **2 s.** Optimistic bubble on send, resolved by `message:accepted` |
| JS on first load | ≤ 180 KB gzipped for the app shell. The map library loads **only** on S10 |

The Google Maps JavaScript library is dynamically imported on S10 alone. Loading it in the shell would
blow the Home budget for a screen most sessions never open.

---

## 8. What the frontend must never do

| Never | Why |
| --- | --- |
| Call a model or an external API directly | PRD 10.1. The browser holds no keys except the referrer-restricted Maps key |
| Stream generated tokens | Nothing unchecked may reach the screen |
| Render confidence on a card | PRD 8.1: only in the Source popover |
| Render a pick without distance, reason and source | The props make it impossible |
| Display a phone number or email for another user | Except a number its owner sent as chat text |
| Plot anything but an area centroid on a map | PRD 8.3 |
| Enforce authorisation in the UI alone | Every check is server-side; the UI only hides what the server would refuse |
| Show a bare spinner | Loading states are named |
| Gate `/danger` behind anything | Not auth state, not consent, not the network |

---

## 9. Tests

| Test | Asserts |
| --- | --- |
| `pick-card.spec.tsx` | Omitting distance, reason or source is a type error; an empty reason throws at runtime |
| `confidence-not-on-card.spec.tsx` | No card variant renders a confidence value, including as styling |
| `person-sheet.spec.tsx` | The rendered DOM contains no gender, age, phone, email or coordinate for any fixture |
| `safety-flag.spec.tsx` | A percentage never renders without its count or Google's context; absence renders nothing |
| `support-resources.spec.tsx` | The distress union has no branch that renders picks alongside it |
| `safety-menu-mounts.spec.tsx` | Present in chat, profile sheet, map pin and main menu |
| `no-people-route.spec.ts` | No route exists that lists people without a request id |
| `danger-offline.e2e.ts` | `/danger` renders with the network disabled and with no session |
| `a11y.e2e.ts` | axe on every route at 390 px and 1280 px, zero serious or critical |
| `reduced-motion.spec.tsx` | The verification item does not animate under `prefers-reduced-motion` |
| `responsive.e2e.ts` | Side nav above 860 px, bottom bar below; the moderator table scrolls in its container; the body never scrolls horizontally |
| `bundle-size.spec.ts` | The app shell stays under budget; the map library is absent from it |
| `no-stream.spec.ts` | No component subscribes to a token stream |
