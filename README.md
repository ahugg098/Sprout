# Sprout 🌱

A garden planning web app for INST 630 (Programming Human-Centered Interfaces), Fall 2026.

Sprout helps home gardeners plan a season's garden on a grid: build an inventory of crops, plant them square by square,
and group them into named beds. It has four tabs: **Garden Plot Plan** (working), and **Harvest Calendar**, **Seed
Inventory**, and **Gardening Diary** (coming soon).

## Run it

`fetch()` can't read files when `index.html` is opened by double-clicking, so use a local server:

- **VS Code:** right-click `index.html` → **Open with Live Server**
- **Terminal:** `python3 -m http.server` in this folder, then open http://localhost:8000

No other setup is needed. Everything the app uses is in this folder except the Google Fonts, which fall back to system
fonts when offline.

## Folder structure

| Path                   | What it holds                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------- |
| `index.html`           | Page structure, tabs, canvas, sidebar, and the crop, bed, and profile modals            |
| `css/styles.css`       | All styles, organized in numbered sections, with breakpoints at 1000px and 600px        |
| `js/model.js`          | **Model:** data, saving to localStorage, seasons, undo/redo, crop and bed rules         |
| `js/view.js`           | **View:** functions that draw the page from data (no data changes)                      |
| `js/controller.js`     | **Controller:** entry point; event listeners that call the model and redraw the view    |
| `data/data.json`       | Starter content: landing demo garden, onboarding copy, empty states, icon list, options |
| `images/avatars/*.svg` | Profile picture icons                                                                   |
| `images/icons/*.svg`   | All icons, loaded with `fetch()` at start-up and colored with CSS                       |

## Features

- **Landing screen:** a sample garden and a three-step guide. **Let's Get Started** opens the crop form.
- **Add a crop** in a four-step modal: (1) name, variety, icon, icon color, and background color, (2) spacing, depth,
  mature size, and days to maturity, (3) soil and light, (4) optional notes. **Add New Crop** stays grey until every
  required field is filled. Crops from earlier seasons can be reused from a dropdown; this copies the details, and
  edits don't change the original.
- **Crop cards** show the icon, name, variety, spacing, and depth. **View Full Card** expands them; **Edit** reopens the
  form with **Save Changes** (enabled only after a change) and **Cancel**.
- **Plant:** tap a crop card, then tap or drag across squares on the canvas.
- **Select:** drag a square or group to move it (dropping on a filled square swaps them), shift-click or drag a box to
  select several, press **Delete** to remove them. Selecting two or more squares enables **Group into bed**.
- **Beds:** grouped in a modal with a name, a crop count list, and a description. Click any square or the name label to
  select the whole bed, drag the label to move it, and **Ungroup** to remove it.
- **Undo / Redo** (also Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z).
- **Move around the canvas:** two-finger swipe on a trackpad, the mouse wheel (Shift + wheel scrolls sideways), hold
  **Space** and drag, or drag with the middle mouse button. On a touch screen, slide two fingers.
- **Zoom** with the + and − buttons, a trackpad pinch, Ctrl/Cmd + scroll, or a two-finger pinch on touch screens.
- **Seasons:** each season has its own saved plan. Switching to a new season starts with a blank canvas.
- **Profile:** click the picture to change your name and choose one of four garden icons or upload a photo.
- **Autosave:** every change is saved in the browser (localStorage).

## Keyboard use

Tab to the canvas, then use the arrow keys to move the orange cursor. **Enter** plants (in Plant mode) or selects
(in Select mode; Shift adds to the selection). **Alt + arrow** moves the selection, **Delete** removes it, **Escape**
clears it. Tabs and the icon picker use the arrow keys too. All modals close with Escape.

## Credits

- **Crop icons** (cabbage, lettuce, carrot, onion, garlic, asparagus, pea, apple, pear): designed by Aracelli Huggins.
- **Interface icons** from **Lucide**, ISC License, https://lucide.dev (see `images/icons/LUCIDE-LICENSE.txt`).
- **Zilla Slab** and **Figtree** fonts from Google Fonts, SIL Open Font License.
- **Profile icons** (seedling, garden tools, watering, seed packet): designed by Aracelli Huggins.
- **AI use:** see the AI acknowledgement in the final presentation.
