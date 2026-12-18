"use client";

import { useState } from "react";
import { checkinsAction, helperOpenAction, publicSummaryAction, removeLearningAction } from "@/lib/actions";
import { stamp } from "@/lib/when";

/** Each learned line from Ally's own review, check-ins or rhythm is
    individually correctable or removable (R-07). A LIKE or DISLIKE line is
    NOT: PM 2026-12-16 - "User must have NO OPTION TO REMOVE any of his
    likes/dislikes from the setting page. He can only change it from the
    curation page." So a feedback row shows its latest status with the
    date and time it was given, and no Remove button; pressing the thumb
    again on the curation card is the only way to change it. */
export function LearningRow({
  id, statement, source, at,
}: {
  id: string;
  statement: string;
  source: string;
  at?: string | null;
}) {
  const when = at ? stamp(at) : "";
  return (
    <div className="row" style={{ fontSize: 14, gap: 12, alignItems: "flex-start" }}>
      <span style={{ minWidth: 0 }}>
        {statement}
        <span className="muted" style={{ display: "block", fontSize: 11 }}>
          from your {source}{when ? ` · ${when}` : ""}
        </span>
      </span>
      {source !== "feedback" && (
        <form action={removeLearningAction}>
          <input type="hidden" name="learningId" value={id} />
          <button type="submit" className="chip" style={{ minHeight: 36, fontSize: 12 }}>
            Remove
          </button>
        </form>
      )}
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

      {/* PM 2026-12-16: the toggle sits at the RIGHT edge of its row, label
          on the left - the settings pattern, not a box before the words. */}
      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, justifyContent: "space-between" }}>
        <span>Show this summary to others</span>
        <input
          type="checkbox"
          name="visible"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          style={{ width: 20, height: 20, accentColor: "var(--accent-deep)", flex: "0 0 auto" }}
        />
      </label>

      <button type="submit" className="btn2">Save</button>

      <span className="muted" style={{ fontSize: 12 }}>
        Only shown to people Ally surfaces you to for a live request. There is no public profile and
        no feed.
      </span>
    </form>
  );
}

/** Open to being a helper, as one small yes/no toggle. Once they say yes,
    two rows say what kind of helping: one row for company - a checkbox
    with WHO beside it (men / women, men only, women only), never three
    separate rows - and one row for responding to questions. Checking
    neither is the same as saying no. The weekly cap is never asked here:
    a first yes starts at the default cap, a returning yes keeps what the
    person last chose, and no stops instantly. Stopped rows survive, so
    coming back is one toggle (R-33: opt-in only, revocable, nobody told). */
export function HelperToggle({
  weeklyLimit, role, companyFor, stopped,
}: {
  weeklyLimit: number | null;
  role: "answer" | "company" | "both";
  companyFor: "any" | "men" | "women";
  stopped: boolean;
}) {
  const [on, setOn] = useState(!stopped);
  /* Which kind boxes are checked, derived from the role the person last
     chose - the role is the only stored shape, so a returning yes shows
     what they actually had. */
  const [company, setCompany] = useState(role === "company" || role === "both");
  const [questions, setQuestions] = useState(role === "answer" || role === "both");
  const [who, setWho] = useState<"any" | "men" | "women">(companyFor);

  return (
    <form action={helperOpenAction} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="row">
        <strong className="h2">Open to being a helper</strong>
        <span className={on ? "pill pill-safe" : "pill pill-neutral"}>
          {on ? (weeklyLimit ? `On · up to ${weeklyLimit} a week` : "On") : "Not right now"}
        </span>
      </div>

      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, justifyContent: "space-between" }}>
        <span>Yes, Ally can ask me to help</span>
        <input
          type="checkbox"
          name="open"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          style={{ width: 20, height: 20, accentColor: "var(--accent-deep)", flex: "0 0 auto" }}
          aria-label="Open to being a helper"
        />
      </label>

      {/* The kind rows only exist once the person has said yes. Unchecking
          both is a no: a helper nobody can match is not a helper. */}
      {on && (
        <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          <legend style={{ fontSize: 13, fontWeight: 500, padding: 0 }}>What are you open to?</legend>

          {/* ONE row for company, with the "who" beside the checkbox -
              men / women, men only, women only are choices, not rows. */}
          {/* PM 2026-12-18: one left-aligned row, no space-between - the
              label sat alone at the far right edge, detached from the
              checkbox it describes. Order: checkbox, label, then the
              who-dropdown. */}
          <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
            <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <input
                type="checkbox"
                name="company"
                checked={company}
                onChange={(e) => setCompany(e.target.checked)}
                style={{ width: 18, height: 18, accentColor: "var(--accent-deep)", flex: "0 0 auto" }}
                aria-label="Being company for"
              />
              <span>Being company for</span>
              <select
                name="companyFor"
                value={who}
                onChange={(e) => setWho(e.target.value as "any" | "men" | "women")}
                disabled={!company}
                className="input"
                style={{ width: "auto", fontSize: 13, padding: "4px 8px" }}
                aria-label="Who you are company for"
              >
                <option value="any">men / women</option>
                <option value="men">men only</option>
                <option value="women">women only</option>
              </select>
            </span>
          </div>

          <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, justifyContent: "space-between" }}>
            <span>Responding to questions</span>
            <input
              type="checkbox"
              name="questions"
              checked={questions}
              onChange={(e) => setQuestions(e.target.checked)}
              style={{ width: 18, height: 18, accentColor: "var(--accent-deep)", flex: "0 0 auto" }}
            />
          </label>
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
  daily, weekly, preferredTime, preferredDay, channels,
}: {
  daily: boolean;
  weekly: boolean;
  preferredTime: string | null;
  preferredDay: string | null;
  channels: string[];
}) {
  return (
    <form action={checkinsAction} className="card flat" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <strong className="h2">Check-ins</strong>

      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, justifyContent: "space-between" }}>
        <span>Daily: how are you feeling?</span>
        <input type="checkbox" name="daily" defaultChecked={daily} style={{ width: 20, height: 20, accentColor: "var(--accent-deep)", flex: "0 0 auto" }} />
      </label>

      <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, justifyContent: "space-between" }}>
        <span>Weekly: what&apos;s done, what&apos;s next</span>
        <input type="checkbox" name="weekly" defaultChecked={weekly} style={{ width: 20, height: 20, accentColor: "var(--accent-deep)", flex: "0 0 auto" }} />
      </label>

      <label className="field">
        When should Ally reach out?
        <input name="preferredTime" type="time" className="input" defaultValue={preferredTime ?? ""} />
        <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
          Leave this empty and Ally starts at weekends, then learns from when you reply.
        </span>
      </label>

      <label className="field">
        Which day should check-ins wait for?
        <select name="preferredDay" className="select" defaultValue={preferredDay ?? "any"}>
          <option value="any">Any day</option>
          <option value="weekend">Weekends (Saturday or Sunday)</option>
          <option value="1">Mondays</option>
          <option value="2">Tuesdays</option>
          <option value="3">Wednesdays</option>
          <option value="4">Thursdays</option>
          <option value="5">Fridays</option>
          <option value="6">Saturdays</option>
          <option value="0">Sundays</option>
        </select>
        <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
          The day-30 / 60 / 90 check-in goes out on the first such day on or after the date.
        </span>
      </label>

      <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        <legend style={{ fontSize: 13, fontWeight: 500, padding: 0 }}>How?</legend>
        {[["whatsapp", "WhatsApp"], ["email", "Email"], ["app", "In the app"]].map(([v, label]) => (
          <label key={v} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14, justifyContent: "space-between" }}>
            <span>
              {label}
              {v === "whatsapp" && (
                <span className="muted" style={{ fontSize: 12 }}> (not connected yet)</span>
              )}
            </span>
            <input
              type="checkbox"
              name="channels"
              value={v}
              defaultChecked={channels.includes(v)}
              /* WhatsApp stays visible but DISABLED: the integration is not
                 connected yet, so the box cannot be ticked. */
              disabled={v === "whatsapp"}
              title={v === "whatsapp" ? "WhatsApp is not connected yet" : undefined}
              style={{ width: 20, height: 20, accentColor: "var(--accent-deep)", opacity: v === "whatsapp" ? 0.45 : 1, flex: "0 0 auto" }}
            />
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
