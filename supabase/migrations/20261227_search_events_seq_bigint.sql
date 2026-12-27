-- 2026-12-27: search_events.seq must hold a wall-clock sequence number.
--
-- nextSeq() (AreaSelect.tsx) is Date.now()-based so that a remount cannot
-- re-issue a number the server has already passed. That value is ~1.77e12;
-- the column was integer (max 2147483647). Every insert failed 400 and the
-- mirror swallowed it, so no "where" gesture was ever persisted and cold
-- lambdas restored no search scope at all.
alter table if exists search_events alter column seq type bigint;
