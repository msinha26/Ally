/* Forward geocoding - "can this office or college actually be found?"
 *
 * PM report 2026-12-10, on a complete and valid address being told "That
 * didn't answer the question yet": "This is a complete VALID address. The
 * message should not be prompted. Only when company name and address are
 * incorrect i.e cannot be found on map using backed search, as the user to
 * provide nearest landmark or pin code."
 *
 * So whether an address answer is good enough is a question for the MAP,
 * never for a model's opinion of how complete the sentence sounded. The AI
 * review cannot tell a real Kohima address from a vague one - it has never
 * seen Kohima - and its vague verdict was rejecting real addresses.
 *
 * NO COORDINATE IS RETURNED OR STORED (R-05, PRD 10.3). The only answer
 * this gives is whether the place exists, exactly as the reverse-geocoding
 * client is shaped: there is no field here for a point to survive in.
 */

import type { AddressClient } from "./types.ts";

const KEY = process.env.GOOGLE_MAPS_SERVER_KEY?.trim() || "";
const TIMEOUT_MS = 6000;

/** A six-digit Indian PIN, which on its own locates an address well enough
 *  for the question this answers. */
export const PIN_RE = /\b\d{6}\b/;

/* Without a key there is no map to ask, and refusing every address would be
   worse than accepting one - the person would be stuck on a question they
   have answered. So the stub accepts an answer that carries a PIN or reads
   like a place (a name of some length), and only an obviously empty or
   one-word reply is sent back for a landmark. It is a stub, and it is named
   as one rather than pretending to be a lookup. */
const stub: AddressClient = {
  async find({ text }) {
    const t = text.trim();
    if (!t) return { found: false };
    if (PIN_RE.test(t)) return { found: true };
    return { found: t.replace(/[^A-Za-z]+/g, " ").trim().split(/\s+/).length >= 2 };
  },
};

const live: AddressClient = {
  async find({ text, cityName }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const q = [text, cityName, "India"].filter(Boolean).join(", ");
      const url = "https://maps.googleapis.com/maps/api/geocode/json"
        + `?address=${encodeURIComponent(q)}&region=in&key=${KEY}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`geocode ${res.status}`);
      const body = await res.json() as { status?: string; results?: unknown[] };
      /* ZERO_RESULTS is the honest "not on the map". Any other failure is
         Ally's problem, not the person's, so it is not held against them. */
      if (body.status === "ZERO_RESULTS") return { found: false };
      if (body.status !== "OK") throw new Error(`geocode ${body.status}`);
      return { found: (body.results?.length ?? 0) > 0 };
    } finally {
      clearTimeout(timer);
    }
  },
};

let override: AddressClient | null = null;
export function setAddressClientForTests(c: AddressClient | null): void { override = c; }
export const addressStubForTests: AddressClient = stub;

export function addressClient(): AddressClient {
  return override ?? (KEY ? live : stub);
}

/** Whether the answer locates the place, and what to ask for when it does
 *  not. A lookup that FAILS (network, quota, a bad key) is not the person's
 *  fault and never sends them back - only a definite "not on the map" does. */
export async function checkAnchorAddress(
  text: string, cityName: string,
): Promise<{ ok: boolean }> {
  if (!text.trim()) return { ok: false };
  try {
    const { found } = await addressClient().find({ text, cityName });
    return { ok: found };
  } catch {
    return { ok: true };
  }
}
