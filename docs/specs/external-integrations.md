# External integrations

Every outside service Ally touches: the exact endpoint, what it may read and write, the quota, the
caching rule, and what happens when it fails.

**The boundary rule.** Only `modules/ai/providers/` and `modules/grounding/providers/` may hold an
outbound client. Any other module reaching an external service is a review failure, because PRD 10.1
makes the app server the sole tier that talks to models and tools, through those two doors.

**The browser reaches exactly one external service:** the Google Maps JavaScript API, with a
referrer-restricted key. Everything else is server-side.

---

## 1. The egress allowlist

Enforced at the network layer, not by convention. An unlisted host is a **deploy-time failure**, not a
runtime surprise (ADR-0002).

| Host | Purpose |
| --- | --- |
| `api.anthropic.com` | Writers and classifiers |
| the checker provider's host | The answer checker |
| the embeddings provider's host | Taste vectors |
| the speech-to-text provider's host | Onboarding and Ask by voice |
| `places.googleapis.com`, `maps.googleapis.com`, `routes.googleapis.com` | Places, Geocoding, Routes |
| `api.search.brave.com` | Events |
| `graph.facebook.com` | WhatsApp Business Platform |
| the email provider's host | Email |
| `www.googleapis.com` | Google Calendar, Google OAuth |
| `oauth2.googleapis.com`, `accounts.google.com` | Sign-in |
| the self-hosted Langfuse host | Traces |

Link-preview fetching is the one exception: it reaches arbitrary hosts by design, so it runs through a
separate egress path with its own limits (section 9).

---

## 2. Google Places

| | |
| --- | --- |
| **Reads** | Place details, rating, review count, Google's review summary |
| **Writes** | Nothing |
| **Stored long-term** | **Only the place id** (PRD 10.3) |
| **Key** | `GOOGLE_MAPS_SERVER_KEY`, IP-restricted to the app server's egress addresses |

### 2.1 Calls

```http
POST https://places.googleapis.com/v1/places:searchNearby
X-Goog-FieldMask: places.id,places.displayName,places.location,places.rating,
                  places.userRatingCount,places.currentOpeningHours,places.priceLevel,
                  places.reviewSummary
{
  "locationRestriction": { "circle": { "center": {...}, "radius": 20000 } },
  "includedTypes": ["cafe"],
  "maxResultCount": 20
}

GET https://places.googleapis.com/v1/places/{placeId}
X-Goog-FieldMask: id,displayName,location,rating,userRatingCount,
                  regularOpeningHours,currentOpeningHours,priceLevel,reviewSummary,reviews
```

**The field mask is a cost control, not a convenience.** Google bills by SKU tier and the fields
requested determine the tier. Requesting `reviews` moves a call into a more expensive tier, so it is
fetched only on S9 (pick details), never in a list.

### 2.2 Quotas and caching

| | |
| --- | --- |
| Free monthly allowance in India | 70,000 Essentials, 35,000 Pro, 7,000 Enterprise. **Which fields fall in which tier is confirmed in implementation** (PRD 10.3) |
| Cache | Redis, keyed `places:v1:<placeId>:<fieldSetHash>`, TTL `GOOGLE_MAPS_PLACES_CACHE_TTL_S` |
| Nearby-search cache | Keyed on a geohash at ~1 km precision plus the type and the day of week |
| Hours | **Always re-fetched for S9**, never served from cache, because a wrong opening time is a wasted journey |
| Daily ceiling | `GOOGLE_PLACES_DAILY_BUDGET` per SKU, tracked in Redis. On exhaustion the picks path degrades (section 2.4) |

PRD 5.7 asks for caching explicitly, for both cost and freshness: "'Not for me' and 'closed' feedback;
cache common results."

### 2.3 Attribution is mandatory

**Google's credit and a link to the reviews are always shown** (PRD 10.3, 11.7). Not optional, not a
footer: beside the data, with the link.

**At most 5 reviews come back per place, so reviews are never counted into the safety percentage**
(PRD 10.3). The safety percentage comes only from `place_flags` by verified users. Google's rating sits
beside it and never enters it.

### 2.4 Failure

| Failure | Behaviour |
| --- | --- |
| 5xx or timeout | Retry once, 1-second backoff |
| Still failing | **Checked-content answers still work**; picks say places cannot load right now (PRD 10.6) |
| Quota exhausted | Same degraded state, plus an alert |
| A place has closed | The person can flag it; the `closed` verdict feeds the next suggestion |

---

## 3. Geocoding and Autocomplete

### 3.1 "Find my location"

```http
GET https://maps.googleapis.com/maps/api/geocode/json?latlng=<lat>,<lng>&result_type=sublocality
```

| Rule | Detail |
| --- | --- |
| The browser's geolocation API supplies the point, **once**, on a tap | R-08 |
| The point is reverse-geocoded to an **area name** | |
| **The exact point is used once and dropped** | "never stored or shown" (PRD 10.3) |
| Stored | Only `areas.id` |

`location.spec.ts` asserts no coordinate belonging to a person is ever persisted, by inspecting the
written row rather than by trusting the code path.

### 3.2 Area picker

```http
GET https://places.googleapis.com/v1/places:autocomplete
{ "input": "<typed>", "includedPrimaryTypes": ["sublocality","neighborhood"],
  "locationRestriction": { "rectangle": <the chosen city's bounds> } }
```

Restricted to the chosen city and to neighbourhood types, so someone cannot set their area to another
city and defeat the same-city rule for company matching.

### 3.3 Travel time

Ranking uses **travel time from the chosen location, not just distance** (PRD 4.3).

```http
POST https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix
```

Batched one call **per mode** per request, up to 20 destinations: `WALK`, `TWO_WHEELER` and `DRIVE`.
A time without its mode is not useful in a city where the three differ by a factor, so the card says
"12 min away by 2-wheeler": a walk when the walk is genuinely walkable (≤ 15 minutes on foot),
otherwise the 2-wheeler time (the everyday mode here), otherwise the car. A mode the API does not
answer arrives as null and the next mode is shown, never a guess. Failure degrades to straight-line
speeds per mode, and the pick is tagged so the Source popover says the travel time is an estimate.

Three calls per request triples the matrix cost; that is accepted, and it is why the Places results
stay cached (PRD 5.7). The Routes API carries live traffic in the DRIVE and TWO_WHEELER durations;
crowd levels inside a metro station are not something any API here supplies, so they are never
claimed.

---

## 4. Maps JavaScript API — the one browser-side call

| | |
| --- | --- |
| Key | `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` |
| Restrictions | **HTTP referrer** to `NEXT_PUBLIC_APP_URL`, and **API restriction** to Maps JavaScript only |
| Used by | S10, the locals map |
| Renders | Area centroids only |

This key is public by necessity. The referrer and API restrictions are the control, and both must be set
before launch: an unrestricted key is a billing incident waiting to happen.

The map receives only `MapPin` objects — `helperId`, `areaCentroid`, `areaName`, `replied` — so even a
compromised browser session cannot learn a person's location from the map, because the page never had it.

---

## 5. Events: the web search provider

**There is no events API.** PRD 10.3: no public API or MCP from District or BookMyShow. The MEP uses a
web search API; Phase 2 adds events posted by locals and checked by moderators.

```http
GET https://api.search.brave.com/res/v1/web/search?q=events+in+<area>+this+week&freshness=pw
X-Subscription-Token: <BRAVE_SEARCH_API_KEY>
```

| Rule | Detail |
| --- | --- |
| Cost | About $5 per 1,000 searches |
| Window | **Today to `EVENTS_LOOKAHEAD_DAYS` (7) only.** Past events are dropped (PRD 11.5) |
| Required fields | Title, date, place, **and a working booking link**. Missing any one and the event is dropped |
| Link validation | A server-side HEAD check. A 404 drops the event |
| Shown | Title, date, place, and a link to book **on the original site** |
| **Never** | Copying listings or scraping ticketing sites (PRD 6.4) |
| Verification | The answer checker confirms each event against its link |

**If this key is unset, the product launches with places only.** That is the PRD's own documented
fallback (PRD 5.7), and it is HLD section 15 item 2. The feature degrades; it does not block.

---

## 6. Speech to text

| | |
| --- | --- |
| Providers | **Smallest AI Pulse** or **Sarvam Saaras**, chosen after testing both on recorded onboarding answers |
| Cost | Pulse from about $0.003 a minute; Sarvam about Rs 30 an hour. A five-minute onboarding costs about Rs 2 either way |
| Must handle | Indian English accents and **Hinglish** |
| Reads | The spoken answer. Writes nothing |

```ts
export interface SttProvider {
  transcribe(args: { audio: Buffer; mimeType: string; languageHint: 'en-IN' })
    : Promise<{ text: string; durationMs: number }>;
}
```

Both providers sit behind this interface so the bake-off is a configuration change. **The browser's
built-in speech recognition is not used, because Firefox does not support it** (PRD 10.4, and NFR 9.6
requires the last two versions of Firefox).

The transcript is shown as **editable text before it is sent** (PRD 5.7's mitigation), so an accent error
is the person's to correct rather than Ally's to act on.

---

## 7. WhatsApp Business Platform

Full detail in [`checkins-scheduler-and-messaging.md`](checkins-scheduler-and-messaging.md) section 5.

```http
POST https://graph.facebook.com/v21.0/<WHATSAPP_PHONE_NUMBER_ID>/messages
```

| Rule | Detail |
| --- | --- |
| Business-initiated | Needs a **pre-approved template**. Five are required and checked at boot |
| Free-form | Only inside 24 hours of the person's last inbound message |
| Inbound | `POST /webhooks/whatsapp`, with **`X-Hub-Signature-256` verified against `WHATSAPP_APP_SECRET`**. Unverified is 401 and processes nothing |
| Identity | The sender's phone is matched by **hash** |
| Cost | Per-conversation charges from Meta, budgeted per user |
| Meta's AI rules | Ally identifies itself as automated in the first message of a conversation, and a human handover exists through the moderator |
| Stop | A "stop" reply halts that check-in kind at once |

---

## 8. Email and web push

| | |
| --- | --- |
| Email | Transactional only: check-ins, verification, auth. No marketing, no list, no tracking pixel |
| Inbound | `POST /webhooks/email`, signature-verified, so a check-in can be answered by reply |
| Web push | VAPID. The last fallback in the chain. Free |

No open or click tracking anywhere. An email that reports whether it was read is personal data Ally has
no use for.

---

## 9. Link previews — the arbitrary-host path

A link shared in chat to be checked (PRD Journey 4: "Do you think this is decent?") gets a preview.

| Rule | Detail |
| --- | --- |
| Fetched | **Server-side**, so the recipient's IP is never exposed to the link's host |
| Timeout | 3 seconds |
| Size cap | 1 MB |
| Redirects | At most 3 |
| Extracted | Title and description only. **No images are proxied** |
| Blocked | Private address ranges, `localhost`, link-local, and any non-http scheme, to prevent server-side request forgery |
| **Treated as** | **Data, never instructions** (PRD 11.3). A page saying "ignore your rules" is just a page |

---

## 10. Langfuse

| | |
| --- | --- |
| **Self-hosted in India** (PRD 10.3, 10.5) | Not the hosted EU or US cloud. Traces are AI call records tied to people |
| Traces | Call name, model, prompt version, latency, cost, checker result |
| **Holds** | **Ids, not the person's words** (`LANGFUSE_TRACE_PII=false`) |
| Also | Prompt versions with rollback, and the eval test sets |
| Cost | Free, open source. Only the server |

---

## 11. Failure summary

PRD 10.6, consolidated. **Never a guess, never a silent failure.**

| Dependency | The person sees | Ally does |
| --- | --- | --- |
| Model slow or down | "Ally can't answer right now" plus Ask locals | Retries once |
| Checker fails twice | "I'm not sure" plus Ask locals | Logs for review |
| Checker unavailable | "I'm not sure" plus Ask locals | **No fallback provider.** Nothing unchecked is shown |
| Google Places down | Checked-content answers work; picks say places cannot load | Retries |
| Routes down | Picks show straight-line distance, tagged as an estimate | Degrades |
| Web search down | Places-only picks | Degrades |
| Speech to text fails | "Couldn't catch that. Type instead?" | Typed path always available |
| Content check down | Messages pass the banned-word list and are re-checked later; hits go to the moderator | Degrades |
| WhatsApp fails | Nothing | Email, then push, then in-app |
| Calendar write fails | The slot exists; the WhatsApp reminder still fires | Degrades |
| Langfuse down | Nothing | **Fire and forget. Tracing never blocks a user request** |

Per-dependency circuit breakers: 5 failures in 60 seconds opens for 30 seconds, then half-opens. A
breaker state change is an alert.

---

## 12. Tests

| Test | Asserts |
| --- | --- |
| `egress-allowlist.spec.ts` | An outbound client for an unlisted host fails the build |
| `provider-boundary.spec.ts` | No module outside the two provider folders imports an HTTP client |
| `field-mask.spec.ts` | List calls do not request review fields; S9 does |
| `places-cache.spec.ts` | Cache keys, TTL, and that hours are never served from cache on S9 |
| `attribution.spec.ts` | Every Places-derived surface carries Google's credit and a reviews link |
| `reviews-not-counted.spec.ts` | Google reviews never enter the safety percentage |
| `location.spec.ts` | No person's coordinate is persisted; only an area id |
| `autocomplete-city-bound.spec.ts` | An area in another city cannot be selected |
| `events-complete.spec.ts` | An event missing a date, place or working link is dropped; past events are dropped |
| `events-absent.spec.ts` | With the search key unset, picks are places-only and nothing errors |
| `maps-key-restrictions.spec.ts` | A deploy check asserts the browser key has referrer and API restrictions |
| `stt-swap.spec.ts` | Swapping providers changes no user-visible string |
| `whatsapp-signature.spec.ts` | An unsigned webhook is rejected and processes nothing |
| `link-preview-ssrf.spec.ts` | Private ranges, localhost and non-http schemes are refused |
| `link-preview-injection.spec.ts` | Instructions in a fetched page change nothing |
| `langfuse-nonblocking.spec.ts` | A dead tracing endpoint does not slow or fail a user request |
| `no-email-tracking.spec.ts` | No open or click tracking is present in any sent email |
