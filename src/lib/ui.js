/**
 * UI panels: scene menu, zoom slider, close-up modal, booking links.
 */
import { closeupOf, fitCrop } from './data.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Menu sections: the "groups" of scenes.json (Outside, Inside, Rooms, …) when there are any,
 * else one per floor. A scene that fits none is listed at the end, so nothing goes missing.
 */
function menuSections(tour) {
  const sections = tour.groups.length
    ? tour.groups.map((g) => ({ id: g.id, label: g.label || g.id, scenes: tour.scenes.filter((s) => s.group === g.id) }))
    : tour.floors.map((f) => ({ id: f.id, label: f.label || f.id, scenes: tour.scenes.filter((s) => s.floor === f.id) }));
  const listed = new Set(sections.flatMap((x) => x.scenes));
  const rest = tour.scenes.filter((s) => !listed.has(s));
  if (rest.length) sections.push({ id: 'more', label: sections.length ? 'More' : 'Rooms', scenes: rest });
  return sections.filter((x) => x.scenes.length);
}

/* ---------- Scene menu (dropdown in sections) ---------- */
export function createMenu({ button, menu, tour, onPick, onToggle }) {
  const items = [];
  for (const sec of menuSections(tour)) {
    const g = document.createElement('div');
    g.className = 'menu__group';
    g.setAttribute('role', 'group');
    const hid = `menu-h-${sec.id}`;
    g.setAttribute('aria-labelledby', hid);
    const h = document.createElement('p');
    h.className = 'menu__heading';
    h.id = hid;
    h.textContent = sec.label;
    g.append(h);
    for (const s of sec.scenes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu__item' + (s.parent && tour.byId.has(s.parent) ? ' is-sub' : '');
      b.setAttribute('role', 'menuitem');
      b.dataset.id = s.id;
      const dot = document.createElement('span');
      dot.className = 'menu__bullet';
      const name = document.createElement('span');
      name.className = 'menu__name';
      name.textContent = s.short || s.title; // "short" keeps long names on one line
      b.append(dot, name);
      if (s.badge) {
        // e.g. "Premium" on the Hill View Room
        const badge = document.createElement('span');
        badge.className = 'badge menu__badge';
        badge.textContent = s.badge;
        b.append(badge);
      }
      b.addEventListener('click', () => {
        close();
        onPick(s.id);
      });
      g.append(b);
      items.push(b);
    }
    menu.append(g);
  }

  const isOpen = () => !menu.hidden;
  function open() {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const cur = items.find((b) => b.getAttribute('aria-current') === 'true') || items[0];
    cur?.focus({ preventScroll: true });
    cur?.scrollIntoView({ block: 'nearest' });
    onToggle?.(true);
  }
  function close(refocus = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
    onToggle?.(false);
  }
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    isOpen() ? close() : open();
  });
  menu.addEventListener('keydown', (e) => {
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close();
    e.stopPropagation();
  });
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !menu.contains(e.target) && !button.contains(e.target)) close();
  });
  return {
    isOpen,
    open,
    close,
    setCurrent(id) {
      for (const b of items) b.setAttribute('aria-current', String(b.dataset.id === id));
    },
  };
}

/* ---------- Zoom slider ---------- */
export function createZoom({ el, track, knob, viewer }) {
  const min = viewer.minZoom, max = viewer.maxZoom;
  const fromY = (clientY) => {
    const r = track.getBoundingClientRect();
    const t = clamp((clientY - r.top) / r.height, 0, 1);
    return max - t * (max - min);
  };
  let dragging = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragging = true;
    el.classList.add('is-dragging');
    el.setPointerCapture(e.pointerId);
    viewer.stopMotion();
    viewer.setZoom(fromY(e.clientY));
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (dragging) viewer.setZoom(fromY(e.clientY));
  });
  const end = () => {
    dragging = false;
    el.classList.remove('is-dragging');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    const step = { ArrowUp: 0.1, ArrowRight: 0.1, ArrowDown: -0.1, ArrowLeft: -0.1, PageUp: 0.5, PageDown: -0.5 }[e.key];
    if (step) viewer.zoomBy(step, 160);
    else if (e.key === 'Home') viewer.zoomTo(min);
    else if (e.key === 'End') viewer.zoomTo(max);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    viewer.setZoom(viewer.z * Math.exp(-e.deltaY * 0.002));
  }, { passive: false });

  let last = -1;
  return {
    update() {
      const z = viewer.z;
      if (Math.abs(z - last) < 0.001) return;
      last = z;
      knob.style.top = `${(1 - (z - min) / (max - min)) * 100}%`;
      el.setAttribute('aria-valuenow', z.toFixed(2));
      el.setAttribute('aria-valuetext', `${z.toFixed(1)}×`);
    },
  };
}

/* ---------- Close-up modal ---------- */
export function createModal({ root, tour, frame, isCompact, onClose }) {
  const panel = root.querySelector('.modal__panel');
  const media = root.querySelector('#modalMedia');
  const title = root.querySelector('#modalTitle');
  const eyebrow = root.querySelector('#modalEyebrow');
  const text = root.querySelector('#modalText');
  const count = root.querySelector('#modalCount');
  const prev = root.querySelector('#modalPrev');
  const next = root.querySelector('#modalNext');
  let scene = null, list = [], index = 0, opener = null, src = null;

  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  media.append(img);

  function size() {
    if (!src) return;
    const fr = frame.getBoundingClientRect();
    const aspect = ((src.crop.w / 100) * src.w) / ((src.crop.h / 100) * src.h);
    let w, h;
    if (isCompact()) {
      // full panel width; tall crops are cover-cropped to at most half the screen
      w = fr.width - 24 - 20;
      h = clamp(w / aspect, 180, fr.height * 0.5);
    } else {
      const u = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;
      const maxH = Math.min(fr.height - 80 * u - 32 * u, 640 * u);
      const maxW = Math.min(fr.width - 80 * u, 1040 * u) - 300 * u - 28 * u - 32 * u;
      h = maxH;
      w = h * aspect;
      if (w > maxW) { w = maxW; h = w / aspect; }
      if (h < 260 * u) h = Math.min(maxH, 260 * u); // keep wide crops from becoming slivers
    }
    media.style.width = `${Math.round(w)}px`;
    media.style.height = `${Math.round(h)}px`;
    fitCrop(img, src, Math.round(w), Math.round(h));
  }

  function show(i) {
    index = (i + list.length) % list.length;
    const h = list[index];
    src = closeupOf(tour, scene, h, 'closeup');
    img.src = src.url;
    eyebrow.textContent = scene.title;
    title.textContent = h.title || h.label;
    text.textContent = h.text || '';
    count.textContent = `${index + 1} / ${list.length}`;
    const many = list.length > 1;
    prev.hidden = next.hidden = count.hidden = !many;
    size();
  }

  function open(sc, h) {
    scene = sc;
    list = sc.hotspots.filter((x) => x.type === 'info');
    opener = document.activeElement;
    root.hidden = false;
    show(Math.max(0, list.indexOf(h)));
    panel.focus({ preventScroll: true });
  }

  function close() {
    if (root.hidden) return;
    root.hidden = true;
    src = null;
    onClose?.();
    if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
  }

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });
  prev.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', () => show(index + 1));
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight' && list.length > 1) { e.preventDefault(); show(index + 1); }
    else if (e.key === 'ArrowLeft' && list.length > 1) { e.preventDefault(); show(index - 1); }
    else if (e.key === 'Tab') {
      const f = [...root.querySelectorAll('button:not([hidden])')].filter((b) => b.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    e.stopPropagation();
  });

  return { open, close, isOpen: () => !root.hidden, resize: size };
}

/* ---------- Booking links ---------- */
export function updateBooking({ wa, call, property, scene }) {
  const number = String(property.whatsapp || '').replace(/\D/g, '');
  const text = (property.whatsappText || '').replace('{scene}', scene ? scene.title : 'homestay');
  if (number) wa.href = `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  if (property.phone) {
    call.href = `tel:${property.phone.replace(/[^\d+]/g, '')}`;
    call.setAttribute('aria-label', `Call ${property.phone}`);
  }
  wa.setAttribute('aria-label', `Book on WhatsApp${scene ? ` (about the ${scene.title})` : ''}, opens in a new tab`);
}
