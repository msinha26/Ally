/* Signing out. A POST, so it cannot happen by following a link or
   prefetching one. */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { endSession } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/session";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (token) endSession(token);

  const response = NextResponse.redirect(new URL("/", request.url));
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
