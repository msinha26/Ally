-- =====================================================================
-- Bring the live database back in step with the code.  2026-12-20
--
-- Measured against project czmvrxtzvxqhlhllgxfh on 2026-12-20 by reading
-- PostgREST's own schema introspection. The live database had:
--
--   * 15 of the 23 tables the app writes to. The eight below did not
--     exist, so every write to them returned 404.
--   * no users.deleted_at, so the account-deletion stamp returned 400.
--   * seven of the ten pick_feedback_action values - no 'unsave',
--     'unlike', 'undislike' - so every un-bookmark returned 400.
--
-- None of it was visible from inside the app: persist.mirror catches its
-- own failures by design, so a ledger write can never break a screen.
--
-- Everything here is already in supabase/schema.sql. This file is only
-- the DELTA, so there is less to read before running it on live data.
-- Every statement is safe to run twice.
-- =====================================================================


-- ---------------------------------------------------------------------
-- STEP 1 - RUN THIS BLOCK ON ITS OWN, FIRST.
--
-- Postgres will not let a new enum value be USED in the same transaction
-- that adds it. Run these three, then run step 2 separately.
-- ---------------------------------------------------------------------

alter type pick_feedback_action add value if not exists 'unsave';
alter type pick_feedback_action add value if not exists 'unlike';
alter type pick_feedback_action add value if not exists 'undislike';


-- ---------------------------------------------------------------------
-- STEP 2 - everything else.
-- ---------------------------------------------------------------------

-- the account-deletion stamp
alter table users add column if not exists deleted_at timestamptz;

-- login sessions, every "where" gesture, bookmarks, votes on locals'
-- replies, and the home chatbot - each row with its own created_at.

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

create table if not exists saved_picks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  pick_id uuid not null references picks(id),
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, pick_id)
);
-- pick_id is the mirrored uuid; app_key is the id the unsave form posts back.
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

create table if not exists account_deletions (
  user_id uuid primary key references users(id),
  deleted_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- Row-level security.
--
-- The app server writes with the service key, which bypasses RLS by
-- design. RLS is here so that no CLIENT key can ever read another
-- person's rows - these tables hold sessions, locations and chat.
-- ---------------------------------------------------------------------

alter table sessions           enable row level security;
alter table search_events      enable row level security;
alter table saved_picks        enable row level security;
alter table response_feedback  enable row level security;
alter table chatbot_sessions   enable row level security;
alter table chatbot_messages   enable row level security;
alter table chatbot_feedback   enable row level security;
alter table account_deletions  enable row level security;

-- `create policy` has no IF NOT EXISTS, so each is dropped first to keep
-- this file re-runnable.
drop policy if exists "own rows" on sessions;
create policy "own rows" on sessions
  for all using (user_id = auth.uid());

drop policy if exists "own rows" on search_events;
create policy "own rows" on search_events
  for all using (user_id = auth.uid());

drop policy if exists "own rows" on saved_picks;
create policy "own rows" on saved_picks
  for all using (user_id = auth.uid());

drop policy if exists "own rows" on response_feedback;
create policy "own rows" on response_feedback
  for all using (user_id = auth.uid());

drop policy if exists "own rows" on chatbot_sessions;
create policy "own rows" on chatbot_sessions
  for all using (user_id = auth.uid());

drop policy if exists "own rows" on chatbot_messages;
create policy "own rows" on chatbot_messages
  for all using (user_id = auth.uid());

drop policy if exists "own rows" on chatbot_feedback;
create policy "own rows" on chatbot_feedback
  for all using (user_id = auth.uid());

drop policy if exists "own rows" on account_deletions;
create policy "own rows" on account_deletions
  for all using (user_id = auth.uid());

-- =====================================================================
-- After running both steps, 23 tables should be exposed and
-- pick_feedback_action should have ten values.
-- =====================================================================
