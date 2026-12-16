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
import { VerifyBadge } from "@/components/VerifyBadge";
import { stamp, relative } from "@/lib/when";

export default async function ChatsPage() {
  await requireUser();
  const questions = myQuestions();
  const answered = questions.filter((q) => q.updatedAt !== null).length;
  /* PM 2026-12-16: back from the chat list returns to the map of the LATEST
     question (it is on top), so map -> chats -> map is a loop; with no
     questions yet, back is simply Home. */
  const latest = questions[0];
  const backHref = latest ? `/requests/${latest.request.id}/people?from=home` : "/home";

  return (
    <div className="wrap mid">
      <Link href={backHref} className="back">{latest ? "← Map" : "← Home"}</Link>
      <div className="page-head">
        <div>
          <h1 className="h1">Your questions</h1>
          <p className="meta" style={{ margin: 0 }}>
            {questions.length === 0
              ? "Questions you put to locals appear here, with their replies"
              : `${questions.length} posted · ${answered} with replies`}
          </p>
        </div>
        {/* Create: mic-first companion flow — speak what you're looking
            for, pick preferences, Ask, map of who was emailed, back here. */}
        <Link href="/chats/new" className="btn" style={{ minHeight: 42 }}>+ Create</Link>
      </div>

      {questions.length === 0 ? (
        <Empty
          title="You haven't asked anything yet"
          body="When you ask locals something, the question and every reply to it live here."
          action={{ label: "Create a question", href: "/chats/new" }}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {questions.map((q) => (
            /* id so Home's history can link straight at one question. */
            <div
              key={q.request.id}
              id={`q-${q.request.id}`}
              className="card"
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <strong className="h2" style={{ fontSize: 15 }}>{q.questionText}</strong>

                {/* Both dates, always, and labelled. Six questions asked in
                    one sitting all read "just now" otherwise. */}
                <span className="muted" style={{ fontSize: 12, lineHeight: 1.6 }}>
                  Posted {stamp(q.postedAt)}
                  {q.updatedAt
                    ? <> · Updated {stamp(q.updatedAt)} <span>({relative(q.updatedAt)})</span></>
                    : <> · Not updated yet</>}
                </span>

                <span className="muted" style={{ fontSize: 12 }}>
                  Posted to {q.postedTo}
                </span>
              </div>

              {q.responses.length === 0 ? (
                <span className="muted" style={{ fontSize: 13 }}>
                  No replies yet. Ally will tell you the moment someone answers.
                </span>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <span className="meta">
                    {q.replyCount} {q.replyCount === 1 ? "reply" : "replies"}
                    {q.localCount > 1 && ` from ${q.localCount} locals`}
                  </span>

                  {/* One block per local, visibly separated: a question put
                      to a whole area comes back in several voices and the
                      person must be able to tell whose is whose. */}
                  {q.responses.map((g) => (
                    <div
                      key={g.threadId}
                      style={{
                        borderLeft: "3px solid var(--accent-mid)",
                        paddingLeft: 12,
                        display: "flex", flexDirection: "column", gap: 6,
                      }}
                    >
                      <div className="row" style={{ gap: 6, alignItems: "center" }}>
                        <strong style={{ fontSize: 13.5 }}>{g.person!.displayName}</strong>
                        <VerifyBadge verified={g.person!.verified} />
                        <Link href={`/chats/${g.threadId}`} style={{ fontSize: 12, marginLeft: "auto" }}>
                          Open chat
                        </Link>
                      </div>
                      {g.messages.map((m) => (
                        <div key={m.id} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                          <span style={{ fontSize: 13.5, lineHeight: 1.55 }}>{m.body}</span>
                          <span className="muted" style={{ fontSize: 11.5 }}>{stamp(m.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
