/* PM report 2026-12-21, with the Home screenshot: "Troubleshoot why no
   places such as cafes, eateries etc are displayed in non essentials
   and FIX the issue."

   "You might like to explore these" held two cards - Venkateshwara
   Theatre 4K 3D and MLR Convention Centre - and no cafe or eatery at
   all, though the request's own categories read
   ['mall','cafe','eatery','restaurant'].

   MEASURED against the live Places API for KR Puram, Bengaluru: of the
   43 candidates the rail fetched, exactly TWO were nearest to KR
   Puram's own centroid - a park and a gym - and the area-membership
   filter threw away the other FORTY-ONE, every cafe and eatery among
   them.

   The filter (PM 2026-12-14, "Verify whether these places belong to the
   attached area in Sairang") was all-or-nothing: it stepped aside only
   when NOBODY was a member, so one member was enough to discard
   everybody else. "Nearest centroid" is a Voronoi cell, and Bengaluru's
   live registry has 298 areas, so that cell is a few hundred metres
   across while the search radius is five kilometres - almost everything
   walkable from KR Puram is nearer to some OTHER area's centroid. It
   was written for Sairang, where the registry is sparse and the cell is
   most of the locality.

   Run: node --test tests/unit/explore-rail-area-filter.test.ts
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AREA_BELONGS_KM } from "../../src/frontend/lib/rules.ts";

const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "store.ts"), "utf8");

describe("the area filter prefers this area's own; it never empties the rail", () => {
  test("THE DEFECT: two members no longer discard forty-one candidates", () => {
    assert.ok(!/areaNearest\(k\.result\.location\)\?\.id === attachedAreaId;\s*\n\s*const members = kept\.filter\(isMember\)/.test(STORE),
      "membership was the nearest-centroid test alone");
  });

  test("NEAREST, OR NEAR ENOUGH - the membership test is no longer a Voronoi cell", () => {
    assert.match(STORE, /\|\| rules\.metresBetween\(k\.result\.location, area\.centroid\)\s*\n?\s*<= rules\.AREA_BELONGS_KM \* 1000/,
      "a cafe 400 m away is in the neighbourhood whichever centroid happens to be closest");
    assert.equal(AREA_BELONGS_KM, 2, "an Indian urban locality is typically 1.5-3 km across");
  });

  test("the SAIRANG case the rule was written for still holds", () => {
    /* 6.2 km from Dawrpui Vengthar and nearest to Sairang: no reading of
       "in the area" covers it, and the widening must not let it in. */
    assert.ok(AREA_BELONGS_KM * 1000 < 6_200,
      "the belongs radius must not reach the next locality's centre");
  });

  test("NOTHING IS DISCARDED - the membership test became the ranking", () => {
    /* PM decision 2026-12-21, asked directly: when an area has only one
       or two places of its own, should the rail show just those, or
       fill up from the next locality? - "fill up with nearby places
       from the next locality." */
    assert.match(STORE, /const verified = kept;/);
    assert.match(STORE, /k\.outsideArea = !\(/, "a neighbour is marked, not deleted");
  });

  test("and with nothing discarded there is no gate left to flip", () => {
    /* The old shape was "everything when nobody matches, only the
       matches otherwise": non-monotonic - widen what counts as a match
       and the rail can SHRINK - and unstable across two builds of the
       same rail, which is how a card present before a like went missing
       after it. */
    assert.ok(!/kept\.some\(nearestIsThis\) \? members : kept/.test(STORE));
    assert.match(STORE, /non-monotonic/, "the reasoning sits where the next edit happens");
    assert.match(STORE, /there\s+is no gate left to flip/);
  });

  test("the removal flag is cleared, because nothing is removed", () => {
    /* It gates the vanish-backfill. The set stays - a hard filter that
       does remove candidates may be added here again - but the area
       test no longer feeds it. */
    assert.match(STORE, /areaFilteredRequests\.delete\(req\.id\);/);
    assert.ok(!/areaFilteredRequests\.add\(req\.id\)/.test(STORE));
  });

  test("the measurement is recorded where the next person will read it", () => {
    assert.match(STORE, /of 43\s*\n?\s*candidates, exactly TWO were nearest to KR Puram's own centroid/);
    assert.match(STORE, /298 areas/, "why a rule that worked in Sairang fails in Bengaluru");
  });
});

describe("the chatbot's box empties the moment a question is sent", () => {
  const CHATBOT = readFileSync(
    join(import.meta.dirname, "..", "..", "src", "frontend", "components", "HomeChatbot.tsx"), "utf8");

  test("THE REPORTED CASE: it is reset, not set through state", () => {
    /* PM 2026-12-21: "When user types question and presses enter -
       question must be cleared from the textbox." The action DID call
       setQuestion("") - but that is a transition update, and React
       replays an optimistic render against the last COMMITTED state, so
       the echo bubble and the thinking line appeared while the textarea
       still held every word until the whole round trip returned. */
    assert.match(CHATBOT, /formRef\.current\?\.reset\(\);/);
    /* Comments stripped: the note above the fix quotes the old call. */
    const code = CHATBOT.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/setQuestion/.test(code), "no state left to be deferred by a transition");
    assert.ok(!/useState/.test(code), "the box carries no React state at all now");
  });

  test("the textarea is uncontrolled, which is what makes reset work", () => {
    assert.match(CHATBOT, /defaultValue=""/);
    assert.ok(!/value=\{question\}/.test(CHATBOT));
    assert.match(CHATBOT, /<form\s*\n?\s*ref=\{formRef\}/);
  });

  test("it clears BEFORE the await, in the same tick as the echo", () => {
    const action = CHATBOT.slice(CHATBOT.indexOf("action={async (formData: FormData)"),
                                 CHATBOT.indexOf("await chatbotAskAction(formData);"));
    assert.ok(action.indexOf("formRef.current?.reset();") < action.indexOf("echoQuestion(asked)"),
      "cleared and echoed together - the wait is seconds long");
  });

  test("an empty submit clears nothing - there was nothing to send", () => {
    assert.match(CHATBOT, /if \(!asked\) return;\s*\n[\s\S]{0,200}?formRef\.current\?\.reset\(\);/);
  });
});
