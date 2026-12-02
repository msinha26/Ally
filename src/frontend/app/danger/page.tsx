/* "I'm in danger" became "Emergency" at /emergency (item 26). This route stays
   so that any link, bookmark or older build pointing at /danger still lands on
   the screen rather than a 404 — which, for this screen in particular, is the
   one thing that must never happen. */

import { redirect } from "next/navigation";

export default function DangerRedirect() {
  redirect("/emergency");
}
