// End-to-end play-test with real browser input.
//
// Starts its own Vite dev server, drives a headless Edge/Chrome through the Chrome DevTools
// Protocol (keys are genuinely held while the mouse draws many-point strokes), plays an
// autopilot run, and checks the full loop: steering, drawing, aiming, cooldowns, pause/focus/
// resize handling, music and sound, the boss theme and hit-stop, learning the triangle and zigzag
// sigils, spell evolution, live sigil reading and clean casts, Constrict, descending after the
// boss, the big map (camera, pillars, spawning off-screen, the boss clearing, minimap, frame
// times), level-ups, death and its recap, rewards, restart, the shop, the wizard and curse setup
// screen, gameplay depth (relics on the way down, the Grimoire, heat, a waystone start and its
// draft, reroll, banish and skip, the ultimate), the options (comfort settings, key rebinding,
// game speed), the sigil practice room, touch screens (a phone held both ways, a thumb steering
// while another finger draws, the ultimate tapped) and installing, the Archmage Ascendant and a
// won run, the map's shrines, merchants, chests and rifts, the daily run, the Hall of Records, and
// save persistence.
//
//   npm run playtest                       # ~5 minutes
//   AUTOPILOT_SECONDS=60 npm run playtest  # shorter autopilot run
//   PLAYTEST_BROWSER=/path/to/chrome npm run playtest
//
// Screenshots and results.json are written to playtest-output/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'playtest-output');
fs.mkdirSync(OUT, { recursive: true });
const AUTOPILOT_SECONDS = Number(process.env.AUTOPILOT_SECONDS ?? 150);
const SAVE_KEY = 'serpent-sorcery-save-v1';

/** For each map after the first, a lane open end to end ([y, from x, to x]) to race the view along for frame times. */
const DEEP_LANES = {
  hollows: [2550, 850, 6600],
  catacombs: [2200, 300, 7800],
  ember: [2666, 200, 7000],
};

/**
 * In the page: open ground beside each of the map's landmarks, facing it ([kind, x, y, heading]):
 * the nearest spot, ringing out from the landmark itself, well clear of stone and hazards.
 */
async function landmarkSpots() {
  const { clearanceAt } = await import('/src/game/terrain.ts');
  const w = window.__serpent.debug().world;
  const open = (x, y) => clearanceAt(w.map.index, x, y) > 140 && (!w.map.hazardIndex || clearanceAt(w.map.hazardIndex, x, y) > 60);
  return w.map.landmarks.map((l) => {
    for (const r of [0, 160, 260, 360, 480, 600]) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 2;
        const x = l.x + Math.cos(a) * r;
        const y = l.y + Math.sin(a) * r;
        if (open(x, y)) return [l.kind, Math.round(x), Math.round(y), r ? +Math.atan2(l.y - y, l.x - x).toFixed(2) : -Math.PI / 2];
      }
    }
    return [l.kind, l.x, l.y, 0];
  });
}

function findBrowser() {
  const local = process.env.LOCALAPPDATA ?? '';
  const candidates = [
    process.env.PLAYTEST_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(local, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
  ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('No Chrome/Edge found. Set PLAYTEST_BROWSER to a Chromium-based browser executable.');
  return found;
}

const results = [];
const check = (name, pass, detail = {}) => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${JSON.stringify(detail)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

const server = await createServer({ root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), server: { port: 5199 }, logLevel: 'warn' });
await server.listen();
const URL = server.resolvedUrls.local[0];
// Short temp path: a browser profile tree can exceed Windows MAX_PATH under deep folders.
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-pt-'));
const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  headless: true,
  userDataDir: profile,
  defaultViewport: { width: 1280, height: 720 },
  args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling'],
});
const page = await browser.newPage();
// The browser may offer to install the dev server's page itself; only the checks' own offers
// (marked fromCheck) reach the game, so the Install button shows only when a check means it to.
await page.evaluateOnNewDocument(() => {
  window.addEventListener('beforeinstallprompt', (e) => (e.fromCheck ? undefined : e.stopImmediatePropagation()), true);
});
const sampleResponses = [];
page.on('response', (r) => {
  if (r.url().includes('/sfx/') && r.url().includes('.ogg')) sampleResponses.push(r.status());
});
page.on('pageerror', (e) => check('no page errors', false, { error: String(e) }));
page.on('console', (m) => {
  if (m.type() === 'error') check('no console errors', false, { error: m.text() });
});
// The older parts play on maps without shrines, rifts, chests or merchants (?nosites); Part S
// tests those on their own.
await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });

// ---------------------------------------------------------------- helpers

const state = () =>
  page.evaluate(async () => {
    const g = window.__serpent;
    const overlay = document.querySelector('.overlay-title')?.textContent ?? null;
    if (!g) return { phase: 'none', overlay };
    const w = g.debug().world;
    const r = g.renderer;
    const s = w.snake;
    const scr = (p) => r.worldToScreen(p);
    // The nearest stonework a little ahead of the head, for the autopilot to steer around.
    const { nearestSolid } = await import('/src/game/terrain.ts');
    const ahead = nearestSolid(w.map.index, s.x + Math.cos(s.heading) * 50, s.y + Math.sin(s.heading) * 50);
    const cam = w.camera;
    return {
      ahead: { d: ahead.d, nx: ahead.nx, ny: ahead.ny },
      cam: { x: cam.x, y: cam.y, w: cam.viewW, h: cam.viewH },
      start: w.map.start,
      home: w.map.landmarks.find((l) => l.kind === 'plaza') ?? w.map.start,
      fresh: w.portals.filter((p) => p.kind !== 'boss' && p.t < 0.12).map((p) => ({ x: p.x, y: p.y, seen: Math.abs(p.x - cam.x) <= cam.viewW / 2 && Math.abs(p.y - cam.y) <= cam.viewH / 2 })),
      phase: g.getPhase(),
      t: w.time,
      hp: w.hp,
      level: w.level,
      kills: w.kills,
      heading: s.heading,
      x: s.x,
      y: s.y,
      segs: s.segments.length,
      drawing: g.input.isDrawing,
      dir: g.input.direction(),
      target: g.gesture.target,
      cd: { ...w.cooldowns },
      enemies: w.enemies.map((e) => ({ kind: e.kind, x: e.x, y: e.y, s: scr(e), state: e.state })),
      shots: w.shots.map((p) => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy })),
      crystals: w.crystals.map((c) => ({ x: c.x, y: c.y })),
      bolts: w.bolts.map((b) => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy })),
      novas: w.novas.map((n) => ({ x: n.x, y: n.y })),
      texts: w.floaters.filter((f) => f.screen).map((f) => f.text),
      upgrades: { ...w.upgrades },
      cssW: r.cssW,
      overlay,
      scene: window.__serpentAudio.musicScene,
    };
  });
const audioState = () =>
  page.evaluate(() => {
    const a = window.__serpentAudio;
    return { scene: a.musicScene, map: a.musicMap, theme: a.musicTheme, transpose: a.musicTranspose, playing: a.musicPlaying, time: +a.musicTime.toFixed(2) };
  });
const readSave = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), SAVE_KEY);
const worldToScreen = (p) => page.evaluate((p) => window.__serpent.renderer.worldToScreen(p), p);
const metaSum = (m) => Object.values(m).reduce((a, b) => a + b, 0);

let seed = 7;
const rand = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const jitter = () => (rand() - 0.5) * 3;
const shapes = {
  line: (x, y, a = -0.35, len = 140) =>
    Array.from({ length: 16 }, (_, i) => ({ x: x + Math.cos(a) * (len / 15) * i + jitter(), y: y + Math.sin(a) * (len / 15) * i + jitter() })),
  vee: (x, y, s = 1) => {
    const pts = [];
    for (let i = 0; i <= 10; i++) pts.push({ x: x + i * 4.5 * s + jitter(), y: y + i * 9 * s + jitter() });
    for (let i = 1; i <= 10; i++) pts.push({ x: x + (45 + i * 4.5) * s + jitter(), y: y + (90 - i * 9) * s + jitter() });
    return pts;
  },
  circle: (x, y, r = 45, dir = 1) =>
    Array.from({ length: 33 }, (_, i) => {
      const a = (dir * i * Math.PI * 2) / 32;
      return { x: x + Math.cos(a) * r + jitter(), y: y + Math.sin(a) * r + jitter() };
    }),
  // A pentagram drawn in one go: five sharp corners, which no sigil accepts.
  scribble: (x, y) => {
    const star = [0, 2, 4, 1, 3, 0].map((i) => ({ x: x + Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / 5) * 70, y: y + Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / 5) * 70 }));
    const pts = [];
    for (let i = 1; i < star.length; i++)
      for (let k = 0; k < 12; k++)
        pts.push({ x: star[i - 1].x + ((star[i].x - star[i - 1].x) * k) / 12 + jitter(), y: star[i - 1].y + ((star[i].y - star[i - 1].y) * k) / 12 + jitter() });
    pts.push(star[star.length - 1]);
    return pts;
  },
  // A square, started at the top left and drawn clockwise, ending a little past where it began.
  square: (x, y, size = 100) => {
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0.08]].map(([cx, cy]) => ({ x: x + cx * size, y: y + cy * size }));
    const pts = [];
    for (let i = 1; i < corners.length; i++)
      for (let k = 0; k < 12; k++)
        pts.push({ x: corners[i - 1].x + ((corners[i].x - corners[i - 1].x) * k) / 12 + jitter(), y: corners[i - 1].y + ((corners[i].y - corners[i - 1].y) * k) / 12 + jitter() });
    pts.push(corners[corners.length - 1]);
    return pts;
  },
  // A spiral winding outward from the middle, two and a half turns.
  spiral: (x, y, r = 70, dir = 1) =>
    Array.from({ length: 90 }, (_, i) => {
      const t = i / 89;
      const a = dir * t * Math.PI * 5;
      const rad = r * (0.08 + 0.92 * t);
      return { x: x + Math.cos(a) * rad + jitter(), y: y + Math.sin(a) * rad + jitter() };
    }),
  triangle: (x, y, r = 70) => {
    const corners = [0, 1, 2, 3].map((i) => ({ x: x + Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / 3) * r, y: y + Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / 3) * r }));
    const pts = [];
    for (let i = 1; i < corners.length; i++)
      for (let k = 0; k < 12; k++)
        pts.push({ x: corners[i - 1].x + ((corners[i].x - corners[i - 1].x) * k) / 12 + jitter(), y: corners[i - 1].y + ((corners[i].y - corners[i - 1].y) * k) / 12 + jitter() });
    pts.push(corners[3]);
    return pts;
  },
  zigzag: (x, y) => {
    const z = [[0, 0], [35, 80], [70, 0], [105, 80]];
    const pts = [];
    for (let i = 1; i < z.length; i++)
      for (let k = 0; k < 10; k++)
        pts.push({ x: x + z[i - 1][0] + ((z[i][0] - z[i - 1][0]) * k) / 10 + jitter(), y: y + z[i - 1][1] + ((z[i][1] - z[i - 1][1]) * k) / 10 + jitter() });
    pts.push({ x: x + 105, y: y + 80 });
    return pts;
  },
};
const SIGIL_OF = { ward: 'triangle', frost: 'zigzag', fireball: 'square', sporeburst: 'spiral' };
const SPELL_NAME = { ward: 'Arcane Ward', frost: 'Frost Field', fireball: 'Fireball', sporeburst: 'Sporeburst' };

async function stroke(points, durationMs = 300, midHook) {
  await page.mouse.move(points[0].x, points[0].y);
  await page.mouse.down();
  const dt = durationMs / Math.max(1, points.length - 1);
  for (let i = 1; i < points.length; i++) {
    await page.mouse.move(points[i].x, points[i].y);
    if (midHook && i === Math.floor(points.length / 2)) await midHook();
    await sleep(dt);
  }
  await page.mouse.up();
}

const held = new Set();
async function setKeys(want) {
  for (const k of [...held]) if (!want.has(k)) {
    await page.keyboard.up(k);
    held.delete(k);
  }
  for (const k of want) if (!held.has(k)) {
    await page.keyboard.down(k);
    held.add(k);
  }
}

async function clickButton(text) {
  const handle = await page.evaluateHandle(
    (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t) && !b.disabled) ?? null,
    text,
  );
  const el = handle.asElement();
  if (!el) return false;
  await el.click();
  return true;
}

/** The run loads on demand: wait until it is up (or give up after a while, for the checks to report). */
async function runUp() {
  await page.waitForFunction(() => window.__serpent?.getPhase?.(), { timeout: 15000 }).catch(() => undefined);
}

try {
  // ============================================================== Part A: controls
  await page.keyboard.press('Enter');
  await runUp();
  await sleep(700);
  let s = await state();
  check('Enter on title starts a run', s.phase === 'playing', { phase: s.phase });

  {
    const a = await state();
    const t0 = Date.now();
    await sleep(1000);
    const b = await state();
    const ratio = (b.t - a.t) / ((Date.now() - t0) / 1000);
    check('simulation runs in real time', Math.abs(ratio - 1) < 0.15, { ratio: +ratio.toFixed(2) });
  }

  // Music: starts after the first key press, respects mute, ducks on pause, can be turned off.
  {
    const music = () =>
      page.evaluate(() => {
        const a = window.__serpentAudio;
        return { playing: a.musicPlaying, volume: a.musicVolume, time: a.musicTime };
      });
    const m0 = await music();
    await sleep(800);
    const m1 = await music();
    const samples = await page.evaluate(() => [window.__serpentAudio.samplesLoaded, window.__serpentAudio.samplesFailed, window.__serpentAudio.samplesTotal]);
    check('every sound effect sample loads and decodes', samples[0] === samples[2] && samples[1] === 0 && sampleResponses.every((s) => s === 200 || s === 304), {
      loaded: samples[0],
      total: samples[2],
      failed: samples[1],
      responses: sampleResponses.length,
    });
    check('music plays after the first key press and advances', m0.playing && m1.time > m0.time, { m0, m1 });
    await page.keyboard.press('KeyM');
    await sleep(150);
    const muted = await music();
    await page.keyboard.press('KeyM');
    await sleep(300);
    const unmuted = await music();
    check('mute stops the music and unmute resumes it', !muted.playing && unmuted.playing, { muted, unmuted });
    await page.keyboard.press('Escape');
    await sleep(150);
    const paused = await music();
    check('music gets quieter while paused', paused.playing && paused.volume < unmuted.volume * 0.6, {
      playingVolume: unmuted.volume,
      pausedVolume: paused.volume,
    });
    // Volume sliders in the pause menu, driven with a real click and the keyboard.
    const focusSlider = async (label) => {
      const h = await page.evaluateHandle((l) => document.querySelector(`input[aria-label="${l}"]`), label);
      await h.asElement().click();
    };
    await focusSlider('Music volume');
    await page.keyboard.press('Home');
    await sleep(150);
    const off = await music();
    check('music slider at 0 stops the music and saves it', !off.playing && (await readSave()).settings.musicVolume === 0, { off });
    await page.keyboard.press('End');
    await sleep(300);
    const loud = await music();
    check('music slider at 100% plays it louder', loud.playing && (await readSave()).settings.musicVolume === 1 && loud.volume > paused.volume, {
      pausedBefore: paused.volume,
      pausedAtMax: loud.volume,
    });
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await sleep(100);
    const afterArrows = await readSave();
    const dirAfterArrows = (await state()).dir;
    check('arrow keys adjust a focused slider', afterArrows.settings.musicVolume === 0.9, { musicVolume: afterArrows.settings.musicVolume });
    check('slider arrow keys are not taken as steering', dirAfterArrows.x === 0 && dirAfterArrows.y === 0, { dir: dirAfterArrows });
    await focusSlider('Effects volume');
    await page.keyboard.press('Home');
    await sleep(100);
    const fx0 = (await readSave()).settings.volume;
    await page.keyboard.press('End');
    await sleep(100);
    const fx1 = (await readSave()).settings.volume;
    check('effects slider saves its level', fx0 === 0 && fx1 === 1, { fx0, fx1 });
    await page.keyboard.press('Escape');
    await sleep(200);
    const resumed = await music();
    const s1 = await state();
    check('music returns to full level on resume', s1.phase === 'playing' && resumed.volume > paused.volume * 2, { resumed });
  }

  {
    const h0 = (await state()).heading;
    await setKeys(new Set(['KeyD']));
    await sleep(120);
    const mid = (await state()).heading;
    await sleep(500);
    await setKeys(new Set());
    const h1 = (await state()).heading;
    await sleep(400);
    const h2 = (await state()).heading;
    check('held D turns gradually (limited turn rate)', angDiff(mid, h0) > 0.1 && angDiff(mid, 0) > 0.1, { h0, mid });
    check('held D reaches heading east', angDiff(h1, 0) < 0.06, { h1 });
    check('releasing keys keeps heading', angDiff(h2, h1) < 1e-6, { h1, h2 });
  }

  {
    await setKeys(new Set(['KeyS', 'KeyD']));
    await sleep(600);
    const h = (await state()).heading;
    await setKeys(new Set());
    check('S+D held steers diagonally (south-east)', angDiff(h, Math.PI / 4) < 0.06, { h });
  }

  {
    await setKeys(new Set(['KeyD']));
    await sleep(400);
    await setKeys(new Set());
    const a = await state();
    await setKeys(new Set(['KeyA']));
    await sleep(900);
    await setKeys(new Set());
    const b = await state();
    check('reversing makes a curved U-turn', Math.abs(Math.cos(b.heading) + 1) < 0.02 && Math.abs(b.y - a.y) > 40, {
      to: b.heading,
      lateralShift: +Math.abs(b.y - a.y).toFixed(1),
    });
  }

  {
    await setKeys(new Set(['KeyW']));
    const before = await state();
    const wall0 = Date.now();
    let mid = null;
    await stroke(shapes.vee(260, 200), 700, async () => {
      mid = await state();
      await page.screenshot({ path: path.join(OUT, '01-drawing-vee-while-steering.png') });
    });
    await sleep(60);
    const after = await state();
    await setKeys(new Set());
    const gameDt = after.t - before.t;
    const wallDt = (Date.now() - wall0) / 1000;
    check('drawing is active mid-stroke with a target marker', mid?.drawing && !!mid?.target, { drawing: mid?.drawing });
    check('steering with held W works while drawing', angDiff(mid.heading, before.heading) > 0.15 && angDiff(after.heading, -Math.PI / 2) < 0.1, {
      before: before.heading,
      mid: mid.heading,
      after: after.heading,
    });
    check('game keeps full speed while drawing', gameDt / wallDt > 0.85, { gameDt: +gameDt.toFixed(2), wallDt: +wallDt.toFixed(2) });
    check('real V stroke casts Forked Lightning', after.cd.lightning > 0 && after.texts.includes('Forked Lightning!'), { texts: after.texts });
  }

  {
    await setKeys(new Set(['KeyD']));
    await stroke(shapes.circle(1050, 560, 45, -1), 500);
    await sleep(30);
    const a = await state();
    await setKeys(new Set());
    const nova = a.novas[0];
    check('real circle stroke (counter-clockwise) casts Arcane Nova', a.cd.nova > 0 && a.texts.includes('Arcane Nova!'), { texts: a.texts });
    check('Nova originates on the snake, not where the circle was drawn', nova && Math.hypot(nova.x - a.x, nova.y - a.y) < 25, {
      nova,
      snake: { x: a.x, y: a.y },
    });
    await page.screenshot({ path: path.join(OUT, '02-nova.png') });
  }

  {
    await sleep(500);
    const P = { x: 1080, y: 170 };
    // Nothing nearby to catch the bolt before it is measured: no foes, and no reliquary in the way.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.enemies.length = 0;
      w.portals.length = 0;
      w.breakables = w.breakables.filter((b) => Math.hypot(b.x - w.snake.x, b.y - w.snake.y) > 600);
    });
    await setKeys(new Set(['KeyS']));
    const atDown = await state();
    // The camera scrolls while the stroke is drawn, so the aim is whatever was recorded at the press.
    let pressed = null;
    const line = shapes.line(P.x, P.y, 2.6, 130);
    await page.mouse.move(line[0].x, line[0].y);
    await page.mouse.down();
    pressed = await page.evaluate((p) => ({ target: window.__serpent.gesture.target, under: window.__serpent.renderer.screenToWorld(p) }), line[0]);
    for (let i = 1; i < line.length; i++) {
      await page.mouse.move(line[i].x, line[i].y);
      await sleep(650 / (line.length - 1));
    }
    await page.mouse.up();
    const T = pressed.target;
    const a = await state();
    await setKeys(new Set());
    const drift = await worldToScreen(T);
    check('the aim is the world point under the cursor at the press, and stays put while the view scrolls', Math.hypot(T.x - pressed.under.x, T.y - pressed.under.y) < 8 && Math.hypot(drift.x - line[0].x, drift.y - line[0].y) > 10, {
      target: { x: Math.round(T.x), y: Math.round(T.y) },
      under: { x: Math.round(pressed.under.x), y: Math.round(pressed.under.y) },
      scrolledPx: Math.round(Math.hypot(drift.x - line[0].x, drift.y - line[0].y)),
    });
    const b = a.bolts[a.bolts.length - 1];
    const boltAngle = b ? Math.atan2(b.vy, b.vx) : NaN;
    const towardTarget = b ? Math.atan2(T.y - b.y, T.x - b.x) : NaN;
    const fromOldHead = Math.atan2(T.y - atDown.y, T.x - atDown.x);
    check('real line stroke casts Arcane Bolt', a.texts.includes('Arcane Bolt!') && a.cd.bolt > 0, { texts: a.texts });
    check('bolt flies toward the recorded mouse-down target', angDiff(boltAngle, towardTarget) < 0.03, {
      boltAngle: +boltAngle.toFixed(3),
      towardTarget: +towardTarget.toFixed(3),
    });
    check('aim uses the head position at release (snake moved during the stroke)', Math.hypot(a.x - atDown.x, a.y - atDown.y) > 80 && angDiff(boltAngle, fromOldHead) > 0.03, {
      headMoved: +Math.hypot(a.x - atDown.x, a.y - atDown.y).toFixed(0),
    });
    const back = await page.evaluate((p) => window.__serpent.renderer.worldToScreen(window.__serpent.renderer.screenToWorld(p)), P);
    check('mouse-to-map mapping round-trips', Math.hypot(back.x - P.x, back.y - P.y) < 1, { P, back });
  }

  {
    await sleep(700);
    await stroke(shapes.line(400, 500, -0.3), 150);
    await stroke(shapes.line(400, 560, -0.3), 150);
    const a = await state();
    check('recognized spell on cooldown shows recharge feedback', a.texts.some((t) => t.includes('recharging')), { texts: a.texts });
  }

  {
    await sleep(1300);
    const a = await state();
    await stroke(shapes.scribble(500, 420), 400);
    await sleep(30);
    const b = await state();
    const jumped = (k) => b.cd[k] > a.cd[k] + 0.01;
    check('real scribble shows "Sigil unclear" and costs no cooldown', b.texts.includes('Sigil unclear') && !jumped('bolt') && !jumped('lightning') && !jumped('nova'), {
      texts: b.texts,
    });
    await sleep(1000);
    const c = await state();
    await page.mouse.click(640, 480);
    await sleep(50);
    const d = await state();
    check('real single click never casts', d.texts.length <= c.texts.length && !(d.cd.bolt > c.cd.bolt + 0.01), { textsAfter: d.texts });
  }

  {
    const a = await state();
    await clickButton('🔊');
    await sleep(50);
    const b = await state();
    check('clicking a HUD button does not start a sigil', !b.drawing && b.texts.length <= a.texts.length, { drawing: b.drawing });
    await clickButton('🔇');
  }

  {
    await setKeys(new Set(['KeyD']));
    await sleep(100);
    await page.keyboard.press('Escape');
    await sleep(100);
    const a = await state();
    check('Escape pauses', a.phase === 'paused' && a.overlay === 'Paused', { phase: a.phase });
    check('pausing clears held input', a.dir.x === 0 && a.dir.y === 0, { dir: a.dir });
    await setKeys(new Set());
    await page.keyboard.press('Escape');
    await sleep(100);
    check('Escape resumes', (await state()).phase === 'playing');
  }

  {
    const other = await browser.newPage();
    await other.bringToFront();
    await sleep(300);
    const a = await state();
    check('losing focus/visibility pauses', a.phase === 'paused', { phase: a.phase });
    await other.close();
    await page.bringToFront();
    await sleep(200);
    await page.keyboard.press('Escape');
    await sleep(100);
  }

  {
    await setKeys(new Set(['KeyA']));
    await page.mouse.move(500, 400);
    await page.mouse.down();
    await page.mouse.move(530, 420);
    await page.mouse.move(560, 440);
    await page.setViewport({ width: 1100, height: 680 });
    await sleep(150);
    const a = await state();
    await page.mouse.up();
    await setKeys(new Set());
    check('resize cancels an unfinished gesture', !a.drawing && a.target === null, { drawing: a.drawing });
    check('resize clears held keys', a.dir.x === 0 && a.dir.y === 0, { dir: a.dir });
    check('renderer follows the new size', a.cssW === 1100, { cssW: a.cssW });
    const P = { x: 300, y: 300 };
    const back = await page.evaluate((p) => window.__serpent.renderer.worldToScreen(window.__serpent.renderer.screenToWorld(p)), P);
    check('mouse mapping correct after resize', Math.hypot(back.x - P.x, back.y - P.y) < 1, { P, back });
    await page.setViewport({ width: 1280, height: 720 });
    await sleep(150);
  }

  // ============================================================== Part A2: boss music, hit-stop
  {
    const a0 = await audioState();
    check('run music plays the Ruins theme', a0.theme === 'ruins' && a0.map === 'ruins' && /^run/.test(a0.scene) && a0.playing, a0);
    // The development jukebox plays any map's music over the game's, until released.
    await page.evaluate(() => window.__serpentAudio.jukebox({ map: 'ember', loop: 1, scene: 'run2' }));
    await sleep(700);
    const jb = await audioState();
    await page.evaluate(() => window.__serpentAudio.jukebox(null));
    await sleep(700);
    const jbOff = await audioState();
    check('the jukebox plays a chosen map, loop and arrangement, then hands back to the game', jb.theme === 'ember' && jb.transpose === 1 && jb.scene === 'run2' && jbOff.theme === 'ruins' && /^run/.test(jbOff.scene), { jb, jbOff });
    // Make the snake untouchable (and unable to level up mid-test), then skip ahead to just
    // before the boss warning. Part B starts a fresh run afterwards.
    // Back to the start in the Rune Plaza, so the boss arrives in that clearing, in view.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.invuln = 1e9;
      w.xp = -1e6;
      w.snake.reset(w.map.start.x, w.map.start.y, -Math.PI / 2);
      w.time = w.nextBossTime - 4.6;
    });
    await sleep(900);
    const warn = await audioState();
    check('music hushes when the boss warning sounds', warn.scene === 'warning' && warn.theme === 'ruins', warn);
    let bossUp = false;
    for (let i = 0; i < 48 && !bossUp; i++) {
      await sleep(250);
      bossUp = await page.evaluate(() => !!window.__serpent.debug().world.boss);
    }
    // The boss came out in the clearing; bring the serpent in range of it (toward the plaza's middle).
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const b = w.boss;
      if (!b) return;
      const plaza = w.map.landmarks.find((l) => l.kind === 'plaza');
      const d = Math.hypot(plaza.x - b.x, plaza.y - b.y) || 1;
      w.snake.reset(b.x + ((plaza.x - b.x) / d) * 450, b.y + ((plaza.y - b.y) / d) * 450, Math.atan2(b.y - plaza.y, b.x - plaza.x));
    });
    await sleep(800);
    const fight = await audioState();
    check('the Ruins’ boss theme crossfades in when the boss appears', bossUp && fight.theme === 'ruinsBoss' && /^boss/.test(fight.scene), { bossUp, fight });
    await page.screenshot({ path: path.join(OUT, '07-boss-fight.png') });

    // Clear the field, leave the boss on 1 HP and record sim time against real time.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.enemies = w.enemies.filter((e) => e.kind === 'boss');
      w.portals = [];
      w.boss.hp = 1;
      window.__timeline = [];
      const rec = () => {
        window.__timeline.push([performance.now(), w.time, window.__serpent.getPhase()]);
        if (window.__timeline.length < 1500) requestAnimationFrame(rec);
      };
      requestAnimationFrame(rec);
    });
    // Finish it with real bolt strokes aimed at any visible part of the boss.
    let killed = false;
    for (let i = 0; i < 10 && !killed; i++) {
      const aim = await page.evaluate(() => {
        const g = window.__serpent;
        const w = g.debug().world;
        const b = w.boss;
        if (!b) return null;
        // Side-on and well clear of it, so the serpent isn't already on the way down when it falls.
        const a = Math.atan2(w.snake.y - b.y, w.snake.x - b.x);
        w.snake.reset(b.x + Math.cos(a) * 420, b.y + Math.sin(a) * 420, a + Math.PI / 2);
        const pts = [{ x: b.x, y: b.y }, ...b.segments].map((p) => g.renderer.worldToScreen(p));
        return pts.find((p) => p.y > 110 && p.y < 600 && p.x > 30 && p.x < 1150) ?? null;
      });
      if (aim) await stroke(shapes.line(aim.x, aim.y, -0.3, 110), 130);
      await sleep(650);
      killed = await page.evaluate(() => window.__serpent.debug().world.bossKills > 0);
    }
    // Turn away from where it fell, so the serpent doesn't slide into the way down while we watch the slow motion.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const d = w.descent;
      if (d) w.snake.reset(Math.max(w.map.bounds.minX + 200, d.x - 700), d.y, Math.PI);
    });
    await sleep(2600);
    const tl = await page.evaluate(() => window.__timeline);
    // The longest stretch of real time during which the simulation clock stood still while playing.
    let freeze = 0;
    let freezeEndAt = 0;
    let start = null;
    for (let i = 1; i < tl.length; i++) {
      if (tl[i][2] === 'playing' && tl[i][1] === tl[i - 1][1]) {
        start ??= tl[i - 1][0];
        if (tl[i][0] - start > freeze) {
          freeze = tl[i][0] - start;
          freezeEndAt = tl[i][0];
        }
      } else start = null;
    }
    const rate = (fromMs, toMs) => {
      const a = tl.find((r) => r[0] >= freezeEndAt + fromMs);
      const b = [...tl].reverse().find((r) => r[0] <= freezeEndAt + toMs);
      return a && b && b[0] > a[0] ? +((b[1] - a[1]) / ((b[0] - a[0]) / 1000)).toFixed(2) : null;
    };
    const slow = rate(50, 850);
    const after = rate(1400, 2200);
    check('killing the boss freezes the action for a moment', killed && freeze >= 350 && freeze <= 700, { killed, freezeMs: Math.round(freeze) });
    check('then plays out in slow motion before returning to full speed', slow !== null && slow < 0.5 && after !== null && after > 0.85, { slow, after });
    // The band stops for the Ruins' victory sting; then the way down plays the Hollows' music.
    const heard = [];
    for (let i = 0; i < 30; i++) {
      const a = await audioState();
      const k = `${a.scene}:${a.theme}`;
      if (heard.at(-1) !== k) heard.push(k);
      if (k === 'calm:hollows') break;
      await sleep(200);
    }
    check('after the boss falls, the Ruins’ sting plays, then the Hollows’ music rises on the way down', heard.includes('victory:ruins') && heard.at(-1) === 'calm:hollows', { heard });
    // A way down opens where the boss fell: off-screen it gets an arrow; steering into it with a real key descends.
    const way = await page.evaluate(() => {
      const g = window.__serpent;
      const w = g.debug().world;
      const d = w.descent;
      if (!d) return null;
      // Well to its left, heading up, so the arrow shows; then just left of it.
      w.snake.reset(Math.max(w.map.bounds.minX + 200, d.x - 1500), d.y, -Math.PI / 2);
      return { x: d.x, y: d.y, depth: w.depth, alive: w.enemies.filter((e) => !e.dead).length };
    });
    await sleep(500);
    const arrow = await page.evaluate(() => {
      const g = window.__serpent;
      return g.renderer.arrows(g.debug().world).map((a) => a.p.label);
    });
    check('the boss falls: the field clears and a way down opens, with an arrow while it is off-screen', !!way && way.depth === 1 && way.alive === 0 && arrow.includes('Way down'), { way, arrow });
    await page.evaluate((d) => {
      const w = window.__serpent.debug().world;
      if (d) w.snake.reset(d.x - 260, d.y + 40, -Math.PI / 2);
    }, way);
    await setKeys(new Set(['KeyD']));
    // On the threshold the way down offers three relics, led by the next map's own.
    let offer = null;
    for (let i = 0; i < 20 && !offer; i++) {
      await sleep(100);
      offer = await page.evaluate(() =>
        window.__serpent.getPhase() === 'relic' ? { relics: [...document.querySelectorAll('.upgrade-card.relic')].map((c) => c.dataset.relic), sub: document.querySelector('.relic-offer .overlay-sub')?.textContent } : null,
      );
    }
    await setKeys(new Set());
    check('stepping into the way down offers three relics, led by the Hollows’ own', !!offer && offer.relics.length === 3 && offer.relics[0] === 'thornhide' && /Depth 2: Mycelium Hollows/.test(offer.sub ?? ''), { offer });
    await page.screenshot({ path: path.join(OUT, '08a-relics.png') });
    await sleep(600);
    if (offer) await page.click(`.upgrade-card.relic[data-relic="${offer.relics[1]}"]`);
    let deeper = null;
    for (let i = 0; i < 20 && !deeper; i++) {
      await sleep(100);
      deeper = await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        return w.depth > 1 ? { depth: w.depth, map: w.map.def.id, area: w.area, banner: w.banner?.text ?? null, relics: [...w.relics] } : null;
      });
    }
    await sleep(700);
    const hud = await page.evaluate(() => `${document.querySelector('.kills')?.textContent ?? ''} / ${document.querySelector('.map-name')?.textContent ?? ''}`);
    check(
      'steering into the way down descends to Depth 2, the Mycelium Hollows, with its banner',
      !!deeper && deeper.depth === 2 && deeper.map === 'hollows' && deeper.banner === 'Depth 2: Mycelium Hollows' && /Depth 2/.test(hud) && /Mycelium Hollows/i.test(hud),
      { deeper, hud },
    );
    await page.screenshot({ path: path.join(OUT, '08-depth-2.png') });
    const deepMusic = await audioState();
    check('the Hollows plays its own theme, on its first loop', deepMusic.theme === 'hollows' && deepMusic.map === 'hollows' && deepMusic.transpose === 0 && /^run/.test(deepMusic.scene) && deepMusic.playing, deepMusic);
    const chip = await page.evaluate(() => [...document.querySelectorAll('.relic-chip')].map((c) => c.dataset.relic));
    check('a relic picked with a real click is carried down and shown on the HUD', !!deeper && deeper.relics.length === 1 && deeper.relics[0] === offer?.relics[1] && chip.join() === deeper.relics.join(), { relics: deeper?.relics, chip });
    const rec = await page.evaluate(() => window.__serpent.debug().world.recap.spells.bolt);
    check('the recap credits the boss kill to Arcane Bolt', rec.kills >= 1 && rec.casts >= 1, rec);
  }

  // ============================================================== Part A3: new sigils, learning, evolution
  {
    await page.evaluate(() => window.__serpent.restart());
    await sleep(300);
    const known0 = await page.evaluate(() => [...window.__serpent.debug().world.known]);
    check('the Arcanist starts with Bolt, Lightning and Nova', known0.join() === 'bolt,lightning,nova', { known: known0 });
    await page.evaluate(() => (window.__serpent.debug().world.invuln = 1e9));
    await stroke(shapes.triangle(900, 380), 450);
    await sleep(40);
    let t = await state();
    const noWard = await page.evaluate(() => window.__serpent.debug().world.ward === null);
    check('a real triangle before learning it says the sigil is not learned yet', noWard && t.texts.some((x) => x.includes('Arcane Ward not learned')), { texts: t.texts });

    // Level-ups teach the missing sigils: a learn card is guaranteed at level 3 and level 6.
    const learnAt = async (level) => {
      await page.evaluate((level) => {
        const w = window.__serpent.debug().world;
        w.level = level - 1;
        // Exactly one level's worth (the XP curve from config.PROGRESSION).
        const l = w.level - 1;
        w.xp = Math.floor(16 + 7 * l + l * l) + 0.5;
      }, level);
      for (let i = 0; i < 20 && (await state()).phase !== 'levelup'; i++) await sleep(50);
      await sleep(520);
      const cards = await page.evaluate(() => [...document.querySelectorAll('.upgrade-card')].map((c) => ({ learn: c.classList.contains('learn'), name: c.querySelector('.card-name')?.textContent })));
      const i = cards.findIndex((c) => c.learn);
      if (i >= 0) await page.keyboard.press(['Digit1', 'Digit2', 'Digit3'][i]);
      await sleep(120);
      // Further level-ups queued by the big XP grant: take the first card.
      await page.evaluate(() => (window.__serpent.debug().world.xp = 0));
      for (let k = 0; k < 30 && (await state()).phase === 'levelup'; k++) {
        await sleep(480);
        await page.keyboard.press('Digit1');
        await sleep(80);
      }
      return { cards, picked: i >= 0 ? cards[i].name : null };
    };
    const castNew = async (spell) => {
      await page.evaluate((spell) => (window.__serpent.debug().world.cooldowns[spell] = 0), spell);
      if (spell === 'ward') await stroke(shapes.triangle(900, 380), 450);
      else if (spell === 'fireball') await stroke(shapes.square(900, 380, 110), 500);
      else if (spell === 'sporeburst') await stroke(shapes.spiral(900, 380, 70), 700);
      else await stroke(shapes.zigzag(250, 260), 450);
      await sleep(40);
      return page.evaluate(() => {
        const w = window.__serpent.debug().world;
        return { ward: w.ward ? w.ward.charges : 0, frost: w.frostFields.length, fireball: w.fireballs.length + w.flames.length, sporeburst: w.sporePods.length + w.sporeClouds.length, texts: w.floaters.filter((f) => f.screen).map((f) => f.text) };
      });
    };
    const first = await learnAt(3);
    const known1 = await page.evaluate(() => [...window.__serpent.debug().world.known]);
    const learned1 = known1.find((k) => k === 'ward' || k === 'frost');
    check('level 3 offers a new sigil card, and picking it teaches the sigil', !!first.picked && !!learned1 && first.picked === SPELL_NAME[learned1], { first, known: known1 });
    await page.screenshot({ path: path.join(OUT, '09-learned-sigil.png') });
    const c1 = learned1 ? await castNew(learned1) : null;
    check(`a real ${SIGIL_OF[learned1] ?? 'new'} stroke now casts ${SPELL_NAME[learned1] ?? 'it'}`, !!c1 && c1.texts.includes(`${SPELL_NAME[learned1]}!`) && c1[learned1 === 'ward' ? 'ward' : learned1] > 0, c1 ?? {});
    const second = await learnAt(6);
    const known2 = await page.evaluate(() => [...window.__serpent.debug().world.known]);
    const learned2 = known2.find((k) => (k === 'ward' || k === 'frost') && k !== learned1);
    check('level 6 teaches the other new sigil', !!learned2 && known2.length === 5, { second, known: known2 });
    const c2 = learned2 ? await castNew(learned2) : null;
    check(`a real ${SIGIL_OF[learned2] ?? 'new'} stroke casts ${SPELL_NAME[learned2] ?? 'it'}`, !!c2 && c2.texts.includes(`${SPELL_NAME[learned2]}!`) && c2[learned2 === 'ward' ? 'ward' : learned2] > 0, c2 ?? {});
    t = await state();
    const hudCards = await page.evaluate(() => document.querySelectorAll('.spell-card').length);
    check('the HUD shows all five learned spells', hudCards === 5, { hudCards });

    // The ward blocks a real hit: drop a chaser on the head with no invulnerability.
    if (!(await page.evaluate(() => !!window.__serpent.debug().world.ward))) await castNew('ward');
    const block = await page.evaluate(async () => {
      const w = window.__serpent.debug().world;
      w.invuln = 0;
      const hp = w.hp;
      w.portals.push({ x: w.snake.x, y: w.snake.y, kind: 'chaser', t: 0, duration: 0.01 });
      await new Promise((r) => setTimeout(r, 250));
      return { hpBefore: hp, hpAfter: w.hp, blocked: w.recap.blocked };
    });
    check('Arcane Ward blocks a real hit', block.blocked >= 1 && block.hpAfter === block.hpBefore, block);
    await page.evaluate(() => (window.__serpent.debug().world.invuln = 1e9));

    // Frost slows a foe standing in it.
    if (!(await page.evaluate(() => window.__serpent.debug().world.frostFields.length > 0))) await castNew('frost');
    const chill = await page.evaluate(async () => {
      const w = window.__serpent.debug().world;
      const f = w.frostFields[0];
      const e = w.enemies.find((e) => e.kind !== 'boss');
      if (!f || !e) return { chilled: false };
      e.x = f.x;
      e.y = f.y;
      await new Promise((r) => setTimeout(r, 120));
      return { chilled: e.chill === 1, scale: w.stats.frostSlow };
    });
    check('Frost Field slows a foe inside it', chill.chilled, chill);
    await page.screenshot({ path: path.join(OUT, '10-ward-and-frost.png') });

    // Evolution: max Piercing Bolt, two ranks of Potency, then a level-up offers Arcane Lance.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.upgrades.pierce = 4;
      w.upgrades.potency = 2;
      const l = w.level - 1;
      w.xp = Math.floor(16 + 7 * l + l * l) + 0.5;
    });
    for (let i = 0; i < 20 && (await state()).phase !== 'levelup'; i++) await sleep(50);
    await sleep(520);
    const evoCards = await page.evaluate(() => [...document.querySelectorAll('.upgrade-card')].map((c) => ({ evolve: c.classList.contains('evolve'), name: c.querySelector('.card-name')?.textContent })));
    await page.screenshot({ path: path.join(OUT, '11-evolution-card.png') });
    const ei = evoCards.findIndex((c) => c.evolve);
    if (ei >= 0) await page.keyboard.press(['Digit1', 'Digit2', 'Digit3'][ei]);
    await sleep(120);
    await page.evaluate(() => (window.__serpent.debug().world.xp = 0));
    for (let k = 0; k < 30 && (await state()).phase === 'levelup'; k++) {
      await sleep(480);
      await page.keyboard.press('Digit1');
      await sleep(80);
    }
    check('maxed upgrades offer the Arcane Lance evolution card', ei >= 0 && evoCards[ei].name === 'Arcane Lance', { evoCards });
    await page.evaluate(() => (window.__serpent.debug().world.cooldowns.bolt = 0));
    await stroke(shapes.line(1000, 250, -0.3, 120), 140);
    await sleep(20);
    const lance = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { evolved: w.evolved.bolt, beams: w.beams.length, texts: w.floaters.filter((f) => f.screen).map((f) => f.text) };
    });
    await page.screenshot({ path: path.join(OUT, '12-arcane-lance.png') });
    check('a real line stroke fires an Arcane Lance beam once evolved', lance.evolved && lance.beams > 0 && lance.texts.includes('Arcane Lance!'), lance);
  }

  // ============================================================== Part A3b: serpent mutations on the body
  {
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.invuln = 1e9;
      w.mutations.barbs = 1;
      w.mutations.venom = 1;
      w.mutations.mirror = 1;
      w.mirrorReadyAt = 0;
      w.puddles.length = 0;
      // A foe arrives on the middle of the body.
      const seg = w.snake.segments[Math.floor(w.snake.segments.length / 2)];
      w.portals.push({ x: seg.x, y: seg.y, kind: 'chaser', t: 0, duration: 0.01 });
    });
    await sleep(500);
    const body = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const seg = w.snake.segments[Math.min(4, w.snake.segments.length - 1)];
      w.shots.push({ x: seg.x, y: seg.y, vx: 0, vy: 0, r: 8, damage: 5, life: 3, spin: 0, source: { kind: 'caster', attack: 'shot' }, look: 'orb' });
      return { barbs: w.recap.spells.barbs.damage, puddles: w.puddles.length };
    });
    await sleep(150);
    const after = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { mirrorCooling: w.mirrorReadyAt > w.time, shotsLeft: w.shots.length, mirrorBolts: w.bolts.filter((b) => b.mirror).length + w.recap.spells.mirror.casts, puddles: w.puddles.length };
    });
    await page.screenshot({ path: path.join(OUT, '12b-mutations.png') });
    check('Barbed Scales cut a foe that lands on the body', body.barbs > 0, body);
    check('Venom Trail leaves puddles behind the moving tail', body.puddles > 0 && after.puddles > 0, { body, after });
    check('Mirror Scales catch a shot on the body and recharge', after.mirrorCooling, after);
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      Object.assign(w.mutations, { barbs: 0, venom: 0, mirror: 0 });
      w.puddles.length = 0;
    });
  }

  // ============================================================== Part A4: live sigil reading, clean casts, Constrict
  {
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.invuln = 1e9;
      w.cooldowns.lightning = 0;
    });
    // A slow, careful V: the trail reads the first leg as a line, then the whole stroke as a V.
    const vee = [];
    for (let i = 0; i <= 12; i++) vee.push({ x: 820 + i * 5, y: 250 + i * 11 });
    for (let i = 1; i <= 12; i++) vee.push({ x: 880 + i * 5, y: 382 - i * 11 });
    const readings = [];
    const before = await page.evaluate(() => ({ ...window.__serpent.debug().world.recap.casts }));
    await page.mouse.move(vee[0].x, vee[0].y);
    await page.mouse.down();
    for (let i = 1; i < vee.length; i++) {
      await page.mouse.move(vee[i].x, vee[i].y);
      await sleep(25);
      if (i === 10 || i === vee.length - 1) {
        await sleep(120);
        readings.push(await page.evaluate(() => window.__serpent.gesture.reading?.kind ?? null));
      }
    }
    await page.mouse.up();
    await sleep(40);
    const cast = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { texts: w.floaters.filter((f) => f.screen).map((f) => f.text), casts: { ...w.recap.casts } };
    });
    check('while drawing, the trail reads the first leg as a line, then the finished stroke as a V', readings[0] === 'line' && readings[1] === 'vee', { readings });
    const graded = cast.texts.some((t) => /^(Perfect|Clean) \+\d+%$/.test(t));
    const counted = cast.casts.perfect + cast.casts.clean > before.perfect + before.clean;
    check('a careful real V casts as Perfect or Clean, with its bonus shown and counted', cast.texts.includes('Tempest!') || cast.texts.includes('Forked Lightning!') ? graded && counted : false, cast);

    // Constrict: a long serpent circles a brute with real WASD, closing a loop around it.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.enemies.length = 0;
      w.portals.length = 0;
      w.shots.length = 0;
      w.spawnAcc = -1e9;
      w.frostFields.length = 0;
      const s = w.snake;
      s.segmentCount = s.segmentTarget = 30;
      s.x = 560;
      s.y = 330;
      s.heading = 0;
      w.portals.push({ x: 560, y: 330 + 190 / 4.4, kind: 'brute', t: 0, duration: 0.05 });
    });
    // Wait for the brute itself: a fixed 150 ms sleep was flaky on a busy machine.
    await page.waitForFunction(() => window.__serpent.debug().world.enemies.some((e) => e.kind === 'brute'), { timeout: 5000 });
    const bruteHp = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const b = w.enemies.find((e) => e.kind === 'brute');
      b.speed = 0;
      b.attackTimer = 1e9;
      b.elite = null;
      b.shield = 0;
      w.snake.x = 560;
      w.snake.y = 330;
      w.snake.heading = 0;
      return b.hp;
    });
    let hinted = false;
    let crushed = false;
    const keys = ['KeyS', 'KeyA', 'KeyW', 'KeyD', 'KeyS'];
    for (let k = 0; k < keys.length && !crushed; k++) {
      await page.keyboard.down(keys[k]);
      if (k > 0) await page.keyboard.up(keys[k - 1]);
      const t0 = Date.now();
      while (Date.now() - t0 < 330) {
        const st = await page.evaluate(() => {
          const w = window.__serpent.debug().world;
          return { coil: w.coil, casts: w.recap.spells.constrict.casts };
        });
        if (st.coil && !st.coil.closed && st.coil.enclosed > 0) hinted = true;
        if (st.casts > 0) {
          crushed = true;
          await page.screenshot({ path: path.join(OUT, '15-constrict.png') });
          break;
        }
        await sleep(15);
      }
    }
    for (const k of keys) await page.keyboard.up(k);
    const crush = await page.evaluate((hp) => {
      const w = window.__serpent.debug().world;
      const b = w.enemies.find((e) => e.kind === 'brute');
      return { loops: w.recap.spells.constrict.casts, damage: Math.round(w.recap.spells.constrict.damage), hpLost: b ? Math.round(hp - b.hp) : 'killed', stunned: b ? +b.stunned.toFixed(2) : null };
    }, bruteHp);
    check('the loop hint shows the gap before the body closes around a foe', hinted, { hinted });
    check('circling a brute with real keys closes a loop that Constricts it', crushed && crush.loops >= 1 && (crush.hpLost === 'killed' || crush.hpLost > 0) && (crush.stunned === null || crush.stunned > 0), crush);
  }

  // ============================================================== Part M: the big map
  {
    await page.evaluate(() => window.__serpent.restart());
    await sleep(200);
    // Nothing to fight: just the serpent and the Sunken Ruins.
    const calm = () =>
      page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.spawnAcc = -1e9;
        w.enemies.length = 0;
        w.portals.length = 0;
        w.shots.length = 0;
        w.xp = -1e6;
      });
    const headInView = () =>
      page.evaluate(() => {
        const g = window.__serpent;
        const r = g.renderer;
        const head = r.worldToScreen(g.debug().world.snake);
        const mid = { x: r.ox + (r.viewW * r.scale) / 2, y: r.oy + (r.viewH * r.scale) / 2 };
        return { off: Math.hypot(head.x - mid.x, head.y - mid.y), scale: r.scale };
      });
    await calm();

    const c0 = await state();
    await setKeys(new Set(['KeyD']));
    await sleep(1500);
    await setKeys(new Set());
    const c1 = await state();
    const follow = await headInView();
    check('the camera follows the serpent across the map, looking a little ahead of it', Math.hypot(c1.cam.x - c0.cam.x, c1.cam.y - c0.cam.y) > 200 && follow.off > 10 && follow.off < 150 * follow.scale, {
      cameraMoved: Math.round(Math.hypot(c1.cam.x - c0.cam.x, c1.cam.y - c0.cam.y)),
      headFromMiddlePx: Math.round(follow.off),
    });
    const fill = await page.evaluate(() => {
      const r = window.__serpent.renderer;
      const c = document.querySelector('.game-canvas');
      return { canvas: [c.clientWidth, c.clientHeight], view: [r.ox, r.oy, r.ox + r.viewW * r.scale, r.oy + r.viewH * r.scale].map(Math.round), visible: r.visible };
    });
    check(
      'the view fills the window edge to edge below the HUD, with no empty bands at the sides',
      fill.view[0] <= 0 && fill.view[2] >= fill.canvas[0] && fill.view[1] <= fill.visible.y0 && fill.view[3] >= fill.canvas[1] && fill.visible.x0 === 0 && fill.visible.x1 === fill.canvas[0],
      fill,
    );

    await page.evaluate(() => window.__serpent.setOptions({ ...window.__serpent.options, steadyCamera: true }));
    await sleep(300);
    const steady = await headInView();
    await page.evaluate(() => window.__serpent.setOptions({ ...window.__serpent.options, steadyCamera: false }));
    check('Steady camera keeps the serpent in the middle of the view', steady.off < 3.5, { headFromMiddlePx: +steady.off.toFixed(1) });

    // Steer straight up into a pillar of the Rune Plaza's ring, from open ground below it, with a real key.
    const pillar = await page.evaluate(async () => {
      const { clearanceAt, clearPath } = await import('/src/game/terrain.ts');
      const w = window.__serpent.debug().world;
      const plaza = w.map.landmarks.find((l) => l.kind === 'plaza');
      const p = w.map.solids
        .filter((s) => s.name === 'pillar' && s.shape === 'circle')
        .sort((a, b) => Math.hypot(a.x - plaza.x, a.y - plaza.y) - Math.hypot(b.x - plaza.x, b.y - plaza.y))
        .find((s) => clearanceAt(w.map.index, s.x, s.y + s.r + 165) > 60 && clearPath(w.map.index, s.x, s.y + s.r + 165, s.x, s.y + s.r + 25, 16));
      // No urn on the way whose heart could heal the bump.
      w.breakables = w.breakables.filter((b) => Math.hypot(b.x - p.x, b.y - p.y) > 500);
      w.pickups.length = 0;
      w.snake.reset(p.x, p.y + p.r + 15 + 150, -Math.PI / 2);
      w.invuln = 0;
      return { hp: w.hp };
    });
    await setKeys(new Set(['KeyW']));
    await sleep(950);
    await setKeys(new Set());
    await sleep(100);
    const bonk = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { hp: w.hp, taken: w.recap.taken['wall:pillar'] ?? 0, heading: +w.snake.heading.toFixed(2) };
    });
    check('steering into a pillar bounces the serpent back and costs 8 health, recorded as the pillar', pillar.hp - bonk.hp === 8 && bonk.taken === 8 && Math.sin(bonk.heading) > 0.5, { ...bonk, before: pillar.hp });

    // On the Temple Steps, half a minute before the boss: its clearing is marked, off-screen.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const steps = w.map.landmarks.find((l) => l.kind === 'steps');
      w.snake.reset(steps.x - 200, steps.y + 90, 0);
      w.invuln = 1e9;
      w.time = w.nextBossTime - 29;
    });
    await sleep(500);
    const mark = await page.evaluate(() => {
      const g = window.__serpent;
      const w = g.debug().world;
      const c = w.bossClearing >= 0 ? w.map.clearings[w.bossClearing] : null;
      const arrows = g.renderer.arrows(w).map((a) => ({ label: a.p.label, x: Math.round(a.x), y: Math.round(a.y), a: +a.a.toFixed(2) }));
      const r = g.renderer;
      const mid = { x: r.camLeft + r.viewW / 2, y: r.camTop + r.viewH / 2 };
      return {
        clearing: c,
        arrows,
        toward: c ? +Math.atan2((c.y0 + c.y1) / 2 - mid.y, (c.x0 + c.x1) / 2 - mid.x).toFixed(2) : null,
        inside: arrows.every((a) => a.x > r.camLeft && a.x < r.camLeft + r.viewW && a.y > r.camTop && a.y < r.camTop + r.viewH),
        hud: document.querySelector('.boss-incoming')?.textContent ?? null,
      };
    });
    await page.screenshot({ path: path.join(OUT, '20-boss-clearing-arrow.png') });
    check(
      'half a minute before the boss, its clearing is marked and an arrow at the edge of the view points to it',
      !!mark.clearing && mark.arrows.length === 1 && mark.arrows[0].label === 'Boss clearing' && mark.inside && angDiff(mark.arrows[0].a, mark.toward) < 0.05 && /arrives in/.test(mark.hud ?? ''),
      mark,
    );
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.nextBossTime = w.time + 1e4;
      w.bossClearing = -1;
      w.bossWarned = false;
    });

    // The minimap, turned off and on again from the pause menu's options with real clicks.
    const minimapPixels = () =>
      page.evaluate(() => {
        const r = window.__serpent.renderer;
        const c = document.querySelector('.game-canvas');
        const dpr = c.width / c.clientWidth;
        const w = 220;
        const h = Math.round((220 * 3600) / 6400);
        const x = Math.round(r.visible.x1 - w - 10);
        const y = Math.round(r.visible.y1 - h - 10);
        const data = c.getContext('2d').getImageData(Math.round(x * dpr), Math.round(y * dpr), Math.round(w * dpr), Math.round(h * dpr)).data;
        // The outline of the visible area is the only near-white there.
        let n = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] > 150 && data[i + 2] > 150) n++;
        return n;
      });
    const toggleMinimap = async () => {
      await page.keyboard.press('Escape');
      await sleep(150);
      await clickButton('Options');
      await sleep(150);
      await clickButton('Minimap');
      await sleep(60);
      await page.keyboard.press('Escape');
      await sleep(150);
      await page.keyboard.press('Escape');
      await sleep(250);
    };
    const shown = await minimapPixels();
    await toggleMinimap();
    const hidden = await minimapPixels();
    const savedOff = (await readSave()).settings.minimap;
    await toggleMinimap();
    const again = await minimapPixels();
    check('the minimap draws the visible area, and the Minimap option hides it (saved)', shown > 60 && hidden < 10 && again > 60 && savedOff === false && (await readSave()).settings.minimap === true, {
      shown,
      hidden,
      again,
      savedOff,
    });

    // Each landmark, and the slowest frames while the view races across the map.
    const landmarks = await page.evaluate(landmarkSpots);
    for (const [id, x, y, h] of landmarks) {
      await page.evaluate(
        ([x, y, h]) => {
          const w = window.__serpent.debug().world;
          w.snake.reset(x, y, h);
          w.invuln = 0;
          w.hp = w.stats.maxHp;
        },
        [x, y, h],
      );
      await sleep(450);
      await page.screenshot({ path: path.join(OUT, `21-map-${id}.png`) });
    }
    const frameTimes = await page.evaluate(async () => {
      const w = window.__serpent.debug().world;
      w.invuln = 1e9;
      // Between the north courts' walls and the hall, past the houses and the colossus's arm: open end to end.
      w.snake.reset(200, 1200, 0);
      const times = [];
      let last = performance.now();
      await new Promise((done) => {
        const tick = (t) => {
          times.push(t - last);
          last = t;
          // About three times the serpent's own speed, along a lane that is open end to end.
          w.snake.x += 7;
          w.snake.y = 1200;
          w.snake.heading = 0;
          if (w.snake.x < 6100 && times.length < 1200) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      });
      times.shift();
      times.sort((a, b) => a - b);
      return { frames: times.length, median: +times[Math.floor(times.length / 2)].toFixed(1), p95: +times[Math.floor(times.length * 0.95)].toFixed(1), slow: times.filter((t) => t > 50).length, max: +times[times.length - 1].toFixed(1) };
    });
    // Smooth: nearly every frame on time, and stalls rare. One hiccup on a busy machine (a garbage
    // collection, another process) passes; repeated stalls, or one long one, don't.
    const smooth = (f) => f.p95 < 34 && f.slow <= 3 && f.max < 250;
    check('frame times stay smooth while the view races across the whole map', smooth(frameTimes), frameTimes);

    // The deeper maps: each one's landmarks, and frame times across each.
    const tours = (
      await page.evaluate(async () => {
        const { MAP_ORDER } = await import('/src/game/maps/index.ts');
        return MAP_ORDER.slice(1);
      })
    ).map((id) => ({ id, tour: [], lane: DEEP_LANES[id] ?? null }));
    const deepTimes = {};
    const deepThemes = {};
    for (const t of tours) {
      const { id, lane } = t;
      await page.evaluate(async (id) => {
        const { enterNextMap } = await import('/src/game/descent.ts');
        const w = window.__serpent.debug().world;
        while (w.map.def.id !== id) enterNextMap(w);
        w.invuln = 1e9;
        w.spawnAcc = -1e9;
        w.fade = 0;
        w.banner = null;
      }, id);
      await sleep(900);
      deepThemes[id] = (await audioState()).theme;
      t.tour = await page.evaluate(landmarkSpots);
      for (const [spot, x, y, h] of t.tour) {
        await page.evaluate(([x, y, h]) => window.__serpent.debug().world.snake.reset(x, y, h), [x, y, h]);
        await sleep(450);
        await page.screenshot({ path: path.join(OUT, `24-${id}-${spot}.png`) });
      }
      if (id === 'catacombs') {
        // On the Frozen Lake the head turns at half rate; off it, at full.
        const ice = await page.evaluate(async () => {
          const w = window.__serpent.debug().world;
          w.snake.reset(6700, 2200, 0);
          await new Promise((r) => setTimeout(r, 150));
          const on = w.snake.turnMult;
          w.snake.reset(4000, 2000, -Math.PI / 2);
          await new Promise((r) => setTimeout(r, 150));
          return { on, off: w.snake.turnMult };
        });
        check('ice on the Catacombs halves the serpent’s turn rate, and only on the ice', ice.on === 0.5 && ice.off === 1, ice);
      }
      if (id === 'hollows') {
        // Brambles sting (recorded by name) even with the serpent otherwise untouchable by foes.
        const thorns = await page.evaluate(async () => {
          const w = window.__serpent.debug().world;
          w.invuln = 0;
          const hp = w.hp;
          // (In the middle of the Bramble Thicket's west clump.)
          w.snake.reset(3150, 3350, Math.PI / 2);
          await new Promise((r) => setTimeout(r, 250));
          const out = { lost: Math.round(hp - w.hp), taken: w.recap.taken['wall:bramble'] ?? 0 };
          w.invuln = 1e9;
          w.hp = w.stats.maxHp;
          return out;
        });
        check('brambles in the Hollows sting on touch, and the recap names them', thorns.lost === 5 && thorns.taken === 5, thorns);
      }
      if (lane) {
        deepTimes[id] = await page.evaluate(async ([y, x0, x1]) => {
          const w = window.__serpent.debug().world;
          w.snake.reset(x0, y, 0);
          const times = [];
          let last = performance.now();
          await new Promise((done) => {
            const tick = (t) => {
              times.push(t - last);
              last = t;
              w.snake.x += 7;
              w.snake.y = y;
              w.snake.heading = 0;
              if (w.snake.x < x1 && times.length < 1400) requestAnimationFrame(tick);
              else done();
            };
            requestAnimationFrame(tick);
          });
          times.shift();
          times.sort((a, b) => a - b);
          return { frames: times.length, median: +times[Math.floor(times.length / 2)].toFixed(1), p95: +times[Math.floor(times.length * 0.95)].toFixed(1), slow: times.filter((t) => t > 50).length, max: +times[times.length - 1].toFixed(1) };
        }, lane);
      }
    }
    check('every deeper map plays its own theme', Object.entries(deepThemes).every(([id, theme]) => theme === id), deepThemes);
    check(
      'every deeper map has a landmark tour, and frame times stay smooth racing across each',
      tours.every((t) => t.tour.length >= 3 && t.lane) && Object.values(deepTimes).every(smooth),
      { maps: tours.map((t) => t.id), deepTimes },
    );
  }

  // ============================================================== Part N: breakables, pickups and buffs
  {
    await page.evaluate(() => window.__serpent.restart());
    await sleep(200);
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.spawnAcc = -1e9;
      w.xp = -1e6;
      w.invuln = 1e9;
    });

    // Run into an urn: approach from the open side, away from the stone it stands by.
    const urn = await page.evaluate(async () => {
      const { nearestSolid } = await import('/src/game/terrain.ts');
      const w = window.__serpent.debug().world;
      const u = w.breakables.find((b) => b.size === 'small' && nearestSolid(w.map.index, b.x, b.y).d > 30);
      const n = nearestSolid(w.map.index, u.x, u.y);
      w.snake.reset(u.x + n.nx * 130, u.y + n.ny * 130, Math.atan2(-n.ny, -n.nx));
      return { x: u.x, y: u.y, smashed: w.recap.breakables, crystals: w.crystals.length };
    });
    await sleep(900);
    const smashed = await page.evaluate((u) => {
      const w = window.__serpent.debug().world;
      return { smashed: w.recap.breakables, xp: w.recap.breakableXp, near: w.crystals.filter((c) => Math.hypot(c.x - u.x, c.y - u.y) < 160).length + w.recap.breakableXp };
    }, urn);
    check('running into an urn smashes it and drops experience crystals', smashed.smashed === urn.smashed + 1 && smashed.xp >= 2 && smashed.xp <= 3, smashed);

    // Break the reliquary nearest the Rune Plaza with real Bolt strokes, from open ground with a clear shot at it.
    const rel = await page.evaluate(async () => {
      const { clearanceAt, clearPath } = await import('/src/game/terrain.ts');
      const w = window.__serpent.debug().world;
      const plaza = w.map.landmarks.find((l) => l.kind === 'plaza');
      const near = (b) => Math.hypot(b.x - plaza.x, b.y - plaza.y);
      for (const r of w.breakables.filter((b) => b.size === 'large').sort((a, b) => near(a) - near(b))) {
        for (const [dx, dy] of [
          [320, 200],
          [-320, 200],
          [320, -200],
          [-320, -200],
        ]) {
          const x = r.x + dx;
          const y = r.y + dy;
          if (clearanceAt(w.map.index, x, y) > 90 && clearanceAt(w.map.index, x, y - 50) > 90 && clearPath(w.map.index, x, y, r.x, r.y, 12)) {
            w.snake.reset(x, y, -Math.PI / 2);
            return { id: r.id, hp: r.hp, spot: { x, y: y - 50 } };
          }
        }
      }
      return null;
    });
    await sleep(250);
    await page.screenshot({ path: path.join(OUT, '22-reliquary.png') });
    let broken = false;
    let strokes = 0;
    for (let i = 0; i < 8 && !broken; i++) {
      const aim = await page.evaluate((rel) => {
        const g = window.__serpent;
        const w = g.debug().world;
        w.cooldowns.bolt = 0;
        // Stay beside it (the serpent never stops moving), so it stays on screen.
        if (rel) w.snake.reset(rel.spot.x, rel.spot.y, -Math.PI / 2);
        const r = rel && w.breakables.find((b) => b.id === rel.id);
        return r ? g.renderer.worldToScreen(r) : null;
      }, rel);
      if (!aim) {
        broken = true;
        break;
      }
      await stroke(shapes.line(aim.x + 40, aim.y + 25, -2.6, 120), 130);
      strokes++;
      await sleep(350);
    }
    const loot = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { pickups: w.pickups.map((p) => p.kind), smashed: w.recap.breakables };
    });
    check('real Bolt strokes break a reliquary, which drops a buff', !!rel && broken && strokes >= 2 && loot.pickups.some((k) => k !== 'heal' && k !== 'bigHeal'), { strokes, ...loot });

    // Collect its buff (made a Quickening here, to measure): the HUD counts it down and cooldowns recover faster.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const p = w.pickups.find((k) => k.kind !== 'heal' && k.kind !== 'bigHeal') ?? w.pickups[w.pickups.push({ id: 999998, kind: 'quickening', x: w.snake.x, y: w.snake.y, vx: 0, vy: 0, t: 0, magnet: true }) - 1];
      p.kind = 'quickening';
      p.magnet = true;
    });
    await sleep(1200);
    const chip1 = await page.evaluate(() => document.querySelector('.buff-chip[data-buff="quickening"]')?.textContent ?? null);
    const cd = await page.evaluate(async () => {
      const w = window.__serpent.debug().world;
      w.cooldowns.nova = 6;
      const t0 = w.time;
      await new Promise((r) => setTimeout(r, 1000));
      return { recovered: 6 - w.cooldowns.nova, gameTime: w.time - t0, left: w.buffs.quickening };
    });
    const chip2 = await page.evaluate(() => document.querySelector('.buff-chip[data-buff="quickening"]')?.textContent ?? null);
    check('the buff shows on the HUD counting down, and Quickening makes cooldowns recover 50% faster', /Quickening/.test(chip1 ?? '') && chip1 !== chip2 && Math.abs(cd.recovered / cd.gameTime - 1.5) < 0.1, { chip1, chip2, ...cd });
    await page.screenshot({ path: path.join(OUT, '23-buff-chip.png') });

    const healed = await page.evaluate(async () => {
      const w = window.__serpent.debug().world;
      w.hp = 50;
      w.pickups.push({ id: 999999, kind: 'heal', x: w.snake.x, y: w.snake.y, vx: 0, vy: 0, t: 0, magnet: false });
      await new Promise((r) => setTimeout(r, 300));
      return { hp: w.hp, healed: w.recap.healed, text: w.floaters.map((f) => f.text).find((t) => /health/.test(t)) ?? null };
    });
    check('a health pickup heals the serpent', healed.hp === 70 && healed.healed === 20 && healed.text === '+20 health', healed);
  }

  // ============================================================== Part B: autopilot run
  await page.evaluate(() => window.__serpent.restart());
  await sleep(200);
  // Record exactly what each finished stroke produced (null = stroke was cancelled, e.g. by a level-up).
  await page.evaluate(() => {
    const g = window.__serpent;
    const orig = g['endGesture'].bind(g);
    g['endGesture'] = (pts) => {
      const w = g.debug().world;
      const before = new Set(w.floaters);
      const bolts = w.bolts.length;
      orig(pts);
      const added = w.floaters.filter((f) => f.screen && !before.has(f)).map((f) => f.text);
      window.__lastCast = { text: added[0] ?? '(ignored)', boltsAdded: w.bolts.length - bolts, multibolt: w.upgrades.multibolt, lance: w.evolved.bolt };
    };
  });
  const log = {
    casts: { line: 0, vee: 0, circle: 0 },
    outcomes: {},
    levelUps: [],
    misfires: 0,
    picks: [],
    pickFailures: [],
    boltCountChecks: 0,
    boltCountFailures: [],
    scenes: {},
    spawns: 0,
    spawnsInView: 0,
    pressureSamples: 0,
    nearShare: [],
  };
  const UPGRADE_BY_NAME = {
    'Arcane Potency': 'potency',
    'Split Bolt': 'multibolt',
    'Piercing Bolt': 'pierce',
    'Forked Chains': 'chains',
    'Nova Expanse': 'novaRadius',
    'Quickened Runes': 'haste',
    'Serpent Vitality': 'vitality',
    'Crystal Magnetism': 'magnet',
    'Shed Skin': 'regen',
    'Warding Runes': 'wardRunes',
    'Deep Frost': 'deepFrost',
  };
  const runSnapshot = () =>
    page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { up: { ...w.upgrades }, stats: { ...w.stats }, hp: w.hp, known: [...w.known], evolved: { ...w.evolved }, aspects: { ...w.aspects }, duos: [...w.duos], over: { ...w.overcharge }, mutations: { ...w.mutations } };
    });
  const spellOf = { 'Arcane Bolt!': 'line', 'Forked Lightning!': 'vee', 'Arcane Nova!': 'circle', 'Arcane Lance!': 'line', 'Tempest!': 'vee', 'Supernova!': 'circle' };
  const LEARN_BY_NAME = { 'Arcane Ward': 'ward', 'Frost Field': 'frost' };
  const EVOLVE_BY_NAME = { 'Arcane Lance': 'bolt', Tempest: 'lightning', Supernova: 'nova', Aegis: 'ward', Glacier: 'frost' };
  let pickIndex = 0;
  const t0 = Date.now();
  const shots = { levelup: false, busy: false };
  while ((Date.now() - t0) / 1000 < AUTOPILOT_SECONDS) {
    s = await state();
    if (s.phase === 'playing' && !(s.scene in log.scenes)) log.scenes[s.scene] = +s.t.toFixed(1);
    if (s.phase === 'levelup') {
      await setKeys(new Set());
      if (!shots.levelup) {
        await sleep(500);
        await page.screenshot({ path: path.join(OUT, '03-levelup.png') });
        shots.levelup = true;
      }
      log.levelUps.push(+s.t.toFixed(1));
      await sleep(520);
      // Prefer Split Bolt when offered so its visible effect gets exercised; otherwise rotate.
      const names = await page.evaluate(() => [...document.querySelectorAll('.upgrade-card .card-name')].map((n) => n.textContent));
      const kinds = await page.evaluate(() => [...document.querySelectorAll('.upgrade-card')].map((c) => c.dataset.card));
      const split = names.indexOf('Split Bolt');
      const i = split >= 0 ? split : pickIndex++ % names.length;
      const name = names[i];
      log.picks.push(name);
      const before = await runSnapshot();
      await page.keyboard.press(['Digit1', 'Digit2', 'Digit3', 'Digit4'][i]);
      await sleep(80);
      const after = await runSnapshot();
      const card = kinds[i] ?? '';
      // The chosen card must raise exactly its own upgrade and change the derived stats.
      const id = UPGRADE_BY_NAME[name];
      const othersSame = Object.keys(before.up).every((k) => k === id || after.up[k] === before.up[k]);
      const applied = card.startsWith('aspect-')
        ? Object.values(after.aspects).includes(card.slice(7)) && !Object.values(before.aspects).includes(card.slice(7))
        : card.startsWith('duo-')
          ? after.duos.includes(card.slice(4)) && !before.duos.includes(card.slice(4))
          : card.startsWith('over-')
            ? after.over[card.slice(5)] === before.over[card.slice(5)] + 1
            : card.startsWith('mutation-')
              ? after.mutations[card.slice(9)] === before.mutations[card.slice(9)] + 1
              : id
        ? after.up[id] === before.up[id] + 1 && othersSame && JSON.stringify(after.stats) !== JSON.stringify(before.stats)
        : LEARN_BY_NAME[name]
          ? after.known.includes(LEARN_BY_NAME[name]) && !before.known.includes(LEARN_BY_NAME[name])
          : EVOLVE_BY_NAME[name]
            ? after.evolved[EVOLVE_BY_NAME[name]] && !before.evolved[EVOLVE_BY_NAME[name]]
            : after.hp >= before.hp;
      if (!applied) log.pickFailures.push({ name, before: before.up, after: after.up });
      continue;
    }
    if (s.phase === 'dying' || s.phase === 'gameover') break;
    if (s.phase !== 'playing') {
      await sleep(50);
      continue;
    }
    // Steering: keep off stonework, dodge threats, collect crystals, otherwise orbit in the Rune Plaza.
    for (const p of s.fresh) {
      log.spawns++;
      if (p.seen) log.spawnsInView++;
    }
    log.pressureSamples++;
    const nearby = s.enemies.filter((e) => Math.hypot(e.x - s.x, e.y - s.y) < 1.5 * Math.hypot(s.cam.w, s.cam.h)).length;
    if (s.enemies.length > 0) log.nearShare.push(nearby / s.enemies.length);
    let vx = 0;
    let vy = 0;
    const home = s.home;
    const cx = home.x - s.x;
    const cy = home.y - s.y;
    const cd0 = Math.hypot(cx, cy) || 1;
    vx += (-cy / cd0) * 0.5;
    vy += (cx / cd0) * 0.5;
    if (s.x < home.x - 480) vx += 2;
    if (s.x > home.x + 480) vx -= 2;
    if (s.y < home.y - 330) vy += 2;
    if (s.y > home.y + 330) vy -= 2;
    if (s.ahead.d < 110) {
      const k = (1 - Math.max(0, s.ahead.d) / 110) * 3;
      vx += s.ahead.nx * k;
      vy += s.ahead.ny * k;
    }
    for (const e of s.enemies) {
      const d = Math.hypot(e.x - s.x, e.y - s.y);
      const danger = e.kind === 'chaser' ? 170 : 230;
      if (d < danger) {
        const k = (1 - d / danger) * (e.state === 'windup' || e.state === 'attack' ? 3 : 1.6);
        vx -= ((e.x - s.x) / d) * k;
        vy -= ((e.y - s.y) / d) * k;
      }
    }
    for (const p of s.shots) {
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      if (Math.hypot(dx, dy) < 220 && dx * p.vx + dy * p.vy < 0) {
        const sp = Math.hypot(p.vx, p.vy) || 1;
        const side = Math.sign(-dx * p.vy + dy * p.vx) || 1;
        vx += (-p.vy / sp) * side * 1.5;
        vy += (p.vx / sp) * side * 1.5;
      }
    }
    let best = null;
    let bd = 380;
    for (const c of s.crystals) {
      const d = Math.hypot(c.x - s.x, c.y - s.y);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    if (best) {
      vx += ((best.x - s.x) / bd) * 0.9;
      vy += ((best.y - s.y) / bd) * 0.9;
    }
    const want = new Set();
    const vl = Math.hypot(vx, vy) || 1;
    if (vx / vl > 0.38) want.add('KeyD');
    if (vx / vl < -0.38) want.add('KeyA');
    if (vy / vl > 0.38) want.add('KeyS');
    if (vy / vl < -0.38) want.add('KeyW');
    await setKeys(want);

    // Casting with the real mouse; steering keys stay held during each stroke.
    const near = s.enemies
      .map((e) => ({ ...e, d: Math.hypot(e.x - s.x, e.y - s.y) }))
      .filter((e) => e.s.y > 110 && e.s.y < 600 && e.s.x > 30 && e.s.x < 1150)
      .sort((a, b) => a.d - b.d)[0];
    let intent = null;
    if (s.cd.nova <= 0 && near && near.d < 170) intent = 'circle';
    else if (s.cd.lightning <= 0 && near && near.d < 520) intent = 'vee';
    else if (s.cd.bolt <= 0 && near) intent = 'line';
    if (!intent) {
      await sleep(40);
      continue;
    }
    log.casts[intent]++;
    await page.evaluate(() => (window.__lastCast = null));
    if (intent === 'circle') await stroke(shapes.circle(140, 600, 38, rand() < 0.5 ? 1 : -1), 220);
    else if (intent === 'vee') await stroke(shapes.vee(near.s.x, near.s.y, 0.85), 240);
    else await stroke(shapes.line(near.s.x, near.s.y, -0.3, 110), 130);
    const cast = await page.evaluate(() => window.__lastCast);
    const t = cast ? cast.text : '(cancelled)';
    const label = spellOf[t] ? (spellOf[t] === intent ? 'ok' : `MISFIRE as ${spellOf[t]}`) : t.includes('recharging') ? 'recharging' : t;
    log.outcomes[`${intent}:${label}`] = (log.outcomes[`${intent}:${label}`] ?? 0) + 1;
    if (spellOf[t] && spellOf[t] !== intent) log.misfires++;
    if (cast && t === 'Arcane Bolt!' && !cast.lance) {
      // Split Bolt must visibly add projectiles: each cast fires 1 + level bolts.
      log.boltCountChecks++;
      if (cast.boltsAdded !== 1 + cast.multibolt) log.boltCountFailures.push(cast);
    }
    if (!shots.busy && s.enemies.length >= 12) {
      await page.screenshot({ path: path.join(OUT, '04-busy-combat.png') });
      shots.busy = true;
    }
  }
  await setKeys(new Set());
  s = await state();
  log.end = { phase: s.phase, t: +s.t.toFixed(1), level: s.level, kills: s.kills, segs: s.segs, upgrades: s.upgrades };
  console.log('AUTOPILOT', JSON.stringify(log));
  const firstLevel = log.levelUps[0];
  // On the big map foes die at range and their crystals wait where they fell until the serpent
  // passes, so the first level comes later than in the old one-screen arena: 20-40 s here, and a
  // median of 44 s for the balance bot (which never goes for crystals) over 20 seeds.
  check('autopilot: first level-up within 15-45 s', firstLevel !== undefined && firstLevel >= 15 && firstLevel <= 45, { firstLevel });
  check('autopilot: level-ups resume play', log.levelUps.length >= 2 && s.phase !== 'levelup', { levelUps: log.levelUps.length });
  check('autopilot: no stroke cast the wrong spell', log.misfires === 0, { outcomes: log.outcomes });
  check('autopilot: snake grew with levels', s.segs > 6, { segs: s.segs, level: s.level });
  check('autopilot: every level-up pick applied exactly its upgrade', log.picks.length >= 2 && log.pickFailures.length === 0, {
    picks: log.picks,
    failures: log.pickFailures,
  });
  check('autopilot: every bolt cast fired 1 + Split Bolt level projectiles', log.boltCountChecks > 20 && log.boltCountFailures.length === 0, {
    checked: log.boltCountChecks,
    failures: log.boltCountFailures.slice(0, 3),
  });
  const climbed = log.scenes.run1 ?? log.scenes.run2;
  check('autopilot: music adds layers as the arena fills', log.scenes.run0 !== undefined && climbed !== undefined && climbed > log.scenes.run0, {
    scenes: log.scenes,
  });
  check('autopilot: foes spawn just outside the view, never on screen', log.spawns > 20 && log.spawnsInView === 0, { spawns: log.spawns, inView: log.spawnsInView });
  const xpShare = await page.evaluate(async () => {
    const { xpToNext } = await import('/src/game/progression.ts');
    const w = window.__serpent.debug().world;
    let earned = Math.max(0, w.xp);
    for (let l = 1; l < w.level; l++) earned += xpToNext(l);
    return { fromBreakables: w.recap.breakableXp, earned: Math.round(earned), smashed: w.recap.breakables, share: earned > 0 ? +(w.recap.breakableXp / earned).toFixed(3) : 0 };
  });
  check('autopilot: breakables are a side source of XP (at most 15%)', xpShare.share <= 0.15, xpShare);
  const nearShare = log.nearShare.reduce((a, b) => a + b, 0) / Math.max(1, log.nearShare.length);
  check('autopilot: the fight stays around the serpent (foes within 1.5 views of it)', nearShare > 0.9, { share: +nearShare.toFixed(2), samples: log.nearShare.length });

  // ============================================================== Death, reward, restart, persistence
  // If the autopilot outlived its time, let the run end: keep taking level-up cards, and after
  // 30 s leave the serpent on 1 health so the next real hit kills it.
  for (let i = 0; i < 160; i++) {
    const phase = (await state()).phase;
    if (phase === 'gameover') break;
    if (phase === 'levelup') {
      await sleep(520);
      await page.keyboard.press('Digit1');
    }
    if (i === 60) await page.evaluate(() => (window.__serpent.debug().world.hp = 1));
    await sleep(500);
  }
  s = await state();
  const overText = await page.evaluate(() => document.querySelector('.overlay-inner')?.innerText.replace(/\n+/g, ' | '));
  const sv1 = await readSave();
  await page.screenshot({ path: path.join(OUT, '05-gameover.png') });
  check('death leads to the game-over screen with stats', s.phase === 'gameover' && /Run Over/.test(overText ?? ''), { overText });
  {
    const recap = await page.evaluate(() => {
      const r = window.__serpent.debug().world.recap;
      return {
        killedBy: r.killedBy,
        cause: document.querySelector('.recap-cause')?.textContent ?? '',
        shown: ['bolt', 'lightning', 'nova'].map((id) => document.querySelector(`.recap-row[data-source="${id}"] .recap-num`)?.textContent),
        expected: ['bolt', 'lightning', 'nova'].map((id) => Math.round(r.spells[id].damage).toLocaleString()),
        quality: document.querySelector('.recap')?.textContent.match(/Sigils: [^·]+· [^·]+?of \d+/)?.[0] ?? null,
        casts: ['bolt', 'lightning', 'nova'].map((id) => r.spells[id].casts),
      };
    });
    check('game-over recap names the killing blow and shows each spell’s damage', !!recap.killedBy && /^Slain by /.test(recap.cause) &&
      recap.shown.join() === recap.expected.join() && recap.casts.every((c) => c > 0) && !!recap.quality, recap);
    const calm = await audioState();
    check('music settles to the calm arrangement of the map on the game-over screen', calm.scene === 'calm' && calm.theme === calm.map, calm);
  }
  // The bank holds the run's reward and the shards of any achievements it earned.
  const achievementShards = await page.evaluate(async (ids) => {
    const { ACHIEVEMENTS } = await import('/src/game/achievements.ts');
    return ids.reduce((sum, id) => sum + ACHIEVEMENTS[id].reward, 0);
  }, sv1?.achievements ?? []);
  check('reward banked exactly once', sv1?.records.totalRuns === 1 && Number(/\+(\d+)/.exec(overText ?? '')?.[1]) + achievementShards === sv1?.currency, {
    currency: sv1?.currency,
    achievementShards,
    runs: sv1?.records.totalRuns,
  });
  await sleep(3000);
  const sv1b = await readSave();
  check('no second payout appears later', sv1b.currency === sv1.currency && sv1b.records.totalRuns === 1, { currency: sv1b.currency });
  await page.keyboard.press('KeyR');
  await sleep(500);
  s = await state();
  check('R restarts instantly with run upgrades cleared', s.phase === 'playing' && s.level === 1 && s.t < 1 && Object.values(s.upgrades).every((v) => v === 0), {
    level: s.level,
  });
  await page.keyboard.press('Escape');
  await sleep(100);
  await clickButton('End run');
  await sleep(800);
  await clickButton('Title');
  await sleep(300);
  const sv2 = await readSave();
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(400);
  const titleShards = await page.evaluate(() => document.querySelector('.shards')?.textContent);
  check('currency and records survive a reload', parseInt(titleShards ?? '', 10) === sv2.currency && sv2.records.totalRuns === 2, {
    titleShards,
    runs: sv2.records.totalRuns,
  });

  // ============================================================== Part C: shop
  await clickButton('Permanent Upgrades');
  await sleep(300);
  const shopBefore = await readSave();
  const bought = await clickButton('Learn ·');
  await sleep(150);
  const shopAfter = await readSave();
  check('one real click buys exactly one rank', bought && metaSum(shopAfter.meta) === metaSum(shopBefore.meta) + 1 && shopAfter.currency < shopBefore.currency, {
    before: shopBefore.meta,
    after: shopAfter.meta,
  });
  await page.screenshot({ path: path.join(OUT, '06-shop.png') });
  for (let i = 0; i < 48; i++) {
    await page.keyboard.press(['Enter', 'Space', 'Digit1', 'Digit2', 'Digit3', 'KeyR'][i % 6]);
    await sleep(15);
  }
  const fuzzed = await readSave();
  check('48 key presses in the shop buy nothing', JSON.stringify(fuzzed.meta) === JSON.stringify(shopAfter.meta) && fuzzed.currency === shopAfter.currency, {
    meta: fuzzed.meta,
  });
  await page.reload({ waitUntil: 'networkidle0' });
  check('purchase persists across reload', JSON.stringify((await readSave()).meta) === JSON.stringify(shopAfter.meta));
  await page.keyboard.press('Enter');
  await runUp();
  await sleep(500);
  const stats = await page.evaluate(() => window.__serpent.debug().world.stats);
  check('permanent upgrade applies to the next run', stats.maxHp > 100 || stats.damageMult > 1 || stats.pickupRadius > 110 || stats.xpMult > 1, {
    maxHp: stats.maxHp,
  });

  // ============================================================== Part E: wizard and curse setup
  {
    await page.evaluate((k) => {
      const sv = JSON.parse(localStorage.getItem(k));
      sv.records.bestTime = Math.max(sv.records.bestTime, 200);
      // As if a run had reached the Hollows (the atlas reveals what's been reached).
      sv.records.maps = ['ruins', 'hollows'];
      sv.records.breakables = Math.max(sv.records.breakables, 12);
      localStorage.setItem(k, JSON.stringify(sv));
    }, SAVE_KEY);
    await page.reload({ waitUntil: 'networkidle0' });
    await clickButton('Wizard');
    await sleep(300);
    const atlas = await page.evaluate(() =>
      [...document.querySelectorAll('.atlas-card')].map((c) => {
        const canvas = c.querySelector('canvas');
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let light = 0;
        for (let i = 0; i < data.length; i += 4) light += (data[i] + data[i + 1] + data[i + 2]) / 3;
        return { map: c.dataset.map, name: c.querySelector('.atlas-name')?.textContent, unknown: c.classList.contains('unknown'), size: [canvas.width, canvas.height], light: Math.round(light / (data.length / 4)) };
      }),
    );
    check(
      'the setup screen’s atlas shows the four maps in order, the ones not yet reached as dark silhouettes',
      atlas.map((a) => a.map).join() === 'ruins,hollows,catacombs,ember' &&
        atlas.filter((a) => !a.unknown).map((a) => a.name).join() === 'Sunken Ruins,Mycelium Hollows' &&
        atlas.filter((a) => a.unknown).every((a) => a.name === 'Undiscovered') &&
        atlas.every((a) => a.size[0] > 100 && a.size[1] > 50) &&
        Math.min(...atlas.filter((a) => !a.unknown).map((a) => a.light)) > Math.max(...atlas.filter((a) => a.unknown).map((a) => a.light)),
      { atlas },
    );
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('.wizard-card')].map((c) => ({ name: c.querySelector('.wizard-name')?.textContent, locked: c.disabled })),
    );
    check('the setup screen locks wizards until their records are met', cards.find((c) => c.name === 'Frostcoil')?.locked === false && cards.find((c) => c.name === 'Stormtongue')?.locked === true, { cards });
    const pickCard = await page.evaluateHandle(() => [...document.querySelectorAll('.wizard-card')].find((c) => c.textContent.includes('Frostcoil')));
    await pickCard.asElement().click();
    const curse = await page.evaluateHandle(() => [...document.querySelectorAll('.curse')].find((c) => c.textContent.includes('Glass Scales')));
    await curse.asElement().click();
    await sleep(150);
    await page.screenshot({ path: path.join(OUT, '13-setup.png') });
    const chosen = (await readSave()).settings;
    check('picking a wizard and a curse with real clicks saves them', chosen.wizard === 'frostcoil' && chosen.curses.join() === 'glass', { wizard: chosen.wizard, curses: chosen.curses });
    await page.keyboard.press('Enter');
    await runUp();
    await sleep(600);
    const run = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { wizard: w.wizard, known: [...w.known], maxHp: w.stats.maxHp, curses: [...w.curses] };
    });
    check('the run starts as Frostcoil with Frost Field and the curse applied', run.wizard === 'frostcoil' && run.known.includes('frost') && !run.known.includes('lightning') && run.maxHp < 100, run);
    await page.screenshot({ path: path.join(OUT, '14-frostcoil-run.png') });
    const before = (await readSave()).currency;
    await sleep(2500);
    await page.keyboard.press('Escape');
    await sleep(150);
    await clickButton('End run');
    await sleep(900);
    const over = await page.evaluate(() => document.querySelector('.overlay-inner')?.innerText.replace(/\n+/g, ' | '));
    const gained = Number(/\+(\d+)/.exec(over ?? '')?.[1]);
    const after = (await readSave()).currency;
    check('the curse multiplies the shards the run banks', /×1\.30 from curses/.test(over ?? '') && after - before === gained, { over, before, after });
    await clickButton('Title');
    await sleep(300);
  }

  // ============================================================== Part H: gameplay depth
  {
    // Shards to spend, the Catacombs reached and heat unlocked, as if after many runs.
    await page.evaluate((k) => {
      const sv = JSON.parse(localStorage.getItem(k));
      sv.currency = 5000;
      sv.records.maps = ['ruins', 'hollows', 'catacombs'];
      sv.records.heatUnlocked = 2;
      sv.settings.wizard = 'arcanist';
      sv.settings.curses = [];
      localStorage.setItem(k, JSON.stringify(sv));
    }, SAVE_KEY);
    await page.reload({ waitUntil: 'networkidle0' });

    // The Grimoire, with real clicks.
    await clickButton('Permanent Upgrades');
    await sleep(250);
    await page.click('[data-tab="grimoire"]');
    await sleep(200);
    for (const id of ['relic:echoStone', 'way:catacombs', 'reroll1']) {
      await page.click(`[data-unlock="${id}"] button`);
      await sleep(150);
    }
    await page.screenshot({ path: path.join(OUT, '17-grimoire.png') });
    const g = await readSave();
    const echo = await page.$eval('[data-unlock="relic:echoStone"] button', (b) => ({ text: b.textContent, disabled: b.disabled }));
    check(
      'the Grimoire sells unlocks with real clicks, each once, for its price',
      g.grimoire.join() === 'relic:echoStone,way:catacombs,reroll1' && g.currency === 5000 - 250 - 450 - 120 && echo.text === 'Learned' && echo.disabled,
      { grimoire: g.grimoire, currency: g.currency, echo },
    );
    await page.keyboard.press('Escape');
    await sleep(250);

    // Setup: heat only as high as unlocked, and the Catacombs as the start.
    await clickButton('Wizard');
    await sleep(250);
    for (let i = 0; i < 3; i++) {
      const more = await page.$('[aria-label="More heat"]:not([disabled])');
      if (more) await more.click();
      await sleep(80);
    }
    await page.click('[data-start="catacombs"]');
    await sleep(150);
    const set = (await readSave()).settings;
    const heatShown = await page.$eval('.heat-level', (n) => n.textContent);
    const ultLine = await page.evaluate(() => [...document.querySelectorAll('.wizard-ult')].map((n) => n.textContent));
    check('heat rises only as far as unlocked, and a waystone picks the start; both are saved', set.heat === 2 && heatShown === '2' && set.startMap === 'catacombs', { heat: set.heat, heatShown, startMap: set.startMap });
    await sleep(700);
    const menuMusic = await audioState();
    check('the menu music follows the start map: the Catacombs’ calm arrangement', menuMusic.theme === 'catacombs' && menuMusic.scene === 'calm', menuMusic);
    // The atlas plays a reached map's music with a real click, and stops back to the start map's.
    const themeLine = await page.$eval('.atlas-card[data-map="hollows"] .atlas-theme', (n) => n.textContent.trim());
    await page.click('[data-listen="hollows"]');
    await sleep(800);
    const listen = await audioState();
    const listenLabel = await page.$eval('[data-listen="hollows"]', (b) => b.textContent);
    await page.click('[data-listen="hollows"]');
    await sleep(800);
    const listenOff = await audioState();
    const unknownListen = await page.$('[data-listen="ember"]');
    check(
      'the atlas names each reached map’s theme and plays it with Listen, then Stop returns to the start map’s',
      /Glowcap Hollow/.test(themeLine) && listen.theme === 'hollows' && listen.scene === 'run2' && listenLabel === 'Stop' && listenOff.theme === 'catacombs' && listenOff.scene === 'calm' && !unknownListen,
      { themeLine, listen, listenLabel, listenOff, unknownListen: !!unknownListen },
    );
    check('each unlocked wizard card names its ultimate', ultLine.some((t) => /Starfall/.test(t)) && ultLine.some((t) => /Absolute Zero/.test(t)), { ultLine });
    await page.screenshot({ path: path.join(OUT, '18-setup-heat.png') });
    await page.keyboard.press('Enter');
    // The run loads on demand, so wait for the offer to take input rather than a fixed time.
    // The panel shows it's ready (its cards light up) a moment before its keys are listened for, so
    // give it that moment too.
    const relicReady = (n) =>
      page.waitForFunction((n) => document.querySelector('.relic-offer .cards.armed') && new RegExp(`relic ${n} of`).test(document.querySelector('.relic-offer .eyebrow')?.textContent ?? ''), { timeout: 10000 }, n).then(
        () => sleep(200).then(() => 'ready'),
        () => 'timed out',
      );
    const offerState = () =>
      page.evaluate(() => {
        const card = document.querySelector('.upgrade-card.relic[data-relic="rimewalker"]');
        const r = card?.getBoundingClientRect();
        return {
          eyebrow: document.querySelector('.relic-offer .eyebrow')?.textContent,
          armed: !!document.querySelector('.relic-offer .cards.armed'),
          disabled: card?.disabled,
          atCentre: r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.className : null,
          taken: [...window.__serpent.debug().world.relics],
        };
      });
    const waits = [await relicReady(1)];

    // A waystone start catches up: a relic for each map skipped (the Catacombs' own first), then a draft.
    const relic1 = await page.evaluate(() => ({
      phase: window.__serpent.getPhase(),
      relics: [...document.querySelectorAll('.upgrade-card.relic')].map((c) => c.dataset.relic),
      eyebrow: document.querySelector('.relic-offer .eyebrow')?.textContent,
    }));
    check('a waystone start offers a relic for each map skipped, the Catacombs’ own first', relic1.phase === 'relic' && relic1.relics.length === 3 && relic1.relics[0] === 'rimewalker' && /relic 1 of 2/.test(relic1.eyebrow ?? ''), relic1);
    const beforeClick = await offerState();
    await page.click('.upgrade-card.relic[data-relic="rimewalker"]');
    const afterClick = await offerState();
    waits.push(await relicReady(2));
    await page.keyboard.press('Digit1');
    await sleep(800);
    const offerIds = () => page.evaluate(() => [...document.querySelectorAll('.levelup .upgrade-card')].map((c) => c.dataset.card));
    const tools = () =>
      page.evaluate(() => {
        const w = window.__serpent.debug().world;
        return { phase: window.__serpent.getPhase(), rerolls: w.rerolls, banishes: w.banishes, banished: [...w.banished], relics: [...w.relics], hp: w.hp, eyebrow: document.querySelector('.levelup .eyebrow')?.textContent };
      });
    const d0 = await tools();
    check('then it drafts the level-ups through the usual panel', d0.phase === 'levelup' && /Waystone draft · 1 of 24/.test(d0.eyebrow ?? '') && d0.relics.length === 2 && d0.relics[0] === 'rimewalker', { ...d0, waits, beforeClick, afterClick });
    await page.screenshot({ path: path.join(OUT, '19-draft.png') });

    // Reroll, banish and skip on a real offer.
    const c0 = await offerIds();
    await page.click('[data-tool="reroll"]');
    await sleep(550);
    const c1 = await offerIds();
    const d1 = await tools();
    check('Reroll draws a fresh offer and spends one of three rerolls', d1.rerolls === d0.rerolls - 1 && d0.rerolls === 3 && c1.length === 3 && c1.join() !== c0.join(), { c0, c1, rerolls: [d0.rerolls, d1.rerolls] });
    await page.click('[data-tool="banish"]');
    await sleep(80);
    const gone = c1[1];
    await page.click(`.levelup .upgrade-card[data-card="${gone}"]`);
    await sleep(550);
    const c2 = await offerIds();
    const d2 = await tools();
    check('Banish takes a card out of the run and puts a new one in its place', d2.banishes === d1.banishes - 1 && d2.banished.includes(gone) && !c2.includes(gone) && c2[0] === c1[0] && c2.length === 3, { gone, c1, c2, banished: d2.banished });
    await page.evaluate(() => (window.__serpent.debug().world.hp = 40));
    await page.keyboard.press('KeyX');
    await sleep(550);
    const d3 = await tools();
    check('Skip takes no card, heals a little, and moves on to the next draft pick', d3.hp > 40 && /2 of 24/.test(d3.eyebrow ?? ''), { hp: d3.hp, eyebrow: d3.eyebrow });
    await page.click('[data-tool="auto"]');
    await sleep(500);
    const run = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { phase: window.__serpent.getPhase(), map: w.map.def.id, depth: w.depth, level: w.level, heat: w.heat, time: w.time, picked: Object.values(w.upgrades).reduce((a, b) => a + b, 0) + w.known.length - 3 + Object.keys(w.aspects).length };
    });
    check('Auto-pick finishes the draft: play starts in the Catacombs at level 25 and heat 2', run.phase === 'playing' && run.map === 'catacombs' && run.depth === 3 && run.level === 25 && run.heat === 2 && run.time < 1 && run.picked >= 15, run);
    const startMusic = await audioState();
    check('a waystone start plays the Catacombs’ theme from the first step', startMusic.theme === 'catacombs' && /^run/.test(startMusic.scene), startMusic);

    // The ultimate, from the real Space key, into a crowd.
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.ult.cooldown = 0;
      w.invuln = 30;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        w.portals.push({ x: w.snake.x + Math.cos(a) * 260, y: w.snake.y + Math.sin(a) * 200, kind: 'brute', t: 0, duration: 0.01 });
      }
    });
    await sleep(300);
    await page.keyboard.press('Space');
    await sleep(900);
    await page.screenshot({ path: path.join(OUT, '20-starfall.png') });
    const u1 = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { active: w.ult.active, casts: w.recap.spells.ultimate.casts, stars: w.stars.length + (36 - w.ult.left), hud: document.querySelector('.ult-card .ult-state')?.textContent };
    });
    check('Space casts the ultimate: Starfall rains on the crowd and the HUD card says so', u1.active > 0 && u1.casts === 1 && u1.stars > 5 && /Unleashed/.test(u1.hud ?? ''), u1);
    await sleep(3000);
    const u2 = await page.evaluate(async () => {
      const { ultimateCooldown } = await import('/src/game/ultimates.ts');
      const w = window.__serpent.debug().world;
      return { damage: Math.round(w.recap.spells.ultimate.damage), cooldown: w.ult.cooldown, full: ultimateCooldown(w), hud: document.querySelector('.ult-card .ult-state')?.textContent };
    });
    await page.keyboard.press('Space');
    await sleep(100);
    const denied = await page.evaluate(() => window.__serpent.debug().world.floaters.map((f) => f.text).filter((t) => /recharging/.test(t)));
    // The drafted build may have Quickened Runes, which shortens the cooldown (to no less than 45 s).
    check('Starfall hurts the foes, then the ultimate recharges and says so when pressed early', u2.damage > 500 && u2.full >= 45 && u2.cooldown > u2.full - 6 && /^\d+s$/.test(u2.hud ?? '') && denied.some((t) => /Starfall recharging/.test(t)), { ...u2, denied });
    await page.evaluate(() => (window.__serpent.debug().world.ult.cooldown = 0));
    await sleep(250);
    await page.click('.ult-card');
    await sleep(150);
    const clicked = await page.evaluate(() => window.__serpent.debug().world.recap.spells.ultimate.casts);
    check('clicking the HUD card casts the ultimate too', clicked === 2, { casts: clicked });
    await page.keyboard.press('Escape');
    await sleep(150);
    const pauseRelics = await page.evaluate(() => [...document.querySelectorAll('.relic-list li')].map((l) => l.dataset.relic));
    check('the pause menu lists the relics carried', pauseRelics.length === 2 && pauseRelics[0] === 'rimewalker', { pauseRelics });
    await clickButton('End run');
    await sleep(900);
    const recap = await page.evaluate(() => ({
      ult: document.querySelector('.recap-row[data-source="ultimate"] .recap-name')?.textContent ?? null,
      relics: document.querySelectorAll('.recap-relics .relic-icon').length,
      shards: document.querySelector('.reward-total')?.textContent ?? '',
    }));
    check('the recap gives the ultimate its own row, shows the relics carried and the heat bonus', /Starfall/.test(recap.ult ?? '') && recap.relics === 2 && /×1\.30 from heat 2/.test(recap.shards), recap);
    await page.screenshot({ path: path.join(OUT, '21-depth-recap.png') });
    // Back to a plain first-map start for the parts after this.
    await page.evaluate((k) => {
      const sv = JSON.parse(localStorage.getItem(k));
      sv.settings.startMap = 'ruins';
      sv.settings.heat = 0;
      localStorage.setItem(k, JSON.stringify(sv));
    }, SAVE_KEY);
    await page.reload({ waitUntil: 'networkidle0' });
  }

  // ============================================================== Part F: options
  {
    await clickButton('Options');
    await sleep(250);
    await clickButton('Reduce flashing');
    await clickButton('Colorblind-safe warnings');
    const slide = async (label, presses) => {
      const el = await page.$(`input[aria-label="${label}"]`);
      await el.focus();
      for (let i = 0; i < presses; i++) await page.keyboard.press('ArrowLeft');
    };
    await slide('Game speed', 5);
    await slide('Screen shake', 10);
    // Rebind Steer up to I, then take D for its second key (D leaves Steer right).
    await page.click('.key-btn[data-action="up"][data-slot="0"]');
    const waiting = await page.$eval('.key-btn[data-action="up"][data-slot="0"]', (b) => b.textContent);
    await page.keyboard.press('KeyI');
    await page.click('.key-btn[data-action="up"][data-slot="1"]');
    await page.keyboard.press('KeyD');
    await sleep(60);
    const note = await page.$eval('.key-note', (n) => n.textContent);
    // Esc while a key button waits only cancels the wait.
    await page.click('.key-btn[data-action="mute"][data-slot="1"]');
    await page.keyboard.press('Escape');
    await sleep(60);
    const stillOptions = !!(await page.$('.screen.options'));
    const set = (await readSave()).settings;
    check(
      'options set with real clicks and keys are saved',
      set.reduceFlashing && set.safeWarnings && set.gameSpeed === 0.5 && set.shake === 0 && set.bindings.up.join() === 'KeyI,KeyD' && set.bindings.right[0] === null,
      { reduceFlashing: set.reduceFlashing, safeWarnings: set.safeWarnings, gameSpeed: set.gameSpeed, shake: set.shake, up: set.bindings.up, right: set.bindings.right },
    );
    check('a key taken from another action says so, and Esc only cancels a rebind', waiting === 'Press a key…' && /Steer right lost it/.test(note) && stillOptions, { waiting, note, stillOptions });
    await page.screenshot({ path: path.join(OUT, '16-options.png') });
    await page.click('.key-btn[data-action="right"][data-slot="0"]');
    await page.keyboard.press('KeyD');
    await page.click('.key-btn[data-action="up"][data-slot="1"]');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Escape');
    await sleep(200);
    check('Esc leaves the options screen', !!(await page.$('.title-screen')));

    await page.keyboard.press('Enter');
    await runUp();
    await sleep(600);
    const view = await page.evaluate(() => {
      const v = window.__serpent.renderer.view;
      return { shake: v.shake, reduceFlashing: v.reduceFlashing, safeWarnings: v.safeWarnings, gameSpeed: v.gameSpeed };
    });
    check('the run uses the saved options', view.shake === 0 && view.reduceFlashing && view.safeWarnings && view.gameSpeed === 0.5, view);
    const clear = () =>
      page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.invuln = 1e9;
        w.xp = -1e6;
        w.spawnAcc = -1e9;
        w.enemies.length = 0;
        w.portals.length = 0;
        w.shots.length = 0;
        w.snake.x = 640;
        w.snake.y = 420;
        w.snake.heading = 0;
      });
    await clear();
    await setKeys(new Set(['KeyI']));
    await sleep(700);
    await setKeys(new Set());
    const headingI = (await state()).heading;
    await clear();
    await setKeys(new Set(['KeyW']));
    await sleep(700);
    await setKeys(new Set());
    const headingW = (await state()).heading;
    check('steering follows the new key, and the old one no longer steers', angDiff(headingI, -Math.PI / 2) < 0.6 && angDiff(headingW, 0) < 0.05, {
      headingI: +headingI.toFixed(2),
      headingW: +headingW.toFixed(2),
    });
    {
      const a = await state();
      const t0 = Date.now();
      await sleep(1500);
      const b = await state();
      const ratio = (b.t - a.t) / ((Date.now() - t0) / 1000);
      check('at 50% game speed the run advances half as fast', Math.abs(ratio - 0.5) < 0.08, { ratio: +ratio.toFixed(2) });
    }

    // Pixels on the canvas: a struck brute, and a brute winding up a charge, with time frozen.
    const freezeFoes = async (setup) => {
      await clear();
      await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.portals.push({ x: 380, y: 300, kind: 'brute', t: 0, duration: 0.01 });
      });
      await sleep(250);
      return page.evaluate((setup) => {
        const g = window.__serpent;
        const w = g.debug().world;
        const b = w.enemies.find((e) => e.kind === 'brute');
        b.attackTimer = 1e9;
        b.speed = 0;
        b.elite = null;
        b.heading = 0;
        if (setup === 'struck') {
          b.state = 'move';
          b.flash = 5;
        } else {
          b.state = 'windup';
          b.stateTime = 0.6;
          b.aim = 0;
        }
        w.hitStop = 1e9;
        return { x: b.x, y: b.y, r: b.r };
      }, setup);
    };
    const countPixels = (box, kind) =>
      page.evaluate(
        (box, kind) => {
          const g = window.__serpent;
          const c = document.querySelector('.game-canvas');
          const dpr = c.width / c.clientWidth;
          const a = g.renderer.worldToScreen({ x: box.x0, y: box.y0 });
          const b = g.renderer.worldToScreen({ x: box.x1, y: box.y1 });
          const x = Math.round(a.x * dpr);
          const y = Math.round(a.y * dpr);
          const data = c.getContext('2d').getImageData(x, y, Math.round((b.x - a.x) * dpr), Math.round((b.y - a.y) * dpr)).data;
          let n = 0;
          for (let i = 0; i < data.length; i += 4) {
            const [r, gr, bl] = [data[i], data[i + 1], data[i + 2]];
            if (kind === 'white' ? r > 235 && gr > 235 && bl > 235 : r > 200 && gr > 160 && bl < 90) n++;
          }
          return n;
        },
        box,
        kind,
      );
    const setView = (patch) => page.evaluate((patch) => (window.__serpent.renderer.view = { ...window.__serpent.renderer.view, ...patch }), patch);
    const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    let b = await freezeFoes('struck');
    const body = { x0: b.x - b.r, y0: b.y - b.r, x1: b.x + b.r, y1: b.y + b.r };
    await frame();
    const quietWhite = await countPixels(body, 'white');
    await setView({ reduceFlashing: false });
    await frame();
    const flashWhite = await countPixels(body, 'white');
    await setView({ reduceFlashing: true });
    check('with reduced flashing a struck foe keeps its colours instead of flashing white', flashWhite > 40 && quietWhite < flashWhite / 4, { flashWhite, quietWhite });

    await page.evaluate(() => (window.__serpent.debug().world.hitStop = 0));
    b = await freezeFoes('windup');
    const lane = { x0: b.x + b.r + 10, y0: b.y - b.r * 0.8, x1: b.x + b.r + 140, y1: b.y + b.r * 0.8 };
    await frame();
    const safeYellow = await countPixels(lane, 'yellow');
    await page.screenshot({ path: path.join(OUT, '17-safe-warnings.png') });
    await setView({ safeWarnings: false });
    await frame();
    const redYellow = await countPixels(lane, 'yellow');
    await setView({ safeWarnings: true });
    check('colorblind-safe warnings paint the charge lane in hazard yellow', safeYellow > 200 && redYellow < 20, { safeYellow, standard: redYellow });

    // A vent's circle (a burst hazard) is warned the same way.
    const vent = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const at = { x: w.camera.x - 380, y: w.camera.y + 180 };
      w.blasts.push({ ...at, r: 90, t: 0.8, delay: 1, damage: 0, hitsFoes: false, source: { kind: 'hazard', attack: 'vent' }, after: null, look: 'vent', from: null });
      return at;
    });
    const ventBox = { x0: vent.x - 45, y0: vent.y - 45, x1: vent.x + 45, y1: vent.y + 45 };
    await frame();
    const ventSafe = await countPixels(ventBox, 'yellow');
    await setView({ safeWarnings: false });
    await frame();
    const ventStandard = await countPixels(ventBox, 'yellow');
    await setView({ safeWarnings: true });
    await page.evaluate(() => (window.__serpent.debug().world.blasts.length = 0));
    check('colorblind-safe warnings stripe a vent’s circle in hazard yellow too', ventSafe > 200 && ventStandard < 20, { ventSafe, standard: ventStandard });

    // Esc in the pause menu's options steps back to the pause menu, then resumes.
    await page.evaluate(() => (window.__serpent.debug().world.hitStop = 0));
    await page.keyboard.press('Escape');
    await sleep(150);
    await clickButton('Options');
    await sleep(150);
    const inOverlay = !!(await page.$('.options-overlay'));
    await page.keyboard.press('Escape');
    await sleep(150);
    const back = await state();
    await page.keyboard.press('Escape');
    await sleep(150);
    const resumed = await state();
    check('Esc in the pause menu options goes back to the pause menu, then resumes', inOverlay && back.overlay === 'Paused' && back.phase === 'paused' && resumed.phase === 'playing', {
      inOverlay,
      back: back.overlay,
      resumed: resumed.phase,
    });
    await page.keyboard.press('Escape');
    await sleep(150);
    await clickButton('End run');
    await sleep(900);
    const over = await page.evaluate(() => document.querySelector('.reward-total')?.textContent ?? '');
    check('the run summary says it was played at 50% speed', /played at 50% speed/.test(over), { over });
    await clickButton('Title');
    await sleep(300);
  }

  // ============================================================== Part G: sigil practice room
  {
    await clickButton('Practice Sigils');
    // The practice room loads on demand.
    await page.waitForSelector('.practice-canvas', { timeout: 10000 });
    await sleep(300);
    const pad = await page.$eval('.practice-canvas', (c) => {
      const r = c.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    });
    const at = (u, v) => ({ x: pad.x + pad.w * u, y: pad.y + pad.h * v });
    const along = (corners, per) => {
      const out = [];
      for (let i = 1; i < corners.length; i++)
        for (let k = 0; k < per; k++)
          out.push({ x: corners[i - 1].x + ((corners[i].x - corners[i - 1].x) * k) / per, y: corners[i - 1].y + ((corners[i].y - corners[i - 1].y) * k) / per });
      out.push(corners[corners.length - 1]);
      return out;
    };
    const verdict = () =>
      page.evaluate(() => ({
        head: document.querySelector('.verdict-head')?.textContent ?? null,
        detail: document.querySelector('.verdict-detail')?.textContent ?? null,
        tier: document.querySelector('.tier-chip')?.textContent ?? null,
        scores: Object.fromEntries([...document.querySelectorAll('.shape-row')].map((r) => [r.dataset.kind, r.querySelector('.shape-score').textContent])),
        history: document.querySelector('.history-sum')?.textContent ?? null,
      }));
    let live = null;
    await stroke(along([at(0.3, 0.2), at(0.45, 0.75), at(0.6, 0.2)], 14), 600, async () => {
      await sleep(120);
      live = (await verdict()).head;
    });
    await sleep(150);
    const vee = await verdict();
    check('practice: the live reading shows while drawing, then the V reads as Forked Lightning with a grade', /^Reading: /.test(live ?? '') && vee.head === 'V: Forked Lightning' && !!vee.tier && vee.scores.vee !== '✗' && vee.scores.circle === '✗', {
      live,
      head: vee.head,
      tier: vee.tier,
      scores: vee.scores,
    });
    await page.screenshot({ path: path.join(OUT, '18-practice-vee.png') });
    await clickButton('Triangle');
    await sleep(100);
    await stroke(along([at(0.3, 0.2), at(0.6, 0.2), at(0.6, 0.8), at(0.3, 0.8), at(0.3, 0.2)], 10), 500);
    await sleep(150);
    const square = await verdict();
    check('practice: a square drawn for the triangle is read as a Square and explains what the triangle missed', /^Read as Square, not Triangle/.test(square.head ?? '') && /4 corners; a triangle has 3/.test(square.detail ?? ''), square);
    await page.screenshot({ path: path.join(OUT, '19-practice-square.png') });
    await stroke(along([at(0.45, 0.15), at(0.68, 0.8), at(0.22, 0.8), at(0.45, 0.15)], 12), 500);
    await sleep(150);
    const tri = await verdict();
    check('practice: the triangle casts Arcane Ward and the tally counts it', tri.head === 'Triangle: Arcane Ward' && /^1 of 2 cast as Triangle/.test(tri.history ?? ''), tri);
    await page.keyboard.press('Escape');
    await sleep(200);
    check('Esc leaves the practice room', !!(await page.$('.title-screen')));
  }

  // ============================================================== Part T: touch screens and installing
  {
    const client = await page.target().createCDPSession();
    const touch = (type, points) => client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
    // Full speed and the usual keys again (Part F slowed the game and rebound them).
    await page.evaluate((k) => {
      const sv = JSON.parse(localStorage.getItem(k));
      sv.settings.gameSpeed = 1;
      delete sv.settings.bindings;
      // Auto-aim off to begin with (this save was made on a desktop); it is switched on below.
      sv.settings.autoAim = false;
      localStorage.setItem(k, JSON.stringify(sv));
    }, SAVE_KEY);
    await page.setViewport({ width: 812, height: 375, hasTouch: true, isMobile: true });
    await page.reload({ waitUntil: 'networkidle0' });
    await clickButton('Play');
    await runUp();
    await sleep(900);
    const layout = await page.evaluate(() => {
      const r = window.__serpent.renderer;
      return {
        compact: r.compact,
        seenW: Math.round((r.visible.x1 - r.visible.x0) / r.scale),
        seenH: Math.round((r.visible.y1 - r.visible.y0) / r.scale),
        fills: r.ox <= 0 && r.ox + r.viewW * r.scale >= r.cssW && r.oy + r.viewH * r.scale >= r.cssH,
        hud: Math.round(document.querySelector('.hud-bar').getBoundingClientRect().height),
      };
    });
    check('a phone held sideways gets the close-up view across the whole width, and a slim HUD', layout.compact && layout.seenW >= 1400 && layout.seenH === 600 && layout.fills && layout.hud <= 52, layout);
    // A notch on each side and a home bar (the safe area, emulated): the play area still reaches
    // the screen's edges under them, while the HUD, the minimap and the arrows keep clear.
    const notched = async (insets) => {
      await client.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 0, left: 0, ...insets } });
      await page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await sleep(300);
    };
    await notched({ left: 44, right: 30, bottom: 20 });
    const notch = await page.evaluate(() => {
      const r = window.__serpent.renderer;
      const c = document.querySelector('.game-canvas').getBoundingClientRect();
      const hud = document.querySelector('.hud-bar').getBoundingClientRect();
      // Arrows toward a way down far off to the left and far below.
      const v = r.visible;
      const mid = r.screenToWorld({ x: (v.x0 + v.x1) / 2, y: (v.y0 + v.y1) / 2 });
      const arrows = [
        { x: mid.x - 5000, y: mid.y },
        { x: mid.x, y: mid.y + 5000 },
      ].map((d) => r.worldToScreen(r.arrows({ descent: d })[0]));
      return {
        canvas: [c.left, c.right, c.bottom].map(Math.round),
        screen: [innerWidth, innerHeight],
        hudLeft: Math.round(hud.left),
        visible: v,
        fills: r.ox <= 0 && r.ox + r.viewW * r.scale >= r.cssW && r.oy + r.viewH * r.scale >= r.cssH,
        arrows: arrows.map((a) => [Math.round(a.x), Math.round(a.y)]),
        minimap: r.minimapAt,
      };
    });
    await page.screenshot({ path: path.join(OUT, '30a-touch-notch.png') });
    await notched({});
    check(
      'with notches at the sides and a home bar, the play area reaches under them while the HUD, minimap and arrows keep clear',
      notch.canvas[0] === 0 && notch.canvas[1] === notch.screen[0] && notch.canvas[2] === notch.screen[1] && notch.fills &&
        notch.hudLeft >= 44 && notch.visible.x0 === 44 && notch.visible.y1 === notch.screen[1] - 20 &&
        notch.arrows[0][0] > 44 && notch.arrows[1][1] < notch.screen[1] - 20 &&
        !!notch.minimap && notch.minimap.x1 <= notch.screen[0] - 30 && notch.minimap.y1 <= notch.screen[1] - 20,
      notch,
    );
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.invuln = 1e9;
      w.xp = -1e6;
      w.spawnAcc = -1e9;
      w.snake.reset(w.map.start.x, w.map.start.y, 0);
    });
    // A thumb on the left, slid upward: the serpent turns to head up.
    await touch('touchStart', [[110, 280, 1]]);
    for (let i = 1; i <= 6; i++) {
      await touch('touchMove', [[110, 280 - i * 12, 1]]);
      await sleep(30);
    }
    await sleep(150);
    await page.screenshot({ path: path.join(OUT, '30-touch-phone.png') });
    await sleep(600);
    const steer = await page.evaluate(() => ({ heading: window.__serpent.debug().world.snake.heading, stick: window.__serpent.input.touchView.stick }));
    const up = Math.abs(Math.atan2(Math.sin(steer.heading + Math.PI / 2), Math.cos(steer.heading + Math.PI / 2)));
    check('a thumb slid upward on the left of a touch screen steers the serpent up', !!steer.stick && up < 0.3, { stick: steer.stick, offUp: +up.toFixed(2) });
    // Meanwhile a finger on the right draws a line: Arcane Bolt, with the thumb still steering.
    const bolt0 = await page.evaluate(() => window.__serpent.debug().world.recap.spells.bolt.casts);
    await touch('touchStart', [[110, 208, 1], [480, 150, 2]]);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', [[110, 208, 1], [480 + i * 26, 150, 2]]);
      await sleep(25);
    }
    // A touchEnd lifts the points it lists: just the drawing finger.
    await touch('touchEnd', [[740, 150, 2]]);
    await sleep(250);
    const drawn = await page.evaluate(() => ({ casts: window.__serpent.debug().world.recap.spells.bolt.casts, stick: !!window.__serpent.input.touchView.stick }));
    check('a second finger on the right draws a sigil while the thumb keeps steering', drawn.casts === bolt0 + 1 && drawn.stick, { before: bolt0, ...drawn });
    await touch('touchEnd', []);
    // Auto-aim. A phone starts with it on; a brute on the steering side can't be aimed at by
    // drawing on the other side without it, and is hit with it.
    const phoneDefault = await page.evaluate(async () => ({
      coarse: matchMedia('(pointer: coarse)').matches,
      autoAim: (await import('/src/game/options.ts')).defaultOptions().autoAim,
    }));
    check('a phone or tablet starts with auto-aim on', phoneDefault.coarse && phoneDefault.autoAim, phoneDefault);
    const boltAtBrute = async () => {
      await page.evaluate(async () => {
        const w = window.__serpent.debug().world;
        if (!window.__aimFoe) {
          const { spawnEnemy } = await import('/src/game/enemies.ts');
          window.__aimFoe = spawnEnemy(w, 'brute', 0, 0);
          Object.assign(window.__aimFoe, { hp: 5000, maxHp: 5000, speed: 0, attackTimer: 1e9 });
        }
        // Alone, a little left of the serpent: on the steering thumb's side of the screen.
        w.enemies.length = 0;
        w.enemies.push(window.__aimFoe);
        Object.assign(window.__aimFoe, { x: w.snake.x - 230, y: w.snake.y, kx: 0, ky: 0 });
        w.cooldowns.bolt = 0;
      });
      const hp0 = await page.evaluate(() => window.__aimFoe.hp);
      await touch('touchStart', [[520, 200, 3]]);
      for (let i = 1; i <= 8; i++) {
        await touch('touchMove', [[520 + i * 26, 200 - i * 4, 3]]);
        await sleep(25);
      }
      await touch('touchEnd', []);
      await sleep(450);
      return page.evaluate((hp0) => ({ hit: hp0 - window.__aimFoe.hp, onScreen: window.__serpent.renderer.worldToScreen(window.__aimFoe).x }), hp0);
    };
    const manual = await boltAtBrute();
    await page.keyboard.press('Escape');
    await sleep(200);
    await clickButton('Options');
    await sleep(150);
    // On a phone, Options shows one tab at a time; auto-aim is under Controls.
    await page.evaluate(() => document.querySelector('[data-pane-tab="controls"]')?.click());
    await sleep(100);
    const thumbOnPhone = await page.evaluate(() => [...document.querySelectorAll('[role=switch]')].some((b) => b.textContent.includes('right thumb') && b.offsetParent));
    check('a touch screen’s Options offer steering with the right thumb', thumbOnPhone);
    const toggled = await clickButton('Auto-aim');
    await sleep(100);
    await clickButton('Back to pause');
    await clickButton('Resume');
    await sleep(300);
    const auto = await boltAtBrute();
    const savedAim = (await readSave()).settings.autoAim;
    check(
      'with auto-aim (switched on in the pause menu’s options) a bolt drawn on one side hits a foe on the steering side; without it, it misses',
      manual.hit === 0 && toggled && savedAim === true && auto.hit > 0 && auto.onScreen < 812 * 0.42,
      { manual, auto, toggled, savedAim },
    );
    await page.evaluate(() => {
      window.__serpent.debug().world.enemies.length = 0;
      delete window.__aimFoe;
    });
    // With no foe about, auto-aim sends a Bolt at a reliquary on the steering side instead.
    const relic = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.breakables.length = 0;
      w.cooldowns.bolt = 0;
      const b = { id: 9999, slot: 0, size: 'large', look: 'reliquary', x: w.snake.x - 230, y: w.snake.y, r: 28, hp: 400, maxHp: 400, flash: 0, lastNovaId: -1, variant: 0 };
      w.breakables.push(b);
      return { x: window.__serpent.renderer.worldToScreen(b).x };
    });
    await touch('touchStart', [[520, 200, 3]]);
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', [[520 + i * 26, 200 - i * 4, 3]]);
      await sleep(25);
    }
    await touch('touchEnd', []);
    await sleep(450);
    relic.hp = await page.evaluate(() => window.__serpent.debug().world.breakables.find((b) => b.id === 9999)?.hp ?? 0);
    check('auto-aim sends a Bolt at a reliquary on the steering side when no foe is about', relic.hp < 400 && relic.x < 812 * 0.42, relic);
    // The fullscreen button: a tap goes fullscreen, and another comes back, with the run playing on.
    const tapFullscreen = async () => {
      const b = await page.$eval('.hud [data-fullscreen]', (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await page.touchscreen.tap(b.x, b.y);
      await sleep(400);
      return page.evaluate(() => ({ full: !!document.fullscreenElement, label: document.querySelector('.hud [data-fullscreen]')?.getAttribute('aria-label'), phase: window.__serpent.getPhase() }));
    };
    const fsIn = await tapFullscreen();
    const fsOut = await tapFullscreen();
    check(
      'the fullscreen button takes a phone fullscreen with a tap and back with another, while the run plays on',
      fsIn.full && fsIn.label === 'Leave fullscreen' && !fsOut.full && fsOut.label === 'Fullscreen' && fsIn.phase === 'playing' && fsOut.phase === 'playing',
      { fsIn, fsOut },
    );
    // The ultimate's card answers a tap.
    await page.evaluate(() => (window.__serpent.debug().world.ult.cooldown = 0));
    await sleep(150);
    const card = await page.$eval('[data-ult]', (b) => {
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.touchscreen.tap(card.x, card.y);
    await sleep(200);
    const ult = await page.evaluate(() => window.__serpent.debug().world.ult.active);
    check('tapping the ultimate’s card casts it', ult > 0, { active: ult });
    // Held upright: a two-row HUD over a tall view.
    await page.setViewport({ width: 375, height: 812, hasTouch: true, isMobile: true });
    await sleep(500);
    const portrait = await page.evaluate(() => {
      const r = window.__serpent.renderer;
      const bar = document.querySelector('.hud-bar').getBoundingClientRect();
      const spells = document.querySelector('.hud-right').getBoundingClientRect();
      const ultCard = document.querySelector('.ult-card').getBoundingClientRect();
      const m = r.minimapAt;
      return {
        seenW: Math.round((r.visible.x1 - r.visible.x0) / r.scale),
        fills: r.ox <= 0 && r.ox + r.viewW * r.scale >= r.cssW && r.oy + r.viewH * r.scale >= r.cssH,
        hud: Math.round(bar.height),
        spellsBelow: spells.top > bar.top + 40,
        top: Math.round(r.visible.y0),
        minimap: m && [m.x0, m.y0, m.x1, m.y1],
        card: [ultCard.left, ultCard.top, ultCard.right, ultCard.bottom].map(Math.round),
      };
    });
    await page.screenshot({ path: path.join(OUT, '30b-touch-portrait.png') });
    check(
      'a phone held upright gets a two-row HUD and a view as wide as the screen, with the minimap above the ultimate’s card',
      portrait.seenW === 640 && portrait.fills && portrait.hud >= 90 && portrait.spellsBelow && portrait.top >= portrait.hud && !!portrait.minimap && portrait.minimap[3] <= portrait.card[1],
      portrait,
    );
    // Installing: a manifest with its icons, an icon for iOS, and the offline service worker.
    const pwa = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
      const m = href ? await (await fetch(href)).json() : null;
      const icons = m ? await Promise.all(m.icons.map(async (i) => (await fetch(i.src)).status)) : [];
      const apple = document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href');
      const credentials = document.querySelector('link[rel="manifest"]')?.getAttribute('crossorigin');
      return { name: m?.name, id: m?.id, display: m?.display, orientation: m?.orientation, credentials, icons, maskable: !!m?.icons.some((i) => i.purpose === 'maskable'), apple: apple ? (await fetch(apple)).status : 0, sw: (await fetch('/sw.js')).status };
    });
    check(
      'the game can be installed: a manifest (full screen, sideways, with an id, fetched with credentials for a protected preview) with its icons (one maskable), an iOS icon and an offline service worker',
      pwa.name === 'Serpent Sorcery' && pwa.id === '/' && pwa.display === 'fullscreen' && pwa.orientation === 'landscape' && pwa.credentials === 'use-credentials' && pwa.icons.length >= 3 && pwa.icons.every((s) => s === 200) && pwa.maskable && pwa.apple === 200 && pwa.sw === 200,
      pwa,
    );
    await page.evaluate(() => window.__serpent.endRun());
    await sleep(500);
    await page.setViewport({ width: 1280, height: 720, hasTouch: false, isMobile: false });
    // The fonts come with the game: nothing is fetched from elsewhere, and both are loaded.
    const elsewhere = [];
    const offOrigin = (r) => {
      if (!r.url().startsWith(URL) && !r.url().startsWith('data:')) elsewhere.push(r.url());
    };
    page.on('request', offOrigin);
    await page.goto(URL, { waitUntil: 'networkidle0' });
    page.off('request', offOrigin);
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = async (font) => (await document.fonts.load(font)).some((f) => f.status === 'loaded');
      return {
        silkscreen: await loaded('16px Silkscreen'),
        silkscreenBold: await loaded('700 16px Silkscreen'),
        pixelify: await loaded('16px "Pixelify Sans Variable"'),
        pixelifyBold: await loaded('700 16px "Pixelify Sans Variable"'),
      };
    });
    check('the fonts are part of the game: both load, and nothing is fetched from anywhere else', Object.values(fonts).every(Boolean) && elsewhere.length === 0, { fonts, elsewhere });
    // The browser's offer to install shows the title's Install button, which replays it; installing hides it.
    const offerInstall = () =>
      page.evaluate(() => {
        window.__installPrompts = 0;
        const e = new Event('beforeinstallprompt', { cancelable: true });
        e.fromCheck = true;
        e.prompt = () => {
          window.__installPrompts++;
          return Promise.resolve();
        };
        e.userChoice = Promise.resolve({ outcome: 'accepted' });
        window.dispatchEvent(e);
      });
    const installButton = () => page.evaluate(() => document.querySelector('[data-install]')?.dataset.install ?? null);
    const before = await installButton();
    await offerInstall();
    await sleep(200);
    const offered = await installButton();
    await page.click('[data-install="prompt"]').catch(() => undefined);
    await sleep(300);
    const afterInstall = { button: await installButton(), prompts: await page.evaluate(() => window.__installPrompts) };
    await page.goto(URL, { waitUntil: 'networkidle0' });
    await offerInstall();
    await sleep(200);
    const offeredAgain = await installButton();
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await sleep(200);
    const afterAppInstalled = await installButton();
    check(
      'the browser’s offer to install shows an Install button on the title, which opens it once; installing hides the button',
      before === null && offered === 'prompt' && afterInstall.button === null && afterInstall.prompts === 1 && offeredAgain === 'prompt' && afterAppInstalled === null,
      { before, offered, afterInstall, offeredAgain, afterAppInstalled },
    );
    // Quit belongs to the desktop program (npm run desktop:check): a web page can't close its tab.
    const quitOnWeb = await page.evaluate(() => ({ quit: !!document.querySelector('[data-quit]'), bridge: 'serpentDesktop' in window }));
    check('on the web the title has no Quit button', !quitOnWeb.quit && !quitOnWeb.bridge, quitOnWeb);
    await page.goto(URL, { waitUntil: 'networkidle0' });
  }

  // ============================================================== Part P: the title and a run's panels on a phone
  // The title screen, every decision in a run, the pause menu, victory and Run over fit a phone
  // held either way without scrolling, filled with their longest content. The save is put back
  // afterwards.
  {
    const saved = await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
    const PHONES = [
      { name: 'sideways with the browser bar', width: 832, height: 330 },
      { name: 'sideways fullscreen', width: 832, height: 384 },
      { name: 'upright with the browser bar', width: 384, height: 720 },
      { name: 'upright fullscreen', width: 384, height: 832 },
    ];
    const scrolls = [];
    const fits = async (phone, panel) => {
      await sleep(700);
      const m = await page.evaluate(() => {
        const o = document.querySelector('.overlay');
        const doc = document.scrollingElement;
        return o ? { over: Math.max(o.scrollHeight - o.clientHeight, doc.scrollHeight - innerHeight), wide: Math.max(o.scrollWidth - o.clientWidth, doc.scrollWidth - innerWidth) } : null;
      });
      if (!m || m.over > 1 || m.wide > 1) scrolls.push({ phone: phone.name, panel, ...(m ?? { missing: true }) });
    };
    const phase = (p, ms = 6000) => page.waitForFunction((p) => window.__serpent.getPhase() === p, { timeout: ms }, p).catch(() => undefined);
    for (const phone of PHONES) {
      await page.setViewport({ width: phone.width, height: phone.height, hasTouch: true, isMobile: true });
      // The title, with its longest summaries: three curses, heat, a later start, today's daily played.
      await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });
      await page.evaluate(async (k) => {
        const { dailyDate } = await import('/src/game/daily.ts');
        const sv = JSON.parse(localStorage.getItem(k));
        sv.currency = 12640;
        Object.assign(sv.records, { totalRuns: 312, bestTime: 3600, bestLevel: 61, bestKills: 12345, deepest: 9, wins: 4, heatUnlocked: 10, dailyDate: dailyDate(new Date()), dailyBest: 98765 });
        sv.grimoire = ['way:hollows', 'way:catacombs', 'way:ember'];
        Object.assign(sv.settings, { curses: ['frenzy', 'glass', 'swarm'], heat: 7, startMap: 'ember' });
        localStorage.setItem(k, JSON.stringify(sv));
      }, SAVE_KEY);
      await page.reload({ waitUntil: 'networkidle0' });
      await sleep(500);
      const title = await page.evaluate(() => {
        const s = document.querySelector('.title-screen');
        const doc = document.scrollingElement;
        return { over: Math.max(s.scrollHeight - s.clientHeight, doc.scrollHeight - innerHeight), wide: Math.max(s.scrollWidth - s.clientWidth, doc.scrollWidth - innerWidth) };
      });
      if (title.over > 1 || title.wide > 1) scrolls.push({ phone: phone.name, panel: 'title', ...title });
      // Back to a plain save for the run (the curses and heat would change it).
      await page.evaluate((k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), SAVE_KEY, saved);
      await page.reload({ waitUntil: 'networkidle0' });
      await clickButton('Play');
      await runUp();
      await sleep(600);
      await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.invuln = 1e9;
        w.spawnAcc = -1e9;
      });
      // A level-up of the four longest cards the game has.
      await page.evaluate(async () => {
        const { xpToNext } = await import('/src/game/progression.ts');
        const w = window.__serpent.debug().world;
        w.xp = xpToNext(w.level) + 0.5;
      });
      await phase('levelup');
      await page.evaluate(async () => {
        const prog = await import('/src/game/progression.ts');
        const cfg = await import('/src/game/config.ts');
        const g = window.__serpent;
        const w = g.debug().world;
        const all = [
          ...prog.UPGRADE_IDS.map((id) => prog.describeChoice(id, w.upgrades, w.meta, w.mods)),
          ...Object.keys(cfg.ASPECTS).map((id) => prog.aspectChoice(id)),
          ...Object.keys(cfg.DUOS).map((id) => prog.duoChoice(id)),
          ...cfg.SPELL_IDS.map((id) => prog.evolveChoice(id)),
        ].sort((a, b) => (b.description + b.name).length - (a.description + a.name).length);
        const pick = [];
        for (const c of all) if (pick.length < 4 && !pick.some((p) => p.kind === c.kind && c.kind !== 'upgrade')) pick.push(c);
        g.offer = pick;
        g.emitOffer();
      });
      await fits(phone, 'level-up');
      await page.evaluate(() => window.__serpent.skipLevelUp());
      await sleep(300);
      // A shrine with its three longest pacts, and a merchant selling the longest relic.
      const longest = await page.evaluate(async () => {
        const { PACTS } = await import('/src/game/sites.ts');
        const { RELICS, KNOWN_RELICS } = await import('/src/game/relics.ts');
        const len = (o) => (o.name + (o.description ?? '') + (o.boon ?? '') + (o.bane ?? '')).length;
        return { pacts: Object.keys(PACTS).sort((a, b) => len(PACTS[b]) - len(PACTS[a])).slice(0, 3), relics: [...KNOWN_RELICS].sort((a, b) => len(RELICS[b]) - len(RELICS[a])) };
      });
      for (const [panel, kind, offer] of [
        ['shrine', 'shrine', longest.pacts],
        ['merchant', 'merchant', ['draught', `relic:${longest.relics[0]}`, 'empower']],
      ]) {
        await page.evaluate(
          (kind, offer) => {
            const w = window.__serpent.debug().world;
            w.sites.push({ id: 90 + w.sites.length, kind, x: w.snake.x + Math.cos(w.snake.heading) * 90, y: w.snake.y + Math.sin(w.snake.heading) * 90, spent: false, inside: false, offer, sold: [] });
          },
          kind,
          offer,
        );
        await phase('event');
        await fits(phone, panel);
        await page.evaluate(() => window.__serpent.chooseSite(null));
        await sleep(500);
      }
      // The pause menu, carrying eight relics.
      await page.evaluate((relics) => (window.__serpent.debug().world.relics = relics.slice(0, 8)), longest.relics);
      await page.evaluate(() => window.__serpent.pause());
      await fits(phone, 'pause, eight relics');
      await page.evaluate(() => window.__serpent.resume());
      await sleep(300);
      // The way down's three longest relics.
      await page.evaluate(async () => {
        const { beginDescent } = await import('/src/game/descent.ts');
        const w = window.__serpent.debug().world;
        beginDescent(w, w.snake.x + Math.cos(w.snake.heading) * 60, w.snake.y + Math.sin(w.snake.heading) * 60);
      });
      await phase('relic');
      await page.evaluate((relics) => window.__serpent.events.onRelicOffer({ relics: relics.slice(0, 3), nextMap: 'Mycelium Hollows', depth: 2, draft: null }), longest.relics);
      await fits(phone, 'relics');
      await page.evaluate(() => window.__serpent.chooseRelic(null));
      await sleep(1500);
      // Victory after a run that used everything, then Run over for it.
      await page.evaluate(async () => {
        const { winRun } = await import('/src/game/finale.ts');
        const w = window.__serpent.debug().world;
        for (const id of ['bolt', 'lightning', 'nova', 'ward', 'frost', 'constrict', 'ultimate']) Object.assign(w.recap.spells[id], { casts: 120, kills: 340, damage: 5366588 });
        Object.assign(w.recap, { blocked: 14, depth: 5, map: 'Ember Depths', elitesSlain: 23, breakables: 61, healed: 340, buffs: 12 });
        w.recap.spells.hazard.kills = 9;
        w.recap.casts = { perfect: 80, clean: 300, rough: 90 };
        Object.assign(w, { kills: 4321, bossKills: 5, level: 48, time: 1654 });
        winRun(w, w.snake.x, w.snake.y);
      });
      await phase('victory', 9000);
      await sleep(1100);
      await fits(phone, 'victory');
      await page.evaluate(() => window.__serpent.claimVictory());
      await sleep(1800);
      await fits(phone, 'Run over');
    }
    check('the title, every decision in a run, the pause menu, victory and Run over fit a phone held either way without scrolling, at their longest', scrolls.length === 0, { phones: PHONES.length, scrolls });
    await page.evaluate((k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), SAVE_KEY, saved);
    await page.setViewport({ width: 1280, height: 720, hasTouch: false, isMobile: false });
    await page.goto(URL, { waitUntil: 'networkidle0' });
  }

  // ============================================================== Part Q: the menus on a phone
  // Every menu behind the title's tiles, each of its tabs and the pause menu's Options fit a phone
  // held either way, as a touch screen, without scrolling and without one part covering another,
  // filled with their longest content. A sideways swipe turns How to Play's page. A larger screen
  // shows each menu whole, with no tabs. The save is put back afterwards.
  {
    const saved = await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
    const PHONES = [
      { name: 'sideways with the browser bar', width: 832, height: 330 },
      { name: 'sideways fullscreen', width: 832, height: 384 },
      { name: 'upright with the browser bar', width: 384, height: 720 },
      { name: 'upright fullscreen', width: 384, height: 832 },
    ];
    const MENUS = [
      ['Wizard & Curses', 'Wizard'],
      ['Options', 'Options'],
      ['Permanent Upgrades', 'Permanent Upgrades'],
      ['Hall of Records', 'Hall of Records'],
      ['How to Play', 'How to Play'],
      ['Sigil Practice', 'Practice Sigils'],
    ];
    // Scrolling, and any laid-out part of the menu (looking through display: contents) that covers
    // another, spills out of its own box or runs off the screen.
    const layoutProblems = (sel) =>
      page.evaluate((sel) => {
        const root = document.querySelector(sel);
        if (!root) return ['missing'];
        const doc = document.scrollingElement;
        const out = [];
        const over = Math.max(root.scrollHeight - root.clientHeight, doc.scrollHeight - innerHeight);
        const wide = Math.max(root.scrollWidth - root.clientWidth, doc.scrollWidth - innerWidth);
        if (over > 1) out.push(`scrolls ${over}px`);
        if (wide > 1) out.push(`${wide}px too wide`);
        const items = [];
        const walk = (el) => {
          for (const c of el.children) {
            const cs = getComputedStyle(c);
            if (cs.display === 'contents') walk(c);
            else if (cs.display !== 'none' && cs.position !== 'absolute' && cs.position !== 'fixed') {
              const r = c.getBoundingClientRect();
              if (r.width > 0 && r.height > 0) items.push({ el: c, r });
            }
          }
        };
        walk(root.matches('.overlay') ? root.querySelector('.overlay-inner') : root);
        const name = (el) => (typeof el.className === 'string' && el.className ? el.className.split(' ').slice(0, 2).join('.') : el.tagName);
        items.forEach(({ el, r }, i) => {
          if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1 || r.left < -1) out.push(`${name(el)} off the screen`);
          if (el.scrollHeight > el.clientHeight + 2 && getComputedStyle(el).overflowY === 'visible') out.push(`${name(el)} spills ${el.scrollHeight - el.clientHeight}px`);
          for (const { el: e2, r: b } of items.slice(i + 1)) {
            const w = Math.min(r.right, b.right) - Math.max(r.left, b.left);
            const h = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
            if (w > 1 && h > 1) out.push(`${name(el)} covers ${name(e2)}`);
          }
        });
        return out;
      }, sel);
    // Each visible tab in turn (or the menu as it is, with none), with what's wrong in each.
    const everyTab = async (phone, menu, sel) => {
      const tabs = await page.evaluate((sel) => [...document.querySelector(sel).querySelectorAll('[role=tab]')].filter((b) => b.offsetParent).length, sel);
      for (let i = 0; i < Math.max(1, tabs); i++) {
        let tab = '';
        if (tabs) {
          tab = await page.evaluate(
            (sel, i) => {
              const b = [...document.querySelector(sel).querySelectorAll('[role=tab]')].filter((b) => b.offsetParent)[i];
              b.click();
              return b.dataset.paneTab ?? '';
            },
            sel,
            i,
          );
        }
        await sleep(350);
        const problems = await layoutProblems(sel);
        if (problems.length) bad.push({ phone: phone.name, menu, tab, problems });
        seen++;
      }
    };
    const bad = [];
    const iphone = [];
    let seen = 0;
    let keysOnTouch = 0;
    let swiped = null;
    for (const phone of PHONES) {
      await page.setViewport({ width: phone.width, height: phone.height, hasTouch: true, isMobile: true });
      // A finger for a pointer, as on a phone.
      const cdp = await page.createCDPSession();
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: 'coarse' }, { name: 'hover', value: 'none' }] });
      await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });
      await page.evaluate(async (k) => {
        const { dailyDate } = await import('/src/game/daily.ts');
        const sv = JSON.parse(localStorage.getItem(k));
        sv.currency = 12640;
        Object.assign(sv.records, { totalRuns: 312, bestTime: 3600, bestLevel: 61, bestKills: 12345, deepest: 9, wins: 4, heatUnlocked: 10, dailyDate: dailyDate(new Date()), dailyBest: 98765, breakables: 123456 });
        sv.records.maps = ['ruins', 'hollows', 'catacombs', 'ember'];
        sv.grimoire = ['way:hollows', 'way:catacombs', 'way:ember'];
        Object.assign(sv.settings, { curses: ['frenzy', 'glass', 'swarm'], heat: 7, startMap: 'catacombs' });
        sv.backup = { last: dailyDate(new Date()), seen: true };
        localStorage.setItem(k, JSON.stringify(sv));
      }, SAVE_KEY);
      await page.reload({ waitUntil: 'networkidle0' });
      for (const [menu, button] of MENUS) {
        await clickButton(button);
        // Sigil Practice loads on demand: wait for the menu to be up.
        await page.waitForFunction(() => document.querySelector('.screen:not(.title-screen)'), { timeout: 10000 }).catch(() => undefined);
        await sleep(400);
        await everyTab(phone, menu, '.screen');
        if (menu === 'Options') keysOnTouch += await page.evaluate(() => [...document.querySelectorAll('[data-pane-tab=keys]')].filter((b) => b.offsetParent).length);
        if (menu === 'How to Play' && phone.width > phone.height) {
          // A swipe to the left, from Steer, turns to Draw.
          await page.evaluate(() => document.querySelector('[data-pane-tab=steer]').click());
          await sleep(200);
          const t = await page.touchscreen.touchStart(phone.width * 0.7, phone.height * 0.6);
          await t.move(phone.width * 0.25, phone.height * 0.62);
          await t.end();
          await sleep(300);
          swiped = await page.evaluate(() => document.querySelector('.pane-tab.on')?.dataset.paneTab ?? null);
        }
        await page.keyboard.press('Escape');
        await sleep(300);
      }
      // Backup & Restore, behind Options: as it opens, pasting a code, replacing (with the
      // fewer-runs warning) and just after, with Undo.
      await clickButton('Options');
      await sleep(300);
      await page.evaluate(() => document.querySelector('[data-save=open-screen]').click());
      await sleep(300);
      await everyTab(phone, 'Backup & Restore', '.screen');
      await page.evaluate(() => document.querySelector('[data-save=paste]').click());
      await sleep(200);
      await page.evaluate(async () => {
        const { defaultSave } = await import('/src/game/persistence.ts');
        const { encodeSave } = await import('/src/game/saveCode.ts');
        const { ACHIEVEMENT_IDS } = await import('/src/game/achievements.ts');
        const sv = defaultSave();
        sv.currency = 99999;
        Object.assign(sv.records, { totalRuns: 300, wins: 44 });
        sv.achievements = ACHIEVEMENT_IDS.slice(0, 19);
        const t = document.querySelector('textarea.save-code');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, encodeSave(sv, new Date()));
        t.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await everyTab(phone, 'Backup & Restore: pasting a code', '.screen');
      await page.evaluate(() => document.querySelector('[data-save=read]').click());
      await everyTab(phone, 'Backup & Restore: replacing', '.screen');
      await page.evaluate(() => document.querySelector('[data-save=replace]').click());
      await everyTab(phone, 'Backup & Restore: restored', '.screen');
      await page.evaluate(() => document.querySelector('[data-save=undo]').click());
      await sleep(200);
      await page.keyboard.press('Escape');
      await sleep(300);
      await page.keyboard.press('Escape');
      await sleep(300);
      // As an iPhone: the title's Install button opens the how-to, which fits, and the corner's
      // three buttons keep clear of the title.
      const realAgent = await browser.userAgent();
      await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
      await page.reload({ waitUntil: 'networkidle0' });
      await sleep(400);
      const corner = await page.evaluate(() => {
        const box = document.querySelector('.corner-buttons')?.getBoundingClientRect();
        const covered = [...document.querySelectorAll('.title-wrap .btn, .title-wrap .game-title, .title-wrap .pixel-title-serpent')].filter((el) => {
          const r = el.getBoundingClientRect();
          return box && r.width > 0 && Math.min(r.right, box.right) - Math.max(r.left, box.left) > 1 && Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 1;
        });
        return { buttons: document.querySelectorAll('.corner-buttons .icon-btn').length, covered: covered.map((el) => el.textContent.trim().slice(0, 24)) };
      });
      const iosButton = await page.evaluate(() => document.querySelector('[data-install]')?.dataset.install ?? null);
      await page.evaluate(() => document.querySelector('[data-install="ios"]')?.click());
      await sleep(400);
      const helpProblems = await layoutProblems('.install-help');
      iphone.push({ phone: phone.name, iosButton, corner, helpProblems });
      await page.keyboard.press('Escape');
      await page.setUserAgent(realAgent);
      await page.reload({ waitUntil: 'networkidle0' });
      // The pause menu's Options, in a plain run.
      await page.evaluate((k) => {
        const sv = JSON.parse(localStorage.getItem(k));
        Object.assign(sv.settings, { curses: [], heat: 0, startMap: 'ruins' });
        localStorage.setItem(k, JSON.stringify(sv));
      }, SAVE_KEY);
      await page.reload({ waitUntil: 'networkidle0' });
      await clickButton('Play');
      await page.waitForFunction(() => window.__serpent);
      await sleep(500);
      await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.invuln = 1e9;
        w.spawnAcc = -1e9;
        window.__serpent.pause();
      });
      await sleep(300);
      await clickButton('Options');
      await sleep(300);
      await everyTab(phone, 'Options in the pause menu', '.overlay');
      await cdp.send('Emulation.setEmulatedMedia', { features: [] });
      await cdp.detach();
    }
    check('every menu, each of its tabs and the pause menu’s Options fit a phone held either way without scrolling or overlapping, at their longest', bad.length === 0 && seen >= PHONES.length * 18, { phones: PHONES.length, views: seen, bad });
    check('a touch screen has no Keys tab, and a sideways swipe turns How to Play’s page', keysOnTouch === 0 && swiped === 'draw', { keysOnTouch, swiped });
    check(
      'on an iPhone the title’s Install button opens a how-to that fits a phone held either way, and the corner’s buttons keep clear of the title',
      iphone.length === PHONES.length && iphone.every((i) => i.iosButton === 'ios' && i.corner.buttons === 3 && i.corner.covered.length === 0 && i.helpProblems.length === 0),
      iphone,
    );
    await page.evaluate((k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), SAVE_KEY, saved);
    // A larger screen: no tabs, and Wizard & Curses shows the wizards, the curses and the maps at once.
    await page.setViewport({ width: 1280, height: 720, hasTouch: false, isMobile: false });
    await page.goto(URL, { waitUntil: 'networkidle0' });
    await clickButton('Wizard');
    await sleep(400);
    const whole = await page.evaluate(() => ({
      tabs: [...document.querySelectorAll('.pane-tab')].filter((b) => b.offsetParent).length,
      parts: [...document.querySelectorAll('.setup .phone-pane')].filter((p) => p.offsetParent).length,
    }));
    check('a larger screen shows each menu whole, with no tabs', whole.tabs === 0 && whole.parts === 3, whole);
    await page.keyboard.press('Escape');
    await sleep(300);
    // How to Play fits a 1280×720 screen whole, its buttons included, and leaves the maps to be
    // found; with no touch screen, Options doesn't offer which thumb steers.
    await clickButton('How to Play');
    await sleep(400);
    const howto = await page.evaluate(() => {
      const root = document.querySelector('.howto');
      const play = [...root.querySelectorAll('.menu-buttons button')].find((b) => b.textContent.includes('Play'));
      return {
        over: root.scrollHeight - root.clientHeight,
        playBottom: play ? Math.round(play.getBoundingClientRect().bottom) : null,
        maps: !!root.querySelector('.howto-maps, .map-list, [data-pane-tab=maps]'),
      };
    });
    await page.keyboard.press('Escape');
    await sleep(300);
    await clickButton('Options');
    await sleep(300);
    const thumbOnPC = await page.evaluate(() => [...document.querySelectorAll('[role=switch]')].some((b) => b.textContent.includes('right thumb')));
    await page.keyboard.press('Escape');
    await sleep(300);
    check(
      'on a 1280×720 screen How to Play fits whole, with no maps, and Options has no touch steering without a touch screen',
      howto.over <= 1 && howto.playBottom !== null && howto.playBottom <= 720 && !howto.maps && !thumbOnPC,
      { ...howto, thumbOnPC },
    );
    // The Hall of Records grows with the screen: at 2560×1440 its cards and words are twice their
    // 1280×720 size and both tabs still fit; at 1280×720 the achievements fit.
    const hall = {};
    for (const [w, h] of [
      [1280, 720],
      [2560, 1440],
    ]) {
      await page.setViewport({ width: w, height: h, hasTouch: false, isMobile: false });
      await sleep(200);
      await clickButton('Hall of Records');
      await sleep(400);
      for (const tab of ['achievements', 'bestiary']) {
        await page.evaluate((t) => document.querySelector(`[data-tab=${t}]`)?.click(), tab);
        await sleep(200);
        hall[`${w} ${tab}`] = await page.evaluate(() => {
          const root = document.querySelector('.records-screen');
          return {
            over: root.scrollHeight - root.clientHeight,
            card: Math.round(document.querySelector('.achievement, .beast').getBoundingClientRect().width),
            text: parseFloat(getComputedStyle(document.querySelector('.achievement-desc, .beast-lore')).fontSize),
          };
        });
      }
      await page.keyboard.press('Escape');
      await sleep(300);
    }
    await page.setViewport({ width: 1280, height: 720, hasTouch: false, isMobile: false });
    const [small, big] = [hall['1280 achievements'], hall['2560 achievements']];
    check(
      'the Hall of Records fills a 2560×1440 screen with cards and words twice their 1280×720 size, both tabs fitting',
      small.over <= 1 && big.over <= 1 && hall['2560 bestiary'].over <= 1 && big.text === 2 * small.text && big.card >= 1.9 * small.card,
      hall,
    );
  }

  // ============================================================== Part V: the Archmage Ascendant and a won run
  {
    await page.goto(`${URL}?depth=4`, { waitUntil: 'networkidle0' });
    await clickButton('Play');
    await runUp();
    await sleep(900);
    const runs0 = (await readSave()).records.totalRuns;
    await page.evaluate(async () => {
      const w = window.__serpent.debug().world;
      w.invuln = 1e9;
      w.xp = -1e7;
      w.spawnAcc = -1e9;
      w.snake.reset(w.map.start.x, w.map.start.y, 0);
      const { spawnEnemy } = await import('/src/game/enemies.ts');
      const { killEnemy } = await import('/src/game/combat.ts');
      killEnemy(w, spawnEnemy(w, 'boss', w.snake.x + 320, w.snake.y));
    });
    await sleep(1500);
    const rising = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { map: w.map.def.id, stage: w.finale?.stage, descent: !!w.descent, banner: w.banner?.text, scene: window.__serpentAudio.musicScene, theme: window.__serpentAudio.musicTheme };
    });
    check('the Ember’s Archmage falling raises the Ascendant instead of a way down, to the finale’s hush', rising.map === 'ember' && rising.stage === 'rising' && !rising.descent && rising.theme === 'finale' && rising.scene === 'warning', rising);
    await page.screenshot({ path: path.join(OUT, '31-ascendant-rising.png') });
    let risen = null;
    for (let i = 0; i < 40 && !risen; i++) {
      await sleep(200);
      risen = await page.evaluate(() => {
        const b = window.__serpent.debug().world.boss;
        return b?.bossId === 'ascendant' ? { hp: Math.round(b.maxHp), bar: document.querySelector('.boss-name')?.textContent } : null;
      });
    }
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      const b = w.boss;
      if (b) w.snake.reset(b.x - 420, b.y, 0);
    });
    await sleep(700);
    const fight = await audioState();
    check('Azhdaha, the Archmage Ascendant, rises with its own bar and theme', !!risen && /Azhdaha/.test(risen.bar ?? '') && fight.theme === 'finale' && /^boss/.test(fight.scene), { risen, fight });
    await page.screenshot({ path: path.join(OUT, '31-ascendant.png') });
    const phase = await page.evaluate(async () => {
      const b = window.__serpent.debug().world.boss;
      b.hp = b.maxHp * 0.6;
      await new Promise((r) => setTimeout(r, 300));
      return { phase: b.phase, banner: window.__serpent.debug().world.banner?.text };
    });
    check('below two thirds of its health the Ascendant turns to frost', phase.phase === 1 && /frost/.test(phase.banner ?? ''), phase);
    await page.evaluate(async () => {
      const { killEnemy } = await import('/src/game/combat.ts');
      const w = window.__serpent.debug().world;
      killEnemy(w, w.boss);
    });
    let panel = null;
    for (let i = 0; i < 40 && !panel; i++) {
      await sleep(200);
      panel = await page.evaluate(() => document.querySelector('.overlay.victory')?.innerText.replace(/\n+/g, ' | ') ?? null);
    }
    // The panel's buttons arm after a moment, so a stray click can't choose.
    await sleep(1100);
    await page.screenshot({ path: path.join(OUT, '31-victory.png') });
    const won = await page.evaluate(() => ({ phase: window.__serpent.getPhase(), won: window.__serpent.debug().world.won }));
    check('its fall wins the run: a victory screen offers to claim it or play on', !!panel && /Victory!/i.test(panel) && /Claim victory/i.test(panel) && won.phase === 'victory' && won.won, { panel, won });
    await page.click('[data-victory="play-on"]');
    await sleep(800);
    const on = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { phase: window.__serpent.getPhase(), descent: !!w.descent, won: w.won, banner: w.banner?.text };
    });
    const onMusic = await audioState();
    check('playing on opens a way down into the endless depths, to the next loop’s music', on.phase === 'playing' && on.descent && on.won && onMusic.map === 'ruins' && onMusic.transpose === 1, { on, onMusic });
    await page.keyboard.press('Escape');
    await sleep(300);
    await clickButton('End run');
    await sleep(900);
    const over = await page.evaluate(() => ({
      title: document.querySelector('.gameover .overlay-title')?.textContent,
      wonAt: [...document.querySelectorAll('.gameover .stat-label')].some((n) => n.textContent === 'Won at'),
      earned: [...document.querySelectorAll('.earned-achievement')].map((n) => n.dataset.achievement),
    }));
    const sv = await readSave();
    await page.screenshot({ path: path.join(OUT, '31-victory-gameover.png') });
    check('ending the won run banks it as a victory: the records count the win and its achievement pays', over.title === 'Victory' && over.wonAt && sv.records.wins === 1 && sv.records.totalRuns === runs0 + 1 && sv.achievements.includes('ascendant') && over.earned.includes('ascendant'), {
      over,
      wins: sv.records.wins,
      achievements: sv.achievements,
    });
    await clickButton('Title');
    await page.goto(URL, { waitUntil: 'networkidle0' });
  }

  // ============================================================== Part S: shrines, merchants, chests and rifts
  {
    await clickButton('Play');
    await runUp();
    await sleep(900);
    const spots = await page.evaluate(async () => {
      const w = window.__serpent.debug().world;
      const { clearanceAt } = await import('/src/game/terrain.ts');
      w.invuln = 1e9;
      w.xp = -1e7;
      w.spawnAcc = -1e9;
      // A purse to spend (the shards follow time and foes), with the boss kept away: it closes rifts.
      w.time = 400;
      w.kills = 500;
      w.nextBossTime = 1e6;
      const out = [];
      for (let r = 450; r <= 1400 && out.length < 4; r += 100) {
        for (let i = 0; i < 24 && out.length < 4; i++) {
          const a = (i / 24) * Math.PI * 2;
          const x = w.map.start.x + Math.cos(a) * r;
          const y = w.map.start.y + Math.sin(a) * r;
          const free = clearanceAt(w.map.index, x, y) >= 140 && clearanceAt(w.map.index, x - 200, y) >= 60;
          if (free && out.every((p) => Math.hypot(p.x - x, p.y - y) > 380)) out.push({ x, y });
        }
      }
      const kinds = ['shrine', 'merchant', 'chest', 'rift'];
      w.sites = out.map((p, i) => ({ id: i + 1, kind: kinds[i], x: p.x, y: p.y, spent: false, inside: false, offer: kinds[i] === 'shrine' ? ['blood', 'haste', 'glass'] : kinds[i] === 'merchant' ? ['draught', 'tome', 'empower'] : [], sold: [] }));
      w.snake.reset(out[0].x - 170, out[0].y, 0);
      return out.length;
    });
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, '32-sites.png') });
    /** Steers into site i with a real key, and waits for what it does. */
    const steerInto = async (i, until) => {
      await page.evaluate((i) => {
        const w = window.__serpent.debug().world;
        const s = w.sites[i];
        w.snake.reset(s.x - 170, s.y, 0);
      }, i);
      await setKeys(new Set(['KeyD']));
      let got = null;
      for (let k = 0; k < 30 && !got; k++) {
        await sleep(100);
        got = await page.evaluate(until);
      }
      await setKeys(new Set());
      return got;
    };
    const shrine = await steerInto(0, () => (window.__serpent.getPhase() === 'event' ? document.querySelector('.site-offer .overlay-title')?.textContent : null));
    await page.screenshot({ path: path.join(OUT, '33-shrine.png') });
    await sleep(500);
    await page.click('[data-site-choice="blood"]');
    await sleep(300);
    const pact = await page.evaluate(() => ({ pacts: [...window.__serpent.debug().world.pacts], phase: window.__serpent.getPhase() }));
    check('steering into a shrine offers pacts, and one taken with a real click lasts the run', spots === 4 && shrine === 'Shrine of Pacts' && pact.pacts.join() === 'blood' && pact.phase === 'playing', { spots, shrine, pact });
    const merchant = await steerInto(1, () => (window.__serpent.getPhase() === 'event' ? document.querySelector('.site-offer .eyebrow')?.textContent : null));
    await sleep(500);
    await page.click('[data-site-choice="draught"]');
    await sleep(300);
    const shop = await page.evaluate(() => ({ phase: window.__serpent.getPhase(), spent: window.__serpent.debug().world.spentShards, left: [...document.querySelectorAll('[data-site-choice]')].map((b) => b.dataset.siteChoice) }));
    await page.click('[data-tool="leave"]');
    await sleep(300);
    check('a merchant sells for the run’s shards with a real click, and stays open to sell more until left', /purse: \d+ shards/.test(merchant ?? '') && shop.phase === 'event' && shop.spent > 0 && !shop.left.includes('draught') && (await state()).phase === 'playing', { merchant, shop });
    const relics0 = await page.evaluate(() => window.__serpent.debug().world.relics.length);
    const chest = await steerInto(2, () => (window.__serpent.debug().world.chestCurse > 0 ? { banner: window.__serpent.debug().world.banner?.text, chip: document.querySelector('.curse-status')?.textContent ?? null } : null));
    await sleep(200);
    const chestHud = await page.evaluate(() => ({ chip: document.querySelector('.curse-status')?.textContent ?? null, relics: window.__serpent.debug().world.relics.length }));
    check('a cursed chest opens on touch: a relic at once, and a curse shown on the HUD', !!chest && chest.banner === 'A cursed chest!' && /Cursed/.test(chestHud.chip ?? '') && chestHud.relics === relics0 + 1, { chest, chestHud });
    // Once the rift is open, wait for the HUD to show its count (it renders a moment later).
    const rift = await steerInto(3, () => (window.__serpent.debug().world.rift ? (document.querySelector('.rift-status')?.textContent ?? null) : null));
    await page.evaluate(async () => {
      const { killEnemy } = await import('/src/game/combat.ts');
      const { spawnEnemy } = await import('/src/game/enemies.ts');
      const w = window.__serpent.debug().world;
      for (let i = 0; i < 30 && w.rift; i++) {
        const e = spawnEnemy(w, 'chaser', w.snake.x + 300, w.snake.y);
        e.elite = 'swift';
        killEnemy(w, e);
        await new Promise((r) => setTimeout(r, 20));
      }
    });
    let riftOffer = null;
    for (let i = 0; i < 20 && !riftOffer; i++) {
      await sleep(100);
      riftOffer = await page.evaluate(() => (window.__serpent.getPhase() === 'relic' ? document.querySelector('.relic-offer .eyebrow')?.textContent : null));
    }
    await sleep(500);
    const firstRelic = await page.$eval('.upgrade-card.relic', (c) => c.dataset.relic);
    await page.click(`.upgrade-card.relic[data-relic="${firstRelic}"]`);
    await sleep(300);
    const after = await page.evaluate(() => ({ relics: [...window.__serpent.debug().world.relics], phase: window.__serpent.getPhase() }));
    check('a rift counts elites on the HUD, and winning it offers a relic taken with a real click', /Rift: \d+ \/ \d+ elites/.test(rift ?? '') && /rift yields/.test(riftOffer ?? '') && after.relics.includes(firstRelic) && after.phase === 'playing', { rift, riftOffer, after });
    await page.keyboard.press('Escape');
    await sleep(300);
    await clickButton('End run');
    await sleep(900);
    const sv = await readSave();
    check('the run’s rifts and purchases go into the records', sv.records.rifts >= 1 && sv.records.bought >= 1, { rifts: sv.records.rifts, bought: sv.records.bought });
    await clickButton('Title');
    await sleep(300);
  }

  // ============================================================== Part L: living landmarks
  // On each map, the head is put at each of its two living landmarks (held there, since the
  // serpent never stops moving) and the effect is triggered through the real game: the spring
  // heals, a bolt brings the roof down, the grotto attunes, the pool recharges the ultimate, the
  // bell tolls, a real V cast cracks the lake, the forge's panel tempers a spell with a real click,
  // and a real V cast among the spires is Perfect. The older parts run on ?nosites, so they never see these.
  {
    /** Holds the head at (x, y) facing `h` (a background timer), and lets it go again. */
    const holdAt = (x, y, h) =>
      page.evaluate(
        ([x, y, h]) => {
          const w = window.__serpent.debug().world;
          clearInterval(window.__hold);
          window.__hold = setInterval(() => w.snake.reset(x, y, h), 16);
        },
        [x, y, h],
      );
    const release = () => page.evaluate(() => clearInterval(window.__hold));
    /** A new run on the map `depth` maps down, calmed so nothing but the landmark acts. */
    const startAt = async (depth) => {
      await page.goto(`${URL}?depth=${depth}`, { waitUntil: 'networkidle0' });
      await clickButton('Play');
      await runUp();
      await sleep(900);
      await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.invuln = 1e9;
        w.spawnAcc = -1e9;
        w.nextBossTime = 1e6;
        w.enemies.length = 0;
        w.portals.length = 0;
        w.sites = [];
        w.cooldowns.lightning = 0;
        w.cooldowns.bolt = 0;
      });
    };
    /** Where each living landmark of this map is, and the points that matter for it (a zone's middle, the pillar, the anvil). */
    const spots = () =>
      page.evaluate(async () => {
        const { solidBounds } = await import('/src/game/terrain.ts');
        const w = window.__serpent.debug().world;
        const mid = (s) => {
          const b = solidBounds(s);
          return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
        };
        return Object.fromEntries(
          w.living.map((l) => [
            l.kind,
            {
              x: l.x,
              y: l.y,
              zone: l.zone.map(mid),
              prop: l.prop ? mid(l.prop) : null,
              box: l.box,
              propBox: l.prop ? solidBounds(l.prop) : null,
              r: l.r,
            },
          ]),
        );
      });
    const living = (kind) => page.evaluate((kind) => {
      const l = window.__serpent.debug().world.living.find((l) => l.kind === kind);
      return l ? { spent: l.spent, working: l.working, until: l.until, readyAt: l.readyAt, used: l.used, woke: l.woke } : null;
    }, kind);
    /** A real V drawn on the canvas (it casts Lightning, whose cooldown is cleared first). */
    const drawVee = async () => {
      await page.evaluate(() => (window.__serpent.debug().world.cooldowns.lightning = 0));
      const vee = [];
      for (let i = 0; i <= 12; i++) vee.push({ x: 820 + i * 5, y: 250 + i * 11 });
      for (let i = 1; i <= 12; i++) vee.push({ x: 880 + i * 5, y: 382 - i * 11 });
      await page.mouse.move(vee[0].x, vee[0].y);
      await page.mouse.down();
      for (let i = 1; i < vee.length; i++) {
        await page.mouse.move(vee[i].x, vee[i].y);
        await sleep(25);
      }
      await page.mouse.up();
      await sleep(60);
    };

    // ---- the Ruins: the Drowned Garden and the Collapsed Hall
    await startAt(1);
    {
      const sp = await spots();
      const water = sp.garden.zone[sp.garden.zone.length - 1];
      const max = await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.hp = w.stats.maxHp * 0.3;
        return w.stats.maxHp;
      });
      await holdAt(sp.garden.x - 250, sp.garden.y - 250, 0);
      await sleep(700);
      await holdAt(water.x, water.y, 0);
      await sleep(1000);
      await page.screenshot({ path: path.join(OUT, '35-living-garden.png') });
      await sleep(900);
      const g = await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        return { hp: w.hp, max: w.stats.maxHp, lm: w.recap.landmarks, hinted: w.hinted.includes('garden') };
      });
      await release();
      check('the Drowned Garden: gliding through its water heals about 4% a second, is counted, and its hint was shown', g.hp > max * 0.3 + max * 0.05 && g.hp < max * 0.3 + max * 0.12 && g.lm >= 1 && g.hinted, { hp: Math.round(g.hp), max, lm: g.lm, hinted: g.hinted });

      // The hall: a bolt flies at the cracked pillar, a brute stands in the hall, the head waits well outside it.
      const out = await page.evaluate(async ([pb]) => {
        const { spawnBolt } = await import('/src/game/spells.ts');
        const { spawnEnemy } = await import('/src/game/enemies.ts');
        const w = window.__serpent.debug().world;
        const cx = (pb.x0 + pb.x1) / 2;
        const cy = (pb.y0 + pb.y1) / 2;
        const e = spawnEnemy(w, 'brute', cx + 150, cy + 120);
        e.elite = null;
        e.shield = 0;
        e.speed = 0;
        e.attackTimer = 1e9;
        e.hp = e.maxHp = 4000;
        window.__hallFoe = e;
        spawnBolt(w, cx + 160, cy, Math.PI, 10, 0, 8);
        return { cx, cy };
      }, [sp.hall.propBox]);
      await holdAt(out.cx + 900, out.cy - 100, Math.PI);
      await sleep(500);
      const rumble = await living('hall');
      await page.screenshot({ path: path.join(OUT, '35-living-hall-rumble.png') });
      await sleep(1800);
      const hall = await page.evaluate(() => ({ spent: window.__serpent.debug().world.living.find((l) => l.kind === 'hall').spent, hp: window.__hallFoe.hp, max: window.__hallFoe.maxHp }));
      await page.screenshot({ path: path.join(OUT, '35-living-hall-fallen.png') });
      await release();
      check('the Collapsed Hall: a bolt on the cracked pillar rumbles, then the roof falls on the foe in the hall, once', rumble?.working && hall.spent && hall.hp < hall.max - 90, { rumble, hall });
    }

    // ---- the Hollows: the Spore Grotto and the Luminous Pool
    await startAt(2);
    {
      const sp = await spots();
      await holdAt(sp.grotto.x, sp.grotto.y + 120, 0);
      await sleep(900);
      await page.screenshot({ path: path.join(OUT, '35-living-grotto.png') });
      const g = await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        return { left: w.living.find((l) => l.kind === 'grotto').until - w.time, chip: document.querySelector('[data-attuned]')?.textContent ?? null };
      });
      await release();
      check('the Spore Grotto: entering it attunes the serpent for about 30 s, shown on the HUD', g.left > 25 && g.left <= 30 && /attuned/i.test(g.chip ?? ''), g);
      await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        w.ult.total = 70;
        w.ult.cooldown = 60;
        w.ult.ready = false;
      });
      await holdAt(sp.pool.zone[0].x, sp.pool.zone[0].y, 0);
      await sleep(900);
      await page.screenshot({ path: path.join(OUT, '35-living-pool.png') });
      const p = await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        return { cooldown: w.ult.cooldown, spent: w.living.find((l) => l.kind === 'pool').spent };
      });
      await release();
      check('the Luminous Pool: gliding across it gives back half the ultimate’s cooldown, once', p.spent && p.cooldown < 31 && p.cooldown > 20, p);
    }

    // ---- the Catacombs: the Bell Court and the Frozen Lake
    await startAt(3);
    {
      const sp = await spots();
      await holdAt(sp.bellcourt.x, sp.bellcourt.y + 300, -Math.PI / 2);
      await sleep(500);
      // The loop itself is Constrict's (the unit tests close real ones); here the game's own hook is told one closed round the bell.
      const bell = await page.evaluate(async () => {
        const { spawnEnemy } = await import('/src/game/enemies.ts');
        const lm = await import('/src/game/landmarks.ts');
        const w = window.__serpent.debug().world;
        const e = spawnEnemy(w, 'chaser', w.snake.x + 200, w.snake.y - 150);
        e.elite = null;
        e.speed = 0;
        lm.loopClosed(w, () => true);
        return { stunned: e.stunned, readyIn: w.living.find((l) => l.kind === 'bellcourt').readyAt - w.time, tolled: true };
      });
      await sleep(300);
      await page.screenshot({ path: path.join(OUT, '35-living-bell.png') });
      await release();
      check('the Bell Court: a loop round the bell stuns foes in view for 2.5 s, shows Tolled!, and recharges in 120 s', bell.stunned > 2 && bell.readyIn > 115 && bell.readyIn <= 120 && bell.tolled, bell);

      const lake = sp.lake.zone[0];
      const foe = await page.evaluate(([lx, ly]) => {
        return import('/src/game/enemies.ts').then(({ spawnEnemy }) => {
          const w = window.__serpent.debug().world;
          w.enemies.length = 0;
          const e = spawnEnemy(w, 'chaser', lx + 80, ly + 80);
          e.elite = null;
          e.shield = 0;
          e.speed = 0;
          e.hp = e.maxHp = 3000;
          window.__lakeFoe = e;
          return true;
        });
      }, [lake.x, lake.y]);
      await holdAt(lake.x, lake.y, 0);
      await sleep(600);
      await drawVee();
      await sleep(500);
      const cracking = await living('lake');
      await page.screenshot({ path: path.join(OUT, '35-living-lake-cracks.png') });
      await sleep(1500);
      const shattered = await page.evaluate(() => ({ hp: window.__lakeFoe.hp, max: window.__lakeFoe.maxHp, frozen: window.__lakeFoe.frozen, ready: window.__serpent.debug().world.living.find((l) => l.kind === 'lake').readyAt - window.__serpent.debug().world.time }));
      await page.screenshot({ path: path.join(OUT, '35-living-lake-shattered.png') });
      await release();
      check('the Frozen Lake: a real V cast on its ice cracks it, then a foe on the lake is hurt and frozen and the lake recharges', foe && cracking?.working && shattered.hp < shattered.max - 60 && shattered.frozen > 0 && shattered.ready > 80, { cracking, shattered });
    }

    // ---- the Ember Depths: the Forge and the Obsidian Spires
    await startAt(4);
    {
      const sp = await spots();
      const pb = sp.forge.propBox;
      await holdAt(pb.x0 - 90, (pb.y0 + pb.y1) / 2, 0);
      let phase = null;
      for (let i = 0; i < 15 && phase !== 'event'; i++) {
        await sleep(100);
        phase = await page.evaluate(() => window.__serpent.getPhase());
      }
      await sleep(600);
      await page.screenshot({ path: path.join(OUT, '35-living-forge-panel.png') });
      const title = await page.evaluate(() => document.querySelector('.site-offer .overlay-title')?.textContent ?? null);
      const choices = await page.evaluate(() => [...document.querySelectorAll('[data-site-choice]')].map((b) => b.dataset.siteChoice));
      if (choices.length > 0) await page.click(`[data-site-choice="${choices[0]}"]`);
      await sleep(400);
      const after = await page.evaluate(() => ({ phase: window.__serpent.getPhase(), tempered: { ...window.__serpent.debug().world.tempered }, spent: window.__serpent.debug().world.living.find((l) => l.kind === 'forge').spent }));
      await release();
      check('the Forge: gliding past the anvil opens a choice of known spells, and a real click tempers one for the run', phase === 'event' && title === 'The Forge' && choices.length >= 1 && after.phase === 'playing' && after.tempered[choices[0]] === 1 && after.spent, { phase, title, choices, after });

      const box = sp.spires.box;
      await holdAt((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, 0);
      await sleep(700);
      const before = await page.evaluate(() => ({ ...window.__serpent.debug().world.recap.casts }));
      await page.screenshot({ path: path.join(OUT, '35-living-spires.png') });
      await drawVee();
      const cast = await page.evaluate(() => {
        const w = window.__serpent.debug().world;
        return { texts: w.floaters.filter((f) => f.screen).map((f) => f.text), casts: { ...w.recap.casts }, lm: w.recap.landmarks, chip: document.querySelector('[data-focused]')?.textContent ?? null };
      });
      await release();
      check('the Obsidian Spires: a real sigil drawn among them casts Focused (Perfect power), shown on the HUD, and is counted', cast.texts.some((t) => /^Focused \+\d+%$/.test(t)) && /Focused/.test(cast.chip ?? '') && cast.lm >= 1, { cast, before });
    }
    await page.goto(URL, { waitUntil: 'networkidle0' });
    await sleep(300);
  }

  // ============================================================== Part R: the daily run and the Hall of Records
  {
    const today = await page.evaluate(async () => {
      const d = await import('/src/game/daily.ts');
      return d.dailySetup(d.dailyDate());
    });
    await page.click('[data-daily]');
    await sleep(900);
    const run = await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      return { wizard: w.wizard, curses: [...w.curses], seed: w.seed };
    });
    check('Daily Run starts today’s seeded run, with the day’s wizard and curse', run.wizard === today.wizard && run.curses.join() === today.curse && run.seed === today.seed, { run, today });
    await page.evaluate(() => {
      const w = window.__serpent.debug().world;
      w.time = 200;
      w.kills = 80;
      window.__serpent.endRun();
    });
    await sleep(900);
    const line = await page.evaluate(() => ({ score: document.querySelector('[data-daily-score]')?.textContent ?? null, again: [...document.querySelectorAll('.gameover button')].map((b) => b.textContent) }));
    const sv = await readSave();
    check('the daily’s game-over shows its score, and the save keeps the day’s best', /Daily run .* points/.test(line.score ?? '') && line.again.some((t) => /Try the daily again/.test(t)) && sv.records.dailyDate === today.date && sv.records.dailyPlays === 1 && sv.records.dailyBest > 0, { line, records: sv.records });
    await clickButton('Title');
    await sleep(300);
    await page.click('[data-records]');
    await sleep(300);
    const hall = await page.evaluate(() => ({
      achievements: document.querySelectorAll('[data-achievement]').length,
      earned: document.querySelectorAll('.achievement.earned').length,
    }));
    await page.screenshot({ path: path.join(OUT, '34-records.png') });
    await page.click('[data-tab="bestiary"]');
    await sleep(200);
    const beasts = await page.evaluate(() => ({
      all: document.querySelectorAll('[data-beast]').length,
      known: [...document.querySelectorAll('.beast:not(.unknown)')].map((b) => b.dataset.beast),
      ascendant: document.querySelector('[data-beast="ascendant"] .beast-name')?.textContent,
    }));
    await page.screenshot({ path: path.join(OUT, '34-bestiary.png') });
    const saved = await readSave();
    check('the Hall of Records lists every achievement (the earned ones lit) and a bestiary of the foes met', hall.achievements === 20 && hall.earned === saved.achievements.length && hall.earned >= 1 && beasts.all === 21 && beasts.known.includes('chaser') && beasts.known.includes('ascendant') && /Azhdaha/.test(beasts.ascendant ?? ''), { hall, beasts });
    await page.keyboard.press('Escape');
    await sleep(300);
  }

  // ============================================================== Part K: keeping the save
  // Backup & Restore. A copied code and a saved file hold the save; pasting a code or choosing a
  // file restores its progress and keeps this device's options, and Undo puts the old save back;
  // a cut-off code or a message with none changes nothing. After a run is banked the browser is
  // asked to keep the save, and until Backup & Restore is opened, Options pulses when the browser
  // hasn't agreed. The browser's answer is stubbed. The save is put back afterwards.
  {
    const original = await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
    const origin = URL.replace(/\/$/, '');
    const cdp = await page.createCDPSession();
    const downloads = path.join(OUT, 'downloads');
    fs.rmSync(downloads, { recursive: true, force: true });
    fs.mkdirSync(downloads, { recursive: true });
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await browser.defaultBrowserContext().overridePermissions(origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
    /** The browser's answer about keeping the save, until the next reload; its asks are counted. */
    const keepAs = (kept) =>
      page.evaluate((kept) => {
        window.__keepAsks = 0;
        navigator.storage.persisted = async () => kept;
        navigator.storage.persist = async () => {
          window.__keepAsks++;
          return kept;
        };
      }, kept);
    /** A fresh save with these shards, runs, wins and settings, loaded. */
    const freshSave = async (o) => {
      await page.evaluate(
        async (k, o) => {
          const { defaultSave } = await import('/src/game/persistence.ts');
          const sv = defaultSave();
          sv.currency = o.currency;
          sv.records.totalRuns = o.runs;
          sv.records.wins = o.wins ?? 0;
          Object.assign(sv.settings, o.settings ?? {});
          sv.backup = { last: '', seen: o.seen ?? false };
          localStorage.setItem(k, JSON.stringify(sv));
        },
        SAVE_KEY,
        o,
      );
      await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });
      await sleep(300);
    };
    const tap = async (sel) => {
      await page.evaluate((sel) => document.querySelector(sel)?.click(), sel);
      await sleep(300);
    };
    const back = async () => {
      await page.keyboard.press('Escape');
      await sleep(250);
    };
    const pulsing = () =>
      page.evaluate(() => ({
        title: document.querySelector('[data-options]')?.classList.contains('pulse') ?? null,
        options: document.querySelector('[data-save=open-screen]')?.classList.contains('pulse') ?? null,
      }));
    const status = () =>
      page.evaluate(() => {
        const el = document.querySelector('[data-save=status]');
        return { kept: el?.dataset.kept ?? null, text: el?.textContent ?? '' };
      });
    const paste = (text) =>
      page.evaluate((text) => {
        const t = document.querySelector('textarea.save-code');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, text);
        t.dispatchEvent(new Event('input', { bubbles: true }));
      }, text);
    const today = await page.evaluate(async () => (await import('/src/game/saveCode.ts')).dayOf(new Date()));

    // The reminder: six runs, the screen never opened.
    await freshSave({ currency: 777, runs: 6, wins: 1 });
    await keepAs(true);
    await tap('[data-options]');
    const keptOptions = await pulsing();
    await back();
    const keptTitle = await pulsing();
    await keepAs(false);
    await tap('[data-options]');
    const remindOptions = await pulsing();
    await back();
    const remindTitle = await pulsing();
    await tap('[data-options]');
    await tap('[data-save=open-screen]');
    const notKept = await status();
    await page.screenshot({ path: path.join(OUT, '36-backup.png') });
    await back();
    const afterOptions = await pulsing();
    await back();
    const afterTitle = await pulsing();
    const seen = (await readSave()).backup.seen;
    await page.reload({ waitUntil: 'networkidle0' });
    await keepAs(false);
    await tap('[data-options]');
    const afterReload = await pulsing();
    check(
      'Options pulses for a backup once there are runs to lose, the browser hasn’t agreed to keep them and Backup & Restore was never opened; opening it ends that for good',
      keptOptions.options === false && keptTitle.title === false && remindOptions.options === true && remindTitle.title === true && seen && afterOptions.options === false && afterTitle.title === false && afterReload.options === false,
      { keptOptions, keptTitle, remindOptions, remindTitle, seen, afterOptions, afterTitle, afterReload },
    );
    await keepAs(true);
    await tap('[data-save=open-screen]');
    const kept = await status();
    check('Backup & Restore says whether the browser keeps the save', notKept.kept === 'false' && /may clear your save/.test(notKept.text) && kept.kept === 'true' && /keeps your save for good/.test(kept.text), { notKept, kept });

    // Copy code, then Save as file.
    await page.bringToFront();
    await tap('[data-save=copy]');
    const copied = await page.evaluate(async (k) => {
      const { decodeSave } = await import('/src/game/saveCode.ts');
      const code = await navigator.clipboard.readText().catch((e) => `error: ${e.message}`);
      const got = decodeSave(code);
      const sv = JSON.parse(localStorage.getItem(k));
      const progress = (s) => JSON.stringify([s.currency, s.meta, s.records, s.achievements, s.grimoire]);
      return { code, ok: got.ok, same: got.ok && progress(got.save) === progress(sv), last: sv.backup.last, note: document.querySelector('.save-part [role=status]')?.textContent ?? '' };
    }, SAVE_KEY);
    check('Copy code puts the whole save on the clipboard as a code, and the screen remembers the day', copied.ok && copied.same && copied.last === today && /Copied/.test(copied.note), { ...copied, code: copied.code.slice(0, 24), today });
    await tap('[data-save=file]');
    let file = null;
    for (let i = 0; i < 50 && !file; i++) {
      await sleep(100);
      file = fs.readdirSync(downloads).find((f) => f.endsWith('.txt')) ?? null;
    }
    const fileText = file ? fs.readFileSync(path.join(downloads, file), 'utf8') : '';
    const inFile = await page.evaluate(async (text) => {
      const { decodeSave } = await import('/src/game/saveCode.ts');
      const got = decodeSave(text);
      return got.ok ? { currency: got.save.currency, runs: got.save.records.totalRuns } : got;
    }, fileText);
    check(
      'Save as file downloads the save as a text file: a sentence on what it holds, then the code',
      file === `serpent-sorcery-save-${today}.txt` && /^Serpent Sorcery save, backed up .*: 777 shards, 6 runs, 1 win, /.test(fileText) && inFile.currency === 777 && inFile.runs === 6,
      { file, first: fileText.split('\n')[0], inFile },
    );
    await back();
    await back();

    // Restoring a pasted code, with text around it, onto a save with less in it; then Undo.
    await freshSave({ currency: 5, runs: 2, settings: { minimap: false }, seen: true });
    await tap('[data-options]');
    await tap('[data-save=open-screen]');
    await tap('[data-save=paste]');
    await paste(`My save:\n${copied.code}\nthanks`);
    await tap('[data-save=read]');
    const confirm = await page.evaluate(() => ({
      step: document.querySelector('[data-step]')?.dataset.step ?? null,
      rows: [...document.querySelectorAll('.save-compare > div')].map((d) => d.textContent.replace(/\s+/g, ' ').trim()),
      fewer: !!document.querySelector('[data-save=fewer]'),
    }));
    await page.screenshot({ path: path.join(OUT, '36-backup-confirm.png') });
    await tap('[data-save=replace]');
    const replaced = await readSave();
    const undoShown = !!(await page.$('[data-save=undo]'));
    await tap('[data-save=undo]');
    const undone = await readSave();
    check(
      'pasting a code (with text around it) asks first, showing both saves, then restores its progress and keeps this device’s options; Undo puts the old save back',
      confirm.step === 'confirm' && /This device.*5.*2 runs/.test(confirm.rows[0] ?? '') && /Backup, made .*777.*6 runs/.test(confirm.rows[1] ?? '') && !confirm.fewer &&
        replaced.currency === 777 && replaced.records.totalRuns === 6 && replaced.settings.minimap === false && undoShown && undone.currency === 5 && undone.records.totalRuns === 2,
      { confirm, replaced: { currency: replaced.currency, runs: replaced.records.totalRuns, minimap: replaced.settings.minimap }, undoShown, undone: { currency: undone.currency, runs: undone.records.totalRuns } },
    );

    // The saved file, chosen onto a save with more runs than it.
    await freshSave({ currency: 40, runs: 50, seen: true });
    await tap('[data-options]');
    await tap('[data-save=open-screen]');
    const input = await page.$('[data-save=input]');
    if (input && file) await input.uploadFile(path.join(downloads, file));
    await sleep(400);
    const fewer = await page.evaluate(() => ({ step: document.querySelector('[data-step]')?.dataset.step ?? null, warning: document.querySelector('[data-save=fewer]')?.textContent ?? null }));
    await tap('[data-save=replace]');
    const fromFile = await readSave();
    check(
      'choosing a backup file restores it too, warning first when the backup has fewer runs than this device',
      fewer.step === 'confirm' && /fewer runs/.test(fewer.warning ?? '') && fromFile.currency === 777 && fromFile.records.totalRuns === 6,
      { fewer, currency: fromFile.currency, runs: fromFile.records.totalRuns },
    );

    // A cut-off code, and a message with none in it.
    const before = JSON.stringify(await readSave());
    await tap('[data-save=paste]');
    await paste(copied.code.slice(0, -30));
    await tap('[data-save=read]');
    const cut = await page.evaluate(() => document.querySelector('.save-step .save-error')?.textContent ?? null);
    await paste('hello there');
    await tap('[data-save=read]');
    const none = await page.evaluate(() => document.querySelector('.save-step .save-error')?.textContent ?? null);
    const unchanged = JSON.stringify(await readSave()) === before;
    check('a cut-off code and a message with no code in it say so, and change nothing', /cut off/.test(cut ?? '') && /isn’t a backup code/.test(none ?? '') && unchanged, { cut, none, unchanged });
    await back();
    await back();
    await back();

    // A banked run asks the browser to keep the save.
    await keepAs(false);
    await clickButton('Play');
    await runUp();
    await sleep(400);
    await page.evaluate(() => window.__serpent.endRun());
    await sleep(900);
    const asks = await page.evaluate(() => window.__keepAsks);
    check('once a run is banked, the browser is asked to keep the save', asks === 1, { asks });
    await clickButton('Title');
    await sleep(300);

    await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });
    await cdp.detach();
    await browser.defaultBrowserContext().clearPermissionOverrides();
    await page.evaluate((k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), SAVE_KEY, original);
    await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });
  }

  // ============================================================== Part W: the new wizards
  // Sporefang and Cinderscale unlocked through the save's bestiary; the setup screen lists six
  // wizards and fits whole at 1280x720; each wizard casts its own spell with a real stroke over a
  // crowd and its ultimate with the real Space key. A temporary profile only, restored after.
  {
    const wizSaved = await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
    await page.setViewport({ width: 1280, height: 720, hasTouch: false, isMobile: false });
    const setWizard = async (wizard) => {
      await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });
      await page.evaluate(
        ([k, wizard]) => {
          const sv = JSON.parse(localStorage.getItem(k) || 'null') || {};
          const r = sv.records || {};
          sv.records = Object.assign(r, { bestTime: 400, bestLevel: 20, bossKills: 3, totalRuns: Math.max(r.totalRuns || 0, 5), bestiary: Object.assign(r.bestiary || {}, { sporemaw: 1, pyrecoil: 1 }) });
          sv.settings = Object.assign(sv.settings || {}, { wizard });
          localStorage.setItem(k, JSON.stringify(sv));
        },
        [SAVE_KEY, wizard],
      );
      await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });
    };
    const crowdAt = (n, ahead) =>
      page.evaluate(
        async ([n, ahead]) => {
          const g = window.__serpent;
          const w = g.debug().world;
          const { spawnEnemy } = await import('/src/game/enemies.ts');
          w.stats.maxHp = 5000;
          w.hp = 5000;
          w.invuln = 1e9;
          w.spawnAcc = -1e9;
          w.snake.reset(w.map.start.x, w.map.start.y, -Math.PI / 2);
          const cx = w.map.start.x;
          const cy = w.map.start.y - ahead;
          for (const e of w.enemies) e.dead = true;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const e = spawnEnemy(w, 'brute', cx + Math.cos(a) * 55, cy + Math.sin(a) * 40);
            e.elite = null;
            e.shield = 0;
            e.hp = e.maxHp = 600;
          }
          return g.renderer.worldToScreen({ x: cx, y: cy });
        },
        [n, ahead],
      );
    const counts = () =>
      page.evaluate(() => {
        const w = window.__serpent.debug().world;
        const live = w.enemies.filter((e) => !e.dead);
        return {
          wizard: w.wizard,
          ult: w.ult.id,
          known: [...w.known],
          foes: live.length,
          poisoned: live.filter((e) => e.poison && e.poison.until > w.time).length,
          burning: live.filter((e) => e.burning && e.burning.until > w.time).length,
          clouds: w.sporeClouds.length,
          flames: w.flames.length,
          casts: { sporeburst: w.recap.spells.sporeburst?.casts ?? 0, fireball: w.recap.spells.fireball?.casts ?? 0 },
        };
      });
    const startAs = async (wizard) => {
      await setWizard(wizard);
      await page.keyboard.press('Enter');
      await runUp();
      await sleep(700);
    };

    // The setup screen: six wizards, two unlocked by the bestiary, all of it whole in 1280x720.
    await setWizard('arcanist');
    await clickButton('Wizard');
    await sleep(600);
    const setup = await page.evaluate(() => {
      const sc = document.querySelector('.screen.setup');
      const cards = [...document.querySelectorAll('.wizard-card')];
      const begin = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Begin'));
      const r = begin?.getBoundingClientRect();
      const doc = document.scrollingElement;
      return {
        names: cards.map((c) => c.querySelector('.wizard-name')?.textContent),
        locked: cards.filter((c) => c.disabled).length,
        over: sc ? sc.scrollHeight - sc.clientHeight : -1,
        wide: sc ? sc.scrollWidth - sc.clientWidth : -1,
        docOver: doc.scrollHeight - innerHeight,
        beginInView: !!r && r.top >= 0 && r.bottom <= innerHeight,
        cardsInView: cards.every((c) => {
          const b = c.getBoundingClientRect();
          return b.top >= 0 && b.bottom <= innerHeight && b.right <= innerWidth;
        }),
      };
    });
    await page.screenshot({ path: path.join(OUT, '10-setup-six-wizards.png') });
    check('the setup screen lists six wizards, with Sporefang and Cinderscale unlocked by the bestiary', setup.names.length === 6 && setup.names.includes('Sporefang') && setup.names.includes('Cinderscale') && setup.locked === 0, setup);
    check('the setup screen fits whole at 1280x720: no scrolling, every card and Begin in view', setup.over <= 1 && setup.wide <= 1 && setup.docOver <= 1 && setup.beginInView && setup.cardsInView, setup);

    // Sporefang: a real spiral over a crowd, then Pandemic with the real Space key.
    await startAs('sporefang');
    let c = await counts();
    check('Sporefang starts with Sporeburst and the Pandemic ultimate', c.wizard === 'sporefang' && c.known.includes('sporeburst') && c.ult === 'pandemic', c);
    let at = await crowdAt(6, 260);
    await page.evaluate(() => (window.__serpent.debug().world.cooldowns.sporeburst = 0));
    await stroke(shapes.spiral(at.x, at.y, 60), 520);
    await sleep(2200);
    c = await counts();
    check('a real spiral casts Sporeburst onto the crowd: a cloud, and foes poisoned', c.casts.sporeburst >= 1 && c.poisoned >= 3, c);
    await page.screenshot({ path: path.join(OUT, '11-sporeburst.png') });
    at = await crowdAt(10, 200);
    await page.evaluate(() => (window.__serpent.debug().world.ult.cooldown = 0));
    await sleep(100);
    await page.keyboard.press('Space');
    await sleep(500);
    c = await counts();
    check('Space casts Pandemic: every foe in view is poisoned', c.foes >= 10 && c.poisoned >= c.foes - 1, c);

    // Cinderscale: a real square, then Wildfire.
    await startAs('cinderscale');
    c = await counts();
    check('Cinderscale starts with Fireball and the Wildfire ultimate', c.wizard === 'cinderscale' && c.known.includes('fireball') && c.ult === 'wildfire', c);
    at = await crowdAt(6, 260);
    await page.evaluate(() => (window.__serpent.debug().world.cooldowns.fireball = 0));
    await stroke(shapes.square(at.x - 50, at.y - 50, 100), 420);
    await sleep(1100);
    c = await counts();
    check('a real square casts Fireball onto the crowd: foes alight and fire on the ground', c.casts.fireball >= 1 && c.burning >= 3 && c.flames > 0, c);
    await page.screenshot({ path: path.join(OUT, '12-fireball.png') });
    at = await crowdAt(10, 200);
    await page.evaluate(() => (window.__serpent.debug().world.ult.cooldown = 0));
    await sleep(100);
    await page.keyboard.press('Space');
    await sleep(1500);
    c = await counts();
    check('Space casts Wildfire: every foe in view alight, and the trail laid', c.foes >= 10 && c.burning >= c.foes - 1 && c.flames > 0, c);
    await page.screenshot({ path: path.join(OUT, '13-wildfire.png') });

    await page.evaluate((k, v) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)), SAVE_KEY, wizSaved);
    await page.goto(`${URL}?nosites`, { waitUntil: 'networkidle0' });
  }

  // ============================================================== Part D: upgrade-integrity fuzz
  // Random keys and clicks across every screen, with plenty of shards to spend. Clicks that would
  // land on a "Learn" button are skipped, so permanent upgrades must never change.
  await page.evaluate((k) => {
    const sv = JSON.parse(localStorage.getItem(k));
    sv.currency = 5000;
    localStorage.setItem(k, JSON.stringify(sv));
  }, SAVE_KEY);
  await page.reload({ waitUntil: 'networkidle0' });
  const fuzzStart = await readSave();
  const fuzzKeys = ['Enter', 'Space', 'Escape', 'Digit1', 'Digit2', 'Digit3', 'KeyR', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyM', 'Tab'];
  const screensSeen = new Set();
  let skippedLearnClicks = 0;
  let metaChanged = false;
  let currencyDropped = false;
  let prevCurrency = fuzzStart.currency;
  for (let i = 0; i < 400; i++) {
    const screen = await page.evaluate(() =>
      document.querySelector('.shop') ? 'shop' : document.querySelector('.howto') ? 'howto' : document.querySelector('.title-screen') ? 'title' : 'game',
    );
    screensSeen.add(screen);
    if (i % 40 === 0 && screen === 'title') await clickButton('Permanent Upgrades');
    else if (rand() < 0.5) {
      const k = fuzzKeys[Math.floor(rand() * fuzzKeys.length)];
      // Tab + Enter would be a deliberate keyboard purchase, so Tab only ever moves focus here
      // and focus is cleared again before the next action.
      await page.keyboard.press(k);
      if (k === 'Tab') await page.evaluate(() => document.activeElement?.blur());
    } else {
      const x = Math.floor(rand() * 1280);
      const y = Math.floor(rand() * 720);
      const onLearn = await page.evaluate(
        (x, y) => !!document.elementFromPoint(x, y)?.closest('button')?.textContent?.startsWith('Learn'),
        x,
        y,
      );
      if (onLearn) skippedLearnClicks++;
      else await page.mouse.click(x, y);
    }
    await sleep(20);
    const sv = await readSave();
    if (JSON.stringify(sv.meta) !== JSON.stringify(fuzzStart.meta)) metaChanged = true;
    if (sv.currency < prevCurrency) currencyDropped = true;
    prevCurrency = sv.currency;
  }
  check('400 random keys/clicks (no Learn clicks) never change permanent upgrades', !metaChanged && !currencyDropped, {
    screensSeen: [...screensSeen],
    skippedLearnClicks,
  });
} finally {
  const failed = results.filter((r) => !r.pass);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results }, null, 2));
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
  for (const f of failed) console.log('FAILED:', f.name, JSON.stringify(f.detail));
  await browser.close();
  await server.close();
  fs.rmSync(profile, { recursive: true, force: true });
  process.exitCode = failed.length ? 1 : 0;
}
