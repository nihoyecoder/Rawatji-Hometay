/**
 * Turns src/data/scenes.json + the generated photo manifest into the runtime
 * tour model. Scenes whose photo is not in /images yet are skipped (and nav
 * hotspots pointing at them are dropped), so the JSON can describe rooms
 * before their photos exist.
 *
 * Hotspot objects are NOT copied: edit mode mutates them in place and exports
 * the original JSON.
 */
const EXT = /\.(jpe?g|png|webp|avif|tiff?)$/i;
export const photoKey = (name) => String(name ?? '').replace(EXT, '');

export function buildTour(raw, photos, base = '/') {
  const resolve = (key) => {
    const p = photos[photoKey(key)];
    return p ? { ...p, url: base + p.src } : null;
  };

  const floors = (raw.floors || []).map((f) => ({
    ...f,
    plan: [].concat(f.plan || []),
    viewBox: f.viewBox || '0 0 240 150',
  }));

  const scenes = [];
  const byId = new Map();
  const hidden = [];
  for (const s of raw.scenes || []) {
    const photo = resolve(s.image);
    if (!photo) {
      hidden.push(s.id);
      continue;
    }
    const scene = {
      ...s,
      raw: s,
      photo,
      tint: s.tint || photo.tint,
      focus: s.focus || { x: 50, y: 50 },
      hotspots: [],
    };
    scenes.push(scene);
    byId.set(s.id, scene);
  }
  if (hidden.length) {
    console.info(`[tour] hidden until their photos are added to /images: ${hidden.join(', ')}`);
  }

  const rawById = new Map((raw.scenes || []).map((s) => [s.id, s]));
  for (const scene of scenes) {
    // arrows and view cards to scenes without a photo yet are left out
    scene.hotspots = (scene.raw.hotspots || []).filter((h) => (h.type !== 'nav' && h.type !== 'view') || byId.has(h.target));
    // menu section: the scene's own "group", else its room's (bathrooms and second views sit with their room)
    scene.group = scene.raw.group || rawById.get(scene.raw.parent)?.group;
  }

  // menu sections, in this order; without "groups" the menu is split by floor
  const groups = (raw.groups || []).filter((g) => g && g.id);

  const start = byId.has(raw.start) ? raw.start : scenes[0]?.id;
  const floorOf = (id) => floors.find((f) => f.id === id);
  const features = { minimap: true, closeups: true, ...(raw.features || {}) };
  return { raw, property: raw.property || {}, features, floors, groups, scenes, byId, start, floorOf, resolve };
}

/**
 * What to show for an info hotspot, as { url, w, h, crop } where crop is in %
 * of that image. A dedicated close-up photo wins over a crop of the scene photo.
 */
export function closeupOf(tour, scene, h, which = 'closeup') {
  const spec = (which === 'thumb' && h.thumb) || h.closeup || {};
  if (spec.image) {
    const p = tour.resolve(spec.image);
    if (p) return { url: p.url, w: p.w, h: p.h, crop: spec.crop || { x: 0, y: 0, w: 100, h: 100 } };
  }
  const crop = spec.crop || defaultCrop(h);
  return { url: scene.photo.url, w: scene.photo.w, h: scene.photo.h, crop };
}

function defaultCrop(h) {
  const w = 30, hh = 30;
  return {
    x: Math.min(100 - w, Math.max(0, h.x - w / 2)),
    y: Math.min(100 - hh, Math.max(0, h.y - hh / 2)),
    w,
    h: hh,
  };
}

/**
 * Position an <img> inside a box so the crop rect covers the box (like
 * object-fit: cover, but for a sub-rectangle of the photo).
 */
export function fitCrop(img, src, boxW, boxH) {
  const cw = (src.crop.w / 100) * src.w;
  const ch = (src.crop.h / 100) * src.h;
  const s = Math.max(boxW / cw, boxH / ch);
  const left = -(src.crop.x / 100) * src.w * s + (boxW - cw * s) / 2;
  const top = -(src.crop.y / 100) * src.h * s + (boxH - ch * s) / 2;
  img.style.width = `${src.w}px`;
  img.style.height = `${src.h}px`;
  img.style.transform = `translate(${left}px, ${top}px) scale(${s})`;
}
