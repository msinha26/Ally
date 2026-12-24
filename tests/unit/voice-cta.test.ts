import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/* PM instruction 2026-12-09, verbatim: "Remove this CTA that I have
   attached from all the screens. Only in Tell Me About Yourself, we
   will have the mic option. And when the user speaks in mic, his text
   will be converted to speech and populated in the Tell Me About
   Yourself text box, just the way the user has spoken. Only after the
   user stops speaking and when he presses the Next button, AI will
   analyze the data that user has shared and then show the profile
   screen with the data or information about the user in natural
   language. And the profile section will also comprise of summary. The
   user can review and then say it is okay, and then the data gets
   saved in the profile."

   These pins hold the whole instruction: the CTA gone from every
   screen, the mic on Tell Me About Yourself alone, the transcript in
   the answer box verbatim, the analysis at Next, and the profile
   screen with its summary saved only after the person says it is okay.
   Comments are stripped before string checks, so the comments that
   quote the PM never trip a pin. */

const FRONTEND = join(import.meta.dirname, "..", "..", "src", "frontend");
const page = readFileSync(join(FRONTEND, "app/onboarding/page.tsx"), "utf8");
const bare = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });

test("the \"Prefer to talk? Talk it through with Ally\" CTA is gone from every screen", () => {
  const screens = walk(join(FRONTEND, "app")).filter((f) => f.endsWith(".tsx"));
  const offenders = screens.filter((f) => bare(readFileSync(f, "utf8")).includes("Prefer to talk"));
  if (offenders.length > 0)
    throw new Error("the CTA still renders on: " + offenders.join(", "));
});

test("the mic exists on Tell Me About Yourself and on the chat list's Create screen - nowhere else", () => {
  /* CHANGED (PM, create-chat flow): the mic is a second home on /chats/new,
     where the person speaks what they are looking for. Every other screen
     stays mic-free. */
  const users = walk(join(FRONTEND, "app"))
    .filter((f) => f.endsWith(".tsx"))
    .filter((f) => bare(readFileSync(f, "utf8")).includes("<MicButton"));
  const allowed = [join("onboarding", "page.tsx"), join("chats", "new", "CreateChatForm.tsx")];
  if (users.length !== 2 || !users.every((u) => allowed.some((a) => u.endsWith(a))))
    throw new Error("the mic must appear on onboarding and /chats/new only, found: " + users.join(", "));
  const micUses = (bare(page).match(/<MicButton/g) ?? []).length;
  if (micUses !== 1)
    throw new Error(`exactly one mic on the onboarding page, found ${micUses}`);
  if (!/q\.key === "about_you" && \(\s*<MicButton/.test(page))
    throw new Error("the mic must be guarded by q.key === \"about_you\" - Tell Me About Yourself is its only home");
});

test("the spoken words land in the answer box, just the way the user has spoken", () => {
  if (!/onTranscript=\{\(text\) =>/.test(page))
    throw new Error("the mic's transcript must be handed straight into the answer state");
  /* CHANGED 2026-12-10: the join is a NEWLINE, not a space. PM rule,
     verbatim: "If the user adds or speaks anything new using the mic
     again, those texts will be added below." One row per mic press - a
     transcript carries no punctuation to split on, so the row break is
     where the person actually stopped speaking. What this pin has always
     defended is unchanged: the transcript goes in verbatim, and whatever
     was already in the box is joined, never discarded. */
  if (!/setDraft\(\(d\) => \(d\.trim\(\) \? `\$\{d\.trim\(\)\}\\n\$\{text\}` : text\)\)/.test(page))
    throw new Error("the transcript must populate the Tell Me About Yourself text box verbatim, each burst on its own row below what was typed");
});

test("the analysis runs at Next, not live: the answer is judged only when the person moves on", () => {
  /* The Next button is the only committer. The pin asserts that behaviour, not
     one exact spelling: commit(null) for an empty optional answer is the skip
     machinery retained by the 2026-12-09 "no Skip button" rule, so the handler
     reads commit(current.trim() === "" && !q.mandatory ? null : current.trim()).
     What must never change is that Next, and nothing live, hands the trimmed
     answer to commit. */
  /* PM 2026-12-24: the handler is now a block (history-aware Next) - what
     must not change is that it commits the trimmed answer, never null. */
  const btn = bare(page).slice(bare(page).indexOf('disabled={!canContinue'));
  if (!/commit\(current\.trim\(\)\)/.test(btn) || /commit\(null\)|commit\(current\.trim\(\) === ""/.test(btn))
    throw new Error("the Next button must commit the trimmed answer for analysis, never null");
  if (/onChange=\{[^}]*commit\(/.test(bare(page)))
    throw new Error("the answer must be judged at Next only, never live as the person types");
  if (!bare(page).includes("clarifyAnswer"))
    throw new Error("the committed answer is read by the AI review, the only reader of an answer");
});

test("Next leads to the profile screen: natural language, summary, and save only on okay", () => {
  if (!bare(page).includes("/onboarding/review?a="))
    throw new Error("finishing the questions must run to the review (the profile screen)");
  const review = bare(readFileSync(join(FRONTEND, "app/onboarding/review/ReviewForm.tsx"), "utf8"));
  if (!review.includes('"/api/summarize"'))
    throw new Error("the profile screen must have the AI write the profile in natural language");
  if (!review.includes("summaryPublic"))
    throw new Error("the profile section must comprise the summary too");
  if (!review.includes("Looks right"))
    throw new Error("the profile saves only when the user reviews and says it is okay");
  if (!review.includes('"/api/onboarding/complete"'))
    throw new Error("the okay is what saves the data into the profile");
});

test("the PM instruction is quoted verbatim at the changed site", () => {
  if (!page.includes("Remove this CTA that I have"))
    throw new Error("the verbatim PM instruction is missing from the onboarding screen");
});
