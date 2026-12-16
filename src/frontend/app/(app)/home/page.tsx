/* S7 — Home, and S3 — Home before onboarding (Journeys 2, 5, 6, 14)

   LAYOUT

   Left, under the Ask bar: Curated for you, one vertical rail with two panes.
   Essentials is what you need to function here. Based on what you told us is
   the personalised half, and it says so, because a suggestion is only worth
   anything if you can see why it is being made.

   Right: your plan progress, then your last question, then your history. The
   right rail is "where am I up to", the left is "what should I do now".

   At 860px and below the two columns become one, in that order: ask, curated,
   then the progress rail. What you do now comes before where you are up to on
   a phone.

   Ask lives HERE, not in a tab of its own: asking is the most common action
   (PRD 7.1). */

import { requireUser } from "@/lib/session";
import * as areas from "@/lib/areas";
import * as rules from "@/lib/rules";
import { stamp, relative } from "@/lib/when";
import { cityById } from "@/lib/cities";
import type { Area } from "@/lib/types";
import Link from "next/link";
import {
  currentUser, dayCount, essentials, forYou, greeting, isDisliked, isInRhythm, isLiked, likedPlaces,
  onboardingAnswersOf,
  eventsForHome, isHomeListRequest, meView, myQuestions, myRequests, myThreads, notifiedFor, pickWhyItFits, planView, profile,
  searchAreaId, selectedAreaId } from "@/lib/store";
import { tasteSignals } from "@/lib/taste";
import { PickCard } from "@/components/Trust";
import { Empty } from "@/components/States";
import { AreaSelect } from "@/components/AreaSelect";
import { AskLocalsCta } from "@/components/AskLocals";

/* This route reads live application state, so it is rendered per request. */
export const dynamic = "force-dynamic";

/* PM 2026-12-16 ("Essentials vanishes after feedback"): one rail throwing
   must never 500 the whole page and blank every section - each rail promise
   is read through safeRail, which falls back to an empty list. Declared as a
   function (not a generic arrow) so the check-jsx parser reads the .tsx. */
async function safeRail<T>(p: Promise<T>, fallback: T): Promise<T> {
  try { return await p; } catch (e) {
    console.warn("home rail failed, rendering empty -",
      e instanceof Error ? e.message : String(e));
    return fallback;
  }
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ location?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();
  /* The city's areas, fetched at run time — this also warms the lookup
     every later line on this page does. */
  await areas.getAreas();
  const { location } = await searchParams;
  /* The city the person is setting up in (any city, 2026-12-03). */
  /* cityById, NOT the seed list (2026-12-13). A city the registry never
   held - Kohima, Mamit, any small city - is registered LIVE when the
   person names it, so it is not in the seed array and the lookup fell
   through to "your city". Someone who told Ally where they moved was
   then shown "Areas near your city" on their own Home. cityById covers
   the registry AND the live cities. */
  const cityName = cityById(currentUser().cityId ?? "")?.name ?? "your city";

  const me = currentUser();
  const p = profile();
  const day = dayCount();
  const plan = planView();

  /* The areas the person picked to stay in DURING ONBOARDING (the
     home_area multi-select answer), shown on Home as their own fact -
     distinct from the curation dropdown, which only picks where to
     curate for right now (2026-12-15). "Not sure yet" is not an area. */
  const onboardingAreas = (onboardingAnswersOf(me.id).home_area?.value ?? "")
    .split(" | ").map((x) => x.trim())
    .filter((x) => x && x !== "Not sure yet");

  const requests = myRequests().filter(
    /* One definition of "this is Home's own list", in the store. */
    (r) => !isHomeListRequest(r.id),
  );
  const latest = requests[0];
  const history = requests.slice(latest ? 1 : 0, 7);

  /* A question that already has a conversation does not need "see who was
     asked" again: the person has talked to somebody, so the question's
     destination is that conversation, not the list of who was notified.
     The map is the deciding structure — a requestId with a thread in it
     goes to the chat, everything else behaves as before. */
  /* When each question last had a reply, derived in the store so this
     screen and /chats can never disagree about it. */
  const updatedByRequest = new Map<string, string>();
  for (const q of myQuestions()) {
    if (q.updatedAt) updatedByRequest.set(q.request.id, q.updatedAt);
  }

  const chatByRequest = new Map<string, string>();
  for (const t of myThreads()) {
    if (t.thread.requestId) chatByRequest.set(t.thread.requestId, t.thread.id);
  }

  /* ESSENTIALS FIRST, and deliberately: a place it shows is off the
     other two rails (PM 2026-12-14, "It can be part of only 1 of these
     3"), and each rail reads what the ones before it already took. */
  /* PM 2026-12-16 ("login takes > 30 s"): the rails were awaited strictly in
     order; the events rail shares nothing with the other two's dependency
     chain, so start it concurrently and only await it after them.
     PM 2026-12-16 ("Essentials vanishes after feedback"): one rail throwing
     must never 500 the whole page and blank every section - each rail is
     read through safeRail, which falls back to an empty list. */
  const eventsP = safeRail(eventsForHome(), [] as Awaited<ReturnType<typeof eventsForHome>>);
  const basics = await safeRail(essentials(), [] as Awaited<ReturnType<typeof essentials>>);
  const picks = await safeRail(forYou(), [] as Awaited<ReturnType<typeof forYou>>);
  /* The third rail (PM 2026-12-14). */
  const events = await eventsP;
  const eventsWhere = me.searchLandmark
    ?? areas.areaById(searchAreaId())?.name
    ?? cityName
    ?? "you";

  const areaName = areas.areaById(searchAreaId())?.name ?? "your area";
  const planPct = Math.round((plan.progress.done / Math.max(1, plan.progress.total)) * 100);

  return (
    <div className="wrap">
      <div className="page-head">
        <div>
          <h1 className="h1">{greeting()}</h1>
          <p className="meta" style={{ margin: 0 }}>
            Day {day} in {cityName}
          </p>
        </div>
        <Link
          href="/settings"
          aria-label="Me"
          className="show-sm avatar"
          style={{ width: 44, height: 44, textDecoration: "none", fontSize: 15 }}
        >
          {me.initials}
        </Link>
      </div>

      {/* The verification prompt and "Ally can't reach you yet" used to sit
          here. They are now a blinking dot on the Settings tab, with both tasks
          named and highlighted on that screen (item 29): visible from every
          screen rather than only this one, and Home stays about what to do
          next rather than about what is outstanding. */}

      {/* The position is outside the person's OWN city. Snapping it to the
          nearest neighbourhood of a different city would curate the wrong
          city and say nothing about it. */}
      {location === "outside" && (
        <div role="alert" className="notice notice-warn">
          <strong>You seem to be outside {cityName}.</strong> Ally curates for the city you are
          setting up in. Pick a {cityName} area above if you&apos;re planning a move.
        </div>
      )}

      {/* PM 2026-12-07: "remove this section. it is not required in the
          curation screen." The ask bar - "Find a place, sort an errand,
          or build your routine" - sat between the greeting and the
          curated rails, so the first thing on the screen was a box
          asking what you want, above the answers Ally had already
          prepared. Asking still has its own screen, reached from the
          nav and from the ask-locals offers in the rails themselves. */}

      <div className="cols">
        {/* ═══════════════ LEFT: curated for you ═══════════════ */}
        <section className="col" aria-labelledby="curated-heading">
          <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
            <h2 id="curated-heading" className="h2" style={{ fontSize: 19 }}>Curated for you</h2>
            {/* Not a label: the control. Changing it re-measures both panes
                and sets the area the next question searches (item 5). */}
            <span className="muted" style={{ fontSize: 12, display: "inline-flex", alignItems: "flex-start", gap: 6, flexWrap: "wrap" }}>
              <span style={{ paddingTop: 9 }}>near</span>
              <AreaSelect
                areas={areas.areasSnapshot().map((a) => ({ id: a.id, name: a.name }))}
                /* The DROPDOWN's own value, not the curation area: a
                   landmark or a shared position sets an area to curate
                   on, but neither was chosen in this control, and
                   showing one here would claim it was (PM 2026-12-14). */
                current={selectedAreaId()}
                landmark={me.searchLandmark}
                landmarkPlaced={!me.searchLandmark || !!me.searchAreaId}
                cityName={cityName}
              />
            </span>
            {/* The onboarding journey's own area choice, displayed as its
                own fact - NOT the dropdown's curation pick. The dropdown
                answers "where should Ally look now"; this says where the
                person said they are staying. */}
            {onboardingAreas.length > 0 && (
              <span className="muted" style={{ fontSize: 12, paddingTop: 9 }}>
                staying in {onboardingAreas.join(", ")}
              </span>
            )}
          </div>

          {/* PM 2026-12-08, verbatim: "remove ask locals from this
              position. It is too below in the screen. Add it at an
              optimal place so that it is visible and user is informed
              that he can ask locals if he has questions on the items /
              places recommended." It sat under both curated panes, so
              with a screen of picks it was below everything Ally had
              recommended - the one person who could answer a question
              about those very picks was offered last. It now sits at the
              top of the curated section, directly under the heading, so
              the offer is read before the first pick, not after the
              last. */}

          {/* PM 2026-12-07: "Ask locals at the bottom should not be shown
              because we are already showing 2 ask locals, 1 per section
              above." When a rail has nothing to show, its empty state
              already offers "Ask locals instead" - so with both rails
              empty the screen offered the same thing three times.

              It is not removed outright: with picks on screen those empty
              states are not there, and this is then the only way to ask
              from Home. It appears when at least one rail has something,
              and stands down when the sections are already asking. */}

          {(basics.length > 0 || picks.length > 0 || events.length > 0) && (
            <AskLocalsCta
              question="I have questions about what Ally suggested near here"
              note={`People who live near ${areaName} see your question. Nobody is contacted until you tap.`}
            />
          )}

          {/* ---- pane 1: essentials ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2" style={{ fontSize: 15 }}>Essentials</strong>
              {/* PM 2026-12-14: "Verify whether these places belong to the
                  attached area..." - the rail names the attached area, and
                  every pick in it is verified to belong to that area (the
                  store drops anything whose nearest area is another one). */}
              <span className="muted" style={{ fontSize: 12 }}>what you need to function here, in {areaName}</span>
            </div>

            {basics.length === 0 ? (
              <Empty
                title="Nothing nearby that fits yet"
                body="Ally couldn't find the basics close to you."
                action={{ label: "Ask locals instead", href: "/ask?mode=ask_locals" }}
              />
            ) : (
              basics.slice(0, 4).map((pk) => (
                <PickCard
                  key={pk.id}
                  pickId={pk.id}
                  placeId={pk.placeId}
                  liked={isLiked(pk.id)}
                  disliked={isDisliked(pk.id)}
                  inRhythm={isInRhythm(pk.placeId ?? "")}
                  whyItFits={pickWhyItFits(pk)}
                  travelTimeEstimated={pk.travelTimeEstimated}
                  travelMode={pk.travelMode}
                  startsAt={pk.startsAt}
                  href={`/picks/${pk.placeId}`}
                  name={pk.name}
                  distanceM={pk.distanceM}
                  travelTimeS={pk.travelTimeS}
                  reason={pk.reason}
                  source={pk.source}
                  safetyFlag={pk.safetyFlag}
                  saved={pk.saved}
                />
              ))
            )}
          </div>

          {/* ---- pane 2: the personalised half, and it says why ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "baseline" }}>
              {/* PM 2026-12-14 named the three sections outright:
                  ESSENTIALS, "You might like to explore these" and
                  "Events". */}
              <strong className="h2" style={{ fontSize: 15 }}>You might like to explore these</strong>
              <span className="muted" style={{ fontSize: 12 }}>in {areaName}</span>
              <Link href="/settings" style={{ fontSize: 12 }}>What Ally knows</Link>
            </div>

            {/* PM 2026-12-07: "Thos subtext and link needs to be remove -->
                From your profile. Never people who use others. [Change any
                of this]". It read badly - an absolute-no rendered as
                "Never people who use others." - and it was redundant twice
                over: this card is already headed "Based on what you told
                us", and the "What Ally knows" link beside that heading
                already goes to /settings. */}

            {picks.length === 0 ? (
              <Empty
                title="Nothing here fits you yet"
                body="Rather than show you something that doesn't, Ally would ask people who live here."
                action={{ label: "Ask locals instead", href: "/ask?mode=ask_locals" }}
              />
            ) : (
              picks.map((pk) => (
                <PickCard
                  key={pk.id}
                  pickId={pk.id}
                  placeId={pk.placeId}
                  liked={isLiked(pk.id)}
                  disliked={isDisliked(pk.id)}
                  inRhythm={isInRhythm(pk.placeId ?? "")}
                  whyItFits={pickWhyItFits(pk)}
                  travelTimeEstimated={pk.travelTimeEstimated}
                  travelMode={pk.travelMode}
                  startsAt={pk.startsAt}
                  href={`/picks/${pk.placeId}`}
                  name={pk.name}
                  distanceM={pk.distanceM}
                  travelTimeS={pk.travelTimeS}
                  reason={pk.reason}
                  source={pk.source}
                  safetyFlag={pk.safetyFlag}
                  saved={pk.saved}
                />
              ))
            )}
          </div>

          {/* ---- pane 3: Events ----
              PM 2026-12-14: the third of the three sections. Events are
              searched for the AREA when an area was picked, and for the
              LANDMARK when the person said where that way - see
              store.eventsForHome for why the 10 km bound applies to
              places and not to these. */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2" style={{ fontSize: 15 }}>Events</strong>
            {events.length === 0 ? (
              <Empty
                title="Nothing on just yet"
                body={`Ally couldn't find anything happening near ${eventsWhere} in the week ahead.`}
                action={{ label: "Ask locals instead", href: "/ask?mode=ask_locals" }}
              />
            ) : (
              events.map((e) => (
                <a
                  key={`${e.title}-${e.startsAt}`}
                  href={e.bookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="card"
                  style={{ display: "flex", flexDirection: "column", gap: 2, padding: "10px 12px" }}
                >
                  <strong style={{ fontSize: 14 }}>{e.title}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {stamp(e.startsAt)}{e.placeName ? ` · ${e.placeName}` : ""}
                  </span>
                  {/* Ally never copies a listing (PRD 6.4): this links out. */}
                  <span className="muted" style={{ fontSize: 11 }}>Opens the organiser&apos;s page</span>
                </a>
              ))
            )}
          </div>

          {/* ONE for the section, not one per pane (item 32). */}
          {/* PM 2026-12-07: the people screen showed "...near Arabinda
              Nagar" as its heading while the line under it read "Near Ashok
              Nagar". The area was BAKED INTO the question text here, at
              creation, so moving the pin could never change it - the
              heading was a photograph of an area the person had since left.
              The area lives on the request (req.areaId) and every screen
              prints it live, so the question carries no copy to go stale. */}
          {/* The Ask locals CTA that used to sit HERE, under both panes,
              moved to the top of this section (PM 2026-12-08: "remove ask
              locals from this position. It is too below in the screen."). */}

        </section>

        {/* ═══════════════ RIGHT: where you are up to ═══════════════ */}
        <aside className="col">
          {/* ---- housing, only while they are looking ----
              Moved to the right column (PM, 2026-12-03): it is a question
              about what to DO next, not a curated suggestion, and the right
              column is where Ally says where you are up to. It also never
              renders bare: the person has already said they haven't found a
              place, so the card always says what they can do, in the city
              itself if the area list hasn't loaded yet. */}
          {!p.hasPlace && p.stayLength !== "short" && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong className="h2" style={{ fontSize: 15 }}>Looking for a place?</strong>
              {/* The reference is what the person actually said: their
                  office or college if they named one, otherwise the area
                  Ally is curating for. Never a claim about an office that
                  was never asked, and never a list someone typed into the
                  code, the areas are the city's own, nearest first. */}
              {/* PM 2026-12-08, verbatim: "In the housing section, show
                  approx distance from the office / college to suggested
                  area and sort them from nearest to farthest." Each
                  suggested area now carries its approx distance from the
                  reference (the office or college when one was named),
                  and the list is nearest first - the distance is printed
                  on the row, so the order is visible, not silent. The
                  figure is a straight-line estimate between area
                  centroids, so it is always an "approx" number, never a
                  road distance or a commute time. */}
{(() => {
                const anchor = me.anchorAreaId ? areas.areaById(me.anchorAreaId) : undefined;
                /* The housing corner's reference is the office/college/
                   hospital pin ONLY. The curation dropdown's area is a
                   separate "look anywhere in the city" control and must
                   never drive this section (2026-12-15): the areas shown
                   here depend on what the person said in onboarding. */
                const ref = anchor;
                /* The housing corner follows the person's own onboarding
                   answers (2026-12-15 spec, six cases): the areas they
                   picked to stay in, and - when the 10 km question was
                   shown - whether they accepted MORE than 10 km from the
                   office/college/hospital. The 10 km question is shown only
                   when an anchor exists and they have no place yet, so the
                   ANSWER's presence is the "was it displayed" test. */
                const ans = onboardingAnswersOf(me.id);
                const picked = (ans.home_area?.value ?? "")
                  .split(" | ").map((x) => x.trim())
                  .filter((x) => x && x !== "Not sure yet");
                const nearer = ans.anchor_nearer?.value ?? "";
                const beyondOk = /further is fine|anywhere is fine/i.test(nearer);
                const withinOnly = /within 10/i.test(nearer);
                const hasChosen = picked.length > 0;
                /* Beyond-10 km only when the person said so; otherwise
                   the 10 km preference caps the suggestions. */
                const capKm = beyondOk ? rules.HOUSING_FAR_KM : rules.ANCHOR_PREFERRED_KM;
                const metresFromRef = (a: { centroid: { lat: number; lng: number } }) =>
                  ref ? rules.metresBetween(ref.centroid, a.centroid) : null;
                /* Chosen areas, nearest first when a reference exists. Every
                   one is shown however far - being far is the thing the
                   person needs to see (PM 2026-12-10). A picked name is shown
                   EVEN WHEN it does not resolve to an area record (thin city
                   list, geocoder down): only the distance and the per-area
                   link need the record. */
                /* A picked name is shown EVEN WHEN it does not resolve to an
                   area record (thin city list, geocoder down): the person
                   chose it in onboarding and the corner must say so. Only
                   the distance and the per-area link need the record. */
                const chosen = picked.map((n) => {
                  const a = areas.areaByName(n);
                  return { id: a?.id ?? "", name: n, metres: a ? metresFromRef(a) : null };
                }).sort((x, y) => (x.metres ?? Infinity) - (y.metres ?? Infinity));
                /* No chosen areas: suggest the city's own areas within the
                   cap, only when the 10 km question was actually asked -
                   otherwise this corner shows no areas at all, just the
                   rental-website links below. */
                const suggestions = !hasChosen && nearer && ref
                  ? areas.areasSnapshot()
                      .filter((a) => a.id !== ref!.id)
                      .map((a) => ({ id: a.id, name: a.name, metres: rules.metresBetween(ref!.centroid, a.centroid) }))
                      .filter((r) => r.metres <= capKm * 1000)
                      .sort((x, y) => x.metres - y.metres)
                  : [];
                const approxKm = (m: number) =>
                  m < 950
                    ? "under 1 km"
                    : `${Math.round(m / 100) / 10} km`;
                const rows = hasChosen ? chosen : suggestions;
                const showAreas = rows.length > 0;
                return (
                  <>
                    <span className="meta">
                      {anchor
                        ? `Areas near your office in ${ref?.name}`
                        : hasChosen
                          ? "The areas you chose"
                          : `Areas near ${ref?.name ?? cityName}`}
                    </span>
                    <span style={{ fontSize: 13 }}>
                      You can connect with locals in {ref?.name ?? cityName} to know of
                      available housing.
                    </span>
                    {rows.map((r) => {
                      const beyond = withinOnly && r.metres !== null
                        && r.metres > rules.ANCHOR_PREFERRED_KM * 1000;
                      return (
                        <div key={r.id || r.name} className="row" style={{ fontSize: 14 }}>
                          <span>
                            {r.name}
                            {beyond && (
                              <span className="muted" style={{ fontSize: 12.5 }}>
                                {" "}— further than the {rules.ANCHOR_PREFERRED_KM} km you wanted
                              </span>
                            )}
                          </span>
                          <span className="row" style={{ gap: 8 }}>
                            {r.metres !== null && (
                              <span className="muted" style={{ fontSize: 12.5 }}>≈ {approxKm(r.metres)}</span>
                            )}
                            <Link
                              href={r.id ? `/ask?mode=housing&area=${r.id}` : "/ask?mode=housing"}
                              style={{ fontSize: 13 }}
                            >Ask locals</Link>
                          </span>
                        </div>
                      );
                    })}
                    {/* No areas to show (nothing chosen and the 10 km question
                        never came up): no area rows, only the rental-website
                        links below - per the 2026-12-15 housing spec. */}
                    {!showAreas && (
                      <Link href="/ask?mode=housing" style={{ fontSize: 13 }}>
                        Ask locals about housing
                      </Link>
                    )}
                  </>
                );
              })()}
              {/* PM 2026-12-07: "Also try Credible housing websites, as a
                  backup." Below asking locals, never instead of it - a
                  local knows whether the lane floods; a portal does not.
                  Ally renders no listing, no price and no availability,
                  and fetches nothing from these sites: the links are the
                  whole feature (see rules.HOUSING_SITES for why this does
                  not touch constitution rule 8). */}
              {/* PM 2026-12-07: "This should be in a single row - Also try
                  housing websites - NoBroker / Housing.com". It was three
                  stacked lines for two links, which read as a section of
                  its own and competed with asking locals above it. One
                  row, wrapping only when the column is too narrow. */}
              <div
                style={{
                  display: "flex", alignItems: "baseline", gap: 8,
                  flexWrap: "wrap", fontSize: 12.5,
                }}
              >
                <span className="muted">Also try housing websites —</span>
                {rules.HOUSING_SITES.map((site, i) => (
                  <span key={site.url} style={{ display: "inline-flex", gap: 8 }}>
                    {i > 0 && <span className="muted" aria-hidden="true">·</span>}
                    <a href={site.url} target="_blank" rel="nofollow noreferrer" style={{ fontSize: 13 }}>
                      {site.name}
                    </a>
                  </span>
                ))}
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                Ally never shows listings itself, takes no commission, and is
                not affiliated with these sites.
              </span>
            </div>
          )}

          {/* ---- 1. plan progress ---- */}
          <Link
            href="/plan"
            className="card"
            style={{ textDecoration: "none", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 10 }}
          >
            <div className="row">
              <strong className="h2">Your settle-in plan</strong>
              <span style={{ color: "var(--accent-deep)", fontSize: 13 }}>Open</span>
            </div>
            <span className="meta">{plan.progress.done} of {plan.progress.total} done</span>
            <span className="bar" aria-hidden="true"><span style={{ width: `${planPct}%` }} /></span>
            <span className="meta">
              Next: {plan.groups.flatMap((g) => g.steps).find((s) => s.status === "todo")?.title ?? "all done"}
            </span>
          </Link>

          {/* No second progress card here (item 30): the settle-in card above
              already shows where this person is up to, and the detail lives in
              the Reports tab. */}

          {/* ---- 2. your last question ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2" style={{ fontSize: 15 }}>Your last question</strong>

            {latest ? (
              <Link
                href={destinationFor(latest, chatByRequest)}
                className="card flat"
                style={{ textDecoration: "none", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 4 }}
              >
                <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
                  {latest.questionText}
                </strong>
                <span className="meta">{outcomeOf(latest)}</span>
                <span style={{ color: "var(--accent-deep)", fontSize: 13 }}>
                  {chatByRequest.has(latest.id)
                    ? "See the conversation"
                    : latest.status === "notifying"
                      ? "See who was asked"
                      : "See the answer"}
                </span>
              </Link>
            ) : (
              <span className="muted" style={{ fontSize: 13 }}>
                Nothing yet. Ask Ally anything in the bar above.
              </span>
            )}
          </div>

          {/* ---- 3. history, last 90 days ---- */}
          <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2" style={{ fontSize: 15 }}>History</strong>
              <span className="muted" style={{ fontSize: 12 }}>last 90 days</span>
            </div>

            {history.length === 0 ? (
              <span className="muted" style={{ fontSize: 13 }}>
                Everything you ask is kept here for 90 days, with the replies you got.
              </span>
            ) : (
              history.map((r) => {
                const q = updatedByRequest.get(r.id) ?? null;
                return (
                  /* PM 2026-12-07: "Clicking the link of any of the previous
                     questions should navigate user to the chat screen."
                     Straight at that question's card, not at a thread - a
                     question answered by three locals has three threads and
                     picking one of them for the person is a guess. */
                  <Link
                    key={r.id}
                    href={`/chats#q-${r.id}`}
                    style={{
                      textDecoration: "none", color: "var(--ink)", fontSize: 14,
                      display: "flex", flexDirection: "column", gap: 2,
                      paddingBottom: 8, borderBottom: "1px solid var(--border)",
                    }}
                  >
                    <span>{r.questionText}</span>
                    {/* Both dates (PM 2026-12-07). Six questions asked in one
                        sitting every one of which read "just now" is what
                        prompted this. */}
                    <span className="muted" style={{ fontSize: 12 }}>
                      Posted {stamp(r.createdAt)}
                      {q ? ` · Updated ${stamp(q)}` : " · Not updated yet"}
                    </span>
                    {outcomeOf(r) && (
                      <span className="muted" style={{ fontSize: 12 }}>{outcomeOf(r)}</span>
                    )}
                  </Link>
                );
              })
            )}

            {history.length > 0 && (
              <span className="muted" style={{ fontSize: 12 }}>
                Tap any question to see its replies.
              </span>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function destinationFor(r: { id: string; status: string }, chatByRequest: Map<string, string>): string {
  const chat = chatByRequest.get(r.id);
  if (chat) return `/chats/${chat}`;
  return r.status === "notifying" || r.status === "no_match"
    ? `/requests/${r.id}/people`
    : `/ask/${r.id}`;
}

function outcomeOf(r: {
  id: string; status: string; picks: unknown[]; answer: unknown; areaId: string | null;
}): string {
  const area = areas.areaById(r.areaId ?? "")?.name ?? "";
  if (r.status === "notifying") {
    const n = notifiedFor(r.id).length;
    return `${n} ${n === 1 ? "person" : "people"} near ${area} were asked`;
  }
  if (r.status === "no_match") return `No one near ${area} had joined yet`;
  if (r.status === "not_sure") return "Ally wasn't sure, and said so";
  if (r.picks.length > 0) return `${r.picks.length} picks near ${area}`;
  if (r.answer) return "Answered, with its source";
  /* Nothing has happened to it yet, and the dates above already say when
     it was posted. Returning "Asked" here printed the word twice, one
     line under the other (PM 2026-12-07: "remove use of 'Asked'"). */
  return "";
}


