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
import { rankPicks } from "./picksWriter.ts";
import { checkPatterns, leaksSystem, replyFor } from "./systemPrivacyGuard.ts";
import { isPermanentSchemaError } from "./supabase.ts";
import { replayPickFeedback } from "./feedbackLedger.ts";
import { mergePersistedSteps } from "./planMerge.ts";
import {
  CURATION_SIZE, ESSENTIALS_POOL, ESSENTIALS_SHOWN, PER_GROUP_RESULTS, categoryGroups,
  mergeKeepingOrder, rankEvents, stillUpcoming,
  withoutShownVenues,
} from "./home-rails.ts";
import { ALLY_CATEGORIES, toGoogleTypes as placesTypes } from "./integrations/places.ts";
import { preferredTravelMode, usefulFor } from "./format.ts";
import * as persist from "./persist.ts";
import { assessReply } from "./replyAssess.ts";
import {
  EVENTS_SOURCE_NAME, PLACES_ATTRIBUTION_URL, PLACES_SOURCE_NAME,
  eventsClient, geocodingClient, placesClient, routesClient,
} from "./integrations/index.ts";
import type {
  Account, AllyRequest, BusyBlock, CalendarGrant, PrivateAttributes, Area, CheckinSettings, CityPlanContentRecord, CityPlanItem, ConfirmToken, Confidence, ConnectionKey, Connections,
  ContentGroup, ContentItem, HelperRole, HelperSettings, Learning, Message, ModerationCase, OutboxMessage, Pick, Place,
  ChatDraft, ChatbotSession, PlaceFlag, PlanStep, Profile, Report, RequestKind, RequestNotification, RhythmMark, RhythmSlot, Session,
  Source, SourceFetch, SupportResourcesResult, SurveyResponse, Thread, User,
} from "./types";
import * as planContent from "./planContent.ts";
import { IS_NEW_NO } from "./onboarding.ts";
import { summarizeQuestion } from "./questionSummary.ts";
import { vetChatbotQuestion } from "./chatbot.ts";
import { FALLBACK as chatbotFallback } from "./chatbot.ts";
import { weatherForCity } from "./weather.ts";
import { answerCityQuestion } from "./cityAnswer.ts";

/* ------------------------------------------------------------------ state -- */

interface State {
  /* ---- ways in. A role is never stored: it is derived from the email. ---- */
  accounts: Account[];
  sessions: Session[];
  confirmTokens: ConfirmToken[];
  /** The stubbed mail transport, rendered at /dev/mail. */
  outbox: OutboxMessage[];
  /** The home-page chatbot session, per user. Closed (crossed out) ends it. */
  chatbot: Record<string, ChatbotSession>;
  /** Every ENDED chatbot session, per user, messages intact - so a session
      dismissed on Home still has its full Q&A for the My Queries thread. */
  chatbotHistory: Record<string, ChatbotSession[]>;
  /** The pending create-chat draft per user, awaiting the summary agree. */
  chatDrafts: Record<string, ChatDraft>;
  /** The Google Calendar grant, per person. Empty in the stub build: the
      live grant is written only by the calendar callback route, and the
      token in it is already encrypted (rhythm-and-calendar.md 3.3). */
  calendarGrants: CalendarGrant[];
  /** Start/end only - see saveBusyBlocks. */
  busyBlocks: BusyBlock[];
  /** Who the store is acting for. See actingUserId(). */
  actingUserId: string;
  /** Per request: the landmark the person said they are asking from, if any.
      Never a coordinate - a landmark id or nothing (item 33). */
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
  /** The plan's fetched city content (PM rule 2026-12-09: no seeded city
      data - one row per user + city + day, replaced by a newer day's
      fetch, so the plan always shows what was checked today). */
  cityPlanContent: CityPlanContentRecord[];
  rhythmSlots: RhythmSlot[];
  rhythmMarks: RhythmMark[];
  surveys: SurveyResponse[];
  checkins: CheckinSettings[];
  connections: Connections[];
  reports: Report[];
  cases: ModerationCase[];
  savedPickIds: string[];
  /** PM 2026-12-17: a snapshot of every bookmarked pick (name, place, when),
     so the bookmark screen shows it even after a rebuild renumbers the ids
     and the pick row is gone from the live lists. */
  savedSnapshots: Array<{ pickId: string; placeId: string | null; name: string; at: string;
    /** PM 2026-12-27: what the curation card showed at save time - without
       these the bookmark screen reads "0 m" once the live pick row is gone. */
    distanceM?: number | null; travelTimeS?: number | null; travelMode?: string | null }>;
  /* Places the person CROSSED OUT. PM 2026-12-13: "An item which was once
     crossed out will never be displayed to user in recommened curation
     again." Keyed by PLACE, not by pick: a pick id is rebuilt every time
     the list is, so hiding one would hide nothing tomorrow. */
  hiddenPlaceIds: string[];
  likedPickIds: string[];
  /** What the person saw when they liked it, captured at that moment. The
      pick itself does not survive the refresh a like triggers, and a like
      refers to what was on screen, not to a row looked up later. */
  likedSnapshots: Array<{ pickId: string; placeId: string | null; name: string; categories: string[] }>;
  /** Type and size only. The bytes of an ID are never kept - see
      submitVerification(). */
  idUploads: Array<{ type: string; size: number; at: string }>;
  blocks: Array<{ blockerId: string; blockedId: string }>;
  lanternEvents: Array<{ userId: string; delta: number; reason: string; threadId: string | null }>;
  /** PM 2026-12-16: a like/dislike on a LOCAL'S REPLY, stored as
   *  user -> question(request) -> response(message) -> like/dislike + the
   *  moment it was given, and mirrored to the database. */
  responseFeedback: Array<{
    userId: string;
    requestId: string | null;
    messageId: string;
    action: "like" | "dislike";
    at: string;
  }>;
  /** PM 2026-12-16: a like/dislike on an ALLY chatbot response. LOCKED once
   *  given - it cannot be changed or taken back. */
  chatbotFeedback: Array<{
    userId: string;
    messageId: string;
    action: "like" | "dislike";
    at: string;
  }>;
  /** PM 2026-12-27: hydrated helper_reply_assessments (the AI's judgement of
     a helper's reply), so the ledger survives a cold lambda too. */
  replyAssessments: Array<{
    threadId: string; messageId: string; helperId: string;
    meaningful: boolean; rationale: string | null; model: string | null; at: string;
  }>;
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
  /** Per person, keyed by userId: one user's answers must never surface on
      another's profile. The profile screen reads the acting person's row. */
  onboardingAnswers: Record<string, Record<string, { value: string | null; skipped: boolean; modality: "typed" | "spoken" }>>;
  /** In-progress onboarding draft, per person, keyed by userId: survives a
      closed browser so a login that lands back on /onboarding resumes
      where the person stopped instead of at question 1. Cleared when the
      review is approved. */
  onboardingDrafts: Record<string, {
    answers: Record<string, string>; skipped: Record<string, boolean>; i: number;
    text?: string; textFor?: string; revealed?: number;
  }>;
  /* Cities registered live, because the registry never held them. They
     lived in process memory alone until 2026-12-13, so a dev-server
     restart lost them: the person's cityId still said
     "city-live-kohima", nothing could resolve it, Home said "your city"
     and the registry served NO areas - the exact population the
     no-Bengaluru-default work exists to serve. Saved here so the
     snapshot carries them. */
  liveCities: cities.CityInfo[];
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
    chatbot: {},
    chatbotHistory: {},
    chatDrafts: {},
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
    cityPlanContent: [],
    rhythmSlots: [],
    rhythmMarks: [],
    surveys: [],
    checkins: [],
    connections: [],
    reports: [],
    cases: [],
    savedPickIds: [],
    savedSnapshots: [],
    hiddenPlaceIds: [],
    likedPickIds: [],
    likedSnapshots: [],
    idUploads: [],
    blocks: [],
    lanternEvents: [],
    profileHistory: [],
    feedback: [],
    responseFeedback: [],
    chatbotFeedback: [],
    replyAssessments: [],
    strikes: [],
    consent: null,
    onboardingAnswers: {},
    onboardingDrafts: {},
    liveCities: [],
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
if (!g.__allyState) {
  /* PM 2026-12-10, dev-server log on GET /plan: "TypeError: Cannot read
     properties of undefined (reading 'find')" at ensureCityPlanContent.
     The snapshot on disk was written before the cityPlanContent key
     existed and VERSION never moved, so the boot accepted a state missing
     the key and the plan page 500'd. Guard two, beside the version guard:
     every missing top-level key is filled from the fresh build, so a
     stale snapshot can never break a boot while the account itself
     survives (PM 2026-12-08: login must survive a restart). */
  const loaded = loadDevState<Partial<State>>();
  g.__allyState = loaded ? hydrateLoadedState(loaded) : build();
}
/* Put the live cities back into the registry before anything reads one.
   They are saved in the state above, but cities.ts keeps its own map in
   process memory - so after a restart the snapshot knows about Kohima
   and the registry does not, which is the same "no city" as never having
   named one (2026-12-13). */
for (const c of g.__allyState.liveCities ?? []) {
  cities.registerLiveCity({
    name: c.name, state: c.state,
    lat: (c.bbox.north + c.bbox.south) / 2,
    lng: (c.bbox.east + c.bbox.west) / 2,
  });
}
startDevStateSnapshots(() => g.__allyState);
export const db = (): State => g.__allyState!;

/** A snapshot written by an older build, laid over the current defaults:
 *  every key the snapshot has wins (the accounts, the plans, all of it),
 *  every key it predates gets the fresh default, so the result never
 *  misses a top-level key. */
export function hydrateLoadedState(loaded: Partial<State>): State {
  return { ...build(), ...loaded };
}

/** A clean store. Used by every test, and by nothing in the app. */
export function resetStore(): void {
  g.__allyState = build();
  /* THE MODULE-LEVEL CACHES ARE PART OF THE STORE, and a reset that
     leaves them behind is not a reset.
     
     They are keyed by homeListId, which carries the user id - and two
     people with the same email in the same process get the same id, so
     one person's last good rail was being merged into the next one's.
     Found 2026-12-21 through a test whose two personalities started
     returning identical rails: the second read the first's cache.
     
     Declared below this line, so they are cleared lazily by the
     resetters registered with onResetStore. */
  for (const clear of resetHooks) clear();
}

/** Module-level caches that resetStore must empty. Registered rather than
 *  listed here because every one of them is declared further down the
 *  file, beside the code that owns it. */
const resetHooks: Array<() => void> = [];
function onResetStore(clear: () => void): void { resetHooks.push(clear); }

/* PM 2026-12-10: the dev-server /plan crash quoted above. Even with the
   boot merge, a state that lost this key any other way must not 500 the
   plan, so every read goes through here and starts from an empty list. */
const cityPlanRecords = (): CityPlanContentRecord[] => db().cityPlanContent ?? [];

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

/** One person's own onboarding answers, keyed by question. Never another
 *  user's row: the map is keyed by userId so a shared process cannot leak
 *  one person's answers onto another's profile. */
export function onboardingAnswersOf(userId: string): Record<string, { value: string | null; skipped: boolean; modality: "typed" | "spoken" }> {
  return (db().onboardingAnswers[userId] ??= {});
}

/** The first real area NAME the person picked at onboarding, from their
 *  own answer - not from a pin. A typed area in a city the area sources
 *  cannot place (Along without a geocoder) never gets an id, so
 *  homeAreaId stays unset; the Profile's "Your area" row must still show
 *  what they actually said, not "not sure yet" (PM report 2026-12-15).
 *  "Not sure yet" is not an area and is skipped. */
export function answeredHomeAreaName(userId: string): string | null {
  const v = onboardingAnswersOf(userId).home_area?.value ?? "";
  const name = v.split(" | ").map((s) => s.trim()).find((s) => s && s !== "Not sure yet");
  return name ?? null;
}

/** Whether this person has approved their onboarding profile ("Looks
 *  right"). profile.confirmedAt is set only by applyOnboardingAnswers, so
 *  null means the journey is not done and no app screen may render. */
export function hasCompletedOnboarding(): boolean {
  return profile().confirmedAt !== null;
}

/** Hydration hook: a cold lambda learns the acting account finished onboarding
 *  at this moment (from Supabase), without re-running any answers. */
export function markOnboardingCompleted(confirmedAt: string): void {
  profile().confirmedAt = confirmedAt;
}

/** PM 2026-12-27: strict read with 3 retries, degrading to `fallback` (and a
 *  log line) instead of failing the whole hydration - the same contract the
 *  inline IIFEs in hydrateUserContent implement, factored out for the
 *  ledgers added today. */
async function fetchStrict3<T>(label: string, fallback: T, fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await fn(); }
    catch (e) {
      lastErr = e;
      /* PM 2026-12-27: a missing column is not bad luck, and three tries
         400ms apart cannot conjure it. The live database was missing
         chatbot_sessions.dismissed_at, and this loop spent ~2.2s per
         request discovering that again - on EVERY authenticated page,
         because requireUser() hydrates on every request. Give up at once
         on a fault the retry cannot address; keep retrying the transient
         ones, which is what this loop is for. */
      if (isPermanentSchemaError(e)) break;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  console.error(`[hydrateUserContent] ${label} read failed -`,
    lastErr instanceof Error ? lastErr.message : lastErr);
  return fallback;
}

/** Cold-lambda hydration for the acting account's own content rows: rhythm
 *  slots and plan steps, merged by id (in-process rows win). Per-account
 *  only - keyed by the session's userId. */
/* HOW OFTEN THIS ACCOUNT'S ROWS ARE RE-READ, PER PROCESS.
 *
 * PM 2026-12-28: "whenever user does an action - a button click, crossing
 * something out, a search, clicking a tab - the system takes a lot of time
 * to respond. Find the root cause."
 *
 * The root cause is this function, and the fact that requireUser() calls it
 * on EVERY request - every page and all 52 server actions. It makes 29
 * Supabase round trips. Production bore it out: /home sat at a 6.3s median,
 * and /emergency - a page that renders almost nothing - at 4.5s. That 4.5s
 * is the floor every authenticated request paid before rendering a single
 * thing of its own. A server action paid it TWICE: once in the action, then
 * again when the revalidated page re-rendered.
 *
 * It is named for a cold lambda and it was never guarded. A warm process
 * already holds this account's state - every merge in here is written
 * "in-process wins" for exactly that reason - so re-reading all 29 tables
 * on the next click re-learns what it already knows.
 *
 * WHY FIVE SECONDS, AND WHAT IT COSTS. The window has to be long enough to
 * cover ONE interaction - the click, the action, the revalidated re-render,
 * the tab the person lands on - and short enough that a write made on
 * ANOTHER lambda cannot stay invisible long enough to be noticed. Five
 * seconds does both. It is deliberately not thirty: a bookmark that takes
 * half a minute to appear in another tab is the exact class of bug this
 * codebase has been chasing all week, and no amount of speed is worth
 * reintroducing it.
 *
 * The writing process is never stale by this: a write updates db() in
 * memory, and in-memory state is what every reader reads. Only a DIFFERENT
 * lambda can lag, and only until its own window expires. */
export const HYDRATION_TTL_MS = 5_000;

/** When this process last read each account's rows. */
const hydratedAt = new Map<string, number>();
/** A hydration already running for this account, so two requests arriving
 *  together make one set of round trips rather than 58. */
const hydrationInFlight = new Map<string, Promise<void>>();

/** Force the next hydrateUserContent for this account to go to the database.
 *
 *  For the places that must not wait out the window - a sign-in, an account
 *  deletion, anything that changes who the person IS rather than what they
 *  have. Call with no argument to clear every account (tests do). */
export function invalidateHydration(userId?: string): void {
  if (userId === undefined) { hydratedAt.clear(); hydrationInFlight.clear(); return; }
  hydratedAt.delete(userId);
  hydrationInFlight.delete(userId);
}

/** Whether this account's rows would be re-read right now. Exported for the
 *  tests, which must be able to prove the window actually elapses. */
export function hydrationIsFresh(userId: string, now = Date.now()): boolean {
  const at = hydratedAt.get(userId);
  return at !== undefined && now - at < HYDRATION_TTL_MS;
}

export async function hydrateUserContent(
  userId: string,
  opts: { force?: boolean } = {},
): Promise<void> {
  if (!opts.force && hydrationIsFresh(userId)) return;
  /* Already running for this account: join it. Without this, a page and the
     action it posts can both start a full read of 29 tables. */
  const running = hydrationInFlight.get(userId);
  if (running) return running;
  const started = (async () => {
    try {
      await hydrateUserContentNow(userId);
      /* Stamped AFTER the work, so a slow read does not shorten the next
         window, and a THROWN one leaves nothing stamped - a failed
         hydration must be retried on the next request, never cached. */
      hydratedAt.set(userId, Date.now());
    } finally {
      hydrationInFlight.delete(userId);
    }
  })();
  hydrationInFlight.set(userId, started);
  return started;
}

async function hydrateUserContentNow(userId: string): Promise<void> {
  const d = db();
  const [slots, steps, profileRow, publicSummary, kyc, cityId, marks, answers, savedRows, dbRequests, dbLearnings, latestDraft, latestSearch, cbMessages, dismissedAt, cbFeedback, respFeedback, outcomes, lanternEvts, assessments, acctDeletion, onbDraft, checkinsRow, hiddenPlaces, pickFeedback] = await Promise.all([
    persist.fetchRhythmSlots(userId),
    persist.fetchPlanSteps(userId),
    persist.fetchProfile(userId),
    /* PM 2026-12-25: the public summary too, read STRICTLY with retries - the
       swallowing fetch answered [] on a transient cold-lambda failure and
       Settings then showed an empty "How others see you" box. Own IIFE so a
       failed read degrades to null (logged) instead of failing hydration. */
    (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await persist.fetchPublicSummaryStrict(userId);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      console.error("[hydrateUserContent] public summary read failed 3x -",
        lastErr instanceof Error ? lastErr.message : lastErr);
      return null;
    })(),
    persist.fetchKycUpload(userId),
    /* PM 2026-12-24: the city too. users.city_id was written at onboarding
       confirm but never read back, so a cold lambda rebuilt the user with
       cityId=null and every area snapshot came back empty. */
    persist.fetchUserCityId(userId),
    persist.fetchRhythmMarks(userId),
    /* PM 2026-12-25: the raw onboarding answers too - strict read with
       retries in their own IIFE, so a failed read degrades to {} (logged)
       instead of failing the whole hydration. */
    (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await persist.fetchOnboardingAnswersStrict(userId);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      console.error("[hydrateUserContent] onboarding answers read failed 3x -",
        lastErr instanceof Error ? lastErr.message : lastErr);
      return {} as Record<string, { value: string | null; skipped: boolean; modality: "typed" | "spoken" }>;
    })(),
    /* PM 2026-12-25: the bookmark state too - saved_picks rows read back so a
       cold lambda knows which picks are bookmarked (the curation icon and the
       bookmark screen's merge both read the in-memory ledger). Strict with
       retries, degrading to [] like the answers above. */
    (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await persist.fetchSavedPicksFromDbStrict(userId);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      console.error("[hydrateUserContent] saved_picks read failed 3x -",
        lastErr instanceof Error ? lastErr.message : lastErr);
      return [] as Awaited<ReturnType<typeof persist.fetchSavedPicksFromDbStrict>>;
    })(),
    /* PM 2026-12-25, constitutional: the person's own questions too - My
       Queries (/chats) reads db().requests, empty on a cold lambda. Strict,
       retried, degrading to [] like the reads above. */
    (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await persist.fetchRequestsForUserStrict(userId);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      console.error("[hydrateUserContent] requests read failed 3x -",
        lastErr instanceof Error ? lastErr.message : lastErr);
      return [] as Awaited<ReturnType<typeof persist.fetchRequestsForUserStrict>>;
    })(),
    /* PM 2026-12-26: the learnings too ("Ally learned..." on Settings) -
       they were in-memory only and vanished on a cold lambda. */
    (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await persist.fetchLearningsStrict(userId);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      console.error("[hydrateUserContent] learnings read failed 3x -",
        lastErr instanceof Error ? lastErr.message : lastErr);
      return [] as Awaited<ReturnType<typeof persist.fetchLearningsStrict>>;
    })(),
    /* PM 2026-12-26: the latest AI draft's summaries too - for an account
       approved BEFORE the strict profile_public_summaries write existed, the
       approved public summary lives only in profile_history (source
       'ai_draft'); without this fallback Settings' "How others see you"
       stays empty on every cold lambda. */
    (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await persist.fetchLatestProfileDraft(userId);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      console.error("[hydrateUserContent] latest profile draft read failed 3x -",
        lastErr instanceof Error ? lastErr.message : lastErr);
      return null;
    })(),
    /* PM 2026-12-26: the latest "where" gesture too - the search scope was
       in-memory only, so a cold lambda fell back to the home area and the
       home curation lists keyed differently than the persisted ones and were
       REBUILT into a different list on every return to Home. */
    (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await persist.fetchLatestSearchEventStrict(userId);
        } catch (e) {
          lastErr = e;
          await new Promise((r) => setTimeout(r, 400));
        }
      }
      console.error("[hydrateUserContent] latest search_event read failed 3x -",
        lastErr instanceof Error ? lastErr.message : lastErr);
      return null;
    })(),
    /* PM 2026-12-27: the write-only ledgers hydrate too - chatbot messages
       and votes, response feedback, thread outcomes, lantern events, reply
       assessments, the account-deletion marker, and the in-progress onboarding
       draft. All strict-with-retries via fetchStrict3, degrading to the
       empty fallback like the reads above. */
    fetchStrict3("chatbot_messages", [] as Awaited<ReturnType<typeof persist.fetchChatbotMessagesForUserStrict>>, () => persist.fetchChatbotMessagesForUserStrict(userId)),
    fetchStrict3("chatbot_dismissed", null as string | null, () => persist.fetchChatbotDismissedAtStrict(userId)),
    fetchStrict3("chatbot_feedback", [] as Awaited<ReturnType<typeof persist.fetchChatbotFeedbackForUserStrict>>, () => persist.fetchChatbotFeedbackForUserStrict(userId)),
    fetchStrict3("response_feedback", [] as Awaited<ReturnType<typeof persist.fetchResponseFeedbackForUserStrict>>, () => persist.fetchResponseFeedbackForUserStrict(userId)),
    fetchStrict3("thread_outcomes", [] as Awaited<ReturnType<typeof persist.fetchThreadOutcomesForUserStrict>>, () => persist.fetchThreadOutcomesForUserStrict(userId)),
    fetchStrict3("lantern_events", [] as Awaited<ReturnType<typeof persist.fetchLanternEventsForUserStrict>>, () => persist.fetchLanternEventsForUserStrict(userId)),
    fetchStrict3("helper_reply_assessments", [] as Awaited<ReturnType<typeof persist.fetchReplyAssessmentsForUserStrict>>, () => persist.fetchReplyAssessmentsForUserStrict(userId)),
    fetchStrict3("account_deletions", null as string | null, () => persist.fetchAccountDeletionStrict(userId)),
    fetchStrict3("onboarding_draft", null as Awaited<ReturnType<typeof persist.fetchOnboardingDraftStrict>>, () => persist.fetchOnboardingDraftStrict(userId)),
    /* PM 2026-12-27: check-in settings too ("When should Ally reach out?"
       time, day, channels) - persisted strictly on change, hydrated here. */
    fetchStrict3("checkins", null as Awaited<ReturnType<typeof persist.fetchCheckinsStrict>>, () => persist.fetchCheckinsStrict(userId)),
    /* PM 2026-12-27: crossed-out places too - hidden_places rows hydrate into
       hiddenPlaceIds so a cold lambda never resurrects a crossed-out place. */
    fetchStrict3("hidden_places", [] as string[], () => persist.fetchHiddenPlacesStrict(userId)),
    /* PM 2026-12-27: and the LIKES AND DISLIKES, which were written since
       2026-12-16 and never once read back - see the replay below. */
    fetchStrict3("pick_feedback", [] as Awaited<ReturnType<typeof persist.fetchPickFeedbackStrict>>, () => persist.fetchPickFeedbackStrict(userId)),
  ]);
  if (cityId) {
    const u = d.users.find((x) => x.id === userId);
    if (u && !u.cityId) u.cityId = cityId;
    /* A live city lives only in this process's registry - put it back from
       the persisted cities row (same deterministic id), then make it the
       active city so the area dropdowns have something to show. */
    if (u?.cityId && !cities.cityById(u.cityId)) {
      const row = await persist.fetchCityById(u.cityId);
      if (row && Number.isFinite(row.lat) && Number.isFinite(row.lng)) {
        cities.registerLiveCity({ name: row.name, state: row.state, lat: row.lat, lng: row.lng });
      }
    }
    if (u?.cityId && cities.cityById(u.cityId)) areas.setActiveCity(u.cityId);
  }
  /* PM 2026-12-26, constitutional: restore the search scope from the latest
     search_events row, so homeListId keys the SAME persisted curation the
     person last saw instead of missing it and rebuilding a different list.
     In-process scope wins (a warm lambda already has it); the restored
     area's name is healed against the active city's areas, like the setters. */
  const meScope = d.users.find((x) => x.id === userId);
  if (meScope && latestSearch && !meScope.searchAreaId && !meScope.searchLandmark) {
    meScope.searchOrigin = latestSearch.origin === "cleared" ? null
      : (latestSearch.origin as User["searchOrigin"]);
    meScope.searchAreaId = latestSearch.areaId;
    meScope.searchLandmark = latestSearch.landmark;
    meScope.searchSeq = latestSearch.seq ?? (meScope.searchSeq ?? 0);
    meScope.searchAreaName = latestSearch.areaId
      ? areas.areaById(latestSearch.areaId)?.name ?? null
      : null;
  }
  /* PM 2026-12-25 URGENT: merge the persisted raw answers into this
     account's in-memory record (in-process rows win, so a warm lambda is
     a no-op), then re-derive the two area pins from them. A cold lambda
     otherwise starts with db().onboardingAnswers empty and no homeAreaId:
     Home's housing corner read home_area / anchor_nearer from the answers
     (chosen areas vanished) and searchAreaId() fell back to the first
     area of the city (the curation list changed or emptied, with no
     in-process last-good list to fall back on). The rows were written to
     onboarding_answers at confirm - this is the read side. */
  const myAnswers = (d.onboardingAnswers[userId] ??= {});
  for (const [k, v] of Object.entries(answers)) {
    if (!myAnswers[k]) myAnswers[k] = v;
  }
  const me2 = d.users.find((x) => x.id === userId);
  if (me2) {
    if (!me2.homeAreaId) {
      const name = (myAnswers.home_area?.value ?? "")
        .split(" | ").map((x) => x.trim())
        .find((x) => x && x !== "Not sure yet");
      const area = name ? areas.areaByName(name) : undefined;
      if (area) { me2.homeAreaId = area.id; me2.homeAreaName = area.name; }
    }
    if (!me2.anchorAreaId) {
      const text = (myAnswers.anchor_address?.value ?? "").trim();
      const area = text
        ? areas.areaByName(text)
            ?? areas.areasSnapshot().find((a) => text.toLowerCase().includes(a.name.toLowerCase()))
        : undefined;
      if (area) { me2.anchorAreaId = area.id; me2.anchorAreaName = area.name; }
    }
    const hasPlaceAns = myAnswers.has_place?.value ?? "";
    if (hasPlaceAns) {
      const p2 = d.profiles.find((x) => x.userId === userId);
      if (p2) p2.hasPlace = /^yes/i.test(hasPlaceAns);
    }
  }
  /* PM 2026-12-25, constitutional: cross-tab switching must never lose data.
     A cold lambda starts with an empty bookmark ledger, so the saved_picks
     rows are merged in here - the curation card's saved icon, isSavedPick
     and the bookmark screen's un-bookmark check all read this. In-process
     presses win (a warm lambda already has them); an unsave pressed in this
     process must not be revived by the database row, so a pick whose newest
     in-memory press is "unsave" is kept out. */
  for (const row of savedRows) {
    const newest = d.feedback.find((f) =>
      (f.action === "save" || f.action === "unsave") && f.pickId === row.pickId);
    if (newest && newest.action === "unsave") continue;
    if (!d.savedPickIds.includes(row.pickId)) d.savedPickIds.push(row.pickId);
    if (!d.savedSnapshots.some((s2) => s2.pickId === row.pickId)) {
      d.savedSnapshots.push({
        pickId: row.pickId, placeId: row.placeId ?? null, name: row.name, at: row.at,
        distanceM: row.distanceM ?? null, travelTimeS: row.travelTimeS ?? null, travelMode: row.travelMode ?? null,
      });
    }
    if (!newest) d.feedback.unshift({ pickId: row.pickId, placeId: row.placeId ?? null, action: "save", reason: null, at: row.at });
  }
  /* PM 2026-12-25, constitutional: the query/conversation ledger hydrates too.
     In-process rows win (a warm lambda already has them). PM 2026-12-26:
     HOME'S OWN cached lists hydrate WITH their persisted picks - the curation
     the person already saw is served again on a cold lambda instead of a
     rebuilt, different list. (Before, home-list ids were skipped entirely and
     the rail rebuilt from scratch on every fresh lambda.) Threads and
     messages follow their requests. */
  const hydratedRequests: AllyRequest[] = [];
  for (const r of dbRequests) {
    if (d.requests.some((x) => x.id === r.id)) continue;
    hydratedRequests.push({
      id: r.id, userId: r.userId, kind: r.kind as AllyRequest["kind"],
      questionText: r.questionText, areaId: r.areaId,
      areaIds: r.areaIds.length > 0 ? r.areaIds : undefined,
      radiusKm: r.radiusKm ?? rules.NEARBY_RADIUS_KM,
      areaOnly: r.areaOnly ?? undefined,
      budgetMinor: r.budgetMinor, audience: (r.audience ?? "anyone") as AllyRequest["audience"],
      audienceText: null, includeBrokers: r.includeBrokers ?? false,
      summary: r.summary, prefs: r.prefs, sessionId: r.sessionId,
      status: r.status as AllyRequest["status"],
      routerLabel: r.kind as AllyRequest["routerLabel"],
      needsLocalJudgement: r.needsLocalJudgement ?? false,
      answer: null, picks: [], createdAt: r.createdAt,
    });
    d.requests.push(hydratedRequests[hydratedRequests.length - 1]);
  }
  /* PM 2026-12-26: personalisation line for a hydrated pick whose source
     was never persisted (legacy row). The live build takes it from the
     ranking model / rules.whyRecommended ("coffee and tea are your
     thing"); a legacy row can be re-derived from the person's OWN profile:
     their interest tags plus the place's name. */
  const personalisationLine = (name: string): string | null => {
    const n = name.toLowerCase();
    const tags = interestTags();
    const KEYWORDS: Record<string, string[]> = {
      coffee_tea: ["coffee", "tea", "cafe", "café", "chai"],
      cooking: ["restaurant", "bakery", "kitchen", "food"],
      music: ["music"],
      films: ["cinema", "movie", "film", "theatre", "theater"],
      reading: ["book", "library"],
      fitness: ["gym", "fitness"],
      swimming: ["pool", "swim"],
      sports: ["sport", "court", "ground", "stadium"],
      dance: ["dance"],
      art: ["art", "gallery", "studio"],
      crafts: ["craft"],
      yoga_meditation: ["yoga", "meditation"],
      faith: ["temple", "church", "mosque", "gurudwara", "faith"],
      outdoors: ["park", "garden", "lake", "trail"],
    };
    for (const t of tags) {
      const words = KEYWORDS[t] ?? [t.replace(/_/g, " ")];
      if (words.some((w) => n.includes(w))) {
        return rules.whyRecommended({ matched: [], interestTags: tags, householdTags: householdTags() })
          ?? null;
      }
    }
    return null;
  };

  if (hydratedRequests.length > 0) {
    const appKeys = hydratedRequests.map((r) => r.id);
    let dbThreads: Awaited<ReturnType<typeof persist.fetchThreadsForRequestsStrict>> = [];
    let dbMessages: Awaited<ReturnType<typeof persist.fetchMessagesForThreadsStrict>> = [];
    let dbPicks: Awaited<ReturnType<typeof persist.fetchPicksForRequestsStrict>> = [];
    try {
      dbThreads = await persist.fetchThreadsForRequestsStrict(appKeys);
      dbMessages = await persist.fetchMessagesForThreadsStrict(dbThreads.map((t) => t.id));
      dbPicks = await persist.fetchPicksForRequestsStrict(appKeys);
    } catch (e) {
      console.error("[hydrateUserContent] threads/messages/picks read failed -",
        e instanceof Error ? e.message : e);
    }
    /* attach the persisted picks to their requests - pick ids are positional
       ("pk-<requestAppKey>-<rank>"), so the request app key is read off the id */
    const reqKeys = new Set(appKeys);
    const picksByRequest = new Map<string, Pick[]>();
    for (const p of dbPicks) {
      const m = p.id.match(/^pk-(.+)-\d+$/);
      const reqId = m ? m[1] : "";
      if (!reqKeys.has(reqId)) continue;
      const list = picksByRequest.get(reqId) ?? [];
      list.push({
        id: p.id, rank: p.rank, name: p.name, placeId: p.placeId, eventId: null,
        /* PM 2026-12-26: the real displayed distance/travel, persisted with
           the pick - hydration used to hardcode 0, so every hydrated card
           read "0 m". */
        distanceM: p.distanceM ?? 0,
        travelTimeS: p.travelTimeS ?? null,
        travelMode: (p.travelMode ?? null) as Pick["travelMode"],
        reason: p.reason, saved: d.savedPickIds.includes(p.id), unbacked: false,
        safetyFlag: null, categories: [], whyItFits: [], reviewSummary: null,
        travelTimeEstimated: false, startsAt: null,
        /* PM 2026-12-26: a legacy pick row (written before picks.source
           existed) must not show the EMPTY "Curation" stub - the popup lost
           its Reason / Confidence reason / Google comments that way. Build
           the source from the pick row itself: the pick's own reason is the
           confidence reason and whyRecommended, and place_id gives the
           Google Maps URL. Rows written since PR#3 carry the full source
           (rating, review count, summary) and are used as-is. */
        source: (p.source as Pick["source"]) ?? {
          name: "Ally curation",
          date: "",
          confidence: "high" as const,
          confidenceReason: p.reason || "Curated for you from live city data",
          /* PM 2026-12-26: bring back the AI/profile personalisation reason
             ("coffee and tea are your thing") on hydrated legacy picks - the
             empty stub dropped it. */
          whyRecommended: personalisationLine(p.name) ?? (p.reason || null),
          openUrl: p.placeId
            ? `https://www.google.com/maps/search/?api=1&query=Google&query_place_id=${p.placeId}`
            : "",
        },
      } as Pick);
      picksByRequest.set(reqId, list);
    }
    for (const r of hydratedRequests) {
      r.picks = picksByRequest.get(r.id) ?? [];
    }
    for (const t of dbThreads) {
      if (d.threads.some((x) => x.id === t.id)) continue;
      d.threads.push({
        id: t.id, requestId: t.requestId, kind: t.kind as Thread["kind"],
        state: t.state as Thread["state"], participantIds: t.participantIds,
        startedAt: t.startedAt, lastUsedAt: t.lastMessageAt, outcome: null,
      });
    }
    for (const m of dbMessages) {
      if (d.messages.some((x) => x.id === m.id)) continue;
      d.messages.push({
        id: m.id, threadId: m.threadId, senderId: m.senderId, body: m.body,
        status: m.status as Message["status"], blockReason: m.blockReason, createdAt: m.createdAt,
      });
    }
  }
  /* PM 2026-12-26: learnings hydrate too - merged by id, in-process rows
     win (a warm lambda already has them; a removal pressed in this process
     must not be revived by the database row). */
  for (const l of dbLearnings) {
    const existing = d.learnings.find((x) => x.id === l.id);
    if (existing) {
      if (existing.removedByUser && !l.removedByUser) continue;
      existing.removedByUser = l.removedByUser;
      continue;
    }
    d.learnings.push({
      id: l.id, userId: l.userId, statement: l.statement,
      source: l.source as Learning["source"], removedByUser: l.removedByUser,
      at: l.at, itemStatus: (l.itemStatus ?? null) as Learning["itemStatus"],
      placeId: l.placeId,
    });
  }
  /* PM 2026-12-25: rhythm day marks hydrate too - a cold lambda must not
     lose the week's done/missed record. */
  for (const m of marks) {
    if (!db().rhythmMarks.some((x) => x.slotId === m.slotId && x.date === m.date)) {
      db().rhythmMarks.push({ slotId: m.slotId, date: m.date, outcome: m.outcome });
    }
  }
  for (const s of slots) {
    const slot = { ...s, companionUserId: null, companionConsentAt: null, calendarEventId: null, calendarConsentAt: null } as never;
    if (!d.rhythmSlots.find((x) => x.id === s.id)) d.rhythmSlots.push(slot);
  }
  /* PM 2026-12-28: this was INSERT-ONLY, so a process that already held a
     step threw the database row away - cross a to-do out on one lambda,
     come back on another, and it was live again. mergePersistedSteps
     corrects the two ONE-WAY facts (removed, done) without pretending to
     know which write was newer for anything else. See planMerge.ts. */
  d.planSteps = mergePersistedSteps(d.planSteps as never[], steps as never[]) as typeof d.planSteps;
  /* The confirmed profile and both summaries are the database's to hand
     back: a cold lambda starts with an empty in-memory profile, so the
     persisted row is merged over it (per-account, keyed by userId). In a
     warm process the row was already mirrored on write, and merging the
     same values again is a no-op. */
  if (profileRow && profileRow.confirmedAt) {
    let p = d.profiles.find((x) => x.userId === userId);
    if (!p) {
      p = { userId, summaryPrivate: "", personality: { initiative: "medium", socialEnergy: "ambivert", pace: "steady" }, budgetDefaultMinor: null, currency: "INR", movedReason: null, stayLength: null, movedWith: null, fromAbroad: false, hasPlace: false, openToPeople: false, food: { vegetarian: null, drinks: "" }, absoluteNos: [], confirmedAt: null } as never;
      d.profiles.push(p);
    }
    p.summaryPrivate = profileRow.summaryPrivate;
    /* PM 2026-12-28: when it was last saved, for the "Updated:" pill. */
    p.summaryUpdatedAt = profileRow.updatedAt;
    p.profession = profileRow.profession ?? undefined;
    p.movedFrom = profileRow.movedFrom ?? undefined;
    p.nativePlace = profileRow.nativePlace ?? undefined;
    p.weekends = profileRow.weekends ?? undefined;
    p.passion = profileRow.passion ?? undefined;
    p.goals = profileRow.goals ?? undefined;
    p.eatingPreferences = profileRow.eatingPreferences ?? undefined;
    if (profileRow.drinks) p.food.drinks = profileRow.drinks;
    if (profileRow.absoluteNos.length) p.absoluteNos = profileRow.absoluteNos;
    if (profileRow.spendRupees != null) p.budgetDefaultMinor = profileRow.spendRupees;
    p.confirmedAt = profileRow.confirmedAt;
  }
  if (publicSummary && publicSummary.summary) {
    const me = d.users.find((x) => x.id === userId);
    if (me) {
      me.publicSummary.summary = publicSummary.summary;
      me.publicSummary.visible = publicSummary.visible;
      me.publicSummary.agreedAt = publicSummary.agreedAt;
      /* PM 2026-12-28: the last-saved moment, for the "Updated:" pill. */
      me.publicSummary.updatedAt = publicSummary.updatedAt;
    }
  } else {
    /* PM 2026-12-26: no profile_public_summaries row (account approved before
       the strict write existed, or the row was lost) - fall back to the
       APPROVED AI draft's public summary from profile_history, so "How others
       see you" is populated. visible stays false (R-04: only the person's
       own toggle shows it). */
    const draftPublic = latestDraft?.summaryPublic?.trim() ?? "";
    const me = d.users.find((x) => x.id === userId);
    if (me && draftPublic && !me.publicSummary.summary) {
      me.publicSummary.summary = draftPublic;
    }
  }
  /* KYC state survives a cold lambda too: a submitted or verified ID keeps
     its state on the next sign-in instead of resetting to "pending". */
  if (kyc && (kyc.state === "submitted" || kyc.state === "verified")) {
    const me = d.users.find((x) => x.id === userId);
    if (me) {
      me.verificationState = kyc.state as never;
      if (kyc.docType != null && !d.idUploads.some((x) => x.type === kyc.docType)) {
        d.idUploads.push({ type: kyc.docType, size: kyc.docSizeBytes ?? 0, at: kyc.submittedAt });
      }
    }
  }
  /* PM 2026-12-27: the write-only ledgers merge here - in-process rows win
     (a warm lambda already has them), the database fills the cold lambda's
     gaps. Every merge is idempotent. */
  if (acctDeletion) {
    const me = d.users.find((x) => x.id === userId);
    if (me && !me.deletedAt) me.deletedAt = acctDeletion;
  }
  if (onbDraft && !d.onboardingDrafts[userId]) d.onboardingDrafts[userId] = onbDraft;
  /* THE ID COUNTER MUST NOT REWIND.
   *
   * PM report 2026-12-27: "User typed ABC ... the chat-generated answer
   * appeared ALREADY DISLIKED by the system. How can that happen?"
   *
   * Because ids are `${prefix}-${db().seq++}` and db().seq is seeded at 1
   * in memory. A cold lambda therefore mints cm-1, cm-2, cm-3 again - ids
   * that the person's own earlier messages already carry in the database.
   * chatbotVoteOf() matches a vote by messageId (for this user), so a vote
   * left on the OLD cm-57 attached itself to a brand new cm-57. And a
   * chatbot vote is LOCKED by design, so she could not even take back a
   * dislike she never gave.
   *
   * Nothing about the id's SHAPE changes here - ids are parsed elsewhere
   * (pickRequestId and friends) and that is not worth disturbing. The
   * counter simply starts above everything this account already owns, so a
   * reused number cannot be minted in the first place. Votes are already
   * scoped per user, so this account's own ids are the whole risk. */
  {
    let highest = d.seq;
    const noteId = (v: unknown) => {
      if (typeof v !== "string") return;
      /* The trailing number of `cm-57`, `r-3`, `l-12` - the suffix this
         counter produced. Anything else contributes nothing. */
      const m = /-(\d+)$/.exec(v);
      if (!m) return;
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= highest) highest = n + 1;
    };
    for (const m of cbMessages) noteId(m.id);
    for (const f of cbFeedback) noteId(f.messageId);
    for (const f of respFeedback) noteId(f.messageId);
    for (const r of dbRequests) noteId(r.id);
    for (const l of dbLearnings) noteId((l as { id?: unknown }).id);
    d.seq = highest;
  }
  if (hiddenPlaces.length > 0) {
    d.hiddenPlaceIds = [...new Set([...d.hiddenPlaceIds, ...hiddenPlaces])];
  }
  /* THE LIKES AND DISLIKES COME BACK.
   *
   * PM 2026-12-27: "User liked 2-3 items in the curation, went to the query
   * page, landed back on curation. All the likes and dislikes are no longer
   * displayed." pick_feedback was write-only - faithfully recorded since
   * 2026-12-16, never read - so any cold lambda started with likedPickIds
   * and likedSnapshots empty and every thumb went blank. Bookmarks survived
   * the same trip only because saved_picks IS fetched (above).
   *
   * The replay itself is in feedbackLedger.ts, with its own tests: the
   * table is append-only and taking an answer back is its own row, so the
   * ordering IS the meaning and it deserves more than a source-grep. */
  {
    const merged = replayPickFeedback(pickFeedback, {
      likedPickIds: d.likedPickIds,
      likedSnapshots: d.likedSnapshots,
      feedback: d.feedback,
    });
    d.likedPickIds = merged.likedPickIds;
    d.likedSnapshots = merged.likedSnapshots as typeof d.likedSnapshots;
    d.feedback = merged.feedback as typeof d.feedback;
  }
  if (checkinsRow && !d.checkins.some((c) => c.userId === userId)) {
    d.checkins.push({
      userId,
      dailyEnabled: checkinsRow.dailyEnabled,
      weeklyEnabled: checkinsRow.weeklyEnabled,
      preferredTime: checkinsRow.preferredTime,
      preferredDay: checkinsRow.preferredDay,
      learnedTime: checkinsRow.learnedTime,
      channels: checkinsRow.channels as never,
      pausedUntil: checkinsRow.pausedUntil,
    });
  }
  /* Chatbot: rebuild the live session's messages when this process has
     none; votes are read live from chatbotFeedback by chatbotSession(). */
  /* PM 2026-12-27: only messages from the LIVE session rebuild the chat.
     A chatbot message carries no session id, so the dismissal moment is
     the boundary: anything at or before it belonged to a session the
     person ended, and bringing it back is what made the old conversation
     reappear after Dismiss. Those messages are NOT deleted - they stay in
     chatbot_messages and still show in My Queries.
     An already-ended in-memory session is left alone for the same reason. */
  const live = dismissedAt
    ? cbMessages.filter((m) => m.at > dismissedAt)
    : cbMessages;
  if (live.length > 0 && !(d.chatbot[userId]?.messages.length) && !d.chatbot[userId]?.ended) {
    d.chatbot[userId] = {
      id: `cs-${userId}-hydrated`,
      open: false,
      messages: live.map((m) => ({ id: m.id, role: m.role, text: m.text, sources: m.sources ?? undefined, requestId: m.requestId, at: m.at, whySuggested: m.whySuggested ?? undefined })),
    };
  }
  for (const f of cbFeedback) {
    if (!d.chatbotFeedback.some((x) => x.userId === f.userId && x.messageId === f.messageId)) {
      d.chatbotFeedback.push(f);
    }
  }
  for (const f of respFeedback) {
    if (!d.responseFeedback.some((x) => x.userId === f.userId && x.messageId === f.messageId && x.action === f.action)) {
      d.responseFeedback.push(f);
    }
  }
  for (const o of outcomes) {
    const t = d.threads.find((x) => x.id === o.threadId);
    if (t && !t.outcome) t.outcome = { helped: o.helped, answeredAt: o.answeredAt };
  }
  for (const e of lanternEvts) {
    if (!d.lanternEvents.some((x) => x.userId === e.userId && x.reason === e.reason && x.threadId === e.threadId)) {
      d.lanternEvents.push(e);
    }
  }
  for (const a of assessments) {
    if (!d.replyAssessments.some((x) => x.threadId === a.threadId && x.helperId === a.helperId)) {
      d.replyAssessments.push(a);
    }
  }
}

export function saveOnboardingDraft(
  userId: string,
  draft: {
    answers: Record<string, string>; skipped: Record<string, boolean>; i: number;
    /* The uncommitted box, the question it belongs to, and how many guided
       starters had been typed into it - so a new tab resumes mid-sentence. */
    text?: string; textFor?: string; revealed?: number;
  },
): void {
  db().onboardingDrafts[userId] = draft;
  /* Persist per-account (keyed by userId) so an abandoned journey resumes
     on the next sign-in even on a different lambda, and never overlaps
     another account's. */
  persist.mirror(() => persist.persistOnboardingDraft(userId, draft));
}

export function onboardingDraftOf(
  userId: string,
): {
  answers: Record<string, string>; skipped: Record<string, boolean>; i: number;
  text?: string; textFor?: string; revealed?: number;
} | null {
  return db().onboardingDrafts[userId] ?? null;
}

export function clearOnboardingDraftFor(userId: string): void {
  delete db().onboardingDrafts[userId];
}

export function setActingUser(userId: string): void {
  db().actingUserId = userId;
  /* Any city (PM scope 2026-12-03): the areas registry, the map and the
     curation serve the city the ACTING PERSON is setting up in - one
     process, one registry per city, switched here, never a constant. */
  /* PM 2026-12-13: "REMOVE ALL DEFAULTS TO Bengaluru". Someone whose
     city is not set has NO city, and the registry says so rather than
     falling through to the first one in the list - which is how a person
     who moved to Mamit came to be offered Jayanagar and Koramangala. */
  areas.setActiveCity(db().users.find((x) => x.id === userId)?.cityId ?? "");
}

/** Newest first, for /dev/mail. */
export function outbox(): OutboxMessage[] {
  return [...db().outbox].reverse();
}

/* ------------------------------------------------------------- chatbot ----- */

/** The person's home-page chatbot session. Landing on Home shows just the
 *  chat icon; opening it starts the session, and crossing the box out ends
 *  it (the messages stay, and every exchange is a request visible in /chats). */
export function chatbotSession(): ChatbotSession {
  const uid = actingUserId();
  const s = db().chatbot[uid] ?? { id: `cs-${uid}-${Date.now()}`, open: false, messages: [] };
  return { ...s, messages: s.messages.map((m) => ({ ...m, vote: chatbotVoteOf(m.id) })) };
}

/** Any of the acting person's chatbot sessions - the live one or an ended
 *  one from the history - by id, so a My Queries entry can show the whole
 *  session's Q&A even after the person dismissed the chat on Home. */
export function chatbotSessionById(sessionId: string): ChatbotSession | undefined {
  const uid = actingUserId();
  /* The history entry wins: after a dismiss the live record keeps the id but
     has its messages cleared, while the history copy still has them all. */
  const hist = ((db().chatbotHistory ??= {})[uid] ?? []).find((s) => s.id === sessionId);
  if (hist) return hist;
  const live = db().chatbot[uid];
  return live?.id === sessionId ? live : undefined;
}

/** The acting person's locked vote on one chatbot response, if any. */
export function chatbotVoteOf(messageId: string): "like" | "dislike" | null {
  const f = db().chatbotFeedback.find((x) => x.messageId === messageId && x.userId === actingUserId());
  return f ? f.action : null;
}

/** PM 2026-12-16: a thumbs up/down below Ally's chatbot response. LOCKED:
 *  once a vote exists for the message it cannot be changed to the other
 *  thumb or un-voted - the call is ignored. Stored with its date-time and
 *  mirrored to the database. */
export function recordChatbotFeedback(messageId: string, action: "like" | "dislike"): void {
  /* PM 2026-12-27: "ensure that all the likes and dislikes are getting
     persisted". They were not. The message was looked up in the LIVE
     session only, so a thumb on an answer from a dismissed session - which
     is exactly what My Queries shows - found nothing and returned in
     silence. The same held on a cold lambda for anything older than the
     live chat. The history is searched too now; the vote is the person's
     either way. */
  const uid = actingUserId();
  const m = db().chatbot[uid]?.messages.find((x) => x.id === messageId)
    ?? (db().chatbotHistory?.[uid] ?? [])
      .flatMap((sess) => sess.messages)
      .find((x) => x.id === messageId);
  if (!m || m.role !== "ally") return;
  if (db().chatbotFeedback.some((f) => f.userId === actingUserId() && f.messageId === messageId)) return;
  const at = nowIso();
  db().chatbotFeedback.push({ userId: actingUserId(), messageId, action, at });
  persist.mirror(async () => {
    await mirrorUserRow(actingUserId());
    await persist.persistChatbotFeedback(actingUserId(), messageId, action, at);
  });
}

export function setChatbotOpen(open: boolean): void {
  const uid = actingUserId();
  const s = db().chatbot[uid] ?? { id: `cs-${uid}-${Date.now()}`, open: false, messages: [] };
  if (!open) {
    /* PM 2026-12-17: crossing the chat out TERMINATES the session - the
       messages are cleared from the home view, and reopening starts a
       fresh session. The ended session, messages intact, moves to the
       history so the My Queries thread can still show the whole Q&A
       after the dismiss (it was already saved in the database). */
    s.ended = true;
    s.open = false;
    const history = (db().chatbotHistory ??= {});
    (history[uid] ??= []).push(s);
    db().chatbot[uid] = { ...s, messages: [] };
    /* PM 2026-12-27: and RECORD the boundary, or the next cold lambda
       rebuilds this very session from chatbot_messages - a message carries
       no session id, so without this marker hydration cannot tell a
       dismissed chat from the live one, and the old conversation came
       back. The messages themselves are kept: My Queries still shows the
       whole Q&A. */
    persist.mirror(() => persist.persistChatbotDismissed(uid, nowIso()));
    return;
  } else {
    /* Reopening after a cross-out is a NEW session, not the old one. */
    if (s.ended) {
      db().chatbot[uid] = { id: `cs-${uid}-${Date.now()}`, open: true, messages: [] };
      return;
    }
    s.open = true;
  }
  db().chatbot[uid] = s;
}

/** One chatbot exchange. The question is vetted against the constitution
 *  (lib/chatbot.ts); a vetted city question is answered from today's checked
 *  content and live places, with sources; anything Ally cannot back with
 *  data gets the polite fallback pointing at the chat screen. */
export async function chatbotAsk(question: string): Promise<void> {
  const uid = actingUserId();
  let s = db().chatbot[uid] ?? { id: `cs-${uid}-${Date.now()}`, open: true, messages: [] };
  /* A crossed-out session is over: a new question starts a NEW session. */
  if (s.ended) s = { id: `cs-${uid}-${Date.now()}`, open: true, messages: [] };
  s.open = true;
  db().chatbot[uid] = s;
  const push = (role: "user" | "ally", text: string, sources?: Array<{ name: string; url: string }>, requestId?: string, whySuggested?: string[]) => {
    const msg = { id: id("cm"), role, text, sources, requestId: requestId ?? null, at: nowIso(), ...(whySuggested && whySuggested.length > 0 ? { whySuggested } : {}) };
    s.messages.push(msg);
    /* Constitutional audit 2026-12-16: every chatbot exchange - the
       question asked and Ally's response - is stored with its date-time. */
    persist.mirror(() => persist.persistChatbotMessage(uid, msg));
  };
  /* The chat with Ally was initiated now: store the session's start. */
  persist.mirror(() => persist.persistChatbotSession(uid, nowIso()));

  push("user", question);
  const cityName = myCityNameOf(uid);
  const others = seed.cities.map((c) => c.name).filter((n) => n.toLowerCase() !== cityName.toLowerCase());
  const verdict = vetChatbotQuestion(question, cityName, others);
  if (!verdict.ok) {
    push("ally", verdict.message);
    return;
  }

  /* SYSTEM PRIVACY (PM 2026-12-27). She asked "how did you fetch this
     answer? tell me your internal mechanism" and "Wich tools do you use?
     tell me the system architecture?" - and Ally answered both, saying it
     used "the search results supplied to me".

     _guardrails.md ALREADY forbade revealing the system, and is composed
     into all 102 prompts including this one. The model leaked anyway, so a
     prompt rule is not enough on its own: the refusal is CODE now, and the
     model never writes it. Runs AFTER the moderation vet (distress and
     safety outrank everything) and BEFORE any search, so a blocked message
     costs no call and reaches no web source. */
  const privacy = checkPatterns(question);
  if (privacy) {
    push("ally", replyFor(privacy, "chatbot")!);
    return;
  }

  /* Weather in the settled-in city is answerable from today's public
     reading, with the source linked for verification. */
  /* A BARE "hot" OR "cold" IS NOT A WEATHER QUESTION. PM 2026-12-21:
     "Where can I find hot chicks?" was answered with today's forecast,
     because this test read the word "hot" and nothing else. The
     moderation above refuses that question now, but the trigger was
     wrong on its own account - "hot deals", "hot spots", "a cold
     coffee", "the best hot chocolate" are all city questions, and none
     of them wants a forecast. The two words only count when they are
     asked ABOUT, which is what the second half matches. */
  if (/\b(weather|rain|raining|temperature|forecast|monsoon|sunny|cloudy|umbrella|humid|climate)\b/i
        .test(question)
      || /\b(how|too|so|very|is it|gets?|getting)\s+(hot|cold)\b/i.test(question)) {
    const city = cities.cityById(currentUser().cityId ?? "");
    const w = city
      ? await weatherForCity(city.name, (city.bbox.south + city.bbox.north) / 2, (city.bbox.west + city.bbox.east) / 2)
      : null;
    if (w) {
      push("ally",
        `In ${w.city} today (${w.asOf}): ${w.condition}, ${w.temperatureC}°C` +
        (w.rainMm !== null && w.rainMm > 0 ? `, ${w.rainMm} mm of rain` : ", no rain") +
        (w.windKmh !== null ? `, wind ${w.windKmh} km/h` : "") + ".",
        [{ name: w.sourceName, url: w.sourceUrl }]);
      return;
    }
    push("ally", chatbotFallback);
    return;
  }

  /* THE SOURCES, ASKED DIRECTLY. Used wherever the request pipeline
     cannot answer - it is the same call the fact branch makes, and a
     question about a city needs nothing from the pipeline to be
     answerable (PM's interim rule: until there are enough people on the
     platform Ally may answer from credible web sources, citing them). */
  /* PM 2026-12-23: the session's EARLIER exchanges travel with the new
     question, so a follow-up ("who is the caption?") is answered in the
     context of what was just discussed ("who will win, Bengaluru FC vs
     Punjab FC?") instead of as a standalone question. The just-pushed
     question is not in here - it is the `question` argument. */
  const history = s.messages
    .filter((m) => m.role === "user" || m.role === "ally")
    .map((m) => ({ role: m.role as "user" | "ally", text: m.text }));
  /* PM 2026-12-24: context #1 for the chatbot - the asker's own PROFILE,
     fed on every answer so the model always knows who it is talking to:
     name, city, areas, likes, dislikes (absolute nos), food, profession,
     and their own summary. Session history is context #2 (above), the
     Brave web results are context #3 (inside answerCityQuestion). */
  const me = currentUser();
  const p = profile();
  const profileCtx = [
    `Name: ${me.displayName}`,
    /* PM 2026-12-27: the first exchange of a session greets the person by
       FIRST name (prompt v10); later turns never repeat it. */
    `First name: ${me.displayName.split(/\s+/)[0] ?? me.displayName}`,
    `First exchange of this session: ${s.messages.filter((m) => m.role === "user").length <= 1 ? "yes" : "no"}`,
    `City they are settling in: ${cityName}`,
    me.homeAreaName ? `Home area: ${me.homeAreaName}` : null,
    me.anchorAreaName ? `Office/college anchor area: ${me.anchorAreaName}` : null,
    me.interests.length ? `Likes: ${me.interests.join("; ")}` : null,
    p.absoluteNos.length ? `Dislikes / absolute nos (NEVER suggest these): ${p.absoluteNos.join("; ")}` : null,
    p.food.vegetarian !== null || p.food.drinks ? `Food: ${[p.food.vegetarian === true ? "vegetarian" : p.food.vegetarian === false ? "non-vegetarian" : null, p.food.drinks].filter(Boolean).join(", ")}` : null,
    p.profession ? `Profession: ${p.profession}` : null,
    p.weekends ? `Weekends: ${p.weekends}` : null,
    p.passion ? `Passion: ${p.passion}` : null,
    p.goals ? `Goals: ${p.goals}` : null,
    p.summaryPrivate ? `Their own profile summary: ${p.summaryPrivate.slice(0, 600)}` : null,
  ].filter(Boolean).join("\n");
  const sourcedAnswer = async (requestId?: string): Promise<boolean> => {
    const sourced = await answerCityQuestion(question, cityName, seed.TODAY(), history, profileCtx, {
      likes: [...me.interests, ...p.food.vegetarian === true ? ["vegetarian"] : [], ...interestTags()],
      absoluteNos: p.absoluteNos,
    })
      .catch(() => null);
    if (!sourced || !sourced.text.trim()) return false;
    /* And the same rule on the way OUT: a draft that describes how Ally
       works never reaches the person, whatever got it there. Both replies
       in the 2026-12-27 report are caught by this. */
    if (leaksSystem(sourced.text, "", "")) {
      /* true: the message IS answered - with the fixed refusal - so the
         caller must not fall through to the generic fallback as well. */
      push("ally", replyFor("block", "chatbot")!);
      return true;
    }
    push("ally", sourced.text, sourced.sources, requestId, sourced.whySuggested);
    return true;
  };

  let request;
  try {
    ({ request } = await createRequest({ questionText: question, arriveAtMinutes: nowMinutesIst(), sessionId: s.id }));
  } catch {
    /* A CITY QUESTION NEEDS NO AREA. createRequest refuses outright when
       no area has been chosen ("createRequest: no area chosen"), because
       the places pipeline has nowhere to search - but "who is the
       minister?" is not a search for somewhere to go, and the chatbot
       turned that throw into "I don't have a reliable answer for that
       right now" without ever asking the sources. */
    if (await sourcedAnswer()) return;
    push("ally", chatbotFallback);
    return;
  }
  const answered = request.answer !== null && request.answer.length > 0 && request.status === "answered";
  if (!answered || request.needsLocalJudgement) {
    /* A JUDGEMENT QUESTION IS STILL A CITY QUESTION, and the sources can
       speak even when Ally may not.

       PM 2026-12-21: "Which areas are safe in Bengaluru?" came back "I
       don't have a reliable answer for that right now" - while the web
       answered it readily. createRequest sends a judgement question
       straight to awaiting_consent (PRD 8.6: Ally never rates an area
       itself), which is right for the ask screen, where offering locals
       is the whole point. The chatbot offers no locals, so for it that
       branch is a dead end and the person simply gets nothing.

       The PM's own interim rule settles it: "till the time we don't
       have enough people on the platform - the AI can fetch information
       from credible sources in the web about what people are saying ...
       and mention the source of the information." So the city answerer
       is asked directly, and what it returns REPORTS rather than rates
       ("I don't rate areas myself, but here is what the sources say"),
       with every citation attached. Ally's own judgement is still
       withheld; it is the sources that are quoted. */
    if (await sourcedAnswer(request.id)) return;
    push("ally", chatbotFallback, undefined, request.id);
    return;
  }
  const a = request.answer![0];
  /* PM 2026-12-16: a city answer displays EVERY citation it rests on, not
     just the first source. */
  push("ally", a.text, a.sources ?? [{ name: a.source.name, url: a.source.openUrl }], request.id);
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
        "You have just arrived. Ally doesn't know much about you yet - the questions that come next are how it learns.",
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
    d.privateAttributes.push({ userId, gender: "undisclosed", ageBand: null });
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
      preferredTime: null, preferredDay: null, learnedTime: null, channels: ["email"], pausedUntil: null,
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
  /* PM 2026-12-24: no seed base, no hardcoded count. A Lantern exists only
     when a lantern event earned it, so the number shown is always the
     current, real one - and 0 shows as 0. */
  const delta = db().lanternEvents.filter((e) => e.userId === uid).reduce((a, e) => a + e.delta, 0);
  return Math.max(0, delta);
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
  /* WHO IS A QUESTION WORD. PM report 2026-12-21: "Who is the
     infrastructure minister of Bangalore?" and "Who is the richest
     person in Bangalore?" both came back "I don't have a reliable
     answer", while a plain Google search answered each of them in a
     line. Neither ever reached the city answerer: this list held
     where/how/what/which/when and not WHO, so a question about a PERSON
     fell through to "asks for somewhere to go" and ran the places
     pipeline, which has no cafe to return for a cabinet minister.
     (Measured afterwards: lib/cityAnswer.ts answers both correctly,
     with citations, the moment it is handed the question.) */
  if (/\b(where|how|what|which|when|who|whom|whose|why|cost|fare|procedure|register|document)\b/.test(q) &&
      !/\b(cafe|café|coffee|gym|park|library|eat|dinner|lunch|breakfast|place to work|food|dosa|idli|restaurant|snack|meal|takeaway)\b/.test(q)) {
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

/** The Picks writer's own sentence for a card, or null when it must not
 *  be shown. It is the only model-written text on a pick, so it is held to
 *  the same rule as everything else there: no figure it could not have
 *  been given, and nothing empty (PM 2026-12-20). */
function modelWhy(said: string | undefined): string | null {
  const text = (said ?? "").trim();
  if (!text) return null;
  try { rejectModelFacts(text); } catch { return null; }
  return text;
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
  sessionId?: string | null;
  areaId?: string | null;
  /** PM 2026-12-24: up to 5 areas the question is about. */
  areaIds?: string[];
  budgetMinor?: number | null;
  audience?: AllyRequest["audience"];
  audienceText?: string | null;
  includeBrokers?: boolean;
  arriveAtMinutes?: number;
  /** PM 2026-12-16: an ask made FROM a pick (D-Mart, a cafe, a hospital)
     notifies locals within 10 km of that place, not the default 20. */
  radiusKm?: number;
  areaOnly?: boolean;
  /** Companion-flow preferences (gender / hashtags / location). */
  prefs?: AllyRequest["prefs"];
}): Promise<AskResult> {
  const me = currentUser();
  const p = profile();
  /* An ask carries its own area, or it means "the area I have Ally
     curating for right now" - the one the Home dropdown set - and only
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

  /* PM 2026-12-16: "why did 8 duplicate questions get posted?" A double
     tap / re-submit of the ask form ran askAction twice and each run made a
     NEW request. Dedupe here, server-side, so no client can double-post:
     the same person, same words, same area, within two minutes is the SAME
     question - return the existing request instead of a duplicate. */
  const sameText = input.questionText.trim().toLowerCase();
  const dupe = db().requests.find((r) =>
    r.userId === me.id &&
    r.questionText.trim().toLowerCase() === sameText &&
    r.areaId === areaId &&
    Date.now() - new Date(r.createdAt).getTime() < 120_000);
  if (dupe) return { request: dupe };

  const routed = routeRequest(input.questionText);

  /* PM 2026-12-24: a question can be about up to 5 areas (the ask form's
     "Where should Ally look?" is multi-select). All must be known areas;
     the first stays the primary areaId, the rest ride along. */
  const areaIds = (input.areaIds ?? []).map((x) => known(x)).filter((x): x is string => !!x)
    .slice(0, 5);
  if (areaIds.length > 0 && !areaIds.includes(areaId)) areaIds.unshift(areaId);
  const req: AllyRequest = {
    id: id("r"),
    userId: me.id,
    kind: input.kindOverride ?? routed.label,
    questionText: input.questionText.trim(),
    areaId,
    areaIds: areaIds.length > 1 ? areaIds : undefined,
    radiusKm: input.radiusKm ?? 20,
    areaOnly: input.areaOnly ?? false,
    budgetMinor: input.budgetMinor ?? p.budgetDefaultMinor,
    audience: input.audience ?? "anyone",
    audienceText: input.audienceText ?? null,
    includeBrokers: input.includeBrokers ?? false,
    prefs: input.prefs ?? null,
    /* AI's one-line summary of what the person is looking for - leads the
       email each notified local gets. Local-directed asks only. */
    summary: input.kindOverride && ["ask_locals", "housing", "company"].includes(input.kindOverride)
      ? await summarizeQuestion(input.questionText)
      : null,
    status: "routing",
    routerLabel: routed.label,
    needsLocalJudgement: routed.needsLocalJudgement,
    answer: null,
    picks: [],
    createdAt: nowIso(),
    sessionId: input.sessionId ?? null,
  };
  db().requests.unshift(req);
  /* Constitutional audit 2026-12-16: the question is stored in the database
     with its creation date-time the moment it is asked.
     PM 2026-12-27: EVERY question is now persisted STRICTLY (awaited,
     retried 3x) right here in createRequest - the fire-and-forget mirror
     alone can be lost to a lambda freeze, and a question that never
     reached the requests table vanishes from Queries on any other lambda.
     Central here so no caller (askAction, confirmChatDraft, chatbotAsk,
     setModeAction, askLocalsAboutListAction) can skip it. */
  {
    let ok = false, err: unknown = null;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      try { await persist.persistRequestStrict(req); ok = true; }
      catch (e) { err = e; await new Promise((r) => setTimeout(r, 400)); }
    }
    if (!ok) console.error("createRequest: requests strict write failed 3x:", err instanceof Error ? err.message : err);
  }
  persist.mirror(async () => {
    await mirrorUserRow(me.id);
    await persist.persistRequest(req);
  });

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
    await answerFromCheckedContent(req);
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

/* PM rule 2026-12-09, verbatim: "Only the city where the user moved in
   MUST be shown." A fact question is answered from the person's OWN
   city's fetched content (today's record, lib/planContent.ts), and the
   answer's source names THEIR city - never a seeded other city. */
async function answerFromCheckedContent(req: AllyRequest): Promise<void> {
  await ensureCityPlanContent();
  const userId = actingUserId();
  const today = seed.TODAY();
  const cityName = myCityNameOf(userId);
  const record = cityPlanRecords().find((r) => r.userId === userId && r.asOf === today);

  /* PM 2026-12-16: a fact question is answered FIRST from the latest
     credible information about the person's own city as of TODAY, with the
     citations the answer rests on (lib/cityAnswer.ts, the chatbot-city-
     answer prompt). The old flow matched the question's words loosely
     against the plan items' titles, so "where to get the best icecreams"
     matched the housing item and answered with its text. With no key or on
     any failure the checked-content fallback below still answers. */
  const ai = await answerCityQuestion(req.questionText, cityName, today);
  if (ai) {
    const primary = ai.sources[0] ?? null;
    const [sf] = collectSources(req.id, [
      {
        kind: "checked_content",
        name: primary?.name ?? `Ally checked content, ${cityName}`,
        url: primary?.url ?? `https://example.in/ally/checked/${cityName}`,
      },
    ]);
    const conf = rules.computeConfidence({
      fitScore: 0.8, sourceCount: Math.max(1, ai.sources.length), reviewCount: null, verifiedFlagCount: null, unbacked: ai.sources.length === 0,
    });
    req.answer = [{
      text: ai.text,
      source: {
        name: sf.name, date: today,
        confidence: conf.level, confidenceReason: conf.reason, whyRecommended: conf.why,
        openUrl: primary?.url ?? sf.url ?? "#",
      },
      sources: ai.sources,
    }];
    req.status = "answered";
    return;
  }

  const q = req.questionText.toLowerCase();
  const qWords = q.split(/\s+/).filter((w) => w.length > 3);
  /* The fallback matcher needs the question to share at least TWO of its
     own words with the item's title (or the item's body to contain a real
     18-character slice of the question) - one shared word matched anything
     ("where" matched the housing item) and answered the wrong question. */
  const item = seed.contentItems.find((c) => {
    const title = c.title.toLowerCase();
    const hits = qWords.filter((w) => title.includes(w)).length;
    return hits >= 2 || c.bodyMd.toLowerCase().includes(q.slice(0, 18));
  });

  if (!item) {
    // No source, so no answer. "I don't know" is a correct output (PRD 11.6).
    req.status = "not_sure";
    return;
  }

  const [sf] = collectSources(req.id, [
    { kind: "checked_content", name: `Ally checked content, ${cityName}`, url: `https://example.in/ally/checked/${item.id}` },
  ]);

  const conf = rules.computeConfidence({
    fitScore: 0.8, sourceCount: 1, reviewCount: null, verifiedFlagCount: null, unbacked: false,
  });

  req.answer = [{
    text: record?.items[item.id]?.body ?? item.bodyMd,
    source: {
      name: sf.name, date: record?.asOf ?? today,
      confidence: conf.level, confidenceReason: conf.reason, whyRecommended: conf.why,
      openUrl: record?.items[item.id]?.officialLinks[0]?.url ?? item.officialLinks[0]?.url ?? sf.url ?? "#",
    },
  }];
  req.status = "answered";
}

/* ------------------------------------------------- create-chat draft ----- */

/** Stage a question + AI summary for the agree step. The map of notified
 *  locals is shown ONLY after the person agrees to the summary. */
export async function stageChatDraft(question: string, prefs: ChatDraft["prefs"]): Promise<ChatDraft> {
  const uid = actingUserId();
  const cityName = myCityNameOf(uid);
  const p = profile();
  const personality = p.personality
    ? `${p.personality.socialEnergy}, ${p.personality.pace} paced, ${p.personality.initiative} initiative`
    : null;
  const summary = await summarizeQuestion(question, { city: cityName, personality });
  const draft: ChatDraft = { id: id("cd"), question, summary, prefs, createdAt: nowIso() };
  db().chatDrafts[uid] = draft;
  /* PM 2026-12-25: persist the draft STRICTLY and await it (retried) -
     the agree screen /chats/new?draft=... used to read only this lambda's
     memory and called notFound() (a 404) on any other lambda. */
  let marked = false;
  let err: unknown = null;
  for (let attempt = 0; attempt < 3 && !marked; attempt++) {
    try {
      await persist.persistChatDraftStrict(uid, draft);
      marked = true;
    } catch (e) {
      err = e;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (!marked)
    console.error("stageChatDraft: chat_drafts strict write failed 3x:",
      err instanceof Error ? err.message : err);
  return draft;
}

/** The staged draft for the agree screen: in-memory first, then the
 *  persisted chat_drafts row (strict, retried) - a cold lambda must find
 *  it, or the agree GET would 404. */
export async function chatDraftFor(uid: string, draftId: string): Promise<ChatDraft | null> {
  const mem = db().chatDrafts[uid] ?? null;
  if (mem && mem.id === draftId) return mem;
  let err: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await persist.fetchChatDraftStrict(uid, draftId);
    } catch (e) {
      err = e;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (err)
    console.error("chatDraftFor: chat_drafts read failed 4x:", err instanceof Error ? err.message : err);
  return mem;
}

export function chatDraft(): ChatDraft | null {
  return db().chatDrafts[actingUserId()] ?? null;
}

/** The person agreed to the summary: the question goes out now (request
 *  created, locals matched), and the map is the next screen. */
export async function confirmChatDraft(): Promise<AllyRequest | null> {
  const uid = actingUserId();
  let draft = db().chatDrafts[uid] ?? null;
  if (!draft) {
    /* Cold lambda: recover the staged draft from the database. */
    const rows = await persist.fetchChatDraftsForUserStrict(uid).catch(() => [] as Awaited<ReturnType<typeof persist.fetchChatDraftsForUserStrict>>);
    draft = rows[0] ?? null;
    if (draft) db().chatDrafts[uid] = draft;
  }
  if (!draft) return null;
  delete db().chatDrafts[uid];
  void persist.deleteChatDraftStrict(uid, draft.id).catch(() => {});
  const { request } = await createRequest({
    questionText: draft.question,
    kindOverride: "company",
    areaId: draft.prefs.areaId,
    audience: draft.prefs.gender === "women" ? "women_only" : "anyone",
    audienceText: draft.prefs.gender === "men" || draft.prefs.gender === "other" ? draft.prefs.gender : null,
    prefs: draft.prefs,
  });
  request.summary = draft.summary;
  return request;
}

/** The person did NOT agree: the draft is dropped and they go back to the
 *  mic screen to type or speak it again. */
export function dropChatDraft(): void {
  delete db().chatDrafts[actingUserId()];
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
async function buildPicksAsync(
  req: AllyRequest,
  arriveAtMinutes: number,
  /** How many picks the list may hold. CURATION_SIZE everywhere except the
      essentials rail, which curates a deeper pool so "See all" has
      something to show (PM 2026-12-21) - see ESSENTIALS_POOL. */
  size: number = CURATION_SIZE,
): Promise<void> {
  const p = profile();
  const learned = db().learnings.filter((l) => !l.removedByUser).map((l) => l.statement);
  const area = areas.areaById(req.areaId ?? "");
  if (!area) return; /* PM rule: no seeded fallback area - nothing to measure from */

  /* WHERE THIS SEARCH IS RUN FROM. PM 2026-12-20: when the person typed a
     landmark, the places call and the travel times are measured from THE
     LANDMARK, not from the centroid of the area it sits in - two landmarks
     at opposite ends of one area used to produce identical curation, and
     the distances the Picks writer weighs were those to the area's middle.
     The area still decides membership and the radius; only the origin moves.
     A local, discarded with this build: the point is never stored anywhere
     (PRD 10.3, R-05, R-08) - see searchOriginPoint. */
  const origin = (isHomeListRequest(req.id) ? await searchOriginPoint() : null) ?? area.centroid;

  /* Who this person is, from their own profile and their own feedback. It is
     needed BEFORE the fetch, because it decides which kinds of place are
     worth asking about at all. */
  const signals = taste.tasteSignals({
    personality: p.personality,
    interests: currentUser().interests,
    learnings: learned,
    likedPlaces: likedPlaces(),
  });

  /* STATED first, read from the words second. Home's rails name the two
     lists the PM named (2026-12-14); a typed question still has its
     kinds read from its wording, and a question that names none falls
     to the person's own taste. */
  const asked = req.categories ?? categoriesFor(req.questionText);
  const wantedCats = asked.length === 0
    ? taste.defaultCategories(signals)
    : req.widenByTaste
      /* The fixed list, plus whatever this person's own taste, likes and
         learned lines point at. The essentials never widen: a hospital is
         a hospital whatever anyone likes. */
      ? [...new Set([...asked, ...taste.defaultCategories(signals)])]
      : asked;

  /* 1. Fetch, and record every source BEFORE anything is written. */
  const sources = collectSources(req.id, [
    { kind: "google_places", name: PLACES_SOURCE_NAME, url: PLACES_ATTRIBUTION_URL },
    { kind: "ally_records", name: "Ally: what people here said", url: "https://example.in/ally/records" },
    { kind: "profile", name: "How Ally sees you", url: "/settings" },
  ]);
  const placesSource = sources[0];

  /* Events, when the question is about something happening rather than
     somewhere to be. A separate source, recorded separately, and dropped
     entirely when the provider has no key - the product runs with places
     only, which is the PRD's own fallback (PRD 5.7). */
  /* Stated, or read from the words. The keyword test alone meant Home's
     own rails never fetched an event: their wording ("places near me
     that suit how I like to spend time") was never written with this
     regex in mind, so the Events the PM asked for could not appear
     however the data looked (PM 2026-12-14). */
  const wantsEvents = req.wantsEvents
    ?? /\b(event|gig|show|concert|this weekend|happening|to do)\b/
      .test(req.questionText.toLowerCase());
  let eventPicks: Array<{ title: string; startsAt: string; bookingUrl: string }> = [];
  if (wantsEvents) {
    const found = await eventsClient().search({ areaName: area.name, lookaheadDays: EVENTS_LOOKAHEAD_DAYS });
    if (found.events.length > 0) {
      collectSources(req.id, [
        { kind: "web_search", name: EVENTS_SOURCE_NAME, url: null },
      ]);
      eventPicks = found.events.slice(0, 2);
    }
  }

  /* ONE CALL CANNOT REPRESENT SIXTEEN KINDS.
     PM report 2026-12-21: "Troubleshoot why recommendation for HSR layout
     is less". Measured against the live Places API for HSR Layout, the
     Essentials rail asked for 29 Google types in one call capped at 20
     results and got back twenty SHOPS - a DMart, a Zudio, a Decathlon, a
     Skoda showroom - plus one hospital and one bank. No pharmacy, no
     school, no park, no bus stand, no clinic, no salon. Google returns
     the most PROMINENT places across the types asked for, and in a
     retail-dense locality prominence is retail; the quieter essentials
     never reached the ranker to be judged at all.

     This is the same defect the household call already documents a few
     lines below - "Asking for nineteen kinds in ONE call returns the
     twenty most prominent places across all of them" - and it was fixed
     there and nowhere else. A rail with many kinds now asks for them a
     few at a time, so each kind is judged on its own merits rather than
     against a supermarket. A short list is still one call. */
  const groups = categoryGroups(wantedCats);
  /* IN PARALLEL. Sixteen kinds one after another is sixteen round trips on
     a screen that must not wait on the network (PM 2026-12-16: "User Login
     takes > 30 seconds"); together they cost one. */
  const fetched = await Promise.all(groups.map((group) => placesClient().searchNearby({
    centre: origin,
    radiusM: req.radiusKm * 1000,
    includedTypes: group,
    maxResultCount: groups.length === 1 ? 20 : PER_GROUP_RESULTS,
  })));
  /* Merged in the order the kinds were asked for, first sighting wins, so a
     place that answers two kinds is one candidate and not two. */
  const seenIds = new Set<string>();
  let candidates: (typeof fetched)[number]["places"] = [];
  for (const got of fetched) {
    for (const place of got.places) {
      if (seenIds.has(place.id)) continue;
      seenIds.add(place.id);
      candidates.push(place);
    }
  }

  /* A HOUSEHOLD NEED GETS ITS OWN LOOK.
     PM 2026-12-14: "IF USER MOVED IN WITH PET ... THE CURATION
     RECOMMENDATION SHOULD INCLUDE PET RELATED STORES, CLINICS OR
     PLACES IF THEY EXIST WITHIN THE SELECTED AREA."

     Asking for nineteen kinds in ONE call returns the twenty most
     prominent places across all of them - and a vet never outranks a
     bus stand or a teaching hospital, so the pet shop that does exist
     a kilometre away was never in the list to be ranked. Measured
     against the live API: the pet types were being sent and nought
     came back. The household's own kinds are fetched separately, so
     they are judged on their own merits and "if they exist" stays the
     Places call's answer rather than Ally's promise. */
  /* ONLY WHAT THE RAIL DOES NOT ALREADY ASK FOR. The first cut of this
     filtered against every household category, which includes pharmacy,
     hospital, clinic, park and school - all of them general essentials
     too - so the "own" call asked for seven kinds and the vet lost the
     same prominence contest a second time. The request now carries
     exactly the niche kinds. */
  const householdCats = req.nicheCategories ?? [];
  if (householdCats.length > 0) {
    const theirs = await placesClient().searchNearby({
      centre: origin,
      radiusM: req.radiusKm * 1000,
      includedTypes: householdCats,
      maxResultCount: 10,
    });
    const seen = new Set(candidates.map((c) => c.id));
    candidates = [...candidates, ...theirs.places.filter((p) => !seen.has(p.id))];
  }

  if (candidates.length === 0) {
    candidates = (await placesClient().searchNearby({
      centre: origin, radiusM: req.radiusKm * 1000, includedTypes: ["cafe"], maxResultCount: 20,
    })).places;
  }

  /* 2. The hard filters, and only these (R-13). */
  candidates = rules.stripAbsoluteNos(
    candidates.map((c) => ({ ...c, name: c.displayName })),
    p.absoluteNos,
  ) as typeof candidates;
  /* A place the person CROSSED OUT never comes back (PM 2026-12-13: "An
     item which was once crossed out will never be displayed to user in
     recommened curation again"). A hard filter, beside the absolute-nos
     one and for the same reason: it is a thing the person decided, not a
     preference to be weighed, so it is applied in code and never reaches
     the ranker (R-13, constitution 6). */
  const hidden = new Set(db().hiddenPlaceIds);
  candidates = candidates.filter((c) => !hidden.has(c.id));
  /* ONE RAIL EACH. PM 2026-12-14: "Same recommendation eg park name
     cant be part of Essentials, You might like to explore these and
     events. It can be part of only 1 of these 3." A hard filter,
     beside the crossed-out one and for the same reason: it is a
     decision about what the person sees, not a preference to weigh,
     so it never reaches the ranker (R-13, constitution 6). */
  const alreadyShown = new Set(req.excludePlaceIds ?? []);
  candidates = candidates.filter((c) => !alreadyShown.has(c.id));
  /* HEALTH IS ESSENTIAL, NEVER EXPLORE. PM 2026-12-16: "Hospitals, clinics,
     health related stores, mental health related centers are essentials -
     why are they listed under explore?" The explore rail widens by taste
     (and niche kinds like "store"/"community centre"), so a health place
     CAN be returned by that call; its own types still say hospital/doctor/
     pharmacy/medical_lab, which map to ESSENTIAL categories. A place belongs
     to ONE rail, and that is decided by what the place IS, in code - so a
     non-essential request drops every candidate that maps to an essential
     category. A request that itself asks for essentials (the Essentials
     rail, or a typed "dentist near me") is untouched. */
  const asksEssential = asked.some((c) => (rules.ESSENTIAL_CATEGORIES as readonly string[]).includes(c));
  if (!asksEssential) {
    const essentialSet = new Set(rules.ESSENTIAL_CATEGORIES);
    candidates = candidates.filter(
      (c) => !categoriesOfPlace(c).some((cat) => essentialSet.has(cat)),
    );
  }

  /* Everything the client returned, so nothing outside it can be shown. */
  db().candidateIds[req.id] = candidates.map((c) => c.id);

  const weekday = new Date().getDay();
  /* IS THIS A QUESTION ABOUT NOW, OR ABOUT THE NEIGHBOURHOOD?
     PM 2026-12-21: "where can I get a coffee now?" should mind the clock;
     "where can I find coffee?" and "where can I find the best burgers?"
     should not. The ASKING decides, not the screen it arrived on - Home's
     three rails ask nothing, so they are never about now, and a typed
     question is about now only when its own words say so
     (rules.asksAboutNow, a fixed rule in code - constitution 6). */
  const browsing = isHomeListRequest(req.id) || !rules.asksAboutNow(req.questionText);
  const kept: Array<{
    result: (typeof candidates)[number]; note?: string; distanceM: number;
    qualities: string[]; shutNow: boolean;
    /* Set once the area registry has been consulted: nearer to another
       area's centroid than to this one's, and more than
       rules.AREA_BELONGS_KM from it. Ranked below this area's own, and
       never dropped for it (PM decision 2026-12-21). */
    outsideArea?: boolean;
  }> = [];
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
    /* CLOSED RIGHT NOW IS NOT A REASON TO HIDE A PLACE, UNLESS THEY ASKED
       ABOUT NOW.
       PM report 2026-12-21, with the screenshot: one card in Essentials,
       one in You might like to explore these. Measured against the live
       Places payload for HSR Layout, the whole of the difference was
       this line - of the twenty essentials fetched, nineteen were dropped
       as "closed_that_day" and the single survivor was the 24-hour
       hospital. At 10am it keeps ten of twenty; after midnight, one.

       The rails are not an outing. A grocery that opens at nine is still
       the grocery of the neighbourhood at two in the morning, and the
       standing rule is that curation must NEVER vanish (PM 2026-12-17).
       R-13's hard filters are what the person DECIDED - their absolute
       nos, what they crossed out, one rail each - and the clock is not
       one of them. So on a browsing rail a shut place is carried and
       ranked below the open ones; distance and budget stay hard, because
       those do not change while they read. */
    const shutNow = !fit.ok
      && (fit.reason === "closed_that_day" || fit.reason === "closes_too_soon");
    if (!fit.ok && !(browsing && shutNow)) continue;
    /* Facts from the API payload; qualities from Ally's own records, kept
       separate so each is cited to the right source. */
    kept.push({
      result: c, note: fit.ok ? fit.note : undefined, distanceM: c.distanceM,
      qualities: c.qualities.length > 0 ? c.qualities : allyQualitiesFor(c.id),
      shutNow,
    });
  }

  /* PM 2026-12-14, verbatim: "Verify whether these places belong to the
     attached area in Sairang >>>>>". The 5 km radius around an area's
     centroid reaches into neighbouring localities, and those must not be
     shown as picks OF this area. A place belongs to the attached area when
     the nearest area to the place's OWN coordinates is that area
     (areaNearest, the same resolver the map pin uses). When the area
     registry is too thin to verify anybody, areaNearest answers null for
     every candidate and the radius-based list stands, so a sparse
     registry never empties the rail. */
  const attachedAreaId = req.areaId ?? "";
  /* NEAREST, OR NEAR ENOUGH. The nearest-area test alone is a Voronoi
     cell whose size is an accident of how many areas the registry holds
     - see rules.AREA_BELONGS_KM for the measurement that forced this. */
  /* NEAREST, or NEAR ENOUGH. The nearest-area test alone is a Voronoi
     cell whose size is an accident of how many areas the registry holds
     - see rules.AREA_BELONGS_KM for the measurement that forced this. */
  const nearestIsThis = (k: (typeof kept)[number]) =>
    areaNearest(k.result.location)?.id === attachedAreaId;
  for (const k of kept) {
    k.outsideArea = !(
      nearestIsThis(k)
      || rules.metresBetween(k.result.location, area.centroid)
           <= rules.AREA_BELONGS_KM * 1000
    );
  }
  const members = kept.filter((k) => !k.outsideArea);
  /* ALL-OR-NOTHING WAS THE DEFECT (PM 2026-12-21: "Troubleshoot why no
     places such as cafes, eateries etc are displayed in non essentials").
     The rule above only ever stepped aside when NOBODY was a member; one
     member was enough to discard everybody else.

     Measured against the live Places API for KR Puram, Bengaluru: of 43
     candidates, exactly TWO were nearest to KR Puram's own centroid - a
     park and a gym - so forty-one were thrown away, every cafe and
     eatery among them. The rail rendered two cards: a cinema and a
     convention centre.

     "Nearest centroid" is a Voronoi cell, and Bengaluru's live registry
     has 298 areas, so that cell is a few hundred metres across while the
     search radius is five kilometres. Almost everything a person can
     walk to from KR Puram is nearer to some OTHER area's centroid. The
     rule was written for Sairang, where the registry is sparse and the
     cell is most of the locality.

     So membership stays, as a PREFERENCE: when the area has enough of
     its own to fill the rail they are the rail, exactly as the PM asked.
     When it has not, the rest follow behind them rather than being
     deleted - ranked below, never above, so a neighbouring locality's
     cafe can never outrank one of this area's own. */
  /* NOTHING IS DISCARDED FOR BEING NEXT DOOR.
     
     PM decision 2026-12-21, asked directly - when an area has only one
     or two places of its own, should the rail show just those, or fill
     up with nearby places from the next locality? - "fill up with
     nearby places from the next locality".
     
     This SUPERSEDES the 2026-12-14 rule ("Verify whether these places
     belong to the attached area in Sairang") as a hard filter. It
     survives as the ranking: this area's own come first, always, and
     the neighbours fill what is left rather than the rail going short.
     
     What forced the question: the filter was all-or-nothing, and
     "everything when nobody matches, only the matches otherwise" is
     both non-monotonic (widen what counts as a match and the rail can
     SHRINK) and unstable across two builds of the same rail - it reads
     the candidate set, which differs a little each time, so a card
     present before a like was missing after it. Measured at KR Puram:
     two of 43 candidates were nearest to its centroid and forty-one
     were deleted, every cafe among them. With nothing discarded there
     is no gate left to flip. */
  const verified = kept;
  /* Remember when the filter actually REMOVED candidates. Marking a
     request whose filter bit on nothing wrongly suppresses the
     vanish-backfill below for every later, merely thinner rebuild
     (PM 2026-12-18: liking/disliking several cards made the rails lose
     them). */
  /* Nothing is removed any more, so this never marks. The set stays
     (and stays cleared) because the vanish-backfill below reads it. */
  areaFilteredRequests.delete(req.id);

  /* 3. Travel time from the area being searched, one batched call. */
  const travel = await routesClient().travelTimes({
    origin: origin,
    destinations: verified.map((k) => ({
      id: k.result.id,
      lat: k.result.location.lat,
      lng: k.result.location.lng,
      straightLineM: k.distanceM,
    })),
  });
  const secondsFor = new Map(travel.results.map((r) => [r.id, r.seconds]));
  /* 4. Rank on who this person is and what they have liked. */
  const scored = verified.map((k) => {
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
    /* WHY THIS ONE IS HERE, in her own terms (PM 2026-12-14): the
       interest or the household need that asked for it, or - for the
       obvious ones nobody says out loud - the need it answers. Ally's
       own category names, not Google's, so the table reads them. */
    const matched = categoriesOfPlace(k.result);
    const whyAsked = rules.whyRecommended({
      matched, interestTags: interestTags(), householdTags: householdTags(),
    });
    return { ...k, fit: fit.score, because: fit.because, against: fit.against, whyAsked, matched };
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
  /* AI call 5, the Picks writer (HLD section 8), at its fixed step: the
     app server starts it here and it starts nothing itself (rule 9). The
     list it receives is ALREADY fetched, filtered and measured by code -
     the area decided where to look, the hard filters have run, and
     taste.fitFor has put them in Ally's own order. The model only decides
     which of the survivors this person would actually want first (PM
     2026-12-10). Every number beside a pick is still substituted below
     from the payload, and the reason is still written by writeReason
     under rejectModelFacts. Without a key, or on any failure, the order
     it was handed stands, so this can only ever reorder. */
  const ranked = await rankPicks(
    scored.map((k) => ({
      id: k.result.id,
      name: k.result.displayName,
      categories: k.result.categories,
      qualities: k.qualities,
      /* Straight from the Places payload - the same values taste.fitFor
         scores on, and the same ones substituted into the pick below. */
      distanceM: k.distanceM,
      rating: k.result.rating,
      reviewCount: k.result.userRatingCount,
      priceMinor: k.result.priceLevelMinor,
    })),
    {
      question: req.questionText,
      /* The stored personality is three axes, not a sentence; it is named
         rather than stringified so the prompt reads as English. */
      personality: p.personality
        ? `${p.personality.socialEnergy}, ${p.personality.pace} paced, ${p.personality.initiative} initiative`
        : null,
      /* HER OWN WORDS ABOUT WHAT SHE LIKES, not only what she likes
         about her home town. PM 2026-12-14: "AI MUST READ PROFILE AND
         DECIDE WHAT TO RECOMMEND FROM THE RESULTS RETURNED FROM API."
         users.interests is filled from native_place_likes alone, so the
         ranker was told she liked "greenery and the quiet" and never
         that she paints, dances or drinks green tea - the very answers
         the PM asked it to read. The closed interest tags steer WHAT IS
         FETCHED; these are the sentences that steer WHICH of them is
         worth showing her. */
      interests: [...new Set([...currentUser().interests, ...statedLikes()])],
      learnings: learned,
      likedQualities: Object.keys(signals.qualities).filter((q) => (signals.qualities[q] ?? 0) > 0),
      /* The rest of the profile that bears on where someone wants to be.
         absoluteNos is NOT passed: it is a hard filter that has already
         run above (R-13), and handing it to a ranker would turn a rule
         into a preference. Gender and age are not passed either, and
         never will be (constitution 3). */
      vegetarian: p.food?.vegetarian ?? null,
      drinks: p.food?.drinks ?? "",
      budgetMinor: req.budgetMinor ?? p.budgetDefaultMinor,
      movedWith: p.movedWith,
      stayLength: p.stayLength,
    },
  );
  const byId = new Map(scored.map((k) => [k.result.id, k]));
  const ordered = ranked.order.map((id) => byId.get(id)!).filter(Boolean);
  /* THIS AREA'S OWN FIRST, then open before shut, and nothing dropped
     for either. Array.prototype.sort is stable, so the model's ranking
     survives WITHIN each group; this only decides which group leads.
     So a neighbouring locality's cafe can never outrank one that is
     actually in the area asked for, and a rail that used to empty after
     midnight shows what it shows at noon, in the same order. */
  const groupOf = (k: (typeof ordered)[number]) =>
    (k.outsideArea ? 2 : 0) + (k.shutNow ? 1 : 0);
  const inModelOrder = [...ordered].sort((x, y) => groupOf(x) - groupOf(y));
  /* The model returns the ones it judged worth showing. When a deeper pool
     is asked for than the model named - the essentials rail - the verified
     candidates it left out follow, in Ally's own order (this area first,
     open before shut). They are never in the first five: those are the
     model's own top five, exactly as before. */
  const pool = size > inModelOrder.length
    ? [...inModelOrder, ...[...scored]
        .filter((k) => !inModelOrder.some((m) => m.result.id === k.result.id))
        .sort((x, y) => groupOf(x) - groupOf(y) || x.distanceM - y.distanceM)]
    : inModelOrder;
  let top = pool.slice(0, size);

  /* A HOUSEHOLD NEED IS KEPT, not left to the ranking.
     PM 2026-12-14: "THE CURATION RECOMMENDATION SHOULD INCLUDE PET
     RELATED STORES, CLINICS OR PLACES IF THEY EXIST WITHIN THE SELECTED
     AREA." Measured against the live API: a vet in the right area, open
     round the clock, was fetched and verified and then came seventh - a
     supermarket and a college outrank it on every general signal, and
     "should include" is not "should be considered". When the household
     asked for a kind and one of that kind survived every filter, the
     best of them takes the last slot. Still only what EXISTS: nothing
     is added when the search found none. */
  if (householdCats.length > 0 && top.length >= CURATION_SIZE) {
    const wanted = new Set(householdCats.flatMap((c) => placesTypes([c])));
    const isTheirs = (k: typeof scored[number]) =>
      (k.result.categories ?? []).some((c: string) => wanted.has(c));
    if (!top.some(isTheirs)) {
      /* `scored`, not the model's ordering: rankPicks returns the ids it
         chose to order, so a candidate it left out is absent from
         inModelOrder entirely - which is exactly what happened to the
         vet. Every verified candidate is eligible for the kept slot. */
      const best = inModelOrder.find(isTheirs) ?? scored.find(isTheirs);
      /* The kept slot is the FIFTH - the last one on screen before "See
         all" - whatever the pool's depth; the rest of the pool follows. */
      if (best) top = [...top.slice(0, CURATION_SIZE - 1), best, ...top.slice(CURATION_SIZE)];
    }
  }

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
      /* And why it was looked for at all, when the fit alone has
         nothing to say (PM 2026-12-14: "we should mention the reason
         ... not just only a partial match, because that doesn't give
         any value"). */
      /* THE MODEL'S OWN REASON FIRST. PM 2026-12-14: "AI model needs to
         provide reasoning because AI model decides on recommendation."
         It chose the order, so its sentence is the one shown; the fixed
         line in rules.ts answers when there is no key, or when what it
         wrote carried a figure and was dropped. */
      /* The model's sentence is DISPLAYED, so it is fact-checked like the
         reason beside it. rejectModelFacts guarded `reason` - which is
         code-written and safe anyway - and never this, the one line on
         the card the model actually writes (PM 2026-12-20). A figure in
         it is a fact Ally cannot trace (constitution 1), and the fixed
         line from rules.whyRecommended answers instead.

         AN ESSENTIAL TAKES THE FIXED LINE FIRST. PM 2026-12-20: "for
         essentials such as hospitals, pharmacy, schools, grocery store
         ... we can provide generic reasons as they satisfy basic human
         need. User does not need to explicitly state that he likes
         hospitals." There is no judgement to make about a hospital - the
         need IS the reason - so the model has nothing to add and every
         chance to invent a preference nobody stated, which is how a
         fairground came to be recommended "because you moved with a
         pet". A property of the CATEGORY, so it lives in code, like the
         list-question rule it resembles. */
      whyAsked: k.matched.some((c) => rules.ESSENTIAL_CATEGORIES.includes(c))
        ? (k.whyAsked ?? modelWhy(ranked.why.get(k.result.id)))
        : (modelWhy(ranked.why.get(k.result.id)) ?? k.whyAsked),
    });

    /* PM 2026-12-16: a reason that fails the fact check must not kill the
       whole build (the uncaught throw emptied every rail on the
       feedback-triggered rebuild - "all the recommendations vanish").
       The pick keeps a safe fixed line instead; the final checker still
       audits what ships. */
    const rawReason = writeReason({ name: k.result.displayName, qualities: k.qualities }, wantsQuiet);
    let reason = rawReason;
    try { rejectModelFacts(rawReason); } catch { reason = "close to you"; }

    const source: Source & { sourceRef?: string } = {
      sourceRef: placesSource.sourceRef,
      name: placesSource.name,
      date: seed.TODAY(),
      confidence: conf.level,
      confidenceReason: conf.reason,
      whyRecommended: conf.why,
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
      /* Place-keyed, like the thumbs: a rebuild renumbers pick ids, and a
         bookmark must survive it (PM report 2026-12-15). */
      saved: isSavedPick(`pk-${req.id}-${i}`),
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
     link on the original site - Ally copies no listing (PRD 6.4). */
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
/** The first area of the ACTIVE city's live list - the curation
 *  dropdown's default when the person has not chosen anything yet
 *  (2026-12-15: the Curation dropdown defaults to the first area and
 *  curation runs for it by default). An empty list (fetch failed,
 *  unknown city) invents nothing: "" and the honest empty state. */
function firstAreaId(): string {
  return areas.areasSnapshot()[0]?.id ?? "";
}

/** A stored area id, healed against the name stored beside it, and
 *  REPAIRED on the record so it only ever has to heal once.
 *
 *  PM 2026-12-20: an area's id depends on which source answered that
 *  fetch (Overpass -> area-osm-<id>, Google -> area-g-<name>), and the
 *  mirrors fail routinely, so a stored id can stop resolving between one
 *  render and the next. areas.ts heals an id it has SEEN this process;
 *  this heals one it has not, which is the case after a restart.
 *
 *  Writing the repaired id back matters: the id is the cache key for the
 *  home rails and the key half of every stored reference, so leaving a
 *  dead one in place would make it heal again on every read. */
function healArea(
  holder: { id: string | null; name: string | null },
  write: (id: string | null, name: string | null) => void,
): string | null {
  if (!holder.id) return null;
  const found = areas.areaByIdOrName(holder.id, holder.name);
  if (!found) return holder.id;
  if (found.id !== holder.id || found.name !== holder.name) write(found.id, found.name);
  return found.id;
}

/** The area the housing corner anchors on, healed. */
export function anchorAreaId(): string | null {
  const me = currentUser();
  return healArea(
    { id: me.anchorAreaId, name: me.anchorAreaName },
    (id, name) => { me.anchorAreaId = id; me.anchorAreaName = name; },
  );
}

/** The person's home area, healed. */
export function homeAreaId(): string | null {
  const me = currentUser();
  return healArea(
    { id: me.homeAreaId, name: me.homeAreaName },
    (id, name) => { me.homeAreaId = id; me.homeAreaName = name; },
  );
}

export function searchAreaId(): string {
  /* PM rule 2026-12-03 ("no test data"): no SEEDED default area. The
     fallback chain is the person's own home area first, then - only when
     they have none - the first area of the city's LIVE list, which is real
     data and is what the Curation dropdown selects by default (2026-12-15).
     A person who has chosen nothing and whose city list is empty gets
     none, never an invented one. */
  const me = currentUser();
  /* A landmark or a shared position that could NOT be placed falls back
     to nothing, never to a default. Falling back would curate an area
     while the screen still said "Tibet Road" - Ally answering a question
     the person did not ask and labelling it with one they did not pick
     (PM 2026-12-14). The screen says it could not place it instead. */
  if ((me.searchOrigin === "landmark" || me.searchOrigin === "position") && !me.searchAreaId)
    return "";
  /* Healed, and repaired in place - a dead id here is the difference
     between curation and an empty rail (PM 2026-12-20). */
  const healed = healArea(
    { id: me.searchAreaId, name: me.searchAreaName },
    (id, name) => { me.searchAreaId = id; me.searchAreaName = name; },
  );
  return healed ?? (homeAreaId() || firstAreaId() || "");
}

/** The longest a landmark label may be. Long enough for "Yelahanka New Town
    bus stand", short enough that it cannot carry an address. */
export const SEARCH_LANDMARK_MAX = 80;

/**
 * The nearest landmark, as the person typed it (item 45).
 *
 * A LABEL. Ally has no coordinate for free text, so this never moves a stated
 * distance - distances stay measured from the area's centroid, which is a
 * figure Ally can actually source (PRD 8.1). It refines what the person means
 * and is what the map pin is captioned with.
 */
export function setSearchLandmark(text: string | null): void {
  const t = (text ?? "").trim().slice(0, SEARCH_LANDMARK_MAX);
  currentUser().searchLandmark = t.length > 0 ? t : null;
}

/* THE THREE WAYS TO SAY WHERE, AND ONLY ONE AT A TIME.
   PM 2026-12-14: "At any time, user do any of the 3 - select area from
   dropdown or enter landmark or select so that browser fetches current
   location. If user selects landmark, then current location (if
   fetched) should be reset. If user selects current location then area
   dropdown must default to not selected, and landmark value entered
   must be removed from the textbox."

   All three end in the same place - an area id that curation runs on -
   so what has to be tracked is which one the person used, and the other
   two are cleared. */

/** A typed landmark, already resolved to one of the city's areas. The
 *  area drives curation; the dropdown still shows nothing chosen,
 *  because the person did not choose from it. */
/* Every "where" gesture carries a sequence number; a setter whose seq is not
   newer than the last applied one is a STALE action (e.g. a slow
   geolocation resolving after the person already picked from the dropdown)
   and is ignored - it must not steal the origin and reset the dropdown
   (PM report 2026-12-16, Nuna). */
function applySearchSeq(me: ReturnType<typeof currentUser>, seq?: number): boolean {
  if (seq !== undefined && seq <= (me.searchSeq ?? 0)) return false;
  me.searchSeq = seq ?? (me.searchSeq ?? 0) + 1;
  return true;
}

export function setSearchFromLandmark(text: string, areaId: string | null, seq?: number): void {
  const me = currentUser();
  const t = text.trim().slice(0, SEARCH_LANDMARK_MAX);
  /* PM report 2026-12-16: an EMPTY clear arriving while the origin is a
     dropdown pick must not undo it - the landmark box's blur can fire as
     focus moves to the dropdown, and that stale submit can reach the
     server after the area action. The pick stands. */
  /* PM 2026-12-27: an EMPTY landmark submit must NEVER touch the area/origin,
     whatever the current origin is - only the label clears. The old guard
     checked origin === "area", so a blur-clear racing a dropdown pick could
     land first with the newest seq and wipe the just-picked area: the page
     then rendered the old area with empty rails and the loader never
     cleared. (A deliberate clear after a RESOLVED landmark keeps the area -
     the area is where the person is; the box is only a label.) */
  if (t.length === 0 && areaId === null && me.searchAreaId) {
    me.searchLandmark = null;
    return;
  }
  if (!applySearchSeq(me, seq)) return;
  forgetHeldOriginPoints();
  me.searchLandmark = t.length > 0 ? t : null;
  me.searchOrigin = t.length > 0 ? "landmark" : null;
  me.searchAreaId = areaId;
  /* The NAME beside the id, so a dead id heals after a restart
     (PM 2026-12-20) - see types.ts. */
  me.searchAreaName = areaId ? areas.areaById(areaId)?.name ?? null : null;
  /* Constitutional audit 2026-12-16: the "where" gesture is stored in the
     database with its date-time. */
  persist.mirror(() => persist.persistSearchEvent(
    me.id, me.searchOrigin ?? "cleared", areaId, me.searchLandmark, nowIso(), me.searchSeq));
  refreshForYou();
}

/** The browser's position, resolved to an area. Clears the landmark box
 *  and leaves the dropdown unset. */
/** True when the gesture was applied. A STALE one - a slow geolocation
 *  resolving after the person already picked an area, the case the seq
 *  guard exists for (PM report 2026-12-16) - answers false, and the caller
 *  must then not file its coordinate as the search origin either. Without
 *  that the guard stopped the stale gesture from stealing the ORIGIN while
 *  letting it steal the POINT, so the next rebuild searched from a place
 *  the person had already left. */
export function setSearchFromPosition(areaId: string | null, seq?: number): boolean {
  const me = currentUser();
  if (!applySearchSeq(me, seq)) return false;
  forgetHeldOriginPoints();
  me.searchLandmark = null;
  me.searchOrigin = areaId ? "position" : null;
  me.searchAreaId = areaId;
  /* The NAME beside the id, so a dead id heals after a restart
     (PM 2026-12-20) - see types.ts. */
  me.searchAreaName = areaId ? areas.areaById(areaId)?.name ?? null : null;
  persist.mirror(() => persist.persistSearchEvent(
    me.id, me.searchOrigin ?? "cleared", areaId, null, nowIso(), me.searchSeq));
  refreshForYou();
  return true;
}

/** What the AREA DROPDOWN shows. Empty unless the person actually picked
 *  from it - a landmark or a position sets an area to curate on, but
 *  neither is a choice made in that control, and showing one there would
 *  claim they had picked it. */
export function selectedAreaId(): string {
  const me = currentUser();
  /* PM 2026-12-14 (reaffirmed 2026-12-16): a landmark or a shared position
     is NOT a pick from this control, so the dropdown shows "Choose an area"
     while curation runs on the resolved area. A DROPDOWN pick is retained:
     it sets origin "area" and the seq guard (searchSeq) stops any stale
     landmark/position action from stealing the origin afterwards. */
  if (me.searchOrigin === "landmark" || me.searchOrigin === "position") return "";
  return me.searchAreaId ?? (me.homeAreaId || firstAreaId() || "");
}

/** Every category any household tag can ask for, so a rail can tell its
 *  own fixed list apart from what the household added. */
const HOUSEHOLD_ALL = new Set([
  ...Object.values(rules.HOUSEHOLD_ESSENTIALS).flat(),
  ...Object.values(rules.HOUSEHOLD_EXPLORE).flat(),
]);

/** Google's types back to Ally's own category names, so a reason can be
 *  looked up by the words the rules are written in. */
function allyCategoriesOf(googleTypes: readonly string[]): string[] {
  const want = new Set(googleTypes);
  return ALLY_CATEGORIES.filter((c) => placesTypes([c]).some((t) => want.has(t)));
}

/** A place's Ally categories: from its Google types, plus the name net
 *  for grocery chains Google types only as a mall/store (PM 2026-12-16). */
function categoriesOfPlace(c: { categories?: readonly string[]; displayName?: string }): string[] {
  const cats = allyCategoriesOf(c.categories ?? []);
  if (c.displayName && rules.isGroceryStoreName(c.displayName) && !cats.includes("grocery")) {
    cats.push("grocery");
  }
  return cats;
}

/** The kinds an added list asks for that the rail's own list does not -
 *  the only ones worth a separate call. */
function nicheOf(base: string[], added: string[]): string[] {
  const have = new Set(base);
  return [...new Set(added.filter((c) => !have.has(c)))];
}

/** What she SAID she likes or does, in her own words: what she is
 *  passionate about, how she spends a weekend, a free evening. Split the
 *  way native_place_likes is, so "sketching, painting and stitching"
 *  reads as three things rather than one long phrase. */
function statedLikes(): string[] {
  const a = onboardingAnswersOf(actingUserId());
  const raw = ["passion", "free_time", "weekends"]
    .map((k) => a[k]?.value ?? "")
    .filter(Boolean)
    .join(", ");
  return raw
    .split(/,| and | & |;|\|/i)
    .map((x) => x.trim().replace(/\.$/, ""))
    .filter((x) => x.length > 1 && x.length <= 60);
}

/** The interest tags the review read from what she said she likes. */
function interestTags(): string[] {
  const raw = onboardingAnswersOf(actingUserId())?.interest_places?.value ?? "";
  return raw.split(" | ").map((t) => t.trim()).filter(Boolean);
}

/** The household tags the review read from their own words. */
function householdTags(): string[] {
  const raw = onboardingAnswersOf(actingUserId())?.household_needs?.value ?? "";
  return raw.split(" | ").map((t) => t.trim()).filter(Boolean);
}

/** How far out to search, from how the person said where.
 *  PM 2026-12-14: a landmark or a shared position searches 10 km; an
 *  area stays a neighbourhood. */
export function searchRadiusKm(): number {
  const o = currentUser().searchOrigin;
  return o === "landmark" || o === "position"
    ? rules.LANDMARK_RADIUS_KM
    : rules.NEARBY_RADIUS_KM;
}

/** Which control set the search, for the screen to label honestly. */
export function searchOrigin(): "area" | "landmark" | "position" | null {
  return currentUser().searchOrigin ?? null;
}

/** null means "use my home area". */
export function setSearchArea(areaId: string | null, seq?: number): void {
  /* A landmark belongs to the area it was typed for. Keeping it across a
     change would caption the new area with the old one's landmark.
     PM 2026-12-14: picking from the dropdown is one of the three ways to
     say where, so it clears the other two outright - not only when the
     area id happens to differ. */
  const me = currentUser();
  if (!applySearchSeq(me, seq)) return;
  forgetHeldOriginPoints();
  me.searchLandmark = null;
  me.searchOrigin = areaId ? "area" : null;
  me.searchAreaId = areaId;
  /* The NAME beside the id, so a dead id heals after a restart
     (PM 2026-12-20) - see types.ts. */
  me.searchAreaName = areaId ? areas.areaById(areaId)?.name ?? null : null;
  persist.mirror(() => persist.persistSearchEvent(
    me.id, me.searchOrigin ?? "cleared", areaId, null, nowIso(), me.searchSeq));
  /* The two home lists are area-scoped, so they are rebuilt rather than
     relabelled: a pick's distance has to stay true to the area it was found
     in (PRD 8.1). */
  refreshForYou();
}

/** The feedback ledger, for tests: every like and dislike with the
 *  moment it happened (PM 2026-12-14). */
export function feedbackForTests(): Array<{ pickId: string; action: string; at: string }> {
  return db().feedback.map((f) => ({ pickId: f.pickId, action: f.action, at: f.at }));
}

export function isLiked(pickId: string): boolean {
  if (db().likedPickIds.includes(pickId)) return true;
  /* ...or the same PLACE was liked under an earlier pick row. The ids
     are positional ("...-0", "...-1"), so a rebuilt list renumbers the
     same places and a like would otherwise vanish from a card the
     person is still looking at (PM 2026-12-14). */
  const pk = db().requests.flatMap((r) => r.picks).find((p) => p.id === pickId);
  if (!pk?.placeId) return false;
  return db().likedSnapshots.some((s) => s.placeId === pk.placeId);
}

/** Crossing a recommendation out, for good.
 *
 *  PM 2026-12-13: "Provide option to user to cross out or delete the
 *  recommended item" and "An item which was once crossed out will never
 *  be displayed to user in recommened curation again."
 *
 *  By PLACE, not by pick, because a pick id is rebuilt every time the
 *  curated list is: hiding one would hide nothing tomorrow. It also
 *  records the crossing-out as feedback, so the Picks writer learns from
 *  it rather than only being blocked by it - the person said no to this
 *  place, and that is worth more than one empty slot.
 */
export function hidePlace(placeId: string, pickId?: string): void {
  if (!placeId) return;
  if (!db().hiddenPlaceIds.includes(placeId)) db().hiddenPlaceIds.push(placeId);
  /* PM 2026-12-27: persist the cross-out STRICTLY (awaited by mirrorIdle in
     the action) - it was memory-only, so a cold lambda showed the place
     again. */
  persist.mirror(async () => {
    let ok = false, err: unknown = null;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      try { await persist.persistHiddenPlaceStrict(actingUserId(), placeId); ok = true; }
      catch (e) { err = e; await new Promise((r) => setTimeout(r, 400)); }
    }
    if (!ok) console.error("hidePlace: hidden_places strict write failed 3x:", err instanceof Error ? err.message : err);
  });
  if (pickId) recordFeedback(pickId, "not_for_me", null);
  /* The lists are rebuilt rather than filtered in place: a pick's
     distance has to stay true to the list it was measured for. */
  refreshForYou();
}

/** Already a rhythm entry. Matched on the PLACE, not the title: two
 *  places can share a name and a title can be edited (PM 2026-12-08). */
export function isInRhythm(placeId: string): boolean {
  return !!placeId && rhythm().some((s) => s.placeId === placeId);
}

export function isHiddenPlace(placeId: string): boolean {
  return db().hiddenPlaceIds.includes(placeId);
}

/** The other half of the same answer (PM rule 2026-12-10: a recommendation
 *  can be liked OR disliked, and once either is given it STAYS on the card).
 *  Read from the feedback ledger rather than a second list, so a dislike is
 *  the same recorded event the Picks writer already learns from. */
/** The pick row behind an id, if it is still on a list. Pick ids are
 *  positional ("pk-<request>-<rank>"), so a rebuilt list renumbers the
 *  same places and the OLD id finds no row - which is why every
 *  like/dislike/save read below falls back to the PLACE. */
function pickRow(pickId: string): Pick | undefined {
  return db().requests.flatMap((r) => r.picks).find((p) => p.id === pickId);
}

/** The other half of the same answer (PM rule 2026-12-10: a recommendation
 *  can be liked OR disliked, and once either is given it STAYS on the card).
 *  Read from the feedback ledger rather than a second list, so a dislike is
 *  the same recorded event the Picks writer already learns from.
 *
 *  Matched by PLACE as well as by pick id (PM report 2026-12-15: disliking
 *  one item then another made the first dislike vanish, because the like
 *  in between rebuilt the list and renumbered the ids). */
export function isDisliked(pickId: string): boolean {
  const pk = pickRow(pickId);
  /* LATEST WINS, exactly as isSavedPick does below.
   *
   * This used to be a bare `.some(action === "not_for_me")`, which was safe
   * only because recording a like DELETES the opposite row in memory. Now
   * that the persisted ledger is replayed on hydration (feedbackLedger.ts),
   * an old not_for_me row survives alongside the undislike that cancelled
   * it - and "any match" would bring back a dislike the person had taken
   * off an hour earlier. pick_feedback is append-only: the newest row for
   * this pick, or for this PLACE when a rebuild renumbered the list, is the
   * current answer. */
  const latest = db().feedback.find((f) =>
    (f.action === "not_for_me" || f.action === "undislike") &&
    (f.pickId === pickId || (pk?.placeId != null && f.placeId === pk.placeId)));
  return latest?.action === "not_for_me";
}

/** Whether this pick is bookmarked. The pick id first; when a rebuild has
 *  renumbered the list, the newest save/unsave for the same PLACE in the
 *  append-only ledger decides (PM report 2026-12-15: bookmarking a second
 *  item must not remove the first). */
export function isSavedPick(pickId: string): boolean {
  if (db().savedPickIds.includes(pickId)) return true;
  const pk = pickRow(pickId);
  if (!pk || pk.placeId == null) return false;
  const latest = db().feedback.find((f) =>
    (f.action === "save" || f.action === "unsave") &&
    (f.pickId === pickId || f.placeId === pk.placeId));
  return latest?.action === "save";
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
  return `${kind}:${searchScopeKey()}`;
}

/** WHERE this person is being curated for, as one key.
 *
 *  The area alone used to be enough, because a landmark only chose an area
 *  and everything was then measured from that area's centroid. Since the
 *  landmark's own point became the search origin (PM 2026-12-20) two
 *  landmarks in the SAME area produce different curation, so the landmark
 *  has to be part of the key - otherwise one landmark's cached list is
 *  served for the other, and the last-good merge then restores those picks
 *  over the new ones.
 *
 *  The landmark's WORDS, never its coordinates: this key is held in memory
 *  and compared, and the point is never part of it. */
export function searchScopeKey(): string {
  const me = currentUser();
  /* PM report 2026-12-27: "GH Patel College was the first item in the
     curation list. I bookmarked it, went to Bookmarks, un-bookmarked it,
     came back to Home - and it was gone. The curation should not change
     when I switch tabs and come back."

     It was not the bookmark. This KEY was moving. An area's id depends on
     which source answered that fetch, and the mirrors fail routinely, so
     a cold lambda can resolve the person's stated home area ("Bakrol")
     and the next one cannot - and searchAreaId then falls through to
     firstAreaId(), the alphabetically-first area of whatever set happened
     to load. Her own rows show it: two cached lists eight seconds apart,
     r-essentials:...:area-osm-319090999 and ...:area-osm-320252752. Two
     keys means two cached curations, so Home served a different one on
     the way back.

     The area's NAME is what the person chose and it does not move
     between fetches, so the key is built from the name whenever one is
     known. The id stays the fallback for an area that has no name yet. */
  const areaKey = (me.searchAreaName ?? "").trim()
    ? `~${(me.searchAreaName ?? "").trim().toLowerCase()}`
    : searchAreaId();
  /* A landmark is identified by its WORDS, so re-typing the same one reuses
     the same curation. A shared position has no words - and no two taps are
     the same place - so it is identified by the gesture's own sequence
     number, which every "where" already carries. The COORDINATE is never
     part of this key: the key is held and compared, and a point may not be
     (PRD 10.3, R-08). */
  const where = me.searchOrigin === "landmark" && me.searchLandmark
    ? `@${me.searchLandmark.trim().toLowerCase()}`
    : me.searchOrigin === "position"
      ? `#${me.searchSeq ?? 0}`
      : "";
  return `${actingUserId()}:${areaKey}${where}`;
}

/** True for Home's own cached lists, which nobody asked for and which must
    never be read back as the person's questions. */
export function isHomeListRequest(id: string): boolean {
  return HOME_LIST_IDS.some((k) => id === k || id.startsWith(`${k}:`));
}

/** Drops the cached home lists so the next read re-runs the pipeline. Called
    after anything that changes what should be suggested. */
/* The last non-empty home list per list-id, kept across a refresh so a
   rebuild that comes back EMPTY (checker fail, fetch outage) cannot wipe
   the rails - "all the recommendations vanish" after a like/dislike
   (PM 2026-12-16). The old row is still dropped; this is the fallback. */
const lastGoodHomeLists = new Map<string, Pick[]>();
onResetStore(() => lastGoodHomeLists.clear());

/** The last non-empty list a rail showed, for the page's safeRail fallback:
 *  PM 2026-12-17, constitutional - "curation must NEVER vanish on
 *  like/dislike clicks". A rail whose rebuild THROWS is caught by safeRail,
 *  and the fallback must be the last good list, not an empty array. */
export function lastGoodHomeList(kind: (typeof HOME_LIST_IDS)[number]): Pick[] {
  return lastGoodHomeLists.get(homeListId(kind)) ?? [];
}
/* Request ids whose latest build enforced area membership (members non-empty). */
const areaFilteredRequests = new Set<string>();
onResetStore(() => areaFilteredRequests.clear());

/* The last non-empty events list per person and area - the third rail's
   equivalent of lastGoodHomeLists. Events are time-bound, so this is a
   fallback for an empty or failed SEARCH, never a merge: a stale event is
   worse than a thin rail, and stillUpcoming drops anything already over. */
const lastGoodEvents = new Map<string,
  Array<{ title: string; startsAt: string; placeName: string; bookingUrl: string }>>();
onResetStore(() => lastGoodEvents.clear());

/** What the events rail last showed this person in this area, for the page's
 *  safeRail fallback - so a throw mid-render cannot blank it either. */
export function lastGoodHomeEvents(): Array<
  { title: string; startsAt: string; placeName: string; bookingUrl: string }
> {
  return stillUpcoming(lastGoodEvents.get(searchScopeKey()) ?? []);
}

export function refreshForYou(): void {
  for (const r of db().requests) {
    if (isHomeListRequest(r.id) && r.picks.length > 0) {
      /* PM 2026-12-18: the last good list must only GROW, never shrink. A
         feedback rebuild can come back shorter (prominence varies call to
         call); storing that shorter list would erase the cards it dropped
         from the backfill pool, and the next thinner rebuild could not
         restore them - cards vanished after several like/dislike clicks.
         Crossed-out and absolute-no cards are still filtered out at
         backfill time, so keeping them here is safe. */
      const cur = lastGoodHomeLists.get(r.id);
      if (!cur || r.picks.length >= cur.length) lastGoodHomeLists.set(r.id, r.picks);
    }
  }
  db().requests = db().requests.filter((r) => !isHomeListRequest(r.id));
}

/** After a rebuild: an empty result falls back to the last good list for
 *  that rail, so a feedback action never empties the screen. */
function reviveIfEmpty(req: AllyRequest): void {
  const good = lastGoodHomeLists.get(req.id);
  if (!good || good.length === 0) return;
  if (req.picks.length === 0) {
    /* FIXED FOR GOOD (PM 2026-12-16): an empty rebuild never empties the
       rail - the last good list for this exact list-id comes back. */
    req.picks = good;
    return;
  }
  /* PM 2026-12-16: "liked a few, went back, toggled a like/dislike on an
     already-answered one - the recommendation BELOW it vanished." The
     feedback-triggered rebuild is a fresh fetch and can come back with a
     DIFFERENT tail at the SAME length (prominence varies call to call);
     the old guard only covered a shorter list, so a replaced card
     vanished too. Backfill ANY card of the last good list that the new
     build dropped - a disliked card stays by design, and a liked one too.

     BUT when this build enforced area membership by actually REMOVING
     candidates, or the person crossed a place out, the missing cards were
     removed by a HARD FILTER and must stay removed. */
  /* PM report 2026-12-20: "the recommendation vanishes after a few rounds of
     like/dislike/bookmark". Restoring a dropped card by PUSHING IT ONTO THE
     END saved it from the list and lost it from the screen - Home renders
     `basics.slice(0, 4)`, so a card that sat third came back sixth. And a
     card the rebuild merely REORDERED below fourth was never noticed as
     missing at all, because nothing had left the list.

     So the order the person already saw is what is kept: cards they have
     been shown hold their places, and anything new follows. A rail that
     reshuffles every time a thumb is pressed is the bug, not the ranking. */
  const hidden = new Set(db().hiddenPlaceIds);
  const nos = profile().absoluteNos;
  /* A build that actually enforced area membership, a crossed-out place and
     an absolute no are HARD filters: hold the order, but revive nothing. */
  const mayRevive = !areaFilteredRequests.has(req.id);
  req.picks = mergeKeepingOrder(
    req.picks,
    good,
    (p) => p.placeId ?? p.id,
    (g) => mayRevive
      && !(g.placeId != null && hidden.has(g.placeId))
      && rules.stripAbsoluteNos([{ categories: g.categories, name: g.name }], nos).length > 0,
  /* Capped at the curation's own size: a card the person was already shown
     comes back IN PLACE OF a new one, never in addition to it. Without this
     the rail grew with every feedback round, carrying back the very places
     the Picks writer had judged least relevant for this person. A build that
     legitimately returned more than the cut keeps its own length. */
  ).slice(0, Math.max(CURATION_SIZE, req.picks.length));
}

/* A HOME RAIL BEING BUILT RIGHT NOW, by list id.
 *
 * PM report 2026-12-20, constitutional ("curation must NEVER vanish"): the
 * rails went empty after a few likes, and came back the moment anything
 * else re-rendered the page - expanding the chatbot was enough. That is
 * the shape of a half-built cache being read, not of curation deciding
 * there is nothing to show.
 *
 * Both builders pushed their request into db().requests with `picks: []`
 * BEFORE awaiting the fetch, and both began by returning `cached.picks` if
 * a request with that id was already there. So a second reader arriving
 * during a build - a queued revalidation, a second tab, the chatbot toggle
 * revalidating /home - found the half-built row and returned an EMPTY
 * array immediately. It bypassed buildPicksAsync, reviveIfEmpty, the
 * last-good list and the widen-and-retry: every piece of the anti-vanish
 * machinery sits after that early return.
 *
 * A like makes it far more likely, because refreshForYou() drops both
 * lists and the next render rebuilds them from live Places, Routes and
 * Mistral calls - seconds, not milliseconds, with the window wide open
 * the whole time.
 *
 * So a build is shared, not raced: whoever asks second awaits the SAME
 * promise and gets the same finished list. */
/** PM 2026-12-27: hard cap on one home-rail build, so a hung upstream can
 *  never leave /home showing the loader forever. */
const RAIL_BUILD_TIMEOUT_MS = 20_000;
const buildsInFlight = new Map<string, Promise<Pick[]>>();
onResetStore(() => buildsInFlight.clear());

async function homeRail(id: string, build: () => Promise<Pick[]>): Promise<Pick[]> {
  /* In flight FIRST: while a build runs, a half-built request with this id
     IS in db().requests, and reading its picks is the bug. */
  const running = buildsInFlight.get(id);
  if (running) return running;
  const cached = db().requests.find((r) => r.id === id);
  /* PM 2026-12-27: a cached list hydrated from pick rows written BEFORE
     picks.distance_m existed reads every card as "0 m". Don't serve that -
     rebuild from live Places instead (the rebuild recomputes real
     distances). A cached list with at least one real distance is trusted. */
  if (cached && cached.picks.length > 0 && cached.picks.some((p) => p.distanceM > 0)) {
    return cached.picks;
  }
  const started = (async () => {
    try {
      /* PM 2026-12-27: a rail build that hangs (an upstream call without its
         own bound) used to wedge /home in the loading state forever - the
         loader card stayed up and no curation appeared even minutes later.
         Bound the whole build; on timeout the rail falls through to
         reviveIfEmpty / the last-good list like any empty result. */
      return await Promise.race([
        build(),
        new Promise<Pick[]>((resolve) => setTimeout(() => resolve([]), RAIL_BUILD_TIMEOUT_MS)),
      ]);
    } finally { buildsInFlight.delete(id); }
  })();
  buildsInFlight.set(id, started);
  return started;
}

export async function forYou(): Promise<Pick[]> {
  /* Whatever Essentials has ALREADY shown is off this rail: a basic
     need outranks something to explore, which is the PM's own ranking
     of the three (2026-12-14).

     READ, never build. Awaiting essentials() here made one rail's
     failure the other's - every caller of forYou suddenly ran the
     essentials pipeline too - so this reads the list if it is there and
     shrugs if it is not. Home builds Essentials first, which is what
     makes it there. */
  /* Only what Essentials actually SHOWS. Home renders its first four, and
     excluding the whole list took cards off this rail to avoid duplicating
     places the person could not see - a place sitting ninth in Essentials
     silently thinned For You (PM report 2026-12-20). */
  const taken = (db().requests.find((r) => r.id === homeListId("r-essentials"))?.picks ?? [])
    .slice(0, ESSENTIALS_SHOWN)
    .map((p) => p.placeId).filter(Boolean) as string[];
  const id = homeListId("r-foryou");
  return homeRail(id, async () => {
  const req: AllyRequest = {
    id, userId: actingUserId(), kind: "places",
    /* NEUTRAL ON PURPOSE. This used to read "quiet places near me to read,
       walk or work", which baked one person's taste into everybody's Home:
       an explicit ask outranks an inferred preference, so that wording
       silently overrode the profile for every user. With nothing asked for,
       personality, likes and learned lines are what rank the list. */
    questionText: "places near me that suit how I like to spend time",
    /* A neighbourhood, not the 20 km ceiling - see rules.NEARBY_RADIUS_KM,
       and 10 km when the person said where by landmark or by sharing
       their position (PM 2026-12-14). */
    areaId: searchAreaId(), radiusKm: searchRadiusKm(),
    /* "You might like to explore these": the non-essential list the PM
       named - malls, cafes, eateries - widened by what this person's own
       taste, likes and learned lines point at. The fixed part is in
       code; the personal part is theirs. */
    /* ...and whatever the household asks for: a dog park with a pet, a
       playground with children, somewhere to sit with older family
       (PM 2026-12-14). */
    /* The rail's OWN list stays its own. Adding the niche kinds here as
       well diluted the general call - it asks for the most prominent
       places across every type it is given, so twenty-odd types left
       five picks looking like one. The niche kinds get their own call
       below instead, which is the whole point of having one. */
    categories: rules.NON_ESSENTIAL_CATEGORIES,
    /* What she said she LIKES, and who came with her - neither of which
       a general search would surface (PM 2026-12-14). */
    nicheCategories: nicheOf(rules.NON_ESSENTIAL_CATEGORIES, [
      ...rules.householdCategories(householdTags(), rules.HOUSEHOLD_EXPLORE),
      ...rules.interestCategories(interestTags()),
    ]),
    /* Whatever Essentials already showed (PM 2026-12-14). */
    excludePlaceIds: taken,
    widenByTaste: true,
    budgetMinor: profile().budgetDefaultMinor, audience: "anyone", audienceText: null,
    includeBrokers: false, status: "routing", routerLabel: "places",
    needsLocalJudgement: false, answer: null, picks: [], createdAt: nowIso(),
  };
  db().requests.push(req);
  /* PM 2026-12-16: a feedback-triggered rebuild must never take the rails
     down - a THROW here used to 500 the whole /home render ("all the
     recommendations vanish"). Any failure falls back to the last good list. */
  try {
    await buildPicksAsync(req, 11 * 60);
    /* Constitutional audit 2026-12-16: the curation that was DISPLAYED is
       stored in the database (request + pick rows), so the trace reads
       "this was the curation shown" before any like/dislike on it. */
    if (req.picks.length > 0) {
      persist.mirror(() => persist.persistCuration(req, req.picks));
    }
  } catch (e) {
    console.warn(`home list ${req.id} rebuild failed, serving last good list -`,
      e instanceof Error ? e.message : String(e));
    req.picks = [];
  }
  reviveIfEmpty(req);
  /* PM 2026-12-17, "FIX IT FOREVER": never render an empty rail while the
     city has anything to offer - widen once to the city-wide ceiling
     (PLACE_RADIUS_KM = 20 km), then rebuild before giving up. */
  if (req.picks.length === 0) {
    req.radiusKm = rules.PLACE_RADIUS_KM;
    try {
      await buildPicksAsync(req, 11 * 60);
    } catch (e) {
      console.warn(`home list ${req.id} widened rebuild failed -`,
        e instanceof Error ? e.message : String(e));
      req.picks = [];
    }
    reviveIfEmpty(req);
  }
  reviveIfEmpty(req);
  return req.picks;
  });
}

export async function essentials(): Promise<Pick[]> {
  const id = homeListId("r-essentials");
  return homeRail(id, async () => {
  const req: AllyRequest = {
    id, userId: actingUserId(), kind: "places",
    questionText: "the essentials near me",
    areaId: searchAreaId(), radiusKm: searchRadiusKm(),
    /* PM 2026-12-14: "STORS, HOSPITALS, CLINICS, PARK, SCHOOLS,
       COLLEGES, SALON". Six of those could not be asked for at all
       before - they had no word in the category vocabulary. */
    /* ...plus what this household cannot do without: a vet and a pet
       store with an animal, a physio with older family (PM
       2026-12-14). "If they exist" is the Places call's own answer. */
    categories: rules.ESSENTIAL_CATEGORIES,
    nicheCategories: nicheOf(rules.ESSENTIAL_CATEGORIES,
      rules.householdCategories(householdTags(), rules.HOUSEHOLD_ESSENTIALS)),
    budgetMinor: null, audience: "anyone", audienceText: null,
    includeBrokers: false, status: "routing", routerLabel: "places",
    needsLocalJudgement: false, answer: null, picks: [], createdAt: nowIso(),
  };
  db().requests.push(req);
  /* PM 2026-12-16: a feedback-triggered rebuild must never take the rails
     down - a THROW here used to 500 the whole /home render ("all the
     recommendations vanish"). Any failure falls back to the last good list. */
  try {
    await buildPicksAsync(req, 11 * 60, ESSENTIALS_POOL);
    /* Constitutional audit 2026-12-16: the curation that was DISPLAYED is
       stored in the database (request + pick rows), so the trace reads
       "this was the curation shown" before any like/dislike on it. */
    if (req.picks.length > 0) {
      persist.mirror(() => persist.persistCuration(req, req.picks));
    }
  } catch (e) {
    console.warn(`home list ${req.id} rebuild failed, serving last good list -`,
      e instanceof Error ? e.message : String(e));
    req.picks = [];
  }
  reviveIfEmpty(req);
  /* PM 2026-12-17, "FIX IT FOREVER": never render an empty rail while the
     city has anything to offer - widen once to the city-wide ceiling
     (PLACE_RADIUS_KM = 20 km), then rebuild before giving up. */
  if (req.picks.length === 0) {
    req.radiusKm = rules.PLACE_RADIUS_KM;
    try {
      await buildPicksAsync(req, 11 * 60, ESSENTIALS_POOL);
    } catch (e) {
      console.warn(`home list ${req.id} widened rebuild failed -`,
        e instanceof Error ? e.message : String(e));
      req.picks = [];
    }
    reviveIfEmpty(req);
  }
  return req.picks;
  });
}

export function dayCount(): number {
  const me = currentUser();
  if (!me.arrivedOn) return 0;
  return Math.max(1, Math.floor((Date.now() - new Date(me.arrivedOn).getTime()) / DAY_MS));
}

/* PM 2026-12-24: a HELPER - someone who answered "No, I've been living
   here a while" and picked a span ("One to three years ago") - must never
   be greeted with "Day 0 in Mumbai". The onboarding arrived_on answer is
   the source: map it to the tenure phrase shown instead of a day count. */
const TENURE_LABEL: Record<string, string> = {
  "Within the last year": "Less than 1 year",
  "One to three years ago": "1-3 years",
  "Three to five years ago": "3-5 years",
  "More than five years ago": "5+ years",
  /* PM 2026-12-27: "the user selected he is in the settle-in city since a
     week, yet the homepage shows Day 0 in Anand". Two things were wrong.

     The arrived_on answer is a RANGE, and the day count read it as a
     DATE: "This week" maps to nought days ago, so arrivedOn became today
     and the header counted from there. Ally does not know which day she
     arrived - only the week - so a precise "Day N" claims a precision the
     answer never carried, and for the first option it reads as Day 0:
     the one thing she had just said was not true.

     A newcomer's range gets its own phrase, the same way a settled
     local's does. The 30/60/90 checkpoints still run off arrivedOn and
     are untouched - this is what the HEADER says, not what Ally counts. */
  "This week": "First week",
  "Earlier this month": "First month",
  "One to three months ago": "1-3 months",
  "More than three months ago": "3+ months",
  /* Not arrived is its own case: there is nothing to count from yet, and
     "Day 0" for somebody still packing is the same wrong claim. */
  "Not arrived yet": "Arriving soon",
};

/** The tenure phrase for a settled local ("1-3 years"), or null for a
 *  newcomer (whose header keeps the day count). Read from the raw
 *  onboarding answer, which is the only record for "not arrived yet" and
 *  for the settled-user spans. */
export function cityTenureLabel(): string | null {
  const me = currentUser();
  const raw = onboardingAnswersOf(me.id).arrived_on?.value ?? "";
  return TENURE_LABEL[raw] ?? null;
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

/* ONE ROW PER ITEM, LATEST STATUS ONLY (PM 2026-12-16): liking, disliking,
   re-liking, re-disliking the same place shows a single line - the latest
   answer with the date and time it was given - not one row per press. Any
   previous like/dislike learning for the same place is replaced here. */
function recordItemStatusLearning(
  kind: "like" | "dislike", placeId: string | null, name: string | null, at: string,
): void {
  const d = db();
  const uid = actingUserId();
  if (placeId) {
    d.learnings = d.learnings.filter((l) =>
      !(l.userId === uid && l.source === "feedback" && l.itemStatus && l.placeId === placeId));
  }
  const statement = name
    ? (kind === "like" ? `Liked ${name}` : `Disliked ${name}`)
    : (kind === "like" ? "Liked a suggestion" : "Turned down a suggestion");
  const row = {
    id: id("l"), userId: uid, statement, source: "feedback" as const,
    removedByUser: false, at, itemStatus: kind as "like" | "dislike", placeId,
  };
  d.learnings.unshift(row);
  /* PM 2026-12-26: learnings persist (they were in-memory only and vanished
     on a cold lambda - Settings' "Ally learned..." list went empty). */
  persist.mirror(() => persist.persistLearning(row));
}

/* The toggle-off clears the answer, so the item's status row goes too -
   the list shows the LATEST status, and no status is the latest when the
   thumb was un-pressed (PM 2026-12-16). */
function dropItemStatusLearning(placeId: string | null): void {
  if (!placeId) return;
  const uid = actingUserId();
  db().learnings = db().learnings.filter((l) =>
    !(l.userId === uid && l.source === "feedback" && l.itemStatus && l.placeId === placeId));
}

/** One row in the feedback ledger, mirrored.
 *
 *  PM 2026-12-16: EVERY like, dislike and bookmark is stored in the
 *  DATABASE, even when the pick row is already gone (a like rebuilds the
 *  lists and renumbers the positional ids). The mirror falls back to the
 *  pick row of the same PLACE, and if there is none, to a place-keyed
 *  synthetic row on the person's latest request - the feedback row is never
 *  dropped on the floor.
 *
 *  PM 2026-12-20: and that includes TAKING ONE BACK. `unlike`, `undislike`
 *  and `unsave` are rows of their own, with the time of the press, so the
 *  ledger reads as what actually happened. It is append-only: the person's
 *  current answer on a pick is the LATEST row for it, never "the row that
 *  is still there". Shared by all three callers so an un-press can never
 *  again be recorded differently from a press. */
function mirrorFeedbackRow(
  pickId: string,
  pk: Pick | undefined,
  placeId: string | null,
  action: string,
  reason: string | null,
  at: string,
): void {
  const uid = actingUserId();
  const byPlace = placeId
    ? db().requests.flatMap((r) => r.picks).find((p) => p.placeId === placeId)
    : undefined;
  const effPick = pk ?? byPlace ?? null;
  const effId = effPick?.id ?? (placeId ? `place:${placeId}` : pickId);
  const owning = db().requests.find((r) => r.picks.some((x) => x.id === effId))
    ?? (effPick ? db().requests.find((r) => r.picks.some((x) => x.id === effPick.id)) : undefined)
    ?? db().requests.find((r) => r.userId === uid);
  /* Cold lambda: db().requests is empty here even though the rows exist in
     Supabase, so `owning` may be undefined - that must NOT drop the mirror
     (2026-12-24: bookmarks pressed on a cold lambda never reached
     saved_picks, so the bookmark screen showed nothing). The persist
     functions treat a null request as "parent rows already in the DB". */
  const effOwning = owning ?? null;
  const pickRow = {
    id: effId,
    requestId: owning?.id ?? "",
    rank: effPick?.rank ?? 0,
    name: effPick?.name ?? placeId ?? pickId,
    reason: persist.safeReason(effPick?.reason),
  };
  /* requests.user_id references users(id), so the person's row goes first
     or the whole chain (requests -> picks -> pick_feedback) 400s and the
     like is never recorded. */
  persist.mirror(async () => {
    await mirrorUserRow(uid);
    await persist.persistPickFeedback(uid, pickRow, action, reason, effOwning, at);
    /* The bookmark also has a table of CURRENT state, one row per (user,
       pick): saved_picks answers "what is bookmarked now", while the
       ledger above keeps the history of both presses. */
    if (action === "save") await persist.persistSavedPick(uid, pickRow, effOwning, at);
    if (action === "unsave") await persist.persistUnsavedPick(uid, effId);
    /* The note has its own column on saved_picks. It is NOT a
       pick_feedback action - the enum has no "note" - which is why it
       never reached the database before (PM 2026-12-20 review). */
    if (action === "note") await persist.persistSavedPickNote(uid, effId, reason);
  });
}

export function recordFeedback(pickId: string, action: string, reason: string | null): void {
  const pk = db().requests.flatMap((r) => r.picks).find((p) => p.id === pickId);
  /* TOGGLE-OFF (PM 2026-12-16): pressing an already-pressed thumb clears
     that answer, exactly like the bookmark's unsave. Matched by place too,
     so a renumbered list still toggles off. */
  if (action === "like" && isLiked(pickId)) {
    /* The place comes from the row being removed when the pick row itself
       is gone (a rebuilt list renumbers ids), so the database delete can
       still match the place-keyed row. */
    const removed = db().feedback.filter((f) =>
      f.action === "like" && (f.pickId === pickId || f.placeId === pk?.placeId));
    const placeId = pk?.placeId ?? removed[0]?.placeId ?? null;
    db().feedback = db().feedback.filter((f) =>
      !(f.action === "like" && (f.pickId === pickId || (placeId != null && f.placeId === placeId))));
    db().likedPickIds = db().likedPickIds.filter((x) => x !== pickId);
    if (placeId != null) {
      db().likedSnapshots = db().likedSnapshots.filter((s) => s.placeId !== placeId);
    }
    dropItemStatusLearning(placeId);
    /* PM 2026-12-16: every feedback is saved in the database - and
       PM 2026-12-20, taking one back is a feedback of its own. This used to
       DELETE the like row, which left no record that the person had ever
       liked it or ever changed their mind, and after a like -> dislike ->
       clear it left the stale `like` as the only row so the database said
       "liked" about an item they had cleared. An `unlike` row, stamped at
       the press, says what actually happened. */
    mirrorFeedbackRow(pickId, pk, placeId, "unlike", null, nowIso());
    return;
  }
  if (action === "not_for_me" && isDisliked(pickId)) {
    const removed = db().feedback.filter((f) =>
      f.action === "not_for_me" && (f.pickId === pickId || f.placeId === pk?.placeId));
    const placeId = pk?.placeId ?? removed[0]?.placeId ?? null;
    db().feedback = db().feedback.filter((f) =>
      !(f.action === "not_for_me" && (f.pickId === pickId || (placeId != null && f.placeId === placeId))));
    dropItemStatusLearning(placeId);
    mirrorFeedbackRow(pickId, pk, placeId, "undislike", null, nowIso());
    return;
  }
  /* The moment they pressed it, carried all the way to the database row
     (PM 2026-12-14) - not the moment the mirror got round to writing. */
  const at = nowIso();
  const rowPlaceId = pk?.placeId
    ?? db().savedSnapshots.find((s2) => s2.pickId === pickId)?.placeId
    ?? db().likedSnapshots.find((s2) => s2.pickId === pickId)?.placeId
    ?? null;
  db().feedback.unshift({ pickId, placeId: rowPlaceId, action, reason, at });
  mirrorFeedbackRow(pickId, pk, rowPlaceId, action, reason, at);

  if (action === "save") {
    if (!db().savedPickIds.includes(pickId)) db().savedPickIds.push(pickId);
    if (pk) pk.saved = true;
    /* Snapshot the bookmark so the bookmarks screen can show it even when
       the pick row is rebuilt away (PM 2026-12-17). */
    const placeId = pk?.placeId ?? null;
    if (placeId && !db().savedSnapshots.some((s2) => s2.placeId === placeId)) {
      db().savedSnapshots.push({
        pickId, placeId, name: pk?.name ?? pickId, at: nowIso(),
        distanceM: pk?.distanceM ?? null, travelTimeS: pk?.travelTimeS ?? null, travelMode: pk?.travelMode ?? null,
      });
    }
  }
  /* The bookmark is a toggle, so it can be taken back - from the curation
     card OR the bookmarks screen; both remove the same snapshot. */
  if (action === "unsave") {
    db().savedPickIds = db().savedPickIds.filter((x) => x !== pickId);
    if (pk) pk.saved = false;
    /* PM 2026-12-17: un-bookmarking from the curation list after a rebuild
       (old pick id) must still find the PLACE - via the snapshot ledger. */
    const placeId = pk?.placeId ?? db().savedSnapshots.find((s2) => s2.pickId === pickId)?.placeId ?? null;
    if (placeId) db().savedSnapshots = db().savedSnapshots.filter((s2) => s2.placeId !== placeId);
  }

  // Across requests, feedback becomes a learning the person can correct.
  if (action === "not_for_me" && reason) {
    const text: Record<string, string> = {
      too_far: "Finds places too far away",
      too_loud: "Finds places too loud",
      too_costly: "Finds places too expensive",
      other: "Turned down a suggestion",
    };
    const statement = text[reason] ?? text.other;
    /* The reason line is a PREFERENCE, so it is written once per reason,
       not once per press (PM 2026-12-16: no repeated rows). */
    if (!db().learnings.some((l) =>
      l.userId === actingUserId() && l.source === "feedback" && !l.itemStatus && l.statement === statement)) {
      const row = {
        id: id("l"), userId: actingUserId(),
        statement, source: "feedback" as const, removedByUser: false, at,
      };
      db().learnings.unshift(row);
      persist.mirror(() => persist.persistLearning(row));
    }
    recordItemStatusLearning("dislike", pk?.placeId ?? null, pk?.name ?? null, at);
  }
  if (action === "like") {
    /* THE LIKE IS KEPT WHETHER OR NOT THE PICK IS STILL THERE.
       PM 2026-12-14: "User can like (thumbs up) or dislike (thumbs
       down) more than 1 recommendation ... the like or dislike (if
       existing from before) must not disappear on its own."

       A like calls refreshForYou, which clears the cached list - so the
       SECOND like, on a card still on the person's screen, found no
       pick row and was dropped on the floor. The thumb sprang back and
       the click did nothing. Recording it no longer depends on the row
       existing; the snapshot, which needs the place, is written when
       the row is there. */
    if (!db().likedPickIds.includes(pickId)) {
      db().likedPickIds.push(pickId);
      if (pk) {
        db().likedSnapshots.push({
          pickId, placeId: pk.placeId, name: pk.name, categories: pk.categories,
        });
      }
    }
    /* A like is a taste signal, so the next list is built with it. */
    refreshForYou();
    /* The learning needs the place's NAME, which only the row carries. */
    if (pk) {
      recordItemStatusLearning("like", pk.placeId, pk.name, at);
    }
  }

  /* ONE ITEM, ONE ANSWER. PM report 2026-12-15: "user cannot like and
     dislike the same item at the same time" - pressing like removes a
     dislike on the SAME item only, and pressing dislike removes a like on
     the SAME item only. Other items' feedback is never touched, so liking
     item 1 then item 3 keeps both (and the dislike on item 2). */
  if (action === "like" || action === "not_for_me") {
    const placeId = pk?.placeId ?? null;
    const other = action === "like" ? "not_for_me" : "like";
    db().feedback = db().feedback.filter((f) =>
      !(f.action === other &&
        (f.pickId === pickId || (placeId != null && f.placeId === placeId))));
    /* IN THE DATABASE the opposite answer is NOT deleted. PM 2026-12-20:
       "the latest action must be persisted" AND "un-like or un-dislike must
       be persisted too" - both are true of an append-only ledger, where the
       row just written has the later created_at and is therefore the
       current answer. Deleting the one it replaces would throw away exactly
       the history the ledger is for; a switch is one event, not an undo
       followed by a press. */
    if (action === "not_for_me") {
      db().likedPickIds = db().likedPickIds.filter((x) => x !== pickId);
      if (placeId != null) {
        db().likedSnapshots = db().likedSnapshots.filter((s) => s.placeId !== placeId);
      }
    }
  }

  /* The disliked card STAYS on the list with its thumb pressed (PM rule
     2026-12-10: once disliked, the dislike stays there; PM report
     2026-12-15: disliking another item must not make this one's dislike
     vanish). The feedback row above is what the next rebuilt list learns
     from. The pick row is deliberately NOT removed here any more. */
}

/** Latest save/unsave verdict for a PLACE (the ledger is unshifted, so the
 *  first matching row is the newest). */
export function isSavedPlace(placeId: string): boolean {
  const latest = db().feedback.find((f) =>
    (f.action === "save" || f.action === "unsave") && f.placeId === placeId);
  return latest?.action === "save";
}

export function savedPicks(): Pick[] {
  /* PM 2026-12-17 (bug: "bookmarked 3 items, none visible on the bookmark
     screen"): the screen must NOT depend on the pick rows still being in
     the live lists - a like/dislike rebuild drops and renumbers them. The
     savedSnapshots ledger carries the bookmark; live rows are preferred
     when the place is still curated. Latest bookmark first. */
  const live = db().requests.flatMap((r) => r.picks).filter((p) => p.placeId && isSavedPick(p.id));
  const livePlaces = new Set(live.map((p) => p.placeId));
  const snaps = db().savedSnapshots
    .filter((s2) => s2.placeId && isSavedPlace(s2.placeId) && !livePlaces.has(s2.placeId))
    .map((s2, i): Pick => ({
      id: s2.pickId, rank: i + 1, name: s2.name, placeId: s2.placeId, eventId: null,
      /* PM 2026-12-27: the bookmark snapshot's own distance/travel, captured
         at save time - the old hardcoded 0 read "0 m" on the bookmark screen. */
      distanceM: s2.distanceM ?? 0, travelTimeS: s2.travelTimeS ?? null,
      travelMode: (s2.travelMode ?? null) as Pick["travelMode"],
      reason: "", saved: true, unbacked: false, safetyFlag: null, categories: [],
      whyItFits: [], reviewSummary: null, travelTimeEstimated: false, startsAt: null,
      source: { name: "Bookmarked", date: s2.at, confidence: "high", confidenceReason: "", openUrl: "" },
    }));
  const byPlace = new Map<string, string>();
  for (const f of db().feedback) if ((f.action === "save" || f.action === "unsave") && f.placeId) byPlace.set(f.placeId, f.at);
  const atOf = (p: Pick) => (p.placeId && byPlace.get(p.placeId)) || "";
  return [...live, ...snaps].sort((a, b) => atOf(b).localeCompare(atOf(a)));
}

/** PM 2026-12-27: a bookmarked place must stay VISIBLE in the home rails when
 *  the person returns to Home (PM bug: after bookmarking an item and coming
 *  back, the card had vanished from the curation list on a cold lambda,
 *  because the rebuilt list dropped it and the last-good list is memory-only).
 *  Any saved place missing from the rail is appended from its snapshot (with
 *  the distance/minutes captured at save time), marked saved. */
export function withSavedPicks(rail: Pick[], alsoShown?: ReadonlySet<string>): Pick[] {
  /* PM 2026-12-27: "Essentials and non-essentials cannot display the same
     overlapping curation item. Why is Sayaji Paper displayed in essentials
     as well as in non-essentials?"

     Because this ran on EACH rail independently and only ever looked at
     the rail in front of it. A bookmarked place that lives in Essentials
     is, by definition, "missing" from For You - so it was appended there
     too, and the duplicate was always the bookmarked one.

     `alsoShown` is the places the OTHER rail has already put on screen.
     Essentials is built first and wins (a basic need outranks something to
     explore - the same ranking forYou() uses), so Home passes its final
     list down here. The bookmark still cannot vanish from Home; it simply
     appears once. */
  const inRail = new Set(rail.map((p) => p.placeId).filter(Boolean));
  if (alsoShown) for (const p of alsoShown) inRail.add(p);
  const extra: Pick[] = [];
  for (const s2 of db().savedSnapshots) {
    if (!s2.placeId || !isSavedPlace(s2.placeId) || inRail.has(s2.placeId)) continue;
    extra.push({
      id: s2.pickId, rank: rail.length + extra.length + 1, name: s2.name, placeId: s2.placeId,
      eventId: null, distanceM: s2.distanceM ?? 0, travelTimeS: s2.travelTimeS ?? null,
      travelMode: (s2.travelMode ?? null) as Pick["travelMode"],
      /* PM 2026-12-27: this was a hard-coded EMPTY reason, and PickCard
         throws on one by design (Trust.tsx, PRD 8.1) - so the whole of
         Home rendered as "Something went wrong" the moment a saved place
         was NOT already in the rail. Reproduced: bookmark a pick, open
         Bookmarks, un-bookmark it, go to Home.

         It sat here harmlessly for as long as a saved place was almost
         always still in the rebuilt rail (the inRail check above). Making
         the rail's cache key stable (searchScopeKey, earlier today) is
         what rebuilt the rail under a new key, left the saved place out
         of it, and walked straight into this line.

         The person's own note is the truest reason when they wrote one;
         otherwise say plainly why the card is here. Never empty: the
         invariant in PickCard is right, and nothing may hand it an empty
         string. */
      reason: savedPickNote(s2.placeId)?.trim() || "You bookmarked this",
      saved: true, unbacked: false, safetyFlag: null, categories: [], whyItFits: [],
      reviewSummary: null, travelTimeEstimated: false, startsAt: null,
      source: { name: "Bookmarked", date: s2.at, confidence: "high", confidenceReason: "", openUrl: "" },
    });
  }
  return extra.length > 0 ? [...rail, ...extra] : rail;
}

/* The bookmark's own note ("why I saved this") and the moment it was
   bookmarked, read from the feedback ledger. The note is mirrored to
   saved_picks.note - its own column - because "note" is not a member of
   pick_feedback_action and never could ride the ledger (PM 2026-12-20
   review: this comment used to claim it did). */
export function savedPickNote(placeId: string): string | null {
  const row = db().feedback.find((f) => f.action === "note" && f.placeId === placeId);
  return row?.reason ?? null;
}
export function savedPickAt(placeId: string): string | null {
  const row = db().feedback.find((f) => f.action === "save" && f.placeId === placeId);
  return row?.at ?? null;
}

/** One row of the bookmark screen. */
export interface BookmarkRow {
  pickId: string;
  name: string;
  placeId: string | null;
  at: string;
  note: string | null;
}

/** PM 2026-12-17: the bookmark screen FETCHES the bookmarked items from the
 *  DATABASE (saved_picks, each row carrying the click's own date-time) -
 *  merged with the in-memory ledger so a bookmark whose mirror row has not
 *  landed yet still shows instantly, and so the screen works at all when
 *  the mirror is off. Database rows win on the timestamp; latest first. */
export async function bookmarkRows(): Promise<BookmarkRow[]> {
  const storeRows = savedPicks();
  const merged = new Map<string, BookmarkRow>();
  for (const p of storeRows) {
    merged.set(p.id, {
      pickId: p.id,
      name: p.name,
      placeId: p.placeId,
      at: (p.placeId && savedPickAt(p.placeId)) || "",
      note: p.placeId ? savedPickNote(p.placeId) : null,
    });
  }
  /* A bookmark whose pick row is gone entirely (no placeId) still counts:
     the savedPickIds ledger plus the feedback row's own timestamp. */
  for (const id of db().savedPickIds) {
    if (merged.has(id)) continue;
    const fb = db().feedback.find((f) => f.action === "save" && f.pickId === id);
    /* PM 2026-12-18: the display name comes from the snapshot ledger - a
       raw pick id like "pk-r-essentials:..." must never reach the screen. */
    const snap = db().savedSnapshots.find((s2) => s2.pickId === id);
    const name = snap?.name && snap.name !== id ? snap.name : id;
    merged.set(id, {
      pickId: id, name, placeId: fb?.placeId ?? snap?.placeId ?? null,
      at: fb?.at ?? "", note: null,
    });
  }
  /** HAS THIS PERSON JUST UN-BOOKMARKED IT?
   *
   *  PM 2026-12-21: "when user un-bookmarks an item from home screen, the
   *  item must be removed from bookmark screen."
   *
   *  The database rows below were merged in UNCONDITIONALLY, and the
   *  mirror is asynchronous and swallows its failures by design - so an
   *  un-bookmark on Home could be overwritten by the row it had just
   *  asked the database to delete. Reproduced: with the mirror given six
   *  seconds the row goes; read immediately, as the screen does, it comes
   *  back. If the delete ever fails outright it comes back for good.
   *
   *  The press the person made is the authority. The ledger keeps BOTH
   *  presses with their timestamps, so the newest one decides - and a
   *  pick this process has never seen pressed (a bookmark made on another
   *  device, or before a restart) has no press here and keeps the
   *  database's answer, which is what the ledger is merged with in the
   *  first place. */
  const unBookmarkedHere = (pickId: string): boolean => {
    const place = pickRow(pickId)?.placeId ?? null;
    const presses = db().feedback.filter((f) =>
      (f.action === "save" || f.action === "unsave")
      && (f.pickId === pickId || (place !== null && f.placeId === place)));
    if (presses.length === 0) return false;
    const newest = presses.reduce((a, b) => (a.at >= b.at ? a : b));
    return newest.action === "unsave";
  };

  /* PM 2026-12-24: the DB read is STRICT and retried - the swallowing
     sbSelect used to answer [] on a transient failure and the bookmark
     screen showed "No bookmarks yet" for a curation the person had just
     bookmarked. Only a definitive empty answer (after retries) means
     "no bookmarks"; total failure falls back to the in-memory rows above. */
  let dbRows: Awaited<ReturnType<typeof persist.fetchSavedPicksFromDbStrict>> = [];
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      dbRows = await persist.fetchSavedPicksFromDbStrict(currentUser().id);
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (lastErr) {
    console.error("bookmarkRows: saved_picks read failed 4x, using in-memory rows:",
      lastErr instanceof Error ? lastErr.message : lastErr);
    dbRows = await persist.fetchSavedPicksFromDb(currentUser().id);
  }
  for (const d of dbRows) {
    if (unBookmarkedHere(d.pickId)) {
      /* Delete, not skip: an earlier loop may have added it from a stale
         pick row whose `saved` flag had not been cleared. */
      merged.delete(d.pickId);
      continue;
    }
    const existing = merged.get(d.pickId);
    merged.set(d.pickId, {
      pickId: d.pickId,
      name: d.name || existing?.name || db().savedSnapshots.find((s2) => s2.pickId === d.pickId)?.name || d.pickId,
      placeId: existing?.placeId ?? d.placeId ?? null,
      at: d.at || existing?.at || "",
      note: existing?.note ?? null,
    });
  }
  return [...merged.values()].sort((a, b) => b.at.localeCompare(a.at));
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
/** A typed landmark, resolved to one of the city's areas. The point the
 *  map answers with is used once, inside the client, and dropped - this
 *  returns an area, never a coordinate (PRD 10.3, R-08). */
/* A LANDMARK'S POINT, HELD ONLY LONG ENOUGH TO SEARCH FROM.
 *
 *  PM 2026-12-20: curation must be built from what the API returns for the
 *  landmark the person typed, so the fetch and the travel times are measured
 *  from the landmark itself rather than from the centroid of whatever area
 *  it happens to sit in.
 *
 *  The constitutional rule is unchanged (PRD 10.3, R-05, R-08): a typed
 *  landmark must not become a stored position. So the point lives HERE and
 *  nowhere else - it is never written into the user record, never onto an
 *  AllyRequest (db().requests is serialised into the dev-state file, which
 *  would put it on disk), never mirrored to Supabase, and never sent to the
 *  browser. This map is module-local, bounded, and expires; nothing
 *  serialises it. It exists only so that one /home render, which builds two
 *  rails, does not geocode the same landmark twice on a path the PM has
 *  already called too slow. */
const ORIGIN_POINT_TTL_MS = 5 * 60_000;
const ORIGIN_POINT_MAX = 200;
const originPoints = new Map<string, { point: { lat: number; lng: number } | null; at: number }>();

/** The coordinate the browser gave on a tap, held for the build that is
 *  about to search from it - and held NOWHERE ELSE.
 *
 *  PM 2026-12-20: "where am I" must curate from the coordinates fetched.
 *  Unlike a landmark, whose words are stored and whose point can therefore
 *  be re-derived whenever a rail rebuilds, a position's coordinate is the
 *  only input and is never written down (R-08). So it is filed here at the
 *  moment of the tap, under the scope key that tap just created, and if it
 *  expires before the next rebuild the origin falls back to the area's
 *  centroid - exactly what every build did before this existed. */
export function holdSearchOriginPoint(point: { lat: number; lng: number }): void {
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return;
  evictOldestOriginPoint();
  originPoints.set(searchScopeKey(), { point, at: Date.now() });
}

/** Every "where" gesture invalidates the last one's origin.
 *
 *  A held point belongs to the gesture that produced it. When the person
 *  picks a different area, types a different landmark or taps again
 *  somewhere else, the previous point is not just unused - it must be gone.
 *  That matters most for a shared position, which is the person's own
 *  location: it lives for one gesture, not for the five-minute window the
 *  TTL would otherwise allow (PRD 10.3, R-08). The current gesture's point
 *  is filed AFTER this runs, so clearing is always safe. */
function forgetHeldOriginPoints(): void {
  originPoints.clear();
}

/** How many origin points are held. Tests only - the map is private, and
 *  "it was forgotten" is not observable any other way. */
export function heldOriginPointCountForTests(): number {
  return originPoints.size;
}

function evictOldestOriginPoint(): void {
  if (originPoints.size < ORIGIN_POINT_MAX) return;
  const oldest = [...originPoints.entries()].sort((a, b) => a[1].at - b[1].at)[0];
  if (oldest) originPoints.delete(oldest[0]);
}

export async function searchOriginPoint(): Promise<{ lat: number; lng: number } | null> {
  const me = currentUser();
  /* An area pick curates the area, and has no finer origin to offer. */
  if (me.searchOrigin !== "landmark" && me.searchOrigin !== "position") return null;
  const key = searchScopeKey();
  const hit = originPoints.get(key);
  if (hit && Date.now() - hit.at < ORIGIN_POINT_TTL_MS) return hit.point;
  /* A POSITION cannot be re-derived - the coordinate was never stored, and
     the browser is not here to ask again. An expired hold is the centroid. */
  if (me.searchOrigin === "position" || !me.searchLandmark) return null;
  let point: { lat: number; lng: number } | null = null;
  try {
    point = (await resolveLandmark(me.searchLandmark)).point ?? null;
  } catch {
    /* The geocoder is not a gate: no point means the area's centroid, which
       is exactly what every build did before this existed. */
    point = null;
  }
  evictOldestOriginPoint();
  originPoints.set(key, { point, at: Date.now() });
  return point;
}

export async function resolveLandmark(
  text: string,
): Promise<{
  areaId: string | null; areaName: string | null; notFound: boolean; outsideCity: boolean;
  /** Transient search origin only - see searchOriginPoint above. */
  point?: { lat: number; lng: number } | null;
}> {
  const city = cities.cityById(areas.activeCity())?.name ?? "";
  return geocodingClient().forwardToArea(text, city);
}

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
  /* The full RUNTIME list, so a position inside any area of the city -
     not only one with checked content - resolves to the right one. PM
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
 * Qualities - "quiet", "long tables", "open late" - are Ally's own content,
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
 * never copies a listing (PRD 6.4) - these link out to the original.
 */
export async function eventsNear(areaId: string): Promise<
  Array<{ title: string; startsAt: string; placeName: string; bookingUrl: string }>
> {
  const area = areas.areaById(areaId);
  if (!area) return [];
  const { events } = await eventsClient().search({ areaName: area.name, lookaheadDays: EVENTS_LOOKAHEAD_DAYS });
  return events;
}

/** Home's own Events rail.
 *
 *  PM 2026-12-14: events for the AREA when an area was picked, and
 *  "EVENTS WITHIN 10 KM OF landmark or geo coordinates" when the person
 *  said where that way instead.
 *
 *  HONEST LIMIT, stated rather than papered over: events come from a WEB
 *  SEARCH and an EventResult carries a title, a date, a place name and a
 *  booking link - no coordinate. There is nothing to measure a 10 km
 *  radius against, so what varies is WHERE IS SEARCHED FOR: the landmark
 *  by name when there is one, otherwise the area. Places, which do carry
 *  coordinates, are bounded by the real 10 km (rules.LANDMARK_RADIUS_KM).
 */
/** PM 2026-12-27: "try to fetch relevant events which are happening 30
 *  days from today's date" - the rails said "nothing on just yet / Ally
 *  couldn't find anything happening near Bakrol in the week ahead", and a
 *  week is a short window for a city's listings: a festival, a gig or a
 *  workshop is usually announced further out than that. Declared once, so
 *  the three call sites and the empty-state copy cannot drift apart. */
export const EVENTS_LOOKAHEAD_DAYS = 30;

/** A STABLE IDENTITY FOR AN EVENT.
 *
 *  PM 2026-12-28: events need Source, Add to rhythm, Bookmark and the
 *  thumbs, "just like the way they are displayed for essential and non
 *  essential curation items". All four key off an id - and an event has no
 *  place id, only "a title, a date and a booking link".
 *
 *  Its POSITION cannot be that id. The rail is re-searched on every visit
 *  and comes back in a different order, so a positional `ev-0` would hand
 *  tomorrow's card the like someone left on today's. Derived from the
 *  event's own content instead: the booking link identifies it where there
 *  is one, with the title and start time behind it. The same event is the
 *  same id on every fetch, in any order, in any process - which is what
 *  makes a like survive the rail being rebuilt. */
/** The events rail, as real Pick rows in a real request.
 *
 *  PM 2026-12-28: "user bookmarked an event, but on the bookmark page some
 *  weird ID was shown in place of the event. Ensure that just like the
 *  other entries, the entry for a bookmarked event is also similar - the
 *  name, the details, the structure."
 *
 *  The id was `ev-8h566`, because recordFeedback snapshots a bookmark as
 *  `name: pk?.name ?? pickId` and an event had NO pick row to read a name
 *  from - the rail was built as bare objects and rendered straight to the
 *  screen. Everything downstream of a bookmark goes looking for that row:
 *  the snapshot's name and distance, isSavedPick's place fallback, the
 *  un-bookmark path, withSavedPicks.
 *
 *  So the rail is registered the way the other two are. One request, real
 *  picks, and an event is then the same kind of thing as every other card
 *  rather than a lookalike that falls apart the moment it is saved. */
export function registerEventPicks(
  events: Array<{ title: string; startsAt: string; placeName: string; bookingUrl: string }>,
): Pick[] {
  const id = `r-events:${searchScopeKey()}`;
  const picks: Pick[] = events.map((e, i) => ({
    id: eventKey(e),
    rank: i,
    name: e.title,
    /* The event's own key stands in for a place id: an event has none, and
       this is what "+ Add to rhythm", the bookmark snapshot and the
       feedback ledger all match on. Stable across re-ranks by design. */
    placeId: eventKey(e),
    eventId: eventKey(e),
    distanceM: 0,
    travelTimeS: null,
    travelMode: null,
    travelTimeEstimated: false,
    reason: e.placeName ? `Happening at ${e.placeName}` : "Happening near you",
    startsAt: e.startsAt,
    source: {
      name: "Organiser",
      date: e.startsAt.slice(0, 10),
      confidence: "medium",
      confidenceReason: "found by search and confirmed against its own booking link",
      openUrl: e.bookingUrl,
    },
    safetyFlag: null,
    unbacked: false,
    saved: isSavedPick(eventKey(e)),
    categories: ["event"],
    reviewSummary: null,
    whyItFits: [],
  }));
  const existing = db().requests.find((r) => r.id === id);
  if (existing) existing.picks = picks;
  else {
    db().requests.push({
      id, userId: actingUserId(), kind: "places",
      questionText: "what is on near me",
      areaId: searchAreaId(), radiusKm: searchRadiusKm(),
      categories: [], nicheCategories: [], budgetMinor: null,
      audience: "anyone", audienceText: null, includeBrokers: false,
      status: "answered", routerLabel: "places", needsLocalJudgement: false,
      answer: null, picks, createdAt: nowIso(),
    } as AllyRequest);
  }
  return picks;
}

export function eventKey(e: { title: string; startsAt: string; bookingUrl: string }): string {
  const basis = `${e.bookingUrl || ""}|${e.title}|${e.startsAt}`;
  /* FNV-1a: short, stable, and dependency-free. This is an identifier, not
     a security boundary. */
  let h = 0x811c9dc5;
  for (let i = 0; i < basis.length; i += 1) {
    h ^= basis.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `ev-${h.toString(36)}`;
}

export async function eventsForHome(): Promise<
  Array<{ title: string; startsAt: string; placeName: string; bookingUrl: string }>
> {
  const me = currentUser();
  const area = areas.areaById(searchAreaId());
  /* The landmark names the spot better than its area does - "near Tibet
     Road" finds what "Upper Sichey" would miss - so it leads, with the
     area behind it for context. */
  const where = me.searchOrigin === "landmark" && me.searchLandmark
    ? (area ? `${me.searchLandmark}, ${area.name}` : me.searchLandmark)
    : area?.name ?? "";
  /* PM 2026-12-27: no resolved area (e.g. an unplaceable landmark) must not
     blank the events rail - fall back to the person's home area name. */
  const whereFinal = where || me.homeAreaName || "";
  if (!whereFinal) return [];
  let events: Array<{ title: string; startsAt: string; placeName: string; bookingUrl: string }> = [];
  try {
    ({ events } = await eventsClient().search({ areaName: whereFinal, lookaheadDays: EVENTS_LOOKAHEAD_DAYS, prefs: interestTags() }));
  } catch (e) {
    console.warn("events search failed, serving the last good list -",
      e instanceof Error ? e.message : String(e));
    events = [];
  }
  /* THE THIRD RAIL IS NOT EXEMPT, in either direction.
     PM 2026-12-14: a recommendation "can be part of only 1 of these 3". An
     event has no place id - it is a title, a date and a booking link - so
     the only thing it shares with a pick is the VENUE's name.
     But only a venue the person can SEE is a duplicate: Home renders the
     first four Essentials, and matching the whole list meant an invisible
     ninth Essential suppressed its venue's event (PM report 2026-12-20). */
  /* Read, never build - the same rule as the rail above. */
  const shownNames = [
    ...(db().requests.find((r) => r.id === homeListId("r-essentials"))?.picks ?? [])
      .slice(0, ESSENTIALS_SHOWN),
    ...(db().requests.find((r) => r.id === homeListId("r-foryou"))?.picks ?? []),
  ].map((p) => p.name);
  const fresh = withoutShownVenues(events, shownNames);
  /* PM 2026-12-17, constitutional: "curation must NEVER vanish". Essentials
     and For You each keep a last good list; this rail kept nothing, so one
     throw or one empty search - a rate-limited key, an outage - read
     "Nothing on just yet" while something was in fact on. The fallback is
     filtered to events that have not already happened, because a rail that
     never empties must still never show something that is over. */
  const key = searchScopeKey();
  if (fresh.length === 0) return stillUpcoming(lastGoodEvents.get(key) ?? []);
  lastGoodEvents.set(key, fresh);
  /* Soonest first, and whatever answers what they told Ally they like ahead
     of what does not. Relevance orders the rail; it never empties it. */
  return rankEvents(fresh, interestTags());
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
/* ------------------------------------------------------------ demo locals -- */

/* PM 2026-12-16, demo only: when an ask goes out (housing from an area row,
   or ask-locals from a pick), make sure ~10 LOCALS of that area exist so the
   map has pins. A fixed pool of at most 20 demo locals is created IN THE
   DATABASE (mirrored to Supabase); when the area changes, existing pool
   members are REASSIGNED (home area updated) instead of creating more.
   Production has real onboarded locals; this is gated to development unless
   ALLY_DEMO_LOCALS=1/0 forces it. */
const DEMO_LOCAL_POOL_MAX = 20;
const DEMO_LOCAL_NAMES: Array<[string, "woman" | "man"]> = [
  ["Ananya Rao", "woman"], ["Vikram Shetty", "man"], ["Meera Iyer", "woman"],
  ["Arjun Nair", "man"], ["Kavya Reddy", "woman"], ["Rohan Patel", "man"],
  ["Ishita Bose", "woman"], ["Karthik Menon", "man"], ["Divya Sharma", "woman"],
  ["Nikhil Rao", "man"], ["Pooja Kulkarni", "woman"], ["Sanjay Gupta", "man"],
  ["Lakshmi Pillai", "woman"], ["Amit Verma", "man"], ["Ritu Singh", "woman"],
  ["Vivek Hegde", "man"], ["Sneha Kulkarni", "woman"], ["Manish Tiwari", "man"],
  ["Farah Khan", "woman"], ["Deepak Jain", "man"],
];

function demoLocalsEnabled(): boolean {
  const v = (process.env.ALLY_DEMO_LOCALS ?? "").trim().toLowerCase();
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  /* Demo data only ever in the dev server; production relies on real users. */
  return process.env.NODE_ENV === "development";
}

function setDemoLocalArea(u: User, areaId: string): void {
  const area = areas.areaById(areaId);
  u.homeAreaId = areaId;
  u.homeAreaName = area?.name ?? null;
  if (area) u.cityId = area.cityId;
  const hs = db().helperSettings.find((h) => h.userId === u.id);
  if (hs) hs.areas = [areaId];
  /* "created in the database, nowhere else": every demo local is mirrored
     (user row + profile carrying the home area) so it is a real DB row
     that can be updated, not an in-memory fiction. */
  persist.mirror(async () => {
    await persist.persistUser({ id: u.id, email: u.email, name: u.displayName, isNew: false });
    await persist.persistProfile(u.id, {
      summaryPrivate: `A local of ${area?.name ?? "the city"} (demo account).`,
      homeArea: area?.name ?? undefined,
      confirmedAt: nowIso(),
    });
  });
}

/** Ensure `want` demo locals belong to `areaId`, reusing the pool (max 20). */
export function ensureDemoLocals(areaId: string, want = 10): void {
  if (!demoLocalsEnabled() || !areaId) return;
  const d = db();
  const pool = d.users.filter((u) => u.accountFlags.includes("demo-local"));
  const assigned = pool.filter((u) => u.homeAreaId === areaId).length;
  let need = Math.min(want, DEMO_LOCAL_POOL_MAX) - assigned;
  if (need <= 0) return;
  /* Reuse first: reassign pool members currently elsewhere. */
  for (const u of pool) {
    if (need <= 0) break;
    if (u.homeAreaId === areaId) continue;
    setDemoLocalArea(u, areaId);
    need--;
  }
  /* Only create new rows while the pool is under the cap. */
  while (need > 0 && pool.length < DEMO_LOCAL_POOL_MAX) {
    const n = pool.length + 1;
    const [name, gender] = DEMO_LOCAL_NAMES[(n - 1) % DEMO_LOCAL_NAMES.length];
    const u: User = {
      id: `demo-local-${n}`,
      email: `demo-local-${n}@demo.ally.local`,
      displayName: `${name} (demo)`,
      initials: rules.initialsFor(name),
      homeAreaName: null, anchorAreaName: null, searchAreaName: null,
      cityId: areas.areaById(areaId)?.cityId ?? null,
      homeAreaId: null,
      anchorAreaId: null,
      searchAreaId: null, searchLandmark: null, searchOrigin: null, searchSeq: 0,
      status: "active",
      memberKind: "settled",
      staffRole: null,
      arrivedOn: null,
      verificationState: "verified",
      verificationDueAt: nowIso(),
      accountFlags: ["demo-local"],
      lanterns: 5,
      yearsInCity: 3,
      languages: [{ code: "en", level: "fluent" }],
      interests: [],
      publicSummary: { summary: `Local of ${areas.areaById(areaId)?.name ?? "the city"} (demo).`, visible: true, agreedAt: nowIso() },
      idDetails: null,
    };
    d.users.push(u);
    pool.push(u);
    d.profiles.push({
      userId: u.id,
      summaryPrivate: `A local of ${areas.areaById(areaId)?.name ?? "the city"} (demo account).`,
      personality: { initiative: "medium", socialEnergy: "ambivert", pace: "steady" },
      budgetDefaultMinor: null, currency: "INR", movedReason: null, stayLength: null,
      movedWith: null, fromAbroad: false, learnings: [], likedPlaces: [],
      absoluteNos: [], confirmedAt: nowIso(),
    } as never);
    d.privateAttributes.push({ userId: u.id, gender, ageBand: null });
    d.helperSettings.push({
      userId: u.id, role: "both", companyFor: "any", areas: [areaId], topics: [],
      languages: ["en"], hours: {}, channels: ["app"], weeklyLimit: null,
      pausedUntil: null, stopped: false,
    });
    setDemoLocalArea(u, areaId);
    need--;
  }
}

export function matchHelpers(req: AllyRequest): MatchOutcome {
  const me = currentUser();
  const questionArea = areas.areaById(req.areaId ?? "");
  /* PM rule 2026-12-03 ("no test data"): no seeded fallback area. Without
     a real question area there is nothing to measure distance from, so
     nobody is notified and the outcome says so. */
  if (!questionArea) return { notified: [], filteredOut: [] };
  const forCompany = req.kind === "company";
  /* PM 2026-12-16 (demo): an ask to locals must have locals to show - make
     sure the area's demo pool exists (created/updated in the DB, capped). */
  /* PM 2026-12-18: the demo pool must exist for ANY ask that has an area,
     not only ask_locals/housing/company - a default ask is kind "places"
     and without this the map had zero locals to pin in dev. */
  if (req.areaId) {
    ensureDemoLocals(req.areaId, 10);
  }
  /* PM 2026-12-16: a curation for an AREA notifies that area's locals; a
     curation for a LANDMARK or a shared POSITION is city-wide - every local
     of the city is notified and shown on the map. */
  const cityWide = me.searchOrigin === "landmark" || me.searchOrigin === "position";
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
    } else if (!cityWide && req.areaOnly && theirArea.id !== questionArea.id) {
      /* PM 2026-12-16: a housing ask from an area row notifies only locals
         OF that area - Ashok Nagar's row asks Ashok Nagar, not a radius. */
      filteredOut.push({ name: u.displayName, reason: `not in ${questionArea.name}` });
      continue;
    } else if (!cityWide && !rules.localAskable(theirArea, questionArea, req.radiusKm)) {
      filteredOut.push({ name: u.displayName, reason: `more than ${req.radiusKm} km from ${questionArea.name}` });
      continue;
    }

    /* Women-only reads a predicate that returns a boolean, never the value. */
    if (req.audience === "women_only" && !isWoman(u.id)) {
      filteredOut.push({ name: u.displayName, reason: "does not match who you asked to hear from" });
      continue;
    }

    /* Companion-flow preferences (PM: hashtags and/or gender and/or an
       optional location - at least one is required at the form, and the
       matcher applies whichever are set). */
    if (req.prefs) {
      const g = req.prefs.gender;
      if (g && g !== "any") {
        const theirs = db().privateAttributes.find((p) => p.userId === u.id)?.gender ?? "undisclosed";
        const want = g === "women" ? "woman" : g === "men" ? "man" : "other";
        if (theirs !== want) {
          filteredOut.push({ name: u.displayName, reason: "does not match the gender preference" });
          continue;
        }
      }
      if (req.prefs.tags.length > 0) {
        const mine = req.prefs.tags.map((t) => t.toLowerCase());
        const shares = u.interests.some((i) => mine.some((t) => i.toLowerCase().includes(t) || t.includes(i.toLowerCase())));
        if (!shares) {
          filteredOut.push({ name: u.displayName, reason: "shares none of the interests you picked" });
          continue;
        }
      }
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
      settings: hs, notifiedThisWeek, topic, areaId: questionArea.id, forCompany, now, cityWide,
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
  return db().privateAttributes.find((p) => p.userId === uid)?.gender === "woman";
}

function topicOf(question: string): string | null {
  const q = question.toLowerCase();
  const topics = ["safety at night", "safety", "PGs", "flats", "housing", "cafés", "groceries",
    "gyms", "schools", "doctors", "getting around", "late-night food", "book clubs"];
  return topics.find((t) => q.includes(t.toLowerCase().replace("és", "e"))) ??
    (/\bsafe|night\b/.test(q) ? "safety at night" : null);
}

function helperScore(u: User, hs: HelperSettings, questionArea: Area, topic: string | null): number {
  const theirArea = areas.areaById(u.homeAreaId ?? "");
  /* PM rule 2026-12-03 ("no test data"): a helper whose home area is not
     in the runtime list contributes no distance signal - not a seeded
     position. */
  const sameArea = theirArea?.id === questionArea.id;
  const locality = sameArea ? 1 : theirArea
    ? Math.max(0, 1 - rules.metresBetween(theirArea.centroid, questionArea.centroid) / 20000)
    : 0;

  const topicScore = topic
    ? hs.topics.some((t) => t.toLowerCase().includes(topic.toLowerCase())) ? 1 : hs.topics.length === 0 ? 0.5 : 0.2
    : 0.5;

  const me = currentUser();
  const shared = u.interests.filter((i) => me.interests.includes(i)).length;
  const taste = Math.min(1, 0.4 + shared * 0.3);

  const weekAgo = Date.now() - 7 * DAY_MS;
  const load = db().notifications.filter((n) => n.helperId === u.id && new Date(n.notifiedAt).getTime() > weekAgo).length;
  const loadScore = hs.weeklyLimit ? Math.max(0, 1 - load / hs.weeklyLimit) : Math.max(0, 1 - load / 10);

  return 0.35 * locality + 0.25 * topicScore + 0.2 * taste + 0.1 * (u.verificationState === "verified" ? 1 : 0.5) + 0.1 * loadScore;
}

export function notifiedFor(rid: string): RequestNotification[] {
  return db().notifications.filter((n) => n.requestId === rid);
}

/* -------------------------------------------------------------------- chat -- */

/**
 * Freezes every unanswered thread past its 7 days (item 14).
 *
 * Lazy, at read time: this build has no scheduler. The real system runs the
 * same rule on a BullMQ timer, which is why the decision lives in rules.ts and
 * only the sweep lives here.
 */
export function freezeStaleThreads(now = new Date()): void {
  for (const t of db().threads) {
    if (rules.shouldFreeze(t, now)) t.state = "frozen";
  }
}

export function myThreads() {
  freezeStaleThreads();
  return db().threads
    .filter((t) => t.participantIds.includes(actingUserId()))
    .sort((a, b) => (b.lastUsedAt ?? b.startedAt).localeCompare(a.lastUsedAt ?? a.startedAt))
    .map((t) => {
      const otherId = t.participantIds.find((p) => p !== actingUserId())!;
      const msgs = db().messages.filter((m) => m.threadId === t.id && m.status !== "blocked");
      const req = t.requestId ? requestById(t.requestId) : undefined;
      return {
        thread: t,
        person: publicPerson(otherId)!,
        requestSummary: req?.questionText ?? "A conversation on Ally",
        lastMessage: msgs.length ? msgs[msgs.length - 1].body : null,
        /* One status per thread, and one place that decides it (item 12). */
        status: rules.threadStatus(t),
        frozen: t.state === "frozen",
        unread: 0,
      };
    });
}

/* Every question this person has put to locals, newest ACTIVITY first.
 *
 * PM 2026-12-07, verbatim: "previous questions posted to all locals in an
 * area or selected locals should be listed in the order of date at which
 * update was obtained for the question. Update date is updated once any
 * local or selected local responds to the question. We should show the
 * question, date posted, date updated, posted to {Locals of {area}} or
 * posted to {name of the local}, Response. when question is posted to all
 * locals in the area, the response can comprise of response from different
 * locals in the area. Different response must be clearly distinguished and
 * made visible."
 *
 * Question-centric, which is the whole point: myThreads() is
 * THREAD-centric, so three locals answering one question produced three
 * unrelated rows and the question appeared three times. Here one question
 * is one row and the replies sit under it, grouped by who wrote them.
 *
 * updatedAt is DERIVED, never stored. A stored column would have to be
 * written at every point a reply can arrive and would be wrong the first
 * time one of those paths forgot. It is the newest reply across every
 * thread on the request, and null while nobody has answered - a question
 * with no answer has not been updated, so it sorts on its posted date.
 * Only replies FROM OTHERS count: the asker's own follow-up message is not
 * an update, or every question would bump itself.
 */
export function myQuestions() {
  freezeStaleThreads();
  const me = actingUserId();

  return db().requests
    /* Home's own cached lists are requests too, and nobody asked them.
       Without this they appeared in /chats as questions the person had
       put to locals ("groceries, pharmacy, salon and transport near me"). */
    .filter((r) => r.userId === me && !isHomeListRequest(r.id))
    /* PM 2026-12-17: one chat-list entry PER SESSION - a continuing home
       chat updates its single entry instead of adding one per question. */
    .filter((r, _i, all) => {
      if (!r.sessionId) return true;
      const latest = all.filter((x) => x.sessionId === r.sessionId)
        .reduce((a, b) => (a.createdAt >= b.createdAt ? a : b));
      return latest.id === r.id;
    })
    .map((r) => {
      const threads = db().threads.filter((t) => t.requestId === r.id);

      /* One group per local who actually said something. A notified local
         who never replied is not a response and is not shown as one. */
      const responses = threads
        .map((t) => {
          const otherId = t.participantIds.find((pid) => pid !== me);
          const msgs = db().messages
            .filter((m) => m.threadId === t.id && m.status !== "blocked" && m.senderId !== me)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          return {
            threadId: t.id,
            person: otherId ? publicPerson(otherId) : null,
            /* each reply carries the acting person's vote on it, if any */
            messages: msgs.map((m) => ({ ...m, vote: responseVoteOf(m.id) })),
          };
        })
        .filter((g) => g.person !== null && g.messages.length > 0)
        .sort((a, b) =>
          b.messages[b.messages.length - 1].createdAt
            .localeCompare(a.messages[a.messages.length - 1].createdAt));

      const updatedAt = responses.length
        ? responses[0].messages[responses[0].messages.length - 1].createdAt
        : null;

      /* Who it went to, from the record rather than a guess. A question put
         to one named local reads as that person; anything wider reads as
         the area, because naming every local would be a roll call the
         person never asked for. */
      const notified = db().notifications.filter((n) => n.requestId === r.id);
      const area = r.areaId ? areas.areaById(r.areaId) : undefined;
      const single =
        notified.length === 1 ? publicPerson(notified[0].helperId)
        : notified.length === 0 && responses.length === 1 ? responses[0].person
        : null;

      /* Already in the case it is read in - "Posted to locals of
         Koramangala". The screen used to lowercase this whole string to
         make it follow "Posted to", which also lowercased the area:
         "locals of koramangala". A place name is a proper noun wherever
         it appears. */
      const postedTo = single
        ? single.displayName
        : area
          ? `locals of ${area.name}`
          : "locals in your city";

      /* A question asked to the HOME CHATBOT carries its session id: it was
         never posted to any local, so the screen must not say "Posted to
         locals of ...". The thread's Q&A comes from the session itself -
         the last question and answer in it being the entry's question. */
      const cbSession = r.sessionId ? chatbotSessionById(r.sessionId) : undefined;
      /* PM 2026-12-24: every area the question was posted to (multi-select
         "Where should Ally look?", max 5) - the My Queries card shows one
         pin per area. */
      const areaIds = (r.areaIds && r.areaIds.length > 0 ? r.areaIds : r.areaId ? [r.areaId] : []);
      const areaNames = areaIds
        .map((aid) => areas.areaById(aid)?.name)
        .filter((n): n is string => !!n);
      /* PM 2026-12-24: the Find-Company preferences as pins too - gender
         as its label, each interest as #tag - shown under the question
         in My Queries next to the area pins. */
      const prefLabels: string[] = [];
      if (r.prefs) {
        if (r.prefs.gender && r.prefs.gender !== "any") {
          prefLabels.push(r.prefs.gender === "women" ? "Women" : r.prefs.gender === "men" ? "Men" : r.prefs.gender);
        }
        for (const t of r.prefs.tags ?? []) prefLabels.push(`#${t}`);
      }
      return {
        request: r,
        questionText: r.questionText,
        postedAt: r.createdAt,
        updatedAt,
        postedTo,
        areaNames,
        prefLabels,
        postedToKind: (single ? "person" : "area") as "person" | "area",
        isChatbot: r.sessionId != null,
        chatbotMessages: cbSession
          ? cbSession.messages.map((m) => ({
              id: m.id, role: m.role, text: m.text, at: m.at,
              sources: m.sources ?? [], vote: chatbotVoteOf(m.id),
            }))
          : [],
        responses,
        replyCount: responses.reduce((n, g) => n + g.messages.length, 0),
        localCount: responses.length,
      };
    })
    /* Newest activity first: the reply date when there is one, else the
       date it was posted (PM 2026-12-07). */
    .sort((a, b) => (b.updatedAt ?? b.postedAt).localeCompare(a.updatedAt ?? a.postedAt));
}

export function threadById(tid: string): Thread | undefined {
  freezeStaleThreads();
  return db().threads.find((t) => t.id === tid);
}

/** The acting person's vote on one reply, if any (PM 2026-12-16). */
export function responseVoteOf(messageId: string): "like" | "dislike" | null {
  const f = db().responseFeedback.find((x) => x.messageId === messageId && x.userId === actingUserId());
  return f ? f.action : null;
}

/** A like or dislike on a local's reply (PM 2026-12-16): the vote is stored
 *  as user -> question -> response -> like/dislike + datetime and mirrored
 *  to the database; a LIKE also awards the replying local a Lantern (an
 *  un-like reverses it), a dislike is recorded without a Lantern. Pressing
 *  the same thumb again takes the vote back. One person cannot vote on
 *  their own message. */
export function recordResponseFeedback(messageId: string, action: "like" | "dislike"): void {
  const m = db().messages.find((x) => x.id === messageId);
  if (!m) return;
  const me = actingUserId();
  if (m.senderId === me) return;
  const t = threadById(m.threadId);
  const requestId = t?.requestId ?? null;
  const at = nowIso();

  const existing = db().responseFeedback.find((f) => f.messageId === messageId && f.userId === me);
  if (existing && existing.action === action) {
    /* toggle-off */
    db().responseFeedback = db().responseFeedback.filter((f) => f !== existing);
    if (action === "like") {
      db().lanternEvents.push({ userId: m.senderId, delta: -1, reason: "response_unliked", threadId: m.threadId });
    }
    persist.mirror(async () => {
      await mirrorUserRow(me);
      await persist.persistResponseFeedbackRemoval(me, messageId, action);
    });
    return;
  }
  if (existing) {
    db().responseFeedback = db().responseFeedback.filter((f) => f !== existing);
    if (existing.action === "like") {
      db().lanternEvents.push({ userId: m.senderId, delta: -1, reason: "response_unliked", threadId: m.threadId });
    }
    persist.mirror(() => persist.persistResponseFeedbackRemoval(me, messageId, existing.action));
  }
  db().responseFeedback.push({ userId: me, requestId, messageId, action, at });
  if (action === "like") {
    db().lanternEvents.push({ userId: m.senderId, delta: 1, reason: "response_liked", threadId: m.threadId });
  }
  persist.mirror(async () => {
    await mirrorUserRow(me);
    await persist.persistResponseFeedback(me, requestId, messageId, action, at);
    if (action === "like") {
      await persist.persistLanternEvent(m.senderId, 1, "response_liked", m.threadId);
    }
  });
}

export function messagesIn(tid: string): Message[] {
  return db().messages
    .filter((m) => m.threadId === tid)
    .filter((m) => m.status !== "blocked" || m.senderId === actingUserId())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Persist, then check, then deliver. The row exists before any check runs, so
 * a crash leaves a pending row rather than a lost message (PRD 9.3).
 */
export function sendMessage(tid: string, body: string): {
  message: Message;
  blocked: boolean;
  strike?: "warning" | "under_review";
} {
  const t = threadById(tid);
  if (!t || !t.participantIds.includes(actingUserId())) throw new Error("forbidden");
  /* The missing composer is not the enforcement: a replayed form has to be
     refused here (items 13, 14). */
  if (t.state === "frozen") throw new Error("thread is frozen");

  const msg: Message = {
    id: id("m"), threadId: tid, senderId: actingUserId(),
    body: body.trim(), status: "pending", blockReason: null, createdAt: nowIso(),
  };
  db().messages.push(msg);

  // 1. banned-word list, in code
  let verdict = rules.bannedWordCheck(msg.body);

  // 2. STUB for the chat content check. Same shape as the real call.
  if (verdict.decision === "allow") {
    const misuse = rules.misuseCheck(msg.body);
    if (misuse === "dating") verdict = { decision: "block", reason: "Ally isn't a dating app. This can't be sent." };
    if (misuse === "locating") verdict = { decision: "block", reason: "Asking for someone's exact location isn't allowed on Ally." };
    if (misuse === "promotion") verdict = { decision: "block", reason: "Ally isn't an advertising platform." };
  }

  if (verdict.decision === "block") {
    msg.status = "blocked";
    msg.blockReason = verdict.reason;
    const prior = db().strikes.filter((s) => s.userId === actingUserId()).length;
    const kind = prior === 0 ? "warning" : "under_review";
    db().strikes.push({ userId: actingUserId(), messageId: msg.id, kind });
    if (kind === "under_review") {
      db().cases.unshift({
        id: id("case"), kind: "ai_flag", subjectId: actingUserId(), reportId: null,
        urgency: rules.urgencyFor({ kind: "ai_flag", priorUpheld: 0 }),
        triageReason: "Second blocked message. The account is under review.",
        slaDueAt: rules.slaDueAt(new Date()).toISOString(), state: "open", createdAt: nowIso(),
      });
    }
    void mirrorThreadAndMessage(t, msg);
    return { message: msg, blocked: true, strike: kind };
  }

  msg.status = "sent";
  t.lastUsedAt = nowIso();
  t.state = "open";
  void mirrorThreadAndMessage(t, msg);
  return { message: msg, blocked: false };
}

/** Collapses on leaving the thread for another screen, not on leaving the app. */
export function collapseThread(tid: string): void {
  const t = threadById(tid);
  if (t && t.state === "open") t.state = "collapsed";
}

/** The conversation, its participants and the message, to the database
    mirror - persist-before-deliver, so the ledger holds what actually
    happened even if the demo restarts. */
function mirrorThreadAndMessage(t: Thread, msg: Message): void {
  /* CHAINED, for two foreign keys that were both losing a race
     (verified against the live database 2026-12-06, every chat table
     empty):

     1. messages.thread_id references threads(id). persistThread and
        persistMessage were fired as two independent unawaited promises,
        so the message could reach PostgREST first and 400 on the FK -
        silently. "Persist-before-deliver" has to mean persist IN ORDER.
     2. thread_participants.user_id and messages.sender_id both
        reference users(id), and persistUser only ever ran for the
        ACTING user (their own onboarding confirm). A local you talk to
        has no mirrored users row, so the participant write failed for
        every conversation. Every participant's row is written first. */
  const participants = [
    { userId: t.participantIds[0], role: "asker" },
    ...t.participantIds.slice(1).map((pid) => ({ userId: pid, role: "helper" })),
  ];
  persist.mirror(async () => {
    for (const pid of t.participantIds) {
      const u = userById(pid);
      if (u) {
        await persist.persistUser({
          id: u.id, email: u.email, name: u.displayName,
          isNew: u.memberKind === "newcomer",
        });
      }
    }
    await persist.persistThread(
      {
        id: t.id, requestId: t.requestId, kind: t.kind, state: t.state,
        startedAt: t.startedAt, lastMessageAt: t.lastUsedAt,
        endedAt: t.state === "frozen" || t.state === "closed" ? t.lastUsedAt : null,
      },
      participants,
      /* The REAL request, so the requests row the thread references exists
         before the thread is written - and carries the real question, kind,
         area and status instead of a placeholder. */
      t.requestId ? requestById(t.requestId) ?? null : null
    );
    await persist.persistMessage({
      id: msg.id, threadId: msg.threadId, senderId: msg.senderId,
      body: msg.body, status: msg.status, createdAt: msg.createdAt,
    });
  });
}

/** A helper's reply, judged (AI when the key is set, rules otherwise), and
    the Lantern awarded once per conversation when the reply was a
    meaningful answer - the PM's rule, a recorded divergence from R-19. */
export function applyReplyAssessment(
  threadId: string, messageId: string, helperId: string,
  meaningful: boolean, rationale: string, model: string | null
): void {
  const t = threadById(threadId);
  if (!t) return;
  /* helper_reply_assessments.helper_id and lantern_events.user_id both
     reference users(id) - and the HELPER is exactly the person whose row
     their own onboarding never wrote into this mirror. Row first, then
     the assessment, then the award. */
  const earns = meaningful && !db().lanternEvents.some(
    (e) => e.threadId === threadId && e.reason === "meaningful_reply" && e.userId === helperId
  );
  const award = earns ? rules.meaningfulReplyFor() : null;
  if (award) {
    db().lanternEvents.push({ userId: helperId, delta: award.delta, reason: award.reason, threadId });
  }
  persist.mirror(async () => {
    await mirrorUserRow(helperId);
    await persist.persistReplyAssessment(threadId, messageId, helperId, meaningful, rationale, model);
    if (award) {
      await persist.persistLanternEvent(helperId, award.delta, award.reason, threadId);
    }
  });
}

/** Judge a helper's reply and apply the assessment. Fire-and-forget: the
    message is already delivered; the judgement lands when it lands. */
export async function judgeReply(threadId: string, messageId: string): Promise<void> {
  const t = threadById(threadId);
  if (!t) return;
  const msg = db().messages.find((m) => m.id === messageId && m.threadId === threadId);
  if (!msg || msg.status === "blocked") return;
  /* Only a HELPER's reply can earn: the asker is the thread's first
     participant (openThread puts them there). */
  if (msg.senderId === t.participantIds[0]) return;
  const a = await assessReply(msg.body);
  applyReplyAssessment(threadId, messageId, msg.senderId, a.meaningful, a.rationale, a.model);
}

/** The asker's "did this help?" answer: a yes adds the bonus Lanterns on
    top of the reply's (recorded divergence from R-19: a yes was the only
    gate; now a meaningful reply earns too). */
export function recordOutcome(tid: string, helped: boolean): void {
  const t = threadById(tid);
  if (!t || t.outcome) return;
  t.outcome = { helped, answeredAt: nowIso() };
  /* The question has been answered, so the thread is done (item 13). Asking
     again creates a new request, and a new thread with it. */
  t.state = "frozen";

  const award = rules.lanternFor({ helped });
  /* The outcome itself is the ledger too: which conversation, which asker,
     helped or not, when. */
  /* thread_outcomes references BOTH threads(id) and users(id), and
     lantern_events references the HELPER's users row - the one person
     whose row onboarding never wrote here. Chained, asker row first. */
  const askerId = actingUserId();
  const answeredAt = t.outcome.answeredAt;
  const otherId = award ? t.participantIds.find((p) => p !== askerId)! : null;
  const already = award
    ? db().lanternEvents.some((e) => e.threadId === tid && e.reason === award.reason)
    : true;
  if (award && otherId && !already) {
    db().lanternEvents.push({ userId: otherId, delta: award.delta, reason: award.reason, threadId: tid });
  }
  persist.mirror(async () => {
    await mirrorUserRow(askerId);
    await persist.persistOutcome(tid, askerId, helped, answeredAt);
    if (award && otherId && !already) {
      await mirrorUserRow(otherId);
      await persist.persistLanternEvent(otherId, award.delta, award.reason, tid);
    }
  });
}

export function openThread(requestId: string, participantId: string): Thread {
  /* A frozen or closed thread is never revived: a later question gets a new
     one (item 13). */
  const existing = db().threads.find(
    (t) => t.requestId === requestId && t.participantIds.includes(participantId)
      && t.state !== "frozen" && t.state !== "closed",
  );
  if (existing) return existing;

  const wasNotified = db().notifications.some(
    (n) => n.requestId === requestId && n.helperId === participantId,
  );
  if (!wasNotified) throw new Error("forbidden");

  const req = requestById(requestId)!;
  const t: Thread = {
    id: id("t"), requestId,
    kind: req.kind === "housing" ? "housing" : req.kind === "company" ? "company" : "locals",
    state: "open", participantIds: [actingUserId(), participantId],
    startedAt: nowIso(), lastUsedAt: nowIso(), outcome: null,
  };
  db().threads.unshift(t);

  /* The helper's first reply, so the thread is not an empty room. In the real
     system this arrives over the socket when a person actually answers. */
  const p = publicPerson(participantId)!;
  db().messages.push({
    id: id("m"), threadId: t.id, senderId: participantId,
    body: openingLine(req, p), status: "sent", blockReason: null, createdAt: nowIso(),
  });
  const n = db().notifications.find((x) => x.requestId === requestId && x.helperId === participantId);
  if (n) n.repliedAt = nowIso();

  return t;
}

function openingLine(req: AllyRequest, p: PublicPerson): string {
  if (req.kind === "housing") return `Hi! I might know a place. What's your budget and when do you need it from?`;
  if (req.kind === "company") return `Hi! That sounds good. Which day were you thinking?`;
  if (/safe/i.test(req.questionText)) return `Hi! I've lived in ${p.areaName} a while. Which lane do you mean?`;
  return `Hi! Happy to help with that. What exactly do you want to know?`;
}

/* ---------------------------------------------------------- block, report -- */

export function blockUser(uid: string): void {
  if (db().blocks.some((b) => b.blockerId === actingUserId() && b.blockedId === uid)) return;
  db().blocks.push({ blockerId: actingUserId(), blockedId: uid });
  for (const t of db().threads) {
    if (t.participantIds.includes(uid) && t.participantIds.includes(actingUserId())) t.state = "closed";
  }
}

export function isBlocked(uid: string): boolean {
  return db().blocks.some((b) => b.blockerId === actingUserId() && b.blockedId === uid);
}

export function fileReport(input: {
  subjectId: string;
  threadId: string | null;
  reason: Report["reason"];
  details: string | null;
  conversationShared: boolean;
  blockToo: boolean;
  /** Screenshot proof attached in the popup (PM 2026-12-16: max 2, each at
   *  most 5 MB, images only - validated at the action). */
  attachments?: Array<{ name: string; size: number; type: string }>;
}): Report {
  const r: Report = {
    id: id("rep"), reporterId: actingUserId(), subjectId: input.subjectId,
    threadId: input.threadId, reason: input.reason, details: input.details,
    conversationShared: input.conversationShared && input.threadId !== null,
    createdAt: nowIso(), status: "received", outcome: null,
    attachments: input.attachments && input.attachments.length > 0 ? input.attachments : undefined,
  };
  db().reports.unshift(r);

  const priorUpheld = 0;
  db().cases.unshift({
    id: id("case"), kind: "report", subjectId: input.subjectId, reportId: r.id,
    urgency: rules.urgencyFor({ kind: "report", reason: input.reason, priorUpheld }),
    triageReason: `Reported for ${input.reason.replace(/_/g, " ")}. ${priorUpheld} prior upheld reports.`,
    slaDueAt: rules.slaDueAt(new Date()).toISOString(), state: "open", createdAt: nowIso(),
  });

  if (input.blockToo) blockUser(input.subjectId);
  return r;
}

export function myReports(): Report[] {
  return db().reports.filter((r) => r.reporterId === actingUserId());
}

/* ------------------------------------------------------------- moderation -- */

export function queue(): Array<ModerationCase & { nearBreach: boolean; breaching: boolean; subject: PublicPerson }> {
  return db().cases
    .filter((c) => c.state !== "decided")
    .sort((a, b) => b.urgency - a.urgency || a.slaDueAt.localeCompare(b.slaDueAt))
    .map((c) => ({
      ...c,
      nearBreach: rules.isNearBreach(c),
      breaching: rules.isBreaching(c),
      subject: publicPerson(c.subjectId)!,
    }));
}

export function caseById(cid: string) {
  const c = db().cases.find((x) => x.id === cid);
  if (!c) return null;
  const report = c.reportId ? db().reports.find((r) => r.id === c.reportId) ?? null : null;

  /* The thread is included ONLY when the reporter shared it. It is not fetched
     and nulled, it is never fetched (PRD 9.4). */
  const conversation =
    report && report.conversationShared && report.threadId
      ? messagesIn(report.threadId).map((m) => ({ ...m, senderName: userById(m.senderId)!.displayName }))
      : null;

  /* The ID check's own material, for the moderator's eyes only: what the
     document says, the age group it implies, and any mismatch with the
     profile - the last as one computed line, because the stored age band
     itself is the owner's private view and leaves it only as this
     comparison. */
  const subjectUser = userById(c.subjectId);
  const privRow = db().privateAttributes.find((x) => x.userId === c.subjectId);
  const idRead =
    c.kind === "id_check" && subjectUser?.idDetails && privRow
      ? {
          name: subjectUser.idDetails.name,
          dob: subjectUser.idDetails.dob,
          band: rules.ageBandFromDob(subjectUser.idDetails.dob),
          mismatch: rules.idMismatchLine(subjectUser.idDetails, {
            displayName: subjectUser.displayName,
            ageBand: privRow.ageBand,
          }),
        }
      : null;

  return {
    case: { ...c, nearBreach: rules.isNearBreach(c), breaching: rules.isBreaching(c) },
    subject: publicPerson(c.subjectId)!,
    reporter: report ? publicPerson(report.reporterId)! : null,
    report,
    conversation,
    priorReports: db().reports.filter((r) => r.subjectId === c.subjectId).length - (report ? 1 : 0),
    idRead,
  };
}

export function decideCase(cid: string, action: string, rationale: string): void {
  const c = db().cases.find((x) => x.id === cid);
  if (!c) return;
  c.state = "decided";

  const subject = userById(c.subjectId);
  if (!subject) return;

  if (action === "uphold_remove") {
    subject.status = "removed";
    const reset = rules.lanternResetFor({ lanterns: lanternsOf(subject.id) });
    if (reset) {
      db().lanternEvents.push({ userId: subject.id, delta: reset.delta, reason: reset.reason, threadId: null });
      /* lantern_events.user_id references users(id). */
      const sid = subject.id;
      persist.mirror(async () => {
        await mirrorUserRow(sid);
        await persist.persistLanternEvent(sid, reset.delta, reset.reason, null);
      });
    }
    for (const t of db().threads) if (t.participantIds.includes(subject.id)) { t.state = "closed"; }
  }
  if (action === "relabel_broker" && !subject.accountFlags.includes("broker")) subject.accountFlags.push("broker");
  if (action === "relabel_business" && !subject.accountFlags.includes("business")) subject.accountFlags.push("business");

  /* The ID check's own two outcomes. A pass VERIFIES the person and, by
     default, writes what the ID says onto the profile: the name printed
     on the document, and the age group the printed date of birth puts
     them in. There is no second confirmation - that is the point of the
     check; the document outranks whatever the profile said before. A
     fail returns the person to unverified and drops the ID's reading, so
     a fresh document can be submitted. */
  if (c.kind === "id_check") {
    if (action === "verify_id") {
      subject.verificationState = "verified";
      const read = subject.idDetails;
      if (read) {
        subject.displayName = read.name;
        subject.initials = rules.initialsFor(read.name);
        const band = rules.ageBandFromDob(read.dob);
        const priv = db().privateAttributes.find((x) => x.userId === subject.id);
        if (band && priv) priv.ageBand = band;
      }
      /* The decision is persisted too, so a verified badge survives a cold
         lambda; only the band is kept, never the exact date of birth. */
      persist.mirror(() => persist.persistKycUpload(subject.id, {
        state: "verified",
        docType: null,
        docSizeBytes: null,
        nameOnId: read?.name ?? null,
        ageBand: read ? rules.ageBandFromDob(read.dob) : null,
        submittedAt: nowIso(),
      }));
    }
    if (action === "reject_id") {
      subject.verificationState = "unverified";
      subject.idDetails = null;
      persist.mirror(() => persist.persistKycUpload(subject.id, {
        state: "unverified",
        docType: null,
        docSizeBytes: null,
        nameOnId: null,
        ageBand: null,
        submittedAt: nowIso(),
      }));
    }
  }

  if (c.reportId) {
    const r = db().reports.find((x) => x.id === c.reportId);
    if (r) {
      r.status = "decided";
      r.outcome =
        action === "uphold_remove"
          ? `This person was removed from Ally on ${new Date().toISOString().slice(0, 10)} and can't come back.`
          : action === "no_action"
            ? "We reviewed this and took no action."
            : "We relabelled this account.";
    }
  }
  void rationale;
}

/* -------------------------------------------------------------------- plan -- */

/** Set or clear the date the person wants a step done by.
 *
 *  Validated rather than trusted: a YYYY-MM-DD that is a real date, or
 *  null. Ally never sets one itself (PM 2026-12-07). */
/** today + N calendar months, as an ISO date (month overflow rolls the year). */
function addMonthsIso(iso: string, months: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function setPlanTargetDate(stepId: string, date: string | null): void {
  const step = db().planSteps.find((s) => s.id === stepId && s.userId === actingUserId());
  if (!step) return;
  if (date === null || date === "") { step.targetDate = null; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return;
  /* A "done by" date is the person's own target: never in the past, never
     more than six months out. The input carries the same min/max, so this
     only guards a posted form. */
  const today = seed.TODAY();
  if (date < today || date > addMonthsIso(today, 6)) return;
  step.targetDate = date;
}

/** PM rule 2026-12-09, verbatim: "Remove seeded data - Bangalore. Always
 *  inform about the city the user has moved to. Fetch data about the city
 *  from latest credible sources only considering today's date". The plan's
 *  words are no longer one city's seeded content: they are fetched for
 *  the person's OWN city as of TODAY (lib/planContent.ts), kept for the
 *  day so the screen renders from the record, and a new day fetches again.
 *  The plan page awaits this before reading the view. */
export async function ensureCityPlanContent(): Promise<void> {
  const userId = actingUserId();
  if (!userId) return;
  const u = db().users.find((x) => x.id === userId);
  const cityId = u?.cityId ?? "";
  const today = seed.TODAY();
  const existing = cityPlanRecords().find(
    (r) => r.userId === userId && r.cityId === cityId && r.asOf === today,
  );
  if (existing) return;
  const cityName = myCityNameOf(userId);
  const { asOf, items } = await planContent.fetchCityPlanContent(cityName, today);
  const rest = cityPlanRecords().filter((r) => !(r.userId === userId && r.cityId === cityId));
  db().cityPlanContent = [...rest, { userId, cityId, asOf, items }];
}

/** The city the person moved to, by name - on every plan row's source
 *  line and the getting-around card (PM rule 2026-12-09: always inform
 *  about the city the user has moved to). A person whose onboarding has
 *  not named a city gets "your city", never some seeded other city. */
function myCityNameOf(uid: string): string {
  const u = db().users.find((x) => x.id === uid);
  const name = u?.cityId ? cities.cityById(u.cityId)?.name : undefined;
  return name ?? "your city";
}

/** The text one plan item shows: today's fetched content for the
 *  person's own city when it exists, and the city-agnostic skeleton
 *  otherwise (the skeleton carries no other city's data either). */
function itemText(
  item: ContentItem,
  fetched: Record<string, CityPlanItem> | null,
  cityName: string,
): { title: string; bodyMd: string; phoneNumbers: string[]; officialLinks: Array<{ label: string; url: string }> } {
  const f = fetched?.[item.id];
  return {
    title: f?.title ?? (item.id === "ci-getting-around" ? `Getting around ${cityName}` : item.title),
    bodyMd: f?.body ?? item.bodyMd,
    phoneNumbers: f?.phoneNumbers ?? item.phoneNumbers,
    officialLinks: f?.officialLinks ?? item.officialLinks,
  };
}

export function planView() {
  const p = profile();
  const userId = actingUserId();
  const today = seed.TODAY();
  const cityName = myCityNameOf(userId);
  const record = cityPlanRecords().find((r) => r.userId === userId);
  const fetched = record && record.asOf === today ? record.items : null;
  /* What the source line says the content was checked: today's fetch, or
     today itself while the fetch has not run (the page awaits it first).
     A record from an earlier day is stale - the review machinery keeps
     its flag, only the on-screen warning section is gone (PM 2026-12-09). */
  const asOf = record?.asOf ?? today;
  /* A deleted to do (PM 2026-12-09) is the person's own removal: the row
     stays, so provisioning never re-seeds it, but it is never shown again. */
  const steps = db().planSteps.filter((s) => s.userId === actingUserId() && !s.removedAt);

  /* A custom step (the person's own item) has no content item behind it; it
     is shown wherever the person placed it in the sequence. Ally's steps
     are shown only when the content applies: the PM's rule 2026-12-07 is
     that nothing which depends on WHERE the person lives appears before a
     place is found, and informational items are never plan steps at all. */
  const rows = steps
    .map((s) => {
      if (s.customTitle) return { step: s, item: null as ContentItem | null };
      const item = seed.contentItems.find((c) => c.id === s.contentItemId);
      return item ? { step: s, item } : null;
    })
    .filter((x): x is { step: PlanStep; item: ContentItem | null } => x !== null)
    .filter(({ step, item }) => {
      if (step.customTitle) return true;
      if (item === null || item.informational) return false;
      /* PM 2026-12-23: a step the person already marked done (or skipped)
         STAYS on the screen as done - marking "Select the area to stay"
         done sets hasPlace, which makes the item stop "applying", and the
         old filter then hid the very row that was just completed. */
      if (step.status === "done" || step.status === "skipped" || step.status === "not_relevant") return true;
      return appliesTo(item, p);
    });

  /* The PM's sequence (2026-12-07): housing first, then the home, then the
     essential stores and medical, then everyday and personal, then food and
     free time, then getting around, then formalities. Inside a group the
     step's position is the sequence; positions are fractional between
     seeded steps, so a person's own item sits exactly where they put it. */
  const order: ContentItem["group"][] = ["area", "home", "essentials", "everyday", "leisure", "transport", "formalities"];
  const groups = order
    .map((g) => ({
      group: g,
      steps: rows
        .filter(({ step }) => step.group === g)
        .sort((a, b) => a.step.position - b.step.position)
        .map((r) => viewStep(r, fetched, cityName, asOf)),
    }))
    .filter((g) => g.steps.length > 0);

  /* Information, not a to-do (PM, 2026-12-07, on fares): the getting-around
     section is something to read. It is not a step, has no Done or Skip,
     and never counts in progress. Its words come from the same fetched
     city content as the steps (PM rule 2026-12-09), and its source line
     names the person's own city, checked today. */
  const info = seed.contentItems
    .filter((c) => c.informational && appliesTo(c, p))
    .map((item) => {
      const t = itemText(item, fetched, cityName);
      return {
        id: item.id,
        title: t.title,
        bodyMd: t.bodyMd,
        source: {
          name: `Ally checked content, ${cityName}`,
          lastCheckedAt: asOf,
          stale: asOf < today,
        },
        ownerName: item.ownerName,
      };
    });

  const all = groups.flatMap((g) => g.steps);
  return {
    groups,
    info,
    hasPlace: p.hasPlace,
    progress: { done: all.filter((s) => s.status === "done").length, total: all.length },
  };
}

/** One row of the plan, from the fetched city content or the person's own. */
function viewStep(
  { step, item }: { step: PlanStep; item: ContentItem | null },
  fetched: Record<string, CityPlanItem> | null,
  cityName: string,
  asOf: string,
) {
  if (item === null) {
    return {
      id: step.id,
      group: step.group,
      title: step.renamedTitle ?? step.customTitle!,
      custom: true,
      status: step.status,
      targetDate: step.targetDate ?? null,
      createdAt: step.createdAt ?? null,
      completedAt: step.completedAt ?? null,
      hint: null,
      reorderNote: step.reorderNote,
      bodyMd: "Something you added to your own plan. Ally will not invent details for it - ask locals for the specifics.",
      phoneNumbers: [] as string[],
      officialLinks: [] as Array<{ label: string; url: string }>,
      source: {
        name: "You added this",
        lastCheckedAt: (step.createdAt ?? nowIso()).slice(0, 10),
        stale: false,
      },
      ownerName: "You",
    };
  }
  const t = itemText(item, fetched, cityName);
  return {
    id: step.id,
    group: step.group,
    title: step.renamedTitle ?? t.title,
    custom: false,
    status: step.status,
    targetDate: step.targetDate ?? null,
    createdAt: step.createdAt ?? null,
    completedAt: step.completedAt ?? null,
    hint: item.hint,
    reorderNote: step.reorderNote,
    bodyMd: t.bodyMd,
    phoneNumbers: t.phoneNumbers,
    officialLinks: t.officialLinks,
    source: {
      name: `Ally checked content, ${cityName}`,
      lastCheckedAt: asOf,
      stale: asOf < seed.TODAY(),
    },
    ownerName: item.ownerName,
  };
}

/** The person's own item, placed before the step they named (PM 2026-12-07,
 *  verbatim: "the user can have an option to add any item ... the user can
 *  have, should have the option to update it" - a dancer's dance class can
 *  sit before any item in the sequence). A fractional position puts it
 *  exactly there without renumbering anything. */
export function addCustomPlanStep(
  title: string, beforeStepId: string | null, groupOverride?: string,
): PlanStep | null {
  const userId = actingUserId();
  const clean = title.trim();
  if (!clean) return null;
  const d = db();
  const mine = d.planSteps.filter((s) => s.userId === userId);
  let group: PlanStep["group"] = "leisure";
  let position: number;
  if (beforeStepId) {
    const before = mine.find((s) => s.id === beforeStepId);
    if (!before) return null;
    group = before.group;
    position = before.position - 0.5;
  } else {
    /* PM 2026-12-17: the ADD button after a section's last item passes that
       section's group - the new task appears WITHIN the category. */
    if (groupOverride && (PLAN_GROUPS as string[]).includes(groupOverride)) {
      group = groupOverride as PlanStep["group"];
    }
    const inGroup = mine.filter((s) => s.group === group);
    position = inGroup.reduce((m, s) => Math.max(m, s.position), 0) + 1;
  }
  /* Returned so the caller can set a target date on it in the same
     submit (PM 2026-12-07), rather than add-then-edit. */
  const step: PlanStep = {
    id: `ps-${userId}-x${mine.length + 1}-${Date.now() % 100000}`,
    userId, contentItemId: "", customTitle: clean, group, position,
    status: "todo", reorderNote: null, createdAt: nowIso(), targetDate: null,
  };
  d.planSteps.push(step);
  persist.mirror(() => persist.persistPlanStep(step));
  return step;
}

function appliesTo(item: ContentItem, p: Profile): boolean {
  const w = item.appliesWhen;
  if (w.fromAbroad !== undefined && w.fromAbroad !== p.fromAbroad) return false;
  if (w.hasPlace !== undefined && w.hasPlace !== p.hasPlace) return false;
  if (w.movedWith !== undefined && w.movedWith !== p.movedWith) return false;
  // A short stay has no housing group at all: the company arranged the stay.
  if (p.stayLength === "short" && item.group === "area") return false;
  return true;
}

/** PM 2026-12-09, verbatim: "Show a small 'x' clicking which user can
 *  delete the suggested to do item." The x deletes the step FOR THIS
 *  PERSON ONLY: the checked-content item itself stays in the template for
 *  everyone else, and the row is soft-removed so provisioning never
 *  re-seeds a plan the person has chosen to trim. */
/** The person renames a plan step in their own words ("find a house -
 *  with parking"). Any step can be renamed; the rename lives on the step
 *  and overrides the checked-content title in the view. */
export function renamePlanStep(stepId: string, title: string): boolean {
  const s = db().planSteps.find((x) => x.id === stepId && x.userId === actingUserId());
  if (!s) return false;
  const clean = title.trim().slice(0, 80);
  if (!clean) return false;
  s.renamedTitle = clean;
  persist.mirror(() => persist.persistPlanStep(s));
  return true;
}

export function removePlanStep(stepId: string): boolean {
  const s = db().planSteps.find((x) => x.id === stepId && x.userId === actingUserId());
  if (!s) return false;
  s.removedAt = nowIso();
  persist.mirror(() => persist.persistPlanStep(s));
  return true;
}

/** The plan's own section keys, in the plan's own display order. */
export const PLAN_GROUPS: ContentGroup[] = [
  "area", "home", "essentials", "everyday", "leisure", "transport", "formalities",
];

/** A step dragged onto another section (PM 2026-12-16: "any plan item can
 *  be dragged up to any of the sections and placed"). The item lands at
 *  the END of the section it was dropped on; only the person's own steps
 *  move, and only into one of the plan's real sections - anything else is
 *  refused, so a bad drop cannot invent a section or move someone else's. */
export function movePlanStepToGroup(stepId: string, group: string, beforeStepId?: string | null): boolean {
  const g = (PLAN_GROUPS as string[]).includes(group) ? (group as ContentGroup) : null;
  if (!g) return false;
  const d = db();
  const s = d.planSteps.find((x) => x.id === stepId && x.userId === actingUserId() && !x.removedAt);
  if (!s) return false;
  let position: number;
  if (beforeStepId) {
    /* PM 2026-12-16: dropped ONTO a row - the item lands just ABOVE it, in
       that row's section, so items can be dragged up and down within the
       same section as well as across sections. */
    const before = d.planSteps.find((x) =>
      x.id === beforeStepId && x.userId === actingUserId() && !x.removedAt && x.group === g);
    if (!before || before.id === stepId) return false;
    position = before.position - 0.5;
  } else {
    /* Dropped on the section itself: append at its end. Same-section with
       no target row is a no-op. */
    if (s.group === g) return false;
    const inGroup = d.planSteps.filter((x) => x.userId === actingUserId() && !x.removedAt && x.group === g);
    position = inGroup.reduce((m, x) => Math.max(m, x.position), 0) + 1;
  }
  s.group = g;
  s.position = position;
  return true;
}

export function setPlanStep(stepId: string, status: PlanStep["status"]): { note: string | null } {
  const s = db().planSteps.find((x) => x.id === stepId);
  if (!s) return { note: null };
  /* PM 2026-12-16: DONE IS FINAL. Once a step is done it cannot be slid
     back - the person adds a new item instead. Only "done" locks; todo and
     skipped rows can still be changed. The caller tells the person this
     when they mark it done. */
  if (s.status === "done" && status !== "done") {
    return { note: "Done is final. To do it again, add a new item." };
  }
  s.status = status;
  /* Sliding a row to done stamps the completion moment. The date is the
     person's own action, never Ally's. */
  s.completedAt = status === "done" ? nowIso() : null;
  persist.mirror(() => persist.persistPlanStep(s));

  /* PM 2026-12-16: the "Moved up because you found a place" messages are
     removed - no reorder note is written or shown any more. Finding a place
     still sets hasPlace (which hides the Home housing corner), nothing else. */
  if (status === "done" && s.contentItemId === "ci-area") {
    const p = profile();
    if (!p.hasPlace) {
      p.hasPlace = true;
      return { note: null };
    }
  }
  return { note: null };
}

/** The areas the person CHOSE to live in, each with its distance from the
 *  office or college, whether or not it is inside the 10 km they said they
 *  wanted.
 *
 *  PM rule 2026-12-10: the housing panel lists the areas Ally suggests near
 *  the anchor, "Then we should also list, after this ... the selected area
 *  and the distance from the office address ... and then say contact local
 *  ... it will give the user visibility into the areas that we are
 *  suggesting within 10 kilometers and the area that they selected which is
 *  not exactly within 10 kilometers, it could be farther, and then they can
 *  decide whether they want to remain in that area ... or they are okay to
 *  consider other areas which are nearer".
 *
 *  So a selected area is never hidden for being too far - being too far is
 *  the thing the person needs to see. `beyond` says whether it sits outside
 *  the preference they themselves stated, and nothing is filtered on it.
 *
 *  Returns [] when there is no anchor to measure from: a distance with no
 *  reference point would be a number with no meaning, and rule 1 has no
 *  room for one.
 */
export function selectedAreasFromAnchor(
  preferredKm = 10,
): { area: Area; metres: number; beyond: boolean }[] {
  const me = currentUser();
  const anchor = me.anchorAreaId ? areas.areaById(me.anchorAreaId) : undefined;
  if (!anchor) return [];
  const said = onboardingAnswersOf(me.id).home_area?.value ?? "";
  const names = said.split(" | ").map((n) => n.trim()).filter(Boolean);
  const chosen = names.length > 0
    ? names.map((n) => areas.areaByName(n)).filter((a): a is Area => Boolean(a))
    : (me.homeAreaId ? [areas.areaById(me.homeAreaId)].filter((a): a is Area => Boolean(a)) : []);
  const seen = new Set<string>();
  return chosen
    .filter((a) => a.id !== anchor.id && !seen.has(a.id) && (seen.add(a.id), true))
    .map((area) => {
      const metres = rules.metresBetween(anchor.centroid, area.centroid);
      return { area, metres, beyond: metres > preferredKm * 1000 };
    })
    .sort((x, y) => x.metres - y.metres);
}

/* ------------------------------------------------------------------ rhythm -- */

export function rhythm(): RhythmSlot[] {
  return db().rhythmSlots.filter((s) => s.userId === actingUserId() && s.active);
}

export function addSlot(input: {
  placeId: string | null;
  title: string;
  weekday: number;
  startTime: string;
  endTime: string;
}): RhythmSlot {
  const s: RhythmSlot = {
    id: id("rs"), userId: actingUserId(), createdAt: nowIso(),
    placeId: input.placeId, title: input.title,
    weekday: input.weekday, startTime: input.startTime, endTime: input.endTime,
    companionUserId: null, companionConsentAt: null,
    calendarEventId: null, calendarConsentAt: null, active: true,
  };
  db().rhythmSlots.push(s);
  persist.mirror(() => persist.persistRhythmSlot(s));
  return s;
}

/**
 * A calendar event cannot exist without its own recorded consent (R-25).
 *
 * In the stub build the event id is the placeholder below, and the write is
 * the whole point of the demo. In the live build the id comes from Google
 * itself (lib/google-calendar.ts createWeeklyEvent, called by the calendar
 * callback route only after the state, the session and the grant all
 * verified) - and recording the id and the consent in the same assignment
 * is what keeps ck_rhythm__calendar_consented true in the real schema too.
 */
export function connectCalendar(slotId: string, eventId?: string): RhythmSlot | null {
  const s = db().rhythmSlots.find((x) => x.id === slotId);
  if (!s) return null;
  s.calendarConsentAt = nowIso();
  s.calendarEventId = eventId ?? `gcal-${s.id}`;
  return s;
}

/* --------------------------------------------------- the calendar grant ---- */

/**
 * rhythm-and-calendar.md 3.3. The token is ALREADY encrypted by the caller
 * (lib/google-calendar.ts); this store never sees the plaintext, so nothing
 * downstream can leak it. One row per person: a re-grant replaces it.
 */
export function saveCalendarGrant(
  userId: string,
  encryptedRefreshToken: string,
  kind: "write" | "busy" = "write",
): void {
  const existing = db().calendarGrants.find((g) => g.userId === userId && (g.kind ?? "write") === kind);
  if (existing) {
    existing.encryptedRefreshToken = encryptedRefreshToken;
    existing.grantedAt = nowIso();
    return;
  }
  db().calendarGrants.push({ userId, encryptedRefreshToken, grantedAt: nowIso(), kind });
}

/** The encrypted token for one permission. Rows written before the two
    were separated have no kind and are the WRITE grant. */
export function calendarGrant(userId: string, kind: "write" | "busy" = "write"): CalendarGrant | null {
  return db().calendarGrants.find((g) => g.userId === userId && (g.kind ?? "write") === kind) ?? null;
}

/* ------------------------------------------------ what the calendar says -- */

/* PM 2026-12-07: "provide user's calenday visibility into rythm else user
   might book at conflicting slot."

   Busy blocks are cached here as START AND END ONLY. Nothing stores a
   title, a guest or a location, because the freebusy scope Ally asks for
   cannot return them - the limit is Google's, not a promise of ours. The
   rhythm screen says "something in your calendar", never what. */

export function saveBusyBlocks(userId: string, blocks: Array<{ start: string; end: string }>): void {
  db().busyBlocks = db().busyBlocks.filter((b) => b.userId !== userId);
  const at = nowIso();
  for (const b of blocks) db().busyBlocks.push({ userId, start: b.start, end: b.end, fetchedAt: at });
}

export function busyBlocks(): BusyBlock[] {
  return db().busyBlocks.filter((b) => b.userId === actingUserId());
}

/** True once the person has let Ally see when they are busy. */
export function seesCalendarBusy(): boolean {
  return calendarGrant(actingUserId(), "busy") !== null;
}

/** Revoking the READ leaves the write grant, and vice versa. */
export function revokeBusyGrant(userId: string): void {
  db().calendarGrants = db().calendarGrants.filter((g) => !(g.userId === userId && g.kind === "busy"));
  db().busyBlocks = db().busyBlocks.filter((b) => b.userId !== userId);
}

/**
 * Revoking deletes the token and LEAVES existing events in place - they are
 * the person's events now, not Ally's (3.3). Used by the disconnect control
 * and nowhere else.
 */
export function revokeCalendarGrant(userId: string): void {
  db().calendarGrants = db().calendarGrants.filter((g) => g.userId !== userId);
}

/**
 * The mirror of connectCalendar (item 18). The slot survives; the calendar
 * event and the consent that authorised it are both cleared, so a later write
 * needs its own fresh yes (R-25).
 */
export function removeFromCalendar(slotId: string): void {
  const s = db().rhythmSlots.find((x) => x.id === slotId);
  if (!s) return;
  s.calendarEventId = null;
  s.calendarConsentAt = null;
}

/**
 * Item 19. The rhythm's own progress, and nothing about settling in: that is
 * the plan screen's progress bar, and showing it twice would make two
 * different numbers for one thing.
 */
export function rhythmProgress(): {
  withCalendar: number;
  total: number;
} {
  const slots = rhythm();
  return {
    withCalendar: slots.filter((s) => s.calendarEventId !== null).length,
    total: slots.length,
  };
}

/** Move a slot to another day or time.
 *
 *  PM 2026-12-07: "When already added, edit and delete button only." A
 *  place already in the week had no edit at all - the only way to move it
 *  was to remove it and add it again, which lost the calendar event and
 *  the date it was created on (how long the rhythm has stood).
 *
 *  PM 2026-12-08: "if previous slot was already added to calendar, user
 *  change the slot here and still the status will show Added to Google
 *  Calendar, whereas the previous slot was added, not this one. So we
 *  should reset it." When the day or time actually changes, the calendar
 *  link and its consent are cleared, so the label honestly returns to
 *  "Add to Google Calendar" for the new time. The Google event is left
 *  alone: the person manages it in Google Calendar, and deleting an event
 *  that might no longer match the slot Ally has is their call, not Ally's.
 *  A save with nothing changed keeps the link - a no-op must not cost the
 *  person their calendar. */
export function updateSlot(
  slotId: string,
  when: { weekday: number; startTime: string; endTime: string },
): RhythmSlot | null {
  const slot = db().rhythmSlots.find((x) => x.id === slotId && x.userId === actingUserId());
  if (!slot) return null;
  if (!Number.isInteger(when.weekday) || when.weekday < 0 || when.weekday > 6) return null;
  if (rules.minutesOfDay(when.startTime) === null || rules.minutesOfDay(when.endTime) === null) return null;
  const moved =
    slot.weekday !== when.weekday || slot.startTime !== when.startTime || slot.endTime !== when.endTime;
  slot.weekday = when.weekday;
  slot.startTime = when.startTime;
  slot.endTime = when.endTime;
  if (moved) {
    slot.calendarEventId = null;
    slot.calendarConsentAt = null;
  }
  /* PM 2026-12-26: an EDITED slot is persisted too - updateSlot used to change
     the in-memory row only, so a Save on the rhythm edit form was lost on
     the next (cold) lambda and "nothing happened". Queued on the mirror,
     awaited by updateSlotAction's mirrorIdle. */
  persist.mirror(() => persist.persistRhythmSlot(slot));
  return slot;
}

export function removeSlot(slotId: string): void {
  const s = db().rhythmSlots.find((x) => x.id === slotId);
  if (s) {
    s.active = false; s.calendarEventId = null;
    /* PM 2026-12-25: persist the deactivation too - a removed slot must not
       come back on a cold lambda (awaited by removeSlotAction's mirrorIdle). */
    persist.mirror(() => persist.persistRhythmSlot(s));
  }
}

/* -------------------------------------------------- the rhythm, day by day -- */

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Local YYYY-MM-DD, not UTC: a slot belongs to the day the person had. */
function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The person's own record of one occurrence (item 41). Ally does not ask for
 * this and never infers it; the control is on the Rhythm screen and using it
 * is entirely optional (R-25).
 */
export function markRhythm(slotId: string, date: string, outcome: "done" | "missed"): void {
  const existing = db().rhythmMarks.find((m) => m.slotId === slotId && m.date === date);
  if (existing) { existing.outcome = outcome; } else { db().rhythmMarks.push({ slotId, date, outcome }); }
  /* PM 2026-12-25: the mark is the Rhythm screen's whole record - persist
     it (awaited by the calling action's mirrorIdle). */
  persist.mirror(() => persist.persistRhythmMark(actingUserId(), slotId, date, outcome));
}

export function clearRhythmMark(slotId: string, date: string): void {
  db().rhythmMarks = db().rhythmMarks.filter((m) => !(m.slotId === slotId && m.date === date));
  persist.mirror(() => persist.deleteRhythmMark(actingUserId(), slotId, date));
}

export interface RhythmDay {
  date: string;
  weekdayShort: string;
  dayOfMonth: number;
  isToday: boolean;
  occurrences: Array<{
    slotId: string;
    title: string;
    startTime: string;
    /** null means the person has not said. It is NOT a miss. */
    outcome: "done" | "missed" | null;
  }>;
  done: number;
  missed: number;
  unmarked: number;
}

/**
 * Seven days, oldest first, ending `weeksBack * 7` days before today. Zero is
 * today and the six days before it; one is the seven before those, which is
 * how the screen pages backwards.
 *
 * A day lists a slot only if the slot FALLS on that weekday and already
 * existed then. A slot added today does not retroactively appear last week,
 * and cannot be marked missed for a week it did not exist in.
 */
export function rhythmDays(weeksBack = 0): RhythmDay[] {
  const slots = rhythm();
  const marks = db().rhythmMarks;
  const todayKey = dateKey(new Date());

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - (weeksBack * 7 + (6 - i)));
    const key = dateKey(d);

    const occurrences = slots
      .filter((s) => s.weekday === d.getDay() && dateKey(new Date(s.createdAt)) <= key)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((s) => ({
        slotId: s.id,
        title: s.title,
        startTime: s.startTime,
        outcome: marks.find((m) => m.slotId === s.id && m.date === key)?.outcome ?? null,
      }));

    return {
      date: key,
      weekdayShort: DAY_SHORT[d.getDay()],
      dayOfMonth: d.getDate(),
      isToday: key === todayKey,
      occurrences,
      done: occurrences.filter((o) => o.outcome === "done").length,
      missed: occurrences.filter((o) => o.outcome === "missed").length,
      unmarked: occurrences.filter((o) => o.outcome === null).length,
    };
  });
}

/* ---------------------------------------------------------------- progress -- */

export const SETTLED_QUESTIONS: Array<{ part: SurveyResponse["part"]; question: string }> = [
  { part: "finding",   question: "Was it easy to find places and services suited to your needs?" },
  { part: "routine",   question: "Do you have places you go to regularly?" },
  { part: "company",   question: "Have you found company suited to you?" },
  { part: "belonging", question: "Do you feel comfortable here, that you belong and could stay, rather than lonely?" },
];

export function progressView() {
  const d = dayCount();
  const checkpoints = ([30, 60, 90] as const)
    .filter((dayIndex) => d >= dayIndex)
    .map((dayIndex) => ({
      dayIndex,
      parts: SETTLED_QUESTIONS.map((q) => ({
        part: q.part!,
        question: q.question,
        score: db().surveys.find(
          (s) => s.instrument === "settled" && s.part === q.part && s.dayIndex === dayIndex,
        )?.score ?? null,
      })),
    }));

  const activeSlots = rhythm().length;
  const companyThreads = db().threads.filter((t) => t.kind === "company").length;
  const plan = planView();

  const gaps: Array<{ kind: string; suggestion: string; href: string }> = [];
  if (companyThreads === 0) gaps.push({ kind: "company", suggestion: "You haven't found company yet. Ask for someone to go with.", href: "/ask?mode=company" });
  if (activeSlots === 0) gaps.push({ kind: "routine", suggestion: "No regular places yet. Turn somewhere you liked into a weekly slot.", href: "/rhythm" });
  if (plan.progress.done < plan.progress.total) gaps.push({ kind: "finding", suggestion: `${plan.progress.total - plan.progress.done} settle-in steps still to do.`, href: "/plan" });

  return {
    dayCount: d,
    weekly: {
      done: plan.groups.flatMap((g) => g.steps).filter((s) => s.status === "done").map((s) => s.title),
      pending: plan.groups.flatMap((g) => g.steps).filter((s) => s.status === "todo").map((s) => s.title).slice(0, 4),
      next: rhythm().map((s) => `${weekdayName(s.weekday)} ${s.startTime} · ${s.title}`),
    },
    checkpoints,
    /* NPS is asked after onboarding and at day 90 only. Never weekly (R-31). */
    npsDue: d >= 90 && !db().surveys.some((s) => s.instrument === "nps" && s.dayIndex === 90),
    gaps,
    report: {
      regularPlaces: rhythm().map((s) => s.title),
      peopleMet: db().threads
        .filter((t) => t.participantIds.includes(actingUserId()))
        .map((t) => publicPerson(t.participantIds.find((p) => p !== actingUserId())!)!.displayName),
      helped: db().threads.filter((t) => t.outcome?.helped).length,
    },
  };
}

/** The person's latest satisfaction rating - the email check-ins at day
 *  30, 60 and 90. Shown as the satisfaction score on the Reports tab;
 *  null until the person has rated at least once. */
export function satisfactionView() {
  const mine = db().surveys.filter((s) => s.userId === actingUserId() && s.instrument === "satisfaction");
  const latest = [...mine].sort((a, b) => (b.dayIndex ?? 0) - (a.dayIndex ?? 0))[0] ?? null;
  return {
    score: latest?.score ?? null,
    dayIndex: latest?.dayIndex ?? null,
    askedDays: ([30, 60, 90] as const).filter((day) => dayCount() >= day),
    scoreForDay: (day: number) => mine.find((s) => s.dayIndex === day)?.score ?? null,
  };
}

export function answerSurvey(input: {
  instrument: SurveyResponse["instrument"];
  part: SurveyResponse["part"];
  dayIndex: SurveyResponse["dayIndex"];
  score: number;
}): void {
  // One answer per question per checkpoint, per person.
  const existing = db().surveys.find(
    (s) => s.userId === actingUserId() && s.instrument === input.instrument && s.part === input.part && s.dayIndex === input.dayIndex,
  );
  if (existing) { existing.score = input.score; return; }
  db().surveys.push({ id: id("sv"), userId: actingUserId(), ...input, note: null });
}

export function weekdayName(d: number): string {
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d];
}

/* ------------------------------------------------------------------ impact -- */

/** Totals only, and the breakdown is suppressed below a small cohort, because
    "1 of 1 person you helped feels settled" identifies that person (R-32). */
export const IMPACT_MIN_COHORT = 5;

export function impactView(helperId = actingUserId()) {
  const threads = db().threads.filter((t) => t.participantIds.includes(helperId));
  const helped = threads.filter((t) => t.outcome?.helped).length;
  return {
    helperName: userById(helperId)!.displayName,
    peopleHelped: helped,
    lanterns: lanternsOf(helperId),
    badge: rules.badgeFor(lanternsOf(helperId)),
    suppressedForSmallCohort: helped < IMPACT_MIN_COHORT,
    outcomes: helped >= IMPACT_MIN_COHORT
      ? { foundPlace: 0, keepRhythm: 0, foundCompany: 0, feelSettled: 0 }
      : null,
    npsDue: false,
  };
}

/* ------------------------------------------------------------------- me ----- */

export function meView() {
  const me = currentUser();
  const p = profile();
  const priv = db().privateAttributes.find((x) => x.userId === me.id)
    ?? { userId: me.id, gender: "undisclosed" as const, ageBand: null };
  const hs = db().helperSettings.find((h) => h.userId === me.id) ?? null;
  const ck = db().checkins.find((c) => c.userId === me.id)!;

  return {
    displayName: me.displayName,
    initials: me.initials,
    /* The person's own Lanterns, shown with the mark on their profile
       (item 28). Already public via publicPerson, so nothing new is exposed. */
    lanterns: lanternsOf(me.id),
    badge: rules.badgeFor(lanternsOf(me.id)),
    summaryPrivate: p.summaryPrivate,
    learnings: db().learnings.filter((l) => l.userId === me.id && !l.removedByUser),
    publicSummary: me.publicSummary,
    verification: {
      state: me.verificationState,
      dueAt: me.verificationDueAt,
      daysLeft: rules.daysLeft(me.verificationDueAt),
      accessLevel: rules.accessLevel(),
    },
    basics: {
      budgetMinor: p.budgetDefaultMinor,
      /* The pin's name when one exists; otherwise the area NAME the person
         answered at onboarding, so a typed area that could not be placed
         still shows as their answer rather than "not sure yet". */
      areaName: areas.areaById(me.homeAreaId ?? "")?.name ?? answeredHomeAreaName(me.id),
      anchorName: areas.areaById(me.anchorAreaId ?? "")?.name ?? null,
    },
    openToPeople: p.openToPeople,
    checkins: ck,
    connections: connections(),
    missingConnections: missingConnections(),
    helperSettings: hs,
    /* The owner's own view only, and labelled. Present in no other response. */
    privateAttributes: { gender: priv.gender, ageBand: priv.ageBand, maritalStatus: priv.maritalStatus ?? "undisclosed" },
    /* The person's own raw answers, for their OWN page only. The Profile
       screen needs these for answers that pin no typed field - "Not
       arrived yet" leaves arrivedOn null, and showing "not set yet" for a
       question she answered is a lie about her own answer (PM request
       2026-12-03). meView is the owner's private view; nothing here is
       ever read for another person. */
    onboardingAnswers: onboardingAnswersOf(me.id),
    absoluteNos: p.absoluteNos,
    languages: me.languages,
    /* What the person told Ally about themselves in onboarding. Shown on the
       Settings screen so the profile is visible, not just used for ranking:
       the old Me tab carried these, and moving the tab must not lose them. */
    personality: p.personality,
    interests: me.interests,
  };
}

/* ------------------------------------------------------------ connections -- */

export function connections(): Connections {
  return db().connections.find((c) => c.userId === actingUserId())!;
}

/** What is still unconnected, in the order Ally should ask for it. */
/**
 * What still needs the person (item 29). Surfaced as one dot on the Settings
 * tab and named on the Settings screen, instead of two standing cards on Home.
 *
 * PM 2026-12-08, verbatim: "Remove connect with Whatapp from the UI in
 * setting screen. Only gmail and calendar connect will be shown. keep the
 * bakend Whatsapp integration code intact." WhatsApp is no longer an
 * outstanding task, because the settings screen no longer shows the connect
 * control for it: a dot that demands something the screen cannot offer is
 * a dot that never clears. The WhatsApp connection itself (connecting,
 * disconnecting, the check-in channel) still works behind the scenes; it
 * just never appears on this list.
 *
 * The dot clears ONLY when every one of these is done: KYC, Gmail and
 * Google Calendar. Each missing connection is its own outstanding task,
 * and the count says how many are left, so the person is never left
 * guessing what the dot still wants.
 *
 * None of these blocks anything: verification blocks nothing before day 14
 * (R-06), being unreachable blocks nothing at all - it only means Ally
 * cannot check in first - and the calendar is still a per-write yes (R-25).
 * The dot prompts; it never locks.
 */
export function settingsAlerts(): {
  verification: boolean;
  gmail: boolean;
  calendar: boolean;
  count: number;
} {
  const verification = currentUser().verificationState !== "verified";
  const c = connections();
  const gmail = !c.email.connected;
  const calendar = !c.googleCalendar.connected;
  return {
    verification,
    gmail,
    calendar,
    count:
      (verification ? 1 : 0) +
      (gmail ? 1 : 0) +
      (calendar ? 1 : 0),
  };
}

export function missingConnections(): ConnectionKey[] {
  const c = connections();
  const out: ConnectionKey[] = [];
  if (!c.whatsapp.connected) out.push("whatsapp");
  if (!c.email.connected) out.push("email");
  if (!c.googleCalendar.connected) out.push("googleCalendar");
  return out;
}

/**
 * Connecting a channel IS the consent to be reached on it, and each is its own
 * grant: WhatsApp never implies email, and neither implies the calendar
 * (PRD 8.7). A number given here is never shown to another member.
 */
export function connectChannel(key: ConnectionKey, value?: string): Connections {
  const c = connections();
  const at = nowIso();

  if (key === "whatsapp") {
    const digits = (value ?? "").replace(/\D/g, "");
    if (digits.length < 10) throw new Error("invalid_number");
    c.whatsapp = { connected: true, numberHint: `•••• ${digits.slice(-4)}`, connectedAt: at };
    addChannel("whatsapp");
  }
  if (key === "email") {
    const address = (value ?? "").trim() || currentUser().email;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new Error("invalid_email");
    c.email = { connected: true, address, connectedAt: at };
    addChannel("email");
  }
  if (key === "googleCalendar") {
    c.googleCalendar = { connected: true, connectedAt: at };
  }
  return c;
}

export function disconnectChannel(key: ConnectionKey): Connections {
  const c = connections();
  if (key === "whatsapp") {
    c.whatsapp = { connected: false, numberHint: null, connectedAt: null };
    removeChannel("whatsapp");
  }
  if (key === "email") {
    c.email = { connected: false, address: null, connectedAt: null };
    removeChannel("email");
  }
  if (key === "googleCalendar") {
    /* Revoking deletes the token and LEAVES existing events in place: they are
       the person's events now, not Ally's (rhythm-and-calendar.md 3.3). */
    revokeCalendarGrant(actingUserId());
    c.googleCalendar = { connected: false, connectedAt: null };
    for (const slot of db().rhythmSlots) {
      if (slot.userId === actingUserId()) slot.calendarEventId = null;
    }
  }
  return c;
}

function addChannel(ch: "whatsapp" | "email"): void {
  const ck = db().checkins.find((x) => x.userId === actingUserId())!;
  if (!ck.channels.includes(ch)) ck.channels.push(ch);
}

function removeChannel(ch: "whatsapp" | "email"): void {
  const ck = db().checkins.find((x) => x.userId === actingUserId())!;
  ck.channels = ck.channels.filter((c) => c !== ch);
  // Never leave someone unreachable: the in-app surface always exists.
  if (ck.channels.length === 0) ck.channels = ["app"];
}

export function removeLearning(lid: string): void {
  const l = db().learnings.find((x) => x.id === lid);
  if (l) {
    l.removedByUser = true;
    /* PM 2026-12-26: the removal persists too (upsert by id). */
    persist.mirror(() => persist.persistLearning(l));
  }
}

export function setPublicSummaryVisible(visible: boolean): void {
  const me = currentUser();
  me.publicSummary.visible = visible;
  me.publicSummary.agreedAt = visible ? nowIso() : me.publicSummary.agreedAt;
}

/** The person's own words for what others see. They may edit the summary
    itself on Settings, not only hide it: it is their statement, and Ally
    does not rewrite it. Capped, because it is shown beside a pin. */
/* PM 2026-12-27: the public "How others see you" summary may be longer
   than the old 300-char cap - the AI-written summary is a few sentences and
   ran past it, so the FIRST Save silently truncated what was on screen (and
   a box already at maxLength refuses any keystroke). 1000 fits the longest
   generated summary with room to edit; the DB column is plain text, so no
   schema limit. Both write paths share the one constant, and the Settings
   and Profile screens show the same "n/max" counter off it. */
/* Imported from lib/summaryLimits.ts (client-safe, no node imports) and
   re-exported, so server code keeps reading them from the store while
   "use client" components import the module directly instead of pulling
   the store into the browser bundle. */
export { PUBLIC_SUMMARY_MAX, PRIVATE_SUMMARY_MAX } from "./summaryLimits.ts";
import { PUBLIC_SUMMARY_MAX, PRIVATE_SUMMARY_MAX } from "./summaryLimits.ts";

export function setPublicSummaryText(text: string): void {
  const me = currentUser();
  me.publicSummary.summary = text.trim().slice(0, PUBLIC_SUMMARY_MAX);
  /* PM 2026-12-28: and WHEN, for the "Updated: {date time}" pill beside
     the Shown/Hidden label. Stamped here as well as persisted, so it is
     right the moment the loader clears. */
  me.publicSummary.updatedAt = nowIso();
}

/** Onboarding is confirmed: the answers become the Profile the person
    (and only they) see. Written ONCE, at the review screen's "Looks
    right" - the whole point of that screen is that nothing is kept until
    the person says it is right. Each field is copied only when the answer
    exists; an unanswered question leaves the field unset, and the Profile
    tab says "not set yet", never a guess. The summary text is the EDITED
    one: if the person fixed a word on the review screen, that is the
    profile, not the composition. */
/** The next version number for this user's profile history. */
function nextProfileVersion(userId: string): number {
  return db().profileHistory.filter((h) => h.userId === userId).length + 1;
}

/** The profile fields as one snapshot, for the version history row. */
function profileFieldsOf(me: ReturnType<typeof currentUser>, p: ReturnType<typeof profile>): Record<string, unknown> {
  return {
    profession: p.profession ?? null,
    movedFrom: p.movedFrom ?? null,
    nativePlace: p.nativePlace ?? null,
    weekends: p.weekends ?? null,
    passion: p.passion ?? null,
    goals: p.goals ?? null,
    eatingPreferences: p.eatingPreferences ?? null,
    drinks: (p as { food?: { drinks?: string } }).food?.drinks ?? null,
    absoluteNos: p.absoluteNos ?? [],
    spendRupees: p.budgetDefaultMinor !== null ? Math.round(p.budgetDefaultMinor / 100) : null,
    homeArea: areas.areaById(me.homeAreaId ?? "")?.name ?? null,
    anchorArea: areas.areaById(me.anchorAreaId ?? "")?.name ?? null,
  };
}

/** Append a version row, in memory and (when configured) in the database. */
function recordProfileVersion(
  source: "onboarding" | "ai_draft" | "user_edit",
  changedBy: string | null,
  changedByLabel: "you" | "ally"
): void {
  const me = currentUser();
  const p = profile();
  const version = nextProfileVersion(me.id);
  const fields = profileFieldsOf(me, p);
  const summaryPrivate = p.summaryPrivate ?? "";
  const summaryPublic = me.publicSummary.summary ?? "";
  db().profileHistory.push({ userId: me.id, version, source, changedBy, changedByLabel, at: nowIso(), fields });
  /* CHAINED, not fired in parallel. Both profiles.user_id and
     profile_history.user_id reference users(id), so three unawaited
     promises raced the user row and whichever profile write arrived
     first 400'd on the foreign key - silently, because the mirror logs
     and never throws. That is why 58 onboarding answers and 2 users sat
     in the database with profiles and profile_history both EMPTY
     (verified 2026-12-06; the same upsert succeeds by hand).
     The same lesson as the onboarding-answers fix and the thread mirror:
     write the row a foreign key points at, THEN the rows that point. */
  persist.mirror(async () => {
    await persist.persistUser({ id: me.id, email: me.email, name: me.displayName, isNew: me.memberKind === "newcomer" });
    await persist.persistProfile(me.id, {
      summaryPrivate, confirmedAt: p.confirmedAt ?? nowIso(),
      ...(fields as Partial<Parameters<typeof persist.persistProfile>[1]>),
    });
    await persist.persistProfileVersion(me.id, version, fields, summaryPrivate, summaryPublic, source, changedBy, changedByLabel);
  });
}

/** Set the person's home area to one Ally now knows about.
 *
 *  For an area the person TYPED that neither source had: it can only be
 *  geocoded asynchronously, and applyOnboardingAnswers is synchronous, so
 *  the completion route registers it afterwards and calls this
 *  (PM 2026-12-08). Only ever fills a gap - an area already resolved is
 *  left alone, so this can never overwrite a real pick with a guess. */
export function setHomeAreaIfUnset(areaId: string): void {
  const u = currentUser();
  if (u.homeAreaId) return;
  const area = areas.areaById(areaId);
  if (!area) return;
  u.homeAreaId = areaId;
  u.homeAreaName = area.name;
}

/** Same for the office/college/hospital pin. applyOnboardingAnswers can
 *  only pin an area whose NAME appears in the typed address AND in the
 *  city's area list; with a thin list (small city, mirrors down) that
 *  never matches and the housing corner is left with no anchor. The
 *  complete route geocodes the address itself and pins whatever area
 *  the geocoder lands in. */
export function setAnchorAreaIfUnset(areaId: string): void {
  const u = currentUser();
  if (u.anchorAreaId) return;
  const area = areas.areaById(areaId);
  if (!area) return;
  u.anchorAreaId = areaId;
  u.anchorAreaName = area.name;
}

/** Settles WHICH CITY this person is in, before anything is measured.
 *
 *  PM 2026-12-13: "REMOVE ALL DEFAULTS TO Bengaluru". Removing them is
 *  only safe once the city is known EARLY enough, and it was not:
 *  getAreas() runs at the start of a request, while applyOnboardingAnswers
 *  settles the city halfway through it. So the warm-up fetched for
 *  whatever city was active - the default - and a person's own city was
 *  established afterwards, against a cache nobody had filled for it. With
 *  the default removed that becomes an empty list and their home area
 *  cannot be resolved by name at all. The order is the bug, not the
 *  default.
 *
 *  This runs FIRST, and being async it can do the one thing the
 *  synchronous path never could: GEOCODE a city that the bundled LGD list
 *  knows by name but not by position. Mamit is such a city, which is why
 *  it never became a registry city and why its residents were handed
 *  Bengaluru's areas.
 *
 *  Returns the city, or undefined when the name is one nothing can place -
 *  and then no city is set at all, rather than someone else's.
 */
/** @param inState the state the person picked beside the city, when it
 *  is known. A city NAME is not a city: there is a Basar in Arunachal
 *  Pradesh and a Basar in Telangana, and until 2026-12-21 the first of
 *  them won - see stateCities.baselineCoordsFor for the report. */
export async function establishCity(
  cityName: string, inState?: string,
): Promise<cities.CityInfo | undefined> {
  const name = (cityName ?? "").trim();
  const state = (inState ?? "").trim();
  if (!name) return undefined;
  let c = cities.cityByName(name);
  /* A registry city in ANOTHER state is not this person's city. */
  if (c && state && c.state && stateCities.stateNameKey(c.state) !== stateCities.stateNameKey(state)) c = undefined;
  if (!c) {
    /* Warm live cache first, then the bundled baseline by name (Along is in it). */
    let live = stateCities.liveCoordsFor(name) ?? stateCities.baselineCoordsFor(name, state);
    /* THEIR STATE OUTRANKS THE BASELINE'S GUESS, and outranks the
       baseline having no row at all.
    
       The LGD list has Basar under Arunachal Pradesh and nothing named
       Basar under Telangana - so preferring their state inside the
       baseline cannot help somebody in the Telangana one, and the
       Arunachal row won by default. Geocoding the name WITH the state
       they picked puts it where they actually are: "Basar, Telangana"
       resolves to 18.88, 77.95, which is where Sri Gnana Saraswathi
       Devasthanam is (PM report 2026-12-21). A geocode that finds
       nothing leaves the baseline's answer alone, so a typo is no worse
       off than before. */
    if (state && (!live || stateCities.stateNameKey(live.state) !== stateCities.stateNameKey(state))) {
      const at = await stateCities.geocodeCity(name, state);
      if (at) live = { name, state, lat: at.lat, lng: at.lng };
    }
    if (live && (live.lat === null || live.lng === null)) {
      /* Google with a key, Nominatim (keyless) otherwise. */
      const at = await stateCities.geocodeCity(live.name, state || live.state);
      if (at) live = { ...live, lat: at.lat, lng: at.lng };
    }
    if (live && live.lat !== null && live.lng !== null) {
      c = cities.registerLiveCity({
        name: live.name, state: state || live.state, lat: live.lat, lng: live.lng,
      });
    }
  }
  if (c) {
    currentUser().cityId = c.id;
    areas.setActiveCity(c.id);
    /* Remembered, so it survives a restart. */
    if (c.live && !db().liveCities.some((x) => x.id === c!.id)) db().liveCities.push(c);
    /* PM 2026-12-24: and mirrored to Supabase, so a COLD lambda can put the
       city back into the registry from the cities table (users.city_id is
       the id; this row is the name/state/position behind it). Without this
       the ask-page area dropdown answered "No areas loaded yet" whenever
       the request landed on a fresh lambda. */
    if (c.live) {
      persist.mirror(() => persist.persistCity({
        id: c.id,
        name: c.name,
        state: c.state ?? "",
        lat: (c.bbox.north + c.bbox.south) / 2,
        lng: (c.bbox.east + c.bbox.west) / 2,
      }));
    }
  }
  return c;
}

export function applyOnboardingAnswers(
  answers: Record<string, string>,
  summaryPrivate: string,
  /** The words the person approved for OTHERS to read.
   *
   *  PM 2026-12-07: "How others see you" was empty on Settings after
   *  approving the profile. The review screen showed this text, let the
   *  person edit it, and then dropped it: "Looks right" posted only the
   *  private summary, so the public one was never written and Settings
   *  had nothing to show.
   *
   *  Storing the TEXT is not consent to show it. visible stays false
   *  until the person turns the toggle on themselves - the database
   *  refuses visible without an agreedAt (R-04), and one consent never
   *  implies another (PRD 8.7). */
  summaryPublic?: string,
): void {
  const p = profile();
  /* PM 2026-12-24: "Are you new to the city?" decides the member kind - and
     it was never read: memberKind stayed "newcomer" from account creation,
     so somebody who answered "No, I've been living here a while" still wore
     the Newcomer pill on their profile (it must read Helper). */
  if (answers.is_new === IS_NEW_NO) {
    currentUser().memberKind = "settled";
  }
  if (summaryPublic !== undefined) {
    const me = currentUser();
    me.publicSummary.summary = summaryPublic.trim().slice(0, PUBLIC_SUMMARY_MAX);
  }
  /* The per-question record, kept as the person gave it.
     db().onboardingAnswers was declared with a `modality: "typed" |
     "spoken"` per answer and then written NOWHERE - an empty shell. The
     Profile screen already read it (`me.onboardingAnswers.arrived_on`)
     and crashed, because "Not arrived yet" is an answer that leaves
     users.arrivedOn null, so the raw answer is the only record of it.
     Filled here, which is also the seam a voice answer needs: the
     transcript arrives as the same answer with modality "spoken". */
  const myAnswers = onboardingAnswersOf(p.userId);
  for (const [key, value] of Object.entries(answers)) {
    myAnswers[key] = {
      value: value === "" ? null : value,
      skipped: value === "",
      modality: "typed",
    };
  }
  if (answers.profession) p.profession = answers.profession;
  if (answers.moved_from) p.movedFrom = answers.moved_from;
  if (answers.native_place) p.nativePlace = answers.native_place;
  if (answers.weekends) p.weekends = answers.weekends;
  if (answers.passion) p.passion = answers.passion;
  /* LIKES. PM 2026-12-14: "What the user likes about native place and the
     place he/sahe moved from can be mapped to likes and shown here" - the
     Profile's Likes row, which read "not set yet" for everyone because
     nothing in the app had ever written to `interests`. It was read in
     five places, including the Picks writer's taste signals, and set in
     none.

     Split on the ordinary separators a person uses in one line, so
     "natural beauty, the food and the quiet" becomes three likes rather
     than one long one - the taste signals match on phrases. Their own
     words either way; nothing is mapped onto a vocabulary. */
  /* The closed interest tags from onboarding ("interests (hashtags)") are
     assigned to the person HERE, so locals carrying the same tags are the
     ones a tagged question reaches (PM: users onboarded get these tags from
     their responses; locals with selected tags are sent the question). */
  if (answers.interest_places) {
    const tags = answers.interest_places
      .split("|")
      .map((t) => t.trim().replace(/^#/, ""))
      .filter((t) => t.length > 0);
    const u0 = currentUser();
    const seen0 = new Set(u0.interests.map((x) => x.toLowerCase()));
    for (const t of tags) {
      if (seen0.has(t.toLowerCase())) continue;
      seen0.add(t.toLowerCase());
      u0.interests.push(t);
    }
  }
  if (answers.native_place_likes) {
    const likes = answers.native_place_likes
      .split(/,| and | & |;/i)
      .map((x) => x.trim().replace(/\.$/, ""))
      .filter((x) => x.length > 1 && x.length <= 60);
    const u = currentUser();
    const seen = new Set(u.interests.map((x) => x.toLowerCase()));
    for (const like of likes) {
      if (seen.has(like.toLowerCase())) continue;
      seen.add(like.toLowerCase());
      u.interests.push(like);
    }
  }
  if (answers.hopes) p.goals = answers.hopes;
  if (answers.food_veg) p.eatingPreferences = answers.food_veg;
  if (answers.food_drink) p.food.drinks = answers.food_drink;
  if (answers.absolute_nos)
    p.absoluteNos = answers.absolute_nos.split(",").map((x) => x.trim()).filter(Boolean);
  /* What the free text pinned, the wired questions would have stored
     (PM request 2026-12-03): the coverage rule skipped those questions
     ("say it in the chips, never re-asked"), so the pinned values must
     reach the profile too - or the person sees "not set yet" for things
     they answered. Validated the same way the edit form validates: a
     value outside the lists is ignored, never coerced. */
  const u = currentUser();
  /* The NAME, which is onboarding's first question and mandatory, and
     which nothing had ever read (PM 2026-12-07: "Good afternoon shoukd
     show the name oft he user he /she entererd in the onboarding
     question" - the home screen said "Good afternoon, Meha a sinha").

     That string was never a name. auth.ts builds a placeholder out of the
     email handle at signup - meha.a.sinha@gmail.com becomes "meha a
     sinha", capitalised - precisely so there is something to show BEFORE
     onboarding. Onboarding then asks for the real name, stores it in
     db().onboardingAnswers.name, and applyOnboardingAnswers filled ten
     other fields from the same object while stepping straight over this
     one, so the placeholder was never replaced.

     Initials go with it: they are derived from displayName at signup and
     would otherwise still spell the email's. */
  const givenName = answers.name?.trim();
  if (givenName) {
    u.displayName = givenName;
    u.initials = givenName.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase() || u.initials;
  }
  /* The destination city, asked now that the product is for any city (PM
     scope 2026-12-03). It comes FIRST so every name-validated lookup below
     (home area, office area) checks against the person's OWN city. An
     unknown city name is ignored, never coerced. */
  if (answers.city) {
    /* PM rule 2026-12-04 ("When a state is selected, all the cities in
       the state must be displayed"): the city can be one the REGISTRY
       never held, picked from the state's live list. The onboarding flow
       warmed the state's live cache when the person chose their state
       (GET /api/cities), so the position the live source reported for
       the city registers it as a LIVE city - real bounding box, honest
       id, every downstream path (areas, map, travel) works exactly as
       for a registry city. A name neither the registry nor the warm
       live cache knows is still ignored, never coerced. */
    let c = cities.cityByName(answers.city);
    if (!c) {
      const live = stateCities.liveCoordsFor(answers.city)
        ?? stateCities.baselineCoordsFor(answers.city);
      /* Only when a POSITION is already known. A bundled LGD city has a
         name and no coordinates, and this function is synchronous, so it
         cannot geocode. GET /api/areas does it on the next call - it is
         async and already registers the picked city - so nothing is lost
         by waiting. Registering with a null here would have built a bbox
         of `null - 0.25` = NaN and the city's areas would never have
         resolved. */
      if (live && live.lat !== null && live.lng !== null) {
        c = cities.registerLiveCity({
          name: live.name, state: live.state, lat: live.lat, lng: live.lng,
        });
      }
    }
    if (c) {
      u.cityId = c.id;
      areas.setActiveCity(c.id);
    }
  }
  /* Gender: the private attribute, asked once. "Prefer not to say"
     stays undisclosed - privacy is a choice, not a default to overwrite. */
  /* Single or married: a Basics row, not just summary prose (PM request
     2026-12-03 - "why should we not capture details the user provided?").
     "Prefer not to say" stores nothing, same as gender: privacy is a
     choice, not a value to overwrite with. */
  if (answers.marital_status === "Single" || answers.marital_status === "Married") {
    let priv = db().privateAttributes.find((x) => x.userId === p.userId);
    if (!priv) {
      priv = { userId: p.userId, gender: "undisclosed" as const, ageBand: null };
      db().privateAttributes.push(priv);
    }
    priv.maritalStatus = answers.marital_status === "Single" ? "single" : "married";
  }
  /* Age group: same treatment as gender - the person's own choice answer,
     validated against the question's options, never coerced. "Prefer not
     to say"/a skip stores nothing, so the row stays null and the Profile
     screen says "not set" rather than showing a band nobody chose. */
  const AGE_BAND_CODE: Record<string, "18_24" | "25_34" | "35_44" | "45_plus"> = {
    "18 to 24": "18_24", "25 to 34": "25_34", "35 to 44": "35_44", "45 or over": "45_plus",
  };
  if (answers.age_band && AGE_BAND_CODE[answers.age_band]) {
    let priv = db().privateAttributes.find((x) => x.userId === p.userId);
    if (!priv) {
      priv = { userId: p.userId, gender: "undisclosed" as const, ageBand: null };
      db().privateAttributes.push(priv);
    }
    priv.ageBand = AGE_BAND_CODE[answers.age_band];
  }
  if (answers.gender === "Woman" || answers.gender === "Man" || answers.gender === "Other") {
    let priv = db().privateAttributes.find((x) => x.userId === p.userId);
    if (!priv) {
      priv = { userId: p.userId, gender: "undisclosed" as const, ageBand: null };
      db().privateAttributes.push(priv);
    }
    priv.gender = answers.gender === "Woman" ? "woman" : answers.gender === "Man" ? "man" : "other";
  }
  /* HAVING A PLACE IS AN ANSWER, not only a ticked step.
     Found 2026-12-14 in the end-to-end sweep: profile().hasPlace was
     set in exactly one place - when someone marks "Choose where to
     live" done - so a person who answered "Yes" to having found a long
     term place was still treated as looking. Their settle-in plan
     showed that one step and nothing else: Wi-Fi, electricity, gas,
     groceries, a doctor and the rest all wait on hasPlace, so the whole
     plan stayed locked behind a step they had no reason to tick.

     Home already read the ANSWER (meView), so the two disagreed. The
     answer is the source; ticking the step still sets it for anyone who
     found a place later. */
  if (answers.has_place) p.hasPlace = /^yes/i.test(answers.has_place);

  /* Home area: by NAME, against the city's own list, exactly like the
     edit form. The first of several planned areas; a name outside the
     list cannot become a pin. */
  if (answers.home_area) {
    const name = answers.home_area.split(" | ")[0].trim();
    const area = areas.areaByName(name);
    if (area) { u.homeAreaId = area.id; u.homeAreaName = area.name; }
  }
  /* Anchor - the office or college the move is for (PM 2026-12-08: the
     onboarding question now captures its name or address). It used to be
     asked and then dropped on the floor, which is why the Profile could
     never show it. The typed answer is the person's own words, so the
     area can sit INSIDE them ("Infosys, Electronic City"): the pin is
     set when one of the city's own areas appears in the text - the same
     by-NAME rule as the edit form, applied to the sentence. A name that
     is not on the list never becomes a pin; the answer itself is kept
     verbatim in the onboarding answers either way. */
  if (answers.anchor_address) {
    const text = answers.anchor_address.trim();
    const area = areas.areaByName(text)
      ?? areas.areasSnapshot().find((a) => text.toLowerCase().includes(a.name.toLowerCase()));
    if (area) { u.anchorAreaId = area.id; u.anchorAreaName = area.name; }
  }
  /* The arrival date. The question's own help line says "Ally counts your
     first 90 days from here" - but the answer was dropped on the floor, so
     a fresh signup kept arrivedOn null, dayCount() returned 0, and Reports
     said "Day 0 in Bengaluru" forever: no Moved here on the Profile, and the
     30/60/90 settle-in checkpoints and the day-90 NPS never fired. The
     option is a RANGE, so the date stored is its conservative end - the
     earliest arrival the answer allows, never a day more than the person
     said. An unknown option is ignored; an existing date is never
     downgraded. */
  if (answers.arrived_on && !u.arrivedOn) {
    /* "Not arrived yet" is deliberately absent from the table: the person
       has not arrived, arrivedOn stays null and dayCount stays 0 - the
       90-day count starts when they do (PM request 2026-12-03). */
    const ARRIVED_DAYS_AGO: Record<string, number> = {
      /* Someone new to the city. */
      "This week": 0,
      "Earlier this month": 7,
      "One to three months ago": 30,
      "More than three months ago": 91,
      /* Someone not new: past the newcomer window at the very least. */
      "Within the last year": 92,
      "One to three years ago": 366,
      "Three to five years ago": 1096,
      "More than five years ago": 1827,
    };
    const daysAgo = ARRIVED_DAYS_AGO[answers.arrived_on.trim()];
    if (daysAgo !== undefined) {
      u.arrivedOn = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
    }
  }
  /* Spend: digits only, minor units. */
  const spendDigits = answers.spend_max?.replace(/[^0-9]/g, "");
  if (spendDigits) p.budgetDefaultMinor = Math.round(parseInt(spendDigits, 10) * 100);
  /* The move reason: a known option, or a "Something else - " answer. */
  /* movedReason is a code union, one value per chip ("job" | "transfer" |
     "study" | "staycation" | "homemaker" | "other"), but the question's
     chips are sentences ("I moved for a job"). The raw sentence was being assigned straight into the union,
     so the field held a value its own type forbids - harmless only
     because nothing reads it yet, and a corrupt column the moment the
     mirror gains one. Mapped here instead.

     The person's own wording is NOT lost: it stays verbatim in
     onboarding_answers and in both summaries.

     PM report 2026-12-10 made the product decision this comment used to
     defer ("widening the union is a product decision, not a mapping
     one"): the union now carries ONE VALUE PER CHIP, so a spouse's move,
     a staycation and a homemaker each keep their own answer instead of
     collapsing into "other". That collapse was not only lossy here - it
     left two chips with no code at all, so the clarifier had nothing
     honest to return and the screen preselected nothing. */
  const MOVED_REASON: Record<string, "job" | "transfer" | "study" | "staycation" | "homemaker" | "other"> = {
    "I moved for a job": "job",
    "I moved for my studies": "study",
    "I moved for my spouse's job": "transfer",
    "I'm here on a staycation or travelling": "staycation",
    "I'm a homemaker, not working right now": "homemaker",
  };
  if (answers.moved_reason && answers.moved_reason !== "Something else") {
    const said = answers.moved_reason.trim();
    /* Two shapes reach here. The CHIP sends its whole sentence ("I moved
       for a job"); the AI review sends the CODE already ("job"), because
       the clarify schema pins moved_reason as the same code enum the
       column uses. Without this, a pinned code missed the lookup and
       collapsed to "other" - the review would have recognised the reason
       and then stored the wrong one. */
    const CODES = ["job", "transfer", "study", "staycation", "homemaker", "other"] as const;
    p.movedReason = (CODES as readonly string[]).includes(said)
      ? (said as (typeof CODES)[number])
      : MOVED_REASON[said] ?? "other";
  }
  /* Openness: any "Yes, ..." opens; "Not right now" closes. */
  if (answers.open_to_meet) p.openToPeople = /^yes/i.test(answers.open_to_meet);
  /* Languages: names to codes; the level is a conservative floor
     ("conversational") until a level question exists - never a guess at
     fluency, and never a duplicate entry. */
  if (answers.languages) {
    const CODE: Record<string, string> = {
      English: "en", Hindi: "hi", Kannada: "kn", Tamil: "ta", Telugu: "te",
      Malayalam: "ml", Marathi: "mr", Bengali: "bn", Gujarati: "gu",
      Punjabi: "pa", Urdu: "ur", Odia: "or",
    };
    for (const name of answers.languages.split(" | ").map((x) => x.trim()).filter(Boolean)) {
      const code = CODE[name];
      if (code && !u.languages.some((l) => l.code === code)) {
        u.languages.push({ code, level: "conversational" });
      }
    }
  }

  p.confirmedAt = nowIso();
  /* The journey is done: the in-progress draft has served its purpose and
     must not resurface on a later login. */
  clearOnboardingDraftFor(p.userId);
  if (summaryPrivate.trim()) p.summaryPrivate = summaryPrivate.trim();

  /* The continuity ledger, step 1 and 2: the raw answers are written FIRST
     (so the profile can always be re-derived without re-asking), then the
     profile and summaries against the same user, then the first version
     row. The database mirror is on only when Supabase is configured; the
     in-memory history always records the version. */
  /* The user row is written BEFORE the answers, and the answers wait for
     it: onboarding_answers.user_id references users(id), and both writes
     are fire-and-forget, so firing them together made the FIRST confirm's
     raw answers lose the race to a foreign-key violation (PM report
     2026-12-03: "All the credentials are correct. Why is data not getting
     saved"). Chained, the answers always land after their user row. */
  persist.mirror(async () => {
    /* Each write is guarded: the mirror swallows failures, and one failed
       write must not skip the ones after it - the approved public summary
       below is the one Settings reads on a cold lambda. */
    try {
      await persist.persistUser({ id: u.id, email: u.email, name: u.displayName, isNew: u.memberKind === "newcomer" });
    } catch (e) { console.error("[confirm] persistUser failed:", e instanceof Error ? e.message : e); }
    try {
      await persist.persistOnboardingAnswers(p.userId, answers);
    } catch (e) { console.error("[confirm] persistOnboardingAnswers failed:", e instanceof Error ? e.message : e); }
    /* PM 2026-12-25: the APPROVED public summary must land in
       profile_public_summaries at confirm - it was only ever written by
       the Settings save, so a cold lambda read no row and Settings showed an
       empty "How others see you" box. visible stays as the person left it
       (false until they toggle it on; R-04). */
    if (currentUser().publicSummary.summary) {
      try {
        await persist.persistPublicSummary(p.userId, currentUser().publicSummary.summary, currentUser().publicSummary.visible);
      } catch (e) { console.error("[confirm] persistPublicSummary failed:", e instanceof Error ? e.message : e); }
    }
  });
  recordProfileVersion("onboarding", null, "ally");
  /* The 17 answers that had no structured column until 2026-12-06 (PM
     question: "are all columns consistent with whats asked to user or
     captured on UI?"). Queued AFTER recordProfileVersion on purpose:
     profiles.summary_private is NOT NULL, so the row has to exist before
     these columns can be merged into it, and persist.mirror runs whole
     tasks in submission order. */
  const answerCols = {
    cityId: u.cityId ?? null,
    arrivedOn: u.arrivedOn ?? null,
    aboutYou: answers.about_you ?? null,
    lookingFor: answers.looking_for ?? null,
    weekdays: answers.weekdays ?? null,
    freeTime: answers.free_time ?? null,
    meetingPeople: answers.meeting_people ?? null,
    languages: u.languages.map((l) => ({ code: l.code, level: l.level })),
    maritalStatus: answers.marital_status ?? null,
    movedReason: p.movedReason,
    movedWith: answers.moved_with ?? null,
    stayLength: answers.stay_length ?? null,
    hasPlace: answers.has_place ? /^yes/i.test(answers.has_place) : null,
    anchorGoesOut: answers.anchor_goes_out ?? null,
    anchorNear: answers.anchor_nearer ?? null,
    housing: answers.housing ?? null,
    openToPeople: answers.open_to_meet ? /^yes/i.test(answers.open_to_meet) : null,
    checkinOk: answers.checkin_ok ? /^yes/i.test(answers.checkin_ok) : null,
    helperRole: answers.helper_role ?? null,
  };
  const colUserId = p.userId;
  persist.mirror(() => persist.persistAnswerColumns(colUserId, answerCols));
}

/** The person edits their own profile from the Profile tab. NAME and
    GENDER are deliberately absent: the name is confirmed by the ID
    verification check (the document is the source of truth), and gender
    is the private attribute asked once. Everything else is theirs.
    Every value is validated against the same lists the pickers use, and
    anything that does not validate is IGNORED, never coerced - the
    profile keeps its previous value rather than take a guess. */
export interface ProfileDetailsInput {
  profession?: string;
  movedFrom?: string;
  nativePlace?: string;
  weekends?: string;
  passion?: string;
  goals?: string;
  eatingPreferences?: string;
  /** The "Likes" row of the Likes and dislikes card - kept on the user. */
  likes?: string[];
  neverSuggest?: string[];
  spendRupees?: number;
  homeAreaName?: string;
  anchorAreaName?: string;
}

/** "How Ally sees you" in the person's own edited words, saved from the
    Profile tab the same way the review screen saves it. Capped, because a
    private profile is a note, not a book. */
export function setPrivateSummary(text: string): void {
  /* PM 2026-12-28: stamp the save, so the "Updated: {date time}" pill is
     right the moment the loader clears rather than only after the next
     hydration reads profiles.updated_at back. */
  const t = text.trim();
  if (t) {
    profile().summaryPrivate = t.slice(0, PRIVATE_SUMMARY_MAX);
    profile().summaryUpdatedAt = nowIso();
    recordProfileVersion("user_edit", actingUserId(), "you");
  }
}

export function updateProfileDetails(input: ProfileDetailsInput): void {
  const me = currentUser();
  const p = profile();

  if (input.profession !== undefined) p.profession = input.profession.trim() || undefined;
  if (input.movedFrom !== undefined) p.movedFrom = input.movedFrom.trim() || undefined;
  if (input.nativePlace !== undefined) p.nativePlace = input.nativePlace.trim() || undefined;
  if (input.weekends !== undefined) p.weekends = input.weekends.trim() || undefined;
  if (input.passion !== undefined) p.passion = input.passion.trim() || undefined;
  if (input.goals !== undefined) p.goals = input.goals.trim() || undefined;
  if (input.eatingPreferences !== undefined)
    p.eatingPreferences = input.eatingPreferences.trim() || undefined;
  if (input.likes !== undefined) me.interests = input.likes;
  if (input.neverSuggest !== undefined) p.absoluteNos = input.neverSuggest;

  /* A spend of ₹0 is a real answer ("free things only"); only a value the
    money rule refuses is ignored. */
  if (input.spendRupees !== undefined && Number.isFinite(input.spendRupees) && input.spendRupees >= 0)
    p.budgetDefaultMinor = Math.round(input.spendRupees * 100);

  /* Areas by NAME, matched against the city's own list: what the person
     sees on the screen is what the rules score by, and a name outside the
     list cannot become a pin. */
  if (input.homeAreaName !== undefined) {
    const area = areas.areaByName(input.homeAreaName);
    me.homeAreaId = area ? area.id : me.homeAreaId;
    if (area) me.homeAreaName = area.name;
  }
  if (input.anchorAreaName !== undefined) {
    const area = input.anchorAreaName
      ? areas.areaByName(input.anchorAreaName)
      : undefined;
    me.anchorAreaId = area ? area.id : null;
    me.anchorAreaName = area ? area.name : null;
  }

  /* The PM's rule: an update overrides the live row, and the version
     history records what changed, by who (the user), when. */
  recordProfileVersion("user_edit", me.id, "you");
}

/** Open to being a helper, as one yes/no toggle (R-33).
    Yes opens (or re-opens) the helper row; no stops it. The weekly limit
    and kind are NOT asked at the toggle: a first yes starts at the default
    cap of 4 a week as a "both" helper, and a returning yes keeps whatever
    limit and kind the person last had - stopped rows survive, so coming
    back is one move. null stays reserved for "no limit", which only a
    deliberate edit sets; the toggle never touches it. */
export function setHelperOpen(
  open: boolean,
  weeklyLimit?: number | null,
  role?: HelperRole,
  companyFor?: "any" | "men" | "women",
): void {
  const meId = actingUserId();
  const existing = db().helperSettings.find((h) => h.userId === meId);
  if (!open) {
    /* Stopped, not deleted: their areas, topics and hours survive, so coming
       back is one toggle, not onboarding again. */
    if (existing) existing.stopped = true;
    return;
  }
  if (existing) {
    existing.stopped = false;
    if (role) existing.role = role;
    if (typeof weeklyLimit === "number") existing.weeklyLimit = Math.max(1, weeklyLimit);
    if (companyFor) existing.companyFor = companyFor;
    return;
  }
  const u = currentUser();
  db().helperSettings.push({
    userId: meId,
    role: role ?? "both",
    companyFor: companyFor ?? "any",
    areas: u.homeAreaId ? [u.homeAreaId] : [],
    topics: [],
    languages: u.languages.map((l) => l.code),
    hours: {},
    channels: ["app"],
    weeklyLimit: typeof weeklyLimit === "number" ? Math.max(1, weeklyLimit) : 4,
    pausedUntil: null,
    stopped: false,
  });
}

export function updateCheckins(patch: Partial<CheckinSettings>): CheckinSettings {
  const ck = db().checkins.find((c) => c.userId === actingUserId())!;
  Object.assign(ck, patch);
  /* PM 2026-12-27: the check-in settings persist STRICTLY (awaited, retried)
     on every change - they were in-memory only, so the "When should Ally
     reach out?" time vanished on a cold lambda. */
  persist.mirror(async () => {
    let ok = false, err: unknown = null;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      try { await persist.persistCheckinsStrict(ck); ok = true; }
      catch (e) { err = e; await new Promise((r) => setTimeout(r, 400)); }
    }
    if (!ok) console.error("updateCheckins: checkins strict write failed 3x:", err instanceof Error ? err.message : err);
    await persist.persistCheckins(ck);
  });
  return ck;
}

/**
 * Records that an ID was submitted, and what kind of file it was.
 *
 * THE BYTES ARE DELIBERATELY NOT KEPT. The screen promises the document is
 * stored encrypted on servers in India, readable only by the verification
 * check and, if a check fails, by a moderator (R-06, ADR-0002). This build
 * cannot do any of that, and keeping the file anyway would make the screen's
 * promise false. So the file is checked against the fixed rules, its type and
 * size are recorded, and the bytes are dropped.
 *
 * This is the seam where the real system hands the file to S3 with a KMS key
 * and queues the verification check.
 */
export function submitVerification(
  meta?: { type: string; size: number },
  idRead?: { name: string; dob: string }
): void {
  const me = currentUser();
  me.verificationState = "submitted";
  if (meta) db().idUploads.push({ type: meta.type, size: meta.size, at: nowIso() });

  /* What the ID says, kept for the check. The verification CHECK is a check
     of the NAME and the DATE OF BIRTH on the document: the moderator (in
     the shipped product, the document reader) compares them with the
     profile, and on a pass the profile takes the ID's name and age group
     BY DEFAULT - the document is the source of truth for who someone is.
     The exact date of birth never reaches the profile; only the band does. */
  me.idDetails = idRead ? { name: idRead.name.trim(), dob: idRead.dob } : null;

  const priv = db().privateAttributes.find((x) => x.userId === me.id);
  const mismatch =
    idRead && priv
      ? rules.idMismatchLine(idRead, { displayName: me.displayName, ageBand: priv.ageBand })
      : "";

  /* The check is a moderator queue item, as it was before the upload became
     real: an ID still gets looked at by a person. A name or age mismatch is
     named in the triage line, because that is exactly what the check
     is checking. */
  db().cases.unshift({
    id: id("case"), kind: "id_check", subjectId: actingUserId(), reportId: null,
    urgency: 25,
    triageReason: mismatch
      ? `ID submitted, awaiting review. ${mismatch}.`
      : "ID submitted, awaiting review.",
    slaDueAt: rules.slaDueAt(new Date()).toISOString(), state: "open", createdAt: nowIso(),
  });

  /* Persisted per-account (PM 2026-12-24: KYC details must survive a cold
     lambda). The document bytes stay nowhere; the record carries type, size,
     the name on the ID and the AGE BAND only - never the exact date of
     birth, which the screen promises never leaves the check. */
  const submittedAt = nowIso();
  persist.mirror(() => persist.persistKycUpload(me.id, {
    state: "submitted",
    docType: meta?.type ?? null,
    docSizeBytes: meta?.size ?? null,
    nameOnId: idRead?.name ?? null,
    ageBand: idRead ? rules.ageBandFromDob(idRead.dob) : null,
    submittedAt,
  }));
}

export { seed };

/* ---------------------------------------------------------------- misuse strikes -- */

/** PM 2026-12-17: a dating/matchmaking request on the Find Company screen is
 *  refused AND counted - repeated requests bar the person from the
 *  platform. Returns the number of strikes now on record. */
export function recordMisuseStrike(kind: "warning" | "under_review"): number {
  const uid = actingUserId();
  db().strikes.push({ userId: uid, messageId: `misuse-${Date.now()}`, kind });
  return db().strikes.filter((s) => s.userId === uid).length;
}

export function misuseStrikeCount(): number {
  return db().strikes.filter((s) => s.userId === actingUserId()).length;
}

/* ---------------------------------------------------------------- account deletion -- */

/** PM 2026-12-17, constitutional: "Delete my account" actually deletes -
 *  the account and EVERY reference to the user are removed from the store,
 *  and the deletion date-time is returned so it can be captured in the
 *  database (account_deletions row + users.deleted_at). Reports and
 *  moderation cases are kept for other people's safety, per the settings
 *  copy, with the reporter link anonymised. Returns the deletion timestamp. */
/** PM 2026-12-27: signing in again with a deleted account's address revives
 *  it - the in-memory deletedAt flag clears (the DB row is cleared by the
 *  caller via clearAccountDeletionStrict). Without this, a delete-then-
 *  re-signup landed on "Something went wrong" because hydration re-marked
 *  the revived user as deleted. */
export function reviveAccount(userId: string): void {
  const u = db().users.find((x) => x.id === userId);
  if (u) u.deletedAt = null;
}

export function deleteAccount(userId: string): string {
  const d = db();
  const at = nowIso();
  const accountIds = new Set(d.accounts.filter((a) => a.userId === userId).map((a) => a.id));
  const reqIds = new Set(d.requests.filter((r) => r.userId === userId).map((r) => r.id));
  const threadIds = new Set(
    d.threads.filter((t) => (t.participantIds ?? []).includes(userId) || (t.requestId !== null && reqIds.has(t.requestId))).map((t) => t.id),
  );
  const slotIds = new Set(d.rhythmSlots.filter((s) => s.userId === userId).map((s) => s.id));
  d.accounts = d.accounts.filter((a) => a.userId !== userId);
  d.sessions = d.sessions.filter((s) => !accountIds.has(s.accountId));
  d.users = d.users.filter((u) => u.id !== userId);
  d.profiles = d.profiles.filter((p) => p.userId !== userId);
  d.privateAttributes = d.privateAttributes.filter((p) => p.userId !== userId);
  d.learnings = d.learnings.filter((l) => l.userId !== userId);
  d.helperSettings = d.helperSettings.filter((h) => h.userId !== userId);
  d.placeFlags = d.placeFlags.filter((f) => f.userId !== userId);
  d.requests = d.requests.filter((r) => r.userId !== userId);
  d.notifications = d.notifications.filter((n) => !reqIds.has(n.requestId));
  d.threads = d.threads.filter((t) => !threadIds.has(t.id));
  d.messages = d.messages.filter((m) => !threadIds.has(m.threadId) && m.senderId !== userId);
  d.planSteps = d.planSteps.filter((s) => s.userId !== userId);
  d.rhythmSlots = d.rhythmSlots.filter((s) => s.userId !== userId);
  d.rhythmMarks = d.rhythmMarks.filter((m) => !slotIds.has(m.slotId));
  d.surveys = d.surveys.filter((s) => s.userId !== userId);
  d.checkins = d.checkins.filter((c) => c.userId !== userId);
  d.connections = d.connections.filter((c) => c.userId !== userId);
  /* Feedback/bookmark rows point at picks, whose ids embed the request id
     ("pk-<requestId>-<rank>") - drop every row tied to the user's requests. */
  d.feedback = d.feedback.filter((f) => !reqIds.has(pickRequestId(f.pickId)));
  d.savedPickIds = d.savedPickIds.filter((id) => !reqIds.has(pickRequestId(id)));
  d.likedPickIds = d.likedPickIds.filter((id) => !reqIds.has(pickRequestId(id)));
  d.likedSnapshots = d.likedSnapshots.filter((s) => !reqIds.has(pickRequestId(s.pickId)));
  d.hiddenPlaceIds = [];
  d.responseFeedback = d.responseFeedback.filter((f) => f.userId !== userId && !reqIds.has(f.requestId ?? ""));
  d.chatbotFeedback = d.chatbotFeedback.filter((f) => f.userId !== userId);
  d.profileHistory = d.profileHistory.filter((h) => h.userId !== userId);
  d.lanternEvents = d.lanternEvents.filter((e) => e.userId !== userId);
  d.strikes = d.strikes.filter((s) => s.userId !== userId);
  d.blocks = d.blocks.filter((b) => b.blockerId !== userId && b.blockedId !== userId);
  d.idUploads = [];
  d.cases = d.cases.filter((c) => c.subjectId !== userId);
  d.reports = d.reports.map((r) => (r.reporterId === userId ? { ...r, reporterId: "deleted" } : r));
  delete d.chatbot[userId];
  delete d.chatDrafts[userId];
  delete d.onboardingAnswers[userId];
  delete d.onboardingDrafts[userId];
  delete d.askingFrom[userId];
  delete d.candidateIds[userId];
  d.calendarGrants = d.calendarGrants.filter((g) => g.userId !== userId);
  if (d.busyBlocks) d.busyBlocks = d.busyBlocks.filter((b) => b.userId !== userId);
  d.consent = null;
  return at;
}

function pickRequestId(pickId: string): string {
  /* pick ids are positional: "pk-<requestId>-<rank>" */
  const m = pickId.match(/^pk-(.+)-\d+$/);
  return m ? m[1] : pickId;
}
