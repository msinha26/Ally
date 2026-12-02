# Matching and notifications

Who gets notified about a request, in what order, and what the asker sees. This module carries the
product's riskiest assumption (PRD 1.6: that enough verified locals answer, usefully and fast enough), so
it is also the most heavily instrumented.

**Matching is not an AI call.** Fixed rules filter, then a vector similarity ranks what survives
(PRD 10.2).

**Location:** `src/backend/src/modules/matching/`.

---

## 1. The pipeline

```
request (with the person's explicit go-ahead)
  │
  ├─ 1. HARD FILTERS, in code. Reject, never rank down.
  │     city · radius · opt-in role · 18+ · helper's own settings · women-only · blocks · self
  │
  ├─ 2. LOCALITY PREFERENCE. Same area first, then within radius.
  │
  ├─ 3. TOPIC FIT. Explicit topic match beats inferred.
  │
  ├─ 4. TASTE SIMILARITY. pgvector cosine over profile_embeddings.
  │
  ├─ 5. LOAD BALANCE. Prefer helpers notified less this week.
  │
  └─ 6. FAN OUT. One request_notifications row per helper, then one
        outbound_messages row per channel each helper chose.
```

**Step 1 is a filter and never a penalty.** A helper outside the city is not ranked last, they are
absent. PRD 8.3 forbids matching people for company outside the same city, and forbids notifying locals
more than 20 km from the area asked about; a soft version of either rule is a broken version.

---

## 2. Step 1: the hard filters

Applied in SQL, with the reason recorded for every rejection so the funnel is explainable.

```sql
-- Candidate set for an ask-locals request about :area_id, radius 20 km.
select u.id, hs.*, pe.embedding
from users u
join helper_settings hs on hs.user_id = u.id
left join profile_embeddings pe on pe.user_id = u.id
join areas ha on ha.id = any(hs.areas)
where u.status = 'active'
  and u.id <> :asker_id                              -- never yourself
  and hs.stopped = false
  and (hs.paused_until is null or hs.paused_until <= now())
  and hs.role in ('answer', 'both')                  -- opt-in only
  and st_dwithin(ha.centroid, :question_centroid, 20000)   -- 20 km of the AREA ASKED ABOUT
  and not exists (select 1 from blocks b
                  where (b.blocker_id = :asker_id and b.blocked_id = u.id)
                     or (b.blocker_id = u.id and b.blocked_id = :asker_id))
  and (:audience <> 'women_only'
       or exists (select 1 from private_attributes pa
                  where pa.user_id = u.id and pa.gender = 'woman'))
```

| Filter | Rule | Source |
| --- | --- | --- |
| Active account | `status = 'active'` | — |
| Not the asker | A person is never matched to themselves | — |
| Opt-in role | `answer`/`both` for questions, `company`/`both` for company. **Only people who chose it** | PRD 8.3 |
| Not stopped, not paused | Their own switch | R-33 |
| Distance | Locals: within 20 km **of the area asked about**. Company: same city **always**, and within 20 km | R-09, PRD 8.5 |
| Blocks | Either direction. A block is silent and mutual in effect | R-27 |
| Women-only | Reads `private_attributes.gender` through a predicate that returns a boolean | PRD 4.3 |
| 18 or over | Guaranteed by `status = 'active'`, since an under-18 account is removed | PRD 8.2 |
| Hours and weekly limit | `helperNotifiable()` in application code, because the week window and the IST hours table are easier to test there | R-33 |

### 2.1 The two distance rules are different, and the difference matters

| Request | Centre of the circle | May widen |
| --- | --- | --- |
| Ask locals, find a place | **The area asked about**, not the asker's location | **No.** They need to know that area |
| Find company | The asker's area, **and the same city, always** | **No.** Never outside the city |
| Places (not people) | The chosen location | Yes, when the person says further is fine |

A single `radius` parameter applied to the asker's position would pass a naive test and break both
people rules. `localAskable(helperArea, questionArea)` takes the question's area precisely so this cannot
be got wrong by accident.

### 2.2 The women-only predicate

The only consumer of `private_attributes` anywhere in the product.

```ts
// matching/predicates.ts — returns a boolean, NEVER the value.
export async function isWoman(userId: string): Promise<boolean>;
```

It is a predicate rather than a field read so that no call site can obtain a gender and then log it,
return it or branch on it three ways. `privacy.spec.ts` asserts this function is the only reader of that
table outside the schema file.

"Women only" is a per-request choice expressed in the person's own words (R-16: "who they want to hear
from, in their own words"). The parser maps common phrasings onto `audience = 'women_only'`; anything it
cannot map becomes `audience = 'custom'` with the text passed to the topic-fit step as a soft signal, not
a hard filter. **A custom audience never silently becomes a hard filter**, because a mistaken hard filter
produces an empty map and the person cannot tell why.

---

## 3. Steps 2 to 5: ranking

A weighted score over the survivors. The weights are tunable constants in one file, and the file is the
subject of `matching-lld.md`.

```ts
score =
    0.35 * localityScore      // 1.0 same area, 0.6 adjacent, then linear decay to 0 at the radius
  + 0.25 * topicScore         // 1.0 explicit topic match, 0.5 inferred from their areas, 0 otherwise
  + 0.20 * tasteScore         // cosine similarity of profile embeddings, rescaled from [-1,1] to [0,1]
  + 0.10 * languageScore      // 1.0 if a requested language is spoken at conversational or better
  + 0.10 * loadScore          // 1.0 for a helper notified least this week, linear to 0 at their limit
```

| Component | Notes |
| --- | --- |
| **Locality** | PRD 4.3: "For a question about a locality, people in that locality are preferred." The strongest single weight, deliberately |
| **Topic** | An explicit `topics` match beats an inferred one. An empty `topics` list means no preference, so it scores 0.5, not 0 |
| **Taste** | `1 - (embedding <=> :asker_embedding)` with the HNSW index. A helper with no embedding scores 0.5 rather than 0, so a new helper is not invisible |
| **Language** | Only when the request mentions one |
| **Load** | PRD 5.4's mitigation for "overloads the most active helpers". Spreads the work |

Ties break on `notified_at` ascending, so the least recently notified helper wins, which spreads load
further.

### 3.1 How many are notified

**Everyone who fits** (R-16: "Ally notifies every fitting local within 20 km, respecting their hours,
limits and channels"; PRD Journey 3: "however many there are").

There is no top-N cut. The ranking determines **map pin order and the order of the profile sheets**, not
who gets a message. That is a deliberate reading of the PRD, and it is the right one for the riskiest
assumption: at launch, in a thin area, cutting the fan-out would manufacture the very failure the MEP
exists to measure.

The per-helper weekly limit is what prevents overload, and it is the helper's own number.

---

## 4. Step 6: fan-out

### 4.1 Transactional shape

```ts
await db.transaction(async tx => {
  await tx.insert(requestNotifications).values(ranked.map(toRow));     // one per helper
  await tx.update(requests).set({ status: 'notifying' });
  await tx.insert(outboundMessages).values(channelRows);               // one per helper per channel
});
// Queued only after commit, so a rollback cannot send a message that no row explains.
await queue.addBulk(channelRows.map(toJob));
```

`request_notifications.match_reason` stores the rules that passed and the component scores. That is what
makes a thin result explainable later: "12 fitted, 40 were filtered, 31 of those on distance."

### 4.2 Per-helper channels

Each helper is messaged on the channels **they** chose (`helper_settings.channels`): the app, WhatsApp,
email, or a mix. Not the asker's channels, and not a product default.

The WhatsApp template is `WHATSAPP_TEMPLATE_HELPER_REQUEST`, carrying the question, the area name and
that they appear on the newcomer's map for it. Message text per PRD Journey 14:

> A newcomer near Koramangala asked, "Is 4th Street safe at night?" You're shown on their map for this
> question. Reply and earn Lanterns by helping.

### 4.3 The 1-minute target

PRD 9.2: locals notified within 1 minute of the person's go-ahead. The transaction is synchronous and
fast; delivery is queued with high priority. The measured metric is `notified_at` minus the go-ahead
timestamp, at p95.

---

## 5. What the asker sees — S10

| Element | Rule |
| --- | --- |
| The request, pinned on top | So the map is never context-free |
| The count | "12 people near Koramangala were notified." **The count must equal the number of `request_notifications` rows.** Not an estimate |
| Pins | At `areas.centroid` and nowhere else. **Never an address, never a live location** (PRD 8.3) |
| Pin state | Marked once that person has replied |
| Profile sheet on tap | Name, photo, verified or unverified, broker or business label, Lanterns and badges, time in the city, languages with level, areas known, interests, topics. For company, what the two share |
| Brokers | Labelled, and shown only if the person opted in |
| For housing | A list of credible housing websites beside the map |
| Actions | Message → S12; Show me different people; Report, Block, I'm in danger |

### 5.1 The pin payload

```ts
// Exactly this. Nothing more.
interface MapPin {
  helperId: string;
  areaCentroid: { lat: number; lng: number };   // the AREA's centroid, shared by everyone in it
  areaName: string;
  replied: boolean;
}
```

No coordinate belonging to a person is ever serialised. Several helpers in one neighbourhood share an
identical centroid, which is the intended behaviour, not a collision to resolve: it is what makes the pin
neighbourhood-level.

### 5.2 "Show me different people"

`POST /requests/:id/show-different` re-runs the pipeline **excluding everyone already notified**, and
notifies the next set. Available at any time, with no wait (PRD Journey 3 step 8).

Dedupe is by `request_notifications` rows for this request, so a helper is never notified twice about the
same question.

### 5.3 The four states of S10

| State | Trigger | Shows |
| --- | --- | --- |
| Notifying | Immediately after the go-ahead | The count rising |
| Waiting | Notified, nobody has replied | Pins, unmarked |
| Some replied | A helper messaged first, or was messaged | Those pins marked |
| **No reply within the window** | `RULE_NO_REPLY_NUDGE_MINUTES` | "Would you like to talk to someone else?" |
| **No one fits** | The pipeline returned empty | "No one near Indiranagar has joined yet", plus Ally's own answer, housing sites where relevant, and **"Tell me when someone joins"** |

`RULE_NO_REPLY_NUDGE_MINUTES` is **unset** (PRD Journey 3: "within a set time (to be decided)"; HLD
section 15 item 5). While unset, the nudge does not fire at all. It does not default to an hour.

### 5.4 "Tell me when someone joins" is not implemented

PRD 7.5 lists it as new, needing a notification when a fitting local joins near that area. HLD section 15
item 7 carries it: **no trigger, no dedupe rule and no expiry are defined.**

Until they are, the empty state shows the other three affordances — Ally's own answer, housing sites, Ask
again later — and **the button is not rendered**. A button that silently does nothing is worse than its
absence, because the person stops waiting for help that was never coming.

---

## 6. Consent: nothing is notified without the go-ahead

PRD 8.7 puts "notify locals or companions about a request" in the **needs the person's go-ahead** row,
and marks it as never becoming autonomous.

```
request created            → status 'routing'
router / "Ask locals"      → status 'awaiting_consent'   ← NOTHING IS NOTIFIED YET
person confirms on S8      → status 'notifying'          ← the fan-out runs here
```

`POST /requests/:id/ask-locals` is the only path that notifies, and it requires the request to be in
`awaiting_consent`. There is no automatic escalation from a failed answer to a notification: Ally offers,
the person decides.

---

## 7. Find company: the stricter rules

Same pipeline, three differences, each a hard rule:

| Difference | Rule |
| --- | --- |
| Opt-in | `role in ('company','both')`. **Only people who chose "be company"** are ever shown |
| Distance | Same city **always**, and within 20 km. No request may widen it |
| Meet in public | Ally may suggest a **public** place that suits both. A private address is never suggested |

Either side may start the chat, because a notified person has already agreed to be contacted
(PRD Journey 9).

**The follow-up lives in the weekly check-in, never as a separate message** (R-26): was the conversation
cordial, did you go out together, would you like to hear from them again, would you like to meet
regularly. **Only if both say yes** does Ally ask each how often, and only on agreement does it write a
slot to both rhythms. If they differ, it proposes a middle ground; if they still differ, nothing is
created and they coordinate themselves.

**Connections made for information never get a "meet again" question** (PRD Journey 9). An ask-locals or
housing thread is asked only whether the person helped.

---

## 8. Instrumentation: the riskiest assumption

This is the module the MEP exists to measure, so the metrics are part of the spec rather than an
afterthought.

| Metric | Computed from |
| --- | --- |
| **Share of questions answered usefully** | `thread_outcomes.helped = true` over `requests` where `status` reached `notifying` |
| **Time to first useful answer** | First `thread_outcomes.answered_at` with `helped` minus `requests.created_at` |
| Time to first reply | `min(request_notifications.replied_at)` minus `notified_at` |
| Fan-out size | Count of `request_notifications` per request |
| Filter funnel | `match_reason` aggregated by rejection reason, per area |
| No-match rate | `requests.status = 'no_match'` over all ask-locals requests, **per area** |
| Helper load | `request_notifications` per helper per week against their own limit |
| Decline rate | `declined_at` over `notified_at`, per helper |

Per-area breakdown is the point. A city-wide average hides exactly the thing that kills the product: one
dense area working while the rest are empty.

---

## 9. Tests

| Test | Asserts |
| --- | --- |
| `distance.rule.spec.ts` | 100% branch. **The city check runs before the distance check** in `personMatchable` |
| `helper-limits.rule.spec.ts` | 100% branch, including null-is-not-zero and the midnight-spanning hours window |
| `matching.spec.ts` | One allow and one deny per hard filter; the first failure is the recorded reason |
| `opt-in.spec.ts` | An `answer`-only helper never appears for a company request, and vice versa |
| `women-only.spec.ts` | The filter works; `isWoman` is the only reader of `private_attributes`; no response carries a gender |
| `blocks.spec.ts` | A block filters in both directions and is never disclosed to the blocked person |
| `pin-payload.spec.ts` | Exactly the four fields; several helpers in one area share a centroid |
| `count-matches-rows.spec.ts` | The displayed count equals the `request_notifications` count, always |
| `show-different.spec.ts` | Nobody already notified is notified again |
| `no-match.spec.ts` | The empty state offers Ally's answer and housing sites, and **does not render "Tell me when someone joins"** |
| `consent-before-fanout.spec.ts` | No notification row exists before the request reaches `notifying` |
| `company-same-city.spec.ts` | A candidate 15 km away in another city is absent, not ranked last |
| `nudge-unset.spec.ts` | With `RULE_NO_REPLY_NUDGE_MINUTES` unset, no nudge is ever sent |
| `fanout-rollback.spec.ts` | A failed transaction sends no message |
