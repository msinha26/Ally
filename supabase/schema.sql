-- RE-RUNNABLE. Every statement in this file is safe to apply to a database
-- that already has some of it: tables and columns use `if not exists`, and
-- each `create type` is wrapped so an existing type is skipped rather than
-- aborting the run. Applying this file to the live project is how the
-- database is brought back in step with the code.
--
-- Checked against the live project on 2026-12-20: it had 15 of the 23
-- tables, users had no deleted_at, and pick_feedback_action had seven of
-- its ten values. Every write to the missing eight returned 404 and every
-- un-bookmark returned 400 - all swallowed, because the mirror catches its
-- own failures by design so a ledger write can never break a screen.

-- ===========================================================================
-- Ally — Supabase (PostgreSQL 16) schema, Mumbai region (ap-south-1).
--
-- The PRD names no product: it requires "database and file storage, in India"
-- (PRD 10.1, 9.5). The HLD chose PostgreSQL 16 with RLS; Supabase IS Postgres,
-- so this is the HLD's schema on Supabase in the Mumbai region — the only
-- divergence is the host, recorded in the changelog.
--
-- Conventions (HLD section 7): snake_case; uuid primary keys from
-- gen_random_uuid(); created_at/updated_at on every mutable table; enums as
-- Postgres types so a bad value cannot be written; append-only where history
-- is the point (consents, lantern_events, profile_history).
--
-- THE CONTINUITY LEDGER (the PM's rule):
--   1. Onboarding answers are written FIRST, raw, keyed per question — so a
--      profile can always be re-derived without re-asking.
--   2. The profile-writer AI reads those answers and writes the two
--      summaries, stored against the SAME user's onboarding_answers.
--   3. Every later change is a NEW profile_history row: what changed, who
--      changed it (the user or the system), and when. Nothing is overwritten
--      or deleted; the live profiles row is simply the newest version.
--
-- Scope: this build's flows (profiles, feedback, conversations, lanterns).
-- HLD tables this build does not touch (areas, content, rhythm, checkins)
-- stay in the HLD and arrive with their features.
-- ===========================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;

-- ---------- enums -----------------------------------------------------------

do $$ begin
  create type member_kind as enum ('newcomer', 'settled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type answer_modality as enum ('typed', 'spoken');
exception when duplicate_object then null; end $$;
do $$ begin
  create type profile_change_source as enum ('onboarding', 'ai_draft', 'user_edit');
exception when duplicate_object then null; end $$;
do $$ begin
  create type pick_feedback_action as enum ('accept', 'reject', 'like', 'save', 'unsave',
                                          'unlike', 'undislike', 'went', 'not_for_me', 'wrong');
exception when duplicate_object then null; end $$;
-- PM 2026-12-17: 'unsave' was missing - un-bookmarking 400'd on the enum
-- (server log: invalid input value for enum pick_feedback_action: "unsave").
-- The alter statements below are what actually deliver these to a database
-- that already has the type; this list only serves a fresh one.
-- PM 2026-12-20: "unbookmark and un-like or un-dislike must be persisted too
-- in database along with bookmark, like and dislike." Taking a like back is
-- an act with a time, exactly like giving it, so pick_feedback is an
-- APPEND-ONLY LEDGER: one row per press, and the person's current answer is
-- the latest row for that (user, pick). Nothing is deleted any more - the
-- toggle-off used to delete the row it was undoing, which left no trace that
-- it ever happened and, after a like -> dislike -> clear, left the stale
-- 'like' as the only row so the database said "liked" about an item the
-- person had cleared.
-- VALUES ADDED AFTER THE TYPE EXISTED. The `create type` above is skipped
-- on a database that already has the type, so a new member listed only
-- there never arrives - it has to be altered in. Verified against the live
-- database 2026-12-20: it had the original seven and none of these three,
-- so every un-bookmark, un-like and un-dislike was rejected and swallowed
-- by the mirror.
alter type pick_feedback_action add value if not exists 'unsave';
alter type pick_feedback_action add value if not exists 'unlike';
alter type pick_feedback_action add value if not exists 'undislike';

do $$ begin
  create type pick_feedback_reason as enum ('too_far', 'too_loud', 'too_costly', 'other');
exception when duplicate_object then null; end $$;
do $$ begin
  create type thread_kind as enum ('locals', 'housing', 'company', 'group');
exception when duplicate_object then null; end $$;
do $$ begin
  create type thread_state as enum ('open', 'collapsed', 'frozen', 'closed');
exception when duplicate_object then null; end $$;
do $$ begin
  create type thread_close_reason as enum ('blocked', 'removed', 'left');
exception when duplicate_object then null; end $$;
do $$ begin
  create type lantern_reason as enum ('meaningful_reply', 'helped_bonus', 'report_upheld_reset');
exception when duplicate_object then null; end $$;

-- ---------- identity (this build's subset) ------------------------------------

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email citext unique not null,
  display_name text not null,
  member_kind member_kind not null,
  status text not null default 'active',
  lanterns integer not null default 0,          -- denormalised; lantern_events is the ledger
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- 1. onboarding answers: written first, raw -------------------------

create table if not exists onboarding_answers (
  user_id uuid not null references users(id),
  question_key text not null,
  value_text text,
  value_json jsonb,
  modality answer_modality not null default 'typed',
  skipped boolean not null default false,
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, question_key)
);

-- ---------- 2. the profile the AI wrote, and the person edited -----------------

create table if not exists profiles (
  user_id uuid primary key references users(id),
  summary_private text not null,                  -- "How Ally sees you"
  profession text,
  moved_from text,
  native_place text,
  weekends text,
  passion text,
  goals text,
  eating_preferences text,
  drinks text,
  absolute_nos text[] not null default '{}',
  spend_rupees integer,
  home_area text,
  anchor_area text,
  -- "Would you want to stay closer to your office or college?" (PM
  -- 2026-12-08), asked only of someone without a long term place: the
  -- intent plus the 10 km preference, as the option sentence itself.
  anchor_near text,
  -- "Do you go out to an office or campus, or work from home?" (PM
  -- 2026-12-20). A home-schooled student was asked for a college address
  -- in Mahe and could neither answer it nor skip it; the six occupation
  -- chips say WHAT a person does and none of them says WHERE. Asked only
  -- of someone whose own campus or office was about to be asked for, and
  -- stored as the option sentence they picked.
  anchor_goes_out text,
  confirmed_at timestamptz not null,              -- "Looks right" (R-04)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists profile_public_summaries (
  user_id uuid primary key references users(id),
  summary text not null,
  visible boolean not null default false,
  agreed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (visible = false or agreed_at is not null) -- the DB refuses visible without consent (R-04)
);

-- ---------- 3. profile version history: append-only, who and when ---------------

create table if not exists profile_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  version integer not null,
  fields jsonb not null,                          -- the extracted profile fields, this version
  summary_private text not null,
  summary_public text not null,
  source profile_change_source not null,          -- onboarding | ai_draft | user_edit
  changed_by uuid,                                -- the user who edited; null = the system
  changed_by_label text,                          -- 'you' or 'ally'
  created_at timestamptz not null default now(),
  unique (user_id, version)
);
create index if not exists profile_history_user_idx on profile_history (user_id, created_at desc);

-- ---------- requests, picks and feedback ---------------------------------------

create table if not exists requests (
  id uuid primary key,
  user_id uuid not null references users(id),
  kind text not null,
  question_text text not null,
  area_id text,
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists requests_user_idx on requests (user_id, created_at desc);

create table if not exists picks (
  id uuid primary key,
  request_id uuid not null references requests(id),
  rank smallint not null,
  name text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (request_id, rank)
);

-- PM 2026-12-26: the distance/travel a pick was DISPLAYED with, so a
-- hydrated (cold-lambda) curation card shows the real "8 min away", not "0 m".
-- PM 2026-12-27: constitution rule 1 says "a pick cannot be stored without a
-- distance and a reason, because the database refuses it". picks.reason is
-- `text not null`, and "" is NOT null - so a reason-less pick written on a
-- cold lambda was accepted, hydrated back, and threw in PickCard (PRD 8.1),
-- taking Home down permanently for that person. The database refuses it now.
-- NOT VALID: existing rows are healed on read by persist.safeReason, so this
-- constrains new writes without failing the migration on historic poison.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'picks_reason_not_blank') then
    alter table picks add constraint picks_reason_not_blank
      check (length(btrim(reason)) > 0) not valid;
  end if;
end $$;

alter table if exists picks add column if not exists distance_m integer;
alter table if exists picks add column if not exists travel_time_s integer;
alter table if exists picks add column if not exists travel_mode text;

-- The learning loop: for this question, this was suggested, and here is
-- whether the person liked it.
create table if not exists pick_feedback (
  id uuid primary key default gen_random_uuid(),
  pick_id uuid not null references picks(id),
  user_id uuid not null references users(id),
  action pick_feedback_action not null,
  reason pick_feedback_reason,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists pick_feedback_user_idx on pick_feedback (user_id, created_at desc);
create index if not exists pick_feedback_pick_idx on pick_feedback (pick_id);
-- The ledger's main question, now that it is append-only: what is this
-- person's CURRENT answer on this pick? The latest row wins, so the read is
-- order by created_at desc limit 1 within (user_id, pick_id).
create index if not exists pick_feedback_user_pick_idx
  on pick_feedback (user_id, pick_id, created_at desc);

-- ---------- conversations with locals --------------------------------------------

create table if not exists threads (
  id uuid primary key,
  request_id uuid references requests(id),
  kind thread_kind not null default 'locals',
  state thread_state not null default 'open',
  close_reason thread_close_reason,
  started_at timestamptz not null,                 -- conversation start
  last_message_at timestamptz,
  ended_at timestamptz,                            -- conversation end (frozen/closed)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists thread_participants (
  thread_id uuid not null references threads(id),
  user_id uuid not null references users(id),
  role text not null,                              -- 'asker' | 'helper'
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create table if not exists messages (
  id uuid primary key,
  thread_id uuid not null references threads(id),
  sender_id uuid not null references users(id),
  body text not null,
  status text not null default 'pending',           -- pending | sent | blocked | deleted
  block_reason text,
  created_at timestamptz not null default now()
);
create index if not exists messages_thread_idx on messages (thread_id, created_at);

-- "Did this help you?" — feeds the helped_bonus Lantern.
create table if not exists thread_outcomes (
  thread_id uuid not null references threads(id),
  user_id uuid not null references users(id),       -- the asker who answered
  helped boolean not null,
  answered_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

-- The AI's judgement of a helper's reply: was it a meaningful answer?
create table if not exists helper_reply_assessments (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references threads(id),
  message_id uuid not null,
  helper_id uuid not null references users(id),
  meaningful boolean not null,
  rationale text,
  model text,                                      -- null = judged by the rules fallback
  created_at timestamptz not null default now(),
  unique (thread_id, helper_id)                    -- one judgement per helper per thread
);

-- ---------- Lanterns: append-only ledger, configurable amounts -------------------

-- The PM's rule (a divergence from R-19, recorded in the changelog):
--   a meaningful reply        -> +1  (amount configurable)
--   the asker says it helped  -> +2  (amount configurable; 3 total per conversation)
--   an upheld report          -> zeroed by compensating entry
create table if not exists lantern_config (
  key text primary key,                            -- 'meaningful_reply' | 'helped_bonus'
  delta integer not null,
  updated_at timestamptz not null default now(),
  check (delta > 0)
);
insert into lantern_config (key, delta) values
  ('meaningful_reply', 1),
  ('helped_bonus', 2)
on conflict (key) do nothing;

create table if not exists lantern_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  delta integer not null check (delta <> 0),
  reason lantern_reason not null,
  thread_id uuid references threads(id),
  created_at timestamptz not null default now()
);
create index if not exists lantern_events_user_idx on lantern_events (user_id, created_at desc);
-- One award per reason per thread, so a re-ask or a replay cannot double it.
create unique index if not exists lantern_events_thread_reason_idx
  on lantern_events (user_id, thread_id, reason) where thread_id is not null;

-- ---------- the answers that had nowhere to go (2026-12-06) ---------------------
-- PM question 2026-12-06: "are all columns consistent with whats asked to user
-- or captured on UI?" They were not. An audit of the 32 onboarding questions
-- against this schema found 17 with no structured column. Every one was still
-- preserved as raw text in onboarding_answers, so nothing was ever lost - but
-- none of it was queryable, which is what matching, filtering and any later
-- report need. The worst absences were the destination CITY (everything in the
-- app is city-scoped), the ARRIVAL DATE (the 90-day count's own anchor), and
-- the three consent decisions, which rule 5 treats as explicit and which
-- therefore belong in the ledger with the moment they were given.
--
-- Written as `add column if not exists` on purpose: this file is run against
-- an already-provisioned database, so it has to be re-runnable.
--
-- NOT added, deliberately: gender and age_band. Constitution rule 3 - they
-- live in private_attributes and are never selected into a response. There is
-- no general column for either, and lib/rules.ts keeps them out of the mirror.

-- The move reason as a CODE, matching lib/types.ts's union exactly, so the
-- database refuses a value the app's own type forbids.
do $$ begin
  create type moved_reason_kind as enum ('job', 'transfer', 'study', 'other');
exception when duplicate_object then null; end $$;

alter table users
  add column if not exists city_id text,                       -- the destination city
  add column if not exists arrived_on date;                     -- null while "Not arrived yet"

alter table profiles
  add column if not exists about_you text,                      -- the richest free-text answer
  add column if not exists looking_for text,
  add column if not exists weekdays text,
  add column if not exists free_time text,
  add column if not exists meeting_people text,
  add column if not exists languages jsonb not null default '[]'::jsonb,
  add column if not exists marital_status text,
  add column if not exists moved_reason moved_reason_kind,
  add column if not exists moved_with text,
  add column if not exists stay_length text,
  add column if not exists has_place boolean,
  add column if not exists housing text,
  -- The three consents (rule 5: one consent never implies another). Each is a
  -- yes the person gave, with the moment they gave it.
  add column if not exists open_to_people boolean,
  add column if not exists open_to_people_at timestamptz,
  add column if not exists checkin_ok boolean,
  add column if not exists checkin_ok_at timestamptz,
  add column if not exists helper_role text,
  add column if not exists helper_role_at timestamptz;

-- ---------- sessions, search, bookmarks, reply votes, chatbot (2026-12-16) --------
-- Constitutional audit: the full trace - login sessions, every "where"
-- gesture, bookmarks, votes on locals' replies, and the home chatbot -
-- is stored here, each row with its own created_at.

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  token text not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id, created_at desc);

create table if not exists search_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  origin text not null,
  area_id text,
  landmark text,
  created_at timestamptz not null default now()
);
create index if not exists search_events_user_idx on search_events (user_id, created_at desc);

-- PM 2026-12-26: the gesture's sequence number, so the restored search scope
-- keys the home lists exactly as the in-process one did (a shared position
-- is keyed by seq). Without it a cold lambda restored the area but not the
-- seq, and homeListId missed the persisted curation -> the rail rebuilt.
alter table if exists search_events add column if not exists seq bigint;
-- PM 2026-12-27, a HOME OUTAGE traced to this one word. The column was
-- created `integer` when nextSeq() was a small counter. nextSeq() became
-- WALL-CLOCK based (commit 16a9697, so a remount could not re-issue a seq
-- the server had already passed), and Date.now() is ~1.77e12 - three orders
-- of magnitude past int4's 2147483647. EVERY search_events insert has been
-- failing 400 "out of range for type integer" ever since, silently, because
-- the write goes through the fire-and-forget mirror.
--
-- What that broke, all from the one cause: search_events stayed EMPTY, so a
-- cold lambda had no latest gesture to restore - no area, no origin, no seq.
-- searchAreaId() then fell back to the home area, homeListId() keyed a
-- DIFFERENT scope than the pick had just built, and the rail never matched:
-- "user updated the drop-down value and curation is taking forever ... in
-- fact, curation is not getting displayed". The same missing origin is why
-- the area dropdown re-populated itself after a landmark, instead of
-- resetting to "Choose an area" (selectedAreaId() reads searchOrigin).
alter table if exists search_events alter column seq type bigint;

create table if not exists saved_picks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  pick_id uuid not null references picks(id),
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, pick_id)
);
-- PM 2026-12-17: the bookmark screen reads bookmarks FROM this table, so
-- each row also carries the app's own pick id (pick_id is the mirrored
-- uuid; app_key is the demo id the unsave form posts back).
alter table saved_picks add column if not exists app_key text;
create index if not exists saved_picks_app_key_idx on saved_picks (app_key);

create table if not exists response_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  request_id uuid references requests(id),
  message_id uuid not null references messages(id),
  action text not null,
  created_at timestamptz not null default now()
);
create index if not exists response_feedback_user_idx on response_feedback (user_id, created_at desc);

create table if not exists chatbot_sessions (
  user_id uuid primary key references users(id),
  opened_at timestamptz not null default now()
);
-- PM 2026-12-27: Dismiss ENDS the session - "when he clicks again, a new
-- session should open with the previous chat information not shown". The
-- store did that correctly in memory, but hydration rebuilt the live
-- session from EVERY chatbot message the person had ever sent (there is no
-- session id on a message) and dropped the ended flag with it, so the old
-- chat came back on the next cold lambda. This is the boundary: messages at
-- or before it belong to a dismissed session and are history, not the live
-- chat. They stay in chatbot_messages and still show in My Queries.
alter table if exists chatbot_sessions add column if not exists dismissed_at timestamptz;


create table if not exists chatbot_messages (
  id uuid primary key,
  user_id uuid not null references users(id),
  role text not null,
  text text not null,
  sources jsonb,
  request_id uuid references requests(id),
  created_at timestamptz not null default now()
);
create index if not exists chatbot_messages_user_idx on chatbot_messages (user_id, created_at desc);

create table if not exists chatbot_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  message_id uuid not null references chatbot_messages(id),
  action text not null,
  created_at timestamptz not null default now(),
  unique (user_id, message_id)
);

-- ---------- account deletion (2026-12-17) ---------------------------------------
-- Constitutional: the deletion date-time is captured; the users row is marked
-- deleted_at and an append-only account_deletions row records the moment.

alter table users add column if not exists deleted_at timestamptz;

create table if not exists account_deletions (
  user_id uuid primary key references users(id),
  deleted_at timestamptz not null default now()
);

-- ---------- row-level security ---------------------------------------------------
-- The app server writes with the service key (which bypasses RLS by design);
-- RLS exists so no client key can ever read another person's rows. Client
-- access, when it comes, goes through the asker/helper ownership checks.

alter table onboarding_answers enable row level security;
alter table profiles enable row level security;
alter table profile_public_summaries enable row level security;
alter table profile_history enable row level security;

-- PM 2026-12-26: learnings ("Ally learned..." lines on Settings) persist and
-- hydrate like everything else - they were in-memory only and vanished on
-- a cold lambda.
create table if not exists learnings (
  id text primary key,
  user_id uuid not null references users(id),
  statement text not null,
  source text not null default 'feedback',
  removed_by_user boolean not null default false,
  at timestamptz,
  item_status text,
  place_id text,
  created_at timestamptz not null default now()
);
alter table learnings enable row level security;
alter table requests enable row level security;
alter table picks enable row level security;
alter table pick_feedback enable row level security;
alter table threads enable row level security;
alter table thread_participants enable row level security;
alter table messages enable row level security;
alter table thread_outcomes enable row level security;
alter table helper_reply_assessments enable row level security;
alter table lantern_events enable row level security;
alter table sessions enable row level security;
alter table search_events enable row level security;
alter table saved_picks enable row level security;
alter table response_feedback enable row level security;
alter table chatbot_sessions enable row level security;
alter table chatbot_messages enable row level security;
alter table chatbot_feedback enable row level security;
alter table account_deletions enable row level security;

create policy "own rows" on onboarding_answers
  for all using (user_id = auth.uid());
create policy "own rows" on profiles
  for all using (user_id = auth.uid());
create policy "own rows" on learnings
  for all using (user_id = auth.uid());
create policy "own rows" on profile_history
  for select using (user_id = auth.uid());
create policy "own rows" on pick_feedback
  for all using (user_id = auth.uid());
create policy "own rows" on sessions
  for all using (user_id = auth.uid());
create policy "own rows" on search_events
  for all using (user_id = auth.uid());
create policy "own rows" on saved_picks
  for all using (user_id = auth.uid());
create policy "own rows" on response_feedback
  for all using (user_id = auth.uid());
create policy "own rows" on chatbot_sessions
  for all using (user_id = auth.uid());
create policy "own rows" on chatbot_messages
  for all using (user_id = auth.uid());
create policy "own rows" on chatbot_feedback
  for all using (user_id = auth.uid());
create policy "own rows" on account_deletions
  for all using (user_id = auth.uid());
create policy "own rows" on thread_outcomes
  for all using (user_id = auth.uid());

-- ---------- auth accounts and confirmation tokens (2026-12-23) ------------------
-- The in-process store holds these for dev, but Netlify serves each request
-- from a fresh lambda, so accounts, confirmation tokens and the session ->
-- account link must live here for production sign-up and login to work.
-- Service-role key only; RLS on with no policies, like the rest of the mirror.
create table if not exists accounts (
  id text primary key,
  email text not null unique,
  password_hash text,
  via text not null,
  confirmed_at timestamptz,
  user_id text not null,
  created_at timestamptz not null default now()
);
alter table accounts enable row level security;

create table if not exists confirm_tokens (
  token text primary key,
  account_id text not null references accounts(id),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table confirm_tokens enable row level security;

-- lets a session row resolve to its account without a uuid round-trip
alter table sessions add column if not exists account_id text;

-- ---------- onboarding drafts, per account (2026-12-24) ------------------------
-- An abandoned onboarding journey must resume where it stopped when the same
-- email signs in again, and never leak into another account's journey: the
-- draft is keyed by the user's uuid only.
create table if not exists onboarding_drafts (
  user_id uuid primary key references users(id),
  answers jsonb not null default '{}'::jsonb,
  skipped jsonb not null default '{}'::jsonb,
  i integer not null default 0,
  text text not null default '',
  text_for text not null default '',
  revealed integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table onboarding_drafts enable row level security;

-- ---------- rhythm slots and plan steps, per account (2026-12-24) ---------------
-- The HLD's rhythm/checkins and plan content were in-process only; these carry
-- the person's own rhythm slots and to-dos, keyed by user like everything else.
create table if not exists rhythm_slots (
  id text primary key,
  user_id uuid not null references users(id),
  place_id text,
  title text not null,
  weekday integer not null,
  start_time text not null,
  end_time text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table rhythm_slots enable row level security;

create table if not exists plan_steps (
  id text primary key,
  user_id uuid not null references users(id),
  content_item_id text not null default '',
  grp text not null,
  position real not null default 0,
  status text not null default 'todo',
  reorder_note text,
  custom_title text,
  renamed_title text,
  target_date text,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table plan_steps enable row level security;

-- PM 2026-12-26: the done moment is persisted (it was in-memory only, so a
-- cold lambda lost it and the plan row's dates changed across tab switches).
alter table if exists plan_steps add column if not exists completed_at timestamptz;

-- KYC submissions, one row per user (the latest submission decides the
-- state). The document bytes are never stored; the record carries the
-- document type/size, the name printed on the ID, and the age band only -
-- never the exact date of birth.
create table if not exists kyc_uploads (
  user_id uuid primary key references users(id),
  state text not null default 'submitted',
  doc_type text,
  doc_size_bytes integer,
  name_on_id text,
  age_band text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table kyc_uploads enable row level security;

-- City area lists fetched live (geocode + Overpass/Google), one row per
-- area per city. Written by the service key from /api/areas the first
-- time a lambda succeeds, read first by every later request, so a
-- live city's dropdown is never empty on a cold lambda
-- (PM 2026-12-24, "No areas found for Margao yet").
create table if not exists city_areas (
  city_name text not null,
  name text not null,
  lat double precision,
  lng double precision,
  osm_id bigint,
  updated_at timestamptz not null default now(),
  primary key (city_name, name)
);
alter table city_areas enable row level security;
create policy "city areas are publicly readable"
  on city_areas for select using (true);

-- Live cities registered at onboarding (name + state + position), so a
-- cold lambda can put the city back into the registry and serve its
-- areas - users.city_id is the id, this row is the record behind it
-- (PM 2026-12-24, the ask-page dropdown showed "No areas loaded yet" on
-- a cold lambda because nothing read city_id back).
create table if not exists cities (
  id text primary key,
  name text not null,
  state text not null default '',
  lat double precision not null,
  lng double precision not null,
  updated_at timestamptz not null default now()
);
alter table cities enable row level security;
create policy "cities are publicly readable"
  on cities for select using (true);

-- A community question can name up to 5 areas ("Where should Ally
-- look?" is multi-select); area_id stays the primary one.
alter table requests add column if not exists area_ids text;

-- A staged Find-Company draft (question + Ally's summary + prefs), so the
-- agree screen (/chats/new?draft=...) survives a cold lambda. Without this
-- row the draft lived only in one lambda's memory and the agree GET 404'd
-- (PM 2026-12-25: clicking Ask on "Does anyone know a CA?" showed 404).
create table if not exists chat_drafts (
  id text primary key,
  user_id uuid not null references users(id),
  question text not null,
  summary text not null default '',
  prefs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table chat_drafts enable row level security;
create policy "own drafts only"
  on chat_drafts for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- A person's own done/missed mark for one rhythm slot on one day (the
-- "did you make it?" email answer). PM 2026-12-25: these were in-memory
-- only, so a cold lambda lost the whole week's marks.
create table if not exists rhythm_marks (
  user_id uuid not null references users(id),
  slot_id text not null,
  date date not null,
  outcome text not null check (outcome in ('done','missed')),
  updated_at timestamptz not null default now(),
  primary key (user_id, slot_id, date)
);
alter table rhythm_marks enable row level security;
create policy "own marks only"
  on rhythm_marks for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- PM 2026-12-25, constitutional: cross-tab switching must never lose data.
-- Cold-lambda hydration reads requests/threads/messages back, and the uuid
-- columns are the mirror's one-way hash - so each row also carries the app's
-- own id in app_key (the saved_picks pattern). The request fields My Queries
-- shows as pins (prefs, audience, budget, radius, summary, session) ride on
-- the requests row. Reads degrade safely until these ALTERs are run.
alter table if exists users add column if not exists app_key text;
alter table if exists requests add column if not exists app_key text;
alter table if exists requests add column if not exists prefs jsonb;
alter table if exists requests add column if not exists audience text;
alter table if exists requests add column if not exists budget_minor integer;
alter table if exists requests add column if not exists radius_km numeric;
alter table if exists requests add column if not exists summary text;
alter table if exists requests add column if not exists session_id text;
alter table if exists requests add column if not exists area_only boolean;
alter table if exists requests add column if not exists include_brokers boolean;
alter table if exists requests add column if not exists needs_local_judgement boolean;
alter table if exists threads add column if not exists app_key text;
alter table if exists threads add column if not exists request_app_key text;
alter table if exists messages add column if not exists app_key text;
alter table if exists messages add column if not exists thread_app_key text;

-- PM 2026-12-26: saved_picks carries the place id too, so a cold lambda can
-- match bookmarks by PLACE (unsave-by-place, isSavedPlace), not just pick id.
alter table if exists saved_picks add column if not exists place_id text;

-- PM 2026-12-26: picks carry the app's own id and the place id, so a cold
-- lambda can hydrate Home's persisted curation (same list every visit) and
-- match bookmarks to places.
alter table if exists picks add column if not exists app_key text;
alter table if exists picks add column if not exists place_id text;

-- PM 2026-12-26: picks persist their source, so a cold lambda's hydrated
-- curation/bookmark cards show the SAME source popup as the live screen.
alter table if exists picks add column if not exists source jsonb;

-- PM 2026-12-27: app keys on the write-only ledgers so a cold lambda can
-- hydrate them back to the app's own ids (the requests/threads/messages
-- pattern). Reads degrade safely until these ALTERs are run.
alter table if exists chatbot_messages add column if not exists app_key text;
alter table if exists chatbot_messages add column if not exists request_app_key text;
alter table if exists chatbot_feedback add column if not exists app_key text;
alter table if exists response_feedback add column if not exists app_key text;
alter table if exists response_feedback add column if not exists request_app_key text;
alter table if exists thread_outcomes add column if not exists thread_app_key text;
alter table if exists lantern_events add column if not exists thread_app_key text;
alter table if exists helper_reply_assessments add column if not exists thread_app_key text;
alter table if exists helper_reply_assessments add column if not exists message_app_key text;
alter table if exists helper_reply_assessments add column if not exists helper_app_key text;

-- PM 2026-12-27: check-in settings persist and hydrate like everything else
-- (they were in-memory only and vanished on a cold lambda). One row per user.
create table if not exists checkins (
  user_id uuid primary key references users(id),
  daily_enabled boolean not null default true,
  weekly_enabled boolean not null default true,
  preferred_time text,
  preferred_day text,
  learned_time text,
  channels jsonb not null default '["email"]'::jsonb,
  paused_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table checkins enable row level security;
create policy "own rows" on checkins
  for all using (user_id = auth.uid());

-- PM 2026-12-27: a bookmark carries the distance/travel the curation card
-- showed at save time, so the bookmark screen never reads "0 m" for a
-- bookmarked item whose live pick row was rebuilt away.
alter table if exists saved_picks add column if not exists distance_m integer;
alter table if exists saved_picks add column if not exists travel_time_s integer;
alter table if exists saved_picks add column if not exists travel_mode text;

-- PM 2026-12-27: the chatbot's "why was this suggested" reasoning, personalised
-- reason first, persists with the message and hydrates on cold lambdas.
alter table if exists chatbot_messages add column if not exists why_suggested jsonb;

-- PM 2026-12-27: crossed-out places ("not for me") persist and hydrate - they
-- were in-memory only, so a cold lambda let a crossed-out place reappear.
create table if not exists hidden_places (
  user_id uuid not null references users(id),
  place_id text not null,
  hidden_at timestamptz not null default now(),
  primary key (user_id, place_id)
);
alter table hidden_places enable row level security;
create policy "own rows" on hidden_places
  for all using (user_id = auth.uid());
