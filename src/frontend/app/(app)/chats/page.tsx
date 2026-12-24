/* S11 - Chats, question by question (Journeys 3, 9, 14, 16)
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

  return (
    <div className="wrap mid">
      {/* No back arrow: Chats is a tab at the same level as Home and the
         other tabs, not a screen pushed on top of one. */}
      <div className="page-head">
        <div>
          <h1 className="h1" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            My Queries
            {questions.length > 0 && (
              <span className="pill pill-neutral" aria-label={`${questions.length} queries`}>
                {questions.length}
              </span>
            )}
          </h1>
          {/* The posted/response counts live on the tab row, computed per
              selected tab from the actual responses received - not here. */}
          {questions.length === 0 && (
            <p className="meta" style={{ margin: 0 }}>
              Ask your questions to locals here - their replies appear with them. Your chat
              conversation with Ally is shown here too.
            </p>
          )}
        </div>
        {/* PM 2026-12-17: renamed to "Find Company" - this flow is only for
            finding company for local errands. PM 2026-12-24: the button
            lives in the header only when there are queries; on the empty
            screen it sits BELOW the empty container instead (see below). */}
        {questions.length > 0 && (
          <Link href="/chats/new" className="btn" style={{ minHeight: 42 }}>+ Find Company →</Link>
        )}
      </div>

      {questions.length === 0 ? (
        /* NO SECOND BUTTON FOR THE SAME ACTION (PM 2026-12-21): there is
           exactly one "+ Find Company" on this screen whether or not the
           list is empty. PM 2026-12-24: when the list IS empty, that one
           button moves BELOW the "You haven't asked anything yet"
           container - not in the header, not duplicated under it. */
        <>
          <Empty
            title="You haven't asked anything yet"
            body="Ask locals a question, or chat with Ally from Home - the question and every reply, from locals or from Ally, live here."
          />
          <Link
            href="/chats/new"
            className="btn"
            style={{ minHeight: 42, alignSelf: "flex-start" }}
          >
            + Find Company →
          </Link>
        </>
      ) : (
        <QuestionsList questions={questions} />
      )}
    </div>
  );
}
