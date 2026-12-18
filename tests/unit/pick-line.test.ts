/**
 * The card and the pop-up must name a place the same way.
 *
 * PM report 2026-12-07, verbatim: "Still, what I see that in the pop-up,
 * railway station is shown, but on the curation screen, metro station is
 * shown. Ensure that there's no discrepancy and everything is getting
 * fetched from the API. There's nothing which is hard-coded or there's no
 * incorrect categorization done. Please fix it for all the recommendations
 * where you see that there are discrepancy."
 *
 * The cause was not a hard-coded label: both screens call format.ts
 * usefulFor. The cause was WHEN. The card's line was baked into
 * pick.whyItFits when the request was built, while the detail pop-up
 * recomputed it live from the API on every view - so after any wording
 * or data change the two screens disagreed for every pick built before
 * it, and the in-memory store (globalThis) survives Next dev hot reload,
 * which is exactly when this was seen.
 *
 * The pick now carries the raw API facts (categories, review summary) and
 * the line is computed at render time. These pins hold that in place.
 */

import { test, describe } from "node:test";
import assert from "node:assert";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { pickWhyItFits } from "../../src/frontend/lib/store.ts";
import { usefulFor } from "../../src/frontend/lib/format.ts";
import type { Pick } from "../../src/frontend/lib/types.ts";

const ROOT = import.meta.dirname + "/../..";

function aPlace(over: Partial<Pick>): Pick {
  return {
    id: "pk-test",
    rank: 0,
    name: "Test place",
    placeId: "gp-test",
    eventId: null,
    distanceM: 500,
    travelTimeS: null,
    travelMode: null,
    reason: "close to you",
    source: {
      name: "Google Places",
      date: "2026-12-07",
      confidence: "medium",
      confidenceReason: "test",
      openUrl: "https://maps.google.com",
    },
    safetyFlag: null,
    unbacked: false,
    saved: false,
    categories: [],
    whyItFits: [],
    reviewSummary: null,
    travelTimeEstimated: false,
    startsAt: null,
    ...over,
  };
}

describe("pickWhyItFits: one line, one source of truth", () => {
  test("THE REPORT: a railway halt on the card is a railway station, same as the pop-up", () => {
    const pk = aPlace({
      categories: ["train_station", "transit_station", "point_of_interest"],
      reviewSummary: "a halt on the Sealdah line",
    });
    const card = pickWhyItFits(pk);
    assert.match(card[0], /railway station/);
    /* The detail page draws the same line from the same function over the
       same categories - the two screens cannot disagree. */
    assert.equal(card[0], usefulFor(["train_station", "transit_station", "point_of_interest"], "a halt on the Sealdah line"));
  });

  test("category order never flips the kind of station", () => {
    const a = pickWhyItFits(aPlace({ categories: ["transit_station", "train_station"] }))[0];
    const b = pickWhyItFits(aPlace({ categories: ["train_station", "transit_station"] }))[0];
    assert.match(a, /railway station/);
    assert.match(b, /railway station/);
    const m = pickWhyItFits(aPlace({ categories: ["subway_station", "transit_station"] }))[0];
    assert.match(m, /metro station/);
  });

  test("taste signals come first, unchanged; the API line only fills the gap", () => {
    const lines = pickWhyItFits(aPlace({ categories: ["cafe"], whyItFits: ["quiet, which suits you"] }));
    assert.deepEqual(lines, ["quiet, which suits you"]);
    const fallback = pickWhyItFits(aPlace({ categories: ["cafe"], whyItFits: [] }));
    assert.match(fallback[0], /coffee|cafe|sit/i);
  });

  test("PIN: the line is no longer baked into the pick at build time", () => {
    const storeSrc = readFileSync(ROOT + "/src/frontend/lib/store.ts", "utf8");
    /* The exact expression that baked a stale label into every card. */
    assert.ok(
      !storeSrc.includes("whyItFits: k.because.length > 0 ? k.because : [usefulFor("),
      "the card's place description must not be baked into pick.whyItFits at build time",
    );
    assert.ok(
      storeSrc.includes("reviewSummary: k.result.reviewSummary"),
      "the pick carries the API review summary so the line can be computed at render time",
    );
    /* Every card render goes through the render-time helper. */
    /* PM 2026-12-18: /ask/[requestId] now redirects to /chats, so it no
       longer renders a card - the card render lives on the home rail. */
    for (const page of [
      "src/frontend/app/(app)/home/page.tsx",
    ]) {
      const src = readFileSync(ROOT + "/" + page, "utf8");
      assert.ok(
        !src.includes("whyItFits={pk.whyItFits}"),
        `${page} must render pickWhyItFits(pk), not the stored string`,
      );
      assert.ok(src.includes("pickWhyItFits(pk)"), `${page} renders the live line`);
    }
  });

  test("PIN: no screen invents its own kind of station", () => {
    /* The only vocabulary that names a station is format.ts, built from the
       API's own categories (PM: "There's nothing which is hard-coded or
       there's no incorrect categorization done"). Nothing else in the app
       hard-codes one. */
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const name of readdirSync(dir)) {
        const full = dir + "/" + name;
        if (statSync(full).isDirectory()) out.push(...walk(full));
        else out.push(full);
      }
      return out;
    };
    const srcFiles = walk(ROOT + "/src/frontend").filter((f) => /\.(ts|tsx)$/.test(f));
    assert.ok(srcFiles.length > 50, "the walk must have found the frontend source");
    const offenders: string[] = [];
    for (const f of srcFiles) {
      let src = readFileSync(f, "utf8");
      /* Comments quote the PM's own reports, which name stations; only CODE
         is checked. */
      src = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      /* A landmark the PERSON may type is their words, not Ally's
         categorisation of a place. */
      src = src.replace(/e\.g\. near the metro station/g, "");
      if (/metro station|railway station/i.test(src) && !f.endsWith("lib/format.ts")) {
        offenders.push(f);
      }
    }
    assert.deepEqual(offenders, [], "only format.ts may name kinds of station");
  });
});
