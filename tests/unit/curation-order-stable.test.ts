/* PM report 2026-12-27: "GH Patel College was the first item in the
   curation list. I bookmarked it, went to the Bookmarks tab,
   un-bookmarked it, clicked Home - and it was no longer there. Whatever
   curation I see on Home should stay the way it is when I go to another
   tab and come back."

   It was never the bookmark. recordFeedback only drops the cached lists
   on a LIKE (a taste signal); a save does not. What moved was the KEY
   those lists are cached under.

   homeListId(kind) = `${kind}:${searchScopeKey()}` and searchScopeKey
   carried searchAreaId() - an ID. An area's id depends on which source
   answered that fetch (Overpass -> area-osm-<n>, Google -> area-g-<name>)
   and the mirrors fail routinely, so one lambda resolves her stated home
   area "Bakrol" and the next cannot; searchAreaId then falls through to
   firstAreaId(), the alphabetically-first area of whatever set loaded.

   Her own rows show both keys, eight seconds apart:
     r-essentials:u-a562bcd4:area-osm-319090999   14:16:24
     r-essentials:u-a562bcd4:area-osm-320252752   14:16:32
   Two keys is two cached curations, so Home served a different one back.

   The NAME is what she chose and does not move between fetches.

   Run: node --test --experimental-strip-types tests/unit/curation-order-stable.test.ts */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const STORE = readFileSync(
  join(import.meta.dirname, "..", "..", "src/frontend/lib/store.ts"), "utf8");

const fnBody = (name: string) => {
  const at = STORE.indexOf(`export function ${name}(`);
  return at === -1 ? "" : STORE.slice(at, STORE.indexOf("\n}\n", at));
};

describe("the curation cache key does not move between fetches", () => {
  test("searchScopeKey is built from the area NAME, not its volatile id", () => {
    const body = fnBody("searchScopeKey");
    assert.ok(body, "searchScopeKey must be findable");
    assert.match(body, /searchAreaName/,
      "the key must use the name the person chose");
    assert.doesNotMatch(body, /return `\$\{actingUserId\(\)\}:\$\{searchAreaId\(\)\}/,
      "a bare area id in the key is what produced two caches for one person");
  });

  test("the id is still the fallback, for an area with no name yet", () => {
    assert.match(fnBody("searchScopeKey"), /searchAreaId\(\)/,
      "an area that has no name must still key something");
  });

  test("the landmark and position parts of the key are unchanged", () => {
    const body = fnBody("searchScopeKey");
    assert.match(body, /searchLandmark/);
    assert.match(body, /searchSeq/);
  });
});

describe("a bookmark does not rebuild the curation", () => {
  test("refreshForYou is a LIKE signal, never a save", () => {
    const at = STORE.indexOf("export function recordFeedback");
    const body = STORE.slice(at, STORE.indexOf("\n}\n", at));
    const like = body.indexOf('action === "like"');
    const refresh = body.indexOf("refreshForYou()");
    assert.ok(like !== -1 && refresh !== -1 && refresh > like,
      "only a taste signal may drop the cached rails - a bookmark is not one");
    assert.doesNotMatch(body.slice(0, like), /refreshForYou\(\)/,
      "nothing before the like branch may drop the rails");
  });
});

/* PM report 2026-12-27: "there is a gap between the second last and the
   last line which is inconsistent - make it consistent across all".

   The bubble is whiteSpace: pre-wrap, so a BLANK LINE inside the model's
   answer renders as a real empty line - far taller than the 1.35 leading
   a soft-wrapped line gets. Trailing newlines were already stripped;
   runs inside the text were not. */
describe("a chat bubble spaces every line the same", () => {
  const CHATBOT = readFileSync(
    join(import.meta.dirname, "..", "..", "src/frontend/components/HomeChatbot.tsx"), "utf8");

  test("runs of newlines inside the answer are collapsed", () => {
    assert.match(CHATBOT, /m\.text\.replace\(\/\\n\{2,\}\/g, "\\n"\)/,
      "a blank line in the text is what made one gap taller than the rest");
  });

  test("trailing whitespace is still trimmed", () => {
    assert.match(CHATBOT, /\.replace\(\/\\s\+\$\/, ""\)/);
  });

  test("pre-wrap stays, so a deliberate single break still breaks", () => {
    assert.match(CHATBOT, /whiteSpace: "pre-wrap"/);
  });
});
