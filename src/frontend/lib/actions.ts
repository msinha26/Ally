"use server";

/* ===========================================================================
   Server actions.

   Every mutation runs on the server. The browser holds no keys and calls no
   model or outside tool directly (PRD 10.1), which is as true here as it is in
   the architecture of record - in a real deployment each of these becomes an
   HTTP call to the NestJS app server, against the contracts in
   docs/specs/openapi.yaml.
   =========================================================================== */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as store from "./store";
import * as auth from "./auth";
import * as rules from "./rules";
import * as companyVetAI from "./companyVet";
import * as persist from "./persist";
import { isRealPlace } from "./onboarding";
import { clearSessionCookie, requireUser, setSessionCookie } from "./session";
import type { Account, AllyRequest, PlanStep, Report, RequestKind, SurveyResponse } from "./types";
import { calendarConfigured } from "./google-calendar";

/* ------------------------------------------------------------------ auth --- */

/**
 * Sign-up, email or Google. Both routes send a confirmation email and NEITHER
 * starts a session: confirming the address is what proves it (item 1).
 *
 * No branch of this function reads a role from the form. There is nothing to
 * read: the role comes from the address, later, at every sign-in (item 24).
 */
export async function signupAction(formData: FormData) {
  const via = String(formData.get("via") ?? "email") === "google" ? "google" : "email";
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");

  const result = auth.createAccount({
    email,
    password: via === "email" ? password : undefined,
    via,
  });
  /* A malformed address or a short password are the person's own input, so
     they are told. "That address already has an account" is NOT: it would
     answer, for any address, whether that person is on Ally - the exact
     question `authenticate` refuses. A taken address lands on the same screen
     as a fresh one, and the email (unsent here) carries the difference. */
  if ("error" in result && result.error !== "taken") {
    redirect(`/?error=${result.error}&via=${via}`);
  }
  redirect(`/signup/sent?to=${encodeURIComponent(email.trim().toLowerCase())}`);
}

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const result = auth.authenticate(email, String(formData.get("password") ?? ""));
  if ("error" in result) {
    /* THE SCREEN still says one thing for every failure, so it cannot be
       used to enumerate who is on Ally. The SERVER LOG, in development
       only, says which failure it actually was - because "Those details
       don't match" on an address you just signed up with has two very
       different causes, and a developer cannot tell them apart from the
       outside (PM report 2026-12-10, on exactly that confusion).

       The usual cause of "no account at all" in development is the store
       living in the process: the snapshot is written to process.cwd(), so
       signing up under one checkout and logging in from another looks
       exactly like a wrong password. The count makes that obvious. */
    if (process.env.NODE_ENV !== "production") {
      const known = auth.accountByEmail(email);
      console.warn(
        known
          ? `login: WRONG PASSWORD for ${email.trim().toLowerCase()} (the account exists and is ${known.confirmedAt ? "confirmed" : "UNCONFIRMED"})`
          : `login: NO ACCOUNT for ${email.trim().toLowerCase()} in this process - it holds ${auth.accountCount()} account(s). `
            + `A sign-up only survives in the checkout it was made in: the dev snapshot is written to ${process.cwd()}/.ally-dev-state.json, `
            + `so signing up under one checkout and logging in from another gives exactly this message.`,
      );
    }
    redirect(`/login?error=${result.error}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
  }
  await setSessionCookie(auth.startSession(result.account.id));
  redirect(postLoginPath(result.account));
}

/** Signing back in through the Google stub. An account created that way has
    no password, so there is nothing else to ask it for (review I2). */
export async function loginGoogleAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  const result = auth.authenticateGoogle(email);
  if ("error" in result) {
    redirect(`/login?error=${result.error}&email=${encodeURIComponent(email.trim().toLowerCase())}`);
  }
  await setSessionCookie(auth.startSession(result.account.id));
  redirect(postLoginPath(result.account));
}

/** Where a sign-in lands. A moderator goes to the console as before. A user
    whose onboarding was never approved - signed up, pressed back, logged in;
    or answered two questions and closed the browser - is sent back to
    /onboarding to resume, never onto /home with a half-built profile.
    profile.confirmedAt is set only by "Looks right", so it is the marker. */
function postLoginPath(account: Account): string {
  const role = rules.roleForEmail(account.email);
  if (role === "moderator") return rules.postSignInPath(role);
  store.setActingUser(account.userId);
  return store.hasCompletedOnboarding() ? "/home" : "/onboarding";
}

export async function resendAction(formData: FormData) {
  const email = String(formData.get("email") ?? "");
  auth.resendConfirmation(email);
  redirect(`/signup/sent?to=${encodeURIComponent(email.trim().toLowerCase())}&resent=1`);
}

/* ------------------------------------------------------------------- ask --- */

export async function askAction(formData: FormData) {
  await requireUser();
  const questionText = String(formData.get("question") ?? "").trim();
  if (!questionText) return;

  const modeRaw = String(formData.get("mode") ?? "");
  const kindOverride: RequestKind | undefined =
    modeRaw === "company" ? "company" : modeRaw === "housing" ? "housing" : undefined;

  const areaId = String(formData.get("areaId") ?? "") || undefined;
  /* Rupees on the form, paise in the store (PM 2026-12-07: the box asked
     for paise and showed 500000 for Rs 5,000). Money is an integer of
     minor units everywhere below this line, never a float. */
  const rupeesRaw = String(formData.get("budgetRupees") ?? "");
  const budgetRaw = rupeesRaw.trim() === ""
    ? ""
    : String(Math.round(Number(rupeesRaw) * 100));
  const audience = String(formData.get("audience") ?? "anyone") as "anyone" | "women_only" | "custom";
  /* PM 2026-12-16: an ask made from a pick carries radiusKm=10 - locals
     within 10 km of that place are the ones notified. */
  const radiusRaw = Number(formData.get("radiusKm"));
  const radiusKm = Number.isFinite(radiusRaw) && radiusRaw > 0 && radiusRaw <= 20 ? radiusRaw : undefined;
  /* Housing ask from an area row: only locals OF that area are notified. */
  const areaOnly = formData.get("areaOnly") === "1";

  /* PM report 2026-12-14: with no area loaded, this threw "createRequest:
     no area chosen" straight at the person as an unhandled runtime error.
     The throw is right - a question with no place to be about cannot be
     answered, and inventing one would be the seeded default this codebase
     keeps removing - but it is a message for a log, not a red screen. The
     form says so in its own words and refuses to send; this is the floor
     under that, for a submission that got past it. */
  let request;
  try {
    ({ request } = await store.createRequest({
      questionText,
      kindOverride,
      areaId,
      radiusKm,
      areaOnly,
      budgetMinor: budgetRaw ? Number(budgetRaw) : undefined,
      audience,
      includeBrokers: formData.get("includeBrokers") === "on",
    }));
  } catch (e) {
    console.warn(`ask: ${e instanceof Error ? e.message : String(e)}`);
    redirect("/ask?noarea=1");
  }

  revalidatePath("/home");
  revalidatePath("/chats");

  /* PM 2026-12-07: "Once the user presses 'Ask' after posting his
     requirement, user should be navigated to the chat screen where
     previous questions posted to all locals in an area or selected locals
     should be listed."

     Only for a question that actually went to locals. A question Ally
     answered itself - a fact, a set of picks - has its answer on
     /ask/{id}, and sending the person to a list of questions-for-locals
     instead would throw away the very thing they asked for. The two are
     distinguished by the request's own status, not by the form's mode:
     the router decides whether something needs local judgement, so that
     is what decides where the person lands. */
  /* PM 2026-12-16: after "Ask", a question that went to locals opens the
     MAP, not the question list: every local asked gets a red pin (the
     person's own is blue), hover shows who they are. */
  const toLocals = request.status === "notifying" || request.needsLocalJudgement;
  redirect(toLocals ? `/requests/${request.id}/people?from=home` : `/ask/${request.id}`);
}

export async function setModeAction(requestId: string, mode: RequestKind) {
  await requireUser();
  const req = store.requestById(requestId);
  if (!req) return;
  const { request } = await store.createRequest({
    questionText: req.questionText,
    kindOverride: mode,
    areaId: req.areaId,
    budgetMinor: req.budgetMinor,
    audience: req.audience,
    includeBrokers: req.includeBrokers,
  });
  redirect(`/ask/${request.id}`);
}

/** Notifying locals needs the person's explicit go-ahead (PRD 8.7). */
export async function askLocalsAction(requestId: string, formData?: FormData) {
  await requireUser();
  const req = store.requestById(requestId);
  if (!req) return;

  if (formData) {
    const audience = String(formData.get("audience") ?? req.audience);
    req.audience = audience as typeof req.audience;
    req.includeBrokers = formData.get("includeBrokers") === "on";
    const areaId = String(formData.get("areaId") ?? "");
    if (areaId) req.areaId = areaId;
  }

  const outcome = store.matchHelpers(req);
  req.status = outcome.notified.length > 0 ? "notifying" : "no_match";

  revalidatePath(`/requests/${requestId}/people`);
  redirect(`/requests/${requestId}/people`);
}

/**
 * Item 8. A Curated pane has no request of its own, so one is created here
 * and matched behind the person's tap - never before it. Nobody is notified
 * by a list being displayed (R-03, PRD 8.7).
 */
export async function askLocalsAboutListAction(formData: FormData) {
  await requireUser();
  const questionText = String(formData.get("question") ?? "").trim();
  if (!questionText) return;

  const { request } = await store.createRequest({
    questionText,
    kindOverride: "ask_locals",
    areaId: store.searchAreaId(),
  });
  const outcome = store.matchHelpers(request);
  request.status = outcome.notified.length > 0 ? "notifying" : "no_match";

  revalidatePath(`/requests/${request.id}/people`);
  /* Carries where the person came from, so the back arrow returns there and
     not to an answer screen they never saw. */
  redirect(`/requests/${request.id}/people?from=home`);
}

/** Item 33. A landmark id or nothing - never a coordinate. */
export async function setAskingFromAction(formData: FormData) {
  await requireUser();
  const requestId = String(formData.get("requestId") ?? "");
  const areaId = String(formData.get("areaId") ?? "");
  const landmarkName = String(formData.get("landmarkName") ?? "") || null;
  if (!requestId || !areaId) return;
  store.setAskingFrom(requestId, { areaId, landmarkName });
  revalidatePath(`/requests/${requestId}/people`);
}

/**
 * Item 33, the "use my location" path. The coordinate arrives, is resolved to
 * a neighbourhood, and is then gone: `areaNearest` returns an area and only
 * the area id is written. Nothing stores the point (PRD 8.3, R-05).
 */
export async function shareNearestAreaAction(requestId: string, lat: number, lng: number) {
  await requireUser();
  if (!requestId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  /* Through the geocoding client: with a key this is Google's reverse
     geocode, without one it is the nearest seeded centroid. Either way what
     comes back is an area, and the point goes no further. */
  const { areaId, outsideCity } = await store.resolvePosition({ lat, lng });
  if (outsideCity || !areaId) {
    redirect(`/requests/${requestId}/people?location=outside`);
  }
  store.setAskingFrom(requestId, { areaId, landmarkName: null });
  revalidatePath(`/requests/${requestId}/people`);
}

export async function widenAction(requestId: string, radiusKm: number) {
  await requireUser();
  const req = store.requestById(requestId);
  if (!req) return;
  // Only places may widen. Anything else is a rule violation (R-09).
  const { assertRadius } = await import("./rules");
  try {
    assertRadius(radiusKm, req.kind);
    req.radiusKm = radiusKm;
  } catch {
    return;
  }
  revalidatePath(`/ask/${requestId}`);
}

/* ------------------------------------------------------------ search area -- */

/** Item 5. One field drives Curated, Essentials and the next question. */
export async function setSearchAreaAction(formData: FormData) {
  await requireUser();
  const areaId = String(formData.get("areaId") ?? "");
  const seqRaw = Number(formData.get("seq"));
  const seq = Number.isFinite(seqRaw) && seqRaw > 0 ? seqRaw : undefined;
  store.setSearchArea(areaId === "home" || areaId === "" ? null : areaId, seq);
  revalidatePath("/home");
}

/**
 * Item 37. The same "where I am now" the map offers, for the Curated rail.
 * The coordinate is resolved to a neighbourhood and then dropped: what gets
 * written is an area id (PRD 8.3, R-05).
 */
export async function setSearchAreaFromPositionAction(lat: number, lng: number, seq?: number) {
  await requireUser();
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const { areaId, outsideCity } = await store.resolvePosition({ lat, lng });
  /* Quietly snapping a position in another city to the nearest
     neighbourhood here would curate the wrong city. */
  if (outsideCity || !areaId) redirect("/home?location=outside");
  /* PM 2026-12-14: "If user selects current location ... then area
     dropdown must default to not selected, and landmark value entered
     must be removed from the textbox." setSearchFromPosition does both,
     and curates from the resolved area. */
  store.setSearchFromPosition(areaId, seq);
  revalidatePath("/home");
}

/** Item 45, and no longer only a label.
 *
 *  PM 2026-12-14: "When user entered landmark - tibet road, AI must
 *  display the curated recommendation by analysing user information
 *  (profile, likes, etc) and list of AREAS, events etc fetched by the
 *  API for the landmark. Currently, no curation is fetched when user
 *  enters landmark."
 *
 *  It was a caption: it moved nothing, so a person who typed a landmark
 *  and had picked no area was curated for nowhere and shown an empty
 *  rail. The landmark is resolved to one of the city's areas now - the
 *  same resolution a shared position gets, and with the same control:
 *  the point is used once to find the area and dropped, never returned
 *  and never stored (PRD 10.3, R-08). Curation then runs on that area
 *  with the person's profile and feedback, as it does for any area.
 *
 *  A landmark nothing can place keeps the words (they are the person's)
 *  and curates nothing, and the screen says it could not place it -
 *  rather than silently curating somewhere they did not ask about. */
export async function setSearchLandmarkAction(formData: FormData) {
  await requireUser();
  const text = String(formData.get("landmark") ?? "").trim();
  if (!text) {
    /* Cleared the box: back to no origin at all, not to a stale area. */
    const seqRaw = Number(formData.get("seq"));
    const seq = Number.isFinite(seqRaw) && seqRaw > 0 ? seqRaw : undefined;
    store.setSearchFromLandmark("", null, seq);
    revalidatePath("/home");
    return;
  }
  const seqRaw = Number(formData.get("seq"));
  const seq = Number.isFinite(seqRaw) && seqRaw > 0 ? seqRaw : undefined;
  const { areaId } = await store.resolveLandmark(text);
  store.setSearchFromLandmark(text, areaId, seq);
  revalidatePath("/home");
}

/* -------------------------------------------------------------- feedback --- */

/** Item 6. A like is ordinary feedback: it writes a learned line the person
    can read and remove on the Settings screen (R-07). */
export async function likeAction(formData: FormData) {
  await requireUser();
  const pickId = String(formData.get("pickId") ?? "");
  if (!pickId) return;
  store.recordFeedback(pickId, "like", null);
  revalidatePath("/home");
  revalidatePath("/settings");
  const back = String(formData.get("back") ?? "");
  if (back) revalidatePath(back);
}

/** Crossing a recommendation out. PM 2026-12-13: it never comes back. */
export async function hidePlaceAction(formData: FormData) {
  await requireUser();
  const placeId = String(formData.get("placeId") ?? "");
  const pickId = String(formData.get("pickId") ?? "");
  if (!placeId) return;
  store.hidePlace(placeId, pickId || undefined);
  revalidatePath("/home");
  revalidatePath("/rhythm");
  const back = String(formData.get("back") ?? "");
  if (back) revalidatePath(back);
}

export async function feedbackAction(formData: FormData) {
  await requireUser();
  const pickId = String(formData.get("pickId") ?? "");
  const action = String(formData.get("action") ?? "");
  const reason = String(formData.get("reason") ?? "") || null;
  if (!pickId || !action) return;

  store.recordFeedback(pickId, action, reason);

  revalidatePath("/home");
  revalidatePath("/me");
  const back = String(formData.get("back") ?? "");
  if (back) revalidatePath(back);
}

/* ------------------------------------------------------------------ chat --- */

export async function openThreadAction(requestId: string, participantId: string) {
  await requireUser();
  let threadId: string;
  try {
    threadId = store.openThread(requestId, participantId).id;
  } catch {
    return;
  }
  revalidatePath("/chats");
  redirect(`/chats/${threadId}`);
}

export async function sendMessageAction(formData: FormData) {
  await requireUser();
  const threadId = String(formData.get("threadId") ?? "");
  const body = String(formData.get("body") ?? "").trim();
  if (!threadId || !body) return;

  try {
    const sent = store.sendMessage(threadId, body);
    /* The reply-assessment call: a helper's meaningful reply earns its
       Lantern (the PM's rule). Fire-and-forget - the message is already
       delivered; the judgement lands when it lands. */
    if (!sent.blocked) void store.judgeReply(threadId, sent.message.id);
  } catch {
    return;
  }
  revalidatePath(`/chats/${threadId}`);
  revalidatePath("/chats");
}

/** Collapses on leaving the thread for another screen (not on leaving the app). */
export async function collapseThreadAction(threadId: string) {
  await requireUser();
  store.collapseThread(threadId);
  revalidatePath("/chats");
}

/** A yes is the only thing that awards a Lantern (R-19). */
export async function outcomeAction(formData: FormData) {
  await requireUser();
  const threadId = String(formData.get("threadId") ?? "");
  const helped = String(formData.get("helped") ?? "") === "yes";
  if (!threadId) return;
  store.recordOutcome(threadId, helped);
  revalidatePath("/chats");
  revalidatePath("/me/progress");
}

/* "Share my number" was removed from the chat menu with item 11: the three
   options that remain are Chat, Report profile and Block. Disclosing your own
   number by typing it as chat text still works, which is the only mechanism
   R-23 ever allowed - the system never shares a number on anyone's behalf. */

/* --------------------------------------------------------- block, report --- */

export async function blockAction(formData: FormData) {
  await requireUser();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) return;
  store.blockUser(userId);
  revalidatePath("/chats");
  const back = String(formData.get("back") ?? "");
  if (back) revalidatePath(back);
}

export async function reportAction(formData: FormData) {
  await requireUser();
  const subjectId = String(formData.get("subjectId") ?? "");
  const reason = String(formData.get("reason") ?? "other") as Report["reason"];
  if (!subjectId) return;

  /* PM 2026-12-16: the report popup attaches screenshot proof - at most
     REPORT_MAX_SHOTS images, each at most REPORT_MAX_SHOT_BYTES. Validated
     HERE (never trust the client's own check): over-limit or non-image
     files are dropped, never stored. */
  const attachments: Array<{ name: string; size: number; type: string }> = [];
  for (const raw of formData.getAll("screenshots")) {
    if (typeof raw === "string" || !raw || typeof raw.size !== "number") continue;
    const f = raw as File;
    if (f.size === 0) continue;
    if (attachments.length >= rules.REPORT_MAX_SHOTS) break;
    if (f.size > rules.REPORT_MAX_SHOT_BYTES) continue;
    if (!/^image\//.test(f.type)) continue;
    attachments.push({ name: f.name.slice(0, 120), size: f.size, type: f.type });
  }

  store.fileReport({
    subjectId,
    threadId: String(formData.get("threadId") ?? "") || null,
    reason,
    details: String(formData.get("details") ?? "") || null,
    // Explicit, and the gate on all moderator thread access (PRD 9.4).
    conversationShared: formData.get("conversationShared") === "on",
    blockToo: formData.get("blockToo") === "on",
    attachments,
  });

  revalidatePath("/me/reports");
  revalidatePath("/moderator");
  redirect("/me/reports?filed=1");
}

/** PM 2026-12-16: a like/dislike on a local's reply, from Your Questions.
 *  Stored as user -> question -> response -> like/dislike + datetime and
 *  mirrored to the database; a like awards the replying local a Lantern. */
export async function responseFeedbackAction(formData: FormData) {
  await requireUser();
  const messageId = String(formData.get("messageId") ?? "");
  const action = String(formData.get("action") ?? "");
  if (!messageId || (action !== "like" && action !== "dislike")) return;
  store.recordResponseFeedback(messageId, action);
  revalidatePath("/chats");
  revalidatePath("/home");
  revalidatePath("/profile");
  const threadId = String(formData.get("threadId") ?? "");
  if (threadId) revalidatePath(`/chats/${threadId}`);
}

/* ------------------------------------------------------------------ plan --- */

export async function planStepAction(formData: FormData) {
  await requireUser();
  const stepId = String(formData.get("stepId") ?? "");
  const status = String(formData.get("status") ?? "todo") as PlanStep["status"];
  if (!stepId) return;
  store.setPlanStep(stepId, status);
  revalidatePath("/plan");
  revalidatePath("/home");
  /* The reports tab's "x of y done" is read straight off the plan, so it
     must be re-rendered whenever a step changes state. */
  revalidatePath("/reports");
}

/** The small x on a to do row (PM 2026-12-09, verbatim: "Show a small 'x'
    clicking which user can delete the suggested to do item."): the tap is
    the delete, no confirm screen in between - the same one-tap shape as
    Done and Skip. */
export async function planDeleteStepAction(formData: FormData) {
  await requireUser();
  const stepId = String(formData.get("stepId") ?? "");
  if (!stepId) return;
  store.removePlanStep(stepId);
  revalidatePath("/plan");
  revalidatePath("/home");
  revalidatePath("/reports");
}

/* The person's own item (PM feedback 2026-12-07): a title and the step it
   should sit before, or empty for the end of the plan. */
/** The person's own target date for a step (PM 2026-12-07). */
export async function planTargetDateAction(formData: FormData) {
  await requireUser();
  const stepId = String(formData.get("stepId") ?? "");
  if (!stepId) return;
  store.setPlanTargetDate(stepId, String(formData.get("targetDate") ?? "") || null);
  revalidatePath("/plan");
  revalidatePath("/reports");
}

/** The person renames a plan step in their own words (for example
 *  "find a house - with parking"). Empty titles are ignored. */
export async function planRenameStepAction(formData: FormData) {
  await requireUser();
  const stepId = String(formData.get("stepId") ?? "");
  const title = String(formData.get("title") ?? "");
  if (!stepId) return;
  store.renamePlanStep(stepId, title);
  revalidatePath("/plan");
  revalidatePath("/reports");
}

/** A plan item dropped onto another section (PM 2026-12-16: any item can
 *  be dragged to any of the sections and placed there). The drop sends the
 *  step and the target section; the store refuses anything that is not one
 *  of the plan's real sections. */
export async function planMoveStepAction(formData: FormData) {
  await requireUser();
  const stepId = String(formData.get("stepId") ?? "");
  const group = String(formData.get("group") ?? "");
  /* beforeStepId rides along when the item was dropped ONTO a row: it lands
     just above that row (up/down reorder within or across sections). */
  const beforeStepId = String(formData.get("beforeStepId") ?? "") || null;
  if (!stepId || !group) return;
  store.movePlanStepToGroup(stepId, group, beforeStepId);
  revalidatePath("/plan");
  revalidatePath("/home");
  revalidatePath("/reports");
}

export async function planAddCustomAction(formData: FormData) {
  await requireUser();
  const title = String(formData.get("title") ?? "");
  const beforeStepId = String(formData.get("beforeStepId") ?? "") || null;
  const group = String(formData.get("group") ?? "") || undefined;
  if (!title.trim()) return;
  const step = store.addCustomPlanStep(title, beforeStepId, group);
  /* The date rides in with the item, so adding one is a single submit
     rather than add-then-edit (PM 2026-12-07). Validated in the store. */
  const target = String(formData.get("targetDate") ?? "");
  if (step && target) store.setPlanTargetDate(step.id, target);
  revalidatePath("/plan");
  revalidatePath("/home");
  revalidatePath("/reports");
}

/** PM 2026-12-17, constitutional: "Delete my account" really deletes - the
 *  account and every reference are removed from the store and the database,
 *  and the deletion date-time is captured. The session is ended. */
export async function deleteAccountAction() {
  const { account } = await requireUser();
  const at = store.deleteAccount(account.userId);
  persist.mirror(() => persist.persistAccountDeletion(account.userId, at));
  await clearSessionCookie();
  redirect("/login");
}

/* ---------------------------------------------------------------- rhythm --- */

export async function addSlotAction(formData: FormData) {
  await requireUser();
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  store.addSlot({
    placeId: String(formData.get("placeId") ?? "") || null,
    title,
    weekday: Number(formData.get("weekday") ?? 5),
    startTime: String(formData.get("startTime") ?? "17:00"),
    endTime: String(formData.get("endTime") ?? "18:00"),
  });
  revalidatePath("/rhythm");
  revalidatePath("/me/progress");
}

/** A calendar write is its own explicit consent, per write (R-25). */
export async function connectCalendarAction(formData: FormData) {
  await requireUser();
  const slotId = String(formData.get("slotId") ?? "");
  if (!slotId) return;

  /* LIVE: the tap is the ask, and Google's consent screen is the yes. The
     slot rides in the OAuth state, so the callback can write to this slot
     and no other. Nothing is recorded until Google answers. */
  if (calendarConfigured()) {
    redirect(`/api/auth/google/calendar/start?slot=${encodeURIComponent(slotId)}`);
  }

  /* PM 2026-12-08, verbatim: "Fix the BUG --> Add to calendar in Rythm MUST
     add the rythm to calendar." Without the Google OAuth key pair there is
     no Google to write to, and this branch used to record a placeholder id
     (gcal-<slot>) that flipped the pill to "In your calendar" while NOTHING
     had been added to any calendar - a success the product could not back
     up, the same shape of fake the no-deterministic-layer rule (PM
     2026-12-04) forbids. The tap now downloads the slot as a real calendar
     file: /api/rhythm/ics builds the exact 3.2 event (weekly repeat, IST
     times, a reminder an hour before) as an .ics, and opening it in any
     calendar adds the rhythm to it. No event id is recorded, so the slot
     stays honestly "Reminder only" in-app until a real write says
     otherwise. */
  redirect(`/api/rhythm/ics?slot=${encodeURIComponent(slotId)}`);
}

/* PM 2026-12-08: the "Remove from calendar" action is gone with its button.
   A slot in the rhythm offers only Edit and Delete; after an edit the store
   resets the calendar link (updateSlot), and the person manages the old
   event inside Google Calendar itself. Ally never deletes a Google event it
   can no longer vouch for matching the slot it has. */

/**
 * Item 41. The person's own note on one occurrence. Tapping the state that is
 * already set clears it, so "not marked" stays reachable.
 */
export async function markRhythmAction(formData: FormData) {
  await requireUser();
  const slotId = String(formData.get("slotId") ?? "");
  const date = String(formData.get("date") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  if (!slotId || !date || (outcome !== "done" && outcome !== "missed")) return;

  const current = store.db().rhythmMarks.find((m) => m.slotId === slotId && m.date === date);
  if (current?.outcome === outcome) store.clearRhythmMark(slotId, date);
  else store.markRhythm(slotId, date, outcome);

  revalidatePath("/rhythm");
  revalidatePath("/reports");
}

/** The answer from the follow-up email ("Did you make it?"): mark the
     occurrence, then land on the Reports tab where the rhythm report is
     built from these answers. */
export async function rhythmEmailAnswerAction(formData: FormData) {
  await requireUser();
  const slotId = String(formData.get("slotId") ?? "");
  const date = String(formData.get("date") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  if (!slotId || !date || (outcome !== "done" && outcome !== "missed")) return;
  store.markRhythm(slotId, date, outcome);
  revalidatePath("/rhythm");
  revalidatePath("/reports");
  redirect("/reports");
}

/** Move an existing slot. Its own id is passed to the clash check too, so
    a slot never reports clashing with itself (PM 2026-12-07). */
export async function updateSlotAction(formData: FormData) {
  await requireUser();
  const slotId = String(formData.get("slotId") ?? "");
  if (!slotId) return;
  store.updateSlot(slotId, {
    weekday: Number(formData.get("weekday") ?? 0),
    startTime: String(formData.get("startTime") ?? ""),
    endTime: String(formData.get("endTime") ?? ""),
  });
  revalidatePath("/rhythm");
  revalidatePath("/me/progress");
}

export async function removeSlotAction(formData: FormData) {
  await requireUser();
  const slotId = String(formData.get("slotId") ?? "");
  if (!slotId) return;
  store.removeSlot(slotId);
  revalidatePath("/rhythm");
  revalidatePath("/me/progress");
}

/* -------------------------------------------------------------- progress --- */

export async function surveyAction(formData: FormData) {
  await requireUser();
  const instrument = String(formData.get("instrument") ?? "settled") as SurveyResponse["instrument"];
  const part = (String(formData.get("part") ?? "") || null) as SurveyResponse["part"];
  const dayIndexRaw = String(formData.get("dayIndex") ?? "");
  const score = Number(formData.get("score") ?? 0);

  store.answerSurvey({
    instrument,
    part,
    dayIndex: dayIndexRaw ? (Number(dayIndexRaw) as 30 | 60 | 90) : null,
    score,
  });
  revalidatePath("/me/progress");
  /* The satisfaction score on Reports is read from the same surveys. */
  revalidatePath("/reports");
}

/** The Create flow on the chat list: a spoken-or-typed question about
 *  finding company, plus at least one preference (gender, interest
 *  hashtags, or a location). Once Ask is pressed the question is locked -
 *  the map of notified locals is the next screen, and back from there shows
 *  the question read-only. */
export async function createChatAction(formData: FormData) {
  await requireUser();
  const questionText = String(formData.get("question") ?? "").trim();
  if (!questionText) return;

  /* PM 2026-12-17: Find Company is for occasional company (errands, gym,
     talking something through) - NEVER dating. A dating request is
     refused with the dating-platform message and counted; repeated
     requests bar the person. */
  /* PM 2026-12-17: Find Company only takes questions that NEED company -
     "tell me about whether" is a weather ask and is sent back for revision. */
  const companyVet = rules.vetCompanyQuestion(questionText);
  if (!companyVet.ok) {
    /* PM 2026-12-17: the typed question rides back in ?q= so it stays in the
       textbox - the person sees which question was refused. */
    redirect(`/chats/new?error=notcompany&q=${encodeURIComponent(questionText.slice(0, 400))}`);
  }
  /* PM 2026-12-17: keywords alone are not enough - the AI layer judges the
     rest ("connect with someone who..." is valid; "netflix series to
     watch" is not). Fails open on outage, per the vet rule. */
  const aiVet = await companyVetAI.vetCompanyWithAI(questionText);
  if (!aiVet.ok) {
    redirect(`/chats/new?error=${aiVet.reason === "dating" ? "dating" : "notcompany"}`);
  }
  const additionVet = rules.vetAddition(questionText);
  if (rules.misuseCheck(questionText) === "dating" ||
      (additionVet.ok === false && additionVet.reason === "matchmaking")) {
    store.recordMisuseStrike("warning");
    if (store.misuseStrikeCount() >= 3) {
      redirect("/chats/new?error=barred");
    }
    redirect("/chats/new?error=dating");
  }

  const gender = String(formData.get("gender") ?? "any");
  const tags = formData.getAll("tag").map((t) => String(t).trim()).filter(Boolean);
  const prefAreaId = String(formData.get("prefAreaId") ?? "") || null;

  /* At least one preference, otherwise the search is the whole city. */
  if (gender === "any" && tags.length === 0 && !prefAreaId) return;

  /* The question is NOT sent yet: Ally's AI summarizes what the person is
     looking for (considering location and personality), and the map of
     notified locals is shown ONLY after the person agrees to the summary. */
  const draft = await store.stageChatDraft(questionText, {
    gender: gender === "any" ? null : gender, tags, areaId: prefAreaId,
  });
  revalidatePath("/chats");
  redirect(`/chats/new?draft=${draft.id}`);
}

/** The agree step on /chats/new?draft=… : "Yes, I agree" sends the question
 *  and lands on the map (red pins of the notified locals); "No" goes back
 *  to the mic screen to type or speak it again. */
export async function confirmChatAction(formData: FormData) {
  await requireUser();
  const agree = formData.get("agree") === "1";
  if (!agree) {
    store.dropChatDraft();
    revalidatePath("/chats/new");
    redirect("/chats/new");
  }
  let request = null;
  try {
    request = await store.confirmChatDraft();
  } catch (e) {
    console.warn(`confirmChat: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!request) redirect("/chats/new");
  revalidatePath("/chats");
  redirect(`/requests/${request!.id}/people?from=chats`);
}

/** Home-page chatbot: one exchange. Vetted and answered in the store. */
export async function chatbotAskAction(formData: FormData) {
  await requireUser();
  const question = String(formData.get("question") ?? "").trim();
  if (!question) return;
  await store.chatbotAsk(question);
  revalidatePath("/home");
  revalidatePath("/chats");
}

/** PM 2026-12-16: a thumbs up/down below Ally's chatbot response. Locked
 *  once given - the store ignores any later change or un-vote. */
export async function chatbotFeedbackAction(formData: FormData) {
  await requireUser();
  const messageId = String(formData.get("messageId") ?? "");
  const action = String(formData.get("action") ?? "");
  if (!messageId || (action !== "like" && action !== "dislike")) return;
  store.recordChatbotFeedback(messageId, action);
  revalidatePath("/home");
}

/** Open (chat icon) or cross out (✕) the chatbot. Crossing it out ends the
 *  session; the exchanges stay visible in the Chats tab. */
export async function chatbotToggleAction(formData: FormData) {
  await requireUser();
  store.setChatbotOpen(formData.get("open") === "1");
  revalidatePath("/home");
}

/* -------------------------------------------------------------------- me --- */

export async function removeLearningAction(formData: FormData) {
  await requireUser();
  const id = String(formData.get("learningId") ?? "");
  if (!id) return;
  store.removeLearning(id);
  revalidatePath("/me");
  revalidatePath("/home");
}

export async function publicSummaryAction(formData: FormData) {
  await requireUser();
  /* The summary is the person's own words: they may EDIT it, not only hide
     it. An empty edit is refused server-side - the summary never renders as
     an empty statement. */
  const edited = String(formData.get("summary") ?? "").trim();
  if (edited.length > 0) store.setPublicSummaryText(edited);
  store.setPublicSummaryVisible(formData.get("visible") === "on");
  /* The public summary is its own agreement; the database mirror holds it
     with its visibility, so the ledger knows what others could see, when. */
  const me = store.currentUser();
  /* profile_public_summaries.user_id references users(id). */
  persist.mirror(async () => {
    await persist.persistUser({ id: me.id, email: me.email, name: me.displayName, isNew: me.memberKind === "newcomer" });
    await persist.persistPublicSummary(me.id, me.publicSummary.summary, me.publicSummary.visible);
  });
  revalidatePath("/settings");
  revalidatePath("/profile");
}

/** The helper slider: the weekly limit IS the opt-in. 0 stops; above it opens
    the helper row with the kind chosen beside the slider (PRD Journey 5, R-33). */
export async function helperOpenAction(formData: FormData) {
  await requireUser();
  /* The toggle sends yes/no, plus what kind of helping - one row of
     company with WHO beside it (any / men / women), and responding to
     questions - but only once they said
     yes. The two kind boxes fold into the one stored role. Checking
     neither kind while saying yes is the same as saying no: a helper
     nobody can match is not a helper. The weekly cap is never asked here:
     a returning yes keeps what the person last chose (setHelperOpen). */
  const checked = (name: string) => formData.get(name) === "on" || formData.get(name) === "true";
  const company = checked("company");
  const questions = checked("questions");
  const companyForRaw = String(formData.get("companyFor") ?? "any");
  const companyFor = (["any", "men", "women"] as const).includes(companyForRaw as never)
    ? (companyForRaw as "any" | "men" | "women")
    : "any";
  const role: "answer" | "company" | "both" =
    company && questions ? "both" : questions ? "answer" : "company";
  const open = checked("open") && (company || questions);
  store.setHelperOpen(open, undefined, role, companyFor);
  revalidatePath("/settings");
}

export async function checkinsAction(formData: FormData) {
  await requireUser();
  store.updateCheckins({
    dailyEnabled: formData.get("daily") === "on",
    weeklyEnabled: formData.get("weekly") === "on",
    preferredTime: String(formData.get("preferredTime") ?? "") || null,
    preferredDay: String(formData.get("preferredDay") ?? "") || null,
    channels: (formData.getAll("channels").map(String) as Array<"app" | "whatsapp" | "email">).filter((c) => c !== "whatsapp"),
  });
  revalidatePath("/settings");
}

/* --------------------------------------------------- connections ---------- */

/** Connecting a channel IS the consent to be reached on it. Each is its own
    grant: one never implies another (PRD 8.7). */
export async function connectChannelAction(formData: FormData) {
  await requireUser();
  const key = String(formData.get("key") ?? "") as "whatsapp" | "email" | "googleCalendar";
  const value = String(formData.get("value") ?? "");
  if (!key) return;

  /* The calendar is the one connection whose consent lives on Google's
     screen, not in this form: LIVE sends the person there for the calendar
     scope alone, and the callback records the connection (PRD 8.7, two
     separate consents; the form tap is the first, Google's screen the second). */
  if (key === "googleCalendar" && calendarConfigured()) {
    redirect("/api/auth/google/calendar/start");
  }

  try {
    store.connectChannel(key, value);
  } catch {
    return; // invalid number or address; the form re-renders unchanged
  }
  revalidatePath("/me");
  revalidatePath("/home");
  revalidatePath("/rhythm");
}

export async function disconnectChannelAction(formData: FormData) {
  await requireUser();
  const key = String(formData.get("key") ?? "") as "whatsapp" | "email" | "googleCalendar";
  if (!key) return;
  store.disconnectChannel(key);
  revalidatePath("/me");
  revalidatePath("/home");
  revalidatePath("/rhythm");
}

/**
 * Item 27. The browser's checks are a courtesy; these are the ones that
 * decide, because a replayed action or a cleared `accept` attribute reaches
 * here with anything at all.
 */
export async function uploadIdAction(formData: FormData) {
  await requireUser();
  const file = formData.get("idFile");
  if (!(file instanceof File) || file.size === 0) {
    redirect(`/verify?error=${encodeURIComponent("Choose a photo of your ID to upload.")}`);
  }

  const why = rules.idUploadRejection({ type: file.type, size: file.size });
  if (why) redirect(`/verify?error=${encodeURIComponent(why)}`);

  /* The verification check is a check of the NAME and the DATE OF BIRTH
     on the document, so both are read at upload - typed from the photo
     here, read by the document reader in the shipped product. The browser
     requiring them is a courtesy; these are the checks that decide. */
  const nameOnId = String(formData.get("nameOnId") ?? "");
  const dobOnId = String(formData.get("dobOnId") ?? "");
  const nameProblem = rules.nameOnIdProblem(nameOnId);
  if (nameProblem) redirect(`/verify?error=${encodeURIComponent(nameProblem)}`);
  const band = rules.ageBandFromDob(dobOnId);
  if (!band)
    redirect(
      `/verify?error=${encodeURIComponent(
        "Enter the date of birth printed on your ID - Ally is only for people 18 or older."
      )}`
    );

  /* Metadata and the document's own words only. The bytes are never read
     and never stored - see store.submitVerification for why. */
  store.submitVerification({ type: file.type, size: file.size }, { name: nameOnId, dob: dobOnId });

  revalidatePath("/verify");
  revalidatePath("/settings");
  revalidatePath("/home");
  redirect("/verify?uploaded=1");
}

/**
 * The Profile tab's Edit page. Everything EXCEPT the name and the gender:
 * the name is what the ID verification check confirms (the document
 * outranks a typed field), and gender is the private attribute asked
 * once. Values that fail their rule are dropped here, not coerced - the
 * profile keeps what it had.
 */
export async function saveProfileDetailsAction(formData: FormData) {
  await requireUser();

  const text = (key: string): string => String(formData.get(key) ?? "").trim();
  const list = (key: string): string[] =>
    text(key)
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

  /* The two place fields come from the same validated list onboarding
     uses; anything else is ignored, keeping the previous value. */
  const place = (key: string): string | undefined => {
    const v = text(key);
    return v === "" || isRealPlace(v) ? v : undefined;
  };
  const spend = text("spendRupees");
  const spendRupees = spend === "" ? undefined : Number(spend.replace(/[^\d.]/g, ""));

  store.updateProfileDetails({
    profession: text("profession"),
    movedFrom: place("movedFrom"),
    nativePlace: place("nativePlace"),
    weekends: text("weekends"),
    passion: text("passion"),
    goals: text("goals"),
    eatingPreferences: list("eatingPreferences").join(" | "),
    neverSuggest: list("neverSuggest"),
    spendRupees,
    homeAreaName: text("homeAreaName"),
    anchorAreaName: text("anchorAreaName"),
  });

  revalidatePath("/profile");
  revalidatePath("/home");
  redirect("/profile?saved=1");
}

/** The Profile tab's "How Ally sees you", edited in place - the same way
 * the review screen works: type over the words that aren't you. */
export async function savePrivateSummaryAction(formData: FormData) {
  await requireUser();
  const text = String(formData.get("summaryPrivate") ?? "");
  store.setPrivateSummary(text);
  revalidatePath("/profile");
  revalidatePath("/home");
  redirect("/profile?saved=1");
}

export async function submitVerificationAction() {
  await requireUser();
  store.submitVerification();
  revalidatePath("/verify");
  revalidatePath("/me");
  revalidatePath("/home");
  revalidatePath("/moderator");
}

/* -------------------------------------------------------------- moderator -- */

export async function decideCaseAction(formData: FormData) {
  /* The /moderator layout gates the RENDER. An action is a separate entry
     point that any signed-in person can reach, so the role is checked here
     too - this one removes accounts and resets Lanterns (item 22). */
  const { role } = await requireUser();
  if (!rules.mayUseModeratorConsole(role)) return;

  const caseId = String(formData.get("caseId") ?? "");
  const action = String(formData.get("action") ?? "no_action");
  const rationale = String(formData.get("rationale") ?? "Reviewed.");
  if (!caseId) return;
  store.decideCase(caseId, action, rationale);
  revalidatePath("/moderator");
  revalidatePath("/me/reports");
  redirect("/moderator");
}

/* ------------------------------------------------------------------ demo --- */

export async function resetDemoAction() {
  store.resetStore();
  revalidatePath("/", "layout");
  redirect("/home");
}
