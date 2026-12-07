/* When something happened, said two ways.
 *
 * PM 2026-12-07: the Home history showed six questions, every one of them
 * "just now", so they could not be told apart - which is what prompted
 * "Every question which is not the last question should be listed here
 * with creation and updation date". A relative stamp alone is useless the
 * moment two things happen in the same hour.
 *
 * India only (ADR-0002, constitution rule 10), so the timezone is fixed
 * rather than read from the browser: a server-rendered stamp and a
 * client-rendered one must agree or React replaces the DOM on hydration.
 */

const FMT = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  hour12: true, timeZone: "Asia/Kolkata",
});

/** "7 Dec, 3:42 pm" — exact, and the same on the server and the client. */
export function stamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return FMT.format(d).replace(/\s?([ap])\.?m\.?/i, (_, p: string) => ` ${p.toLowerCase()}m`);
}

/** "just now", "3 hours ago", "yesterday", "12 days ago". */
export function relative(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) {
    const hrs = Math.floor((Date.now() - t) / 3_600_000);
    return hrs <= 1 ? "just now" : `${hrs} hours ago`;
  }
  return days === 1 ? "yesterday" : `${days} days ago`;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Friday". One list, so a day is spelled the same on every screen. */
export function weekdayNameOf(n: number): string {
  return DAYS[n] ?? "";
}
