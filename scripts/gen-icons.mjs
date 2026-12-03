// Generates the placeholder PWA icon set (a wheel glyph) with zero dependencies.
// Usage: node scripts/gen-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const NAVY = [14, 42, 71];
const ORANGE = [245, 124, 0];
const ORANGE_L = [255, 183, 77];
const WHITE = [244, 247, 251];

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const png = (w, h, rgba) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

// colour of the glyph at unit coords (x,y); returns [r,g,b,a]
function sample(x, y, maskable) {
  // rounded-square background (full-bleed when maskable)
  if (!maskable) {
    const r = 0.22;
    const cx = Math.min(Math.max(x, r), 1 - r);
    const cy = Math.min(Math.max(y, r), 1 - r);
    if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return [0, 0, 0, 0];
  }
  const cx = 0.5;
  const cy = 0.55;
  const dx = x - cx;
  const dy = y - cy;
  const d = Math.hypot(dx, dy);
  // pointer (triangle pointing down onto the wheel)
  const py0 = 0.13;
  const py1 = 0.27;
  if (y >= py0 && y <= py1) {
    const half = 0.065 * (1 - (y - py0) / (py1 - py0));
    if (Math.abs(x - 0.5) <= half) return [...ORANGE_L, 255];
  }
  if (d <= 0.06) return [...NAVY, 255];
  if (d <= 0.085) return [...WHITE, 255];
  if (d <= 0.31) {
    let a = Math.atan2(dx, -dy);
    if (a < 0) a += Math.PI * 2;
    const seg = Math.floor((a / (Math.PI * 2)) * 8);
    return [...(seg % 2 === 0 ? ORANGE : WHITE), 255];
  }
  if (d <= 0.345) return [...WHITE, 255];
  return [...NAVY, 255];
}

function render(size, maskable) {
  const SS = 3;
  const buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = sample((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, maskable);
          r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
        }
      }
      const o = (py * size + px) * 4;
      if (a > 0) {
        buf[o] = Math.round(r / a);
        buf[o + 1] = Math.round(g / a);
        buf[o + 2] = Math.round(b / a);
        buf[o + 3] = Math.round(a / (SS * SS));
      }
    }
  }
  return png(size, size, buf);
}

mkdirSync('public/icons', { recursive: true });
for (const s of [72, 96, 128, 144, 152, 192, 384, 512]) {
  writeFileSync(`public/icons/icon-${s}x${s}.png`, render(s, false));
}
writeFileSync('public/icons/maskable-512x512.png', render(512, true));
writeFileSync('public/icons/maskable-192x192.png', render(192, true));
writeFileSync('public/icons/apple-touch-icon.png', render(180, true));

// favicon.ico with an embedded 48px PNG
const ico48 = render(48, false);
const head = Buffer.alloc(22);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
head[6] = 48; head[7] = 48; head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
head.writeUInt32LE(ico48.length, 14); head.writeUInt32LE(22, 18);
writeFileSync('public/favicon.ico', Buffer.concat([head, ico48]));
console.log('icons generated');
