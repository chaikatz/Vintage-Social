import type { Growth, Withheld } from "@/api/growth";

/**
 * The admins' Growth screen in words: plain numbers, laid out by
 * GrowthSections, with no chart.
 *
 * A count drawn from members' opening days is withheld by the database
 * below five (admin_growth, 0049), so that no one member's days can be
 * read from it: it reads "fewer than 5", never a number. A rate or share
 * the database could not give reads "—".
 */

/** A withheld count: the number, or "fewer than 5". */
export function countWords(n: Withheld): string {
  return n === null ? "fewer than 5" : String(n);
}

/** A rate or share from 0 to 1, as a percentage, or "—". */
export function rateWords(r: number | null): string {
  return r === null ? "—" : `${Math.round(r * 100)}%`;
}

/** A number of something for each of something else, to two places, or "—". */
export function ratioWords(r: number | null): string {
  return r === null ? "—" : r.toFixed(2);
}

/** Days, to a tenth where there is one, or "—". */
export function daysWords(d: number | null): string {
  return d === null ? "—" : String(Math.round(d * 10) / 10);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A day the database counted in (UTC): "9 Nov 2026", or "9 Nov" without the year. */
export function dayWords(iso: string, year = true): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return year ? `${day} ${d.getUTCFullYear()}` : day;
}

/** A line of a section: a label and its number, or its numbers under the section's columns. */
export type GrowthRow = { label: string; values: string[] };

/** One section of the screen, in the order it is drawn. */
export interface GrowthSection {
  title: string;
  /** A line of words under the title, before the rows. */
  lead?: string;
  /** Columns over the rows' numbers, where each row has several (Ways in). */
  head?: string[];
  rows: GrowthRow[];
  /** Lines of words after the rows. */
  lines?: string[];
  /** A titled list after the lines (the top inviters, the weeks), and what it says when there is nothing in it. */
  list?: { title: string; rows: GrowthRow[]; empty: string };
}

export const ACTIVATION_PENDING = "Starts on release day.";
export const WITHHELD_NOTE = "Counts under five are not shown, so no one member can be picked out.";

/** The screen's footnote: from when opening days were counted, and why some counts are not shown. */
export function growthFootnote(g: Pick<Growth, "presence_since">): string {
  return g.presence_since ? `Counted from ${dayWords(g.presence_since)}. ${WITHHELD_NOTE}` : WITHHELD_NOTE;
}

const row = (label: string, ...values: string[]): GrowthRow => ({ label, values });
const counts = (c: { d7: number; d30: number; all: number }) => [c.d7, c.d30, c.all].map(String);

/** Every section, as the screen draws it. */
export function growthSections(g: Growth): GrowthSection[] {
  const route = g.joins_by_route;
  const inv = g.invitations;
  const within = inv.within_14d;
  const a = g.activation;
  return [
    {
      title: "Members",
      rows: [
        row("Members", String(g.members.total)),
        row("Joined this week", String(g.members.joined_7d)),
        row("Joined this month", String(g.members.joined_30d)),
      ],
    },
    {
      title: "Ways in",
      head: ["7 days", "30 days", "All"],
      rows: [
        row("Invitation", ...counts(route.invitation)),
        row("Application", ...counts(route.application)),
        row("Other", ...counts(route.other)),
      ],
    },
    {
      title: "Applications",
      rows: [
        row("Waiting", String(g.applications.pending)),
        row("Waitlisted", String(g.applications.waitlisted)),
        row("Declined", String(g.applications.rejected)),
        row("Median days to a decision", daysWords(g.applications.median_days_to_decision)),
      ],
    },
    {
      title: "Invitations",
      rows: [
        row("Members with a link", String(inv.members_with_link)),
        row("Members who invited", String(inv.members_who_invited)),
        row("Invitations left", String(inv.allowance_left)),
      ],
      lines: [
        `Joined within 14 days of their inviter: ${within.redeemed} from ${within.cohort} new members (${ratioWords(within.per_new_member)})`,
      ],
      list: {
        title: "Top inviters this month",
        rows: inv.top_inviters_30d.map((t) => row(t.username, String(t.joined))),
        empty: "No one this month.",
      },
    },
    a === null
      ? { title: "Activation", rows: [], lines: [ACTIVATION_PENDING] }
      : {
          title: "Activation",
          lead: `${countWords(a.activated)} of ${a.cohort} (${rateWords(a.rate)})`,
          rows: [
            row("5 mutual follows", String(a.mutual_5)),
            row("3 posts", String(a.posts_3)),
            row("3 days in their first week", countWords(a.days_3)),
          ],
        },
    {
      title: "Active",
      rows: [
        row("Today", countWords(g.actives.day)),
        row("This week", countWords(g.actives.week)),
        row("This month", countWords(g.actives.month)),
      ],
      list: {
        title: "The last 8 weeks",
        rows: g.actives.weekly.map((w) => row(`Week of ${dayWords(w.week_start, false)}`, countWords(w.actives))),
        empty: "No weeks counted yet.",
      },
    },
    {
      title: "Posting",
      rows: [],
      lines: [
        `${rateWords(g.posting.week_share)} of this week’s active members posted`,
        `${rateWords(g.posting.month_share)} of this month’s active members posted`,
      ],
    },
  ];
}
