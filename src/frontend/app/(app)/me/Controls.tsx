"use client";

import { useEffect, useState } from "react";
import { checkinsAction, helperOpenAction, publicSummaryAction, removeLearningAction } from "@/lib/actions";
import { PUBLIC_SUMMARY_MAX } from "@/lib/summaryLimits";
import { SavingNote } from "@/components/SavingNote";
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
export function PublicSummaryToggle({ summary, visible, savedAt }: { summary: string; visible: boolean; savedAt?: string | null }) {
  /* Held locally so the switch moves the instant it is pressed, and
     RE-SYNCED when the server answers - the same pair the card thumbs and
     the bookmark learned on 2026-12-16. Without the second half a failed
     or diverging action left the control showing something the server does
     not have, and nothing ever corrected it (PM 2026-12-20 review). */
  const [on, setOn] = useState(visible);
  useEffect(() => { setOn(visible); }, [visible]);
  /* PM 2026-12-24: the AI-written summary is shown here by default, whatever
     the visibility toggle says - the toggle only controls whether OTHERS
     see it, and the pill says Shown/Hidden accordingly. The Save button
     appears only when something was actually edited (text or toggle). */
  const [text, setText] = useState(summary);
  useEffect(() => { setText(summary); }, [summary]);
  const dirty = text !== summary || on !== visible;

  return (
    /* PM 2026-12-21: the .st- scope from the two settings mockups. The
       card, the pill, the 20px tick and the 44px outline Save are the
       same here as on every card below it, down to the delete button.
       Field names, the action and the local/server re-sync above are
       untouched - this is paint. */
    <form action={publicSummaryAction} className="st-card">
      <div className="st-head">
        <div>
          <strong className="st-title">How others see you</strong>
        </div>
        <span className="row" style={{ gap: 8, alignItems: "center" }}>
          {/* PM 2026-12-27: after a Save, "Updated: {date time}" sits at the
              LEFT of the Shown/Hidden pill, in the same green as the
              "Connected" pill on this page. */}
          {savedAt && (
            <span className="st-pill st-pill-green">Updated: {stamp(savedAt)}</span>
          )}
          <span className={on ? "st-pill st-pill-green" : "st-pill st-pill-plain"}>
            {on ? "Shown" : "Hidden"}
          </span>
        </span>
      </div>

      {/* Editable, because it is the person's own statement. Ally does not
          rewrite it: what they type is what a helper reads, verbatim. */}
      <SavingNote />
      <textarea
        name="summary"
        className="st-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={PUBLIC_SUMMARY_MAX}
        rows={4}
        aria-label="Your public summary"
      />
      {/* PM 2026-12-27: the max is SHOWN, not just enforced - "n/1000" beside
          the help line, so a full box never silently refuses a keystroke. */}
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", gap: 10, marginTop: 8 }}>
        <span className="st-help">
          Edit these words any time. Leave the text and only change the toggle below, and the summary
          itself is untouched.
        </span>
        <span className="muted" style={{ fontSize: 12, flex: "0 0 auto" }} aria-live="polite">
          {text.length}/{PUBLIC_SUMMARY_MAX}
        </span>
      </div>

      <div className="st-form">
        {/* PM 2026-12-16: the toggle sits at the RIGHT edge of its row, label
            on the left - the settings pattern, not a box before the words. */}
        {/* PM 2026-12-27: the label sits next to its checkbox (right-aligned
            as a group), not at the far left of the row. */}
        <label className="st-row st-row-right">
          <span className="st-check-label" style={{ fontFamily: "var(--font-body)" }}>Show this summary to others</span>
          <input
            type="checkbox"
            name="visible"
            className="st-check"
            checked={on}
            onChange={(e) => setOn(e.target.checked)}
          />
        </label>

                {/* PM 2026-12-24: Save only when something changed - bottom right of the card, hidden while untouched. */}
        {dirty && <button type="submit" className="st-btn btn-slim-dark">Save</button>}
      </div>

      <p className="st-foot">
        Only shown to people Ally surfaces you to for a live request. There is no public profile and
        no feed.
      </p>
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
  useEffect(() => { setOn(!stopped); }, [stopped]);
  /* Which kind boxes are checked, derived from the role the person last
     chose - the role is the only stored shape, so a returning yes shows
     what they actually had. Re-synced on the prop, or "what they actually
     had" is only true on a fresh mount (PM 2026-12-20 review). */
  const [company, setCompany] = useState(role === "company" || role === "both");
  const [questions, setQuestions] = useState(role === "answer" || role === "both");
  useEffect(() => {
    setCompany(role === "company" || role === "both");
    setQuestions(role === "answer" || role === "both");
  }, [role]);
  const [who, setWho] = useState<"any" | "men" | "women">(companyFor);
  useEffect(() => { setWho(companyFor); }, [companyFor]);

  return (
    <form action={helperOpenAction} className="st-card">
      <div className="st-head">
        <strong className="st-title">Open to being a helper</strong>
        <span className={on ? "st-pill st-pill-green" : "st-pill st-pill-plain"}>
          {on ? (weeklyLimit ? `On · up to ${weeklyLimit} a week` : "On") : "Not right now"}
        </span>
      </div>

      <div className="st-form">
        <label className="st-row">
          <span className="st-check-label">Yes, Ally can ask me to help</span>
          <input
            type="checkbox"
            name="open"
            className="st-check"
            checked={on}
            onChange={(e) => setOn(e.target.checked)}
            aria-label="Open to being a helper"
          />
        </label>

        {/* The kind rows only exist once the person has said yes. Unchecking
            both is a no: a helper nobody can match is not a helper. */}
        {on && (
          <fieldset className="st-sub-options" style={{ border: "none", padding: 0, margin: 0 }}>
            <legend className="st-label" style={{ padding: 0 }}>What are you open to?</legend>

            {/* ONE row for company, with the "who" beside the checkbox -
                men / women, men only, women only are choices, not rows. */}
            {/* PM 2026-12-18: one left-aligned row, no space-between - the
                label sat alone at the far right edge, detached from the
                checkbox it describes. Order: checkbox, label, then the
                who-dropdown. */}
            <div className="st-inline">
              <label className="st-row st-row-left">
                <input
                  type="checkbox"
                  name="company"
                  className="st-check st-check-sm"
                  checked={company}
                  onChange={(e) => setCompany(e.target.checked)}
                  aria-label="Being company for"
                />
                <span className="st-check-label">Being company for</span>
              </label>

              <span className="st-compact-wrap">
                <select
                  name="companyFor"
                  value={who}
                  onChange={(e) => setWho(e.target.value as "any" | "men" | "women")}
                  disabled={!company}
                  className="st-compact"
                  aria-label="Who you are company for"
                >
                  <option value="any">men / women</option>
                  <option value="men">men only</option>
                  <option value="women">women only</option>
                </select>
                <svg className="st-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </span>
            </div>

            <label className="st-row st-row-left">
              <input
                type="checkbox"
                name="questions"
                className="st-check st-check-sm"
                checked={questions}
                onChange={(e) => setQuestions(e.target.checked)}
              />
              <span className="st-check-label">Responding to questions</span>
            </label>
          </fieldset>
        )}

        {/* PM 2026-12-24: Save only when something changed - bottom right of
            the card, hidden while the card is untouched. */}
        <button type="submit" className="st-btn btn-slim-dark">Save</button>
      </div>

      <p className="st-foot">
        Opt-in only, and revocable here. Stopping is instant and nobody is told.
      </p>
    </form>
  );
}

export function CheckinSettingsForm({
  daily, weekly, preferredTime, preferredDay, channels,
}: {
  daily: boolean;
  weekly: boolean;
  preferredTime: string | null;
  preferredDay: string[] | null;
  channels: string[];
}) {
  return (
    <form action={checkinsAction} className="st-card">
      <div className="st-head">
        <strong className="st-title">Check-ins</strong>
      </div>

      <div className="st-form">
        <div className="st-list">
          <label className="st-row">
            <span className="st-check-label">Daily: how are you feeling?</span>
            <input type="checkbox" name="daily" className="st-check" defaultChecked={daily} />
          </label>

          <label className="st-row">
            <span className="st-check-label">Weekly: what&apos;s done, what&apos;s next</span>
            <input type="checkbox" name="weekly" className="st-check" defaultChecked={weekly} />
          </label>
        </div>

        <label className="st-field">
          <span className="st-label">When should Ally reach out?</span>
          <span className="st-shell">
            {/* PM 2026-12-27: a suggested input so the expected format is
                clear - 24-hour HH:MM, e.g. 09:00 or 18:30. */}
            <input name="preferredTime" type="time" className="st-input" defaultValue={preferredTime ?? ""} placeholder="e.g. 09:00 am / 6:30 pm" aria-label="Preferred check-in time, 24-hour format, e.g. 09:00 or 18:30" />
          </span>
          <span className="st-help">
            24-hour time, e.g. 09:00 for 9 am or 18:30 for 6:30 pm. Leave this empty and Ally starts at weekends, then learns from when you reply.
          </span>
        </label>

        <label className="st-field">
          <span className="st-label">Which day should check-ins wait for?</span>
          {/* PM 2026-12-27: MULTI-select - the user can be notified on more
              than one day (e.g. Monday and Friday). Hold Ctrl/Cmd to pick
              several; none selected means any day. */}
          <span className="st-shell">
            <select
              name="preferredDay"
              className="st-select"
              multiple
              size={7}
              defaultValue={(preferredDay ?? []).map((d) => (d === "weekend" ? ["0", "6"] : [d])).flat()}
              aria-label="Preferred check-in days - select one or more"
            >
              <option value="1">Mondays</option>
              <option value="2">Tuesdays</option>
              <option value="3">Wednesdays</option>
              <option value="4">Thursdays</option>
              <option value="5">Fridays</option>
              <option value="6">Saturdays</option>
              <option value="0">Sundays</option>
            </select>
          </span>
          <span className="st-help">
            Pick one or more days (hold Ctrl/Cmd to select several) - e.g. Monday and Friday. None selected means any day. The day-30 / 60 / 90 check-in goes out on the first chosen day on or after the date.
          </span>
        </label>

        <fieldset className="st-list" style={{ border: "none", padding: 0, margin: 0 }}>
          <legend className="st-label" style={{ padding: 0 }}>How?</legend>
          {[["whatsapp", "WhatsApp"], ["email", "Email"], ["app", "In the app"]].map(([v, label]) => (
            <label key={v} className="st-row">
              <span className="st-check-label">
                {label}
                {v === "whatsapp" && (
                  <span className="st-row-muted"> (not connected yet)</span>
                )}
              </span>
              <input
                type="checkbox"
                name="channels"
                className="st-check"
                value={v}
                defaultChecked={channels.includes(v)}
                /* WhatsApp stays visible but DISABLED: the integration is not
                   connected yet, so the box cannot be ticked. */
                disabled={v === "whatsapp"}
                title={v === "whatsapp" ? "WhatsApp is not connected yet" : undefined}
              />
            </label>
          ))}
        </fieldset>

        <button type="submit" className="st-btn btn-slim-dark">Save</button>
      </div>

      <p className="st-foot">
        Reply &ldquo;stop&rdquo; to any check-in and that kind stops at once, with no follow-up. An
        ignored check-in is never resent.
      </p>
    </form>
  );
}
