/* The milestone bar's arithmetic, as a pure function.
 *
 * PM 2026-12-27: "when user deletes all the done to-do tasks, then the
 * coloured portion of the top milestone line must be uncoloured
 * immediately. It was working yesterday."
 *
 * The rows on the plan screen are optimistic - a tap removes the row at
 * once - but PlanHeader is a plain function of the SERVER's done/total/cats,
 * so the bar could not move until planDeleteStepAction had awaited its
 * writes and revalidated three paths, and that is paid once per deleted
 * item. Rows gone, bar still lit.
 *
 * So each row announces what it just did (ally:plan-progress) and withdraws
 * it when its action settles. This is the sum. It lives here, outside the
 * component, because it is the part that can be wrong in a way a person
 * would see - "-1 of 3 done" - and it should be testable on its own. */

export interface PlanCat { group: string; label: string; done: number; total: number }

/** One optimistic change a row has made but the server has not confirmed. */
export interface PlanDelta { group: string; done: number; total: number }

export interface PlanProgress { done: number; total: number; cats: PlanCat[] }

/** The server's counts plus everything still in flight.
 *
 *  Clamped on both sides: a count may never read "-1 of 3 done" while two
 *  taps are in flight, and done may never exceed total. */
export function applyPendingProgress(
  server: PlanProgress,
  pending: Iterable<PlanDelta>,
): PlanProgress {
  const all = [...pending];
  const sum = (pick: (d: PlanDelta) => number, within?: string) =>
    all.reduce((n, d) => (within && d.group !== within ? n : n + pick(d)), 0);

  const total = Math.max(0, server.total + sum((d) => d.total));
  const done = Math.min(total, Math.max(0, server.done + sum((d) => d.done)));
  const cats = server.cats.map((c) => {
    const t = Math.max(0, c.total + sum((d) => d.total, c.group));
    return { ...c, total: t, done: Math.min(t, Math.max(0, c.done + sum((d) => d.done, c.group))) };
  });
  return { done, total, cats };
}

/** How full one segment is drawn, as a CSS width. A category with nothing
 *  in it is empty, never full - 0/0 is not "all done". */
export function segmentWidth(cat: { done: number; total: number }): string {
  return cat.total > 0 ? `${Math.round((cat.done / cat.total) * 100)}%` : "0%";
}
