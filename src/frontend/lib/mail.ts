/* The stubbed mail transport.
 *
 * In the architecture of record a confirmation email is a BullMQ job handed to
 * a transactional provider in ap-south-1 (HLD section 7). Here the message
 * lands in an in-process outbox rendered at /dev/mail, so the confirmation
 * step is demonstrable with no provider keys and nothing leaving the machine
 * (ADR-0002). Same input and output shape as the real call, so swapping the
 * body of this function is the whole change.
 */

import { db, dayCount, currentUser, rhythm, rhythmDays, requestById, userById } from "./store.ts";

export const SATISFACTION_DAYS = [30, 60, 90] as const;

/** The satisfaction check-in emails, sent at day 30, 60 and 90 after arrival.
 *  Idempotent: for every checkpoint day the person has reached, if they have
 *  not rated that day yet and no email for it is already in the outbox, one
 *  goes out now. Called when the Reports tab renders. */
export function ensureSatisfactionEmails(): void {
  const me = currentUser();
  if (!me.email || !me.arrivedOn) return;
  const ck = db().checkins.find((c) => c.userId === me.id);
  const pref = ck?.preferredDay ?? null;
  const todayKey = dateKeyOf(new Date());
  for (const day of SATISFACTION_DAYS) {
    /* The check-in waits for the first preferred day on or after the
       checkpoint date - a Friday day-30 with a weekend preference goes out
       on Saturday; a Thursday day-30 with a Wednesday preference goes out
       the following Wednesday. */
    const due = dateKeyOf(scheduledCheckinDate(me.arrivedOn, day, pref));
    if (todayKey < due) continue;
    const answered = db().surveys.some(
      (s) => s.userId === me.id && s.instrument === "satisfaction" && s.dayIndex === day,
    );
    if (answered) continue;
    const alreadySent = db().outbox.some(
      (m) => m.to === me.email && m.subject.includes(`(day ${day})`),
    );
    if (alreadySent) continue;
    sendSatisfactionEmail(me.email, day, `/satisfaction?day=${day}`, recentRhythmNotes());
  }
}

/* ------------------------------------------------- rhythm follow-up emails -- */

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** After a rhythm slot's end time has passed, one email asks whether the
 *  person made it. The link opens the in-app answer page; the answer is
 *  stored as the day's mark and drives the rhythm report. */
export function sendRhythmFollowupEmail(to: string, title: string, date: string, link: string): void {
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: `Did you make it? ${title} (${date})`,
    body:
      `Your rhythm had "${title}" on ${date}. Did you do it? One tap answers, ` +
      "and the rhythm report on your Reports tab is built from your answers. " +
      "If this email does not apply to you, ignore it and the day stays unmarked.",
    link,
    sentAt: new Date().toISOString(),
  });
}

/** Idempotent: for every slot's most recent occurrence whose end time has
 *  passed, if the day is not marked yet and no follow-up for that slot and
 *  date is already in the outbox, send one. Called when the Rhythm and
 *  Reports tabs render. */
export function ensureRhythmFollowupEmails(): void {
  const me = currentUser();
  if (!me.email) return;
  const now = new Date();
  for (const s of rhythm()) {
    /* The most recent day (today or earlier) on this slot's weekday. */
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    while (d.getDay() !== s.weekday) d.setDate(d.getDate() - 1);
    const key = dateKey(d);
    /* A slot added after that day does not count for it. */
    if (dateKey(new Date(s.createdAt)) > key) continue;
    /* Only once the slot's end time has passed. */
    const [eh, em] = s.endTime.split(":").map(Number);
    const end = new Date(d);
    end.setHours(eh, em, 0, 0);
    if (now < end) continue;
    const marked = db().rhythmMarks.some((m) => m.slotId === s.id && m.date === key);
    if (marked) continue;
    const alreadySent = db().outbox.some(
      (m) => m.to === me.email && m.subject.includes(s.title) && m.subject.includes(`(${key})`),
    );
    if (alreadySent) continue;
    sendRhythmFollowupEmail(me.email, s.title, key, `/rhythm/ask?slot=${encodeURIComponent(s.id)}&date=${key}`);
  }
}

/* ------------------------------------------------- daily check-in email -- */

/** PM 2026-12-23: the daily check-in email goes to the signup email, at the
 *  exact time the person configured on the settings screen
 *  (checkins.preferredTime, "HH:MM"), once per day. */
export function sendCheckinEmail(to: string, dateKey: string): void {
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: "Ally check-in",
    body:
      `How are you feeling right now? Reply in your own words, and Ally will suggest one thing that fits the mood. (checkin ${dateKey})`,
    link: "/home",
    sentAt: new Date().toISOString(),
  });
}

/** Sends today's check-in email if the configured time has arrived and no
 *  check-in for today is in the outbox yet. Idempotent per day. Called when
 *  the Rhythm and Reports tabs render. */
export function ensureCheckinEmails(): void {
  const me = currentUser();
  if (!me.email) return;
  const ck = db().checkins.find((c) => c.userId === me.id);
  if (!ck || !ck.dailyEnabled || !ck.preferredTime) return;
  if (!ck.channels.includes("email")) return;
  if (ck.pausedUntil && dateKeyOf(new Date(ck.pausedUntil)) >= dateKeyOf(new Date())) return;
  const now = new Date();
  const [th, tm] = ck.preferredTime.split(":").map(Number);
  const due = new Date(now);
  due.setHours(th, tm, 0, 0);
  if (now < due) return;
  const key = dateKeyOf(now);
  const alreadySent = db().outbox.some(
    (m) => m.to === me.email && m.subject === "Ally check-in" && m.body.includes(`(checkin ${key})`),
  );
  if (alreadySent) return;
  sendCheckinEmail(me.email, key);
}

/* ------------------------------------------------- rhythm start reminders -- */

/** PM 2026-12-23: a reminder email goes out 30 minutes before a rhythm
 *  slot starts. Subject "Your Rhythm"; the body names the rhythm and says
 *  it is about to start at its time. */
export const RHYTHM_REMINDER_MINUTES = 30;

export function sendRhythmReminderEmail(to: string, slotId: string, title: string, startTime: string, dateKey: string): void {
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: "Your Rhythm",
    body:
      `"${title}" About to Start at ${startTime} (${dateKey}). ` +
      `This is your reminder, ${RHYTHM_REMINDER_MINUTES} minutes before the rhythm begins. ` +
      `(slot ${slotId})`,
    link: "/rhythm",
    sentAt: new Date().toISOString(),
  });
}

/** Sends the 30-minutes-before reminder for every active rhythm slot whose
 *  start time today is still ahead but within the reminder window.
 *  Idempotent per slot per day via the outbox. Called when the Rhythm tab
 *  (and Reports) renders. */
export function ensureRhythmReminderEmails(): void {
  const me = currentUser();
  if (!me.email) return;
  const now = new Date();
  const key = dateKeyOf(now);
  for (const s of rhythm()) {
    if (now.getDay() !== s.weekday) continue;
    const [sh, sm] = s.startTime.split(":").map(Number);
    const start = new Date(now);
    start.setHours(sh, sm, 0, 0);
    const remindAt = new Date(start.getTime() - RHYTHM_REMINDER_MINUTES * 60_000);
    if (now < remindAt || now >= start) continue;
    const alreadySent = db().outbox.some(
      (m) => m.to === me.email && m.subject === "Your Rhythm"
        && m.body.includes(`slot ${s.id}`) && m.body.includes(`(${key})`),
    );
    if (alreadySent) continue;
    sendRhythmReminderEmail(me.email, s.id, s.title, s.startTime, key);
  }
}

/* ------------------------------------------------- question emails to locals -- */

/** The email a notified local gets: Ally's one-line AI summary of what the
 *  newcomer is looking for, and the link to reply from. */
export function sendLocalQuestionEmail(to: string, summary: string, question: string, link: string): void {
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: "A newcomer near you asked something",
    body:
      `${summary}\n\nTheir question: "${question}"\n\n` +
      "Open Ally to reply - your answer goes straight to them. If you'd rather not answer, ignore this.",
    link,
    sentAt: new Date().toISOString(),
  });
}

/** Email every local notified for a request, once per local per request.
 *  Idempotent: a local already emailed about this request is skipped, so
 *  re-rendering the map never re-sends. Called when the locals map renders. */
export function emailNotifiedLocals(requestId: string): void {
  const req = requestById(requestId);
  if (!req) return;
  const summary = req.summary ?? req.questionText;
  const link = `/chats#q-${req.id}`;
  for (const n of db().notifications.filter((x) => x.requestId === requestId)) {
    const helper = userById(n.helperId);
    if (!helper?.email) continue;
    const already = db().outbox.some(
      (m) => m.to === helper.email && m.subject === "A newcomer near you asked something" && m.link === link,
    );
    if (already) continue;
    sendLocalQuestionEmail(helper.email, summary, req.questionText, link);
  }
}

export function sendConfirmationEmail(to: string, link: string): void {
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: "Confirm your email for Ally",
    body:
      "Welcome to Ally. Confirm this address to finish setting up your account. " +
      "The link works for 48 hours. If you didn't sign up, ignore this and nothing happens.",
    link,
    sentAt: new Date().toISOString(),
  });
}

/** The satisfaction check-in email, sent at day 30, 60 and 90 after arrival -
 *  on the person's preferred day on or after the checkpoint date (see
 *  scheduledCheckinDate). The link opens the in-app rating page; the score the
 *  person picks there is captured against that day and shown on the Reports
 *  tab. The body also asks, in plain words, about any rhythm slots that fell in
 *  the last few days ("how did it go?"). The WhatsApp variant is the same
 *  message on the other channel and is not built yet. */
export function sendSatisfactionEmail(to: string, dayIndex: 30 | 60 | 90, link: string, rhythmNotes: string[] = []): void {
  const rhythmPart = rhythmNotes.length > 0
    ? "\n\nAnd about your rhythm lately: " + rhythmNotes.join(" ") + "\n"
    : "";
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: `How is Ally working for you? (day ${dayIndex})`,
    body:
      `You have been in your new city for ${dayIndex} days. ` +
      "How satisfied are you with Ally so far? Rate it from 1 to 5 here - it takes a tap " +
      "and your latest rating is shown on your Reports tab." + rhythmPart +
      " If this email does not apply to you, ignore it and nothing happens.",
    link,
    sentAt: new Date().toISOString(),
  });
}

function dateKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The date a checkpoint's check-in email is scheduled for: the arrival date
 *  plus the checkpoint, moved forward to the first preferred day on or
 *  after it. "weekend" → next Saturday/Sunday; a weekday number → next such
 *  weekday; "any"/unset → the checkpoint date itself. Question emails to
 *  LOCALS are not scheduled - they go out the moment a question is posted. */
export function scheduledCheckinDate(arrivedOnISO: string, dayIndex: number, pref: string[] | null): Date {
  const d = new Date(arrivedOnISO);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + dayIndex);
  /* PM 2026-12-27: pref is a LIST of weekday keys now (multi-select day
     dropdown). "weekend" maps to Sunday+Saturday. Empty/null means the
     checkpoint date itself. Otherwise the first preferred weekday on or
     after the checkpoint wins. */
  const wanted = new Set<string>();
  for (const p of pref ?? []) {
    if (p === "weekend") { wanted.add("0"); wanted.add("6"); }
    else if (/^\d$/.test(p)) wanted.add(p);
  }
  if (wanted.size === 0) return d;
  for (let i = 0; i < 7; i++) {
    if (wanted.has(String(d.getDay()))) return d;
    d.setDate(d.getDate() + 1);
  }
  return d;
}

/** Plain-language "how did it go?" lines about rhythm slots that fell in the
 *  last seven days, for the check-in email. */
function recentRhythmNotes(): string[] {
  const notes: string[] = [];
  for (const d of rhythmDays(0)) {
    for (const o of d.occurrences) {
      if (o.outcome === null) {
        notes.push(`Your "${o.title}" ${d.isToday ? "today" : "on " + d.date} - how did it go?`);
      }
    }
  }
  return notes.slice(0, 3);
}
