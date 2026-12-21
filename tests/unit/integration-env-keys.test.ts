/* Every API's key register must name the variable the code ACTUALLY reads.
 
   Found 2026-12-20, with the real .env.local in place: the events client
   authenticates to Brave Search -
 
     fetch("https://api.search.brave.com/...",
           { headers: { "X-Subscription-Token": key } })
 
   but eventsClient() was selecting that client on, and passing it,
   process.env.GOOGLE_MAPS_SERVER_KEY. BRAVE_SEARCH_API_KEY was set in the
   environment and read by nothing at all - it appeared once, as a label in
   the API register.
 
   So Brave was being sent a Google Maps key, rejected it, and the live
   client's own catch turned that into `{ events: [] }`. The events rail was
   empty every time, while integrationModes() - which reads the register,
   not the code - reported it live. A silent failure reported as healthy. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { CURATION_APIS } from "../../src/frontend/lib/integrations/index.ts";

const dir = join(import.meta.dirname, "..", "..", "src", "frontend", "lib", "integrations");
const read = (f: string) => readFileSync(join(dir, f), "utf8");
const EVENTS = read("events.ts");
const ALL = ["events.ts", "places.ts", "routes.ts", "geocoding.ts", "address.ts", "index.ts"]
  .map(read).join("\n");

describe("the register and the code agree on every key", () => {
  for (const api of CURATION_APIS) {
    test(`${api.id} reads ${api.envKey}`, () => {
      assert.ok(ALL.includes(`process.env.${api.envKey}`),
        `${api.id} is registered against ${api.envKey}, but nothing reads it - ` +
        "the register would report this API live while the client used another key");
    });
  }
});

describe("the events client uses the events key", () => {
  test("it selects on BRAVE_SEARCH_API_KEY", () => {
    const fn = /export function eventsClient\(\)[\s\S]*?\n\}/.exec(EVENTS)?.[0] ?? "";
    assert.ok(fn, "eventsClient must be findable");
    assert.match(fn, /process\.env\.BRAVE_SEARCH_API_KEY/);
    /* Comments stripped: the one above the selection explains which key it
       used to read, and naming it there is the point. */
    const code = fn.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/GOOGLE_MAPS_SERVER_KEY/.test(code),
      "a Google Maps key is not a Brave subscription token");
  });

  test("the token it sends is that same key", () => {
    assert.match(EVENTS, /"X-Subscription-Token": key/,
      "the live client's auth header - this is what the selection must feed");
  });
});
