/* The stubbed mail transport.
 *
 * In the architecture of record a confirmation email is a BullMQ job handed to
 * a transactional provider in ap-south-1 (HLD section 7). Here the message
 * lands in an in-process outbox rendered at /dev/mail, so the confirmation
 * step is demonstrable with no provider keys and nothing leaving the machine
 * (ADR-0002). Same input and output shape as the real call, so swapping the
 * body of this function is the whole change.
 */

import { db } from "./store.ts";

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
