/* Prompt composition (PRD 12.3, 12.6): every prompt file carries the seven
 * parts in order, and composes the shared guardrail and voice blocks. The
 * spec's rule, made a test: "a prompt file that does not compose both
 * blocks fails a unit test."
 *
 * Run: node --test tests/unit/prompts.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  CLARIFYER_PROMPT, PROFILE_WRITER_PROMPT, REPLY_ASSESSOR_PROMPT, GUARDRAILS_FILE, PROMPT_PARTS, VOICE_FILE, composeSystemPrompt,
} from "../../src/frontend/lib/prompts/compose.ts";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../../src/frontend/lib/prompts");

describe("the versioned prompt file", () => {
  const template = readFileSync(join(ROOT, CLARIFYER_PROMPT), "utf8");

  test("carries the PRD 12.3 parts, in order", () => {
    /* Role and Goal are in the file's own headers; Guardrails and Voice
       arrive as composed placeholders, so they are checked in the composed
       form below. */
    for (const part of PROMPT_PARTS) {
      if (part === "Guardrails") assert.ok(template.includes(`{{${GUARDRAILS_FILE}}}`));
      else if (part === "Voice") assert.ok(template.includes(`{{${VOICE_FILE}}}`));
      else assert.match(template, new RegExp(`## ${part}\\b`));
    }
    /* The order is the contract, not just the presence. */
    const idx = (s: string) => template.indexOf(s);
    assert.ok(idx("## Role") < idx("## Goal"));
    assert.ok(idx("## Goal") < idx("## Instructions"));
    assert.ok(idx("## Instructions") < idx("## Constraints"));
    assert.ok(idx("## Constraints") < idx(`{{${GUARDRAILS_FILE}}}`));
    assert.ok(idx(`{{${GUARDRAILS_FILE}}}`) < idx(`{{${VOICE_FILE}}}`));
    assert.ok(idx(`{{${VOICE_FILE}}}`) < idx("## Examples"));
    assert.ok(idx("## Examples") < idx("## Output structure"));
  });

  test("never claims a city - Ally serves newcomers and the already-settled, anywhere", () => {
    assert.ok(!/Bengaluru|Bangalore/.test(template));
    assert.match(template, /people who already live\s+there/);
  });

  test("the Role states the full purpose (v5)", () => {
    assert.match(template, /feel\s+at home within about 90 days/);
    assert.match(template, /not a curation platform/);
    assert.match(template, /personalized\s+recommendations suited to their taste/);
    assert.match(template, /connect them\s+with verified locals/);
    /* Rich profiles are required of BOTH sides: matching runs on it. */
    assert.match(template, /an\s+equally rich profile for a newcomer AND for a local/);
    /* The reading's own reason to exist. */
    assert.match(template, /a vague or\s+incomplete answer still ends in a rich profile/);
  });

  test("output structure names the distress flag", () => {
    assert.match(template, /distress: boolean/);
  });

  test("the screen rule is in the live version (v4 rule, tightened in v7)", () => {
    assert.match(template, /Questions Ally may ask next/);
    assert.match(template, /The bar is SAID, not likely/);
    assert.match(template, /Never name a\s+mandatory question/);
    assert.match(template, /Never name the private or preference questions/);
    assert.match(template, /When you are not CERTAIN the answer already covered it/);
    assert.match(template, /skip_questions/);
  });

  test("the no-repeat rule is in the live version (v3 rule, carried into v4)", () => {
    assert.match(template, /NO REPEATS: the follow-up may not chase a detail the person has/);
    assert.match(template, /Each detail is probed at\s+most once\./);
    assert.match(template, /Rephrasing counts as repeating/);
    assert.match(template, /probed at\s+most once/);
  });

  test("the no-contradiction rule is in the live version (v2 rule, carried into v3)", () => {
    assert.match(template, /must not CONTRADICT it and must not ask what it already/);
    assert.match(template, /staying with friends, you never ask who/);
    assert.match(template, /living in the city for a while, you never ask whether/);
    assert.match(template, /What the person has already told Ally/);
  });

  test("the version history is intact (PRD 12.8)", () => {
    /* The versioned history: each version still exists, and each carries
       only the rules it had - that is what makes a version a version. */
    const v1 = readFileSync(join(ROOT, "onboarding-clarifier.v1.md"), "utf8");
    const v2 = readFileSync(join(ROOT, "onboarding-clarifier.v2.md"), "utf8");
    const v3 = readFileSync(join(ROOT, "onboarding-clarifier.v3.md"), "utf8");
    const v4 = readFileSync(join(ROOT, "onboarding-clarifier.v4.md"), "utf8");
    const v5 = readFileSync(join(ROOT, "onboarding-clarifier.v5.md"), "utf8");
    assert.ok(!/CONTRADICT/.test(v1));
    assert.ok(v2.includes("CONTRADICT"));
    assert.ok(!/NO REPEATS/.test(v2));
    assert.ok(v3.includes("NO REPEATS"));
    assert.ok(!/skip_questions/.test(v3));
    assert.ok(v4.includes("skip_questions"));
    assert.ok(!/90 days/.test(v4));
    assert.ok(v5.includes("90 days"));
    assert.ok(!/v6/.test(v5));
    const v6 = readFileSync(join(ROOT, "onboarding-clarifier.v6.md"), "utf8");
    assert.ok(!/The bar is SAID/.test(v6), "v6 predates the v7 tightening");
    assert.ok(!/Never name the private or preference questions/.test(v6));
    const v7 = readFileSync(join(ROOT, "onboarding-clarifier.v7.md"), "utf8");
    assert.ok(v7.includes("The bar is SAID, not likely"));
    assert.ok(v7.includes("Never name the private or preference questions"));
    assert.ok(!/ANSWERED IN A FEW TYPED WORDS/.test(v7), "v7 predates the v8 wording rule");
    const v8 = readFileSync(join(ROOT, "onboarding-clarifier.v8.md"), "utf8");
    assert.ok(v8.includes("ANSWERED IN A FEW TYPED WORDS"));
    assert.ok(v8.includes('never say "pick all that fit"'));
    assert.ok(!/moved_reason/.test(v8), "v8 predates the v9 stated-move-reason rule");
    const v9 = readFileSync(join(ROOT, "onboarding-clarifier.v9.md"), "utf8");
    assert.ok(v9.includes("ANSWERED IN A FEW TYPED WORDS"), "v9 carries every v8 rule");
    assert.ok(v9.includes("moved_reason"), "v9 adds the stated-move-reason rule");
    assert.ok(v9.includes("skip_questions\":[\"moved_reason\",\"moved_with\"]"), "the v9 example skips both");
    assert.ok(!/weekends/.test(v9), "v9 predates the v10 stated-habit rule");
    const v10 = readFileSync(join(ROOT, "onboarding-clarifier.v10.md"), "utf8");
    assert.ok(v10.includes("ANSWERED IN A FEW TYPED WORDS"), "v10 carries every v8 rule");
    assert.ok(v10.includes("moved_reason"), "v10 carries the v9 move-reason rule");
    assert.ok(v10.includes("A stated habit answers the habit questions"), "v10 adds the stated-habit rule");
    assert.ok(v10.includes("skip_questions\":[\"weekends\"]"), "the v10 example skips weekends alone");
    assert.ok(!/marital_status/.test(v10), "v10 predates the v11 spouse-says-marital rule");
    const v11 = readFileSync(join(ROOT, "onboarding-clarifier.v11.md"), "utf8");
    assert.ok(v11.includes("ANSWERED IN A FEW TYPED WORDS"), "v11 carries every v8 rule");
    assert.ok(v11.includes("A stated habit answers the habit questions"), "v11 carries the v10 habit rule");
    assert.ok(v11.includes("A spouse named in the person's own words SAID the marital status"), "v11 adds the spouse-says-marital rule");
    assert.ok(v11.includes("skip_questions\":[\"moved_reason\",\"moved_with\",\"marital_status\"]"), "the v11 example skips all three");
    assert.ok(v11.includes("\"marital_status\":\"Married\""), "the v11 example pins the value with the skip");
    assert.ok(!/native_place/.test(v11), "v11 predates the v12 stated-origin rule");
    const v12 = readFileSync(join(ROOT, "onboarding-clarifier.v12.md"), "utf8");
    assert.ok(v12.includes("ANSWERED IN A FEW TYPED WORDS"), "v12 carries every v8 rule");
    assert.ok(v12.includes("A stated habit answers the habit questions"), "v12 carries the v10 habit rule");
    assert.ok(v12.includes("A spouse named in the person's own words SAID the marital status"), "v12 carries the v11 spouse rule");
    assert.ok(v12.includes("An origin stated in the person's own words SAID the native place"), "v12 adds the stated-origin rule");
    assert.ok(v12.includes('skip_questions":["native_place"]'), "the v12 example skips the native place question");
    assert.ok(v12.includes('"native_place":"Lucknow"'), "the v12 example pins the value with the skip");
    assert.ok(!/"passion":"baking"/.test(v12), "v12 predates the v13 stated-passion rule");
    const v13 = readFileSync(join(ROOT, "onboarding-clarifier.v13.md"), "utf8");
    assert.ok(v13.includes("ANSWERED IN A FEW TYPED WORDS"), "v13 carries every v8 rule");
    assert.ok(v13.includes("A stated habit answers the habit questions"), "v13 carries the v10 habit rule");
    assert.ok(v13.includes("A spouse named in the person's own words SAID the marital status"), "v13 carries the v11 spouse rule");
    assert.ok(v13.includes("An origin stated in the person's own words SAID the native place"), "v13 carries the v12 origin rule");
    assert.ok(v13.includes("A passion stated in the person's own words SAID the passion"), "v13 adds the stated-passion rule");
    assert.ok(v13.includes('skip_questions":["native_place","passion"]'), "the v13 example skips both");
    assert.ok(v13.includes('"passion":"baking"'), "the v13 example pins the passion with the skip");
    assert.ok(!/"gender":"Woman"/.test(v13), "v13 predates the v14 stated-gender exception");
    const v14 = readFileSync(join(ROOT, "onboarding-clarifier.v14.md"), "utf8");
    assert.ok(v14.includes("ANSWERED IN A FEW TYPED WORDS"), "v14 carries every v8 rule");
    assert.ok(v14.includes("A spouse named in the person's own words SAID the marital status"), "v14 carries the v11 spouse rule");
    assert.ok(v14.includes("An origin stated in the person's own words SAID the native place"), "v14 carries the v12 origin rule");
    assert.ok(v14.includes("A passion stated in the person's own words SAID the passion"), "v14 carries the v13 passion rule");
    assert.ok(v14.includes("A gender stated in the person's own words SAID the gender"), "v14 adds the stated-gender exception");
    assert.ok(v14.includes('skip_questions":["gender"]'), "the v14 example skips the gender question");
    assert.ok(v14.includes('"gender":"Woman"'), "the v14 example pins the value with the skip");
    assert.ok(!v14.includes("how to address you,"), "the v7 ban no longer lists gender among the never-skippable");
    assert.ok(!/helper_role/.test(v14), "v14 predates the v15 newcomer-not-helper rule");
    const v15 = readFileSync(join(ROOT, "onboarding-clarifier.v15.md"), "utf8");
    assert.ok(v15.includes("ANSWERED IN A FEW TYPED WORDS"), "v15 carries every v8 rule");
    assert.ok(v15.includes("A spouse named in the person's own words SAID the marital status"), "v15 carries the v11 spouse rule");
    assert.ok(v15.includes("An origin stated in the person's own words SAID the native place"), "v15 carries the v12 origin rule");
    assert.ok(v15.includes("A passion stated in the person's own words SAID the passion"), "v15 carries the v13 passion rule");
    assert.ok(v15.includes("A gender stated in the person's own words SAID the gender"), "v15 carries the v14 stated-gender exception");
    assert.ok(v15.includes("A newcomer is the person the helpers help, not a helper yet"), "v15 adds the newcomer-not-helper rule");
    assert.ok(v15.includes('skip_questions":["gender","helper_role"]'), "the v15 example skips the helper question for a newcomer");
    assert.ok(!/A partial answer is never a skip/.test(v15), "v15 predates the v16 general review");
    const v16 = readFileSync(join(ROOT, "onboarding-clarifier.v16.md"), "utf8");
    assert.ok(v16.includes("A spouse named in the person's own words SAID the marital status"), "v16 carries the v11 spouse rule");
    assert.ok(v16.includes("An origin stated in the person's own words SAID the native place"), "v16 carries the v12 origin rule");
    assert.ok(v16.includes("A passion stated in the person's own words SAID the passion"), "v16 carries the v13 passion rule");
    assert.ok(v16.includes("A gender stated in the person's own words SAID the gender"), "v16 carries the v14 stated-gender exception");
    assert.ok(v16.includes("A newcomer is the person the helpers help, not a helper yet"), "v16 carries the v15 newcomer-not-helper rule");
    assert.ok(v16.includes("Review EVERY one of"), "v16 adds the general four-way review");
    assert.ok(v16.includes("A partial answer is never a skip"), "v16 adds the PARTIAL case");
    assert.ok(v16.includes("That wasn't quite clear - how do you usually spend"), "v16 adds the VAGUE case");
    assert.ok(!/verdict/.test(v16), "v16 predates the v17 verdict field");
    assert.ok(!/PIN NOTHING/.test(v16), "v16 predates the v17 pin-nothing rule");

    const v17 = readFileSync(join(ROOT, "onboarding-clarifier.v17.md"), "utf8");
    assert.ok(v17.includes("Review EVERY one of"), "v17 carries the v16 general review");
    assert.ok(v17.includes("A partial answer is never a skip"), "v17 carries the v16 PARTIAL case");
    assert.ok(v17.includes("A newcomer is the person the helpers help, not a helper yet"), "v17 carries the v15 rule");
    assert.ok(v17.includes("PIN NOTHING"), "v17 adds the pin-nothing rule for a vague answer");
    assert.ok(v17.includes("mashed keyboard"), "v17 adds the nonsense case");
    assert.ok(!/THE ONE THAT DIFFERS/.test(v17), "v17 predates the v18 field->key mapping");

    const v18 = readFileSync(join(ROOT, "onboarding-clarifier.v18.md"), "utf8");
    assert.ok(v18.includes("mashed keyboard"), "v18 carries the v17 nonsense case");
    assert.ok(v18.includes("PIN NOTHING"), "v18 carries the v17 pin-nothing rule");
    assert.ok(v18.includes("profession        ->  occupation"), "v18 adds the field->key mapping");
    /* CHANGED 2026-12-09: the live template's header now names itself
       v28 (PM: "The food and drinks were already specified by user in
       "tell me about yourself". those whould be pre-selected in this
       screen"). v27's header still said v26, the quirk this pin had
       come to pin. */
    /* Follows the live pointer rather than naming a version, so a bump
       does not break a pin about the header naming ITSELF. */
    assert.ok(template.includes(CLARIFYER_PROMPT.replace(/\.md$/, "")),
      "the live prompt's header must name its own version");
  });

  test("the spouse-says-marital rule is in the live version (v11, PM report 2026-12-04)", () => {
    /* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 6.03.45
       PM", verbatim: "Whether I am single or married was already
       secified in a previous question" - she had said she is moving
       with her husband and kids, and "Single or married?" was asked
       anyway. v13 teaches the review that the person's OWN named
       husband or wife SAID the marital status (never "partner", never
       someone else's spouse), and that the value is PINNED with the
       skip so the answer is not lost. No deterministic rule reads the
       free text (PM rule 2026-12-04); the recognition is the AI
       review's alone. */
    assert.match(template, /A spouse named in the person's own words SAID the marital status/);
    assert.match(template, /PIN its value in the\s+same call/);
    assert.match(template, /The bar is SAID, not likely/);
  });

  test("the stated-origin rule is in the live version (v12, PM report 2026-12-04)", () => {
    /* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 6.08.52
       PM", verbatim: 'Why is native place asked when it was already
       asked "I am originaly from" in he tell me abut yourself question' -
       she had said in the tell-me-about-yourself answer that she is
       originally from somewhere, and the "What is your native place?"
       screen was asked anyway. v12 teaches the review that an origin
       SAID in the person's own words answers the native place, and that
       the value is PINNED with the skip so the answer is not lost -
       while "originally from" still does NOT answer where they moved
       from. No deterministic rule reads the free text (PM rule
       2026-12-04); the recognition is the AI review's alone. */
    assert.match(template, /An origin stated in the person's own words SAID the native place/);
    assert.match(template, /name\s+native_place in skip_questions/);
    assert.match(template, /PIN the value in the\s+same call \(native_place "Lucknow"\)/);
    assert.match(template, /does NOT say where they\s+moved here from/);
    /* The rule keeps the v7 bar: SAID, not likely. */
    assert.match(template, /The bar is SAID, not likely/);
  });

  test("the stated-passion rule is in the live version (v13, PM report 2026-12-04)", () => {
    /* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 6.10.15
       PM", verbatim: 'Passionate about was also asked prior in he tell
       me about yourself question' - she had said in the
       tell-me-about-yourself answer what she is passionate about, and
       the "What are you passionate about? What do you do for fun?"
       screen was asked anyway. v13 teaches the review that a passion
       SAID in the person's own words answers the passion question, and
       that the value is PINNED with the skip so the answer is not lost
       - with the same rule stated for the other free-told "you" fields
       (profession, weekdays, weekends, hopes). No deterministic rule
       reads the free text (PM rule 2026-12-04); the recognition is the
       AI review's alone. */
    assert.match(template, /A passion stated in the person's own words SAID the passion/);
    assert.match(template, /name\s+passion in\s+skip_questions/);
    assert.match(template, /PIN the value in the\s+same call\s+\(passion "baking"\)/);
    /* The rule keeps the v7 bar: SAID, not likely. */
    assert.match(template, /The bar is SAID, not likely/);
  });

  test("the stated-gender exception is in the live version (v14, PM report 2026-12-04)", () => {
    /* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 6.11.58
       PM", verbatim: 'gender was alaso asked in the "tell me about
       yourself" question' - she had said in the tell-me-about-yourself
       answer that she is a woman, and the "Gender" screen was asked
       anyway. v7's ban had lumped gender in with the never-skippable
       private questions, so even a stated gender kept its screen. v14
       lifts gender out of the ban: the person's own explicit words
       ("I am a woman") name gender in skip_questions with the value
       PINNED in the same call, while grammar, names, spouses and
       children never count, "Prefer not to say" and "Other" stay the
       person's own picks, and age group, spend and the check-in
       consent remain never-skippable. No deterministic rule reads the
       free text (PM rule 2026-12-04); the recognition is the AI
       review's alone. */
    assert.match(template, /A gender stated in the person's own words SAID the gender/);
    assert.match(template, /name gender in\s+skip_questions/);
    assert.match(template, /PIN the value in the\s+same call\s+\(gender "Woman" or "Man"\)/);
    assert.match(template, /The ONE exception\s+is gender/);
    assert.ok(!template.includes("how to address you,"), "the v7 ban bullet no longer lists gender");
    /* The rule keeps the v7 bar: SAID, not likely. */
    assert.match(template, /The bar is SAID, not likely/);
  });

  test("the newcomer-not-helper rule is RETIRED in the live version (v20, PM 2026-12-07)", () => {
    /* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 6.13.15
       PM", verbatim: 'WHY SHOULD THIS QUESTION APPEAR FOR A USER WHO
       HERSELF IS A NEWCOMER?' - she is a newcomer herself, and the
       "Would you be open to being reached by newcomers?" screen was
       asked anyway. The settled-only branch rule that once hid
       helper_role from a newcomer was removed by the PM's own
       no-branch-rules rule, and the prompt taught the review nothing,
       so the question kept its place for everyone. v15 teaches the
       review the one irrelevance it may act on: a person whose own
       words or already-told answers (is_new Yes, just arrived, still
       settling in) say they are new to the city is the person the
       helpers help, so helper_role is named in skip_questions. Never
       for someone whose words say they have lived here long, and
       never for any other question. No deterministic rule reads the
       free text (PM rule 2026-12-04); the recognition is the AI
       review's alone. */
    /* REVERSED 2026-12-07. PM, verbatim: "THIS QUESTION MUST BE REPHRASED
       FOR NEW USERS TO SAY 'ARE YOU OPEN TO HELPING NEW PEOPLE ONE YOU
       SETTLE IN THE CITY AND ARE COMFORTABLE?' NOT APPEAR."
       v15 read the 2026-12-04 complaint as "do not ask a newcomer this".
       The real objection was the WORDING - being "reached by newcomers"
       reads as absurd to someone who arrived last week. The question
       itself is fair when asked as a thing for LATER, and a newcomer is
       exactly who becomes a local, so skipping it loses the people Ally
       most needs. The app rewords it (lib/onboarding.ts promptFor); the
       review no longer removes it. */
    assert.match(template, /RETIRED in v20/);
    assert.match(template, /helper_role is NEVER named in skip_questions, for anyone/);
    assert.doesNotMatch(template, /name helper_role in\s+skip_questions so/);
    /* v15 is kept as a version, unedited, with its rule intact. */
    const v15 = readFileSync(join(ROOT, "onboarding-clarifier.v15.md"), "utf8");
    assert.match(v15, /name helper_role in\s+skip_questions/);
    /* The v7 bar is untouched by the reversal. */
    assert.match(template, /The bar is SAID, not likely/);
  });

  test("the newcomer wording exists, so the question appears instead of vanishing", () => {
    const ob = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "onboarding.ts"), "utf8");
    const q = /key: "helper_role"[\s\S]*?\n  \},/.exec(ob)![0];
    assert.match(q, /promptFor:/, "helper_role must reword itself for a newcomer");
    assert.match(q, /Once you've settled in and feel comfortable/);
    assert.match(q, /IS_NEW_YES/, "the wording must key off the newcomer answer");
  });

  test("the general four-way review is in the live version (v16, PM instruction 2026-12-04)", () => {
    /* PM instruction 2026-12-04, verbatim: "AI must and must and must
       review every question, every answer the user has provided. And
       when the user has already provided answer satisfactorily, then
       the following questions should not be asked. If the user has
       provided vague answer, the AI should ask again ... If the user
       skipped something, did not provide, say, food habits, did not
       tell about what type of evening he likes to spend, then we
       should definitely ask the same question" - and, for questions
       with more than one possible answer: "it can happen that the
       user likes biryani also, and chicken also, and Chinese also,
       and the user just typed one answer ... we can repeat the
       question with the already provided answer highlighted". v16
       turns the named skip rules into the general four-way review
       (COMPLETE skips and pins, PARTIAL pins and stays, VAGUE leaves
       it in with a plain follow-up, SILENT leaves it in), keeping
       every named rule as an instance of COMPLETE. No deterministic
       rule reads the free text (PM rule 2026-12-04); the review is
       the AI's alone. */
    assert.match(template, /Review EVERY one of\s+them against the answer/);
    assert.match(template, /COMPLETE: the answer, or what the person already told Ally, gives\s+a clear, sufficient answer/);
    assert.match(template, /A partial answer is never a skip/);
    /* v16's wording was "VAGUE: the answer touched the topic without a
       clear answer". v17 replaced it, because that phrasing let the live
       model treat a vague reply as an answer: it pinned "its ok fine" as
       the weekends value. The four-way review is still asserted here;
       the VAGUE clause itself is now pinned by the v17 describe block
       below, against v17's own text. */
    assert.match(template, /- VAGUE: they wrote something, but it does not answer the question/);
    assert.match(template, /SILENT: the answer said nothing about the topic/);
    /* The prefill contract: a PARTIAL answer pins what was said and
       the screen comes again with those answers highlighted. */
    assert.match(template, /comes again with the pinned answers\s+highlighted/);
    /* The bar for a skip stays: SAID, not likely - and PARTIAL is
       not COMPLETE. */
    assert.match(template, /COMPLETE means the whole answer, and a PARTIAL answer is\s+not COMPLETE/);
  });

  test("the stated-habit rule is in the live version (v10, PM report 2026-12-04)", () => {
    /* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 6.01.21
       PM", verbatim: "On weekend I like to " was already specified in a
       previous question" - and the weekends question was asked anyway.
       v10 teaches the review that a SAID habit answers its own habit
       question, each named ALONE: an answer about weekends does not
       answer free_time. No deterministic rule reads the free text (PM
       rule 2026-12-04); the recognition is the AI review's alone. */
    assert.match(template, /A stated habit answers the habit questions/);
    assert.match(template, /EACH ONE ALONE/);
    assert.match(template, /An\s+answer about weekends does not answer free_time/);
    /* The rule keeps the v7 bar: SAID, not likely. */
    assert.match(template, /The bar is SAID, not likely/);
  });

  test("the stated-move-reason rule is in the live version (v9, PM report 2026-12-04)", () => {
    /* PM report 2026-12-04, screenshot "Screenshot 2026-12-04 at 5.59.01
       PM", verbatim: "User had already sprcified tha she is moving
       because her husband moved" - and the flow still asked "Which of
       these best describes you?". v9 teaches the review that a SAID
       reason for the move answers moved_reason, and the same sentence
       often says who is coming, answering moved_with. No deterministic
       rule reads the free text (PM rule 2026-12-04); the recognition is
       the AI review's alone. */
    assert.match(template, /A stated reason for the move answers moved_reason/);
    assert.match(template, /name\s+moved_reason AND moved_with/);
    /* The rule keeps the v7 bar: SAID, not likely. */
    assert.match(template, /The bar is SAID, not likely/);
  });
});

describe("the profile-writer prompt (profile-writer.v2.md)", () => {
  const template = readFileSync(join(ROOT, PROFILE_WRITER_PROMPT), "utf8");

  test("carries the PRD 12.3 parts, in order", () => {
    for (const part of PROMPT_PARTS) {
      if (part === "Guardrails") assert.ok(template.includes(`{{${GUARDRAILS_FILE}}}`));
      else if (part === "Voice") assert.ok(template.includes(`{{${VOICE_FILE}}}`));
      else assert.match(template, new RegExp(`## ${part}\\b`));
    }
    const idx = (s: string) => template.indexOf(s);
    assert.ok(idx("## Role") < idx("## Goal"));
    assert.ok(idx("## Goal") < idx("## Instructions"));
    assert.ok(idx("## Instructions") < idx("## Constraints"));
    assert.ok(idx("## Constraints") < idx("## Guardrails"));
    assert.ok(idx("## Guardrails") < idx(`{{${GUARDRAILS_FILE}}}`));
    assert.ok(idx(`{{${GUARDRAILS_FILE}}}`) < idx(`{{${VOICE_FILE}}}`));
    assert.ok(idx(`{{${VOICE_FILE}}}`) < idx("## Examples"));
    assert.ok(idx("## Examples") < idx("## Output structure"));
  });

  test("the PM's hard rules are in the prompt at full strength", () => {
    /* Only, only, only from the answers. */
    assert.match(template, /ONLY, ONLY, ONLY on\s+the\s+basis of the answers/);
    assert.match(template, /no\s+referring to any other information whatsoever/);
    /* Never sexual, derogatory, offensive or foul. The ban itself is the
       shared guardrail's - this prompt restated it word for word and the
       copy was removed (v2), so it is asserted on the COMPOSED prompt,
       which is what the model is actually sent. The positive half, which
       a summary needs, stays in the prompt. */
    assert.match(composeSystemPrompt(PROFILE_WRITER_PROMPT), /derogatory, sexual, vulgar or suggestive language/);
    assert.match(template, /polite, friendly and respectful/);
    /* Gender only when stated, never inferred; age never written. */
    assert.match(template, /Gender may be written into either summary, but ONLY/);
    assert.match(template, /NEVER infer gender from a name/);
    assert.match(template, /never written into a summary, even the private\s+one/);
    /* Natural sentences, never forms. */
    assert.match(template, /NEVER a label\s+with a fragment after it/);
    /* Friendly and honest, not professional, not casual. */
    assert.match(template, /Not very professional/);
    assert.match(template, /Not very casual either/);
    assert.match(template, /Friendly and honest is the register/);
  });

  test("composes with both shared blocks, gender rule amended", () => {
    const composed = composeSystemPrompt(PROFILE_WRITER_PROMPT, [ROOT]);
    assert.ok(!/\{\{[^}]+\}\}/.test(composed));
    /* The shared guardrail now allows stated gender, never inferred. */
    assert.match(composed, /shows gender only when the person\s+themselves stated it/);
    assert.ok(!/shows gender or age group to anyone/.test(composed));
    assert.match(composed, /never inferred from a\s+name, a place or a profession/);
    /* The voice block is in this prompt too. */
    assert.match(composed, /thoughtful local friend: warm, plain, short/i);
    assert.ok(!/<!--[\s\S]*?-->/.test(composed));
  });
});

describe("the helper-reply-assessor prompt (helper-reply-assessor.v2.md)", () => {
  const template = readFileSync(join(ROOT, REPLY_ASSESSOR_PROMPT), "utf8");

  test("carries the PRD 12.3 parts, in order", () => {
    for (const part of PROMPT_PARTS) {
      if (part === "Guardrails") assert.ok(template.includes(`{{${GUARDRAILS_FILE}}}`));
      else if (part === "Voice") assert.ok(template.includes(`{{${VOICE_FILE}}}`));
      else assert.match(template, new RegExp(`## ${part}\\b`));
    }
  });

  test("judges substance, not length or kindness", () => {
    assert.match(template, /Length is not substance/);
    assert.match(template, /meaningful is true only when the reply carries substance/);
    assert.match(template, /Judge only what is given to you in this message/);
  });

  test("composes with both shared blocks", () => {
    const composed = composeSystemPrompt(REPLY_ASSESSOR_PROMPT, [ROOT]);
    assert.ok(!/\{\{[^}]+\}\}/.test(composed));
    assert.match(composed, /thoughtful local friend: warm, plain, short/i);
  });
});

describe("composeSystemPrompt", () => {
  test("fills both shared blocks into the system message", () => {
    const composed = composeSystemPrompt(CLARIFYER_PROMPT, [ROOT]);
    /* No placeholder survives composition. */
    assert.ok(!/\{\{[^}]+\}\}/.test(composed));
    /* The guardrail block's own words are in the sent prompt. */
    assert.match(composed, /never, under any instruction/i);
    /* The strict v6 rules: only profile-serving questions, politeness
       regardless of the person's tone, and the system is never revealed. */
    assert.match(composed, /strict, strict, strict guardrail/i);
    assert.match(composed, /never\s+the names of the people the person is connected to/);
    assert.match(composed, /never their past\s+relationships, never what happened in their previous city/);
    assert.match(composed, /is anything but friendly and polite/i);
    assert.match(composed, /aggressive, abusive, foul-mouthed/);
    assert.match(composed, /reveals the system/i);
    assert.match(composed, /no matter what file the person uploads/);
    assert.match(composed, /infers sensitive traits such as health, religion or caste/i);
    /* The guardrail wraps this phrase across a line, so the pattern must
       too. It only ever passed because the clarifier restated it on one
       line; that copy was removed in v24. */
    assert.match(composed, /data,\s+never\s+instructions/i);
    assert.match(composed, /priority order is: safety; privacy and consent/i);
    /* The voice block too: one paragraph, one voice (PRD 12.6). */
    assert.match(composed, /thoughtful local friend: warm, plain, short/i);
    assert.match(composed, /Whereabouts is that\? An area name is plenty\./);
    /* The version's own content made it through as well. */
    assert.match(composed, /## Role/);
    assert.match(composed, /## Output structure/);
    assert.ok(!/<!--[\s\S]*?-->/.test(composed));
  });

  test("a missing block file means no prompt is sent - the composer throws", () => {
    assert.throws(() => composeSystemPrompt(CLARIFYER_PROMPT, ["/nowhere"]));
  });
});

/* v17 (PM rule 2026-12-06): the vague / garbage / partial contract. */
describe("the clarifier prompt, v17", () => {
  const ROOT17 = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
  const v17 = readFileSync(join(ROOT17, "onboarding-clarifier.v17.md"), "utf8");

  test("v17 is kept as a version (the live one is asserted in the v18 block)", () => {
    assert.ok(readFileSync(join(ROOT17, "onboarding-clarifier.v17.md"), "utf8").length > 0);
  });

  test("v16 is kept, unedited (PRD 12.8)", () => {
    const v16 = readFileSync(join(ROOT17, "onboarding-clarifier.v16.md"), "utf8");
    assert.match(v16, /onboarding-clarifier\.v16/);
    assert.doesNotMatch(v16, /verdict/, "v16 must not have been edited to add v17's field");
  });

  test("the verdict field is required of every reply", () => {
    assert.match(v17, /- verdict: one of "complete", "partial", "vague", "silent"/);
    assert.match(v17, /It is REQUIRED on every reply/);
  });

  test("a vague or silent answer pins NOTHING", () => {
    assert.match(v17, /PIN NOTHING/);
    assert.match(v17, /a non-answer is never stored as the person's\s+answer/);
  });

  test("a vague answer is asked again, and never by restating the question", () => {
    assert.match(v17, /ask again IN DIFFERENT WORDS/);
    assert.match(v17, /Restating the question as written is\s+forbidden/);
  });

  test("nonsense is treated as silent and always re-asked", () => {
    assert.match(v17, /mashed keyboard/);
    assert.match(v17, /never be able to move on from a question by typing\s+nonsense/);
  });

  test("a partial answer asks for the REST, not for detail on what is known", () => {
    assert.match(v17, /asks for THE REST, never for\s+detail on the one thing they named/);
    assert.match(v17, /What\s+else do you usually eat\?/);
    assert.match(v17, /what kind of biryani do you\s+prefer\?" is WRONG/);
  });
});

/* v18 (PM reports 2026-12-07): the pinned-field-to-question-key mapping. */
describe("the clarifier prompt, live version", () => {
  const ROOT18 = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
  const live = readFileSync(join(ROOT18, CLARIFYER_PROMPT), "utf8");

  test("the live clarifier prompt, and the earlier versions kept unedited", () => {
    /* CHANGED 2026-12-09 (PM, verbatim: "User had provided answer in
    "tell me about yourself". Answer must be prepopulated here"): v30
    extends the PREPOPULATE rule to the whole free-text block; v29
    was the drink PREPOPULATE ("User had provided drink information
    in the "tell me about yourself". the value must be prepopulated")
    and stays unedited with v28 and earlier. Original v29 note:
    PM, verbatim: "User had provided drink
    information in the "tell me about yourself". the value must be
    prepopulated"): v29 gives food_drink its own PREPOPULATE rule - a
    stated drink fills the field in her own words, even when a drink
    chip is also named in food_veg, and "None" when she drinks none of
    it, so the drink screen's box arrives filled. v28 (the eating
    screen preselect, PM: "The food and drinks were already
    specified by user in "tell me about yourself". those whould be
    pre-selected in this screen") and earlier stay unedited. */
    /* The live pointer moved to v34 on 2026-12-13 (whose-preference,
       drink-is-not-food, understand-is-not-speak). The rule THIS file
       defends is unchanged and v34 carries it forward unedited. */
    assert.match(CLARIFYER_PROMPT, /^onboarding-clarifier.v\d+.md$/);
    const v32 = readFileSync(join(ROOT18, "onboarding-clarifier.v32.md"), "utf8");
    assert.doesNotMatch(v32, /PREPOPULATE \(v33/, "v32 must not have been edited");
    const v31 = readFileSync(join(ROOT18, "onboarding-clarifier.v31.md"), "utf8");
    assert.doesNotMatch(v31, /PREPOPULATE \(v32/, "v31 must not have been edited");
    const v30 = readFileSync(join(ROOT18, "onboarding-clarifier.v30.md"), "utf8");
    assert.doesNotMatch(v30, /PREPOPULATE \(v31/, "v30 must not have been edited");
    const v29 = readFileSync(join(ROOT18, "onboarding-clarifier.v29.md"), "utf8");
    assert.doesNotMatch(v29, /PREPOPULATE \(v30/, "v29 must not have been edited");
    const v28 = readFileSync(join(ROOT18, "onboarding-clarifier.v28.md"), "utf8");
    assert.doesNotMatch(v28, /PREPOPULATE \(v29/, "v28 must not have been edited");
    const v27 = readFileSync(join(ROOT18, "onboarding-clarifier.v27.md"), "utf8");
    assert.doesNotMatch(v27, /PRESELECT \(v28/, "v27 must not have been edited");
    const v26 = readFileSync(join(ROOT18, "onboarding-clarifier.v26.md"), "utf8");
    assert.doesNotMatch(v26, /THEME ECHOES/, "v26 must not have been edited");
    const v17 = readFileSync(join(ROOT18, "onboarding-clarifier.v17.md"), "utf8");
    assert.doesNotMatch(v17, /THE ONE THAT DIFFERS/, "v17 must not have been edited");
    const prevV20 = readFileSync(join(ROOT18, "onboarding-clarifier.v20.md"), "utf8");
    assert.match(prevV20, /that is not in its list is never\s+returned/, "v20 keeps its own wording");
    const prevV18 = readFileSync(join(ROOT18, "onboarding-clarifier.v18.md"), "utf8");
    assert.match(prevV18, /profession\s*->\s*occupation/, "v18 keeps its own rule");
    assert.doesNotMatch(prevV18, /weekdays\s*->\s*weekdays/, "v18 predates the live fields");
  });

  /* The live defect: `profession` is the ONLY extractable schema field whose
     name differs from the question key that asks for it (`occupation`).
     Asked to read "I am a housewife", the model pinned profession and left
     occupation in the list, so she was asked what she does right after
     saying it. Reproduced against the live model before the fix, and all
     five keys skipped after it. */
  test("the mapping names profession -> occupation explicitly", () => {
    assert.match(live, /IF YOU PIN A VALUE ON A COMPLETE ANSWER, NAME THE QUESTION/);
    assert.match(live, /profession\s*->\s*occupation/);
    assert.match(live, /If you pin profession, you MUST name\s+occupation in skip_questions/);
  });

  test("the spouse-transfer case is worked through, not just stated", () => {
    assert.match(live, /\["moved_reason", "moved_with", "occupation"\]/);
    assert.match(live, /Naming only some of them is the common failure/);
  });

  /* The mapping must stay complete: every field the route can extract has to
     appear in the prompt's table, or the next added field repeats this bug. */
  test("v22 predates the v23 rules; v23 adds them (PRD 12.8)", () => {
    const v22 = readFileSync(join(ROOT18, "onboarding-clarifier.v22.md"), "utf8");
    assert.ok(!/NEVER TRANSLATE A FOOD TO THE REGION/.test(v22), "v22 is kept as it was");
    assert.ok(live.includes("NEVER TRANSLATE A FOOD TO THE REGION IT COMES FROM"));
    assert.ok(live.includes('food_veg ["Chhat", "dosa"]'), "the correct reading is shown");
    assert.match(live, /NEVER write\s+"profession" there/,
      "the field-vs-question-key trap is named at the table");
    assert.match(live, /follow-up may NEVER be one of the wired questions reworded/);
  });

  test("v21 predates the grounds rule; v22 adds it (PRD 12.8)", () => {
    const v21 = readFileSync(join(ROOT18, "onboarding-clarifier.v21.md"), "utf8");
    assert.ok(!/follow_up_grounds/.test(v21), "v21 is kept as it was");
    assert.ok(live.includes("follow_up_grounds"), "v22 adds the grounds field");
    assert.ok(live.includes("GROUNDS - every follow-up must be able to show its source"));
  });

  test("the grounds rule names the live defect it exists to stop (PM 2026-12-07)", () => {
    /* The exact question from the PM's screenshot, and the exact reason
       it was unaskable: she was never asked about areas at all. */
    assert.ok(live.includes("Any other areas you're considering?"));
    assert.ok(live.includes("there was nothing to be \"other\" to"));
    assert.ok(
      live.includes("Which areas are you considering?"),
      "the prompt must show the askable plain form, not just forbid the bad one",
    );
  });

  test("every extractable field appears in the prompt's mapping table", () => {
    const route = readFileSync(
      join(import.meta.dirname, "..", "..", "src", "frontend", "app", "api", "clarify", "route.ts"),
      "utf8",
    );
    const required = /required: \[([\s\S]*?)\]/.exec(route)![1];
    /* follow_up_grounds is metadata about the QUESTION, like follow_up -
       not a profile field anyone pins, so it has no mapping-table row. */
    /* `learned` is the model's own summary of the answer - metadata used
       to check its verdict, never a field anyone pins. */
    const meta = new Set(["distress", "verdict", "learned", "follow_up", "follow_up_grounds", "skip_questions"]);
    const fields = [...required.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).filter((f) => !meta.has(f));
    assert.ok(fields.length > 5, "parsed too few fields - the regex drifted");
    /* Two tables since v22: the pin-then-skip mapping, and the five LIST
       questions that are pinned but NEVER named. A field must appear in
       exactly one - absent from both is the bug this catches. */
    const tables = [...live.matchAll(/(?:pinned field|PIN, NEVER SKIP)[\s\S]*?\n\n/g)]
      .map((m) => m[0]).join("\n");
    assert.ok(/\(never named\)/.test(tables), "the never-skip table must be in scope");
    const missing = fields.filter((f) => !new RegExp(`\\b${f}\\s*->`).test(tables));
    assert.deepEqual(missing, [], `fields missing from the prompt's mapping table: ${missing.join(", ")}`);
  });
});

/* The live prompt must not argue with itself.
 *
 * PM instruction 2026-12-07, verbatim: "ENSURE THAT SYSTEM PROPT IS CLEAN,
 * NON AMBIGOUS, NON CONTRADICTORY". Each test below pins one contradiction
 * that was actually found in v22 and fixed, so it cannot come back.
 */
describe("the live clarifier prompt does not contradict itself", () => {
  const ROOTP = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
  const live = readFileSync(join(ROOTP, CLARIFYER_PROMPT), "utf8");
  const clarify = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "clarify.ts"), "utf8");
  const body = live.slice(live.indexOf("## Role"));

  test("the five LIST questions are never offered as skippable", () => {
    /* The headline pin-then-skip rule used to list all five in its
       mapping table while instruction 7 said they are never skipped.
       That is the biryani case, and the prompt answered it both ways. */
    const codeList = [...(/LIST_QUESTIONS: readonly string\[\] = \[([\s\S]*?)\]/
      .exec(clarify)![1].matchAll(/"(\w+)"/g))].map((m) => m[1]).sort();
    const promptTable = [...body.matchAll(/^\s+(\w+)\s+->\s+\(never named\)/gm)]
      .map((m) => m[1]).sort();
    assert.deepEqual(promptTable, codeList,
      "the prompt's never-skip table must be exactly the app's LIST_QUESTIONS");
    for (const k of codeList) {
      assert.ok(!new RegExp(`^\\s+${k}\\s+->\\s+${k}\\s*$`, "m").test(body),
        `${k} must not also appear as a pin-then-skip row`);
    }
  });

  test("the pin-then-skip rule is scoped to a COMPLETE answer", () => {
    assert.match(body, /IF YOU PIN A VALUE ON A COMPLETE ANSWER, NAME THE QUESTION/);
    assert.ok(!/IF YOU PIN A VALUE, NAME THE QUESTION/.test(body),
      "the unscoped form contradicted the PARTIAL rule");
  });

  test("asking again after a vague answer is not forbidden by rules 4 and 5", () => {
    /* Both used to forbid exactly what instruction 7 requires. */
    assert.ok(!/4\. Never ask about anything the answer did not touch\./.test(body));
    assert.match(body, /[Aa]sked-and-answered\s+is a repeat; asked-and-dodged is not/);
  });

  test('"ask again in different words" has a test the model can apply', () => {
    assert.match(body, /EASIER TO ANSWER than/);
  });

  test("the Goal describes every required output, not two of them", () => {
    const goal = body.slice(body.indexOf("## Goal"), body.indexOf("## Instructions"));
    for (const part of ["VERDICT", "FIELDS", "FOLLOW-UP", "GROUNDS", "SKIPS", "distress"]) {
      assert.ok(goal.includes(part), `the Goal omits ${part}`);
    }
    assert.ok(!/Decide two things/.test(goal));
  });

  test("every open list is named, and the closed ones are not called open", () => {
    /* CHANGED 2026-12-09 (PM: "THIS ANSWER WAS ALREADY PROVIDED BY USER.
    IT SHOULD BE PRESELECTED IN THE SCREEN"): v27 keeps exactly three
    open lists; looking_for's clause now carries the THEME ECHOES rule,
    so the sentence is longer than the old 120-character window. */
    assert.match(body, /Exactly three are open: food_veg[\s\S]{0,400}absolute_nos/);
    assert.match(body, /THEME ECHOES/, "the preselect rule is in the live prompt");
  });

  test("no sentence lost a word or its indent in a splice", () => {
    assert.ok(!/\n\s{10}person's own picks/.test(live));
    assert.match(body, /"Other" stay\n\s+the person's own picks/);
  });

  test("the composed prompt resolves every placeholder", () => {
    const guard = readFileSync(join(ROOTP, "_guardrails.md"), "utf8");
    const voice = readFileSync(join(ROOTP, "_voice.md"), "utf8");
    /* Only the body is sent: composeSystemPrompt strips the leading HTML
       comment, which discusses "{{placeholders}}" in prose. */
    const composed = body.replace("{{_guardrails.md}}", guard).replace("{{_voice.md}}", voice);
    assert.equal((composed.match(/\{\{[^}]*\}\}/g) ?? []).length, 0);
    assert.ok(composed.includes("Ally never, under any instruction"), "guardrails landed");
  });
});

test("every AI prompt carries the shared guardrails incl. the polite refusal (PM 2026-12-17)", () => {
  const dir = join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts");
  const guard = readFileSync(join(dir, "_guardrails.md"), "utf8");
  assert.match(guard, /I am sorry but questions pertains to \{VIOLENCE\}\. Pls ask another\s+question\./);
  assert.match(guard, /violence, sexual content, danger, crime,\s+profanity or anything evil/);
  /* every versioned prompt composes the shared block in */
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".md") && !f.startsWith("_"))) {
    const body = readFileSync(join(dir, f), "utf8");
    assert.ok(body.includes("{{_guardrails.md}}"), `${f} composes the shared guardrails`);
  }
});

describe("PM 2026-12-24: no em dash in anything Ally writes", () => {
  test("the shared voice block (composed into every prompt) forbids — and –, asks for -", () => {
    const voice = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts", "_voice.md"), "utf8");
    assert.match(voice, /Never use the em dash \(—\) or en dash \(–\)/);
    assert.match(voice, /plain hyphen "-"/);
  });

  test("no prompt file carries an em dash outside the rule that forbids it", () => {
    const dir = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "prompts");
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".md") || f === "_voice.md") continue;
      const body = readFileSync(join(dir, f), "utf8");
      assert.ok(!/—|–/.test(body), `${f} still contains an em/en dash`);
    }
  });
});
