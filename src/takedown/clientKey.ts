import { createHmac } from "node:crypto";

/**
 * The connection code the removal form files with a request.
 *
 * The database files every request up to a ceiling; but it needs to tell
 * one sender sending fifty from fifty people sending one, so that a flood
 * is filed quietly instead of pushing the admins fifty times, and refused
 * past thirty a day from one connection. This is how it tells them apart
 * without ever holding an address.
 *
 * The visitor's address is cut to its network, a /24 for IPv4 and a /48
 * for IPv6, because one person's address moves within those, and then
 * signed with a secret that only this website holds (REMOVAL_CLIENT_SECRET).
 * The database sees 64 hex characters and nothing else: not the address,
 * not the network, not the secret. Someone holding the database cannot try
 * every network and match the code, because they do not have the secret.
 *
 * Pure: no environment, no network, no logging. Anything that is not an
 * address, or no secret, gives "", which the database files as no code.
 */
export function clientKey(address: string, secret: string): string {
  if (!secret) return "";
  const prefix = networkOf(address);
  if (!prefix) return "";
  return createHmac("sha256", secret).update(prefix).digest("hex");
}

/** `a.b.c.0/24` or `x:y:z::/48` for an address, or "" for anything else. Exported for its tests only. */
export function networkOf(address: string): string {
  let text = String(address ?? "").trim().toLowerCase();
  if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
  const zone = text.indexOf("%");
  if (zone > 0) text = text.slice(0, zone);
  if (!text) return "";

  const four = ipv4(text);
  if (four) return v4Network(four);

  const six = ipv6(text);
  if (!six) return "";
  // An IPv4 address carried in IPv6 (::ffff:a.b.c.d) is that IPv4 address.
  if (six.slice(0, 5).every((group) => group === 0) && six[5] === 0xffff) {
    return v4Network([six[6] >> 8, six[6] & 0xff, six[7] >> 8, six[7] & 0xff]);
  }
  return `${six[0].toString(16)}:${six[1].toString(16)}:${six[2].toString(16)}::/48`;
}

function v4Network(octets: number[]): string {
  return `${octets[0]}.${octets[1]}.${octets[2]}.0/24`;
}

/** Four octets, written plainly: no leading zeros, nothing over 255. */
function ipv4(text: string): number[] | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    octets.push(n);
  }
  return octets;
}

/** Eight 16-bit groups, with `::` expanded and an IPv4 tail read as the last two. */
function ipv6(text: string): number[] | null {
  if (!text.includes(":")) return null;
  let rest = text;
  const tail: number[] = [];
  const dotted = rest.match(/^(.*:)([0-9.]+)$/);
  if (dotted && dotted[2].includes(".")) {
    const four = ipv4(dotted[2]);
    if (!four) return null;
    tail.push((four[0] << 8) | four[1], (four[2] << 8) | four[3]);
    rest = dotted[1].endsWith("::") ? dotted[1] : dotted[1].slice(0, -1);
  }
  const want = 8 - tail.length;
  const halves = rest.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  let groups: string[];
  if (halves.length === 1) {
    if (head.length !== want) return null;
    groups = head;
  } else {
    const back = halves[1] ? halves[1].split(":") : [];
    // `::` stands for at least one group of zeros.
    const missing = want - head.length - back.length;
    if (missing < 1) return null;
    groups = [...head, ...Array<string>(missing).fill("0"), ...back];
  }
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return null;
  return [...groups.map((group) => parseInt(group, 16)), ...tail];
}
