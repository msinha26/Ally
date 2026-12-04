/* RETIRED (PM rule 2026-12-04, verbatim): "REMOVE DETERMINISTIC LAYER
   DURING ONBOARDING. NO DETERMINISTIC RULES SHOULD BE FLLOWED IN
   ANALYSING CUSTOMER INPUT. NO DETERMINISTIC RULE SHOYLD BE FOLLOWED IN
   SUGGESTING NEXT OR LATER QUESTIONS"

   This module was the deterministic coverage rule: keyword regexes that
   read the question-3 rich answer and skipped every later question whose
   topic it matched. That rule - and every other deterministic rule for
   analysing customer input or suggesting questions during onboarding - is
   gone. The AI review of each free-text answer (/api/clarify, Mistral) is
   the only reader of the person's words and the only suggester of skips.

   Nothing imports this module. It is kept as a tombstone (the commit
   tooling pushes files but cannot delete them), and importing it throws
   so no code path can ever follow the retired rule by accident. */
throw new Error(
  "lib/coverage.ts is retired (PM rule 2026-12-04: no deterministic layer during onboarding). " +
  "The AI review in /api/clarify is the only reader of a free-text answer."
);
