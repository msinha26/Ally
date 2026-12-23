-- Two columns the live database does not have.
--
-- 1. anchor_goes_out is NEW (PM 2026-12-20): a home-schooled student was
--    asked "Since you are a student, what is your college/university name
--    and address in Mahe?", marked Mandatory. There is no college. The six
--    occupation chips say WHAT a person does and none says WHERE the day
--    happens, so the fact is now a closed-set question of its own, and its
--    answer gates both the address question and the 10 km question.
--
-- 2. anchor_near has been in supabase/schema.sql since the 2026-12-06
--    column audit but was NEVER APPLIED here, and nothing wrote it either.
--    Wiring the write without the column turned the whole profiles PATCH
--    into a 400 (PGRST204, "Could not find the 'anchor_near' column"),
--    which loses EVERY answer column in that call, not just this one.
--
-- Safe to re-run.
alter table profiles add column if not exists anchor_goes_out text;
alter table profiles add column if not exists anchor_near text;

-- PostgREST caches the schema; without this the 400 persists until the
-- API restarts on its own.
notify pgrst, 'reload schema';
