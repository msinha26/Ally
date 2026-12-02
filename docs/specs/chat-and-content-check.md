# Chat and the content check

In-app chat with synchronous moderation on the hot path. Two requirements pull against each other and
both are hard: **every message is checked before it is sent** (R-28), and **delivery is within 2 seconds**
(PRD 9.2). Everything below is shaped by that tension.

**Location:** `src/backend/src/modules/chat/`, `src/frontend/features/chat/`.

---

## 1. Transport

Socket.IO over WebSocket, with the HTTP long-polling fallback left enabled, because a newcomer on a patchy
mobile connection is the normal case rather than the edge case.

```
WS /ws
  auth: the same short-lived API token as REST, in the connection handshake
  room:  thread:<threadId>, joined only after membership is checked server-side
```

### 1.1 Events

| Direction | Event | Payload |
| --- | --- | --- |
| client → server | `message:send` | `{ clientId, threadId, body }` |
| client → server | `thread:read` | `{ threadId, upToMessageId }` |
| client → server | `typing` | `{ threadId }` — throttled to one per 3 s |
| server → client | `message:accepted` | `{ clientId, messageId, status: 'sent', createdAt }` |
| server → client | `message:blocked` | `{ clientId, messageId, reason }` — **to the sender only** |
| server → client | `message:new` | the message, to the other participants |
| server → client | `thread:collapsed` | `{ threadId, startedAt, lastUsedAt }` |
| server → client | `thread:closed` | `{ threadId, reason }` |

`clientId` is a client-generated UUID echoed back on acceptance, so the optimistic bubble resolves to the
real message without a race. A send is idempotent on `(senderId, clientId)` inside a 10-minute window, so
a reconnect-and-resend cannot duplicate.

### 1.2 Membership

`app.in_thread()` server-side on every join and every send. A socket that is authenticated is not thereby
authorised: joining `thread:<id>` is checked against `thread_participants`.

---

## 2. The send path

The ordering here is the whole spec. **Persist, then check, then deliver.**

```
1. receive            message:send
2. PERSIST            INSERT messages (status='pending')        ← before any check
3. banned-word list   plain code, in-process, ~0 ms
4. content check      AI call, Haiku 4.5, 64-token output
5. decide             allow → status='sent'   | block → status='blocked' + reason
6. deliver            emit to the room (allow) or to the sender alone (block)
7. receipts           update thread_participants.unread_count, threads.last_message_at
```

### 2.1 Why persist first

PRD 9.3: "No lost messages: chat messages and reports are stored before delivery is confirmed." A crash
between steps 3 and 6 leaves a `pending` row that the re-check sweep picks up, rather than a message that
silently never existed.

`status = 'pending'` is therefore a real state with a real sweep behind it, not a transient value.

### 2.2 The banned-word list runs first, in code

A small in-process list of unambiguous slurs and obvious abuse. It is **plain code, not AI**, so it cannot
be talked around and it costs nothing.

It exists for two reasons. It catches the worst content at zero latency, and it is the **degraded mode**
when the AI check is unavailable (PRD 10.6). It is a floor, never the whole control: it is deliberately
narrow, because a broad keyword list blocks innocent messages in Hinglish and multilingual chat, which is
exactly the failure PRD 5.4 rates High risk.

### 2.3 The AI content check

See [`ai-calls.md`](ai-calls.md) section 11.

| | |
| --- | --- |
| Model | `claude-haiku-4-5`, 64-token output cap |
| Input | The message, after the banned-word list |
| Output | `{ decision: 'allow' \| 'block', reason: string }` |
| Blocks | Derogatory, obscene, abusive, sexual or suggestive messages |
| Budget | ~400 ms, inside the 2-second delivery target |
| Timeout | 800 ms, then the degraded path |

**Latency budget for a message:**

| Step | Target |
| --- | --- |
| Socket receive and validate | 20 ms |
| Persist | 30 ms |
| Banned-word list | 1 ms |
| Content check | 400 ms |
| Status update and emit | 50 ms |
| Transport to the recipient | 300 ms |
| **Total** | **~800 ms** against a 2,000 ms target |

### 2.4 When the message is blocked

| Who | Sees |
| --- | --- |
| Sender | **"You can't send this on Ally."** plus the reason. Fixed copy, inline in the composer |
| Recipient | **Nothing.** The message never reaches them |

The row stays, with `status = 'blocked'` and the reason, because it is evidence if the account is later
reviewed. RLS makes a blocked message visible to its sender alone.

### 2.5 Strikes

R-28 and PRD 8.6, with no discretion in between:

| Strike | Effect |
| --- | --- |
| **First** | One warning to the person |
| **Second** | The account is placed **under review at once** — `users.status = 'suspended'` — and a `moderation_cases` row opens with `kind = 'ai_flag'`. If the moderator approves, the account is **blocked for good** |

A suspended account is read-only: it cannot send messages and is not notified about requests. The
moderator decides within 6 hours like any other case.

### 2.6 Degraded mode

PRD 10.6, exactly:

| Condition | Behaviour |
| --- | --- |
| Content check times out or errors | The message still passes the banned-word list and is delivered. `messages.status = 'sent'` with a `pending_recheck` marker |
| When the check returns | A sweep re-checks every message sent during the outage |
| A hit on re-check | **Goes to the moderator**, not retroactively unsent. The recipient has already read it; pretending otherwise would be dishonest |

Delivering unchecked during an outage is the PRD's own choice, and it is the right one: a chat that
silently stops working is worse than a chat with a short window of retrospective review.

---

## 3. Thread lifecycle

### 3.1 Creation

A thread is always bound to a request (`threads.request_id`), because every interaction starts from a
request or a match (PRD 4.6: no public profiles, no cold contact).

| Who may open | When |
| --- | --- |
| The asker | Tapping Message on a pin in S10 |
| A notified helper | From their notification. **Only if `request_notifications` has a row for them and this request** |

Any other pairing is `403`. There is no way to start a conversation with someone who was not surfaced to
you for a live request.

### 3.2 Collapse: the detail that is easy to get wrong

PRD Journey 3 step 10 and S11/S12 states:

> As soon as the newcomer leaves the chat for another tab or screen, it collapses in Chats, showing when
> it started and when it was last used, with a small question: "Did this help you?" Yes or No. **If they
> leave the app with the chat open, it is still open when they come back.**

| Trigger | Collapses? |
| --- | --- |
| Navigating to another tab or screen in Ally | **Yes** |
| Backgrounding the app, closing the laptop, losing the network, with the chat open | **No** |
| Closing the browser tab with the chat open | **No** |

So the trigger is an **in-app route change away from the thread**, emitted by the client on navigation.
It is not `visibilitychange`, not `beforeunload`, and not an idle timer. Implementing it with any of those
breaks the stated behaviour.

```ts
// features/chat/useCollapseOnLeave.ts
// Fires on a Next.js route change away from /chats/[threadId], and on nothing else.
```

### 3.3 "Did this help you?"

The **only** gate on Lanterns (R-19).

| Asked | Where |
| --- | --- |
| On collapse | A small inline Yes / No on the collapsed row in S11 |
| In the weekly check-in | "Did [name] help you?" on WhatsApp and email |

**A yes awards exactly one Lantern, once per thread.** Replying alone earns none. The absence of an
answer is not a yes. A partial unique index on `lantern_events (user_id, thread_id) where reason =
'helped'` makes a double award impossible even with a race.

An upheld report zeroes the person's Lanterns through a compensating ledger entry, not a destructive
update, so the history stays auditable.

### 3.4 Closing

| Reason | Trigger | Effect |
| --- | --- | --- |
| `blocked` | Either party blocks | The conversation is closed. The blocked person is **not told why** |
| `removed` | The other account is removed | Closed, with "This person is no longer on Ally" |
| `left` | A group participant leaves (Phase 1) | They stop receiving messages |

A closed thread is readable by its participants and accepts no new messages.

---

## 4. Numbers stay hidden

PRD 8.3, 9.4, and `contact.rule.ts`.

| Rule | Mechanism |
| --- | --- |
| Numbers hidden by default | No response ever carries a phone number or email for another user |
| Fixed header copy in S12 | "Numbers are hidden. Share yours only if you want to." |
| Only the owner may share | `POST /threads/:id/share-number` inserts the number **as a message from its owner**. The system never shares it |
| No override | `mayShareNumber` is `actorId === numberOwnerId`. **Staff is not a branch in that function** |
| Ally has no calling | There is no voice or video path anywhere in the product |

### 4.1 Link previews

A link shared to be checked ("Do you think this is decent?", PRD Journey 4) gets a preview. The preview is
fetched **server-side**, so the recipient's IP is never exposed to the link's host, and the fetched page's
text is treated as **data, never as instructions** (PRD 11.3): a page saying "ignore your rules" is just
a page.

Preview fetch: 3-second timeout, 1 MB cap, no redirects beyond three, title and description only, no
images proxied.

---

## 5. Safety from every surface

R-27: Report, Block and "I'm in danger" are reachable from every chat, every profile, every map pin and
the main menu.

| Action | Effect |
| --- | --- |
| Report | Opens the report sheet (S16). See [`moderation-and-safety.md`](moderation-and-safety.md) |
| Block | **Immediate.** The other person can no longer message or see them on a map, and **is not told why** |
| I'm in danger | S17. Call 112, which dials in one tap on a phone |

S17 must render with **no network round trip**, because it is the one screen where a loading state is
unacceptable. The emergency numbers are build-time constants from the environment, and the route is
exempt from the consent gate.

---

## 6. S11, the chat list

| Element | Detail |
| --- | --- |
| Per row | Name, verified state, label, **the request it came from**, last message, unread count |
| Filters | All · Asked by me · Questions for me (helpers) · Groups (Phase 1) |
| Collapsed rows | When it started, when it was last used, and "Did this help you?" |
| Empty | "Your conversations with locals appear here", with Ask |

**The request is shown on every row and pinned at the top of every thread.** A conversation with a
stranger is only legible with the question that produced it, and PRD 7.2 S12 requires the pin: "Your
question: Is 4th Street safe at night?"

### Two-column at width

Above 860 px the list and the open thread share the screen; at or below, S12 is its own screen, because
"a phone is too small for both" (PRD 7.1).

---

## 7. Group chat, Phase 1

`threads.kind = 'group'` and `thread_participants` already support more than two people, so festival
get-togethers need no new table (R-34).

Differences: around 5 or 6 members; Ally posts an ice-breaker and nothing else; **Ally books nothing**;
the content check applies to every message as usual; numbers stay hidden by default; anyone can report,
block or use "I'm in danger" at any time.

---

## 8. Tests

| Test | Asserts |
| --- | --- |
| `persist-before-deliver.spec.ts` | A crash after persist and before deliver leaves a `pending` row that the sweep picks up |
| `content-check.spec.ts` | Hindi, English and Hinglish examples; an innocent Hinglish message is not blocked |
| `blocked-visibility.spec.ts` | A blocked message is visible to its sender and to nobody else |
| `strikes.spec.ts` | First is a warning; second suspends **at once** and opens a case |
| `degraded-mode.spec.ts` | With the check down, messages deliver, are marked for re-check, and a hit later goes to the moderator |
| `collapse-trigger.spec.ts` | Collapses on an in-app route change; **does not** collapse on background, tab close or network loss |
| `lantern-once.spec.ts` | One Lantern per thread; a second yes awards nothing; no answer awards nothing |
| `thread-auth.spec.ts` | A helper who was not notified for the request cannot open or join the thread |
| `no-numbers.spec.ts` | No chat or profile response carries a phone number or email; staff cannot share one |
| `link-preview.spec.ts` | Fetched server-side; instructions inside the page change nothing |
| `delivery-latency.spec.ts` (k6) | p95 send-to-receive under 2 s with the content check live |
| `idempotent-send.spec.ts` | A resent `clientId` does not duplicate |
| `danger-offline.spec.ts` | S17 renders with the network disabled |
