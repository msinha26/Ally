"use client";

/* The Create flow on the chat list: speak or type what you're looking for
   (mic lands the transcript in the same box, editable), then pick at
   least one preference — gender, interest hashtags, or a location — and
   press Ask. The question locks once asked. */

import { useState } from "react";
import { createChatAction } from "@/lib/actions";
import { MicButton } from "@/components/MicButton";

const GENDERS = [
  { value: "any", label: "Anyone" },
  { value: "women", label: "Women" },
  { value: "men", label: "Men" },
  { value: "other", label: "Other" },
];

const SUGGESTED_TAGS = [
  "foodie", "vegetarian", "shopping", "job-seeking", "fitness", "cricket",
  "reading", "music", "travel", "tech", "pets", "cooking",
];

export function CreateChatForm({
  areas,
  defaultAreaId,
  ownInterests,
}: {
  areas: Array<{ id: string; name: string }>;
  defaultAreaId: string;
  ownInterests: string[];
}) {
  const [question, setQuestion] = useState("");
  const [gender, setGender] = useState("any");
  const [tags, setTags] = useState<string[]>([]);
  const [prefAreaId, setPrefAreaId] = useState<string | null>(null);

  const tagChoices = [...new Set([...ownInterests, ...SUGGESTED_TAGS])];
  const prefCount = (gender !== "any" ? 1 : 0) + tags.length + (prefAreaId !== null ? 1 : 0);
  const canAsk = question.trim().length > 0 && prefCount >= 1;

  const toggleTag = (t: string) =>
    setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));

  const defaultAreaName = areas.find((a) => a.id === defaultAreaId)?.name ?? "—";
  const onAreaChange = (e: { target: { value: string } }) => setPrefAreaId(e.target.value);

  return (
    <form action={createChatAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <label className="field">
        What are you looking for?
        <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          <textarea
            name="question"
            className="textarea"
            placeholder="e.g. Anyone up for grocery shopping this Saturday? Or someone preparing for UPSC to brainstorm with?"
            required
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            style={{ flex: 1 }}
          />
          {/* The mic is an input method, not a new pipeline: the transcript
              lands in this same box and can be edited before asking. */}
          <MicButton onTranscript={(t) => setQuestion((q) => (q ? `${q} ${t}` : t))} />
        </div>
      </label>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="label" style={{ margin: 0 }}>Who should answer? (pick at least one)</span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {GENDERS.map((g) => (
            <button
              key={g.value}
              type="button"
              className={gender === g.value ? "chip chip-on" : "chip"}
              aria-pressed={gender === g.value}
              onClick={() => setGender(g.value)}
              style={{ minHeight: 38 }}
            >
              {g.label}
            </button>
          ))}
        </div>
        <input type="hidden" name="gender" value={gender} />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="label" style={{ margin: 0 }}>Interests (hashtags)</span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {tagChoices.map((t) => (
            <button
              key={t}
              type="button"
              className={tags.includes(t) ? "chip chip-on" : "chip"}
              aria-pressed={tags.includes(t)}
              onClick={() => toggleTag(t)}
              style={{ minHeight: 38 }}
            >
              #{t}
            </button>
          ))}
          {tags.map((t) => (
            <input key={t} type="hidden" name="tag" value={t} />
          ))}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="label" style={{ margin: 0 }}>Where? (optional)</span>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className={prefAreaId === "" ? "chip chip-on" : "chip"}
            aria-pressed={prefAreaId === ""}
            onClick={() => setPrefAreaId("")}
            style={{ minHeight: 38 }}
          >
            My current area ({defaultAreaName})
          </button>
          {areas.map((a) => (
            <button
              key={a.id}
              type="button"
              className={prefAreaId === a.id ? "chip chip-on" : "chip"}
              aria-pressed={prefAreaId === a.id}
              onClick={() => setPrefAreaId(a.id)}
              style={{ minHeight: 38 }}
            >
              {a.name}
            </button>
          ))}
        </div>
        <input type="hidden" name="prefAreaId" value={prefAreaId ?? ""} />
      </div>

      {prefCount === 0 && (
        <span className="muted" style={{ fontSize: 12.5 }}>
          Pick at least one preference — who should answer, what they&apos;re into, or where —
          otherwise the search is the whole city.
        </span>
      )}

      <button type="submit" className="btn" disabled={!canAsk} style={{ minHeight: 46 }}>
        Ask
      </button>
    </form>
  );
}
