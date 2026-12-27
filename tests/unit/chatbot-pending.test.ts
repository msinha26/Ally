/* PM 2026-12-20: "When user types any question in chatbot and hits enter,
   question should be visible immediately though AI can take some time to
   respond. When AI is still thinking, we should show thinking dots so
   that user knows that answer is getting generated."
 
   The form posted a server action and nothing moved until the whole round
   trip came back: the textbox emptied and the screen sat still. The wait
   got longer the same day, when the city answer gained a web search in
   front of the model - which is precisely when somebody starts wondering
   whether Enter did anything at all. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const CHAT = readFileSync(join(import.meta.dirname, "..", "..",
  "src", "frontend", "components", "HomeChatbot.tsx"), "utf8");
const CSS = readFileSync(join(import.meta.dirname, "..", "..",
  "src", "frontend", "app", "globals.css"), "utf8");

describe("the question is on screen before the answer is", () => {
  test("it is echoed the moment the form is submitted", () => {
    assert.match(CHAT, /echoQuestion\(asked\);/);
    assert.ok(CHAT.indexOf("echoQuestion(asked);") < CHAT.indexOf("await chatbotAskAction(formData);"),
      "echoed BEFORE the round trip, or it is not immediate");
  });

  test("the list rendered is the optimistic one, not the server's alone", () => {
    assert.match(CHAT, /\{shown\.map\(\(m\) => \(/);
    assert.match(CHAT, /const \[shown, echoQuestion\] = useOptimistic\(/);
  });

  test("useOptimistic, so the echo cannot outlive the answer", () => {
    /* It is replaced by the real message when the server list arrives, and
       unwound if the action fails - no orphan bubble for an answer that
       never came, and no second piece of state to clear by hand. */
    assert.match(CHAT, /useOptimistic/);
    assert.ok(!/setPendingQuestion|const \[pendingMsg/.test(CHAT),
      "a hand-rolled copy of the list would have to be cleared, and would be missed");
  });

  test("an empty submit echoes nothing", () => {
    assert.match(CHAT, /if \(!asked\) return;/);
  });

  test("a question sent from the COLLAPSED capsule opens the panel at once", () => {
    /* The early return used to be `!open || messages.length === 0`, so a
       collapsed chatbot rendered only the capsule and the echoed question
       stayed invisible until the whole round trip came back - question and
       answer then landed together after 2-3 s. Now the panel renders
       whenever an echo is in flight, even while shut.

       2026-12-27: the condition says that DIRECTLY now. It used to read
       `shown.length === 0`, which only happened to mean "nothing in
       flight" while the server's list was empty - and the rest of the
       time it meant "the server has messages", which forced the panel
       open against `open` and is why Dismiss appeared not to collapse
       the chat. `!thinking` is the in-flight echo itself. */
    assert.match(CHAT, /if \(!open && !thinking\) return capsule;/,
      "collapsed + nothing in flight = capsule only; an in-flight echo opens the panel");
  });
});

describe("Ally shows it is working", () => {
  test("thinking is exactly 'an echoed question with no answer yet'", () => {
    /* 2026-12-27: still derived, still clearing the instant the real
       answer lands - with one more condition. A question Ally cannot read
       is now answered OPTIMISTICALLY, in the same tick as the echo, so an
       echo is no longer proof that no answer exists. The last shown
       message being the person's own is what "no answer yet" means. */
    assert.match(CHAT, /const thinking = shown\.length > messages\.length\s*\n?\s*&& shown\[shown\.length - 1\]\?\.role === "user";/,
      "derived, so it clears the instant the real answer lands");
  });

  test("the dots render while it thinks, and are announced", () => {
    assert.match(CHAT, /\{thinking && \(/);
    assert.match(CHAT, /Ally is finding an answer/);
    assert.match(CHAT, /className="working-dots"/);
    assert.match(CHAT, /role="status"/);
    assert.match(CHAT, /aria-live="polite"/);
  });

  test("they are the same dots the curation fetch uses", () => {
    assert.match(CSS, /\.working-dots i \{ font-style: normal; animation: ally-dot/,
      "one wait animation, so a wait looks the same wherever it happens");
    assert.match(CSS, /prefers-reduced-motion/, "and it stops for anyone who asked it to");
  });
});

describe("the new question is actually in view", () => {
  test("the list scrolls to the end when it grows", () => {
    /* The box is 320px with its own scrollbar; a question appended below
       the fold is not "visible immediately". */
    assert.match(CHAT, /endRef\.current\?\.scrollIntoView\(\{ block: "end" \}\)/);
    assert.match(CHAT, /\}, \[shown\.length, thinking\]\);/);
    assert.match(CHAT, /<div ref=\{endRef\} \/>/);
  });
});
