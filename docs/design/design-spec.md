# Ally — design spec

This file is the index between three things that must stay in step: the screen definitions in
**PRD section 7** (`../product/prd.md`), the pixel mockups on the **canvas**, and the **routes** the
Next.js app will expose. It does not restate what each screen shows; PRD 7.2 is the source for that and
is not duplicated here. It settles the mapping, the navigation model, the shared states, and the open
questions a developer would otherwise have to guess at.

- **Live clickable mockups:** [Ally — screens and navigation](https://claude.ai/code/artifact/79c438f6-8e8f-49fe-b122-0b02ebde136f).
  Press Play on S1 and tap through. Every screen exists twice, once at 1280×900 for laptop and tablet and
  once at 390×844 for phone.
- **Local copies of the markup:** `mockups/screens/`. See the README there for what those files are and
  what they do and do not render.
- **Visual tokens:** `design-guidelines.md`.

## 1. Screen inventory

20 screens, 5 tabs. Artboard files are relative to `mockups/screens/`; the phone variant of each is the
same name prefixed `Phone`.

| ID | Screen | Artboard | Journeys | Proposed route | Role |
| --- | --- | --- | --- | --- | --- |
| S1 | Welcome and sign in | `Main.dc.html` | 1 | `/` | public |
| S2 | Consent | `Consent.dc.html` | 1 | `/consent` | authenticated |
| S3 | Home before onboarding | `HomeSetup.dc.html` | 1 | `/home` (pre-onboarding state) | newcomer |
| S4 | Onboarding | `Onboarding.dc.html` | 1 | `/onboarding` | newcomer, helper |
| S5 | Check your profile | `CheckProfile.dc.html` | 1 | `/onboarding/review` | newcomer, helper |
| S6 | Verify your ID | `VerifyID.dc.html` | 1, 10 | `/verify` | all members |
| S7 | Home | `Home.dc.html` | 2, 5, 6, 14 | `/home` | newcomer, helper |
| S8 | Ask | `Ask.dc.html` | 2, 4, 9 | `/ask` | newcomer, helper |
| S9 | Pick details | `PickDetails.dc.html` | 2, 5, 8 | `/picks/[placeId]` | newcomer, helper |
| S10 | Locals map | `LocalsMap.dc.html` | 3, 4, 9 | `/requests/[requestId]/people` | newcomer, helper |
| S11 | Chats | `Chats.dc.html` | 3, 9, 14, 16 | `/chats` | all members |
| S12 | Chat | `Chat.dc.html` | 3, 9, 14, 15, 16 | `/chats/[threadId]` | all members |
| S13 | Settle-in plan | `Plan.dc.html` | 6 | `/plan` | newcomer |
| S14 | Rhythm | `Rhythm.dc.html` | 8 | `/rhythm` | newcomer, helper |
| S15 | Me: How Ally sees you | `Me.dc.html` | 10, 13 | `/me` | all members |
| S16 | Report and My reports | `Reports.dc.html` | 11, 15 | `/me/reports` | all members |
| S17 | I'm in danger | `Danger.dc.html` | 11 | `/danger` | all members |
| S18 | Your progress | `Progress.dc.html` | 7B, 12 | `/me/progress` | newcomer |
| S19 | Your impact | `Impact.dc.html` | 12, 14 | `/me/impact` | helper |
| S20 | Moderator console | `Moderator.dc.html` | 1, 15 | `/moderator` | moderator, super admin |

Shared navigation chrome: `SideNav.dc.html` (232px, laptop and tablet) and `BottomNav.dc.html`
(390×72, phone). These are not screens and get no route; they become one layout component with two
rendered forms.

## 2. Navigation model

Five tabs, in a left sidebar above 860px and a bottom bar at or below it: **Home, Chats, Plan, Rhythm, Me.**

Four decisions in PRD 7.1 that constrain the implementation and must not be quietly reversed:

1. **Ask is not a tab.** The Ask bar sits at the top of Home. Asking opens S8; the picks for the latest
   question also persist on Home under "For your latest question".
2. **The map is not a tab.** S10 only ever shows the people notified for one specific request, so it is
   always reached with a request id. There is no directory of people nearby, because PRD 4.6 forbids
   public profiles.
3. **Chat layout splits by width.** On a phone, S12 is its own screen. On laptop and tablet the chat list
   and the open chat share one screen, and the locals map sits beside the profile sheet.
4. **Safety is always one tap away.** Report, Block and "I'm in danger" appear in the menu of every chat,
   every profile, every map pin, and the main menu.

Notification routing: a helper's question opens the chat, a weekly check-in opens S18, a rhythm reminder
opens S14.

## 3. States every screen must implement

The PRD specifies per-screen states in 7.2. These four recur and should be built once as shared UI:

- **Loading.** Named and specific, not a spinner: "Looking near HSR Layout…". Home and For you must
  settle within 2s, an Ask answer within 5s (PRD 9.2).
- **Empty with a way out.** A category with no fitting result says so and offers Ask locals. No one within
  20 km says "No one near Indiranagar has joined yet" and offers Ally's own answer, housing sites, and
  "Tell me when someone joins".
- **Not sure.** When the answer checker fails an item twice, the user sees "I'm not sure" and an offer to
  ask locals. This is a first-class state, not an error toast.
- **Distress interrupt.** Any screen that accepts free text can return the distress path instead of its
  normal result: Tele-MANAS 14416 and 112, no outing suggestion, moderator alerted (PRD 8.6).

## 4. Trust affordances, on every result

PRD 8.1 makes these non-negotiable, and they are the most commonly missed detail when building from a
screenshot:

- A pick never renders without **distance**, **one line of reason**, and a **Source link**.
- Confidence is **not** shown on the card. It appears only inside the Source popover, as High, Medium or
  Low, with the reason and the underlying data.
- A safety flag renders **only** where a real percentage of verified users exists, shown beside the Google
  rating, review count and Google's review summary, with Google's credit and a link to the reviews. No
  flag is not a negative signal.
- A local's answer is shown in their words and labelled as a local's, never restated as Ally's own fact.
- Broker and business labels appear on the profile and on every reply.
- Numbers are hidden. "Numbers are hidden. Share yours only if you want to." is fixed copy in S12.

## 5. Open design questions

Carried forward from PRD 7.5 and still unresolved. Each blocks a specific piece of work:

| Question | Blocks | Owner |
| --- | --- | --- |
| "Tell me when someone joins" (S10) needs a notification when a fitting local joins near that area. No trigger, no dedupe rule and no expiry are defined. | S10 empty state, notification service | PM |
| How many failed ID checks before the moderator steps in (R-06). PRD 8.6 says three in one place and "a set number" in another. | S6 failed state, moderator queue | PM |
| No logo, wordmark or favicon exists. | S1, app shell, `assets/` | Design |
| `ally-design.md`, the design system PRD 7 refers to, was never supplied. `design-guidelines.md` is reverse-engineered from the canvas stylesheet in its place. | Component library | Design |
