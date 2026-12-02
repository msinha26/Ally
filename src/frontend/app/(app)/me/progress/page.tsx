/* Your progress moved into the Reports tab (item 21), and the rhythm half of
   it is now inline on the Rhythm screen (item 19). */

import { redirect } from "next/navigation";

export default function ProgressRedirect() {
  redirect("/reports");
}
