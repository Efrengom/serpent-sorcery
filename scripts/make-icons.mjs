// Renders the app's home-screen icons from the game's own pixel sprites: the serpent coiled into
// a ring, wizard hat and all, on the night-purple of the menus. Writes PNGs to public/icons/.
//
//   node scripts/make-icons.mjs [out-dir]   (out-dir defaults to public/icons; another folder is for a preview)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'public', 'icons');

function findBrowser() {
  const local = process.env.LOCALAPPDATA ?? '';
  const candidates = [
    process.env.PLAYTEST_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    path.join(local, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('No Chrome/Edge found. Set PLAYTEST_BROWSER to a Chromium-based browser executable.');
  return found;
}

const server = await createServer({ root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), server: { port: 5197 }, logLevel: 'warn' });
await server.listen();
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ss-icon-')) });
const page = await browser.newPage();
await page.goto(server.resolvedUrls.local[0], { waitUntil: 'networkidle0' });

// [file, size, art pixels of padding around the 40-pixel coil]
const sizes = [
  ['icon-192.png', 192, 4],
  ['icon-512.png', 512, 4],
  // Maskable icons are cropped to a circle or squircle: keep the coil inside the middle 80%
  // (the background still fills the whole icon).
  ['icon-maskable-512.png', 512, 10],
  ['apple-touch-icon.png', 180, 4],
];
const images = await page.evaluate(async (sizes) => {
  const { bayer, blit } = await import('/src/game/pixel/bake.ts');
  const { segmentFill, segmentOutline, wizardHead } = await import('/src/game/pixel/sprites.ts');
  const { PX } = await import('/src/game/pixel/palette.ts');
  const { PIXEL_ART, SNAKE } = await import('/src/game/config.ts');
  const out = {};
  for (const [file, size, pad] of sizes) {
    const S = 40 + pad * 2;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const dot = (x, y, color, w = 1, h = 1) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x), Math.round(y), w, h);
    };
    // The background is laid out for the plain 48-pixel icon and scaled to fill this one, so a
    // maskable icon's wider margin is filled too; there, sparkles are pulled in from the corners
    // a circle crop would cut.
    const k = S / 48;
    const reach = pad > 4 ? S * 0.44 : Infinity;
    const place = (ox, oy) => {
      const d = Math.hypot(ox * k, oy * k);
      const f = d > reach ? reach / d : 1;
      return [ox * k * f, oy * k * f];
    };
    // The night-purple of the menus, glowing behind the coil and darkening to the corners, in
    // dithered steps as the game shades its floors.
    const GLOW = ['#341a63', '#29144f', '#1f103b', '#180c2d', '#110820'];
    const mx = S / 2;
    const my = S / 2 + 1;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const v = (Math.hypot(x + 0.5 - mx, y + 0.5 - my) / (S / 2)) * 3.3;
        dot(x, y, GLOW[Math.min(GLOW.length - 1, Math.floor(v) + (v % 1 > bayer(x, y) ? 1 : 0))]);
      }
    }
    // A rune circle round the coil, with eight runes on it.
    const ringR = 20.5 * k;
    for (let a = 0; a < Math.PI * 2; a += 0.02) dot(Math.floor(mx + Math.cos(a) * ringR), Math.floor(my + Math.sin(a) * ringR), PX.rune);
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * Math.PI * 2;
      const x = Math.floor(mx + Math.cos(a) * ringR);
      const y = Math.floor(my + Math.sin(a) * ringR);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) dot(x + dx, y + dy, PX.runeHi);
      dot(x, y, PX.purple3);
    }
    // Magic sparkles, as the game scatters along a strong serpent's body.
    const sparkle = (ox, oy, color, big) => {
      const [px, py] = place(ox, oy);
      const x = Math.round(mx + px);
      const y = Math.round(my + py);
      if (big) {
        dot(x - 2, y, color, 5, 1);
        dot(x, y - 2, color, 1, 5);
      } else {
        dot(x - 1, y, color, 3, 1);
        dot(x, y - 1, color, 1, 3);
      }
      dot(x, y, '#ffffff');
    };
    sparkle(17, -18, PX.sparkle, true);
    sparkle(-18, 17, PX.gold1, true);
    sparkle(19, 16, PX.sparkle, false);
    sparkle(-21, -11, PX.gold1, false);
    for (const [ox, oy, color] of [[22, 4, PX.sparkle], [-4, 22, PX.sparkle], [12, -21, PX.gold1], [-22, 5, PX.sparkle]]) {
      const [px, py] = place(ox, oy);
      dot(mx + px, my + py, color);
    }
    // The serpent: tail at the lower right, round clockwise, head at the upper right. Its body is
    // drawn as the game draws it (drawSerpentBody in draw.ts, segmentRadius in snake.ts): segments
    // at the game's spacing, thickest behind the head and tapering to the tail, every fourth one
    // (counted from the head) striped, all outlines first and then the fills, tail to head.
    const P = PIXEL_ART.worldPerPixel;
    const cx = S / 2;
    const cy = S / 2 + 1;
    const R = 12;
    const a0 = Math.PI * 0.1;
    const aHead = a0 + Math.PI * 1.55;
    const step = SNAKE.segmentSpacing / P / R;
    const n = Math.floor((aHead - a0) / step);
    const at = (a) => ({ x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R });
    const segs = Array.from({ length: n }, (_, i) => at(aHead - (i + 1) * step));
    const radius = (i) => {
      const t = n <= 1 ? 0 : i / (n - 1);
      return Math.max(2, Math.round((SNAKE.segmentRadiusMax + (SNAKE.segmentRadiusMin - SNAKE.segmentRadiusMax) * t * t) / P));
    };
    for (let i = n - 1; i >= 0; i--) blit(ctx, segmentOutline(radius(i)), segs[i].x, segs[i].y);
    for (let i = n - 1; i >= 0; i--) blit(ctx, segmentFill(radius(i), i % 4 === 1 ? 'stripe' : 'body'), segs[i].x, segs[i].y);
    const end = at(aHead);
    const head = { x: Math.round(end.x), y: Math.round(end.y) };
    const heading = aHead + Math.PI / 2;
    const dir = ((Math.round((heading / (Math.PI * 2)) * 16) % 16) + 16) % 16;
    blit(ctx, wizardHead('player', dir, 0, 'normal'), head.x, head.y);
    // Eyes as the game draws them (draw.ts): 2x2 whites, each with a dark pupil looking ahead.
    for (const side of [-1, 1]) {
      const a = heading + side * 0.62;
      const ex = Math.round(head.x + Math.cos(a) * 3.7) - 1;
      const ey = Math.round(head.y + Math.sin(a) * 3.7) - 1;
      ctx.fillStyle = PX.eye;
      ctx.fillRect(ex, ey, 2, 2);
      ctx.fillStyle = PX.ink;
      ctx.fillRect(ex + (Math.cos(heading) > 0.2 ? 1 : Math.cos(heading) < -0.2 ? 0 : side > 0 ? 1 : 0), ey + (Math.sin(heading) > 0 ? 1 : 0), 1, 1);
    }
    // The forked tongue, flicked out as the game shows it now and then (draw.ts).
    const HR = SNAKE.headRadius / P;
    const tc = Math.cos(heading);
    const ts = Math.sin(heading);
    for (let k = 0; k < 3; k++) dot(head.x + tc * (HR * 1.2 + 1 + k), head.y + ts * (HR * 1.2 + 1 + k), PX.tongue);
    const fx = head.x + tc * (HR * 1.2 + 4);
    const fy = head.y + ts * (HR * 1.2 + 4);
    dot(fx - ts, fy + tc, PX.tongue);
    dot(fx + ts, fy - tc, PX.tongue);
    const big = document.createElement('canvas');
    big.width = big.height = size;
    const g = big.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(c, 0, 0, size, size);
    out[file] = big.toDataURL('image/png').split(',')[1];
  }
  return out;
}, sizes);

fs.mkdirSync(OUT, { recursive: true });
for (const [file, b64] of Object.entries(images)) {
  fs.writeFileSync(path.join(OUT, file), Buffer.from(b64, 'base64'));
  console.log('wrote', path.relative(process.cwd(), path.join(OUT, file)));
}
await browser.close();
await server.close();
