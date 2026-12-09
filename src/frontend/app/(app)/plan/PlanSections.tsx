"use client";

/* PM rule 2026-12-09, verbatim: "When the different subsections in the
   milestone are clicked one at a time, the correesponding questions
   which belong to the subsection must be displayed. This means that in
   the screen only those questions should be displayed which belong to
   selected subsections. By default, when user lands on the screen the
   1st subsection must be selected. When a subsection is selected it
   will be slightly dark grayed."
 *
 * The plan is one screen of subsections (Housing, the home, essentials,
 * everyday, eating out, getting around, formalities). Until now every
 * subsection's questions were stacked and shown at once. Now the
 * milestone's subsections are the navigation: clicking one shows ONLY
 * that subsection's questions, the FIRST subsection is selected when the
 * person lands on the screen, and the selected subsection's label is
 * slightly dark grayed (the wash lives in MilestoneBar, next to the
 * button that carries it).
 *
 * The content itself is rendered by the server page (the to do rows,
 * the informational cards, the section label) and arrives here as plain
 * nodes per subsection; this component only owns WHICH subsection is
 * showing. The progress bar keeps showing every subsection's fill, so
 * the whole plan's shape stays visible while one subsection's questions
 * are on screen. */

import { useState } from "react";
import type { ReactNode } from "react";
import { MilestoneBar } from "./MilestoneBar";

export function PlanSections({
  sections,
}: {
  sections: Array<{
    key: string;
    label: string;
    done: number;
    total: number;
    /** The subsection's questions: its label heading, its informational
     *  cards and its to do rows, rendered by the server page. */
    content: ReactNode;
  }>;
}) {
  /* The 1st subsection is selected by default, exactly as the PM asked;
     a plan with no subsections shows nothing here rather than crashing. */
  const [selected, setSelected] = useState(sections[0]?.key ?? "");
  const showing = sections.find((s) => s.key === selected) ?? sections[0];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <MilestoneBar
        sections={sections}
        selectedKey={showing?.key ?? null}
        onSelect={setSelected}
      />
      {/* ONLY the selected subsection's questions are displayed; the
          others stay in the milestone bar and one tap away. */}
      {showing && <div className="section">{showing.content}</div>}
    </div>
  );
}
