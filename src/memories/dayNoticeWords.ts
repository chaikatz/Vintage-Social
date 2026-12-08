/**
 * What an On this day notice from this iPhone says: how many photographs,
 * and the years they are from. Nothing else: no place, no picture, and
 * nothing about any one photograph.
 *
 *   dayNoticeBody(14, [2016, 2019, 2023])
 *     "14 photographs from this day in 2016, 2019 and 2023."
 */
export function dayNoticeBody(total: number, years: readonly number[]): string {
  const list = [...new Set(years)].sort((a, b) => a - b).map(String);
  const what = total === 1 ? "1 photograph" : `${total} photographs`;
  if (list.length === 0) return `${what} from this day in other years.`;
  const when = list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  return `${what} from this day in ${when}.`;
}
