/* POST /api/address/check — is this office or college on the map?
 *
 * PM rule 2026-12-10: the anchor-address answer is judged by a map search,
 * never by the AI review's opinion of how complete the sentence sounded.
 * Only a definite "not found" sends the person back, and then the ask is
 * for the nearest landmark or the pin code - not a vague "say a bit more".
 *
 * Session-gated like every other paid route, and it returns a boolean and
 * nothing else: no coordinate is returned, logged or stored (R-05). */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireUser } from "@/lib/session";
import { checkAnchorAddress } from "@/lib/integrations/address";

export async function POST(request: NextRequest) {
  await requireUser();
  let body: { text?: string; city?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "bad json" }, { status: 400 });
  }
  const { ok } = await checkAnchorAddress(
    String(body.text ?? ""),
    String(body.city ?? ""),
  );
  return NextResponse.json({ ok });
}
