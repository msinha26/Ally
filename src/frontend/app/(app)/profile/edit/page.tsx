/* Edit your details - the Profile tab's own edit screen.

   NAME and GENDER are deliberately not here: the name is what the ID
   verification check confirms (the document outranks a typed field, and
   a pass updates the profile's name from the ID by default), and gender
   is the private attribute asked once. Everything else is the person's
   to change, any time, without asking anyone.

   Each field starts from what the profile already holds. Values are
   validated server-side against the same lists the pickers show; a bad
   value is dropped, not coerced. */

import Link from "next/link";
import { requireUser } from "@/lib/session";
import { meView, profile } from "@/lib/store";
import * as areasModule from "@/lib/areas";
import { MOVE_FROM_CITIES } from "@/lib/onboarding";
import { saveProfileDetailsAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

/** One <select> with the states as groups and their cities inside: the
    city AND the state are both picked, in one control, with no client
    JS. What it stores is the one shape "City, State". */
function PlaceSelect({ name, label, value }: { name: string; label: string; value: string }) {
  const byState = new Map<string, string[]>();
  for (const c of MOVE_FROM_CITIES) {
    const list = byState.get(c.state) ?? [];
    list.push(`${c.city}, ${c.state}`);
    byState.set(c.state, list);
  }
  /* The onboarding place picker offers the merged registry + baseline
     city list and even a typed town, so a stored "City, State" may name
     a city this registry does not hold. With no matching <option> the
     select falls back to "Not set yet" and the onboarding answer looks
     lost; the value gets an option of its own so it stays selected -
     and is saved back unchanged when the person does not touch it. */
  const known = new Set([...byState.values()].flat());
  const hasOwnOption = value === "" || known.has(value);
  return (
    <label className="field">
      {label}
      <select name={name} className="input" defaultValue={value}>
        <option value="">Not set yet</option>
        {!hasOwnOption && <option value={value}>{value}</option>}
        {[...byState.entries()].map(([state, cities]) => (
          <optgroup key={state} label={state}>
            {cities.map((o) => <option key={o} value={o}>{o}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export default async function ProfileEditPage() {
  await requireUser();
  await areasModule.getAreas();

  const m = meView();
  const p = profile();

  return (
    <div className="wrap narrow" style={{ gap: 16 }}>
      <Link href="/profile" className="back">← Profile</Link>
      <h1 className="h1" style={{ fontSize: 26 }}>Edit your details</h1>

      <form action={saveProfileDetailsAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="field">
          Profession
          <input name="profession" className="input" defaultValue={p.profession ?? ""} placeholder="For example: I work as an accountant" />
        </label>

        <PlaceSelect name="movedFrom" label="Moved from" value={p.movedFrom ?? ""} />
        <PlaceSelect name="nativePlace" label="Native place" value={p.nativePlace ?? ""} />

        <label className="field">
          Weekends
          <input name="weekends" className="input" defaultValue={p.weekends ?? ""} placeholder="How your weekends usually look" />
        </label>

        <label className="field">
          Passion
          <input name="passion" className="input" defaultValue={p.passion ?? ""} placeholder="What you lose track of time doing" />
        </label>

        <label className="field">
          Goals and aspirations
          <input name="goals" className="input" defaultValue={p.goals ?? ""} placeholder="What would make this stay a good one" />
        </label>

        <label className="field">
          Eating preferences
          <input
            name="eatingPreferences"
            className="input"
            defaultValue={p.eatingPreferences ? p.eatingPreferences.split(" | ").join(", ") : ""}
            placeholder="For example: Veg only, South Indian"
          />
          <span className="muted" style={{ fontSize: 12 }}>Comma separated; shown on your profile as you pick them.</span>
        </label>

        <label className="field">
          Usual spend (₹, at a time)
          <input
            name="spendRupees"
            className="input"
            inputMode="numeric"
            defaultValue={m.basics.budgetMinor !== null ? String(Math.round(m.basics.budgetMinor / 100)) : ""}
            placeholder="For example: 400"
          />
        </label>

        <label className="field">
          Your area
          <select name="homeAreaName" className="input" defaultValue={m.basics.areaName ?? ""}>
            <option value="">Not sure yet</option>
            {areasModule.areasSnapshot().map((a) => <option key={a.id} value={a.name}>{a.name}</option>)}
          </select>
        </label>

        <label className="field">
          Office or college
          <select name="anchorAreaName" className="input" defaultValue={m.basics.anchorName ?? ""}>
            <option value="">Not set</option>
            {areasModule.areasSnapshot().map((a) => <option key={a.id} value={a.name}>{a.name}</option>)}
          </select>
        </label>

        <label className="field">
          Never suggest
          <input
            name="neverSuggest"
            className="input"
            defaultValue={m.absoluteNos.join(", ")}
            placeholder="For example: malls, crowded bars"
          />
          {/* The person gets the behaviour, not the rule number: the (R-13)
              tag was design-doc jargon on a screen. */}
          <span className="muted" style={{ fontSize: 12 }}>
            A hard filter: anything here never reaches a suggestion.
          </span>
        </label>

        <button type="submit" className="btn btn-slim-dark">Save</button>

        <span className="muted" style={{ fontSize: 12 }}>
          Your name and gender are not on this screen. Your name is what your ID says: verify your
          ID on Settings and the check updates it from the document. Your gender is kept for
          matching, and reaches your summaries only if your own words say it.
        </span>
      </form>

      {/* What "How Ally sees you" says is edited where it is shown: the
          person fixes a wrong word by typing over it, on the Profile tab
          the same way as the review screen. */}
      <span className="muted" style={{ fontSize: 12 }}>
        How Ally sees you is edited right on the Profile tab, the same way as the review screen:
        type over the words that aren&apos;t you.
      </span>
    </div>
  );
}
