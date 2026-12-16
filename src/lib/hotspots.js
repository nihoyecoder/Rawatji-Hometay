/**
 * Hotspots layer.
 *
 *  info → white dot + elbow connector + glass card (label + thumbnail),
 *         card variants "thumb-left" (default), "thumb-right", "pill".
 *  nav  → frosted ellipse "on the floor" with a white chevron in perspective.
 *
 * Everything is positioned from image % → screen px on every pan/zoom, and a
 * small layout pass keeps cards inside the frame and clear of the UI panels
 * (flipping side / direction when needed). On phones at most 2 cards show.
 */
import { closeupOf, fitCrop } from './data.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
const inside = (p, r, pad = 0) => p.x >= r.l - pad && p.x <= r.r + pad && p.y >= r.t - pad && p.y <= r.b + pad;

/** Chevron pointing "forward" (−y) inside a unit circle, rotated on the floor. */
function chevron(rotate = 0) {
  const s = svg('svg', { class: 'nav__chev', viewBox: '-1 -1 2 2', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const g = svg('g', { transform: `rotate(${rotate})` });
  // thick "^" drawn as a filled outline so it squashes like paint on the floor
  g.append(svg('path', { d: 'M-0.4 0.05 L0 -0.35 L0.4 0.05 L0.4 0.35 L0 -0.05 L-0.4 0.35 Z' }));
  s.append(g);
  return s;
}

export class Hotspots {
  constructor(root, { viewer, tour, getObstacles, onNav, onInfo, isCompact, unit }) {
    this.root = root;
    this.viewer = viewer;
    this.tour = tour;
    this.getObstacles = getObstacles;
    this.onNav = onNav;
    this.onInfo = onInfo;
    this.isCompact = isCompact;
    this.unit = unit;
    this.items = [];
    this.scene = null;
    this.raf = 0;
    this.sizesDirty = true;
  }

  /* ---------- build ---------- */
  render(scene) {
    this.scene = scene;
    this.root.replaceChildren();
    this.items = scene.hotspots.map((h) => (h.type === 'nav' ? this.buildNav(h) : this.buildInfo(h, scene)));
    for (const it of this.items) this.root.append(it.el);
    this.sizesDirty = true;
    this.layout();
  }

  buildInfo(h, scene) {
    const variant = ['thumb-left', 'thumb-right', 'pill'].includes(h.variant) ? h.variant : 'thumb-left';
    const root = el('div', 'hs hs--info is-entering');
    const line = svg('svg', { class: 'hs__line', 'aria-hidden': 'true' });
    const path = svg('path');
    line.append(path);

    const card = el('button', `hs__card hs__card--${variant} glass`);
    card.type = 'button';
    card.setAttribute('aria-label', `${h.label}: open close-up`);
    let thumb = null, thumbImg = null;
    if (variant !== 'pill') {
      thumb = el('span', 'hs__thumb');
      thumbImg = new Image();
      thumbImg.alt = '';
      thumbImg.decoding = 'async';
      thumbImg.draggable = false;
      thumb.append(thumbImg);
      card.append(thumb);
    }
    card.append(el('span', 'hs__label', h.label));

    const dot = el('button', 'hs__dot');
    dot.type = 'button';
    dot.setAttribute('aria-label', `${h.label}: open close-up`);
    dot.tabIndex = -1; // the card is the keyboard target; avoid double tab stops

    root.append(line, card, dot);
    const open = (e) => {
      e.stopPropagation();
      if (root.dataset.dragged) return;
      this.onInfo(h);
    };
    card.addEventListener('click', open);
    dot.addEventListener('click', (e) => {
      // a dot whose card is hidden (phone / collision) opens the close-up directly
      open(e);
    });

    const item = { kind: 'info', h, el: root, card, dot, path, line, thumb, thumbImg, variant, size: null, src: null };
    if (thumbImg) {
      item.src = closeupOf(this.tour, scene, h, 'thumb');
      thumbImg.src = item.src.url;
    }
    return item;
  }

  buildNav(h) {
    const target = this.tour.byId.get(h.target);
    const label = h.label || target?.title || h.target;
    const root = el('div', 'hs hs--nav is-entering');
    const btn = el('button', 'nav');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Go to ${target?.title || label}`);
    btn.append(el('span', 'nav__disc'), chevron(h.rotate || 0));
    // the label sits outside the scaled marker so far-away arrows keep readable text
    const tag = el('span', 'nav__label glass', label);
    tag.setAttribute('aria-hidden', 'true');
    root.append(btn, tag);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (root.dataset.dragged) return;
      this.onNav(h, { x: this.posOf(h).x, y: this.posOf(h).y });
    });
    return { kind: 'nav', h, el: root, btn };
  }

  posOf(h) {
    return this.viewer.toScreen(h.x, h.y);
  }

  /* ---------- layout ---------- */
  schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.layout();
    });
  }

  measureSizes() {
    for (const it of this.items) {
      if (it.kind === 'nav') {
        const tag = it.el.querySelector('.nav__label');
        it.size = { w: it.btn.offsetWidth, h: it.btn.offsetHeight, lw: tag.offsetWidth, lh: tag.offsetHeight };
        continue;
      }
      it.size = { w: it.card.offsetWidth, h: it.card.offsetHeight };
      if (it.thumb && it.src) {
        fitCrop(it.thumbImg, it.src, it.thumb.clientWidth, it.thumb.clientHeight);
      }
    }
    this.sizesDirty = false;
  }

  layout() {
    if (!this.scene || !this.items.length) return;
    if (this.sizesDirty) this.measureSizes();
    const v = this.viewer;
    const W = v.W, H = v.H;
    const u = this.unit();
    const compact = this.isCompact();
    const obstacles = this.getObstacles();
    const pad = compact ? 8 : 12 * u;
    const bounds = { l: pad, t: pad, r: W - pad, b: H - pad };

    // ---- nav markers ----
    const navRects = [];
    for (const it of this.items) {
      if (it.kind !== 'nav') continue;
      const p = this.posOf(it.h);
      const k = it.h.scale ?? 1;
      const nw = it.size.w * k, nh = it.size.h * k;
      // on phones the label is always visible, so it counts as part of the marker
      const lw = compact ? Math.max(nw, it.size.lw) : nw;
      const extra = compact ? it.size.lh + 6 : 0;
      let y = p.y;
      const rectAt = (yy) => ({ l: p.x - lw / 2, r: p.x + lw / 2, t: yy - nh / 2, b: yy + nh / 2 + extra });
      if (!this.editing) {
        // keep floor arrows above the bottom panels and inside the frame
        for (let i = 0; i < 3; i++) {
          const hit = obstacles.find((o) => o.bottom && overlap(rectAt(y), o) > 0);
          if (!hit) break;
          y = hit.t - nh / 2 - extra - 6;
        }
        if (y + nh / 2 + extra > H - 6) y = H - 6 - nh / 2 - extra;
      }
      const out = p.x < -nw / 4 || p.x > W + nw / 4 || y < nh / 2 || Math.abs(y - p.y) > H * 0.22 ||
        (!this.editing && obstacles.some((o) => !o.bottom && overlap(rectAt(y), o) > nw * nh * 0.25));
      it.el.style.transform = `translate3d(${p.x}px, ${y}px, 0)`;
      it.el.style.setProperty('--k', k);
      it.el.classList.toggle('is-out', out);
      it.y = y;
      if (!out) navRects.push(rectAt(y));
    }

    // ---- info cards ----
    const infos = this.items.filter((it) => it.kind === 'info');
    for (const it of infos) {
      it.p = this.posOf(it.h);
      it.visible = it.p.x >= 4 && it.p.x <= W - 4 && it.p.y >= 4 && it.p.y <= H - 4 &&
        !obstacles.some((o) => inside(it.p, o, 6));
    }
    const order = compact
      ? infos.filter((it) => it.visible).sort((a, b) => Math.hypot(a.p.x - W / 2, a.p.y - H * 0.45) - Math.hypot(b.p.x - W / 2, b.p.y - H * 0.45))
      : infos.filter((it) => it.visible);
    const maxCards = compact ? 2 : Infinity;
    const placed = [];
    const dots = infos.filter((it) => it.visible).map((it) => ({ l: it.p.x - 8, r: it.p.x + 8, t: it.p.y - 8, b: it.p.y + 8, it }));
    let shown = 0;

    for (const it of infos) {
      it.el.classList.toggle('is-out', !it.visible);
      if (!it.visible) continue;
      it.el.style.transform = `translate3d(${it.p.x}px, ${it.p.y}px, 0)`;
    }

    for (const it of order) {
      const { w: cw, h: ch } = it.size;
      const h = it.h;
      const scaleK = compact ? 0.8 : u;
      const dx = Math.max(16, (h.cardDx ?? 48) * scaleK);
      const dy0 = (h.cardDy ?? -100) * scaleK;
      const side0 = h.cardSide === 'left' ? -1 : 1;
      const candidates = this.editing
        ? [[side0, dy0]]
        : (() => {
          const far = Math.sign(dy0 || -1) * Math.max(Math.abs(dy0) * 1.6, 130 * scaleK);
          // last resort (mostly phones, where a card cannot fit beside a central dot):
          // the card centred above or below its dot with a straight connector
          const gap = ch / 2 + 30 * scaleK;
          const up = dy0 <= 0 ? -1 : 1;
          return [
            [side0, dy0], [-side0, dy0], [side0, -dy0], [-side0, -dy0],
            [side0, dy0 * 0.5], [-side0, dy0 * 0.5], [side0, far], [-side0, far],
            [side0, -far], [-side0, -far], [side0, 0], [-side0, 0],
            [0, up * gap], [0, -up * gap], [0, up * (gap + 60 * scaleK)], [0, -up * (gap + 60 * scaleK)],
          ];
        })();
      let best = null;
      for (const [side, dy] of candidates) {
        const l = side === 0
          ? Math.min(Math.max(it.p.x - cw / 2, bounds.l), bounds.r - cw)
          : side > 0 ? it.p.x + dx : it.p.x - dx - cw;
        const t = it.p.y + dy - ch / 2;
        const r = { l, t, r: l + cw, b: t + ch };
        const out = r.l < bounds.l || r.t < bounds.t || r.r > bounds.r || r.b > bounds.b;
        if (out && !this.editing) continue;
        let cost = 0;
        for (const o of obstacles) cost += overlap(r, o) * 4;
        for (const q of placed) cost += overlap(r, q) * 3;
        for (const d of dots) if (d.it !== it) cost += overlap(r, d) * 2;
        for (const n of navRects) cost += overlap(r, n);
        if (!best || cost < best.cost) best = { side, dy, r, cost };
        if (cost === 0) break;
      }
      const fits = this.editing || (best && best.cost < cw * ch * 0.04 && shown < maxCards);
      it.el.classList.toggle('is-collapsed', !fits);
      if (!fits) continue;
      shown++;
      placed.push(best.r);
      const { side, dy, r } = best;
      it.card.style.transform = `translate3d(${r.l - it.p.x}px, ${r.t - it.p.y}px, 0)`;
      const ex = side * dx;
      const rr = Math.min(10 * (compact ? 1 : u), Math.abs(dy), dx);
      const d = side === 0
        ? `M0 0 V${dy > 0 ? r.t - it.p.y : r.b - it.p.y}`
        : Math.abs(dy) < 1.5
        ? `M0 0 H${ex}`
        : `M0 0 V${dy - Math.sign(dy) * rr} Q0 ${dy} ${side * rr} ${dy} H${ex}`;
      it.path.setAttribute('d', d);
    }
  }

  /* ---------- enter / leave ---------- */
  hideAll() {
    for (const it of this.items) it.el.classList.add('is-out');
  }

  enter() {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.items.forEach((it, i) => {
      it.el.style.transitionDelay = reduced ? '0ms' : `${120 + i * 70}ms`;
      it.el.classList.remove('is-entering');
      setTimeout(() => { it.el.style.transitionDelay = ''; }, 900 + i * 70);
    });
  }
}
