/* /me is now /settings (item 20).

   The profile and every control moved to the Settings tab, so this route
   exists only to keep older links working. */

import { redirect } from "next/navigation";

export default function MeRedirect() {
  redirect("/settings");
}
