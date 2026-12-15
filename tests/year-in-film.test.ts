import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DAY_MIN,
  LIST_MOST,
  YEAR_MIN_POSTS,
  Spelled,
  spelled,
  yearBannerWords,
  yearCardWords,
  yearInFilm,
  yearInFilmYear,
  yearWhen,
  type YearCard,
  type YearRow,
} from "@/utils/yearInFilm";
import { NO_EDITS, createEra, moveToEra, renameEra } from "@/utils/eraEdits";

/**
 * Year in Film (src/utils/yearInFilm.ts): the cards about what a member
 * posted in a year, worked out from their own rows and their eras. Only
 * what those rows can truthfully say: never a card about another member,
 * nor about opening the app. Dates are local (no zone), so the years and
 * the days are the same on any machine's calendar.
 */

type Row = YearRow & { caption: string };
let n = 0;
function row(taken: string | null, location: string | null, created: string, extra: Partial<Row> = {}): Row {
  n += 1;
  return { id: extra.id ?? `y${n}`, taken_at: taken, created_at: created, location, media_type: "photo", caption: "", ...extra };
}

const DEC = new Date("2026-12-10T12:00:00");
const JAN = new Date("2027-01-15T12:00:00");

const kinds = (y: ReturnType<typeof yearInFilm>) => y?.cards.map((c) => c.kind);
function card<K extends YearCard<Row>["kind"]>(y: ReturnType<typeof yearInFilm<Row>>, kind: K): Extract<YearCard<Row>, { kind: K }> {
  const found = y?.cards.find((c) => c.kind === kind);
  if (!found) throw new Error(`no ${kind} card`);
  return found as Extract<YearCard<Row>, { kind: K }>;
}
const words = (c: YearCard<Row>, year = 2026, now = DEC) => yearCardWords(c, year, now);

describe("when Year in Film is offered", () => {
  it("is December for this year, January for the year just ended, and never otherwise", () => {
    expect(yearInFilmYear(DEC)).toBe(2026);
    expect(yearInFilmYear(JAN)).toBe(2026);
    expect(yearInFilmYear(new Date("2026-06-03T12:00:00"))).toBeNull();
    expect(yearInFilmYear(new Date("2026-11-30T23:00:00"))).toBeNull();
  });
});

describe("which photographs make the year", () => {
  it("needs at least three posted in it", () => {
    const two = [row(null, null, "2026-03-01T10:00:00"), row(null, null, "2026-04-01T10:00:00"), row(null, null, "2025-12-31T10:00:00")];
    expect(YEAR_MIN_POSTS).toBe(3);
    expect(yearInFilm(two, undefined, 2026)).toBeNull();
    expect(yearInFilm([...two, row(null, null, "2026-05-01T10:00:00")], undefined, 2026)).not.toBeNull();
  });

  it("is decided by when they were posted, not when they were taken", () => {
    const rows = [
      row("2019-06-14T09:00:00", null, "2026-01-02T10:00:00"),
      row("2026-06-14T09:00:00", null, "2027-01-02T10:00:00"),
      row("2026-06-15T09:00:00", null, "2027-01-03T10:00:00"),
      row(null, null, "2026-07-01T10:00:00"),
      row(null, null, "2026-08-01T10:00:00"),
    ];
    expect(card(yearInFilm(rows, undefined, 2026), "count").total).toBe(3);
  });
});

describe("the count", () => {
  const photo = (taken: string | null, created: string) => row(taken, null, created);
  const film = (taken: string | null, created: string) => row(taken, null, created, { media_type: "video" });

  it("names photographs and films", () => {
    const p3 = [photo(null, "2026-01-01T10:00:00"), photo(null, "2026-02-01T10:00:00"), photo(null, "2026-03-01T10:00:00")];
    expect(words(card(yearInFilm(p3, undefined, 2026), "count")).headline).toBe("Three photographs.");
    const f3 = [film(null, "2026-01-01T10:00:00"), film(null, "2026-02-01T10:00:00"), film(null, "2026-03-01T10:00:00")];
    expect(words(card(yearInFilm(f3, undefined, 2026), "count")).headline).toBe("Three films.");
    const both = [...p3.slice(0, 2), f3[0]];
    const c = card(yearInFilm(both, undefined, 2026), "count");
    expect(words(c).headline).toBe("Two photographs and one film.");
    // The picture is a photograph while there is one.
    expect(c.picture.media_type).toBe("photo");
    expect(card(yearInFilm(f3, undefined, 2026), "count").picture.media_type).toBe("video");
  });

  it("says how many were taken before the year", () => {
    const none = [photo("2026-01-01T09:00:00", "2026-01-02T10:00:00"), photo(null, "2026-02-01T10:00:00"), photo(null, "2026-03-01T10:00:00")];
    expect(words(card(yearInFilm(none, undefined, 2026), "count")).body).toBeNull();
    const one = [photo("2024-01-01T09:00:00", "2026-01-02T10:00:00"), ...none.slice(1)];
    expect(words(card(yearInFilm(one, undefined, 2026), "count")).body).toBe("One of them was taken before 2026.");
    const two = [photo("2024-01-01T09:00:00", "2026-01-02T10:00:00"), photo("2023-01-01T09:00:00", "2026-02-02T10:00:00"), none[2]];
    expect(words(card(yearInFilm(two, undefined, 2026), "count")).body).toBe("Two of them were taken before 2026.");
    const all = [two[0], two[1], photo("2020-01-01T09:00:00", "2026-03-02T10:00:00")];
    expect(words(card(yearInFilm(all, undefined, 2026), "count")).body).toBe("All of them were taken before 2026.");
  });
});

describe("the chapters", () => {
  const trips = [
    row("2026-03-01T09:00:00", "Lisbon", "2026-03-05T10:00:00", { id: "l1" }),
    row("2026-03-02T09:00:00", "Lisbon", "2026-03-06T10:00:00", { id: "l2" }),
    row("2026-03-03T09:00:00", "Lisbon", "2026-03-07T10:00:00", { id: "l3" }),
    row("2025-07-01T09:00:00", "Kyoto", "2025-07-05T10:00:00", { id: "k1" }),
    row("2025-07-02T09:00:00", "Kyoto", "2026-07-05T10:00:00", { id: "k2" }),
    row("2024-01-01T09:00:00", "Oslo", "2024-01-05T10:00:00", { id: "o1" }),
    row("2024-01-02T09:00:00", "Oslo", "2024-01-06T10:00:00", { id: "o2" }),
  ];

  it("are the Eras view's own eras, under the author's names, those the year added to, most added first", () => {
    const edits = renameEra(NO_EDITS, "Kyoto 2025", "Kyoto, at last", trips);
    const c = card(yearInFilm(trips, edits, 2026), "chapters");
    expect(c.chapters.map((ch) => [ch.title, ch.added, ch.span])).toEqual([
      ["Lisbon 2026", 3, "Mar 2026"],
      ["Kyoto, at last", 1, "Jul 2025"],
    ]);
    expect(c.total).toBe(2);
    expect(c.picture.id).toBe("l3");
    const w = words(c);
    expect(w.headline).toBe("You added to two chapters this year.");
    expect(w.list).toEqual([
      { left: "Lisbon 2026", right: "Mar 2026" },
      { left: "Kyoto, at last", right: "Jul 2025" },
    ]);
    // Heard in words, not in the abbreviations the list is set in.
    expect(w.spoken).toBe("Your chapters. You added to two chapters this year. Lisbon 2026, March 2026. Kyoto, at last, July 2025.");
    expect(words(c, 2026, JAN).headline).toBe("You added to two chapters in 2026.");
  });

  it("knows which names the app made from a place, so a picture that leaves places out can leave them out", () => {
    const seasons = [
      row("2026-01-10T09:00:00", null, "2026-01-12T10:00:00", { id: "w1" }),
      row("2026-01-11T09:00:00", null, "2026-01-13T10:00:00", { id: "w2" }),
    ];
    const all = [...trips, ...seasons];
    let edits = renameEra(NO_EDITS, "Kyoto 2025", "Kyoto, at last", all);
    const made = createEra(edits, all, "Lisbon with Ana", ["l1", "l2"], () => "~abcdefghij");
    expect(made.key).toBe("~abcdefghij");
    edits = made.edits;
    const c = card(yearInFilm(all, edits, 2026), "chapters");
    const from = Object.fromEntries(c.chapters.map((ch) => [ch.title, ch.fromPlace]));
    expect(Object.keys(from).sort()).toEqual(["Kyoto, at last", "Lisbon 2026", "Lisbon with Ana", "Winter 2026"]);
    // The app's own name from a place and a year: from a place.
    expect(from["Lisbon 2026"]).toBe(true);
    // A season's name, a name the member gave, and an era they made: never from a place, even when a place is in the words.
    expect(from["Winter 2026"]).toBe(false);
    expect(from["Kyoto, at last"]).toBe(false);
    expect(from["Lisbon with Ana"]).toBe(false);
  });

  it("calls a place's name from a place even when its own photographs were moved out of it", () => {
    const pair = [
      row("2026-05-01T09:00:00", "Porto", "2026-05-02T10:00:00", { id: "p1" }),
      row("2026-05-02T09:00:00", "Porto", "2026-05-03T10:00:00", { id: "p2" }),
      row("2026-05-03T09:00:00", "Braga", "2026-05-04T10:00:00", { id: "b1" }),
      row("2026-05-04T09:00:00", "Braga", "2026-05-05T10:00:00", { id: "b2" }),
      row("2026-05-05T09:00:00", "Braga", "2026-05-06T10:00:00", { id: "b3" }),
    ];
    // Porto's two moved into Braga, and one of Braga's into Porto: Porto 2026 now holds only a photograph from Braga.
    let edits = moveToEra(NO_EDITS, pair, "p1", "Braga 2026");
    edits = moveToEra(edits, pair, "p2", "Braga 2026");
    edits = moveToEra(edits, pair, "b1", "Porto 2026");
    const c = card(yearInFilm(pair, edits, 2026), "chapters");
    const porto = c.chapters.find((ch) => ch.key === "Porto 2026");
    expect(porto?.title).toBe("Porto 2026");
    expect(porto?.fromPlace).toBe(true);
  });

  it("lists at most four, and says how many more", () => {
    const many: Row[] = [];
    for (let i = 0; i < 6; i++) {
      many.push(row(`2026-0${i + 1}-01T09:00:00`, `Town ${i}`, `2026-0${i + 1}-05T10:00:00`));
      many.push(row(`2026-0${i + 1}-02T09:00:00`, `Town ${i}`, `2026-0${i + 1}-06T10:00:00`));
    }
    const w = words(card(yearInFilm(many, undefined, 2026), "chapters"));
    expect(w.headline).toBe("You added to six chapters this year.");
    expect(w.list).toHaveLength(LIST_MOST + 1);
    expect(w.list.at(-1)).toEqual({ left: "and 2 more", right: "" });
    expect(w.spoken).toBe(
      "Your chapters. You added to six chapters this year. Town 5 2026, June 2026. Town 4 2026, May 2026. Town 3 2026, April 2026. Town 2 2026, March 2026. And 2 more.",
    );
  });

  it("is left out when the year added to no era", () => {
    const apart = [row(null, null, "2026-01-01T10:00:00"), row(null, null, "2026-02-01T10:00:00"), row("2026-03-01T09:00:00", "Rome", "2026-03-02T10:00:00")];
    expect(kinds(yearInFilm(apart, undefined, 2026))).not.toContain("chapters");
  });
});

describe("the places", () => {
  it("are merged however they were written, and named as written last", () => {
    const rows = [
      row(null, "milan ", "2026-01-01T10:00:00"),
      row(null, "Milan", "2026-02-01T10:00:00"),
      row(null, " Milan", "2026-03-01T10:00:00", { id: "last-milan" }),
      row(null, "Athens", "2026-04-01T10:00:00"),
      row(null, "", "2026-05-01T10:00:00"),
    ];
    const c = card(yearInFilm(rows, undefined, 2026), "places");
    expect(c.places).toEqual([
      { name: "Milan", count: 3, films: 0 },
      { name: "Athens", count: 1, films: 0 },
    ]);
    expect(c.repeated).toBe(1);
    expect(c.picture.id).toBe("last-milan");
    expect(words(c).headline).toBe("Milan and Athens.");
    expect(words(c).body).toBe("Two places, one of them more than once.");
  });

  it("are counted, then named in order, and past three said as a number", () => {
    const at = (place: string, i: number) => row(null, place, `2026-0${1 + (i % 9)}-0${1 + (i % 9)}T10:00:00`);
    const rows = ["Rome", "Oslo", "Bern", "Kyiv", "Oslo", "Bern"].map(at);
    const w = words(card(yearInFilm(rows, undefined, 2026), "places"));
    expect(w.headline).toBe("Bern, Oslo, Kyiv and 1 more.");
    expect(w.body).toBe("Four places, two of them more than once.");
    const three = ["Rome", "Oslo", "Bern"].map(at);
    expect(words(card(yearInFilm(three, undefined, 2026), "places")).headline).toBe("Bern, Oslo and Rome.");
    expect(words(card(yearInFilm(three, undefined, 2026), "places")).body).toBe("Three places, each once.");
    const twice = ["Rome", "Oslo", "Rome", "Oslo"].map(at);
    expect(words(card(yearInFilm(twice, undefined, 2026), "places")).body).toBe("Two places, every one more than once.");
    const one = ["Rome", "Rome", "Rome"].map(at);
    const single = words(card(yearInFilm(one, undefined, 2026), "places"));
    expect(single.headline).toBe("Rome.");
    expect(single.body).toBe("Three photographs from there.");
  });

  it("is left out when no photograph names a place", () => {
    const rows = [row(null, null, "2026-01-01T10:00:00"), row(null, "  ", "2026-02-01T10:00:00"), row(null, null, "2026-03-01T10:00:00")];
    expect(kinds(yearInFilm(rows, undefined, 2026))).not.toContain("places");
  });
});

describe("the oldest photograph posted", () => {
  it("is the earliest taken in an earlier year and posted well after", () => {
    const rows = [
      row(null, null, "2026-01-01T10:00:00"),
      row("2026-01-01T09:00:00", null, "2026-06-01T10:00:00"),
      row("2025-12-20T09:00:00", null, "2026-01-10T10:00:00"),
      row("2019-06-14T09:00:00", "Lisbon", "2026-03-01T10:00:00", { id: "tram" }),
      row("2019-06-14T09:00:00", "Lisbon", "2026-04-01T10:00:00", { id: "later" }),
      row("2021-04-02T09:00:00", null, "2026-05-01T10:00:00"),
    ];
    const c = card(yearInFilm(rows, undefined, 2026), "oldest");
    expect(c.post.id).toBe("tram");
    const w = words(c);
    expect(w.kicker).toBe("The oldest photograph you posted this year");
    expect(w.headline).toBe("Lisbon, June 2019.");
    expect(w.body).toBe("You posted it in March, 7 years after it was taken.");
    // In January the year it is about is named.
    expect(words(c, 2026, JAN).kicker).toBe("The oldest photograph you posted in 2026");
  });

  it("is the oldest of the year's, chosen before the 45 days are asked, so a newer one is never called the oldest", () => {
    // Porto went up 34 days after it was taken; Lisbon, taken later, went up months after.
    const porto = row("2025-12-02T09:00:00", "Porto", "2026-01-05T10:00:00", { id: "porto" });
    const lisbon = row("2025-12-28T09:00:00", "Lisbon", "2026-03-01T10:00:00", { id: "lisbon" });
    const rome = row("2026-06-10T09:00:00", "Rome", "2026-06-12T10:00:00");
    expect(kinds(yearInFilm([porto, lisbon, rome], undefined, 2026))).not.toContain("oldest");
    // Without Porto, Lisbon is the oldest, and has its card.
    const w = words(card(yearInFilm([lisbon, rome, row(null, null, "2026-07-01T10:00:00")], undefined, 2026), "oldest"));
    expect(w.headline).toBe("Lisbon, December 2025.");
    expect(w.body).toBe("You posted it in March, 2 months after it was taken.");
  });

  it("says only the month and year when there is no place", () => {
    const rows = [row("2024-02-01T09:00:00", null, "2026-03-01T10:00:00"), row(null, null, "2026-01-01T10:00:00"), row(null, null, "2026-02-01T10:00:00")];
    const w = words(card(yearInFilm(rows, undefined, 2026), "oldest"));
    expect(w.headline).toBe("February 2024.");
    expect(w.body).toBe("You posted it in March, 2 years after it was taken.");
  });

  it("is left out for the undated, the year's own, and those posted within 45 days", () => {
    const rows = [
      row(null, null, "2026-01-01T10:00:00"),
      row("2026-01-01T09:00:00", null, "2026-06-01T10:00:00"),
      row("2025-12-20T09:00:00", null, "2026-01-10T10:00:00"),
    ];
    expect(kinds(yearInFilm(rows, undefined, 2026))).not.toContain("oldest");
  });
});

describe("the day you posted most from", () => {
  it("is a day with three or more, the latest of those tied", () => {
    expect(DAY_MIN).toBe(3);
    const rows = [
      row("2019-06-14T09:00:00", null, "2026-01-01T10:00:00"),
      row("2019-06-14T12:00:00", null, "2026-01-02T10:00:00"),
      row("2019-06-14T18:00:00", null, "2026-01-03T10:00:00", { id: "dusk" }),
      row("2026-08-01T08:00:00", null, "2026-08-02T10:00:00"),
      row("2026-08-01T10:00:00", null, "2026-08-02T11:00:00"),
      row("2026-08-01T20:00:00", null, "2026-08-02T12:00:00", { id: "night" }),
      row(null, null, "2026-09-01T10:00:00"),
    ];
    const c = card(yearInFilm(rows, undefined, 2026), "day");
    expect(c.day).toEqual({ year: 2026, month: 7, date: 1 });
    expect(c.count).toBe(3);
    expect(c.picture.id).toBe("night");
    const w = words(c);
    // What the rows can say: the day the most of the year's posts were taken on, not the day the most were taken.
    expect(w.kicker).toBe("The day you posted most from");
    expect(w.headline).toBe("August 1, 2026.");
    expect(w.body).toBe("Three of the photographs you posted this year are from that day.");
  });

  it("is left out below three", () => {
    const rows = [row("2019-06-14T09:00:00", null, "2026-01-01T10:00:00"), row("2019-06-14T12:00:00", null, "2026-01-02T10:00:00"), row(null, null, "2026-03-01T10:00:00")];
    expect(kinds(yearInFilm(rows, undefined, 2026))).not.toContain("day");
  });
});

describe("a year of photographs and films", () => {
  const film = (taken: string | null, place: string | null, created: string, id?: string) =>
    row(taken, place, created, { media_type: "video", ...(id ? { id } : {}) });

  it("counts them apart on every card, as the first card does", () => {
    const rows = [
      row("2026-05-01T09:00:00", "Milan", "2026-05-02T10:00:00"),
      row("2026-05-01T10:00:00", "Milan", "2026-05-03T10:00:00"),
      row("2026-05-01T11:00:00", "Milan", "2026-05-04T10:00:00"),
      film("2026-05-01T12:00:00", "Milan", "2026-05-05T10:00:00"),
    ];
    const y = yearInFilm(rows, undefined, 2026);
    expect(words(card(y, "count")).headline).toBe("Three photographs and one film.");
    const places = words(card(y, "places"));
    expect(places.headline).toBe("Milan.");
    expect(places.body).toBe("Three photographs and one film from there.");
    const day = words(card(y, "day"));
    expect(day.headline).toBe("May 1, 2026.");
    expect(day.body).toBe("Three photographs and one film you posted this year are from that day.");
    for (const c of y!.cards) expect(words(c as YearCard<Row>).spoken, c.kind).not.toMatch(/Four photographs|Four of the photographs/);
  });

  it("calls a film a film", () => {
    const rows = [
      film("2019-03-01T09:00:00", "Rome", "2026-02-01T10:00:00", "reel"),
      row("2020-04-01T09:00:00", "Oslo", "2026-03-01T10:00:00"),
      row(null, null, "2026-04-01T10:00:00"),
    ];
    const y = yearInFilm(rows, undefined, 2026);
    expect(words(card(y, "count")).headline).toBe("Two photographs and one film.");
    const oldest = card(y, "oldest");
    expect(oldest.post.id).toBe("reel");
    expect(words(oldest).kicker).toBe("The oldest film you posted this year");
    expect(words(oldest).headline).toBe("Rome, March 2019.");
    const films = [film(null, "Rome", "2026-01-01T10:00:00"), film(null, "Rome", "2026-02-01T10:00:00"), row(null, "Oslo", "2026-03-01T10:00:00")];
    expect(card(yearInFilm(films, undefined, 2026), "places").places[0]).toEqual({ name: "Rome", count: 2, films: 2 });
    const one = [film(null, "Rome", "2026-01-01T10:00:00"), film(null, "Rome", "2026-02-01T10:00:00"), film(null, "Rome", "2026-03-01T10:00:00")];
    expect(words(card(yearInFilm(one, undefined, 2026), "places")).body).toBe("Three films from there.");
  });
});

describe("the cards together", () => {
  it("come in one order, from data the rows hold, and never about another member or opening the app", () => {
    const order = ["count", "chapters", "places", "oldest", "day"];
    const rows = [
      row("2019-06-14T09:00:00", "Lisbon", "2026-01-01T10:00:00"),
      row("2019-06-14T12:00:00", "Lisbon", "2026-01-02T10:00:00"),
      row("2019-06-14T18:00:00", "Lisbon", "2026-01-03T10:00:00"),
      row(null, "Rome", "2026-04-01T10:00:00"),
    ];
    const got = kinds(yearInFilm(rows, undefined, 2026))!;
    expect(got).toEqual(order);
    for (const c of yearInFilm(rows, undefined, 2026)!.cards) {
      const w = words(c as YearCard<Row>);
      expect(w.spoken).not.toMatch(/photographed you|tagged|Memory Room|opened|went back/i);
    }
  });
});

describe("the small words", () => {
  it("spells one to nine", () => {
    expect([1, 2, 9, 10, 0].map(spelled)).toEqual(["one", "two", "nine", "10", "0"]);
    expect(Spelled(4)).toBe("Four");
    expect(Spelled(12)).toBe("12");
  });

  it("says this year, or the year once it is over", () => {
    expect(yearWhen(2026, DEC)).toBe("this year");
    expect(yearWhen(2026, JAN)).toBe("in 2026");
  });

  it("puts one plain line on the Movie, with no word of its own to open it (a chevron says it opens)", () => {
    expect(yearBannerWords(2026, 5)).toEqual({
      title: "Your 2026 in film",
      hint: "Opens five cards about what you posted in 2026.",
    });
    expect(yearBannerWords(2026, 1).hint).toBe("Opens one card about what you posted in 2026.");
  });
});

describe("Elena's year in the demo", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is four photographs in two chapters, from Milan, and the oldest from January 2025", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 12));
    const { DEMO_IDS, DEMO_POSTS } = await import("@/demo/fixtures");
    const elena = DEMO_POSTS.filter((p) => p.author_id === DEMO_IDS.elena);
    const now = new Date();
    const year = yearInFilmYear(now)!;
    expect(year).toBe(2026);
    const film = yearInFilm(elena, undefined, year)!;
    expect(film.cards.map((c) => c.kind)).toEqual(["count", "chapters", "places", "oldest"]);
    const said = film.cards.map((c) => yearCardWords(c, year, now));
    expect(said[0].headline).toBe("Four photographs.");
    expect(said[0].body).toBe("Two of them were taken before 2026.");
    expect(said[1].headline).toBe("You added to two chapters this year.");
    expect(said[1].list.map((r) => r.left)).toEqual(["Milan 2026", "Milan 2025"]);
    expect(said[2].headline).toBe("Milan.");
    expect(said[2].body).toBe("Four photographs from there.");
    expect(said[3].headline).toBe("Milan, January 2025.");
    expect(said[3].body).toBe("You posted it in December, 2 years after it was taken.");
  });
});
