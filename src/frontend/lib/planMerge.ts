/* MERGING A PERSISTED PLAN STEP WITH THE ONE THIS PROCESS ALREADY HOLDS.
 *
 * PM 2026-12-28: "the 'Select the area to stay' to-do ... when it is crossed
 * out by the user and the user goes to any other tab and then comes back to
 * this plan tab, sometimes this to-do reappears."
 *
 * "Sometimes" is the tell: it depends which lambda serves the next request.
 * Hydration merged plan steps INSERT-ONLY -
 *
 *     for (const s of steps) if (!d.planSteps.find(x => x.id === s.id)) push(s)
 *
 * - so a process that already held the step threw the database row away.
 * Cross it out on one lambda, come back on another that still has it as
 * live, and the crossed-out item is back. The same skip is why Home could
 * say "0 of 1" while the plan screen said "1 of 1 done".
 *
 * WHY THIS NEEDS NO updated_at COLUMN. Both facts are one-way:
 *
 *   - a removal is permanent (removePlanStep only ever SETS removedAt; the
 *     row is kept so provisioning cannot re-seed the item), and
 *   - done is final - setPlanStep refuses to move a step out of "done",
 *     and the UI says so on hover.
 *
 * So "if either side says removed, it is removed; if either says done, it
 * is done" is not a guess about which write was newer - it is the rule.
 * Nothing here can resurrect a step or un-finish one.
 *
 * Fields that genuinely move both ways - position, renamedTitle,
 * targetDate - are NOT merged: the in-process value still wins, because
 * without a per-row timestamp there is no honest way to tell which write
 * came last, and inventing an answer is worse than keeping the one the
 * person is looking at.
 */

export interface MergeableStep {
  id: string;
  status: string;
  removedAt?: string | null;
  completedAt?: string | null;
}

/** The in-process step, corrected by anything one-way the database knows. */
export function mergePersistedStep<T extends MergeableStep>(mine: T, theirs: MergeableStep): T {
  const out: T = { ...mine };

  /* A removal is permanent. If either side saw it, it happened - and the
     EARLIER moment is the true one when both did. */
  const removed = [mine.removedAt, theirs.removedAt].filter(Boolean) as string[];
  if (removed.length > 0) out.removedAt = removed.sort()[0];

  /* Done is final (setPlanStep refuses to move a step back out of it). */
  if (mine.status === "done" || theirs.status === "done") {
    out.status = "done";
    const done = [mine.completedAt, theirs.completedAt].filter(Boolean) as string[];
    if (done.length > 0) out.completedAt = done.sort()[0];
  }
  return out;
}

/** Merge a whole persisted list into the one this process holds. Rows this
 *  process has never seen are added; rows it has are corrected in place. */
export function mergePersistedSteps<T extends MergeableStep>(
  mine: readonly T[],
  theirs: readonly T[],
): T[] {
  const out = [...mine];
  for (const t of theirs) {
    const i = out.findIndex((x) => x.id === t.id);
    if (i === -1) out.push(t as unknown as T);
    else out[i] = mergePersistedStep(out[i]!, t);
  }
  return out;
}
