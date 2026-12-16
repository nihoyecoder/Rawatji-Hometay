/**
 * Edit mode (?edit=1): position hotspots without touching code.
 *
 *  click            → coordinates of that point (+ ready-made JSON snippets)
 *  shift + drag     → a crop rectangle for a close-up
 *  alt/option+click → set this scene's focus point
 *  drag a dot/arrow → move the hotspot
 *  drag a card      → move the card (sets cardSide / cardDx / cardDy)
 *  "Download scenes.json" saves every change; replace src/data/scenes.json with it.
 */
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function startEditor({ tour, viewer, hotspots, frame, app, getScene, relayout }) {
  app.classList.add('is-editing');
  hotspots.editing = true;

  const bar = document.createElement('div');
  bar.className = 'editbar';
  bar.innerHTML = `
    <div><b>Edit mode</b> · <span id="edSceneId"></span> · <span class="editbar__coords" id="edMouse">move over the photo</span></div>
    <div style="opacity:.75;margin-top:4px">Click = point · Shift+drag = crop · Alt+click = focus · drag dots, arrows &amp; cards to move them</div>
    <pre id="edOut">Click on the photo…</pre>
    <div class="editbar__row">
      <button type="button" id="edCopy">Copy</button>
      <button type="button" id="edCopyScene">Copy scene JSON</button>
      <button type="button" id="edDownload">Download scenes.json</button>
      <button type="button" id="edToggle">Hide hotspots</button>
    </div>`;
  frame.append(bar);
  const $ = (sel) => bar.querySelector(sel);
  const out = $('#edOut');
  const mouse = $('#edMouse');
  const sceneLabel = $('#edSceneId');

  const cross = document.createElement('div');
  cross.className = 'edit-cross';
  cross.hidden = true;
  const rectEl = document.createElement('div');
  rectEl.className = 'edit-rect';
  rectEl.hidden = true;
  frame.append(cross, rectEl);
  let pin = null; // {x,y} in image %
  let crop = null; // {x,y,w,h} in image %

  const show = (obj) => {
    out.textContent = typeof obj === 'string' ? obj : JSON.stringify(obj, null, 0).replace(/,"/g, ', "').replace(/":/g, '": ');
  };
  const fr = () => frame.getBoundingClientRect();
  const local = (e) => ({ x: e.clientX - fr().left, y: e.clientY - fr().top });
  const toPct = (p) => {
    const q = viewer.toImage(p.x, p.y);
    return { x: r1(clamp(q.x, 0, 100)), y: r1(clamp(q.y, 0, 100)) };
  };

  function reproject() {
    sceneLabel.textContent = getScene()?.id || '';
    if (pin) {
      const p = viewer.toScreen(pin.x, pin.y);
      Object.assign(cross.style, { left: `${p.x}px`, top: `${p.y}px` });
    }
    if (crop) {
      const a = viewer.toScreen(crop.x, crop.y), b = viewer.toScreen(crop.x + crop.w, crop.y + crop.h);
      Object.assign(rectEl.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px` });
    }
  }
  const prevChange = viewer.onChange;
  viewer.onChange = () => {
    prevChange();
    reproject();
  };

  frame.addEventListener('pointermove', (e) => {
    if (!e.target.closest('.stage, .hotspots')) return;
    const p = toPct(local(e));
    mouse.textContent = `x ${p.x.toFixed(1)} · y ${p.y.toFixed(1)}`;
  });

  // click → point
  viewer.onTap = (p, e) => {
    const q = toPct(p);
    if (e.altKey) {
      const scene = getScene();
      scene.focus = scene.raw.focus = { x: q.x, y: q.y };
      show({ focus: scene.raw.focus });
      return;
    }
    pin = q;
    crop = null;
    rectEl.hidden = true;
    cross.hidden = false;
    reproject();
    show(
      `{ "type": "info", "x": ${q.x}, "y": ${q.y}, "label": "", "title": "", "text": "", "closeup": { "crop": { "x": 0, "y": 0, "w": 30, "h": 30 } }, "cardSide": "right" }\n` +
      `{ "type": "nav", "x": ${q.x}, "y": ${q.y}, "target": "", "label": "", "rotate": 0 }\n` +
      `{ "type": "view", "x": ${q.x}, "y": ${q.y}, "target": "", "label": "" }`,
    );
  };

  // shift+drag → crop rectangle
  viewer.interceptor = (type, e) => {
    if (type !== 'down' || !e.shiftKey) return false;
    const start = toPct(local(e));
    cross.hidden = true;
    rectEl.hidden = false;
    const moveFn = (ev) => {
      const q = toPct(local(ev));
      crop = {
        x: Math.min(start.x, q.x), y: Math.min(start.y, q.y),
        w: r1(Math.abs(q.x - start.x)), h: r1(Math.abs(q.y - start.y)),
      };
      reproject();
    };
    const upFn = () => {
      window.removeEventListener('pointermove', moveFn);
      window.removeEventListener('pointerup', upFn);
      if (crop && crop.w > 0.5 && crop.h > 0.5) show({ closeup: { crop } });
    };
    window.addEventListener('pointermove', moveFn);
    window.addEventListener('pointerup', upFn);
    e.preventDefault();
    return true;
  };

  // drag hotspots & cards
  const root = hotspots.root;
  root.addEventListener('pointerdown', (e) => {
    const item = hotspots.items.find((it) => it.el.contains(e.target));
    if (!item || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const onCard = !!e.target.closest('.hs__card');
    const h = item.h;
    const start = local(e);
    let moved = false;
    e.preventDefault();
    e.stopPropagation();
    const moveFn = (ev) => {
      const p = local(ev);
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 4) return;
      moved = true;
      item.el.dataset.dragged = '1';
      if (onCard) {
        const dot = viewer.toScreen(h.x, h.y);
        const { w, h: ch } = item.size;
        const k = hotspots.isCompact() ? 0.8 : hotspots.unit();
        const cx = p.x, cy = p.y; // card centre follows the pointer
        const side = cx >= dot.x ? 'right' : 'left';
        const near = side === 'right' ? cx - w / 2 - dot.x : dot.x - (cx + w / 2);
        h.cardSide = side;
        h.cardDx = Math.round(Math.max(16, near) / k);
        h.cardDy = Math.round((cy - dot.y) / k);
        void ch;
      } else {
        const q = toPct(p);
        h.x = q.x;
        h.y = q.y;
      }
      hotspots.layout();
    };
    const upFn = () => {
      window.removeEventListener('pointermove', moveFn);
      window.removeEventListener('pointerup', upFn);
      if (moved) {
        const { type, x, y, target, label, text, rotate, cardSide, cardDx, cardDy, dock } = h;
        show(type === 'nav' ? { type, x, y, target, label, rotate }
          : type === 'view' ? { type, x, y, target, label, text, dock }
          : { type, x, y, label, cardSide, cardDx, cardDy });
      } else {
        show(h);
      }
      setTimeout(() => delete item.el.dataset.dragged, 0);
    };
    window.addEventListener('pointermove', moveFn);
    window.addEventListener('pointerup', upFn);
  }, true);

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      flash('Copied');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      flash('Copied');
    }
  };
  const flash = (msg) => {
    const b = $('#edCopy');
    const old = b.textContent;
    b.textContent = msg;
    setTimeout(() => (b.textContent = old), 900);
  };

  $('#edCopy').addEventListener('click', () => copy(out.textContent));
  $('#edCopyScene').addEventListener('click', () => copy(JSON.stringify(getScene().raw, null, 2)));
  $('#edDownload').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(tour.raw, null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'scenes.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#edToggle').addEventListener('click', (e) => {
    const hide = root.style.visibility !== 'hidden';
    root.style.visibility = hide ? 'hidden' : '';
    e.currentTarget.textContent = hide ? 'Show hotspots' : 'Hide hotspots';
  });

  reproject();
  relayout();
  console.info('[tour] edit mode on');
}
