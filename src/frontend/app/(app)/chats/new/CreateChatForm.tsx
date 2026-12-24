"use client";

/* The Create flow on the chat list: speak or type what you're looking for
   (mic lands the transcript in the same box, editable) and press Ask -
   preferences (gender, interest hashtags, location) are optional
   filters, not a gate. The question locks once asked. */

import { useState } from "react";
import { createChatAction } from "@/lib/actions";
import { MicButton } from "@/components/MicButton";

const GENDERS = [
  { value: "any", label: "Anyone" },
  { value: "women", label: "Women" },
  { value: "men", label: "Men" },
  /* PM 2026-12-17: "Other" is removed - "Anyone" already covers it. */
];

const SUGGESTED_TAGS = [
  "foodie", "vegetarian", "shopping", "job-seeking", "fitness", "cricket",
  "reading", "music", "travel", "tech", "pets", "cooking",
];

export function CreateChatForm({
  areas,
  defaultAreaId,
  ownInterests,
  initialQuestion = "",
}: {
  areas: Array<{ id: string; name: string }>;
  defaultAreaId: string;
  ownInterests: string[];
  /** PM 2026-12-17: when Ally sends a question back (not-company / dating),
     the typed question stays in the box so the person sees WHICH question
     was refused and can edit it. */
  initialQuestion?: string;
}) {
  const [question, setQuestion] = useState(initialQuestion);
  const [gender, setGender] = useState("any");
  const [tags, setTags] = useState<string[]>([]);
  const [prefAreaId, setPrefAreaId] = useState<string | null>(null);

  const tagChoices = [...new Set([...ownInterests, ...SUGGESTED_TAGS]), "others"];
  const prefCount = (gender !== "any" ? 1 : 0) + tags.length + (prefAreaId !== null ? 1 : 0);
  /* The Ask button gates on the QUESTION only: a typed or spoken question is
     enough to ask. Preferences narrow the search but are optional - with
     none picked, the ask goes to the whole city. */
  const canAsk = question.trim().length > 0;

  const toggleTag = (t: string) =>
    setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));

  const defaultAreaName = areas.find((a) => a.id === defaultAreaId)?.name ?? "-";
  const onAreaChange = (e: { target: { value: string } }) => setPrefAreaId(e.target.value || null);

  return (
    <form action={createChatAction} className="fc-card">
      <label className="fc-group">
        <span className="fc-label">What are you looking for?</span>
        {/* PM 2026-12-17: Enter sends the question to Ally (Shift+Enter
            makes a new line) - same as the home chatbot. Only when the
            form can actually be asked. */}
        <textarea
          name="question"
          className="fc-textarea"
          placeholder="e.g. Anyone up for grocery shopping this Saturday? Or someone preparing for UPSC to brainstorm with?"
          required
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && canAsk) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {/* The mic sits BELOW the textbox, never at its side: the transcript
            lands in the same box and can be edited before asking. */}
        <div className="fc-mic"><MicButton onTranscript={(t) => setQuestion((q) => (q ? `${q} ${t}` : t))} /></div>
      </label>

      <div className="fc-group">
        <span className="fc-label">
          Who should answer? <span className="fc-label-opt">(optional)</span>
        </span>
        <div className="fc-chips">
          {GENDERS.map((g) => (
            <button
              key={g.value}
              type="button"
              className="fc-chip"
              aria-pressed={gender === g.value}
              onClick={() => setGender(g.value)}
            >
              {g.label}
            </button>
          ))}
        </div>
        <input type="hidden" name="gender" value={gender} />
      </div>

      <div className="fc-group">
        <span className="fc-label">
          {/* PM 2026-12-24: the label is just "Interests" - the # pins say it. */}
          Interests
        </span>
        <div className="fc-chips">
          {tagChoices.map((t) => (
            <button
              key={t}
              type="button"
              className="fc-chip"
              aria-pressed={tags.includes(t)}
              onClick={() => toggleTag(t)}
            >
              #{t}
            </button>
          ))}
          {tags.map((t) => (
            <input key={t} type="hidden" name="tag" value={t} />
          ))}
        </div>
      </div>

      <label className="fc-group" style={{ marginTop: 12 }}>
        {/* PM 2026-12-17: "(optional)" sits NEXT to "Where?", not below it -
            one inline span so the flex-column label cannot wrap it. */}
        <span className="fc-label">
          Where? <span className="fc-label-opt">(optional)</span>
        </span>
        <span className="fc-select-wrap">
          <select
            name="prefAreaId"
            className="fc-select"
            defaultValue=""
            onChange={onAreaChange}
          >
            {defaultAreaName === "-"
              ? <option value="">Choose an area</option>
              : <option value="">My current area ({defaultAreaName})</option>}
            {areas.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          <svg className="fc-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
            aria-hidden="true">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </label>

      {/* PM 2026-12-24: this line is ALWAYS shown - it used to render only
          when no preference was picked, so selecting an interest made it
          vanish and the Ask button jumped up. The Ask button must stay put
          whether or not anything is selected. */}
      <p className="fc-hint">
        Optional: pick who should answer, what they&apos;re into, or where - with none picked,
        the search is the whole city.
      </p>

      <button type="submit" className="fc-ask" disabled={!canAsk}>
        Ask
      </button>
    </form>
  );
}
