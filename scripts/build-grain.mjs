#!/usr/bin/env node
/**
 * Draw the film grain Movie's player lays over the screen
 * (src/components/movie/Grain.tsx): assets/movie/grain.png, 160 × 160
 * specks of light and dark on a clear ground, tiled over the stage at a
 * low opacity.
 *
 * The specks come from a fixed seed (the prototype's own generator:
 * s = s · 16807 mod 2147483647, seed 7), so the file is the same every
 * time it is drawn. Written with node:zlib alone: no image library.
 *
 *   npm run build:grain
 *
 * The PNG is committed, so a checkout builds without running this.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const SIZE = 160;
/** Levels of strength a speck can have: few enough that the file stays small. */
const LEVELS = 8;

let s = 7;
function next() {
  s = (s * 16807) % 2147483647;
  return s;
}

// Grey and alpha, two bytes a pixel, each row led by its filter byte (0: none).
const raw = Buffer.alloc((SIZE * 2 + 1) * SIZE);
let at = 0;
for (let y = 0; y < SIZE; y++) {
  raw[at++] = 0;
  for (let x = 0; x < SIZE; x++) {
    const v = next() % 255;
    // Below the middle a dark speck, above it a light one; the further from the middle, the stronger.
    const light = v >= 128;
    const strength = Math.min(LEVELS - 1, Math.floor((Math.abs(v - 127.5) / 128) * LEVELS));
    raw[at++] = light ? 255 : 0;
    raw[at++] = Math.round((strength / (LEVELS - 1)) * 255);
  }
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const header = Buffer.alloc(13);
header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bit depth
header[9] = 4; // grey and alpha
header[10] = 0; // deflate
header[11] = 0; // adaptive filtering
header[12] = 0; // no interlace

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(`${root}assets/movie`, { recursive: true });
writeFileSync(`${root}assets/movie/grain.png`, png);
console.log(`assets/movie/grain.png: ${SIZE} × ${SIZE}, ${png.length} bytes`);
