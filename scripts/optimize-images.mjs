/**
 * Image pipeline for the virtual tour.
 *
 *   images/*.{jpg,jpeg,png,webp}  (originals, kept untouched)
 *        │
 *        ├─► public/photos/<key>.webp          (≤1600px wide, never upscaled)
 *        └─► src/data/photos.generated.json    (size, blur placeholder, glass tint)
 *
 * <key> is the file name without extension, e.g. "hall" for images/hall.jpg.
 * If both "hall.jpg" and "hall-enhanced.jpg" exist, the enhanced one wins.
 *
 * It also validates src/data/scenes.json and prints friendly warnings, so a typo
 * in a scene id or image name is caught before you deploy.
 *
 * Run directly (`npm run images`) or imported by vite.config.js.
 */
import sharp from 'sharp';
import { readdir, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC_DIR = path.join(ROOT, 'images');
export const SCENES_FILE = path.join(ROOT, 'src', 'data', 'scenes.json');
const OUT_DIR = path.join(ROOT, 'public', 'photos');
const MANIFEST_FILE = path.join(ROOT, 'src', 'data', 'photos.generated.json');

const MAX_WIDTH = 1600;
const QUALITY = 82;
const PIPELINE_VERSION = 3; // bump to force every photo to be re-encoded
const IMAGE_EXT = /\.(jpe?g|png|webp|avif|tiff?)$/i;
const ENHANCED = /[-_ .](enhanced|edited|hdr|final)$/i;

const c = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  warn: (s) => `\x1b[33m${s}\x1b[0m`,
  err: (s) => `\x1b[31m${s}\x1b[0m`,
};

/** Pick one source file per key, preferring "-enhanced" variants. */
async function collectSources() {
  if (!existsSync(SRC_DIR)) return new Map();
  const files = (await readdir(SRC_DIR)).filter((f) => IMAGE_EXT.test(f) && !f.startsWith('.'));
  const byKey = new Map();
  for (const file of files.sort()) {
    const base = file.replace(IMAGE_EXT, '');
    const enhanced = ENHANCED.test(base);
    const key = base.replace(ENHANCED, '');
    const prev = byKey.get(key);
    if (!prev || (enhanced && !prev.enhanced)) byKey.set(key, { key, file, enhanced });
  }
  return byKey;
}

/* ---------- colour helpers ---------- */
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

/**
 * Glass tint: the photo's most characteristic hue, darkened so white text stays
 * readable on the frosted panels (the reference's "green glass" look).
 */
async function computeTint(input) {
  const { data } = await sharp(input).resize(64, 48, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const buckets = Array.from({ length: 24 }, () => ({ w: 0, h: 0, s: 0 }));
  let grey = 0;
  for (let i = 0; i < data.length; i += 3) {
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    const weight = s * (1 - Math.abs(2 * l - 1)); // vivid mid-tones count most
    if (weight < 0.08) { grey++; continue; }
    const b = buckets[Math.floor(h / 15) % 24];
    b.w += weight; b.h += h * weight; b.s += s * weight;
  }
  const best = buckets.reduce((a, b) => (b.w > a.w ? b : a));
  const pixels = data.length / 3;
  if (best.w < pixels * 0.02) return hslToHex(30, 0.06, 0.24); // nearly greyscale photo
  const hue = best.h / best.w;
  const sat = Math.min(0.32, Math.max(0.12, (best.s / best.w) * 0.45));
  return hslToHex(hue, sat, 0.25);
}

async function encode(src, out) {
  await sharp(src)
    .rotate() // honour EXIF orientation from the phone
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .webp({ quality: QUALITY, effort: 5, smartSubsample: true })
    .toFile(out);
}

async function placeholder(src) {
  const buf = await sharp(src).rotate().resize(24).webp({ quality: 45 }).toBuffer();
  return `data:image/webp;base64,${buf.toString('base64')}`;
}

/* ---------- scenes.json validation ---------- */
function validateScenes(data, photoKeys) {
  const errors = [], warnings = [];
  const keyOf = (img) => String(img || '').replace(IMAGE_EXT, '');
  if (!data || !Array.isArray(data.scenes)) {
    errors.push('scenes.json must contain a "scenes" array');
    return { errors, warnings };
  }
  const ids = new Set();
  const floorIds = new Set((data.floors || []).map((f) => f.id));
  const groupIds = new Set((data.groups || []).map((g) => g && g.id));
  const byId = new Map(data.scenes.map((s) => [s.id, s]));
  for (const s of data.scenes) {
    if (!s.id) { errors.push('a scene is missing its "id"'); continue; }
    if (ids.has(s.id)) errors.push(`duplicate scene id "${s.id}"`);
    ids.add(s.id);
  }
  for (const s of data.scenes) {
    const where = `scene "${s.id}"`;
    if (!s.title) warnings.push(`${where}: no "title"`);
    if (s.floor && floorIds.size && !floorIds.has(s.floor)) warnings.push(`${where}: unknown floor "${s.floor}"`);
    if (s.parent && !ids.has(s.parent)) warnings.push(`${where}: parent "${s.parent}" is not a scene id`);
    const group = s.group || byId.get(s.parent)?.group;
    if (groupIds.size && !groupIds.has(group)) {
      warnings.push(`${where}: ${group ? `unknown group "${group}"` : 'no "group"'}, so the menu lists it under "More"`);
    }
    if (s.badge != null && typeof s.badge !== 'string') errors.push(`${where}: "badge" must be text, for example "Premium"`);
    if (!photoKeys.has(keyOf(s.image))) {
      warnings.push(`${where}: photo "${s.image}" not found in /images, so the scene is hidden for now`);
    }
    (s.hotspots || []).forEach((h, i) => {
      const hw = `${where} hotspot #${i + 1} (${h.label || h.target || h.type})`;
      if (!['nav', 'info', 'view'].includes(h.type)) errors.push(`${hw}: type must be "nav", "info" or "view"`);
      if (!(h.x >= 0 && h.x <= 100 && h.y >= 0 && h.y <= 100)) errors.push(`${hw}: x/y must be percentages 0–100`);
      if ((h.type === 'nav' || h.type === 'view') && !ids.has(h.target)) errors.push(`${hw}: target "${h.target}" is not a scene id`);
      if (h.type === 'info') {
        const crop = h.closeup?.crop || h.thumb?.crop;
        if (crop && (crop.x < 0 || crop.y < 0 || crop.w <= 0 || crop.h <= 0 || crop.x + crop.w > 100.01 || crop.y + crop.h > 100.01)) {
          errors.push(`${hw}: crop must stay inside the photo (x+w ≤ 100, y+h ≤ 100)`);
        }
        const img = h.closeup?.image;
        if (img && !photoKeys.has(keyOf(img))) warnings.push(`${hw}: close-up photo "${img}" not found, so the crop is used instead`);
        if (h.cardSide && !['left', 'right'].includes(h.cardSide)) errors.push(`${hw}: cardSide must be "left" or "right"`);
      }
    });
  }
  if (data.start && !ids.has(data.start)) errors.push(`"start" scene "${data.start}" does not exist`);
  return { errors, warnings };
}

export async function optimizeImages({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(path.dirname(MANIFEST_FILE), { recursive: true });

  let previous = {};
  try { previous = JSON.parse(await readFile(MANIFEST_FILE, 'utf8')); } catch { /* first run */ }

  const sources = await collectSources();
  const manifest = {};
  let encoded = 0, reused = 0;

  for (const { key, file } of sources.values()) {
    const src = path.join(SRC_DIR, file);
    const out = path.join(OUT_DIR, `${key}.webp`);
    const st = await stat(src);
    const stamp = `${PIPELINE_VERSION}:${file}:${st.size}:${Math.round(st.mtimeMs)}`;
    const prev = previous[key];
    if (prev && prev.stamp === stamp && existsSync(out)) {
      manifest[key] = prev; reused++;
      continue;
    }
    await encode(src, out);
    const meta = await sharp(out).metadata();
    const bytes = (await stat(out)).size;
    manifest[key] = {
      src: `photos/${key}.webp`,
      w: meta.width,
      h: meta.height,
      bytes,
      tint: await computeTint(src),
      lqip: await placeholder(src),
      source: file,
      stamp,
    };
    encoded++;
    log(`${c.ok('✓')} ${file.padEnd(28)} → photos/${key}.webp ${c.dim(`${meta.width}×${meta.height}, ${(bytes / 1024).toFixed(0)} KB`)}`);
  }

  const json = JSON.stringify(manifest, null, 2) + '\n';
  let old = '';
  try { old = await readFile(MANIFEST_FILE, 'utf8'); } catch { /* none */ }
  if (json !== old) await writeFile(MANIFEST_FILE, json);

  log(c.dim(`photos: ${encoded} encoded, ${reused} up to date (${sources.size} total)`));

  // Validate scenes.json against the photos we have.
  let data;
  try {
    data = JSON.parse(await readFile(SCENES_FILE, 'utf8'));
  } catch (e) {
    const msg = `src/data/scenes.json is not valid JSON: ${e.message}`;
    console.error(c.err(`✗ ${msg}`));
    return { ok: false, errors: [msg], warnings: [] };
  }
  const { errors, warnings } = validateScenes(data, new Set(Object.keys(manifest)));
  for (const w of warnings) log(c.warn(`⚠ ${w}`));
  for (const e of errors) console.error(c.err(`✗ ${e}`));
  return { ok: errors.length === 0, errors, warnings, manifest };
}

// CLI
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const res = await optimizeImages();
  if (!res.ok) {
    console.error(c.err('\nFix the errors above in src/data/scenes.json, then run again.'));
    process.exit(1);
  }
}
