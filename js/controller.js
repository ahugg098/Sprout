/* =========================================================
   CONTROLLER: listens for what the user does, asks the model
   to change, then asks the view to redraw.
   This file is the app's entry point (loaded as a module).
   ========================================================= */

import * as M from "./model.js";
import * as V from "./view.js";

const { $, $$ } = V;
const BASE_CELL = 40; // px per square at 100% zoom
const TOTAL_STEPS = 4;
const REQUIRED_FIELDS = {
  name: "Crop name",
  variety: "Variety",
  icon: "Icon",
  spacing: "Spacing",
  depth: "Planting depth",
  matureSize: "Avg. mature size",
  days: "Days to maturity",
  soil: "Soil",
  light: "Light requirement",
};
const STEP_FIELDS = {
  1: ["name", "variety", "icon"],
  2: ["spacing", "depth", "matureSize", "days"],
  3: ["soil", "light"],
  4: [],
};

/* What's happening on screen right now (not saved). */
const ui = {
  mode: null, // "plant" | "select" | null
  activeCropId: null,
  selection: new Set(),
  selectedBed: null,
  expanded: new Set(),
  cursor: { row: 0, col: 0 },
  drag: null,
  pointers: new Map(),
  pinch: null,
  overCanvas: false, // is the pointer over the canvas?
  spaceHeld: false, // Space + drag pans the canvas
};

const cellPx = () => BASE_CELL * M.model.state.zoom;

/* =========================================================
   Start up
   ========================================================= */

async function start() {
  try {
    await M.loadModel();
  } catch (error) {
    V.showLoadError(error.message);
    return;
  }
  const { config } = M.model;
  const missing = await V.loadIcons([...config.uiIcons, ...config.cropIcons.map((icon) => icon.id)]);
  if (missing.length) console.warn(`Some icons didn't load: ${missing.join(", ")}`);
  V.hydrateIcons();
  V.renderComingSoonTabs(config.emptyStates);
  V.renderAccordion(config.onboarding);
  V.renderIconPicker(config.cropIcons);
  V.renderAvatarOptions(config.avatars, config.profile.avatar);
  V.renderLightOptions(config.lightOptions);

  wireHeader();
  wireTabs();
  wireToolbar();
  wireBoard();
  wireSidebar();
  wireCropModal();
  wireBedModal();
  wireProfileModal();
  wireShortcuts();

  V.showApp();
  refresh();
}

/** Redraws everything from the model. */
function refresh() {
  const { state } = M.model;
  V.renderHeader(state);
  V.showSidebarView(state.onboardingDone ? "planner" : "onboarding");
  zoomTo(state.zoom); // re-checks that the grid still fills the frame

  if (!state.onboardingDone) {
    const demo = M.demoPlan();
    V.renderBoard(demo, { bounds: (id) => M.bedBounds(id, demo.cells) });
    return;
  }
  renderPlanner();
}

function renderPlanner() {
  const plan = M.currentPlan();
  pruneUi(plan);

  V.renderBoard(plan, {
    selection: ui.selection,
    selectedBed: ui.selectedBed,
    bounds: (id) => M.bedBounds(id),
  });
  V.renderCropList(plan, {
    activeCropId: ui.activeCropId,
    expanded: ui.expanded,
    emptyState: M.model.config.emptyStates.crops,
  });
  V.renderBedList(plan, {
    countsFor: (bedId) => M.countCrops(M.bedCellKeys(bedId)),
    emptyState: M.model.config.emptyStates.beds,
  });
  updateToolbar();
}

/** Drops anything the UI points at that no longer exists (after undo, delete, season change). */
function pruneUi(plan) {
  if (!plan.crops.some((crop) => crop.id === ui.activeCropId)) {
    ui.activeCropId = null;
    if (ui.mode === "plant") ui.mode = null;
  }
  ui.selection = new Set([...ui.selection].filter((key) => plan.cells[key]));
  if (ui.selectedBed && !plan.beds.some((bed) => bed.id === ui.selectedBed)) ui.selectedBed = null;
}

function updateToolbar() {
  const bedKeys = ui.selectedBed ? M.bedCellKeys(ui.selectedBed) : [];
  const isWholeBed =
    ui.selectedBed && bedKeys.length === ui.selection.size && bedKeys.every((k) => ui.selection.has(k));
  V.updateToolbar({
    mode: ui.mode,
    canUndo: M.model.undoStack.length > 0,
    canRedo: M.model.redoStack.length > 0,
    canGroup: ui.selection.size >= 2 && !isWholeBed,
    canUngroup: Boolean(ui.selectedBed),
  });
}

/* =========================================================
   Header: profile and seasons
   ========================================================= */

function wireHeader() {
  $("#avatarBtn").addEventListener("click", openProfileModal);
  $("#prevSeason").addEventListener("click", () => switchSeason(-1));
  $("#nextSeason").addEventListener("click", () => switchSeason(1));
}

function switchSeason(dir) {
  M.changeSeason(dir);
  clearSelection();
  ui.activeCropId = null;
  ui.mode = null;
  ui.expanded.clear();
  refresh();
  const plan = M.currentPlan();
  V.announce(
    `${M.model.state.currentSeason}. ${plan.crops.length ? `${plan.crops.length} crops in this plan.` : "This season's plan is empty."}`,
  );
}

/* =========================================================
   Tabs (main tabs and the Your Crops / Your Beds tabs)
   ========================================================= */

/** Click plus left/right arrow keys, following the ARIA tabs pattern. */
function wireTablist(tabs, onSelect) {
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => onSelect(tab));
    tab.addEventListener("keydown", (event) => {
      const offset = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!offset) return;
      const next = tabs[(i + offset + tabs.length) % tabs.length];
      onSelect(next);
      next.focus();
    });
  });
}

function wireTabs() {
  wireTablist($$('.tabs [role="tab"]'), V.selectMainTab);
  wireTablist($$('.subtabs [role="tab"]'), (tab) => V.selectSubtab(tab.id.replace("subtab-", "")));
  $("#accordion").addEventListener("click", (event) => {
    const button = event.target.closest(".step-toggle");
    if (button) V.openAccordionStep(button);
  });
  $("#startBtn").addEventListener("click", () => {
    M.finishOnboarding();
    refresh();
    openCropModal();
  });
}

/* =========================================================
   Toolbar
   ========================================================= */

function wireToolbar() {
  $("#plantTool").addEventListener("click", () => {
    if (!M.currentPlan().crops.length) {
      openCropModal();
      return;
    }
    ui.mode = "plant";
    clearSelection();
    renderPlanner();
    if (!ui.activeCropId) V.announce("Choose a crop card to start planting.");
  });
  $("#selectTool").addEventListener("click", () => setSelectMode());
  $("#undoBtn").addEventListener("click", doUndo);
  $("#redoBtn").addEventListener("click", doRedo);
  $("#groupBtn").addEventListener("click", () => openBedModal());
  $("#ungroupBtn").addEventListener("click", ungroupSelected);
  $("#zoomIn").addEventListener("click", () => zoomBy(M.model.config.zoom.step));
  $("#zoomOut").addEventListener("click", () => zoomBy(-M.model.config.zoom.step));
}

function setSelectMode() {
  ui.mode = "select";
  ui.activeCropId = null;
  renderPlanner();
}

function doUndo() {
  if (M.undo()) {
    renderPlanner();
    V.announce("Undone.");
  }
}

function doRedo() {
  if (M.redo()) {
    renderPlanner();
    V.announce("Redone.");
  }
}

function ungroupSelected() {
  const bed = M.getBed(ui.selectedBed);
  if (!bed) return;
  M.ungroupBed(bed.id);
  clearSelection();
  renderPlanner();
  V.announce(`${bed.name} ungrouped. Your crops are still planted.`);
}

function clearSelection() {
  ui.selection = new Set();
  ui.selectedBed = null;
}

function selectBed(bedId) {
  ui.selection = new Set(M.bedCellKeys(bedId));
  ui.selectedBed = bedId;
}

/* =========================================================
   Zoom: buttons, Ctrl/Cmd + scroll, trackpad pinch, touch pinch
   ========================================================= */

/** Zooms while keeping the point under (clientX, clientY) in place. */
function zoomTo(value, clientX, clientY) {
  const viewport = $("#viewport");
  const rect = viewport.getBoundingClientRect();
  const x = (clientX ?? rect.left + rect.width / 2) - rect.left;
  const y = (clientY ?? rect.top + rect.height / 2) - rect.top;
  const before = cellPx();
  const top = $("#board").offsetTop; // space kept free for the toolbar
  const contentX = (viewport.scrollLeft + x) / before;
  const contentY = (viewport.scrollTop + y - top) / before;

  M.setZoom(value, minZoomToFill());
  V.sizeBoard(M.model.config.grid, cellPx());
  viewport.scrollLeft = contentX * cellPx() - x;
  viewport.scrollTop = contentY * cellPx() + top - y;
  updateZoomButtons();
}

/** The smallest zoom at which the grid still reaches every edge of the canvas frame. */
function minZoomToFill() {
  const viewport = $("#viewport");
  const { rows, cols } = M.model.config.grid;
  const width = viewport.clientWidth / (cols * BASE_CELL);
  const height = (viewport.clientHeight - $("#board").offsetTop) / (rows * BASE_CELL);
  return Math.max(width, height);
}

function updateZoomButtons() {
  const { zoom } = M.model.state;
  const { max } = M.model.config.zoom;
  const floor = Math.max(M.model.config.zoom.min, minZoomToFill());
  $("#zoomIn").disabled = zoom >= max;
  $("#zoomOut").disabled = zoom <= Math.ceil(floor * 100) / 100;
}

const zoomBy = (delta) => zoomTo(M.model.state.zoom + delta);

/* =========================================================
   Canvas: pointer (mouse, pen, touch) and keyboard
   ========================================================= */

function cellAt(clientX, clientY) {
  const rect = $("#board").getBoundingClientRect();
  return {
    row: Math.floor((clientY - rect.top) / cellPx()),
    col: Math.floor((clientX - rect.left) / cellPx()),
    x: clientX - rect.left,
    y: clientY - rect.top,
  };
}

const isLanding = () => !M.model.state.onboardingDone;

function wireBoard() {
  const board = $("#board");
  const viewport = $("#viewport");

  board.addEventListener("pointerdown", onPointerDown);
  board.addEventListener("pointermove", onPointerMove);
  board.addEventListener("pointerup", onPointerUp);
  board.addEventListener("pointercancel", onPointerUp);

  // Two-finger swipe on a trackpad (or a mouse wheel) scrolls the canvas: the browser handles that.
  // A pinch arrives as a wheel event with ctrlKey, so pinching, or Ctrl/Cmd + scroll, zooms instead.
  viewport.addEventListener(
    "wheel",
    (event) => {
      if (isLanding() || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      const speed = event.deltaMode === 1 ? 0.05 : 0.01; // some mice report lines, not pixels
      zoomTo(M.model.state.zoom * Math.exp(-event.deltaY * speed), event.clientX, event.clientY);
    },
    { passive: false },
  );

  // Safari reports a trackpad pinch as gesture events instead
  let gestureStartZoom = 1;
  viewport.addEventListener("gesturestart", (event) => {
    if (isLanding()) return;
    event.preventDefault();
    gestureStartZoom = M.model.state.zoom;
  });
  viewport.addEventListener("gesturechange", (event) => {
    if (isLanding()) return;
    event.preventDefault();
    zoomTo(gestureStartZoom * event.scale, event.clientX, event.clientY);
  });

  // Hold Space while the pointer is over the canvas, then drag to move around
  viewport.addEventListener("pointerenter", () => {
    ui.overCanvas = true;
  });
  viewport.addEventListener("pointerleave", () => {
    ui.overCanvas = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.code !== "Space" || !ui.overCanvas || isLanding()) return;
    if (document.querySelector("dialog[open]") || event.target.closest("input, textarea, select")) return;
    event.preventDefault(); // stops the page from scrolling
    ui.spaceHeld = true;
    board.classList.add("is-pan-ready");
  });
  document.addEventListener("keyup", (event) => {
    if (event.code !== "Space") return;
    ui.spaceHeld = false;
    board.classList.remove("is-pan-ready");
  });
  // Stop the middle mouse button from starting the browser's own auto-scroll
  board.addEventListener("mousedown", (event) => {
    if (event.button === 1) event.preventDefault();
  });

  window.addEventListener("resize", () => zoomTo(M.model.state.zoom));

  board.addEventListener("keydown", onBoardKey);
  // Show the square cursor only when the canvas was reached by keyboard
  board.addEventListener("focus", () => {
    if (board.matches(":focus-visible")) V.showCursor(ui.cursor);
  });
  board.addEventListener("blur", () => V.showCursor(null));
}

function onPointerDown(event) {
  const wantsPan = event.button === 1 || (event.button === 0 && ui.spaceHeld);
  if (isLanding() || (event.button > 0 && !wantsPan)) return;
  V.showCursor(null);

  if (wantsPan) {
    event.preventDefault();
    const viewport = $("#viewport");
    $("#board").setPointerCapture(event.pointerId);
    $("#board").classList.add("is-panning");
    ui.drag = {
      type: "pan",
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    return;
  }

  ui.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  // Two fingers on a touch screen: pinch to zoom
  if (ui.pointers.size === 2) {
    cancelDrag();
    const [a, b] = [...ui.pointers.values()];
    ui.pinch = {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      zoom: M.model.state.zoom,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
    return;
  }

  const board = $("#board");
  board.setPointerCapture(event.pointerId);
  const cell = cellAt(event.clientX, event.clientY);
  if (!M.isInsideGrid(cell.row, cell.col)) return;
  ui.cursor = { row: cell.row, col: cell.col };

  // Dragging a bed's name moves the whole bed
  const label = event.target.closest("[data-bed-label]");
  if (label) {
    ui.mode = "select";
    ui.activeCropId = null;
    selectBed(label.dataset.bedLabel);
    renderPlanner();
    startMove(cell);
    return;
  }

  if (ui.mode === "plant") {
    if (!ui.activeCropId) {
      V.announce("Choose a crop card to start planting.");
      return;
    }
    M.beginStroke();
    paintAt(cell);
    ui.drag = { type: "paint" };
    return;
  }

  if (ui.mode !== "select") {
    V.announce(
      M.currentPlan().crops.length ? "Choose a crop card to plant, or pick Select." : "Add a crop to start planting.",
    );
    return;
  }

  const key = M.toKey(cell.row, cell.col);
  const content = M.currentPlan().cells[key];

  if (!content) {
    // Empty square: start a selection box
    const base = event.shiftKey ? new Set(ui.selection) : new Set();
    if (!event.shiftKey) clearSelection();
    ui.drag = { type: "marquee", start: cell, base, moved: false };
    renderPlanner();
    return;
  }

  if (event.shiftKey) {
    ui.selection.has(key) ? ui.selection.delete(key) : ui.selection.add(key);
    ui.selectedBed = null;
    renderPlanner();
    return;
  }

  // Pressing an already-selected square keeps the selection so it can be dragged.
  // Otherwise, a square that belongs to a bed selects the whole bed.
  if (!ui.selection.has(key)) {
    if (content.bed) {
      selectBed(content.bed);
    } else {
      ui.selection = new Set([key]);
      ui.selectedBed = null;
    }
  }
  renderPlanner();
  startMove(cell);
}

function startMove(cell) {
  ui.drag = {
    type: "move",
    start: cell,
    keys: [...ui.selection],
    bedIds: ui.selectedBed ? [ui.selectedBed] : [],
    dRow: 0,
    dCol: 0,
  };
}

function onPointerMove(event) {
  if (ui.pointers.has(event.pointerId)) {
    ui.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  // Two fingers on a touch screen: spread to zoom, slide to move around
  if (ui.pinch && ui.pointers.size === 2) {
    const [a, b] = [...ui.pointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    zoomTo(ui.pinch.zoom * (distance / ui.pinch.distance), mid.x, mid.y);
    const viewport = $("#viewport");
    viewport.scrollLeft -= mid.x - ui.pinch.mid.x;
    viewport.scrollTop -= mid.y - ui.pinch.mid.y;
    ui.pinch.mid = mid;
    return;
  }
  if (!ui.drag) return;

  if (ui.drag.type === "pan") {
    const viewport = $("#viewport");
    viewport.scrollLeft = ui.drag.left - (event.clientX - ui.drag.x);
    viewport.scrollTop = ui.drag.top - (event.clientY - ui.drag.y);
    return;
  }
  const cell = cellAt(event.clientX, event.clientY);

  if (ui.drag.type === "paint") {
    if (M.isInsideGrid(cell.row, cell.col)) paintAt(cell);
  } else if (ui.drag.type === "move") {
    ui.drag.dRow = cell.row - ui.drag.start.row;
    ui.drag.dCol = cell.col - ui.drag.start.col;
    V.previewDrag(ui.drag.keys, ui.drag.bedIds, ui.drag.dCol * cellPx(), ui.drag.dRow * cellPx());
  } else if (ui.drag.type === "marquee") {
    updateMarquee(cell);
  }
}

function onPointerUp(event) {
  ui.pointers.delete(event.pointerId);
  if (ui.pinch) {
    if (ui.pointers.size < 2) ui.pinch = null;
    return;
  }
  const drag = ui.drag;
  ui.drag = null;
  if (!drag) return;

  if (drag.type === "pan") {
    $("#board").classList.remove("is-panning");
  } else if (drag.type === "paint") {
    M.endStroke();
    renderPlanner();
  } else if (drag.type === "move") {
    finishMove(drag.keys, drag.dRow, drag.dCol);
  } else if (drag.type === "marquee") {
    V.showMarquee(null);
    renderPlanner();
    if (ui.selection.size) V.announce(`${ui.selection.size} squares selected.`);
  }
}

function cancelDrag() {
  if (ui.drag?.type === "paint") M.endStroke();
  if (ui.drag?.type === "move") V.previewDrag(ui.drag.keys, ui.drag.bedIds, 0, 0);
  V.showMarquee(null);
  ui.drag = null;
}

function paintAt({ row, col }) {
  const key = M.toKey(row, col);
  if (M.plantCell(key, ui.activeCropId)) {
    const plan = M.currentPlan();
    V.renderBoard(plan, { selection: ui.selection, selectedBed: ui.selectedBed, bounds: (id) => M.bedBounds(id) });
  }
}

function finishMove(keys, dRow, dCol) {
  if (dRow === 0 && dCol === 0) {
    renderPlanner();
    return;
  }
  const newKeys = M.moveCells(keys, dRow, dCol);
  if (!newKeys) {
    V.announce("That would move squares off the canvas.");
  } else {
    ui.selection = new Set(newKeys);
    V.announce(`Moved ${newKeys.length} square${newKeys.length === 1 ? "" : "s"}.`);
  }
  renderPlanner();
}

function updateMarquee(cell) {
  const { start, base } = ui.drag;
  const left = Math.min(start.x, cell.x);
  const top = Math.min(start.y, cell.y);
  const width = Math.abs(cell.x - start.x);
  const height = Math.abs(cell.y - start.y);
  if (width < 4 && height < 4) return;
  V.showMarquee({ left, top, width, height });

  const r0 = Math.floor(top / cellPx());
  const r1 = Math.floor((top + height) / cellPx());
  const c0 = Math.floor(left / cellPx());
  const c1 = Math.floor((left + width) / cellPx());
  const cells = M.currentPlan().cells;
  const inBox = Object.keys(cells).filter((key) => {
    const [r, c] = M.fromKey(key);
    return r >= r0 && r <= r1 && c >= c0 && c <= c1;
  });
  ui.selection = new Set([...base, ...inBox]);
  ui.selectedBed = null;
  $$("#boardTiles .tile").forEach((tile) => tile.classList.toggle("is-selected", ui.selection.has(tile.dataset.key)));
}

/** Keyboard control of the canvas, so it works without a mouse. */
function onBoardKey(event) {
  if (isLanding()) return;
  const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const move = arrows[event.key];

  if (move && event.altKey && ui.selection.size) {
    event.preventDefault();
    finishMove([...ui.selection], move[0], move[1]);
    ui.cursor = { row: ui.cursor.row + move[0], col: ui.cursor.col + move[1] };
    V.showCursor(ui.cursor);
    return;
  }
  if (move) {
    event.preventDefault();
    V.showCursor(ui.cursor);
    const row = ui.cursor.row + move[0];
    const col = ui.cursor.col + move[1];
    if (!M.isInsideGrid(row, col)) return;
    ui.cursor = { row, col };
    V.showCursor(ui.cursor);
    scrollCursorIntoView();
    const cell = M.currentPlan().cells[M.toKey(row, col)];
    const crop = cell && M.getCrop(cell.crop);
    V.announce(`Row ${row + 1}, column ${col + 1}, ${crop ? crop.name : "empty"}`);
    return;
  }

  if (event.key === "Enter") {
    event.preventDefault();
    const key = M.toKey(ui.cursor.row, ui.cursor.col);
    if (ui.mode === "plant" && ui.activeCropId) {
      M.beginStroke();
      M.plantCell(key, ui.activeCropId);
      M.endStroke();
      V.announce(`Planted ${M.getCrop(ui.activeCropId).name}.`);
    } else if (ui.mode === "select") {
      const content = M.currentPlan().cells[key];
      if (!content) {
        V.announce("This square is empty.");
        return;
      }
      if (event.shiftKey) {
        ui.selection.add(key);
        ui.selectedBed = null;
      } else if (content.bed) {
        selectBed(content.bed);
      } else {
        ui.selection = new Set([key]);
        ui.selectedBed = null;
      }
      V.announce(`${ui.selection.size} square${ui.selection.size === 1 ? "" : "s"} selected.`);
    } else {
      V.announce("Choose a crop card to plant, or pick Select.");
    }
    renderPlanner();
    V.showCursor(ui.cursor);
  }
}

function scrollCursorIntoView() {
  const viewport = $("#viewport");
  const size = cellPx();
  const toolbarSpace = $("#toolbar").offsetHeight + 14;
  const x = ui.cursor.col * size;
  const y = ui.cursor.row * size + $("#board").offsetTop;
  if (x < viewport.scrollLeft) viewport.scrollLeft = x;
  if (x + size > viewport.scrollLeft + viewport.clientWidth) viewport.scrollLeft = x + size - viewport.clientWidth;
  if (y < viewport.scrollTop + toolbarSpace) viewport.scrollTop = Math.max(0, y - toolbarSpace);
  if (y + size > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = y + size - viewport.clientHeight;
}

/* =========================================================
   Keyboard shortcuts anywhere on the page
   ========================================================= */

function wireShortcuts() {
  document.addEventListener("keydown", (event) => {
    if (isLanding() || document.querySelector("dialog[open]")) return;
    const typing = event.target.closest("input, textarea, select");
    if (typing) return;
    const mod = event.metaKey || event.ctrlKey;

    if (mod && event.key.toLowerCase() === "z") {
      event.preventDefault();
      event.shiftKey ? doRedo() : doUndo();
    } else if (mod && event.key.toLowerCase() === "y") {
      event.preventDefault();
      doRedo();
    } else if ((event.key === "Delete" || event.key === "Backspace") && ui.selection.size) {
      event.preventDefault();
      const count = ui.selection.size;
      M.deleteCells([...ui.selection]);
      clearSelection();
      renderPlanner();
      V.announce(`Deleted ${count} square${count === 1 ? "" : "s"}.`);
    } else if (event.key === "Escape" && ui.selection.size) {
      clearSelection();
      renderPlanner();
    }
  });
}

/* =========================================================
   Sidebar: crop cards and bed cards
   ========================================================= */

function wireSidebar() {
  $("#cropList").addEventListener("click", (event) => {
    if (event.target.closest('[data-action="add-crop"]')) {
      openCropModal();
      return;
    }
    const card = event.target.closest(".crop-card");
    if (!card) return;
    const id = card.dataset.crop;
    const action = event.target.closest("[data-action]")?.dataset.action;

    if (action === "edit-crop") {
      openCropModal(id);
    } else if (action === "toggle-card") {
      ui.expanded.has(id) ? ui.expanded.delete(id) : ui.expanded.add(id);
      renderPlanner();
      $(`.crop-card[data-crop="${id}"] [data-action="toggle-card"]`)?.focus();
    } else {
      ui.activeCropId = id;
      ui.mode = "plant";
      clearSelection();
      renderPlanner();
      $(`.crop-card[data-crop="${id}"] .card-select`)?.focus();
      V.announce(`${M.getCrop(id).name} selected. Tap the canvas to plant it.`);
    }
  });

  $("#addCropBtn").addEventListener("click", () => openCropModal());

  $("#bedList").addEventListener("click", (event) => {
    const card = event.target.closest(".bed-card");
    if (!card) return;
    if (event.target.closest('[data-action="edit-bed"]')) {
      openBedModal(card.dataset.bed);
      return;
    }
    ui.mode = "select";
    ui.activeCropId = null;
    selectBed(card.dataset.bed);
    renderPlanner();
  });
}

/* =========================================================
   Crop modal (add and edit, four steps)
   ========================================================= */

const cropModal = { editId: null, step: 1, original: "" };

function readCropForm() {
  const form = $("#cropForm");
  const data = Object.fromEntries(new FormData(form));
  data.icon = $('#iconPicker [aria-checked="true"]')?.dataset.iconId ?? "";
  Object.keys(data).forEach((key) => {
    if (typeof data[key] === "string") data[key] = data[key].trim();
  });
  return data;
}

function fillCropForm(crop) {
  const form = $("#cropForm");
  const { defaultColors } = M.model.config;
  const values = {
    name: "",
    variety: "",
    spacing: "",
    depth: "",
    matureSize: "",
    days: "",
    soil: "",
    light: "",
    notes: "",
    iconColor: defaultColors.icon,
    bgColor: defaultColors.background,
    ...crop,
  };
  Object.entries(values).forEach(([name, value]) => {
    if (form.elements[name]) form.elements[name].value = value;
  });
  V.markIcon(values.icon ?? M.model.config.cropIcons[0].id);
}

function openCropModal(cropId = null) {
  const crop = cropId ? M.getCrop(cropId) : null;
  cropModal.editId = cropId;
  cropModal.step = 1;
  $("#cropForm").reset();
  fillCropForm(crop ?? { icon: M.model.config.cropIcons[0].id });
  cropModal.original = JSON.stringify(readCropForm());

  V.renderReuseOptions(crop ? [] : M.cropsFromOtherSeasons());
  V.setCropModalMode(Boolean(crop));
  V.hydrateIcons($("#cropDialog"));
  $("#cropDelete").textContent = "Delete this crop";
  delete $("#cropDelete").dataset.confirm;

  validateCropForm();
  $("#cropDialog").showModal();
  $("#cropForm").elements.name.focus();
}

function cropMissingFields(data) {
  return Object.keys(REQUIRED_FIELDS).filter((field) => !data[field]);
}

function validateCropForm() {
  const data = readCropForm();
  const missing = cropMissingFields(data);
  const isEdit = Boolean(cropModal.editId);
  const changed = JSON.stringify(data) !== cropModal.original;
  const duplicate = M.currentPlan().crops.some(
    (crop) =>
      crop.id !== cropModal.editId &&
      crop.name.toLowerCase() === data.name.toLowerCase() &&
      crop.variety.toLowerCase() === data.variety.toLowerCase(),
  );

  let hint = "";
  if (duplicate) hint = `You already have a ${data.name} (${data.variety}) card this season.`;
  else if (missing.length) hint = `Still needed: ${missing.map((field) => REQUIRED_FIELDS[field]).join(", ")}`;
  else if (isEdit && !changed) hint = "Make a change to save.";

  $("#cropHint").textContent = hint;
  $("#cropSubmit").disabled = Boolean(missing.length || duplicate || (isEdit && !changed));

  const completed = Object.entries(STEP_FIELDS)
    .filter(([step, fields]) => Number(step) < TOTAL_STEPS && fields.every((field) => data[field]))
    .map(([step]) => Number(step));
  V.showFormStep(cropModal.step, TOTAL_STEPS, completed);
  V.updateCropPreview(data, isEdit);
}

function goToStep(step) {
  cropModal.step = Math.min(TOTAL_STEPS, Math.max(1, step));
  validateCropForm();
  $(`#cropForm .form-step[data-step="${cropModal.step}"]`).querySelector("input, select, textarea")?.focus();
}

function wireCropModal() {
  const form = $("#cropForm");
  const dialog = $("#cropDialog");

  form.addEventListener("input", validateCropForm);
  // Enter in a text box saves when the form is complete, otherwise moves to the next step
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !event.target.matches("input")) return;
    event.preventDefault();
    if (!$("#cropSubmit").disabled) form.requestSubmit();
    else if (cropModal.step < TOTAL_STEPS) goToStep(cropModal.step + 1);
  });
  $("#stepBack").addEventListener("click", () => goToStep(cropModal.step - 1));
  $("#stepNext").addEventListener("click", () => goToStep(cropModal.step + 1));
  $("#stepper").addEventListener("click", (event) => {
    const button = event.target.closest("[data-goto]");
    if (button) goToStep(Number(button.dataset.goto));
  });

  // Icon picker: a radio group (click, or arrow keys to move between icons)
  $("#iconPicker").addEventListener("click", (event) => {
    const option = event.target.closest(".icon-option");
    if (!option) return;
    V.markIcon(option.dataset.iconId);
    validateCropForm();
  });
  $("#iconPicker").addEventListener("keydown", (event) => {
    const offset = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!offset) return;
    event.preventDefault();
    const options = $$("#iconPicker .icon-option");
    const current = options.findIndex((o) => o.getAttribute("aria-checked") === "true");
    const next = options[(current + offset + options.length) % options.length];
    V.markIcon(next.dataset.iconId);
    next.focus();
    validateCropForm();
  });

  $("#reuseSelect").addEventListener("change", (event) => {
    const past = M.cropsFromOtherSeasons()[Number(event.target.value)];
    if (!past) return;
    const { id, season, ...fields } = past;
    fillCropForm(fields);
    validateCropForm();
    V.announce(`${past.name} details filled in from ${season}.`);
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("#cropSubmit").disabled) return;
    const data = readCropForm();
    if (cropModal.editId) {
      M.updateCrop(cropModal.editId, data);
      V.announce(`${data.name} updated.`);
    } else {
      const crop = M.addCrop(data);
      ui.activeCropId = crop.id;
      ui.mode = "plant";
      clearSelection();
      V.announce(`${crop.name} added and selected. Tap the canvas to plant it.`);
    }
    dialog.close();
    V.selectSubtab("crops");
    renderPlanner();
  });

  $("#cropDelete").addEventListener("click", (event) => {
    const button = event.currentTarget;
    if (!button.dataset.confirm) {
      button.dataset.confirm = "yes";
      button.textContent = "Click again to delete this crop and clear it from the canvas";
      return;
    }
    const crop = M.getCrop(cropModal.editId);
    M.deleteCrop(cropModal.editId);
    dialog.close();
    renderPlanner();
    V.announce(`${crop.name} deleted.`);
  });

  wireDialogClose(dialog);
}

/** Close buttons and clicking the dark backdrop both close a dialog. Escape is built in. */
function wireDialogClose(dialog) {
  $$("[data-close]", dialog).forEach((button) => button.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

/* =========================================================
   Bed modal (group and edit)
   ========================================================= */

const bedModal = { editId: null, keys: [], original: "" };

function openBedModal(bedId = null) {
  const form = $("#bedForm");
  const bed = bedId ? M.getBed(bedId) : null;
  bedModal.editId = bedId;
  bedModal.keys = bed ? M.bedCellKeys(bedId) : [...ui.selection];
  if (!bed && bedModal.keys.length < 2) return;

  form.reset();
  form.elements.bedName.value = bed?.name ?? "";
  form.elements.description.value = bed?.description ?? "";
  bedModal.original = JSON.stringify([form.elements.bedName.value, form.elements.description.value]);
  $("#bedCropList").innerHTML = V.bedCropRows(M.countCrops(bedModal.keys));
  $("#bedSubmit").textContent = bed ? "Save Changes" : "Group Bed";

  validateBedForm();
  $("#bedDialog").showModal();
  form.elements.bedName.focus();
}

function validateBedForm() {
  const form = $("#bedForm");
  const name = form.elements.bedName.value.trim();
  const description = form.elements.description.value.trim();
  const changed = JSON.stringify([name, description]) !== bedModal.original;
  const taken = M.currentPlan().beds.some(
    (bed) => bed.id !== bedModal.editId && bed.name.toLowerCase() === name.toLowerCase(),
  );
  form.elements.bedName.setCustomValidity(taken ? "You already have a bed with that name." : "");
  form.elements.bedName.title = taken ? "You already have a bed with that name." : "";
  $("#bedSubmit").disabled = !name || taken || (bedModal.editId && !changed);
}

function wireBedModal() {
  const form = $("#bedForm");
  const dialog = $("#bedDialog");
  form.addEventListener("input", validateBedForm);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("#bedSubmit").disabled) return;
    const name = form.elements.bedName.value.trim();
    const description = form.elements.description.value.trim();
    if (bedModal.editId) {
      M.updateBed(bedModal.editId, { name, description });
      V.announce(`${name} updated.`);
    } else {
      const bed = M.groupIntoBed(bedModal.keys, name, description);
      ui.selectedBed = bed.id;
      ui.selection = new Set(M.bedCellKeys(bed.id));
      V.announce(`${name} bed created.`);
    }
    dialog.close();
    renderPlanner();
  });
  wireDialogClose(dialog);
}

/* =========================================================
   Profile modal (name and picture)
   ========================================================= */

const profileModal = { avatar: "", original: "" };

function openProfileModal() {
  const form = $("#profileForm");
  const { profile } = M.model.state;
  form.reset();
  form.elements.profileName.value = profile.name;
  profileModal.avatar = profile.avatar;
  profileModal.original = JSON.stringify([profile.name, profile.avatar]);
  const presets = M.model.config.avatars.map((avatar) => avatar.id);
  if (!V.isPhoto(profile.avatar) && !presets.includes(profile.avatar)) {
    profileModal.avatar = M.model.config.profile.avatar;
  }
  const choice = V.isPhoto(profileModal.avatar) ? "upload" : profileModal.avatar;
  form.querySelector(`input[value="${choice}"]`).checked = true;
  $("#profileError").textContent = "";
  updateProfilePreview();
  V.hydrateIcons($("#profileDialog"));
  $("#profileDialog").showModal();
}

function updateProfilePreview() {
  const form = $("#profileForm");
  $("#avatarPreview").src = V.avatarSrc(profileModal.avatar);
  $("#avatarPreview").closest(".avatar-preview").classList.toggle("is-photo", V.isPhoto(profileModal.avatar));
  const name = form.elements.profileName.value.trim();
  const changed = JSON.stringify([name, profileModal.avatar]) !== profileModal.original;
  $("#profileSubmit").disabled = !name || !changed;
}

/** Shrinks an uploaded photo to a small square so it fits in localStorage. */
function resizePhoto(file, size = 160) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That file couldn't be read."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That file isn't an image Sprout can use."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const side = Math.min(img.width, img.height);
        canvas
          .getContext("2d")
          .drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function wireProfileModal() {
  const form = $("#profileForm");
  const dialog = $("#profileDialog");

  form.addEventListener("input", updateProfilePreview);
  form.addEventListener("change", (event) => {
    if (event.target.name !== "avatarChoice" || event.target.value === "upload") return;
    profileModal.avatar = event.target.value;
    updateProfilePreview();
  });
  // Choosing "Upload photo" (by click or keyboard) opens the file picker
  form.querySelector('input[value="upload"]').addEventListener("click", () => $("#avatarFile").click());

  $("#avatarFile").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      $("#profileError").textContent = "Please choose an image file (JPG, PNG, or similar).";
      return;
    }
    try {
      profileModal.avatar = await resizePhoto(file);
      $("#profileError").textContent = "";
      updateProfilePreview();
    } catch (error) {
      $("#profileError").textContent = error.message;
    }
    event.target.value = "";
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("#profileSubmit").disabled) return;
    M.updateProfile({ name: form.elements.profileName.value.trim(), avatar: profileModal.avatar });
    dialog.close();
    V.renderHeader(M.model.state);
    if (!M.save()) $("#profileError").textContent = "Your browser storage is full, so the photo couldn't be saved.";
  });
  wireDialogClose(dialog);
}

start();