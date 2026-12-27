/* The home-page chatbot and its constitutional guardrails.

   Only city questions (the city from onboarding), no other city, no
   companionship (redirected to the chat screen's Create), no profanity, no
   PII (PAN/Aadhaar/voter ID), no images. Answers are data-backed with a
   source link, or the polite fallback. Each exchange is a question visible
   in /chats; crossing the chat out ends the session.

   Run: node --test tests/unit/chatbot.test.ts */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as store from "../../src/frontend/lib/store.ts";
import * as auth from "../../src/frontend/lib/auth.ts";
import * as areas from "../../src/frontend/lib/areas.ts";
import { areas as fixtureAreas } from "../../src/frontend/lib/seed.ts";
import * as integ from "../../src/frontend/lib/integrations/index.ts";
import { vetChatbotQuestion, FALLBACK, cityOnlyMessage, LANGUAGE_NOTICE } from "../../src/frontend/lib/chatbot.ts";
import { CHATBOT_ANSWER_PROMPT } from "../../src/frontend/lib/prompts/compose.ts";
import { setWeatherFetcherForTests } from "../../src/frontend/lib/weather.ts";

integ.setPlacesClientForTests(integ.seedBackedPlacesStubForTests);
integ.setGeocodingClientForTests(integ.seedBackedGeocodingStubForTests);
integ.setEventsClientForTests(integ.seedBackedEventsStubForTests);
areas.setAreaFetcherForTests(async () => []);
areas.setContinuityForTests(fixtureAreas);
areas.setActiveCity("city-blr");

const HOME = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "home", "page.tsx"), "utf8");
/* PM 2026-12-20: the area rows moved into HousingAreas.tsx, where the
   person's chosen areas are a group of their own and the rest paginate.
   The rules below are unchanged; only the file they live in moved. */
const AREA_ROWS = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/HousingAreas.tsx"), "utf8");
const CHATBOT = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "components", "HomeChatbot.tsx"), "utf8");

function asNewcomer(): void {
  const r = auth.createAccount({ email: `bot-${Math.random().toString(36).slice(2, 8)}@example.in`, password: "ally-demo-password", via: "email" });
  auth.confirmAccount(r.token);
  store.setActingUser(r.account.userId);
}

beforeEach(async () => {
  store.resetStore();
  asNewcomer();
  await store.establishCity("Bengaluru");
  await areas.getAreas();
  store.applyOnboardingAnswers({ home_area: "HSR Layout" } as never, "");
});

describe("the guardrails", () => {
  test("profanity / obscene language is refused, upfront", () => {
    const v = vetChatbotQuestion("where can I get fucking drunk", "Bengaluru", ["Mumbai"]);
    assert.equal(v.ok, false);
    if (!v.ok) assert.equal(v.kind, "language");
  });

  test("PII - PAN, Aadhaar, voter ID, and their number shapes - is refused", () => {
    for (const q of ["my aadhaar is 1234 5678 9012", "my PAN is ABCDE1234F", "voter id details", "my pan card number"]) {
      const v = vetChatbotQuestion(q, "Bengaluru", ["Mumbai"]);
      assert.equal(v.ok, false, q);
      if (!v.ok) assert.equal(v.kind, "pii", q);
    }
  });

  test("questions about any other city are refused; own city passes", () => {
    const v = vetChatbotQuestion("which area of Mumbai is best for families?", "Bengaluru", ["Mumbai", "Delhi"]);
    assert.equal(v.ok, false);
    if (!v.ok) assert.equal(v.kind, "city");
    assert.equal(vetChatbotQuestion("which area of Bengaluru is best for families?", "Bengaluru", ["Mumbai"]).ok, true);
  });

  test("dating is inappropriate; wanting to meet people goes to Find Company (PM 2026-12-20)", () => {
    /* SUPERSEDES the 2026-12-17 rule that both got the city-only sentence.
       They are two different things and now answer differently:
         - dating is a SAFETY refusal, not a scope one. "I can only answer
           questions about {city}" told somebody their dating ask was
           merely off-topic;
         - wanting to put a question to people here is a real need with a
           home in the product, and was being refused as off-topic while
           Ally's whole second half exists to serve it.
       What the 2026-12-17 rule was written for still holds, and is pinned
       below: an unanswerable CITY question is never palmed off onto
       locals. Signposting an explicit request for people is not that. */
    for (const q of ["I want a girlfriend in Bengaluru", "find me a date"]) {
      const v = vetChatbotQuestion(q, "Bengaluru", ["Mumbai"]);
      assert.equal(v.ok, false, q);
      if (!v.ok) {
        assert.equal(v.kind, "inappropriate", q);
        assert.match(v.message, /questions pertains to dating/, q);
      }
    }
    for (const q of ["where can I meet people for drinks?", "how do I make friends here"]) {
      const v = vetChatbotQuestion(q, "Bengaluru", ["Mumbai"]);
      assert.equal(v.ok, false, q);
      if (!v.ok) {
        assert.equal(v.kind, "companionship", q);
        assert.match(v.message, /Find Company in the Queries tab/, q);
      }
    }
  });

  test("other-city questions get the same city-only sentence (PM 2026-12-17)", () => {
    const v = vetChatbotQuestion("which area of Mumbai is best?", "Bengaluru", ["Mumbai"]);
    assert.equal(v.ok, false);
    if (!v.ok) assert.equal(v.message, cityOnlyMessage("Bengaluru"));
    assert.match(v.message, /^I am sorry\. I can respond to questions pertaining to Bengaluru only\.$/);
  });

  test("the notice names the rules: no profanity, no PII, no images", () => {
    assert.match(LANGUAGE_NOTICE, /profanity is not tolerated/);
    assert.match(LANGUAGE_NOTICE, /PAN, Aadhaar, voter ID/);
    assert.match(LANGUAGE_NOTICE, /no images or multimedia/);
  });
});

describe("a chatbot exchange", () => {
  test("a vetted city question creates a request (visible in /chats) and an ally reply", async () => {
    await store.chatbotAsk("which area of Bengaluru is best for a young professional?");
    const s = store.chatbotSession();
    assert.equal(s.messages.length, 2);
    assert.equal(s.messages[0].role, "user");
    assert.equal(s.messages[1].role, "ally");
    const reqId = s.messages[1].requestId;
    assert.ok(reqId, "exchange tied to a request");
    assert.ok(store.myQuestions().some((q) => q.request.id === reqId), "visible in the chat list");
  });

  test("a refused question gets the refusal as the ally reply, no request", async () => {
    await store.chatbotAsk("which area of Mumbai is best?");
    const s = store.chatbotSession();
    assert.equal(s.messages.length, 2);
    assert.equal(s.messages[1].text, cityOnlyMessage("Bengaluru"));
    assert.equal(store.myQuestions().length, 0);
  });

  test("an unanswerable question gets the polite fallback with NO locals redirect (PM 2026-12-17)", async () => {
    await store.chatbotAsk("zzqqxx vvv unanswerable thing about Bengaluru");
    const s = store.chatbotSession();
    assert.equal(s.messages[1].text, FALLBACK);
    assert.ok(!/locals|chat screen|asking this question/i.test(FALLBACK), "the fallback never sends the person to the locals");
  });

  test("weather in the settled-in city is answered from today's reading, with the source link", async () => {
    setWeatherFetcherForTests((async () => new Response(JSON.stringify({
      current: { time: "2026-12-16T10:00:00", temperature_2m: 27.4, precipitation: 0, wind_speed_10m: 12, weather_code: 2 },
    }), { status: 200 })) as never);
    await store.chatbotAsk("what's the weather in Bengaluru today?");
    const last = store.chatbotSession().messages.at(-1)!;
    assert.match(last.text, /27°C/);
    assert.match(last.text, /partly cloudy/);
    assert.ok(last.sources && last.sources[0].url.includes("open-meteo.com"), "source link present");
    setWeatherFetcherForTests(null);
  });

  test("weather about ANOTHER city is refused by the city guard first", async () => {
    await store.chatbotAsk("what's the weather in Mumbai today?");
    const last = store.chatbotSession().messages.at(-1)!;
    assert.equal(last.text, cityOnlyMessage("Bengaluru"));
  });

  test("no credible reading available → the polite fallback", async () => {
    setWeatherFetcherForTests((async () => new Response("nope", { status: 500 })) as never);
    await store.chatbotAsk("will it rain in Bengaluru today?");
    assert.equal(store.chatbotSession().messages.at(-1)!.text, FALLBACK);
    setWeatherFetcherForTests(null);
  });

  test("crossing the chat out ends the session; reopening starts a FRESH chat (PM 2026-12-17)", async () => {
    await store.chatbotAsk("which area of Bengaluru is good?");
    store.setChatbotOpen(false);
    assert.equal(store.chatbotSession().open, false);
    assert.equal(store.chatbotSession().messages.length, 0,
      "crossed out: home view cleared (the exchange stays in the DB and the chat list)");
    store.setChatbotOpen(true);
    assert.equal(store.chatbotSession().open, true);
    assert.equal(store.chatbotSession().messages.length, 0, "reopen after a cross shows a new empty session");
  });
});

describe("the UI pins", () => {
  test("home docks the chatbot as the assistant capsule", () => {
    /* 2026-12-21, with the PM's screenshot: shut, it is the capsule at
       the foot of the screen - a black disc, the word Assistant, one
       line to type in and a violet send - not a card to open first.
       Dismiss, not ✕, ends the session. Everything it posts is
       unchanged. */
    assert.match(HOME, /<HomeChatbot/);
    const bare = CHATBOT.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    assert.match(bare, /aria-label=\{`Ask Ally about \$\{city\}`\}/, "the capsule's own line");
    assert.match(bare, /className="hm-cap"/, "the capsule shape");
    assert.match(bare, /aria-label="Dismiss the chat"/, "Dismiss ends the session");
    assert.ok(!/type="file"/.test(bare), "no image/multimedia upload");
    assert.match(bare, /name="question"/, "text input only");
    assert.match(bare, /requestSubmit/, "Enter submits the form");
    assert.match(bare, /LANGUAGE_NOTICE/, "the rules are shown upfront");
    assert.match(bare, /Source: \{s\.name\}/, "answers carry a source link");
    assert.ok(!/Seen in your questions/.test(bare), "no 'Seen in your questions' hyperlink");
  });
});

test("the home chatbot is text-only - no mic / speak option (PM 2026-12-16)", () => {
  assert.ok(!CHATBOT.includes("MicButton"), "no MicButton in the home chatbot");
  assert.ok(!/speak|voice/i.test(CHATBOT.replace(/\/\*[\s\S]*?\*\//g, "")), "no speak/voice wording");
});

/* PM 2026-12-16: thumbs below Ally's chatbot response - hover-revealed,
   curation-styled, and LOCKED once clicked. */
describe("thumbs on Ally's chatbot responses", () => {
  test("the vote control renders only for ally messages, inside a hover host", () => {
    /* 2026-12-27: ...and NOT for an optimistic one. The chat now echoes
       the "could not understand" refusal with the question, and that
       message has no id on the server yet - the vote forms post a
       messageId, so thumbs on it would post one that cannot exist. */
    assert.match(CHATBOT, /\{m\.role === "ally" && !m\.optimistic && <ChatbotVote messageId=\{m\.id\} vote=\{m\.vote \?\? null\} \/>\}/);
    assert.match(CHATBOT, /className=\{m\.role === "ally" \? "hover-host" : undefined\}/);
    assert.match(CHATBOT, /className="hover-reveal"/);
  });

  test("once voted, only the voted thumb remains, filled and not a form", () => {
    assert.match(CHATBOT, /if \(vote\) \{/);
    assert.match(CHATBOT, /hover-reveal is-answered/);
    assert.match(CHATBOT, /<ThumbIcon down=\{vote === "dislike"\} filled \/>/);
    const votedBranch = CHATBOT.slice(CHATBOT.indexOf("if (vote) {"), CHATBOT.indexOf('className="hover-reveal" style'));
    assert.ok(!votedBranch.includes("<form"), "the voted state has no form - it cannot be changed or undone");
  });

  test("the store locks the vote: a second vote on the same message is ignored", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
    assert.match(src, /if \(db\(\)\.chatbotFeedback\.some\(\(f\) => f\.userId === actingUserId\(\) && f\.messageId === messageId\)\) return;/);
    assert.match(src, /sbInsert\("chatbot_feedback"|persistChatbotFeedback/);
  });
});

test("Home does NOT show the 'staying in <areas>' line (PM 2026-12-17)", () => {
  const home = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");
  assert.ok(!/staying in \{/.test(home), "the staying-in line is removed from the Home screen");
});

test("the 'further than the N km you wanted' note is subtext below the area name (PM 2026-12-17)", () => {
  const home = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");
  assert.ok(!/\{row\.name\}\s*\{row\.beyond/.test(AREA_ROWS), "not appended to the name in the same line");
  assert.match(AREA_ROWS, /<span style=\{\{ display: "flex", flexDirection: "column" \}\}>\s*<span>\{row\.name\}<\/span>/);
  assert.match(AREA_ROWS, /further than the \{preferredKm\} km you wanted/);
});

test("within-10km answer also lists other areas within the cap, all sorted by distance (PM 2026-12-17)", () => {
  const home = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/(app)/home/page.tsx"), "utf8");
  assert.match(home, /const suggestions = withinOnly && ref/);
  assert.match(home, /r\.metres <= capKm \* 1000/);
  /* PM 2026-12-20: the two are no longer merged into one list - the areas
     the person CHOSE are their own group, shown first, and the rest follow
     under "Also explore". Both are still nearest-first, which is what this
     test was written to protect. */
  assert.match(home, /const chosenRows = chosen\.map/);
  assert.match(home, /const exploreRows = suggestions\.map/);
  assert.match(home, /sort\(\(x, y\) => \(x\.metres \?\? Infinity\) - \(y\.metres \?\? Infinity\)\)/);
  assert.match(home, /\.sort\(\(x, y\) => x\.metres - y\.metres\)/);
});

test("the textbox is cleared once the question is sent (PM 2026-12-17)", () => {
  /* The clearing moved into the form's own action on 2026-12-20, where it
     sits beside the optimistic echo: the box empties and the question
     appears in the chat in the same step, rather than the box emptying
     into a screen where nothing has changed yet.

     2026-12-21: it clears the FORM, not a piece of state. setQuestion("")
     was a transition update, and React replays an optimistic render
     against the last COMMITTED state - so the echo and the thinking line
     appeared while the box still held every word, for the whole round
     trip. PM: "When user types question and presses enter - question must
     be cleared from the textbox." The full case is in
     tests/unit/explore-rail-area-filter.test.ts. */
  assert.match(CHATBOT, /formRef\.current\?\.reset\(\);\s*\n\s*echoQuestion\(asked\);/);
  assert.match(CHATBOT, /await chatbotAskAction\(formData\);/);
});

test("liking a chat response persists to the database with the click's date-time (PM 2026-12-17)", async () => {
  asNewcomer();
  await store.chatbotAsk("best samosa in HSR Layout");
  const s = store.chatbotSession();
  const allyMsg = s.messages.find((m) => m.role === "ally")!;
  assert.ok(allyMsg, "an Ally response exists to vote on");
  store.recordChatbotFeedback(allyMsg.id, "like");
  /* stored in the ledger with its own timestamp... */
  const row = store.db().chatbotFeedback.find((f) => f.messageId === allyMsg.id);
  assert.ok(row && row.action === "like", "the like is stored against the message");
  assert.ok(row!.at && !Number.isNaN(Date.parse(row!.at)), "with the date-time it was given");
  /* ...and mirrored to chatbot_feedback with the CLICK's time, after the
     message row itself so the message_id foreign key holds. */
  const persistSrc = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");
  assert.match(persistSrc, /sbInsert\("chatbot_feedback", \[\{[\s\S]*?message_id: mirrorUuid\(messageId\),[\s\S]*?created_at: at,[\s\S]*?\}\]\)/);
  const storeSrc = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");
  assert.match(storeSrc, /persist\.mirror\(\(\) => persist\.persistChatbotMessage\(uid, msg\)\)/,
    "the exchange itself is mirrored when created, before any vote can be mirrored");
  assert.match(storeSrc, /persist\.mirror\(async \(\) => \{\s*await mirrorUserRow\(actingUserId\(\)\);\s*await persist\.persistChatbotFeedback\(/);
  /* locked: a dislike afterwards cannot replace the like */
  store.recordChatbotFeedback(allyMsg.id, "dislike");
  assert.equal(store.chatbotVoteOf(allyMsg.id), "like", "the vote is locked once given");
  assert.equal(store.db().chatbotFeedback.filter((f) => f.messageId === allyMsg.id).length, 1);
});

test("the live city-answer prompt: the exact refusals, and no personal details (PM 2026-12-17, extended 2026-12-20)", () => {
  /* Followed through the pointer rather than naming a version, so a bump
     is one edit. v3 split the single catch-all refusal into three ordered
     ones - inappropriate, then Find Company, then city-only - because v2
     answered a violent question and a request to meet people with the
     same "this isn't about {city}" sentence. */
  const compose = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/prompts/compose.ts"), "utf8");
  assert.match(compose, /CHATBOT_ANSWER_PROMPT = "chatbot-city-answer\.v\d+\.md"/);
  const prompt = readFileSync(join(import.meta.dirname, "..", "..",
    "src/frontend/lib/prompts", CHATBOT_ANSWER_PROMPT), "utf8");
  assert.match(prompt, /I am sorry\. I can respond to questions pertaining to \{city\} only\./, "the exact city-only sentence");
  assert.match(prompt, /never palm a city question off onto locals/i,
    "an unanswerable city question is still never sent to people");
  assert.match(prompt, /Never share personal details of ANY person/, "no personal details of any person");
  assert.match(prompt, /dating/, "dating is named as refused");
  assert.match(prompt, /I am sorry but questions pertains to \{category\}/,
    "and an inappropriate question is told it is inappropriate");
});

test("a clear gap separates the last text character from the thumbs, on cards and in chat (PM 2026-12-17)", () => {
  const trust = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/components/Trust.tsx"), "utf8");
  assert.match(trust, /<span className="row" style=\{\{ marginTop: 12 \}\}>/, "card actions row sits well below the text");
  assert.match(trust, /gap: 16, flexWrap: "wrap"/, "wider gap between bookmark and thumbs");
  assert.ok(!/marginTop: 2 \}\}>/.test(trust), "the cramped marginTop 2 is gone");
/* PM 2026-12-27: the thumb TARGET is 44x44 now (it was 22x26 around a
     12px glyph, which is why a vote took several clicks). The padding
     carries the gap, so the row's own gap/marginTop came down - the
     intent pinned here, that the thumbs sit tight under the answer with
     no line gap, is unchanged. */
  assert.match(CHATBOT, /hover-reveal" style=\{\{ display: "inline-flex", gap: 2, marginTop: 0 \}\}/, "chat thumbs row sits tight under the response - no line gap");
  assert.match(CHATBOT, /is-answered" style=\{\{ display: "inline-flex", marginTop: 2 \}\}/, "voted thumb keeps the same tight gap");
  /* PM 2026-12-27: trailing whitespace is still trimmed - \\s+$ catches a
     trailing space as well as a newline - AND runs of newlines INSIDE the
     answer now collapse, because a blank line rendered under pre-wrap was
     far taller than a soft-wrapped line's 1.35 leading ("the gap between
     the second last and the last line is inconsistent"). */
  assert.match(CHATBOT, /\.replace\(\/\\s\+\$\/, ""\)/, "trailing whitespace is trimmed so pre-wrap cannot paint a phantom line");
  assert.match(CHATBOT, /m\.text\.replace\(\/\\n\{2,\}\/g, "\\n"\)/, "and a blank line inside the answer cannot make one gap taller");
});

test("sign-up works in production: /signup/sent reads the live confirm link from Supabase; dev keeps the mailbox card", () => {
  const page = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/signup/sent/page.tsx"), "utf8");
  assert.match(page, /process\.env\.NODE_ENV === "production"/, "production branch present");
  assert.match(page, /fetchConfirmLinkForEmail/, "the link comes from Supabase, not the per-process outbox");
  assert.ok(!/outbox\(\)/.test(page), "the outbox is never read here");
  assert.match(page, /<Link href=\{confirmLink\}/, "production shows the link directly");
  assert.match(page, /dev && \(/, "the dev mailbox card is wrapped in the dev-only gate");
  const persist = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/lib/persist.ts"), "utf8");
  assert.match(persist, /export async function fetchConfirmLinkForEmail\(email: string\)/);
  const devMail = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/dev/mail/page.tsx"), "utf8");
  assert.match(devMail, /if \(process\.env\.NODE_ENV === "production"\) notFound\(\)/, "the dev mailbox still 404s in production");
  const confirm = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/app/signup/confirm/route.ts"), "utf8");
  assert.ok(!/notFound\(\)/.test(confirm), "the confirm route works in production");
});

test("hovering the gray ? badge says 'Unverified Profile' (PM 2026-12-18)", () => {
  const badge = readFileSync(join(import.meta.dirname, "..", "..", "src/frontend/components/VerifyBadge.tsx"), "utf8");
  assert.match(badge, /<title>Unverified Profile<\/title>/, "hover title");
  assert.match(badge, /aria-label="Unverified Profile"/);
  assert.ok(!badge.includes("Not verified yet"), "old wording gone");
});

describe("PM 2026-12-23: the satisfaction section has no dev-mailbox sentence", () => {
  test("the reports page does not mention the dev mailbox", () => {
    const src = readFileSync(join(import.meta.dirname, "..", "..", "src", "frontend", "app", "(app)", "reports", "page.tsx"), "utf8");
    assert.ok(!/dev mailbox|dev\/mail/.test(src), "the dev-mailbox sentence is removed from the satisfaction score section");
    assert.match(src, /Not rated yet\. An email goes out at day 30, 60 and 90/);
  });
});
