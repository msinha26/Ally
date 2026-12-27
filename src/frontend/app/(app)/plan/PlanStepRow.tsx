"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import { planDeleteStepAction, planMoveStepAction, planStepAction, planTargetDateAction } from "@/lib/actions";

export interface Step {
  id: string;
  group: string;
  title: string;
  custom: boolean;
  status: "todo" | "done" | "skipped" | "not_relevant";
  /** The person's own "done by" date, or null. Never Ally's. */
  targetDate: string | null;
  /** When the step entered the plan (a custom step's creation; Ally's steps
   *  show the day their content was checked). */
  createdAt: string | null;
  /** When the person slid the row to done, or null. */
  completedAt: string | null;
  hint: string | null;
  reorderNote: string | null;
  bodyMd: string;
  phoneNumbers: string[];
  officialLinks: Array<{ label: string; url: string }>;
  source: { name: string; lastCheckedAt: string; stale: boolean };
  ownerName: string;
}

/* "not_relevant" is still in the type, because rows already hold it, but
   nothing writes it any more: a step is Done or Skipped (item 16). */
const STATUS_TEXT: Record<Step["status"], string> = {
  todo: "To do",
  done: "Done",
  skipped: "Skipped",
  not_relevant: "Skipped",
};

/* PM 2026-12-26: "9 Jun 2026" - the YEAR is always shown, and every date on
   the plan spells the same "Day Month Year" (the "by" date included). */
const FMT_DMY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
});
function dayMonth(iso: string): string {
  const d = new Date(`${iso}T09:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return iso;
  return FMT_DMY.format(d);
}

/** The moment a step was slid done: the date AND the time, because that is
 *  what the person is being told - "Done by {date time when user marked todo
 *  to done}" (PM 2026-12-27). Full ISO in, local reading out. */
function dayMonthTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${FMT_DMY.format(d)}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
/** A Date as a local yyyy-mm-dd, the shape a date input's min/max speak. */
function localIso(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
/** The "done by" window: today at the earliest, six months out at the
    latest. The store enforces the same range on the posted form. */
function dateWindow(): { min: string; max: string } {
  const today = new Date();
  const max = new Date(today);
  max.setMonth(max.getMonth() + 6);
  return { min: localIso(today), max: localIso(max) };
}

export function PlanStepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false);
  /* True while the editor is just opening: the caret is forced to the end
     of the text; the first keystroke or click hands it to the person. */
  const caretAtEnd = useRef(true);
  /* PM 2026-12-24: taps on this row must feel instant. The done-toggle and
     the x apply their change OPTIMISTICALLY (the row flips / disappears at
     once) while the server action runs in a transition; when the
     revalidation lands the real props replace the optimistic ones. */
  const [, startTransition] = useTransition();
  const [removed, applyRemoved] = useOptimistic(false, (_s, _v: true) => true);
  const [doneOverride, applyDone] = useOptimistic<boolean | null, boolean>(null, (_, v) => v);
  /* PM 2026-12-27: "when user deletes all the done to-do tasks, the coloured
     portion of the top milestone line must be uncoloured immediately. It
     takes time."

     It did arrive - late. The ROW is optimistic (above), so it vanishes on
     the tap, but PlanHeader is a plain function of the server's done/total
     /cats, so the bar could not move until planDeleteStepAction had awaited
     its writes and revalidated three paths - and that price is paid once
     PER deleted item. Rows gone, bar still coloured.

     The header is a SIBLING, not a child, and the page between them is a
     server component - so they are told the same way the filter pill is
     already told (ally:plan-filter above): a window event. The row says
     what it just did, and withdraws it when the action settles, so a
     failed delete takes its own guess back with it rather than leaving
     the bar wrong. */
  const progress = useRef(0);
  function signalProgress(doneDelta: number, totalDelta: number): number {
    const id = (progress.current += 1);
    window.dispatchEvent(new CustomEvent("ally:plan-progress", {
      detail: { id, group: step.group, done: doneDelta, total: totalDelta },
    }));
    return id;
  }
  function releaseProgress(id: number): void {
    window.dispatchEvent(new CustomEvent("ally:plan-progress", { detail: { id, release: true } }));
  }
  const isDone = doneOverride ?? step.status === "done";
  const addedOn = (step.createdAt ?? step.source.lastCheckedAt).slice(0, 10);
  /* PM 2026-12-16: any plan item can be DRAGGED onto any section. The grip
     handle arms the row's draggable flag on press; the drag itself is the
     row, so the whole card travels. dragEnd and a plain mouseup both
     disarm it, so clicking the handle without dragging changes nothing. */
  const rowRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  /* Optimistically removed: the row is gone from the screen the moment the
     x is tapped; the server action confirms it in the background. */
  if (removed) return null;
  const { min: minDate, max: maxDate } = dateWindow();
  const armDrag = () => { if (rowRef.current) rowRef.current.draggable = true; };
  const disarmDrag = () => { if (rowRef.current) rowRef.current.draggable = false; };

  /* PM 2026-12-16: a row is also a DROP TARGET - dropping another item ON a
     row lands it just ABOVE this row (drag up/down within the same section
     or into another). The row's drop stops propagation so the section's
     append-at-end handler does not also fire. */
  async function dropOnRow(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes("text/plan-step")) return;
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const stepId = e.dataTransfer.getData("text/plan-step") || e.dataTransfer.getData("text/plain");
    if (!stepId || stepId === step.id) return;
    const fd = new FormData();
    fd.set("stepId", stepId);
    fd.set("group", step.group);
    fd.set("beforeStepId", step.id);
    await planMoveStepAction(fd);
  }

  return (
    <div
      ref={rowRef}
      /* THE SAME SURFACE AS THE GETTING-AROUND CARD (PM 2026-12-21:
         "Include colors the way it is in getting around card, in the to
         do item card") - one warm off-white, one hairline, one soft
         shadow, whether the card is something to do or something to
         read. `data-done` is what the All / To do / Done filter reads;
         it hides in CSS, so a row is never unmounted and a half-typed
         date survives a change of filter. */
      className="pl-card pl-item"
      data-done={isDone ? "true" : "false"}
      style={{
        padding: 0,
        /* The open card keeps the same quiet hairline as every other card -
           the dark focus border lives on the title input, as in the
           reference. */
        ...(over ? { outline: "2px dashed var(--accent)", outlineOffset: 2 } : {}),
      }}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plan-step", step.id);
        e.dataTransfer.setData("text/plain", step.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragEnd={disarmDrag}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/plan-step")) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={dropOnRow}
    >
      <div style={{ display: "flex", alignItems: "stretch" }}>
        {/* The drag grip: arms the row's draggable on press. Not a submit -
            type="button" keeps it out of every form on the row. */}
        <button
          type="button"
          aria-label={`Drag ${step.title} to another section`}
          title="Drag to move this item"
          onMouseDown={armDrag}
          onMouseUp={disarmDrag}
          style={{
            width: 30, display: "flex", alignItems: "center", justifyContent: "center",
            background: "none", border: "none", borderRight: "1px solid var(--border)",
            color: "var(--ink-muted)", cursor: "grab", fontSize: 14, padding: 0,
            flex: "0 0 auto", touchAction: "none",
          }}
        >
          ⠿
        </button>

        {/* PM 2026-12-22: this toggle is a DIV, not a <button> - the open
            editor's title input is nested inside it, and a real button
            natively "clicks" on a spacebar press, collapsing the card
            while the person types a space in the task name. As a div,
            Enter/Space toggle only when the div ITSELF is focused; keys
            from the nested input are ignored. */}
        <div
          role="button"
          tabIndex={0}
          title={isDone ? undefined : "Slide the switch right to mark this done - once done, it can't be undone"}
          onClick={() => {
            caretAtEnd.current = true;
            setOpen((v) => !v);
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              caretAtEnd.current = true;
              setOpen((v) => !v);
            }
          }}
          aria-expanded={open}
          style={{
            flex: 1, minWidth: 0, display: "flex", alignItems: "center",
            font: "inherit", fontSize: 14, color: "var(--ink)", background: "none", border: "none",
            padding: "12px 14px", minHeight: 48, cursor: "pointer", textAlign: "left", gap: 12,
          }}
        >
          <span style={{ minWidth: 0, flex: 1 }}>
            {/* PM 2026-12-17: the task name is edited IN PLACE - when the row
                is open the title becomes an input (cursor at the last
                character, Enter saves); there is no separate rename box.
                The input submits the hidden form below via its form attr. */}
            {/* PM 2026-12-17: the cursor must sit AFTER the last
                character when the editor opens - set in the ref callback
                (autoFocus alone leaves it at the start in some browsers). */}
            {open && !isDone ? (
              <span style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                <span aria-hidden="true" style={{ color: "var(--ink-muted)", fontSize: 14 }}>→</span>
              {/* PM 2026-12-26: Enter in the title submits the card's ONE
                  save form, so the name AND the date save together -
                  a todo that is not done must always be editable. */}
              <input
                form={`save-${step.id}`}
                id={`title-${step.id}`}
                name="title"
                defaultValue={step.title}
                required
                maxLength={80}
                aria-label={`Rename ${step.title}`}
                ref={(el) => {
                  if (el) {
                    el.focus();
                    /* PM 2026-12-17: the cursor MUST ALWAYS be after the
                       last character when the editor opens. Set once now
                       and once more after the next paint - some browsers
                       reset the selection after the ref callback returns. */
                    const toEnd = () => el.setSelectionRange(el.value.length, el.value.length);
                    toEnd();
                    requestAnimationFrame(toEnd);
                  }
                }}
                onFocus={(e) => {
                  /* A focus that arrives while the editor is just opening
                     still puts the caret at the end; once the person has
                     typed or clicked, the caret is theirs. */
                  if (caretAtEnd.current) {
                    const el = e.currentTarget;
                    el.setSelectionRange(el.value.length, el.value.length);
                  }
                }}
                onKeyDown={(e) => {
                  /* The input sits inside the row's toggle (a div): a
                     spacebar press must not bubble up and toggle the card
                     closed while the person types a multi-word name. */
                  e.stopPropagation();
                  caretAtEnd.current = false;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                onKeyUp={(e) => { e.stopPropagation(); }}
                onClick={(e) => {
                  caretAtEnd.current = false;
                  e.stopPropagation();
                }}
                style={{
                  display: "block", width: "100%", fontFamily: "var(--font-head)",
                  fontSize: 14, fontWeight: 700, color: "var(--ink)",
                  padding: "10px 12px", borderRadius: 12, border: "1px solid var(--ink)",
                  background: "#fff",
                }}
              />
              </span>
            ) : (
              <strong
                style={{
                  display: "block", fontFamily: "var(--font-head)",
                  color: isDone ? "var(--ink-muted)" : "var(--ink)",
                }}
              >
                {step.title}
              </strong>
            )}
            {/* Every row carries its own dates: when it was added, when the
                person wants it done by, and when it was slid done. */}
            <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>
              Added {dayMonth(addedOn)}
              {/* PM 2026-12-26: the "by" date stays on the row even once
                  done - switching to the Done tab and back must never make
                  it read as the done date. */}
              {step.targetDate && <> · by {dayMonth(step.targetDate)}</>}
              {isDone && step.completedAt && <> · done {dayMonth(step.completedAt.slice(0, 10))}</>}
            </span>
            {/* PM 2026-12-17: the "done is final" sentence is REMOVED from the
                row - the toggle's tooltip still says it on hover. */}
            {step.hint && !isDone && (
              <span style={{ display: "block", fontSize: 12, color: "var(--warn-ink)" }}>{step.hint}</span>
            )}
          </span>
        </div>

        {/* PM 2026-12-16: the done / not-done toggle sits at the RIGHT side of
            the row, and the status text ("Done" / "To do") sits just BELOW
            it. DONE IS FINAL - once slid right the switch locks (the store
            refuses the slide-back too); to repeat the item the person adds
            a new one. */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, padding: "0 12px", borderLeft: "1px solid var(--border)" }}>
          <form
            action={(fd) => {
              applyDone(!isDone);
              /* The count moves with the switch, not with the round trip. */
              const id = signalProgress(isDone ? -1 : 1, 0);
              startTransition(async () => {
                try { await planStepAction(fd); } finally { releaseProgress(id); }
              });
            }}
            onClick={(e) => e.stopPropagation()}
            style={{ display: "flex", alignItems: "center" }}
          >
            <input type="hidden" name="stepId" value={step.id} />
            <input type="hidden" name="status" value={isDone ? "todo" : "done"} />
            <button
              type="submit"
              role="switch"
              aria-checked={isDone}
              disabled={isDone}
              aria-label={isDone ? `"${step.title}" is done - done is final` : `Mark "${step.title}" as done`}
              title={isDone
                ? "Slide to mark done. Once done, it can't be reset to undone"
                : "Slide to mark done. Once done, it can't be reset to undone"}
              style={{
                position: "relative", width: 52, height: 28, borderRadius: 999, flex: "0 0 auto",
                border: "1px solid " + (isDone ? "var(--done-line)" : "var(--border)"),
                background: isDone ? "var(--done-line)" : "var(--accent-soft)",
                cursor: isDone ? "default" : "pointer", padding: 0, transition: "background 120ms ease",
                opacity: isDone ? 0.85 : 1,
              }}
            >
              <span
                style={{
                  position: "absolute", top: 2, left: isDone ? 22 : 2, width: 18, height: 18,
                  borderRadius: "50%", background: "#fff", boxShadow: "0 1px 2px rgba(0,0,0,.25)",
                  transition: "left 120ms ease",
                }}
              />
            </button>
          </form>
          <span style={{ fontSize: 12, color: isDone ? "var(--safe-ink)" : "var(--ink-muted)", whiteSpace: "nowrap" }}>
            {STATUS_TEXT[step.status]}
          </span>
        </div>

        {/* PM rule 2026-12-09, verbatim: "Show a small 'x' clicking which
            user can delete the suggested to do item." A small x sits at the
            right edge of every to do row, next to the status; one tap and
            the item is gone from the plan. It is its own button OUTSIDE the
            row's toggle (a button cannot nest in a button), so the x deletes
            and never expands, and the expand area between the title and the
            x still toggles the card. */}
        <form
          action={(fd) => {
            applyRemoved(true);
            /* Deleting a DONE item takes one off both sides of "x of y
               done"; deleting a to-do takes one off the total only. */
            const id = signalProgress(isDone ? -1 : 0, -1);
            startTransition(async () => {
              try { await planDeleteStepAction(fd); } finally { releaseProgress(id); }
            });
          }}
          onClick={(e) => e.stopPropagation()}
          style={{ display: "flex" }}
        >
          <input type="hidden" name="stepId" value={step.id} />
          <button
            type="submit"
            aria-label={`Delete ${step.title}`}
            title="Remove this to do"
            style={{
              width: 34, minHeight: 48, fontSize: 15, lineHeight: 1, color: "var(--ink-muted)",
              background: "none", border: "none", borderLeft: "1px solid var(--border)",
              cursor: "pointer", padding: "0 12px", fontFamily: "inherit",
            }}
          >
            ✕
          </button>
        </form>
      </div>

      {open && (
        <div style={{ padding: "0 14px 14px", display: "flex", flexDirection: "column", gap: 10, fontSize: 13, lineHeight: 1.6 }}>
          <span>{step.bodyMd}</span>

          {step.phoneNumbers.length > 0 && (
            <span>
              <strong>Who to call: </strong>
              {step.phoneNumbers.map((n, i) => (
                <span key={n}>
                  {i > 0 && ", "}
                  <a href={`tel:${n.replace(/[^\d+]/g, "")}`}>{n}</a>
                </span>
              ))}
            </span>
          )}

          {step.officialLinks.length > 0 && (
            <span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {step.officialLinks.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.label}</a>
              ))}
            </span>
          )}

          {/* PM 2026-12-17: the generic "Source: ... last checked ... Kept
              by ..." line is REMOVED from every to-do item - it is the same
              provenance text on every row and adds nothing the person acts
              on. */}

          {/* PM rule 2026-12-09, verbatim: "Remove this section" (screenshot:
              the yellow "This may be out of date. It is past its review
              date and has been flagged to Content team." warning under the
              Source line). The stale warning box is gone from the card: the
              source line above still says where a step came from and when
              it was last checked (R-20), and the review machinery behind the
              scenes keeps its stale flag untouched - only the on-screen
              warning section is removed. */}

          {/* Set or change the date YOU want this done by (PM
              2026-12-07). Optional, and clearing it is submitting an
              empty box. */}
          {/* PM 2026-12-17: a DONE step is locked - the date cannot be edited
              or saved any more; it shows as plain text. */}
          {isDone ? (
            <span className="muted" style={{ fontSize: 12 }}>
              {/* PM 2026-12-27: "suppose the user created a to-do, he did
                  not open it, he just marked it to done. Then when he opens
                  it, the done by will have the date and time at which the
                  user moved it to done."

                  This read step.targetDate - the date the person had
                  chosen to do it BY, which is a different fact and one
                  they will usually never have set. A to-do created, never
                  opened and slid straight to done therefore showed
                  "Done by -", with the one date Ally actually knows
                  sitting unused in completedAt.

                  completedAt first, with its time, because that is what
                  "done by" is asking. targetDate stays as the fallback for
                  a row finished before completedAt was recorded - never
                  invented, and "-" when neither is known. */}
              Done by {step.completedAt
                ? dayMonthTime(step.completedAt)
                : step.targetDate ? dayMonth(step.targetDate) : "-"}
            </span>
          ) : (
          <form
            id={`save-${step.id}`}
            action={planTargetDateAction}
            style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}
            onSubmit={(e) => {
              /* One Save saves the whole card: the edited title rides along
                 with the date (the action renames when it is non-empty).
                 The card COLLAPSES on save - the row's own input only, so
                 saving this card can never read or write another card's. */
              const t = document.getElementById(`title-${step.id}`) as HTMLInputElement | null;
              const h = e.currentTarget.elements.namedItem("title") as HTMLInputElement | null;
              if (t && h) h.value = t.value;
              setOpen(false);
            }}
          >
            <input type="hidden" name="stepId" value={step.id} />
            <input type="hidden" name="title" defaultValue="" />
            <label style={{ fontSize: 12, color: "var(--ink-muted)", flex: 1, minWidth: 150 }}>
              Done by (optional)
              <input
                name="targetDate" type="date" defaultValue={step.targetDate ?? ""}
                min={minDate} max={maxDate}
                style={{ display: "block", width: "100%", marginTop: 4, fontSize: 13, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)" }}
              />
            </label>
            <button type="submit" className="btn2 btn-slim-dark" style={{ fontSize: 12.5 }}>
              Save
            </button>
          </form>
          )}
        </div>
      )}
    </div>
  );
}
