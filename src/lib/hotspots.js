/**
 * Hotspots layer.
 *
 *  info → white dot + elbow connector + compact glass pill with the label.
 *  view → glass button card (thumbnail of the target scene + label + arrow),
 *         e.g. "View from bed"; tapping it moves to that scene.
 *  nav  → frosted ellipse "on the floor" with a white chevron, label below.
 *
 * Everything is positioned from image % → screen px on every pan/zoom, and a
 * small layout pass keeps cards inside the frame and clear of the UI panels
 * (flipping side / direction when needed). On phones at most 2 cards show,
 * view cards first.
 */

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

/**
 * Chevron pointing in a floor direction (0 = ahead, 90 = right, 180 = back).
 * The viewBox has the ellipse's proportions, so one unit is the same length
 * across and down. A symmetric chevron is flattened along its own axis (for
 * perspective) and then rotated, so it never skews into odd shapes.
 */
function chevron(rotate = 0) {
  const s = svg('svg', { class: 'nav__chev', viewBox: '-3.9 -1 7.8 2', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const r = ((((rotate + 180) % 360) + 360) % 360) - 180; // -180..180
  const t = (r * Math.PI) / 180;
  // near-forward arrows follow the floor; sideways ones become a plain "<" / ">",
  // near-backward ones a plain "v", so none of them turn into odd diagonal shapes
  const screen = Math.abs(r) <= 30 ? Math.atan2(Math.sin(t), Math.cos(t) * 0.45)
    : Math.abs(r) < 150 ? Math.sign(r) * (Math.PI / 2)
    : Math.PI;
  const side = Math.abs(Math.sin(screen));
  const k = 1 - 0.45 * side; // sideways arrows must fit the ellipse's height
  const squash = 0.45 + 0.55 * side; // only arrows pointing into the picture are flattened
  const deg = ((screen * 180) / Math.PI).toFixed(1);
  const g = svg('g', { transform: `rotate(${deg}) scale(${k.toFixed(3)} ${(k * squash).toFixed(3)})` });
  g.append(svg('path', { d: 'M-1.5 0.25 L0 -0.8 L1.5 0.25 L1.5 0.8 L0 -0.25 L-1.5 0.8 Z' }));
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
    this.items = scene.hotspots.map((h) =>
      h.type === 'nav' ? this.buildNav(h) : h.type === 'view' ? this.buildView(h) : this.buildInfo(h));
    for (const it of this.items) this.root.append(it.el);
    this.sizesDirty = true;
    this.layout();
  }

  buildInfo(h) {
    const root = el('div', 'hs hs--info is-entering');
    const line = svg('svg', { class: 'hs__line', 'aria-hidden': 'true' });
    const path = svg('path');
    line.append(path);

    const name = h.title || h.label;
    const card = el('button', 'hs__card glass');
    card.type = 'button';
    card.setAttribute('aria-label', `${name}: open close-up`);
    card.append(el('span', 'hs__label', h.label));

    const dot = el('button', 'hs__dot');
    dot.type = 'button';
    dot.setAttribute('aria-label', `${name}: open close-up`);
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

    return { kind: 'info', h, el: root, card, dot, path, line, size: null };
  }

  /** "View from bed"-style button: a photo of where it leads, so it reads as a way to move. */
  buildView(h) {
    const target = this.tour.byId.get(h.target);
    const label = h.label || target?.title || h.target;
    const root = el('div', 'hs hs--view is-entering');
    const btn = el('button', 'view glass');
    btn.type = 'button';
    btn.setAttribute('aria-label', `${label}: go to ${target?.title || label}`);
    const thumb = el('span', 'view__thumb');
    if (target) {
      // blurred placeholder at once, then the target photo itself (it is preloaded as a neighbour)
      thumb.style.backgroundImage = `url("${target.photo.lqip}")`;
      const img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.style.objectPosition = `${target.focus.x}% ${target.focus.y}%`;
      img.src = target.photo.url;
      thumb.append(img);
    }
    const go = svg('svg', { class: 'view__go', viewBox: '0 0 16 16', 'aria-hidden': 'true' });
    go.append(svg('path', { d: 'M3 8h9M8.5 4l4 4-4 4' }));
    btn.append(thumb, el('span', 'view__label', label), go);
    root.append(btn);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (root.dataset.dragged) return;
      this.onNav(h, this.posOf(h));
    });
    return { kind: 'view', h, el: root, btn, size: null };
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
    const item = { kind: 'nav', h, el: root, btn };
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (root.dataset.dragged) return;
      // where the marker is drawn (it may have slid in from its spot)
      this.onNav(h, { x: item.x ?? this.posOf(h).x, y: item.y ?? this.posOf(h).y });
    });
    return item;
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
      const box = it.kind === 'view' ? it.btn : it.card;
      it.size = { w: box.offsetWidth, h: box.offsetHeight };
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
      // the label under the marker is always visible, so it counts as part of the marker
      const lw = Math.max(nw, it.size.lw);
      const extra = it.size.lh + (compact ? 6 : 8 * u);
      let y = p.y;
      let x = p.x;
      const reach = Math.max(H * 0.22, 120); // how far a marker may move from its spot
      let clashOut = false;
      if (!this.editing) {
        // slide a marker whose spot is on screen fully into view; a side arrow ("<" or ">")
        // whose spot is off screen in the direction it points sticks to that edge instead,
        // so narrow phones still show "this way"
        const r = ((((it.h.rotate ?? 0) % 360) + 540) % 360) - 180;
        const side = Math.abs(r) > 30 && Math.abs(r) < 150 ? Math.sign(r) : 0;
        if ((p.x >= 0 && p.x <= W) || (side > 0 && p.x > W) || (side < 0 && p.x < 0)) {
          x = Math.min(Math.max(p.x, bounds.l + lw / 2), bounds.r - lw / 2);
        }
      }
      const rectAt = (yy, xx = x) => ({ l: xx - lw / 2, r: xx + lw / 2, t: yy - nh / 2, b: yy + nh / 2 + extra });
      if (!this.editing) {
        // keep floor arrows inside the frame, then above the bottom panels (in that order,
        // so pulling an arrow up from below the frame can't park it behind the Book bar)
        if (y + nh / 2 + extra > H - 6) y = H - 6 - nh / 2 - extra;
        for (let i = 0; i < 3; i++) {
          const hit = obstacles.find((o) => o.bottom && overlap(rectAt(y), o) > 0);
          if (!hit) break;
          y = hit.t - nh / 2 - extra - 6;
        }
        // don't cover an arrow placed earlier (e.g. a side arrow pinned to the edge):
        // step a little sideways, or below or above it; with no room, hide it instead
        const clash = navRects.find((n) => overlap(rectAt(y), n) > nw * nh * 0.1);
        if (clash) {
          const free = ([xx, yy]) => yy - nh / 2 >= 6 && yy + nh / 2 + extra <= H - 6 && Math.abs(yy - p.y) <= reach &&
            xx - lw / 2 >= bounds.l && xx + lw / 2 <= bounds.r && Math.abs(xx - x) <= lw * 0.6 &&
            !navRects.some((n) => overlap(rectAt(yy, xx), n) > 0) &&
            !obstacles.some((o) => overlap(rectAt(yy, xx), o) > 0);
          const alt = [[clash.l - lw / 2 - 4, y], [clash.r + lw / 2 + 4, y],
            [x, clash.b + nh / 2 + 4], [x, clash.t - nh / 2 - extra - 4]].find(free);
          if (alt) [x, y] = alt;
          else clashOut = true;
        }
      }
      const out = clashOut || x < -nw / 4 || x > W + nw / 4 || y < nh / 2 || Math.abs(y - p.y) > reach ||
        (!this.editing && obstacles.some((o) => !o.bottom && overlap(rectAt(y), o) > nw * nh * 0.25));
      it.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      it.el.style.setProperty('--k', k);
      it.el.classList.toggle('is-out', out);
      it.x = x;
      it.y = y;
      if (!out) navRects.push(rectAt(y));
    }

    // ---- info dots (none may sit under a UI panel, e.g. the room card) ----
    const infos = this.items.filter((it) => it.kind === 'info');
    const dotPad = compact ? 8 : 14 * u;
    for (const it of infos) {
      it.p = this.posOf(it.h);
      it.visible = it.p.x >= 4 && it.p.x <= W - 4 && it.p.y >= 4 && it.p.y <= H - 4 &&
        !obstacles.some((o) => inside(it.p, o, dotPad));
    }
    const dots = infos.filter((it) => it.visible).map((it) => ({ l: it.p.x - 8, r: it.p.x + 8, t: it.p.y - 8, b: it.p.y + 8, it }));
    const maxCards = compact ? 2 : Infinity;
    const placed = [];
    let shown = 0;

    // ---- view cards (placed before info pills, so they win on phones) ----
    for (const it of this.items) {
      if (it.kind !== 'view') continue;
      const p = this.posOf(it.h);
      // "dock": "right" pins a card to the right edge of the screen (only its height follows the photo)
      const dock = it.h.dock === 'right' && !this.editing;
      if (dock) p.x = W;
      const { w, h } = it.size;
      const step = (compact ? 36 : 44 * u);
      // slide sideways to stay on screen while its anchor point is in view
      const onScreen = p.x >= 0 && p.x <= W;
      const shift = onScreen && !this.editing ? Math.min(Math.max(p.x - w / 2, bounds.l), bounds.r - w) - (p.x - w / 2) : 0;
      let best = null;
      for (const dy of [0, -step, step, -2 * step, 2 * step]) {
        const l = p.x - w / 2 + shift;
        const r = { l, r: l + w, t: p.y + dy - h / 2, b: p.y + dy + h / 2 };
        if (!this.editing && (r.l < bounds.l || r.r > bounds.r || r.t < bounds.t || r.b > bounds.b)) continue;
        let cost = 0;
        for (const o of obstacles) cost += overlap(r, o) * 4;
        for (const q of placed) cost += overlap(r, q) * 4;
        for (const n of navRects) cost += overlap(r, n) * 2;
        for (const d of dots) cost += overlap(r, d);
        if (!best || cost < best.cost) best = { r, dy, cost };
        if (cost === 0 || this.editing) break;
      }
      // docked cards are shortcuts, not object labels: they don't use up the phone card limit
      const ok = this.editing || (best && best.cost < w * h * 0.04 && (dock || shown < maxCards));
      it.el.classList.toggle('is-out', !ok);
      it.el.style.transform = `translate3d(${p.x + shift}px, ${p.y + (best?.dy || 0)}px, 0)`;
      if (!ok) continue;
      if (!dock) shown++;
      placed.push(best.r);
    }

    // ---- info pills ----
    const order = compact
      ? infos.filter((it) => it.visible).sort((a, b) => Math.hypot(a.p.x - W / 2, a.p.y - H * 0.45) - Math.hypot(b.p.x - W / 2, b.p.y - H * 0.45))
      : infos.filter((it) => it.visible);
    for (const it of infos) {
      it.el.classList.toggle('is-out', !it.visible);
      if (!it.visible) continue;
      it.el.style.transform = `translate3d(${it.p.x}px, ${it.p.y}px, 0)`;
    }

    for (const it of order) {
      const { w: cw, h: ch } = it.size;
      const h = it.h;
      const scaleK = compact ? 0.8 : u;
      const dx = Math.max(16, (h.cardDx ?? 28) * scaleK);
      const dy0 = (h.cardDy ?? -56) * scaleK;
      const side0 = h.cardSide === 'left' ? -1 : 1;
      const candidates = this.editing
        ? [[side0, dy0]]
        : (() => {
          const far = Math.sign(dy0 || -1) * Math.max(Math.abs(dy0) * 1.6, 90 * scaleK);
          // last resort (mostly phones, where a card cannot fit beside a central dot):
          // the card centred above or below its dot with a straight connector
          const gap = ch / 2 + 24 * scaleK;
          const up = dy0 <= 0 ? -1 : 1;
          return [
            [side0, dy0], [-side0, dy0], [side0, -dy0], [-side0, -dy0],
            [side0, dy0 * 0.5], [-side0, dy0 * 0.5], [side0, far], [-side0, far],
            [side0, -far], [-side0, -far], [side0, 0], [-side0, 0],
            [0, up * gap], [0, -up * gap], [0, up * (gap + 40 * scaleK)], [0, -up * (gap + 40 * scaleK)],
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
