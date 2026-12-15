/**
 * What an On this day notice from this iPhone says, under its title, "On
 * this day". Nothing about any one photograph, and no picture.
 *
 * When the phone knows where the member was on the day in one of its
 * years, and it is not simply where they usually are (./dayPlace.ts), the
 * notice says so, in the words the server's own memory uses ("3 years ago
 * today, you were in Lisbon."), and then how many photographs there are:
 *
 *   dayPlaceBody({ year: 2019, name: "Japan" }, 14, <a day in 2026>)
 *     "7 years ago today, you were in Japan. 14 photographs from this day."
 *
 * Otherwise how many photographs, and the years they are from:
 *
 *   dayNoticeBody(14, [2016, 2019, 2023])
 *     "14 photographs from this day in 2016, 2019 and 2023."
 */
export function dayNoticeBody(total: number, years: readonly number[]): string {
  const list = [...new Set(years)].sort((a, b) => a - b).map(String);
  const what = photographs(total);
  if (list.length === 0) return `${what} from this day in other years.`;
  const when = list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  return `${what} from this day in ${when}.`;
}

/** Where the member was, how long ago from the notice's own day, and how many photographs the day holds. */
export function dayPlaceBody(place: { year: number; name: string }, total: number, day: Date): string {
  const ago = day.getFullYear() - place.year;
  const when = ago === 1 ? "1 year ago today" : `${ago} years ago today`;
  return `${when}, you were in ${place.name}. ${photographs(total)} from this day.`;
}

function photographs(total: number): string {
  return total === 1 ? "1 photograph" : `${total} photographs`;
}
