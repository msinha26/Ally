/* S11 — Chats, question by question (Journeys 3, 9, 14, 16)
 *
 * PM 2026-12-07, verbatim: "previous questions posted to all locals in an
 * area or selected locals should be listed in the order of date at which
 * update was obtained for the question. Update date is updated once any
 * local or selected local responds to the question. We should show the
 * question, date posted, date updated, posted to {Locals of {area}} or
 * posted to {name of the local}, Response. when question is posted to all
 * locals in the area, the response can comprise of response from different
 * locals in the area. Different response must be clearly distinguished and
 * made visible."
 *
 * This screen used to be THREAD-centric: one row per conversation. Three
 * locals answering one question produced three unrelated rows and the
 * question itself appeared three times, with nothing tying them together.
 * It is now QUESTION-centric - one card per question, every reply grouped
 * under it by the person who wrote it.
 *
 * The question a conversation came from stays on screen either way, which
 * is the original requirement (PRD 7.2 S12): a conversation with a
 * stranger is only legible with the question that produced it.
 */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { myQuestions } from "@/lib/store";
import { Empty } from "@/components/States";
import { QuestionsList } from "./QuestionsList";

export default async function ChatsPage() {
  await requireUser();
  const questions = myQuestions();
  const answered = questions.filter((q) => q.updatedAt !== null).length;

  return (
    <div className="wrap mid">
      {/* No back arrow: Chats is a tab at the same level as Home and the
         other tabs, not a screen pushed on top of one. */}
      <div className="page-head">
        <div>
          <h1 className="h1">Your questions</h1>
          <p className="meta" style={{ margin: 0 }}>
            {questions.length === 0
              ? "Questions you put to locals appear here, with their replies"
              : `${questions.length} posted · ${answered} with replies`}
          </p>
        </div>
        {/* PM 2026-12-16: renamed "Create" to "Ask New". Mic-first companion
            flow — speak what you're looking for, pick preferences, Ask, map
            of who was emailed, back here. */}
        <Link href="/chats/new" className="btn" style={{ minHeight: 42 }}>+ Ask New</Link>
      </div>

      {questions.length === 0 ? (
        <Empty
          title="You haven't asked anything yet"
          body="When you ask locals something, the question and every reply to it live here."
          action={{ label: "Ask a new question", href: "/chats/new" }}
        />
      ) : (
        <QuestionsList questions={questions} />
      )}
    </div>
  );
}
