/* Spelling correction for the person's own typed words (PM request
   2026-12-03: "A free evening for you is a tome to catchup with friend.
   Food-wise, you love Biryani and cholde bathure." showed her typos back
   to her). The correction is deterministic and conservative: a curated
   dictionary of common typos, applied word by word with the case kept;
   everything the dictionary does not know stays exactly as the person
   typed it. The model proposes, the rules decide - here the rules are a
   list, so nothing is ever over-corrected by guesswork. */

/* Multi-word fixes first: a phrase can carry a fix no single word can
   ("catchup with friend" -> "catch up with friends"). */
const PHRASES: [RegExp, string][] = [
  [/\bcatchup with friend\b/gi, "catch up with friends"],
  [/\bcatch up with friend\b/gi, "catch up with friends"],
  [/\bwith friend\b/gi, "with friends"],
];

/* One-word typos. Keyed lowercase, matched on word boundaries, applied
   with the original word's case (a capitalized typo stays capitalized). */
const WORDS: Record<string, string> = {
  tome: "time",
  catchup: "catch up",
  freind: "friend",
  freinds: "friends",
  cholde: "chhole",
  bathure: "bhature",
  bathura: "bhatura",
  batura: "bhatura",
  biriani: "biryani",
  biriyani: "biryani",
  panner: "paneer",
  idali: "idli",
  iddli: "idli",
  sambar: "sambhar",
  recieve: "receive",
  recieved: "received",
  definately: "definitely",
  becuase: "because",
  accomodation: "accommodation",
  wich: "which",
  teh: "the",
  adn: "and",
  restaraunt: "restaurant",
  resturant: "restaurant",
};

/** The same word, in the case the person used. */
function matchCase(was: string, fix: string): string {
  if (/^[A-Z]/.test(was)) return fix.charAt(0).toUpperCase() + fix.slice(1);
  return fix;
}

/** The person's typed text, common typos corrected, case preserved. */
export function correctSpelling(text: string): string {
  let out = text;
  for (const [re, fix] of PHRASES)
    out = out.replace(re, (m) => (/^[A-Z]/.test(m) ? matchCase(m, fix) : fix));
  out = out.replace(/\b[\w']+\b/g, (w) => {
    const fix = WORDS[w.toLowerCase()];
    return fix ? matchCase(w, fix) : w;
  });
  return out;
}
