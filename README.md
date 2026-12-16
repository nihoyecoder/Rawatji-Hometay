# Rawat Ji Homestay – Virtual Walkthrough

A photo-based virtual tour of Rawat Ji Homestay, a family-run homestay in Uttarakhand. Guests walk from the gate through the courtyard, the stair hall, the upstairs hall, the rooms and the bathrooms. They can tap objects for close-ups, then book on WhatsApp or by phone (6377746637).

Live site, once GitHub Pages is switched on (see [Publishing](#publishing-on-github-pages)): https://nihoyecoder.github.io/Rawatji-Hometay/

## Run it on your computer

You need Node.js 20 or newer.

```bash
npm install
npm run dev        # opens on http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Live preview. The page reloads when you change a photo or `scenes.json`. |
| `npm run build` | Builds the finished site into `dist/`. |
| `npm run preview` | Serves that build at http://localhost:4173/Rawatji-Hometay/ |
| `npm run images` | Compresses the photos and checks `scenes.json` for mistakes. |

## Photos

Put the photos in `images/`. The file name without its extension is the photo's key, which `scenes.json` refers to (`images/hall.png` → `"image": "hall"`). JPG, PNG, WebP, AVIF and TIFF all work.

- If both `hall.jpg` and `hall-enhanced.jpg` exist, the enhanced one is used. `-edited`, `-hdr` and `-final` work the same way.
- Your originals are never changed. The build writes a compressed WebP copy of each photo (at most 1600 px wide) to `public/photos/`. It also writes `src/data/photos.generated.json`, which holds each photo's size, a blurred placeholder and a glass tint. Both are generated, so they are not committed to git.
- Show the rooms as they are. Don't add fake views or objects to the photos.

**Photos still missing:** `terrace`, `field-view`, `basic-room-2` and `double-room-bed-view`. Their scenes are already written in `scenes.json` and stay hidden until the photo exists. When you add the photo, the scene appears, and so do the arrows that lead to it (Hall → Terrace, Basic Room → second view, Double Bed Room → bed view).

## Editing the tour: `src/data/scenes.json`

Everything the tour shows comes from this one file: texts, hotspots, floor plans and contact details. Changing a room or adding a photo never needs code changes.

- `property`: name, phone, WhatsApp number and the pre-filled WhatsApp message. In the message, `{scene}` becomes the scene the guest is looking at.
- `start`: the scene the tour opens on.
- `floors`: one entry per floor. `plan` holds the mini-map drawing as SVG paths in a 240 × 150 box.
- `scenes`: listed in tour order. The ← / → keys and the scene menu follow this order.

| Scene field | Meaning |
|---|---|
| `id` | Unique name, also used in links: `…/#scene=hall` |
| `title`, `description` | The card in the top-left corner |
| `floor` | One of the floor ids |
| `image` | Photo key from `images/` |
| `parent` | Optional. Shows the scene indented under its room in the menu (bathrooms, second views). |
| `focus` | `{ "x", "y" }` in % of the photo: the spot that is centred when the scene opens. Phones show only about a third of the photo's width, so `x` decides what a phone visitor sees first. |
| `map` | `{ "x", "y", "dir" }`: the "you are here" dot on the floor plan (240 × 150 box) and the viewing direction in degrees (0 = up) |
| `tint` | Optional glass colour such as `"#2b3d54"`. Without it, the colour is taken from the photo. |
| `hotspots` | Arrows and objects; see below |

Hotspot positions are percentages of the photo: `x` from the left edge, `y` from the top.

**Floor arrow** (moves to another scene):

```json
{ "type": "nav", "x": 44, "y": 78, "target": "kitchen", "label": "Kitchen", "rotate": 0, "scale": 1 }
```

`rotate` is the direction along the floor: 0 = straight ahead, 90 = right, -90 = left, 180 = back. Use a smaller `scale` (for example 0.6) for spots further away.

**Object hotspot** (a dot, a line and a card; opens a close-up):

```json
{
  "type": "info", "x": 21, "y": 60, "label": "Fridge",
  "text": "A full-size fridge for guests to use.",
  "closeup": { "crop": { "x": 8, "y": 30, "w": 28, "h": 50 } },
  "cardSide": "right", "cardDy": -100
}
```

- `closeup.crop` is the part of the photo to show, in % (`x`, `y`, `w`, `h`). To show a separate close-up photo instead, use `"closeup": { "image": "fridge-closeup" }`. A `thumb` field with the same shape can give the card a different thumbnail.
- `cardSide` (`"left"` or `"right"`), `cardDy` (vertical offset of the card, negative = above the dot) and `cardDx` (gap from the dot) set where the card sits. The tour moves a card by itself if it would cover a panel or another card.
- `variant`: `"thumb-left"` (the default), `"thumb-right"`, or `"pill"` (label only, good for small items).

### Adding a room, for example a Hill View Deluxe Room

1. Copy its photos into `images/`, for example `hill-view-room.jpg`.
2. Add a scene to `scenes`, at the right place in the tour order:

   ```json
   {
     "id": "hill-view-room",
     "title": "Hill View Deluxe Room",
     "description": "Write one or two honest sentences about the room.",
     "floor": "upper",
     "image": "hill-view-room",
     "focus": { "x": 50, "y": 50 },
     "map": { "x": 150, "y": 110, "dir": 0 },
     "hotspots": [
       { "type": "nav", "x": 50, "y": 86, "target": "hall", "label": "Back to hall", "rotate": 180 }
     ]
   }
   ```

3. In the scene you reach it from (for example `hall`), add an arrow with `"target": "hill-view-room"`.
4. Place the arrows and hotspots with edit mode, described next.

## Edit mode: placing hotspots

Add `?edit=1` to the address, for example http://localhost:5173/?edit=1#scene=hall. It also works on the live site. Nothing is saved online: you download the file and put it in the project.

- **Click** the photo to get that point's `x`/`y` and ready-made JSON for an arrow or an object hotspot.
- **Shift + drag** draws a crop rectangle for a close-up.
- **Alt (Option) + click** sets the scene's `focus`.
- **Drag** dots, arrows and cards to move them.
- **Copy scene JSON** copies the current scene. **Download scenes.json** saves the whole file with all your changes: replace `src/data/scenes.json` with it.

## Using the tour

Drag to look around. Zoom with the slider, the mouse wheel or a pinch. Tap a floor arrow to move and a card to see a close-up. The menu at the top right and the mini-map at the bottom right jump to any scene, and **Hide UI** leaves just the photo.

Keyboard: ← / → previous or next scene, ↑ / ↓ or + / − zoom, 0 resets the zoom, H hides or shows the UI, Esc closes things.

Every scene has its own link, for example https://nihoyecoder.github.io/Rawatji-Hometay/#scene=double-room

## Publishing on GitHub Pages

1. Push the project to the `main` branch on GitHub.
2. In the repository, open **Settings → Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. From then on, every push to `main` builds and publishes the site. The workflow is in `.github/workflows/deploy.yml`, and its progress shows in the **Actions** tab.

The site is built for the address `/<repository name>/`. With a custom domain, set the domain under Settings → Pages and add `BASE_PATH: /` to the `env:` of the "Build" step in the workflow, so the site is served from the root.

## Still to confirm

- **Basic Room door.** It is not yet known where the Basic Room door is in the ground-floor stair hall. The arrow currently points to the right at the bottom of the staircase photo.
- **Bathroom doors.** The exact spots of the bathroom doors in the Basic Room and the Double Bed Room are not confirmed. Their arrows sit in likely places.
- **Floor plans.** The mini-map plans are simple sketches, not measured drawings, and the scene positions on them are approximate. Replace `floors[].plan` and each scene's `map` when you have a real plan.

To change any of these, drag the arrow in edit mode and download the new `scenes.json`.

## Project layout

```
images/                        original photos (kept as they are)
reference/                     UI design references (layout and style only)
src/data/scenes.json           the whole tour: texts, hotspots, floor plans, contact details
src/main.js                    wires the tour together
src/lib/                       viewer (zoom and pan), hotspots, mini-map, menu and close-up, edit mode
src/styles.css                 the design: glass panels, Plus Jakarta Sans typography
scripts/optimize-images.mjs    photo compression and scenes.json checks
.github/workflows/deploy.yml   GitHub Pages publishing
```
