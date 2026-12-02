"use client";

import { useState } from "react";
import { checkinsAction, helperOpenAction, publicSummaryAction, removeLearningAction } from "@/lib/actions";

/** Each learned line is individually correctable or removable (R-07). */
export function LearningRow({ id, statement, source }: { id: string; statement: string; source: string }) {
  return (
    <div className="row" style={{ fontSize: 14, gap: 12, alignItems: "flex-start" }}>
      <span style={{ minWidth: 0 }}>
        {statement}
        <span className="muted" style={{ display: "block", fontSize: 11 }}>from your {source}</span>
      </span>
      <form action={removeLearningAction}>
        <input type="hidden" name="learningId" value={id} />
        <button type="submit" className="chip" style={{ minHeight: 36, fontSize: 12 }}>
          Remove
        </button>
      </form>
    </div>
  );
}

/** Visibility is its own agreement, and turning it on stamps the time it was
    given. The database refuses visible without it (R-04). */
export function PublicSummaryToggle({ summary, visible }: { summary: string; visible: boolean }) {
  const [on, setOn] = useState(visible);

  return (
    <form action={publicSummaryAction} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="row">
        <strong className="h2">How others see you</strong>
        <span className={on ? "pill pill-safe" : "pill pill-neutral"}>{on ? "Shown" : "Hidden"}</span>
      </div>

      {/* Editable, because it is the person's own statement. Ally does not
          rewrite it: what they type is what a helper reads, verbatim. */}
      <label className="field">
        Your words, shown beside your pin
        <textarea
          name="summary"
          className="input"
          defaultValue={summary}
          maxLength={300}
          rows={3}
          style={{ resize: "vertical" }}
          aria-label="Your public summary"
        />
        <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
          Edit these words any time. Leave the text and only change the toggle below, and the summary
          itself is untouched.
        </span>
      </label>

      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
        <input
          type="checkbox"
          name="visible"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }}
        />
        Show this summary to others
      </label>

      <button type="submit" className="btn2">Save</button>

      <span className="muted" style={{ fontSize: 12 }}>
        Only shown to people Ally surfaces you to for a live request. There is no public profile and
        no feed.
      </span>
    </form>
  );
}

/** Open to being a helper, as one slider: the weekly limit IS the opt-in.
    Zero is off. Above it, the person picks what kind, and the row is created
    or re-opened — stopped rows survive, so coming back is one move. */
export function HelperSlider({
  weeklyLimit, role, stopped,
}: {
  weeklyLimit: number | null;
  role: "answer" | "company" | "both";
  stopped: boolean;
}) {
  const [limit, setLimit] = useState(stopped ? 0 : (weeklyLimit ?? 4));
  const [kind, setKind] = useState<"answer" | "company" | "both">(role);

  return (
    <form action={helperOpenAction} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="row">
        <strong className="h2">Open to being a helper</strong>
        <span className={limit > 0 ? "pill pill-safe" : "pill pill-neutral"}>
          {limit > 0 ? `up to ${limit} a week` : "Off"}
        </span>
      </div>

      <label className="field">
        How many a week, at most
        <input
          type="range"
          name="limit"
          min={0}
          max={14}
          step={1}
          value={limit}
          onChange={(e) => setLimit(Number(e.target.value))}
          style={{ width: "100%", accentColor: "var(--accent-deep)" }}
          aria-label="Weekly helper limit, zero for off"
        />
        <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
          {limit === 0
            ? "Not right now. Ally will not ask you anything, and nothing is lost if you move it later."
            : `Ally caps what it sends you at ${limit} ${limit === 1 ? "request" : "requests"} a week. Your own limits still apply, always.`}
        </span>
      </label>

      {limit > 0 && (
        <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <legend style={{ fontSize: 13, fontWeight: 500, padding: 0 }}>What kind?</legend>
          {[["answer", "Answer questions about your area"], ["company", "Be company for someone"], ["both", "Both"]].map(([v, label]) => (
            <label key={v} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
              <input
                type="radio"
                name="role"
                value={v}
                checked={kind === v}
                onChange={() => setKind(v as "answer" | "company" | "both")}
                style={{ width: 18, height: 18, accentColor: "var(--accent-deep)" }}
              />
              {label}
            </label>
          ))}
        </fieldset>
      )}

      <button type="submit" className="btn2">Save</button>

      <span className="muted" style={{ fontSize: 12 }}>
        Opt-in only, and revocable here. Stopping is instant and nobody is told.
      </span>
    </form>
  );
}

export function CheckinSettingsForm({
  daily, weekly, preferredTime, channels,
}: {
  daily: boolean;
  weekly: boolean;
  preferredTime: string | null;
  channels: string[];
}) {
  return (
    <form action={checkinsAction} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <strong className="h2">Check-ins</strong>

      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" name="daily" defaultChecked={daily} style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }} />
        Daily: how are you feeling?
      </label>

      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" name="weekly" defaultChecked={weekly} style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }} />
        Weekly: what&apos;s done, what&apos;s next
      </label>

      <label className="field">
        When should Ally reach out?
        <input name="preferredTime" type="time" className="input" defaultValue={preferredTime ?? ""} />
        <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
          Leave this empty and Ally starts at weekends, then learns from when you reply.
        </span>
      </label>

      <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        <legend style={{ fontSize: 13, fontWeight: 500, padding: 0 }}>How?</legend>
        {[["whatsapp", "WhatsApp"], ["email", "Email"], ["app", "In the app"]].map(([v, label]) => (
          <label key={v} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
            <input
              type="checkbox"
              name="channels"
              value={v}
              defaultChecked={channels.includes(v)}
              style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }}
            />
            {label}
          </label>
        ))}
      </fieldset>

      <button type="submit" className="btn2">Save</button>

      <span className="muted" style={{ fontSize: 12 }}>
        Reply &ldquo;stop&rdquo; to any check-in and that kind stops at once, with no follow-up. An
        ignored check-in is never resent.
      </span>
    </form>
  );
}
