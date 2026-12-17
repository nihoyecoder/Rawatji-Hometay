/**
 * Photo viewer: cover-fits a photo inside the frame, keeps a per-scene focus
 * point in view, and handles pan (drag), zoom (wheel, pinch, double-click,
 * slider) and the cross-fade + zoom-in transition between scenes.
 *
 * Coordinates: image points are in % of the photo (what scenes.json uses);
 * screen points are CSS px relative to the frame.
 */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export class Viewer {
  constructor(stage, opts = {}) {
    this.stage = stage;
    this.minZoom = opts.minZoom ?? 1;
    this.maxZoom = opts.maxZoom ?? 2.5;
    this.onChange = opts.onChange || (() => {});
    this.onTap = opts.onTap || (() => {});
    this.onInteract = opts.onInteract || (() => {});
    // true while the guest drags, pinches, wheel-zooms or flings the photo; false a moment after
    this.onLook = opts.onLook || (() => {});
    this.lookT = 0;
    this.interceptor = null; // edit mode can claim pointer gestures
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.W = 0; this.H = 0;
    this.iw = 1; this.ih = 1;
    this.z = 1; this.tx = 0; this.ty = 0;
    this.current = null;
    this.pointers = new Map();
    this.gesture = null;
    this.token = 0;
    this.inertiaRaf = 0;
    this.zoomRaf = 0;

    this.measure();
    this.bind();
  }

  /* ---------- geometry ---------- */
  get baseScale() { return Math.max(this.W / this.iw, this.H / this.ih); }
  get scale() { return this.baseScale * this.z; }

  measure() {
    const r = this.stage.getBoundingClientRect();
    this.rect = r;
    this.W = r.width;
    this.H = r.height;
  }

  toScreen(xp, yp) {
    const s = this.scale;
    return { x: this.tx + (xp / 100) * this.iw * s, y: this.ty + (yp / 100) * this.ih * s };
  }

  toImage(x, y) {
    const s = this.scale;
    return { x: ((x - this.tx) / (this.iw * s)) * 100, y: ((y - this.ty) / (this.ih * s)) * 100 };
  }

  /** How far the photo can still be dragged, in px (0 = it fits). */
  overflow() {
    const s = this.scale;
    return { x: Math.max(0, this.iw * s - this.W), y: Math.max(0, this.ih * s - this.H) };
  }

  clampPan() {
    const s = this.scale, dw = this.iw * s, dh = this.ih * s;
    this.tx = dw <= this.W ? (this.W - dw) / 2 : clamp(this.tx, this.W - dw, 0);
    this.ty = dh <= this.H ? (this.H - dh) / 2 : clamp(this.ty, this.H - dh, 0);
  }

  centerOn(xp, yp) {
    const s = this.scale;
    this.tx = this.W / 2 - (xp / 100) * this.iw * s;
    this.ty = this.H / 2 - (yp / 100) * this.ih * s;
    this.clampPan();
  }

  apply() {
    if (!this.current) return;
    this.current.inner.style.transform = `translate3d(${this.tx}px, ${this.ty}px, 0) scale(${this.scale})`;
    this.onChange();
  }

  resize() {
    const keep = this.current && this.W ? this.toImage(this.W / 2, this.H / 2) : null;
    this.measure();
    if (!this.current) return;
    if (keep) this.centerOn(keep.x, keep.y);
    else this.clampPan();
    this.apply();
  }

  /* ---------- zoom & pan ---------- */
  setZoom(z, ax = this.W / 2, ay = this.H / 2) {
    if (!this.current) return;
    const p = this.toImage(ax, ay);
    this.z = clamp(z, this.minZoom, this.maxZoom);
    const s = this.scale;
    this.tx = ax - (p.x / 100) * this.iw * s;
    this.ty = ay - (p.y / 100) * this.ih * s;
    this.clampPan();
    this.apply();
  }

  zoomTo(z, ax = this.W / 2, ay = this.H / 2, duration = 260) {
    this.stopMotion();
    z = clamp(z, this.minZoom, this.maxZoom);
    if (this.reducedMotion || duration <= 0) return this.setZoom(z, ax, ay);
    const from = this.z, t0 = performance.now();
    this.zoomTarget = z;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - t, 3);
      this.setZoom(from + (z - from) * e, ax, ay);
      if (t < 1) this.zoomRaf = requestAnimationFrame(step);
      else this.zoomRaf = 0;
    };
    this.zoomRaf = requestAnimationFrame(step);
  }

  /** Step the zoom; repeated presses add up even while a zoom is animating. */
  zoomBy(dz, duration) {
    const base = this.zoomRaf ? this.zoomTarget : this.z;
    this.zoomTo(base + dz, undefined, undefined, duration);
  }

  panBy(dx, dy) {
    this.tx += dx;
    this.ty += dy;
    this.clampPan();
    this.apply();
  }

  stopMotion() {
    cancelAnimationFrame(this.inertiaRaf);
    cancelAnimationFrame(this.zoomRaf);
    cancelAnimationFrame(this.glideRaf);
    this.inertiaRaf = this.zoomRaf = this.glideRaf = 0;
  }

  /**
   * Intro glide: slowly scroll the photo from its top edge down to its bottom
   * edge at an even, medium pace. Any touch, drag or zoom stops it.
   */
  glideDown(speed = 55) {
    cancelAnimationFrame(this.glideRaf);
    const dh = this.ih * this.scale;
    const from = this.ty, to = this.H - dh;
    const dist = from - to;
    if (dist < 4 || this.reducedMotion) return;
    const duration = Math.min(9000, Math.max(3500, (dist / speed) * 1000));
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / duration);
      this.ty = from - dist * ease(t);
      this.apply();
      this.glideRaf = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.glideRaf = requestAnimationFrame(step);
  }

  /* ---------- scenes ---------- */
  /**
   * Show a scene. direction: 'forward' zooms into the old photo towards
   * `origin` while cross-fading, 'back' zooms out, 'none' just fades.
   * Resolves true once the new photo is fully visible.
   */
  async show(scene, { direction = 'forward', origin = null, instant = false, fromTop = false } = {}) {
    const token = ++this.token;
    this.stopMotion();

    const el = document.createElement('div');
    el.className = 'layer';
    const inner = document.createElement('div');
    inner.className = 'layer__img';
    inner.style.width = `${scene.photo.w}px`;
    inner.style.height = `${scene.photo.h}px`;
    const lq = document.createElement('div');
    lq.className = 'layer__lqip';
    if (scene.photo.lqip) lq.style.backgroundImage = `url("${scene.photo.lqip}")`;
    const img = new Image();
    img.className = 'layer__photo';
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.fetchPriority = 'high';
    inner.append(lq, img);
    el.append(inner);

    this.iw = scene.photo.w;
    this.ih = scene.photo.h;
    this.z = 1;
    this.current = { el, inner, img, scene };
    this.centerOn(scene.focus.x, scene.focus.y);
    if (fromTop && !this.reducedMotion) { this.ty = 0; this.clampPan(); }
    inner.style.transform = `translate3d(${this.tx}px, ${this.ty}px, 0) scale(${this.scale})`;
    el.style.opacity = '0';
    this.stage.append(el);

    const loaded = new Promise((res) => {
      img.onload = () => res(true);
      img.onerror = () => res(false);
    });
    img.src = scene.photo.url;
    const ready = loaded
      .then((ok) => (ok && img.decode ? img.decode().catch(() => {}) : null))
      .then(() => {
        img.classList.add('is-loaded');
        lq.style.visibility = 'hidden';
      });
    // Wait for the sharp photo, but not forever: the blurred preview covers slow networks.
    await Promise.race([ready, wait(instant ? 0 : 900)]);
    if (token !== this.token) return false;

    this.onChange();
    const dur = instant ? 0 : this.reducedMotion ? 180 : 560;
    const ox = origin?.x ?? this.W / 2;
    const oy = origin?.y ?? this.H / 2;
    const zoomed = direction !== 'none' && !this.reducedMotion;
    const back = direction === 'back';

    for (const old of [...this.stage.querySelectorAll('.layer')]) {
      if (old === el) continue;
      old.style.transformOrigin = `${ox}px ${oy}px`;
      const outFrames = zoomed
        ? [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: back ? 'scale(0.94)' : 'scale(1.12)' }]
        : [{ opacity: 1 }, { opacity: 0 }];
      const a = old.animate(outFrames, { duration: dur, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      a.finished.then(() => old.remove(), () => old.remove());
    }

    el.style.transformOrigin = `${ox}px ${oy}px`;
    const inFrames = zoomed
      ? [{ opacity: 0, transform: back ? 'scale(1.05)' : 'scale(0.96)' }, { opacity: 1, transform: 'scale(1)' }]
      : [{ opacity: 0 }, { opacity: 1 }];
    const b = el.animate(inFrames, { duration: dur, easing: 'cubic-bezier(.22,.8,.24,1)', fill: 'forwards' });
    try { await b.finished; } catch { /* interrupted by a newer scene */ }
    if (token !== this.token) return false;
    el.style.opacity = '1';
    b.cancel();
    return true;
  }

  /* ---------- input ---------- */
  bind() {
    const st = this.stage;
    st.addEventListener('pointerdown', (e) => this.down(e));
    st.addEventListener('pointermove', (e) => this.move(e));
    st.addEventListener('pointerup', (e) => this.up(e));
    st.addEventListener('pointercancel', (e) => this.up(e, true));
    st.addEventListener('lostpointercapture', (e) => this.up(e, true));
    st.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    st.addEventListener('dblclick', (e) => {
      if (this.interceptor?.('dblclick', e)) return;
      if (e.timeStamp - (this.touchZoomAt || -1e9) < 600) return; // a touch double-tap already zoomed
      const p = this.local(e);
      this.zoomTo(this.z > 1.3 ? 1 : 2, p.x, p.y);
    });
  }

  /** Touch double-tap toggles zoom (phones have no zoom slider). */
  doubleTap(p, e) {
    if (e.pointerType === 'mouse') return;
    const last = this.lastTap;
    if (last && e.timeStamp - last.t < 320 && dist(p, last) < 30) {
      this.lastTap = null;
      this.touchZoomAt = e.timeStamp;
      this.zoomTo(this.z > 1.3 ? 1 : 2, p.x, p.y);
    } else {
      this.lastTap = { ...p, t: e.timeStamp };
    }
  }

  local(e) {
    return { x: e.clientX - this.rect.left, y: e.clientY - this.rect.top };
  }

  down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.interceptor?.('down', e)) return;
    try { this.stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    this.stopMotion();
    this.onInteract();
    if (this.pointers.size === 1) {
      this.gesture = { type: 'pan', start: p, last: p, moved: false, samples: [{ ...p, t: e.timeStamp }] };
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const m = mid(a, b);
      this.gesture = { type: 'pinch', d0: Math.max(1, dist(a, b)), z0: this.z, img: this.toImage(m.x, m.y), moved: true };
    }
    this.stage.classList.add('is-moving');
  }

  move(e) {
    if (!this.pointers.has(e.pointerId)) return;
    const p = this.local(e);
    this.pointers.set(e.pointerId, p);
    const g = this.gesture;
    if (!g) return;
    if (g.type === 'pan') {
      if (!g.moved && dist(p, g.start) > 5) {
        g.moved = true;
        this.stage.classList.add('is-dragging');
      }
      if (g.moved) { this.panBy(p.x - g.last.x, p.y - g.last.y); this.looking(); }
      g.last = p;
      g.samples.push({ ...p, t: e.timeStamp });
      if (g.samples.length > 6) g.samples.shift();
    } else if (g.type === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const m = mid(a, b);
      this.z = clamp((g.z0 * dist(a, b)) / g.d0, this.minZoom, this.maxZoom);
      const s = this.scale;
      this.tx = m.x - (g.img.x / 100) * this.iw * s;
      this.ty = m.y - (g.img.y / 100) * this.ih * s;
      this.clampPan();
      this.apply();
      this.looking();
    }
  }

  up(e, cancelled = false) {
    if (!this.pointers.has(e.pointerId)) return;
    const p = this.local(e);
    this.pointers.delete(e.pointerId);
    const g = this.gesture;
    if (g?.type === 'pan' && this.pointers.size === 0) {
      if (!g.moved && !cancelled) {
        this.doubleTap(p, e);
        this.onTap(p, e);
      }
      else if (g.moved && !this.reducedMotion) this.fling(g.samples);
      this.gesture = null;
    } else if (g?.type === 'pinch') {
      if (this.pointers.size === 1) {
        const q = [...this.pointers.values()][0];
        this.gesture = { type: 'pan', start: q, last: q, moved: true, samples: [] };
      } else if (this.pointers.size === 0) this.gesture = null;
    }
    if (this.pointers.size === 0) this.stage.classList.remove('is-dragging', 'is-moving');
  }

  fling(samples) {
    if (samples.length < 2) return;
    const a = samples[0], b = samples[samples.length - 1];
    const dt = b.t - a.t;
    if (dt <= 0 || dt > 160) return;
    let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
    if (Math.hypot(vx, vy) < 0.15) return;
    let last = performance.now();
    const step = (now) => {
      const d = Math.min(32, now - last);
      last = now;
      this.panBy(vx * d, vy * d);
      this.looking();
      const k = Math.pow(0.93, d / 16);
      vx *= k; vy *= k;
      this.inertiaRaf = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    this.inertiaRaf = requestAnimationFrame(step);
  }

  /** The guest is looking around: report it now, and report the end 0.6 s after the last move. */
  looking() {
    if (!this.lookT) this.onLook(true);
    clearTimeout(this.lookT);
    this.lookT = setTimeout(() => { this.lookT = 0; this.onLook(false); }, 600);
  }

  wheel(e) {
    e.preventDefault();
    if (!this.current) return;
    this.onInteract();
    this.looking();
    const p = this.local(e);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.H : 1;
    const dy = e.deltaY * unit;
    const k = e.ctrlKey ? 0.01 : 0.0022; // ctrl+wheel = trackpad pinch
    this.stopMotion();
    this.setZoom(this.z * Math.exp(-dy * k), p.x, p.y);
  }
}
