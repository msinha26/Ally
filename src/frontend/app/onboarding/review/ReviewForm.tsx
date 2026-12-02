"use client";

/* S5 — Check your profile (R-04, Journey 1 step 9)

   The profile is created only after confirmation, and the public summary is
   invisible until separately agreed. Two consents, not one. */

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Logo } from "@/components/Logo";

/* Turns the answers into the profile in Ally's words.

   In the shipped product this is the Profile builder call (docs/specs/ai-calls.md
   section 4). Here it is deterministic composition, so the review screen shows
   real content without a model. Either way the rule is the same: nothing
   appears that the person did not say, and there is no field for health,
   religion, caste, gender or age. */

const MEETING_LINE: Record<string, string> = {
  "I find it easy": "You find it easy to talk to new people.",
  "It depends on the day": "Some days you'll start a conversation, some days you won't.",
  "I'd rather be introduced": "You'd rather be introduced than make the first move.",
  "I mostly keep to myself": "You mostly keep to yourself, and that's fine.",
};

const FOOD_LINE: Record<string, string> = {
  "Vegetarian": "You're vegetarian.",
  "Vegetarian, eggs are fine": "You're vegetarian, eggs are fine.",
  "I eat everything": "You eat everything.",
};

function sentence(s: string): string {
  const t = s.trim();
  if (!t) return "";
  const capped = t[0].toUpperCase() + t.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

function buildSummary(a: Record<string, string>): string {
  const isNew = a.is_new === "Yes, I'm new here";
  const name = a.name || "You";
  const bits: string[] = [];

  /* where they are in their 90 days */
  if (isNew) {
    const from = a.moved_from ? ` from ${a.moved_from}` : "";
    const reason = a.moved_reason
      ? ` for ${a.moved_reason.toLowerCase().replace("a job", "a job").replace("something else — ", "")}`
      : "";
    const when = a.arrived_on ? `, ${a.arrived_on.toLowerCase()}` : "";
    bits.push(`${name} moved to Bengaluru${from}${reason}${when}.`);
  } else {
    const when = a.arrived_on ? ` ${a.arrived_on.toLowerCase()}` : "";
    bits.push(`${name} has lived in Bengaluru since${when || " a while back"}.`);
  }

  if (a.stay_length) bits.push(`${a.stay_length.replace("Not sure yet", "Not sure how long you're staying")}.`);
  if (a.moved_with) bits.push(`You moved ${a.moved_with.toLowerCase()}.`);

  /* where */
  if (a.has_place === "Yes") bits.push("You have a place to stay.");
  else if (a.has_place) bits.push("You're still looking for a place.");
  if (a.home_area && a.home_area !== "Not sure yet") bits.push(`You're in ${a.home_area}.`);
  if (a.anchor_address) bits.push(`Your office or college is in ${a.anchor_address}.`);

  /* their own words come through as written */
  if (a.about_you) bits.push(sentence(a.about_you));
  if (a.looking_for) bits.push(`Right now you want: ${a.looking_for.replace(/\.$/, "")}.`);

  /* anything the rich answer did not cover */
  if (a.weekdays) bits.push(`Weekdays: ${a.weekdays.replace(/\.$/, "")}.`);
  if (a.weekends) bits.push(`Weekends: ${a.weekends.replace(/\.$/, "")}.`);
  if (a.free_time) bits.push(`With a free evening: ${a.free_time.replace(/\.$/, "")}.`);
  if (a.hopes) bits.push(`You're hoping for: ${a.hopes.replace(/\.$/, "")}.`);
  if (a.meeting_people) bits.push(MEETING_LINE[a.meeting_people] ?? "");
  if (a.food_veg) bits.push(FOOD_LINE[a.food_veg] ?? "");
  if (a.food_drink) bits.push(`${sentence(a.food_drink)}`);

  if (a.absolute_nos) bits.push(`Never suggest: ${a.absolute_nos}.`);
  if (a.usual_spend) bits.push(`Your usual spend is around ₹${a.usual_spend.replace(/[^\d]/g, "")}.`);
  if (a.open_to_people === "No") bits.push("You'd rather Ally didn't introduce you to anyone for now.");

  return bits.filter(Boolean).join(" ");
}

function buildPublic(a: Record<string, string>): string {
  const isNew = a.is_new === "Yes, I'm new here";
  const name = a.name || "A newcomer";
  const area = a.home_area && a.home_area !== "Not sure yet" ? ` in ${a.home_area}` : "";
  const standing = isNew ? `new to Bengaluru${area}` : `in Bengaluru${area} a while now`;

  /* One interest phrase, drawn from whichever answer carries it. */
  const likes = a.weekends || a.free_time || a.about_you || "";
  const likePhrase = likes
    ? ` Likes ${likes.toLowerCase().split(/[.,]/)[0].replace(/^(i |you )/, "").trim()}.`
    : "";

  const open = a.open_to_people === "Yes" ? " Open to meeting people." : "";
  return `${name}, ${standing}.${likePhrase}${open}`.replace(/\s+/g, " ").trim();
}

export function ReviewForm() {
  const params = useSearchParams();
  let answers: Record<string, string> = {};
  try {
    answers = JSON.parse(decodeURIComponent(params.get("a") ?? "%7B%7D"));
  } catch {
    answers = {};
  }

  const [summary, setSummary] = useState(buildSummary(answers));
  const [publicSummary, setPublicSummary] = useState(buildPublic(answers));
  const [showPublic, setShowPublic] = useState(false);
  const [editing, setEditing] = useState(false);

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 18 }}>
          <Logo width={60} />
          <h1 className="h1" style={{ fontSize: 26 }}>Is this right?</h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }} className="muted">
            This is what Ally understood. Change anything that isn&apos;t you. Nothing is saved until
            you say it looks right.
          </p>

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row">
              <strong className="h2">How Ally sees you</strong>
              <span className="pill pill-neutral">Private to you</span>
            </div>

            {editing ? (
              <textarea
                className="textarea"
                style={{ minHeight: 160 }}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                aria-label="Your profile in Ally's words"
              />
            ) : (
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>{summary}</p>
            )}

            <button type="button" className="btn2" onClick={() => setEditing((v) => !v)}>
              {editing ? "Done editing" : "Edit this"}
            </button>
          </div>

          {/* The public summary is a SEPARATE agreement. Off until taken. */}
          <div className="card flat" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <strong className="h2">What others would see</strong>
            <textarea
              className="textarea"
              style={{ minHeight: 80 }}
              value={publicSummary}
              onChange={(e) => setPublicSummary(e.target.value)}
              aria-label="Your public summary"
            />
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5 }}>
              <input
                type="checkbox"
                checked={showPublic}
                onChange={(e) => setShowPublic(e.target.checked)}
                style={{ width: 20, height: 20, marginTop: 2, accentColor: "var(--accent-deep)" }}
              />
              Show this summary to others
            </label>
            <span className="muted" style={{ fontSize: 12 }}>
              Until you turn this on, nobody sees it. Your gender and age group are never shown,
              whatever you choose here.
            </span>
          </div>

          <Link href="/home" className="btn">Looks right</Link>
          <Link href="/onboarding" className="btn2">Go back and change an answer</Link>
        </div>
      </main>
    </div>
  );
}
