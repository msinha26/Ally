"use client";

/* Where Ally is curating for (items 5, 37, 45).

   Three controls, ONE row: the area select, the nearest landmark and
   "Where I am now" answer one question - where - so they sit together and
   wrap rather than stack:

     1. the area           a select
     2. nearest landmark   typed, to say which part of the area is meant
     3. where I am now      resolves a position to a neighbourhood

   The landmark has NO submit button: it saves on Enter or on leaving the
   field, because a button that says "Add" for a label nobody needs to
   confirm is one more thing to read, not one more thing to do.

   The landmark is a LABEL. Ally has no coordinate for free text, so it never
   moves a stated distance: distances stay measured from the area's centroid,
   which is a figure Ally can source (PRD 8.1). */

import { useEffect, useRef, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import {
  setSearchAreaAction, setSearchAreaFromPositionAction, setSearchLandmarkAction,
} from "@/lib/actions";

/** Rendered INSIDE the area form. `useFormStatus` is pending for the WHOLE
 *  server round-trip of the form's action - the submit, the revalidation and
 *  the re-render - so this overlay is visible from the instant of the tap
 *  until the new curation lands (PM report 2026-12-15/16: the ~30 s fetch
 *  said nothing, and the person could not tell Ally was working).
 *
 *  PM 2026-12-16: NOT next to the dropdown - an inline sentence there shifts
 *  the row's layout. Instead the screen blurs behind a centered card with
 *  blinking dots (globals.css: .working-overlay / .working-dots), so the
 *  wait reads as progress without moving anything. pointer-events: none,
 *  so the controls underneath stay usable while the fetch runs. */
function FetchingNote({
  areas, chosen, label, neutral = false,
}: {
  areas: Array<{ id: string; name: string }>;
  chosen: string;
  /** PM 2026-12-27: the {area name} in the subline is the area CURATION IS
     BEING FETCHED FOR - the resolved search area (a landmark like "MG Road"
     resolves to its containing area, e.g. "Anand Vihar"), never the raw
     landmark text. Defaults to the dropdown's pick. */
  label?: string;
  /** PM 2026-12-27: set by the LANDMARK form. While a landmark submit is
     pending, the area it will resolve to is only known server-side, so the
     card must NOT name the PREVIOUS area (that is how "test" showed
     "Abupur"). Neutral shows no area name at all. */
  neutral?: boolean;
}) {
  const { pending } = useFormStatus();
  if (!pending) return null;
  const name = neutral ? null : (label ?? areas.find((a) => a.id === chosen)?.name ?? "this area");
  return (
    <span className="working-overlay" role="status" aria-live="polite">
      <span className="working-card">
        {/* PM 2026-12-27, proposal B: the area wait uses the SAME loading
            pattern as the full-screen loaders - the animated "ally" wordmark
            (bouncing "ll" bars, .ally-loader-logo at 36px) + "Just a moment"
            + the area subline. The full-screen loaders are unchanged. */}
        <span className="ally-loader-logo ally-loader-logo-sm" role="img" aria-label="Ally">
          <span aria-hidden="true">a</span>
          <span className="ally-loader-bar" style={{ height: 28, background: "#e8557f" }} />
          <span
            className="ally-loader-bar ally-loader-bar-2"
            style={{ height: 24, background: "#e59a00" }}
          />
          <span aria-hidden="true">y</span>
        </span>
        <strong className="ally-loader-h">Just a moment</strong>
        <span className="ally-loader-p">
          {name ? <>Preparing a recommendation for {name} …</> : <>Preparing a recommendation …</>}
        </span>
      </span>
    </span>
  );
}

/* Sequence token of the LAST "where" gesture, sent with every action so the
   server can ignore a stale one (a slow geolocation resolving after a
   dropdown pick must not reset the dropdown - PM 2026-12-16, Nuna).
   MODULE-LEVEL and wall-clock based: a component-scoped counter reset on
   remount (or a full page reload) would send seq=1 again while the server's
   searchSeq is higher, and the fresh pick would be wrongly ignored. */
let lastSeq = 0;
function nextSeq(): number {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  return lastSeq;
}

/* The last area picked FROM THIS DROPDOWN, kept in sessionStorage so a
   remount or full reload cannot blank the control (PM 2026-12-16: "the value
   was not set in the dropdown" after the curation loaded). Restored only when
   the server sends no current area; a landmark or a shared position clears
   it, so those still reset the dropdown (12-14 rule). */
const PICK_KEY = "ally:area-pick";
function storedPick(): { id: string; name: string } | null {
  try {
    const raw = sessionStorage.getItem(PICK_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { id?: unknown; name?: unknown };
    return typeof p.id === "string" && p.id ? { id: p.id, name: typeof p.name === "string" ? p.name : p.id } : null;
  } catch { return null; }
}
function rememberPick(id: string, name: string): void {
  try { sessionStorage.setItem(PICK_KEY, JSON.stringify({ id, name })); } catch { /* private mode */ }
}
function forgetPick(): void {
  try { sessionStorage.removeItem(PICK_KEY); } catch { /* private mode */ }
}

export function AreaSelect({
  areas, current, landmark, landmarkPlaced = true, cityName,
  /** The area curation is currently fetched for (the resolved search area -
      after a landmark, the area the landmark landed in). Used as the
      {area name} in the loading card. */
  curationAreaName = "",
}: {
  areas: Array<{ id: string; name: string }>;
  current: string;
  landmark: string | null;
  /** Whether that landmark could be placed on the map. A landmark Ally
   *  cannot place curates nothing, and the screen has to say which of
   *  the two happened - "nothing nearby fits" and "we could not find
   *  that place" are different answers (PM 2026-12-14). */
  landmarkPlaced?: boolean;
  curationAreaName?: string;
  /** The active city, so an empty area list can be named, not hidden. */
  cityName?: string;
}) {
  const areaFormRef = useRef<HTMLFormElement>(null);
  const landmarkRef = useRef<HTMLInputElement>(null);
  const seqInputRef = useRef<HTMLInputElement>(null);
  const landmarkSeqRef = useRef<HTMLInputElement>(null);
  /* Set when the area dropdown is used: the landmark box's blur fires as
     focus moves to the dropdown, and that stale submit can reach the
     server AFTER the area action, stealing the origin and snapping the
     dropdown back to "Choose an area" (PM report 2026-12-16). */
  const suppressLandmarkBlur = useRef(false);
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  /* CONTROLLED, not uncontrolled.
     `defaultValue` applies only when the node first mounts, so after the
     server action re-rendered the page React kept the old DOM and the select
     snapped back to whatever it was showing before. Holding the value in
     state means the person's choice stays on screen the instant they make
     it, and `useEffect` re-syncs if the server comes back with something
     different. */
  const [chosen, setChosen] = useState(() => {
    if (current) return current;
    /* Server has no area (fresh load / lost state): fall back to the last
       pick made from this dropdown in this browser session. */
    return storedPick()?.id ?? "";
  });
  /* The picked area's NAME, kept locally: the option list is fetched live
     and a re-render can land on a list that does not contain the picked id,
     and a <select> whose value matches no option displays the FIRST one -
     i.e. "Choose an area". The fallback option below renders the pick
     itself, so the control can always show what the person chose. */
  const [chosenName, setChosenName] = useState(() => {
    const hit = areas.find((a) => a.id === current)?.name;
    if (hit) return hit;
    const saved = storedPick();
    return saved && saved.id === (current || saved.id) ? saved.name : "";
  });
  /* PM report 2026-12-15: after the curation for a picked area came back,
     the dropdown snapped back to "Choose an area". The server value is
     authoritative for landmark/position (those flows clear the local pick
     themselves, below), but an EMPTY server value must never blank a pick
     the person just made in this control - a slow re-render that lands on
     "" (an area list momentarily empty, say) is not the person un-picking. */
  useEffect(() => {
    setChosen((prev) => {
      if (current !== "") return current;
      if (prev !== "") return prev;
      /* FIX (PM: "Devi nagar was selected from the dropdown yet not
         retained"): a dropdown pick is the last action, so it must survive
         any re-render that lands on an empty server value - restore it from
         the sessionStorage pick. */
      return storedPick()?.id ?? "";
    });
  }, [current]);
  /* NOTE: the guard above is kept for a remount where `current` is "" while
     a pick is visible; with the seq guard on the server a stale action can
     no longer produce that state from a dropdown pick. */
  useEffect(() => {
    const hit = areas.find((a) => a.id === current)?.name;
    if (hit) { setChosenName(hit); return; }
    /* Same retention rule for the label: a stored dropdown pick keeps its
       name even when the live area list does not contain its id. */
    const saved = storedPick();
    if (current === "" && saved) setChosenName(saved.name);
  }, [current, areas]);

  function useMyLocation() {
    setProblem(null);
    /* PM 2026-12-14: "If user selects current location ... the landmark
       value entered must be removed from the textbox." Cleared here as
       well as on the server, so the box empties the moment the person
       asks rather than after the round trip.

       PM 2026-12-20: and PUT BACK if the gesture does not happen. The box
       was emptied before the browser had been asked, so a denied
       permission or a timeout left the person looking at a blank landmark
       while curation still ran on the landmark they had typed - the screen
       and the server disagreeing about where they are. Note that
       setChosen("")/forgetPick() were always inside the success callback;
       only this one reset fired too early. */
    const previousLandmark = landmarkRef.current?.value ?? "";
    const restoreLandmark = () => {
      if (landmarkRef.current) landmarkRef.current.value = previousLandmark;
    };
    if (landmarkRef.current) landmarkRef.current.value = "";
    if (!("geolocation" in navigator)) {
      restoreLandmark();
      setProblem("This browser can't share a location.");
      return;
    }
    /* The seq is stamped at the CLICK, not when the position arrives: a
       slow geolocation resolving after a dropdown pick would otherwise
       carry a NEWER seq and steal the origin, snapping the dropdown back
       to "Choose an area" (PM report 2026-12-16, Peda Pulipaka). */
    const seq = nextSeq();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        /* The position becomes the origin, so the dropdown's own pick is
           cleared here (PM 2026-12-14, reaffirmed 2026-12-16): after "Where
           I am now" the dropdown shows "Choose an area". */
        setChosen("");
        forgetPick();
        startTransition(() => {
          void setSearchAreaFromPositionAction(pos.coords.latitude, pos.coords.longitude, seq);
        });
      },
      () => {
        restoreLandmark();
        setProblem("Ally couldn't get your location.");
      },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  }

  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
      {/* ---- one row: the area, the landmark, where I am now ---- */}
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <form
          ref={areaFormRef}
          action={setSearchAreaAction}
          /* Every submit stamps a fresh wall-clock seq here, so a queued
             or Enter-key submit carries a token too - without it the server
             guard sees seq undefined and always applies the action, and a
             stale submit can steal the origin after a dropdown pick
             (PM report 2026-12-16: dropdown reset to "Choose an area"
             after the curation loaded). */
          onSubmit={() => { if (seqInputRef.current) seqInputRef.current.value = String(nextSeq()); }}
          style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
        >
          <input type="hidden" name="seq" ref={seqInputRef} defaultValue="" />
          <label className="sr-only" htmlFor="search-area">Where should Ally look?</label>
          <select
            id="search-area"
            name="areaId"
            className="select"
            value={chosen}
            /* The area list is fetched live, so the <option> set can be
               replaced under a mounted select - and when it is, the browser
               drops the selection to the first option while React sees no
               value change and does not write the DOM again, which is how
               the dropdown came to show "Choose an area" after the curation
               for the picked area had loaded. An inline ref runs on every
               render, so the control re-asserts the pick each time. */
            ref={(el) => { if (el && chosen) el.value = chosen; }}
            /* A city's areas are fetched live from OpenStreetMap; when that
               fetch fails the honest answer is a named, disabled control,
               never a dropdown that opens to nothing. (PM, 2026-12-03.) */
            disabled={areas.length === 0}
            onChange={(e) => {
              /* PM report 2026-12-15: picking an area took ~30 s to come
                 back with the curation. The pick is shown instantly and the
                 FetchingNote inside this form (useFormStatus) says work is
                 being done for the whole round-trip.
                 PM report 2026-12-16: picking from the dropdown also clears
                 the landmark box and suppresses its blur-submit, so a stale
                 landmark action cannot land after this one and reset the
                 dropdown to "Choose an area".
                 PM report 2026-12-16: the pick is the LATEST gesture, so a
                 message from an earlier "Where I am now" ("couldn't get
                 your location") must not stay on screen. */
              setProblem(null);
              suppressLandmarkBlur.current = true;
              if (landmarkRef.current) landmarkRef.current.value = "";
              if (seqInputRef.current) seqInputRef.current.value = String(nextSeq());
              setChosen(e.target.value);
              const label = e.target.selectedOptions[0]?.text ?? "";
              setChosenName(label);
              if (e.target.value) rememberPick(e.target.value, label);
              else forgetPick();
              areaFormRef.current?.requestSubmit();
            }}
            style={{
              minHeight: 36, padding: "0 26px 0 10px", fontSize: 12, borderRadius: 999,
              color: "var(--accent-deep)", borderColor: "var(--border)",
              background: "var(--surface)", width: "auto",
            }}
          >
            {/* NOTHING CHOSEN YET needs an option of its own (PM report
                2026-12-13: the control showed "Abbigere" - the first
                Bengaluru area alphabetically - to someone who had never
                picked an area). A <select> whose value matches no option
                displays the FIRST one, so an empty searchAreaId read on
                screen as a real choice: Ally said "near Abbigere" while
                it had no area at all, built the curated list for nowhere,
                and showed an empty rail underneath. A placeholder makes
                the empty state say what it is, and makes the person's own
                pick visibly replace it. */}
            {/* Always present, and selectable: the person must be able to
                go BACK to nothing chosen, and after a landmark or a
                position this is what the control shows (PM 2026-12-14:
                "if user enters landmark, or tabs to ... fetch current
                location, then area selection in dropdown must default to
                'not selected'"). */}
            <option value="">Choose an area</option>
            {/* "Use my home area" is GONE. PM 2026-12-14: "remove 'use my
                home area' because we never asked home area to user
                earlier." The only area question onboarding asks is
                "What areas in {city} are you planning to stay at?" -
                areas someone is CONSIDERING, before they have found a
                place. Calling the first of those "my home area" told
                them Ally knew where they lived, which it does not. */}
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            {/* The person's own pick, rendered even when a live re-fetch
                landed on a list that does not contain its id: without this
                option a controlled select falls back to displaying the
                first one ("Choose an area") - the snap-back reported
                2026-12-15. */}
            {chosen !== "" && !areas.some((a) => a.id === chosen) && (
              <option value={chosen}>{chosenName || chosen}</option>
            )}
            {areas.length === 0 && (
              <option value="">
                {cityName ? `${cityName} areas aren't loaded yet` : "Areas aren't loaded yet"}
              </option>
            )}
          </select>
          <FetchingNote areas={areas} chosen={chosen} />
          <noscript>
            <button type="submit" className="chip" style={{ minHeight: 36, marginLeft: 6 }}>Change</button>
          </noscript>
        </form>

        <form
          action={setSearchLandmarkAction}
          /* Same as the area form: stamp the seq on EVERY submit (Enter in
             the landmark box included), never only on blur - an unstamped
             submit is always applied server-side and can steal the origin
             from a newer dropdown pick. */
          onSubmit={() => { if (landmarkSeqRef.current) landmarkSeqRef.current.value = String(nextSeq()); }}
          style={{ display: "inline-flex", alignItems: "center" }}
        >
          <input type="hidden" name="seq" ref={landmarkSeqRef} defaultValue="" />
          {/* PM 2026-12-27: the landmark form shows the SAME loading card while
              its submit refetches curation - labelled with the resolved
              curation area (curationAreaName), not the landmark text. */}
          <FetchingNote areas={areas} chosen={chosen} neutral />
          <label className="sr-only" htmlFor="search-landmark">Nearest landmark</label>
          <input
            id="search-landmark"
            name="landmark"
            ref={landmarkRef}
            className="input"
            list="landmark-options"
            key={landmark ?? ""}
            defaultValue={landmark ?? ""}
            maxLength={80}
            placeholder="Nearest landmark, optional"
            autoComplete="off"
            /* THE GUARD MUST NOT OUTLIVE THE GESTURE THAT SET IT.
               suppressLandmarkBlur is set by the dropdown's onChange and was
               cleared only by the next blur - so after picking an area, the
               person's NEXT landmark (click in, type, blur) was swallowed and
               they had to type it twice (PM 2026-12-20). Focusing this box is
               unambiguous: any blur after it is theirs. */
            onFocus={() => { suppressLandmarkBlur.current = false; }}
            /* No submit button. The label saves when the person is done with
               it: on Enter, or on moving focus elsewhere. */
            onBlur={(e) => {
              /* A blur caused by opening the area dropdown is not the
                 person finishing a landmark - never submit it (the flag is
                 set by the dropdown's onChange, 2026-12-16). */
              if (suppressLandmarkBlur.current) {
                suppressLandmarkBlur.current = false;
                return;
              }
              setProblem(null);
              if (e.target.value !== (landmark ?? "")) {
                if (landmarkSeqRef.current) landmarkSeqRef.current.value = String(nextSeq());
                if (e.target.value.trim()) forgetPick();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            /* PM 2026-12-14, reaffirmed 2026-12-16: typing a landmark makes
               the landmark the live origin, so the dropdown goes back to
               "Choose an area" straight away - the server does the same
               when the label saves. */
            onInput={() => {
              /* Typing a landmark is the LATEST gesture: it wins the origin
                 (dropdown resets, per 2026-12-14) and any message left by
                 an earlier "Where I am now" is cleared (PM 2026-12-16). */
              setProblem(null);
              if (chosen !== "") { setChosen(""); forgetPick(); }
            }}
            style={{
              minHeight: 36, width: 200, fontSize: 12, borderRadius: 999,
              padding: "0 12px", borderColor: "var(--border)",
            }}
          />
          <noscript>
            <button type="submit" className="chip" style={{ minHeight: 36, marginLeft: 6 }}>Save landmark</button>
          </noscript>
        </form>

        <button
          type="button"
          onClick={useMyLocation}
          disabled={pending}
          className="chip"
          style={{ gap: 6, minHeight: 36, fontSize: 12 }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <circle cx="12" cy="12" r="8" />
            <path d="M12 1v3M12 20v3M1 12h3M20 12h3" />
          </svg>
          {pending ? "Finding…" : "Where I am now"}
        </button>
      </span>

      {/* ---- the message line, on its own, always ---- */}
      {areas.length === 0 ? (
        <span role="status" className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          Ally couldn&apos;t load {cityName ?? "your city"}&apos;s areas just now, reload in a
          minute to try again. The nearest landmark still narrows things down.
        </span>
      ) : problem ? (
        <span role="alert" className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          {problem} Pick an area above instead.
        </span>
      ) : landmark && !landmarkPlaced ? (
        <span role="status" className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          Ally couldn&apos;t find {landmark} on the map, so there&apos;s nothing to curate
          around it yet. Pick an area above, or try a nearby landmark.
        </span>
      ) : landmark ? (
        <span className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          Near {landmark}. Distances are measured from the centre of the area.
        </span>
      ) : null}
    </span>
  );
}
