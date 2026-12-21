"use client";

import { useState } from "react";

/**
 * A list that starts short and grows.
 *
 * PM 2026-12-21, corrected the same day: "see all shows all essentials.
 * by default show 5 essentials."
 *
 * So two states, not three: the first `initial`, then everything. The
 * button says how many more are waiting and disappears once they are all
 * on screen - a control that does nothing is worse than no control.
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
  const left = items.length - visible.length;

  /* Two words, at the end of the heading row - not "See all essentials
     (12 more)" under the list. It disappears once everything is on
     screen: a control that does nothing is worse than no control. */
  const button = left > 0 ? (
    <button
      type="button"
      className="hm-seeall"
      onClick={() => setAll(true)}
      aria-label={`See all ${label}`}
    >
      See all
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
