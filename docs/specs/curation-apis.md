# The APIs curation runs on

What Ally reaches outside the machine for when it builds a list of places for one person, what each
call supplies, the key that turns it on, and what the person sees when it is not there.

The HTTP calls themselves are specified in [`external-integrations.md`](external-integrations.md).
This document is the register: one row per API, mapped to the code that implements it.

Implemented in [`src/frontend/lib/integrations/`](../../src/frontend/lib/integrations/). One client
per API, one interface per client, two implementations behind it — the live call and a seeded
stand-in. `integrationModes()` reports which mode each one is in.

## 0. What is actually wired, as of 2026-12-02

**A client existing is not an integration.** This table is the truth about what the application
actually calls; the rest of this document describes the design.

| API | Client written | Live call coded | **Called by the app** | Status |
| --- | --- | --- | --- | --- |
| Places — Nearby Search | yes | yes | yes, `store.ts` `buildPicksAsync` | **Integrated** |
| Routes — Compute Route Matrix | yes | yes | yes, `store.ts` `buildPicksAsync` | **Integrated** |
| Places — Place Details | yes | yes | yes, `picks/[placeId]` via `store.placeDetail()` | **Integrated** |
| Geocoding — reverse | yes | yes | yes, both "use my location" paths via `store.resolvePosition()` | **Integrated** |
| Brave Search — events | yes | yes | yes, `buildPicksAsync` when the question is about something happening | **Integrated** |
| Places Autocomplete | no | no | no | Not built |
| Maps JavaScript | yes | yes | yes, both map screens via `AreaMap` | **Integrated** — falls back to the schematic with no browser key, or if the script is blocked |
| Google Calendar | no | no | no | `connectCalendar()` writes the string `gcal-<slotId>` |
| Speech to text | no | no | no | The mic is a 900 ms timeout that types a canned phrase |
| Langfuse | no | no | no | No tracing of any kind |

## 0.1 Where the data comes from

The application consumes the **client's payload**, not the seed. Facts and editorial content are
kept apart, because they have different sources and must be cited differently:

| Field | Source | Cited as |
| --- | --- | --- |
| name, rating, review count, review summary, price level, opening hours, coordinates | the Places payload | `google_places`, with Google's attribution |
| travel time | the Routes payload | `google_places` |
| **qualities** — "quiet", "long tables", "open late" | **Ally's own records** (`allyQualitiesFor`) | `ally_records` |
| which area a place sits in | Ally's own records | `ally_records` |

Attributing Ally's editorial judgement to a maps provider would be a false citation, so the two
never merge. A pick is also checked against the ids the client actually returned for that request —
checking against a table would pass a place nobody fetched.

**The seed is the stub client's fixture, not an application data source.** With `GOOGLE_MAPS_SERVER_KEY`
set, the live payload flows through the same code with no seed involvement, except for qualities and
area membership, which are Ally's own content and in the real system come from Postgres.

## 1. The register

| # | API | Host | Key | Supplies | Without it |
| --- | --- | --- | --- | --- | --- |
| 1 | Places — Nearby Search | `places.googleapis.com` | `GOOGLE_MAPS_SERVER_KEY` | The candidate places around the area being searched, with rating, review count, price level and opening hours | Checked-content answers still work; picks say places cannot load right now (PRD 10.6) |
| 2 | Places — Place Details | `places.googleapis.com` | `GOOGLE_MAPS_SERVER_KEY` | One place in full, with reviews, for the pick-details screen only | The pick shows what the list call already returned |
| 3 | Geocoding — reverse | `maps.googleapis.com` | `GOOGLE_MAPS_SERVER_KEY` | Turns a tapped position into an **area**. The point is used once and dropped (R-08, PRD 10.3) | The person picks their area from the list |
| 4 | Routes — Compute Route Matrix | `routes.googleapis.com` | `GOOGLE_MAPS_SERVER_KEY` | Travel time from the chosen area to each candidate, which is what ranking uses rather than distance alone (PRD 4.3) | Straight-line distance, and the pick is tagged so the card says the time is estimated |
| 5 | Brave Search — events | `api.search.brave.com` | `BRAVE_SEARCH_API_KEY` | Events in the area for the next 7 days, each with a working booking link on the original site | The product runs with places only — the PRD's own fallback (PRD 5.7) |
| 6 | Embeddings | the embeddings provider | `EMBEDDINGS_MODEL` | Taste similarity for **matching people**, after the fixed rules have filtered (ai-calls.md 14) | Matching falls back to the rule filters and shared interests |
| 7 | Maps JavaScript | `maps.googleapis.com` | `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` | The locals map surface, **browser-side**, rendering area centroids only | The schematic map still renders centroids |

Every host above is on the egress allowlist in `external-integrations.md` section 1. A client whose
host is not on that list does not ship; `integrations.test.ts` asserts it.

**Not an API, and deliberately so.** There is no listings feed, no ticketing integration, no scraper,
and no commission link anywhere in this path (PRD 6.4, constitution rule 8). Events are found by
search and linked out to the original site.

## 2. What each one contributes to one list

A single For-you refresh, in order:

1. **Taste first, before any fetch.** `tasteSignals()` reads personality, likes, learned lines and
   interests. It decides *which kinds of place are worth asking about* — the candidate set itself is
   personal, not just its ordering (see section 4).
2. **API 1** is asked for candidates around the search area, inside the radius, for those kinds.
3. The **fixed rules** remove candidates: absolute nos (R-13), then practical fit — open on the day,
   not closing too soon, within budget plus tolerance, inside the radius. **These are the only things
   that remove anything.**
4. **API 4** returns a travel time per survivor, measured from that same area.
5. **`fitFor()`** ranks what is left, and records one sentence per lift.
6. The writer composes a reason from the place's own recorded qualities. Every number — distance,
   time, price, rating, review count — is substituted in code, never written by a model (PRD 13.2).
7. The answer checker runs before anything reaches a screen.

Each fetch writes a `source_fetches` row **before** the writer runs, and nothing can be cited that is
not in that ledger.

## 3. Location

| Where it comes from | What is stored |
| --- | --- |
| The area picker on Home | `users.search_area_id` |
| "Where I am now" on Home, or "Use my current location" on the locals map | The browser's position is resolved to the **nearest neighbourhood** and the area id is stored. **The coordinate is never sent to Ally in the stub path, and is dropped immediately in the live path** (API 3) |
| An area plus a public landmark, on the locals map | The area id and a landmark id — both public places |

No row anywhere holds a coordinate belonging to a person. The return type of `reverseToArea()` has no
latitude or longitude field in it, which is the control rather than a promise.

## 4. Personality

From the profile builder's output (ai-calls.md section 4), which is grounded on the person's own
answers and nothing else. Three fields, three effects:

| Field | Value | Effect on the candidate set | Effect on ranking |
| --- | --- | --- | --- |
| `socialEnergy` | `introvert` | adds libraries and bookshops | lifts quiet and calm places |
| | `extrovert` | adds restaurants and late-night places | lifts lively and busy places |
| | `ambivert` | adds libraries and restaurants | no lift either way |
| `pace` | `slow` | — | pulls the "short walk" threshold in, and penalises distance |
| | `fast` | — | distance matters less |
| `initiative` | `low` | — | lifts places plenty of people already go to, for an easier first visit |

**Half the weight of an explicit ask, deliberately.** Someone who asks for somewhere lively gets
somewhere lively whatever their profile says: a profile is a prior, a question is a statement.

## 5. Likes

A like is the clearest thing a person ever says about their taste, so it weighs more than anything
inferred.

- Liking a pick records the feedback, writes a learned line the person can read and delete, and
  **drops the cached For-you list** so the next one is built with it.
- The qualities and categories of liked places become weights, saturating at four likes of the same
  thing so one enthusiasm cannot collapse the list onto itself.
- A liked category is always in the candidate set afterwards.
- Removing the learned line on Settings removes the signal (R-07).

## 6. What the person sees

Every lift carries a sentence, and the top two appear on the card: *"quiet, which suits you"*,
*"like the places you've liked before"*, *"a short walk away"*. Personalisation that cannot be seen is
indistinguishable from a popularity list (PRD 4.7).

## 7. Honesty constraints this path must not break

| Rule | How it is held |
| --- | --- |
| Nothing stated without a fetched source | Sources recorded before the writer runs; `rejectModelFacts()` throws on a model-written number |
| Distances are true | Measured from the area being searched, from coordinates, never from a fixed reference point |
| A travel time that is a guess says so | `estimated` flows from the routes client to the card |
| A signal ranks, it never filters | Only absolute nos and practical fit remove anything; the fit score has a floor |
| Google's attribution is mandatory | A rating is never shown without its review count and a link to the reviews |
| Only the place id is stored long-term | PRD 10.3 |

## 8. Running it live

Set `GOOGLE_MAPS_SERVER_KEY` (IP-restricted to the app server's egress addresses) and optionally
`BRAVE_SEARCH_API_KEY`. No code changes. `integrationModes()` reports the mode of each on boot, and
the stub remains the default so the app runs with no keys at all.

**The Google paths have now been run against the real services** (2026-12-02), with Places API (New),
Geocoding and Routes enabled. Four things only live traffic revealed, all fixed:

| What live traffic showed | Fix |
| --- | --- |
| Ally's category names are not Google place types. `"late night"` has a space; `bookshop`, `grocery`, `salon`, `transport` are not types. Google answers **400 for the whole call**, not just the bad type | `toGoogleTypes()` translates Ally's vocabulary and drops anything unmapped |
| A failed call **threw**, taking the whole page down | The client returns `degraded: true` with no places. A maps outage must not break a screen whose checked-content half still works (PRD 10.6). It is never satisfied from the seed — that would present fixture data as a live result |
| `results[0].address_components[0]` for a Koramangala point is **"4th Block"**, not "Koramangala". Every area match silently missed | `matchAreaName()` scans every component of every result |
| Live places have no entry in Ally's editorial records, so every reason read "close to you" | `qualitiesFromSummary()` reads character out of **Google's own review summary**, which is fetched, cited and shown verbatim in the Source popover |

**The Brave events path has now been run live too, and it does not work as specified.** A search for
"events in HSR Layout this week" returned 20 results: city listing pages, an events guide, and a
news story about an assault in HSR Layout. Not one was an event. None carried a venue or a booking
link, and `age` / `page_age` is when the **page** was published, not when anything happens.

The client therefore returns **zero events** against live Brave, which is the correct answer — the
spec requires a title, a date, a place and a working booking link, or the event is dropped. What it
does not do is pretend: `eventFromSearchResult()` promotes a result only when it carries structured
event data, and a bare search result never does.

**To make this feature real** the search needs a second step: fetch each candidate page and read
schema.org `Event` markup (`startDate`, `location`, `offers.url`) out of it. The spec already implies
this — "the answer checker confirms each event against its link" — but it is not built. It must also
respect PRD 6.4: read structured markup the publisher chose to expose, never scrape a listing.

And see section 0: for Place Details, Geocoding and events, a key changes nothing until the
application actually calls those clients.
