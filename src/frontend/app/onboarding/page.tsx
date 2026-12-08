"use client";

/* S4 — Onboarding (Journey 1 step 8). S5 follows at /onboarding/review.

   The catalogue and the branching live in lib/onboarding.ts, the AI
   review's response shape and storage hygiene in lib/clarify.ts, so they
   can be tested. This file only renders them. PM rule 2026-12-04 ("REMOVE
   DETERMINISTIC LAYER DURING ONBOARDING. NO DETERMINISTIC RULES SHOULD BE
   FLLOWED IN ANALYSING CUSTOMER INPUT. NO DETERMINISTIC RULE SHOYLD BE
   FOLLOWED IN SUGGESTING NEXT OR LATER QUESTIONS"): the /api/clarify call
   (Mistral) is the ONLY reader of a free-text answer and the ONLY
   suggester of follow-ups and skips. When it cannot answer, the answer
   is stored as written and nothing else happens. */

import { useEffect, useMemo, useState } from "react";
import { readDraft, writeDraft } from "@/lib/onboardingDraft";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/Logo";
import { MicButton } from "@/components/MicButton";
import { VoiceRound } from "@/components/VoiceRound";
import { ANCHOR_QUESTIONS } from "@/lib/voiceRound";
import {
  ABOUT_YOU_CHIPS, GROUP_LABEL, MOVE_FROM_STATES, MULTI_SEP,
  applicableFor, citiesInState, questionByKey, screenFlow, storedAsOption,
  type Answers, type Question,
} from "@/lib/onboarding";
import { notedLines, type ClarifyResult, type FollowUp, type UpcomingQuestion } from "@/lib/clarify";
import * as rules from "@/lib/rules";
import { ALL_STATES, registryCitiesInState, stateOfCity } from "@/lib/cities";

/* A place answer is "City, State" once complete, or just the state while
   the city is still to be picked. These two read the draft either way, so
   the dropdowns hydrate from a stored answer too. */
const placeStateOf = (v: string): string | null => {
  if (v.includes(", ")) return v.split(", ").pop() ?? null;
  return MOVE_FROM_STATES.includes(v) ? v : null;
};
const placeCityOf = (v: string): string | null =>
  v.includes(", ") ? (v.split(", ")[0] ?? null) : null;

/* The state → city cascade (PM request 2026-12-03): the state is picked
   first, then only that state's cities are offered. What the caller's
   `value` holds is the CITY, exactly as the question always stored it —
   the state is a way to reach the city, never a second answer. The state
   derives from the value when one is already stored, so coming back to
   the question rehydrates the cascade. */
function StateCityPicker({ value, onValue, state, onState }: {
  value: string; onValue: (city: string) => void;
  state: string; onState: (state: string) => void;
}) {
  const activeState = state || stateOfCity(value) || "";
  /* PM rule 2026-12-04 ("When a state is selected, all the cities in the
     state must be displayed"): the city options are the state's LIVE
     cities (OSM first, Google second, via GET /api/cities), not the
     registry's shortlist — West Bengal is more than Kolkata. The registry's
     own names are merged in first server-side, so a checked city keeps its
     curated position. Until the fetch lands the honest state is a named,
     disabled control, never a dropdown that opens to a shortlist as if it
     were the whole state. */
  const [liveCities, setLiveCities] = useState<string[] | null>(null);
  useEffect(() => {
    if (!activeState) return;
    let alive = true;
    setLiveCities(null);
    fetch(`/api/cities?state=${encodeURIComponent(activeState)}`)
      .then((r) => (r.ok ? r.json() : { cities: [] }))
      .then((d: { cities: string[] }) => {
        if (alive) setLiveCities(Array.isArray(d.cities) ? d.cities : []);
      })
      .catch(() => { if (alive) setLiveCities([]); });
    return () => { alive = false; };
  }, [activeState]);
  const registryHere = activeState ? registryCitiesInState(activeState) : [];
  /* The live list when it answered, the registry's names otherwise: a
     failed fetch is a SHORT list, never an empty dropdown. */
  const citiesHere = liveCities !== null && liveCities.length > 0 ? liveCities : registryHere;
  const loading = !!activeState && liveCities === null;
  /* PM rule 2026-12-04 ("ALL THE CITIES MUST ALWAYS BE FETCHED FOR THE
     SELECTED STATE AND POPULATED"): when every live source failed the
     person can still name their city, so the typed box is shown even
     when the registry's shortlist kept the dropdown non-empty. */
  const liveFailed = liveCities !== null && liveCities.length === 0;
  const nothingLoaded = liveFailed && registryHere.length === 0;
  return (
    /* Two dropdowns, in order (PM request 2026-12-03): the state select
       first; the city select appears only once a state is chosen and is
       disabled until then, so the second question is asked only after
       the first is answered. The city select resets when the state
       changes, so a stored city of another state is never silently
       kept. What is stored is still the city name alone. */
    <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 320 }}>
      <label className="field" style={{ margin: 0 }}>
        State
        <select
          className="select"
          value={activeState}
          onChange={(e) => {
            onState(e.target.value);
            /* A new state invalidates the city chosen under the old one. */
            if (value && stateOfCity(value) !== e.target.value) onValue("");
          }}
        >
          <option value="" disabled>Select your state</option>
          {ALL_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
        </select>
      </label>
      {activeState && (
        <label className="field" style={{ margin: 0 }}>
          City in {activeState}
          <select
            className="select"
            /* While the state's cities are being fetched the control is
               named and disabled — never a dropdown that pretends. */
            disabled={loading || nothingLoaded}
            value={citiesHere.includes(value) ? value : ""}
            onChange={(e) => onValue(e.target.value)}
          >
            {loading && <option value="">Loading {activeState}'s cities…</option>}
            {nothingLoaded && (
              <option value="">{activeState}'s city list didn't load yet</option>
            )}
            {!loading && !nothingLoaded && <option value="" disabled>Select your city</option>}
            {citiesHere.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {/* The honest fallback when the live sources failed: type the
              city, the same escape hatch the area question has. */}
          {liveFailed && (
            <input
              className="input"
              style={{ marginTop: 6 }}
              placeholder="Or type your city"
              value={value}
              maxLength={80}
              onChange={(e) => onValue(e.target.value)}
            />
          )}
        </label>
      )}
    </div>
  );
}

export default function OnboardingPage() {
  const router = useRouter();
  /* PM 2026-12-07: the person answered question 9 and landed back on
     "What is your name?", question 1 of 31.
     
     Every answer lived in useState and NOWHERE else, so anything that
     remounted this component - a reload, a restored tab, the browser's
     back/forward cache, a dev recompile - silently threw away all 31
     answers and started again from zero. The screenshot's "question 1 of
     31" IS the empty state: 31 is the untouched flow with nothing
     skipped. advance() has been hardened separately, but no arithmetic
     fix helps a component whose memory is gone, so the draft now
     survives in the tab.
     
     sessionStorage, not localStorage, and deliberately: this is a draft,
     it belongs to this tab and this sitting, and it must not outlive the
     browser session on a shared or family computer - onboarding answers
     include the private attributes (PRD rule 3). Cleared the moment the
     profile is saved. */
  const [answers, setAnswers] = useState<Answers>(() => readDraft().answers);
  const [skipped, setSkipped] = useState<Record<string, boolean>>(() => readDraft().skipped);
  const [i, setI] = useState(() => readDraft().i);
  /* PM design 2026-12-08 (canvas "voice-onboarding-design"): the voice
     conversation happens ON this Tell Me About Yourself screen. The
     five answered-before questions are recapped, never asked; Ally
     walks HER decision tree; every line it speaks is on screen as text,
     and every captured answer is stored as her verbatim words exactly
     like a typed one. */
  const [voiceMode, setVoiceMode] = useState(false);
  const [voiceDone, setVoiceDone] = useState(false);
  const [voiceKeys, setVoiceKeys] = useState<string[]>([]);
  const [micPhase, setMicPhase] = useState<"idle" | "recording" | "transcribing" | "error">("idle");
  const [draft, setDraft] = useState("");
  const [detail, setDetail] = useState("");
  /* What extraction pulled out of a free-text answer, as one-line notices
     ("You're staying in Koramangala"), shown on the next screen. */
  const [justNoted, setJustNoted] = useState<string[]>([]);
  /* The answer signalled real distress (PRD 8.6): show the helplines, ask
     no follow-up, suggest nothing. Cleared like the other notices. */
  const [distress, setDistress] = useState(false);
  /* Wired questions the reading screen found already answered or
     irrelevant (prompt v4): skipped before they are ever shown, and named
     here so a shorter flow is legible, never mysterious. */
  /* The deep-dive follow-up owed by the answer just given, if any: the
     question card is replaced by one targeted question about the gap, and
     it is never chained — a reply is not itself followed up. */
  const [followUp, setFollowUp] = useState<{ key: string; fu: FollowUp } | null>(null);
  /* PM report 2026-12-07, verbatim: "The answer user provided didn't
     actually answer the qustion. Yet when save was pressed, the answer was
     saved and user was able to navigate to next screen. Ideally, system
     must prompt the user on the same screen to provide a valid ad clear
     response that answers the question."

     The model has judged every answer since v17, but the verdict never
     left the server - it only stopped fields being pinned. Advancing hung
     on the model having written a follow-up, so a vague answer with none
     walked through, and a follow-up REPLY was never judged at all (a
     follow-up may not chain a second one). This holds the screen instead:
     a vague or silent answer stays where it was typed, with the model's
     own rephrasing as the prompt. Null when the answer was fine. */
  const [retry, setRetry] = useState<string | null>(null);
  /* Which questions have already been held once.
   *
   *  PM 2026-12-07 twice over: "I usually sleep a lot" and "I like to
   *  just take a nap" were both called vague and both held the screen.
   *  The prompt (v25) is the real fix - brief is not vague - but a
   *  model will misjudge again, and the cost of THIS mistake is that a
   *  person cannot get past a question they have answered.
   *
   *  So a question holds AT MOST ONCE. Answer again and the flow moves
   *  on, whatever the second verdict is. That is a loop-breaker, not a
   *  judgement: it never reads her words, so PM rule 2026-12-04 is
   *  untouched. Ally gets one chance to say it did not come through,
   *  and then believes her. */
  const [heldOnce, setHeldOnce] = useState<Record<string, boolean>>({});
  const [followReply, setFollowReply] = useState("");
  /* While the clarify route reviews a free-text answer (the live model
     call), the flow waits and the buttons hold still, so an answer is
     never read twice. */
  const [thinking, setThinking] = useState(false);
  /* A multi-select's live state: which options are on right now. Hydrated
     from the stored answer when the person comes back to the question. */
  const [multi, setMulti] = useState<string[]>([]);
  /* A custom entry typed beside the chips on "looking for". */
  const [custom, setCustom] = useState("");
  /* The paired question's draft (the destination city on the move-from
     screen): hydrates from the stored answer, exactly like `draft`. */
  const [sideDraft, setSideDraft] = useState("");
  /* The state half of the state → city cascade. UI-only: the stored
     answer is the city; the state is the road to it. */
  const [cityState, setCityState] = useState("");
  /* PM rule 2026-12-03 ("I am entering real customer data. There is no
     test data."): the area options on home_area and the area-type
     questions are the ACTIVE city's LIVE areas, fetched once the city
     is known. The old chips were a hard-coded Bengaluru list shown in
     every city. Until the fetch lands (or if it fails) the honest state
     is no chips, just the typed box — never a demo list presented as
     real. */
  const [runtimeAreas, setRuntimeAreas] = useState<string[] | null>(null);
  useEffect(() => {
    const city = answers.city ?? "";
    if (!city) return;
    let alive = true;
    setRuntimeAreas(null);
    fetch(`/api/areas?city=${encodeURIComponent(city)}`)
      .then((r) => (r.ok ? r.json() : { areas: [] }))
      .then((d: { areas: Array<{ name: string }> }) => {
        if (alive) setRuntimeAreas(d.areas.map((a) => a.name));
      })
      .catch(() => { if (alive) setRuntimeAreas([]); });
    return () => { alive = false; };
  }, [answers.city]);

  /* PM 2026-12-08: "ENSURE THAT ONLY VALID AND SAFE AND ETHICAL REQUESTS
     REQUIRED BY SOMEONE NEW IN THE CITY TO SETTLE IN ARE ALLOWED TO BE
     ADDED." The screenshot had "help me get married" and "help me kill
     someone" as chips: Add took any string at all.

     Two layers, in this order. rules.vetAddition runs HERE, in the
     browser, so harm, matchmaking and personal-details probes are
     refused instantly and offline - and again on the server, because a
     client check is a convenience and never a control. Then /api/vet
     asks the model the one thing a word list cannot judge: whether a
     harmless line is actually a settling-in need.

     An AREA is not a request and is never vetted: "Kalyanpur" is a place
     name, and asking a model whether it is a settling-in need would
     refuse half of India. */
  const [addRefusal, setAddRefusal] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const addCustom = async () => {
    const v = custom.trim();
    if (!v) return;

    /* home_area is ONE area, shown in a <select> that renders multiNow[0].
       Appending there would hold a value the control cannot show and the
       person cannot reach (PM 2026-12-08). Every other custom question is
       a real multi-select, where adding is adding. */
    if (q.key === "home_area") {
      setMulti([v]);
      setCustom("");
      setDraft(" ");
      return;
    }

    const fixed = rules.vetAddition(v);
    if (!fixed.ok) { setAddRefusal(fixed.message); return; }

    setAdding(true);
    setAddRefusal(null);
    try {
      const res = await fetch("/api/vet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: v, questionKey: q.key, prompt }),
      });
      const verdict = (await res.json()) as { ok?: boolean; message?: string };
      if (verdict.ok === false) {
        setAddRefusal(verdict.message ?? "Ally can't help with that one.");
        setAdding(false);
        return;
      }
    } catch {
      /* Relevance fails OPEN: an outage must not tell someone their real
         need is not a need. Safety already ran, above and server-side. */
    }
    setAdding(false);
    setMulti([...new Set([...multiNow, v])]);
    setCustom("");
    setDraft(" ");
  };

  /* The flow the person walks: the full catalogue (PM rule 2026-12-04:
     "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN
     DECIDING WHICH QUESTION TO SHOW TO THE USER" - no branch rule decides
     which question shows; every question applies to everyone) MINUS the
     questions the AI review skipped. A question named as skipped
     must actually disappear from the flow — the "Ally won't ask you
     these" notice names them, so asking one right after that notice is
     a broken promise (the live defect of 2026-12-03: the notice listed
     "Which languages do you speak?" and the very next screen asked it). */
  /* A question asked alongside another (moved_from asks the destination
     city on its own screen, PM request 2026-12-03) never gets a screen
     of its own while its host is in the flow — but the moment the host
     leaves the flow (a settled local, or a move the reading covered),
     the paired question takes its own screen back, so it is never lost
     and never asked twice. */
  const flow = (ans: Answers, skip: Record<string, boolean>): Question[] => screenFlow(ans, skip);

  /* Keep the draft in step with the flow, so a remount resumes where the
     person was instead of at question 1 (PM 2026-12-07). */
  useEffect(() => { writeDraft({ answers, skipped, i }); }, [answers, skipped, i]);

  const applicable = useMemo(() => flow(answers, skipped), [answers, skipped]);
  const index = Math.min(i, applicable.length - 1);
  const q = applicable[index];

  /* PM rule 2026-12-08, verbatim: "This message must not be shown by
     default." The Add-refusal lived in ONE useState for the whole flow
     and nothing cleared it on Next or Back, so a refusal earned on one
     question (the screenshot: garbage typed on the previous screen) was
     still sitting on the state when the NEXT question rendered - on
     "Which languages do you speak?" the person saw "That didn't come
     through as something Ally can help with" without typing anything,
     as if Ally were pre-emptively refusing her. The refusal answers the
     LAST Add press on THIS question and nothing else: it is cleared the
     moment the question changes, in either direction, so it can never
     appear by default on a screen the person has just arrived at. */
  useEffect(() => {
    setAddRefusal(null);
  }, [q.key]);

  const answeredCount = applicable.filter((x) => answers[x.key] !== undefined || skipped[x.key]).length;
  const pct = Math.round((answeredCount / Math.max(1, applicable.length)) * 100);

  const options =
    q.key === "home_area"
      ? [...(runtimeAreas ?? []), "Not sure yet"]
      : q.optionsFor
        ? q.optionsFor(answers)
        : q.options;
  /* The prompt can be worded for who the person said they are. */
  const prompt = q.promptFor?.(answers) ?? q.prompt;
  /* Which chip a CHOICE question should show as picked. The draft wins
     while the person is on the screen; otherwise it is what was stored,
     translated out of the shape the store keeps it in. */
  const chosenOption =
    q.type === "choice"
      ? (draft !== "" ? draft : storedAsOption(q.key, answers[q.key] ?? ""))
      : "";
  /* PM rule 2026-12-08, verbatim: "User MUST not be allowed to select
     mutually exclusive descriptions. e.g student cant be retired." An
     exclusive question holds ONE answer, so a stored answer with
     several values (an older answer, or an AI pin that matched more
     than one label) hydrates as its FIRST value only - the rest were
     never a valid combination, and showing them all selected again
     would present the contradiction the rule forbids. */
  const storedMulti = q.type === "multi"
    ? (q.exclusive
        ? (answers[q.key] ?? "").split(MULTI_SEP).filter(Boolean).slice(0, 1)
        : (answers[q.key] ?? "").split(MULTI_SEP).filter(Boolean))
    : [];
  const multiNow = draft !== "" ? multi : storedMulti;
  const current =
    q.type === "multi" ? multiNow.join(MULTI_SEP) : draft !== "" ? draft : answers[q.key] ?? "";
  const needsDetail =
    q.needsDetailWhen === undefined ? false :
    Array.isArray(q.needsDetailWhen)
      ? q.type === "multi" && multiNow.some((m) => q.needsDetailWhen!.includes(m))
      : current === q.needsDetailWhen;
  /* A hard rule on the answer (letters only for a name, a real city for a
     place) shows its own message and keeps Next disabled. Only judged once
     there is something to judge, so an empty field is not "wrong". */
  const ruleError = current.trim() !== "" && q.validate ? q.validate(current) : null;
  /* The question riding this screen, if there is one and it still needs
     an answer: the destination city on the move-from screen. Already
     answered (the reading pinned it, say) or skipped by the reading, it
     is neither shown nor required — but it is only ever skipped by a
     rule, never silently dropped. */
  const pairKey =
    q.asksAlongside && answers[q.asksAlongside] === undefined && !skipped[q.asksAlongside]
      ? q.asksAlongside
      : null;
  const pairQ = pairKey ? questionByKey(pairKey) : undefined;
  const side = sideDraft !== "" ? sideDraft : (pairKey ? answers[pairKey] ?? "" : "");
  const canContinue =
    current.trim() !== "" && !ruleError && (!needsDetail || detail.trim() !== "") &&
    (pairKey === null || side.trim() !== "");
  const isLast = index + 1 >= applicable.length;

  /* The mic for the whole interview exists only once the five recapped
     answers exist: Ally recaps them, never asks them (PM design
     2026-12-08). */
  const recapDone = ["name", "city", "moved_from", "is_new", "arrived_on"]
    .every((k) => (answers[k] ?? "") !== "");

  /* A captured spoken answer: the person's VERBATIM words, stored exactly
     like a typed answer - the same /api/clarify review reads it, and the
     same review decides any skip. The mic never bypasses the record. */
  function captureByVoice(key: string, verbatim: string) {
    setAnswers((a) => ({ ...a, [key]: verbatim }));
    setVoiceKeys((v) => (v.includes(key) ? v : [...v, key]));
  }

  function voiceFinished() {
    setVoiceMode(false);
    setVoiceDone(true);
  }

  function promptTextFor(key: string): string {
    const anchor = ANCHOR_QUESTIONS.find((a) => a.key === key);
    if (anchor) return anchor.prompt;
    const q = questionByKey(key);
    return q?.promptFor?.(answers) ?? q?.prompt ?? "";
  }

  /* Corrections commit at the Next button (PM 2026-12-08, verbatim:
     "The moment user completes what he's saying, all of it, and he's
     able to see his question and answer in, in Tell Me About Yourself,
     and he presses next. At that moment, if there's any correction to be
     done in the previous answer, will be done because the profile
     screen will appear after that, and the profile screen needs the
     latest up-to-date corrected information."). Continue here is that
     Next: whatever was fixed on the transcript becomes the stored
     answer, the flow resumes at the first question still unanswered -
     a voice failure is never dropped, it is typed - and the profile
     screen that follows builds on the corrected record. */
  function continueAfterVoice() {
    setVoiceDone(false);
    const nextApplicable = flow(answers, skipped);
    const answered = (x: Question) => answers[x.key] !== undefined || skipped[x.key];
    if (nextApplicable.every(answered)) {
      router.push(`/onboarding/review?a=${encodeURIComponent(JSON.stringify(answers))}`);
      return;
    }
    const next = nextApplicable.findIndex((x) => !answered(x));
    setI(next < 0 ? 0 : next);
  }


  /* The clarify route reads the answer back: the AI review (Mistral) is
     the ONLY reader of a free-text answer and the ONLY suggester of a
     follow-up or a skip (PM rule 2026-12-04: "REMOVE DETERMINISTIC LAYER
     DURING ONBOARDING. NO DETERMINISTIC RULES SHOULD BE FLLOWED IN
     ANALYSING CUSTOMER INPUT. NO DETERMINISTIC RULE SHOYLD BE FOLLOWED IN
     SUGGESTING NEXT OR LATER QUESTIONS"). When the call cannot answer —
     no key, a timeout, a failure — the answer is stored exactly as
     written: nothing is pinned, no follow-up surfaces, no question is
     skipped. There is no deterministic stand-in. */
  async function clarifyAnswer(
    questionKey: string, promptText: string, answer: string, ans: Answers,
    upcoming: UpcomingQuestion[]
  ): Promise<ClarifyResult> {
    const none: ClarifyResult = { extracted: {}, followUp: null, source: "none" };
    try {
      const res = await fetch("/api/clarify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: questionKey, prompt: promptText, answer, answers: ans, upcoming }),
      });
      if (!res.ok) return none;
      const data = await res.json();
      if (data?.extracted && (!data.followUp || typeof data.followUp.prompt === "string")) {
        return data as ClarifyResult;
      }
      return none;
    } catch {
      return none;
    }
  }

  async function commit(value: string | null) {
    /* The detail either merges into the answer (" — ") or, when the
       question names a detailKey (occupation's exact-work detail is the
       profession field), is stored under that key and the answer stays
       plain. */
    const stored = value !== null && needsDetail
      ? q.detailKey ? value : `${value} — ${detail.trim()}`
      : value;

    const nextAnswers: Answers = { ...answers };
    const nextSkipped = { ...skipped };
    if (stored === null) {
      nextSkipped[q.key] = true;
      delete nextAnswers[q.key];
    } else {
      nextAnswers[q.key] = stored;
      nextSkipped[q.key] = false;
      /* needsDetail is false the moment the working picks are gone, so an
         emptied selection never leaves a stray profession behind. */
      if (q.detailKey) {
        if (needsDetail) {
          nextAnswers[q.detailKey] = detail.trim();
          nextSkipped[q.detailKey] = false;
        } else {
          delete nextAnswers[q.detailKey];
        }
      }
    }
    /* The paired question (the destination city on this screen) is
       stored with the same press of Next — one screen, two answers. */
    if (pairKey && side.trim() !== "") {
      nextAnswers[pairKey] = side.trim();
      nextSkipped[pairKey] = false;
    }

    if (justNoted.length > 0) setJustNoted([]);
    setDistress(false);
    /* A fresh attempt clears the last one's verdict before it is judged. */
    setRetry(null);

    /* A free-text answer is also READ, not just stored: the AI review (the
       clarify route) reads it back and whatever it pins down (an area, what
       they eat, how they take their coffee, their languages, single or
       married, what they do, their work, their native place, how to address
       them, what they dislike) is mapped onto the structured fields Ally
       keeps. The review only fills fields still unanswered, and every
       value is validated against the same option lists the chips show. */
    /* PM 2026-12-03 ("NO. KEY IS SET." - the AI was never called for most
       answers, by design): the reading used to run ONLY on long answers.
       A typed answer (type "text") is just as much the person's own words,
       so it is read the same way now. Chips, choice and dropdown answers
       are picks, not prose: the rules read them at once and the model has
       nothing to interpret. The NAME never goes: it is identity, not
       preference, and the privacy rule keeps it out of every model call. */
    if (stored !== null && (q.type === "long" || (q.type === "text" && q.key !== "name"))) {
      setThinking(true);
      /* The wired questions that would come next, for the review's
         already-answered/irrelevance screen (prompt v8). Their base
         prompts; every question applies until the review says otherwise. */
      const upcoming: UpcomingQuestion[] = applicable
        .slice(index + 1)
        .map((x) => ({ key: x.key, prompt: x.prompt, mandatory: !!x.mandatory }));
      const r = await clarifyAnswer(q.key, prompt, stored, nextAnswers, upcoming);
      setThinking(false);

      if (r.distress) setDistress(true);
      const noted = notedLines(r.extracted);
      Object.assign(nextAnswers, r.extracted);
      if (noted.length > 0) setJustNoted(noted);

      /* The review's verdict: wired questions it says were already
         answered are skipped before they are shown, each by its key
         (validated against the upcoming list and never a mandatory one,
         server-side). Skipped silently (PM request 2026-12-03): the flow
         is simply shorter. PM rule 2026-12-04: only the review ever
         names a skip — no keyword rule does. */
      if (r.skip && r.skip.length > 0) {
        for (const k of r.skip) nextSkipped[k] = true;
      }

      /* A non-answer does not advance the flow (PM 2026-12-07). The
         question is asked again HERE, on the screen it was typed on,
         with what she wrote still in the box to edit. Nothing is
         stored: sanitizeExtracted already pins no field on this
         verdict, and the raw text is dropped too rather than landing
         on her profile. Skip still works - this holds a non-answer,
         it never traps a person. */
      if ((r.verdict === "vague" || r.verdict === "silent") && !heldOnce[q.key]) {
        setHeldOnce((h) => ({ ...h, [q.key]: true }));
        setRetry(
          r.followUp?.prompt
            ?? "That didn't quite answer the question — could you say a bit more?",
        );
        return;
      }

      /* And when the review wrote ONE follow-up question about the gap it
         saw, it is asked before the flow moves on. Skippable like
         everything optional, and only ever written by the review — no
         deterministic stand-in (PM rule 2026-12-04). */
      if (r.followUp) {
        const fu: FollowUp = r.followUp;
        setAnswers(nextAnswers);
        setSkipped(nextSkipped);
        setDraft("");
        setMulti([]);
        setCustom("");
        setDetail("");
        setMicPhase("idle");
        setFollowReply("");
        setFollowUp({ key: q.key, fu });
        return;
      }
    }

    setAnswers(nextAnswers);
    setSkipped(nextSkipped);
    setDraft("");
    setMulti([]);
    setCustom("");
    setDetail("");
    setMicPhase("idle");
    setSideDraft("");
    setCityState("");

    advance(nextAnswers, nextSkipped, q.key);
  }

  /* Move to the next applicable question, or to the review when the flow
     is done. Recomputed against the NEW answers: answering question 3 can
     remove several later questions, so the old list is the wrong thing to
     count. */
  function advance(nextAnswers: Answers, nextSkipped: Record<string, boolean>, fromKey: string) {
    /* Same two rules as the rendered flow — the branch rules AND the
       skips — so "next question" always means the next question the
       person will actually see. The skips are PASSED IN, not read from
       state: a setSkipped in the same tick has not landed yet, and a
       just-named skip that does not steer the flow is how a question
       got asked right after the notice said it wouldn't be. */
    const nextApplicable = flow(nextAnswers, nextSkipped);
    const answered = (x: Question) =>
      nextAnswers[x.key] !== undefined || nextSkipped[x.key];
    const toReview = () => {
      router.push(`/onboarding/review?a=${encodeURIComponent(JSON.stringify(nextAnswers))}`);
    };

    /* PM 2026-12-07, verbatim and in capitals: "ONCE ALL ONBOARDING
       QUESTIONS ARE ANSWERED BY USER, USER MUST SEE HIS / HER PROFILE AND
       SUMMARY WHICH HE/SHE CAN APPROVE."

       This is the invariant, checked FIRST and on its own terms: nothing
       left unanswered means the review screen, whatever the arithmetic
       below would have said. It used to be inferred from one index
       comparison (next >= length), which is only correct while fromKey
       is still in the flow. */
    if (nextApplicable.every(answered)) { toReview(); return; }

    const here = nextApplicable.findIndex((x) => x.key === fromKey);

    /* fromKey can be GONE from the flow - the AI review skipped it, or
       answering it paired another question away. The old code then fell
       back to `index`, a position in the PREVIOUS array that now points
       at a different question entirely. Falling forward to the first
       thing still unanswered is the honest move: it can never land on a
       question the person already did, and it can never wrap. */
    let next = here === -1 ? nextApplicable.findIndex((x) => !answered(x)) : here + 1;
    if (next >= nextApplicable.length) {
      /* Off the end with something still unanswered behind - a question
         the person reached by going Back. Return to it rather than to
         the review, which would drop it. */
      next = nextApplicable.findIndex((x) => !answered(x));
    }
    if (next < 0) { toReview(); return; }
    setI(next);
  }

/* Saving the follow-up: the reply is appended to the answer it
    deep-dives (so the profile stays the person's own words), read by the
    same AI review (never a deterministic read — PM rule 2026-12-04:
    "NO DETERMINISTIC RULES SHOULD BE FLLOWED IN ANALYSING CUSTOMER
    INPUT"), and the flow continues. When the review cannot answer, the
    reply is still stored as written; nothing else is pinned. Skipping
    goes straight on: a gap costs one optional field, never a wall. */
  async function saveFollowUp(reply: string | null) {
    const entry = followUp!;
    setRetry(null);
    const nextAnswers: Answers = { ...answers };
    const nextSkipped = { ...skipped };
    if (reply) {
      nextAnswers[entry.key] = `${nextAnswers[entry.key] ?? ""} ${reply}`.trim();
      setThinking(true);
      const upcoming: UpcomingQuestion[] = applicable
        .slice(index + 1)
        .map((x) => ({ key: x.key, prompt: x.prompt, mandatory: !!x.mandatory }));
      const r = await clarifyAnswer(entry.key, entry.fu.prompt, reply, nextAnswers, upcoming);
      setThinking(false);
      /* THE REPORTED BUG (PM 2026-12-07): "What do you mean by area?" is
         not an answer to "Which areas are you considering?", and it was
         being appended to her profile and the flow advanced. A follow-up
         cannot chain a second follow-up, so the model's rephrasing is
         shown on THIS card instead and nothing is stored. */
      if ((r.verdict === "vague" || r.verdict === "silent") && !heldOnce[entry.key]) {
        setHeldOnce((h) => ({ ...h, [entry.key]: true }));
        setRetry(
          r.followUp?.prompt
            ?? "That didn't quite answer it — could you give it another go?",
        );
        return;
      }
      if (r.distress) setDistress(true);
      const noted = notedLines(r.extracted);
      Object.assign(nextAnswers, r.extracted);
      if (noted.length > 0) setJustNoted(noted);
      if (r.skip && r.skip.length > 0) {
        for (const k of r.skip) nextSkipped[k] = true;
      }
      setAnswers(nextAnswers);
    }
    setFollowUp(null);
    setFollowReply("");
    advance(nextAnswers, nextSkipped, entry.key);
  }

  function goBack() {
    setRetry(null);
    setDraft("");
    setMulti([]);
    setCustom("");
    setDetail("");
    setSideDraft("");
    setCityState("");
    setJustNoted([]);
    setDistress(false);
    setFollowUp(null);
    setFollowReply("");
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


          {/* What free-text answers pinned down by themselves, so the flow
              can say "noted" instead of silently storing a field. */}
          {followUp === null && distress && (
            <div className="notice notice-warn" role="alert">
              <strong>You don&apos;t have to do this alone.</strong>
              <span style={{ display: "block", marginTop: 4 }}>
                If you&apos;re finding this hard to handle, Tele-MANAS (India&apos;s mental health
                helpline) is a free call: 14416. For an emergency: 112. Ally is here whenever
                you&apos;re ready to carry on — nothing is being timed.
              </span>
            </div>
          )}

          {followUp === null && justNoted.length > 0 && (
            <div className="notice notice-info" role="status">
              <strong>Ally noted a few things from what you said.</strong>
              <span style={{ display: "block", marginTop: 4 }}>
                {justNoted.join(" ")}
              </span>
            </div>
          )}

          {voiceMode ? (
            /* ---- the spoken interview (PM design 2026-12-08): recap,
                    consent, then HER decision tree by voice, with the
                    transcript on screen as the record ---- */
            <VoiceRound answers={answers} onCapture={captureByVoice} onDone={voiceFinished} />
          ) : voiceDone ? (
            /* ---- the verbatim record of the voice round: question and
                    answer exactly as spoken, editable in place, spoken
                    additions appended below a pair (never overwriting).
                    Continue is the Next that commits the corrections. */
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12, padding: 20 }}>
              <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
                <h1 className="h1" style={{ fontSize: 22 }}>What you told Ally</h1>
                <span className="pill pill-neutral">Voice round</span>
              </div>
              <span className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
                Exactly what was asked and exactly how you answered it. Fix anything right here,
                in your own words - or speak an addition, which joins the words instead of
                replacing them. Press Continue and this becomes your record.
              </span>
              {voiceKeys.map((key) => (
                <label key={key} className="field" style={{ margin: 0 }}>
                  {promptTextFor(key)}
                  <input
                    className="input"
                    value={answers[key] ?? ""}
                    maxLength={2000}
                    onChange={(e) => setAnswers((a) => ({ ...a, [key]: e.target.value }))}
                    aria-label={promptTextFor(key)}
                  />
                  {/* The mic stays available on the review (PM design
                      2026-12-08): a spoken addition is APPENDED below
                      the pair as additional text, never overwriting the
                      original words. */}
                  <MicButton
                    onTranscript={(t) =>
                      setAnswers((a) => ({ ...a, [key]: `${a[key] ?? ""} ${t}`.trim() }))
                    }
                  />
                </label>
              ))}
              {voiceKeys.length === 0 && (
                <span className="muted" style={{ fontSize: 13 }}>
                  Nothing was captured by voice this round - the questions are all still on
                  screen, the way they always were.
                </span>
              )}
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => setVoiceDone(false)}>
                  Back to typing
                </button>
                <button type="button" className="btn" style={{ flex: 1.4 }} onClick={continueAfterVoice}>
                  Continue
                </button>
              </div>
            </div>
          ) : followUp !== null ? (
            /* ---- the deep-dive follow-up: ONE question about the gap the
                    answer just left, never chained, always skippable ---- */
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14, padding: 20 }}>
              <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
                <h1 className="h1" style={{ fontSize: 22 }}>{followUp.fu.prompt}</h1>
                <span className="pill pill-neutral">One more thing</span>
              </div>
              {/* PM 2026-12-07, verbatim: "some context must be provided in
                  the question - As per your earlier response you are looking
                  to settle in {list of areas}". This is the person's OWN
                  earlier words, verified against what is stored before the
                  question was allowed through (groundFollowUp). A question
                  that refers back now shows what it refers to. */}
              {followUp.fu.context && (
                <p
                  style={{
                    margin: 0, fontSize: 13, lineHeight: 1.55,
                    padding: "8px 12px", borderRadius: 10,
                    background: "var(--accent-soft)", color: "var(--accent-ink)",
                  }}
                >
                  {followUp.fu.context}
                </p>
              )}
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }} className="muted">
                {followUp.fu.help}
              </p>
              {retry && (
                <div className="notice notice-warn" role="alert">
                  <strong>That didn&apos;t answer the question yet.</strong>
                  <span style={{ display: "block", marginTop: 4 }}>{retry}</span>
                </div>
              )}
              <textarea
                className="textarea"
                style={{ minHeight: 96 }}
                value={followReply}
                onChange={(e) => setFollowReply(e.target.value)}
                aria-label={followUp.fu.prompt}
                placeholder="A few words is plenty"
              />
              <div className="row" style={{ marginTop: 4, gap: 8 }}>
                <button
                  type="button"
                  className="btn2"
                  style={{ flex: 1 }}
                  onClick={() => saveFollowUp(null)}
                >
                  Skip
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1.4 }}
                  disabled={followReply.trim() === ""}
                  onClick={() => saveFollowUp(followReply.trim())}
                >
                  {/* PM 2026-12-07: "All onboarding screens must have
                      consistent button --> Next." This card said "Save",
                      the only screen in the flow that did. */}
                  Next
                </button>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                Optional: skipping costs one detail, not the flow.
              </span>
            </div>
          ) : (
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14, padding: 20 }}>
            <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
              <h1 className="h1" style={{ fontSize: 22 }}>{prompt}</h1>
              {q.mandatory && <span className="pill pill-accent">Mandatory</span>}
            </div>

            {/* The question riding this screen (the destination city on
                the move-from screen, PM request 2026-12-03): asked ABOVE
                the host, because "where are you headed" reads before
                "where did you come from". Both answers leave with the
                same press of Next. */}
            {pairQ && pairKey && (
              <div
                style={{ display: "flex", flexDirection: "column", gap: 8 }}
                aria-label={pairQ.prompt}
              >
                <label className="label" style={{ fontSize: 14 }} htmlFor="pair-chips">
                  {pairQ.prompt}
                </label>
                {pairQ.help && (
                  <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }} className="muted">
                    {pairQ.help}
                  </p>
                )}
                <StateCityPicker
                  value={side}
                  onValue={(c) => setSideDraft(c)}
                  state={cityState}
                  onState={setCityState}
                />
                <hr style={{ margin: "4px 0 0", border: 0, borderTop: "1px solid var(--border)", width: "100%" }} />
              </div>
            )}

            {/* PM instruction 2026-12-04, verbatim: "we can repeat the
                question with the already provided answer highlighted, so
                that user knows what he answered before, and he can either
                change or he can add more options". A value here means the
                AI review of an earlier answer pinned it (the chips show
                it highlighted, the text box shows it filled); the note
                says where it came from so the person knows they may
                change or add to it, not answer from scratch. */}
            {(answers[q.key] ?? "") !== "" && q.key !== "about_you" && (
              <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55 }} className="muted">
                From what you told Ally earlier - change it, or add more.
              </p>
            )}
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

            {/* A Profile field such as native place: two dropdowns, not a
                text box — the state first, then the cities of that state.
                The stored value is one shape, "City, State", exactly what
                the validated list keeps, so the Profile row and matching
                read one spelling. While only the state is picked, the
                draft holds it so the city list can follow; the validate
                rule holds Next until a real "City, State" is in. */}
            {q.type === "place" && (
              pairKey ? (
                /* PM rule 2026-12-04, verbatim: "PLS ASK destination
                   state and city and only show areas on the selected
                   destination city. DO NOT ASSUME DESTINATION CITY TO BE
                   BENGALURU". The destination city is asked on its OWN
                   screen now (nothing rides this card any more), and the
                   move-from answer keeps the shape the earlier fix
                   (screenshot "Screenshot 2026-12-04 at 5.49.19 PM",
                   "Remove duplicate state entries") gave it: ONE typed
                   "City, State" box, never a state dropdown of its own.

                   RETIRED for moved_from in 2026-12-07 (PM: "here too
                   state and then city can be selected"). The duplicate
                   this avoided was two state dropdowns on ONE card,
                   because the destination city used to ride the
                   move-from screen. It does not any more - it has its
                   own screen, as the rule above says - so the cause is
                   gone and the cascade is safe to use again. The typed
                   box survives for a question that genuinely rides
                   another card (pairKey), and the cascade keeps its own
                   type-your-own-city input, so an unlisted town still
                   passes (PM request 2026-12-03). The stored value is
                   the same "City, State" either way, so isRealPlace and
                   everything downstream are untouched.

                   The stored value keeps the one shape "City, State",
                   and isRealPlace validates it exactly as before - the
                   state must be real, the city is the person's own
                   words, so an unlisted town still passes (PM request
                   2026-12-03: "all the cities are not listed"). */
                <input
                  className="input"
                  type="text"
                  placeholder="e.g. Patna, Bihar"
                  value={current}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label={prompt}
                />
              ) : (
              <>
                <select
                  className="input"
                  value={placeStateOf(current) || ""}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label={`${prompt} — state`}
                >
                  <option value="">Select a state</option>
                  {MOVE_FROM_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
                <select
                  className="input"
                  value={placeCityOf(current) || ""}
                  onChange={(e) => setDraft(e.target.value ? `${e.target.value}, ${placeStateOf(current) ?? ""}` : (placeStateOf(current) ?? ""))}
                  disabled={!placeStateOf(current)}
                  aria-label={`${prompt} — city`}
                >
                  <option value="">Select a city</option>
                  {((st) => st
                    ? citiesInState(st).map((c) => <option key={c} value={c}>{c}</option>)
                    : null)(placeStateOf(current))}
                </select>
                {/* The free-text "City not listed? Type it here" box that
                    used to sit here is GONE (PM 2026-12-07: "pls remove this
                    section. Select state first can be a subtext").

                    It existed for PM rule 2026-12-03 - "all the cities are
                    not listed", when Chhapra, Bihar was refused by a short
                    dropdown. The LGD import closed that gap: the baseline now
                    ships 5,129 cities, 267 of them in Bihar, and BOTH
                    spellings of Chhapra are in it. A fallback for a list that
                    no longer falls short is just a third box to read past.
                    The hint below replaces it. */}
                <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
                  {placeStateOf(current)
                    ? `Every city and town in ${placeStateOf(current)} is listed.`
                    : "Select a state first, then pick your city."}
                </span>
              </>
              ))}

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
                  value={micPhase === "recording" ? "Listening…" : current}
                  onChange={(e) => setDraft(e.target.value)}
                  aria-label={prompt}
                  placeholder="Type, or tap the mic"
                />
                {/* PM instruction 2026-12-08, verbatim: "SPEECH_TO_TEXT is
                    added in .env.local to allow user to speak out his
                    details during onboarding rather than type answers in
                    'tell me about yourself'. It will capture his speech to
                    text and save in DB after analysis. Deepgram Nova-3 is
                    used for this."

                    The mic is REAL now: MediaRecorder captures the
                    speech, /api/stt (the server, which alone holds the
                    key) sends it to Deepgram Nova-3, and the transcript
                    lands in this box - where the person can edit it
                    before Next saves it through the same /api/clarify
                    review a typed answer gets. The canned SAMPLE_SPEECH
                    stand-in that used to play here is gone: an invented
                    answer stored as the person's own words is exactly
                    what the no-deterministic-layer rule (PM 2026-12-04)
                    forbids. English only for now. */}
                <MicButton
                  onTranscript={(t) =>
                    setDraft((d) => (d ? `${d.trim()} ` : "") + t)
                  }
                  onPhaseChange={setMicPhase}
                />
                {micPhase === "transcribing" && (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Transcribing what you said - it will appear in the box, and you can edit it.
                  </span>
                )}
                {draft !== "" && micPhase !== "recording" && micPhase !== "transcribing" && (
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
                    {ABOUT_YOU_CHIPS.filter((c) => !c.onlyWhen || c.onlyWhen(answers)).map((c) => (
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

            {/* A state → city cascade: the state first, then only that
                state's cities — never a flat list that cannot scale
                (PM request 2026-12-03). */}
            {q.type === "state-city" && (
              <StateCityPicker
                value={current}
                onValue={(c) => setDraft(c)}
                state={cityState}
                onState={setCityState}
              />
            )}

            {q.type === "choice" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {/* PM 2026-12-08: an answer already given in "tell us
                    something about yourself" must come back selected.
                    A chip lights up on an exact match, and two stored
                    shapes can never match one: moved_reason holds a CODE
                    ("transfer") and moved_with holds the person's own
                    words. storedAsOption translates the closed code list;
                    anything still unmatched is shown below as its own
                    chip, so their answer is on screen either way. */}
                {[
                  ...options!,
                  ...(chosenOption && !options!.includes(chosenOption) ? [chosenOption] : []),
                ].map((o) => (
                  <button
                    key={o}
                    type="button"
                    className={chosenOption === o ? "chip chip-on" : "chip"}
                    onClick={() => {
                      setDraft(o);
                      if (Array.isArray(q.needsDetailWhen) ? !q.needsDetailWhen.includes(o) : o !== q.needsDetailWhen) setDetail("");
                    }}
                    aria-pressed={chosenOption === o}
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
                  {q.detailHelp ?? "Needed, so Ally knows what to plan around."}
                </span>
              </label>
            )}

            {q.type === "area" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {(runtimeAreas ?? []).slice(0, 24).map((o) => (
                  <button
                    key={o} type="button"
                    className={current === o ? "chip chip-on" : "chip"}
                    onClick={() => setDraft(o)} aria-pressed={current === o}
                  >
                    {o}
                  </button>
                ))}
                <input
                  list="runtime-area-options"
                  className="input"
                  style={{ maxWidth: 260 }}
                  placeholder="Or type the area"
                  value={current}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <datalist id="runtime-area-options">
                  {(runtimeAreas ?? []).map((o) => <option key={o} value={o} />)}
                </datalist>
                {runtimeAreas === null && (
                  <span className="muted" style={{ fontSize: 12, width: "100%" }}>
                    Loading {answers.city}'s areas…
                  </span>
                )}
                {runtimeAreas !== null && runtimeAreas.length === 0 && (
                  <span className="muted" style={{ fontSize: 12, width: "100%" }}>
                    {answers.city}'s area list didn't load - type the area and Ally will match it.
                  </span>
                )}
              </div>
            )}

            {/* Multi-select: tap as many as fit. Tapping one does not turn
                another off — a person is more than one label. */}
            {/* PM rule 2026-12-04: "This question must allow user to select
                area within the city selected in the previous question. Show
                list of areas in a dropdown for user to select." The home-area
                question is a DROPDOWN of the city's areas (the runtime list
                fetched for answers.city), with Not sure yet as an option —
                never chips again. While the list loads the control is a
                named disabled state; when it fails or comes back empty, the
                typed box is the fallback so a person can still name their
                area. */}
            {q.key === "home_area" && (
              <div style={{ display: "grid", gap: 8 }}>
                <select
                  className="input"
                  value={multiNow[0] ?? ""}
                  disabled={runtimeAreas === null}
                  onChange={(e) => {
                    setMulti(e.target.value ? [e.target.value] : []);
                    setDraft(" ");
                  }}
                  aria-label={`Select an area in ${answers.city ?? "your city"}`}
                >
                  <option value="" disabled>
                    {runtimeAreas === null
                      ? `Loading ${answers.city}'s areas…`
                      : `Select an area in ${answers.city}`}
                  </option>
                  {(runtimeAreas ?? []).map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                  {/* PM 2026-12-08: "When user tries to add 'Kalyanpur' and
                      press ADD, the entered Kalyanpur value vanishes from
                      UI and doesnt get stored or displayed."

                      It WAS stored - addCustom put it in the multi state -
                      but this select's value is multiNow[0] and there was
                      no <option> with that value, so the browser had
                      nothing to show and fell back to the placeholder. The
                      typed area is an option now, exactly as the chip
                      branch already does for its own custom values. */}
                  {multiNow
                    .filter((v) => v && v !== "Not sure yet" && !(runtimeAreas ?? []).includes(v))
                    .map((v) => (
                      <option key={v} value={v}>{v} — your own</option>
                    ))}
                  <option value="Not sure yet">Not sure yet</option>
                </select>
                {/* PM rule 2026-12-08, verbatim: "Any random area MUST not
                    be allowed to be added. Enable ADD and text box ONLY if
                    downdown is empty due to any error in backend."

                    So the typed box and Add exist ONLY on the error path:
                    a list that loaded non-empty is the whole answer
                    surface, and no typed area can be added to it. The
                    earlier reasoning here (Dwarka returns nothing,
                    Calangute one area, so gate on load not on length) is
                    retired by this rule: the person who cannot find their
                    neighbourhood in the loaded list must pick from it,
                    pick "Not sure yet", or skip - never mint an area the
                    registry never gave them. */}
                {runtimeAreas !== null && runtimeAreas.length === 0 && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      className="input"
                      placeholder={`${answers.city}'s area list didn't load - type the area`}
                      value={custom}
                      onChange={(e) => { setCustom(e.target.value); setAddRefusal(null); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCustom();
                        }
                      }}
                      aria-label="Type your area, because the list didn't load"
                    />
                    <button type="button" className="btn2" onClick={addCustom}>Add</button>
                  </div>
                )}
              </div>
            )}

            {q.type === "multi" && q.key !== "home_area" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {[...options!, ...multiNow.filter((x) => !options!.includes(x))].map((o) => (
                  <button
                    key={o} type="button"
                    className={multiNow.includes(o) ? "chip chip-on" : "chip"}
                    onClick={() => {
                      /* PM rule 2026-12-08, verbatim: "User MUST not be
                         allowed to select mutually exclusive
                         descriptions. e.g student cant be retired."
                         On an exclusive question (occupation), tapping a
                         chip selects IT and deselects every other chip:
                         the options are one situation at a time, so the
                         tap REPLACES, it never adds. Tapping the one
                         selected chip still takes it off (a person may
                         clear the board and skip). */
                      const next = q.exclusive
                        ? (multiNow.includes(o) ? [] : [o])
                        : multiNow.includes(o)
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
                {multiNow.length > 0 && (
                  <span className="muted" style={{ fontSize: 12, width: "100%" }}>
                    {multiNow.length} picked. Tap one again to take it off.
                  </span>
                )}
                {/* On a question whose options are starting points rather
                    than a contract (looking for, eating preferences,
                    languages), the person's own words go beside the chips —
                    typed in, added to the same selection, kept verbatim. */}
                {q.allowCustom && (
                  <div style={{ display: "flex", gap: 8, width: "100%", marginTop: 4 }}>
                    <input
                      className="input"
                      placeholder="Or type your own…"
                      value={custom}
                      onChange={(e) => { setCustom(e.target.value); setAddRefusal(null); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCustom();
                        }
                      }}
                      aria-label="Type your own, if the list doesn't have it"
                    />
                    <button type="button" className="btn2" onClick={addCustom} disabled={adding}>
                      {adding ? "Checking…" : "Add"}
                    </button>
                  </div>
                )}
                {/* Refused, and WHY, in Ally's voice. PM rule
                    2026-12-08, verbatim: "message sould be displayed as
                    subtext. the buttons or textbox must not be resized."
                    The refusal used to sit INSIDE the flex row as a wide
                    notice-warn box, so it became a flex item beside the
                    input and the Add button and squeezed both. It is a
                    SUBTEXT line under the row now, the same muted style
                    as every other hint on this screen, and the row's
                    layout is untouched: the text box and the buttons
                    keep their size whether or not the message shows. */}
                {addRefusal && (
                  <span className="muted" role="alert" style={{ fontSize: 12, lineHeight: 1.5, width: "100%" }}>
                    {addRefusal}
                  </span>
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

            {/* The whole interview by voice (PM design 2026-12-08): shown
                only once the five recapped answers exist, because Ally
                recaps those five and never asks them. */}
            {recapDone && (
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => { setVoiceDone(false); setVoiceMode(true); }}>
                  Prefer to talk? Talk it through with Ally
                </button>
              </div>
            )}

            {thinking && (
              <span className="muted" style={{ fontSize: 13 }} role="status">
                Ally is reading your answer…
              </span>
            )}

            {/* A non-answer holds this screen (PM 2026-12-07). Skip and
                Back stay live: this stops nonsense being stored, it does
                not trap the person. */}
            {retry && (
              <div className="notice notice-warn" role="alert">
                <strong>That didn&apos;t answer the question yet.</strong>
                <span style={{ display: "block", marginTop: 4 }}>{retry}</span>
              </div>
            )}

            <div className="row" style={{ marginTop: 4, gap: 8 }}>
              {index > 0 && (
                <button type="button" className="btn2" style={{ flex: 1 }} onClick={goBack} disabled={thinking}>Back</button>
              )}
              {/* A mandatory question has no Skip. Everything else does. */}
              {!q.mandatory && (
                <button type="button" className="btn2" style={{ flex: 1 }} onClick={() => commit(null)} disabled={thinking}>
                  Skip
                </button>
              )}
              <button
                type="button"
                className="btn"
                style={{ flex: 1.4 }}
                disabled={!canContinue || thinking}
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
          )}

          <p className="muted" style={{ fontSize: 12, margin: 0 }}>
            Ally asks up front because more answers mean better suggestions. Six questions are
            mandatory; the rest you can skip, and you can change any answer later in How Ally sees you.
          </p>
        </div>
      </main>
    </div>
  );
}
