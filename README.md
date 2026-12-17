# Rawat Ji Homestay – Virtual Walkthrough

A photo-based virtual tour of Rawat Ji Homestay, a family-run homestay in Uttarakhand. Guests walk from the gate through the courtyard, the entrance hallway, the stair hall, the two parts of the upstairs hall, the kitchen, the rooms and bathrooms (including the premium Hill View Room), the rooftop and the machan. Small labels name the main objects, and guests can book on WhatsApp or by phone (6377746637).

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

**Photos still missing:** `basic-room-2`. Its scene is kept in `scenes.json` but stays hidden, and nothing links to it yet. When you add the photo, the scene appears in the menu; then add an arrow or a view card to it, for example in the Basic Room: `{ "type": "view", "x": 40, "y": 70, "target": "basic-room-2", "label": "Second view" }`.

## Editing the tour: `src/data/scenes.json`

Everything the tour shows comes from this one file: texts, hotspots, floor plans and contact details. Changing a room or adding a photo never needs code changes.

- `property`: name, phone, WhatsApp number and the pre-filled WhatsApp message. In the message, `{scene}` becomes the scene the guest is looking at.
- `start`: the scene the tour opens on.
- `features`: switches. The floor-plan mini-map is off for now: set `features.minimap` to `true` to bring the floor plan back. Object labels are plain text for now: set `features.closeups` to `true` to make each label open its close-up again.
- `groups`: the sections of the scene menu, in order: Outside, Inside, Rooms and Terrace. Each scene names its section in `group`. Bathrooms and second views (scenes with a `parent`) sit in their room's section on their own. Without `groups`, the menu is split by floor.
- `floors`: one entry per floor. `plan` holds the mini-map drawing as SVG paths in a 240 × 150 box.
- `scenes`: listed in tour order. The ← / → keys follow this order, and so does the scene menu within each section.

| Scene field | Meaning |
|---|---|
| `id` | Unique name, also used in links: `…/#scene=hall` |
| `title`, `description` | The card in the top-left corner |
| `short` | Optional shorter name for the scene button and the menu, for long titles (for example `"Basic Room · bed view"`) |
| `group` | The menu section, one of the `groups` ids. Not needed for scenes with a `parent`. |
| `badge` | Optional small tag next to the name in the menu and on the room card, for example `"Premium"` |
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

`rotate` is the direction along the floor: 0 = straight ahead (^), 90 = right (>), -90 = left (<), 180 = back (v). The chevron is drawn flat on the floor, and values in between snap to the nearest of these four (for example -25 shows as ahead). Use a smaller `scale` (for example 0.6) for spots further away. On narrow screens an arrow slides in so it isn't cut off. On phones every arrow whose spot is off screen sticks to that side of the screen; on larger screens only side arrows (`rotate` 90 or -90) do. An arrow whose spot is below the frame (wide windows crop the floor) sits along the bottom edge.

**Object hotspot** (a dot, a short line and a small text pill naming the object; with `features.closeups` on, tapping it opens a close-up):

```json
{
  "type": "info", "x": 66, "y": 64, "label": "Bed", "title": "King-size bed",
  "text": "King-size bed with fresh linen, soft pillows and a warm blanket.",
  "closeup": { "crop": { "x": 38, "y": 52, "w": 57, "h": 44 } },
  "cardSide": "right"
}
```

- `label` is the pill's text: keep it to one or two words. `title`, `text` and `closeup` are only used by the close-up (`features.closeups`): `title` (optional) is its heading and `text` its description.
- `closeup.crop` is the part of the photo to show, in % (`x`, `y`, `w`, `h`). To show a separate close-up photo instead, use `"closeup": { "image": "bed-closeup" }`.
- `cardSide` (`"left"` or `"right"`), `cardDy` (vertical offset of the pill, negative = above the dot, default -56) and `cardDx` (gap from the dot, default 28) set where the pill sits. The tour moves a pill by itself if it would cover a panel or another pill.

**View card** (a photo button that leads to another view of the same room, such as the view from the bed):

```json
{ "type": "view", "x": 58, "y": 76, "target": "double-room-bed-view", "label": "View from bed" }
```

It shows a small picture of the `target` scene with the label and an arrow, centred on `x`/`y`. On phones, view cards are shown before object pills: up to three view cards, then object pills while fewer than two cards are showing. The Hill View Room uses three (View from bed, Window view and Corner view).

Add `"dock": "right"` for a room shortcut: a larger card with the picture on top and the name below, kept at the right edge of the screen on every device. Several docked cards stack in a column, placed around the average of their `y` values and moved up or down to keep clear of arrows; `x` is not used. On short windows the pictures get shorter so the column still fits; when even that is too tall (landscape phones) the cards sit side by side. `text` adds an optional short second line. The Parking scene uses this for the Basic, Double and Hill View rooms:

```json
{ "type": "view", "x": 90, "y": 46, "target": "basic-room", "label": "Basic Room", "text": "Two single beds", "dock": "right" }
```

### Adding a room, for example a Family Room

1. Copy its photos into `images/`, for example `family-room.jpg`.
2. Add a scene to `scenes`, at the right place in the tour order:

   ```json
   {
     "id": "family-room",
     "title": "Family Room",
     "description": "Write one or two honest sentences about the room.",
     "floor": "upper",
     "group": "rooms",
     "image": "family-room",
     "focus": { "x": 50, "y": 50 },
     "map": { "x": 150, "y": 110, "dir": 0 },
     "hotspots": [
       { "type": "nav", "x": 34, "y": 88, "target": "hall", "label": "Back to hall", "rotate": 180 }
     ]
   }
   ```

   Add `"badge": "Premium"` to mark it in the menu, as the Hill View Room is. For a second view of the room, such as the view from the bed, add a scene with `"parent": "family-room"` and link to it with a view card.
3. In the scene you reach it from (for example `hall`), add an arrow with `"target": "family-room"`.
4. Place the arrows and hotspots with edit mode, described next. Keep arrows out of the bottom middle of the photo where you can: the Book bar sits there on laptops, and an arrow behind it has to be lifted, or hidden if it would move too far.

## Edit mode: placing hotspots

Add `?edit=1` to the address, for example http://localhost:5173/?edit=1#scene=hall. It also works on the live site. Nothing is saved online: you download the file and put it in the project.

- **Click** the photo to get that point's `x`/`y` and ready-made JSON for an arrow, an object hotspot or a view card.
- **Shift + drag** draws a crop rectangle for a close-up.
- **Alt (Option) + click** sets the scene's `focus`.
- **Drag** dots, arrows, view cards and pills to move them.
- **Copy scene JSON** copies the current scene. **Download scenes.json** saves the whole file with all your changes: replace `src/data/scenes.json` with it.

## Using the tour

Drag to look around. Zoom with the slider or the mouse wheel; on phones, pinch or double-tap. Tap a floor arrow or a view card to move. While the photo moves, labels and view cards step aside so the room shows clearly. The menu at the top right jumps to any scene, on phones the **˅** button shows the room description, and **Hide UI** (the eye on phones) leaves just the photo.

Keyboard: ← / → previous or next scene, ↑ / ↓ or + / − zoom, 0 resets the zoom, H hides or shows the UI, Esc closes things.

Every scene has its own link, for example https://nihoyecoder.github.io/Rawatji-Hometay/#scene=double-room

## Publishing on GitHub Pages

1. Push the project to the `main` branch on GitHub.
2. In the repository, open **Settings → Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. From then on, every push to `main` builds and publishes the site. The workflow is in `.github/workflows/deploy.yml`, and its progress shows in the **Actions** tab.

The site is built for the address `/<repository name>/`. With a custom domain, set the domain under Settings → Pages and add `BASE_PATH: /` to the `env:` of the "Build" step in the workflow, so the site is served from the root.

## Still to confirm

- **Rooftop.** The arrows from Upstairs Hall 2 to the rooftop stairs and up to the machan sit in likely places. (Upstairs Hall 2 is the scene with id `terrace`, so older links still work.)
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
