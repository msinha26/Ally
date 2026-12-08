/* ===========================================================================
   The app server, as an in-process store.

   In the architecture of record this is a NestJS service talking to Postgres
   (ADR-0001). Here it is a module-level singleton behind route handlers, so the
   app runs with one command and no database. The contracts are the ones in
   docs/specs/openapi.yaml, so extracting this into the real app server is
   mechanical rather than a rewrite.

   WHAT IS REAL in this build:
     the fixed rules, the grounding ledger, the code-side substitution of every
     fact, the application-computed confidence, the verified-only safety flag,
     the matching filters, persist-before-deliver chat, the banned-word check,
     the distress interrupt, Lanterns on a yes only, and the moderation queue.

   WHAT IS STUBBED:
     the ten model calls. The router is keyword-based and the "writer" composes
     a reason from a place's recorded qualities. No model is called, nothing
     leaves the machine. Every seam a real call would sit behind is marked
     STUB and keeps the same input and output shape as docs/specs/ai-calls.md.
   =========================================================================== */

import * as seed from "./seed.ts";
import { loadDevState, startDevStateSnapshots } from "./devState.ts";
import * as areas from "./areas.ts";
import * as stateCities from "./stateCities.ts";
import * as cities from "./cities.ts";
import * as rules from "./rules.ts";
import * as taste from "./taste.ts";
import { preferredTravelMode, usefulFor } from "./format.ts";
import * as persist from "./persist.ts";
import { assessReply } from "./replyAssess.ts";
import {
  EVENTS_SOURCE_NAME, PLACES_ATTRIBUTION_URL, PLACES_SOURCE_NAME,
  eventsClient, geocodingClient, placesClient, routesClient,
} from "./integrations/index.ts";
import type {
  Account, AllyRequest, BusyBlock, CalendarGrant, PrivateAttributes, Area, CheckinSettings, ConfirmToken, Confidence, ConnectionKey, Connections,
  ContentItem, HelperRole, HelperSettings, Learning, Message, ModerationCase, OutboxMessage, Pick, Place,
  PlaceFlag, PlanStep, Profile, Report, RequestKind, RequestNotification, RhythmMark, RhythmSlot, Session,
  Source, SourceFetch, SupportResourcesResult, SurveyResponse, Thread, User,
} from "./types";

/* ------------------------------------------------------------------ state -- */

interface State {
  /* ---- ways in. A role is never stored: it is derived from the email. ---- */
  accounts: Account[];
  sessions: Session[];
  confirmTokens: ConfirmToken[];
  /** The stubbed mail transport, rendered at /dev/mail. */
  outbox: OutboxMessage[];
  /** The Google Calendar grant, per person. Empty in the stub build: the
      live grant is written only by the calendar callback route, and the
      token in it is already encrypted (rhythm-and-calendar.md 3.3). */
  calendarGrants: CalendarGrant[];
  /** Start/end only — see saveBusyBlocks. */
  busyBlocks: BusyBlock[];
  /** Who the store is acting for. See actingUserId(). */
  actingUserId: string;
  /** Per request: the landmark the person said they are asking from, if any.
      Never a coordinate — a landmark id or nothing (item 33). */
  askingFrom: Record<string, string | null>;
  /** Per request: the place ids the client returned. A pick that is not in
      here was never fetched, and may not be shown (item 46, PRD 13.2). */
  candidateIds: Record<string, string[]>;

  users: User[];
  profiles: Profile[];
  /** Cloned from the seed so a new person can have their own row. Still read
      by exactly one predicate and the owner's own view (R-05). */
  privateAttributes: PrivateAttributes[];
  learnings: Learning[];
  helperSettings: HelperSettings[];
  placeFlags: PlaceFlag[];
  requests: AllyRequest[];
  sourceFetches: SourceFetch[];
  notifications: RequestNotification[];
  threads: Thread[];
  messages: Message[];
  planSteps: PlanStep[];
  rhythmSlots: RhythmSlot[];
  rhythmMarks: RhythmMark[];
  surveys: SurveyResponse[];
  checkins: CheckinSettings[];
  connections: Connections[];
  reports: Report[];
  cases: ModerationCase[];
  savedPickIds: string[];
  likedPickIds: string[];
  /** What the person saw when they liked it, captured at that moment. The
      pick itself does not survive the refresh a like triggers, and a like
      refers to what was on screen, not to a row looked up later. */
  likedSnapshots: Array<{ pickId: string; placeId: string | null; name: string; categories: string[] }>;
  /** Type and size only. The bytes of an ID are never kept — see
      submitVerification(). */
  idUploads: Array<{ type: string; size: number; at: string }>;
  blocks: Array<{ blockerId: string; blockedId: string }>;
  lanternEvents: Array<{ userId: string; delta: number; reason: string; threadId: string | null }>;
  /** Append-only, per user: every profile version, who changed it and when
      (the PM's continuity rule). The live profile row is the newest
      version; this is the proof of what changed. */
  profileHistory: Array<{
    userId: string; version: number; source: "onboarding" | "ai_draft" | "user_edit";
    changedBy: string | null; changedByLabel: "you" | "ally"; at: string;
    fields: Record<string, unknown>;
  }>;
  feedback: Array<{ pickId: string; placeId: string | null; action: string; reason: string | null; at: string }>;
  strikes: Array<{ userId: string; messageId: string; kind: "warning" | "under_review" }>;
  consent: { version: string; grantedAt: string } | null;
  onboardingAnswers: Record<string, { value: string | null; skipped: boolean; modality: "typed" | "spoken" }>;
  seq: number;
}

const DAY_MS = 86_400_000;

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."), de-seeding stage 3: the live database boots EMPTY of demo
   activity. What a fresh process holds is the helper PERSONAS and nothing
   else - no demo login accounts, no seeded requests, notifications,
   threads, messages, plan steps, rhythm, surveys, check-ins, connections,
   reports, moderation cases, learnings, place flags or consent grant.
   Every one of those is created by real flows (sign-up bootstraps the
   profile, the plan, check-ins; asking creates requests; matching
   notifies; talking creates threads). The personas stay (PM: keep the
   helper profiles) - they are the locals a real person can be matched
   with, never a demo identity the person is dropped into. The seed module
   remains, in full, as a test fixture: tests that need demo state BUILD
   it through the same real flows. */
function build(): State {
  return {
    accounts: [],
    sessions: [],
    confirmTokens: [],
    outbox: [],
    calendarGrants: [],
    busyBlocks: [],
    actingUserId: "",
    askingFrom: {},
    candidateIds: {},
    users: structuredClone(seed.users),
    profiles: structuredClone(seed.profiles),
    privateAttributes: structuredClone(seed.privateAttributes),
    learnings: [],
    helperSettings: structuredClone(seed.helperSettings),
    placeFlags: [],
    requests: [],
    sourceFetches: [],
    notifications: [],
    threads: [],
    messages: [],
    planSteps: [],
    rhythmSlots: [],
    rhythmMarks: [],
    surveys: [],
    checkins: [],
    connections: [],
    reports: [],
    cases: [],
    savedPickIds: [],
    likedPickIds: [],
    likedSnapshots: [],
    idUploads: [],
    blocks: [],
    lanternEvents: [],
    profileHistory: [],
    feedback: [],
    strikes: [],
    consent: null,
    onboardingAnswers: {},
    seq: 1,
  };
}

/* Survives dev-server hot reloads so interaction is not lost on every edit,
   and - in development only - a dev-server RESTART too.

   PM 2026-12-08: "If user has already signed up with onboarding done, the
   user mist be allowed to login the same email." Nothing was wrong with
   the login flow; the account was gone. globalThis does not survive a new
   process, lib/persist.ts never reads back, so every sign-up died with
   the server. See lib/devState.ts for the snapshot and its guards. */
const g = globalThis as unknown as { __allyState?: State };
if (!g.__allyState) g.__allyState = loadDevState<State>() ?? build();
startDevStateSnapshots(() => g.__allyState);
export const db = (): State => g.__allyState!;

/** A clean store. Used by every test, and by nothing in the app. */
export function resetStore(): void {
  g.__allyState = build();
}

const id = (p: string) => `${p}-${db().seq++}`;
const nowIso = () => new Date().toISOString();

/* ------------------------------------------------------------------ people -- */

/**
 * Who the store is acting for, set once per request by requireUser() in the
 * protected layouts (lib/session.ts).
 *
 * SINGLE PROCESS ONLY. Two concurrent requests from different people would
 * race on this one field. It is the same compromise as the module-level store
 * above, for the same reason, and it goes away with the real app server, which
 * resolves the session per request (HLD section 4).
 */
export function actingUserId(): string {
  return db().actingUserId;
}

export function setActingUser(userId: string): void {
  db().actingUserId = userId;
  /* Any city (PM scope 2026-12-03): the areas registry, the map and the
     curation serve the city the ACTING PERSON is setting up in — one
     process, one registry per city, switched here, never a constant. */
  areas.setActiveCity(db().users.find((x) => x.id === userId)?.cityId ?? cities.CITIES[0].id);
}

/** Newest first, for /dev/mail. */
export function outbox(): OutboxMessage[] {
  return [...db().outbox].reverse();
}

export function currentUser(): User {
  /* No seeded fallback identity (PM rule 2026-12-03: real customer data
     only). requireUser() sets the acting person before any page reads the
     store; reaching here without one is a wiring bug, and a clear crash
     is worth more than silently acting as a demo persona. */
  const u = db().users.find((x) => x.id === actingUserId());
  if (!u) throw new Error(`currentUser(): no acting user ("${actingUserId()}") - requireUser() must run first`);
  return u;
}

export function userById(uid: string): User | undefined {
  return db().users.find((u) => u.id === uid);
}

export function profile(): Profile {
  return db().profiles.find((p) => p.userId === actingUserId())!;
}

/**
 * Everything a person needs before any screen can render: a profile, a way to
 * be reached, check-in settings, their own copy of the plan, and a private
 * attributes row.
 *
 * Without this a newly created account had a User and nothing else, and every
 * tab server-errored on the first `!` it hit. Called once, at sign-up.
 */
export function provisionUser(userId: string, email: string): void {
  const d = db();
  if (!d.profiles.some((p) => p.userId === userId)) {
    d.profiles.push({
      userId,
      summaryPrivate:
        "You have just arrived. Ally doesn't know much about you yet — the questions that come next are how it learns.",
      personality: { initiative: "medium", socialEnergy: "ambivert", pace: "steady" },
      budgetDefaultMinor: null,
      currency: "INR",
      movedReason: null,
      stayLength: null,
      movedWith: null,
      fromAbroad: false,
      hasPlace: false,
      openToPeople: true,
      food: { vegetarian: null, drinks: "" },
      absoluteNos: [],
      confirmedAt: null,
    });
  }

  if (!d.privateAttributes.some((p) => p.userId === userId)) {
    /* Undisclosed until the person says otherwise. Never shown to anyone. */
    d.privateAttributes.push({ userId, gender: "undisclosed", ageBand: "25_34" });
  }

  if (!d.connections.some((c) => c.userId === userId)) {
    /* The address they signed up with is, by definition, a channel they agreed
       to be reached on: it is how the confirmation link got to them. WhatsApp
       and the calendar are separate grants and stay off (PRD 8.7). */
    d.connections.push({
      userId,
      whatsapp: { connected: false, numberHint: null, connectedAt: null },
      email: { connected: true, address: email, connectedAt: nowIso() },
      googleCalendar: { connected: false, connectedAt: null },
    });
  }

  if (!d.checkins.some((c) => c.userId === userId)) {
    d.checkins.push({
      userId, dailyEnabled: true, weeklyEnabled: true,
      preferredTime: null, learnedTime: null, channels: ["email"], pausedUntil: null,
    });
  }

  if (!d.planSteps.some((s) => s.userId === userId)) {
    /* Their own copy of the checked-content plan, all of it still to do.
       The template is the checked content itself: the seeded newcomer whose
       plan marked the way is gone, but a real newcomer still gets a plan. */
    seed.contentItems.forEach((ci, i) => {
      d.planSteps.push({
        id: `ps-${userId}-${i + 1}`, userId, contentItemId: ci.id,
        group: ci.group, position: i, status: "todo", reorderNote: null,
      });
    });
  }
}

export function lanternsOf(uid: string): number {
  const base = seed.users.find((u) => u.id === uid)?.lanterns ?? 0;
  const delta = db().lanternEvents.filter((e) => e.userId === uid).reduce((a, e) => a + e.delta, 0);
  return Math.max(0, base + delta);
}

/**
 * The public view of a person. No gender, no age band, no phone, no email, no
 * coordinate. The shape of this function is the privacy control: there is no
 * field here to leak (PRD 8.3, R-05).
 */
export function publicPerson(uid: string) {
  const u = userById(uid);
  if (!u) return null;
  const hs = db().helperSettings.find((h) => h.userId === uid);
  return {
    id: u.id,
    displayName: u.displayName,
    initials: u.initials,
    verified: u.verificationState === "verified",
    labels: rules.labelsFor(u),
    lanterns: lanternsOf(uid),
    badge: rules.badgeFor(lanternsOf(uid)),
    yearsInCity: u.yearsInCity,
    areaName: areas.areaById(u.homeAreaId ?? "")?.name ?? "",
    languages: u.languages,
    interests: u.interests,
    topics: hs?.topics ?? [],
    summary: rules.publicSummaryShowable(u.publicSummary) ? u.publicSummary.summary : null,
  };
}

export type PublicPerson = NonNullable<ReturnType<typeof publicPerson>>;

/* ------------------------------------------------------- grounding ledger -- */

/**
 * Fetches the sources for one request and records one row per source BEFORE
 * the writer runs. Nothing may be cited that is not here (PRD 13.2).
 */
function collectSources(
  requestId: string,
  kinds: Array<{ kind: SourceFetch["kind"]; name: string; url: string | null }>,
): SourceFetch[] {
  const out = kinds.map((k, i) => ({
    id: id("sf"),
    requestId,
    sourceRef: `S${i + 1}`,
    kind: k.kind,
    name: k.name,
    url: k.url,
    asOfDate: seed.TODAY(),
  }));
  db().sourceFetches.push(...out);
  return out;
}

export function sourcesFor(requestId: string): SourceFetch[] {
  return db().sourceFetches.filter((s) => s.requestId === requestId);
}

/**
 * Code-side grounding enforcement. A factual slot must not contain a number or
 * a link: the model writes "quiet, with seats to read", never "1.2 km away,
 * open till 11" (docs/specs/grounding-and-confidence.md section 3.2).
 */
export function rejectModelFacts(reason: string): void {
  const patterns: Array<[RegExp, string]> = [
    [/https?:\/\//i, "link"],
    [/\b\d{6,}\b/, "long number"],
    [/[₹$€£]\s*\d/, "price"],
    [/\b\d+(\.\d+)?\s*(km|m|mins?|minutes?|hrs?|hours?)\b/i, "distance or duration"],
  ];
  for (const [re, what] of patterns) {
    if (re.test(reason)) throw new Error(`model_emitted_fact:${what}`);
  }
  // Bare single digits are allowed ("open all 7 days"); anything longer is not.
  const digits = reason.match(/\d+/g) ?? [];
  if (digits.some((d) => d.length > 1)) throw new Error("model_emitted_fact:number");
}

/* --------------------------------------------------------------- AI stubs -- */

/** STUB for the Request router (docs/specs/ai-calls.md section 5). */
export function routeRequest(question: string): {
  label: RequestKind;
  needsLocalJudgement: boolean;
  reason: string;
} {
  const q = question.toLowerCase();

  if (rules.distressCheck(q)) {
    return { label: "fact", needsLocalJudgement: false, reason: "distress" };
  }

  const judgement = /\b(safe|safety|at night|is it ok|is it good|worth it|trust|dodgy|avoid)\b/.test(q);
  if (/\b(flat|1 ?bhk|2 ?bhk|pg|rent|house|apartment|place to (live|stay)|broker)\b/.test(q)) {
    return { label: "housing", needsLocalJudgement: judgement, reason: "mentions housing" };
  }
  if (/\b(someone|anyone|company|with me|together|join me|friend|partner to)\b/.test(q)) {
    return { label: "company", needsLocalJudgement: false, reason: "asks for a person, not a place" };
  }
  if (judgement) {
    return { label: "ask_locals", needsLocalJudgement: true, reason: "needs local judgement" };
  }
  if (/\b(where|how|what|which|when|cost|fare|procedure|register|document)\b/.test(q) &&
      !/\b(cafe|café|coffee|gym|park|library|eat|dinner|lunch|breakfast|place to work)\b/.test(q)) {
    return { label: "fact", needsLocalJudgement: false, reason: "a practical question" };
  }
  return { label: "places", needsLocalJudgement: false, reason: "asks for somewhere to go" };
}

/** Maps a question onto the place categories worth fetching. */
function categoriesFor(question: string): string[] {
  const q = question.toLowerCase();
  const map: Array<[RegExp, string[]]> = [
    [/\b(cafe|café|coffee|work from|read)\b/, ["cafe"]],
    [/\b(gym|workout|fitness)\b/, ["gym"]],
    [/\b(park|walk|green|run)\b/, ["park"]],
    [/\b(librar|book)\b/, ["library", "bookshop"]],
    [/\b(grocer|supermarket|vegetable)\b/, ["grocery"]],
    [/\b(pharmac|medicine|chemist)\b/, ["pharmacy"]],
    [/\b(salon|haircut)\b/, ["salon"]],
    [/\b(transport|bus|metro|auto)\b/, ["transport"]],
    [/\b(dinner|lunch|eat|restaurant|food)\b/, ["restaurant", "late night"]],
  ];
  /* Empty when the question names no kind of place. The caller then asks the
     person's own profile which kinds to look at (taste.defaultCategories),
     rather than everybody getting the same three. */
  return map.filter(([re]) => re.test(q)).flatMap(([, c]) => c);
}

/** How well a place matches the request and the profile. Feeds confidence. */
function fitScore(place: Place, question: string, p: Profile, learned: string[]): number {
  const q = question.toLowerCase();
  let s = 0.4;

  const wantsQuiet = /\b(quiet|calm|read|work|peaceful)\b/.test(q) ||
    learned.some((l) => /quiet/i.test(l));
  if (wantsQuiet && place.qualities.some((x) => /quiet|calm/.test(x))) s += 0.3;

  if (/\b(outdoor|green|garden)\b/.test(q) && place.qualities.some((x) => /outdoor|green/.test(x))) s += 0.25;
  if (/\b(early|morning)\b/.test(q) && place.qualities.some((x) => /early|morning/.test(x))) s += 0.2;
  if (/\b(late)\b/.test(q) && place.qualities.some((x) => /late/.test(x))) s += 0.2;

  if (place.distanceM <= 1500) s += 0.15;
  else if (place.distanceM <= 3000) s += 0.08;

  if (p.budgetDefaultMinor !== null && place.priceMinor !== null) {
    if (place.priceMinor <= p.budgetDefaultMinor) s += 0.1;
  }
  if ((place.rating ?? 0) >= 4.3) s += 0.08;

  return Math.min(1, s);
}

/**
 * STUB for the Picks writer. The ONLY thing it produces is the reason, built
 * from the place's recorded qualities. Every number and link below is
 * substituted by code from the fetched payload, which is why the reason never
 * contains one.
 */
function writeReason(place: { name: string; qualities: string[] }, wantsQuiet: boolean): string {
  const picked = place.qualities.slice(0, 2);
  if (wantsQuiet && place.qualities.includes("quiet")) {
    const extra = place.qualities.find((x) => x !== "quiet");
    return extra ? `quiet, and ${extra}` : "quiet";
  }
  return picked.join(", ") || "close to you";
}

/**
 * STUB for the Answer checker. A real checker is a separate model from a
 * different family (ADR-0003). This one runs the checks that are code anyway:
 * every claim cites a fetched source, every place exists, nothing on the
 * absolute-no list survived, and no fact was emitted by the writer.
 */
function check(
  picks: Pick[],
  sources: SourceFetch[],
  absoluteNos: string[],
  fetchedIds?: string[],
): { verdict: "pass" | "fail"; failures: Array<{ path: string; code: string }> } {
  const refs = new Set(sources.map((s) => s.sourceRef));
  const failures: Array<{ path: string; code: string }> = [];

  picks.forEach((pk, i) => {
    const cited = (pk.source as Source & { sourceRef?: string }).sourceRef;
    if (cited && !refs.has(cited)) failures.push({ path: `picks[${i}]`, code: "no_source" });
    /* A place must have come back from the client for THIS request. Checking
       against a table would pass a place nobody fetched (item 46). */
    if (pk.placeId && fetchedIds && !fetchedIds.includes(pk.placeId)) {
      failures.push({ path: `picks[${i}]`, code: "invented_place" });
    }
    if (!pk.reason.trim()) failures.push({ path: `picks[${i}].reason`, code: "source_mismatch" });
    try { rejectModelFacts(pk.reason); } catch { failures.push({ path: `picks[${i}].reason`, code: "model_emitted_fact" }); }
    const hay = [...pk.categories, pk.name].map(rules.normaliseNo);
    if (absoluteNos.map(rules.normaliseNo).some((n) => n && hay.some((h) => h.includes(n)))) {
      failures.push({ path: `picks[${i}]`, code: "absolute_no_violation" });
    }
  });

  return { verdict: failures.length ? "fail" : "pass", failures };
}

/* -------------------------------------------------------- the ask pipeline -- */

export interface AskResult {
  request: AllyRequest;
  support?: SupportResourcesResult;
}

export async function createRequest(input: {
  questionText: string;
  kindOverride?: RequestKind;
  areaId?: string | null;
  budgetMinor?: number | null;
  audience?: AllyRequest["audience"];
  audienceText?: string | null;
  includeBrokers?: boolean;
  arriveAtMinutes?: number;
}): Promise<AskResult> {
  const me = currentUser();
  const p = profile();
  /* An ask carries its own area, or it means "the area I have Ally
     curating for right now" — the one the Home dropdown set — and only
     then the home area. A chosen area is never silently reverted. */
  const known = (id: string | null | undefined): string | null =>
    id && areas.areaById(id) ? id : null;
  const areaId = known(input.areaId) ?? known(me.searchAreaId) ?? known(me.homeAreaId);
  if (!areaId) {
    /* PM rule 2026-12-03 ("no test data"): there is no seeded default
       area any more. A question needs a place to be about - the ask form's
       own area, the Home dropdown's, or the person's home area. None of
       them set is a wiring bug to name, not a demo area to invent. */
    throw new Error("createRequest: no area chosen - set the ask form's area or a home area first");
  }

  const routed = routeRequest(input.questionText);

  const req: AllyRequest = {
    id: id("r"),
    userId: me.id,
    kind: input.kindOverride ?? routed.label,
    questionText: input.questionText.trim(),
    areaId,
    radiusKm: 20,
    budgetMinor: input.budgetMinor ?? p.budgetDefaultMinor,
    audience: input.audience ?? "anyone",
    audienceText: input.audienceText ?? null,
    includeBrokers: input.includeBrokers ?? false,
    status: "routing",
    routerLabel: routed.label,
    needsLocalJudgement: routed.needsLocalJudgement,
    answer: null,
    picks: [],
    createdAt: nowIso(),
  };
  db().requests.unshift(req);

  /* Distress replaces the result; it never accompanies one (PRD 8.3). */
  if (routed.reason === "distress") {
    req.status = "closed";
    db().cases.unshift({
      id: id("case"), kind: "distress", subjectId: me.id, reportId: null,
      urgency: rules.urgencyFor({ kind: "distress", priorUpheld: 0 }),
      triageReason: "A question signalled distress. The moderator was alerted.",
      slaDueAt: rules.slaDueAt(new Date()).toISOString(), state: "open", createdAt: nowIso(),
    });
    return {
      request: req,
      support: {
        kind: "support_resources",
        message:
          "It sounds like you're having a really hard time. You don't have to deal with it on your own, and talking to someone who can help is the right next step.",
        helplines: [
          { name: "Tele-MANAS, free and confidential", number: "14416" },
          { name: "Emergency", number: "112" },
        ],
      },
    };
  }

  /* A judgement question is never answered by Ally (PRD 8.6). */
  if (req.needsLocalJudgement || req.kind === "ask_locals" || req.kind === "housing" || req.kind === "company") {
    req.status = "awaiting_consent";
    return { request: req };
  }

  if (req.kind === "fact") {
    answerFromCheckedContent(req);
    return { request: req };
  }

  await buildPicksAsync(req, input.arriveAtMinutes ?? nowMinutesIst());
  return { request: req };
}

function nowMinutesIst(): number {
  const d = new Date();
  // The seed and the UI both treat the host clock as IST for this build.
  return d.getHours() * 60 + d.getMinutes();
}

function answerFromCheckedContent(req: AllyRequest): void {
  const q = req.questionText.toLowerCase();
  const item = seed.contentItems.find(
    (c) => q.split(/\s+/).some((w) => w.length > 3 && c.title.toLowerCase().includes(w)) ||
           c.bodyMd.toLowerCase().includes(q.slice(0, 18)),
  );

  if (!item) {
    // No source, so no answer. "I don't know" is a correct output (PRD 11.6).
    req.status = "not_sure";
    return;
  }

  const [sf] = collectSources(req.id, [
    { kind: "checked_content", name: `Ally checked content, Bengaluru`, url: `https://example.in/ally/checked/${item.id}` },
  ]);

  const conf = rules.computeConfidence({
    fitScore: 0.8, sourceCount: 1, reviewCount: null, verifiedFlagCount: null, unbacked: false,
  });

  req.answer = [{
    text: item.bodyMd,
    source: {
      name: sf.name, date: item.lastCheckedAt,
      confidence: conf.level, confidenceReason: conf.reason,
      openUrl: item.officialLinks[0]?.url ?? sf.url ?? "#",
    },
  }];
  req.status = "answered";
}

/**
 * Curation: location, personality and likes, in that order of authority.
 *
 *   1. LOCATION  the places client is asked for candidates around the area
 *                being searched, within the radius. Travel time comes from
 *                the routes client, from that same area (PRD 4.3).
 *   2. RULES     absolute nos and practical fit remove candidates. These are
 *                the ONLY things that remove anything (R-13).
 *   3. TASTE     personality, likes and learned lines rank what is left, and
 *                each lift records the sentence that explains it.
 *   4. WORDS     the writer composes a reason from the place's own recorded
 *                qualities. Every number is substituted here, in code.
 *
 * Sources are fetched and recorded BEFORE any of it (PRD 13.2).
 */
async function buildPicksAsync(req: AllyRequest, arriveAtMinutes: number): Promise<void> {
  const p = profile();
  const learned = db().learnings.filter((l) => !l.removedByUser).map((l) => l.statement);
  const area = areas.areaById(req.areaId ?? "");
  if (!area) return; /* PM rule: no seeded fallback area - nothing to measure from */

  /* Who this person is, from their own profile and their own feedback. It is
     needed BEFORE the fetch, because it decides which kinds of place are
     worth asking about at all. */
  const signals = taste.tasteSignals({
    personality: p.personality,
    interests: currentUser().interests,
    learnings: learned,
    likedPlaces: likedPlaces(),
  });

  const asked = categoriesFor(req.questionText);
  const wantedCats = asked.length > 0 ? asked : taste.defaultCategories(signals);

  /* 1. Fetch, and record every source BEFORE anything is written. */
  const sources = collectSources(req.id, [
    { kind: "google_places", name: PLACES_SOURCE_NAME, url: PLACES_ATTRIBUTION_URL },
    { kind: "ally_records", name: "Ally: what people here said", url: "https://example.in/ally/records" },
    { kind: "profile", name: "How Ally sees you", url: "/settings" },
  ]);
  const placesSource = sources[0];

  /* Events, when the question is about something happening rather than
     somewhere to be. A separate source, recorded separately, and dropped
     entirely when the provider has no key — the product runs with places
     only, which is the PRD's own fallback (PRD 5.7). */
  const wantsEvents = /\b(event|gig|show|concert|this weekend|happening|to do)\b/
    .test(req.questionText.toLowerCase());
  let eventPicks: Array<{ title: string; startsAt: string; bookingUrl: string }> = [];
  if (wantsEvents) {
    const found = await eventsClient().search({ areaName: area.name, lookaheadDays: 7 });
    if (found.events.length > 0) {
      collectSources(req.id, [
        { kind: "web_search", name: EVENTS_SOURCE_NAME, url: null },
      ]);
      eventPicks = found.events.slice(0, 2);
    }
  }

  const nearby = await placesClient().searchNearby({
    centre: area.centroid,
    radiusM: req.radiusKm * 1000,
    includedTypes: wantedCats,
    maxResultCount: 20,
  });

  let candidates = nearby.places;
  if (candidates.length === 0) {
    candidates = (await placesClient().searchNearby({
      centre: area.centroid, radiusM: req.radiusKm * 1000, includedTypes: ["cafe"], maxResultCount: 20,
    })).places;
  }

  /* 2. The hard filters, and only these (R-13). */
  candidates = rules.stripAbsoluteNos(
    candidates.map((c) => ({ ...c, name: c.displayName })),
    p.absoluteNos,
  ) as typeof candidates;

  /* Everything the client returned, so nothing outside it can be shown. */
  db().candidateIds[req.id] = candidates.map((c) => c.id);

  const weekday = new Date().getDay();
  const kept: Array<{ result: (typeof candidates)[number]; note?: string; distanceM: number; qualities: string[] }> = [];
  for (const c of candidates) {
    const fit = rules.practicalFit({
      hours: c.openingHours[weekday] ?? null,
      arriveAtMinutes,
      minStayMinutes: null, // UNSET. See rules.practicalFit.
      priceMinor: c.priceLevelMinor,
      budgetMinor: req.budgetMinor,
      distanceM: c.distanceM,
      radiusKm: req.radiusKm,
    });
    if (!fit.ok) continue;
    /* Facts from the API payload; qualities from Ally's own records, kept
       separate so each is cited to the right source. */
    kept.push({
      result: c, note: fit.note, distanceM: c.distanceM,
      qualities: c.qualities.length > 0 ? c.qualities : allyQualitiesFor(c.id),
    });
  }

  /* 3. Travel time from the area being searched, one batched call. */
  const travel = await routesClient().travelTimes({
    origin: area.centroid,
    destinations: kept.map((k) => ({
      id: k.result.id,
      lat: k.result.location.lat,
      lng: k.result.location.lng,
      straightLineM: k.distanceM,
    })),
  });
  const secondsFor = new Map(travel.results.map((r) => [r.id, r.seconds]));
  /* 4. Rank on who this person is and what they have liked. */
  const scored = kept.map((k) => {
    const fit = taste.fitFor(
      {
        name: k.result.displayName,
        categories: k.result.categories,
        qualities: k.qualities,
        distanceM: k.distanceM,
        priceMinor: k.result.priceLevelMinor,
        rating: k.result.rating,
        reviewCount: k.result.userRatingCount,
      },
      { question: req.questionText, signals, budgetMinor: req.budgetMinor },
    );
    return { ...k, fit: fit.score, because: fit.because, against: fit.against };
  });

  /* Ranked by fit, then by how long it actually takes to get there.
     secondsFor holds a TravelSeconds OBJECT per place ({walk, twoWheeler,
     car}), not a number, so the old tiebreak subtracted two objects:
     `object - object` is NaN, the comparator returned NaN on every tie,
     and Array.prototype.sort left those places in an unspecified order.
     The travel-time half of this ranking silently did nothing. The mode
     the person would actually use decides it, falling back to straight
     line distance when the routing API answered for no mode at all. */
  const travelRank = (id: string, fallbackM: number): number => {
    const s = secondsFor.get(id);
    const chosen = s ? preferredTravelMode(s) : null;
    return chosen ? chosen.seconds : fallbackM;
  };
  scored.sort(
    (a, b) =>
      b.fit - a.fit ||
      travelRank(a.result.id, a.distanceM) - travelRank(b.result.id, b.distanceM),
  );
  const top = scored.slice(0, 5);

  /* 5. Build each pick. The reason is the only thing the writer produces;
        every number comes from the payload, substituted here in code. */
  const wantsQuiet =
    /\b(quiet|calm|read|work|peaceful)\b/.test(req.questionText.toLowerCase()) ||
    signals.prefersQuiet ||
    (signals.qualities.quiet ?? 0) > 0;

  const picks: Pick[] = top.map((k, i) => {
    const flags = db().placeFlags.filter((f) => f.googlePlaceId === k.result.id);
    const verifiedFlagCount = flags.filter((f) => f.authorVerified).length;
    const conf = rules.computeConfidence({
      fitScore: k.fit,
      sourceCount: verifiedFlagCount > 0 ? 2 : 1,
      reviewCount: k.result.userRatingCount,
      verifiedFlagCount,
      unbacked: false,
      /* The grounded halves of the fit, so the confidence can say WHY
         rather than "only a partial match for what you asked"
         (PM 2026-12-07). Both come from taste.fitFor, which pairs an
         attribute Ally stores with one the Places payload returned. */
      because: k.because,
      against: k.against,
    });

    const reason = writeReason({ name: k.result.displayName, qualities: k.qualities }, wantsQuiet);
    rejectModelFacts(reason); // throws rather than shipping a model-written fact

    const source: Source & { sourceRef?: string } = {
      sourceRef: placesSource.sourceRef,
      name: placesSource.name,
      date: seed.TODAY(),
      confidence: conf.level,
      confidenceReason: conf.reason,
      openUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(k.result.displayName)}`,
      /* PM 2026-12-07: "why no googe rating and review is fetched for
         Nili's Nail and Beauty Lounge ... WHILE IT IS FETCHED FOR
         Subbayya Gari Hotel". It WAS fetched. It was then thrown away,
         because this condition also demanded a reviewSummary - Google's
         own prose about the reviews, which it only writes for places
         with enough review text. A small salon with a rating and
         hundreds of ratings but no summary lost all three.

         The rating and the count are the facts and are what gate this
         now; the summary rides along when it exists. Withholding a
         fetched fact because a different field is missing also starved
         computeConfidence, which counts reviews as evidence. */
      googleAttribution:
        k.result.rating !== null && k.result.userRatingCount !== null
          ? {
              rating: k.result.rating,
              reviewCount: k.result.userRatingCount,
              ...(k.result.reviewSummary !== null ? { summary: k.result.reviewSummary } : {}),
              reviewsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(k.result.displayName)}`,
            }
          : undefined,
    };

    return {
      id: `pk-${req.id}-${i}`,
      rank: i,
      name: k.result.displayName,
      placeId: k.result.id,
      eventId: null,
      distanceM: k.distanceM,
      travelTimeS: null,
      travelMode: null,
      travelTimeEstimated: travel.estimated,
      reason,
      source,
      safetyFlag: rules.safetyFlagFor(flags),
      unbacked: false,
      saved: db().savedPickIds.includes(`pk-${req.id}-${i}`),
      startsAt: null,
      categories: k.result.categories,
      /* PM rule 2026-12-07, verbatim: "Still, what I see is that in the
         pop-up, railway station is shown, but on the curation screen,
         metro station is shown. Ensure that there's no discrepancy and
         everything is getting fetched from the API."

         The line WAS baked here at request-build time, while the detail
         pop-up recomputed it live from the same API on every view. After
         any wording or data change, the two screens answered differently
         for every pick built before it. The pick now carries the raw
         facts (categories + review summary) and the line is computed at
         render time (pickWhyItFits) - one source of truth, shared with
         the pop-up: format.ts usefulFor. */
      reviewSummary: k.result.reviewSummary,
      whyItFits: k.because,
    };
  });

  /* The time each pick carries is the mode worth naming: a walk if it is
     genuinely walkable, otherwise the 2-wheeler, otherwise the car. The
     distance is already on the card; the mode is the part that makes
     "12 min away" mean something. */
  for (const pk of picks) {
    if (!pk.placeId) continue;
    const chosen = preferredTravelMode(secondsFor.get(pk.placeId) ?? { walk: null, twoWheeler: null, car: null });
    pk.travelTimeS = chosen ? chosen.seconds : null;
    pk.travelMode = chosen ? chosen.mode : null;
  }

  /* Events sit at the top when they were asked for: something happening on a
     date beats somewhere that is merely open. Each carries its own booking
     link on the original site — Ally copies no listing (PRD 6.4). */
  for (const [i, e] of eventPicks.entries()) {
    picks.unshift({
      id: `pk-${req.id}-ev${i}`,
      rank: 0,
      name: e.title,
      placeId: null,
      eventId: `ev-${i}`,
      distanceM: 0,
      travelTimeS: null,
      travelMode: null,
      travelTimeEstimated: false,
      /* Words only. The date is a field, below. */
      reason: "happening near you this week",
      startsAt: e.startsAt,
      source: {
        name: EVENTS_SOURCE_NAME,
        date: seed.TODAY(),
        confidence: "medium",
        confidenceReason: "found by search and confirmed against its own booking link",
        openUrl: e.bookingUrl,
      },
      safetyFlag: null,
      unbacked: false,
      saved: false,
      categories: ["event"],
      reviewSummary: null,
      whyItFits: [`happening near ${area.name} this week`],
    });
  }
  picks.forEach((pk, i) => (pk.rank = i));

  /* 5. The checker runs before anything is shown. */
  const verdict = check(picks, sources, p.absoluteNos, db().candidateIds[req.id]);
  if (verdict.verdict === "fail" || picks.length === 0) {
    // One retry would go here. A second failure is "not sure" plus locals.
    req.status = "not_sure";
    req.picks = [];
    return;
  }

  req.picks = picks;
  req.status = "answered";
}

export function requestById(rid: string): AllyRequest | undefined {
  return db().requests.find((r) => r.id === rid);
}

export function myRequests(): AllyRequest[] {
  return db().requests.filter((r) => r.userId === actingUserId());
}

/* ----------------------------------------------------- For you, and Home --- */

/**
 * The area Curated for you, Essentials and the next question all search
 * (item 5). One field, so the label the person changed and the area the next
 * question searches can never disagree.
 */
export function searchAreaId(): string {
  /* PM rule 2026-12-03 ("no test data"): no seeded default area. A person
     who has not set one has none, and the surfaces say so; onboarding sets
     a home area before Home ever renders. */
  const me = currentUser();
  return me.searchAreaId ?? me.homeAreaId ?? "";
}

/** The longest a landmark label may be. Long enough for "Yelahanka New Town
    bus stand", short enough that it cannot carry an address. */
export const SEARCH_LANDMARK_MAX = 80;

/**
 * The nearest landmark, as the person typed it (item 45).
 *
 * A LABEL. Ally has no coordinate for free text, so this never moves a stated
 * distance — distances stay measured from the area's centroid, which is a
 * figure Ally can actually source (PRD 8.1). It refines what the person means
 * and is what the map pin is captioned with.
 */
export function setSearchLandmark(text: string | null): void {
  const t = (text ?? "").trim().slice(0, SEARCH_LANDMARK_MAX);
  currentUser().searchLandmark = t.length > 0 ? t : null;
}

/** null means "use my home area". */
export function setSearchArea(areaId: string | null): void {
  /* A landmark belongs to the area it was typed for. Keeping it across a
     change would caption the new area with the old one's landmark. */
  if (currentUser().searchAreaId !== areaId) currentUser().searchLandmark = null;
  currentUser().searchAreaId = areaId;
  /* The two home lists are area-scoped, so they are rebuilt rather than
     relabelled: a pick's distance has to stay true to the area it was found
     in (PRD 8.1). */
  refreshForYou();
}

export function isLiked(pickId: string): boolean {
  return db().likedPickIds.includes(pickId);
}

/** The lines a pick card shows under its name. The taste signals first;
    when there are none, the "what this place is" line - computed HERE, at
    render time, from the pick's own API-sourced categories, never from a
    string baked when the request was built. The detail page draws the
    same line from the same function (format.ts usefulFor), so the card
    and the pop-up can never disagree about what a place is (PM rule
    2026-12-07: "in the pop-up, railway station is shown, but on the
    curation screen, metro station is shown. Ensure that there's no
    discrepancy"). */
export function pickWhyItFits(pk: Pick): string[] {
  if (pk.whyItFits.length > 0) return pk.whyItFits;
  return [usefulFor(pk.categories, pk.reviewSummary)];
}

/** The places behind the likes, for the taste signals. */
export function likedPlaces(): taste.LikedPlace[] {
  /* From the snapshot taken when the person tapped like, so it survives the
     list refresh that a like triggers (item 46). */
  return db().likedSnapshots.map((s) => ({
    name: s.name,
    categories: s.categories,
    qualities: s.placeId ? allyQualitiesFor(s.placeId) : [],
  }));
}

/* Home's two lists are cached as REQUESTS, which is why they need an id.
   The id used to be the constant "r-foryou", and db() is one in-memory
   store shared by everyone in the process - so the first person to load
   Home filled the cache and everybody after them read it.

   PM 2026-12-07: a user in Visakhapatnam, area Akkayyapalem, was shown
   Central Silk Board, Bommanahalli Metro Station and Silk Board Bus Stand
   - Bengaluru, all three. The AREAS on the same screen were correct
   because they come from the live areas list; only the PLACES were
   someone else's, served from their cache entry.

   The same constant also meant the list never followed the area: changing
   the neighbourhood in the dropdown re-read a cache keyed on nothing.

   Both go away by putting the person and the area INTO the key. */
const HOME_LIST_IDS = ["r-foryou", "r-essentials"] as const;

/** The id of one of Home's cached lists FOR THE PERSON READING NOW, in
    their current area. Exported because the id is no longer a constant
    anyone can type: a caller that wrote "r-foryou" by hand would look up
    a row that cannot exist (the integration test did exactly that). */
export function homeListId(kind: (typeof HOME_LIST_IDS)[number]): string {
  return `${kind}:${actingUserId()}:${searchAreaId()}`;
}

/** True for Home's own cached lists, which nobody asked for and which must
    never be read back as the person's questions. */
export function isHomeListRequest(id: string): boolean {
  return HOME_LIST_IDS.some((k) => id === k || id.startsWith(`${k}:`));
}

/** Drops the cached home lists so the next read re-runs the pipeline. Called
    after anything that changes what should be suggested. */
export function refreshForYou(): void {
  db().requests = db().requests.filter((r) => !isHomeListRequest(r.id));
}

export async function forYou(): Promise<Pick[]> {
  const id = homeListId("r-foryou");
  const cached = db().requests.find((r) => r.id === id);
  if (cached) return cached.picks;

  const req: AllyRequest = {
    id, userId: actingUserId(), kind: "places",
    /* NEUTRAL ON PURPOSE. This used to read "quiet places near me to read,
       walk or work", which baked one person's taste into everybody's Home:
       an explicit ask outranks an inferred preference, so that wording
       silently overrode the profile for every user. With nothing asked for,
       personality, likes and learned lines are what rank the list. */
    questionText: "places near me that suit how I like to spend time",
    /* A neighbourhood, not the 20 km ceiling — see rules.NEARBY_RADIUS_KM. */
    areaId: searchAreaId(), radiusKm: rules.NEARBY_RADIUS_KM,
    budgetMinor: profile().budgetDefaultMinor, audience: "anyone", audienceText: null,
    includeBrokers: false, status: "routing", routerLabel: "places",
    needsLocalJudgement: false, answer: null, picks: [], createdAt: nowIso(),
  };
  db().requests.push(req);
  await buildPicksAsync(req, 11 * 60);
  return req.picks;
}

export async function essentials(): Promise<Pick[]> {
  const id = homeListId("r-essentials");
  const cached = db().requests.find((r) => r.id === id);
  if (cached) return cached.picks;

  const req: AllyRequest = {
    id, userId: actingUserId(), kind: "places",
    questionText: "groceries, pharmacy, salon and transport near me",
    areaId: searchAreaId(), radiusKm: rules.NEARBY_RADIUS_KM,
    budgetMinor: null, audience: "anyone", audienceText: null,
    includeBrokers: false, status: "routing", routerLabel: "places",
    needsLocalJudgement: false, answer: null, picks: [], createdAt: nowIso(),
  };
  db().requests.push(req);
  await buildPicksAsync(req, 11 * 60);
  return req.picks;
}

export function dayCount(): number {
  const me = currentUser();
  if (!me.arrivedOn) return 0;
  return Math.max(1, Math.floor((Date.now() - new Date(me.arrivedOn).getTime()) / DAY_MS));
}

export function greeting(): string {
  const h = new Date().getHours();
  const part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  return `${part}, ${currentUser().displayName}`;
}

/* ---------------------------------------------------------------- feedback -- */

/** Write one person's users row to the mirror, and wait for it.
 *
 *  Almost every table in the ledger has a `user_id ... references
 *  users(id)`: requests, picks' feedback, thread_participants, messages,
 *  thread_outcomes, helper_reply_assessments, lantern_events. But a users
 *  row was only ever written at that person's OWN onboarding confirm, so
 *  anything about somebody else - a local you talk to, a helper being
 *  awarded a Lantern - referenced a row that did not exist and 400'd on
 *  the foreign key. The mirror logs and never throws, so the whole chat
 *  and feedback half of the ledger stayed empty with no symptom
 *  (verified 2026-12-06: users 2, onboarding_answers 58, every other
 *  table 0). Upserting is idempotent, so calling this before a dependent
 *  write is cheap and always safe. */
async function mirrorUserRow(uid: string): Promise<void> {
  const u = userById(uid);
  if (!u) return;
  await persist.persistUser({
    id: u.id, email: u.email, name: u.displayName,
    isNew: u.memberKind === "newcomer",
  });
}

export function recordFeedback(pickId: string, action: string, reason: string | null): void {
  const pk = db().requests.flatMap((r) => r.picks).find((p) => p.id === pickId);
  db().feedback.unshift({ pickId, placeId: pk?.placeId ?? null, action, reason, at: nowIso() });
  /* For this question, this was suggested, and this is what the person did
     with it — the PM's ledger. */
  if (pk) {
    const owning = db().requests.find((r) => r.picks.some((x) => x.id === pickId));
    if (owning) {
      /* requests.user_id references users(id), so the person's row goes
         first or the whole chain (requests -> picks -> pick_feedback)
         400s and the like is never recorded. */
      const uid = actingUserId();
      persist.mirror(async () => {
        await mirrorUserRow(uid);
        await persist.persistPickFeedback(
          uid,
          { id: pk.id, requestId: owning.id, rank: pk.rank, name: pk.name, reason: pk.reason },
          action, reason, owning
        );
      });
    }
  }

  if (action === "save") {
    if (!db().savedPickIds.includes(pickId)) db().savedPickIds.push(pickId);
    if (pk) pk.saved = true;
  }

  // Across requests, feedback becomes a learning the person can correct.
  if (action === "not_for_me" && reason) {
    const text: Record<string, string> = {
      too_far: "Finds places too far away",
      too_loud: "Finds places too loud",
      too_costly: "Finds places too expensive",
      other: "Turned down a suggestion",
    };
    db().learnings.unshift({
      id: id("l"), userId: actingUserId(),
      statement: text[reason] ?? text.other, source: "feedback", removedByUser: false,
    });
  }
  if (action === "like" && pk) {
    if (!db().likedPickIds.includes(pickId)) {
      db().likedPickIds.push(pickId);
      db().likedSnapshots.push({
        pickId, placeId: pk.placeId, name: pk.name, categories: pk.categories,
      });
    }
    /* A like is a taste signal, so the next list is built with it. */
    refreshForYou();
    db().learnings.unshift({
      id: id("l"), userId: actingUserId(),
      statement: `Liked ${pk.name}`, source: "feedback", removedByUser: false,
    });
  }

  /* Within the same request a not_for_me drops that place from the next list
     immediately (PRD 10.2). Re-running the pipeline is how that happens. */
  if (action === "not_for_me" && pk) {
    for (const r of db().requests) {
      if (!r.picks.some((x) => x.id === pickId)) continue;
      r.picks = r.picks.filter((x) => x.id !== pickId);
      r.picks.forEach((x, i) => (x.rank = i));
    }
  }
}

export function savedPicks(): Pick[] {
  const ids = new Set(db().savedPickIds);
  return db().requests.flatMap((r) => r.picks).filter((p) => ids.has(p.id));
}

/* -------------------------------------------------- where you are asking -- */

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): the seeded landmark list is no longer offered anywhere.
   A landmark is whatever the person TYPED (setAskingFrom stores the
   text; setSearchLandmark stores the text); the seed's landmarks stay
   test fixtures in seed.ts, never a list shown as the area's real
   places. */
/**
 * Resolves a shared position to a neighbourhood, THROUGH THE GEOCODING CLIENT
 * (item 44). Everything that takes a position from a person goes through here.
 *
 * The return type carries no coordinate, which is the control: there is no
 * field for a point to survive in (R-08, R-05, PRD 10.3). With a key set this
 * is Google's reverse geocode, matched against Ally's own areas; without one
 * it is the nearest seeded centroid. Either way only an area id is kept.
 */
export async function resolvePosition(
  point: { lat: number; lng: number },
): Promise<{ areaId: string | null; areaName: string | null; outsideCity: boolean }> {
  return geocodingClient().reverseToArea(point);
}

/**
 * The nearest area by straight-line distance. Used as the geocoding stub's
 * own fallback and by anything that already has an area rather than a point;
 * prefer resolvePosition() for anything that starts from a person.
 */
export function areaNearest(point: { lat: number; lng: number }): Area | null {
  /* The full RUNTIME list, so a position inside any area of the city —
     not only one with checked content — resolves to the right one. PM
     rule 2026-12-03 ("no test data"): there is no seeded fallback any
     more; an empty list has no honest nearest area, so it answers null
     and the caller says the position couldn't be placed. */
  const cityAreas = areas.areasSnapshot();
  let best: Area | null = null;
  let bestM = Infinity;
  for (const a of cityAreas) {
    const m = rules.metresBetween(point, a.centroid);
    if (m < bestM) { bestM = m; best = a; }
  }
  return best;
}

/* PM rule 2026-12-03 ("I am entering real customer data. There is no
   test data."): the landmark is whatever the person TYPED, a public place
   anyone could name. It used to be an id resolved against the seeded
   landmark list (demo data presented as real); now askingFrom stores the
   text itself, and only the area decides the pin's plot. */
export function setAskingFrom(
  requestId: string,
  from: { areaId: string; landmarkName?: string | null },
): void {
  const req = requestById(requestId);
  if (!req) return;
  if (!areas.areaById(from.areaId)) return;
  req.areaId = from.areaId;
  const name = (from.landmarkName ?? "").trim();
  db().askingFrom[requestId] = name.length > 0 ? name : null;
}

export function askingFromView(requestId: string): {
  areaId: string;
  areaName: string;
  landmarkName: string | null;
  plot: { x: number; y: number };
} {
  const req = requestById(requestId);
  const area = areas.areaById(req?.areaId ?? "");
  const landmarkName = db().askingFrom[requestId] ?? null;
  /* PM rule 2026-12-03 ("no test data"): an area id that no longer
     resolves is named as unknown, never replaced by a seeded area. The
     pin goes to the map's centre because there is nothing real to plot. */
  if (!area) {
    return { areaId: req?.areaId ?? "", areaName: "", landmarkName, plot: { x: 50, y: 50 } };
  }
  return {
    areaId: area.id,
    areaName: area.name,
    landmarkName,
    plot: area.plot,
  };
}

/**
 * What ALLY knows about a place, as opposed to what Google returns (item 46).
 *
 * Qualities — "quiet", "long tables", "open late" — are Ally's own content,
 * gathered from checked content and from what members have said. They are
 * cited as `ally_records`, never as Google: attributing Ally's editorial
 * judgement to a maps provider would be a false citation (PRD 13.2).
 *
 * This is the seam where the real system reads `place_records` from Postgres.
 */
export function allyQualitiesFor(_placeId: string): string[] {
  /* PM rule 2026-12-03 ("I am entering real customer data. There is no
     test data."): the seeded places' editorial qualities were demo data
     presented as Ally's real records. This seam reads the real
     place_records when they exist; until then it answers NOTHING. */
  return [];
}

/** Which places the client actually returned for a request. Nothing may be
    shown that is not in here (PRD 13.2). */
export function candidateIdsFor(requestId: string): Promise<string[]> {
  return Promise.resolve(db().candidateIds[requestId] ?? []);
}

/**
 * One place in full, through the Place Details call (item 44). The costlier
 * SKU tier, so this is the pick-details screen only, never a list.
 *
 * Pass a requestId and the fetch is recorded in the grounding ledger, so the
 * screen can cite it (PRD 13.2).
 */
export async function placeDetail(
  placeId: string,
  requestId?: string,
): Promise<{
  id: string;
  name: string;
  rating: number | null;
  reviewCount: number | null;
  reviewSummary: string | null;
  priceMinor: number | null;
  hours: Record<number, [string, string] | null>;
  qualities: string[];
  categories: string[];
} | null> {
  const d = await placesClient().placeDetails(placeId);
  if (!d) return null;

  if (requestId) {
    collectSources(requestId, [
      { kind: "google_places", name: PLACES_SOURCE_NAME, url: PLACES_ATTRIBUTION_URL },
    ]);
  }

  return {
    id: d.id,
    name: d.displayName,
    rating: d.rating,
    reviewCount: d.userRatingCount,
    reviewSummary: d.reviewSummary,
    priceMinor: d.priceLevelMinor,
    hours: d.openingHours,
    qualities: d.qualities,
    categories: d.categories,
  };
}

/**
 * Events in an area for the week ahead, through the events client (item 44).
 *
 * Every one carries a title, a date, a place and a WORKING booking link, or
 * the client drops it: a date with nowhere to book is not an event. Ally
 * never copies a listing (PRD 6.4) — these link out to the original.
 */
export async function eventsNear(areaId: string): Promise<
  Array<{ title: string; startsAt: string; placeName: string; bookingUrl: string }>
> {
  const area = areas.areaById(areaId);
  if (!area) return [];
  const { events } = await eventsClient().search({ areaName: area.name, lookaheadDays: 7 });
  return events;
}

/* -------------------------------------------------------------- matching --- */

/* Everyone who could answer this question, with how far away they are.
 *
 * PM 2026-12-07: when nobody has joined the chosen area, the screen offered
 * a "Try a wider area" button. The PM asked for a SLIDER instead - "the
 * radius from the point which is marked on the map ... the moment he
 * slides, we can show on the map the circumference ... in case there is
 * any user which is residing in that area, now that user pin in red colour
 * along with the name of the user and corresponding details can appear".
 *
 * This is matchHelpers' OWN result, with a distance attached. It is not a
 * second matcher and must never become one: every fixed rule - active
 * account, opted in to help, not blocked, the city rule, the 20 km
 * ceiling, who she asked to hear from, brokers only on an opt-in - is
 * applied there, once (constitution rule 6). Widening a radius widens
 * DISTANCE and nothing else; it can never reveal somebody the rules
 * excluded for another reason.
 *
 * So the slider's ceiling is the 20 km rule, not a UI choice: nobody
 * beyond it is in this list to be revealed, however far the handle is
 * dragged.
 *
 * What travels to the browser is exactly what a revealed pin shows - a
 * display name, their AREA's name and centroid, and the distance. Never a
 * home, never a coordinate of their own (constitution rule 4), and never
 * gender or age, which do not leave private_attributes at all (rule 3).
 */
export function nearbyLocals(req: AllyRequest): Array<{
  person: PublicPerson;
  areaName: string;
  centroid: { lat: number; lng: number };
  plot: { x: number; y: number };
  distanceKm: number;
}> {
  const from = areas.areaById(req.areaId ?? "");
  if (!from) return [];
  return matchHelpers(req)
    .notified.map((n) => ({
      person: n.person,
      areaName: n.area.name,
      centroid: n.area.centroid,
      plot: n.area.plot,
      distanceKm: rules.metresBetween(from.centroid, n.area.centroid) / 1000,
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export interface MatchOutcome {
  notified: Array<{ person: PublicPerson; area: Area; replied: boolean }>;
  filteredOut: Array<{ name: string; reason: string }>;
}

/**
 * Fixed rules first, then taste similarity. Every rejection records its reason,
 * which is what makes a thin result explainable later.
 */
export function matchHelpers(req: AllyRequest): MatchOutcome {
  const me = currentUser();
  const questionArea = areas.areaById(req.areaId ?? "");
  /* PM rule 2026-12-03 ("no test data"): no seeded fallback area. Without
     a real question area there is nothing to measure distance from, so
     nobody is notified and the outcome says so. */
  if (!questionArea) return { notified: [], filteredOut: [] };
  const forCompany = req.kind === "company";
  const now = new Date();
  const weekAgo = Date.now() - 7 * DAY_MS;

  const filteredOut: Array<{ name: string; reason: string }> = [];
  const passed: Array<{ u: User; score: number }> = [];

  for (const u of db().users) {
    if (u.id === me.id) continue;
    if (u.staffRole) continue;
    if (u.status !== "active") { filteredOut.push({ name: u.displayName, reason: "not an active account" }); continue; }

    const hs = db().helperSettings.find((h) => h.userId === u.id);
    if (!hs) { filteredOut.push({ name: u.displayName, reason: "has not offered to help" }); continue; }

    const blocked = db().blocks.some(
      (b) => (b.blockerId === me.id && b.blockedId === u.id) || (b.blockerId === u.id && b.blockedId === me.id),
    );
    if (blocked) { filteredOut.push({ name: u.displayName, reason: "blocked" }); continue; }

    /* Distance. Two different rules, and the difference matters. */
    const theirArea = areas.areaById(u.homeAreaId ?? "");
    if (!theirArea) { filteredOut.push({ name: u.displayName, reason: "no area set" }); continue; }

    if (forCompany) {
      const ok = rules.personMatchable(
        { cityId: theirArea.cityId, centroid: theirArea.centroid },
        { cityId: questionArea.cityId, centroid: questionArea.centroid },
      );
      if (!ok) { filteredOut.push({ name: u.displayName, reason: "outside the city, or more than 20 km away" }); continue; }
    } else if (!rules.localAskable(theirArea, questionArea)) {
      filteredOut.push({ name: u.displayName, reason: `more than 20 km from ${questionArea.name}` });
      continue;
    }

    /* Women-only reads a predicate that returns a boolean, never the value. */
    if (req.audience === "women_only" && !isWoman(u.id)) {
      filteredOut.push({ name: u.displayName, reason: "does not match who you asked to hear from" });
      continue;
    }

    /* Brokers only when the person opted in. */
    if (u.accountFlags.includes("broker") && !req.includeBrokers) {
      filteredOut.push({ name: u.displayName, reason: "is a broker, and you did not opt in" });
      continue;
    }

    const notifiedThisWeek = db().notifications.filter(
      (n) => n.helperId === u.id && new Date(n.notifiedAt).getTime() > weekAgo,
    ).length;

    const topic = topicOf(req.questionText);
    const verdict = rules.helperNotifiable({
      settings: hs, notifiedThisWeek, topic, areaId: questionArea.id, forCompany, now,
    });
    if (!verdict.ok) {
      filteredOut.push({ name: u.displayName, reason: reasonText(verdict.reason, questionArea.name) });
      continue;
    }

    passed.push({ u, score: helperScore(u, hs, questionArea, topic) });
  }

  passed.sort((a, b) => b.score - a.score);

  /* Everyone who fits is notified. The ranking sets pin and sheet order, not
     who gets a message (R-16: "every fitting local within 20 km"). */
  const existing = new Set(
    db().notifications.filter((n) => n.requestId === req.id).map((n) => n.helperId),
  );
  passed.forEach((p, i) => {
    if (existing.has(p.u.id)) return;
    db().notifications.push({
      requestId: req.id, helperId: p.u.id, rank: i,
      matchReason: { score: Number(p.score.toFixed(2)), area: questionArea.name },
      notifiedAt: nowIso(), repliedAt: null, declinedAt: null,
    });
  });

  return {
    notified: db().notifications
      .filter((n) => n.requestId === req.id)
      .sort((a, b) => a.rank - b.rank)
      .map((n) => ({
        person: publicPerson(n.helperId)!,
        area: areas.areaById(userById(n.helperId)!.homeAreaId ?? ""),
        replied: n.repliedAt !== null,
      }))
      .filter((n): n is { person: PublicPerson; area: Area; replied: boolean } => n.area !== null),
    filteredOut,
  };
}

function reasonText(r: rules.HelperSkipReason, areaName: string): string {
  const m: Record<rules.HelperSkipReason, string> = {
    stopped: "has stopped helping",
    paused: "has paused helping",
    outside_hours: "is outside the hours they chose",
    weekly_limit_reached: "has reached the weekly limit they set",
    topic_mismatch: "does not cover this topic",
    area_mismatch: `does not cover ${areaName}`,
    role_mismatch: "did not choose this kind of request",
  };
  return m[r];
}

/** Whether the person READING is a woman, for the one control that needs
 *  to know: the women-only audience option.
 *
 *  PM 2026-12-07 asked what decides that option. It was offered to
 *  everyone, so a man could ask to be answered only by women - the one
 *  direction it must not work in. This gates it, through the same
 *  predicate the matcher uses: a boolean out, never the value, and the
 *  caller cannot learn anything else (constitution rule 3). */
export function viewerIsWoman(): boolean {
  return isWoman(actingUserId());
}

/** The ONLY reader of gender anywhere, and it returns a boolean. */
function isWoman(uid: string): boolean {
