# Ally — the app

The 20 screens from [the canvas](https://claude.ai/code/artifact/79c438f6-8e8f-49fe-b122-0b02ebde136f),
built against the specs in [`docs/specs/`](../../docs/specs/). One responsive web app for phone, tablet
and laptop, with nothing to install.

## Run it

```bash
cd src/frontend && npm install && npm run dev
```

Then open <http://localhost:3100>. Sign-in is a link, not a real auth flow: tap **Continue with Google**
or **I already have an account** and you are Aarav, on day 12 in Bengaluru, which is the person the Home
mockup shows.

```bash
npm run build       # production build
npm run typecheck   # tsc --noEmit
node --test ../../tests/unit/*.test.ts ../../tests/integration/*.test.ts
```

## The three widths

One markup tree, three layouts, switched by the breakpoints in `app/globals.css`. Resize the window to
see it; there is no separate mobile build.

| Width | Navigation | Layout |
| --- | --- | --- |
| above 1100px | Left sidebar, 232px | Two columns |
| 861 to 1100px | Left sidebar, 200px | Two columns |
| 860px and below | **Bottom tab bar** | Single column, main region scrolls inside a `100vh` shell |

Screens that pair two columns on a laptop collapse in a defined order. On Home the curated rail
(Essentials, then Based on what you told us) sits beside the progress rail (plan, last question,
history), and on a phone the curated rail comes first: what to do now before where you are up to. On
Ask the controls sit beside the results. On the locals map the map sits beside the profile sheet. In
Chats the list sits beside the open conversation and disappears entirely on a phone, because a phone is
too small for both.

## The onboarding flow

Five questions are mandatory, in this order: your name, whether you are new to
the city, where you moved from, when you arrived, and tell us something about
yourself. Everything else can be skipped. This diverges from R-03's blanket
"every question skippable" and is recorded in
[`docs/specs/onboarding-and-profile.md`](../../docs/specs/onboarding-and-profile.md)
section 0.1 as a PM decision the PRD has not caught up with.

**One rich answer replaces up to seven questions.** "Tell us something about
yourself" sits fifth and its prompt lists what to cover. Every later question
about your week, your food or how you meet people is asked only if that answer
did not already cover it, and Ally then says which ones it skipped.

| Path | Questions asked |
| --- | --- |
| New to the city, sparse answer | 27 |
| New to the city, full answer | 20 |
| Already settled | 21 |

Coverage detection is `lib/coverage.ts`. The bias is towards asking: a missed
match costs one extra question, a false match loses information Ally never has.

## Signing in, and the two roles

Sign up with email or with Google — the Google route asks for the address
rather than running OAuth — and both send a confirmation email. The session
starts on confirming it, never before. `/login` is the way back in.

**There is no role selection anywhere, by design.** A moderator is recognised
by their email address, through `rules.roleForEmail`, at every sign-in. The
`Account` type has no role field, so there is nothing for a form or a request to
set. A user who types `/moderator` gets a 404, not a 403: the console's
existence is not confirmed to them.

The demo accounts, both with the password `ally-demo-password`, shown on the
login screen:

| Address | What it opens |
| --- | --- |
| `priya@example.in` | The seeded demo account, a settled local in Koramangala. A newcomer exists only through a real signup and onboarding (PM request 2026-12-03) |
| `moderator@ally.example.in` | The moderator console, and nothing else |

Password hashing (scrypt, salted per account), the single-use 48-hour confirm
tokens and the opaque session cookie are all real. **Email delivery is stubbed**:
the message lands in an in-process outbox rendered at `/dev/mail`, where the
confirmation link works. Nothing leaves the machine, and that route would not
exist in production.

## Connecting WhatsApp, email and the calendar

Ally reaches out first, for people who will not open the app and ask, so it
needs a channel. Home carries a prompt in the same pattern as the verification
item, and `/settings` has the full section.

Three separate grants. Connecting WhatsApp never implies email, and neither
implies Google Calendar, which is optional, reads nothing, and still needs its
own yes per rhythm slot before a single event is written. A number given here is
never shown to another member: only the last four digits are kept for display.

The calendar grant is real when the OAuth key pair is set: "Connect Google
Calendar" here, and "Add to Google Calendar" on a rhythm slot, send the person
to Google for the `calendar.events` scope alone — never at sign-in — and the
refresh token is stored encrypted. Ally writes one repeating event per slot and
reads nothing. Without the key pair the buttons stay in-process, like every
other stub. See
[`docs/specs/rhythm-and-calendar.md`](../../docs/specs/rhythm-and-calendar.md)
section 3.5.

## What is real here, and what is not

**Real**, and the reason the app is worth looking at rather than just the mockups:

- **The ten fixed rules**, in `lib/rules.ts`, as pure functions with no I/O. 20 km, same city always for
  company, opt-in only, each helper's own limits, broker labels, Lanterns on a yes only, the 14-day
  verification window, the 6-hour moderation clock, the budget tolerance, and who may share a number.
- **The grounding ledger.** Every request records the sources it fetched *before* anything is written,
  and a claim citing a source that was not fetched is stripped. See `lib/store.ts`, `collectSources`.
- **Code fills in the facts.** Distance, travel time, hours, price, rating and links are substituted by
  the application from the source payload. The only thing the "writer" produces is the one-line reason,
  and `rejectModelFacts` throws if a number or a link appears in it.
- **Confidence is computed by the app**, never reported by a model, and appears only inside the Source
  popover. Because the two data thresholds are still unset in the PRD, **High is unreachable** and the
  reason says so.
- **The safety flag counts verified authors only.** Google's rating is rendered beside it and never
  counted into it. Under the minimum sample, no flag renders at all.
- **Matching**, with every rejection recorded in the store with its reason. None of it is shown: the
  map shows who is here, never who was excluded and why (2026-12-02 review).
- **Chat**: persisted before any check runs, then the banned-word list, then the content check. A blocked
  message is visible to its sender alone and never delivered. First block warns, second opens a case.
- **The distress interrupt**: support resources replace the result, never accompany it.
- **Moderation**: the queue ordered by urgency then deadline, and a reported conversation readable only
  when the reporter shared it. With the toggle off the thread is never fetched.

**Stubbed**, and marked `STUB` at each seam:

- **The ten model calls.** The router is keyword-based; the "writer" composes a reason from a place's
  recorded qualities. **No model is called and nothing leaves the machine.** Each stub keeps the input
  and output shape from [`docs/specs/ai-calls.md`](../../docs/specs/ai-calls.md), so swapping in a real
  call is a provider change rather than a rewrite.
- **The answer checker** runs the checks that are code anyway. The real one is a separate model from a
  different family ([ADR-0003](../../docs/engineering/decisions/adr-0003-answer-checker-different-model-family.md)).
- **Google Places, Maps, Geocoding and Calendar; the web search; speech to text; WhatsApp and email.**
  Places come from `lib/seed.ts`. The map on S10 is a schematic that receives exactly the payload the
  real one would: an area centroid and nothing else. The mic fills in a canned transcript after a pause,
  and shows it as editable text, which is the real interaction.
- **Google sign-in and the Calendar write, round trip.** With
  `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` set, S1 and S1b run the real OAuth code flow
  with PKCE (`lib/google-oauth.ts`), and the calendar grant in
  [`docs/specs/rhythm-and-calendar.md`](../../docs/specs/rhythm-and-calendar.md) section 3.5 runs
  against Google too: `calendar.events`, one repeating event per slot, refresh token encrypted at
  rest, reads nothing. Without the key pair the address stub stays, and a key in the environment is
  the whole difference.
- **Auth, when the OAuth key pair is unset.** Passwords, confirmations and sessions are real; the
  Google hand-off is the address stub described above.
- **Persistence.** State lives in a module-level object and resets when the server restarts.

## Where the app server went

[ADR-0001](../../docs/engineering/decisions/adr-0001-separate-app-server-from-next-js.md) specifies a
separate NestJS server, and that is still the target. Here its logic sits in `lib/store.ts` behind Server
Actions, so the app runs with one command and no database. Every mutation still executes on the server,
so the browser holds no keys and calls no model or outside tool directly, which is the property PRD 10.1
actually requires. The function boundaries match the endpoints in
[`docs/specs/openapi.yaml`](../../docs/specs/openapi.yaml).

## Layout

```
app/
  page.tsx                    S1  Welcome and sign up, email or Google
  login/                      S1b Log in, for an account that already exists
  signup/sent/                    Check your email
  signup/confirm/                 Confirm the address, start the session, route by role
  dev/mail/                       The stubbed mailbox. Would not exist in production
  logout/                         POST only
  consent/                    S2  Consent gate, all five disclosures
  onboarding/                 S4  One question per screen
  onboarding/review/          S5  Check your profile
  verify/                     S6  Verify your ID, with a real file upload
  emergency/                  S17 Emergency — OUTSIDE the tab shell, static, works offline
  danger/                         redirects to /emergency, so old links never 404
  (app)/                          the seven-tab shell
    home/                     S3+S7  pre- and post-onboarding Home, with the Ask bar
    ask/, ask/[requestId]/    S8  Ask, and its four result states
    picks/[placeId]/          S9  Pick details
    requests/[requestId]/people/  S10 Locals map
    chats/, chats/[threadId]/ S11, S12
    plan/                     S13
    rhythm/                   S14
    settings/                 S15 Profile, how Ally reached you, check-ins, delete account
    reports/                      Helping others and its impact, settle-in progress, rhythm
    profile/                   S18b The person's own page: story, summary at a glance, basics, likes and dislikes
    me/                           redirects to profile; me/reports is the abuse-report flow
  moderator/                  S20 Queue and case detail, behind the role gate (404 for a user)
components/
  Nav.tsx                     side nav and bottom bar, one component two forms
  AreaSelect.tsx              the search area, which drives Curated and the next question
  Lantern.tsx                 the lantern mark, beside a count
  RhythmCharts.tsx            the rhythm's own progress, inline on S14
  Trust.tsx                   PickCard, SourceLink, LikeButton, SafetyFlag, PersonSheet, SafetyMenu
  States.tsx                  Working, Empty, NotSure, NoLocals, SupportResources, TryAgain
lib/
  rules.ts                    the fixed rules. Imports nothing from the AI layer
  auth.ts                     accounts, scrypt passwords, confirm tokens, sessions. No next/headers
  session.ts                  the cookie and requireUser(), the gate on every signed-in screen
  mail.ts                     the stubbed mail transport
  store.ts                    the app server: pipeline, matching, chat, moderation
  seed.ts                     Bengaluru: areas, 9 people, 12 places, checked content
  actions.ts                  Server Actions, one per mutation
  types.ts, format.ts
```

## The component contracts

`components/Trust.tsx` is where product rules become type errors rather than review comments.

- **`PickCard` cannot render without `distanceM`, `reason` and `source`.** All three are required props,
  so forgetting one is a compile error, and an empty reason throws at runtime.
- **There is no `confidence` prop on `PickCard`.** Confidence exists only inside `SourceLink`.
- **`SafetyFlag` requires `count` alongside `percent`**, so "80% say it's safe" can never be rendered
  from four people without the four being visible.
- **`PublicPersonView` has no field for gender, age band, phone, email or a coordinate.** Adding one is
  visible in the diff.

## Verification

229 tests, all passing:

```bash
node --test ../../tests/unit/rules.test.ts ../../tests/unit/onboarding.test.ts \
            ../../tests/integration/behaviour.test.ts ../../tests/integration/connections.test.ts
```

`tests/unit/onboarding.test.ts` covers the question order, the mandatory set,
both branches and the coverage rule; it caught two real bugs, an id collision
and a regex that matched "introvert" but not "introverted".
`tests/integration/connections.test.ts` covers the three grants staying
independent. `tests/unit/rules.test.ts` is the test-vector table from
[`docs/specs/fixed-rules.md`](../../docs/specs/fixed-rules.md), including the cases that pass a naive
implementation and still break the rule — the city check running before the distance check is the sharp
one. `tests/integration/behaviour.test.ts` drives the pipeline: the distress interrupt, the grounding
ledger, the hard filters, the content check on Hinglish, Lanterns, the moderation consent gate.

**Not verified visually.** No browser was available in the session that built this, so the three layouts
were confirmed from the served markup and CSS rather than from screenshots: both navigation forms are in
the markup, and the breakpoints, the 44px minimum targets, the collapsing grids and the reduced-motion
alternative are all in the stylesheet. Open it at three widths before trusting the layout.

## Known deviations from the specs

Both are deliberate and marked in the code.

1. **`DEMO_MIN_VERIFIED_FLAGS` in `lib/rules.ts`.** The spec says the safety flag renders nothing while
   the real threshold is unset, which is right for production and would also make the feature invisible
   here. This build uses 3 as a minimum sample. Production must delete that constant.
2. **`IMPACT_MIN_COHORT` in `lib/store.ts`.** Suppressing the helper's outcome breakdown below five
   people is not in the PRD. It is the only way to satisfy R-32 at launch numbers, where "1 of 1 person
   you helped feels settled" identifies that person.

Nothing that is undecided in the PRD was given a guessed value. The unset product rules behave as the
specs say they must: the no-reply nudge never fires, "Tell me when someone joins" is not rendered,
closing-soon filtering does not run, and High confidence is unreachable.
