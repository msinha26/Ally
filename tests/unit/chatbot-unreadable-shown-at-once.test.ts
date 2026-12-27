/* PM report 2026-12-27: "There is no message shown to user saying that AI
   could not understand what the user types. All user saw is 'AI is typing
   or thinking'."

   It WAS shown, eventually. Deciding it costs no network: vetChatbotQuestion
   refuses "JGDJDGW" in about 3ms. But the decision was reached only on the
   server, so the refusal could not reach the screen until the whole round
   trip finished - the awaited chatbot_messages writes, then /home
   re-rendering every rail. For those seconds the person watched "Ally is
   finding an answer" for a question Ally had already decided it could not
   read.

   The chat screen now answers it in the same tick as the echo. The danger
   in that is TWO COPIES OF THE RULE drifting apart, so what is locked here
   is that there is only one: the screen calls the same asksNothing() the
   server vets with.

   Run: node --test --experimental-strip-types tests/unit/chatbot-unreadable-shown-at-once.test.ts */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { asksNothing, COULD_NOT_UNDERSTAND, vetChatbotQuestion } from "../../src/frontend/lib/chatbot.ts";

const CHAT = readFileSync(
  new URL("../../src/frontend/components/HomeChatbot.tsx", import.meta.url), "utf8");

describe("one rule, not two", () => {
  /* Both the reported input and the ones that must still get a real answer. */
  const UNREADABLE = ["JGDJDGW", "jgdjdgw", "test", "asdfgh", "zxcvbnm asdf", "hmm"];
  const REAL = [
    "rent?", "gyms nearby", "where to eat", "best cafe in Anand",
    "Is this area safe at night?", "JGDJDGW?",
  ];

  test("the screen's check and the server's vet never disagree", () => {
    for (const q of [...UNREADABLE, ...REAL]) {
      const vetted = vetChatbotQuestion(q, "Anand", ["Delhi"]);
      const refusedAsGarbage = !vetted.ok && vetted.kind === "garbage";
      assert.equal(asksNothing(q), refusedAsGarbage,
        `${JSON.stringify(q)}: the screen and the server must agree`);
    }
  });

  test("and they say the SAME sentence", () => {
    const vetted = vetChatbotQuestion("JGDJDGW", "Anand", []);
    assert.equal(vetted.ok, false);
    assert.equal((vetted as { message: string }).message, COULD_NOT_UNDERSTAND);
  });

  test("a real question is never refused by the screen", () => {
    for (const q of REAL) assert.equal(asksNothing(q), false, `${q} must reach the AI`);
  });
});

describe("the refusal is shown with the question, not after the round trip", () => {
  test("the screen imports the rule rather than restating it", () => {
    assert.match(CHAT, /import \{ asksNothing, COULD_NOT_UNDERSTAND, LANGUAGE_NOTICE \} from "@\/lib\/chatbot"/);
    /* The giveaways of a second copy: the sentence typed out, or the
       placeholder/vowel test rebuilt in the component. */
    assert.doesNotMatch(CHAT, /could not understand what you typed/i,
      "the sentence must come from the shared constant, never be retyped here");
    assert.doesNotMatch(CHAT, /aeiou/,
      "the gibberish test lives in lib/chatbot.ts and nowhere else");
  });

  test("the echo carries Ally's answer when there is nothing to answer", () => {
    assert.match(CHAT, /if \(asksNothing\(text\)\) \{/);
    assert.match(CHAT, /role: "ally",\s*\n\s*text: COULD_NOT_UNDERSTAND/);
  });

  test("and the thinking dots do NOT run alongside it", () => {
    assert.match(CHAT, /shown\[shown\.length - 1\]\?\.role === "user"/,
      "dots mean an echoed question with no answer yet - this one has its answer");
  });
});
