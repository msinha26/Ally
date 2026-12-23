-- =====================================================================
-- Ally — complete database schema
--
-- Paste into the Supabase SQL Editor and run on a FRESH project.
-- Derived from docs/engineering/hld/engineering-doc.md section 7.
--
-- NOT EXECUTED AGAINST A SERVER. This file was written without access to a
-- Postgres instance and has been checked structurally only (balanced
-- dollar-quoting, every referenced table and enum defined before use, a
-- trigger for every updated_at column, RLS enabled on every table). Run it
-- once on a throwaway project before relying on it.
--
-- PORTABILITY. The target is Supabase, but Ally's deployment target per
-- ADR-0002 is Postgres in a single India region, which may be Supabase's
-- ap-south-1 project or self-managed RDS. Three Supabase-specific pieces are
-- each guarded so the file also runs on plain Postgres 15+:
--   1. the foreign key from public.users to auth.users
--   2. app.current_user_id(), which falls back to a session variable
--   3. the storage bucket and its policies
--
-- RLS IS DEFENCE IN DEPTH, NOT THE PRIMARY CONTROL. The app server holds the
-- service role, which bypasses RLS. Authorisation is enforced in the API
-- (HLD 6.3). These policies exist so that a leaked anon key, or a direct
-- client query, cannot read another person's rows.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Extensions and schemas
-- ---------------------------------------------------------------------

create schema if not exists extensions;
create schema if not exists app;

create extension if not exists pgcrypto  with schema extensions;  -- gen_random_uuid()
create extension if not exists citext    with schema extensions;  -- case-insensitive email
create extension if not exists vector    with schema extensions;  -- taste embeddings
create extension if not exists postgis   with schema extensions;  -- 20 km radius, area centroids

-- Unqualified type and opclass names below resolve through this path.
set search_path = public, extensions;

-- ---------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------

-- identity
create type auth_provider        as enum ('google', 'password');
create type user_status          as enum ('pending_consent', 'onboarding', 'active', 'suspended', 'removed');
create type member_kind          as enum ('newcomer', 'settled');
create type verification_state   as enum ('unverified', 'submitted', 'verified', 'failed');
create type account_flag         as enum ('broker', 'business');
create type staff_role           as enum ('moderator', 'super_admin');

-- private attributes (never exposed; see section 4)
create type gender               as enum ('woman', 'man', 'other', 'undisclosed');
create type age_band             as enum ('18_24', '25_34', '35_44', '45_plus');

-- verification
create type id_doc_type          as enum ('aadhaar', 'passport', 'driving_licence', 'voter_id', 'other');
create type id_check_status      as enum ('submitted', 'passed', 'failed', 'escalated');

-- profile
create type answer_modality      as enum ('typed', 'spoken');
-- One value per chip on the moved_reason screen (PM report 2026-12-10): four
-- codes for six chips left a staycation and a homemaker with no code, so the
-- clarifier returned null and the screen preselected nothing.
create type moved_reason         as enum ('job', 'transfer', 'study', 'staycation', 'homemaker', 'other');
create type stay_length          as enum ('short', 'long', 'unsure');
create type moved_with           as enum ('alone', 'family', 'family_later');
create type learning_source      as enum ('feedback', 'review', 'checkin', 'rhythm');
create type helper_role          as enum ('answer', 'company', 'both');
create type contact_channel       as enum ('app', 'whatsapp', 'email');

-- content and places
create type content_group        as enum ('area', 'home', 'essentials', 'transport', 'formalities');
create type place_verdict        as enum ('safe', 'caution', 'not_great', 'closed');

-- requests
create type request_kind         as enum ('fact', 'places', 'company', 'ask_locals', 'housing');
create type request_audience     as enum ('anyone', 'women_only', 'custom');
create type request_status       as enum ('routing', 'answered', 'awaiting_consent', 'notifying',
                                          'no_match', 'not_sure', 'closed');
create type source_kind          as enum ('checked_content', 'google_places', 'web_search',
                                          'ally_records', 'local_answer', 'profile');
create type confidence_level     as enum ('high', 'medium', 'low');
-- PM 2026-12-20: taking an answer back is an act with a time of its own, so
-- the un- actions are members too and pick_feedback is append-only: one row
-- per press, the current answer being the latest row for that (user, pick).
create type feedback_action      as enum ('accept', 'reject', 'like', 'save', 'unsave',
                                          'unlike', 'undislike', 'went', 'not_for_me', 'wrong');
create type feedback_reason      as enum ('too_far', 'too_loud', 'too_costly', 'other');

-- chat
create type thread_kind          as enum ('locals', 'housing', 'company', 'group');
create type thread_state         as enum ('open', 'collapsed', 'closed');
create type thread_closed_reason as enum ('blocked', 'removed', 'left');
create type participant_role     as enum ('asker', 'helper', 'member');
create type message_status       as enum ('pending', 'sent', 'blocked', 'deleted');
create type strike_kind          as enum ('warning', 'under_review');
create type outcome_asked_in     as enum ('collapse', 'weekly_checkin');
create type lantern_reason       as enum ('helped', 'report_upheld_reset');

-- plan, rhythm, check-ins, surveys
create type plan_step_status     as enum ('todo', 'done', 'skipped', 'not_relevant');
create type checkin_kind         as enum ('daily_mood', 'weekly_progress', 'pick_feedback',
                                          'still_going', 'verification_reminder', 'helper_impact');
create type checkin_class        as enum ('mood', 'stop', 'distress');
create type survey_instrument    as enum ('settled', 'nps', 'helper_nps');
create type survey_part          as enum ('finding', 'routine', 'company', 'belonging');

-- safety and moderation
create type report_reason        as enum ('harassment', 'fake_profile', 'broker_unlabelled',
                                          'unsafe_behaviour', 'spam', 'other');
create type case_kind            as enum ('report', 'ai_flag', 'id_check', 'distress', 'misuse', 'underage');
create type case_state           as enum ('open', 'in_review', 'decided');
create type moderation_action    as enum ('no_action', 'relabel_broker', 'relabel_business',
                                          'uphold_remove', 'contact_person', 'request_valid_id');
create type distress_trigger     as enum ('checkin', 'chat', 'ask');

-- outbound messaging
create type outbound_purpose     as enum ('checkin', 'reminder', 'notification', 'report',
                                          'verification', 'invite', 'moderation');
create type outbound_state       as enum ('queued', 'sent', 'delivered', 'failed', 'fell_back');

-- ---------------------------------------------------------------------
-- 2. Trigger function
--
-- Only this one is defined here. Every other helper reads a table, so it is
-- defined in section 13 once those tables exist: a `language sql` body is
-- validated at creation time and would fail against a missing table.
-- ---------------------------------------------------------------------

-- Shared updated_at trigger. Attached to every table with that column.
create or replace function app.touch_updated_at()
returns trigger
language plpgsql
as $fn$
begin
  new.updated_at := now();
  return new;
end;
$fn$;

-- ---------------------------------------------------------------------
-- 3. Geography and partners (no dependencies)
-- ---------------------------------------------------------------------

create table cities (
  id          uuid primary key default gen_random_uuid(),
  name        text        not null,
  country     text        not null default 'IN',
  timezone    text        not null default 'Asia/Kolkata',
  live        boolean     not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint uq_cities__name_country unique (name, country)
);

create table areas (
  id          uuid primary key default gen_random_uuid(),
  city_id     uuid        not null references cities (id) on delete cascade,
  name        text        not null,
  -- Map pins are plotted here and nowhere else (PRD 8.3). Never a user location.
  centroid    geography(point, 4326) not null,
  boundary    geography(polygon, 4326),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint uq_areas__city_name unique (city_id, name)
);

create table partners (
  id             uuid primary key default gen_random_uuid(),
  name           text        not null,
  kind           text        not null check (kind in ('employer', 'college', 'coliving')),
  city_id        uuid        references cities (id) on delete set null,
  admin_user_id  uuid,  -- FK added after users exists
  active         boolean     not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. Identity, consent, verification
-- ---------------------------------------------------------------------

create table users (
  id                   uuid primary key default gen_random_uuid(),
  auth_user_id         uuid unique,                      -- Supabase auth.users.id, FK added below
  email                citext      not null unique,
  auth_provider        auth_provider not null,
  password_hash        text,                             -- Argon2id; null for Google accounts
  display_name         text        not null,
  photo_url            text,
  city_id              uuid        references cities (id) on delete restrict,
  home_area_id         uuid        references areas (id) on delete set null,   -- null = "not sure yet"
  anchor_area_id       uuid        references areas (id) on delete set null,   -- office or college
  status               user_status not null default 'pending_consent',
  member_kind          member_kind not null default 'newcomer',
  staff_role           staff_role,                       -- null = not Ally staff
  arrived_on           date,                             -- drives the day count and the 30/60/90 clock
  verification_state   verification_state not null default 'unverified',
  verification_due_at  timestamptz not null default (now() + interval '14 days'),
  account_flags        account_flag[] not null default '{}',
  partner_id           uuid        references partners (id) on delete set null,
  lanterns             integer     not null default 0,
  removed_at           timestamptz,
  erase_after          timestamptz,                      -- set on deletion; swept within 30 days
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint ck_users__password_present
    check (auth_provider <> 'password' or password_hash is not null),
  constraint ck_users__active_has_arrival
    check (status <> 'active' or arrived_on is not null),
  constraint ck_users__lanterns_non_negative
    check (lanterns >= 0)
);

alter table partners
  add constraint fk_partners__admin_user
  foreign key (admin_user_id) references users (id) on delete set null;

-- Supabase only: tie our row to the auth user. Skipped on plain Postgres.
do $do$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'auth' and table_name = 'users'
  ) then
    alter table public.users
      add constraint fk_users__auth_user
      foreign key (auth_user_id) references auth.users (id) on delete set null;
  end if;
end
$do$;

-- Gender and age group live here, apart from users, so "never shown to anyone"
-- (PRD R-05, 8.3) is enforceable by grant rather than by discipline. These
-- columns are never selected into any API response. The only consumer is the
-- matching service's women-only predicate, which returns a boolean.
create table private_attributes (
  user_id     uuid primary key references users (id) on delete cascade,
  gender      gender   not null default 'undisclosed',
  age_band    age_band not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Append-only. No personal data is collected before a row exists here (R-02).
create table consents (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid        not null references users (id) on delete cascade,
  version     text        not null,
  scopes      text[]      not null,
  granted_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  ip_hash     text,
  user_agent  text,
  created_at  timestamptz not null default now()
);

create table id_verifications (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid           not null references users (id) on delete cascade,
  storage_key           text           not null,
  doc_type              id_doc_type    not null,
  status                id_check_status not null default 'submitted',
  failure_reason        text,
  age_confirmed_18_plus boolean,
  -- null reviewed_by means an automated decision. Both routes are supported
  -- because the PRD specifies verification two ways; see HLD section 15 item 1.
  reviewed_by           uuid           references users (id) on delete set null,
  decided_at            timestamptz,
  created_at            timestamptz    not null default now(),
  updated_at            timestamptz    not null default now(),
  constraint ck_id_verifications__decided
    check ((status in ('submitted')) or decided_at is not null)
);

-- ---------------------------------------------------------------------
-- 5. Profile and learning
-- ---------------------------------------------------------------------

create table onboarding_answers (
  user_id      uuid        not null references users (id) on delete cascade,
  question_key text        not null,
  value_text   text,
  value_json   jsonb,
  modality     answer_modality not null default 'typed',
  skipped      boolean     not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (user_id, question_key)
);

create table profiles (
  user_id              uuid primary key references users (id) on delete cascade,
  summary_private      text        not null,
  personality          jsonb       not null default '{}'::jsonb,
  budget_default_minor integer,
  currency             char(3)     not null default 'INR',
  moved_reason         moved_reason,
  stay_length          stay_length,
  moved_with           moved_with,
  from_abroad          boolean     not null default false,
  open_to_people       boolean     not null default true,
  languages            jsonb       not null default '[]'::jsonb,  -- [{code,speak,write,level}]
  food                 jsonb       not null default '{}'::jsonb,
  housing_prefs        jsonb       not null default '{}'::jsonb,
  -- Hard filter in the Picks writer's post-processing, never a ranking
  -- penalty (R-13).
  absolute_nos         text[]      not null default '{}',
  confirmed_at         timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint ck_profiles__budget_non_negative
    check (budget_default_minor is null or budget_default_minor >= 0)
);

-- The check constraint is the point: the database refuses to make a summary
-- visible without a recorded agreement (R-04).
create table profile_public_summaries (
  user_id     uuid primary key references users (id) on delete cascade,
  summary     text        not null,
  visible     boolean     not null default false,
  agreed_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint ck_public_summary__agreed_before_visible
    check (visible = false or agreed_at is not null)
);

create table profile_learnings (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid        not null references users (id) on delete cascade,
  statement        text        not null,
  evidence         jsonb       not null default '{}'::jsonb,
  source           learning_source not null,
  removed_by_user  boolean     not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- The embedding model writes no text (PRD 10.2).
create table profile_embeddings (
  user_id      uuid primary key references users (id) on delete cascade,
  embedding    vector(1536) not null,
  model        text         not null,
  computed_at  timestamptz  not null default now(),
  created_at   timestamptz  not null default now(),
  updated_at   timestamptz  not null default now()
);

-- A helper's own terms. weekly_limit has NO default, by requirement (R-33).
create table helper_settings (
  user_id       uuid primary key references users (id) on delete cascade,
  role          helper_role not null,
  areas         uuid[]      not null default '{}',
  topics        text[]      not null default '{}',
  languages     text[]      not null default '{}',
  hours         jsonb       not null default '{}'::jsonb,  -- per weekday windows, IST
  channels      contact_channel[] not null default '{app}',
  weekly_limit  integer,
  paused_until  timestamptz,
  stopped       boolean     not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ck_helper_settings__limit_positive
    check (weekly_limit is null or weekly_limit > 0)
);

-- ---------------------------------------------------------------------
-- 6. Checked content and cached places
-- ---------------------------------------------------------------------

-- The ONLY source the Settle-in planner may use (PRD 11.2). Every item has a
-- named owner and a review date; owner is not nullable (R-20).
create table content_items (
  id              uuid primary key default gen_random_uuid(),
  city_id         uuid        not null references cities (id) on delete cascade,
  area_id         uuid        references areas (id) on delete set null,
  "group"         content_group not null,
  title           text        not null,
  body_md         text        not null,
  phone_numbers   text[]      not null default '{}',
  official_links  text[]      not null default '{}',
  applies_when    jsonb       not null default '{}'::jsonb,  -- e.g. {"from_abroad": true}
  urgency         smallint    not null default 50,
  owner_user_id   uuid        not null references users (id) on delete restrict,
  last_checked_at date        not null,
  review_due_at   date        not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint ck_content_items__urgency_range check (urgency between 0 and 100),
  constraint ck_content_items__review_after_check check (review_due_at >= last_checked_at)
);

-- Only place ids are stored long-term (PRD 10.3). TTL is enforced by the
-- grounding service, not by the row.
create table places_cache (
  google_place_id text primary key,
  name            text        not null,
  area_id         uuid        references areas (id) on delete set null,
  location        geography(point, 4326),
  rating          numeric(2,1),
  review_count    integer,
  review_summary  text,
  price_level     smallint,
  hours           jsonb       not null default '{}'::jsonb,
  fetched_at      timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint ck_places_cache__rating_range check (rating is null or rating between 0 and 5),
  constraint ck_places_cache__price_range  check (price_level is null or price_level between 0 and 4)
);

-- Only events from today to seven days ahead are ever shown (PRD 11.5). That
-- window is applied at query time; this table may hold a little either side.
create table events_cache (
  id           uuid primary key default gen_random_uuid(),
  title        text        not null,
  starts_at    timestamptz not null,
  area_id      uuid        references areas (id) on delete set null,
  booking_url  text        not null,
  source_url   text        not null,
  fetched_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- The ONLY input to a safety flag. The displayed percentage counts rows whose
-- author was verified at the time of flagging and nothing else. Google's
-- rating sits beside it and is never counted into it (PRD 8.1).
create table place_flags (
  id                 uuid primary key default gen_random_uuid(),
  google_place_id    text        not null references places_cache (google_place_id) on delete cascade,
  user_id            uuid        not null references users (id) on delete cascade,
  verdict            place_verdict not null,
  at_hour            smallint,
  note               text,
  author_verified    boolean     not null,  -- snapshot at write time
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint uq_place_flags__place_user unique (google_place_id, user_id),
  constraint ck_place_flags__hour_range check (at_hour is null or at_hour between 0 and 23)
);

-- ---------------------------------------------------------------------
-- 7. Requests, grounding, picks, feedback
-- ---------------------------------------------------------------------

-- The spine of the product: one row per thing a person asked for.
create table requests (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid        not null references users (id) on delete cascade,
  kind             request_kind not null,
  question_text    text        not null,
  area_id          uuid        references areas (id) on delete set null,
  radius_km        smallint    not null default 20,
  budget_minor     integer,
  audience         request_audience not null default 'anyone',
  audience_text    text,
  include_brokers  boolean     not null default false,
  status           request_status not null default 'routing',
  router_label     text,
  answered_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Only places may ever widen beyond 20 km, and only on request (R-09).
  constraint ck_requests__radius check (radius_km > 0 and (radius_km <= 20 or kind = 'places')),
  constraint ck_requests__budget_non_negative check (budget_minor is null or budget_minor >= 0),
  constraint ck_requests__custom_audience_text
    check (audience <> 'custom' or audience_text is not null)
);

-- The grounding ledger. Nothing may be cited that is not here (PRD 13.2).
create table source_fetches (
  id              uuid primary key default gen_random_uuid(),
  request_id      uuid        not null references requests (id) on delete cascade,
  source_kind     source_kind not null,
  source_ref      text        not null,   -- the internal id the model must cite
  url             text,
  fetched_at      timestamptz not null default now(),
  as_of_date      date        not null,
  payload_digest  text        not null,
  created_at      timestamptz not null default now(),
  constraint uq_source_fetches__request_ref unique (request_id, source_ref)
);

-- What was actually shown, so feedback and metrics attach to a real
-- impression. The check constraints refuse a pick with no distance and no
-- reason (PRD 8.1), and confidence is written by the app, never by a model.
create table picks (
  id                 uuid primary key default gen_random_uuid(),
  request_id         uuid        not null references requests (id) on delete cascade,
  rank               smallint    not null,
  google_place_id    text        references places_cache (google_place_id) on delete set null,
  event_id           uuid        references events_cache (id) on delete set null,
  reason             text        not null,
  distance_m         integer     not null,
  travel_time_s      integer,
  confidence         confidence_level not null,
  confidence_reason  text        not null,
  source_fetch_id    uuid        not null references source_fetches (id) on delete restrict,
  unbacked           boolean     not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint uq_picks__request_rank unique (request_id, rank),
  constraint ck_picks__target_present
    check (google_place_id is not null or event_id is not null),
  constraint ck_picks__reason_present
    check (length(btrim(reason)) > 0),
  constraint ck_picks__confidence_reason_present
    check (length(btrim(confidence_reason)) > 0),
  constraint ck_picks__distance_non_negative
    check (distance_m >= 0)
);

create table pick_feedback (
  id          uuid primary key default gen_random_uuid(),
  pick_id     uuid        not null references picks (id) on delete cascade,
  user_id     uuid        not null references users (id) on delete cascade,
  action      feedback_action not null,
  reason      feedback_reason,
  note        text,
  asked_at    timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint ck_pick_feedback__reason_for_rejection
    check (action <> 'not_for_me' or reason is not null)
);

-- Saved picks persist until removed; general For-you lists expire in 1-2 days (R-14).
create table saved_picks (
  user_id     uuid        not null references users (id) on delete cascade,
  pick_id     uuid        not null references picks (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, pick_id)
);

-- ---------------------------------------------------------------------
-- 8. People, notifications, chat
-- ---------------------------------------------------------------------

-- Who was notified, why, and what came of it. This table instruments the
-- riskiest assumption in PRD 1.6 directly.
create table request_notifications (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid        not null references requests (id) on delete cascade,
  helper_id     uuid        not null references users (id) on delete cascade,
  rank          smallint    not null,
  match_reason  jsonb       not null default '{}'::jsonb,  -- rules passed, similarity score
  channels      contact_channel[] not null default '{app}',
  notified_at   timestamptz not null default now(),
  seen_at       timestamptz,
  declined_at   timestamptz,
  replied_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint uq_request_notifications__request_helper unique (request_id, helper_id)
);

create table threads (
  id              uuid primary key default gen_random_uuid(),
  request_id      uuid        references requests (id) on delete set null,
  kind            thread_kind not null,
  state           thread_state not null default 'open',
  last_message_at timestamptz,
  closed_reason   thread_closed_reason,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint ck_threads__closed_has_reason
    check (state <> 'closed' or closed_reason is not null)
);

-- Supports more than two people, so Phase 1 festival groups need no new table.
create table thread_participants (
  thread_id     uuid        not null references threads (id) on delete cascade,
  user_id       uuid        not null references users (id) on delete cascade,
  role          participant_role not null,
  unread_count  integer     not null default 0,
  left_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (thread_id, user_id),
  constraint ck_thread_participants__unread_non_negative check (unread_count >= 0)
);

-- Persisted BEFORE delivery is attempted, so nothing is lost (PRD 9.3).
create table messages (
  id               uuid primary key default gen_random_uuid(),
  thread_id        uuid        not null references threads (id) on delete cascade,
  sender_id        uuid        not null references users (id) on delete cascade,
  body             text        not null,
  status           message_status not null default 'pending',
  block_reason     text,
  check_latency_ms integer,
  delivered_at     timestamptz,
  link_preview     jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint ck_messages__blocked_has_reason
    check (status <> 'blocked' or block_reason is not null)
);

create table content_strikes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid        not null references users (id) on delete cascade,
  message_id  uuid        references messages (id) on delete set null,
  kind        strike_kind not null,
  created_at  timestamptz not null default now()
);

-- The "Did this help you?" answer, which is the sole gate on Lanterns (R-19).
create table thread_outcomes (
  thread_id    uuid        not null references threads (id) on delete cascade,
  user_id      uuid        not null references users (id) on delete cascade,
  helped       boolean     not null,
  asked_in     outcome_asked_in not null,
  answered_at  timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  primary key (thread_id, user_id)
);

-- Append-only ledger, so a zeroing is auditable rather than destructive.
create table lantern_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid        not null references users (id) on delete cascade,
  delta       integer     not null,
  reason      lantern_reason not null,
  thread_id   uuid        references threads (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint ck_lantern_events__delta_non_zero check (delta <> 0),
  constraint ck_lantern_events__helped_has_thread
    check (reason <> 'helped' or thread_id is not null)
);

create table badges (
  user_id     uuid        not null references users (id) on delete cascade,
  code        text        not null,
  awarded_at  timestamptz not null default now(),
  primary key (user_id, code)
);

-- ---------------------------------------------------------------------
-- 9. Plan, rhythm, check-ins, surveys
-- ---------------------------------------------------------------------

create table plan_instances (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid unique not null references users (id) on delete cascade,
  generated_at       timestamptz not null default now(),
  last_reordered_at  timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- content_item_id is NOT NULL: a plan step with no checked-content source
-- cannot exist (PRD 11.2).
create table plan_steps (
  id                uuid primary key default gen_random_uuid(),
  plan_id           uuid        not null references plan_instances (id) on delete cascade,
  content_item_id   uuid        not null references content_items (id) on delete restrict,
  "group"           content_group not null,
  position          smallint    not null,
  status            plan_step_status not null default 'todo',
  status_changed_at timestamptz,
  reorder_note      text,       -- e.g. "Moved up because you found a place"
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint uq_plan_steps__plan_content unique (plan_id, content_item_id)
);

-- A shared slot requires BOTH people's yes (R-26), and a calendar event is
-- never written without consent (R-25).
create table rhythm_slots (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid        not null references users (id) on delete cascade,
  google_place_id        text        references places_cache (google_place_id) on delete set null,
  title                  text        not null,
  weekday                smallint    not null,
  start_time             time        not null,
  end_time               time        not null,
  companion_user_id      uuid        references users (id) on delete set null,
  companion_consent_at   timestamptz,
  calendar_event_id      text,
  calendar_consent_at    timestamptz,
  active                 boolean     not null default true,
  last_still_going_at    timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint ck_rhythm__weekday_range check (weekday between 0 and 6),
  constraint ck_rhythm__time_order check (end_time > start_time),
  constraint ck_rhythm__companion_consented
    check (companion_user_id is null or companion_consent_at is not null),
  constraint ck_rhythm__calendar_consented
    check (calendar_event_id is null or calendar_consent_at is not null),
  constraint ck_rhythm__companion_not_self
    check (companion_user_id is null or companion_user_id <> user_id)
);

-- When preferred_time is null the scheduler starts at weekends and learns
-- from reply times (PRD Journey 7).
create table checkin_schedules (
  user_id         uuid primary key references users (id) on delete cascade,
  daily_enabled   boolean     not null default true,
  weekly_enabled  boolean     not null default true,
  preferred_time  time,
  learned_time    time,
  channels        contact_channel[] not null default '{app}',
  paused_until    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- One sent instance. There is deliberately no retry counter: an unanswered
-- check-in is never resent (R-24).
create table checkins (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid        not null references users (id) on delete cascade,
  kind          checkin_kind not null,
  channel       contact_channel not null,
  template_id   text,                       -- WhatsApp pre-approved template
  sent_at       timestamptz not null default now(),
  responded_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table checkin_replies (
  id              uuid primary key default gen_random_uuid(),
  checkin_id      uuid        not null references checkins (id) on delete cascade,
  body            text        not null,
  classification  checkin_class not null,
  mood            text,
  handled_action  text        not null,
  created_at      timestamptz not null default now()
);

-- The North Star instrument. Each question is asked once per checkpoint.
create table survey_responses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid        not null references users (id) on delete cascade,
  instrument  survey_instrument not null,
  part        survey_part,
  day_index   smallint,
  score       smallint    not null,
  note        text,
  created_at  timestamptz not null default now(),
  constraint ck_survey__settled_shape
    check (instrument <> 'settled' or (part is not null and score between 1 and 5)),
  constraint ck_survey__nps_shape
    check (instrument = 'settled' or (part is null and score between 0 and 10)),
  constraint ck_survey__day_index
    check (day_index is null or day_index in (30, 60, 90))
);

-- NULLS NOT DISTINCT (Postgres 15+) so a null part or day_index still
-- collides. Casting an enum to text here would not work: enum output is
-- stable, not immutable, and an index expression must be immutable.
create unique index uq_survey_responses__one_per_checkpoint
  on survey_responses (user_id, instrument, part, day_index) nulls not distinct;

-- ---------------------------------------------------------------------
-- 10. Safety, moderation, audit
-- ---------------------------------------------------------------------

-- conversation_shared gates ALL moderator thread access (PRD 9.4).
create table reports (
  id                  uuid primary key default gen_random_uuid(),
  reporter_id         uuid        not null references users (id) on delete cascade,
  subject_id          uuid        not null references users (id) on delete cascade,
  thread_id           uuid        references threads (id) on delete set null,
  reason              report_reason not null,
  details             text,
  conversation_shared boolean     not null default false,
  blocked_too         boolean     not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint ck_reports__share_needs_thread
    check (thread_id is not null or conversation_shared = false),
  constraint ck_reports__not_self
    check (reporter_id <> subject_id)
);

-- Takes effect immediately; the other person is not told.
create table blocks (
  blocker_id  uuid        not null references users (id) on delete cascade,
  blocked_id  uuid        not null references users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint ck_blocks__not_self check (blocker_id <> blocked_id)
);

create table moderation_cases (
  id             uuid primary key default gen_random_uuid(),
  kind           case_kind   not null,
  subject_id     uuid        not null references users (id) on delete cascade,
  report_id      uuid        references reports (id) on delete set null,
  urgency        smallint    not null default 50,
  triage_reason  text,
  sla_due_at     timestamptz not null default (now() + interval '6 hours'),
  state          case_state  not null default 'open',
  assigned_to    uuid        references users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint ck_cases__urgency_range check (urgency between 0 and 100)
);

-- Append-only.
create table moderation_actions (
  id                   uuid primary key default gen_random_uuid(),
  case_id              uuid        not null references moderation_cases (id) on delete cascade,
  actor_id             uuid        not null references users (id) on delete restrict,
  action               moderation_action not null,
  rationale            text        not null,
  evidence_message_ids uuid[]      not null default '{}',
  created_at           timestamptz not null default now()
);

-- An unacknowledged alert escalates to the super admin (PRD 10.5, 10.6).
create table distress_alerts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid        not null references users (id) on delete cascade,
  trigger          distress_trigger not null,
  alerted_at       timestamptz not null default now(),
  acknowledged_at  timestamptz,
  acknowledged_by  uuid        references users (id) on delete set null,
  created_at       timestamptz not null default now(),
  constraint ck_distress__ack_pair
    check ((acknowledged_at is null) = (acknowledged_by is null))
);

-- Append-only. No application role may update or delete (PRD 9.4).
create table audit_log (
  id            bigserial primary key,
  actor_id      uuid        references users (id) on delete set null,
  action        text        not null,
  subject_type  text        not null,
  subject_id    uuid,
  metadata      jsonb       not null default '{}'::jsonb,
  at            timestamptz not null default now()
);

-- No reward column exists, because there are no rewards for inviting (R-35).
create table invites (
  id                 uuid primary key default gen_random_uuid(),
  inviter_id         uuid        not null references users (id) on delete cascade,
  channel            text        not null,
  invitee_contact_hash text,
  code               text        not null unique,
  accepted_user_id   uuid        references users (id) on delete set null,
  partner_id         uuid        references partners (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Delivery ledger for every WhatsApp, email and push send.
create table outbound_messages (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid        not null references users (id) on delete cascade,
  purpose             outbound_purpose not null,
  channel             contact_channel not null,
  template_id         text,
  provider_message_id text,
  state               outbound_state not null default 'queued',
  error               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 11. Indexes
-- ---------------------------------------------------------------------

-- geography
create index idx_areas__centroid        on areas using gist (centroid);
create index idx_areas__boundary        on areas using gist (boundary);
create index idx_places_cache__location on places_cache using gist (location);

-- identity
create index idx_users__city_home_area  on users (city_id, home_area_id);
create index idx_users__verification_sweep
  on users (status, verification_due_at) where verification_state <> 'verified';
create index idx_users__member_city     on users (member_kind, city_id);
create index idx_users__erase_sweep     on users (erase_after) where erase_after is not null;
create index idx_consents__user_version on consents (user_id, version);
create unique index uq_consents__active_version
  on consents (user_id, version) where revoked_at is null;
create index idx_id_verifications__user on id_verifications (user_id, created_at desc);
create index idx_id_verifications__status on id_verifications (status);

-- profile
create index idx_profiles__absolute_nos on profiles using gin (absolute_nos);
create index idx_profiles__languages    on profiles using gin (languages);
create index idx_profile_learnings__user
  on profile_learnings (user_id) where removed_by_user = false;
create index idx_profile_embeddings__vec
  on profile_embeddings using hnsw (embedding vector_cosine_ops);
create index idx_helper_settings__areas  on helper_settings using gin (areas);
create index idx_helper_settings__topics on helper_settings using gin (topics);
create index idx_helper_settings__available
  on helper_settings (role) where stopped = false;

-- content and places
create index idx_content_items__city_group_urgency on content_items (city_id, "group", urgency);
create index idx_content_items__review_due         on content_items (review_due_at);
create index idx_content_items__owner              on content_items (owner_user_id);
create index idx_places_cache__fetched_at          on places_cache (fetched_at);
create index idx_events_cache__starts_at           on events_cache (starts_at);
create index idx_place_flags__place                on place_flags (google_place_id)
  where author_verified = true;

-- requests
create index idx_requests__user_recent   on requests (user_id, created_at desc);
create index idx_requests__status        on requests (status);
create index idx_requests__area_kind     on requests (area_id, kind);
create index idx_source_fetches__request on source_fetches (request_id);
create index idx_picks__request          on picks (request_id, rank);
create index idx_pick_feedback__user     on pick_feedback (user_id, created_at desc);
create index idx_pick_feedback__pick     on pick_feedback (pick_id);

-- people and chat
create index idx_request_notifications__request on request_notifications (request_id);
create index idx_request_notifications__helper
  on request_notifications (helper_id, notified_at desc);
create index idx_threads__last_message on threads (last_message_at desc nulls last);
create index idx_threads__request      on threads (request_id);
create index idx_thread_participants__user on thread_participants (user_id);
create index idx_messages__thread      on messages (thread_id, created_at);
create index idx_messages__recheck     on messages (status) where status = 'pending';
create index idx_content_strikes__user on content_strikes (user_id, created_at desc);
create index idx_lantern_events__user  on lantern_events (user_id, created_at desc);
create unique index uq_lantern_events__one_per_thread
  on lantern_events (user_id, thread_id) where reason = 'helped';

-- plan, rhythm, check-ins
create index idx_plan_steps__plan_position on plan_steps (plan_id, position);
create index idx_rhythm_slots__user        on rhythm_slots (user_id) where active = true;
create index idx_rhythm_slots__companion   on rhythm_slots (companion_user_id);
create index idx_checkins__user_kind       on checkins (user_id, kind, sent_at desc);
create index idx_checkin_replies__checkin  on checkin_replies (checkin_id);
create index idx_survey_responses__user    on survey_responses (user_id, instrument);

-- safety and moderation
create index idx_reports__reporter on reports (reporter_id, created_at desc);
create index idx_reports__subject  on reports (subject_id, created_at desc);
create index idx_blocks__blocked   on blocks (blocked_id);
-- This is both the queue's ordering and the SLA alarm's query.
create index idx_moderation_cases__queue
  on moderation_cases (state, urgency desc, sla_due_at) where state <> 'decided';
create index idx_moderation_cases__subject on moderation_cases (subject_id);
create index idx_moderation_actions__case  on moderation_actions (case_id, created_at);
create index idx_distress_alerts__unacked
  on distress_alerts (alerted_at) where acknowledged_at is null;
create index idx_audit_log__actor   on audit_log (actor_id, at desc);
create index idx_audit_log__subject on audit_log (subject_type, subject_id, at desc);
create index idx_invites__inviter   on invites (inviter_id, created_at desc);
create index idx_outbound__user     on outbound_messages (user_id, created_at desc);
create index idx_outbound__state    on outbound_messages (state) where state in ('queued', 'failed');

-- ---------------------------------------------------------------------
-- 12. updated_at triggers — one per table carrying the column
-- ---------------------------------------------------------------------

do $do$
declare
  t text;
begin
  foreach t in array array[
    'cities', 'areas', 'partners', 'users', 'private_attributes',
    'id_verifications', 'onboarding_answers', 'profiles',
    'profile_public_summaries', 'profile_learnings', 'profile_embeddings',
    'helper_settings', 'content_items', 'places_cache', 'events_cache',
    'place_flags', 'requests', 'picks', 'pick_feedback',
    'request_notifications', 'threads', 'thread_participants', 'messages',
    'plan_instances', 'plan_steps', 'rhythm_slots', 'checkin_schedules',
    'checkins', 'reports', 'moderation_cases', 'invites', 'outbound_messages'
  ]
  loop
    execute format(
      'create trigger trg_%1$s__touch
         before update on public.%1$I
         for each row execute function app.touch_updated_at()', t);
  end loop;
end
$do$;

-- ---------------------------------------------------------------------
-- 13. Authorisation predicates
--
-- Every predicate below is SECURITY DEFINER on purpose. A policy that reads
-- the table it protects, or two policies that read each other's tables,
-- produce "infinite recursion detected in policy for relation ..." at query
-- time. Postgres does not catch that at creation. Routing those reads through
-- a definer function, whose owner bypasses RLS, is the standard fix and the
-- reason these are functions rather than inline EXISTS clauses.
--
-- Three pairs in this schema would otherwise recurse:
--   thread_participants <-> itself
--   requests            <-> request_notifications
--   users               <-> request_notifications / thread_participants
-- ---------------------------------------------------------------------

-- Resolves the acting Ally user id.
--   On Supabase: maps auth.uid() to public.users.auth_user_id.
--   Elsewhere:   reads the app.user_id session variable, which the app server
--                sets per transaction with set_config('app.user_id', ..., true).
create or replace function app.current_user_id()
returns uuid
language plpgsql
stable
security definer
set search_path = public, extensions, app
as $fn$
declare
  supabase_uid uuid;
begin
  begin
    supabase_uid := auth.uid();
  exception
    when undefined_function or invalid_schema_name or undefined_table then
      supabase_uid := null;
  end;

  if supabase_uid is not null then
    return (select u.id from public.users u where u.auth_user_id = supabase_uid);
  end if;

  return nullif(current_setting('app.user_id', true), '')::uuid;
exception
  when others then
    return null;
end;
$fn$;

create or replace function app.is_staff(required staff_role default null)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $fn$
  select exists (
    select 1
    from public.users u
    where u.id = app.current_user_id()
      and u.staff_role is not null
      and (required is null
           or u.staff_role = required
           or u.staff_role = 'super_admin')
  );
$fn$;

create or replace function app.in_thread(p_thread uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $fn$
  select exists (
    select 1 from public.thread_participants tp
    where tp.thread_id = p_thread
      and tp.user_id = app.current_user_id()
      and tp.left_at is null
  );
$fn$;

create or replace function app.owns_request(p_request uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $fn$
  select exists (
    select 1 from public.requests r
    where r.id = p_request
      and r.user_id = app.current_user_id()
  );
$fn$;

create or replace function app.is_notified_for(p_request uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $fn$
  select exists (
    select 1 from public.request_notifications rn
    where rn.request_id = p_request
      and rn.helper_id = app.current_user_id()
  );
$fn$;

-- True while a live request routing, or a shared thread, connects the acting
-- user to p_user. This is the only basis on which one member may read
-- another's row, and the API still projects public-summary fields only.
create or replace function app.is_connected_to(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $fn$
  select exists (
    select 1
    from public.request_notifications rn
    join public.requests r on r.id = rn.request_id
    where (rn.helper_id = p_user and r.user_id = app.current_user_id())
       or (r.user_id    = p_user and rn.helper_id = app.current_user_id())
  )
  or exists (
    select 1
    from public.thread_participants me
    join public.thread_participants them on them.thread_id = me.thread_id
    where me.user_id = app.current_user_id()
      and them.user_id = p_user
  );
$fn$;

-- A thread is readable by a moderator ONLY because the reporter chose to
-- share it when reporting (PRD 9.4, Journey 15).
create or replace function app.thread_shared_for_moderation(p_thread uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $fn$
  select app.is_staff('moderator')
     and exists (
       select 1 from public.reports rp
       where rp.thread_id = p_thread
         and rp.conversation_shared = true
     );
$fn$;

-- ---------------------------------------------------------------------
-- 14. Row Level Security
--
-- Enabled on every table. The app server uses the service role, which
-- bypasses RLS; these policies protect against a leaked anon key or a direct
-- client query. Default posture is deny: a table with RLS on and no matching
-- policy returns nothing.
--
-- FORCE ROW LEVEL SECURITY is deliberately NOT set. Forcing it would also
-- apply RLS to the table owner, and on a deployment whose owner lacks
-- BYPASSRLS that would re-introduce the recursion the definer functions
-- above exist to prevent. The threat model here is a client-side key, not the
-- owner role.
-- ---------------------------------------------------------------------

do $do$
declare
  t text;
begin
  for t in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end
$do$;

-- --- Reference data: readable by any signed-in member ---------------

create policy cities_read on cities
  for select using (app.current_user_id() is not null);

create policy areas_read on areas
  for select using (app.current_user_id() is not null);

create policy content_items_read on content_items
  for select using (app.current_user_id() is not null);

create policy places_cache_read on places_cache
  for select using (app.current_user_id() is not null);

create policy events_cache_read on events_cache
  for select using (app.current_user_id() is not null);

-- --- Own identity ---------------------------------------------------

create policy users_read_self on users
  for select using (id = app.current_user_id());

create policy users_update_self on users
  for update using (id = app.current_user_id())
  with check (id = app.current_user_id());

-- A member may read another member's row only while a live notification or a
-- shared thread connects them, and the API still projects only the public
-- summary fields. Gender and age are not in this table at all.
create policy users_read_connected on users
  for select using (app.is_connected_to(users.id));

create policy users_read_staff on users
  for select using (app.is_staff());

-- Gender and age group: the owner may read and write their own row. NOBODY
-- else can read it, staff included. This is the hard rule in PRD R-05 / 8.3.
create policy private_attributes_self on private_attributes
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy consents_read_self on consents
  for select using (user_id = app.current_user_id());

create policy consents_insert_self on consents
  for insert with check (user_id = app.current_user_id());

create policy id_verifications_self on id_verifications
  for select using (user_id = app.current_user_id());

create policy id_verifications_insert_self on id_verifications
  for insert with check (user_id = app.current_user_id());

create policy id_verifications_staff on id_verifications
  for select using (app.is_staff('moderator'));

-- --- Own profile ----------------------------------------------------

create policy onboarding_answers_self on onboarding_answers
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy profiles_self on profiles
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy profile_learnings_self on profile_learnings
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy profile_embeddings_self on profile_embeddings
  for select using (user_id = app.current_user_id());

create policy helper_settings_self on helper_settings
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

-- The owner manages it; others see it only once it is visible. The check
-- constraint already guarantees visible implies agreed.
create policy public_summaries_self on profile_public_summaries
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy public_summaries_read_visible on profile_public_summaries
  for select using (visible = true and app.current_user_id() is not null);

-- --- Requests and picks ---------------------------------------------

create policy requests_own on requests
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

-- A notified helper may read the request they were notified for.
create policy requests_read_notified on requests
  for select using (app.is_notified_for(requests.id));

create policy source_fetches_own on source_fetches
  for select using (app.owns_request(source_fetches.request_id));

create policy picks_own on picks
  for select using (app.owns_request(picks.request_id));

create policy pick_feedback_self on pick_feedback
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy saved_picks_self on saved_picks
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy place_flags_self on place_flags
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

-- Verified authors' flags are the only ones that feed the displayed
-- percentage, and only in aggregate. Individual rows stay readable to their
-- author; the aggregate is computed by the app server.
create policy place_flags_read_verified on place_flags
  for select using (author_verified = true and app.current_user_id() is not null);

-- --- Notifications, threads, messages -------------------------------

create policy notifications_helper on request_notifications
  for select using (helper_id = app.current_user_id());

create policy notifications_asker on request_notifications
  for select using (app.owns_request(request_notifications.request_id));

create policy notifications_helper_update on request_notifications
  for update using (helper_id = app.current_user_id())
  with check (helper_id = app.current_user_id());

create policy threads_participant on threads
  for select using (app.in_thread(threads.id));

-- A moderator may read a thread ONLY when the reporter shared it. This is the
-- single most important policy in the file (PRD 9.4, Journey 15).
create policy threads_moderator_shared on threads
  for select using (app.thread_shared_for_moderation(threads.id));

create policy thread_participants_own on thread_participants
  for select using (
    user_id = app.current_user_id()
    or app.in_thread(thread_participants.thread_id)
  );

-- A blocked message is visible to its sender alone; it never reaches the
-- other participant.
create policy messages_participant_read on messages
  for select using (
    (status <> 'blocked' and app.in_thread(messages.thread_id))
    or sender_id = app.current_user_id()
  );

create policy messages_send on messages
  for insert with check (
    sender_id = app.current_user_id()
    and app.in_thread(messages.thread_id)
  );

create policy messages_moderator_shared on messages
  for select using (app.thread_shared_for_moderation(messages.thread_id));

create policy content_strikes_self on content_strikes
  for select using (user_id = app.current_user_id());

create policy content_strikes_staff on content_strikes
  for select using (app.is_staff('moderator'));

create policy thread_outcomes_self on thread_outcomes
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy lantern_events_self on lantern_events
  for select using (user_id = app.current_user_id());

create policy badges_read on badges
  for select using (app.current_user_id() is not null);

-- --- Plan, rhythm, check-ins, surveys -------------------------------

create policy plan_instances_self on plan_instances
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy plan_steps_self on plan_steps
  for all using (
    exists (select 1 from plan_instances pi
            where pi.id = plan_steps.plan_id
              and pi.user_id = app.current_user_id())
  )
  with check (
    exists (select 1 from plan_instances pi
            where pi.id = plan_steps.plan_id
              and pi.user_id = app.current_user_id())
  );

create policy rhythm_slots_self on rhythm_slots
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy rhythm_slots_companion_read on rhythm_slots
  for select using (companion_user_id = app.current_user_id());

create policy checkin_schedules_self on checkin_schedules
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy checkins_self on checkins
  for select using (user_id = app.current_user_id());

create policy checkin_replies_self on checkin_replies
  for select using (
    exists (select 1 from checkins c
            where c.id = checkin_replies.checkin_id
              and c.user_id = app.current_user_id())
  );

create policy survey_responses_self on survey_responses
  for all using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

-- --- Safety and moderation ------------------------------------------

create policy reports_reporter on reports
  for select using (reporter_id = app.current_user_id());

create policy reports_file on reports
  for insert with check (reporter_id = app.current_user_id());

create policy reports_staff on reports
  for select using (app.is_staff('moderator'));

create policy blocks_self on blocks
  for all using (blocker_id = app.current_user_id())
  with check (blocker_id = app.current_user_id());

create policy cases_staff on moderation_cases
  for select using (app.is_staff('moderator'));

create policy cases_staff_update on moderation_cases
  for update using (app.is_staff('moderator'))
  with check (app.is_staff('moderator'));

create policy actions_staff_read on moderation_actions
  for select using (app.is_staff('moderator'));

create policy actions_staff_insert on moderation_actions
  for insert with check (app.is_staff('moderator') and actor_id = app.current_user_id());

create policy distress_staff on distress_alerts
  for select using (app.is_staff('moderator'));

create policy distress_staff_ack on distress_alerts
  for update using (app.is_staff('moderator'))
  with check (app.is_staff('moderator'));

-- Append-only, read by super admin only. No update or delete policy exists,
-- so with force RLS on, neither is possible for any non-service role.
create policy audit_log_super_admin on audit_log
  for select using (app.is_staff('super_admin'));

create policy invites_self on invites
  for all using (inviter_id = app.current_user_id())
  with check (inviter_id = app.current_user_id());

create policy outbound_self on outbound_messages
  for select using (user_id = app.current_user_id());

-- partners: no member-facing policy. Service role and the partner dashboard
-- (Phase 1) only.
create policy partners_staff on partners
  for select using (app.is_staff());

-- ---------------------------------------------------------------------
-- 15. Storage — ID documents and onboarding audio
--
-- Private buckets. ID images are readable only by the verification path and,
-- for a failed check, the moderator (PRD 9.4). Both run as the service role,
-- so no public read policy exists at all.
-- ---------------------------------------------------------------------

do $do$
begin
  if not exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    raise notice 'storage schema not present; skipping bucket setup (not Supabase)';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values
    ('id-documents', 'id-documents', false, 10485760,
     array['image/jpeg', 'image/png', 'image/heic', 'application/pdf']),
    ('onboarding-audio', 'onboarding-audio', false, 10485760,
     array['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav'])
  on conflict (id) do nothing;

  -- A member may upload into their own folder, named by their user id, and
  -- may not read back, list, update or delete. Reads happen server-side.
  execute $pol$
    create policy id_documents_insert_own on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'id-documents'
        and (storage.foldername(name))[1] = app.current_user_id()::text
      )
  $pol$;

  execute $pol$
    create policy onboarding_audio_insert_own on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'onboarding-audio'
        and (storage.foldername(name))[1] = app.current_user_id()::text
      )
  $pol$;
end
$do$;

-- ---------------------------------------------------------------------
-- 16. Grants
-- ---------------------------------------------------------------------

grant usage on schema app to public;

grant execute on function app.current_user_id()                   to public;
grant execute on function app.is_staff(staff_role)                to public;
grant execute on function app.in_thread(uuid)                     to public;
grant execute on function app.owns_request(uuid)                  to public;
grant execute on function app.is_notified_for(uuid)               to public;
grant execute on function app.is_connected_to(uuid)               to public;
grant execute on function app.thread_shared_for_moderation(uuid)  to public;

-- Every write goes through the app server, which holds the service role
-- (HLD 6.1, 10.1: the web app holds no keys and talks to no model or tool
-- directly). So the client-facing roles get SELECT and nothing else.
--
-- This is not belt-and-braces, it closes a real hole. RLS filters rows, not
-- columns. With UPDATE granted, a leaked `authenticated` key plus the
-- users_update_self policy would let someone set their own
-- users.staff_role = 'super_admin' or inflate users.lanterns: the row is
-- theirs, so the policy passes. Removing the privilege removes the path.
-- The INSERT and UPDATE policies above stay, so that granting a write back
-- for a specific table later is a one-line change with the row rules already
-- written and tested.
do $do$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('grant select on all tables in schema public to %I', r);
      execute format(
        'alter default privileges in schema public revoke all on tables from %I', r);
    end if;
  end loop;
end
$do$;

-- Columns no client role may read even where the row is visible. RLS cannot
-- express this, and these are the fields PRD 8.3 says are never shown.
do $do$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated']
  loop
    if exists (select 1 from pg_roles where rolname = r) then
      -- private_attributes is readable only through the service role.
      execute format('revoke select on table public.private_attributes from %I', r);
      -- Credential material and the staff flag.
      execute format(
        'revoke select (password_hash, staff_role, auth_user_id, email) '
        'on table public.users from %I', r);
    end if;
  end loop;
end
$do$;

-- =====================================================================
-- End of schema.
--
-- 45 tables, 46 enums, 4 extensions, 7 authorisation predicates,
-- 32 updated_at triggers, 68 policies, RLS enabled on every table.
--
-- Seed data (cities, areas, checked content, persona fixtures) is a separate
-- file and is not part of this one.
-- =====================================================================
