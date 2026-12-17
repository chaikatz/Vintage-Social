// VINTAGE · push
//
// One function, nine doors:
//   { kind: "activity", id }  a new Activity row — like, comment, follow,
//                             follow request, tag, message, admin note
//   { kind: "post", id }      a new photograph — tell the people who follow
//                             its author: from 0052, those told nothing in
//                             the last hour at once, the rest later
//   { kind: "report", id }    a report filed — tell the admins (0032)
//   { kind: "memories" }      once a day: one of a member's own photographs
//                             from this day in another year
//   { kind: "hold", id }      a photograph removed — move its files out of
//                             the public buckets into the private one,
//                             held (0047)
//   { kind: "release" }       once a day (0047's job, vintage-held-release):
//                             delete the held files kept past their time
//                             and not preserved, and clear their records
//                             down to the photograph's id and the dates
//   { kind: "unhold", id }    a removed photograph restored — move its
//                             files back where they were
//   { kind: "purge", id }     an account the admins delete (0051) — remove
//                             its files from media, thumbnails and
//                             avatars, then have the database delete the
//                             account (finish_account_deletion)
//   { kind: "post_digest" }   0052's job, every ten minutes while someone
//                             is due: one notice each of the photographs
//                             posted since their last ("mara posted 4
//                             photographs.")
//
// Version 8 (the first hundred keys): an admin note that is the key note
// (logic.ts KEY_NOTE, "You’ve received your Vintage Key.", filed by 0057's
// admin_issue_key) is pushed, and opens the member's key (/key). Every
// other admin note is as version 7 had it. The way back is version 7, the
// repository's push function at f9fe528, deployed the same way
// (--no-verify-jwt); a key note then stays in Activity, unpushed.
//
// Version 7 (release 1.4): a comment's notice reads as one line, with no
// title, as the owner put it: "chai commented “cool”" (commentNoticeBody,
// logic.ts), the comment cut at a hundred characters; one with nothing to
// quote says "chai commented on your photograph." as before. Until now its
// title was the commenter's name and its line the comment alone. Who is
// told, and when, is as version 6 had it: Comments turned off in Settings
// is still nothing sent, and a comment across a block still files no
// Activity row to send. The way back is version 6, the repository's push
// function at 4d03c9a, deployed the same way (--no-verify-jwt); nothing
// in the database changed with it.
//
// Version 6 (release 1.3): the purge door, and at most one notice of new
// photographs an hour (0052). The first photograph is told at once, as
// before; a follower post_notice_claim says was told in the last hour is
// owed one notice instead, which the post_digest door sends once the
// hour is up. Without 0052 (the claim missing), every follower is told
// at once, as version 5 told them. The way back is version 5, the
// repository's push function at 7fd2fd0, deployed the same way
// (--no-verify-jwt), and only after 0051's job (vintage-deletion-retry)
// is unscheduled: version 5 answers "Unknown kind" to a purge, so an
// account the admins delete stays suspended, its files in place, until it
// is deleted by hand (APP_STORE_LAUNCH.md step 10). And only after 0052's
// way back (its header's lines, which stop vintage-post-digest): version
// 5 answers "Unknown kind" to post_digest too, so a notice owed would
// never come.
//
// Version 5 (release 1.2). The way back is version 4, the repository's
// push function at 08077c1, deployed the same way (--no-verify-jwt), and
// only after 0047's trigger and its two jobs are dropped (its header says
// how): version 4 answers "Unknown kind" to a hold, and the files would
// stay public.
//
// Called by database triggers (pg_net) with the push hook's secret in
// x-push-secret (push_event, 0040), so the function knows the call is the
// database's, and with no key: the platform's JWT check is off for this
// function (supabase/config.toml, 0043), because the project's new keys
// are not JWTs and the legacy anon key stops working at the end of 2026.
// A call without the secret is refused before anything is read or sent. The database makes
// the secret and keeps it in app_settings.push_hook; the function reads it
// there with its database key (HookSecret, adminKey, logic.ts). Everything it sends is checked against
// the recipient's preferences and stamped once: `activity.pushed_at`,
// `posts.notified_at`, and a per-day guard for memories. Calling it again
// with the same id sends nothing (a report: `reports.pushed_at`). Nothing here reads a phone's photo
// library; a memory is a post, by its capture date.
//
// Copy is kept quiet on purpose: a name and what happened, no exclamation
// marks, no "don't miss", no emoji.

//
// Built to hold up as the club grows (logic.ts holds the parts tested in
// tests/push-function.test.ts):
//   * Expo is given a hundred notices a request, a few requests at once,
//     each with a deadline; one Expo is too busy for is tried once more.
//   * A device Expo says is gone (DeviceNotRegistered) is forgotten: its
//     token row is deleted, as the phone deletes it on sign-out. A phone
//     that comes back registers again.
//   * Every `in` filter (preferences, tokens) goes a hundred ids a read,
//     because it rides in the URL; followers are read a thousand at a
//     time (PostgREST's max_rows), each page "the next thousand after the
//     last follower told" (follows_followers_by_id_idx, 0026), until there
//     are no more, up to MAX_FOLLOWERS_TOLD, so one post's fan-out is
//     bounded and no page re-reads the ones before it.
//   * Whether a notice reached the device is reported later, in Expo's
//     receipts, and that is where Apple or Google first says a device is
//     gone. Each notice Expo takes is noted (push_tickets, 0027); once a
//     day, after the memories, the receipts are asked for and the tokens
//     of devices that are gone are deleted, unless filed again since the
//     notice was sent (a phone that came back, or a new member on it).
//   * On This Day asks for photographs taken on today's date in each
//     earlier year (an index range each, posts_taken_idx in 0023) rather
//     than every dated photograph in the club, which past a thousand
//     PostgREST cut short and members silently missed their memory.

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  adminKey,
  checkReceipts,
  chunk,
  commentNoticeBody,
  eachChunk,
  eachPageByKey,
  goneTokens,
  holdPlan,
  HookSecret,
  IDS_PER_READ,
  invitationNote,
  isKeyNote,
  memoryDays,
  pickMemories,
  postDigestBody,
  postDigestData,
  PURGE_BUCKETS,
  purgeBatches,
  PUSH_SECRET_HEADER,
  rpcMissing,
  sendToExpo,
  withDeadline,
  type DigestRow,
  type HeldRow,
  type KeptTicket,
  type MemoryPost,
  type Message,
} from "./logic.ts";

const LIKE_QUIET_MINUTES = 30;
/** PostgREST hands back at most this many rows a read (max_rows). */
const ROWS_PER_READ = 1000;
/** The most followers one new photograph is announced to. */
const MAX_FOLLOWERS_TOLD = 50_000;
/** Receipts are asked for this long after sending, as Expo suggests. */
const RECEIPT_DELAY_MINUTES = 15;
/** The most receipts asked for in one daily run, so the run stays bounded. */
const MAX_RECEIPTS_A_RUN = 30_000;
/** Ticket rows written per insert. */
const TICKETS_PER_WRITE = 500;
/** How long one database request may take before it is given up on. */
const DB_TIMEOUT_MS = 10_000;

type Kind = "activity" | "post" | "report" | "memories" | "hold" | "release" | "unhold" | "purge" | "post_digest";

interface Prefs {
  likes: boolean;
  comments: boolean;
  follows: boolean;
  tags: boolean;
  messages: boolean;
  posts: boolean;
  memories: boolean;
}

const DEFAULT_PREFS: Prefs = {
  likes: true,
  comments: true,
  follows: true,
  tags: true,
  messages: true,
  posts: true,
  memories: true,
};

// The database is read and written with the project's secret key, or, on a
// project that has none, the legacy service key (adminKey, logic.ts).
// Which one is said once, when the function starts; never the key.
const dbKey = adminKey(Deno.env.get("SUPABASE_SECRET_KEYS"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
if (dbKey.kind === "secret") console.log("push: the database key is the project's secret key");
else if (dbKey.kind === "legacy") console.warn("push: no secret key, so the legacy service key, which stops working at the end of 2026");
else console.error("push: no database key: SUPABASE_SECRET_KEYS and SUPABASE_SERVICE_ROLE_KEY are both empty");

// Every read and write of the database has a deadline too: one that hangs
// is given up on (supabase-js returns it as an error, which each caller
// already treats as nothing found), rather than holding the function
// until the platform stops it.
const admin = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  dbKey.key,
  { auth: { persistSession: false }, global: { fetch: withDeadline((url, init) => fetch(url, init), DB_TIMEOUT_MS) } },
);

/**
 * The push hook's secret (0040): only the database's push_event sends it.
 * Read where the database keeps it. A read that fails throws, so the
 * secret already held is kept; one that hangs is given up on (HookSecret).
 */
const hookSecret = new HookSecret(async () => {
  const { data, error } = await admin.from("app_settings").select("value").eq("key", "push_hook").maybeSingle();
  if (error) throw error;
  return (data?.value as { secret?: unknown } | null | undefined)?.secret;
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  // The database's calls only. The platform checks no key for this function
  // (0043), so without this anyone could set off the day's memories early,
  // or announce a photograph again.
  const given = req.headers.get(PUSH_SECRET_HEADER);
  if (!(await hookSecret.admits(given))) {
    const note = hookSecret.refusalNote(given);
    if (note) console.error(note);
    return new Response("Not allowed", { status: 401 });
  }
  let payload: { kind?: Kind; id?: string | null };
  try {
    payload = await req.json();
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  try {
    switch (payload.kind) {
      case "activity":
        return json(await handleActivity(String(payload.id ?? "")));
      case "post":
        return json(await handlePost(String(payload.id ?? "")));
      case "report":
        return json(await handleReport(String(payload.id ?? "")));
      case "memories":
        return json(await handleMemories());
      case "hold":
        return json(await handleHold(String(payload.id ?? "")));
      case "release":
        return json(await handleRelease());
      case "unhold":
        return json(await handleUnhold(String(payload.id ?? "")));
      case "purge":
        return json(await handlePurge(String(payload.id ?? "")));
      case "post_digest":
        return json(await handleDigest());
      default:
        return new Response("Unknown kind", { status: 400 });
    }
  } catch (err) {
    console.error(err);
    return new Response(String(err), { status: 500 });
  }
});

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } });
}

// ---------------------------------------------------------------------------
// who hears what
// ---------------------------------------------------------------------------

async function prefsFor(userIds: string[]): Promise<Map<string, Prefs>> {
  const out = new Map<string, Prefs>();
  for (const id of userIds) out.set(id, DEFAULT_PREFS);
  if (userIds.length === 0) return out;
  // A hundred members a read: the ids ride in the URL. A read that fails
  // leaves those members on the defaults, as one failed read always did.
  await eachChunk(chunk(userIds, IDS_PER_READ), 4, async (ids) => {
    const { data } = await admin.from("notification_prefs").select("*").in("user_id", ids);
    for (const row of data ?? []) out.set(row.user_id, row as Prefs);
  });
  return out;
}

async function tokensFor(userIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (userIds.length === 0) return out;
  await eachChunk(chunk(userIds, IDS_PER_READ), 4, async (ids) => {
    const { data } = await admin
      .from("push_tokens")
      .select("token, user_id")
      .in("user_id", ids)
      .is("invalid_at", null);
    for (const row of data ?? []) {
      const list = out.get(row.user_id) ?? [];
      list.push(row.token);
      out.set(row.user_id, list);
    }
  });
  return out;
}

/** A member's display name, the way the app shows it. */
async function nameOf(userId: string): Promise<string> {
  const { data } = await admin.from("profiles").select("username, full_name").eq("id", userId).maybeSingle();
  return data?.username ?? "Someone";
}

// ---------------------------------------------------------------------------
// the doors
// ---------------------------------------------------------------------------

async function handleActivity(id: string): Promise<unknown> {
  if (!id) return { sent: 0, reason: "no id" };
  // Claim the row first: whoever flips pushed_at from null sends; a second
  // call finds it set and stops.
  const { data: claimed } = await admin
    .from("activity")
    .update({ pushed_at: new Date().toISOString() })
    .eq("id", id)
    .is("pushed_at", null)
    .select("*")
    .maybeSingle();
  if (!claimed) return { sent: 0, reason: "already sent or unknown" };

  const recipient = claimed.recipient_id as string;
  const actor = claimed.actor_id as string | null;
  const type = claimed.type as string;
  const prefs = (await prefsFor([recipient])).get(recipient) ?? DEFAULT_PREFS;

  const who = actor ? await nameOf(actor) : null;
  // An Activity notice is one line with no title: the phone shows the
  // app's name over it. (Of the function's notices, a memory's alone has
  // a title, "On this day".) A comment's had the commenter's name for its
  // title until version 7.
  let body: string;
  const data: Record<string, string> = { kind: type };
  if (claimed.post_id) data.postId = String(claimed.post_id);
  if (actor) data.actorId = actor;

  switch (type) {
    case "like": {
      if (!prefs.likes) return { sent: 0, reason: "muted" };
      // A run of likes reads as one. If this member was told about a like
      // in the last half hour, the rest wait for them in Activity.
      // One such row is enough to know: no exact count of a popular
      // member's likes, just whether there is one.
      // Bounded by when the rows were made, too, so the read is a range
      // of activity_recipient_idx (recipient, newest first) that ends an
      // hour back, rather than every Activity row the member has ever
      // had, which is what it read whenever no recent like was found (the
      // usual case). A like is pushed seconds after it is made; the hour
      // leaves room for one whose push was held up for half an hour.
      const since = new Date(Date.now() - LIKE_QUIET_MINUTES * 60_000).toISOString();
      const madeSince = new Date(Date.now() - 2 * LIKE_QUIET_MINUTES * 60_000).toISOString();
      const { data: recent } = await admin
        .from("activity")
        .select("id")
        .eq("recipient_id", recipient)
        .gte("created_at", madeSince)
        .eq("type", "like")
        .neq("id", id)
        .gte("pushed_at", since)
        .limit(1);
      if ((recent ?? []).length > 0) return { sent: 0, reason: "quiet" };
      body = `${who} liked your photograph.`;
      break;
    }
    case "comment": {
      if (!prefs.comments) return { sent: 0, reason: "muted" };
      // One line, with no title, as a like's and a follow's notice: who,
      // and what they wrote, "chai commented “cool”" (commentNoticeBody,
      // logic.ts). The comment is read as the database holds it, so one an
      // admin removed before its notice went is not quoted: the notice
      // then says "chai commented on your photograph.", as one whose
      // words could not be read always did.
      let written = "";
      if (claimed.comment_id) {
        const { data: c } = await admin
          .from("comments")
          .select("body")
          .eq("id", claimed.comment_id)
          .is("removed_at", null)
          .maybeSingle();
        written = c?.body ?? "";
      }
      body = commentNoticeBody(who, written);
      break;
    }
    case "follow":
      if (!prefs.follows) return { sent: 0, reason: "muted" };
      body = `${who} is following you.`;
      if (who) data.username = who;
      break;
    case "follow_request":
      if (!prefs.follows) return { sent: 0, reason: "muted" };
      body = `${who} asked to follow you.`;
      data.route = "/requests";
      break;
    case "tag":
      if (!prefs.tags) return { sent: 0, reason: "muted" };
      body = `${who} put you in a photograph.`;
      data.route = "/(tabs)/activity";
      break;
    case "message":
      if (!prefs.messages) return { sent: 0, reason: "muted" };
      body = `${who} sent you a message.`;
      data.route = "/messages";
      break;
    case "moderation": {
      // A key issued (0057): the member hears it, and the notice opens their key.
      if (isKeyNote(String(claimed.message ?? ""))) {
        body = String(claimed.message).trim();
        data.route = "/key";
        break;
      }
      // Membership notes are worth hearing; nothing else from admins is pushed.
      if (!/^Welcome to VINTAGE|invitation/i.test(String(claimed.message ?? ""))) {
        return { sent: 0, reason: "admin note" };
      }
      body = String(claimed.message);
      // An inviter's note names the new member (0044): it opens their page,
      // or Requests when they asked to follow a private inviter.
      const joined = invitationNote(body, who);
      if (joined === "member") data.username = who!;      // the phone opens /user/<name> (src/utils/pushRoute.ts:17-18)
      else if (joined === "request") data.route = "/requests";
      else data.route = "/(tabs)/activity";
      break;
    }
    default:
      return { sent: 0, reason: "unknown type" };
  }

  const tokens = (await tokensFor([recipient])).get(recipient) ?? [];
  return send(tokens.map((to) => ({ to, body, data, sound: "default" })));
}

async function handlePost(id: string): Promise<unknown> {
  if (!id) return { sent: 0, reason: "no id" };
  const { data: post } = await admin
    .from("posts")
    .update({ notified_at: new Date().toISOString() })
    .eq("id", id)
    .is("notified_at", null)
    .is("removed_at", null)
    .select("id, author_id, location, media_type")
    .maybeSingle();
  if (!post) return { sent: 0, reason: "already sent or unknown" };

  const { data: author } = await admin
    .from("profiles")
    .select("username, is_house")
    .eq("id", post.author_id)
    .maybeSingle();
  // The house accounts are furniture; nobody is woken for them.
  if (!author || author.is_house) return { sent: 0, reason: "house" };

  const what = post.media_type === "video" ? "a short film" : "a photograph";
  const place = (post.location ?? "").trim();
  const body = place ? `${author.username} posted ${what} from ${place}.` : `${author.username} posted ${what}.`;

  // Followers a page at a time (PostgREST stops at max_rows), each page
  // told before the next is read, so memory stays one page deep. Each
  // page is the next thousand after the last follower told, in follower
  // order (keyset, follows_followers_by_id_idx): pages neither overlap
  // nor skip, and none re-reads the ones before it, as an offset did.
  // Of each page, only those told nothing in the last hour are told now
  // (0052); the rest are owed one notice of everything since, which the
  // post_digest door sends once their hour is up.
  const total = { sent: 0, failed: 0, followers: 0, owed: 0 };
  const claim = { warned: false };
  const { complete } = await eachPageByKey<string>(
    async (after, size) => {
      let query = admin
        .from("follows")
        .select("follower_id")
        .eq("followee_id", post.author_id)
        .eq("status", "accepted");
      if (after !== null) query = query.gt("follower_id", after);
      const { data: page, error } = await query.order("follower_id", { ascending: true }).limit(size);
      if (error) return null;
      return (page ?? []).map((f) => f.follower_id as string);
    },
    async (ids) => {
      total.followers += ids.length;
      const prefs = await prefsFor(ids);
      const wanted = ids.filter((uid) => (prefs.get(uid) ?? DEFAULT_PREFS).posts);
      const tokens = await tokensFor(wanted);
      // Only a follower with a device to tell is asked about: 0052 keeps a
      // row for each one it is asked about, and none for anyone else.
      const reachable = wanted.filter((uid) => (tokens.get(uid) ?? []).length > 0);
      const tellNow = await tellNowOf(post.id, reachable, claim);
      total.owed += reachable.length - tellNow.length;
      const messages: Message[] = [];
      for (const uid of tellNow) {
        for (const to of tokens.get(uid) ?? []) {
          messages.push({ to, body, data: { kind: "post", postId: post.id }, sound: null });
        }
      }
      const result = await send(messages);
      total.sent += result.sent;
      total.failed += result.failed;
    },
    { size: ROWS_PER_READ, max: MAX_FOLLOWERS_TOLD },
  );
  if (!complete && total.followers >= MAX_FOLLOWERS_TOLD) {
    console.warn(`post ${post.id}: told the first ${MAX_FOLLOWERS_TOLD} followers and stopped`);
  }
  if (total.followers === 0) return { sent: 0, reason: "no followers" };
  return { sent: total.sent, failed: total.failed, owed: total.owed };
}

/**
 * Of the followers about to be told of a new photograph, the ones to tell
 * now (post_notice_claim, 0052): the rest were told in the last hour, and
 * are owed one notice of everything since. Without 0052 (no such
 * function), or when the claim fails, everyone is told at once, as
 * version 5 told them; a failure other than a missing function is said
 * once a photograph.
 */
async function tellNowOf(postId: string, followers: string[], claim: { warned: boolean }): Promise<string[]> {
  if (followers.length === 0) return [];
  const { data, error } = await admin.rpc("post_notice_claim", { p_post: postId, p_followers: followers });
  if (error) {
    if (!rpcMissing(error) && !claim.warned) {
      claim.warned = true;
      console.warn(`post ${postId}: who was told in the last hour could not be asked, so every follower is told at once`);
    }
    return followers;
  }
  const now = new Set((data ?? []) as string[]);
  return followers.filter((uid) => now.has(uid));
}

/** Members owed a combined notice, taken a round at a time. */
const DIGEST_A_ROUND = 500;
/** The most rounds one call takes: ten thousand members, far above what falls due in ten minutes. */
const DIGEST_ROUNDS = 20;

/**
 * 0052's job (vintage-post-digest), every ten minutes while someone is
 * due: each member owed a notice of new photographs whose last was an
 * hour ago or more is sent one, of everything the members they follow
 * posted since ("mara posted 4 photographs."). post_notice_digest marks
 * them told as it hands them over, and skips any another call has taken,
 * so a second call sends nothing twice. A member who turned "New
 * photographs" off is told nothing.
 */
async function handleDigest(): Promise<unknown> {
  const total = { due: 0, sent: 0, failed: 0 };
  for (let round = 0; round < DIGEST_ROUNDS; round += 1) {
    const { data, error } = await admin.rpc("post_notice_digest", { p_limit: DIGEST_A_ROUND });
    if (error) {
      if (rpcMissing(error)) return { ...total, reason: "no 0052" };
      console.error(`post_digest: the notices due could not be read, after ${total.due} members were taken`);
      return { ...total, reason: "read failed" };
    }
    const rows = (data ?? []) as DigestRow[];
    total.due += rows.length;
    if (rows.length > 0) {
      const prefs = await prefsFor(rows.map((r) => r.follower_id));
      const wanted = rows.filter((r) => (prefs.get(r.follower_id) ?? DEFAULT_PREFS).posts);
      const tokens = await tokensFor(wanted.map((r) => r.follower_id));
      const messages: Message[] = [];
      for (const row of wanted) {
        const body = postDigestBody(row);
        const opens = postDigestData(row);
        for (const to of tokens.get(row.follower_id) ?? []) messages.push({ to, body, data: opens, sound: null });
      }
      const result = await send(messages);
      total.sent += result.sent;
      total.failed += result.failed;
    }
    if (rows.length < DIGEST_A_ROUND) break;
  }
  return total;
}

/**
 * A report has been filed: the admins are told, so the 24 hours the Terms
 * promise start with someone knowing. Claimed once, as an Activity row is
 * (reports.pushed_at, 0032), and only while the report is open. The
 * notice says nothing of what was reported or by whom: a lock screen is
 * not the place for it, and the Reports screen is where the work is. Every
 * approved admin's devices are told, whatever their other preferences
 * (there is no setting for this; it is the job). An admin with no device
 * registered is not reached here.
 */
async function handleReport(id: string): Promise<unknown> {
  if (!id) return { sent: 0, reason: "no id" };
  const { data: claimed } = await admin
    .from("reports")
    .update({ pushed_at: new Date().toISOString() })
    .eq("id", id)
    .is("pushed_at", null)
    .eq("status", "open")
    .select("id")
    .maybeSingle();
  if (!claimed) return { sent: 0, reason: "already sent or unknown" };

  const { data: admins } = await admin
    .from("profiles")
    .select("id")
    .eq("role", "admin")
    .eq("status", "approved")
    .limit(ROWS_PER_READ);
  const ids = (admins ?? []).map((a) => a.id as string);
  if (ids.length === 0) return { sent: 0, reason: "no admins" };

  const tokens = await tokensFor(ids);
  const messages: Message[] = [];
  for (const uid of ids) {
    for (const to of tokens.get(uid) ?? []) {
      messages.push({ to, body: "A report is waiting.", data: { kind: "report", route: "/admin/reports" }, sound: "default" });
    }
  }
  return send(messages);
}

/**
 * "3 years ago today, you were in St. Barths."
 *
 * One per member per day: the oldest of their own photographs taken on
 * this calendar day in an earlier year, by capture date. Only members who
 * have not been told today; the guard is a row in app_settings keyed by
 * the day, so a second run the same day sends nothing.
 */
async function handleMemories(): Promise<unknown> {
  const today = new Date();
  const dayKey = today.toISOString().slice(0, 10);
  const { data: guard } = await admin
    .from("app_settings")
    .upsert({ key: `memories_sent:${dayKey}`, value: { started: new Date().toISOString() } }, { onConflict: "key", ignoreDuplicates: true })
    .select("key");
  if (!guard || guard.length === 0) return { sent: 0, reason: "already ran today" };

  const memories = await sendMemories(today);
  // Once a day, after the day's memories are out, whether or not there
  // were any: which devices turned out to be gone.
  const receipts = await settleReceipts().catch((err) => {
    console.error("receipts", err);
    return { asked: 0, gone: 0 };
  });
  return { ...memories, receipts };
}

/** Today's memories, one per member, to those who want them. */
async function sendMemories(today: Date): Promise<Record<string, unknown>> {
  // Posts whose capture date falls on this month/day in an earlier year:
  // one small range read per year (posts_taken_idx), back to the oldest
  // dated photograph in the club, each paged past max_rows. It used to
  // read every dated photograph in the club and keep today's, and
  // PostgREST stopped at a thousand without saying which.
  const { data: oldest } = await admin
    .from("posts")
    .select("taken_at")
    .not("taken_at", "is", null)
    .is("removed_at", null)
    .order("taken_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!oldest?.taken_at) return { sent: 0, reason: "nothing today" };
  const days = memoryDays(today, new Date(oldest.taken_at as string).getUTCFullYear());
  const found = await eachChunk(days.map((d) => [d]), 4, async ([d]) => {
    const rows: MemoryPost[] = [];
    for (let from = 0; ; from += ROWS_PER_READ) {
      const { data: page } = await admin
        .from("posts")
        .select("id, author_id, taken_at, location")
        .is("removed_at", null)
        .gte("taken_at", d.start)
        .lt("taken_at", d.end)
        .order("taken_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + ROWS_PER_READ - 1);
      rows.push(...((page ?? []) as MemoryPost[]));
      if ((page ?? []).length < ROWS_PER_READ) break;
    }
    return rows;
  });
  // The furthest back is the one worth a word.
  const byMember = pickMemories(found.flat(), today);
  const members = [...byMember.keys()];
  if (members.length === 0) return { sent: 0, reason: "nothing today" };

  const prefs = await prefsFor(members);
  const wanted = members.filter((uid) => (prefs.get(uid) ?? DEFAULT_PREFS).memories);
  const tokens = await tokensFor(wanted);
  const messages: Message[] = [];
  for (const uid of wanted) {
    const m = byMember.get(uid)!;
    const when = m.yearsAgo === 1 ? "1 year ago today" : `${m.yearsAgo} years ago today`;
    const body = m.place ? `${when}, you were in ${m.place}.` : `${when}.`;
    for (const to of tokens.get(uid) ?? []) {
      messages.push({ to, title: "On this day", body, data: { kind: "memory", postId: m.id, route: "/memories" }, sound: null });
    }
  }
  return send(messages);
}

/**
 * Ask Expo for the receipts of the notices sent since the last run (at
 * least fifteen minutes ago), delete the tokens of devices Apple or
 * Google says are gone, and let go of the tickets. Expo keeps receipts
 * for a day, and this runs once a day, so a ticket older than that is let
 * go unread; at most MAX_RECEIPTS_A_RUN are asked for, by ticket id.
 *
 * A token's row goes only if it was not filed again after the notice
 * found undeliverable was sent (goneTokens). It went by the token alone:
 * a phone signed out offline stops receiving, its notices meanwhile come
 * back undeliverable, and the member who signs in on it next files the
 * same token as theirs (claim_push_token, 0036); the receipt of a notice
 * to the member before then deleted the new member's row, and they had
 * no notices until the app next started from cold.
 */
async function settleReceipts(): Promise<{ asked: number; gone: number }> {
  const before = new Date(Date.now() - RECEIPT_DELAY_MINUTES * 60_000).toISOString();
  let asked = 0;
  let gone = 0;
  await eachPageByKey<KeptTicket>(
    async (after, size) => {
      let query = admin.from("push_tickets").select("id, token, created_at").lt("created_at", before);
      if (after !== null) query = query.gt("id", after.id);
      const { data, error } = await query.order("id", { ascending: true }).limit(size);
      if (error) return null;
      return (data ?? []) as KeptTicket[];
    },
    async (tickets) => {
      asked += tickets.length;
      const { dead } = await checkReceipts(tickets.map((t) => t.id), { fetch: (url, init) => fetch(url, init) });
      // A token at a time, a few at once: each has its own time.
      const found = [...goneTokens(tickets, dead)].map((entry) => [entry]);
      await eachChunk(found, 4, async ([[token, sentAt]]) => {
        const { data } = await admin
          .from("push_tokens")
          .delete()
          .eq("token", token)
          .lt("updated_at", sentAt)
          .select("token");
        gone += data?.length ?? 0;
      });
    },
    { size: ROWS_PER_READ, max: MAX_RECEIPTS_A_RUN },
  );
  // Read or not, a ticket older than the delay has had its one chance.
  await admin.from("push_tickets").delete().lt("created_at", before);
  return { asked, gone };
}

// ---------------------------------------------------------------------------
// through Expo, in chunks; dead devices are forgotten
// ---------------------------------------------------------------------------

async function send(messages: Message[]): Promise<{ sent: number; failed: number }> {
  if (messages.length === 0) return { sent: 0, failed: 0 };
  const { sent, failed, dead, tickets } = await sendToExpo(messages, { fetch: (url, init) => fetch(url, init) });
  // A device that is gone will not come back under this token; the row
  // goes, a hundred tokens a delete (they ride in the URL).
  for (const tokens of chunk(dead, IDS_PER_READ)) {
    await admin.from("push_tokens").delete().in("token", tokens);
  }
  // Each notice Expo took, for its receipt at the next daily run
  // (settleReceipts). Best effort: a ticket not kept is a receipt unread.
  for (let i = 0; i < tickets.length; i += TICKETS_PER_WRITE) {
    await admin.from("push_tickets").insert(tickets.slice(i, i + TICKETS_PER_WRITE));
  }
  return { sent, failed };
}

// ---------------------------------------------------------------------------
// held files (0047): a removed photograph's files, out of the public buckets
// ---------------------------------------------------------------------------
//
// The files move inside storage, server side (storage-js's move with a
// destinationBucket): nothing is downloaded. A file already gone, or
// already moved by an earlier call, answers "not found", which for one
// file is not an error. Logs say ids, counts and status codes, never a
// path or a key. A hold that stops part way is asked for again by 0047's
// job (vintage-hold-retry, every ten minutes), so each step here may run
// twice.

/** The most held records one batch of the release lets go. */
const RELEASE_A_RUN = 100;
/** The most batches one release runs: a thousand records a day, far above what the club removes. */
const RELEASE_BATCHES = 10;
/** How long the CDN is given to forget a moved file's copy, which never holds up the hold. */
const PURGE_TIMEOUT_MS = 5_000;

/** A storage answer that the file is not there: gone already, or moved already. */
function notFound(error: unknown): boolean {
  const e = (error ?? {}) as { statusCode?: unknown; status?: unknown; message?: unknown };
  return String(e.statusCode ?? e.status ?? "") === "404" || /not found/i.test(String(e.message ?? ""));
}

/** A storage answer's status code, for a log line: never its message, which may name the file. */
function statusOf(error: unknown): string {
  const e = (error ?? {}) as { statusCode?: unknown; status?: unknown };
  return String(e.statusCode ?? e.status ?? "no status");
}

/**
 * Best effort, and never in the hold's way: ask the CDN to forget its copy
 * of a file moved out of a public bucket, so its old public address stops
 * answering (storage-js's purgeCache). Whether the project's CDN can is a
 * matter of its plan; SAFETY_OPERATIONS.md section 5 says how to check
 * that the old address stops answering.
 */
async function purgeCopy(postId: string, bucket: string, name: string): Promise<void> {
  try {
    const { error } = await admin.storage.from(bucket).purgeCache(name, undefined, { signal: AbortSignal.timeout(PURGE_TIMEOUT_MS) });
    if (error) console.warn(`hold ${postId}: cache not purged (${statusOf(error)})`);
  } catch {
    console.warn(`hold ${postId}: cache not purged`);
  }
}

/**
 * A photograph removed (0047's trigger, its retry job, or
 * 18_hold_already_removed.sql): its own files move from media and
 * thumbnails into held, then its record says when. Only while it is still
 * removed and not held yet. A read or a move that fails leaves the record
 * as it was, and says so, so the retry asks again.
 */
async function handleHold(postId: string): Promise<unknown> {
  if (!postId) return { held: 0, reason: "no id" };
  const { data: row, error } = await admin
    .from("held_files")
    .select("post_id, author_id, media_path, thumb_path")
    .eq("post_id", postId)
    .is("held_at", null)
    .maybeSingle();
  if (error) {
    console.error(`hold ${postId}: its record could not be read, and the hold will be asked again`);
    return { held: 0, reason: "read failed" };
  }
  if (!row) return { held: 0, reason: "already held or unknown" };
  const { data: post, error: postError } = await admin.from("posts").select("id, removed_at").eq("id", postId).maybeSingle();
  if (postError) {
    console.error(`hold ${postId}: its photograph could not be read, and the hold will be asked again`);
    return { held: 0, reason: "read failed" };
  }
  if (!post?.removed_at) return { held: 0, reason: "not removed" };

  let moved = 0;
  for (const step of holdPlan(row as HeldRow)) {
    const { error: moveError } = await admin.storage.from(step.bucket).move(step.from, step.to, { destinationBucket: "held" });
    if (moveError && !notFound(moveError)) {
      console.error(`hold ${postId}: a file could not be moved (${statusOf(moveError)}), and the hold will be asked again`);
      return { held: moved, reason: "move failed" };
    }
    if (!moveError) moved += 1;
    // Moved now or by an earlier call whose purge may never have run: either way, the old address.
    await purgeCopy(postId, step.bucket, step.from);
  }
  await admin.from("held_files").update({ held_at: new Date().toISOString() }).eq("post_id", postId).is("held_at", null);
  console.log(`hold ${postId}: ${moved} files held`);
  return { held: moved };
}

/**
 * Once a day (0047's job; by hand, select public.push_event('release', null);):
 * the held files kept past their time and not marked to be preserved are
 * deleted, RELEASE_A_RUN records a batch and at most RELEASE_BATCHES
 * batches a call, and each record is cleared down to the photograph's id,
 * its kind and the dates: who posted it and where its files were go. A
 * photograph that is live again (restored, its unhold not finished) keeps
 * its files and its record, and is counted as left alone.
 */
async function handleRelease(): Promise<unknown> {
  const now = new Date().toISOString();
  let released = 0;
  let leftAlone = 0;
  let after: string | null = null;
  for (let batch = 0; batch < RELEASE_BATCHES; batch += 1) {
    let query = admin
      .from("held_files")
      .select("post_id, author_id, media_path, thumb_path")
      .not("held_at", "is", null)
      .is("released_at", null)
      .eq("preserve", false)
      .lt("keep_until", now);
    if (after !== null) query = query.gt("post_id", after);
    const { data: rows, error } = await query.order("post_id", { ascending: true }).limit(RELEASE_A_RUN);
    if (error) {
      console.error(`release: the held records could not be read, after ${released} let go`);
      return { released, leftAlone, reason: "read failed" };
    }
    if (!rows || rows.length === 0) break;
    after = rows[rows.length - 1].post_id as string;

    const ids = rows.map((r) => r.post_id as string);
    const { data: live, error: liveError } = await admin.from("posts").select("id").in("id", ids).is("removed_at", null);
    if (liveError) {
      console.error(`release: ${rows.length} held records' photographs could not be read, and nothing of them was changed`);
      return { released, leftAlone, reason: "read failed" };
    }
    const restored = new Set((live ?? []).map((p) => p.id as string));
    const due = rows.filter((r) => !restored.has(r.post_id as string));
    leftAlone += rows.length - due.length;

    if (due.length > 0) {
      const paths = due.flatMap((r) => holdPlan(r as HeldRow).map((step) => step.to));
      if (paths.length > 0) {
        const { error: removeError } = await admin.storage.from("held").remove(paths);
        if (removeError) {
          console.error(`release: ${due.length} held records could not be let go (${statusOf(removeError)}), and nothing of them was changed`);
          return { released, leftAlone, reason: "remove failed" };
        }
      }
      const { error: clearError } = await admin
        .from("held_files")
        .update({ released_at: now, author_id: null, media_path: null, thumb_path: null })
        .in("post_id", due.map((r) => r.post_id as string));
      if (clearError) {
        console.error(`release: ${due.length} held records' files were deleted but their records not cleared, and the next release clears them`);
        return { released, leftAlone, reason: "record not cleared" };
      }
      released += due.length;
    }
    if (rows.length < RELEASE_A_RUN) break;
  }
  if (leftAlone > 0) console.warn(`release: ${leftAlone} held records left alone, their photographs live again`);
  console.log(`release: ${released} held records let go`);
  return { released, leftAlone };
}

/**
 * A removed photograph restored (its removed_at cleared by the owner, as
 * after a counter-notice): its files move back from held to where they
 * were, and its record goes, so a later removal holds them afresh. Only
 * while the photograph is there and live, and its files not released. A
 * hold that stopped part way is moved back as far as it went.
 */
async function handleUnhold(postId: string): Promise<unknown> {
  if (!postId) return { unheld: 0, reason: "no id" };
  const { data: post } = await admin.from("posts").select("id, removed_at").eq("id", postId).maybeSingle();
  if (!post || post.removed_at) return { unheld: 0, reason: "not restored" };
  const { data: row } = await admin
    .from("held_files")
    .select("post_id, author_id, media_path, thumb_path, preserve")
    .eq("post_id", postId)
    .is("released_at", null)
    .maybeSingle();
  if (!row) return { unheld: 0, reason: "not held" };
  // A file kept for NCMEC or a legal hold is never put back, whatever
  // happens to the post: unhold moves nothing and keeps the record.
  if (row.preserve) {
    console.error(`unhold ${postId}: marked to be preserved; its files stay held`);
    return { unheld: 0, reason: "preserved" };
  }

  let moved = 0;
  for (const step of holdPlan(row as HeldRow)) {
    const { error } = await admin.storage.from("held").move(step.to, step.from, { destinationBucket: step.bucket });
    if (error && !notFound(error)) {
      console.error(`unhold ${postId}: a file could not be moved back, and the unhold can be asked again`);
      return { unheld: moved, reason: "move failed" };
    }
    if (!error) moved += 1;
  }
  const { error: gone } = await admin.from("held_files").delete().eq("post_id", postId);
  if (gone) {
    console.error(`unhold ${postId}: files back, record not deleted; ask again`);
    return { unheld: moved, reason: "record not deleted" };
  }
  console.log(`unhold ${postId}: ${moved} files back`);
  return { unheld: moved };
}

// ---------------------------------------------------------------------------
// an account the admins delete (0051): its files, then the account
// ---------------------------------------------------------------------------
//
// admin_delete_account suspends the account, records the deletion and
// asks for this; 0051's job (vintage-deletion-retry) asks again every ten
// minutes while it is not done, so each step here may run twice. Only an
// account whose deletion is recorded and not done is touched: a call for
// anyone else removes nothing. Each bucket a member owns is listed a
// thousand names at a time (one list call stops at a thousand without
// saying so), emptied a hundred at a time, and listed again, up to three
// rounds, as the app empties a member's own (src/api/account.ts). A folder
// that cannot be read or emptied leaves the account as it is, suspended,
// for the job to ask again: deleting it with its files still there would
// leave them public by address. Only once all three list empty does the
// database delete the account (finish_account_deletion, the service
// role's alone), as delete_my_account deletes a member's own. held is
// never touched: its folders are photographs' ids. Logs say the account's
// id and the bucket, never a file's name.

/** How many names one list call returns at most. */
const PURGE_LIST = 1000;
/** A ceiling on pages, so a listing that never ends cannot hold the call. */
const PURGE_LIST_PAGES = 200;
/** Times a folder is emptied and listed again before the call gives up, for now. */
const PURGE_ROUNDS = 3;

/** Every file in the account's folder of a bucket, or null when a page could not be read. */
async function folderFiles(bucket: string, id: string): Promise<string[] | null> {
  const paths: string[] = [];
  for (let page = 0; page < PURGE_LIST_PAGES; page++) {
    const { data, error } = await admin.storage
      .from(bucket)
      .list(id, { limit: PURGE_LIST, offset: page * PURGE_LIST, sortBy: { column: "name", order: "asc" } });
    if (error) return null;
    const rows = data ?? [];
    // A folder within the folder lists with no id; the app makes none.
    for (const f of rows) if ((f as { id?: string | null }).id !== null) paths.push(`${id}/${f.name}`);
    if (rows.length < PURGE_LIST) break;
  }
  return paths;
}

/** Remove what the folder holds, then list it again, until it lists empty. Whether it did. */
async function emptyFolder(bucket: string, id: string): Promise<boolean> {
  for (let round = 0; round < PURGE_ROUNDS; round++) {
    const paths = await folderFiles(bucket, id);
    if (paths === null) return false;
    if (paths.length === 0) return true;
    for (const batch of purgeBatches(paths)) {
      const { error } = await admin.storage.from(bucket).remove(batch);
      if (error) return false;
    }
  }
  const left = await folderFiles(bucket, id);
  return left !== null && left.length === 0;
}

/**
 * An account the admins delete (admin_delete_account, 0051; its retry
 * job): its files go from media, thumbnails and avatars, then the
 * database deletes the account. Only while its deletion is recorded and
 * not done.
 */
async function handlePurge(id: string): Promise<unknown> {
  if (!id) return { purged: false, reason: "no id" };
  const { data: row, error } = await admin
    .from("account_deletions")
    .select("profile_id, done_at")
    .eq("profile_id", id)
    .maybeSingle();
  if (error) {
    console.error(`purge ${id}: its record could not be read, and the deletion will be asked again`);
    return { purged: false, reason: "read failed" };
  }
  // A misfired call never touches a member's files.
  if (!row || row.done_at) return { purged: false, reason: "not being deleted" };

  for (const bucket of PURGE_BUCKETS) {
    if (!(await emptyFolder(bucket, id))) {
      console.error(`purge ${id}: files left in ${bucket}, and the deletion will be asked again`);
      return { purged: false, reason: "files left" };
    }
  }
  const { data: answer, error: finishError } = await admin.rpc("finish_account_deletion", { p_profile_id: id });
  if (finishError) {
    console.error(`purge ${id}: its files are gone but the account was not deleted, and the deletion will be asked again`);
    return { purged: false, reason: "not finished" };
  }
  console.log(`purge ${id}: ${String(answer)}`);
  return { purged: answer === "deleted" || answer === "done already", answer };
}
