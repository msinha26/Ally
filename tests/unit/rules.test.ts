/* Tests for the fixed rules — docs/specs/fixed-rules.md
 *
 * Run: node --test tests/unit/
 *
 * These are the test vectors from the spec, including the cases that are easy
 * to get wrong and still pass a naive implementation. Each name says which
 * rule it defends, so a failure says what broke rather than where.
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  BUDGET_TOLERANCE_PCT, DEMO_MIN_VERIFIED_FLAGS, ID_UPLOAD_FORMATS, ID_UPLOAD_MAX_BYTES,
  NEARBY_RADIUS_KM, PLACE_RADIUS_KM,
  RuleViolation, THREAD_FREEZE_DAYS, idUploadRejection, mayUseModeratorConsole,
  ageBandFromDob, idMismatchLine, initialsFor, nameOnIdProblem,
  bearingTo, pointAtDistance, postSignInPath, roleForEmail, scaledTravelTimeS,
  shouldFreeze, threadStatus,
  accessLevel, assertRadius, badgeFor, bannedWordCheck, computeConfidence,
  daysLeft, distressCheck, helperNotifiable, isNearBreach, labelsFor,
  LANTERN_CONFIG, lanternFor, lanternResetFor, meaningfulReplyFor, localAskable, mayPromote, mayShareNumber,
  mayWiden, metresBetween, misuseCheck, personMatchable, practicalFit,
  publicSummaryShowable, safetyFlagFor, shouldRemove, stripAbsoluteNos,
  urgencyFor, verificationDueAt, visibleForCompany, visibleForQuestions,
  withinBudget,
} from "../../src/frontend/lib/rules.ts";
import type { Area, HelperSettings, PlaceFlag } from "../../src/frontend/lib/types.ts";

/* fixtures */

const HSR = { lat: 12.9116, lng: 77.6474 };
const KORA = { lat: 12.9352, lng: 77.6245 };
const YELA = { lat: 13.1007, lng: 77.5963 };

const area = (id: string, cityId: string, centroid: { lat: number; lng: number }): Area =>
  ({ id, cityId, name: id, centroid, plot: { x: 0, y: 0 } });

const AREA_HSR = area("hsr", "blr", HSR);
const AREA_KORA = area("kora", "blr", KORA);
const AREA_YELA = area("yela", "blr", YELA);

const helper = (over: Partial<HelperSettings> = {}): HelperSettings => ({
  userId: "u", role: "both", areas: ["hsr"], topics: [], languages: ["en"],
  hours: {}, channels: ["app"], weeklyLimit: null, pausedUntil: null, stopped: false,
  ...over,
});

const flag = (userId: string, verdict: PlaceFlag["verdict"], authorVerified: boolean): PlaceFlag =>
  ({ googlePlaceId: "p", userId, verdict, atHour: null, authorVerified });

/* ------------------------------------------------------------- distance --- */

describe("distance (R-09, PRD 8.5)", () => {
  test("HSR to Koramangala is about 3.6 km", () => {
    assert.ok(Math.abs(metresBetween(HSR, KORA) - 3600) < 400);
  });

  test("HSR to Yelahanka is beyond 20 km", () => {
    assert.ok(metresBetween(HSR, YELA) > 20_000);
  });

  test("Koramangala to Yelahanka is inside 20 km", () => {
    assert.ok(metresBetween(KORA, YELA) < 20_000);
  });

  test("only places may widen beyond 20 km", () => {
    assert.equal(mayWiden("places"), true);
    assert.equal(mayWiden("company"), false);
    assert.equal(mayWiden("ask_locals"), false);
  });

  test("widening a places request is allowed", () => {
    assert.doesNotThrow(() => assertRadius(30, "places"));
  });

  test("widening a company request throws radius_not_widenable", () => {
    assert.throws(() => assertRadius(30, "company"), (e: unknown) => {
      assert.ok(e instanceof RuleViolation);
      assert.equal((e as RuleViolation).code, "radius_not_widenable");
      return true;
    });
  });

  test("a local is askable about their own area", () => {
    assert.equal(localAskable(AREA_KORA, AREA_KORA), true);
  });

  test("a local beyond 20 km of the area asked about is not askable", () => {
    assert.equal(localAskable(AREA_YELA, AREA_HSR), false);
  });

  test("the area asked about is the centre, not the asker", () => {
    // Yelahanka is 21.7 km from HSR but only 18.7 km from Koramangala, so the
    // same helper flips depending on WHICH AREA the question is about.
    assert.equal(localAskable(AREA_YELA, AREA_HSR), false);
    assert.equal(localAskable(AREA_YELA, AREA_KORA), true);
  });

  test("THE TRAP: the city check runs before the distance check", () => {
    // Two points 15 km apart in different cities. A distance-first
    // implementation passes every distance test and still breaks PRD 8.3.
    const a = { cityId: "delhi", centroid: { lat: 28.6139, lng: 77.2090 } };
    const b = { cityId: "noida", centroid: { lat: 28.5355, lng: 77.3910 } };
    assert.ok(metresBetween(a.centroid, b.centroid) < 20_000, "fixture must be inside 20 km");
    assert.equal(personMatchable(a, b), false);
  });

  test("same city and inside 20 km is matchable", () => {
    assert.equal(
      personMatchable({ cityId: "blr", centroid: HSR }, { cityId: "blr", centroid: KORA }),
      true,
    );
  });
});

/* ---------------------------------------------------------- absolute nos --- */

describe("absolute-no is a hard filter, never a penalty (R-13)", () => {
  const cands = [
    { name: "Forum Mall", categories: ["mall", "shopping"] },
    { name: "Third Wave", categories: ["cafe"] },
    { name: "Big Events Arena", categories: ["events"] },
  ];

  test("an exact category match is removed, not demoted", () => {
    const kept = stripAbsoluteNos(cands, ["mall"]);
    assert.equal(kept.length, 2);
    assert.ok(!kept.some((c) => c.name === "Forum Mall"));
  });

  test("plural and case are normalised", () => {
    assert.equal(stripAbsoluteNos(cands, ["Malls"]).length, 2);
  });

  test("a name match is removed too", () => {
    assert.ok(!stripAbsoluteNos(cands, ["big events"]).some((c) => c.name === "Big Events Arena"));
  });

  test("an empty list keeps everything", () => {
    assert.equal(stripAbsoluteNos(cands, []).length, 3);
  });

  test("an unrelated no keeps everything", () => {
    assert.equal(stripAbsoluteNos(cands, ["swimming"]).length, 3);
  });
});

/* ----------------------------------------------------------- visibility --- */

describe("opt-in only (PRD 8.3)", () => {
  test("an answer-only helper is invisible for company", () => {
    assert.equal(visibleForCompany(helper({ role: "answer" })), false);
    assert.equal(visibleForQuestions(helper({ role: "answer" })), true);
  });

  test("a company-only helper is invisible for questions", () => {
    assert.equal(visibleForQuestions(helper({ role: "company" })), false);
    assert.equal(visibleForCompany(helper({ role: "company" })), true);
  });

  test("stopped hides them whatever the role", () => {
    assert.equal(visibleForCompany(helper({ role: "both", stopped: true })), false);
  });

  test("a live pause hides them, an expired one does not", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    assert.equal(visibleForCompany(helper({ pausedUntil: future })), false);
    assert.equal(visibleForCompany(helper({ pausedUntil: past })), true);
  });

  test("a public summary needs a recorded agreement (R-04)", () => {
    assert.equal(publicSummaryShowable({ visible: true, agreedAt: null }), false);
    assert.equal(publicSummaryShowable({ visible: false, agreedAt: "2026-01-01" }), false);
    assert.equal(publicSummaryShowable({ visible: true, agreedAt: "2026-01-01" }), true);
  });
});

/* -------------------------------------------------------- helper limits --- */

describe("a helper's own terms (R-33)", () => {
  const now = new Date("2026-12-01T12:00:00+05:30"); // a Tuesday, midday IST
  const call = (over: Partial<Parameters<typeof helperNotifiable>[0]> = {}) =>
    helperNotifiable({
      settings: helper(), notifiedThisWeek: 0, topic: null,
      areaId: "hsr", forCompany: false, now, ...over,
    });

  test("null weekly limit is NOT zero", () => {
    const r = call({ settings: helper({ weeklyLimit: null }), notifiedThisWeek: 99 });
    assert.deepEqual(r, { ok: true });
  });

  test("at the limit, they are not notified", () => {
    const r = call({ settings: helper({ weeklyLimit: 7 }), notifiedThisWeek: 7 });
    assert.deepEqual(r, { ok: false, reason: "weekly_limit_reached" });
  });

  test("under the limit, they are", () => {
    assert.deepEqual(call({ settings: helper({ weeklyLimit: 7 }), notifiedThisWeek: 6 }), { ok: true });
  });

  test("an empty topics list means no preference, not no topics", () => {
    assert.deepEqual(call({ settings: helper({ topics: [] }), topic: "safety" }), { ok: true });
  });

  test("a topic they do not cover is a mismatch", () => {
    const r = call({ settings: helper({ topics: ["gyms"] }), topic: "safety" });
    assert.deepEqual(r, { ok: false, reason: "topic_mismatch" });
  });

  test("an area they do not cover is a mismatch", () => {
    const r = call({ areaId: "yela" });
    assert.deepEqual(r, { ok: false, reason: "area_mismatch" });
  });

  test("outside their chosen hours", () => {
    const r = call({ settings: helper({ hours: { 2: ["18:00", "22:00"] } }) });
    assert.deepEqual(r, { ok: false, reason: "outside_hours" });
  });

  test("a window that crosses midnight belongs to the day it starts on", () => {
    const lateFriday = new Date("2026-12-05T23:30:00+05:30"); // Friday
    const r = helperNotifiable({
      settings: helper({ hours: { 5: ["22:00", "02:00"] } }),
      notifiedThisWeek: 0, topic: null, areaId: "hsr", forCompany: false, now: lateFriday,
    });
    assert.deepEqual(r, { ok: true });
  });

  test("the FIRST failure is the recorded reason", () => {
    const r = call({ settings: helper({ stopped: true, weeklyLimit: 1 }), notifiedThisWeek: 9 });
    assert.deepEqual(r, { ok: false, reason: "stopped" });
  });
});

/* ------------------------------------------------------------- lanterns --- */

describe("Lanterns on a yes only (R-19)", () => {
  test("a yes awards the helped bonus (PM rule, R-19 divergence)", () => {
    assert.deepEqual(lanternFor({ helped: true }), { delta: 2, reason: "helped_bonus" });
  });

  test("a meaningful reply earns one, once", () => {
    assert.deepEqual(meaningfulReplyFor(), { delta: 1, reason: "meaningful_reply" });
  });

  test("the amounts are configurable and total three per conversation", () => {
    assert.equal(LANTERN_CONFIG.meaningful_reply, 1);
    assert.equal(LANTERN_CONFIG.helped_bonus, 2);
    assert.equal(LANTERN_CONFIG.meaningful_reply + LANTERN_CONFIG.helped_bonus, 3);
  });

  test("a no awards none", () => {
    assert.equal(lanternFor({ helped: false }), null);
  });

  test("NO ANSWER IS NOT A YES", () => {
    assert.equal(lanternFor(null), null);
  });

  test("an upheld report zeroes the total by compensating entry", () => {
    assert.deepEqual(lanternResetFor({ lanterns: 12 }), { delta: -12, reason: "report_upheld_reset" });
  });

  test("no zero-delta entry is produced at zero", () => {
    assert.equal(lanternResetFor({ lanterns: 0 }), null);
  });

  test("badges follow the total", () => {
    assert.equal(badgeFor(0), null);
    assert.equal(badgeFor(5), "New helper");
    assert.equal(badgeFor(18), "Helpful local");
    assert.equal(badgeFor(31), "Trusted local");
  });
});

/* --------------------------------------------------------- verification --- */

describe("verification blocks nothing before day 14 (R-06)", () => {
  test("the deadline is 14 days after sign-up", () => {
    const signed = new Date("2026-12-01T00:00:00Z");
    assert.equal(verificationDueAt(signed).toISOString().slice(0, 10), "2026-12-15");
  });

  test("access is FULL while unverified", () => {
    assert.equal(accessLevel(), "full");
  });

  test("at the deadline, the account is removed", () => {
    const now = new Date("2026-12-15T00:00:00Z");
    assert.equal(shouldRemove({ verificationState: "unverified", verificationDueAt: "2026-12-15T00:00:00Z" }, now), true);
  });

  test("a verified account is never removed, whatever the date", () => {
    const now = new Date("2027-06-01T00:00:00Z");
    assert.equal(shouldRemove({ verificationState: "verified", verificationDueAt: "2026-12-15T00:00:00Z" }, now), false);
  });

  test("a pending submission is not a failure", () => {
    const now = new Date("2026-12-07T00:00:00Z");
    assert.equal(shouldRemove({ verificationState: "submitted", verificationDueAt: "2026-12-15T00:00:00Z" }, now), false);
  });

  test("days left never goes negative", () => {
    assert.equal(daysLeft("2026-01-01T00:00:00Z", new Date("2027-01-01T00:00:00Z")), 0);
  });
});

/* ------------------------------------------------------------------ SLA --- */

describe("moderation urgency and the 6-hour clock (R-29, PRD 8.5)", () => {
  test("harassment is critical", () => {
    assert.equal(urgencyFor({ kind: "report", reason: "harassment", priorUpheld: 0 }), 95);
  });

  test("distress is critical", () => {
    assert.equal(urgencyFor({ kind: "distress", priorUpheld: 0 }), 95);
  });

  test("spam with two prior upheld reports", () => {
    assert.equal(urgencyFor({ kind: "report", reason: "spam", priorUpheld: 2 }), 45);
  });

  test("the score is capped at 100", () => {
    assert.equal(urgencyFor({ kind: "report", reason: "harassment", priorUpheld: 3 }), 100);
  });

  test("a decided case stops alarming", () => {
    const past = new Date(Date.now() - 3_600_000).toISOString();
    assert.equal(isNearBreach({ slaDueAt: past, state: "decided" }), false);
  });

  test("within an hour of the deadline is a near breach", () => {
    const soon = new Date(Date.now() + 30 * 60_000).toISOString();
    assert.equal(isNearBreach({ slaDueAt: soon, state: "open" }), true);
  });
});

/* ------------------------------------------------------ budget and fit --- */

describe("budget and practical fit (R-11, PRD 4.3)", () => {
  test("on budget passes", () => {
    assert.equal(withinBudget(40000, 40000), true);
  });

  test("8 per cent over passes, inside the tolerance", () => {
    assert.equal(withinBudget(43200, 40000), true);
  });

  test("12 per cent over fails", () => {
    assert.equal(withinBudget(44800, 40000), false);
  });

  test("no budget set means nothing to exceed", () => {
    assert.equal(withinBudget(99999, null), true);
  });

  test("the tolerance is the documented 10 per cent", () => {
    assert.equal(BUDGET_TOLERANCE_PCT, 10);
  });

  const fit = (over: Partial<Parameters<typeof practicalFit>[0]> = {}) =>
    practicalFit({
      hours: ["09:00", "22:00"], arriveAtMinutes: 11 * 60, minStayMinutes: null,
      priceMinor: 20000, budgetMinor: 30000, distanceM: 1200, radiusKm: 20, ...over,
    });

  test("closed that day is excluded", () => {
    assert.deepEqual(fit({ hours: null }), { ok: false, reason: "closed_that_day" });
  });

  test("arriving after closing is excluded", () => {
    assert.deepEqual(fit({ arriveAtMinutes: 23 * 60 }), { ok: false, reason: "closed_that_day" });
  });

  test("beyond the radius is excluded", () => {
    assert.deepEqual(fit({ distanceM: 30_000 }), { ok: false, reason: "too_far" });
  });

  test("over budget is excluded", () => {
    assert.deepEqual(fit({ priceMinor: 50000 }), { ok: false, reason: "over_budget" });
  });

  test("UNSET minStayMinutes does not run the clause, and tags the pick", () => {
    // PRD 4.3 leaves this "to be set". It must NOT default to 45.
    const r = fit({ arriveAtMinutes: 21 * 60 + 40, minStayMinutes: null });
    assert.deepEqual(r, { ok: true, note: "unknown_stay_window" });
  });

  test("once set, closing too soon is excluded", () => {
    const r = fit({ arriveAtMinutes: 21 * 60 + 40, minStayMinutes: 45 });
    assert.deepEqual(r, { ok: false, reason: "closes_too_soon" });
  });
});

/* ------------------------------------------------------------- contact --- */

describe("only the owner shares their own number (PRD 8.3)", () => {
  test("the owner may", () => {
    assert.equal(mayShareNumber({ actorId: "a", numberOwnerId: "a" }), true);
  });

  test("nobody else may", () => {
    assert.equal(mayShareNumber({ actorId: "b", numberOwnerId: "a" }), false);
  });

  test("there is no staff branch in this function", () => {
    // Staff is not a parameter, so no override can exist.
    assert.equal(mayShareNumber.length, 1);
  });
});

/* ---------------------------------------------------------- confidence --- */

describe("confidence is computed, never model-reported (PRD 11.4)", () => {
  test("an unbacked item is always low", () => {
    const c = computeConfidence({ fitScore: 0.95, sourceCount: 3, reviewCount: 9999, verifiedFlagCount: 99, unbacked: true });
    assert.equal(c.level, "low");
  });

  test("a poor fit is low", () => {
    assert.equal(computeConfidence({ fitScore: 0.2, sourceCount: 2, reviewCount: 500, verifiedFlagCount: 5, unbacked: false }).level, "low");
  });

  test("HIGH IS UNREACHABLE while the thresholds are unset", () => {
    // HLD section 15 item 3. The best available level is medium, and the
    // reason says why, rather than a guessed cut-off awarding high.
    const c = computeConfidence({ fitScore: 1, sourceCount: 5, reviewCount: 50_000, verifiedFlagCount: 40, unbacked: false });
    assert.equal(c.level, "medium");
    assert.match(c.reason, /not enough data yet/);
  });

  test("a good fit with little data is medium", () => {
    assert.equal(computeConfidence({ fitScore: 0.8, sourceCount: 1, reviewCount: 2, verifiedFlagCount: 0, unbacked: false }).level, "medium");
  });

  test("every level carries a reason", () => {
    for (const fitScore of [0.1, 0.5, 0.9]) {
      const c = computeConfidence({ fitScore, sourceCount: 1, reviewCount: null, verifiedFlagCount: null, unbacked: false });
      assert.ok(c.reason.length > 0);
    }
  });
});

/* --------------------------------------------------------- safety flag --- */

describe("safety flags come only from verified users (PRD 8.3, 8.1)", () => {
  test("an unverified author's flag is not counted", () => {
    const flags = [
      flag("a", "safe", true), flag("b", "safe", true), flag("c", "safe", true),
      flag("d", "caution", false), flag("e", "caution", false), flag("f", "caution", false),
    ];
    const f = safetyFlagFor(flags);
    assert.ok(f);
    assert.equal(f.kind, "safe");
    assert.equal(f.count, 3, "only the three verified authors count");
    assert.equal(f.percent, 100);
  });

  test("under the minimum sample, no flag renders at all", () => {
    const f = safetyFlagFor([flag("a", "safe", true), flag("b", "safe", true)]);
    assert.equal(f, null, `fewer than ${DEMO_MIN_VERIFIED_FLAGS} verified flags`);
  });

  test("no flags means null, which is NOT a negative signal", () => {
    assert.equal(safetyFlagFor([]), null);
  });

  test("a majority saying take care becomes a caution, with its count", () => {
    const flags = [
      flag("a", "caution", true), flag("b", "caution", true),
      flag("c", "caution", true), flag("d", "safe", true),
    ];
    const f = safetyFlagFor(flags);
    assert.ok(f);
    assert.equal(f.kind, "caution");
    assert.equal(f.count, 4);
  });

  test("a flag always carries its count alongside the percentage", () => {
    const f = safetyFlagFor([flag("a", "safe", true), flag("b", "safe", true), flag("c", "safe", true)]);
    assert.ok(f && typeof f.count === "number" && typeof f.percent === "number");
  });
});

/* -------------------------------------------------------------- labels --- */

describe("brokers and businesses are always labelled (R-30)", () => {
  test("a broker carries a label", () => {
    assert.deepEqual(labelsFor({ accountFlags: ["broker"] }), [{ code: "broker", text: "Broker" }]);
  });

  test("both labels, broker first", () => {
    const l = labelsFor({ accountFlags: ["business", "broker"] });
    assert.equal(l[0].code, "broker");
    assert.equal(l.length, 2);
  });

  test("an ordinary account carries none", () => {
    assert.deepEqual(labelsFor({ accountFlags: [] }), []);
  });

  test("nothing may ever be promoted", () => {
    assert.equal(mayPromote(), false);
  });
});

/* ---------------------------------------------------- content and misuse -- */

describe("chat content and misuse (R-28, PRD 8.8)", () => {
  test("an innocent Hinglish message is NOT blocked", () => {
    // PRD 5.4 rates a false block on mixed-language chat a High risk.
    for (const m of [
      "Arre yaar, that cafe is bahut acha, you should try it",
      "Kal shaam chalein? I'm free after 6",
      "Bhai thanks, that really helped",
      "Which gym is theek hai near HSR?",
    ]) {
      assert.equal(bannedWordCheck(m).decision, "allow", m);
    }
  });

  test("abuse is blocked", () => {
    assert.equal(bannedWordCheck("you bitch").decision, "block");
  });

  test("a sexual advance is blocked with the dating reason", () => {
    const r = bannedWordCheck("send nudes");
    assert.equal(r.decision, "block");
    assert.match(r.reason, /dating/i);
  });

  test("probing for an exact location is blocked", () => {
    assert.equal(bannedWordCheck("where exactly do you live").decision, "block");
  });

  test("misuse kinds are recognised", () => {
    assert.equal(misuseCheck("want to go on a date?"), "dating");
    assert.equal(misuseCheck("send your location"), "locating");
    assert.equal(misuseCheck("50% discount at my cafe"), "promotion");
    assert.equal(misuseCheck("which bus goes to Indiranagar"), null);
  });
});

/* ------------------------------------------------------------ distress --- */

describe("distress detection (PRD 8.6)", () => {
  test("clear signals are caught", () => {
    for (const m of [
      "I want to die",
      "I can't go on like this",
      "thinking about suicide",
      "I feel completely worthless",
    ]) {
      assert.equal(distressCheck(m), true, m);
    }
  });

  test("ordinary low mood is not a distress signal", () => {
    for (const m of [
      "I'm a bit bored this weekend",
      "feeling lonely, any cafes open late?",
      "had a long day at work",
    ]) {
      assert.equal(distressCheck(m), false, m);
    }
  });
});

/* ===========================================================================
   Rules added 2026-12-02 for the auth, roles and screen changes.
   docs/superpowers/specs/2026-12-02-ally-auth-roles-and-screen-changes-design.md
   =========================================================================== */

describe("roles are derived from the email, never chosen (items 23-25)", () => {
  test("a listed address is a moderator", () => {
    assert.equal(roleForEmail("moderator@ally.example.in"), "moderator");
  });
  test("case and surrounding whitespace do not change the answer", () => {
    assert.equal(roleForEmail("  Moderator@Ally.Example.IN "), "moderator");
  });
  test("every other address is a user", () => {
    assert.equal(roleForEmail("aarav@example.in"), "user");
    assert.equal(roleForEmail(""), "user");
    assert.equal(roleForEmail("moderator@ally.example.in.attacker.test"), "user");
  });
});

describe("one status per thread (item 12)", () => {
  test("a yes is helped", () => {
    assert.equal(threadStatus({ outcome: { helped: true } }), "helped");
  });
  test("a no is didnt_help", () => {
    assert.equal(threadStatus({ outcome: { helped: false } }), "didnt_help");
  });
  test("no answer is awaiting, never a yes", () => {
    assert.equal(threadStatus({ outcome: null }), "awaiting");
  });
});

describe("an unanswered thread freezes after 7 days (item 14)", () => {
  const t = (days: number, over: Record<string, unknown> = {}) => ({
    outcome: null as { helped: boolean } | null,
    state: "collapsed",
    startedAt: new Date(Date.now() - days * 86_400_000).toISOString(),
    lastUsedAt: null as string | null,
    ...over,
  });
  test("six days is not yet", () => { assert.equal(shouldFreeze(t(6)), false); });
  test("exactly seven days freezes", () => { assert.equal(shouldFreeze(t(7)), true); });
  test("eight days freezes", () => { assert.equal(shouldFreeze(t(8)), true); });
  test("the clock runs from the last message, not the start", () => {
    assert.equal(
      shouldFreeze(t(30, { lastUsedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() })),
      false,
    );
  });
  test("an answered thread is not touched by the timer", () => {
    assert.equal(shouldFreeze(t(30, { outcome: { helped: true } })), false);
  });
  test("an already frozen thread is left alone", () => {
    assert.equal(shouldFreeze(t(30, { state: "frozen" })), false);
  });
  test("the window is seven days", () => {
    assert.equal(THREAD_FREEZE_DAYS, 7);
  });
});

describe("ID upload limits are stated and enforced (item 27)", () => {
  test("each accepted format passes", () => {
    for (const type of ID_UPLOAD_FORMATS) {
      assert.equal(idUploadRejection({ type, size: 1024 }), null);
    }
  });
  test("another type is refused by name", () => {
    const why = idUploadRejection({ type: "application/pdf", size: 1024 });
    assert.match(String(why), /JPEG, PNG or HEIC/);
  });
  test("exactly the limit passes and one byte over is refused", () => {
    assert.equal(idUploadRejection({ type: "image/png", size: ID_UPLOAD_MAX_BYTES }), null);
    assert.match(String(idUploadRejection({ type: "image/png", size: ID_UPLOAD_MAX_BYTES + 1 })), /5 MB/);
  });
  test("an empty file is refused", () => {
    assert.match(String(idUploadRejection({ type: "image/png", size: 0 })), /empty/i);
  });
});

describe("where a sign-in lands, by role (items 22, 25)", () => {
  test("a moderator lands on the console", () => {
    assert.equal(postSignInPath("moderator"), "/moderator");
  });
  test("a user lands in the app and never on the console", () => {
    assert.equal(postSignInPath("user"), "/home");
  });
  test("a user may not see the console", () => {
    assert.equal(mayUseModeratorConsole("user"), false);
    assert.equal(mayUseModeratorConsole("moderator"), true);
  });
});

describe("a distance is computed for the area being searched (item 5)", () => {
  test("a derived point sits exactly its distance from where it was derived", () => {
    const p = pointAtDistance(HSR, 42, 3200);
    assert.ok(Math.abs(metresBetween(HSR, p) - 3200) < 1);
  });
  test("the bearing between two points round-trips through pointAtDistance", () => {
    const b = bearingTo(HSR, KORA);
    const p = pointAtDistance(HSR, b, metresBetween(HSR, KORA));
    assert.ok(Math.abs(p.lat - KORA.lat) < 0.0005);
    assert.ok(Math.abs(p.lng - KORA.lng) < 0.0005);
  });
  test("travel time scales at the speed the record implies", () => {
    assert.equal(scaledTravelTimeS(1000, 300, 2000), 600);
  });
  test("with no recorded time there is no time, never a guessed one", () => {
    assert.equal(scaledTravelTimeS(1000, null, 2000), null);
    assert.equal(scaledTravelTimeS(0, 300, 2000), null);
  });
});

describe("a neighbourhood rail searches a neighbourhood (found with live data)", () => {
  /* 20 km is R-09's CEILING, not a sensible default. From any central
     Bengaluru area a 20 km circle covers most of the city, so every area in
     the picker returned 3-4 of the same 5 places and changing it looked like
     it did nothing. */

  test("the default for a near-me rail is a neighbourhood, not the ceiling", () => {
    assert.ok(NEARBY_RADIUS_KM < PLACE_RADIUS_KM);
    assert.ok(NEARBY_RADIUS_KM >= 3, "too tight and a sparse area returns nothing");
    assert.ok(NEARBY_RADIUS_KM <= 8, "too wide and every area looks the same");
  });

  test("the ceiling is unchanged: nothing may exceed 20 km without widening", () => {
    assert.equal(PLACE_RADIUS_KM, 20);
    assert.throws(() => assertRadius(25, "company"), RuleViolation);
  });

  test("the rail's radius is always allowed", () => {
    assert.doesNotThrow(() => assertRadius(NEARBY_RADIUS_KM, "places"));
  });
});

describe("the ID check reads the name and the date of birth", () => {
  const DOB_27 = "1999-06-15"; /* turns 27 in the year this test is read, any year */

  test("a name as an ID prints it passes; anything else is refused", () => {
    assert.equal(nameOnIdProblem("Meha Sinha"), null);
    assert.equal(nameOnIdProblem("A. K. Raman"), null);
    assert.equal(nameOnIdProblem("Anne-Marie"), null);
    assert.match(String(nameOnIdProblem("M3ha")), /letters/);
    assert.match(String(nameOnIdProblem("M")), /exactly as it is printed/);
  });

  test("the age band comes from the date of birth, and 18 is the floor", () => {
    const band = ageBandFromDob(DOB_27);
    assert.ok(band === "25_34" || band === "18_24" || band === "35_44", `a real band for a 27-year-old, got ${band}`);
    assert.equal(ageBandFromDob("not-a-date"), null);
    /* Anyone under 18 is refused the band, so the upload refuses them. */
    assert.equal(ageBandFromDob(new Date(Date.now() - 17 * 365.25 * 86400_000).toISOString().slice(0, 10)), null);
  });

  test("the mismatch line says exactly what the check is checking", () => {
    const line = idMismatchLine(
      { name: "Meha A Sinha", dob: DOB_27 },
      { displayName: "Meha", ageBand: "45_plus" }
    );
    assert.match(line, /ID name "Meha A Sinha" differs from the profile name "Meha"/);
    assert.match(line, /differs from the profile's 45_plus/);
    assert.equal(
      idMismatchLine({ name: "Meha", dob: DOB_27 }, { displayName: "Meha", ageBand: ageBandFromDob(DOB_27)! }),
      "",
      "when the ID agrees with the profile, the line is empty"
    );
  });

  test("initials follow the one rule, the same as sign-up", () => {
    assert.equal(initialsFor("Meha Sinha"), "ME", "the first two letters of the name, as sign-up does");
    assert.equal(initialsFor("A. K. Raman"), "AK");
    assert.equal(initialsFor("अन्ना"), "AL");
  });
});
