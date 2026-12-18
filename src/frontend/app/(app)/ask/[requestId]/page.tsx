/* S8 - Ask, results (Journeys 2, 4, 9)

   The three mode chips are pre-selected from the question and switchable.
   "Ask locals instead" is ALWAYS present, even on a good answer (R-10), and is
   worded and shaped the same on every screen (item 32).

   Four states, each a distinct render: answered with picks, answered with a
   fact, not sure, and awaiting the person's go-ahead to notify locals. */

import { requireUser } from "@/lib/session";
import * as areas from "@/lib/areas";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isLiked, notifiedFor, pickWhyItFits, requestById, sourcesFor } from "@/lib/store";
import { PickCard, SourceLink } from "@/components/Trust";
import { NoLocals, NotSure } from "@/components/States";
import { AskLocalsForm } from "./Controls";
import { ASK_LOCALS_LABEL } from "@/components/AskLocals";

export default async function AskResultPage() {
  /* Identity first (a layout and its page render concurrently). */
  await requireUser();
  /* PM 2026-12-18: this screen is redundant and must never be called - the
     chat list with the Company CTA carries the question instead. Any deep
     link or stale redirect lands here and is sent on. */
  redirect("/chats");
}
