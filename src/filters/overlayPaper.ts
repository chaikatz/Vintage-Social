/**
 * How much of the fade layer a paper colour gets. A `screen` layer lifts
 * every tone, where the bake lifts only the shadows, so a dark paper (the
 * teal under Drive-In) would wash the whole clip. Papers as light as every
 * film's before Drive-In (luma 0.6 and up) keep the full layer, unchanged;
 * darker ones get a share in proportion to their luma.
 */
export function darkPaper(color: readonly [number, number, number]): number {
  const luma = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2];
  return Math.min(1, luma / 0.6);
}
