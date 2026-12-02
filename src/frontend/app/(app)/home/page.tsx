/* S7 — Home, and S3 — Home before onboarding (Journeys 2, 5, 6, 14)

   LAYOUT

   Left, under the Ask bar: Curated for you, one vertical rail with two panes.
   Essentials is what you need to function here. Based on what you told us is
   the personalised half, and it says so, because a suggestion is only worth
   anything if you can see why it is being made.

   Right: your plan progress, then your last question, then your history. The
   right rail is "where am I up to", the left is "what should I do now".

   At 860px and below the two columns become one, in that order: ask, curated,
   then the progress rail. What you do now comes before where you are up to on
   a phone.

   Ask lives HERE, not in a tab of its own: asking is the most common action
   (PRD 7.1). */

import Link from "next/link";
import {
  currentUser, dayCount, essentials, forYou, greeting, isLiked, meView, myRequests,
  notifiedFor, planView, profile, searchAreaId, seed,
} from "@/lib/store";
import { PickCard } from "@/components/Trust";
import { Empty } from "@/components/States";
import { ConnectPrompt } from "@/components/Connections";
import { AreaSelect } from "@/components/AreaSelect";
import { AskBar } from "./AskBar";
import { AskLocalsAboutList } from "./AskLocalsAboutList";

/* This route reads live application state, so it is rendered per request. */
export const dynamic = "force-dynamic";

export default function HomePage() {
  const me = currentUser();
  const p = profile();
  const v = meView().verification;
  const day = dayCount();
  const plan = planView();

  const requests = myRequests().filter(
    (r) => !r.id.startsWith("r-foryou") && !r.id.startsWith("r-essentials"),
  );
  const latest = requests[0];
  const history = requests.slice(latest ? 1 : 0, 7);

  const picks = forYou();
  const basics = essentials();

  const areaName = seed.areaById(searchAreaId())?.name ?? "your area";
  const planPct = Math.round((plan.progress.done / Math.max(1, plan.progress.total)) * 100);

  return (
    <div className="wrap">
      <div className="row">
        <div>
          <h1 className="h1">{greeting()}</h1>
          <p style={{ margin: "4px 0 0", fontSize: 14 }} className="muted">
            Day {day} in {seed.cities[0].name}
          </p>
        </div>
        <Link
          href="/me"
          aria-label="Me"
          className="show-sm avatar"
          style={{ width: 44, height: 44, textDecoration: "none", fontSize: 15 }}
        >
          {me.initials}
        </Link>
      </div>

      {/* The verification item blinks until done, and blocks nothing
          (Journey 1 step 4). Under reduced motion it is a static badge. */}
      {v.state !== "verified" && (
        <Link
          href="/verify"
          className="card flat blink"
          style={{
            display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12,
            textDecoration: "none", color: "var(--ink)", borderColor: "var(--accent)",
          }}
        >
          <span style={{ fontSize: 14 }}>
            <strong style={{ display: "block", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
              Your verification isn&apos;t done yet
            </strong>
            <span className="muted" style={{ fontSize: 13 }}>
              Upload a government photo ID, such as Aadhaar. {v.daysLeft} of 14 days left.
            </span>
          </span>
          <span className="pill pill-warn">Verify</span>
        </Link>
      )}

      {/* Ally can't check in until it has a channel. Same pattern as the
          verification item, and it blocks nothing either. */}
      <ConnectPrompt missing={meView().missingConnections} />

      <AskBar />

      <div className="cols">
        {/* ═══════════════ LEFT: curated for you ═══════════════ */}
        <section className="col" aria-labelledby="curated-heading">
          <div className="row" style={{ alignItems: "baseline" }}>
            <h2 id="curated-heading" className="h2" style={{ fontSize: 19 }}>Curated for you</h2>
            {/* Not a label: the control. Changing it re-measures both panes
                and sets the area the next question searches (item 5). */}
            <span className="muted" style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}>
              near
              <AreaSelect
                areas={seed.areas.map((a) => ({ id: a.id, name: a.name }))}
                current={searchAreaId()}
                homeAreaId={me.homeAreaId}
              />
            </span>
          </div>

          {/* ---- pane 1: essentials ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2" style={{ fontSize: 15 }}>Essentials</strong>
              <span className="muted" style={{ fontSize: 12 }}>what you need to function here</span>
            </div>

            {basics.length === 0 ? (
              <Empty
                title="Nothing nearby that fits yet"
                body="Ally couldn't find the basics close to you."
                action={{ label: "Ask locals", href: "/ask?mode=ask_locals" }}
              />
            ) : (
              basics.slice(0, 4).map((pk) => (
                <PickCard
                  key={pk.id}
                  pickId={pk.id}
                  liked={isLiked(pk.id)}
                  href={`/picks/${pk.placeId}`}
                  name={pk.name}
                  distanceM={pk.distanceM}
                  travelTimeS={pk.travelTimeS}
                  reason={pk.reason}
                  source={pk.source}
                  safetyFlag={pk.safetyFlag}
                  saved={pk.saved}
                />
              ))
            )}

            <AskLocalsAboutList
              question={`Questions about the essentials near ${areaName}`}
            />
          </div>

          {/* ---- pane 2: the personalised half, and it says why ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2" style={{ fontSize: 15 }}>Based on what you told us</strong>
              <Link href="/me" style={{ fontSize: 12 }}>What Ally knows</Link>
            </div>

            <PersonalisationLine />

            {picks.length === 0 ? (
              <Empty
                title="Nothing here fits you yet"
                body="Rather than show you something that doesn't, Ally would ask people who live here."
                action={{ label: "Ask locals", href: "/ask?mode=ask_locals" }}
              />
            ) : (
              picks.map((pk) => (
                <PickCard
                  key={pk.id}
                  pickId={pk.id}
                  liked={isLiked(pk.id)}
                  href={`/picks/${pk.placeId}`}
                  name={pk.name}
                  distanceM={pk.distanceM}
                  travelTimeS={pk.travelTimeS}
                  reason={pk.reason}
                  source={pk.source}
                  safetyFlag={pk.safetyFlag}
                  saved={pk.saved}
                />
              ))
            )}

            <AskLocalsAboutList
              question={`Questions about these suggestions near ${areaName}`}
            />
          </div>

          {/* ---- housing, only while they are looking ---- */}
          {!p.hasPlace && p.stayLength !== "short" && (
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong className="h2" style={{ fontSize: 15 }}>Looking for a place?</strong>
              <span className="meta">
                Areas near your office in {seed.areaById(me.anchorAreaId ?? "")?.name}
              </span>
              {["HSR Layout", "Koramangala", "Jayanagar"].map((a) => (
                <div key={a} className="row" style={{ fontSize: 14 }}>
                  <span>{a}</span>
                  <Link href="/ask?mode=housing" style={{ fontSize: 13 }}>Ask locals</Link>
                </div>
              ))}
              <span className="muted" style={{ fontSize: 12 }}>
                Ally never shows listings itself, and takes no commission.
              </span>
            </div>
          )}
        </section>

        {/* ═══════════════ RIGHT: where you are up to ═══════════════ */}
        <aside className="col">
          {/* ---- 1. plan progress ---- */}
          <Link
            href="/plan"
            className="card"
            style={{ textDecoration: "none", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 10 }}
          >
            <div className="row">
              <strong className="h2">Your settle-in plan</strong>
              <span style={{ color: "var(--accent-deep)", fontSize: 13 }}>Open</span>
            </div>
            <span className="meta">{plan.progress.done} of {plan.progress.total} done</span>
            <span className="bar" aria-hidden="true"><span style={{ width: `${planPct}%` }} /></span>
            <span className="meta">
              Next: {plan.groups.flatMap((g) => g.steps).find((s) => s.status === "todo")?.title ?? "all done"}
            </span>
          </Link>

          <Link
            href="/me/progress"
            className="card flat"
            style={{ textDecoration: "none", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 6 }}
          >
            <strong className="h2" style={{ fontSize: 15 }}>Your progress</strong>
            <span className="meta">How settling in is going, and help with the gaps.</span>
          </Link>

          {/* ---- 2. your last question ---- */}
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2" style={{ fontSize: 15 }}>Your last question</strong>

            {latest ? (
              <Link
                href={destinationFor(latest)}
                className="card flat"
                style={{ textDecoration: "none", color: "var(--ink)", display: "flex", flexDirection: "column", gap: 4 }}
              >
                <strong style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 14 }}>
                  {latest.questionText}
                </strong>
                <span className="meta">{outcomeOf(latest)}</span>
                <span style={{ color: "var(--accent-deep)", fontSize: 13 }}>
                  {latest.status === "notifying" ? "See who was asked" : "See the answer"}
                </span>
              </Link>
            ) : (
              <span className="muted" style={{ fontSize: 13 }}>
                Nothing yet. Ask Ally anything in the bar above.
              </span>
            )}
          </div>

          {/* ---- 3. history, last 90 days ---- */}
          <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="row" style={{ alignItems: "baseline" }}>
              <strong className="h2" style={{ fontSize: 15 }}>History</strong>
              <span className="muted" style={{ fontSize: 12 }}>last 90 days</span>
            </div>

            {history.length === 0 ? (
              <span className="muted" style={{ fontSize: 13 }}>
                Everything you ask is kept here for 90 days, with the answer you got.
              </span>
            ) : (
              history.map((r) => (
                <Link
                  key={r.id}
                  href={destinationFor(r)}
                  style={{
                    textDecoration: "none", color: "var(--ink)", fontSize: 14,
                    display: "flex", flexDirection: "column", gap: 2,
                    paddingBottom: 8, borderBottom: "1px solid var(--border)",
                  }}
                >
                  <span>{r.questionText}</span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {outcomeOf(r)} · {relative(r.createdAt)}
                  </span>
                </Link>
              ))
            )}

            {history.length > 0 && (
              <span className="muted" style={{ fontSize: 12 }}>
                Tap any question to see what Ally answered, and where it came from.
              </span>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* One line naming what Ally is actually personalising on, drawn from the
   person's own profile. Personalisation that cannot be seen is indistinguishable
   from a popularity list. */
function PersonalisationLine() {
  const learned = meView().learnings.slice(0, 2).map((l) => l.statement.toLowerCase());
  const nos = profile().absoluteNos;

  if (learned.length === 0 && nos.length === 0) {
    return (
      <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
        These come from your profile. The more you tell Ally, the better they get.
      </span>
    );
  }

  // Composed as one string: JSX text nodes would put a space before the stop.
  const line =
    `Because ${learned.join(", and ").replace(/\.$/, "")}` +
    (nos.length > 0 ? `. Never ${nos.join(" or ")}` : "") +
    ".";

  return (
    <span className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>{line}</span>
  );
}

function destinationFor(r: { id: string; status: string }): string {
  return r.status === "notifying" || r.status === "no_match"
    ? `/requests/${r.id}/people`
    : `/ask/${r.id}`;
}

function outcomeOf(r: {
  id: string; status: string; picks: unknown[]; answer: unknown; areaId: string | null;
}): string {
  const area = seed.areaById(r.areaId ?? "")?.name ?? "";
  if (r.status === "notifying") {
    const n = notifiedFor(r.id).length;
    return `${n} ${n === 1 ? "person" : "people"} near ${area} were asked`;
  }
  if (r.status === "no_match") return `No one near ${area} had joined yet`;
  if (r.status === "not_sure") return "Ally wasn't sure, and said so";
  if (r.picks.length > 0) return `${r.picks.length} picks near ${area}`;
  if (r.answer) return "Answered, with its source";
  return "Asked";
}

function relative(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) {
    const hrs = Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000);
    return hrs <= 1 ? "just now" : `${hrs} hours ago`;
  }
  return days === 1 ? "yesterday" : `${days} days ago`;
}
