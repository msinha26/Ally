/* The stubbed mail transport.
 *
 * In the architecture of record a confirmation email is a BullMQ job handed to
 * a transactional provider in ap-south-1 (HLD section 7). Here the message
 * lands in an in-process outbox rendered at /dev/mail, so the confirmation
 * step is demonstrable with no provider keys and nothing leaving the machine
 * (ADR-0002). Same input and output shape as the real call, so swapping the
 * body of this function is the whole change.
 */

import { db, dayCount, currentUser, rhythm, requestById, userById } from "./store.ts";

export const SATISFACTION_DAYS = [30, 60, 90] as const;

/** The satisfaction check-in emails, sent at day 30, 60 and 90 after arrival.
 *  Idempotent: for every checkpoint day the person has reached, if they have
 *  not rated that day yet and no email for it is already in the outbox, one
 *  goes out now. Called when the Reports tab renders. */
export function ensureSatisfactionEmails(): void {
  const me = currentUser();
  if (!me.email) return;
  const d = dayCount();
  for (const day of SATISFACTION_DAYS) {
    if (d < day) continue;
    const answered = db().surveys.some(
      (s) => s.userId === me.id && s.instrument === "satisfaction" && s.dayIndex === day,
    );
    if (answered) continue;
    const alreadySent = db().outbox.some(
      (m) => m.to === me.email && m.subject.includes(`(day ${day})`),
    );
    if (alreadySent) continue;
    sendSatisfactionEmail(me.email, day, `/satisfaction?day=${day}`);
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
      "Open Ally to reply — your answer goes straight to them. If you'd rather not answer, ignore this.",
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

/** The satisfaction check-in email, sent at day 30, 60 and 90 after arrival.
 *  The link opens the in-app rating page; the score the person picks there
 *  is captured against that day and shown on the Reports tab. The WhatsApp
 *  variant is the same message on the other channel and is not built yet. */
export function sendSatisfactionEmail(to: string, dayIndex: 30 | 60 | 90, link: string): void {
  db().outbox.push({
    id: `mail-${db().outbox.length + 1}`,
    to,
    subject: `How is Ally working for you? (day ${dayIndex})`,
    body:
      `You have been in your new city for ${dayIndex} days. ` +
      "How satisfied are you with Ally so far? Rate it from 1 to 5 here - it takes a tap " +
      "and your latest rating is shown on your Reports tab. " +
      "If this email does not apply to you, ignore it and nothing happens.",
    link,
    sentAt: new Date().toISOString(),
  });
}
