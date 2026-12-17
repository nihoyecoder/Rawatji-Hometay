import './styles.css';
import rawData from './data/scenes.json';
import photos from './data/photos.generated.json';
import { buildTour } from './lib/data.js';
import { Viewer } from './lib/viewer.js';
import { Hotspots, arrowDir } from './lib/hotspots.js';
import { Minimap } from './lib/minimap.js';
import { createMenu, createZoom, createModal, updateBooking } from './lib/ui.js';

const $ = (id) => document.getElementById(id);
const BASE = import.meta.env.BASE_URL;
const SITE_TITLE = 'Rawat Ji Homestay – Virtual Walkthrough';

// window.__TOUR_DATA__ lets tests and previews inject a different tour.
const tour = buildTour(window.__TOUR_DATA__ || rawData, window.__TOUR_PHOTOS__ || photos, BASE);

const app = $('app');
const frame = $('frame');
const stage = $('stage');
const ambient = document.querySelector('.ambient');
const compactQuery = matchMedia('(max-width: 760px), (max-height: 520px)');
const isCompact = () => compactQuery.matches;
const unit = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;

let current = null;
let navToken = 0;
const trail = []; // scenes visited, for "back" transitions

/* ---------- UI obstacles (cached; hotspots avoid them) ---------- */
let obstacleCache = null;
function obstacles() {
  if (obstacleCache) return obstacleCache;
  const list = [];
  if (app.dataset.ui !== 'hidden') {
    const fr = frame.getBoundingClientRect();
    const add = (node, bottom = false) => {
      if (!node || node.hidden) return;
      const r = node.getBoundingClientRect();
      if (!r.width || !r.height) return;
      list.push({ l: r.left - fr.left, t: r.top - fr.top, r: r.right - fr.left, b: r.bottom - fr.top, bottom });
    };
    add($('info'));
    if (isCompact()) {
      add($('sceneBtn'));
      add($('topbarActions')); // the glass capsule with Details / Hide UI
      for (const p of $('book').querySelectorAll('.pill')) add(p, true);
    } else {
      add($('topbar'));
      add($('book'), true);
    }
    add($('zoom'), true);
    add($('map'), true);
  }
  obstacleCache = list;
  return list;
}
const invalidate = () => {
  obstacleCache = null;
  hotspots.sizesDirty = true;
  hotspots.schedule();
};

/* ---------- core pieces ---------- */
const viewer = new Viewer(stage, {
  minZoom: 1,
  maxZoom: 2.5,
  onChange: () => {
    hotspots.schedule();
    zoom.update();
  },
  onInteract: () => dismissHint(),
  // while the guest looks around, object labels and view cards fade out so the room shows
  // clearly; they come back a moment after the photo stops (arrows stay)
  onLook: (on) => $('hotspots').classList.toggle('is-looking', on && !hotspots.editing),
});

const hotspots = new Hotspots($('hotspots'), {
  viewer,
  tour,
  getObstacles: obstacles,
  isCompact,
  unit,
  onNav: (h, origin) => go(h.target, { origin, direction: h.type === 'nav' && arrowDir(h.rotate) === 180 ? 'back' : 'forward' }),
  onInfo: (h) => modal.open(current, h),
});

const zoom = createZoom({ el: $('zoom'), track: $('zoomTrack'), knob: $('zoomKnob'), viewer });

const menu = createMenu({
  button: $('sceneBtn'),
  menu: $('sceneMenu'),
  tour,
  onPick: (id) => go(id, { direction: 'forward' }),
});

// The floor-plan mini-map is switched with "features": { "minimap": true } in scenes.json.
const minimap = tour.features.minimap
  ? new Minimap($('map'), { tour, onPick: (id) => go(id, { direction: 'forward' }) })
  : null;
if (!minimap) $('map').hidden = true;

const modal = createModal({ root: $('modal'), tour, frame, isCompact });

/* ---------- navigation ---------- */
function sceneFromHash() {
  const m = /(?:^|[#&])scene=([\w-]+)/.exec(location.hash);
  return m && tour.byId.has(m[1]) ? m[1] : null;
}

function setAmbient(scene) {
  const layer = document.createElement('div');
  layer.className = 'ambient__layer';
  layer.style.backgroundImage = `url("${scene.photo.lqip}")`;
  ambient.append(layer);
  requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('is-on')));
  const old = [...ambient.children].slice(0, -1);
  setTimeout(() => old.forEach((n) => n.remove()), 1100);
}

function setInfo(scene) {
  const info = $('info');
  const swap = () => {
    $('infoTitle').textContent = scene.title;
    if (scene.badge) {
      const badge = document.createElement('span');
      badge.className = 'badge info__badge';
      badge.textContent = scene.badge;
      $('infoTitle').append(' ', badge);
    }
    $('infoDesc').textContent = scene.description || '';
    $('infoDesc').hidden = !scene.description;
    info.classList.remove('is-swapping');
    obstacleCache = null;
    hotspots.schedule();
  };
  if (!current || matchMedia('(prefers-reduced-motion: reduce)').matches) swap();
  else {
    info.classList.add('is-swapping');
    setTimeout(swap, 220);
  }
  $('sceneBtnText').textContent = scene.short || scene.title; // "short" keeps long names readable in the button
  $('announcer').textContent = `${scene.title}. ${scene.description || ''}`;
  document.title = `${scene.title} · ${SITE_TITLE}`;
}

function preloadNeighbours(scene) {
  const ids = new Set(scene.hotspots.filter((h) => h.type === 'nav' || h.type === 'view').map((h) => h.target));
  const idx = tour.scenes.indexOf(scene);
  if (tour.scenes[idx + 1]) ids.add(tour.scenes[idx + 1].id);
  const run = () => {
    for (const id of ids) {
      const s = tour.byId.get(id);
      if (!s || s.preloaded) continue;
      s.preloaded = true;
      const img = new Image();
      img.fetchPriority = 'low';
      img.decoding = 'async';
      img.src = s.photo.url;
    }
  };
  ('requestIdleCallback' in window ? requestIdleCallback : setTimeout)(run, { timeout: 1500 });
}

async function go(id, { origin = null, direction, push = true, instant = false } = {}) {
  const scene = tour.byId.get(id);
  if (!scene || scene === current) return;
  const prevScene = current;
  if (!direction) direction = prevScene && trail[trail.length - 2] === scene.id ? 'back' : 'forward';
  if (direction === 'back' && trail[trail.length - 2] === scene.id) trail.pop();
  else trail.push(scene.id);

  setInfo(scene);
  current = scene;
  const token = ++navToken;

  if (push) {
    const url = `#scene=${encodeURIComponent(scene.id)}`;
    if (!prevScene) history.replaceState({ scene: scene.id }, '', url);
    else history.pushState({ scene: scene.id }, '', url);
  }
  app.style.setProperty('--tint', scene.tint);
  setAmbient(scene);
  menu.setCurrent(scene.id);
  minimap?.setScene(scene);
  updateBooking({ wa: $('waLink'), call: $('callLink'), property: tour.property, scene });
  modal.close();
  hotspots.hideAll();

  // the very first screen (Outside) opens at the top of the photo and glides down to the bottom
  const intro = !prevScene && scene.id === tour.start;
  const done = await viewer.show(scene, { direction, origin, instant, fromTop: intro });
  if (token !== navToken) return;
  hotspots.render(scene);
  hotspots.enter();
  if (!done) return;
  if (intro) viewer.glideDown();
  preloadNeighbours(scene);
  maybeHint();
}

function step(delta) {
  const list = tour.scenes;
  const i = list.indexOf(current);
  const next = list[(i + delta + list.length) % list.length];
  go(next.id, { direction: delta > 0 ? 'forward' : 'back' });
}

window.addEventListener('popstate', () => {
  const id = sceneFromHash() || tour.start;
  go(id, { push: false, direction: 'back' });
});
window.addEventListener('hashchange', () => {
  const id = sceneFromHash();
  if (id && id !== current?.id) go(id, { push: false });
});

/* ---------- Hide UI / details ---------- */
function setUI(visible) {
  app.dataset.ui = visible ? 'visible' : 'hidden';
  menu.close();
  if (!visible) $('showBtn').focus({ preventScroll: true });
  else $('hideBtn').focus({ preventScroll: true });
  invalidate();
}
$('hideBtn').addEventListener('click', () => setUI(false));
$('showBtn').addEventListener('click', () => setUI(true));

$('detailsBtn').addEventListener('click', () => {
  const open = !$('info').classList.contains('is-open');
  $('info').classList.toggle('is-open', open);
  $('detailsBtn').setAttribute('aria-expanded', String(open));
  $('detailsBtn').setAttribute('aria-label', open ? 'Hide room details' : 'Show room details');
  invalidate();
});

/* ---------- "drag to look around" hint (phones, first visit) ---------- */
let hintTimer = 0;
function maybeHint() {
  if (!isCompact() || viewer.overflow().x < 40) return;
  try {
    if (localStorage.getItem('tour-hint')) return;
    localStorage.setItem('tour-hint', '1');
  } catch { /* private mode */ }
  $('hint').hidden = false;
  hintTimer = setTimeout(dismissHint, 3400);
}
function dismissHint() {
  clearTimeout(hintTimer);
  $('hint').hidden = true;
}

/* ---------- keyboard ---------- */
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  if (modal.isOpen() || menu.isOpen()) return;
  const t = e.target;
  if (t.matches?.('input, textarea, select, [contenteditable="true"]')) return;
  if (t.closest?.('#zoom')) return; // the slider handles its own keys
  switch (e.key) {
    case 'ArrowRight': step(1); break;
    case 'ArrowLeft': step(-1); break;
    case 'ArrowUp':
    case '+':
    case '=': viewer.zoomBy(0.25); break;
    case 'ArrowDown':
    case '-':
    case '_': viewer.zoomBy(-0.25); break;
    case '0': viewer.zoomTo(1); break;
    case 'h':
    case 'H': setUI(app.dataset.ui === 'hidden'); break;
    case 'Escape':
      if (app.dataset.ui === 'hidden') setUI(true);
      else if (viewer.z > 1.001) viewer.zoomTo(1);
      else return;
      break;
    default: return;
  }
  e.preventDefault();
});

/* ---------- resize ---------- */
new ResizeObserver(() => {
  viewer.resize();
  modal.resize();
  invalidate();
}).observe(frame);
compactQuery.addEventListener('change', () => {
  $('info').classList.remove('is-open');
  invalidate();
});
document.fonts?.ready.then(invalidate);

/* ---------- start ---------- */
if (!tour.scenes.length) {
  $('infoTitle').textContent = 'No photos yet';
  $('infoDesc').textContent = 'Add photos to /images and list them in src/data/scenes.json.';
} else {
  go(sceneFromHash() || tour.start, { instant: true, direction: 'none' });
}

if (new URLSearchParams(location.search).has('edit')) {
  import('./lib/editor.js').then(({ startEditor }) =>
    startEditor({ tour, viewer, hotspots, frame, app, getScene: () => current, relayout: invalidate }),
  );
}

// handy for debugging in the console
window.tour = { tour, viewer, go, get scene() { return current; } };
