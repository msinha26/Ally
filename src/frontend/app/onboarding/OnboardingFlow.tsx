"use client";

/* S4 - Onboarding (Journey 1 step 8). S5 follows at /onboarding/review.

   The catalogue and the branching live in lib/onboarding.ts, the AI
   review's response shape and storage hygiene in lib/clarify.ts, so they
   can be tested. This file only renders them. PM rule 2026-12-04 ("REMOVE
   DETERMINISTIC LAYER DURING ONBOARDING. NO DETERMINISTIC RULES SHOULD BE
   FLLOWED IN ANALYSING CUSTOMER INPUT. NO DETERMINISTIC RULE SHOYLD BE
   FOLLOWED IN SUGGESTING NEXT OR LATER QUESTIONS"): the /api/clarify call
   (Mistral) is the ONLY reader of a free-text answer and the ONLY
   suggester of follow-ups and skips. When it cannot answer, the answer
   is stored as written and nothing else happens. */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { mayHydrate, readDraftFor, worthSaving, writeDraft, type Draft } from "@/lib/onboardingDraft";
import { clampCaret, keepsStarters } from "@/lib/guided-caret";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/Logo";
/* VoiceRound is no longer imported here (PM 2026-12-09, quoted at the
   render): the conversational round is unrendered. The component file
   and the /api/onboarding/voice route stay in the codebase, like the
   STT backend did. */
import { MicButton } from "@/components/MicButton";
import {
  guidedAnsweredCount,
  GROUP_LABEL, MOVE_FROM_STATES, MOVE_FROM_STATES_ONLY, MOVE_FROM_UNION_TERRITORIES,
  MULTI_SEP, aboutYouChipsInOrder, aboutYouSeed,
  applicableFor, citiesInState, cityOfPlace, pinnedMandatory, questionByKey, samePlaceCity, screenFlow, storedAsOption,
  type Answers, type Question,
} from "@/lib/onboarding";
import { LIST_QUESTIONS, firstOpenIndex, type ClarifyResult, type FollowUp, type UpcomingQuestion } from "@/lib/clarify";
import * as rules from "@/lib/rules";
import { STATES_ONLY, UNION_TERRITORIES, registryCitiesInState, stateOfCity } from "@/lib/cities";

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
   `value` holds is the CITY, exactly as the question always stored it -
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
     registry's shortlist - West Bengal is more than Kolkata. The registry's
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
  /* PM report 2026-12-24: in PRODUCTION the /api/cities call failed on cold
     lambdas, and the old floor was the registry's shortlist - Karnataka
     offered exactly "Bengaluru". The floor is now the BUNDLED LGD baseline
     (registry names + every baseline city of the state, via citiesInState,
     already in this bundle), so a failed fetch is never a one-city
     dropdown. The live list still wins when it answers. */
  const bundledHere = activeState ? citiesInState(activeState) : [];
  const citiesHere = liveCities !== null && liveCities.length > 0 ? liveCities : bundledHere;
  const loading = !!activeState && liveCities === null;
  /* PM rule 2026-12-04 ("ALL THE CITIES MUST ALWAYS BE FETCHED FOR THE
     SELECTED STATE AND POPULATED"): when every live source failed the
     person can still name their city, so the typed box is shown even
     when the bundled list kept the dropdown non-empty. */
  /* PM 2026-12-24: the "Or type your city" escape hatch is GONE - the
     bundled baseline now floors the dropdown, so the list is never empty
     for a known state and a typed box would only invite a spelling the
     list already carries. */
  const nothingLoaded = liveCities !== null && liveCities.length === 0 && citiesHere.length === 0;
  return (
    /* Two dropdowns, in order (PM request 2026-12-03): the state select
       first; the city select appears only once a state is chosen and is
       disabled until then, so the second question is asked only after
       the first is answered. The city select resets when the state
       changes, so a stored city of another state is never silently
       kept. What is stored is still the city name alone. */
    <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 320 }}>
      <label className="field" style={{ margin: 0 }}>
        {/* PM 2026-12-14: "Chandigarh isnt a state. yet it is sownn in
            state dropdown." It is a union territory, and so are seven
            others on this list. They stay - a person in Chandigarh has to
            be able to say so - and the control says what it actually
            offers, with the two kinds grouped. */}
        State or union territory
        <select
          className="select"
          value={activeState}
          onChange={(e) => {
            onState(e.target.value);
            /* A new state invalidates the city chosen under the old one. */
            if (value && stateOfCity(value) !== e.target.value) onValue("");
          }}
        >
          <option value="" disabled>Select your state or union territory</option>
          <optgroup label="States">
            {STATES_ONLY.map((st) => <option key={st} value={st}>{st}</option>)}
          </optgroup>
          <optgroup label="Union territories">
            {UNION_TERRITORIES.map((st) => <option key={st} value={st}>{st}</option>)}
          </optgroup>
        </select>
      </label>
      {activeState && (
        <label className="field" style={{ margin: 0 }}>
          City in {activeState}
          <select
            className="select"
            /* While the state's cities are being fetched the control is
               named and disabled - never a dropdown that pretends. */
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
        </label>
      )}
    </div>
  );
}

/* The guided answer box is TWO layers: a textarea holding the real text with
   `color: transparent`, and a backdrop behind it painting the same string
   with Ally's sentence starters emphasised. The caret comes from the
   textarea, the glyphs from the backdrop, so the two are the same box ONLY
   while they measure identically - same font, same size, same weight, same
   wrapping, same reserved scrollbar gutter.

   They did not, until 2026-12-20. The backdrop drew starters in <strong>,
   and Inter's bold glyphs are wider than its regular ones while the textarea
   underneath held those characters at weight 400. The caret drifted left of
   the words on every starter line, and a line long enough to wrap broke at a
   different word in each layer - which throws every following line a whole
   line out of register, the ordinary case on a phone with seventeen long
   sentences. Emphasis is now drawn by .starter-ink, which thickens the glyph
   with a text stroke and takes no advance width.

   Anything here that affects layout must stay in THIS object, spread into
   both layers, so neither can be changed alone. */
/* How long the box must sit still before its text is sent to the server.
   The tab's own copy is written on every keystroke; this one is a network
   request, and only matters for resuming in a different tab. */
const SERVER_TEXT_SAVE_MS = 1500;

/* The server copy is a resume aid, never a gate: a failed write costs
   nothing, because the tab's own draft still holds. */
function postDraft(d: Draft): void {
  fetch("/api/onboarding/draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(d),
  }).catch(() => { /* the tab's draft still holds */ });
}

const GUIDED_TEXT = {
  fontFamily: "inherit",
  fontSize: 15.5,
  fontWeight: 400,
  lineHeight: 2.1,          /* PM 2026-12-18: a visible gap between sentences */
  letterSpacing: "normal",
  whiteSpace: "pre-wrap",
  overflowWrap: "break-word",
  wordBreak: "normal",
  /* The textarea scrolls past its 420px cap and the backdrop never does. With
     no gutter reserved in both, the scrollbar appearing would narrow one
     layer and re-wrap it against the other. */
  scrollbarGutter: "stable",
} as const;

export default function OnboardingFlow({ userId, googleName = "" }: { userId: string; /** PM 2026-12-26: the name claim from a Google sign-up; pre-fills the name box. Empty for email sign-ups. */
  googleName?: string }) {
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
  /* ONE read of the stored draft, shared by everything restored from it -
     three separate readDraft() calls could in principle disagree, and the
     box now resumes from the same snapshot as the answers around it. */
  const [boot] = useState(() => readDraftFor(userId));
  const [answers, setAnswers] = useState<Answers>(boot.answers);
  const [skipped, setSkipped] = useState<Record<string, boolean>>(boot.skipped);
  const [i, setI] = useState(boot.i);
  /* PM 2026-12-24: a navigation HISTORY, not just an index. Back from
     question X lands on the just-previous SHOWN question (X-1), and Next
     from X-1 lands back on X - for newcomer and helper alike. `hist` is
     the stack of shown positions, `pos` the cursor in it. */
  const [hist, setHist] = useState<number[]>([boot.i]);
  const [pos, setPos] = useState(0);
  /* Push a forward move, truncating anything ahead (a fresh Next after
     Back starts a new branch). */
  const goTo = (n: number) => {
    setHist((h) => [...h.slice(0, pos + 1), n]);
    setPos((p) => p + 1);
    setI(n);
  };
  /* The question whose restored box must survive the reset effect below.
     Null once it has been honoured, or when nothing was restored. */
  const resumedFor = useRef<string | null>(
    (boot.text ?? "") !== "" ? (boot.textFor ?? "") : null,
  );
  /* PM design 2026-12-08 (canvas "voice-onboarding-design"): the voice
     conversation happens ON this Tell Me About Yourself screen. The
     five answered-before questions are recapped, never asked; Ally
     walks HER decision tree; every line it speaks is on screen as text,
     and every captured answer is stored as her verbatim words exactly
     like a typed one. */
  /* PM 2026-12-09 supersedes the voice round (verbatim, quoted in full
     at the render): the conversational interview state is gone from
     this screen; VoiceRound.tsx and /api/onboarding/voice stay in the
     codebase, unrendered. */
  /* The uncommitted box, resumed. Cleared again a moment later by the reset
     effect if the stored text belongs to a different question. */
  const [draft, setDraft] = useState(boot.text ?? "");
  const [detail, setDetail] = useState("");
  /* MANDATORY QUESTIONS THE REVIEW ANSWERED FOR THE PERSON (PM 2026-12-21).
     The flow steps over any question that has an answer, so a mandatory
     question the review filled from Tell Me About Yourself disappeared
     without ever being put to the person - that is how one run was asked
     "Have you found a long term place to stay in Bomdila yet?" and another
     went straight to the areas question. These keys are asked anyway, with
     the pinned value already selected; a key leaves the list the moment
     the person answers it themselves. */
  const [mustAsk, setMustAsk] = useState<string[]>([]);
  /* The answer signalled real distress (PRD 8.6): show the helplines, ask
     no follow-up, suggest nothing. Cleared like the other notices. */
  const [distress, setDistress] = useState(false);
  /* Wired questions the reading screen found already answered or
     irrelevant (prompt v4): skipped before they are ever shown, and named
     here so a shorter flow is legible, never mysterious. */
  /* The deep-dive follow-up owed by the answer just given, if any: the
     question card is replaced by one targeted question about the gap, and
     it is never chained - a reply is not itself followed up. */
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
  /* The notice above the box used to hard-code one heading, "That didn't
     answer the question yet." It now says what actually happened, because
     two of the three things that hold a person here are not that: an
     address the map could not find, and language the platform does not
     allow (PM rules 2026-12-10). */
  const [retryTitle, setRetryTitle] = useState<string | null>(null);
  /* The guided Tell Me About Yourself sequence (PM 2026-12-13). `revealed`
     counts the starters already in the box; the rest is timing. */
  /* How many of Ally's starters have been typed. Resumed WITH the text: nine
     sentences restored under a count of zero would let the screen decide all
     seventeen starters were present, which makes every one a required prefix
     and the box read-only. */
  const [revealed, setRevealed] = useState(boot.revealed ?? 0);
  const lastInputAt = useRef<number>(Date.now());
  const typing = useRef(false);
  /* Whether the mic is live. THE BUG (PM report 2026-12-13, screenshot:
     five starters stamped "no response" while the person was in the
     middle of speaking the answer to four of them): a spoken answer
     produces NO onChange at all. Nothing touches the box between tapping
     the mic and the transcript arriving, so the idle clock ran right
     through the speech and the ten-second timer fired again and again.

     MicButton has always reported its phase; no screen had ever asked
     for it. The sequence now holds still while the mic is live. */
  const micPhase = useRef<"idle" | "recording" | "transcribing" | "error">("idle");
  /* WHICH INSTRUCTIONS THIS PERSON IS FOLLOWING. State, not a ref: the
     help line above the box has to re-render when they choose.
     PM 2026-12-21 - the typed instructions stayed on screen while
     somebody was speaking, and they describe a different loop. Typing
     has no button to press when you have finished and no second tap to
     start the next one, so somebody who spoke their first answer and
     then waited was waiting for something that only happens once the
     mic is stopped. Sticky once chosen: the round is sixteen sentences
     of the same loop, and the instructions are about the loop. */
  const [spoken, setSpoken] = useState(false);
  /* Which screen the in-flight typing belongs to. `draft` is ONE piece of
     state shared by every question, so a starter still being typed when
     the person presses Next would go on appending itself into the NEXT
     question's answer. Every typed character checks this token first. */
  const guidedRun = useRef(0);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  /* The div behind the guided box that paints the sentence starters bold:
     a textarea cannot emphasise part of its own text, so its text is drawn
     transparent over this backdrop, which renders the same string with each
     starter wrapped in .starter-ink - emphasis that adds no advance width,
     so both layers wrap at exactly the same character. */
  const backdropRef = useRef<HTMLDivElement | null>(null);
  /* Set when a starter has just finished typing, so the caret is put
     after its three dots and the box takes focus. PM 2026-12-13: "Cursor
     MUST BLINK AFTER 3 DOTS SO THAT USER KNOWS THAT HE/SHE IS SYSTEM IS
     WAITING FOR HIS/HER RESPONSE."

     A textarea's own caret does the blinking - no imitation of one - so
     it blinks at the system rate the person already recognises, and it
     is a real insertion point: they can type, or select the dots and
     replace them. It is placed ONLY after a starter arrives, never on
     every keystroke, or it would yank the caret back from anyone who
     clicked into the middle of an earlier line to fix something. */
  const caretToEnd = useRef(false);
  /* Where the caret and selection were IMMEDIATELY BEFORE the edit now
     landing. A refused edit has to put the person back exactly where they
     were, and `onChange` is too late to ask: by then the DOM holds the new
     string, so selectionStart is an offset into text that is about to be
     thrown away. Measuring the old string with a new offset put the floor on
     the wrong line. `beforeinput` fires before every mutation - keystroke,
     paste, cut, drop, dictation and an IME commit alike - so it is the one
     place the pre-edit position is still true. */
  const caretBefore = useRef<{ start: number; end: number } | null>(null);
  /* The first starter must be typed ONCE. React StrictMode invokes an
     effect twice in development, and `revealed` has not flushed by the
     second call - so both ran, two typewriters interleaved, and the box
     opened with a stray "1" on its own line above "1. I moved or will
     move to Mamit because ..." (PM report 2026-12-13). A ref is checked
     and set synchronously, which state cannot be. */
  const firstTyped = useRef(false);
  const [retryTone, setRetryTone] = useState<"warn" | "danger">("warn");
  const holdBack = (title: string | null, body: string, tone: "warn" | "danger" = "warn") => {
    setRetryTitle(title); setRetryTone(tone); setRetry(body);
  };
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
  /* AREAS THE PERSON TYPED, kept apart from what is SELECTED.
     PM 2026-12-14, bug 1: "When user adds an area, it gets displayed in
     the multi select box but when user selects 'Not sure yet', the
     added area vanishes from the multi select box."

     The options for typed areas were rendered from the SELECTION, so
     anything that cleared the selection also deleted the option - and
     "Not sure yet" clears it by design, because it never rides
     alongside a real area. An area someone typed is a fact about their
     city, not a fact about their current pick: it stays on the list,
     selected or not, until they leave the question. */
  const [ownAreas, setOwnAreas] = useState<string[]>([]);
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
     is no chips, just the typed box - never a demo list presented as
     real. */
  const [runtimeAreas, setRuntimeAreas] = useState<string[] | null>(null);
  useEffect(() => {
    const city = answers.city ?? "";
    if (!city) return;
    let alive = true;
    setRuntimeAreas(null);
    /* PM report 2026-12-24: the area dropdown never appeared in
       PRODUCTION for a live (non-registry) city - the /api/areas lambda
       could be killed mid-fetch (Netlify's 10s limit) and the client
       took the failure as a final empty list. The route now answers
       within a deadline and its in-flight fetch warms the cache on a
       warm lambda, so a failed OR empty answer is retried a few times
       before the honest empty state is shown. A redirect-to-login HTML
       page (r.ok true, json throws) lands in the same retry path. */
    let tries = 0;
    const load = () => {
      fetch(`/api/areas?city=${encodeURIComponent(city)}`)
        .then((r) => {
          if (!r.ok) throw new Error(`http ${r.status}`);
          return r.json();
        })
        .then((d: { areas?: Array<{ name: string }> }) => {
          const names = (d.areas ?? []).map((a) => a.name);
          if (alive && names.length > 0) setRuntimeAreas(names);
          else if (alive && tries < 3) { tries += 1; setTimeout(load, 2000); }
          else if (alive) setRuntimeAreas(names);
        })
        .catch(() => {
          if (!alive) return;
          if (tries < 3) { tries += 1; setTimeout(load, 2000); }
          else setRuntimeAreas([]);
        });
    };
    load();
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
  /* The Other chip's panel (PM 2026-12-21: "Remove text box and add
     button. Instead give option to the user to select 'Other' chip and
     when the user enters value in it and saves, system runs validation
     in backend"). A box standing open beside the chips invited an answer
     before the person had read the chips; behind a chip it is one of the
     options, opened only by somebody who found none of them fit. */
  const [otherOpen, setOtherOpen] = useState(false);
  /* The max-5 line under the home_area multiselect (PM rule 2026-12-09):
     shown when a sixth pick was trimmed, cleared on the next coherent
     pick. A cap a person cannot see is a silent refusal. */
  const [areaCapNotice, setAreaCapNotice] = useState<string | null>(null);

  const addCustom = async () => {
    const v = custom.trim();
    if (!v) return;

    /* PM rule 2026-12-09, verbatim: "WHAT AREAS ARE YOU PLANNING TO
       SAY AT SHOULD BE A MULTISELECT OPTION ALLOWING USER TO SELECT
       MAX 5 AREAS". home_area is a MULTIselect now, so Add APPENDS -
       the single-area REPLACE this branch used to do (PM 2026-12-08,
       when the control could hold one value) is superseded. "Not sure
       yet" never rides alongside a real area, and the list is capped
       at five, exactly like the dropdown above. */
    if (q.key === "home_area") {
      /* ONE AREA PER ROW. PM 2026-12-14, bug 2: "when user enters 2
         areas by typing and clicking add, both the areas get displayed
         in the same row whereas only 1 area per row must be displayed."
         The whole typed string was stored as ONE value, so "Tenning,
         Athibung" became a single option nobody could pick apart. A
         comma is how a person writes a list, so it separates areas. */
      const typed = v.split(",").map((x) => x.trim()).filter(Boolean);
      if (typed.length === 0) return;
      setOwnAreas((o) => [...new Set([...o, ...typed])]);
      setMulti((m) =>
        [...new Set([...m.filter((x) => x !== "Not sure yet"), ...typed])].slice(0, 5),
      );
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
    /* Saved: it is a chip of its own now, so the panel closes behind it. */
    setOtherOpen(false);
    setDraft(" ");
  };

  /* The flow the person walks: the full catalogue (PM rule 2026-12-04:
     "REMOVE ALL DETERMINISTIC RULE IN ANALYSING USER INPUT AND IN
     DECIDING WHICH QUESTION TO SHOW TO THE USER" - no branch rule decides
     which question shows; every question applies to everyone) MINUS the
     questions the AI review skipped. A question named as skipped
     must actually disappear from the flow - the "Ally won't ask you
     these" notice names them, so asking one right after that notice is
     a broken promise (the live defect of 2026-12-03: the notice listed
     "Which languages do you speak?" and the very next screen asked it). */
  /* A question asked alongside another (moved_from asks the destination
     city on its own screen, PM request 2026-12-03) never gets a screen
     of its own while its host is in the flow - but the moment the host
     leaves the flow (a settled local, or a move the reading covered),
     the paired question takes its own screen back, so it is never lost
     and never asked twice. */
  const flow = (ans: Answers, skip: Record<string, boolean>): Question[] => screenFlow(ans, skip);

  /* Keep the draft in step with the flow, so a remount resumes where the
     person was instead of at question 1 (PM 2026-12-07). The tab's own
     sessionStorage draft AND the server copy, so a closed browser still
     resumes here on the next login instead of at question 1. */

  /* What is on screen RIGHT NOW, readable from inside a promise that was
     created several questions ago. The hydrate below decided from the values
     its closure captured at mount - which are empty by definition - so it
     could never see that the person had moved on. */
  const liveDraft = useRef({ answers, skipped, i, text: draft });
  liveDraft.current = { answers, skipped, i, text: draft };

  /* On mount with an empty tab draft (fresh tab, restored session, closed
     browser): hydrate from the server copy tied to this account, so the
     flow resumes where the person stopped. */
  useEffect(() => {
    const local = readDraftFor(userId);
    if (local.answers && Object.keys(local.answers).length > 0) return;
    if (Object.keys(local.skipped).length > 0 || local.i > 0) return;
    let alive = true;
    fetch("/api/onboarding/draft")
      .then((r) => (r.ok ? r.json() : { draft: null }))
      .then((d: { draft: (Draft & { text?: string; textFor?: string; revealed?: number }) | null }) => {
        if (!alive) return;
        /* Asked again HERE, against the live state, because the answer can
           have changed since the request went out: a slow response that
           lands while someone is nine sentences into Tell Me About Yourself
           must not put them back on question 1 with an empty box
           (PM report 2026-12-20). An empty stored draft is never applied
           either - there is nothing in it to restore. */
        if (!mayHydrate(d.draft, liveDraft.current)) return;
        /* The box resumes with the rest of it, and the reset effect is told
           to leave it alone when it fires on the question change below. */
        const text = typeof d.draft!.text === "string" ? d.draft!.text : "";
        resumedFor.current = text !== "" ? (d.draft!.textFor ?? "") : null;
        setAnswers(d.draft!.answers ?? {});
        setSkipped(d.draft!.skipped ?? {});
        const restored = typeof d.draft!.i === "number" ? d.draft!.i : 0;
        setI(restored);
        setHist([restored]);
        setPos(0);
        setDraft(text);
        setRevealed(typeof d.draft!.revealed === "number" ? d.draft!.revealed : 0);
      })
      .catch(() => { /* start at question 1 */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applicable = useMemo(() => flow(answers, skipped), [answers, skipped]);
  /* PM 2026-12-24: never render a settled question. The stored `i` is a
     position in the flow AS IT WAS; restored answers can shrink or reorder
     it, so the clamp alone can land on a question already answered. */
  const index = firstOpenIndex(applicable, i, answers, skipped, mustAsk);
  const q = applicable[index];

  /* The tab's own copy, on every change including each keystroke in the box:
     sessionStorage is synchronous and local, so this costs nothing and is
     what makes a remount resume mid-sentence. */
  useEffect(() => {
    const now = { userId, answers, skipped, i, text: draft, textFor: q.key, revealed };
    /* NOT on mount, when there is nothing to say. This effect runs like any
       other on first render, and it used to POST the page's empty initial
       state straight over the stored draft - which is what turned the
       hydrate below from "stale" into "blank" (PM report 2026-12-20).
       Clearing the draft is a deliberate act of its own, never a side
       effect of a page opening. */
    if (!worthSaving(now)) return;
    writeDraft(now);
  }, [answers, skipped, i, draft, revealed, q.key]);

  /* The server copy of a COMMITTED change, at once: a person who answers and
     then closes the tab must find that answer waiting at the next login. */
  useEffect(() => {
    const now = { userId, answers, skipped, i, text: draft, textFor: q.key, revealed };
    if (!worthSaving(now)) return;
    postDraft(now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, skipped, i]);

  /* The server copy of the box still being typed, debounced. The same
     payload, but `draft` changes on every keystroke and this one crosses the
     network - seventeen sentences would otherwise be some thousands of
     requests. The tab's copy above already has it immediately; this is only
     for resuming in a NEW tab. */
  useEffect(() => {
    const now = { userId, answers, skipped, i, text: draft, textFor: q.key, revealed };
    if (!worthSaving(now)) return;
    const t = setTimeout(() => postDraft(now), SERVER_TEXT_SAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, revealed, q.key]);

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

  const guided = q.key === "about_you";
  /* The line exactly as the PM drew it (2026-12-13, attachment):
     "1. I moved or will move to Mamit because ..." - the number it is in
     the sequence, the sentence Ally starts, then three dots the person
     either types after or deletes and replaces. Built in ONE place, so
     what is typed, what the idle check compares against, and what "no
     response" is appended to can never disagree. */
  const guidedLine = useCallback(
    (index: number, seed: string) => `${index + 1}. ${aboutYouSeed(seed, answers)}...`,
    [answers],
  );
  /* Only the starters this person actually gets: the conditional ones
     (who is coming with me, where I live now) are decided here, so a
     starter that does not apply is never typed rather than typed and
     hidden. */
  const starters = useMemo(
    () => (guided ? aboutYouChipsInOrder().filter((c) => !c.onlyWhen || c.onlyWhen(answers)) : []),
    [guided, answers],
  );

  /* THE STARTERS ARE ALLY'S WORDS, NOT THE PERSON'S.
     PM 2026-12-14, verbatim: "ENSURE THAT USER CANT DELETE / EDIT ANY OF
     THE SENTENCE STARTERS GIVEN MY SYSTEM. HE CAN ONLY DELETE OR EDIT
     TEXT THAT HE ENTERED AFTER 3 DOTS ..."

     The box is one plain textarea, so until now every character in it was
     the person's to change - the number, Ally's sentence and the three
     dots included. A starter edited away is a question the review can no
     longer recognise, and a number deleted silently renumbers the rest.

     NOTE this also supersedes the earlier reading of the three dots
     ("the person either types after or deletes and replaces", 2026-12-13):
     the dots are part of the starter now, and are protected with it.

     Each revealed line must still begin with its own starter, exactly.
     Everything after it is the person's, to write, edit or delete
     freely - as is any line past the last one revealed. */
  const guidedPrefixes = useCallback(
    () => starters.slice(0, revealed).map((c, i) => guidedLine(i, c.seed)),
    [starters, revealed, guidedLine],
  );

  /* Both guards live in lib/guided-caret.ts, where a test can run their
     arithmetic. They match starters by CONTENT, never by line index: the
     blank separator line (PM 2026-12-18) and a spoken transcript each take a
     line of their own, so the Nth line of the box is not the Nth starter.
     The clamp used to index want[i] by line number and so computed sentence
     2's floor from sentence 3's starter, throwing the caret past the first
     character the person owns on every refused keystroke. */
  const starterKept = useCallback(
    (next: string) => keepsStarters(next, guidedPrefixes()),
    [guidedPrefixes],
  );
  /* Where the caret may sit on a refused edit: never inside a starter,
     so a held-down backspace rests at the first character the person
     owns instead of fighting the guard. */
  const clampToOwn = useCallback(
    (text: string, pos: number) => clampCaret(text, pos, guidedPrefixes()),
    [guidedPrefixes],
  );

  /* The answer box's text with Ally's sentence starters in bold. A line
     that begins with a full starter gets the starter bolded and the
     person's own words after it plain; a line that is only a partial starter
     (Ally is mid-typing it) is bold in full, because every character of it
     is Ally's. Lines past the revealed starters are the person's own and
     stay plain. */
  const boldStarters = (text: string): ReactNode => {
    const prefixes = guided ? guidedPrefixes() : [];
    if (prefixes.length === 0) return text;
    const lines = text.split("\n");
    const painted = lines.map((line, i) => {
      const nl = i < lines.length - 1 ? "\n" : "";
      /* PM 2026-12-18: match by CONTENT, not by line index. When the person
         speaks instead of typing, the transcript lands as its own line and
         shifts every later line down - index-based matching left the
         starters plain in voice mode. Any revealed starter prefix bolds
         its line wherever it sits. */
      const p = prefixes.find((pre) => line.startsWith(pre))
        ?? prefixes.find((pre) => line.length > 0 && pre.startsWith(line));
      /* .starter-ink, never a bold tag: emphasis that adds no advance width,
         so this layer wraps exactly where the textarea under it wraps. */
      if (p && line.startsWith(p)) {
        return <Fragment key={i}><span className="starter-ink">{p}</span>{line.slice(p.length)}{nl}</Fragment>;
      }
      if (p && line.length > 0) {
        return <Fragment key={i}><span className="starter-ink">{line}</span>{nl}</Fragment>;
      }
      return <Fragment key={i}>{line}{nl}</Fragment>;
    });
    /* A textarea renders the empty line after a trailing newline; `pre-wrap`
       in a div can collapse it, which would put the layers one line apart. A
       zero-width space forces that last line box and can shift nothing. */
    return <>{painted}{"\u200b"}</>;
  };

  /* The guided screen's own progress. A line counts as answered when
     something follows its three dots - which is the same test the
     sequence itself uses to decide whether to move on. */
  /* PM 2026-12-14: "iF USER GOES BACK TO TELL ME ABOUT YOURSELF, NEXT
     MUST BE DISABLED ONLY IF USER DELETED ANY ANSWER AND HENCE ALL 17 ARE
     NO LONGER COMPLETE. ELSE NEXT MUST NOT BE DISABLED."

     Counted from the EFFECTIVE text, not the draft. `draft` is cleared on
     every move between questions, so coming back to a finished answer
     counted zero sentences and disabled Next on seventeen answers that
     were all still there. The stored answer is the thing to count; the
     draft only wins while they are editing. */
  const guidedAnswered = guided
    ? guidedAnsweredCount(draft || answers[q.key] || "")
    : 0;
  /* PM 2026-12-13: "Next button must be enabled ONLY after user has
     answered all the sentences either by typing or by speaking." */
  const guidedComplete = guided
    && starters.length > 0
    && revealed >= starters.length
    && guidedAnswered >= starters.length;

  const answeredCount = applicable.filter((x) => answers[x.key] !== undefined || skipped[x.key]).length;
  /* PM report 2026-12-13: "The milestone is stuck at 6/32 while only 17
     sentences are prompted." It was not stuck - it was counting the
     WIRED questions, and seventeen sentences all live inside question
     six, so the bar stood still for the whole screen. The guided screen
     now contributes its own fraction of that one question. */
  /* PM report 2026-12-14: "Alll 17 answered, yet the milestone didn't
     complete", with the caption reading "sentence 17 of 17".

     The bar was measuring the WHOLE of onboarding while the caption
     beside it counted sentences, so the two said different things about
     the same screen - seventeen of seventeen answered, and a bar a
     quarter full. On the guided screen the bar now measures what the
     caption measures. It drops back when the next wired question opens,
     which is honest: that is a different thing being counted, and the
     caption says so. */
  const pct = guided && starters.length > 0
    ? Math.round((guidedAnswered / starters.length) * 100)
    : Math.round((answeredCount / Math.max(1, applicable.length)) * 100);

  const options =
    q.key === "home_area"
      /* "Not sure yet" is an ESCAPE HATCH among the city's areas, never the
         only thing on offer (PM report 2026-12-14: it was the single option
         in the list, because Amini's areas had not loaded - so Ally asked
         which areas she was considering and offered her only the answer
         "I don't know"). With nothing loaded there is nothing to be unsure
         BETWEEN, and the screen says that instead, below. */
      /* First, not last - PM 2026-12-14. */
      ? ((runtimeAreas ?? []).length > 0 ? ["Not sure yet", ...runtimeAreas!] : [])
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
      ? (draft !== "" ? draft : storedAsOption(q.key, answers[q.key] ?? "", answers))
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
  /* A LIST QUESTION COMES BACK WITH WHAT WAS SAID ALREADY SHOWING.
     PM 2026-12-14, on the languages screen: "USER HAD ANSWERED THIS
     QUESTION IN TELL ME ABOUT YOURSELF." Her answer WAS stored -
     "English | Hindi | Bengali | Punjabi", confirmed in the session
     snapshot - and the screen still rendered every chip unpicked.

     The five list questions are deliberately never skipped (clarify's
     validSkips) so more can be added to them, which only works if what
     she already said is showing. This read `multi` the moment `draft`
     was non-empty, and `draft` carries a space as a "they touched this
     screen" sentinel - so one stale sentinel emptied the selection on
     arrival. Falling back to the stored answer while `multi` is still
     empty cannot hide a deliberate clearing either: clearing goes
     through setMulti with at least the sentinel, and an emptied list
     re-shows only until the next pick. */
  const multiNow = multi.length > 0 ? multi : storedMulti;
  const current =
    q.type === "multi" ? multiNow.join(MULTI_SEP)
    : draft !== "" ? draft
    /* PM 2026-12-26: the name question starts pre-filled with the Google
       account's name (email sign-ups pass "" and see an empty box, never the
       email-handle placeholder). */
    : (answers[q.key] ?? (q.key === "name" && !answers.name ? googleName : ""));
  const needsDetail =
    q.needsDetailWhen === undefined ? false :
    Array.isArray(q.needsDetailWhen)
      ? q.type === "multi" && multiNow.some((m) => q.needsDetailWhen!.includes(m))
      : current === q.needsDetailWhen;
  /* A hard rule on the answer (letters only for a name, a real city for a
     place) shows its own message and keeps Next disabled. Only judged once
     there is something to judge, so an empty field is not "wrong". */
  const ruleError = current.trim() !== "" && q.validate ? q.validate(current) : null;
  /* PM 2026-12-24: "a user can't move from Lucknow to settle in Lucknow" -
     the move-from city must not equal the settle-in city. The settle-in
     city is asked on its own screen before this one, so it is known here;
     a clash blocks Next and says why. */
  const cityClash =
    q.key === "moved_from" && answers.city && samePlaceCity(current, answers.city)
      ? `Oh - ${cityOfPlace(answers.city)} is where you're settling in, so you can't have moved from there. Pick the city you lived in before.`
      : null;
  /* The question riding this screen, if there is one and it still needs
     an answer: the destination city on the move-from screen. Already
     answered (the reading pinned it, say) or skipped by the reading, it
     is neither shown nor required - but it is only ever skipped by a
     rule, never silently dropped. */
  const pairKey =
    q.asksAlongside && answers[q.asksAlongside] === undefined && !skipped[q.asksAlongside]
      ? q.asksAlongside
      : null;
  const pairQ = pairKey ? questionByKey(pairKey) : undefined;
  const side = sideDraft !== "" ? sideDraft : (pairKey ? answers[pairKey] ?? "" : "");
  const canContinue =
    current.trim() !== "" && !ruleError && !cityClash && (!needsDetail || detail.trim() !== "") &&
    (pairKey === null || side.trim() !== "") &&
    /* On the guided screen every sentence must be answered first. */
    (!guided || guidedComplete);
  /* PM rule 2026-12-09 ("SKIP button MUST NEVER BE SHOWN FOR ANY
     QUESTION") removed the Skip button, so for a NON-mandatory question
     Next is the way past an answer the person does not have: enabled
     once the control is coherent (no rule error, no missing detail, no
     half-answered pair), and committing null when the box is empty -
     exactly the skip commit(null) always performed, with no button
     called Skip anywhere. A MANDATORY question keeps its disabled Next
     until it is answered: there was never a Skip on those, and there is
     no silent way around them either. */
  /* PM 2026-12-24: EVERY question shown is mandatory - Next stays disabled
     until the current question is answered. The old canPassEmpty let a
     non-mandatory question be stepped past with an empty box; that is
     gone. (Choice/multi questions fill `current` on tap, the guided
     screen still requires all its sentences, and a paired question still
     requires both sides - canContinue already covers all of those.) */
  const canPassEmpty = false;
  const isLast = index + 1 >= applicable.length;

  /* The conversational voice round's helpers (recapDone,
     captureByVoice, voiceFinished, promptTextFor, continueAfterVoice)
     are removed with the round itself (PM 2026-12-09, quoted at the
     render). The dictation mic below is the only voice on this screen,
     and it only fills the about_you answer box. */


  /* The clarify route reads the answer back: the AI review (Mistral) is
     the ONLY reader of a free-text answer and the ONLY suggester of a
     follow-up or a skip (PM rule 2026-12-04: "REMOVE DETERMINISTIC LAYER
     DURING ONBOARDING. NO DETERMINISTIC RULES SHOULD BE FLLOWED IN
     ANALYSING CUSTOMER INPUT. NO DETERMINISTIC RULE SHOYLD BE FOLLOWED IN
     SUGGESTING NEXT OR LATER QUESTIONS"). When the call cannot answer -
     no key, a timeout, a failure - the answer is stored exactly as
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

  /* How long the person must be quiet before the next starter appears.
     PM 2026-12-13: "after the user has stopped typing or the user has
     stopped speaking for say 3 seconds". Configurable here rather than
     typed into the effect, because three seconds is a guess about how
     people pause and will want tuning. */
  const IDLE_MS = 3000;
  /* PM 2026-12-13, superseding the ten-second "no response" rule of
     earlier the same day: "The cursor will keep blinking and stay with
     the same sentence unless the user types something ... If after
     typing the last character, he has for 20 seconds or 30 seconds ...
     not typed anything, then we will consider that okay, now let us give
     the next sentence ... So by default, there will be no response
     added. Remove that ... There will be no new question given to the
     user if the user has not answered the current sentence."

     Two rules, and the first is the one that changed:

     - AN UNANSWERED SENTENCE WAITS FOREVER. Nothing is written into it,
       nothing moves past it. The caret simply keeps blinking, which is
       how the person knows Ally is waiting for them rather than
       thinking.
     - AN ANSWERED ONE SETTLES. Ten seconds after the last character, the
       next sentence arrives (PM 2026-12-13, reduced from thirty and kept
       configurable here - this is the one number most likely to want
       tuning once people use it). */
  const SETTLE_MS = 10000;
  const TYPE_MS = 14;

  /* Types one starter into the box, character by character, appending so
     an edit the person makes while it runs is never overwritten. Honours
     prefers-reduced-motion by placing it at once. */
  const typeStarter = useCallback(async (text: string) => {
    const run = guidedRun.current;
    typing.current = true;
    const atOnce = typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    /* PM 2026-12-18: a BLANK LINE between sentence blocks - each new starter
       starts after an empty line, so every question is clearly separated
       from the previous one and its answer. */
    const join = (d: string) => (d.trim() ? `${d.replace(/\s+$/, "")}\n\n` : "");
    if (atOnce) {
      setDraft((d) => join(d) + text);
    } else {
      setDraft(join);
      for (const ch of text) {
        if (guidedRun.current !== run) { typing.current = false; return; }
        setDraft((d) => d + ch);
        await new Promise((r) => setTimeout(r, TYPE_MS));
      }
    }
    typing.current = false;
    caretToEnd.current = true;
    lastInputAt.current = Date.now();
  }, []);

  /* Leaving the question ends its sequence: the token moves, so any typing
     still in flight stops, and the count resets so coming BACK starts the
     sequence again rather than showing "18 of 18" over an empty box. */
  useEffect(() => {
    guidedRun.current += 1;
    firstTyped.current = false;
    /* A resumed box belongs to ONE question, and this effect runs on mount
       like any other. If this IS that question, its text and its starter
       count both stand - dropping the count here would make the screen
       treat all seventeen starters as present and refuse every edit. If it
       is not, the text is not ours and goes, exactly as it would on any
       other move between questions. */
    if (resumedFor.current !== null) {
      const forThisQuestion = resumedFor.current === q.key;
      resumedFor.current = null;
      if (forThisQuestion) return;
      setDraft("");
    }
    setRevealed(0);
  }, [q.key]);

  /* The first starter, the moment they land. */
  useEffect(() => {
    if (!guided || revealed !== 0 || starters.length === 0) return;
    /* An answer they already wrote lives in `answers`, NOT in `draft` -
       draft is cleared on every move between questions. Checking only the
       draft meant coming back here typed a starter straight over a
       finished answer. */
    if ((draft || answers[q.key] || "").trim() !== "") { setRevealed(starters.length); return; }
    if (firstTyped.current) return;
    firstTyped.current = true;
    setRevealed(1);
    void typeStarter(guidedLine(0, starters[0]!.seed));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guided, starters.length]);

  /* Each next starter, once they have gone quiet. */
  useEffect(() => {
    if (!guided || revealed === 0 || revealed >= starters.length) return;
    const tick = setInterval(() => {
      if (typing.current) return;
      /* Someone speaking is answering: the settle clock restarts while
         the mic is live, so a long spoken answer is never cut off by it. */
      if (micPhase.current === "recording" || micPhase.current === "transcribing") {
        lastInputAt.current = Date.now();
        return;
      }
      const quietFor = Date.now() - lastInputAt.current;
      const seed = guidedLine(revealed - 1, starters[revealed - 1]!.seed).trim();
      const written = draft.trimEnd();
      const answered = written.length > 0 && !written.endsWith(seed);

      /* Not answered yet: hold here. No marker is written and the next
         sentence does not come - the blinking caret is the whole of the
         feedback, and it says Ally is waiting. */
      if (!answered) return;

      if (quietFor < SETTLE_MS) return;
      setRevealed((n) => n + 1);
      void typeStarter(guidedLine(revealed, starters[revealed]!.seed));
    }, 400);
    return () => clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guided, revealed, starters.length, draft]);

  /* The pre-edit caret, captured before the DOM changes under it. A native
     listener rather than React's synthetic onBeforeInput, so it is certain to
     run ahead of the value change for every path into the box. */
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !guided) return;
    const snap = () => { caretBefore.current = { start: el.selectionStart, end: el.selectionEnd }; };
    el.addEventListener("beforeinput", snap);
    return () => el.removeEventListener("beforeinput", snap);
  }, [guided, q.key]);

  /* The box grows with what is in it, and stays scrolled to the line
     being written - the "gently scroll up" of the PM's description. */
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !guided) return;
    /* ONLY when the caret is already at the end. PM 2026-12-13 asked for the
       screen to "gently scroll up so that newer questions can appear", which
       is about Ally's next sentence arriving - not about someone who clicked
       back into sentence 4 to fix a word. Scrolling unconditionally snapped
       them to sentence 17 on every keystroke, which made editing an earlier
       line impossible to watch even though the caret was in the right place.
       Ally writing (typing.current), a starter that has just landed, and an
       unfocused box are all Ally's turn; otherwise the caret decides. */
    const hasFocus = typeof document !== "undefined" && document.activeElement === el;
    const atEnd = !hasFocus
      || typing.current
      || caretToEnd.current
      || el.selectionStart >= el.value.length;
    /* Setting height to "auto" to measure can drop scrollTop to zero, so the
       position is held across the measurement for anyone mid-edit. */
    const keepScroll = el.scrollTop;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 420)}px`;
    el.scrollTop = atEnd ? el.scrollHeight : keepScroll;
    /* The bold-starter backdrop scrolls with the box. */
    const bd = backdropRef.current;
    if (bd) bd.scrollTop = el.scrollTop;
    if (caretToEnd.current) {
      caretToEnd.current = false;
      /* The caret lands after the dots and the box takes focus, so the
         blink is visible rather than merely positioned. */
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [draft, guided, q.key]);

  /* A skip is only honoured when the answer is actually there - see the
     call site in commit() for why. Shared, because the follow-up reply
     applies skips too and a rule enforced in one of two places is a rule
     with a way around it. */
  function applySkips(
    keys: string[] | undefined,
    into: Record<string, boolean>,
    answersNow: Answers,
  ) {
    for (const k of keys ?? []) {
      const value = answersNow[k];
      if (value !== undefined && String(value).trim() !== "") into[k] = true;
      else console.warn(
        `clarify: skip IGNORED for "${k}" - the review named it as already `
        + "answered but pinned no value for it, so the question stays in the flow",
      );
    }
  }

  async function commit(value: string | null) {
    /* Mandatory keys THIS reading pinned, filled below when the review
       runs. The question being answered right now leaves the list: the
       person has just seen it (PM 2026-12-21). */
    let pinned: string[] = [];
    /* Stop any starter still typing, synchronously. The effect below also
       bumps this token when the question changes, but that runs a frame
       later - long enough for a character or two to land in the next
       question's answer, since `draft` is shared by all of them. */
    guidedRun.current += 1;
    /* The detail either merges into the answer (" - ") or, when the
       question names a detailKey (occupation's exact-work detail is the
       profession field), is stored under that key and the answer stays
       plain. */
    const stored = value !== null && needsDetail
      ? q.detailKey ? value : `${value} - ${detail.trim()}`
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
       stored with the same press of Next - one screen, two answers. */
    if (pairKey && side.trim() !== "") {
      nextAnswers[pairKey] = side.trim();
      nextSkipped[pairKey] = false;
    }

    setDistress(false);
    /* A fresh attempt clears the last one's verdict before it is judged. */
    setRetry(null); setRetryTitle(null); setRetryTone("warn");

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
       so it is read the same way now.

       PM 2026-12-20 ("ENSURE THAT AI REVIEWS EVERY QUESTION AND USER
       ANSWER") extends it to CHIPS AND CHOICES. The 2026-12-03 reasoning -
       "picks, not prose: the model has nothing to interpret" - was true of
       EXTRACTING a value, because the pick is already structured. It was
       not true of everything else the review does with an answer: a pick
       contributed nothing to pinning other fields and nothing to deciding
       which later questions are already answered, so choosing three
       languages from chips told the flow nothing at all.

       A pick is read for what it implies, and for nothing else - see
       `picks` below. It is never called a non-answer (they chose from the
       options Ally offered), and it never takes a follow-up (the reply is
       appended to the same field, which would break a MULTI_SEP value).

       Still out: PLACE and MONEY answers, which are a map lookup and a
       number; TAGS; and the NAME, which never goes at all - identity, not
       preference, and the privacy rule keeps it out of every model call. */
    /* INAPPROPRIATE LANGUAGE IS REFUSED, NOT RE-ASKED (PM rule 2026-12-10,
       verbatim): "in case he uses any sexual, derogatory, harmful, then in
       that case we have to strictly tell the user this language is not
       allowed on the platform. Kindly use appropriate language."

       A different thing from a vague answer, and it must not be dressed as
       one: a vague answer is invited to say more, this is told no. The
       check is rules.abusiveLanguageCheck - the chat's own BANNED and
       SEXUAL_INTENT lists, in CODE and never in a prompt (constitution 6),
       but NOT its location-probe rule, which exists to stop one person
       prying at another and would refuse an office address here - and
       it runs BEFORE the answer is stored and before it reaches any model
       call. Nothing is kept: the words stay in the box to be rewritten. */
    if (stored !== null && rules.abusiveLanguageCheck(stored).decision === "block") {
      holdBack("This language is not allowed on the platform.",
        "Kindly use appropriate language.", "danger");
      return;
    }
    /* PM 2026-12-14: "After the user goes BACK TO TELL ME ABOUT YOURSELF
       AND THEN PRESSES NEXT, THE SAME SUMMARY SCREEN MUST APPEAR."

       An answer that has not CHANGED has already been read. Sending it to
       the review again costs a call, and worse, the review may raise a
       follow-up this time that it did not raise last time - so pressing
       Back and then Next could land the person on a question instead of
       the summary they left. Unchanged means already understood: move on. */
    const unchanged = stored !== null && answers[q.key] === stored;
    if (unchanged) {
      setAnswers(nextAnswers);
      setSkipped(nextSkipped);
      setDraft("");
      setMulti([]);
      /* The areas they typed belong to the question being left. */
      setOwnAreas([]);
      setCustom("");
      setDetail("");
      setSideDraft("");
      setCityState("");
      advance(nextAnswers, nextSkipped, q.key, carryMustAsk(pinned, q.key));
      return;
    }
    /* A pick, as opposed to the person's own prose. Read for what it
       implies; never judged as an answer, never followed up. */
    const picks = q.type === "multi" || q.type === "choice";
    if (stored !== null && q.key !== "name"
        && (q.type === "long" || q.type === "text" || picks)) {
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
      /* Read BEFORE the merge: pinnedMandatory compares what the review
         filled against what was there before it ran. */
      pinned = pinnedMandatory(r.extracted, nextAnswers);
      Object.assign(nextAnswers, r.extracted);

      /* The review's verdict: wired questions it says were already
         answered are skipped before they are shown, each by its key
         (validated against the upcoming list and never a mandatory one,
         server-side). Skipped silently (PM request 2026-12-03): the flow
         is simply shorter. PM rule 2026-12-04: only the review ever
         names a skip - no keyword rule does. */
      /* A SKIP IS ONLY HONOURED WHEN THE ANSWER IS ACTUALLY THERE.
         PM report 2026-12-14: the profile's "Ally still doesn't know"
         listed seven questions the person was never asked - the stay
         length, what they do, what they would spend, whether Ally may
         check in, and three more. The review had named all seven as
         already answered and pinned not one of them, and the loop here
         honoured every name it was given. The flow went quiet on seven
         questions at once, and the profile then reported, correctly,
         that Ally did not know any of them.

         The prompt has said for weeks that the field goes WITH the skip
         or the answer is lost; nothing enforced it. A skip without a
         value is simply not a skip now, and the question keeps its
         place. Checked against nextAnswers, which already holds what
         this very reading pinned, so a question answered HERE is still
         skipped. */
      applySkips(r.skip, nextSkipped, nextAnswers);

      /* A non-answer does not advance the flow (PM 2026-12-07). The
         question is asked again HERE, on the screen it was typed on,
         with what she wrote still in the box to edit. Nothing is
         stored: sanitizeExtracted already pins no field on this
         verdict, and the raw text is dropped too rather than landing
         on her profile. The person is never trapped here (PM rule
         2026-12-09 removed the Skip button, so Back, Save and finish
         later, and Next on an empty optional box are the ways on). */
      /* THE OFFICE OR COLLEGE IS JUDGED BY THE MAP, NEVER BY THE REVIEW
         (PM report 2026-12-10, on a complete Kohima address being told
         "That didn't answer the question yet"): "This is a complete VALID
         address. The message should not be prompted. Only when company
         name and address are incorrect i.e cannot be found on map using
         backed search, as the user to provide nearest landmark or pin
         code."

         The review has never seen Kohima and cannot tell a real address
         there from a vague one, so its verdict is not asked for on this
         question. A definite "not on the map" is the only thing that
         sends the person back, and the ask is then for the one thing that
         would actually locate it. A lookup that fails is Ally's problem,
         not theirs, and never holds them up. */
      if (q.key === "anchor_address") {
        const found = await fetch("/api/address/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: stored, city: nextAnswers.city ?? "" }),
        })
          .then((res) => (res.ok ? res.json() : { ok: true }))
          .then((d: { ok?: boolean }) => d.ok !== false)
          .catch(() => true);
        if (!found && !heldOnce[q.key]) {
          setHeldOnce((h) => ({ ...h, [q.key]: true }));
          holdBack("Ally couldn't find that on the map.",
            "Add the nearest landmark or the pin code, and Ally will try again.");
          return;
        }
      } else if (!picks && (r.verdict === "vague" || r.verdict === "silent") && !heldOnce[q.key]) {
        setHeldOnce((h) => ({ ...h, [q.key]: true }));
        setRetry(
          r.followUp?.prompt
            ?? "That didn't quite answer the question - could you say a bit more?",
        );
        return;
      }

      /* And when the review wrote ONE follow-up question about the gap it
         saw, it is asked before the flow moves on. Next with the box
         empty moves on without saving (the old Skip, gone with the
         button itself, PM rule 2026-12-09), and the follow-up is only
         ever written by the review - no deterministic stand-in (PM
         rule 2026-12-04). */
      if (!picks && r.followUp) {
        const fu: FollowUp = r.followUp;
        setAnswers(nextAnswers);
        setSkipped(nextSkipped);
        setDraft("");
        setMulti([]);
        /* The areas they typed belong to the question being left. */
        setOwnAreas([]);
        setCustom("");
        setDetail("");
        setFollowReply("");
        setFollowUp({ key: q.key, fu });
        return;
      }
    }

    setAnswers(nextAnswers);
    setSkipped(nextSkipped);
    setDraft("");
    setMulti([]);
    /* The areas they typed belong to the question being left. */
    setOwnAreas([]);
    setCustom("");
    setDetail("");
    setSideDraft("");
    setCityState("");

    advance(nextAnswers, nextSkipped, q.key, carryMustAsk(pinned, q.key));
  }

  /* The must-ask list after one screen: whatever the review has just
     pinned, plus anything still owed from before, minus the question the
     person has this moment answered. Stored for the next screen and
     returned for the advance in this tick. */
  function carryMustAsk(pinned: string[], answeredKey: string): string[] {
    const next = [...new Set([...mustAsk, ...pinned])].filter((k) => k !== answeredKey);
    setMustAsk(next);
    return next;
  }

  /* Move to the next applicable question, or to the review when the flow
     is done. Recomputed against the NEW answers: answering question 3 can
     remove several later questions, so the old list is the wrong thing to
     count. */
  function advance(
    nextAnswers: Answers,
    nextSkipped: Record<string, boolean>,
    fromKey: string,
    /** Mandatory keys the review answered and the person has not yet
        seen. Passed in rather than read from state, for the same reason
        the skips are: a setMustAsk in this tick has not landed yet. */
    nextMustAsk: string[] = mustAsk,
  ) {
    /* Same two rules as the rendered flow - the branch rules AND the
       skips - so "next question" always means the next question the
       person will actually see. The skips are PASSED IN, not read from
       state: a setSkipped in the same tick has not landed yet, and a
       just-named skip that does not steer the flow is how a question
       got asked right after the notice said it wouldn't be. */
    const nextApplicable = flow(nextAnswers, nextSkipped);
    const answered = (x: Question) =>
      nextAnswers[x.key] !== undefined || nextSkipped[x.key];
    /* ANSWERED, AND THE PERSON KNOWS IT. A mandatory question the review
       filled is answered but not settled: it is still put to them, with
       what the review read already selected. */
    const settled = (x: Question) => answered(x) && !nextMustAsk.includes(x.key);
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
    if (nextApplicable.every(settled)) { toReview(); return; }

    const here = nextApplicable.findIndex((x) => x.key === fromKey);

    /* fromKey can be GONE from the flow - the AI review skipped it, or
       answering it paired another question away. The old code then fell
       back to `index`, a position in the PREVIOUS array that now points
       at a different question entirely. Falling forward to the first
       thing still unanswered is the honest move: it can never land on a
       question the person already did, and it can never wrap. */
    let next = here === -1 ? nextApplicable.findIndex((x) => !settled(x)) : here + 1;
    /* AN ANSWER ALREADY GIVEN IS NOT A QUESTION.
       PM 2026-12-14, three reports of one shape: "User had specified
       that she moved because her boyfriend found a job. That user input
       MUST BE SAVED. And this question should not be prompted UNLESS
       USER GAVE UNCLEAR ANSWER BEFORE"; and "USER HAD MENTIONED SHE IS
       MOVING WITH HER BOYFRIEND AND DOG. THUS, THIS SCREEN MUST NOT
       HAVE BEEN SHOWN TO USER."

       Walking to here + 1 showed the next question whatever was in it,
       so a question the review had already filled from Tell Me About
       Yourself was asked again anyway. Skipping it depended entirely on
       the model ALSO naming it in skip_questions - and a stored answer
       is a fact, not something to be inferred a second time.

       THE FIVE LIST QUESTIONS ARE THE EXCEPTION, and deliberately: a
       list answer is rarely finished, so those screens come back with
       what was said already highlighted, for the person to add to (PM
       rule 2026-12-04, "it can happen that the user likes biryani
       also, and chicken also"). */
    const listQuestion = (x: Question) => LIST_QUESTIONS.includes(x.key);
    while (
      next >= 0 && next < nextApplicable.length
      && settled(nextApplicable[next]!) && !listQuestion(nextApplicable[next]!)
    ) next += 1;
    if (next >= nextApplicable.length) {
      /* Off the end with something still unanswered behind - a question
         the person reached by going Back. Return to it rather than to
         the review, which would drop it. */
      next = nextApplicable.findIndex((x) => !settled(x));
    }
    if (next < 0) { toReview(); return; }
    goTo(next);
  }

/* Saving the follow-up: the reply is appended to the answer it
    deep-dives (so the profile stays the person's own words), read by the
    same AI review (never a deterministic read - PM rule 2026-12-04:
    "NO DETERMINISTIC RULES SHOULD BE FLLOWED IN ANALYSING CUSTOMER
    INPUT"), and the flow continues. When the review cannot answer, the
    reply is still stored as written; nothing else is pinned. Skipping
    goes straight on: a gap costs one optional field, never a wall. */
  async function saveFollowUp(reply: string | null) {
    let pinned: string[] = [];
    const entry = followUp!;
    setRetry(null); setRetryTitle(null); setRetryTone("warn");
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
            ?? "That didn't quite answer it - could you give it another go?",
        );
        return;
      }
      if (r.distress) setDistress(true);
      pinned = pinnedMandatory(r.extracted, nextAnswers);
      Object.assign(nextAnswers, r.extracted);
      applySkips(r.skip, nextSkipped, nextAnswers);
      setAnswers(nextAnswers);
    }
    setFollowUp(null);
    setFollowReply("");
    advance(nextAnswers, nextSkipped, entry.key, carryMustAsk(pinned, entry.key));
  }

  function goBack() {
    guidedRun.current += 1;
    setRetry(null); setRetryTitle(null); setRetryTone("warn");
    setDraft("");
    setMulti([]);
    /* The areas they typed belong to the question being left. */
    setOwnAreas([]);
    setCustom("");
    setDetail("");
    setSideDraft("");
    setCityState("");
    setDistress(false);
    setFollowUp(null);
    setFollowReply("");
    /* PM 2026-12-24: Back lands on the just-previous SHOWN question (the
       history top), not on index-1 arithmetic - which could skip over a
       question the flow had stepped around. Forward entries stay on the
       stack, so Next from here returns to exactly where Back was pressed. */
    if (pos > 0) {
      setPos(pos - 1);
      setI(hist[pos - 1]);
    } else {
      setI(Math.max(0, index - 1));
    }
  }

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 18 }}>
          <div className="row">
            <Logo width={60} />
            {/* "Save and finish later" removed (PM 2026-12-13). It led to
                /home, which a person who has not finished onboarding has
                no business seeing half-built - and it read as an escape
                from questions the flow then asked again anyway. */}
          </div>

          <div>
            <div className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
            <p className="label" style={{ marginTop: 8 }}>
              {guided && starters.length > 0
                ? `${GROUP_LABEL[q.group]} · sentence ${Math.min(revealed, starters.length)} of ${starters.length}`
                : `${GROUP_LABEL[q.group]} · question ${index + 1} of ${applicable.length}`}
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
                you&apos;re ready to carry on - nothing is being timed.
              </span>
            </div>
          )}

          {/* PM 2026-12-24: the "Ally noted..." notice that appeared on one
              screen only is REMOVED - it read as inconsistent; the pinned
              fields are stored silently and show on the review screen
              anyway. */}

          {/* PM 2026-12-09, verbatim: "Remove this CTA that I have
              attached from all the screens. Only in Tell Me About
              Yourself, we will have the mic option. And when the user
              speaks in mic, his text will be converted to speech and
              populated in the Tell Me About Yourself text box, just the
              way the user has spoken. Only after the user stops speaking
              and when he presses the Next button, AI will analyze the
              data that user has shared and then show the profile screen
              with the data or information about the user in natural
              language. And the profile section will also comprise of
              summary. The user can review and then say it is okay, and
              then the data gets saved in the profile."

              The "Prefer to talk? Talk it through with Ally" CTA and
              the conversational voice round it opened are gone from the
              UI; the VoiceRound component and the /api/onboarding/voice
              backend stay in the codebase untouched, the same way the
              STT backend stayed when the per-question mic went. The mic
              now lives ONLY on the Tell Me About Yourself question
              (about_you), as dictation into the answer box. The
              analysis the PM describes is the flow that was already
              Next: Finish runs the answers to /onboarding/review, where
              /api/summarize writes the profile in natural language and
              the summary, the person edits and says it looks right, and
              only then /api/onboarding/complete saves it. */}

          {followUp !== null ? (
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
              {/* PM rule 2026-12-09, verbatim: "subtext is not clearly
                  visible. make it visible" (screenshot: the follow-up
                  question Got shopping malls. What else do you usually
                  do on weekends? with its gray help line barely
                  readable). Every help line under a question on the
                  onboarding cards is subtext, so every one of them is
                  now clearly visible: 14px, half-bold, in the darker
                  --ink-soft ink instead of the faint --ink-muted gray. */}
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, fontWeight: 500, color: "var(--ink-soft)", textAlign: "justify", fontFamily: "var(--font-body)" }}>
                {followUp.fu.help}
              </p>
              {retry && (
                <div className={`notice notice-${retryTone}`} role="alert">
                  <strong>{retryTitle ?? "That didn't answer the question yet."}</strong>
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
              {/* PM rule 2026-12-09, verbatim: "SKIP button MUST NEVER BE
                  SHOWN FOR ANY QUESTION." This card is a question too
                  (the review's follow-up), so it has ONE button: Next.
                  A person who does not want to answer simply presses
                  Next with the box empty, which saves nothing and moves
                  the flow on - the skip behaviour saveFollowUp(null)
                  always had, reached the same way every other empty
                  answer is left behind. The button below used to be a
                  pair, Skip and Next; the Skip half is gone. */}
              <div className="row" style={{ marginTop: 4, gap: 8 }}>
              <button
                type="button"
                className="btn"
                style={{ flex: 1 }}
                onClick={() => saveFollowUp(followReply.trim() || null)}
              >
                {/* PM 2026-12-07: "All onboarding screens must have
                    consistent button --> Next." */}
                Next
              </button>
            </div>
            <span style={{ fontSize: 13, color: "var(--ink-soft)" }}>
              Optional: answer in your own words, or press Next to move on.
            </span>
            </div>
          ) : (
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14, padding: 20 }}>
            <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
              <h1 className="h1" style={{ fontSize: 22 }}>{prompt}</h1>
              {/* PM 2026-12-24: every question shown is mandatory (the gate
                  is canContinue alone), so the Mandatory pill shows on
                  every question, not only the catalogue-flagged ones. */}
              <span className="pill pill-accent">Mandatory</span>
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
                  <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, fontWeight: 500, color: "var(--ink-soft)", textAlign: "justify", fontFamily: "var(--font-body)" }}>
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
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, fontWeight: 500, color: "var(--ink-soft)" }}>
                From what you told Ally earlier - change it, or add more.
              </p>
            )}
            {/* PM 2026-12-25: ONE static instruction for the about_you
                round, whether the person types or speaks - no variant
                after "Speak instead" anymore. */}
            {(() => {
              const help = q.help;
              /* PM 2026-12-25: the help line uses the app-wide family
                 (Tinos via --font-body), is JUSTIFIED, and spans the full
                 width of the card - the same width as the "Tell me about
                 yourself" textbox container below it. */
              return help && (
              q.privateNote ? (
                <span
                  className="pill pill-neutral"
                  style={{ fontSize: 12, padding: "8px 12px", lineHeight: 1.45, whiteSpace: "pre-line", display: "block", textAlign: "justify", fontFamily: "var(--font-body)" }}
                >
                  {help}
                </span>
              ) : (
                <p style={{
                  margin: 0, fontSize: 14, lineHeight: 1.5, fontWeight: 500,
                  color: "var(--ink-soft)", whiteSpace: "pre-line",
                  fontFamily: "var(--font-body)", textAlign: "justify", width: "100%",
                }}
                   aria-live="polite">{help}</p>
              )
            );
            })()}

            {/* ---- the control for this question type ---- */}

            {(q.type === "text" || q.type === "money") && (
              /* PM 2026-12-14: "WHEN USER ENTERS VALUE, THE RUPEE SYMBOL
                 MUST NOT DISAPPEAR." It was the PLACEHOLDER, so the first
                 keystroke replaced it and the box read "999" with no clue
                 what the number was in. A currency is a property of the
                 FIELD, not a hint that stands in until something is
                 typed, so it sits beside the number and stays. */
              <span style={{ position: "relative", display: "block" }}>
                {q.type === "money" && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: "absolute", left: 12, top: "50%",
                      transform: "translateY(-50%)", pointerEvents: "none",
                      color: "var(--ink-soft)", fontSize: 15,
                    }}
                  >
                    ₹
                  </span>
                )}
                <input
                  className="input"
                  inputMode={q.type === "money" ? "numeric" : "text"}
                  value={current}
                  onChange={(e) => {
                    /* PM 2026-12-14: "ONLY DIGITS MUST BE ALLOWED. NO
                       ALBPHABET AND NO SPECIAL CHARACTER SHOULD BE
                       ALLOWED WHEN USER IS TYPING." The box took
                       anything and told them off afterwards -
                       "8880mmmmmmmmmmmm777@$$$" sat there under a
                       warning. A rule that can only be broken and then
                       reported is worse than one that cannot be broken:
                       the letters never land. */
                    const v = e.target.value;
                    setDraft(q.type === "money" ? v.replace(/[^0-9]/g, "") : v);
                  }}
                  aria-label={q.type === "money" ? `${prompt} - in rupees` : prompt}
                  style={q.type === "money" ? { paddingLeft: 26 } : undefined}
                />
              </span>
            )}

            {/* A Profile field such as native place: two dropdowns, not a
                text box - the state first, then the cities of that state.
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
                  aria-label={`${prompt} - state or union territory`}
                >
                  {/* PM 2026-12-14: "the dropdown must indicate state and
                      uniion terrority just the way it displayed in the
                      dropdown in settle-in screen". Grouped exactly as
                      that control is - Chandigarh was being offered as a
                      state here, the same defect fixed there. */}
                  <option value="">Select your state or union territory</option>
                  <optgroup label="States">
                    {MOVE_FROM_STATES_ONLY.map((st) => <option key={st} value={st}>{st}</option>)}
                  </optgroup>
                  <optgroup label="Union territories">
                    {MOVE_FROM_UNION_TERRITORIES.map((st) => <option key={st} value={st}>{st}</option>)}
                  </optgroup>
                </select>
                {/* PM 2026-12-14: "SHOW CITY DROPDOWN ONLY AFTER STATE OR
                    UT IS SELECTED". It rendered from the start, disabled
                    and empty - a dead control the eye reads as broken
                    before it reads it as "not yet". The settle-in screen
                    already withheld its city field until a state was
                    picked; this one matches it, and the line below still
                    says what to do first. */}
                {placeStateOf(current) && (
                  <select
                    className="input"
                    value={placeCityOf(current) || ""}
                    onChange={(e) => setDraft(e.target.value ? `${e.target.value}, ${placeStateOf(current) ?? ""}` : (placeStateOf(current) ?? ""))}
                    aria-label={`${prompt} - city`}
                  >
                    <option value="">Select a city in {placeStateOf(current)}</option>
                    {/* PM 2026-12-24: the settle-in city is NOT offered as a
                        move-from city - a user can't move from Lucknow to
                        settle in Lucknow. Excluded by city name whenever the
                        destination is known. */}
                    {citiesInState(placeStateOf(current)!)
                      .filter((c) => !(q.key === "moved_from" && answers.city && c.toLowerCase() === cityOfPlace(answers.city).toLowerCase()))
                      .map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                  </select>
                )}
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
                  {/* PM report 2026-12-13: this said "Every city and town
                      in Manipur is listed" above a list holding one city.
                      The list is 32 for Manipur now, but the claim stays
                      retired either way: the bundled source is India's
                      LGD, which holds MUNICIPALITIES, so a census town
                      like Calangute is genuinely not in it. Saying
                      "every" was a promise Ally could not keep, and
                      honesty about a source outranks a confident
                      sentence. */}
                  {placeStateOf(current)
                    ? `Cities and towns in ${placeStateOf(current)}, A to Z.`
                    : "Select your state or union territory first, then pick your city."}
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
            {cityClash && (
              <span className="notice notice-warn" role="alert" style={{ padding: "8px 12px", fontSize: 13 }}>
                {cityClash}
              </span>
            )}

            {q.type === "time" && (
              <input
                className="input" type="time" value={current}
                onChange={(e) => setDraft(e.target.value)} aria-label={prompt}
              />
            )}

            {/* TELL ME ABOUT YOURSELF IS GUIDED, ONE STARTER AT A TIME
                (PM 2026-12-13): "we should not have those chips because
                they occupy a lot of space ... the moment user lands on
                this page, the first question should be typed in a good
                font, and the cursor should keep blinking in the next line
                for the user to either type or the user to speak ... after
                the user has stopped typing or the user has stopped
                speaking for say 3 seconds, the next question should
                appear ... the screen should kind of gently scroll up".

                The starters go INTO the box, which is what the chips did
                too - so what is stored is unchanged, a single answer in
                the person's own words with Ally's sentence openers in it.
                Nothing here reads that text or decides anything from it. */}
            {q.type === "long" && (
              <>
                <div style={{ position: "relative", width: "100%" }}>
                  {/* Backdrop that paints the starters bold behind the
                      transparent-text textarea. Same box metrics as
                      .textarea so the two layers align character for
                      character. */}
                  {guided && (
                    <div
                      ref={backdropRef}
                      aria-hidden="true"
                      style={{
                        ...GUIDED_TEXT,
                        position: "absolute", inset: 0,
                        padding: "11px 14px", border: "1px solid transparent",
                        overflow: "hidden", pointerEvents: "none",
                        color: "var(--ink)",
                      }}
                    >
                      {boldStarters(current)}
                    </div>
                  )}
                <textarea
                  ref={boxRef}
                  className="textarea"
                  style={guided
                    ? {
                        /* The backdrop paints the text; this layer keeps only
                           the caret - and the metrics that place it. */
                        ...GUIDED_TEXT,
                        minHeight: 180,
                        color: "transparent",
                        caretColor: "var(--ink)",
                        background: "transparent",
                        /* .textarea offers a drag handle, but this height is
                           JS-managed and the backdrop does not follow a drag:
                           resizing would only pull the layers apart. */
                        resize: "none",
                      }
                    : { minHeight: 96 }}
                  value={current}
                  onScroll={(e) => {
                    const bd = backdropRef.current;
                    if (bd) bd.scrollTop = e.currentTarget.scrollTop;
                  }}
                  onChange={(e) => {
                    const next = e.target.value;
                    /* PM 2026-12-17: the person's own keystroke always wins -
                       cancel any pending auto-caret from a just-finished
                       starter, so the caret advances with every character
                       they type instead of being yanked or left behind. */
                    caretToEnd.current = false;
                    /* An edit that would change one of Ally's starters is
                       refused outright (PM 2026-12-14). The animation is
                       exempt: typing.current is true only while Ally is
                       writing the next starter itself. */
                    if (guided && !typing.current && !starterKept(next)) {
                      /* The textarea is controlled, so refusing by simply
                         not calling setDraft would leave the DOM holding
                         the edit - React re-renders nothing when state
                         does not change. The node is put back by hand, and
                         so is the person: a refused edit changed nothing,
                         so their caret - and any selection they had - goes
                         back exactly where it was, clamped only if it sat
                         inside one of Ally's starters.

                         The position comes from the beforeinput snapshot,
                         which is an offset into `current`. Reading
                         el.selectionStart here would be an offset into the
                         string being discarded, off by the length of
                         whatever was just typed or deleted. */
                      const el = e.currentTarget;
                      const was = caretBefore.current
                        ?? { start: el.selectionStart, end: el.selectionEnd };
                      const backStart = clampToOwn(current, was.start);
                      const backEnd = Math.max(backStart, clampToOwn(current, was.end));
                      el.value = current;
                      el.setSelectionRange(backStart, backEnd);
                      caretBefore.current = null;
                      return;
                    }
                    caretBefore.current = null;
                    lastInputAt.current = Date.now();
                    setDraft(next);
                  }}
                  aria-label={prompt}
                  placeholder={guided ? "" : "Type your answer"}
                />
                </div>
                {/* How much is left. A guided sequence hides what a chip
                    row showed for free - how many things Ally still wants
                    - and a person cannot judge "should I keep going?"
                    without it. */}
                {/* PM 2026-12-14: "remove this because next is disabled
                    unless all questions are answered". The line invited
                    the person to "press Next whenever you're done" while
                    Next was disabled until every sentence was answered -
                    two instructions that contradicted each other. The
                    count stays, because a guided flow otherwise hides how
                    much is left; the invitation goes. */}
                {/* PM 2026-12-18: the "N of 17 answered" count is GONE from
                    above the mic - the milestone already shows the number of
                    questions answered, so this line was redundant. Only the
                    completion sentence stays. */}
                {guided && revealed >= starters.length && guidedComplete && (
                  <span className="muted" style={{ fontSize: 12 }} aria-live="polite">
                    That's everything Ally wanted to ask. Edit anything above, then press Next.
                  </span>
                )}
                {/* PM 2026-12-09, verbatim: "Only in Tell Me About
                    Yourself, we will have the mic option. And when the
                    user speaks in mic, his text will be converted to
                    speech and populated in the Tell Me About Yourself
                    text box, just the way the user has spoken." The mic
                    is back on exactly ONE question: this one. The
                    transcript lands in THIS box, the person's own
                    words, joinable with what is already typed and
                    editable before Next - it is dictation, not a
                    conversation. No other question offers it. */}
                {q.key === "about_you" && (
                  <MicButton
                    onPhaseChange={(phase) => {
                      micPhase.current = phase;
                      /* They chose to speak: the help line above the box
                         switches to the spoken loop (PM 2026-12-21). */
                      if (phase === "recording") setSpoken(true);
                      /* Tapping the mic is itself a sign of life: restart
                         the clock then, not only when the words land. */
                      lastInputAt.current = Date.now();
                    }}
                    /* PM rule 2026-12-10, verbatim: "If the user adds or
                       speaks anything new using the mic again, those texts
                       will be added below." One row per burst: a transcript
                       arrives with no punctuation to split on, so the break
                       is where the person actually stopped speaking. The
                       words themselves are never touched. */
                    onTranscript={(text) => {
                      /* Speaking is input too. Without this the idle timer
                         keeps running while they talk and the next starter
                         lands in the middle of their sentence. */
                      lastInputAt.current = Date.now();
                      setDraft((d) => (d.trim() ? `${d.trim()}\n${text}` : text));
                    }}
                  />
                )}
                {draft !== "" && (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Check this reads right before you continue. You can edit it.
                  </span>
                )}
              </>
            )}

            {/* A state → city cascade: the state first, then only that
                state's cities - never a flat list that cannot scale
                (PM request 2026-12-03). */}
            {q.type === "state-city" && (
              <StateCityPicker
                value={current}
                /* THE STATE IS STORED WITH THE CITY (PM 2026-12-21). A
                   name alone is not a city - there is a Basar in
                   Arunachal Pradesh and a Basar in Telangana - and the
                   person has just told Ally which one by picking the
                   state above it. Dropping that answer sent somebody in
                   Telangana a thousand kilometres north, and their own
                   landmark could not be placed on the map. */
                onValue={(c) => { setDraft(c); if (cityState) setAnswers((a) => ({ ...a, city_state: cityState })); }}
                state={cityState}
                onState={(st) => { setCityState(st); if (st) setAnswers((a) => ({ ...a, city_state: st })); }}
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
                another off - a person is more than one label. */}
            {/* PM rule 2026-12-09, verbatim: "WHAT AREAS ARE YOU PLANNING
                TO SAY AT SHOULD BE A MULTISELECT OPTION ALLOWING USER TO
                SELECT MAX 5 AREAS". The home-area question is a
                MULTIselect of the city's areas now - the single-answer
                dropdown of 2026-12-04 ("This question must allow user to
                select area within the city selected in the previous
                question. Show list of areas in a dropdown for user to
                select.") is superseded in its single-pick half only: the
                list is still the runtime areas of answers.city, never
                chips, and "Not sure yet" is still a real answer. The
                pick is capped at five areas; a sixth is left unpicked
                with a line saying so, never a silent refusal. While
                the list loads the control is a named disabled state;
                when it fails or comes back empty, the typed box is the
                fallback so a person can still name their area. */}
            {q.key === "home_area" && (
              <div style={{ display: "grid", gap: 8 }}>
                {/* The multiselect itself (PM rule 2026-12-09): a
                    listbox of the city's areas, five picks at most.
                    `value` holds every picked area, so the control
                    shows exactly what the answer holds - and a typed
                    area from the error path is one of the options, so
                    it is reachable and visible, the fix of 2026-12-08
                    carried forward. */}
                <select
                  className="input"
                  multiple
                  value={multiNow.filter(Boolean)}
                  disabled={runtimeAreas === null}
                  onChange={(e) => {
                    const picked = Array.from(e.target.selectedOptions).map((o) => o.value);
                    /* PM rule 2026-12-09: MAX 5 AREAS. "Not sure yet"
                       is the whole answer or nothing - it never rides
                       alongside a real area. */
                    let next = picked.filter(Boolean);
                    if (next.includes("Not sure yet")) {
                      const reals = next.filter((v) => v !== "Not sure yet");
                      next = reals.length > 0 ? reals : ["Not sure yet"];
                    }
                    if (next.length > 5) {
                      next = next.slice(0, 5);
                      setAreaCapNotice("You can pick up to 5 areas - the rest were left unpicked.");
                    } else {
                      setAreaCapNotice(null);
                    }
                    setMulti(next);
                    setDraft(" ");
                  }}
                  aria-label={`Select up to 5 areas in ${answers.city ?? "your city"}`}
                  style={{ minHeight: 132 }}
                >
                  {runtimeAreas === null && (
                    <option disabled value="">Loading {answers.city}'s areas…</option>
                  )}
                  {/* LOADED, and genuinely empty - a small city whose areas
                      no source could give us yet (PM report 2026-12-14:
                      Amini). An empty box with no explanation reads as a
                      broken control; this says what happened, and the
                      type-your-own box below is still the way through. */}
                  {runtimeAreas !== null && runtimeAreas.length === 0 && (
                    <option disabled value="">
                      No areas found for {answers.city ?? "this city"} yet
                    </option>
                  )}
                  {/* PM 2026-12-14: "Keep not decided yet as the 1st value
                      in the multiselect dropdown to be shown to the user."
                      It sat last, under every area in the city, so on a
                      long list it was below the fold - the one answer a
                      person who does not know yet is looking for was the
                      one they had to scroll to find. */}
                  <option value="Not sure yet">Not sure yet</option>
                  {(runtimeAreas ?? []).map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                  {/* PM 2026-12-08: "When user tries to add 'Kalyanpur' and
                      press ADD, the entered Kalyanpur value vanishes from
                      UI and doesnt get stored or displayed."

                      It WAS stored - addCustom put it in the multi state -
                      but the control had no option for it, so the browser
                      had nothing to show. The typed area is an option now,
                      exactly as the chip branch already does for its own
                      custom values. */}
                  {/* From ownAreas, not from the selection: deselecting
                      an area must not delete it from the list (PM
                      2026-12-14, bug 1). multiNow is folded in so an
                      area stored on a previous visit still shows. */}
                  {[...new Set([...ownAreas, ...multiNow])]
                    .filter((v) => v && v !== "Not sure yet" && !(runtimeAreas ?? []).includes(v))
                    .map((v) => (
                      <option key={v} value={v}>{v} - your own</option>
                    ))}
                </select>
                <span className="muted" style={{ fontSize: 12 }}>
                  {runtimeAreas === null
                    ? `Loading ${answers.city}'s areas…`
                    : `Pick up to 5 areas - ${multiNow.filter((v) => v !== "Not sure yet").length} picked.`}
                </span>
                {areaCapNotice && (
                  <span className="muted" style={{ fontSize: 12 }}>{areaCapNotice}</span>
                )}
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
                    languages), the person's own words go beside the chips -
                    typed in, added to the same selection, kept verbatim. */}
                {/* OTHER IS A CHIP, like every other option.
                    PM 2026-12-21: "Remove text box and add button.
                    Instead give option to the user to select 'Other'
                    chip and when the user enters value in it and saves,
                    system runs validation in backend to check whether
                    this is a valid request or not and whether Ally can
                    accommodate the request or not."

                    The box used to stand open under the chips, which
                    invited an answer before the person had read the
                    options - the live profile that prompted this had
                    "Help me get a job" and "help me sing a song" typed
                    into it, neither of which Ally does. Behind a chip it
                    is one of the choices, opened by somebody who looked
                    and found none that fit. The validation is unchanged
                    and runs on SAVE: rules.vetAddition in the browser and
                    again server-side, then POST /api/vet for the
                    judgement a word list cannot make. */}
                {q.allowCustom && (
                  <button
                    type="button"
                    className={otherOpen ? "chip chip-on" : "chip"}
                    aria-expanded={otherOpen}
                    onClick={() => {
                      setOtherOpen((v) => !v);
                      setAddRefusal(null);
                    }}
                  >
                    Other
                  </button>
                )}
                {q.allowCustom && otherOpen && (
                  <div style={{ display: "flex", gap: 8, width: "100%", marginTop: 4 }}>
                    <input
                      className="input"
                      placeholder="Tell Ally in your own words…"
                      autoFocus
                      value={custom}
                      onChange={(e) => { setCustom(e.target.value); setAddRefusal(null); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCustom();
                        }
                      }}
                      aria-label="Tell Ally in your own words, if none of the options fit"
                    />
                    <button type="button" className="btn2" onClick={addCustom} disabled={adding}>
                      {adding ? "Checking…" : "Save"}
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

            {/* The whole-interview voice CTA ("Prefer to talk? Talk it
                through with Ally") is removed by the PM 2026-12-09
                instruction quoted at the top of this component's render:
                the mic is a dictation aid on Tell Me About Yourself
                only, and there is no conversational voice round. */}

            {thinking && (
              <span className="muted" style={{ fontSize: 13 }} role="status">
                Ally is reading your answer…
              </span>
            )}

            {/* A non-answer holds this screen (PM 2026-12-07). Skip and
                Back stay live: this stops nonsense being stored, it does
                not trap the person. */}
            {retry && (
              <div className={`notice notice-${retryTone}`} role="alert">
                <strong>{retryTitle ?? "That didn't answer the question yet."}</strong>
                <span style={{ display: "block", marginTop: 4 }}>{retry}</span>
              </div>
            )}

            <div className="row" style={{ marginTop: 4, gap: 8 }}>
              {/* PM 2026-12-24: the Back BUTTON is removed from the UI. The
                  navigation history underneath (hist/pos/goTo/goBack) is
                  untouched - it still drives resume-after-login and any
                  internal call - but no screen offers a button called Back. */}
              {/* PM rule 2026-12-09, verbatim: "SKIP button MUST NEVER BE
                  SHOWN FOR ANY QUESTION." There is no Skip on this row.
                  The skip machinery underneath is untouched - commit(null)
                  still holds a non-answer and the AI review still removes
                  questions it says were already answered (both silently,
                  PM rules 2026-12-03 and 2026-12-04) - but no screen
                  offers a button called Skip any more, mandatory or not.
                  The old comment here ("A mandatory question has no
                  Skip. Everything else does.") described the pair this
                  rule retires. */}
              <button
                type="button"
                className="btn"
                style={{ flex: 1 }}
                disabled={!canContinue || thinking}
                onClick={() => {
                  /* PM 2026-12-24: Next after a Back returns to the question
                     the person came from (the forward entry on the history
                     stack) - no re-commit needed, it was already answered. */
                  if (pos < hist.length - 1) {
                    setPos(pos + 1);
                    setI(hist[pos + 1]);
                    return;
                  }
                  commit(current.trim());
                }}
              >
                {isLast ? "Finish" : "Next"}
              </button>
            </div>

            <span className="muted" style={{ fontSize: 12 }}>
              Mandatory: every question on this journey is one Ally can&apos;t be useful without.
            </span>
          </div>
          )}

          {/* PM 2026-12-24: the helper footnote reads in the heading face,
              non-bold, at the same 12px muted gray as before. */}
          <p className="muted" style={{ fontFamily: "var(--font-head)", fontWeight: 400, fontSize: 12, margin: 0 }}>
            {/* PM 2026-12-24: the count was hardcoded ("Six") and drifted
                from the real flow as questions were added. It is now the
                number of mandatory questions in THIS person's flow. */}
            Ally asks up front because more answers mean better suggestions. All {applicable.length} questions
            are mandatory, and you can change any answer later in How Ally sees you.
          </p>
        </div>
      </main>
    </div>
  );
}
