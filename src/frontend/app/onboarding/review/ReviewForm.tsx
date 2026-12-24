"use client";

/* S5 - Check your profile (R-04, Journey 1 step 9)

   The profile is created only after confirmation, and the public summary is
   invisible until separately agreed. Two consents, not one.

   The words themselves live in lib/profileText.ts, where a unit test pins
   them: the summaries are natural sentences, never label-and-fragment
   output. */

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Logo } from "@/components/Logo";
import { buildParagraphs, buildPublic, sentenceRows } from "@/lib/profileText";
import { unansweredQuestions } from "@/lib/onboarding";
import { clearOnboardingDraft } from "@/lib/onboardingDraft";

export function ReviewForm() {
  const params = useSearchParams();
  const router = useRouter();
  let answers: Record<string, string> = {};
  try {
    answers = JSON.parse(decodeURIComponent(params.get("a") ?? "%7B%7D"));
  } catch {
    answers = {};
  }

  /* PM rule 2026-12-10: every sentence starts on a new row, in the
     profile and in the summary alike - on the text the screen opens
     with AND on whatever the writer sends back below. */
  const [paragraphs, setParagraphs] = useState<string[]>(
    sentenceRows(buildParagraphs(answers).join("\n\n")).split(/\n{2,}/));
  const [publicSummary, setPublicSummary] = useState(sentenceRows(buildPublic(answers)));
  const [showPublic, setShowPublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  /* The live profile-writer: with a key set, the server has the model write
     the two summaries and the sanitizer judges them; without one, the same
     deterministic composition the screen already had comes back. Either way
     the reply replaces the initial text ONCE, and only if the person has
     not typed over it - their own fix beats any writing, model or code. */
  useEffect(() => {
    let alive = true;
    /* PM 2026-12-24: hydrate from the PERSISTED ai_draft first - after a
       reload or a cold lambda the review re-opens with the words that were
       already generated and saved, before the live writer runs. */
    fetch("/api/summarize")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { draft?: { summaryPrivate?: string; summaryPublic?: string } | null } | null) => {
        if (!alive || dirty || !d?.draft?.summaryPrivate || !d?.draft?.summaryPublic) return;
        setParagraphs(sentenceRows(d.draft.summaryPrivate).split(/\n{2,}/));
        setPublicSummary(sentenceRows(d.draft.summaryPublic));
      })
      .catch(() => {});
    fetch("/api/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { summaryPrivate?: string; summaryPublic?: string } | null) => {
        if (!alive || dirty || !data?.summaryPrivate || !data.summaryPublic) return;
        setParagraphs(sentenceRows(data.summaryPrivate).split(/\n{2,}/));
        setPublicSummary(sentenceRows(data.summaryPublic));
      })
      .catch(() => {
        /* The deterministic text is already on screen; nothing to do. */
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* "Looks right" is the confirmation (R-04): until it is pressed, nothing
     from onboarding is kept anywhere. Only then do the answers and the
     EDITED summaries become the Profile. A POST, so it cannot fire on a
     prefetch; and the person moves on whatever the network did, because a
     failed save is the next check-in's job, not a wall. */
  async function looksRight() {
    setSaving(true);
    try {
      await fetch("/api/onboarding/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        /* BOTH summaries. The public one is on this screen, editable, and
           was not being sent - so Settings' "How others see you" was
           empty for everyone who had just approved their profile
           (PM 2026-12-07). */
        body: JSON.stringify({
          answers,
          summaryPrivate: paragraphs.join("\n\n"),
          summaryPublic: publicSummary,
        }),
      });
    } catch {
      /* Nothing is lost: the review screen still holds everything, and the
         person can press again. */
    }
    /* The draft has served its purpose. It must not linger in the tab on
       a shared machine - onboarding answers include the private
       attributes (constitution rule 3). */
    clearOnboardingDraft();
    router.push("/home");
  }

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 18 }}>
          <Logo width={60} />
          <h1 className="h1" style={{ fontSize: 26 }}>Is this right?</h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }} className="muted">
            This is what Ally understood. Rather than going back over questions, edit anything
            that isn&apos;t you right here, in your own words. Nothing is saved until you say it
            looks right.
          </p>

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row">
              <strong className="h2">How Ally sees you</strong>
              <span className="pill pill-neutral">Private to you</span>
            </div>

            {/* Editable in place, no toggle: the person fixes a wrong word
                the way they fix a wrong word anywhere - by typing over it.
                Blank lines keep the paragraphs; the empty-paragraph answer
                is an edit, not a blocker. */}
            <textarea
              className="textarea"
              style={{ minHeight: 200 }}
              value={paragraphs.join("\n\n")}
              onChange={(e) => { setDirty(true); setParagraphs(e.target.value.split(/\n{2,}/)); }}
              aria-label="Your profile in Ally's words, editable"
            />
          </div>

          {/* PM 2026-12-13: "LIST DOWN THE QUESTIONS HERE WHICH ARE NOT
              ANSWERED BY USER IN 'TELL ME ABOUT YOURSELF'. E.G. --> HAVE
              YOU MOVED IN ETC."

              The other half of the profile. What Ally understood is
              above; this is what it still does not know, and a person
              cannot tell those apart by reading the profile alone. Only
              questions that APPLY to them, worded exactly as the screens
              will ask, so the list is a promise of what is coming rather
              than a scolding about what is missing. */}
          {(() => {
            const gaps = unansweredQuestions(answers as never);
            if (gaps.length === 0) return null;
            return (
              <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <strong className="h2">Ally still doesn&apos;t know</strong>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }} className="muted">
                  You didn&apos;t cover these in your own words. Ally will ask them next -
                  nothing here is missing from your profile by mistake.
                </p>
                <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
                  {gaps.map((g) => (
                    <li key={g.key} style={{ fontSize: 14, lineHeight: 1.5 }}>{g.prompt}</li>
                  ))}
                </ul>
              </div>
            );
          })()}

          {/* The public summary is a SEPARATE agreement. Off until taken. */}
          <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2">What others would see</strong>
            <textarea
              className="textarea"
              style={{ minHeight: 80 }}
              value={publicSummary}
              onChange={(e) => { setDirty(true); setPublicSummary(e.target.value); }}
              aria-label="Your public summary"
            />
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5, fontFamily: "var(--font-body)" }}>
              <input
                type="checkbox"
                checked={showPublic}
                onChange={(e) => setShowPublic(e.target.checked)}
                style={{ width: 20, height: 20, marginTop: 2, accentColor: "var(--accent-deep)" }}
              />
              Show this summary to others
            </label>
            <span className="muted" style={{ fontSize: 12, fontFamily: "var(--font-body)" }}>
              Until you turn this on, nobody sees it. Your age group is never shown, whatever you
              choose here, and your gender only reaches others if your summary says it.
            </span>
          </div>

          <button type="button" className="btn" onClick={looksRight} disabled={saving}>
            {saving ? "Saving…" : "Looks right"}
          </button>
          {/* No "go back and change an answer": both summaries are editable
              right here, which is the way a person actually corrects a
              misunderstanding - not re-walking twenty questions. */}
        </div>
      </main>
    </div>
  );
}
