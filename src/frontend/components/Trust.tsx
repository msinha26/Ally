"use client";

/* ===========================================================================
   Trust components - docs/specs/frontend-implementation.md section 3

   These are not style helpers. Each makes a product rule impossible to break
   by making the illegal state unrepresentable:

     PickCard      cannot render without distance, reason and source
     SourcePopover is the ONLY place confidence appears
     SafetyFlag    requires its count, and absence means no flag
     PersonSheet   has no field for gender, age, phone or a coordinate
   =========================================================================== */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { feedbackAction, hidePlaceAction, likeAction } from "@/lib/actions";
import { LanternIcon } from "./Lantern";
import type { Source, SafetyFlagView } from "@/lib/types";
import { formatDistance, formatTravel, languageLine } from "@/lib/format";
import { VerifyBadge } from "./VerifyBadge";
import { ReportDialog } from "./ReportDialog";

/** An event's date, substituted in code. A fact never reaches a card through
    a writer-produced string (PRD 13.2). */
function formatEventDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "date to confirm";
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

/* ------------------------------------------------------------------ source -- */

export function SourceLink({ source }: { source: Source }) {
  const [open, setOpen] = useState(false);
  /* The popup opens ABOVE the Source link when there is room in the
     viewport and BELOW it when there is not. It used to open upward only,
     so a card near the top of the screen - the first Essentials card,
     the usual case - had the popup's top cut off by the screen edge and
     only the tail (Reason, Google rating) stayed visible, which read as
     a different, thinner popup than the one a lower card showed. One
     component serves every rail (essentials, For You, bookmarks, the
     pick page), so flipping here makes them all behave the same. */
  const [dir, setDir] = useState<"up" | "down">("up");
  /* PM 2026-12-23: the popup's max height is the REAL space on its opening
     side, not a fixed 70vh - a fixed cap could still push it past the
     viewport edge and truncate the content. Whatever fits is what shows;
     the rest scrolls inside the popup. */
  /* 2026-12-27: this used to read `window.innerHeight` as a PLAIN useState
     argument. A useState argument is evaluated on every render INCLUDING the
     server's, where there is no window - so SourceLink threw "ReferenceError:
     window is not defined" during SSR, and because SourceLink sits on every
     pick, the whole of Home rendered as "Something went wrong". Deterministic,
     so a reload reproduced it exactly and Try again could not help.

     A lazy initialiser, guarded: the server never paints the popup (it is
     behind `open && geo`, both client-only), so 0 is never seen - the effect
     below sets the real height before it can open. */
  const [maxH, setMaxH] = useState<number>(() =>
    typeof window === "undefined" ? 0 : window.innerHeight * 0.7);
  /* PM 2026-12-24: the popup is rendered through a PORTAL into document.body
     with position:fixed. It used to be absolutely positioned inside the
     card, and the "You might like to explore these" rail is a horizontal
     scroller (.hm-rail { overflow-x:auto; overflow-y:hidden }) - that
     clips anything extending above or below the card, so the popup was
     truncated no matter what max-height it was given. A fixed-position
     portal escapes every overflow context. */
  const [geo, setGeo] = useState<{ left: number; top: number; bottom: number } | null>(null);
  const wrapRef = useRef<HTMLSpanElement>(null);
  /* The popup lives in a portal now, outside wrapRef - taps inside it must
     not count as "outside". */
  const popupRef = useRef<HTMLSpanElement>(null);

  /* Three ways out of the popup: the cross, Escape, and a tap outside it
     (item 7). Before this it could only be closed by tapping Source again,
     which nobody finds. A fixed popup also closes on scroll/resize, since
     its anchor has moved. */
  useEffect(() => {
    if (!open) return;
    const wrap = wrapRef.current;
    if (wrap) {
      const r = wrap.getBoundingClientRect();
      const spaceAbove = r.top - 8;
      const spaceBelow = window.innerHeight - r.bottom - 8;
      /* Open on the side with MORE room, and cap the popup at that side's
         real height - never a fixed floor larger than the side. The old
         "up if spaceAbove >= 220 OR spaceAbove >= spaceBelow" opened upward
         for a near-top card whose above-space was still larger than below
         but smaller than 160px, so a 160px-tall popup was pushed past the
         viewport edge and its top was cut off (PM 2026-12-24). */
      const up = spaceAbove >= spaceBelow;
      setDir(up ? "up" : "down");
      const side = up ? spaceAbove : spaceBelow;
      setMaxH(Math.max(80, Math.min(side, window.innerHeight - 16)));
      /* Keep the popup inside the viewport horizontally too. */
      const width = Math.min(320, window.innerWidth * 0.78);
      setGeo({
        left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
        top: r.top,
        bottom: r.bottom,
      });
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t) || popupRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onMove = () => setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open]);

  return (
    <span ref={wrapRef} style={{ position: "relative", display: "inline-flex" }}>
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v); }}
        aria-expanded={open}
        style={{
          font: "inherit", fontSize: 12, color: "var(--accent-deep)", background: "none",
          border: "none", padding: "4px 0", cursor: "pointer", textDecoration: "underline",
          minHeight: 24,
        }}
      >
        Source
      </button>

      {open && geo && createPortal(
        <span
          ref={popupRef}
          role="dialog"
          aria-label="Where this came from"
          style={{
            position: "fixed", zIndex: 60, left: geo.left,
            ...(dir === "up"
              ? { bottom: window.innerHeight - geo.top + 8 }
              : { top: geo.bottom + 8 }),
            width: "min(320px, 78vw)", background: "var(--surface)",
            border: "1px solid var(--border)", borderRadius: 16,
            boxShadow: "var(--shadow-pop)", padding: 14,
            display: "flex", flexDirection: "column", gap: 8, fontSize: 13, lineHeight: 1.5,
            textAlign: "left", color: "var(--ink)",
            /* Never taller than the screen: if even the flipped side
               cannot fit, the popup scrolls instead of being cut off. */
            maxHeight: maxH, overflowY: "auto",
          }}
        >
          <span style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <strong style={{ flex: 1, fontFamily: "var(--font-head)", fontSize: 14 }}>
              {source.name}
            </strong>
            <button
              type="button"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(false); }}
              aria-label="Close"
              style={{
                flex: "0 0 auto", width: 44, height: 44, marginTop: -10, marginRight: -10,
                border: "none", background: "none", cursor: "pointer",
                fontSize: 18, lineHeight: 1, color: "var(--ink-muted)",
              }}
            >
              ×
            </button>
          </span>
          <span className="muted" style={{ fontSize: 12 }}>as of {source.date}</span>

          {/* PM 2026-12-14 set this card's shape:

                 {why the item was recommended}
                 Ally Confidence: {Low}
                 Reason: {why the confidence is that}
                 {Reviews on Google}{map pin}

              The two reasons answer different questions - "why am I
              seeing this" and "how sure is Ally" - and running them
              into one sentence meant the first was read as the second.
              The recommendation's own reason leads, because it is the
              one the person came for. */}
          {source.whyRecommended && (
            <span style={{ fontWeight: 600 }}>
              {source.whyRecommended.charAt(0).toUpperCase() + source.whyRecommended.slice(1)}.
            </span>
          )}

          {/* Confidence appears HERE and nowhere else (PRD 8.1). */}
          <span>
            Ally Confidence:{" "}
            <strong style={{ textTransform: "capitalize" }}>{source.confidence}</strong>
          </span>
          <span className="muted" style={{ fontSize: 12 }}>
            Reason: {source.confidenceReason}
          </span>

          {source.googleAttribution && (
            <span className="muted" style={{ fontSize: 12 }}>
              Google rating {source.googleAttribution.rating} from{" "}
              {source.googleAttribution.reviewCount.toLocaleString("en-IN")} reviews.{" "}
              {/* Google writes a summary only where there is enough review
                  text. No summary is no sentence - never empty quotes. */}
              {source.googleAttribution.summary && (
                <>&ldquo;{source.googleAttribution.summary}&rdquo;{" "}</>
              )}
              <a href={source.googleAttribution.reviewsUrl} target="_blank" rel="noreferrer">
                Reviews on Google
              </a>
              <MapLink href={source.openUrl} />
            </span>
          )}

          {/* PM 2026-12-07: "Remove open the source button. Add a small
              google map icon next to reviews link so that the map opens."
              The button was a full-width control for the same Google Maps
              URL the reviews line already sits on, so it doubled the
              popover's height to repeat a destination. The pin carries it
              now. When there is no Google attribution there is no reviews
              line to sit beside, and the pin stands alone rather than
              vanish: the source must stay reachable (constitution rule
              1 - a claim the person cannot go and check is not sourced). */}
          {!source.googleAttribution && (
            <span className="muted" style={{ fontSize: 12 }}>
              <MapLink href={source.openUrl} standalone />
            </span>
          )}
        </span>,
        document.body,
      )}
    </span>
  );
}

/** The Google Maps pin, drawn here: no licence to hold and no network
    request, the same reasons as components/Spot.tsx. 14px, so it sits on
    the reviews line without becoming the loudest thing in the popover. */
function MapLink({ href, standalone }: { href: string; standalone?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label="Open in Google Maps"
      title="Open in Google Maps"
      style={{
        display: "inline-flex", alignItems: "center", gap: 4,
        marginLeft: 6, verticalAlign: "-2px",
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7z"
          fill="currentColor"
        />
        <circle cx="12" cy="9" r="2.6" fill="#fff" />
      </svg>
      {standalone && "Open in Google Maps"}
    </a>
  );
}

/* ------------------------------------------------------------------- like -- */

/** Item 6. Ordinary feedback, and it says what it does: a like becomes a line
    on the Settings screen that the person can remove (R-07).

    PM rule 2026-12-10: a recommendation can be liked OR disliked, the pair
    appears only on hover, and "ONCE LIKES OR DISLIKED, THE LIKE DISLIKE
    STAYS THERE". The hiding is CSS (.hover-reveal in globals.css), not
    state, so it costs no render and cannot get out of step with the
    pointer; and once either has been given, .is-answered opts the card out
    of hiding for good. Keyboard and touch are handled there too - this is
    never the only way to reach the action. */
export function LikeButton({ pickId, liked, back }: { pickId: string; liked: boolean; back?: string }) {
  return <FeedbackButtons pickId={pickId} liked={liked} disliked={false} back={back} />;
}

export function FeedbackButtons(
  { pickId, liked, disliked, back }:
  { pickId: string; liked: boolean; disliked: boolean; back?: string },
) {
  /* PM report 2026-12-16: the thumb must fill the INSTANT it is clicked, not
     5-10 s later when the server action and the /home revalidation land
     (a like clears the cached lists, so the re-render rebuilds them). The
     pressed state is therefore local and optimistic; the props re-sync it
     when the server truth arrives. */
  const [pressed, setPressed] = useState(null as "like" | "dislike" | null);
  useEffect(() => {
    setPressed(liked ? "like" : disliked ? "dislike" : null);
  }, [liked, disliked]);
  const answered = pressed !== null;
  /* PM 2026-12-15: thumbs are BORDER-ONLY until pressed, exactly like the
     bookmark icon - unpressed, an outline in muted ink.
     PM 2026-12-16: pressed, ONLY THE THUMB GLYPH is coloured (lantern ink
     for like, danger red for dislike) - the circle around it is NOT filled,
     so the selected thumb is unmistakable and the two are never the same
     colour. Each card keeps its own state: liking item 1 never clears item
     3's like. The buttons are NOT disabled once answered - the person may
     switch from like to dislike on the same item (the store clears the
     other answer on that item only). */
  const base = {
    font: "inherit" as const, minHeight: 26, minWidth: 30, padding: "3px 0",
    display: "inline-flex" as const, alignItems: "center", justifyContent: "center",
    borderRadius: 999, cursor: "pointer", background: "transparent",
  };
  const isUp = pressed === "like";
  const isDown = pressed === "dislike";
  /* PM 2026-12-27: "remove the circle altogether, just keep the thumb" -
     the ring around the glyph goes here too, so the curation card and the
     chatbot answer say a vote the same way. The COLOUR still carries it:
     lantern ink for like, danger red for dislike, muted when unanswered. */
  const upStyle = {
    ...base,
    border: "none",
    color: isUp ? "var(--lantern-ink)" : "var(--ink-muted)",
  };
  const downStyle = {
    ...base,
    border: "none",
    color: isDown ? "var(--danger)" : "var(--ink-muted)",
  };
  return (
    <span
      className={`hover-reveal${answered ? " is-answered" : ""}`}
      style={{ display: "inline-flex", gap: 8, alignItems: "center" }}
    >
      <form action={likeAction} style={{ display: "inline-flex" }}>
        <input type="hidden" name="pickId" value={pickId} />
        {back && <input type="hidden" name="back" value={back} />}
        <button
          type="submit"
          aria-pressed={isUp}
          aria-label={isUp ? "Liked. Ally is using this." : "Like this, so Ally suggests more like it"}
          title={isUp ? "Liked" : "Like"}
          style={upStyle}
          /* PM 2026-12-16: pressing the already-pressed thumb deselects it,
             exactly like the bookmark toggle. */
          onClick={() => setPressed(pressed === "like" ? null : "like")}
        >
          {/* PM 2026-12-16: pressed, the glyph itself fills with the thumb's
              colour; the circle around it stays unfilled. */}
          <svg width="14" height="14" viewBox="0 0 24 24" fill={isUp ? "currentColor" : "none"} stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3z" />
            <path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
          </svg>
        </button>
      </form>
      <form action={feedbackAction} style={{ display: "inline-flex" }}>
        <input type="hidden" name="pickId" value={pickId} />
        <input type="hidden" name="action" value="not_for_me" />
        {back && <input type="hidden" name="back" value={back} />}
        <button
          type="submit"
          aria-pressed={isDown}
          aria-label={isDown ? "Not for you. Ally will suggest fewer like it." : "Not for me, so Ally suggests fewer like it"}
          title={isDown ? "Not for me" : "Not for me"}
          style={downStyle}
          onClick={() => setPressed(pressed === "dislike" ? null : "dislike")}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill={isDown ? "currentColor" : "none"} stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3z" />
            <path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" />
          </svg>
        </button>
      </form>
    </span>
  );
}

/** The bookmark. PM 2026-12-13: "Add Bookmark option (icon only like save
    in Twitter) next to Add to Rythm. When user clicks it, the item must be
    displayed in the save section in the Rythm screen."

    It is the SAVE that already existed - savedPickIds, and the saved
    section the rhythm screen has always had - given the icon it was
    missing. A toggle, so it can be taken back, and it stays filled once
    set: "An item which was bookmarked earlier ... will appear ... with
    Bookmark icon highlighted." */
export function BookmarkButton(
  { pickId, saved, back }: { pickId: string; saved: boolean; back?: string },
) {
  /* PM report 2026-12-16: the bookmark fills the INSTANT it is clicked, not
     after the server round-trip - local optimistic state, re-synced from
     the server prop. The hidden action field flips with it. */
  const [on, setOn] = useState(saved);
  useEffect(() => { setOn(saved); }, [saved]);
  return (
    <form action={feedbackAction} style={{ display: "inline-flex" }}>
      <input type="hidden" name="pickId" value={pickId} />
      {/* action = opposite of the PRE-CLICK server state (`saved`), never the optimistic `on` this click flips first. */}
      <input type="hidden" name="action" value={saved ? "unsave" : "save"} />
      {back && <input type="hidden" name="back" value={back} />}
      <button
        type="submit"
        aria-pressed={on}
        title={on ? "Saved. It is in Rhythm & Bookmark." : "Bookmark this"}
        aria-label={on ? "Saved. Remove the bookmark." : "Bookmark this, to find it in Rhythm & Bookmark"}
        onClick={() => setOn((v) => !v)}
        style={{
          font: "inherit", fontSize: 13, lineHeight: 1, minHeight: 24, padding: "4px 2px",
          border: "none", background: "none", cursor: "pointer",
          color: on ? "var(--lantern-ink)" : "var(--accent-deep)",
        }}
      >
        {/* PM 2026-12-14: "Use bookmark icon as above having the same
            shape as the one attached." The emoji 🔖 is a luggage-tag
            shape and renders differently on every platform; this is the
            plain bookmark outline, filled once it is saved so the state
            is the shape itself, not a colour alone. */}
        <svg
          width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"
          fill={on ? "currentColor" : "none"}
          stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round"
        >
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
      </button>
    </form>
  );
}

/** Crossing a recommendation out, from the card's top right.
    PM 2026-12-13: "Provide option to user to cross out or delete the
    recommended item. cross out can be at top right", and once crossed out
    it "will never be displayed to user in recommened curation again". */
export function CrossOutButton(
  { placeId, pickId, back }: { placeId: string; pickId: string; back?: string },
) {
  return (
    <form action={hidePlaceAction} style={{ display: "inline-flex", marginLeft: "auto" }}>
      <input type="hidden" name="placeId" value={placeId} />
      <input type="hidden" name="pickId" value={pickId} />
      {back && <input type="hidden" name="back" value={back} />}
      <button
        type="submit"
        title="Not this one - don't show it again"
        aria-label="Remove this suggestion. Ally will not show it again."
        className="hover-reveal"
        style={{
          font: "inherit", fontSize: 14, lineHeight: 1, minHeight: 24, padding: "0 2px",
          border: "none", background: "none", cursor: "pointer", color: "var(--ink-muted)",
        }}
      >
        &#215;
      </button>
    </form>
  );
}

/* -------------------------------------------------------------- safety flag -- */

/** Renders only from verified users' flags, and never without its count. */
export function SafetyFlag({ flag }: { flag: SafetyFlagView }) {
  return (
    <span className={flag.kind === "safe" ? "pill pill-safe" : "pill pill-warn"}>
      {flag.kind === "safe"
        ? `${flag.percent}% of ${flag.count} say safe`
        : `${flag.percent}% of ${flag.count} say take care`}
    </span>
  );
}

/* ------------------------------------------------------------------- pick --- */

export interface PickCardProps {
  href: string;
  /** Required, so a card can always take feedback (item 6). */
  pickId: string;
  name: string;
  /** Required. A pick never renders without a distance (PRD 8.1). */
  distanceM: number;
  /** Required. One line on why it fits. */
  reason: string;
  /** Required. There is no way to omit it. */
  source: Source;
  travelTimeS?: number | null;
  /** The mode the time was measured in, so "12 min away" says by what. */
  travelMode?: "walk" | "twoWheeler" | "car" | null;
  /** Optional ONLY because absence is meaningful: no flag is not a bad sign. */
  safetyFlag?: SafetyFlagView | null;
  /** The place behind the pick. With it, the card can offer "Add to
      rhythm"; without it there is nothing to make regular. */
  placeId?: string | null;
  unbacked?: boolean;
  saved?: boolean;
  primary?: boolean;
  liked?: boolean;
  disliked?: boolean;
  /** Already a rhythm entry, so the control reports instead of inviting. */
  inRhythm?: boolean;
  /** The card's title links OUT of Ally (an event's organiser page), so it
      opens in a new tab with rel="noopener". Curation cards link inside. */
  newTab?: boolean;
  /** Why this is in the list: one line per signal that lifted it. Shown so
      personalisation is visible rather than asserted (PRD 4.7). */
  whyItFits?: string[];
  /** The travel time came from straight-line distance, not the Routes API. */
  travelTimeEstimated?: boolean;
  /** An event pick's date. A fact, substituted here, never in `reason`. */
  startsAt?: string | null;
  /** The path to revalidate after a like, when the card is not on Home. */
  back?: string;
}

export function PickCard(props: PickCardProps) {
  const {
    href, pickId, name, distanceM, reason, source, travelTimeS, travelMode, safetyFlag,
    unbacked, saved, primary, liked, disliked, inRhythm, back, whyItFits, travelTimeEstimated, startsAt, placeId,
    newTab,
  } = props;

  if (!reason.trim()) {
    // The type makes omission impossible; this catches an empty string.
    throw new Error("PickCard: reason must not be empty (PRD 8.1)");
  }

  return (
    <div
      className={`${primary ? "card" : "card flat"} hover-host`}
      style={{ display: "flex", flexDirection: "column", gap: 6, position: "relative" }}
    >
      {/* Top right, and OUTSIDE the link - a form cannot sit inside an
          anchor, and this must not navigate. */}
      {placeId && (
        <span style={{ position: "absolute", top: 6, right: 8, zIndex: 1 }}>
          <CrossOutButton placeId={placeId} pickId={pickId} back={back} />
        </span>
      )}
      {/* PM 2026-12-28: an EVENT's card links to the organiser's own page,
          which must open in a new tab and carry rel="noopener" - the rail
          it replaced always did. A curation card links inside Ally and is
          unchanged. Ally copies no listing either way (PRD 6.4). */}
      <Link
        href={href}
        {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        style={{ textDecoration: "none", color: "var(--ink)" }}
      >
        <span className="row" style={{ alignItems: "flex-start", gap: 10 }}>
          <strong className="h2" style={{ fontSize: 15 }}>{name}</strong>
          {safetyFlag && <SafetyFlag flag={safetyFlag} />}
        </span>
        <span className="meta" style={{ display: "block", marginTop: 4 }}>
          {startsAt ? formatEventDate(startsAt) : formatDistance(distanceM)}
          {!startsAt && travelTimeS
            ? ` · ${formatTravel(travelTimeS, travelMode, travelTimeEstimated)}`
            : ""}
          {" · "}
          {reason}
        </span>
      </Link>

      {/* Why this one, for this person. Each line comes from a signal the
          person can see and change on Settings (R-07). */}
      {whyItFits && whyItFits.length > 0 && (
        <span className="meta" style={{ fontSize: 12, color: "var(--accent-deep)" }}>
          {whyItFits.slice(0, 2).join(" · ")}
        </span>
      )}

      {unbacked && (
        <span className="notice notice-warn" style={{ fontSize: 12 }}>
          I don&apos;t have credible sources to back this up. You can check it yourself, or I suggest
          you talk to locals.
        </span>
      )}

      {/* PM 2026-12-13: "Move 'Add to Rythm' next to source so that the
          empty gap is removed. On hover the thumbs up or down should be
          shown in a non conflicting way below at the right side of Add to
          Rythm."

          So: one row of ACTIONS - the source on the left, saving and
          scheduling together on the right, with nothing stretched between
          them - and the thumbs on their own line beneath, right-aligned
          under those actions, where they cannot be mistaken for part of
          them. The thumbs keep their hover-reveal; the save and schedule
          controls do not, because they are the card's purpose. */}
      {/* PM 2026-12-17: a clear gap between the last character of the text
          and the thumbs row - marginTop 2 was cramped. */}
      <span className="row" style={{ marginTop: 12 }}>
        <span style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            {/* PM 2026-12-13: "source, add to rythm, bookmark. remove
                large the gaps b/w source, add to rythm and bookmark."
                In that order, sitting together on the left. The
                marginLeft:auto that used to push them apart is gone -
                it was what opened the gap. */}
            <SourceLink source={source} />
            {placeId && <AddToRhythm placeId={placeId} name={name} inRhythm={Boolean(inRhythm)} />}
            <BookmarkButton pickId={pickId} saved={Boolean(saved)} back={back} />
            {/* PM 2026-12-14: "Like (thumbs up) and dislike (thumbs
                down) should appear at the right ride of bookmark icon
                when user hovers over the recommendation." They were on
                a line of their own beneath; they sit beside it now, and
                keep their hover-reveal - which already keeps a thumb
                that has been pressed on screen, per pick, so liking one
                card never clears another. */}
            <FeedbackButtons pickId={pickId} liked={Boolean(liked)} disliked={Boolean(disliked)} back={back} />
          </span>

        </span>
        {/* PM 2026-12-27: "no need to write the label 'Saved' in any curation
            item (essential, non essential, events etc) because the coloured
            bookmark icon denotes that the curation is bookmarked."
            The filled bookmark above already says it, in every rail - two
            things saying one thing is one too many. `saved` still drives
            that icon; only this chip goes. */}
      </span>
    </div>
  );
}

/** Make this a weekly thing.
 *
 * PM 2026-12-07: "if the user likes any item or maybe if he does not even
 * like, there should be an option for him to ... mark that, okay, I want to
 * add this item in my routine. Because, say, for example, he liked a cafe,
 * he can set up a routine that every Friday, I want this."
 *
 * Note "or maybe if he does not even like": this is NOT behind a like, and
 * it is not the same signal as one. A like feeds taste; a rhythm slot is a
 * commitment the person made. Conflating them would make every like feel
 * like an appointment, and would make liking a place you cannot visit
 * weekly feel wrong.
 *
 * A visible pill, not the swipe the PM wondered about. On the laptop this
 * is built and tested for, a drag has no affordance and no discoverability;
 * a gesture can be added later ON TOP of a control that already works,
 * never instead of one.
 *
 * It links rather than submits: the slot needs a day and a time, and asking
 * for those inside a result card would bury a form in a list. /rhythm opens
 * with this place already filled in, where the week is visible and a clash
 * can be seen.
 */
/* PM 2026-12-13: "An item which was ... Added to Rythm earlier will appear
   as 'Added to Rythm'". Already in the rhythm, the control stops inviting
   and starts reporting - and still links there, because the thing a person
   wants next is to see it. */
function AddToRhythm(
  { placeId, name, inRhythm }: { placeId: string; name: string; inRhythm?: boolean },
) {
  if (inRhythm) {
    return (
      <Link
        href="/rhythm"
        title="It is in your rhythm. Open Rhythm & Bookmark."
        style={{ fontSize: 12, color: "var(--lantern-ink)", whiteSpace: "nowrap" }}
      >
        Added to rhythm
      </Link>
    );
  }
  return (
    <Link
      href={`/rhythm?add=${encodeURIComponent(placeId)}&title=${encodeURIComponent(name)}`}
      style={{ fontSize: 12, color: "var(--accent-deep)", whiteSpace: "nowrap" }}
    >
      + Add to rhythm
    </Link>
  );
}

/* ------------------------------------------------------------ person sheet -- */

export interface PublicPersonView {
  id: string;
  displayName: string;
  initials: string;
  verified: boolean;
  labels: Array<{ code: string; text: string }>;
  lanterns: number;
  badge: string | null;
  yearsInCity: number;
  areaName: string;
  languages: Array<{ code: string; level: string }>;
  interests: string[];
  topics: string[];
  summary: string | null;
  /* NO gender. NO ageBand. NO phone. NO email. NO coordinate.
     Adding any of them is a privacy review, and the type makes it visible in
     the diff (PRD 8.3, R-05). */
}

export function Avatar({ initials, size = 48 }: { initials: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size / 3.2) }} aria-hidden="true">
      {initials}
    </span>
  );
}

export function PersonSheet({
  person, children,
}: { person: PublicPersonView; children?: React.ReactNode }) {
  return (
    <div className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <Avatar initials={person.initials} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong className="h2" style={{ fontSize: 17 }}>{person.displayName}</strong>
            <VerifyBadge verified={person.verified} />
            {person.labels.map((l) => (
              <span key={l.code} className="pill pill-neutral">{l.text}</span>
            ))}
          </div>
          <span className="meta">
            {person.areaName}
            {person.yearsInCity > 0 && ` · ${person.yearsInCity} ${person.yearsInCity === 1 ? "year" : "years"} in the city`}
          </span>
        </div>
      </div>

      {person.summary && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{person.summary}</p>}

      <span style={{ fontSize: 14 }}>Languages: {languageLine(person.languages)}</span>
      {/* The mark beside the count (item 28). The number is still text. */}
      <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14 }}>
        <LanternIcon size={16} />
        {person.lanterns} {person.lanterns === 1 ? "Lantern" : "Lanterns"}
        {person.badge && ` · ${person.badge} badge`}
      </span>
      {person.topics.length > 0 && (
        <span style={{ fontSize: 14 }}>Knows: {person.topics.join(", ")}</span>
      )}

      {children}
    </div>
  );
}

/* ------------------------------------------------------------- safety menu -- */

/** Report, Block and Emergency, from every profile and pin (R-27, narrowed by
    item 11 and the 2026-12-02 review - never on a chat surface). */
export function SafetyMenu({
  subjectId, threadId, onBlock, compact, blockButton, showEmergency,
}: {
  subjectId: string;
  threadId?: string | null;
  onBlock?: () => void;
  compact?: boolean;
  /** Renders Block as a submit for the enclosing form, so a profile has one
      Block rather than two. */
  blockButton?: boolean;
  /** Emergency is on by default. It is OFF wherever the surface leads into a
      conversation - the people map's profile pane and the chat menu - because
      nobody is in danger mid-chat and Block is enough there (item 11). */
  showEmergency?: boolean;
}) {
  /* PM 2026-12-16: Report opens a POPUP (ReportDialog), not another screen -
     the report form, with screenshot proof, sits in an overlay. */
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <ReportDialog subjectId={subjectId} threadId={threadId} label="Report" />
      {onBlock && (
        <button type="button" onClick={onBlock} className="btn2" style={{ flex: 1, minWidth: 96, fontSize: 14 }}>
          Block
        </button>
      )}
      {blockButton && (
        <button type="submit" className="btn2" style={{ flex: 1, minWidth: 96, fontSize: 14 }}>
          Block
        </button>
      )}
      {showEmergency !== false && (
        <Link href="/emergency" className="danger" style={{ flex: compact ? 1 : undefined, minWidth: 120 }}>
          Emergency
        </Link>
      )}
    </div>
  );
}
