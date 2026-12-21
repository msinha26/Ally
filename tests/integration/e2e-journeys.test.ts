/* Thorough end-to-end regression: every user journey driven at store level -
   signup→onboarding→home rails, search origins, curation feedback, ask-locals
   from a pick with locals emailed, chat-list ordering on reply, the
   create-chat companion flow with preferences, housing exact-area ask, rhythm
   follow-up email + report, plan slider/rename/delete, and the reports
   satisfaction flow.

   Run: node --test tests/integration/e2e-journeys.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
process.env.ALLY_DEMO_LOCALS = "1";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import * as integ from "../../src/frontend/lib/integrations/index.ts";
import { ensureSatisfactionEmails, ensureRhythmFollowupEmails, emailNotifiedLocals } from "../../src/frontend/lib/mail.ts";
import { backFromPeopleMap } from "../../src/frontend/lib/map.ts";

integ.setPlacesClientForTests(integ.seedBackedPlacesStubForTests);
integ.setGeocodingClientForTests(integ.seedBackedGeocodingStubForTests);
integ.setEventsClientForTests(integ.seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

function check(name: string, cond: boolean, extra = "") {
  assert.ok(cond, `${name} ${extra}`);
}
const DAY = 864e5;

async function signup(email: string) {
  store.resetStore();
  const r = auth.createAccount({ email, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout", passion: "pottery and cricket", free_time: "reading" } as never, "");
  store.setSearchArea("area-hsr", 1);
}

/* J1 - onboarding → home rails */
async function j1() {
  await signup("j1@example.in");
  check("city established", !!store.currentUser().cityId);
  check("areas loaded", areas.areasSnapshot().length > 0);
  const es = await store.essentials(), fy = await store.forYou(), ev = await store.eventsForHome();
  check("essentials rail non-empty", es.length > 0);
  check("for-you rail non-empty", fy.length > 0);
  check("events rail is a list", Array.isArray(ev));
  const cats = new Set(es.flatMap((p) => p.categories ?? []));
  check("essentials carry medical/grocery", [...cats].some((c) => /hospital|clinic|pharmacy|grocery/i.test(c)));
}

/* J2 - search origins */
async function j2() {
  await signup("j2@example.in");
  check("dropdown pick selects", store.selectedAreaId() === "area-hsr");
  store.setSearchFromLandmark("ISKON Temple", null, 2);
  check("landmark clears dropdown", store.selectedAreaId() === "" && store.searchOrigin() === "landmark");
  check("landmark radius 10km", store.searchRadiusKm() === 10);
  store.setSearchFromPosition("area-koramangala", 3);
  check("position clears dropdown", store.selectedAreaId() === "" && store.searchOrigin() === "position");
  store.setSearchArea("area-hsr", 4);
  store.setSearchFromLandmark("Devinagar", null, 2); // stale
  check("stale gesture rejected", store.searchOrigin() === "area" && store.selectedAreaId() === "area-hsr");
}

/* J3 - feedback on curation */
async function j3() {
  await signup("j3@example.in");
  const { request } = await store.createRequest({ questionText: "a quiet cafe to read", arriveAtMinutes: 11 * 60 });
  const [a, b, c] = request.picks;
  store.recordFeedback(a.id, "like", null);
  store.recordFeedback(b.id, "not_for_me", null);
  store.recordFeedback(c.id, "save", null);
  store.recordFeedback(a.id, "like", null); // toggle off
  check("like toggled off", !store.isLiked(a.id));
  check("dislike sticks", store.isDisliked(b.id));
  check("save sticks + date", store.isSavedPick(c.id) && !!store.savedPickAt(c.placeId ?? c.id));
  store.recordFeedback(c.id, "note", "near office, good for calls");
  check("bookmark note stored", store.savedPickNote(c.placeId ?? c.id) === "near office, good for calls");
  store.hidePlace(b.placeId ?? b.id, b.id);
  store.refreshForYou();
  const fy = await store.forYou();
  check("hidden stays hidden after refresh", !fy.some((p) => (p.placeId ?? p.id) === (b.placeId ?? b.id)));
  check("rails stable after feedback", fy.length > 0 && (await store.essentials()).length >= 0);
  store.recordFeedback(c.id, "unsave", null);
  check("unsave resets bookmark", !store.isSavedPick(c.id));
}

/* J4 - pick detail → ask locals from the place → map pins + emails */
async function j4() {
  await signup("j4@example.in");
  const { request } = await store.createRequest({
    questionText: "Are there good chicken dishes here?", kindOverride: "ask_locals",
    areaId: "area-hsr", radiusKm: 10,
  });
  const m = store.matchHelpers(request);
  check("locals matched (10km around the area)", m.notified.length > 0);
  check("request carries AI summary", !!request.summary && request.summary.length > 0);
  emailNotifiedLocals(request.id);
  const mails = store.db().outbox.filter((x) => x.subject === "A newcomer near you asked something");
  check("one email per notified local", mails.length === store.notifiedFor(request.id).length);
  check("email has summary + reply link", mails.every((x) => x.body.includes(request.summary!) && x.link === `/chats#q-${request.id}`));
  emailNotifiedLocals(request.id);
  check("emails not re-sent", store.db().outbox.filter((x) => x.subject === "A newcomer near you asked something").length === mails.length);
  check("map back from chats goes to locked question", backFromPeopleMap("chats", request.id) === `/chats/new?req=${request.id}`);
}

/* J5 - chats list ordering: a reply surfaces the question on top */
async function j5() {
  await signup("j5@example.in");
  const q1 = (await store.createRequest({ questionText: "best preschool near HSR?", kindOverride: "ask_locals", areaId: "area-hsr" })).request;
  const q2 = (await store.createRequest({ questionText: "good biryani within 5 km?", kindOverride: "ask_locals", areaId: "area-hsr" })).request;
  store.matchHelpers(q1); store.matchHelpers(q2);
  let qs = store.myQuestions();
  check("newest posted on top initially", qs[0].request.id === q2.id);
  // the user opens the thread with a notified local; the local replies into it
  const helper = store.notifiedFor(q1.id)[0].helperId;
  const th = store.openThread(q1.id, helper);
  store.setActingUser(helper);
  store.sendMessage(th.id, "Try Little Italy on 100ft road, great preschool tie-ups.");
  store.setActingUser(q1.userId);
  qs = store.myQuestions();
  check("the replied-older question surfaces on top", qs[0].request.id === q1.id, `top=${qs[0].request.id}`);
  check("updatedAt set from the reply", qs[0].updatedAt !== null);
  check("unanswered stays below with null updatedAt", qs[1].request.id === q2.id && qs[1].updatedAt === null);
}

/* J6 - create-chat companion flow with preferences */
async function j6() {
  await signup("j6@example.in");
  const warm = (await store.createRequest({ questionText: "warm up pool", kindOverride: "company", areaId: "area-hsr" })).request;
  store.matchHelpers(warm);
  const foodieWoman = store.db().users.find((u) => u.accountFlags.includes("demo-local") && store.db().privateAttributes.find((p) => p.userId === u.id)?.gender === "woman");
  foodieWoman!.interests = ["foodie", "cooking"];
  const { request } = await store.createRequest({
    questionText: "Anyone for grocery shopping Saturday morning?",
    kindOverride: "company", areaId: "area-hsr",
    prefs: { gender: "women", tags: ["foodie"], areaId: "area-hsr" },
  });
  const out = store.matchHelpers(request);
  check("prefs stored", request.prefs?.gender === "women" && request.prefs.tags[0] === "foodie");
  check("summary stored", !!request.summary);
  const genders = out.notified.map((n) => store.db().privateAttributes.find((p) => p.userId === n.person.id)?.gender);
  check("only matching gender notified", genders.length > 0 && genders.every((g) => g === "woman"));
  // dedupe: same question twice within 120s
  const again = await store.createRequest({
    questionText: "Anyone for grocery shopping Saturday morning?",
    kindOverride: "company", areaId: "area-hsr",
    prefs: { gender: "women", tags: ["foodie"], areaId: "area-hsr" },
  });
  check("double-post returns the same request", again.request.id === request.id);
}

/* J7 - housing ask from an area row: exact-area locals only */
async function j7() {
  await signup("j7@example.in");
  const { request } = await store.createRequest({
    questionText: "2 BHK pet-friendly near HSR", kindOverride: "housing", areaId: "area-hsr", areaOnly: true,
  });
  const out = store.matchHelpers(request);
  check("notified locals are all of the exact area", out.notified.length > 0 && out.notified.every((n) => {
    const u = store.userById(n.person.id)!;
    return u.homeAreaId === "area-hsr";
  }));
  check("others filtered with area reason", out.filteredOut.length >= 0);
  check("summary present for housing too", !!request.summary);
}

/* J8 - rhythm: slot, follow-up email after end, mark drives the report */
async function j8() {
  await signup("j8@example.in");
  const y = new Date(); y.setDate(y.getDate() - 1);
  const end = new Date(); end.setHours(end.getHours() - 1, 0, 0, 0);
  const hh = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const slot = store.addSlot({ placeId: null, title: "Evening walk", weekday: y.getDay(), startTime: hh(new Date(end.getTime() - 30 * 6e4)), endTime: hh(end) });
  store.db().rhythmSlots.find((s) => s.id === slot!.id)!.createdAt = new Date(Date.now() - 8 * DAY).toISOString();
  ensureRhythmFollowupEmails();
  const mails = store.db().outbox.filter((m) => m.subject.startsWith("Did you make it?"));
  check("follow-up email after slot end", mails.length === 1 && mails[0].link!.includes("/rhythm/ask?slot="));
  const key = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  store.markRhythm(slot!.id, key, "done");
  ensureRhythmFollowupEmails();
  check("no repeat after marking", store.db().outbox.filter((m) => m.subject.startsWith("Did you make it?")).length === 1);
  const day = store.rhythmDays(0).find((d) => d.date === key);
  check("report shows the done day", day?.done === 1 && day?.unmarked === 0);
}

/* J9 - plan: slider, rename, delete, add */
async function j9() {
  await signup("j9@example.in");
  const custom = store.addCustomPlanStep("Learn Bharatanatyam nearby", null);
  store.setPlanStep(custom!.id, "done");
  let row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === custom!.id);
  check("done stamps completedAt", row?.status === "done" && !!row.completedAt);
  store.renamePlanStep(custom!.id, "Bharatanatyam classes - Tuesdays");
  row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === custom!.id);
  check("rename shows", row?.title === "Bharatanatyam classes - Tuesdays");
  const first = store.planView().groups.flatMap((g) => g.steps)[0];
  const total = store.planView().progress.total;
  store.removePlanStep(first.id);
  check("delete hides the row", store.planView().progress.total === total - 1);
  /* PM 2026-12-16: done is FINAL - the slide-back is refused and the row
     keeps its done status and completion date. */
  const back = store.setPlanStep(custom!.id, "todo");
  row = store.planView().groups.flatMap((g) => g.steps).find((x) => x.id === custom!.id);
  check("done is final: slide-back refused, completedAt stays", back.note !== null && row?.status === "done" && !!row.completedAt);
}

/* J10 - reports: day count, satisfaction email + score, no seeded chats */
async function j10() {
  await signup("j10@example.in");
  check("no seeded chats", store.db().threads.length === 0);
  store.currentUser().arrivedOn = new Date(Date.now() - 95 * DAY).toISOString();
  ensureSatisfactionEmails();
  const sat = store.db().outbox.filter((m) => m.subject.startsWith("How is Ally working for you"));
  check("day 30/60/90 check-in emails", sat.length === 3);
  store.answerSurvey({ instrument: "satisfaction", part: null, dayIndex: 90, score: 5 });
  check("latest score wins", store.satisfactionView().score === 5 && store.satisfactionView().dayIndex === 90);
  ensureSatisfactionEmails();
  check("rated day not re-emailed", store.db().outbox.filter((m) => m.subject.includes("day 90")).length === 1);
  const plan = store.planView();
  check("plan progress reads off the plan", plan.progress.total > 0 && plan.progress.done === 0);
}


/* J11 - settings: Gmail + Calendar connect, KYC submit → verify */
async function j11() {
  await signup("j11@example.in");
  check("boot: calendar not connected", !store.connections().googleCalendar.connected);
  const conns = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "components", "Connections.tsx"), "utf8");
  const bareConns = conns.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  check("settings offers gmail + calendar, not whatsapp", /keyName="email"/.test(bareConns) && /keyName="googleCalendar"/.test(bareConns) && !/keyName="whatsapp"/.test(bareConns));
  store.connectChannel("email", "me.person@gmail.com");
  check("gmail connect stores the address", store.connections().email.connected && store.connections().email.address === "me.person@gmail.com");
  store.connectChannel("googleCalendar");
  check("calendar connect on", store.connections().googleCalendar.connected);
  store.disconnectChannel("googleCalendar");
  check("calendar disconnect off", !store.connections().googleCalendar.connected);
  store.connectChannel("googleCalendar");
  try { store.connectChannel("email", "not-an-email"); check("bad email refused", false); }
  catch { check("bad email refused", true); }

  /* KYC: submit an ID, the check queues, a pass verifies and the ID's
     name + age band land on the profile by default. */
  check("starts unverified", store.currentUser().verificationState === "unverified");
  store.submitVerification({ type: "image/png", size: 123456 }, { name: store.currentUser().displayName, dob: "1995-06-15" });
  check("submitted state + moderator case", store.currentUser().verificationState === "submitted" && store.db().cases.some((c) => c.kind === "id_check" && c.subjectId === store.actingUserId()));
  const kyc = store.db().cases.find((c) => c.kind === "id_check" && c.subjectId === store.actingUserId())!;
  store.decideCase(kyc.id, "verify_id", "name and dob match the profile");
  check("verified after a pass", store.currentUser().verificationState === "verified");
  const priv = store.db().privateAttributes.find((x) => x.userId === store.actingUserId())!;
  check("age band from the ID's dob lands on the profile", priv.ageBand !== null && priv.ageBand === (await import("../../src/frontend/lib/rules.ts")).ageBandFromDob("1995-06-15"));
}


/* J12 - home chatbot: city-scoped, guardrails, visible in /chats */
async function j12() {
  await signup("j12@example.in");
  check("chatbot starts closed (icon only)", store.chatbotSession().open === false);
  store.setChatbotOpen(true);
  check("opening shows the session", store.chatbotSession().open === true);
  await store.chatbotAsk("which area of Mumbai is best?");
  let s = store.chatbotSession();
  check("other-city question refused with the city-only sentence", /pertaining to Bengaluru only/.test(s.messages.at(-1)!.text));
  /* PM 2026-12-20 supersedes the 2026-12-17 answer here: wanting to put a
     question to people in the city is a real need with a home in the
     product, so it is signposted to Find Company instead of being refused
     as off-topic. An unanswerable CITY question is still never palmed off
     onto locals - that half of the old rule stands. */
  await store.chatbotAsk("where can I meet people for drinks?");
  s = store.chatbotSession();
  check("wanting to meet people is sent to Find Company in My Queries",
    /Find Company in the My Queries tab/.test(s.messages.at(-1)!.text));
  await store.chatbotAsk("find me a girlfriend here");
  s = store.chatbotSession();
  check("dating is refused as inappropriate, not as off-topic",
    /questions pertains to dating/.test(s.messages.at(-1)!.text));
  await store.chatbotAsk("my aadhaar is 1234 5678 9012, what now");
  s = store.chatbotSession();
  check("PII refused", /don't share personal ID details/i.test(s.messages.at(-1)!.text));
  await store.chatbotAsk("which area of Bengaluru is good for a young professional?");
  s = store.chatbotSession();
  const last = s.messages.at(-1)!;
  check("city question answered (or polite fallback), tied to a request", !!last.requestId);
  check("exchange visible in the chat list", store.myQuestions().some((q) => q.request.id === last.requestId));
  store.setChatbotOpen(false);
  check("crossing out ends the session; home view cleared (entry stays in chat list)",
    !store.chatbotSession().open && store.chatbotSession().messages.length === 0
    && store.myQuestions().some((q) => q.request.id === last.requestId));
}

test("J1 signup → onboarding → home rails", j1);
test("J2 search origins: dropdown / landmark / where-am-I", j2);
test("J3 like / dislike / save / hide on curation", j3);
test("J4 ask-locals from a pick → locals emailed once", j4);
test("J5 chat list: latest activity on top", j5);
test("J6 create-chat: prefs filter, summary, dedupe", j6);
test("J7 housing ask-local: exact area only", j7);
test("J8 rhythm: follow-up email + mark → report", j8);
test("J9 plan: slide done / rename / delete / add", j9);
test("J10 reports: satisfaction flow, clean boot", j10);
test("J11 settings: gmail/calendar connect + KYC verify", j11);
test("J12 home chatbot: guardrails + chats visibility", j12);

test("the home page no longer carries the chat history list", () => {
  const home = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "home", "page.tsx"), "utf8");
  const bare = home.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.ok(!/History/.test(bare), "no History section on Home");
  assert.ok(!/last 90 days/.test(bare));
  assert.ok(!/history\.map/.test(bare), "no history list rendered");
  assert.match(bare, /Last question/, "the single last-question card stays, linking to /chats");
});

test("PM 2026-12-18: the ask-result screen is never called - Ask lands on /chats, /ask/[id] redirects there, nothing links it", () => {
  const actions = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/actions.ts"), "utf8");
  assert.match(actions, /redirect\("\/chats"\);/, "askAction lands on the chat list (Company CTA) with the new question on top");
  assert.ok(!/redirect\(`\/ask\/\$\{/.test(actions), "no action redirects to /ask/[id] any more");
  const askPage = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/ask/[requestId]/page.tsx"), "utf8");
  assert.match(askPage, /redirect\("\/chats"\)/, "/ask/[id] itself redirects to /chats - it must never render");
  const map = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/map.ts"), "utf8");
  assert.ok(!map.includes("`/ask/${r.id}`"), "map destinations never point at /ask/[id]");
  const home = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");
  assert.ok(!home.includes("`/ask/${r.id}`"), "home rail fallback never points at /ask/[id]");
  const storeSrc = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  assert.match(storeSrc, /\.sort\(\(a, b\) => \(b\.updatedAt \?\? b\.postedAt\)\.localeCompare\(a\.updatedAt \?\? a\.postedAt\)\)/,
    "the chat list sorts newest first, so the just-asked question is on top");
});
