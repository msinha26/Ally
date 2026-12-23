/* Confirming an address (item 1).

   A ROUTE HANDLER, not a page: a server component render may not write a
   cookie in Next 15, so the page version of this returned a 500 on every
   valid link — after burning the token, which left the person stuck. A route
   handler is allowed to set it, and a redirect is the whole response.

   Failure goes to /signup/expired, which explains which failure it was and
   offers a fresh link. */

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { confirmAccount, hydrateAuth, startSession } from "@/lib/auth";
import { SESSION_COOKIE } from "@/lib/session";
import { postSignInPath, roleForEmail } from "@/lib/rules";

export async function GET(request: NextRequest) {
  await hydrateAuth(true);
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const result = confirmAccount(token);

  if ("error" in result) {
    return NextResponse.redirect(new URL(`/signup/expired?reason=${result.error}`, request.url));
  }

  /* A moderator goes to the console. A newly confirmed person goes to consent
     first: nothing about them is kept until they agree (R-02). */
  const role = roleForEmail(result.account.email);
  const destination = role === "moderator" ? postSignInPath(role) : "/consent";

  const response = NextResponse.redirect(new URL(destination, request.url));
  response.cookies.set(SESSION_COOKIE, startSession(result.account.id), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 30 * 86_400,
  });
  return response;
}
