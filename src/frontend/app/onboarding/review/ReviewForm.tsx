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
   religion, caste, gender or age.

   BOTH summaries are written as a person speaks: complete sentences, and
   PARAGRAPHS, not one wall of text. The private one talks TO the person
   ("You are…"); the public one is the person's own voice ("I'm…"), because
   that is what a helper reads — the person, in their own words. */

const REASON_LINE: Record<string, string> = {
  "I moved for a job": "You're here for a job.",
  "I moved for my studies": "You're here for your studies.",
  "I'm here on a staycation or travelling": "You're here on a staycation, travelling through.",
  "I'm a homemaker, not working right now": "You're a homemaker, not working right now.",
};

const WITH_LINE: Record<string, string> = {
  "On my own": "You moved here on your own.",
  "With family": "You moved here with your family.",
  "With friends": "You moved here with friends.",
  "Family joining later": "You moved here ahead of your family, who will join you later.",
};

const STAY_LINE: Record<string, string> = {
  "Long term": "Your stay here is long term.",
  "Short term, under four months": "You're here short term, under four months.",
  "Not sure yet": "You're not sure yet how long you'll stay.",
};

const CHECKIN_LINE: Record<string, string> = {
  "Yes, that's fine": "You're OK with Ally checking in on WhatsApp or email, for feedback, reminders and the occasional how-are-you.",
  "Only on WhatsApp": "You're OK with Ally checking in, but only on WhatsApp.",
  "Only on email": "You're OK with Ally checking in, but only on email.",
  "No, in the app only": "You'd rather Ally stayed inside the app.",
};

const HELPER_LINE: Record<string, string> = {
  "Answer questions about my area": "You're open to being reached by newcomers who have questions about your area.",
  "Be company for someone": "You're open to being company for someone who's new here.",
  "Both": "You're open to answering questions about your area and to being company for someone.",
  "Neither": "You'd rather not be reached by newcomers for now.",
};

function sentence(s: string): string {
  const t = s.trim();
  if (!t) return "";
  const capped = t[0].toUpperCase() + t.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

/** A multi-select answer, back to a list. */
const multi = (v: string | undefined): string[] =>
  (v ?? "").split(" | ").map((x) => x.trim()).filter(Boolean);

/** A multi answer read in prose: "a, b and c", not "a | b | c". */
const proseList = (v: string | undefined): string => {
  const items = multi(v);
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
};

/** The label a person chose, without the example clause after the dash. */
const shortLabel = (o: string): string => o.split(" — ")[0];

function anchorLine(a: Record<string, string>): string {
  if (!a.anchor_address) return "";
  if (a.moved_reason === "I moved for my studies") return `Your college is in ${a.anchor_address}.`;
  if (a.moved_reason === "I'm a homemaker, not working right now")
    return `Your spouse's or family's work or college is in ${a.anchor_address}.`;
  if (a.moved_reason === "I moved for a job") return `Your office is in ${a.anchor_address}.`;
  return `Your days usually happen around ${a.anchor_address}.`;
}

/** The private profile: complete sentences to the person, in paragraphs. */
function buildParagraphs(a: Record<string, string>): string[] {
  const isNew = a.is_new === "Yes, I'm new here";
  const name = a.name || "you";
  const paragraphs: string[][] = [];

  /* --- who you are and your move --- */
  const move: string[] = [`You are ${name}.`];
  if (isNew) {
    const from = a.moved_from ? ` from ${a.moved_from}` : "";
    const when = a.arrived_on ? `, and you arrived ${a.arrived_on.toLowerCase()}` : "";
    move.push(`You moved to Bengaluru${from}${when}.`);
    if (a.moved_reason && REASON_LINE[a.moved_reason]) move.push(REASON_LINE[a.moved_reason]);
    if (a.moved_reason?.startsWith("Something else — ") && a.moved_reason.length > "Something else — ".length)
      move.push(sentence(a.moved_reason.slice("Something else — ".length)));
    if (a.moved_with && WITH_LINE[a.moved_with]) move.push(WITH_LINE[a.moved_with]);
    if (a.stay_length && STAY_LINE[a.stay_length]) move.push(STAY_LINE[a.stay_length]);
  } else {
    const when = a.arrived_on ? ` You've been here ${a.arrived_on.toLowerCase()}.` : "";
    move.push(`You've been living in Bengaluru a while.${when}`);
  }
  paragraphs.push(move);

  /* --- where your life is --- */
  const where: string[] = [];
  if (a.has_place === "Yes") where.push("You have a place to stay.");
  else if (a.has_place === "Staying somewhere temporary") where.push("You're staying somewhere temporary for now.");
  else if (a.has_place) where.push("You're still looking for a place.");
  const areas = multi(a.home_area).filter((x) => x !== "Not sure yet");
  if (areas.length === 1) where.push(`You're staying in ${areas[0]}.`);
  else if (areas.length > 1) where.push(`You're planning to stay in ${proseList(a.home_area)}.`);
  if (a.languages) where.push(`You speak ${proseList(a.languages)}.`);
  if (a.marital_status === "Single") where.push("You're single.");
  if (a.marital_status === "Married") where.push("You're married.");
  if (a.occupation) where.push(`You'd describe yourself as ${proseList(a.occupation).toLowerCase()}.`);
  if (a.profession) where.push(sentence(a.profession));
  if (a.native_place) where.push(`Your native place is ${a.native_place.replace(/\.$/, "")}.`);
  const anchor = anchorLine(a);
  if (anchor) where.push(anchor);
  if (where.length) paragraphs.push(where);

  /* --- in your own words, and what you want right now --- */
  const own: string[] = [];
  if (a.about_you) own.push(sentence(a.about_you));
  if (a.passion) own.push(`What you're passionate about: ${a.passion.replace(/\.$/, "")}.`);
  if (a.looking_for) own.push(`Right now, you're looking for from Ally: ${proseList(a.looking_for).replace(/\.$/, "")}.`);
  if (own.length) paragraphs.push(own);

  /* --- your days, your tastes --- */
  const days: string[] = [];
  if (a.weekdays) days.push(`A typical weekday for you: ${a.weekdays.replace(/\.$/, "")}.`);
  if (a.weekends) days.push(`Your weekends: ${a.weekends.replace(/\.$/, "")}.`);
  if (a.free_time) days.push(`A free evening for you means: ${a.free_time.replace(/\.$/, "")}.`);
  if (a.hopes) days.push(`What would make your stay comfortable and memorable for you: ${a.hopes.replace(/\.$/, "")}.`);
  const personality = multi(a.meeting_people).map(shortLabel);
  if (personality.length) days.push(`You'd describe yourself as: ${personality.join(" and ").toLowerCase()}.`);
  const eating = multi(a.food_veg);
  if (eating.length) days.push(`Your food and drink: ${eating.join(", ").toLowerCase()}.`);
  if (a.food_drink) days.push(sentence(a.food_drink));
  if (days.length) paragraphs.push(days);

  /* --- the rules you set --- */
  const rules: string[] = [];
  if (a.absolute_nos) rules.push(`Ally will never suggest: ${a.absolute_nos}.`);
  if (a.spend_max) rules.push(`The most you'd spend at a time on food or coffee is about ₹${a.spend_max.replace(/[^\d]/g, "")}.`);
  if (a.checkin_ok && CHECKIN_LINE[a.checkin_ok]) rules.push(CHECKIN_LINE[a.checkin_ok]);
  if (a.open_to_meet === "Yes, I'm open to it") rules.push("You're open to Ally introducing you to new people.");
  if (a.open_to_meet?.startsWith("Yes, preferably")) rules.push(`You're open to meeting new people — ${a.open_to_meet.replace("Yes, preferably ", "preferably ")}.`);
  if (a.open_to_meet === "Not right now") rules.push("You'd rather Ally didn't introduce you to anyone for now.");
  if (!isNew && a.helper_role && HELPER_LINE[a.helper_role]) rules.push(HELPER_LINE[a.helper_role]);
  if (rules.length) paragraphs.push(rules);

  return paragraphs.filter((p) => p.length).map((p) => p.join(" "));
}

/** The public summary: the person's own voice, "I am…", complete sentences. */
function buildPublic(a: Record<string, string>): string {
  const isNew = a.is_new === "Yes, I'm new here";
  const name = a.name || "A newcomer";
  const bits: string[] = [];

  const area = a.home_area && a.home_area !== "Not sure yet" ? `, staying in ${a.home_area}` : "";
  bits.push(isNew ? `I'm ${name}, new to Bengaluru${area}.` : `I'm ${name}, I've been in Bengaluru${area} a while now.`);

  const eating = multi(a.food_veg);
  if (eating.length) bits.push(`I eat ${eating.slice(0, 2).join(" and ").toLowerCase()}.`);

  const likes = a.weekends || a.free_time || a.about_you || "";
  if (likes) {
    const phrase = likes.toLowerCase().split(/[.,]/)[0].replace(/^(i |you )/, "").trim();
    if (phrase) bits.push(`On my time off, I like ${phrase}.`);
  }

  if (a.profession) bits.push(sentence(a.profession).replace(/^I work as/, "I work as").replace(/^You/, "I"));
  if (a.looking_for) bits.push(`Right now I'm looking for: ${proseList(a.looking_for).replace(/\.$/, "")}.`);

  const personality = multi(a.meeting_people).map(shortLabel);
  if (personality.length) bits.push(`I'd say I'm ${personality.slice(0, 2).join(" and ").toLowerCase()}.`);

  return bits.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

export function ReviewForm() {
  const params = useSearchParams();
  let answers: Record<string, string> = {};
  try {
    answers = JSON.parse(decodeURIComponent(params.get("a") ?? "%7B%7D"));
  } catch {
    answers = {};
  }

  const [paragraphs, setParagraphs] = useState<string[]>(buildParagraphs(answers));
  const [publicSummary, setPublicSummary] = useState(buildPublic(answers));
  const [showPublic, setShowPublic] = useState(false);

  return (
    <div className="app">
      <main className="main">
        <div className="wrap narrow" style={{ gap: 18 }}>
          <Logo width={60} />
          <h1 className="h1" style={{ fontSize: 26 }}>Is this right?</h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55 }} className="muted">
            This is what Ally understood. Rather than going back over questions, edit anything
            that isn&apos;t you right here, in your own words. Nothing is saved until you say it
            looks right.
          </p>

          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row">
              <strong className="h2">How Ally sees you</strong>
              <span className="pill pill-neutral">Private to you</span>
            </div>

            {/* Editable in place, no toggle: the person fixes a wrong word
                the way they fix a wrong word anywhere — by typing over it.
                Blank lines keep the paragraphs; the empty-paragraph answer
                is an edit, not a blocker. */}
            <textarea
              className="textarea"
              style={{ minHeight: 200 }}
              value={paragraphs.join("\n\n")}
              onChange={(e) => setParagraphs(e.target.value.split(/\n{2,}/))}
              aria-label="Your profile in Ally's words, editable"
            />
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
          {/* No "go back and change an answer": both summaries are editable
              right here, which is the way a person actually corrects a
              misunderstanding — not re-walking twenty questions. */}
        </div>
      </main>
    </div>
  );
}
