/**
 * Stand-ins for the two Supabase extensions a stock PostgreSQL lacks.
 *
 * pg_net and pg_cron come with every Supabase project and with no plain
 * PostgreSQL install, and 0017 creates both, so on a stock server the
 * policy tests stopped at 0017 and never reached anything after it. Where
 * the server running them has neither, a migration that creates one is
 * applied from a copy that makes, in its place, the functions the
 * migrations call from it (net.http_post, cron.schedule and, for a
 * rollback, cron.unschedule), with the same names and arguments. None
 * sends or runs anything; the cron ones keep the jobs in cron.job, as
 * pg_cron does. Nothing else in the file changes, and
 * a server that has the real extension is given the real one.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

/** What stands in for each extension this server does not have. */
export function extensionStandIns(available) {
  const out = [];
  if (!available.has("pg_net")) {
    out.push({
      name: "pg_net",
      statement: "create extension if not exists pg_net with schema extensions;",
      sql: [
        "create schema if not exists extensions;",
        "create schema if not exists net;",
        "create or replace function net.http_post(",
        "  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,",
        "  headers jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)",
        "returns bigint language sql as 'select 1::bigint';",
      ].join("\n"),
    });
  }
  if (!available.has("pg_cron")) {
    out.push({
      name: "pg_cron",
      statement: "create extension if not exists pg_cron;",
      sql: [
        "create schema if not exists cron;",
        // The jobs, kept as pg_cron keeps them, so a test can read what a migration scheduled and
        // run a rollback as its header writes it (a select from cron.job).
        "create table if not exists cron.job (jobid bigserial primary key, schedule text not null, command text not null, jobname text unique);",
        "create or replace function cron.schedule(job_name text, schedule text, command text)",
        "returns bigint language sql as $$",
        "  insert into cron.job (jobname, schedule, command) values ($1, $2, $3)",
        "  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command",
        "  returning jobid",
        "$$;",
        // For a migration's rollback, as pg_cron answers: true for a job it had, an error for one it has not.
        "create or replace function cron.unschedule(job_name text)",
        "returns boolean language plpgsql as $$",
        "begin",
        "  delete from cron.job j where j.jobname = job_name;",
        "  if not found then raise exception 'could not find valid entry for job ''%''', job_name; end if;",
        "  return true;",
        "end",
        "$$;",
        "create or replace function cron.unschedule(job_id bigint)",
        "returns boolean language plpgsql as $$",
        "begin",
        "  delete from cron.job j where j.jobid = job_id;",
        "  if not found then raise exception 'could not find valid entry for job %', job_id; end if;",
        "  return true;",
        "end",
        "$$;",
      ].join("\n"),
    });
  }
  return out;
}

/**
 * The file to apply: the migration itself, or a copy in `scratch` with its
 * missing extensions stood in for. `onCopy` is told the copy's path (the
 * runner hands it to the server's account when it runs as root).
 */
export function withStandIns(file, standIns, scratch, onCopy = () => {}) {
  if (standIns.length === 0) return { path: file, stood: [] };
  let text = readFileSync(file, "utf8");
  const stood = [];
  for (const s of standIns) {
    if (!text.includes(s.statement)) continue;
    // A function, so a $ in the stand-in (its dollar quotes) is kept as written.
    text = text.replace(s.statement, () => s.sql);
    stood.push(s.name);
  }
  if (stood.length === 0) return { path: file, stood };
  const copy = join(scratch, `standin-${basename(file)}`);
  writeFileSync(copy, text);
  onCopy(copy);
  return { path: copy, stood };
}
