#!/usr/bin/env node
/**
 * Runs VINTAGE's migrations against a throwaway PostgreSQL cluster and
 * checks the publishing policies behave.
 *
 * Real policies, real roles, real SQL — the storage upsert bug that stopped
 * the founder publishing was invisible to any test that mocked Supabase,
 * because the write policies were correct and it was a missing *read*
 * policy that refused the statement.
 *
 * Skips (exit 0) when no PostgreSQL server binary is installed, so it is
 * safe to run anywhere; set VINTAGE_RLS_REQUIRED=1 to make that a failure.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, chmodSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { extensionStandIns, withStandIns } from "./standins.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const migrations = join(here, "..", "migrations");

function findPgBin() {
  const candidates = [];
  const base = "/usr/lib/postgresql";
  if (existsSync(base)) {
    for (const v of execFileSync("ls", [base]).toString().trim().split("\n").filter(Boolean)) {
      candidates.push(join(base, v, "bin"));
    }
  }
  candidates.push("/usr/local/pgsql/bin", "/usr/bin", "/opt/homebrew/bin");
  return candidates.reverse().find((d) => existsSync(join(d, "initdb")) && existsSync(join(d, "pg_ctl")));
}

const pgBin = findPgBin();
if (!pgBin) {
  const required = process.env.VINTAGE_RLS_REQUIRED === "1";
  console.log(`${required ? "✗" : "—"} no PostgreSQL server found; policy tests ${required ? "REQUIRED" : "skipped"}`);
  process.exit(required ? 1 : 0);
}

// PostgreSQL refuses to run as root. When we are root, drop to the postgres
// system account for the server; otherwise run as ourselves.
const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
const runAs = asRoot ? "postgres" : null;
const wrap = (cmd, args) => (runAs ? ["runuser", ["-u", runAs, "--", cmd, ...args]] : [cmd, args]);

const dir = mkdtempSync(join(tmpdir(), "vintage-rls-"));
const data = join(dir, "data");
const sock = join(dir, "sock");
let started = false;

function run(cmd, args, opts = {}) {
  const [c, a] = wrap(cmd, args);
  const r = spawnSync(c, a, { encoding: "utf8", ...opts });
  if (r.status !== 0 && !opts.allowFail) {
    throw new Error(`${cmd} failed (${r.status})\n${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  }
  return r;
}

function psqlOn(db, args, opts = {}) {
  return run(join(pgBin, "psql"), ["-v", "ON_ERROR_STOP=1", "-h", sock, "-d", db, ...args], opts);
}

function psql(args, opts = {}) {
  return psqlOn("vintage", args, opts);
}

try {
  execFileSync("mkdir", ["-p", data, sock]);
  if (runAs) {
    execFileSync("chown", ["-R", runAs, dir]);
  } else {
    chmodSync(dir, 0o700);
  }

  process.stdout.write("· initialising a throwaway cluster … ");
  run(join(pgBin, "initdb"), ["-D", data, "-A", "trust", "--username=vintage_owner", "-E", "UTF8"], {
    stdio: "ignore",
  });
  console.log("done");

  process.stdout.write("· starting postgres … ");
  run(join(pgBin, "pg_ctl"), [
    "-D", data,
    "-o", `-k ${sock} -c listen_addresses=''`,
    "-w", "-t", "60", "start",
  ], { stdio: "ignore" });
  started = true;
  console.log("done");

  run(join(pgBin, "createdb"), ["-h", sock, "-U", "vintage_owner", "vintage"], { stdio: "ignore" });

  // pg_net and pg_cron are Supabase's, not PostgreSQL's: a stock server has
  // neither, and 0017 asks for both. Where one is missing, a migration that
  // creates it is applied from a copy that makes, instead, the one function
  // the migrations call from it (net.http_post, cron.schedule), with the
  // same name and arguments and no effect. Nothing else in the file
  // changes, and a server that has the real extension gets the real one.
  const available = new Set(
    psql(["-U", "vintage_owner", "-At", "-c",
      "select name from pg_available_extensions where name in ('pg_net', 'pg_cron')"])
      .stdout.trim().split("\n").filter(Boolean),
  );
  const standIns = extensionStandIns(available);

  const files = [
    join(here, "00_scaffold.sql"),
    ...execFileSync("ls", [migrations])
      .toString().trim().split("\n").filter((f) => f.endsWith(".sql")).sort()
      .map((f) => join(migrations, f)),
    join(here, "01_fixtures.sql"),
  ];

  let snapshotTaken = false;
  for (const f of files) {
    const label = f.replace(join(here, ".."), "supabase");
    // Keep the policies, indexes and functions 0023 replaces, so
    // 08_policy_rewrite.sql can ask every question again under them.
    const name = f.split("/").pop();
    if (!snapshotTaken && f.startsWith(migrations) && name >= "0023") {
      process.stdout.write("· supabase/tests/snapshot_before_0023.sql … ");
      psql(["-U", "vintage_owner", "-q", "-f", join(here, "snapshot_before_0023.sql")], { stdio: ["ignore", "ignore", "pipe"] });
      snapshotTaken = true;
      console.log("ok");
    }
    const { path: applied, stood } = withStandIns(f, standIns, dir, (copy) => {
      if (runAs) execFileSync("chown", [runAs, copy]);
    });
    process.stdout.write(`· ${label}${stood.length ? ` (stand-in for ${stood.join(", ")})` : ""} … `);
    // Each migration in one transaction (-1), as Supabase's migration
    // runner and the SQL editor apply a file: what one does is all there or
    // none of it, and `set local` (0023's lock_timeout) holds for the file.
    const single = f.startsWith(migrations) ? ["-1"] : [];
    psql(["-U", "vintage_owner", "-q", ...single, "-f", applied], { stdio: ["ignore", "ignore", "pipe"] });
    console.log("ok");
  }

  console.log("");
  const res = psql(["-U", "vintage_owner", "-f", join(here, "02_publish_policies.sql")], {
    allowFail: true,
  });
  process.stdout.write(res.stdout ?? "");
  if (res.status !== 0) {
    process.stderr.write(res.stderr ?? "");
    process.exitCode = 1;
  } else {
    // psql prints RAISE NOTICE on stderr; surface the verdict line.
    const notice = (res.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
    if (notice) console.log(notice.replace(/^NOTICE:\s*/, "✓ "));
  }
  // If the house-account seed has been generated, apply it here too: a
  // bad seed is much cheaper to find in a throwaway database than in the
  // members' one.
  // Invitation links, before the seed: they only need the fixtures.
  if (res.status === 0) {
    console.log("");
    process.stdout.write("· supabase/tests/04_invite_links.sql … ");
    const links = psql(["-U", "vintage_owner", "-f", join(here, "04_invite_links.sql")], {
      allowFail: true,
    });
    if (links.status !== 0) {
      console.log("FAILED");
      process.stdout.write(links.stdout ?? "");
      process.stderr.write(links.stderr ?? "");
      process.exitCode = 1;
    } else {
      console.log("ok");
      const note = (links.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
      if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
    }
  }

  // Sharing beyond the club: the link, the file behind it, and turning it off.
  if (res.status === 0 && process.exitCode !== 1) {
    process.stdout.write("· supabase/tests/05_shares.sql … ");
    const shares = psql(["-U", "vintage_owner", "-f", join(here, "05_shares.sql")], {
      allowFail: true,
    });
    if (shares.status !== 0) {
      console.log("FAILED");
      process.stdout.write(shares.stdout ?? "");
      process.stderr.write(shares.stderr ?? "");
      process.exitCode = 1;
    } else {
      console.log("ok");
      const note = (shares.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
      if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
    }
  }

  // Deleting a photograph that was sent in a message, and what a message
  // may become after. Rolls back, so the files below find what they expect.
  if (res.status === 0 && process.exitCode !== 1) {
    process.stdout.write("· supabase/tests/06_post_deletion.sql … ");
    const deletion = psql(["-U", "vintage_owner", "-f", join(here, "06_post_deletion.sql")], {
      allowFail: true,
    });
    if (deletion.status !== 0) {
      console.log("FAILED");
      process.stdout.write(deletion.stdout ?? "");
      process.stderr.write(deletion.stderr ?? "");
      process.exitCode = 1;
    } else {
      console.log("ok");
      const note = (deletion.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
      if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
    }
  }

  // A member's own names and arrangement for their eras: who writes the
  // row, who reads it, and what it may hold. Rolls back, like the last.
  if (res.status === 0 && process.exitCode !== 1) {
    process.stdout.write("· supabase/tests/07_era_edits.sql … ");
    const eras = psql(["-U", "vintage_owner", "-f", join(here, "07_era_edits.sql")], {
      allowFail: true,
    });
    if (eras.status !== 0) {
      console.log("FAILED");
      process.stdout.write(eras.stdout ?? "");
      process.stderr.write(eras.stderr ?? "");
      process.exitCode = 1;
    } else {
      console.log("ok");
      const note = (eras.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
      if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
    }
  }

  // 0023: every member asks every table everything, under the rewritten
  // policies and under the ones they replaced, and gets the same answers
  // (08); the plans at many times today's size (09); and the rollback
  // file, applied for real, puts the old policies back exactly before
  // 0023 is applied again (10). 08 and 09 roll back; 10 leaves the
  // database as 0023 made it.
  for (const file of [
    "08_policy_rewrite.sql",
    "09_scale_plans.sql",
    "10_rollback_0023.sql",
    "11_block_privacy.sql",
    "12_feed_page.sql",
    "13_photograph_rows_0028.sql",
    "14_moderation_0029_0033.sql",
    "16_launch_data_0035_0037.sql",
    "17_follows_0038.sql",
    "18_writes_0039.sql",
    "19_blocks_messages_files_0040.sql",
    "20_member_number_0041.sql",
    "21_likes_0042.sql",
    "22_push_0043.sql",
  ]) {
    if (res.status !== 0 || process.exitCode === 1) break;
    if (!existsSync(join(here, file))) continue;
    process.stdout.write(`· supabase/tests/${file} … `);
    const started = Date.now();
    const r = psql(["-U", "vintage_owner", "-f", join(here, file)], { allowFail: true });
    if (r.status !== 0) {
      console.log("FAILED");
      process.stdout.write(r.stdout ?? "");
      process.stderr.write(r.stderr ?? "");
      process.exitCode = 1;
    } else {
      console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
      const note = (r.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
      if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      for (const l of (r.stdout ?? "").split("\n")) if (/^\s*(asked|plan:|time:)/.test(l)) console.log(`  ${l.trim()}`);
    }
  }

  // The read-only script the owner runs on production after 0023-0042: it
  // must run clean here, without a single error (the SQL editor shows only
  // the last statement's result, or only the error), and its one table,
  // the last statement's, must say ok on every row.
  const verify0023 = join(here, "..", "production", "12_policies_read_once_verify.sql");
  if (existsSync(verify0023) && res.status === 0 && process.exitCode !== 1) {
    process.stdout.write("· supabase/production/12_policies_read_once_verify.sql … ");
    const r = psql(["-U", "vintage_owner", "-A", "-F", "|", "-f", verify0023], { allowFail: true });
    const rows = (r.stdout ?? "").split("\n").filter((l) => /^\d+\|/.test(l));
    const failing = rows.filter((l) => !l.endsWith("|t"));
    const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
    if (r.status !== 0 || rows.length !== 70 || failing.length > 0 || errors.length > 0) {
      console.log("FAILED");
      process.stdout.write(r.stdout ?? "");
      process.stderr.write(r.stderr ?? "");
      process.exitCode = 1;
    } else {
      console.log(`ok (${rows.length} checks in one table, every one ok, no error)`);
    }
  }

  const seedSql = join(here, "..", "production", "08_house_accounts.sql");
  if (existsSync(seedSql) && res.status === 0) {
    console.log("");
    process.stdout.write("· applying supabase/production/08_house_accounts.sql … ");
    const applied = psql(["-U", "vintage_owner", "-q", "-f", seedSql], {
      allowFail: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    if (applied.status !== 0) {
      console.log("FAILED");
      process.stderr.write(applied.stderr ?? "");
      process.exitCode = 1;
    } else {
      console.log("ok");
      const seeded = psql(["-U", "vintage_owner", "-f", join(here, "03_house_seed.sql")], {
        allowFail: true,
      });
      process.stdout.write(seeded.stdout ?? "");
      if (seeded.status !== 0) {
        process.stderr.write(seeded.stderr ?? "");
        process.exitCode = 1;
      } else {
        const note = (seeded.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
        // 0034 over the seed as production has it: the house thumbnails.
        process.stdout.write("· supabase/tests/15_seed_thumbnails_0034.sql … ");
        const thumbs = psql(["-U", "vintage_owner", "-f", join(here, "15_seed_thumbnails_0034.sql")], { allowFail: true });
        if (thumbs.status !== 0) {
          console.log("FAILED");
          process.stdout.write(thumbs.stdout ?? "");
          process.stderr.write(thumbs.stderr ?? "");
          process.exitCode = 1;
        } else {
          console.log("ok");
          const passed = (thumbs.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
          if (passed) console.log(passed.replace(/^NOTICE:\s*/, "✓ "));
        }
      }
    }
  }
  // Release 1.2 (0044-0049): each migration's own test, over the house
  // seed (24_house_0045.sql asks of the seeded accounts); then the website
  // key stored as 16_removal_request_key.sql stores it, with a test key in
  // place of the owner's; then script 17, which must run clean in 26 rows,
  // every one ok; then the house reach check the owner runs before 0045
  // (15), which must run clean in its 16 rows (here, after 0045, its ok
  // column is not asked for).
  const releaseKey = join(here, "..", "production", "16_removal_request_key.sql");
  const releaseVerify = join(here, "..", "production", "17_release_1_2_verify.sql");
  const houseReach = join(here, "..", "production", "15_house_reach_check.sql");
  const testKeyFile = join(dir, "16_removal_request_key_test.sql");
  if (existsSync(releaseKey)) {
    writeFileSync(testKeyFile, readFileSync(releaseKey, "utf8").replace("'PASTE_KEY_HERE'", "'test-removal-request-key'"));
    if (runAs) execFileSync("chown", [runAs, testKeyFile]);
  }
  if (res.status === 0 && process.exitCode !== 1) {
    console.log("");
    for (const file of [
      "23_invitations_0044.sql",
      "24_house_0045.sql",
      "25_removal_0046.sql",
      "26_held_0047.sql",
      "27_age_0048.sql",
      "28_presence_growth_0049.sql",
    ]) {
      if (process.exitCode === 1) break;
      if (!existsSync(join(here, file))) continue;
      process.stdout.write(`· supabase/tests/${file} … `);
      const started = Date.now();
      const r = psql(["-U", "vintage_owner", "-f", join(here, file)], { allowFail: true });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
        const note = (r.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      }
    }
    if (existsSync(releaseKey) && process.exitCode !== 1) {
      process.stdout.write("· supabase/production/16_removal_request_key.sql (a test key) … ");
      const r = psql(["-U", "vintage_owner", "-q", "-f", testKeyFile], { allowFail: true, stdio: ["ignore", "ignore", "pipe"] });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log("ok");
      }
    }
    if (existsSync(releaseVerify) && process.exitCode !== 1) {
      process.stdout.write("· supabase/production/17_release_1_2_verify.sql … ");
      const r = psql(["-U", "vintage_owner", "-A", "-F", "|", "-f", releaseVerify], { allowFail: true });
      const rows = (r.stdout ?? "").split("\n").filter((l) => /^\d+\|/.test(l));
      const failing = rows.filter((l) => !l.endsWith("|t"));
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      if (r.status !== 0 || rows.length !== 26 || failing.length > 0 || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${rows.length} checks in one table, every one ok, no error)`);
      }
    }
    if (existsSync(houseReach) && process.exitCode !== 1) {
      process.stdout.write("· supabase/production/15_house_reach_check.sql … ");
      const r = psql(["-U", "vintage_owner", "-A", "-F", "|", "-f", houseReach], { allowFail: true });
      const rows = (r.stdout ?? "").split("\n").filter((l) => /^\d+\|/.test(l));
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      if (r.status !== 0 || rows.length !== 16 || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${rows.length} rows, no error)`);
      }
    }
    // 15 is the gate before 0045 (APP_STORE_LAUNCH.md step 4, "Release
    // 1.2", item 2): every row's ok must read true. Here nothing in the
    // database is the review account, so read the gate as production has
    // it, in one transaction that is rolled back, so nothing after sees a
    // change: the review account approved with 5 invitations and following
    // every house account, as 10_reviewer_account.sql and the 8 November
    // follows leave it (made by hand: the stand-in auth.users is narrower
    // than 10's insert). Every row must end in t. Then, still inside, a
    // house account's like on a member's photograph and one invitation
    // left: row 3 and row 16 must read f, row 16 with "no".
    if (existsSync(houseReach) && process.exitCode !== 1) {
      process.stdout.write("· supabase/production/15_house_reach_check.sql with the review account (rolled back) … ");
      const gate = join(dir, "15_house_reach_gate.sql");
      writeFileSync(gate, [
        "begin;",
        "insert into auth.users (id, email, raw_user_meta_data) values ('0a150000-0000-4000-8000-000000000015', 'app-review@example.test', '{\"username\": \"app_review\", \"full_name\": \"App Review\"}');",
        "update public.profiles set status = 'approved', invite_quota = 5 where username = 'app_review';",
        "insert into public.follows (follower_id, followee_id) select r.id, h.id from public.profiles r cross join public.profiles h where r.username = 'app_review' and h.is_house;",
        // A private house account's follow is filed as a request (0038); the review account's are accepted.
        "update public.follows set status = 'accepted' where follower_id = (select id from public.profiles where username = 'app_review') and status = 'pending';",
        "\\echo gate-as-production",
        `\\i '${houseReach}'`,
        "update public.profiles set invite_quota = 1 where username = 'app_review';",
        "insert into public.likes (user_id, post_id) select (select id from public.profiles where is_house order by id limit 1), (select p.id from public.posts p join public.profiles a on a.id = p.author_id where not a.is_house and a.username <> 'app_review' and p.removed_at is null order by p.id limit 1);",
        "\\echo gate-broken",
        `\\i '${houseReach}'`,
        "rollback;",
      ].join("\n") + "\n");
      if (runAs) execFileSync("chown", [runAs, gate]);
      const r = psql(["-U", "vintage_owner", "-q", "-A", "-F", "|", "-f", gate], { allowFail: true });
      const out = r.stdout ?? "";
      const rowsIn = (part) => part.split("\n").filter((l) => /^\d+\|/.test(l));
      const asProduction = rowsIn(out.slice(out.indexOf("gate-as-production"), out.indexOf("gate-broken")));
      const broken = rowsIn(out.slice(out.indexOf("gate-broken")));
      const notOk = asProduction.filter((l) => !l.endsWith("|t"));
      const row = (rows, n) => rows.find((l) => l.startsWith(`${n}|`)) ?? "";
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      const caught =
        row(broken, 3).endsWith("|f") &&
        row(broken, 16) === "16|app_review has at least 2 invitations left|no|yes|f" &&
        row(asProduction, 16) === "16|app_review has at least 2 invitations left|yes|yes|t" &&
        !/\|0\|0\|t$/.test(row(asProduction, 11));
      if (r.status !== 0 || out.indexOf("gate-broken") < 0 || asProduction.length !== 16 || notOk.length > 0 || broken.length !== 16 || !caught || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(out);
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${asProduction.length} rows ok as production has the review account; a house like and one invitation left read f)`);
      }
    }
  }

  // Release 1.3 (0050, 0051, 0052, 0053, 0054): their own tests, and 19's over
  // the house seed; then script 20, as production runs it before 21
  // (APP_STORE_LAUNCH.md step 4, "Release 1.3"), since 21's row 14 reads
  // the allowance 20 sets (29 ran 20 only inside its own transaction,
  // which it rolled back); then script 21, which must run clean in 32
  // rows, every one ok; then 21 read as it will be with the review
  // account, in one transaction that is rolled back: a stand-in review
  // account, approved, as the 15 gate makes one, before 19 (row 15 must
  // read f, every other row t) and after it (all 32 t). 33 runs script 23
  // itself, from a copy with yesterday's date (UTC) in place of
  // PASTE_DATE_HERE, as 16's key is written above; it is handed the copy's
  // path as :links23.
  const release13Verify = join(here, "..", "production", "21_release_1_3_verify.sql");
  const reviewerPosts = join(here, "..", "production", "19_reviewer_posts.sql");
  const allowance = join(here, "..", "production", "20_invitation_allowance.sql");
  const linksUntil = join(here, "..", "production", "23_shared_links_until.sql");
  const linksUntilTest = join(dir, "23_shared_links_until_test.sql");
  if (existsSync(linksUntil)) {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    writeFileSync(linksUntilTest, readFileSync(linksUntil, "utf8").replace("'PASTE_DATE_HERE'", `'${yesterday}'`));
    if (runAs) execFileSync("chown", [runAs, linksUntilTest]);
  }
  if (res.status === 0 && process.exitCode !== 1) {
    console.log("");
    for (const file of ["29_one_circle_0050.sql", "30_reviewer_posts_19.sql", "31_refused_and_deleted_0051.sql", "32_post_notices_0052.sql", "33_one_person_0053.sql", "34_closed_stays_closed_0054.sql"]) {
      if (process.exitCode === 1) break;
      if (!existsSync(join(here, file))) continue;
      process.stdout.write(`· supabase/tests/${file} … `);
      const started = Date.now();
      const r = psql(["-U", "vintage_owner", "-v", `links23=${linksUntilTest}`, "-f", join(here, file)], { allowFail: true });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
        const note = (r.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      }
    }
    if (existsSync(release13Verify) && existsSync(allowance) && process.exitCode !== 1) {
      process.stdout.write("· supabase/production/20_invitation_allowance.sql … ");
      const r = psql(["-U", "vintage_owner", "-q", "-f", allowance], { allowFail: true, stdio: ["ignore", "ignore", "pipe"] });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log("ok");
      }
    }
    if (existsSync(release13Verify) && process.exitCode !== 1) {
      process.stdout.write("· supabase/production/21_release_1_3_verify.sql … ");
      const r = psql(["-U", "vintage_owner", "-A", "-F", "|", "-f", release13Verify], { allowFail: true });
      const rows = (r.stdout ?? "").split("\n").filter((l) => /^\d+\|/.test(l));
      const failing = rows.filter((l) => !l.endsWith("|t"));
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      if (r.status !== 0 || rows.length !== 32 || failing.length > 0 || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${rows.length} checks in one table, every one ok, no error)`);
      }
    }
    if (existsSync(release13Verify) && existsSync(reviewerPosts) && process.exitCode !== 1) {
      process.stdout.write("· supabase/production/21_release_1_3_verify.sql with the review account, before and after 19 (rolled back) … ");
      const gate13 = join(dir, "21_release_1_3_gate.sql");
      writeFileSync(gate13, [
        "begin;",
        "insert into auth.users (id, email, raw_user_meta_data) values ('0a210000-0000-4000-8000-000000000021', 'app-review@example.test', '{\"username\": \"app_review\", \"full_name\": \"App Review\"}');",
        "update public.profiles set status = 'approved', invite_quota = 5 where username = 'app_review';",
        "\\echo before-posts",
        `\\i '${release13Verify}'`,
        "\\o /dev/null",
        `\\i '${reviewerPosts}'`,
        "\\o",
        "\\echo with-posts",
        `\\i '${release13Verify}'`,
        "rollback;",
      ].join("\n") + "\n");
      if (runAs) execFileSync("chown", [runAs, gate13]);
      const r = psql(["-U", "vintage_owner", "-q", "-A", "-F", "|", "-f", gate13], { allowFail: true });
      const out = r.stdout ?? "";
      const rowsIn = (part) => part.split("\n").filter((l) => /^\d+\|/.test(l));
      const before = rowsIn(out.slice(out.indexOf("before-posts"), out.indexOf("with-posts")));
      const withPosts = rowsIn(out.slice(out.indexOf("with-posts")));
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      const beforeOk = before.every((l) => (l.startsWith("15|") ? l.endsWith("|f") : l.endsWith("|t")));
      const afterOk = withPosts.every((l) => l.endsWith("|t"));
      if (r.status !== 0 || out.indexOf("with-posts") < 0 || before.length !== 32 || withPosts.length !== 32 || !beforeOk || !afterOk || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(out);
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${before.length} rows: before 19 only row 15 reads f; after it, every one ok)`);
      }
    }
  }

  // After 1.3: 0056 (a new username, the old one kept), its own test,
  // which applies 0056 over itself, races two sessions over one name with
  // dblink, runs its way back twice and 0056 again, and rolls back.
  if (res.status === 0 && process.exitCode !== 1) {
    console.log("");
    for (const file of ["36_usernames_0056.sql"]) {
      if (process.exitCode === 1) break;
      if (!existsSync(join(here, file))) continue;
      process.stdout.write(`· supabase/tests/${file} … `);
      const started = Date.now();
      const r = psql(["-U", "vintage_owner", "-f", join(here, file)], { allowFail: true });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
        const note = (r.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      }
    }
  }

  // Build 76: 0057 (the first hundred keys), its own test, which applies
  // 0057 over itself, asks who may do what, issues, admits, loses, revokes
  // and registers, deletes an account, checks the member numbers'
  // sequence is untouched, runs its way back twice and 0057 again, and
  // rolls back.
  if (res.status === 0 && process.exitCode !== 1) {
    console.log("");
    for (const file of ["37_keys_0057.sql"]) {
      if (process.exitCode === 1) break;
      if (!existsSync(join(here, file))) continue;
      process.stdout.write(`· supabase/tests/${file} … `);
      const started = Date.now();
      const r = psql(["-U", "vintage_owner", "-f", join(here, file)], { allowFail: true });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
        const note = (r.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      }
    }
  }

  // Build 78: 0058 (every member a key), its own test: every way in gives
  // one key and one note, a second write nothing, lost or revoked then
  // suspended and reinstated nothing, the review and house accounts none, a
  // failure inside the give still lets the member in, a Nº issued by hand
  // before a member is given that number, and 0058 run again and again.
  // Rolls back.
  if (res.status === 0 && process.exitCode !== 1) {
    console.log("");
    for (const file of ["38_keys_0058.sql"]) {
      if (process.exitCode === 1) break;
      if (!existsSync(join(here, file))) continue;
      process.stdout.write(`· supabase/tests/${file} … `);
      const started = Date.now();
      const r = psql(["-U", "vintage_owner", "-f", join(here, file)], { allowFail: true });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
        const note = (r.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      }
    }
  }

  // Build 79: 0059 (one year ago today), its own test: each member's
  // memories are exactly their feed's posts of the day in earlier years, in
  // the zone they name, newest first, six at most; none of what the feed
  // keeps from them; a zone it does not know read as UTC; the days asked
  // for on fixed dates (29 February among them); members only; the way
  // back, and 0059 again, twice. Rolls back.
  if (res.status === 0 && process.exitCode !== 1) {
    console.log("");
    for (const file of ["39_feed_memories_0059.sql"]) {
      if (process.exitCode === 1) break;
      if (!existsSync(join(here, file))) continue;
      process.stdout.write(`· supabase/tests/${file} … `);
      const started = Date.now();
      const r = psql(["-U", "vintage_owner", "-f", join(here, file)], { allowFail: true });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${((Date.now() - started) / 1000).toFixed(1)} s)`);
        const note = (r.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      }
    }
  }

  // The staging runbook is SQL a person pastes by hand into the Supabase
  // editor. Run it here too, so a typo in it is found by `npm run test:rls`
  // rather than by someone at a keyboard at midnight.
  const stagingDir = join(here, "..", "staging");
  if (existsSync(stagingDir) && process.exitCode !== 1) {
    console.log("");
    const founder = readFileSync(join(stagingDir, "01_bootstrap_founder.sql"), "utf8")
      .replace("'your.username'", "'founder'");
    const tmp = join(dir, "bootstrap.sql");
    writeFileSync(tmp, founder);
    for (const [label, file] of [
      ["01_bootstrap_founder.sql", tmp],
      ["02_videos.sql", join(stagingDir, "02_videos.sql")],
      ["03_verify.sql", join(stagingDir, "03_verify.sql")],
    ]) {
      process.stdout.write(`· supabase/staging/${label} … `);
      const verify = label.startsWith("03");
      const r = psql(["-U", "vintage_owner", ...(verify ? [] : ["-q"]), "-f", file], {
        allowFail: true,
        stdio: ["ignore", verify ? "pipe" : "ignore", "pipe"],
      });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
        break;
      }
      console.log("ok");
      // The verification script is a report; show it.
      if (verify) {
        process.stdout.write(r.stdout ?? "");
        for (const line of (r.stderr ?? "").split("\n")) {
          if (line.startsWith("NOTICE:")) console.log(line.replace(/^NOTICE:\s{2}/, "  "));
        }
      }
    }
  }

  // 0038 first: the owner may close the private-account hole on its own,
  // before 0023-0037. In a second database, 0038 is applied straight
  // after 0022, then 0023-0037 in number order; there 17_follows_0038.sql
  // must pass as it does above, and the owner's check must read ok on all
  // its rows.
  if (process.exitCode !== 1) {
    console.log("");
    const alone = "vintage_0038_first";
    run(join(pgBin, "createdb"), ["-h", sock, "-U", "vintage_owner", alone], { stdio: "ignore" });
    const migrationFiles = files.filter((f) => f.startsWith(migrations));
    const first = migrationFiles.find((f) => f.split("/").pop().startsWith("0038_"));
    // Roles belong to the cluster, made already by the first database's
    // scaffold: the rest of it, as it is.
    const scaffold = join(dir, "00_scaffold_second_database.sql");
    writeFileSync(scaffold, readFileSync(join(here, "00_scaffold.sql"), "utf8").replace(/^create role [^;]+;$/gm, ""));
    if (runAs) execFileSync("chown", [runAs, scaffold]);
    const order = [
      scaffold,
      ...migrationFiles.filter((f) => f.split("/").pop() < "0023"),
      first,
      ...migrationFiles.filter((f) => f.split("/").pop() >= "0023" && f !== first),
      join(here, "01_fixtures.sql"),
    ];
    process.stdout.write(`· ${alone}: 0001-0022, then 0038, then 0023-0037 … `);
    let ok = true;
    let snapped = false;
    for (const f of order) {
      const name = f.split("/").pop();
      if (!snapped && f.startsWith(migrations) && name >= "0023") {
        psqlOn(alone, ["-U", "vintage_owner", "-q", "-f", join(here, "snapshot_before_0023.sql")], { stdio: ["ignore", "ignore", "pipe"] });
        snapped = true;
      }
      const { path: applied } = withStandIns(f, standIns, dir, (copy) => {
        if (runAs) execFileSync("chown", [runAs, copy]);
      });
      const single = f.startsWith(migrations) ? ["-1"] : [];
      const r = psqlOn(alone, ["-U", "vintage_owner", "-q", ...single, "-f", applied], { allowFail: true, stdio: ["ignore", "ignore", "pipe"] });
      if (r.status !== 0) {
        console.log(`FAILED at ${name}`);
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
        ok = false;
        break;
      }
    }
    if (ok) {
      console.log("ok");
      process.stdout.write(`· ${alone}: supabase/tests/17_follows_0038.sql … `);
      const t = psqlOn(alone, ["-U", "vintage_owner", "-f", join(here, "17_follows_0038.sql")], { allowFail: true });
      if (t.status !== 0) {
        console.log("FAILED");
        process.stdout.write(t.stdout ?? "");
        process.stderr.write(t.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log("ok");
        const note = (t.stderr ?? "").split("\n").find((l) => l.includes("checks passed"));
        if (note) console.log(note.replace(/^NOTICE:\s*/, "✓ "));
      }
    }
    if (ok && existsSync(verify0023) && process.exitCode !== 1) {
      process.stdout.write(`· ${alone}: supabase/production/12_policies_read_once_verify.sql … `);
      const r = psqlOn(alone, ["-U", "vintage_owner", "-A", "-F", "|", "-f", verify0023], { allowFail: true });
      const rows = (r.stdout ?? "").split("\n").filter((l) => /^\d+\|/.test(l));
      const failing = rows.filter((l) => !l.endsWith("|t"));
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      if (r.status !== 0 || rows.length !== 70 || failing.length > 0 || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${rows.length} checks, every one ok)`);
      }
    }
    // Release 1.2's script 17 here too: this database applied every
    // migration as well, 0044-0049 among them, with the website key as 16
    // stores it.
    if (ok && existsSync(releaseKey) && process.exitCode !== 1) {
      process.stdout.write(`· ${alone}: supabase/production/16_removal_request_key.sql (a test key) … `);
      const r = psqlOn(alone, ["-U", "vintage_owner", "-q", "-f", testKeyFile], { allowFail: true, stdio: ["ignore", "ignore", "pipe"] });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log("ok");
      }
    }
    if (ok && existsSync(releaseVerify) && process.exitCode !== 1) {
      process.stdout.write(`· ${alone}: supabase/production/17_release_1_2_verify.sql … `);
      const r = psqlOn(alone, ["-U", "vintage_owner", "-A", "-F", "|", "-f", releaseVerify], { allowFail: true });
      const rows = (r.stdout ?? "").split("\n").filter((l) => /^\d+\|/.test(l));
      const failing = rows.filter((l) => !l.endsWith("|t"));
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      if (r.status !== 0 || rows.length !== 26 || failing.length > 0 || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${rows.length} checks, every one ok)`);
      }
    }
    // Release 1.3's script 21 here too: this database applied 0050 as well.
    // Script 20 first, as production runs it, and as above.
    if (ok && existsSync(release13Verify) && existsSync(allowance) && process.exitCode !== 1) {
      process.stdout.write(`· ${alone}: supabase/production/20_invitation_allowance.sql … `);
      const r = psqlOn(alone, ["-U", "vintage_owner", "-q", "-f", allowance], { allowFail: true, stdio: ["ignore", "ignore", "pipe"] });
      if (r.status !== 0) {
        console.log("FAILED");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log("ok");
      }
    }
    if (ok && existsSync(release13Verify) && process.exitCode !== 1) {
      process.stdout.write(`· ${alone}: supabase/production/21_release_1_3_verify.sql … `);
      const r = psqlOn(alone, ["-U", "vintage_owner", "-A", "-F", "|", "-f", release13Verify], { allowFail: true });
      const rows = (r.stdout ?? "").split("\n").filter((l) => /^\d+\|/.test(l));
      const failing = rows.filter((l) => !l.endsWith("|t"));
      const errors = (r.stderr ?? "").split("\n").filter((l) => /ERROR:/.test(l));
      if (r.status !== 0 || rows.length !== 32 || failing.length > 0 || errors.length > 0) {
        console.log("FAILED");
        process.stdout.write(r.stdout ?? "");
        process.stderr.write(r.stderr ?? "");
        process.exitCode = 1;
      } else {
        console.log(`ok (${rows.length} checks, every one ok)`);
      }
    }
  }
} catch (err) {
  console.error(String(err && err.message ? err.message : err));
  process.exitCode = 1;
} finally {
  if (started) {
    run(join(pgBin, "pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"], {
      stdio: "ignore",
      allowFail: true,
    });
  }
  rmSync(dir, { recursive: true, force: true });
}
