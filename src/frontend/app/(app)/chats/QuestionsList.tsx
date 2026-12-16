"use client";

import { useState } from "react";
import Link from "next/link";
import { VerifyBadge } from "@/components/VerifyBadge";
import { stamp, relative } from "@/lib/when";
import type * as store from "@/lib/store";

type Q = ReturnType<typeof store.myQuestions>[number];

/* PM 2026-12-16: Your Questions paginates - at most 6 questions/chats are
   shown before pagination; "Show more" reveals the next page of 6. */
export const QUESTIONS_PAGE = 6;

export function QuestionsList({ questions }: { questions: Q[] }) {
  const [pages, setPages] = useState(1);
  const visible = questions.slice(0, pages * QUESTIONS_PAGE);
  const remaining = questions.length - visible.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {visible.map((q) => (
        /* id so Home's history can link straight at one question. */
        <div
          key={q.request.id}
          id={`q-${q.request.id}`}
          className="card"
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          {/* PM 2026-12-16: the posted date sits in the SAME row as the
              question title, towards the right side; and BELOW the title,
              "Posted to ..." and the updated status share one row. Both
              dates are always shown and labelled - six questions asked in
              one sitting all read "just now" otherwise. */}
          <div className="row" style={{ alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <strong className="h2" style={{ fontSize: 15, minWidth: 0, flex: 1 }}>{q.questionText}</strong>
            <span className="muted" style={{ fontSize: 12, lineHeight: 1.6, whiteSpace: "nowrap" }}>
              Posted {stamp(q.postedAt)}
            </span>
          </div>
          <span className="muted" style={{ fontSize: 12 }}>
            Posted to {q.postedTo}
            {q.updatedAt
              ? <> · Updated {stamp(q.updatedAt)} <span>({relative(q.updatedAt)})</span></>
              : <> · Not updated yet</>}
          </span>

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
      {remaining > 0 && (
        <button
          type="button"
          className="chip"
          style={{ minHeight: 36, fontSize: 12, alignSelf: "flex-start" }}
          onClick={() => setPages((p) => p + 1)}
        >
          Show more ({remaining} more)
        </button>
      )}
    </div>
  );
}
