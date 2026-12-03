"use client";

/* S4 — Onboarding (Journey 1 step 8). S5 follows at /onboarding/review.

   The catalogue, the branching and the coverage rule live in
   lib/onboarding.ts and lib/coverage.ts, so they can be tested. This file only
   renders them. Both modules carry the note about the five mandatory
   questions and how that diverges from R-03. */

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/Logo";
import { COVERAGE_LABEL, coveredTopics, listSentence } from "@/lib/coverage";
import {
  ABOUT_YOU_CHIPS, AREAS, GROUP_LABEL, MOVE_FROM_OPTIONS, MULTI_SEP, SAMPLE_SPEECH,
  applicableFor, type Answers,
} from "@/lib/onboarding";

export default function OnboardingPage() {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>({});
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [i, setI] = useState(0);
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState("");
  const [detail, setDetail] = useState("");
  const [justCovered, setJustCovered] = useState<string[]>([]);
  /* A multi-select's live state: which options are on right now. Hydrated
     from the stored answer when the person comes back to the question. */
  const [multi, setMulti] = useState<string[]>([]);
  /* A custom entry typed beside the chips on "looking for". */
  const [custom, setCustom] = useState("");

  const addCustom = () => {
    const v = custom.trim();
    if (!v) return;
    setMulti([...new Set([...multiNow, v])]);
    setCustom("");
    setDraft(" ");
  };

  const applicable = useMemo(() => applicableFor(answers), [answers]);
  const index = Math.min(i, applicable.length - 1);
  const q = applicable[index];

  const answeredCount = applicable.filter((x) => answers[x.key] !== undefined || skipped[x.key]).length;
  const pct = Math.round((answeredCount / Math.max(1, applicable.length)) * 100);

  const options = q.optionsFor ? q.optionsFor(answers) : q.options;
  /* The prompt can be worded for who the person said they are. */
  const prompt = q.promptFor?.(answers) ?? q.prompt;
  const storedMulti = q.type === "multi" ? (answers[q.key] ?? "").split(MULTI_SEP).filter(Boolean) : [];
  const multiNow = draft !== "" ? multi : storedMulti;
  const current =
    q.type === "multi" ? multiNow.join(MULTI_SEP) : draft !== "" ? draft : answers[q.key] ?? "";
  const needsDetail = q.needsDetailWhen !== undefined && current === q.needsDetailWhen;
  /* A hard rule on the answer (letters only for a name, a real city for a
     place) shows its own message and keeps Next disabled. Only judged once
     there is something to judge, so an empty field is not "wrong". */
  const ruleError = current.trim() !== "" && q.validate ? q.validate(current) : null;
  const canContinue =
    current.trim() !== "" && !ruleError && (!needsDetail || detail.trim() !== "");
  const isLast = index + 1 >= applicable.length;

  /* City suggestions for "where did you move from": typed prefix, capped,
     so the list is never a wall. The datalist covers keyboard users too. */
  const cityMatches = useMemo(() => {
    if (q.key !== "moved_from" || !current.trim()) return [];
    const needle = current.trim().toLowerCase();
    return MOVE_FROM_OPTIONS.filter((o) => o.toLowerCase().startsWith(needle)).slice(0, 6);
  }, [q.key, current]);


  function commit(value: string | null) {
    const stored = value !== null && needsDetail ? `${value} — ${detail.trim()}` : value;

    const nextAnswers: Answers = { ...answers };
    const nextSkipped = { ...skipped };
    if (stored === null) {
      nextSkipped[q.key] = true;
      delete nextAnswers[q.key];
    } else {
      nextAnswers[q.key] = stored;
      nextSkipped[q.key] = false;
    }

    /* Report what question 3 covered, so the shorter flow is legible rather
       than just mysteriously shorter. */
    if (q.key === "about_you" && stored) setJustCovered(coveredTopics(stored));
    else if (justCovered.length > 0) setJustCovered([]);

    setAnswers(nextAnswers);
    setSkipped(nextSkipped);
    setDraft("");
    setMulti([]);
    setCustom("");
    setDetail("");
    setListening(false);

    /* Recompute against the NEW answers: answering question 3 can remove
       several later questions, so the old list is the wrong thing to count. */
    const nextApplicable = applicableFor(nextAnswers);
    const here = nextApplicable.findIndex((x) => x.key === q.key);
    const next = here === -1 ? index : here + 1;

    if (next >= nextApplicable.length) {
      router.push(`/onboarding/review?a=${encodeURIComponent(JSON.stringify(nextAnswers))}`);
      return;
    }
    setI(next);
  }

  function goBack() {
    setDraft("");
    setMulti([]);
    setCustom("");
    setDetail("");
    setJustCovered([]);
    setI(Math.max(0, index - 1));
  }

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 18 }}>
          <div className="row">
            <Logo width={60} />
            {/* Pausing is not skipping: a mandatory question can still wait. */}
            <Link href="/home" style={{ fontSize: 13 }}>Save and finish later</Link>
          </div>

          <div>
            <div className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
            <p className="label" style={{ marginTop: 8 }}>
              {GROUP_LABEL[q.group]} · question {index + 1} of {applicable.length}
            </p>
          </div>

          {/* What question 3 already answered, and how many questions it saved. */}
          {justCovered.length > 0 && (
            <div className="notice notice-info" role="status">
              <strong>Thanks, that covered a lot.</strong>
              <span style={{ display: "block", marginTop: 4 }}>
                You told Ally about {listSentence(justCovered.map((k) => COVERAGE_LABEL[k]))}, so{" "}
                {justCovered.length === 1
                  ? "that question is"
                  : `those ${justCovered.length} questions are`}{" "}
                skipped.
              </span>
            </div>
          )}

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14, padding: 20 }}>
            <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
              <h1 className="h1" style={{ fontSize: 22 }}>{prompt}</h1>
              {q.mandatory && <span className="pill pill-accent">Mandatory</span>}
            </div>

            {q.help && (
              q.privateNote ? (
                <span
                  className="pill pill-neutral"
                  style={{ fontSize: 12, padding: "8px 12px", lineHeight: 1.45, whiteSpace: "normal", display: "block" }}
                >
                  {q.help}
                </span>
              ) : (
                <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }} className="muted">{q.help}</p>
              )
            )}

            {/* ---- the control for this question type ---- */}

            {(q.type === "text" || q.type === "money") && (
              <input
                className="input"
                inputMode={q.type === "money" ? "numeric" : "text"}
                placeholder={q.type === "money" ? "₹" : ""}
                value={current}
                onChange={(e) => setDraft(e.target.value)}
                aria-label={prompt}
              />
            )}

            {/* City and state, picked from a validated list: what is stored
                is a real place, spelled one way. */}
            {q.type === "city" && (
              <>
                <input
                  className="input"
                  list="move-from-cities"
                  placeholder="Start typing your city"
                  value={current}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label={prompt}
                />
                <datalist id="move-from-cities">
                  {MOVE_FROM_OPTIONS.map((o) => <option key={o} value={o} />)}
                </datalist>
                {cityMatches.length > 0 && cityMatches.every((o) => o !== current.trim()) && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {cityMatches.map((o) => (
                      <button
                        key={o} type="button"
                        className={current === o ? "chip chip-on" : "chip"}
                        onClick={() => setDraft(o)} aria-pressed={current === o}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* The rule's own words, so the person is never left guessing
                what "invalid" means. */}
            {ruleError && (
              <span className="notice notice-warn" role="alert" style={{ padding: "8px 12px", fontSize: 13 }}>
                {ruleError}
              </span>
            )}

            {q.type === "time" && (
              <input
                className="input" type="time" value={current}
                onChange={(e) => setDraft(e.target.value)} aria-label={prompt}
              />
            )}

            {q.type === "long" && (
              <>
                <textarea
                  className="textarea"
                  style={{ minHeight: q.key === "about_you" ? 150 : 96 }}
                  value={listening ? "Listening…" : current}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label={prompt}
                  placeholder="Type, or tap the mic"
                />
                <button
                  type="button"
                  className="btn2"
                  onClick={() => {
                    if (listening) return;
                    setListening(true);
                    setTimeout(() => {
                      setListening(false);
                      setDraft((d) => (d ? `${d} ` : "") + (SAMPLE_SPEECH[q.key] || SAMPLE_SPEECH.default));
                    }, 900);
                  }}
                >
                  {listening ? "Listening…" : "🎙 Speak instead"}
                </button>
                {draft !== "" && !listening && (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Check this reads right before you continue. You can edit it.
                  </span>
                )}
                {/* Topic chips on question 3: the subtext's asks, as prompts
                    a person taps instead of a paragraph they skip. Each chip
                    drops a starter into the answer box; whatever it covers,
                    Ally won't ask again. */}
                {q.key === "about_you" && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {ABOUT_YOU_CHIPS.map((c) => (
                      <button
                        key={c.key} type="button"
                        className="chip"
                        title={`Add "${c.label}" to your answer`}
                        onClick={() => setDraft((d) => (d ? `${d.trim()} ${c.seed}` : c.seed))}
                      >
                        ✎ {c.label}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {q.type === "choice" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {options!.map((o) => (
                  <button
                    key={o}
                    type="button"
                    className={current === o ? "chip chip-on" : "chip"}
                    onClick={() => { setDraft(o); if (o !== q.needsDetailWhen) setDetail(""); }}
                    aria-pressed={current === o}
                  >
                    {o}
                  </button>
                ))}
              </div>
            )}

            {/* "Something else" has to say what. */}
            {needsDetail && (
              <label className="field">
                {q.detailPrompt ?? "Tell us more"}
                <input
                  className="input"
                  value={detail}
                  onChange={(e) => setDetail(e.target.value)}
                  placeholder="A sentence is plenty"
                />
                <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
                  Needed, so Ally knows what to plan around.
                </span>
              </label>
            )}

            {q.type === "area" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {AREAS.filter((a) => q.key !== "anchor_address" || a !== "Not sure yet").map((o) => (
                  <button
                    key={o} type="button"
                    className={current === o ? "chip chip-on" : "chip"}
                    onClick={() => setDraft(o)} aria-pressed={current === o}
                  >
                    {o}
                  </button>
                ))}
                {q.key === "home_area" && (
                  <button type="button" className="chip" onClick={() => setDraft("HSR Layout")}>
                    📍 Find my location
                  </button>
                )}
              </div>
            )}

            {/* Multi-select: tap as many as fit. Tapping one does not turn
                another off — a person is more than one label. */}
            {q.type === "multi" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {[...options!, ...multiNow.filter((x) => !options!.includes(x))].map((o) => (
                  <button
                    key={o} type="button"
                    className={multiNow.includes(o) ? "chip chip-on" : "chip"}
                    onClick={() => {
                      const next = multiNow.includes(o)
                        ? multiNow.filter((x) => x !== o)
                        : [...multiNow, o];
                      setMulti(next);
                      /* A single space, not "touched": the draft only says
                         "this question is live now". Empty multi then shows
                         an empty board, not the old answer back. */
                      setDraft(" ");
                    }}
                    aria-pressed={multiNow.includes(o)}
                  >
                    {o}
                  </button>
                ))}
                {q.key === "home_area" && (
                  <button type="button" className="chip" onClick={() => { setMulti([...new Set([...multiNow, "HSR Layout"])]); setDraft(" "); }}>
                    📍 Find my location
                  </button>
                )}
                {multiNow.length > 0 && (
                  <span className="muted" style={{ fontSize: 12, width: "100%" }}>
                    {multiNow.length} picked. Tap one again to take it off.
                  </span>
                )}
                {/* "What are you looking for from Ally": the chips are short
                    starting points, and the person's own words go beside
                    them — typed in, added to the same selection. */}
                {q.key === "looking_for" && (
                  <div style={{ display: "flex", gap: 8, width: "100%", marginTop: 4 }}>
                    <input
                      className="input"
                      placeholder="Or type your own…"
                      value={custom}
                      onChange={(e) => setCustom(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCustom();
                        }
                      }}
                      aria-label="Type what you're looking for"
                    />
                    <button type="button" className="btn2" onClick={addCustom}>Add</button>
                  </div>
                )}
              </div>
            )}

            {q.type === "boolean" && (
              <div style={{ display: "flex", gap: 8 }}>
                {["Yes", "No"].map((o) => (
                  <button
                    key={o} type="button"
                    className={current === o ? "chip chip-on" : "chip"} style={{ flex: 1 }}
                    onClick={() => setDraft(o)} aria-pressed={current === o}
                  >
                    {o}
                  </button>
                ))}
              </div>
            )}

            {q.type === "tags" && (
              <>
                <input
                  className="input"
                  placeholder="malls, crowded bars, big events"
                  value={current}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label={prompt}
                />
                <span className="muted" style={{ fontSize: 12 }}>Separate with commas.</span>
              </>
            )}

            <div className="row" style={{ marginTop: 4, gap: 8 }}>
              {index > 0 && (
                <button type="button" className="btn2" style={{ flex: 1 }} onClick={goBack}>Back</button>
              )}
              {/* A mandatory question has no Skip. Everything else does. */}
              {!q.mandatory && (
                <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => commit(null)}>
                  Skip
                </button>
              )}
              <button
                type="button"
                className="btn"
                style={{ flex: 1.4 }}
                disabled={!canContinue}
                onClick={() => commit(current.trim())}
              >
                {isLast ? "Finish" : "Next"}
              </button>
            </div>

            {q.mandatory && (
              <span className="muted" style={{ fontSize: 12 }}>
                Mandatory: Ally can&apos;t be useful without this one. You can still save and finish
                later.
              </span>
            )}
          </div>

          <p className="muted" style={{ fontSize: 12, margin: 0 }}>
            Ally asks up front because more answers mean better suggestions. Six questions are
            mandatory; the rest you can skip, and you can change any answer later in How Ally sees you.
          </p>
        </div>
      </main>
    </div>
  );
}
