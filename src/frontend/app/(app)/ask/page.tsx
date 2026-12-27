/* S8 - Ask, entry form.

   Reached from Home, or from the Plan screen’s "Ask locals instead".
   Once a question exists it gets its own URL at /ask/[requestId], because a
   request is the spine of the product and everything else hangs off its id. */

import { requireUser } from "@/lib/session";
import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { askAction } from "@/lib/actions";
import { SavingNote } from "@/components/SavingNote";
import { currentUser, profile, searchAreaId } from "@/lib/store";
import * as areas from "@/lib/areas";
import { AreaMultiSelect } from "@/components/AreaMultiSelect";

export default async function AskEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; area?: string; place?: string; error?: string; why?: string; q?: string }>;
}) {
  /* Identity is established HERE, not only in the layout: a layout and
     its page render concurrently, so the page must not read the store before
     it has said who it is reading for. */
  await requireUser();
  await areas.getAreas();

  const { mode, area, place, error, why, q } = await searchParams;
  const p = profile();
  /* The map view on this screen: the area the question is about, with the
     person's own pin at its centre (Google Maps when a browser key is set,
     the schematic otherwise). PM 2026-12-16: "earlier we used to show map
     view - why is it missing?" */
  const mapArea = areas.areaById(area ?? searchAreaId() ?? "") ?? areas.areasSnapshot()[0];

  /* Housing and the curation-item ask are the two that actually put the
     question in front of people; "Ask Ally" is answered by Ally itself, so
     promising to notify locals there would be untrue. */
  const notifiesLocals = mode === "housing" || mode === "ask_locals";

  const heading =
    mode === "company" ? "Find company"
    : mode === "housing" ? "Find a place"
    : mode === "ask_locals" ? "Ask the locals"
    : "Ask Ally";

  /* PM 2026-12-16: when the ask comes from a pick ("Ask locals instead" on
     D-Mart's page), the question is ABOUT that place - pre-fill for it. */
  const placeholder =
    place ? `Ask about ${place} - e.g. does it have what I need?`
    : mode === "company" ? "Someone to go to a café with on Saturday"
    : mode === "housing" ? "A 1 BHK near my office, furnished, up to ₹25,000"
    : mode === "ask_locals" ? "Is 4th Street safe at night?"
    : "Find a place, sort an errand, or build your routine";

  return (
    <div className="wrap mid">
      <BackLink />
      <h1 className="h1">{heading}</h1>

      {/* PM 2026-12-24: the AI local-need gate sends the question back here
          with ?error=public (answerable online - use the Home chat) or
          ?error=inappropriate, plus ?why= and the question in ?q= so the
          textbox keeps what they typed. */}
      {error && (
        <div role="alert" className={`notice notice-${error === "inappropriate" || error === "dating" ? "danger" : "warn"}`}>
          {why ? decodeURIComponent(why) : "That question wasn't sent to locals."}
        </div>
      )}

      <form action={askAction} className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <input type="hidden" name="mode" value={mode ?? ""} />

        <label className="field">
          What do you want?
          <textarea name="question" className="textarea" placeholder={placeholder} required defaultValue={q ? decodeURIComponent(q) : ""} />
          {/* PM 2026-12-26: the "About {place} - people in this area will see
              your question." line is removed - the placeholder already names
              the place, and the line below states the audience. */}
        </label>

        {/* PM 2026-12-16: an ask made FROM a pick (D-Mart etc.) needs NO area
            dropdown - the place fixes the area, and locals within 10 km of
            it are auto-selected. The dropdown only shows for a free ask. */}
        {place ? (
          <>
            <input type="hidden" name="areaId" value={area ?? searchAreaId()} />
            <input type="hidden" name="place" value={place} />
            <input type="hidden" name="radiusKm" value="10" />
            {/* PM 2026-12-26: the ONLY message below the textbox on a place
                ask, verbatim. */}
            <span className="muted" style={{ fontSize: 13 }}>
              Locals within 10 km are notified.
            </span>
          </>
        ) : area ? (
          /* PM 2026-12-16: a housing Ask-locals from an area row (Ashok
             Nagar) also fixes the area - no dropdown - and notifies only
             locals OF that area. */
          <>
            <input type="hidden" name="areaId" value={area} />
            <input type="hidden" name="areaOnly" value="1" />
            <span className="muted" style={{ fontSize: 13 }}>
              For {mapArea?.name ?? "this area"} - only locals of {mapArea?.name ?? "this area"} are
              asked.
            </span>
          </>
        ) : (
        <label className="field">
          Where should Ally look?
          {/* The person's chosen area - the one Home curates for - is
              what the question is about. Never a hard-coded default.
              PM 2026-12-24: MULTI-SELECT, max 5 areas (AreaMultiSelect
              enforces the cap; askAction caps it again server-side). */}
          <AreaMultiSelect
            options={areas.areasSnapshot().map((a) => ({ id: a.id, name: a.name }))}
            defaultSelected={area ?? searchAreaId() ?? undefined}
            disabled={areas.areasSnapshot().length === 0}
          />
          {areas.areasSnapshot().length === 0 && (
            <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              Ally couldn&apos;t load this city&apos;s areas just now, so it has nowhere to look
              yet. Try again in a moment - a question needs a place to be about.
            </span>
          )}
        </label>
        )}

        {/* PM 2026-12-24: the map view is removed from the UI; the
            geocoding/area backend (lib/areas, lib/map, /api endpoints and the
            YourPinMap component) stays intact. */}

        {/* PM 2026-12-07: "Why is budget by default populated here? There
            could be so many questions for which budget is not required ...
            Only in case of housing, budget is required, or maybe to find
            any cafes nearby or to find any eateries nearby."

            It was on every ask, including "Is 4th Street safe at night?",
            where there is nothing to spend. Budget RANKS PLACES - it is an
            input to the fit score - so it belongs where Ally is going to
            return places, and nowhere else. A question put to people has
            no price.

            It also asked for PAISE and showed the raw figure: ₹5,000 was
            rendered as "500000" in the box. Nobody budgets in paise. The
            box is rupees now and the conversion happens on the way in. */}
        {(mode === undefined || mode === "housing") && (
          <label className="field">
            Budget for this one
            <input
              name="budgetRupees"
              className="input"
              type="number"
              inputMode="numeric"
              min={0}
              /* PM 2026-12-08, verbatim: "The entered budget value is
                 valid. The invalid message must be prompted only if user
                 enters alphabets. special characters, decimal, negative
                 numbers etc"

                 There is NO step on this box any more. step={100} made
                 the browser call 89990 invalid ("The two nearest valid
                 values are 89900 and 90000" - the screenshot), but a
                 person's real budget is not a multiple of anything. With
                 no step, the browser's own defaults do exactly what the
                 PM asked: type="number" refuses alphabets and special
                 characters, the default step of 1 refuses decimals,
                 min={0} refuses negatives, and every whole rupee figure,
                 89990 included, is simply valid. */
              defaultValue={p.budgetDefaultMinor !== null ? Math.round(p.budgetDefaultMinor / 100) : ""}
            />
            <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>
              In rupees. Your usual is ₹{((p.budgetDefaultMinor ?? 0) / 100).toLocaleString("en-IN")}.
              A change here applies to this request only.
            </span>
          </label>
        )}

        {/* PM 2026-12-16: no anyone/men-only/women-only dropdown. A housing
            (or any local) question goes to ANYONE in the area - gender is not
            a filter this screen offers. The only choice is brokers, via
            the checkbox below; the server still defaults audience to
            "anyone" when the field is absent. */}
        {mode === "housing" && (
          <label style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 14 }}>
            <input type="checkbox" name="includeBrokers" style={{ width: 20, height: 20, accentColor: "var(--accent-deep)" }} />
            Select brokers (always labelled)
          </label>
        )}

        {/* PM 2026-12-27: "when Ask is clicked, nothing happens for a few
            seconds before the user is navigated to the Query screen".
            askAction vets the question with a model, resolves the area and
            notifies the locals before it redirects, so the wait is real -
            what was missing was saying so. The same card every other wait
            in the app uses, and it NAMES the area whose locals are being
            told, because that is the thing taking the time. */}
        <SavingNote
          heading={
            notifiesLocals
              ? `Please wait while we notify locals of ${mapArea?.name ?? "this area"} of your query.`
              : "Please wait while we send your question."
          }
          sub={null}
        />
        <button type="submit" className="btn">Ask</button>
      </form>

      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
        Ally answers from maps data and checked city content, and names its source every time. When a
        question needs local judgement, such as whether somewhere is safe, it doesn&apos;t answer at
        all: it offers you people who live there.
      </p>
    </div>
  );
}
