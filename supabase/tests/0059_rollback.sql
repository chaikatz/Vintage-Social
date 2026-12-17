-- VINTAGE · undo 0059 (one year ago today), should it ever be wanted
--
-- Drops the two functions 0059 made, public.feed_memories and the date
-- arithmetic behind it, private.memory_days, and nothing else: 0059 changed
-- no table, row, policy or other grant.
--
-- What changes. Build 79 asks for feed_memories once a day; once it is
-- gone the answer is "no such function", which build 79 reads as no
-- memories (src/api/memories.ts): Home shows the feed alone, as before
-- 0059, with no error. Builds before 79 never ask for it.
--
-- Paste the whole file into the SQL editor and run it once: one run is
-- one transaction, and a lock not granted within five seconds stops it
-- and undoes all of it. Safe to run again. No begin or commit of its own
-- (the policy harness runs it inside its own transaction:
-- supabase/tests/39_feed_memories_0059.sql runs it, then applies 0059
-- again).

set local lock_timeout = '5s';

drop function if exists public.feed_memories(text);
drop function if exists private.memory_days(date, integer);
