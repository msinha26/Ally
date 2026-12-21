/* The guided answer box's caret arithmetic, lifted out of the page so it can
   actually be run by a test.

   PM 2026-12-14, verbatim: "ENSURE THAT USER CANT DELETE / EDIT ANY OF THE
   SENTENCE STARTERS GIVEN MY SYSTEM. HE CAN ONLY DELETE OR EDIT TEXT THAT HE
   ENTERED AFTER 3 DOTS ..."

   Two functions serve that rule. `keepsStarters` decides whether an edit is
   allowed at all; `clampCaret` decides where the caret may rest when it is
   refused. Both match starters by CONTENT, never by line index - a blank
   separator line (PM 2026-12-18) and a spoken transcript each land as their
   own line and shift every later line down, so the Nth line of the box is
   not the Nth starter and never was. */

/** The starter that owns the head of `line`, if any. Starters are numbered,
 *  so at most one can prefix a given line; the longest wins regardless. */
function starterOf(line: string, starters: readonly string[]): string | undefined {
  let found: string | undefined;
  for (const pre of starters) {
    if (line.startsWith(pre) && (found === undefined || pre.length > found.length)) found = pre;
  }
  return found;
}

/** True when every revealed starter is still sitting at the head of some
 *  line, exactly - which is the whole of what the person may not change. */
export function keepsStarters(next: string, starters: readonly string[]): boolean {
  const lines = next.split("\n");
  return starters.every((pre) => lines.some((l) => l.startsWith(pre)));
}

/** Where the caret may sit in `text`: anywhere the person owns, never inside
 *  one of Ally's starters. A caret inside a starter is pushed forward to the
 *  first character after its three dots, so a held-down Backspace rests there
 *  instead of fighting the guard.
 *
 *  `pos` must be an offset into `text` itself. Feeding it an offset taken
 *  after an edit, against the string from before one, puts the floor on the
 *  wrong line - see guided-caret.test.ts. */
export function clampCaret(text: string, pos: number, starters: readonly string[]): number {
  const lines = text.split("\n");
  let at = 0;
  for (const line of lines) {
    const end = at + line.length;
    if (pos <= end) {
      const pre = starterOf(line, starters);
      /* No starter on this line - a blank separator, a spoken transcript, or
         a line past the last one revealed - and the whole line is theirs. */
      const floor = pre ? Math.min(at + pre.length, end) : at;
      return Math.max(Math.max(pos, 0), floor);
    }
    at = end + 1;
  }
  return text.length;
}
