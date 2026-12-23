"use client";

import { useState } from "react";

/**
 * A list that starts short and grows.
 *
 * PM 2026-12-21, corrected the same day: "see all shows all essentials.
 * by default show 5 essentials."
 *
 * So two states, not three: the first `initial`, then everything. The CTA
 * sits at the SAME spot in both states - "See all" opens the full list,
 * "See less" folds it back to the default `initial`. It disappears only
 * when the list fits inside `initial` anyway - a control that does nothing
 * is worse than no control.
 *
 * The children are RENDERED ON THE SERVER and passed in. Nothing about a
 * pick - its feedback buttons, its source popover - becomes a client
 * concern by being inside this; only how many of them are shown does.
 */
export function ShowMore({
  initial, label, heading, children,
}: {
  initial: number;
  /** Names the list for a screen reader: "See all essentials". */
  label: string;
  /** The rail's own heading. Given one, "See all" sits on THAT row, at the
   *  far right (PM 2026-12-21, with the screenshot: "Show all must be
   *  positioned as it is displayed in the attachment"). The heading has to
   *  come through this component because the button and the list share one
   *  piece of state, and only this component holds it. */
  heading?: React.ReactNode;
  children: React.ReactNode;
}) {
  const items = Array.isArray(children) ? children : [children];
  const [all, setAll] = useState(false);
  const visible = all ? items : items.slice(0, initial);

  /* Two words, at the end of the heading row, in BOTH states: "See all"
     opens the full list, "See less" folds it back to the default `initial`
     (the same collapsed list the screen landed on). It disappears only when
     there is nothing beyond `initial` to show at all. */
  const button = items.length > initial ? (
    <button
      type="button"
      className="hm-seeall"
      onClick={() => setAll((v) => !v)}
      aria-label={all ? `See less ${label}` : `See all ${label}`}
      aria-expanded={all}
    >
      {all ? "See less" : "See all"}
    </button>
  ) : null;

  if (heading !== undefined) {
    return (
      <>
        <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
          {heading}
          {button}
        </div>
        {visible}
      </>
    );
  }

  return (
    <>
      {visible}
      {button}
    </>
  );
}
