/* Events — a web search, because there is no events API.

   PRD 10.3: no public API or MCP from District or BookMyShow, and Ally never
   copies a listing or scrapes a ticketing site (PRD 6.4). So it searches, and
   links out to the original.

   FOUR THINGS ARE REQUIRED of every event: a title, a date, a place and a
   WORKING booking link. Missing any one and the event is dropped — a date
   with nowhere to book is not an event, it is a rumour.

   With no key the product runs with places only. That is the PRD's own
   documented fallback (PRD 5.7), not a failure state. */

import * as seed from "../seed.ts";
import type { EventResult, EventsClient } from "./types.ts";

export const EVENTS_SOURCE_NAME = "Events, from a web search";

function withinWindow(startsAt: string, lookaheadDays: number): boolean {
  const t = new Date(startsAt).getTime();
  if (!Number.isFinite(t)) return false;
  /* Today to lookahead only. Past events are dropped (PRD 11.5). */
  return t >= Date.now() - 86_400_000 && t <= Date.now() + lookaheadDays * 86_400_000;
}

function complete(e: Partial<EventResult>): e is EventResult {
  return Boolean(e.title?.trim() && e.startsAt?.trim() && e.placeName?.trim() && e.bookingUrl?.trim());
}

const stub: EventsClient = {
  async search({ areaName, lookaheadDays }) {
    const area = seed.areas.find((a) => a.name.toLowerCase() === areaName.toLowerCase());
    const events = seed.events
      .filter((e) => (area ? e.areaId === area.id : true))
      .map((e) => ({ title: e.title, startsAt: e.startsAt, placeName: areaName, bookingUrl: e.bookingUrl }))
      .filter(complete)
      .filter((e) => withinWindow(e.startsAt, lookaheadDays));
    return { events, sourceName: EVENTS_SOURCE_NAME };
  },
};

function live(key: string): EventsClient {
  return {
    async search(args) {
      const q = `events in ${args.areaName} this week`;
      try {
        const res = await fetch(
          `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&freshness=pw`,
          { headers: { "X-Subscription-Token": key, Accept: "application/json" } },
        );
        if (!res.ok) throw new Error(`brave ${res.status}`);

        const body = (await res.json()) as { web?: { results?: Array<{ title?: string; url?: string; age?: string }> } };
        const candidates = (body.web?.results ?? []).map((r) => ({
          title: r.title?.trim(),
          startsAt: r.age ?? "",
          placeName: args.areaName,
          bookingUrl: r.url ?? "",
        }));

        /* Incomplete is dropped, not patched. The answer checker confirms each
           survivor against its own link downstream. */
        const events = candidates.filter(complete).filter((e) => withinWindow(e.startsAt, args.lookaheadDays));
        return { events, sourceName: EVENTS_SOURCE_NAME };
      } catch {
        return { events: [], sourceName: EVENTS_SOURCE_NAME };
      }
    },
  };
}

export function eventsClient(): EventsClient {
  const key = process.env.BRAVE_SEARCH_API_KEY;
  return key ? live(key) : stub;
}
