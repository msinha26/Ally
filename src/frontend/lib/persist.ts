/* The database mirror: every store write that matters to continuity is
   ALSO written to Supabase when it is configured (lib/supabase.ts). The
   in-memory store stays the demo's truth; the database is the ledger the
   PM asked for:

   - onboarding answers stored FIRST, raw, per question key - so the
     profile can be re-derived without re-asking
   - the AI's summaries stored against the SAME user's onboarding answers
   - every later profile change a NEW profile_history row: what changed,
     who changed it, when - nothing overwritten, the live row is just the
     newest version
   - pick feedback (liked / not for me, per question and suggestion)
   - conversations: the thread, its participants, every message, the
     outcome, and the lantern ledger

   Nothing here throws into the caller: a mirror write that cannot reach
   the database is logged and skipped. The functions are fire-and-forget
   (void-returned promises), because the app never waits on its ledger. */

import { mirrorUuid, sbDelete, sbDeleteStrict, sbInsert, sbSelect, sbSelectStrict, sbUpdate, sbUpsert, sbUpsertIgnoreStrict, sbUpsertStrict, supabaseOn } from "./supabase.ts";
import * as rules from "./rules.ts";

const nowIso = () => new Date().toISOString();

/** The safe fixed line a pick falls back to, the same one writeReason and
 *  the fact-check rescue in store.ts already use. */
export const FALLBACK_REASON = "close to you";

/** A pick's reason, never empty.
 *
 *  Constitution rule 1 promises "a pick cannot be stored without a distance
 *  and a reason, because the database refuses it". picks.reason is `text not
 *  null`, and "" is not null - so the database accepted "" and the promise
 *  was not kept. A reason-less row then reached PickCard, whose deliberate
 *  throw (Trust.tsx, PRD 8.1) took the whole of Home down with it, for good:
 *  the row is persisted, so every reload reproduced it.
 *
 *  Every site that writes a pick row, and the hydration that reads one back,
 *  goes through here. PickCard's throw STAYS - it is the invariant, and it
 *  should now be unreachable rather than load-bearing. */
export function safeReason(raw: string | null | undefined): string {
  return (raw ?? "").trim() || FALLBACK_REASON;
}

/* ------------------------------------------------------------ the queue -- */

/** The tail of the mirror queue. Every mirror task runs after the one
 *  submitted before it has FINISHED. */
let tail: Promise<void> = Promise.resolve();

/**
 * Submit one whole mirror task, to run after every task submitted before
 * it. Fire-and-forget to the caller, strictly ordered underneath.
 *
 * This exists because almost every table in the ledger has a foreign key
 * into a row another task writes, and the call sites were independent
 * unawaited promises. Chaining the awaits INSIDE each task was not
 * enough: two tasks still interleave at every `await`, so "write the
 * thread, then its message" and "write the outcome of that thread" raced
 * whenever they were started close together - and the loser 400'd
 * silently, because the mirror logs and never throws.
 *
 * Measured against the live database, 2026-12-06. Before: users 2,
 * onboarding_answers 58, every other table 0. After chaining inside the
 * tasks: profiles, requests, picks, pick_feedback, threads,
 * thread_participants and messages all landed, but thread_outcomes,
 * helper_reply_assessments and lantern_events still failed with
 * `Key (thread_id)=(...) is not present in table "threads"` - the thread
 * task had not finished when the outcome task ran. Serializing whole
 * tasks is what closes it.
 *
 * A failing task never blocks the next one: the ledger is a mirror, not
 * the app's truth.
 */
export function mirror(task: () => Promise<void>): void {
  if (!supabaseOn()) return;
  tail = tail.then(task).catch((e) => {
    console.error("supabase mirror task failed", e instanceof Error ? e.message : e);
  });
}

/** Tests and probes: resolve once every queued mirror task has run. With a
 *  timeout (default 6s): on Netlify a function is frozen/inactivity-killed
 *  shortly after the response, and the free plan kills at 10s - awaiting an
 *  unbounded queue in a request handler is what produced "Inactivity Timeout"
 *  on the Google callback (2026-12-24). The timeout only stops WAITING; the
 *  tasks themselves still run. */
export function mirrorIdle(timeoutMs = 6000): Promise<void> {
  return Promise.race([
    tail,
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

/** A minimal user row, mirrored so every other table's foreign key holds. */
export async function persistUser(user: { id: string; email: string; name: string; isNew: boolean }): Promise<void> {
  await sbUpsert("users", [{
    id: mirrorUuid(user.id),
    app_key: user.id,
    email: user.email,
    display_name: user.name,
    member_kind: user.isNew ? "newcomer" : "settled",
    updated_at: nowIso(),
  }], "id");
}

/** Step 1 of the continuity ledger: the raw answers, written on confirm. */
export async function persistOnboardingAnswers(
  userId: string,
  answers: Record<string, string>
): Promise<void> {
  if (!supabaseOn()) return;
  /* Constitution rule 3: gender and age group never reach a general
     table. The filter is rules.answersSafeToMirror, in code, not a
     hand-maintained list here. */
  const rows = Object.entries(rules.answersSafeToMirror(answers))
    .filter(([, v]) => v && v.trim())
    .map(([questionKey, value]) => ({
      user_id: mirrorUuid(userId),
      question_key: questionKey,
      value_text: value.slice(0, 4000),
      modality: "typed",
      answered_at: nowIso(),
      updated_at: nowIso(),
    }));
  await sbUpsert("onboarding_answers", rows, "user_id,question_key");
}

/** Step 2: the profile (AI-written or deterministic) against the same user. */
export async function persistProfile(
  userId: string,
  profile: {
    summaryPrivate: string;
    profession?: string; movedFrom?: string; nativePlace?: string;
    weekends?: string; passion?: string; goals?: string;
    eatingPreferences?: string; drinks?: string; absoluteNos?: string[];
    spendRupees?: number; homeArea?: string; anchorArea?: string;
    confirmedAt: string;
  }
): Promise<void> {
  await sbUpsert("profiles", [{
    user_id: mirrorUuid(userId),
    summary_private: profile.summaryPrivate,
    profession: profile.profession ?? null,
    moved_from: profile.movedFrom ?? null,
    native_place: profile.nativePlace ?? null,
    weekends: profile.weekends ?? null,
    passion: profile.passion ?? null,
    goals: profile.goals ?? null,
    eating_preferences: profile.eatingPreferences ?? null,
    drinks: profile.drinks ?? null,
    absolute_nos: profile.absoluteNos ?? [],
    spend_rupees: profile.spendRupees ?? null,
    home_area: profile.homeArea ?? null,
    anchor_area: profile.anchorArea ?? null,
    confirmed_at: profile.confirmedAt,
    updated_at: nowIso(),
  }], "user_id");
}

/**
 * The 17 answers that had no structured column until 2026-12-06.
 *
 * PM question: "are all columns consistent with whats asked to user or
 * captured on UI?" They were not - an audit of the 32 onboarding questions
 * found 17 with no column. Each was still preserved as raw text in
 * onboarding_answers, so nothing was lost, but none of it was queryable:
 * not the destination CITY (and the whole app is city-scoped), not the
 * ARRIVAL DATE (the 90-day count's own anchor), and not the three consent
 * decisions rule 5 treats as explicit.
 *
 * Fed from the person's own answers at confirm, so the codes the app stores
 * and the words the person used stay in step. gender and age_band are NOT
 * here: rule 3, and rules.answersSafeToMirror keeps them out.
 */
export async function persistAnswerColumns(
  userId: string,
  cols: {
    cityId?: string | null;
    arrivedOn?: string | null;
    aboutYou?: string | null;
    lookingFor?: string | null;
    weekdays?: string | null;
    freeTime?: string | null;
    meetingPeople?: string | null;
    languages?: Array<{ code: string; level: string }>;
    maritalStatus?: string | null;
    movedReason?: "job" | "transfer" | "study" | "staycation" | "homemaker" | "other" | null;
    movedWith?: string | null;
    stayLength?: string | null;
    hasPlace?: boolean | null;
    /** Whether they travel to a campus or office, or work from home (PM
     *  2026-12-20). The option sentence itself, so what is stored and
     *  what they read stay in step. */
    anchorGoesOut?: string | null;
    /** "Would you prefer staying near {the office or college}? If yes,
     *  would a max distance of 10 km be fine to commute?" (PM
     *  2026-12-08), as the option sentence they picked.
     *
     *  profiles.anchor_near has existed since 2026-12-06 and NOTHING
     *  ever wrote it: the answer reached onboarding_answers as raw text
     *  and the column stayed null, so the one preference the housing
     *  corner reads - near, further is fine, or anywhere - was not
     *  queryable. The answer-columns ratchet checks a question HAS a
     *  column, not that anything fills it, so it never caught this. */
    anchorNear?: string | null;
    housing?: string | null;
    openToPeople?: boolean | null;
    checkinOk?: boolean | null;
    helperRole?: string | null;
  },
): Promise<void> {
  if (!supabaseOn()) return;
  const now = nowIso();
  /* The city and the arrival date belong to the person, not the profile.
     A PATCH, never an upsert: an upsert carrying only these columns fails
     NOT NULL on users.email before the conflict is resolved. The row is
     already there, written by persistUser earlier in the queue. */
  const uuid = mirrorUuid(userId);
  await sbUpdate("users", `id=eq.${uuid}`, {
    city_id: cols.cityId ?? null,
    arrived_on: cols.arrivedOn ?? null,
    updated_at: now,
  });
  /* A consent carries the moment it was given, never just a boolean: rule 5
     is about an explicit yes, and "true" with no timestamp cannot evidence
     one. A no clears the timestamp with it. */
  const at = (v: boolean | null | undefined) => (v === true ? now : null);
  await sbUpdate("profiles", `user_id=eq.${uuid}`, {
    about_you: cols.aboutYou ?? null,
    looking_for: cols.lookingFor ?? null,
    weekdays: cols.weekdays ?? null,
    free_time: cols.freeTime ?? null,
    meeting_people: cols.meetingPeople ?? null,
    languages: cols.languages ?? [],
    marital_status: cols.maritalStatus ?? null,
    moved_reason: cols.movedReason ?? null,
    moved_with: cols.movedWith ?? null,
    stay_length: cols.stayLength ?? null,
    has_place: cols.hasPlace ?? null,
    anchor_goes_out: cols.anchorGoesOut ?? null,
    anchor_near: cols.anchorNear ?? null,
    housing: cols.housing ?? null,
    open_to_people: cols.openToPeople ?? null,
    open_to_people_at: at(cols.openToPeople),
    checkin_ok: cols.checkinOk ?? null,
    checkin_ok_at: at(cols.checkinOk),
    helper_role: cols.helperRole ?? null,
    helper_role_at: cols.helperRole ? now : null,
    updated_at: now,
  });
}

/** Step 3: the version history - append-only, who and when. The live row is
    the newest version; this row is the proof of what changed. */
export async function persistProfileVersion(
  userId: string,
  version: number,
  fields: Record<string, unknown>,
  summaryPrivate: string,
  summaryPublic: string,
  source: "onboarding" | "ai_draft" | "user_edit",
  changedBy: string | null,
  changedByLabel: "you" | "ally"
): Promise<void> {
  await sbInsert("profile_history", [{
    user_id: mirrorUuid(userId),
    version,
    fields,
    summary_private: summaryPrivate,
    summary_public: summaryPublic,
    source,
    changed_by: changedBy ? mirrorUuid(changedBy) : null,
    changed_by_label: changedByLabel,
  }]);
}

/* ---------- the AI profile draft, persisted BEFORE approval ----------------
 * PM 2026-12-24: the generated summaries must survive an abandoned session.
 * They are written to profile_history with source 'ai_draft' as soon as they
 * are generated; the profiles row is still NOT confirmed (confirmed_at only
 * at "Looks right"), so a re-login resumes at the review screen, and the
 * approved version is written separately at /api/onboarding/complete. */
export async function persistProfileDraft(
  userId: string,
  summaryPrivate: string,
  summaryPublic: string,
): Promise<void> {
  if (!supabaseOn()) return;
  const uid = mirrorUuid(userId);
  const rows = await sbSelect(
    "profile_history",
    `select=version&user_id=eq.${encodeURIComponent(uid)}&order=version.desc&limit=1`,
  );
  const version = Number(rows[0]?.version ?? 0) + 1;
  await sbInsert("profile_history", [{
    user_id: uid,
    version,
    fields: {},
    summary_private: summaryPrivate,
    summary_public: summaryPublic,
    source: "ai_draft",
    changed_by: null,
    changed_by_label: "ally",
  }]);
}

export async function fetchLatestProfileDraft(
  userId: string,
): Promise<{ summaryPrivate: string; summaryPublic: string } | null> {
  const rows = await sbSelect(
    "profile_history",
    `select=summary_private,summary_public&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}&source=eq.ai_draft&order=version.desc&limit=1`,
  );
  const r = rows[0];
  if (!r) return null;
  return { summaryPrivate: String(r.summary_private ?? ""), summaryPublic: String(r.summary_public ?? "") };
}

/** PM 2026-12-26: a learning line ("Ally learned...") - upserted by id, so a
 *  removal (removed_by_user) overwrites the row like any other change. */
export async function persistLearning(l: {
  id: string; userId: string; statement: string; source: string;
  removedByUser: boolean; at?: string | null; itemStatus?: string | null; placeId?: string | null;
}): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("learnings", [{
    id: l.id,
    user_id: mirrorUuid(l.userId),
    statement: l.statement,
    source: l.source,
    removed_by_user: l.removedByUser,
    at: l.at ?? null,
    item_status: l.itemStatus ?? null,
    place_id: l.placeId ?? null,
  }], "id");
}

/** All of the person's learning lines, for cold-lambda hydration
 *  (PM 2026-12-26). */
export async function fetchLearningsStrict(userId: string): Promise<Array<{
  id: string; userId: string; statement: string; source: string;
  removedByUser: boolean; at: string | null; itemStatus: string | null; placeId: string | null;
}>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "learnings",
    `select=id,statement,source,removed_by_user,at,item_status,place_id&user_id=eq.${mirrorUuid(userId)}&order=created_at.desc`,
  );
  return rows.map((r) => ({
    id: String(r.id ?? ""),
    userId,
    statement: String(r.statement ?? ""),
    source: String(r.source ?? "feedback"),
    removedByUser: Boolean(r.removed_by_user),
    at: r.at == null ? null : String(r.at),
    itemStatus: r.item_status == null ? null : String(r.item_status),
    placeId: r.place_id == null ? null : String(r.place_id),
  })).filter((r) => r.id !== "");
}

/* PM 2026-12-27: strict readers for the ledgers that used to be write-only,
   so hydrateUserContent can rebuild them on a cold lambda. App ids come from
   the app_key columns (added 2026-12-27); rows written before the ALTER fall
   back to the mirrored uuid. */

export async function fetchChatbotMessagesForUserStrict(userId: string): Promise<Array<{
  id: string; role: "user" | "ally"; text: string;
  sources: Array<{ name: string; url: string }> | null;
  requestId: string | null; at: string; whySuggested: string[] | null;
}>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "chatbot_messages",
    `select=app_key,role,text,sources,why_suggested,request_app_key,created_at&user_id=eq.${mirrorUuid(userId)}&order=created_at.asc`,
  );
  return rows.map((r) => ({
    id: String(r.app_key ?? r.id ?? ""),
    role: (String(r.role) === "ally" ? "ally" : "user") as "user" | "ally",
    text: String(r.text ?? ""),
    sources: r.sources ? (typeof r.sources === "string" ? JSON.parse(r.sources) : r.sources) as Array<{ name: string; url: string }> : null,
    requestId: r.request_app_key ? String(r.request_app_key) : null,
    at: String(r.created_at ?? ""),
    whySuggested: r.why_suggested
      ? ((typeof r.why_suggested === "string" ? JSON.parse(r.why_suggested) : r.why_suggested) as string[]).filter((x) => typeof x === "string")
      : null,
  })).filter((m) => m.id !== "");
}

export async function fetchChatbotFeedbackForUserStrict(userId: string): Promise<Array<{
  userId: string; messageId: string; action: "like" | "dislike"; at: string;
}>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "chatbot_feedback",
    `select=app_key,action,created_at&user_id=eq.${mirrorUuid(userId)}&order=created_at.asc`,
  );
  return rows.map((r) => ({
    userId,
    messageId: String(r.app_key ?? r.message_id ?? ""),
    action: (String(r.action) === "dislike" ? "dislike" : "like") as "like" | "dislike",
    at: String(r.created_at ?? ""),
  })).filter((f) => f.messageId !== "");
}

export async function fetchResponseFeedbackForUserStrict(userId: string): Promise<Array<{
  userId: string; requestId: string | null; messageId: string; action: "like" | "dislike"; at: string;
}>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "response_feedback",
    `select=app_key,request_app_key,action,created_at&user_id=eq.${mirrorUuid(userId)}&order=created_at.asc`,
  );
  return rows.map((r) => ({
    userId,
    requestId: r.request_app_key ? String(r.request_app_key) : null,
    messageId: String(r.app_key ?? r.message_id ?? ""),
    action: (String(r.action) === "dislike" ? "dislike" : "like") as "like" | "dislike",
    at: String(r.created_at ?? ""),
  })).filter((f) => f.messageId !== "");
}

export async function fetchThreadOutcomesForUserStrict(userId: string): Promise<Array<{
  threadId: string; userId: string; helped: boolean; answeredAt: string;
}>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "thread_outcomes",
    `select=thread_app_key,helped,answered_at&user_id=eq.${mirrorUuid(userId)}`,
  );
  return rows.map((r) => ({
    threadId: String(r.thread_app_key ?? r.thread_id ?? ""),
    userId,
    helped: Boolean(r.helped),
    answeredAt: String(r.answered_at ?? ""),
  })).filter((o) => o.threadId !== "");
}

export async function fetchLanternEventsForUserStrict(userId: string): Promise<Array<{
  userId: string; delta: number; reason: string; threadId: string | null;
}>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "lantern_events",
    `select=delta,reason,thread_app_key&user_id=eq.${mirrorUuid(userId)}&order=created_at.asc`,
  );
  return rows.map((r) => ({
    userId,
    delta: Number(r.delta ?? 0),
    reason: String(r.reason ?? ""),
    threadId: r.thread_app_key ? String(r.thread_app_key) : null,
  })).filter((e) => e.reason !== "");
}

export async function fetchReplyAssessmentsForUserStrict(userId: string): Promise<Array<{
  threadId: string; messageId: string; helperId: string;
  meaningful: boolean; rationale: string | null; model: string | null; at: string;
}>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "helper_reply_assessments",
    `select=thread_app_key,message_app_key,helper_app_key,meaningful,rationale,model,created_at`,
  );
  return rows.map((r) => ({
    threadId: String(r.thread_app_key ?? r.thread_id ?? ""),
    messageId: String(r.message_app_key ?? r.message_id ?? ""),
    helperId: String(r.helper_app_key ?? ""),
    meaningful: Boolean(r.meaningful),
    rationale: r.rationale == null ? null : String(r.rationale),
    model: r.model == null ? null : String(r.model),
    at: String(r.created_at ?? ""),
  })).filter((a) => a.threadId !== "");
}

export async function fetchAccountDeletionStrict(userId: string): Promise<string | null> {
  if (!supabaseOn()) return null;
  const rows = await sbSelectStrict(
    "account_deletions",
    `select=deleted_at&user_id=eq.${mirrorUuid(userId)}&limit=1`,
  );
  return rows[0] ? String(rows[0].deleted_at ?? "") : null;
}

/* PM 2026-12-27: check-in settings (the "When should Ally reach out?" time,
   preferred day, channels) - one row per user, upserted on every change and
   read back on hydration. */
export interface CheckinsRow {
  userId: string; dailyEnabled: boolean; weeklyEnabled: boolean;
  preferredTime: string | null; preferredDay: string[] | null;
  learnedTime: string | null; channels: string[]; pausedUntil: string | null;
}

function checkinsRow(r: CheckinsRow): Record<string, unknown> {
  return {
    user_id: mirrorUuid(r.userId),
    daily_enabled: r.dailyEnabled,
    weekly_enabled: r.weeklyEnabled,
    preferred_time: r.preferredTime,
    preferred_day: (r.preferredDay ?? []).join(","),
    learned_time: r.learnedTime,
    channels: JSON.stringify(r.channels),
    paused_until: r.pausedUntil,
    updated_at: new Date().toISOString(),
  };
}

export async function persistCheckins(r: CheckinsRow): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("checkins", [checkinsRow(r)], "user_id");
}

export async function persistCheckinsStrict(r: CheckinsRow): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsertStrict("checkins", [checkinsRow(r)], "user_id");
}

export async function fetchCheckinsStrict(userId: string): Promise<CheckinsRow | null> {
  if (!supabaseOn()) return null;
  const rows = await sbSelectStrict(
    "checkins",
    `select=daily_enabled,weekly_enabled,preferred_time,preferred_day,learned_time,channels,paused_until&user_id=eq.${mirrorUuid(userId)}&limit=1`,
  );
  const r = rows[0];
  if (!r) return null;
  const ch = r.channels;
  return {
    userId,
    dailyEnabled: Boolean(r.daily_enabled),
    weeklyEnabled: Boolean(r.weekly_enabled),
    preferredTime: r.preferred_time == null ? null : String(r.preferred_time),
    preferredDay: r.preferred_day == null || String(r.preferred_day) === ""
      ? null
      : String(r.preferred_day).split(",").map((x) => x.trim()).filter(Boolean),
    learnedTime: r.learned_time == null ? null : String(r.learned_time),
    channels: Array.isArray(ch) ? ch.map(String) : (typeof ch === "string" ? JSON.parse(ch).map(String) : ["email"]),
    pausedUntil: r.paused_until == null ? null : String(r.paused_until),
  };
}

/* PM 2026-12-27: crossed-out places ("not for me") - persisted strictly on
   hide and read back on hydration, so a cold lambda cannot resurrect them. */
export async function persistHiddenPlaceStrict(userId: string, placeId: string, at?: string): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsertStrict("hidden_places", [{
    user_id: mirrorUuid(userId),
    place_id: placeId,
    hidden_at: at ?? new Date().toISOString(),
  }], "user_id,place_id");
}

export async function fetchHiddenPlacesStrict(userId: string): Promise<string[]> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "hidden_places",
    `select=place_id&user_id=eq.${mirrorUuid(userId)}`,
  );
  return rows.map((r) => String(r.place_id ?? "")).filter(Boolean);
}

/** The public summary is its own agreement (R-04). */
export async function persistPublicSummary(
  userId: string,
  summary: string,
  visible: boolean
): Promise<void> {
  await sbUpsert("profile_public_summaries", [{
    user_id: mirrorUuid(userId),
    summary,
    visible,
    agreed_at: visible ? nowIso() : null,
    updated_at: nowIso(),
  }], "user_id");
}

/** One requests row, with every id mirrored and the REAL values kept.
    Pure, so tests pin it. PM question 2026-12-03 ("are the columns in the
    table matching what is asked?"): the old pick-feedback stub hardcoded
    kind "places" and an empty question, so a housing or company request
    landed in the ledger as a blank places row - and worse, threads
    referenced request ids whose row never existed, so those thread and
    message mirrors failed the foreign key. The thread mirror now writes
    the real request row first, and this builder keeps the real question,
    kind, area and status. */
export function requestRow(req: {
  id: string; userId: string; kind: string; questionText: string;
  areaId: string | null; status: string; createdAt?: string;
  /** PM 2026-12-24: up to 5 areas a question is about (multi-select
      "Where should Ally look?"); area_id stays the primary one. */
  areaIds?: string[];
  /** PM 2026-12-25: the fields My Queries shows as pins and the cold-lambda
      read needs - written when present, absent columns read back as null. */
  prefs?: { gender: string | null; tags: string[]; areaId: string | null } | null;
  audience?: string | null;
  budgetMinor?: number | null;
  radiusKm?: number | null;
  summary?: string | null;
  sessionId?: string | null;
  areaOnly?: boolean;
  includeBrokers?: boolean;
  needsLocalJudgement?: boolean;
}): Record<string, unknown> {
  return {
    id: mirrorUuid(req.id),
    app_key: req.id,
    user_id: mirrorUuid(req.userId),
    kind: req.kind,
    question_text: req.questionText,
    area_id: req.areaId,
    area_ids: req.areaIds && req.areaIds.length > 1 ? JSON.stringify(req.areaIds) : null,
    status: req.status,
    prefs: req.prefs ? JSON.stringify(req.prefs) : null,
    audience: req.audience ?? null,
    budget_minor: req.budgetMinor ?? null,
    radius_km: req.radiusKm ?? null,
    summary: req.summary ?? null,
    session_id: req.sessionId ?? null,
    area_only: req.areaOnly ?? null,
    include_brokers: req.includeBrokers ?? null,
    needs_local_judgement: req.needsLocalJudgement ?? null,
    updated_at: nowIso(),
    /* The question's own creation date-time (constitutional audit 2026-12-16:
       "user questions must be persisted in DB with date and time of
       creation") - not the moment the mirror got round to writing it. */
    created_at: req.createdAt ?? nowIso(),
  };
}

/** PM 2026-12-16 (constitutional audit): EVERY question the user asks is
 *  stored in the database with its creation date-time, the moment it is
 *  asked - not only when feedback later rides the pick_feedback chain. */
export async function persistRequest(req: {
  id: string; userId: string; kind: string; questionText: string;
  areaId: string | null; status: string; createdAt?: string;
  areaIds?: string[];
}): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("requests", [requestRow(req)], "id");
}

/* ---- the acting user's city and the live-city record behind it (PM
   2026-12-24) ----
   users.city_id was written at onboarding confirm but never read back, so
   on a cold lambda the user was rebuilt with cityId=null, the areas
   registry had no active city, and every area dropdown answered "No areas
   loaded yet". These reads put the city back: city_id from the users row,
   then the cities row (name/state/position) to re-register the live city
   under the SAME deterministic id. */

export async function fetchUserCityId(userId: string): Promise<string | null> {
  if (!supabaseOn()) return null;
  const rows = await sbSelect("users", `select=city_id&id=eq.${encodeURIComponent(mirrorUuid(userId))}`);
  const r = rows[0];
  return r && r.city_id != null ? String(r.city_id) : null;
}

export async function persistCity(c: {
  id: string; name: string; state: string; lat: number; lng: number;
}): Promise<void> {
  if (!supabaseOn() || !c.id) return;
  try {
    await sbUpsert("cities", [{
      id: c.id, name: c.name, state: c.state, lat: c.lat, lng: c.lng,
      updated_at: new Date().toISOString(),
    }], "id");
  } catch (e) {
    console.error("supabase cities upsert failed", e instanceof Error ? e.message : e);
  }
}

export async function fetchCityById(id: string): Promise<{
  id: string; name: string; state: string; lat: number; lng: number;
} | null> {
  if (!supabaseOn() || !id) return null;
  const rows = await sbSelect("cities", `select=id,name,state,lat,lng&id=eq.${encodeURIComponent(id)}`);
  const r = rows[0];
  if (!r) return null;
  return {
    id: String(r.id), name: String(r.name), state: String(r.state ?? ""),
    lat: Number(r.lat), lng: Number(r.lng),
  };
}

/** The home chatbot's session: when the chat with Ally was initiated. */
export async function persistChatbotSession(userId: string, openedAt: string): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("chatbot_sessions", [{
    user_id: mirrorUuid(userId),
    opened_at: openedAt,
  }], "user_id");
}

/** PM 2026-12-27: the moment the chat was DISMISSED. Messages at or before
 *  it belong to the session that ended and must not rebuild the live chat -
 *  a chatbot message carries no session id, so this is the boundary. */
export async function persistChatbotDismissed(userId: string, at: string): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("chatbot_sessions", [{
    user_id: mirrorUuid(userId),
    opened_at: at,
    dismissed_at: at,
  }], "user_id");
}

export async function fetchChatbotDismissedAtStrict(userId: string): Promise<string | null> {
  if (!supabaseOn()) return null;
  const rows = await sbSelectStrict(
    "chatbot_sessions",
    `select=dismissed_at&user_id=eq.${mirrorUuid(userId)}&limit=1`,
  );
  const v = rows[0]?.dismissed_at;
  return typeof v === "string" && v ? v : null;
}

/** PM 2026-12-16: a locked thumbs vote on an Ally chatbot response, with the
 *  moment it was given. Append-only: once given it is never changed or deleted. */
export async function persistChatbotFeedback(
  userId: string, messageId: string, action: string, at: string,
): Promise<void> {
  if (!supabaseOn()) return;
  await sbInsert("chatbot_feedback", [{
    user_id: mirrorUuid(userId),
    message_id: mirrorUuid(messageId),
    app_key: messageId,
    action: action as never,
    created_at: at,
  }]);
}

/** One chatbot exchange: the question asked and Ally's response, each with its
 *  own date-time, linked to the request it created when there was one. */
export async function persistChatbotMessage(
  userId: string,
  msg: { id: string; role: string; text: string; sources?: Array<{ name: string; url: string }>; requestId?: string | null; at: string; whySuggested?: string[] | null },
): Promise<void> {
  if (!supabaseOn()) return;
  await sbInsert("chatbot_messages", [{
    id: mirrorUuid(msg.id),
    app_key: msg.id,
    user_id: mirrorUuid(userId),
    role: msg.role,
    text: msg.text,
    sources: msg.sources && msg.sources.length > 0 ? JSON.stringify(msg.sources) : null,
    why_suggested: msg.whySuggested && msg.whySuggested.length > 0 ? JSON.stringify(msg.whySuggested) : null,
    request_id: msg.requestId ? mirrorUuid(msg.requestId) : null,
    request_app_key: msg.requestId ?? null,
    created_at: msg.at,
  }]);
}

/** STRICT variant of persistChatbotMessage for the home-chatbot textbox:
 *  a question the person typed there must land in chatbot_messages before
 *  the action responds (PM 2026-12-26: every textbox's content is
 *  persisted; the mirror's swallowing write can be lost to a lambda
 *  freeze). Throws on failure so the caller retries. */
export async function persistChatbotMessageStrict(
  userId: string,
  msg: { id: string; role: string; text: string; sources?: Array<{ name: string; url: string }>; requestId?: string | null; at: string; whySuggested?: string[] | null },
): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsertStrict("chatbot_messages", [{
    id: mirrorUuid(msg.id),
    app_key: msg.id,
    user_id: mirrorUuid(userId),
    role: msg.role,
    text: msg.text,
    sources: msg.sources && msg.sources.length > 0 ? JSON.stringify(msg.sources) : null,
    why_suggested: msg.whySuggested && msg.whySuggested.length > 0 ? JSON.stringify(msg.whySuggested) : null,
    request_id: msg.requestId ? mirrorUuid(msg.requestId) : null,
    request_app_key: msg.requestId ?? null,
    created_at: msg.at,
  }], "id");
}

/** The app's word for what the person did, as the schema's `feedback_action`
    enum spells it - or null when it is not a pick_feedback row at all.
 
    The two vocabularies had drifted, and the mirror swallows its own
    failures by design (a ledger write must never break a screen), so every
    mismatch was rejected by Postgres, logged, and lost while the app looked
    perfectly healthy:
 
      - `been_there` is `went` in the enum, and was being sent verbatim;
      - `note` is not an action; pick_feedback has a `note` COLUMN for it.

    PM 2026-12-20: "unbookmark and un-like or un-dislike must be persisted
    too in database along with bookmark, like and dislike." Taking an answer
    back is an act with a time, so `unlike`, `undislike` and `unsave` are
    enum members and each is written as its own row. pick_feedback is an
    append-only ledger: the current answer is the LATEST row for that
    (user, pick), and nothing is deleted.
 
    Anything unrecognised returns null rather than being guessed at: a row
    silently rejected is worse than a row deliberately not written. */
export function feedbackActionForDb(action: string): string | null {
  switch (action) {
    case "like": return "like";
    case "not_for_me": return "not_for_me";
    case "save": return "save";
    case "unsave": return "unsave";
    case "unlike": return "unlike";
    case "undislike": return "undislike";
    case "been_there":
    case "went": return "went";
    case "accept": return "accept";
    case "reject": return "reject";
    case "wrong": return "wrong";
    default: return null;
  }
}

/** A feedback reason as the schema's `feedback_reason` enum spells it.
 
    NO reason (a like, a save) stays null, never a fake "other" - the old
    expression turned every like's null into "other".
 
    A DISLIKE is the exception, and it is the schema that says so:
      check (action <> 'not_for_me' or reason is not null)
    The thumbs-down on a curation card posts no reason - it is one press,
    not a form - so every dislike from the list was a constraint violation
    and never reached the database at all (PM report 2026-12-20). "other" is
    the enum's own word for "no reason given", which is exactly the case. */
export function feedbackReasonForDb(action: string, reason: string | null): string | null {
  const known = ["too_far", "too_loud", "too_costly", "other"];
  if (reason) return known.includes(reason) ? reason : "other";
  return action === "not_for_me" ? "other" : null;
}

/** For this question, this was suggested; here is what the person did. */
export async function persistPickFeedback(
  userId: string,
  pick: { id: string; requestId: string; rank: number; name: string; reason: string },
  action: string,
  reason: string | null,
  request: { id: string; userId: string; kind: string; questionText: string; areaId: string | null; status: string } | null,
  /** WHEN THEY PRESSED IT. PM 2026-12-14: "Ensure that likes and
   *  dislikes to recommendation are saved in database with date time
   *  for the user." created_at defaults to now() in the schema, but the
   *  mirror runs asynchronously after the click - sometimes seconds
   *  later, and after a retry much later - so the default recorded when
   *  ALLY got round to writing it, not when the person acted. */
  at?: string,
): Promise<void> {
  if (!supabaseOn()) return;
  /* An action the enum cannot take is not written at all. Sending it
     verbatim made Postgres reject the whole row, and the mirror's catch
     turned that into a log line nobody reads. */
  const dbAction = feedbackActionForDb(action);
  if (dbAction === null) return;
  /* The pick and its request ride along, so the ledger joins without the
     app having to have written them earlier - and the request row carries
     the REAL kind, question, area and status (the "places"/"" stub would
     overwrite a row the thread mirror already wrote, because
     merge-duplicates updates every column the request names). rank is
     NOT NULL in the schema: without it the picks upsert is a 400 (found
     while auditing every payload against the schema, 2026-12-03). */
  /* request === null happens on a cold lambda, where the in-process request
     list is empty but the requests/picks rows already exist in the database
     (mirrored when the rail was curated). The ledger row's foreign keys
     (user_id -> users, pick_id -> picks) still hold, so only the parent
     upserts are skipped - never the feedback itself. */
  if (request) {
    await sbUpsert("requests", [requestRow(request)], "id");
    await sbUpsert("picks", [{
      id: mirrorUuid(pick.id),
      app_key: pick.id,
      request_id: mirrorUuid(pick.requestId),
      rank: pick.rank,
      name: pick.name,
      reason: pick.reason,
    }], "id");
  }
  await sbInsert("pick_feedback", [{
    pick_id: mirrorUuid(pick.id),
    user_id: mirrorUuid(userId),
    action: dbAction as never,
    reason: feedbackReasonForDb(action, reason),
    ...(at ? { created_at: at } : {}),
  }]);
}

/** A bookmark, in the ledger's own table. The pick and its request ride
 *  along so the foreign keys hold and the row joins to the AREA through
 *  requests.area_id: for this user, for this area, this curation was
 *  suggested, and this pick was bookmarked at `at` (2026-12-15). One row
 *  per (user, pick) - bookmarking another item never touches this one. */
export async function persistSavedPick(
  userId: string,
  pick: { id: string; requestId: string; rank: number; name: string; reason: string;
          distanceM?: number | null; travelTimeS?: number | null; travelMode?: string | null },
  request: { id: string; userId: string; kind: string; questionText: string; areaId: string | null; status: string } | null,
  at: string,
): Promise<void> {
  if (!supabaseOn()) return;
  /* Same cold-lambda rule as persistPickFeedback: when the request is not
     in this process, its row already exists in the database - write the
     bookmark itself, skip the parent upserts. */
  if (request) {
    await sbUpsert("requests", [requestRow(request)], "id");
    await sbUpsert("picks", [{
      id: mirrorUuid(pick.id),
      app_key: pick.id,
      request_id: mirrorUuid(pick.requestId),
      rank: pick.rank,
      name: pick.name,
      reason: pick.reason,
    }], "id");
  }
  /* Upsert, not insert: saved_picks is keyed (user_id, pick_id), so a
     second bookmark of the same pick - a double press, or the optimistic
     toggle landing twice - was a 409 the mirror quietly swallowed. The
     latest press is the one the row carries. */
  await sbUpsert("saved_picks", [{
    user_id: mirrorUuid(userId),
    pick_id: mirrorUuid(pick.id),
    app_key: pick.id,
    created_at: at,
    /* PM 2026-12-27: persist what the card showed, so the bookmark screen
       keeps the real minutes even after the live pick row is rebuilt. */
    distance_m: typeof pick.distanceM === "number" ? Math.round(pick.distanceM) : null,
    travel_time_s: pick.travelTimeS ?? null,
    travel_mode: pick.travelMode ?? null,
  }], "user_id,pick_id");
}

/** A bookmark row as the database holds it: the app's pick id, the pick's
 *  name (joined through picks), and the moment it was bookmarked. */
export interface DbSavedPick {
  pickId: string;
  name: string;
  at: string;
  /** null on rows written before the place_id column existed. */
  placeId?: string | null;
  /** PM 2026-12-27: the distance/travel shown when the item was bookmarked -
     null on rows written before these columns existed. */
  distanceM?: number | null;
  travelTimeS?: number | null;
  travelMode?: string | null;
}

/** PM 2026-12-17: the bookmark SCREEN reads the bookmarked items from the
 *  DATABASE - every bookmark is a saved_picks row with the click's own
 *  date-time, latest first. The mirror being off, or the read failing,
 *  answers an empty list; the caller then falls back to the in-memory
 *  store, so the screen never breaks on a database hiccup. */
export async function fetchSavedPicksFromDb(userId: string): Promise<DbSavedPick[]> {
  if (!supabaseOn()) return [];
  const rows = await sbSelect(
    "saved_picks",
    `select=created_at,app_key,place_id,picks(name,reason)` +
    `&user_id=eq.${mirrorUuid(userId)}&order=created_at.desc`,
  );
  return rows
    .map((r) => {
      const pick = r.picks as { name?: unknown } | null;
      const appKey = typeof r.app_key === "string" ? r.app_key : "";
      return {
        pickId: appKey,
        name: pick && typeof pick.name === "string" ? pick.name : appKey,
        at: typeof r.created_at === "string" ? r.created_at : "",
        placeId: typeof r.place_id === "string" ? r.place_id : null,
      };
    })
    .filter((r) => r.pickId !== "");
}

export interface DbPickFeedback {
  pickId: string; placeId: string | null; name: string;
  action: string; reason: string | null; at: string;
}

/** THE LIKE/DISLIKE LEDGER, READ BACK.
 *
 *  PM report 2026-12-27: "User liked 2-3 items in the curation, went to the
 *  query page, landed back on curation. All the likes and dislikes are no
 *  longer displayed. Why should this happen?"
 *
 *  Because pick_feedback was WRITE-ONLY. Every like, dislike and their
 *  undos have been written faithfully since 2026-12-16 and nothing has ever
 *  read them: there was no fetch for this table at all, and nothing in
 *  hydrateUserContent. So the moment db() was rebuilt - any cold lambda -
 *  likedPickIds and likedSnapshots were [] again and every thumb went
 *  blank. Bookmarks survived the same trip only because saved_picks IS
 *  fetched and seeded into the same ledger.
 *
 *  The rows carry no place of their own, so the pick is joined for its
 *  app_key and place_id - the two things a rebuilt, renumbered list needs
 *  to recognise the same card again.
 *
 *  Oldest first, because this is an append-only ledger and the caller
 *  replays it: the current answer is the LAST row for that pick. */
export async function fetchPickFeedbackStrict(userId: string): Promise<DbPickFeedback[]> {
  if (!supabaseOn()) return [];
  const rows = await sbSelectStrict(
    "pick_feedback",
    `select=action,reason,created_at,picks(app_key,place_id,name)` +
    `&user_id=eq.${mirrorUuid(userId)}&order=created_at.asc`,
  );
  return rows
    .map((r) => {
      const pick = r.picks as { app_key?: unknown; place_id?: unknown; name?: unknown } | null;
      const pickId = pick && typeof pick.app_key === "string" ? pick.app_key : "";
      return {
        pickId,
        placeId: pick && typeof pick.place_id === "string" ? pick.place_id : null,
        name: pick && typeof pick.name === "string" ? pick.name : pickId,
        action: typeof r.action === "string" ? r.action : "",
        reason: typeof r.reason === "string" ? r.reason : null,
        at: typeof r.created_at === "string" ? r.created_at : "",
      };
    })
    /* A row whose pick has gone leaves nothing to match a card by. */
    .filter((r) => r.pickId !== "" && r.action !== "");
}

/** Rhythm day marks (done/missed). PM 2026-12-25: these were in-memory
 *  only; the Rhythm screen's whole point is this record, so it now has a
 *  table and these writes. */
export async function persistRhythmMark(
  userId: string, slotId: string, date: string, outcome: "done" | "missed",
): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("rhythm_marks", [{
    user_id: mirrorUuid(userId), slot_id: slotId, date, outcome, updated_at: new Date().toISOString(),
  }], "user_id,slot_id,date");
}

export async function deleteRhythmMark(userId: string, slotId: string, date: string): Promise<void> {
  if (!supabaseOn()) return;
  await sbDelete("rhythm_marks",
    `user_id=eq.${mirrorUuid(userId)}&slot_id=eq.${encodeURIComponent(slotId)}&date=eq.${date}`);
}

export async function fetchRhythmMarks(userId: string): Promise<Array<{ slotId: string; date: string; outcome: "done" | "missed" }>> {
  if (!supabaseOn()) return [];
  const rows = await sbSelect(
    "rhythm_marks",
    `select=slot_id,date,outcome&user_id=eq.${mirrorUuid(userId)}`,
  );
  return rows.map((r) => ({
    slotId: String(r.slot_id ?? ""),
    date: String(r.date ?? ""),
    outcome: r.outcome === "done" ? "done" : "missed",
  }));
}

/** STRICT write of a staged Find-Company draft, awaited by stageChatDraft -
 *  PM 2026-12-25: the draft used to live only in one lambda's memory, so
 *  the agree GET on another lambda called notFound() and the person saw
 *  a 404 right after clicking Ask. */
export async function persistChatDraftStrict(
  userId: string,
  draft: { id: string; question: string; summary: string; prefs: unknown; createdAt: string },
): Promise<void> {
  await sbUpsertStrict("chat_drafts", [{
    id: draft.id,
    user_id: mirrorUuid(userId),
    question: draft.question,
    summary: draft.summary,
    prefs: draft.prefs,
    created_at: draft.createdAt,
  }], "id");
}

/** STRICT read of one staged draft; null when there is none. */
export async function fetchChatDraftStrict(userId: string, draftId: string): Promise<{
  id: string; question: string; summary: string;
  prefs: { gender: string | null; tags: string[]; areaId: string | null }; createdAt: string;
} | null> {
  const rows = await sbSelectStrict(
    "chat_drafts",
    `select=id,question,summary,prefs,created_at&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}&id=eq.${encodeURIComponent(draftId)}&limit=1`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: String(r.id ?? draftId),
    question: String(r.question ?? ""),
    summary: String(r.summary ?? ""),
    prefs: (r.prefs ?? {}) as { gender: string | null; tags: string[]; areaId: string | null },
    createdAt: String(r.created_at ?? ""),
  };
}

/** STRICT read of this user's staged drafts, newest first. */
export async function fetchChatDraftsForUserStrict(userId: string): Promise<Array<{
  id: string; question: string; summary: string;
  prefs: { gender: string | null; tags: string[]; areaId: string | null }; createdAt: string;
}>> {
  const rows = await sbSelectStrict(
    "chat_drafts",
    `select=id,question,summary,prefs,created_at&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}&order=created_at.desc`,
  );
  return rows.map((r) => ({
    id: String(r.id ?? ""),
    question: String(r.question ?? ""),
    summary: String(r.summary ?? ""),
    prefs: (r.prefs ?? {}) as { gender: string | null; tags: string[]; areaId: string | null },
    createdAt: String(r.created_at ?? ""),
  }));
}

/** STRICT delete of a consumed/dropped draft. */
export async function deleteChatDraftStrict(userId: string, draftId: string): Promise<void> {
  await sbDeleteStrict("chat_drafts", `user_id=eq.${mirrorUuid(userId)}&id=eq.${encodeURIComponent(draftId)}`);
}

/** STRICT read of the saved_picks rows for the bookmark screen. PM
 *  2026-12-24: a bookmarked curation went missing from the bookmark screen
 *  because this read used the swallowing sbSelect - on a cold lambda a
 *  transient failure answered [] and the screen showed "No bookmarks yet".
 *  The bookmark screen retries this; only a definitive empty answer means
 *  "no bookmarks". */
export async function fetchSavedPicksFromDbStrict(userId: string): Promise<DbSavedPick[]> {
  const rows = await sbSelectStrict(
    "saved_picks",
    `select=created_at,app_key,place_id,distance_m,travel_time_s,travel_mode,picks(name,reason)` +
    `&user_id=eq.${mirrorUuid(userId)}&order=created_at.desc`,
  );
  return rows
    .map((r) => {
      const pick = r.picks as { name?: unknown } | null;
      const appKey = typeof r.app_key === "string" ? r.app_key : "";
      return {
        pickId: appKey,
        name: pick && typeof pick.name === "string" ? pick.name : appKey,
        at: typeof r.created_at === "string" ? r.created_at : "",
        placeId: typeof r.place_id === "string" ? r.place_id : null,
        distanceM: r.distance_m == null ? null : Number(r.distance_m),
        travelTimeS: r.travel_time_s == null ? null : Number(r.travel_time_s),
        travelMode: typeof r.travel_mode === "string" ? r.travel_mode : null,
      };
    })
    .filter((r) => r.pickId !== "");
}

/* Pick ids are positional: "pk-<requestId>-<rank>". Duplicated from
 *  store.ts on purpose - store imports persist, so persist cannot import
 *  store back. */
function requestIdOfPick(pickId: string): string {
  const m = pickId.match(/^pk-(.+)-\d+$/);
  return m ? m[1] : pickId;
}

/** PM 2026-12-25: before saved_picks can reference a picks row, that row
 *  must exist (saved_picks.pick_id references picks(id), and picks.request_id
 *  references requests(id)). On a warm lambda the curation mirror already
 *  wrote them; on a COLD lambda the in-process request list is empty and the
 *  page render's mirror may not have landed yet - the saved_picks upsert
 *  then 400'd on the foreign key and the bookmark was silently lost (the
 *  first bookmark after onboarding worked, later ones on a fresh lambda did
 *  not). So the parents are ensured here with ON CONFLICT DO NOTHING: an
 *  existing row is never clobbered with stub values, a missing one is
 *  inserted just enough to satisfy the FK, and the next curation mirror
 *  fills the real name/reason. THROWS on failure so the caller retries. */
export async function ensureBookmarkParentsStrict(
  userId: string,
  email: string,
  displayName: string,
  pickId: string,
  pick: { requestId: string; rank: number; name: string; reason: string } | null,
  request: { id: string; userId: string; kind: string; questionText: string; areaId: string | null; status: string } | null,
): Promise<void> {
  const reqId = pick?.requestId || request?.id || requestIdOfPick(pickId);
  await sbUpsertIgnoreStrict("users", [{
    id: mirrorUuid(userId),
    email,
    display_name: displayName,
    member_kind: "newcomer",
    updated_at: nowIso(),
  }], "id");
  await sbUpsertIgnoreStrict("requests", [{
    id: mirrorUuid(reqId),
    user_id: mirrorUuid(userId),
    kind: request?.kind ?? "places",
    question_text: request?.questionText ?? "",
    area_id: request?.areaId ?? null,
    status: request?.status ?? "routing",
    updated_at: nowIso(),
  }], "id");
  await sbUpsertIgnoreStrict("picks", [{
    id: mirrorUuid(pickId),
    app_key: pickId,
    request_id: mirrorUuid(reqId),
    rank: pick?.rank ?? 0,
    name: pick?.name ?? pickId,
    reason: safeReason(pick?.reason),
  }], "id");
}

/** STRICT upsert of the one saved_picks row a bookmark press owns, awaited
 *  (with retries by the caller) in feedbackAction - the mirror's swallowing
 *  write can be lost to a lambda freeze, and then the next lambda's bookmark
 *  screen never sees the bookmark. */
export async function persistSavedPickRowStrict(
  userId: string, pickId: string, at: string, placeId?: string | null,
  travel?: { distanceM?: number | null; travelTimeS?: number | null; travelMode?: string | null },
): Promise<void> {
  await sbUpsertStrict("saved_picks", [{
    user_id: mirrorUuid(userId),
    pick_id: mirrorUuid(pickId),
    app_key: pickId,
    place_id: placeId ?? null,
    created_at: at,
    /* PM 2026-12-27: carry the card's distance/travel onto the bookmark row. */
    distance_m: travel && typeof travel.distanceM === "number" ? Math.round(travel.distanceM) : null,
    travel_time_s: travel?.travelTimeS ?? null,
    travel_mode: travel?.travelMode ?? null,
  }], "user_id,pick_id");
}

/* ---------- cold-lambda hydration of the query/conversation ledger --------
 * PM 2026-12-25, constitutional: switching tabs must never make a page's
 * data vanish. My Queries (/chats) reads db().requests, and a cold lambda
 * starts with it empty - so the person's own questions are read back here,
 * STRICT (a transient failure throws and is retried by the caller; only a
 * definitive empty answer means "no rows"). app_key columns carry the app's
 * own ids, because the uuid columns are the mirror's one-way hash. Rows
 * written before the app_key/pin columns existed read back with nulls -
 * the merge in store treats them as present-but-thin, never as absent. */

export interface DbRequest {
  id: string; userId: string; kind: string; questionText: string;
  areaId: string | null; areaIds: string[]; status: string; createdAt: string;
  prefs: { gender: string | null; tags: string[]; areaId: string | null } | null;
  audience: string | null; budgetMinor: number | null; radiusKm: number | null;
  summary: string | null; sessionId: string | null;
  areaOnly: boolean | null; includeBrokers: boolean | null; needsLocalJudgement: boolean | null;
}

const parseJsonish = (v: unknown): unknown =>
  typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;

export async function fetchRequestsForUserStrict(userId: string): Promise<DbRequest[]> {
  const rows = await sbSelectStrict(
    "requests",
    `select=app_key,user_id,kind,question_text,area_id,area_ids,status,created_at,` +
    `prefs,audience,budget_minor,radius_km,summary,session_id,area_only,include_brokers,needs_local_judgement` +
    `&user_id=eq.${mirrorUuid(userId)}&order=created_at.desc`,
  );
  return rows.map((r) => {
    const prefsRaw = parseJsonish(r.prefs) as { gender?: string | null; tags?: string[]; areaId?: string | null } | null;
    const areaIdsRaw = parseJsonish(r.area_ids);
    return {
      id: String(r.app_key ?? ""),
      userId,
      kind: String(r.kind ?? "places"),
      questionText: String(r.question_text ?? ""),
      areaId: r.area_id == null ? null : String(r.area_id),
      areaIds: Array.isArray(areaIdsRaw) ? areaIdsRaw.map(String) : [],
      status: String(r.status ?? "routing"),
      createdAt: String(r.created_at ?? ""),
      prefs: prefsRaw ? { gender: prefsRaw.gender ?? null, tags: prefsRaw.tags ?? [], areaId: prefsRaw.areaId ?? null } : null,
      audience: r.audience == null ? null : String(r.audience),
      budgetMinor: r.budget_minor == null ? null : Number(r.budget_minor),
      radiusKm: r.radius_km == null ? null : Number(r.radius_km),
      summary: r.summary == null ? null : String(r.summary),
      sessionId: r.session_id == null ? null : String(r.session_id),
      areaOnly: r.area_only == null ? null : Boolean(r.area_only),
      includeBrokers: r.include_brokers == null ? null : Boolean(r.include_brokers),
      needsLocalJudgement: r.needs_local_judgement == null ? null : Boolean(r.needs_local_judgement),
    };
  }).filter((r) => r.id !== "");
}

export interface DbPick {
  id: string; requestId: string; rank: number; name: string; reason: string; placeId: string | null;
  source: unknown; distanceM: number | null; travelTimeS: number | null; travelMode: string | null;
}

/** The persisted picks of the given requests, for cold-lambda hydration of
 *  Home's curation lists - PM 2026-12-26: the list a person already saw must
 *  be served again on the next lambda, not rebuilt into a different one.
 *  requestId is filled by the caller (the uuid column is the one-way hash;
 *  match through the requests' app_key). */
export async function fetchPicksForRequestsStrict(requestAppKeys: string[]): Promise<DbPick[]> {
  if (requestAppKeys.length === 0) return [];
  const rows = await sbSelectStrict(
    "picks",
    `select=app_key,request_id,rank,name,reason,place_id,source,distance_m,travel_time_s,travel_mode` +
    `&request_id=in.(${requestAppKeys.map((k) => `"${mirrorUuid(k)}"`).join(",")})&order=rank.asc`,
  );
  return rows.map((r) => ({
    id: String(r.app_key ?? ""),
    requestId: "",
    rank: Number(r.rank ?? 0),
    name: String(r.name ?? ""),
    reason: safeReason(typeof r.reason === "string" ? r.reason : null),
    placeId: typeof r.place_id === "string" ? r.place_id : null,
    source: parseJsonish(r.source) ?? null,
    distanceM: r.distance_m == null ? null : Number(r.distance_m),
    travelTimeS: r.travel_time_s == null ? null : Number(r.travel_time_s),
    travelMode: r.travel_mode == null ? null : String(r.travel_mode),
  })).filter((r) => r.id !== "");
}

export interface DbThread {
  id: string; requestId: string | null; kind: string; state: string;
  startedAt: string; lastMessageAt: string | null; endedAt: string | null;
  participantIds: string[];
}

export async function fetchThreadsForRequestsStrict(requestAppKeys: string[]): Promise<DbThread[]> {
  if (requestAppKeys.length === 0) return [];
  const rows = await sbSelectStrict(
    "threads",
    `select=app_key,request_app_key,kind,state,started_at,last_message_at,ended_at,` +
    `thread_participants(user_id,role,users(app_key))` +
    `&request_app_key=in.(${requestAppKeys.map((k) => `"${k}"`).join(",")})`,
  );
  return rows.map((r) => {
    const parts = Array.isArray(r.thread_participants) ? r.thread_participants : [];
    return {
      id: String(r.app_key ?? ""),
      requestId: r.request_app_key == null ? null : String(r.request_app_key),
      kind: String(r.kind ?? "locals"),
      state: String(r.state ?? "open"),
      startedAt: String(r.started_at ?? ""),
      lastMessageAt: r.last_message_at == null ? null : String(r.last_message_at),
      endedAt: r.ended_at == null ? null : String(r.ended_at),
      participantIds: parts
        .map((p) => {
          const u = (p as { users?: { app_key?: unknown } }).users;
          return u && typeof u.app_key === "string" ? u.app_key : String((p as { user_id?: unknown }).user_id ?? "");
        })
        .filter((x) => x !== ""),
    };
  }).filter((r) => r.id !== "");
}

export interface DbMessage {
  id: string; threadId: string; senderId: string;
  body: string; status: string; blockReason: string | null; createdAt: string;
}

export async function fetchMessagesForThreadsStrict(threadAppKeys: string[]): Promise<DbMessage[]> {
  if (threadAppKeys.length === 0) return [];
  const rows = await sbSelectStrict(
    "messages",
    `select=app_key,thread_app_key,sender_id,body,status,block_reason,created_at,users(app_key)` +
    `&thread_app_key=in.(${threadAppKeys.map((k) => `"${k}"`).join(",")})&order=created_at.asc`,
  );
  return rows.map((r) => {
    const u = (r as { users?: { app_key?: unknown } }).users;
    return {
      id: String(r.app_key ?? ""),
      threadId: String(r.thread_app_key ?? ""),
      senderId: u && typeof u.app_key === "string" ? u.app_key : String(r.sender_id ?? ""),
      body: String(r.body ?? ""),
      status: String(r.status ?? "sent"),
      blockReason: r.block_reason == null ? null : String(r.block_reason),
      createdAt: String(r.created_at ?? ""),
    };
  }).filter((r) => r.id !== "");
}

/** STRICT delete of a saved_picks row (unsave), same durability rule. */
export async function deleteSavedPickRowStrict(userId: string, pickId: string): Promise<void> {
  await sbDeleteStrict(
    "saved_picks",
    `user_id=eq.${mirrorUuid(userId)}&pick_id=eq.${mirrorUuid(pickId)}`,
  );
}

/** Removing a bookmark deletes ONLY that (user, pick) row - every other
 *  bookmark of the same person stays (2026-12-15). */
/** The bookmark's own note ("why I saved this"), onto the saved_picks row
 *  that already exists for this (user, pick).
 *
 *  PM 2026-12-20 review: the note never reached the database at ALL. The
 *  store files it as a feedback row with action "note", and "note" is not
 *  a member of pick_feedback_action - so Postgres rejected the insert and
 *  the mirror, which swallows its own failures by design, logged it and
 *  carried on. The note lived in memory only and was lost on restart,
 *  while saved_picks.note - a column made for exactly this - sat empty.
 *
 *  An UPDATE, not an upsert: a note belongs to a bookmark that exists, and
 *  the note form is only ever shown on a bookmarked row. If the row is
 *  gone, this matches nothing, which is the right answer. */
export async function persistSavedPickNote(
  userId: string, pickId: string, note: string | null,
): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpdate(
    "saved_picks",
    `user_id=eq.${mirrorUuid(userId)}&pick_id=eq.${mirrorUuid(pickId)}`,
    { note },
  );
}

export async function persistUnsavedPick(userId: string, pickId: string): Promise<void> {
  if (!supabaseOn()) return;
  await sbDelete(
    "saved_picks",
    `user_id=eq.${mirrorUuid(userId)}&pick_id=eq.${mirrorUuid(pickId)}`,
  );
}

/** PM 2026-12-16 (constitutional audit): the SESSION itself is stored -
 *  "this was the session created on this date, user logged in then". */
export async function persistSession(userId: string, token: string, createdAt: string, accountId?: string): Promise<void> {
  if (!supabaseOn()) return;
  /* account_id is written when the column exists; the read side never depends
     on it (it joins through user_id), so a schema that predates the column
     still round-trips. */
  const row: Record<string, unknown> = {
    user_id: mirrorUuid(userId),
    token,
    created_at: createdAt,
  };
  if (accountId) row.account_id = accountId;
  try {
    await sbInsert("sessions", [row]);
  } catch (e) {
    if (!accountId) throw e;
    delete row.account_id;
    await sbInsert("sessions", [row]);
  }
}

/** Auth rows live in Supabase in production (Netlify lambdas are stateless):
 *  accounts, confirm_tokens and the session -> account link are written through
 *  here on every mutation and read back by fetchAuthState. */
export async function persistAccount(a: {
  id: string; email: string; passwordHash: string | null; via: string;
  confirmedAt: string | null; userId: string; createdAt: string;
}): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("accounts", [{
    id: a.id,
    email: a.email,
    password_hash: a.passwordHash,
    via: a.via,
    confirmed_at: a.confirmedAt,
    user_id: a.userId,
    created_at: a.createdAt,
  }], "id");
}

export async function persistConfirmToken(row: {
  token: string; accountId: string; expiresAt: string; usedAt: string | null;
}): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("confirm_tokens", [{
    token: row.token,
    account_id: row.accountId,
    expires_at: row.expiresAt,
    used_at: row.usedAt,
    created_at: new Date().toISOString(),
  }], "token");
}

export async function deleteSession(token: string): Promise<void> {
  if (!supabaseOn()) return;
  await sbDelete("sessions", `token=eq.${encodeURIComponent(token)}`);
}

/** Read the auth tables back into the process store. A read must never break a
 *  request: when the mirror is off or the call fails, the answer is empty and
 *  the caller keeps the in-memory state. */
export async function fetchAccounts(): Promise<AccountRow[]> {
  const rows = await sbSelect("accounts", "select=id,email,password_hash,via,confirmed_at,user_id,created_at");
  return rows.map((r) => ({
    id: String(r.id),
    email: String(r.email),
    passwordHash: r.password_hash == null ? null : String(r.password_hash),
    via: String(r.via) === "google" ? "google" : "email",
    confirmedAt: r.confirmed_at == null ? null : String(r.confirmed_at),
    userId: String(r.user_id),
    createdAt: String(r.created_at),
  }));
}

export interface AccountRow {
  id: string; email: string; passwordHash: string | null;
  via: "email" | "google"; confirmedAt: string | null; userId: string; createdAt: string;
}

export async function fetchConfirmTokens(): Promise<ConfirmTokenRow[]> {
  const rows = await sbSelect("confirm_tokens", "select=token,account_id,expires_at,used_at");
  return rows.map((r) => ({
    token: String(r.token),
    accountId: String(r.account_id),
    expiresAt: String(r.expires_at),
    usedAt: r.used_at == null ? null : String(r.used_at),
  }));
}

export interface ConfirmTokenRow {
  token: string; accountId: string; expiresAt: string; usedAt: string | null;
}

export async function fetchSessions(): Promise<{ token: string; accountId: string; createdAt: string }[]> {
  /* Resolve account via user_id (the mirrored uuid), not the optional
     account_id column, so this works on any schema version. */
  const [sessions, accounts] = await Promise.all([
    sbSelect("sessions", "select=token,user_id,created_at"),
    sbSelect("accounts", "select=id,user_id"),
  ]);
  const byUserUuid = new Map(accounts.map((a) => [mirrorUuid(String(a.user_id)), String(a.id)]));
  return sessions
    .filter((r) => byUserUuid.has(String(r.user_id)))
    .map((r) => ({
      token: String(r.token),
      accountId: byUserUuid.get(String(r.user_id))!,
      createdAt: String(r.created_at),
    }));
}

/** The live confirmation link for an address, read from Supabase. Used by
 *  /signup/sent in production, where the outbox is per-lambda and no real
 *  email leaves the machine: the link is shown on the page instead. Only the
 *  latest unused, unexpired token for that address is returned. */
export async function fetchConfirmLinkForEmail(email: string): Promise<string | null> {
  const accounts = await sbSelect("accounts", `select=id&email=eq.${encodeURIComponent(email)}`);
  const account = accounts[0];
  if (!account) return null;
  const tokens = await sbSelect(
    "confirm_tokens",
    `select=token,expires_at,used_at&account_id=eq.${encodeURIComponent(String(account.id))}&used_at=is.null&order=created_at.desc&limit=1`,
  );
  const row = tokens[0];
  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() < Date.now()) return null;
  return `/signup/confirm?token=${row.token}`;
}

export async function fetchSessionByToken(token: string): Promise<{ token: string; accountId: string; createdAt: string } | null> {
  const rows = await sbSelect("sessions", `select=token,user_id,created_at&token=eq.${encodeURIComponent(token)}`);
  const row = rows[0];
  if (!row) return null;
  /* accounts.user_id holds the demo id; sessions.user_id holds its mirrored
     uuid - match through mirrorUuid. */
  const accounts = await sbSelect("accounts", "select=id,user_id");
  const account = accounts.find((a) => mirrorUuid(String(a.user_id)) === String(row.user_id));
  if (!account) return null;
  return { token: String(row.token), accountId: String(account.id), createdAt: String(row.created_at) };
}

export async function fetchAccountById(id: string): Promise<AccountRow | null> {
  const rows = await sbSelect("accounts", `select=id,email,password_hash,via,confirmed_at,user_id,created_at&id=eq.${encodeURIComponent(id)}`);
  const r = rows[0];
  if (!r) return null;
  return {
    id: String(r.id),
    email: String(r.email),
    passwordHash: r.password_hash == null ? null : String(r.password_hash),
    via: String(r.via) === "google" ? "google" : "email",
    confirmedAt: r.confirmed_at == null ? null : String(r.confirmed_at),
    userId: String(r.user_id),
    createdAt: String(r.created_at),
  };
}

/* PM 2026-12-24, STRICT variants of the two reads that gate navigation
   (session resolution and confirmed_at). A user who had answered every
   onboarding question was bounced to /login when the review navigation
   landed on a cold lambda: the non-strict sbSelect answers [] on a
   transient failure, which is indistinguishable from "no such row", and
   requireUser then saw account=null / confirmedAt=null and redirected.
   Strict reads THROW on failure so the caller can retry and can tell
   "could not ask" apart from "definitively absent". */
export async function fetchSessionByTokenStrict(token: string): Promise<{ token: string; accountId: string; createdAt: string } | null> {
  const rows = await sbSelectStrict("sessions", `select=token,user_id,created_at&token=eq.${encodeURIComponent(token)}`);
  const row = rows[0];
  if (!row) return null;
  const accounts = await sbSelectStrict("accounts", "select=id,user_id");
  const account = accounts.find((a) => mirrorUuid(String(a.user_id)) === String(row.user_id));
  if (!account) return null;
  return { token: String(row.token), accountId: String(account.id), createdAt: String(row.created_at) };
}

export async function fetchAccountByIdStrict(id: string): Promise<AccountRow | null> {
  const rows = await sbSelectStrict("accounts", `select=id,email,password_hash,via,confirmed_at,user_id,created_at&id=eq.${encodeURIComponent(id)}`);
  const r = rows[0];
  if (!r) return null;
  return {
    id: String(r.id),
    email: String(r.email),
    passwordHash: r.password_hash == null ? null : String(r.password_hash),
    via: String(r.via) === "google" ? "google" : "email",
    confirmedAt: r.confirmed_at == null ? null : String(r.confirmed_at),
    userId: String(r.user_id),
    createdAt: String(r.created_at),
  };
}

/** PM 2026-12-16 (constitutional audit): every "where" gesture is stored -
 *  dropdown area / landmark / shared position - with the moment, so the
 *  trace reads "user logged in, then searched this area". */
export async function persistSearchEvent(
  userId: string, origin: string, areaId: string | null, landmark: string | null, at: string,
  seq?: number | null,
): Promise<void> {
  if (!supabaseOn()) return;
  await sbInsert("search_events", [{
    user_id: mirrorUuid(userId),
    origin,
    area_id: areaId,
    landmark,
    seq: seq ?? null,
    created_at: at,
  }]);
}

export interface DbSearchEvent {
  origin: string; areaId: string | null; landmark: string | null; seq: number | null;
}

/** The person's LATEST "where" gesture, for cold-lambda hydration of the
 *  search scope (PM 2026-12-26): without it searchAreaId() fell back to the
 *  home area on a fresh lambda, homeListId missed the persisted curation
 *  request, and the home rail rebuilt into a DIFFERENT list than the one
 *  the person had just seen. Strict read with retries, degrading to null. */
export async function fetchLatestSearchEventStrict(userId: string): Promise<DbSearchEvent | null> {
  if (!supabaseOn()) return null;
  const rows = await sbSelectStrict(
    "search_events",
    `select=origin,area_id,landmark,seq&user_id=eq.${mirrorUuid(userId)}&order=created_at.desc&limit=1`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    origin: String(r.origin ?? "cleared"),
    areaId: r.area_id == null ? null : String(r.area_id),
    landmark: r.landmark == null ? null : String(r.landmark),
    seq: r.seq == null ? null : Number(r.seq),
  };
}

/** PM 2026-12-16 (constitutional audit): the CURATION that was displayed is
 *  stored - the request row plus its pick rows - so the trace reads "this
 *  was the curation which was displayed" before any like/dislike on it. */
export async function persistCuration(
  req: { id: string; userId: string; kind: string; questionText: string; areaId: string | null; status: string },
  picks: Array<{ id: string; rank: number; name: string; reason: string; placeId?: string | null; source?: unknown; distanceM?: number; travelTimeS?: number | null; travelMode?: string | null }>,
): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("requests", [requestRow(req)], "id");
  if (picks.length > 0) {
    /* on_conflict on (request_id, rank) - the schema's unique constraint -
       not on id: a rebuilt list can re-mirror the same slot under a fresh
       pick id, and an id-only conflict target 409s on the (request_id, rank)
       constraint (seen in the server logs). */
    await sbUpsert("picks", picks.map((p) => ({
      id: mirrorUuid(p.id),
      app_key: p.id,
      place_id: p.placeId ?? null,
      source: p.source ? JSON.stringify(p.source) : null,
      distance_m: typeof p.distanceM === "number" ? Math.round(p.distanceM) : null,
      travel_time_s: p.travelTimeS ?? null,
      travel_mode: p.travelMode ?? null,
      request_id: mirrorUuid(req.id),
      rank: p.rank,
      name: p.name,
      reason: p.reason,
    })), "request_id,rank");
  }
}

/** PM 2026-12-16: a like/dislike on a local's reply, stored as
 *  user -> question(request) -> response(message) -> like/dislike + the
 *  moment it was given. */
export async function persistResponseFeedback(
  userId: string, requestId: string | null, messageId: string, action: string, at: string,
): Promise<void> {
  if (!supabaseOn()) return;
  await sbInsert("response_feedback", [{
    user_id: mirrorUuid(userId),
    request_id: requestId ? mirrorUuid(requestId) : null,
    request_app_key: requestId,
    message_id: mirrorUuid(messageId),
    app_key: messageId,
    action: action as never,
    created_at: at,
  }]);
}

/** The toggle-off / switch-away delete: exactly that (user, message, action)
 *  row, nothing else. */
export async function persistResponseFeedbackRemoval(
  userId: string, messageId: string, action: string,
): Promise<void> {
  if (!supabaseOn()) return;
  await sbDelete(
    "response_feedback",
    `user_id=eq.${mirrorUuid(userId)}&message_id=eq.${mirrorUuid(messageId)}&action=eq.${encodeURIComponent(action)}`,
  );
}

/** A conversation with a local: the thread and who is in it. */
export async function persistThread(
  thread: {
    id: string; requestId: string | null; kind: string; state: string;
    startedAt: string; lastMessageAt?: string | null; endedAt?: string | null;
  },
  participants: Array<{ userId: string; role: string }>,
  request: {
    id: string; userId: string; kind: string; questionText: string;
    areaId: string | null; status: string;
  } | null
): Promise<void> {
  if (!supabaseOn()) return;
  /* The request row is written BEFORE the thread that references it, and
     the thread waits for it: threads.request_id references requests(id),
     and requests rows were only ever written by pick feedback - so a
     conversation opened before any feedback (the normal case, and ALWAYS
     for housing, company and ask-locals requests) failed the foreign key,
     and its messages failed theirs in turn. Chained, the same lesson as
     the onboarding answers fix. */
  if (thread.requestId && request)
    await sbUpsert("requests", [requestRow(request)], "id");
  await sbUpsert("threads", [{
    id: mirrorUuid(thread.id),
    app_key: thread.id,
    request_id: thread.requestId ? mirrorUuid(thread.requestId) : null,
    request_app_key: thread.requestId ?? null,
    kind: thread.kind as never,
    state: thread.state as never,
    started_at: thread.startedAt,
    last_message_at: thread.lastMessageAt ?? null,
    ended_at: thread.endedAt ?? null,
    updated_at: nowIso(),
  }], "id");
  await sbUpsert("thread_participants", participants.map((p) => ({
    thread_id: mirrorUuid(thread.id),
    user_id: mirrorUuid(p.userId),
    role: p.role,
  })), "thread_id,user_id");
}

/** Every message, persisted with its status (persist-before-deliver). */
/** STRICT variants of the rows that gate what the person sees next: a
 *  question asked (requests) and a chat message sent (messages) must land
 *  before the action responds, or a lambda freeze loses them and the next
 *  screen (My Queries / the thread) shows nothing. PM 2026-12-25 sweep. */
export async function persistRequestStrict(req: {
  id: string; userId: string; kind: string; questionText: string;
  areaId: string | null; status: string; createdAt?: string;
  areaIds?: string[];
  prefs?: { gender: string | null; tags: string[]; areaId: string | null } | null;
  audience?: string | null;
  budgetMinor?: number | null;
  radiusKm?: number | null;
  summary?: string | null;
  sessionId?: string | null;
  areaOnly?: boolean;
  includeBrokers?: boolean;
  needsLocalJudgement?: boolean;
}): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsertStrict("requests", [requestRow(req)], "id");
}

export async function persistMessageStrict(
  msg: { id: string; threadId: string; senderId: string; body: string; status: string; createdAt: string }
): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsertStrict("messages", [{
    id: mirrorUuid(msg.id),
    app_key: msg.id,
    thread_id: mirrorUuid(msg.threadId),
    thread_app_key: msg.threadId,
    sender_id: mirrorUuid(msg.senderId),
    body: msg.body,
    status: msg.status,
    created_at: msg.createdAt,
  }], "id");
}

export async function persistMessage(
  msg: { id: string; threadId: string; senderId: string; body: string; status: string; createdAt: string }
): Promise<void> {
  await sbUpsert("messages", [{
    id: mirrorUuid(msg.id),
    app_key: msg.id,
    thread_id: mirrorUuid(msg.threadId),
    thread_app_key: msg.threadId,
    sender_id: mirrorUuid(msg.senderId),
    body: msg.body,
    status: msg.status,
    created_at: msg.createdAt,
  }], "id");
}

/** The asker's "did this help?" answer. */
export async function persistOutcome(
  threadId: string, userId: string, helped: boolean, answeredAt: string
): Promise<void> {
  await sbUpsert("thread_outcomes", [{
    thread_id: mirrorUuid(threadId),
    thread_app_key: threadId,
    user_id: mirrorUuid(userId),
    helped,
    answered_at: answeredAt,
  }], "thread_id,user_id");
}

/** The AI's (or the rules' fallback) judgement of a helper's reply. */
export async function persistReplyAssessment(
  threadId: string, messageId: string, helperId: string,
  meaningful: boolean, rationale: string, model: string | null
): Promise<void> {
  await sbUpsert("helper_reply_assessments", [{
    thread_id: mirrorUuid(threadId),
    thread_app_key: threadId,
    message_id: mirrorUuid(messageId),
    message_app_key: messageId,
    helper_id: mirrorUuid(helperId),
    helper_app_key: helperId,
    meaningful,
    rationale,
    model,
  }], "thread_id,helper_id");
}

/** One lantern_events row, with EVERY id mirrored. Pure, so tests pin it.
    PM report 2026-12-03 ("All the credentials are correct. Why is data
    not getting saved"): the thread id went to the database RAW while
    persistThread writes mirrorUuid(thread.id) - so every lantern award
    row failed the uuid syntax or the foreign key and the ledger stayed
    empty while threads and messages mirrored fine. The same demo id maps
    to the same uuid everywhere, so the row joins its thread. */
export function lanternEventRow(
  userId: string, delta: number, reason: string, threadId: string | null
): Record<string, unknown> {
  return {
    user_id: mirrorUuid(userId),
    delta,
    reason,
    thread_id: threadId ? mirrorUuid(threadId) : null,
    thread_app_key: threadId,
  };
}

/** The Lantern ledger: append-only, one award per reason per thread. */
export async function persistLanternEvent(
  userId: string, delta: number, reason: string, threadId: string | null
): Promise<void> {
  await sbInsert("lantern_events", [lanternEventRow(userId, delta, reason, threadId)]);
}

/** PM 2026-12-17, constitutional: account deletion is captured in the
 *  database with its date-time - an account_deletions row AND
 *  users.deleted_at - and every reference row is removed. */
/** PM 2026-12-27: re-signing up with the same address REVIVES the account -
 *  the account_deletions row goes and users.deleted_at clears, so hydration
 *  on a later lambda no longer marks the revived user deleted. */
export async function clearAccountDeletionStrict(userId: string): Promise<void> {
  if (!supabaseOn()) return;
  await sbDeleteStrict("account_deletions", `user_id=eq.${mirrorUuid(userId)}`);
  await sbUpdate("users", `id=eq.${mirrorUuid(userId)}`, { deleted_at: null });
}

export async function persistAccountDeletion(userId: string, deletedAt: string): Promise<void> {
  if (!supabaseOn()) return;
  /* UPSERT, not insert: account_deletions.user_id is the primary key, so a
     person who deletes, is revived by a re-signup (7b20b5d), then deletes
     again would 409 here and lose the tombstone. */
  await sbUpsert("account_deletions", [{
    user_id: mirrorUuid(userId),
    deleted_at: deletedAt,
  }], "user_id");
  await sbUpdate("users", `id=eq.${mirrorUuid(userId)}`, { deleted_at: deletedAt });
  const uid = mirrorUuid(userId);

  /* PM 2026-12-27, from a LIVE AUDIT of a real deletion: this used to clear
     ten tables and leave fifteen. Measured on the deleted account:
     onboarding_answers 37 rows, requests 21, plan_steps 4, rhythm_slots 3,
     profiles 1, profile_public_summaries 1, onboarding_drafts 1 - the
     person's own answers and questions, still there after "Delete my
     account". The list is every table carrying a user_id, and a test derives
     that set from the schema so a new one cannot be forgotten.

     ORDER IS THE WHOLE PROBLEM HERE, and a first attempt got it wrong:
     children must die before parents or Postgres refuses, and sbDelete
     swallows the refusal. The user's own rows go first (that clears
     pick_feedback and saved_picks, which reference picks), THEN the
     request-scoped rows that carry no user_id of their own, THEN requests. */
  const tables = ["sessions", "search_events", "saved_picks", "response_feedback",
    "chatbot_sessions", "chatbot_messages", "chatbot_feedback",
    "pick_feedback", "profile_history", "lantern_events",
    "chat_drafts", "checkins", "hidden_places", "kyc_uploads", "learnings",
    "onboarding_answers", "onboarding_drafts", "plan_steps",
    "profile_public_summaries", "profiles", "rhythm_marks", "rhythm_slots",
    "thread_outcomes", "thread_participants",
    "requests"];
  for (const t of tables) {
    if (t === "requests") continue;            // last, after its children
    await sbDelete(t, `user_id=eq.${uid}`);
  }

  /* picks and threads hang off requests and carry NO user_id of their own. */
  const reqRows = await sbSelect("requests", `select=id&user_id=eq.${uid}`);
  const reqIds = reqRows.map((r) => String(r.id)).filter(Boolean);
  if (reqIds.length > 0) {
    const inReq = `(${reqIds.map((i) => `"${i}"`).join(",")})`;
    const thrRows = await sbSelect("threads", `select=id&request_id=in.${inReq}`);
    const thrIds = thrRows.map((t) => String(t.id)).filter(Boolean);
    if (thrIds.length > 0) {
      const inThr = `(${thrIds.map((i) => `"${i}"`).join(",")})`;
      for (const t of ["messages", "helper_reply_assessments", "thread_participants",
        "thread_outcomes", "lantern_events"]) {
        await sbDelete(t, `thread_id=in.${inThr}`);
      }
      await sbDelete("threads", `id=in.${inThr}`);
    }
    /* Another person's feedback or bookmark can still point at these picks -
       the loop above only cleared this user's. Clear by pick, then the pick. */
    const pickRows = await sbSelect("picks", `select=id&request_id=in.${inReq}`);
    const pickIds = pickRows.map((r) => String(r.id)).filter(Boolean);
    if (pickIds.length > 0) {
      const inPick = `(${pickIds.map((i) => `"${i}"`).join(",")})`;
      for (const t of ["pick_feedback", "saved_picks"]) {
        await sbDelete(t, `pick_id=in.${inPick}`);
      }
    }
    await sbDelete("picks", `request_id=in.${inReq}`);
    await sbDelete("requests", `user_id=eq.${uid}`);
  }

  /* PM 2026-12-27: PROVEN against the live database - this delete returned
       409 23503: update or delete on table "accounts" violates foreign key
       constraint "confirm_tokens_account_id_fkey" on table "confirm_tokens"
     The old comment assumed a leftover token was "inert". It is not inert to
     POSTGRES: the FK blocks the parent row, sbDelete swallows the failure,
     and the accounts row SURVIVED every deletion - so a deleted account
     could sign back in, the exact thing R-29 forbids. The token goes first. */
  const accountRows = await sbSelect("accounts",
    `select=id&user_id=eq.${encodeURIComponent(userId)}`);
  for (const a of accountRows) {
    await sbDelete("confirm_tokens", `account_id=eq.${encodeURIComponent(String(a.id))}`);
  }
  await sbDelete("accounts", `user_id=eq.${encodeURIComponent(userId)}`);

  /* Say so if anything survived: all of this failed silently for weeks. */
  const leftAccounts = await sbSelect("accounts", `select=id&user_id=eq.${encodeURIComponent(userId)}`);
  if (leftAccounts.length > 0) {
    console.error(`persistAccountDeletion: accounts row SURVIVED for ${userId} - a deleted account can still sign in (R-29)`);
  }
  const leftRequests = await sbSelect("requests", `select=id&user_id=eq.${uid}`);
  if (leftRequests.length > 0) {
    console.error(`persistAccountDeletion: ${leftRequests.length} requests SURVIVED for ${userId}`);
  }
}

/* ---------- onboarding drafts (per-account resume) -------------------------
 * Keyed by the user's mirrored uuid only, so one email's journey can never
 * overlap another's. */
export interface OnboardingDraft {
  answers: Record<string, string>; skipped: Record<string, boolean>; i: number;
  text?: string; textFor?: string; revealed?: number;
}

export async function persistOnboardingDraft(userId: string, draft: OnboardingDraft): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("onboarding_drafts", [{
    user_id: mirrorUuid(userId),
    answers: draft.answers,
    skipped: draft.skipped,
    i: draft.i,
    text: draft.text ?? "",
    text_for: draft.textFor ?? "",
    revealed: draft.revealed ?? 0,
    updated_at: new Date().toISOString(),
  }], "user_id");
}

export async function fetchOnboardingDraft(userId: string): Promise<OnboardingDraft | null> {
  const rows = await sbSelect(
    "onboarding_drafts",
    `select=answers,skipped,i,text,text_for,revealed&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    answers: (r.answers ?? {}) as Record<string, string>,
    skipped: (r.skipped ?? {}) as Record<string, boolean>,
    i: Number(r.i ?? 0),
    text: String(r.text ?? ""),
    textFor: String(r.text_for ?? ""),
    revealed: Number(r.revealed ?? 0),
  };
}

/** Whether the user's profile was confirmed at the review ("Looks right") - the
 *  completion marker, hydrated so a cold lambda does not send a finished person
 *  back to question 1. */
export async function fetchProfileConfirmedAt(userId: string): Promise<string | null> {
  const rows = await sbSelect(
    "profiles",
    `select=confirmed_at&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const r = rows[0];
  return r && r.confirmed_at != null ? String(r.confirmed_at) : null;
}

/** The navigation-gating read: unlike fetchProfileConfirmedAt, a transport
 *  or HTTP failure THROWS (an empty answer still means "no row"). The caller
 *  retries, and only a definitive empty answer means "onboarding not done" -
 *  PM 2026-12-24: a transient failure here once bounced a signed-in user to
 *  /onboarding mid-chatbot. */
export async function fetchProfileConfirmedAtStrict(userId: string): Promise<string | null> {
  const rows = await sbSelectStrict(
    "profiles",
    `select=confirmed_at&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const r = rows[0];
  return r && r.confirmed_at != null ? String(r.confirmed_at) : null;
}

/** STRICT write of the one column that gates navigation: profiles.confirmed_at.
 *  Merges on user_id and touches nothing else. Called awaited (with retries)
 *  from the onboarding-complete route, so the marker cannot be lost to a
 *  lambda freeze or a swallowed mirror error - a cold lambda reading null
 *  used to bounce a FINISHED user back to /onboarding (PM 2026-12-24). */
export async function persistConfirmedAtStrict(userId: string, confirmedAt: string): Promise<void> {
  await sbUpsertStrict(
    "profiles",
    [{ user_id: mirrorUuid(userId), confirmed_at: confirmedAt, updated_at: nowIso() }],
    "user_id",
  );
}

/** Did this user's raw answers ever land? onboarding_answers rows are written
 *  ONLY by the onboarding-complete path, so their presence is proof the
 *  journey finished even when the confirmed_at marker was lost. Used to
 *  repair the gate instead of bouncing a finished user to /onboarding. */
export async function hasOnboardingAnswersStrict(userId: string): Promise<boolean> {
  const rows = await sbSelectStrict(
    "onboarding_answers",
    `select=user_id&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}&limit=1`,
  );
  return rows.length > 0;
}

/** STRICT read of the persisted raw onboarding answers, for cold-lambda
 *  hydration. A cold process starts with db().onboardingAnswers empty, and
 *  Home's housing corner plus the curation rails read home_area /
 *  anchor_address / anchor_nearer / has_place from it - without this read
 *  they come back empty on any lambda that did not run the complete route
 *  (PM 2026-12-25: the chosen areas and the curation list changed or
 *  vanished after a tab switch onto a cold lambda, even though the rows
 *  were written to onboarding_answers at confirm). */
export async function fetchOnboardingAnswersStrict(
  userId: string,
): Promise<Record<string, { value: string | null; skipped: boolean; modality: "typed" | "spoken" }>> {
  const rows = await sbSelectStrict(
    "onboarding_answers",
    `select=question_key,value_text,modality&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const out: Record<string, { value: string | null; skipped: boolean; modality: "typed" | "spoken" }> = {};
  for (const r of rows) {
    const key = String(r.question_key ?? "");
    if (!key) continue;
    const value = r.value_text == null ? null : String(r.value_text);
    out[key] = {
      value,
      skipped: value == null || value.trim() === "",
      modality: r.modality === "spoken" ? "spoken" : "typed",
    };
  }
  return out;
}

/** Strict read of the persisted onboarding draft (the one row that is written
 *  on EVERY answered question, so it survives even a fully lost
 *  complete-queue). */
export async function fetchOnboardingDraftStrict(userId: string): Promise<OnboardingDraft | null> {
  const rows = await sbSelectStrict(
    "onboarding_drafts",
    `select=answers,skipped,i,text,text_for,revealed&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}&limit=1`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    answers: (r.answers ?? {}) as Record<string, string>,
    skipped: (r.skipped ?? {}) as Record<string, boolean>,
    i: Number(r.i ?? 0),
    text: r.text ? String(r.text) : undefined,
    textFor: r.text_for ? String(r.text_for) : undefined,
    revealed: r.revealed == null ? undefined : Number(r.revealed),
  };
}

/** Did the review screen's AI draft ever land? profile_history rows with
 *  source 'ai_draft' are written when the review screen generates the
 *  summaries - i.e. only at the END of the journey. */
export async function hasAiDraftStrict(userId: string): Promise<boolean> {
  const rows = await sbSelectStrict(
    "profile_history",
    `select=version&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}&source=eq.ai_draft&limit=1`,
  );
  return rows.length > 0;
}

/** Any durable proof that this user FINISHED onboarding, for repairing a lost
 *  confirmed_at marker. Three signals, strictest first: the raw answers (only
 *  written by the complete path), the AI draft (only written at the review
 *  screen), and a persisted onboarding draft with no applicable question
 *  left unanswered (written on every question, so it survives a freeze that
 *  killed the whole complete queue). */
export async function hasCompletionEvidenceStrict(userId: string): Promise<boolean> {
  if (await hasOnboardingAnswersStrict(userId)) return true;
  if (await hasAiDraftStrict(userId)) return true;
  try {
    const draft = await fetchOnboardingDraftStrict(userId);
    if (!draft) return false;
    const { unansweredQuestions } = await import("./onboarding");
    return unansweredQuestions(draft.answers).length === 0;
  } catch {
    return false;
  }
}

/* ---------- profile and public summary hydration (per-account) -------------
 * The write side is persistProfile / persistPublicSummary (queued at confirm
 * and at every edit). The read side: a cold lambda starts with an empty
 * profile, so on sign-in the persisted row is pulled back and merged over it -
 * the database is the source of truth for what was confirmed. */
export interface DbProfile {
  summaryPrivate: string;
  profession: string | null; movedFrom: string | null; nativePlace: string | null;
  weekends: string | null; passion: string | null; goals: string | null;
  eatingPreferences: string | null; drinks: string | null; absoluteNos: string[];
  spendRupees: number | null; homeArea: string | null; anchorArea: string | null;
  confirmedAt: string;
  /** When the profile row was last written - the "Updated:" pill. */
  updatedAt: string | null;
}

export async function fetchProfile(userId: string): Promise<DbProfile | null> {
  const rows = await sbSelect(
    "profiles",
    `select=*&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    summaryPrivate: String(r.summary_private ?? ""),
    profession: r.profession == null ? null : String(r.profession),
    movedFrom: r.moved_from == null ? null : String(r.moved_from),
    nativePlace: r.native_place == null ? null : String(r.native_place),
    weekends: r.weekends == null ? null : String(r.weekends),
    passion: r.passion == null ? null : String(r.passion),
    goals: r.goals == null ? null : String(r.goals),
    eatingPreferences: r.eating_preferences == null ? null : String(r.eating_preferences),
    drinks: r.drinks == null ? null : String(r.drinks),
    absoluteNos: Array.isArray(r.absolute_nos) ? r.absolute_nos.map(String) : [],
    spendRupees: r.spend_rupees == null ? null : Number(r.spend_rupees),
    homeArea: r.home_area == null ? null : String(r.home_area),
    anchorArea: r.anchor_area == null ? null : String(r.anchor_area),
    confirmedAt: String(r.confirmed_at ?? ""),
    /* PM 2026-12-28: "the moment user presses save after doing an update
       ... updated date and time must be shown next to the label". The
       column has always been written on every upsert; it was simply never
       read back, so the "Updated:" pill had nothing to show. */
    updatedAt: r.updated_at == null ? null : String(r.updated_at),
  };
}

/** STRICT variant of fetchPublicSummary for cold-lambda hydration: the
 *  swallowing read answers [] on a transient failure, and a cold lambda
 *  then showed an EMPTY "How others see you" summary on Settings even
 *  though the person approved it at onboarding (PM 2026-12-25). Throws on
 *  failure so the caller can retry; only a definitive empty answer means
 *  "no row". */
export async function fetchPublicSummaryStrict(userId: string): Promise<{ summary: string; visible: boolean; agreedAt: string | null; updatedAt: string | null } | null> {
  const rows = await sbSelectStrict(
    "profile_public_summaries",
    `select=summary,visible,agreed_at,updated_at&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    summary: String(r.summary ?? ""),
    visible: Boolean(r.visible),
    agreedAt: r.agreed_at == null ? null : String(r.agreed_at),
    /* PM 2026-12-28: the moment of the last save, for the "Updated:" pill
       beside the Shown/Hidden label. Written since the table existed. */
    updatedAt: r.updated_at == null ? null : String(r.updated_at),
  };
}

export async function fetchPublicSummary(userId: string): Promise<{ summary: string; visible: boolean; agreedAt: string | null; updatedAt: string | null } | null> {
  const rows = await sbSelect(
    "profile_public_summaries",
    `select=summary,visible,agreed_at,updated_at&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    summary: String(r.summary ?? ""),
    visible: Boolean(r.visible),
    agreedAt: r.agreed_at == null ? null : String(r.agreed_at),
    /* PM 2026-12-28: the moment of the last save, for the "Updated:" pill
       beside the Shown/Hidden label. Written since the table existed. */
    updatedAt: r.updated_at == null ? null : String(r.updated_at),
  };
}

/* ---------- KYC uploads (per-account) ---------------------------------------
 * One row per user, upserted: the latest submission decides the state. The
 * document BYTES are never persisted (see store.submitVerification - this
 * build cannot honour the encrypted-storage promise, so it keeps the bytes
 * nowhere). What is persisted is the submission record: state, document type
 * and size, the name printed on the ID, and the AGE BAND - never the exact
 * date of birth, which the app promises never leaves the check. */
export interface KycRecord {
  state: string;
  docType: string | null;
  docSizeBytes: number | null;
  nameOnId: string | null;
  ageBand: string | null;
  submittedAt: string;
}

export async function persistKycUpload(userId: string, k: KycRecord): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("kyc_uploads", [{
    user_id: mirrorUuid(userId),
    state: k.state,
    doc_type: k.docType,
    doc_size_bytes: k.docSizeBytes,
    name_on_id: k.nameOnId,
    age_band: k.ageBand,
    submitted_at: k.submittedAt,
    updated_at: nowIso(),
  }], "user_id");
}

export async function fetchKycUpload(userId: string): Promise<KycRecord | null> {
  const rows = await sbSelect(
    "kyc_uploads",
    `select=state,doc_type,doc_size_bytes,name_on_id,age_band,submitted_at&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`,
  );
  const r = rows[0];
  if (!r) return null;
  return {
    state: String(r.state ?? ""),
    docType: r.doc_type == null ? null : String(r.doc_type),
    docSizeBytes: r.doc_size_bytes == null ? null : Number(r.doc_size_bytes),
    nameOnId: r.name_on_id == null ? null : String(r.name_on_id),
    ageBand: r.age_band == null ? null : String(r.age_band),
    submittedAt: String(r.submitted_at ?? ""),
  };
}

/* ---------- rhythm slots and plan steps (per-account) ---------------------- */
export async function persistRhythmSlot(s: {
  id: string; userId: string; placeId: string | null; title: string;
  weekday: number; startTime: string; endTime: string; active: boolean; createdAt: string;
}): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("rhythm_slots", [{
    id: s.id, user_id: mirrorUuid(s.userId), place_id: s.placeId, title: s.title,
    weekday: s.weekday, start_time: s.startTime, end_time: s.endTime,
    active: s.active, created_at: s.createdAt,
  }], "id");
}

export async function persistPlanStep(s: {
  id: string; userId: string; contentItemId: string; group: string; position: number;
  status: string; reorderNote: string | null; customTitle?: string | null;
  renamedTitle?: string | null; targetDate?: string | null; removedAt?: string | null; createdAt?: string;
  completedAt?: string | null;
}): Promise<void> {
  if (!supabaseOn()) return;
  await sbUpsert("plan_steps", [{
    id: s.id, user_id: mirrorUuid(s.userId), content_item_id: s.contentItemId,
    grp: s.group, position: s.position, status: s.status, reorder_note: s.reorderNote,
    custom_title: s.customTitle ?? null, renamed_title: s.renamedTitle ?? null,
    target_date: s.targetDate, removed_at: s.removedAt ?? null,
    /* PM 2026-12-26: the done moment is persisted too - without it a cold
       lambda lost completedAt and the row's dates changed across tab
       switches (the "by" date appeared to change to the done date). */
    completed_at: s.completedAt ?? null,
    created_at: s.createdAt ?? new Date().toISOString(),
  }], "id");
}

export async function fetchRhythmSlots(userId: string): Promise<{
  id: string; userId: string; placeId: string | null; title: string; weekday: number;
  startTime: string; endTime: string; active: boolean; createdAt: string;
}[]> {
  const rows = await sbSelect("rhythm_slots", `select=*&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`);
  return rows.map((r) => ({
    id: String(r.id), userId, placeId: r.place_id == null ? null : String(r.place_id),
    title: String(r.title), weekday: Number(r.weekday), startTime: String(r.start_time),
    endTime: String(r.end_time), active: Boolean(r.active), createdAt: String(r.created_at),
  }));
}

export async function fetchPlanSteps(userId: string): Promise<{
  id: string; userId: string; contentItemId: string; group: string; position: number;
  status: string; reorderNote: string | null; customTitle: string | null; renamedTitle: string | null;
  targetDate: string | null; removedAt: string | null; createdAt: string; completedAt: string | null;
}[]> {
  const rows = await sbSelect("plan_steps", `select=*&user_id=eq.${encodeURIComponent(mirrorUuid(userId))}`);
  return rows.map((r) => ({
    id: String(r.id), userId, contentItemId: String(r.content_item_id ?? ""),
    group: String(r.grp) as never, position: Number(r.position),
    status: String(r.status), reorderNote: r.reorder_note == null ? null : String(r.reorder_note),
    customTitle: r.custom_title == null ? null : String(r.custom_title),
    renamedTitle: r.renamed_title == null ? null : String(r.renamed_title),
    targetDate: r.target_date == null ? null : String(r.target_date),
    removedAt: r.removed_at == null ? null : String(r.removed_at),
    createdAt: String(r.created_at),
    completedAt: r.completed_at == null ? null : String(r.completed_at),
  }));
}

/* ---- city areas, persisted across lambdas (PM 2026-12-24) ----
   A city's fetched area list used to live only in the lambda's process
   cache, which dies with the process: every cold Netlify lambda started
   empty, and for a live (non-registry) city like Margao the live chain
   could exceed the 10 s function limit, so the dropdown answered empty
   ("No areas found for Margao yet"). The first lambda that DOES get a
   list writes it here; every later lambda - cold or warm - reads it
   first and answers instantly. Reads never break the route: sbSelect
   answers [] when the mirror is off or the table is missing. */

export interface PersistedCityArea { id: string; name: string }

export async function fetchPersistedCityAreas(cityName: string): Promise<PersistedCityArea[]> {
  if (!supabaseOn() || !cityName.trim()) return [];
  const rows = await sbSelect(
    "city_areas",
    `select=id,name&city_name=eq.${encodeURIComponent(cityName)}&order=name.asc`,
  );
  return rows
    .filter((r) => r.name != null)
    .map((r) => ({
      id: r.id != null ? String(r.id) : `area-g-${String(r.name)}`,
      name: String(r.name),
    }));
}

export async function persistCityAreas(
  cityName: string,
  areas: Array<{ name: string; lat: number; lng: number; osmId?: number | null }>,
): Promise<void> {
  if (!supabaseOn() || !cityName.trim() || areas.length === 0) return;
  try {
    await sbUpsert(
      "city_areas",
      areas.map((a) => ({
        city_name: cityName,
        name: a.name,
        lat: a.lat,
        lng: a.lng,
        osm_id: a.osmId ?? null,
        updated_at: new Date().toISOString(),
      })),
      "city_name,name",
    );
  } catch (e) {
    console.error("supabase city_areas upsert failed", e instanceof Error ? e.message : e);
  }
}
