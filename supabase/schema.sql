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

create type member_kind as enum ('newcomer', 'settled');
create type answer_modality as enum ('typed', 'spoken');
create type profile_change_source as enum ('onboarding', 'ai_draft', 'user_edit');
create type pick_feedback_action as enum ('accept', 'reject', 'like', 'save', 'went', 'not_for_me', 'wrong');
create type pick_feedback_reason as enum ('too_far', 'too_loud', 'too_costly', 'other');
create type thread_kind as enum ('locals', 'housing', 'company', 'group');
create type thread_state as enum ('open', 'collapsed', 'frozen', 'closed');
create type thread_close_reason as enum ('blocked', 'removed', 'left');
create type lantern_reason as enum ('meaningful_reply', 'helped_bonus', 'report_upheld_reset');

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

-- ---------- row-level security ---------------------------------------------------
-- The app server writes with the service key (which bypasses RLS by design);
-- RLS exists so no client key can ever read another person's rows. Client
-- access, when it comes, goes through the asker/helper ownership checks.

alter table onboarding_answers enable row level security;
alter table profiles enable row level security;
alter table profile_public_summaries enable row level security;
alter table profile_history enable row level security;
alter table requests enable row level security;
alter table picks enable row level security;
alter table pick_feedback enable row level security;
alter table threads enable row level security;
alter table thread_participants enable row level security;
alter table messages enable row level security;
alter table thread_outcomes enable row level security;
alter table helper_reply_assessments enable row level security;
alter table lantern_events enable row level security;

create policy "own rows" on onboarding_answers
  for all using (user_id = auth.uid());
create policy "own rows" on profiles
  for all using (user_id = auth.uid());
create policy "own rows" on profile_history
  for select using (user_id = auth.uid());
create policy "own rows" on pick_feedback
  for all using (user_id = auth.uid());
create policy "own rows" on thread_outcomes
  for all using (user_id = auth.uid());
