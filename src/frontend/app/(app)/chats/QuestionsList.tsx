"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { VerifyBadge } from "@/components/VerifyBadge";
import { stamp, relative } from "@/lib/when";
import { responseFeedbackAction } from "@/lib/actions";
import type * as store from "@/lib/store";

type Q = ReturnType<typeof store.myQuestions>[number];

/* Pagination after 10 questions per category tab (All / Answered by Ally /
   Community); a ‹ 1 2 3 › pager navigates the pages. */
export const QUESTIONS_PAGE = 10;

type Tab = "all" | "ally" | "community";

/** Thumbs up/down on ONE reply, the way it is in the curation list.
 *  PM 2026-12-16: no share on responses - only like / dislike, stored as
 *  user -> question -> response -> like/dislike + datetime; a like awards
 *  the replying local a Lantern. Optimistic, like the curation thumbs. */
function ResponseVote({
  messageId, threadId, initial,
}: {
  messageId: string;
  threadId: string;
  initial: "like" | "dislike" | null;
}) {
  /* Optimistic, then corrected by the server's own verdict - the pair the
     card thumbs use (Trust.tsx, PM 2026-12-16). This component had only the
     first half, so a vote that did not land stayed lit (PM 2026-12-20). */
  const [vote, setVote] = useState<"like" | "dislike" | null>(initial);
  useEffect(() => { setVote(initial); }, [initial]);
  const baseBtn = {
    font: "inherit" as const, minHeight: 24, minWidth: 28, padding: "2px 0",
    display: "inline-flex" as const, alignItems: "center", justifyContent: "center",
    borderRadius: 999, cursor: "pointer", background: "transparent",
  };
  const up = vote === "like";
  const down = vote === "dislike";
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
      <form action={responseFeedbackAction} style={{ display: "inline-flex" }}>
        <input type="hidden" name="messageId" value={messageId} />
        <input type="hidden" name="threadId" value={threadId} />
        <input type="hidden" name="action" value="like" />
        <button
          type="submit"
          aria-pressed={up}
          aria-label={up ? "Liked this reply" : "Like this reply"}
          title={up ? "Liked" : "Like"}
          onClick={() => setVote(vote === "like" ? null : "like")}
          style={{
            ...baseBtn,
            border: `1px solid ${up ? "var(--lantern-ink)" : "var(--border)"}`,
            color: up ? "var(--lantern-ink)" : "var(--ink-muted)",
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill={up ? "currentColor" : "none"} stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3z" />
            <path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
          </svg>
        </button>
      </form>
      <form action={responseFeedbackAction} style={{ display: "inline-flex" }}>
        <input type="hidden" name="messageId" value={messageId} />
        <input type="hidden" name="threadId" value={threadId} />
        <input type="hidden" name="action" value="dislike" />
        <button
          type="submit"
          aria-pressed={down}
          aria-label={down ? "Disliked this reply" : "Dislike this reply"}
          title="Not helpful"
          onClick={() => setVote(vote === "dislike" ? null : "dislike")}
          style={{
            ...baseBtn,
            border: `1px solid ${down ? "var(--danger)" : "var(--border)"}`,
            color: down ? "var(--danger)" : "var(--ink-muted)",
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill={down ? "currentColor" : "none"} stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3z" />
            <path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" />
          </svg>
        </button>
      </form>
    </span>
  );
}

export function QuestionsList({ questions }: { questions: Q[] }) {
  /* Category tabs: All, Answered by Ally (home-chatbot questions),
     Community (posted to locals). Pagination is a pager - ‹ 1 2 3 › -
     after QUESTIONS_PAGE per tab, not just forward. */
  const [tab, setTab] = useState<Tab>("all");
  const [page, setPage] = useState(1);
  const allyCount = questions.filter((q) => q.isChatbot).length;
  const communityCount = questions.length - allyCount;
  const filtered =
    tab === "all" ? questions
    : tab === "ally" ? questions.filter((q) => q.isChatbot)
    : questions.filter((q) => !q.isChatbot);
  /* The counts follow the SELECTED tab and count ACTUAL responses received:
     Ally tab = queries put to the chatbot + Ally's answers in them;
     Community tab = queries posted to locals + reply messages from locals;
     All = both totals. */
  const allyResponses = questions
    .filter((q) => q.isChatbot)
    .reduce((n, q) => n + q.chatbotMessages.filter((m) => m.role === "ally").length, 0);
  const communityResponses = questions
    .filter((q) => !q.isChatbot)
    .reduce((n, q) => n + q.replyCount, 0);
  const postedCount = filtered.length;
  const responsesCount =
    tab === "ally" ? allyResponses
    : tab === "community" ? communityResponses
    : allyResponses + communityResponses;
  const tabs: Array<{ key: Tab; label: string; count: number }> = [
    { key: "all", label: "All", count: questions.length },
    { key: "ally", label: "Answered by Ally", count: allyCount },
    { key: "community", label: "Community", count: communityCount },
  ];
  /* PM 2026-12-16: the replies start COLLAPSED; clicking the reply-count
     pill expands them (name, date-time, text, thumbs). */
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const totalPages = Math.max(1, Math.ceil(filtered.length / QUESTIONS_PAGE));
  const current = Math.min(page, totalPages);
  const visible = filtered.slice((current - 1) * QUESTIONS_PAGE, current * QUESTIONS_PAGE);
  /* Switching category starts at that category's first page. */
  useEffect(() => { setPage(1); }, [tab]);
  const toggle = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Category tabs, reference look (PM 2026-12-22): full-width row with a
          hairline divider below, generous gaps; the active tab is a
          light-gray pill with dark semibold text, the others plain gray text
          with no fill, and NO counts on the tabs - the posted / responses
          line below carries the numbers. No search box - per the standing
          instruction. */}
      <div role="tablist" aria-label="Query categories" className="qtabs">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? "qtab is-active" : "qtab"}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <span className="muted" style={{ fontSize: 12 }}>
        {postedCount} posted · {responsesCount} {responsesCount === 1 ? "response" : "responses"} received
      </span>
      {visible.length === 0 ? (
        <span className="muted" style={{ fontSize: 13 }}>
          {tab === "ally"
            ? "Nothing answered by Ally yet - ask the home chatbot and it lands here."
            : tab === "community"
              ? "Nothing posted to the community yet."
              : "No queries yet."}
        </span>
      ) : (
        visible.map((q) => (
          <QuestionCard key={q.request.id} q={q} open={openIds.has(q.request.id)} onToggle={toggle} />
        ))
      )}
      {totalPages > 1 && (
        <div className="pager" role="navigation" aria-label="Questions pages" style={{ display: "flex", gap: 6, alignItems: "center", alignSelf: "flex-start" }}>
          <button
            type="button"
            className="chip"
            style={{ minHeight: 32, fontSize: 13, padding: "0 10px" }}
            disabled={current <= 1}
            aria-label="Previous page"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            ‹
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              className="chip"
              aria-current={n === current ? "page" : undefined}
              aria-label={`Page ${n}`}
              style={{
                minHeight: 32, fontSize: 13, padding: "0 10px",
                fontWeight: n === current ? 700 : 400,
                borderColor: n === current ? "var(--accent)" : "var(--border)",
              }}
              onClick={() => setPage(n)}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            style={{ minHeight: 32, fontSize: 13, padding: "0 10px" }}
            disabled={current >= totalPages}
            aria-label="Next page"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}

function QuestionCard({
  q, open, onToggle,
}: {
  q: Q;
  open: boolean;
  onToggle: (id: string) => void;
}) {
  return (
        /* id so Home's history can link straight at one question. */
        <div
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
          {/* A question put to the HOME CHATBOT was never posted to any local,
              so "Posted to locals of ... · Not updated yet" must not show for
              it - the caption is "Answered by Ally" instead, and the thread
              below is the chatbot's own Q&A. */}
          {q.isChatbot ? (
            <span className="muted" style={{ fontSize: 12 }}>
              Answered by Ally in the home chat · {stamp(q.postedAt)}
            </span>
          ) : (
          <span className="muted" style={{ fontSize: 12 }}>
            Posted to {q.postedTo}
            {q.updatedAt
              ? <> · Updated {stamp(q.updatedAt)} <span>({relative(q.updatedAt)})</span></>
              : <> · Not updated yet</>}
          </span>
          )}
          {/* PM 2026-12-24: one pin per area the question was posted to -
              a multi-select ask (max 5) shows every selected area, not
              just the primary one. Preference pins (interest #tags,
              gender) ride in the same row, just below the question. */}
          {!q.isChatbot && (q.areaNames.length > 0 || q.prefLabels.length > 0) && (
            <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }} aria-label="Areas and preferences this was posted with">
              {q.areaNames.map((n) => (
                <span
                  key={`a-${n}`}
                  className="pill pill-neutral"
                  style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12.5 }}
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                  {n}
                </span>
              ))}
              {q.prefLabels.map((n) => (
                <span
                  key={`p-${n}`}
                  className="pill pill-neutral"
                  style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12.5 }}
                >
                  {n}
                </span>
              ))}
            </span>
          )}

          {q.isChatbot ? (
            <>
              {/* The thread: the last question + answer in the chatbot is the
                  entry's question; the pill expands to show every previous
                  question and answer from the session, before the dismiss. */}
              <button
                type="button"
                className="pill pill-neutral"
                onClick={() => onToggle(q.request.id)}
                aria-expanded={open}
                aria-label={open ? "Hide the chat" : `Show ${q.chatbotMessages.filter((m) => m.role === "user").length} exchanges`}
                title={open ? "Hide the chat" : "Show the chat"}
                style={{
                  display: "inline-flex", gap: 6, alignItems: "center", alignSelf: "flex-start",
                  border: "1px solid var(--border)", borderRadius: 999, padding: "4px 12px",
                  background: "transparent", color: "var(--ink-muted)", cursor: "pointer",
                  font: "inherit", fontSize: 12.5,
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </svg>
                {q.chatbotMessages.filter((m) => m.role === "user").length} exchanges
              </button>
              {open && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {q.chatbotMessages.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        borderLeft: m.role === "ally" ? "3px solid var(--accent-mid)" : "3px solid var(--border)",
                        paddingLeft: 12,
                        display: "flex", flexDirection: "column", gap: 2,
                      }}
                    >
                      <span style={{ fontSize: 13.5, lineHeight: 1.55, fontWeight: m.role === "user" ? 600 : 400 }}>
                        {m.text}
                      </span>
                      <span className="muted" style={{ fontSize: 11.5 }}>
                        {m.role === "user" ? "You" : "Ally"} · {stamp(m.at)}
                        {/* The like / dislike the person gave this answer in
                            the home chat is shown here too, next to the
                            question and the response (display only - the
                            vote itself was cast in the chat). */}
                        {m.role === "ally" && m.vote && (
                          <span
                            role="img"
                            aria-label={m.vote === "like" ? "Liked in the home chat" : "Disliked in the home chat"}
                            title={m.vote === "like" ? "Liked" : "Disliked"}
                            style={{
                              display: "inline-flex", marginLeft: 6, verticalAlign: "-2px",
                              color: m.vote === "like" ? "var(--lantern-ink)" : "var(--danger)",
                            }}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor"
                              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              {m.vote === "like" ? (
                                <>
                                  <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3z" />
                                  <path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                                </>
                              ) : (
                                <>
                                  <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3z" />
                                  <path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" />
                                </>
                              )}
                            </svg>
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : q.responses.length === 0 ? (
            <span className="muted" style={{ fontSize: 13 }}>
              No replies yet. Ally will tell you the moment someone answers.
            </span>
          ) : (
            <>
              {/* PM 2026-12-16: the reply count is a pill with a bubble icon
                  and the number - NOT a blue filled circle - and clicking it
                  expands / collapses the replies. */}
              <button
                type="button"
                className="pill pill-neutral"
                onClick={() => onToggle(q.request.id)}
                aria-expanded={open}
                aria-label={open ? "Hide replies" : `Show ${q.replyCount} ${q.replyCount === 1 ? "reply" : "replies"}`}
                title={open ? "Hide replies" : "Show replies"}
                style={{
                  display: "inline-flex", gap: 6, alignItems: "center", alignSelf: "flex-start",
                  border: "1px solid var(--border)", borderRadius: 999, padding: "4px 12px",
                  background: "transparent", color: "var(--ink-muted)", cursor: "pointer",
                  font: "inherit", fontSize: 12.5,
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </svg>
                {q.replyCount}
                {q.localCount > 1 && ` from ${q.localCount} locals`}
              </button>

              {open && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {/* One block per local, visibly separated: a question put
                      to a whole area comes back in several voices and the
                      person must be able to tell whose is whose. Each reply
                      shows who answered, when, what they said, and thumbs to
                      like / dislike it - no share on responses. */}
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
                          <span className="muted" style={{ fontSize: 11.5 }}>
                            {stamp(m.createdAt)}
                          </span>
                          <ResponseVote messageId={m.id} threadId={g.threadId} initial={m.vote ?? null} />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
  );
}
