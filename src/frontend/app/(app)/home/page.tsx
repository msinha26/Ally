/* S7 - Home, and S3 - Home before onboarding (Journeys 2, 5, 6, 14)

   LAYOUT

   Left, under the Ask bar: Curated for you, one vertical rail with two panes.
   Essentials is what you need to function here. Based on what you told us is
   the personalised half, and it says so, because a suggestion is only worth
   anything if you can see why it is being made.

   Right: your plan progress, then your last question. The full chat list
   lives in the Chats tab, not here. The
   right rail is "where am I up to", the left is "what should I do now".

   At 860px and below the two columns become one, in that order: ask, curated,
   then the progress rail. What you do now comes before where you are up to on
   a phone.

   Ask lives HERE, not in a tab of its own: asking is the most common action
   (PRD 7.1). */

import { requireUser } from "@/lib/session";
import * as persist from "@/lib/persist";
import * as areas from "@/lib/areas";
import * as rules from "@/lib/rules";
import { stamp, relative } from "@/lib/when";
import { cityById } from "@/lib/cities";
import { HomeChatbot } from "@/components/HomeChatbot";
import { ShowMore } from "@/components/ShowMore";
import type { Area } from "@/lib/types";
import Link from "next/link";
import { cookies } from "next/headers";
import {
  chatbotSession, cityTenureLabel, currentUser, dayCount, essentials, forYou, greeting, isDisliked, isInRhythm, isLiked, lastGoodHomeList, likedPlaces, withSavedPicks,
  onboardingAnswersOf,
  anchorAreaId, eventsForHome, isHomeListRequest, isSavedPick, lastGoodHomeEvents, meView, registerEventPicks, myQuestions, myRequests, myThreads, notifiedFor, pickWhyItFits, planView, profile,
  searchAreaId, selectedAreaId, EVENTS_LOOKAHEAD_DAYS } from "@/lib/store";
import { tasteSignals } from "@/lib/taste";
import { PickCard } from "@/components/Trust";
import { Empty } from "@/components/States";
import { AreaSelect } from "@/components/AreaSelect";
import { HousingAreas } from "./HousingAreas";
import { ESSENTIALS_SHOWN } from "@/lib/home-rails";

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
  /* PM 2026-12-26: the post-onboarding loading message is a one-visit thing -
     clear the marker cookie as Home renders, so no later load shows it. */
  try { (await cookies()).delete("ally-just-onboarded"); } catch { /* best effort */ }
  /* The city's areas, fetched at run time - this also warms the lookup
     every later line on this page does.

     PM 2026-12-24 URGENT: Home came back EMPTY after visiting Profile -
     the page render landed on a cold lambda where the live area fetch
     outlasted Netlify's 10s function limit (or failed transiently), so
     getAreas answered empty and every rail rendered its empty state.
     The page now waits at most 5s: the committed baseline is served
     instantly when it has the city, a warm lambda answers from cache,
     and a slow cold fetch simply loses the race - the rails read the
     snapshot below, and the background refresh fills it for next time. */
  await Promise.race([
    areas.getAreas().catch(() => []),
    new Promise((r) => setTimeout(r, 5_000)),
  ]);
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
  /* PM 2026-12-24: helpers who have lived here a while see their tenure
     ("1-3 years in Mumbai"), never "Day 0". */
  const tenure = cityTenureLabel();
  const plan = planView();

  /* The areas the person picked to stay in DURING ONBOARDING (the
     home_area multi-select answer), shown on Home as their own fact -
     distinct from the curation dropdown, which only picks where to
     curate for right now (2026-12-15). "Not sure yet" is not an area. */
  /* onboardingAreas was only used for the removed "staying in ..." line. */

  const requests = myRequests().filter(
    /* One definition of "this is Home's own list", in the store. */
    (r) => !isHomeListRequest(r.id),
  );
  const latest = requests[0];

  /* A question that already has a conversation does not need "see who was
     asked" again: the person has talked to somebody, so the question's
     destination is that conversation, not the list of who was notified.
     The map is the deciding structure - a requestId with a thread in it
     goes to the chat, everything else behaves as before. */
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
  /* PM 2026-12-20: the fallback was a literal [], so one throw emptied the
     events rail while the other two fell back to their last good list. */
  const eventsP = safeRail(eventsForHome(), lastGoodHomeEvents());
  /* PM 2026-12-17, constitutional: curation must NEVER vanish on like/dislike -
     if a rail rebuild throws, safeRail falls back to the LAST GOOD list, not []. */
  const basics = withSavedPicks(await safeRail(essentials(), lastGoodHomeList("r-essentials")));
  /* PM 2026-12-27: "Essentials and non-essentials cannot display the same
     overlapping curation item." Essentials is settled first and WINS - a
     basic need outranks something to explore, which is the same ranking
     forYou() already applies to its own build. Two guards, because the
     duplicate could arrive by two routes:
       - alsoShown stops a bookmarked place being APPENDED to this rail
         when it is already on Essentials (that was the reported case:
         the duplicate was always the bookmarked card);
       - the filter then enforces the rule outright, whatever produced it -
         a stale cached list, or a place Essentials shows beyond the first
         ESSENTIALS_SHOWN that forYou's own exclusion does not cover. */
  const shownOnBasics = new Set(basics.map((p) => p.placeId).filter(Boolean) as string[]);
  const picks = withSavedPicks(
    await safeRail(forYou(), lastGoodHomeList("r-foryou")),
    shownOnBasics,
  ).filter((p) => !p.placeId || !shownOnBasics.has(p.placeId));
  /* The curation mirror (requests/picks) is queued while the rails build;
     wait for it before the response, or a lambda freeze loses it and later
     bookmark/like rows 400 on the missing picks FK (2026-12-24). */
  await persist.mirrorIdle();
  /* The third rail (PM 2026-12-14). */
  const events = await eventsP;
  /* Registered as a real request with real picks, so a bookmark, a like or
     an un-bookmark finds a row to read the name and details from - see
     registerEventPicks. */
  const eventPicks = registerEventPicks(events);
  const eventsWhere = me.searchLandmark
    ?? areas.areaById(searchAreaId())?.name
    ?? cityName
    ?? "you";

  /* ONE RAIL EACH, NOW THAT "SEE ALL" CAN REACH THE WHOLE LIST.
  
     PM 2026-12-14: "Same recommendation eg park name cant be part of
     Essentials, You might like to explore these and events. It can be
     part of only 1 of these 3." The store honours that by excluding the
     essentials Home SHOWS - which used to be a fixed first few.
     Now "See all" can show every essential there is, so the tail has to
     be deduplicated here, at the point it becomes visible.
  
     THE TAIL GIVES WAY, NOT FOR YOU. Doing it the other way round - 
     excluding the whole essentials list from For You - is what the PM
     reported on 2026-12-20: "a place sitting ninth in Essentials
     silently thinned For You". So For You keeps everything it found, and
     a place it is already showing simply does not appear again when the
     essentials list is expanded. The first five are untouched: the store
     has already kept those off For You. */
  const onForYou = new Set(picks.map((pk) => pk.placeId).filter(Boolean) as string[]);
  const essentialsToShow = [
    ...basics.slice(0, ESSENTIALS_SHOWN),
    ...basics.slice(ESSENTIALS_SHOWN).filter((pk) => !onForYou.has(pk.placeId ?? "")),
  ];

  const areaName = areas.areaById(searchAreaId())?.name ?? "your area";
  const planPct = Math.round((plan.progress.done / Math.max(1, plan.progress.total)) * 100);

  /* The Essentials heading, defined once: the rail renders it inside
     ShowMore (so "See all" can share the row) and the empty state renders
     it on its own. */
  const essentialsHeading = (
    <>
      <strong className="h2" style={{ fontSize: 15 }}>Everyday essentials</strong>
      {/* PM 2026-12-14: "Verify whether these places belong to the
          attached area..." - the rail names the attached area, and
          its own places always come first.

          "NEAR", not "in", since 2026-12-21. The PM was asked
          whether a thin area should show only its own places or
          fill up from the next locality, and chose to fill up -
          so the rail may now carry a place a few streets into
          the neighbouring area, and saying "in" about it would
          be a claim Ally cannot make. Every card prints its own
          measured distance underneath, which is the honest
          version of the same thing. */}
      <span className="muted" style={{ fontSize: 12 }}>what you need to function here, near {areaName}</span>
    </>
  );

  return (
    <div className="wrap hm">
      <div className="page-head hm-topbar">
        <div>
          <h1 className="h1">{greeting()}</h1>
          <p className="meta" style={{ margin: 0 }}>
            {tenure ? `${tenure} in ${cityName}` : `Day ${day} in ${cityName}`} · {areaName}
          </p>
        </div>

        {/* THE WHERE CONTROLS, TOP RIGHT (PM 2026-12-21: "the curation
            drop down and where am I now, that will be moved slightly
            towards the right side"). They used to sit under the "Curated
            for you" heading, halfway down the left column - the one
            control that changes everything below it, below most of it.
            AreaSelect is unchanged: the same dropdown, the same landmark
            box and the same "Where I am now", still posting the same
            actions. */}
        <span className="hm-where">
          <span className="muted" style={{ fontSize: 12 }}>near</span>
          <AreaSelect
            areas={areas.areasSnapshot().map((a) => ({ id: a.id, name: a.name }))}
            /* The DROPDOWN's own value, not the curation area: a landmark
               or a shared position sets an area to curate on, but neither
               was chosen in this control, and showing one here would
               claim it was (PM 2026-12-14). */
            current={selectedAreaId()}
            /* PM 2026-12-27: the area curation is fetched for (landmark
               included - the area the landmark resolved to), so the loading
               card says "Preparing a recommendation for {that area} ...". */
            curationAreaName={areas.areaById(searchAreaId())?.name ?? cityName ?? ""}
            landmark={me.searchLandmark}
            landmarkPlaced={!me.searchLandmark || !!me.searchAreaId}
            cityName={cityName}
          />
        </span>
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
            <h2 id="curated-heading" className="h2" style={{ fontSize: 19 }}>Picked for you</h2>
            {/* The area controls moved to the top right of the screen on
                2026-12-21 - see the header above. */}
            {/* PM 2026-12-17: the "staying in Krishna Lanka, Kuragallu,
                Mandadam, Nulakapeta" line is REMOVED from this position on
                the Home screen. */}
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

          {/* ---- pane 1: essentials ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* The heading row is rendered BY ShowMore when there are
                picks, so "See all" can sit at its right-hand end (PM
                2026-12-21, with the screenshot). With no picks there is
                nothing to see all of, so the row is plain. */}
            {basics.length === 0 ? (
              <>
              <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
                {essentialsHeading}
              </div>
              <Empty
                title="Nothing nearby that fits yet"
                body="Ally couldn't find the basics close to you."
              />
              </>
            ) : (
              /* FIVE BY DEFAULT, THEN ALL OF THEM (PM 2026-12-21: "see all
                 shows all essentials. by default show 5 essentials").
                 ESSENTIALS_SHOWN is the five, and it is read rather than
                 retyped because the For You rail excludes exactly those. */
              <ShowMore initial={ESSENTIALS_SHOWN} label="essentials" heading={essentialsHeading}>
                {essentialsToShow.map((pk) => (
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
                ))}
              </ShowMore>
            )}
          </div>

          {/* ---- pane 2: the personalised half, and it says why ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "baseline" }}>
              {/* PM 2026-12-14 named the three sections outright:
                  ESSENTIALS, "You might like to explore these" and
                  "Events". */}
              <strong className="h2" style={{ fontSize: 15 }}>Places you might like</strong>
              {/* "near", not "in" - see the Essentials header above. */}
              <span className="muted" style={{ fontSize: 12 }}>near {areaName}</span>
              {/* PM 2026-12-16: the "What Ally knows" hyperlink is removed. */}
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
                body="Rather than show you something that doesn't fit, Ally shows nothing here."
              />
            ) : (
              /* SIDEWAYS, NOT DOWN (PM 2026-12-21: "curated for you will
                 be a right to left scroll ... the user can bookmark, like,
                 and dislike"). The three controls are PickCard's own and
                 are untouched - the rail only changes how the cards are
                 laid out, so every thumb still posts the same action.
                 There was no Refresh on this screen to remove. */
              <div className="hm-rail">
              {picks.map((pk) => (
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
              ))}
              </div>
            )}
          </div>

          {/* ---- pane 3: Events ----
              PM 2026-12-14: the third of the three sections. Events are
              searched for the AREA when an area was picked, and for the
              LANDMARK when the person said where that way - see
              store.eventsForHome for why the 10 km bound applies to
              places and not to these. */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2" style={{ fontSize: 15 }}>Coming up near you</strong>
            {events.length === 0 ? (
              <Empty
                title="Nothing on just yet"
                body={`Ally couldn't find anything happening near ${eventsWhere} in the next ${EVENTS_LOOKAHEAD_DAYS} days.`}
              />
            ) : (
              /* PM 2026-12-28: "add Source, + Add to rhythm, Bookmark, Like
                 and Dislike to events too, just like the way they are
                 displayed for essential and non essential curation items."

                 So an event is a PickCard now, the same component the other
                 two rails use - which is where all four controls come from,
                 and why they behave identically. PickCard already knew how
                 to show an event: `startsAt` makes it print the date where a
                 place prints its distance.

                 The id is eventKey(e) - derived from the event's own
                 content, never its position, because this rail is
                 re-searched on every visit and comes back in a different
                 order. A positional id would hand tomorrow's card the like
                 someone left on today's. It is passed as placeId too: that
                 is the handle "+ Add to rhythm" needs, and the one the
                 feedback ledger matches on when a rail is rebuilt.

                 Ally still copies no listing (PRD 6.4) - the title and
                 Source both open the organiser's own page, in a new tab. */
              /* PM 2026-12-28: these are REAL pick rows now
                 (registerEventPicks), not cards assembled here. A bookmark
                 snapshots `pk.name`, so an event without a row was saved as
                 its raw id - "ev-8h566" on the bookmarks screen. Same rows,
                 same component, same structure as every other entry. */
              eventPicks.map((p) => (
                <PickCard
                  key={p.id}
                  pickId={p.id}
                  placeId={p.placeId}
                  href={p.source.openUrl}
                  newTab
                  name={p.name}
                  startsAt={p.startsAt}
                  distanceM={p.distanceM}
                  reason={p.reason}
                  source={p.source}
                  saved={isSavedPick(p.id)}
                  liked={isLiked(p.id)}
                  disliked={isDisliked(p.id)}
                  inRhythm={isInRhythm(p.id)}
                  back="home"
                />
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
          {/* PM 2026-12-21: "the 'Curated for you' container and the
              container at its right must start from the same vertical
              height." The left column opens with the "Curated for you"
              heading and the right one opened straight into a card, so the
              first card on each side sat at a different height. This is the
              same heading row, empty and hidden from screen readers, so the
              two columns line up by the heading's OWN height rather than by
              a pixel figure that would drift the moment the type changes. */}
          <div className="row" aria-hidden="true">
            <span className="h2" style={{ fontSize: 19 }}>&nbsp;</span>
          </div>
          {/* ---- housing, only while they are looking ----
              Moved to the right column (PM, 2026-12-03): it is a question
              about what to DO next, not a curated suggestion, and the right
              column is where Ally says where you are up to. It also never
              renders bare: the person has already said they haven't found a
              place, so the card always says what they can do, in the city
              itself if the area list hasn't loaded yet.
              PM 2026-12-16, confirmed: when the area step is set DONE the
              person HAS a place, so this section is correctly hidden - the
              vanish after visiting other tabs was that, not a bug. */}
          {!p.hasPlace && p.stayLength !== "short" && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong className="h2 hm-card-title">Find a home</strong>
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
                /* anchorAreaId() heals a stored id whose source changed
                   under it, and repairs the record (PM 2026-12-20): a dead
                   one here emptied the whole housing corner. */
                const anchorId = anchorAreaId();
                /* PM 2026-12-23: when the person named an office or college
                   (with its address) in onboarding, the distances in this
                   card are measured from THAT area - even if the stored
                   anchor id never resolved (thin city list, geocoder down).
                   Fall back to matching the address text against the city's
                   own area names, the same by-name rule the edit form uses. */
                const ansEarly = onboardingAnswersOf(me.id);
                const anchorText = (ansEarly.anchor_address?.value ?? "").trim();
                const anchorFromText = anchorText
                  ? areas.areaByName(anchorText)
                      ?? areas.areasSnapshot().find((a) =>
                          anchorText.toLowerCase().includes(a.name.toLowerCase()))
                  : undefined;
                const anchor = anchorId
                  ? areas.areaByIdOrName(anchorId, me.anchorAreaName)
                  : anchorFromText;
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
                /* PM 2026-12-17: when the person said "within 10 km", the
                   OTHER areas within that cap are shown too - alongside the
                   chosen ones, all sorted by distance from the anchor. */
                const suggestions = withinOnly && ref
                  ? areas.areasSnapshot()
                      .filter((a) => a.id !== ref!.id)
                      .map((a) => ({ id: a.id, name: a.name, metres: rules.metresBetween(ref!.centroid, a.centroid) }))
                      .filter((r) => r.metres <= capKm * 1000)
                      .filter((r) => !picked.some((n) => n.toLowerCase() === r.name.toLowerCase()))
                      .sort((x, y) => x.metres - y.metres)
                  : [];
                /* PM 2026-12-20: the two groups are NO LONGER MERGED.
                   `[...chosen, ...suggestions].sort(by distance)` scattered
                   the five areas the person had actually picked among forty
                   they had never mentioned. Their own answer goes first, as
                   a group; everything else follows under "Also explore".
                   Both stay nearest-first (PM 2026-12-08), and the long
                   tail paginates - see HousingAreas. */
                const beyondCap = (m: number | null) =>
                  withinOnly && m !== null && m > rules.ANCHOR_PREFERRED_KM * 1000;
                const chosenRows = chosen.map((r) => ({ ...r, beyond: beyondCap(r.metres) }));
                const exploreRows = suggestions.map((r) => ({ ...r, beyond: beyondCap(r.metres) }));
                const showAreas = chosenRows.length + exploreRows.length > 0;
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
                    <HousingAreas
                      chosen={chosenRows}
                      explore={exploreRows}
                      preferredKm={rules.ANCHOR_PREFERRED_KM}
                    />
                    {/* No areas to show (nothing chosen and the 10 km question
                        never came up): no area rows, but the ask-locals way
                        out stays - per the 2026-12-15 housing spec. */}
                    {/* A BUTTON, not a link (PM 2026-12-21: "ask locals
                        will be like a button, so ensure that ask locals is
                        a button"). Same href, same screen - asking locals
                        is the thing this card is for, and it now looks
                        like it. */}
                    {!showAreas && (
                      <Link href="/ask?mode=housing" className="hm-ask-btn">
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
              {/* PLAINLY LESSER than asking a local (PM 2026-12-21:
                  "NoBroker and housing.com are slightly lesser grade").
                  The hierarchy now says what the 2026-12-07 note always
                  meant: a local knows whether the lane floods, a portal
                  does not. Same two links, same nofollow, still no
                  listing fetched from either. */}
              <div className="hm-sites">
                <span className="muted">Also try housing websites -</span>
                {rules.HOUSING_SITES.map((site, i) => (
                  <span key={site.url} style={{ display: "inline-flex", gap: 8 }}>
                    {i > 0 && <span className="muted" aria-hidden="true">·</span>}
                    <a href={site.url} target="_blank" rel="nofollow noreferrer">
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
          {/* The grey panel of the PM's screenshot (2026-12-21): serif
              heading, the count on the right, the bar under it - and
              nothing else, because the milestone is the whole card. */}
          <Link
            href="/plan"
            className="hm-panel"
            style={{ textDecoration: "none", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 14 }}
          >
            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2">Settle-in plan</strong>
              <span className="muted" style={{ fontSize: 13, marginLeft: "auto" }}>
                {plan.progress.done} of {plan.progress.total}
              </span>
            </div>
            {/* THE MILESTONE ONLY (PM 2026-12-21: "The settle in plan will
                only show the milestone. There will be no text given, only
                the milestone will be there"). The "N of M done" line and
                the "Next: ..." line are gone; the bar carries the count in
                its label so a screen reader is not left with a silent
                graphic, and the card still opens the plan itself. */}
            <span
              className="hm-plan-bar"
              role="img"
              aria-label={`Settle-in plan: ${plan.progress.done} of ${plan.progress.total} done`}
            >
              <span style={{ width: `${planPct}%` }} />
            </span>
          </Link>

          {/* No second progress card here (item 30): the settle-in card above
              already shows where this person is up to, and the detail lives in
              the Reports tab. */}

          {/* ---- 2. your last question ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2 hm-card-title">Last question</strong>

            {latest ? (
              <Link
                href={destinationFor(latest, chatByRequest)}
                className="card flat"
                style={{ textDecoration: "none", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 4 }}
              >
                <strong style={{ fontFamily: "var(--font-head)", fontSize: 14 }}>
                  {latest.questionText}
                </strong>
                <span className="meta">{outcomeOf(latest)}</span>
                <span className="hm-violet">
                  {chatByRequest.has(latest.id)
                    ? "See the conversation"
                    : latest.status === "notifying"
                      ? "See who was asked"
                      : "See the answer"} →
                </span>
              </Link>
            ) : (
              <span className="muted" style={{ fontSize: 13 }}>
                Nothing yet. Ask Ally anything in the chatbot.
              </span>
            )}
          </div>

        </aside>
      </div>

      {/* ---- the assistant, docked at the foot of the screen ----
          PM 2026-12-21: "the assistant or the chatbot that we have worked
          on, it will be like towards the bottom of the screen". It used
          to sit at the end of the right-hand column, which on a long page
          meant scrolling past everything to reach it. Fixed now, so it is
          there from anywhere; .hm carries the matching bottom padding so
          the last card is never under it. The component itself is
          unchanged - same session, same server actions, same collapse. */}
      <div className="hm-dock">
        <HomeChatbot
          city={cityName}
          open={chatbotSession().open}
          messages={chatbotSession().messages}
        />
      </div>
    </div>
  );
}

function destinationFor(r: { id: string; status: string }, chatByRequest: Map<string, string>): string {
  const chat = chatByRequest.get(r.id);
  if (chat) return `/chats/${chat}`;
  return r.status === "notifying" || r.status === "no_match"
    ? `/requests/${r.id}/people`
    : `/chats`;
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


