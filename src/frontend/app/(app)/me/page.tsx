/* /me is now the Profile tab.

   The person's own page lives at /profile, so this route exists only to keep
   older links working. */

import { requireUser } from "@/lib/session";
import { redirect } from "next/navigation";

export default async function MeRedirect() {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  redirect("/profile");
}
