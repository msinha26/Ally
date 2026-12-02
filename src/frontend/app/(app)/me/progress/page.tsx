/* Your progress moved into the Reports tab (item 21), and the rhythm half of
   it is now inline on the Rhythm screen (item 19). */

import { requireUser } from "@/lib/session";
import { redirect } from "next/navigation";

export default async function ProgressRedirect() {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();

  redirect("/reports");
}
