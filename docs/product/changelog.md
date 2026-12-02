# PRD changelog

Revision history for `prd.md`. Add a row whenever the PRD changes, newest first, and say what it means
for the engineering doc so downstream work does not drift silently.

| Date | PRD version | Change | Impact on `../engineering/hld/engineering-doc.md` |
| --- | --- | --- | --- |
| 2026-12-01 | 0.9 (file) / 0.1 (stated) | Converted `Ally_PRD_draft_v0.9.docx` to markdown and placed under `docs/product/`. No content changed. | None. The HLD was written from this conversion. |
| 2026-11-22 | 0.1 | Draft as supplied: sections 1–14, built section by section with PM sign-off. | Baseline. |

## Changes requested after the PRD was drafted

These came from the PM while reviewing the built screens. The code and the specs
follow them; **the PRD does not yet**, and needs updating.

| Date | Change | Conflicts with |
| --- | --- | --- |
| 2026-12-02 | "Why these people, and not others" is removed from the locals map. Who was filtered out and why is recorded in the store only, never shown to the person | Nothing. Supersedes the earlier "shown only beside a result it explains" narrowing; the map shows who is here, never who was excluded |
| 2026-12-02 | The area select, the nearest landmark and "Where I am now" sit on one row under Curated for you, and the landmark's "Add"/"Update" button is gone: the label saves on Enter or blur | Nothing. The earlier "stack the area controls" change is superseded by this row |
| 2026-12-02 | Emergency is removed from every chat-adjacent surface: the people map's profile pane keeps Report and Block only. Nobody is in danger mid-chat, and Block is enough there | Nothing. Extends item 11's narrowing of R-27; Emergency stays on the main nav and the Emergency screen |
| 2026-12-02 | Home's last-question card and history rows go to the conversation when one exists for that question, instead of offering "See who was asked". Once somebody has been talked to, the list of who was notified is not the destination | Nothing. The people map stays reachable while a question is still only notifying |
| 2026-12-02 | "Show me different people" is removed from the locals map. Everyone who opted into being contacted is on the map from the start; the nearest pin opens selected, and the subtext says pins are tappable | Nothing. The matcher's ordering is unchanged |
| 2026-12-01 | Five onboarding questions are mandatory: name, new-or-settled, where from, when arrived, tell us about yourself | **R-03**, "every question skippable". See [`../specs/onboarding-and-profile.md`](../specs/onboarding-and-profile.md) section 0.1 |
| 2026-12-01 | "Tell us something about yourself" moves to question 3 and its answer suppresses up to seven later questions | Nothing. Extends Journey 1 step 8 |
| 2026-12-01 | "How easily do you talk to new people" becomes four labels instead of a 1-to-5 scale | Nothing |
| 2026-12-01 | "Absolute nos" reworded to "Anything you dislike and would never want Ally to suggest?" | Nothing. The stored field is unchanged |
| 2026-12-01 | Welcome screen leads with personalisation | Nothing. Strengthens PRD 4.7's "fit over volume" |
| 2026-12-01 | Home splits into a curated rail (Essentials, then Based on what you told us) and a progress rail (plan, last question, history) | Nothing. PRD 7.2 S7 lists the contents, not the arrangement |
| 2026-12-01 | A Home prompt to connect WhatsApp, email and Google Calendar, in the same pattern as the verification item | Nothing. Makes R-21's channels and R-25's calendar reachable; each stays a separate grant per PRD 8.7 |

## Known inconsistencies in the supplied draft

These are defects in the PRD itself, carried here rather than silently fixed, because only the PM can
resolve them.

1. **Version numbers disagree.** The filename says v0.9, the document header says Version 0.1, and the
   HHH sheet says v0.1 dated December 2026 against the PRD's own date of 22 November 2026.
2. **Two sections are cited but missing.** The document ends at section 14. **Section 15, production
   readiness gates**, is referenced twice, including in the MEP's own exit criterion ("ready for a wider
   launch only when it passes the production readiness gates"). **Section 16, the launch plan**, is
   referenced five times. Sections 17 (pricing / who pays) and 18 (music and streaming provider) are also
   referenced as open questions. None of them exist.
3. **A referenced file is absent.** PRD 14.2 points to `claude/ally-hhh-evaluation.md`. That folder does
   not exist; the readable copy is at `ally-hhh-evaluation.md` in this folder.
4. **The design system file is absent.** PRD 7 refers to `ally-design.md` "in the project". It was never
   supplied. `../design/design-guidelines.md` is reverse-engineered from the canvas stylesheet instead.
5. **The front-matter cross-reference is wrong.** The header says "if a requirement conflicts with the
   constitution (section 6), stop and ask". The constitution is section 8; section 6 is MEP features.
6. **Requirement IDs are out of sequence.** In 6.3, R-35 (invite a friend, P0) is listed before R-34
   (festival get-together, P1), because R-34 sits under the Phase 1 heading at the end of the table. The
   priorities are right; the numbering reads as a gap.
7. **Appendices A and B are cited throughout but not included** in the supplied document.
| 2026-12-02 | Sign-up with email or Google both send a confirmation email, and a session starts only on confirming it; a login screen exists for an account that already exists | Nothing. Journey 1 step 1 assumed sign-in without saying how |
| 2026-12-02 | Two roles, user and moderator, and the role is DERIVED from the account's email at every sign-in (`rules.roleForEmail`). No role control appears in any form, route or action | Nothing. The PRD never said how staff were recognised |
| 2026-12-02 | The moderator console is hidden from a user: `/moderator` answers 404, not 403, and the link is gone from the profile screen | Nothing. Tightens PRD 9.4 |
| 2026-12-02 | The chat menu is Chat with {name}, Report profile, Block. "I'm in danger" is removed from chats; it stays on the main nav, every map pin and every profile, and the screen is renamed Emergency | **R-27**, "Report, Block and I'm in danger from every chat, profile and pin". Narrowed on the PM's reasoning: nobody is in danger mid-chat, and Emergency is still one tap away everywhere else |
| 2026-12-02 | "Share my number" is removed from the chat menu. A number can still be disclosed by typing it as chat text | Nothing in **R-23**: only the owner could ever disclose it, and that is unchanged. The system still never shares a number |
| 2026-12-02 | Every chat row is collapsed and carries exactly one status: Helped, Didn't help, or Awaiting your answer | Nothing. Extends PRD 7.2 S11 |
| 2026-12-02 | Answering "did this help?" freezes the thread; so does seven days with no answer. A frozen thread is read-only and `sendMessage` refuses it. Asking again opens a new thread | Nothing. **R-19** is unchanged: a yes is still the only thing that awards a Lantern, and a timeout still reads as "awaiting", never as a yes |
| 2026-12-02 | The ask bar loses its four suggestion chips, and its placeholder becomes "Find a place, sort an errand, or build your routine" | Nothing. Narrows the invitation to what Ally does |
| 2026-12-02 | "near HSR Layout" becomes a control: one search area drives Curated for you, Essentials and the next question. A pick's distance is now measured from the area being searched | **PRD 8.1** is better served, not weakened: previously every distance came from the HSR reference point regardless of the area asked about. Place positions are derived once from the recorded distance plus the direction of the place's own neighbourhood |
| 2026-12-02 | A pick can be liked, which writes a learned line the person can remove | Nothing. Uses the **R-07** feedback path already specified |
| 2026-12-02 | The source popup can be closed: a cross, Escape, or a tap outside | Nothing |
| 2026-12-02 | "Questions about this list? Ask locals" appears under both Curated panes | Nothing. **R-03** unchanged: nobody is notified until the tap |
| 2026-12-02 | On phones a map pin opens the profile as a sheet over the map, and a profile has one Block rather than two | Nothing |
| 2026-12-02 | A plan step has two CTAs, Done and Skip. "Not for me" is gone, and a done step is no longer struck through | Nothing. `not_relevant` stays in the type because stored rows hold it |
| 2026-12-02 | One "Ask locals instead" on the Plan screen, instead of one per step | Nothing |
| 2026-12-02 | A rhythm slot shows one calendar control: Add to calendar, or Remove from calendar, never both. Removing clears the consent with the event, so a later write needs a fresh yes. Slot removal is separately named "Remove from rhythm" | Nothing. Strengthens **R-25** |
| 2026-12-02 | A rhythm slot need not be a place: "Call mom" is a slot | Nothing |
| 2026-12-02 | "Your progress" is a section on the Rhythm screen with inline charts, not a link to another screen, and carries no settle-in figure | Nothing. The settle-in figure stays on the plan screen |
| 2026-12-02 | Two new tabs. Settings holds how Ally reached you, check-in settings and delete account; Reports holds helping others and its impact, settle-in progress, and the rhythm report. Nav is Home, Chats, Plan, Rhythm, Reports, Settings | Nothing. Replaces the Me tab; `/me` and `/me/progress` redirect |
| 2026-12-02 | The verification prompt and "Ally can't reach you yet" move off Home to a blinking dot on the Settings tab, with both tasks named and highlighted on that screen | **Journey 1 step 4**, which put the verification item on Home. Coverage is wider — visible from every screen, not only Home — and one tap deeper. Neither task blocks anything, as before |
| 2026-12-02 | Home's duplicate "Your progress" card is removed; the settle-in card already shows progress and the detail is in the Reports tab | Nothing |
| 2026-12-02 | "I'm in danger" is renamed Emergency, and "Block someone" is removed from it; blocking belongs to a person's chat or profile. `/danger` redirects to `/emergency` | **R-27**'s wording, as above |
| 2026-12-02 | Verification takes a real file: JPEG, PNG or HEIC up to 5 MB, checked in the browser and again in the server action, with "ID uploaded successfully. Our team will review and get back to you shortly." on the same screen | **R-06** unchanged. The file's bytes are deliberately NOT retained in this build: the screen promises encrypted storage in India (ADR-0002) and this build cannot provide it, so only type and size are recorded |
| 2026-12-02 | Lanterns show with a lantern mark on the profile screen and on person sheets | Nothing |
| 2026-12-02 | Layout pass across the app: one page-header pattern on every screen, wider gutters and card padding, a rail on the active nav tab, Emergency set apart at the foot of the side nav, and the outstanding-task dot moved onto the Settings label's own line | Nothing |
| 2026-12-02 | "Ask locals instead" is ONE call to action per screen, with the same wording, icon and shape everywhere. It replaced "Ask locals anyway", "Ask locals in this area", "Questions about this list? Ask locals" and two separate buttons on Home | Nothing. **R-10** is unchanged: it is still present even when Ally answered well, and **R-03** is unchanged: nobody is notified until it is tapped |
| 2026-12-02 | When nobody near you has joined, the map still renders with YOUR pin on it. You can set that pin by sharing your location — resolved to the nearest neighbourhood in the browser, with the coordinate never sent or stored — or by choosing an area and a public landmark | **PRD 8.3 / R-05** are preserved exactly: Ally plots neighbourhood centroids and public landmarks, never an address or a coordinate. Landmarks are new seed data |
| 2026-12-02 | "Why these people, and not others" is shown only beside a result it explains, never when nobody has joined | Nothing. With no result it listed seven strangers and the reasons they were excluded, which explains nothing |
| 2026-12-02 | On the profile, area, verification state and Lantern count sit on one line | Nothing |
| 2026-12-02 | The Curated area control gains "Where I am now": the browser's position is resolved to the nearest neighbourhood before anything is sent, and the coordinate is never stored | **PRD 8.3 / R-05** preserved: an area id is written, never a point |
| 2026-12-02 | The "no one has joined" screen drops "See what Ally found itself" — it is reached from that screen, so the back link already does it | Nothing |
| 2026-12-02 | The Groups tab is removed from Chats: this build creates no group threads, so it filtered to nothing | Nothing |
| 2026-12-02 | A rhythm slot shows "Add to Google Calendar" alone when it is not in the calendar, and "Remove from calendar" plus "Remove from rhythm" when it is. Add-to-calendar and remove-from-rhythm never appear together | Nothing. **Consequence to note:** a reminder-only slot cannot be removed until it has been added to the calendar once |
| 2026-12-02 | "Your progress" on Rhythm and Reports is a day-by-day chart of rhythm slots: date and weekday along the axis, kept against missed, today plus the six days before it, with arrows back a week at a time | **R-25** preserved and made explicit: Ally still never sends a per-slot "did you go?". The person marks an occurrence themselves, on the screen, if they want to. An unmarked day is drawn as "not marked", NEVER as missed — Ally has no source for that (PRD 8.1) |
| 2026-12-02 | Curation gains an integration layer: one client per outside API, each with the live HTTP call from `external-integrations.md` behind its key and a seeded stand-in as the default. Registered in [`../specs/curation-apis.md`](../specs/curation-apis.md). **Only Places Nearby Search and Routes are actually called by the application** — the Place Details, Geocoding and events clients are written but not yet invoked, so a key changes nothing for those three. Section 0 of that document is the current state | Nothing. **PRD 13.2** is strengthened for the two that are wired: every fetch records a `source_fetches` row before the writer runs |
| 2026-12-02 | Travel time comes from the Routes API, measured from the area being searched, and ranking uses it rather than distance alone (PRD 4.3). A degraded result is labelled "estimated" on the card | Nothing |
| 2026-12-02 | Personality and likes now rank the list, and decide which KINDS of place are candidates at all: an introvert is also shown libraries, an extrovert restaurants, and a liked category is always looked at again | Nothing. **R-13** holds: these rank, they never filter. Absolute nos and practical fit remain the only hard filters, and the fit score has a floor so nothing is silently dropped |
| 2026-12-02 | **The For-you query was hard-coded to "quiet places near me to read, walk or work"**, which baked one taste into every person's Home — an explicit ask outranks an inferred preference, so that wording silently overrode every profile. It is now neutral, and the profile is what ranks | **PRD 4.7** was not being met before this: Home was the same list for everyone |
| 2026-12-02 | Each pick shows why it is there — "quiet, which suits you", "like the places you've liked before" — and Home's personalisation line is generated from the same signals the ranking uses, so the two cannot drift | Nothing. Serves **PRD 4.7** and **R-07** |
| 2026-12-02 | The Geocoding, Place Details and events clients are now actually called: "use my location" (both paths) resolves through `resolvePosition()`, the pick-details screen reads `placeDetail()`, and a question about something happening searches for events. Five of the curation APIs are wired end to end | Nothing. An event pick's **date is a substituted field, never written into `reason`** — the checker refuses digits in writer-produced text (PRD 13.2), which is how this was caught |
| 2026-12-02 | The Google APIs were run live for the first time. Four defects only real traffic could show, all fixed: Ally's category names are not Google place types and a bad one fails the entire call; a failed call threw instead of degrading; the area match read the wrong address component and missed every area; and live places, having no entry in Ally's records, produced a reason of "close to you" for everything | **PRD 10.6** is now actually held — a maps failure degrades rather than breaking the page. **PRD 13.2** holds for live data: a live place's character is read from Google's own review summary, which is fetched and cited, never invented |
| 2026-12-02 | Brave Search was run live. A generic web search cannot produce events meeting the spec's bar: the results are pages *about* events, with a page-publication date and no venue or booking link. The client returns zero events rather than inventing dates from `age`, and `eventFromSearchResult()` promotes a result only when it carries structured event data | **PRD 11.5 / 13.2** held: an invented date on a page Ally has not read is exactly what the grounding rule exists to prevent. The feature needs a schema.org `Event` extraction step before it does anything |
| 2026-12-02 | The locals map runs on the Maps JavaScript API when `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` is set, on both the people map and the your-pin map, and falls back to the schematic without a key or if the script is blocked | **PRD 8.3 / R-05** are enforced by a type: the map is given only `MapPin` objects — area centroid, area name, replied — and `MapPin` has no field for a person's position. Both surfaces take the same pins, so what is disclosed cannot change with the surface |
| 2026-12-02 | Live Google data exposed two defects in curation, both fixed. **Distance was a stepped bonus**, so every candidate beyond 3 km scored identically and a quiet café 17 km and 67 minutes away outranked a quiet café 2 km away — character decided everything on a rail that says "near me". It is now a continuous penalty, capped, and still never a filter (R-13). **A position outside Bengaluru resolved to the nearest centroid**: a Mumbai point became "Yelahanka", and Ally would have curated Bengaluru for someone 840 km away in silence. `areaForPosition()` now answers "outside the city" and both screens say so | Neither was visible against the seed, whose pool was small and local. **R-13** holds: the distance penalty reorders, it never removes |
| 2026-12-02 | The For-you rail searched the 20 km **ceiling** rather than a neighbourhood. From any central Bengaluru area that circle covers most of the city, so every option in the area picker returned three or four of the same five places and changing it looked like it did nothing. New `rules.NEARBY_RADIUS_KM = 5` for a browse; an explicit ask may still widen to 20 km | **R-09** unchanged: 20 km is still the ceiling and still un-widenable for company. Overlap between neighbouring areas fell from 3-4 of 5 to 0-1 of 5 |
| 2026-12-02 | The back arrow on the locals map always went to the answer screen. Reached from Home's "Ask locals instead" that is a request created only to carry the question, so back landed on a screen the person had never seen. It now returns to Home when that is where they came from | Nothing. `backFromPeopleMap()` is an allow-list of two literal paths, so a crafted value cannot become an open redirect |
| 2026-12-02 | The area dropdown reverted to its previous value after a change. The store was persisting correctly; `defaultValue` on an uncontrolled select applies only at mount, so React kept the stale DOM after the action re-rendered. The select is now controlled and re-syncs with the server value | Nothing |
