/**
 * Hotspots layer.
 *
 *  info → white dot + elbow connector + compact glass pill with the label
 *         (plain text, or a button to a close-up when "closeups" is on).
 *  view → glass button card (thumbnail of the target scene + label + arrow),
 *         e.g. "View from bed"; tapping it moves to that scene.
 *  nav  → frosted ellipse "on the floor" with a white chevron, label below.
 *
 * Everything is positioned from image % → screen px on every pan/zoom, and a
 * small layout pass keeps cards inside the frame and clear of the UI panels
 * (flipping side / direction when needed). On phones at most 2 cards show,
 * view cards first (a room's view cards may use up to 3).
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
 * Floor direction of an arrow, snapped to the four clean ones:
 * 0 = ahead (^), 90 = right (>), -90 = left (<), 180 = back (v).
 */
export function arrowDir(rotate = 0) {
  const r = ((((rotate % 360) + 540) % 360) - 180); // -180..180
  if (Math.abs(r) <= 45) return 0;
  if (Math.abs(r) >= 135) return 180;
  return Math.sign(r) * 90;
}

/**
 * The white chevron, painted flat on the floor like the reference arrows: drawn in
 * floor units (the disc is a circle of radius 1), turned to its direction, then seen
 * at the disc's angle (across × 3.9, down × 1, the ellipse's proportions).
 */
const CHEV = (() => {
  const th = (33 * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
  const half = 0.41, t = 0.23; // half-width and band thickness, as measured on the reference
  const L = (half - (t / 2) * s) / c;
  return [
    [-(L * c + (t / 2) * s), L * s - (t / 2) * c], [0, -t / (2 * c)], [L * c + (t / 2) * s, L * s - (t / 2) * c],
    [L * c - (t / 2) * s, L * s + (t / 2) * c], [0, t / (2 * c)], [-(L * c - (t / 2) * s), L * s + (t / 2) * c],
  ];
})();
function chevron(rotate = 0) {
  const s = svg('svg', { class: 'nav__chev', viewBox: '-3.9 -1 7.8 2', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const yaw = arrowDir(rotate);
  const a = (yaw * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const k = yaw % 180 ? 1.2 : 1; // sideways arrows are foreshortened the most, so draw them a bit larger
  let pts = CHEV.map(([x, y]) => [(x * ca - y * sa) * k, (x * sa + y * ca) * k]);
  // centre the shape on the disc
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  pts = pts.map(([x, y]) => [(x - mx) * 3.9, y - my]);
  s.append(svg('path', { d: `M${pts.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(' L')} Z` }));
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
    // "features": { "closeups": false } makes labels plain text naming the object: not
    // buttons, so taps and drags on them go to the photo
    const plain = !this.tour.features.closeups;
    const root = el('div', `hs hs--info${plain ? ' hs--plain' : ''} is-entering`);
    const line = svg('svg', { class: 'hs__line', 'aria-hidden': 'true' });
    const path = svg('path');
    line.append(path);

    if (plain) {
      const card = el('span', 'hs__card glass');
      card.append(el('span', 'hs__label', h.label));
      const dot = el('span', 'hs__dot');
      dot.setAttribute('aria-hidden', 'true');
      root.append(line, card, dot);
      return { kind: 'info', h, el: root, card, dot, path, line, size: null };
    }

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
    // docked cards are room shortcuts, drawn as item cards: picture on top, name (and a detail) below
    const item = h.dock === 'right';
    const root = el('div', `hs hs--view${item ? ' hs--item' : ''} is-entering`);
    const btn = el('button', `view${item ? ' view--item' : ''} glass`);
    btn.type = 'button';
    btn.setAttribute('aria-label', `${label}${h.text ? ` (${h.text})` : ''}: go to ${target?.title || label}`);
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
    if (item) {
      const body = el('span', 'view__body');
      const name = el('span', 'view__label', label);
      name.append(go);
      body.append(name);
      if (h.text) body.append(el('span', 'view__sub', h.text));
      btn.append(thumb, body);
    } else {
      btn.append(thumb, el('span', 'view__label', label), go);
    }
    root.append(btn);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (root.dataset.dragged) return;
      this.onNav(h, this.posOf(h));
    });
    return { kind: 'view', h, el: root, btn, thumb, squeeze: 1, size: null };
  }

  /** A docked card's picture at `sq` × its full height (1 = full), so a column fits a short window. */
  squeezeThumb(it, sq) {
    if (it.squeeze === sq) return;
    it.squeeze = sq;
    it.thumb.style.height = sq < 1 ? `${(it.size.th * sq).toFixed(1)}px` : '';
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
      // a docked card is measured with its picture at full height ("th"), however the layout squeezed it
      if (it.kind === 'view' && it.squeeze !== 1) { it.squeeze = 1; it.thumb.style.height = ''; }
      it.size = { w: box.offsetWidth, h: box.offsetHeight, th: it.kind === 'view' ? it.thumb.offsetHeight : 0 };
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
    const navs = this.items.filter((it) => it.kind === 'nav');
    // how far a marker may move from its spot. A spot below the frame counts from the frame's
    // bottom edge: wide frames crop the floor, and those arrows then sit along the bottom
    // (and a spot behind a bottom panel, such as the Book bar, from the top of that panel)
    const reach = Math.max(H * 0.25, 140);
    // place the arrows in the given order; later ones make room for earlier ones
    const placeNavs = (order) => {
      const rects = [], res = new Map();
      let hidden = 0;
      for (const it of order) {
        const p = this.posOf(it.h);
        const k = it.h.scale ?? 1;
        const nw = it.size.w * k, nh = it.size.h * k;
        // the label under the marker is always visible, so it counts as part of the marker
        const lw = Math.max(nw, it.size.lw);
        const extra = it.size.lh + (compact ? 6 : 8 * u);
        let y = p.y;
        let x = p.x;
        let clashOut = false;
        let edge = Math.min(p.y, H); // where the arrow's reach is counted from
        if (!this.editing) {
          // slide a marker whose spot is on screen fully into view; a side arrow ("<" or ">")
          // whose spot is off screen in the direction it points sticks to that edge instead,
          // so narrow phones still show "this way". On phones every arrow sticks to the edge
          // its spot is beyond, so each way out of the room stays one tap away.
          const dir = arrowDir(it.h.rotate);
          const side = dir === 90 ? 1 : dir === -90 ? -1 : 0;
          if ((p.x >= 0 && p.x <= W) || compact || (side > 0 && p.x > W) || (side < 0 && p.x < 0)) {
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
            // a short step sideways keeps the arrow on its floor spot; otherwise lift it above the panel.
            // Every bottom panel's edges count: on phones "Book" and "Call" are separate buttons.
            const aside = obstacles.filter((o) => o.bottom).flatMap((o) => [o.l - lw / 2 - 6, o.r + lw / 2 + 6])
              .filter((xx) => Math.abs(xx - x) <= lw * 0.6 && xx - lw / 2 >= bounds.l && xx + lw / 2 <= bounds.r &&
                !obstacles.some((o) => overlap(rectAt(y, xx), o) > 0))
              .sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0];
            if (aside !== undefined) x = aside;
            else { y = hit.t - nh / 2 - extra - 6; edge = Math.min(edge, hit.t); }
          }
          // don't cover an arrow placed before: step a little sideways, or below or above it;
          // with no room, hide it instead
          const clash = rects.find((n) => overlap(rectAt(y), n) > nw * nh * 0.1);
          if (clash) {
            const free = ([xx, yy]) => yy - nh / 2 >= 6 && yy + nh / 2 + extra <= H - 6 && Math.abs(yy - edge) <= reach &&
              xx - lw / 2 >= bounds.l && xx + lw / 2 <= bounds.r && Math.abs(xx - x) <= lw * 0.6 &&
              !rects.some((n) => overlap(rectAt(yy, xx), n) > 0) &&
              !obstacles.some((o) => overlap(rectAt(yy, xx), o) > 0);
            const alt = [[clash.l - lw / 2 - 4, y], [clash.r + lw / 2 + 4, y],
              [x, clash.b + nh / 2 + 4], [x, clash.t - nh / 2 - extra - 4]].find(free);
            if (alt) [x, y] = alt;
            else clashOut = true;
          }
        }
        const out = clashOut || x < -nw / 4 || x > W + nw / 4 || y < nh / 2 || Math.abs(y - edge) > reach ||
          (!this.editing && obstacles.some((o) => !o.bottom && overlap(rectAt(y), o) > nw * nh * 0.25));
        res.set(it, { x, y, k, out });
        if (out) hidden++;
        else rects.push(rectAt(y));
      }
      return { rects, res, hidden };
    };
    let pass = placeNavs(navs);
    if (pass.hidden && navs.length > 1 && !this.editing) {
      // crowded (small frames): the other order may fit every arrow
      const other = placeNavs([...navs].reverse());
      if (other.hidden < pass.hidden) pass = other;
    }
    const navRects = pass.rects;
    for (const it of navs) {
      const { x, y, k, out } = pass.res.get(it);
      it.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      it.el.style.setProperty('--k', k);
      it.el.classList.toggle('is-out', out);
      it.x = x;
      it.y = y;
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
    // phones: at most 2 cards in all, except that a room's view cards ("View from bed",
    // "Window view", …) may use up to 3, so every view of the room stays one tap away
    const maxCards = compact ? 2 : Infinity;
    const maxViews = compact ? 3 : Infinity;
    const placed = [];
    let shown = 0, views = 0;

    // ---- docked room cards ("dock": "right"): a column at the right edge of the screen,
    // with shorter pictures on short windows, or a row when even that doesn't fit
    // (landscape phones). They are shortcuts, not object labels, so they don't use up
    // the phone card limit. In edit mode they sit on their own spots like other cards.
    const dockable = this.items.filter((it) => it.kind === 'view' && it.h.dock === 'right');
    const docked = this.editing ? [] : dockable;
    if (this.editing) for (const it of dockable) this.squeezeThumb(it, 1);
    if (docked.length) {
      const gap = compact ? 10 : 14 * u;
      // free height at the right edge for the horizontal span l..r: below the top panels, above the bottom ones
      const band = (l, r) => {
        let t = bounds.t, b = bounds.b;
        for (const o of obstacles) {
          if (o.r <= l || o.l >= r) continue;
          if (!o.bottom && (o.t + o.b) / 2 < H / 2) t = Math.max(t, o.b + gap);
          else b = Math.min(b, o.t - gap);
        }
        return { t, b };
      };
      const anchor = docked.reduce((sum, it) => sum + this.posOf(it.h).y, 0) / docked.length;
      const sizes = docked.map((it) => it.size);
      const colW = Math.max(...sizes.map((z) => z.w));
      const colH = sizes.reduce((a, z) => a + z.h, 0) + gap * (docked.length - 1);
      const rowW = sizes.reduce((a, z) => a + z.w, 0) + gap * (docked.length - 1);
      const rowH = Math.max(...sizes.map((z) => z.h));
      // a column a little too tall for the window keeps its place at the edge with
      // shorter pictures (down to 60% of their height) before it turns into a row
      const thumbs = sizes.reduce((a, z) => a + z.th, 0);
      const colBand = band(bounds.r - colW, bounds.r);
      const squeeze = thumbs ? Math.min(1, Math.max(0.6, 1 - (colH - (colBand.b - colBand.t)) / thumbs)) : 1;
      const layouts = [
        { l: bounds.r - colW, w: colW, h: colH, col: true, sq: 1 },
        { l: bounds.r - colW, w: colW, h: colH - thumbs * (1 - squeeze), col: true, sq: squeeze },
        { l: bounds.r - rowW, w: rowW, h: rowH, col: false, sq: 1 },
      ];
      let done = null;
      for (const lay of layouts) {
        if (lay.l < bounds.l) continue;
        const { t, b } = band(lay.l, bounds.r);
        if (b - t < lay.h) continue;
        // as near the photo spot as the free band allows, nudged off any arrow or dot:
        // the nearest clear spot wins, however far up or down the band it is
        const step = compact ? 24 : 32 * u;
        const offs = [0];
        for (let k = 1; k * step < b - t; k++) offs.push(-k * step, k * step);
        let best = null;
        for (const off of offs) {
          const top = Math.min(Math.max(anchor - lay.h / 2 + off, t), b - lay.h);
          const r = { l: lay.l, r: bounds.r, t: top, b: top + lay.h };
          let cost = 0;
          for (const n of navRects) cost += overlap(r, n) * 2;
          for (const d of dots) cost += overlap(r, d);
          if (!best || cost < best.cost) best = { top, cost };
          if (!cost) break;
        }
        done = { ...lay, top: best.top };
        break;
      }
      let cx = done ? bounds.r : 0, cy = done ? done.top : 0;
      // a row fills from the right edge, so walk it backwards to keep the first card on the left
      for (const it of done && !done.col ? [...docked].reverse() : docked) {
        it.el.classList.toggle('is-out', !done);
        if (!done) continue;
        this.squeezeThumb(it, done.sq);
        const w = it.size.w, h = it.size.h - it.size.th * (1 - done.sq);
        const r = done.col
          ? { l: bounds.r - w, r: bounds.r, t: cy, b: cy + h }
          : { l: cx - w, r: cx, t: done.top + (done.h - h) / 2, b: done.top + (done.h + h) / 2 };
        if (done.col) cy += h + gap; else cx -= w + gap;
        it.el.style.transform = `translate3d(${(r.l + r.r) / 2}px, ${(r.t + r.b) / 2}px, 0)`;
        placed.push(r);
      }
    }

    // ---- other view cards (placed before info pills, so they win on phones) ----
    for (const it of this.items) {
      if (it.kind !== 'view' || docked.includes(it)) continue;
      const p = this.posOf(it.h);
      const { w, h } = it.size;
      const step = (compact ? 36 : 44 * u);
      // slide sideways to stay on screen while its anchor point is in view
      const onScreen = p.x >= 0 && p.x <= W;
      const shift = onScreen && !this.editing ? Math.min(Math.max(p.x - w / 2, bounds.l), bounds.r - w) - (p.x - w / 2) : 0;
      // nearest free spot: straight up or down first, then a little to either side
      const moves = [];
      for (const dx of [0, w * 0.6, -w * 0.6]) for (const dy of [0, -step, step, -2 * step, 2 * step]) moves.push([dx, dy]);
      moves.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
      let best = null;
      for (const [dx, dy] of moves) {
        const l = p.x - w / 2 + shift + dx;
        const r = { l, r: l + w, t: p.y + dy - h / 2, b: p.y + dy + h / 2 };
        if (!this.editing && (r.l < bounds.l || r.r > bounds.r || r.t < bounds.t || r.b > bounds.b)) continue;
        let cost = 0;
        for (const o of obstacles) cost += overlap(r, o) * 4;
        for (const q of placed) cost += overlap(r, q) * 4;
        for (const n of navRects) cost += overlap(r, n) * 2;
        for (const d of dots) cost += overlap(r, d);
        if (!best || cost < best.cost) best = { r, dx, dy, cost };
        if (cost === 0 || this.editing) break;
      }
      const ok = this.editing || (best && best.cost < w * h * 0.04 && views < maxViews);
      it.el.classList.toggle('is-out', !ok);
      it.el.style.transform = `translate3d(${p.x + shift + (best?.dx || 0)}px, ${p.y + (best?.dy || 0)}px, 0)`;
      if (!ok) continue;
      shown++;
      views++;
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
