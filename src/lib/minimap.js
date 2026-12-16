/**
 * Glass mini-map: white line floor plan per floor (paths from scenes.json),
 * a dot per scene (click to jump) and a "you are here" dot with a view cone.
 */
const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

export class Minimap {
  constructor(root, { tour, onPick }) {
    this.root = root;
    this.tour = tour;
    this.onPick = onPick;
    this.floorId = null;
    this.scene = null;
    this.build();
  }

  build() {
    const { floors, scenes } = this.tour;
    this.root.replaceChildren();
    if (!floors.length) {
      this.root.hidden = true;
      return;
    }

    // Ground / Upper toggle
    const tabs = document.createElement('div');
    tabs.className = 'map__tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Floor');
    this.tabs = new Map();
    for (const f of floors) {
      if (!scenes.some((s) => s.floor === f.id)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map__tab';
      b.setAttribute('role', 'tab');
      b.textContent = f.short || f.label || f.id;
      b.setAttribute('aria-label', f.label || f.id);
      b.addEventListener('click', () => this.showFloor(f.id));
      tabs.append(b);
      this.tabs.set(f.id, b);
    }
    if (this.tabs.size > 1) this.root.append(tabs);
    else this.root.classList.add('map--single');

    const s = svg('svg', { class: 'map__svg', viewBox: floors[0].viewBox, preserveAspectRatio: 'xMidYMid meet', role: 'group' });
    const defs = svg('defs');
    const grad = svg('radialGradient', { id: 'coneGrad', cx: '0', cy: '0', r: '26', gradientUnits: 'userSpaceOnUse' });
    grad.append(svg('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '0.9' }));
    grad.append(svg('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': '0' }));
    defs.append(grad);
    s.append(defs);

    this.floorGroups = new Map();
    for (const f of floors) {
      const g = svg('g', { class: 'map__floor', 'data-floor': f.id });
      const plan = svg('g', { class: 'map__plan' });
      for (const d of f.plan) plan.append(svg('path', { d }));
      g.append(plan);
      for (const sc of scenes.filter((x) => x.floor === f.id && x.map)) {
        const spot = svg('g', {
          class: 'map__spot',
          tabindex: '0',
          role: 'button',
          'aria-label': `Go to ${sc.title}`,
          transform: `translate(${sc.map.x} ${sc.map.y})`,
          'data-id': sc.id,
        });
        const title = svg('title');
        title.textContent = sc.title;
        spot.append(title, svg('circle', { class: 'hit', r: '10' }), svg('circle', { class: 'pt', r: '2.6' }));
        const go = () => this.onPick(sc.id);
        spot.addEventListener('click', go);
        spot.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            go();
          }
        });
        g.append(spot);
      }
      s.append(g);
      this.floorGroups.set(f.id, g);
    }

    // you-are-here marker: dot + soft view cone (pointing "up" = dir 0)
    this.you = svg('g', { class: 'map__you', 'aria-hidden': 'true' });
    this.you.append(svg('path', { class: 'cone', d: 'M0 0 L-11 -24 A26 26 0 0 1 11 -24 Z' }), svg('circle', { class: 'me', r: '3.8' }));
    s.append(this.you);
    this.svg = s;
    this.root.append(s);
  }

  showFloor(id) {
    this.floorId = id;
    for (const [fid, g] of this.floorGroups || []) g.toggleAttribute('hidden', fid !== id);
    for (const [fid, b] of this.tabs || []) {
      b.setAttribute('aria-selected', String(fid === id));
      b.tabIndex = fid === id ? 0 : -1;
    }
    const here = this.scene && this.scene.floor === id && this.scene.map;
    this.you.style.opacity = here ? '1' : '0';
  }

  setScene(scene) {
    this.scene = scene;
    if (!this.floorGroups) return;
    if (scene.map) {
      this.you.style.transform = `translate(${scene.map.x}px, ${scene.map.y}px) rotate(${scene.map.dir || 0}deg)`;
    }
    for (const g of this.floorGroups.values()) {
      for (const spot of g.querySelectorAll('.map__spot')) {
        const current = spot.dataset.id === scene.id;
        spot.style.display = current ? 'none' : '';
      }
    }
    this.showFloor(scene.floor || this.tour.floors[0]?.id);
  }
}
