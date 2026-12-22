/* =========================================================
   MODEL: Sprout's data and the rules for changing it.
   No DOM code lives here. The view reads from it and the
   controller calls its functions when the user acts.
   ========================================================= */

const STORAGE_KEY = "sprout-v2";
const SEASON_NAMES = ["Spring", "Summer", "Fall", "Winter"];
const HISTORY_LIMIT = 50;

export const model = {
  config: null, // static content from data/data.json
  state: null, // the user's saved data
  undoStack: [],
  redoStack: [],
};

/* ---------- Loading and saving ---------- */

export async function loadModel() {
  const response = await fetch("data/data.json");
  if (!response.ok) {
    throw new Error(`data.json could not be loaded (status ${response.status})`);
  }
  model.config = await response.json();
  model.state = readSavedState() ?? createFreshState();
}

function readSavedState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function createFreshState() {
  return {
    profile: { ...model.config.profile },
    onboardingDone: false,
    currentSeason: model.config.startSeason,
    zoom: 1,
    seasons: {},
  };
}

/** Saves everything to localStorage. Returns false if the browser refuses (for example, storage is full). */
export function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(model.state));
    return true;
  } catch {
    return false;
  }
}

/* ---------- Grid keys ---------- */

export const toKey = (row, col) => `${row}-${col}`;
export const fromKey = (key) => key.split("-").map(Number);

export function isInsideGrid(row, col) {
  const { rows, cols } = model.config.grid;
  return row >= 0 && row < rows && col >= 0 && col < cols;
}

/* ---------- Seasons ---------- */

/** Returns the season label before (dir = -1) or after (dir = 1) the given one, e.g. "Spring 2027" -> "Summer 2027". */
export function shiftSeasonLabel(label, dir) {
  const [name, yearText] = label.split(" ");
  let index = SEASON_NAMES.indexOf(name) + dir;
  let year = Number(yearText);
  if (index < 0) {
    index = SEASON_NAMES.length - 1;
    year -= 1;
  } else if (index >= SEASON_NAMES.length) {
    index = 0;
    year += 1;
  }
  return `${SEASON_NAMES[index]} ${year}`;
}

/** The plan for the season currently on screen. A season the user has never visited starts blank. */
export function currentPlan() {
  const { seasons, currentSeason } = model.state;
  if (!seasons[currentSeason]) {
    seasons[currentSeason] = { crops: [], cells: {}, beds: [] };
  }
  return seasons[currentSeason];
}

export function changeSeason(dir) {
  model.state.currentSeason = shiftSeasonLabel(model.state.currentSeason, dir);
  model.undoStack = [];
  model.redoStack = [];
  save();
}

/* ---------- Undo / redo ---------- */

/** Call before any change the user should be able to undo. */
export function checkpoint() {
  model.undoStack.push(JSON.stringify(currentPlan()));
  if (model.undoStack.length > HISTORY_LIMIT) model.undoStack.shift();
  model.redoStack = [];
}

/* A paint stroke (press, drag across squares, release) counts as one undo step. */
let strokeStart = null;

export function beginStroke() {
  strokeStart = JSON.stringify(currentPlan());
}

export function endStroke() {
  if (strokeStart && strokeStart !== JSON.stringify(currentPlan())) {
    model.undoStack.push(strokeStart);
    if (model.undoStack.length > HISTORY_LIMIT) model.undoStack.shift();
    model.redoStack = [];
  }
  strokeStart = null;
}

function restorePlan(json) {
  model.state.seasons[model.state.currentSeason] = JSON.parse(json);
  save();
}

export function undo() {
  if (!model.undoStack.length) return false;
  model.redoStack.push(JSON.stringify(currentPlan()));
  restorePlan(model.undoStack.pop());
  return true;
}

export function redo() {
  if (!model.redoStack.length) return false;
  model.undoStack.push(JSON.stringify(currentPlan()));
  restorePlan(model.redoStack.pop());
  return true;
}

/* ---------- Crops ---------- */

const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const getCrop = (id) => currentPlan().crops.find((crop) => crop.id === id);

export function addCrop(fields) {
  checkpoint();
  const crop = { id: newId("c"), ...fields };
  currentPlan().crops.push(crop);
  save();
  return crop;
}

export function updateCrop(id, fields) {
  checkpoint();
  Object.assign(getCrop(id), fields);
  save();
}

export function deleteCrop(id) {
  checkpoint();
  const plan = currentPlan();
  plan.crops = plan.crops.filter((crop) => crop.id !== id);
  Object.keys(plan.cells)
    .filter((key) => plan.cells[key].crop === id)
    .forEach((key) => delete plan.cells[key]);
  removeEmptyBeds();
  save();
}

/** Crops saved in every season except the current one, without duplicates, for the "reuse a crop" dropdown. */
export function cropsFromOtherSeasons() {
  const seen = new Set();
  return Object.entries(model.state.seasons)
    .filter(([label]) => label !== model.state.currentSeason)
    .flatMap(([label, plan]) => plan.crops.map((crop) => ({ ...crop, season: label })))
    .filter((crop) => {
      const id = `${crop.name}|${crop.variety}`.toLowerCase();
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

/* ---------- Planting and moving squares ---------- */

/** Plants a crop in one square. Returns true if anything changed. */
export function plantCell(key, cropId) {
  const cells = currentPlan().cells;
  if (cells[key]?.crop === cropId) return false;
  cells[key] = { crop: cropId, bed: cells[key]?.bed ?? null };
  save();
  return true;
}

export function deleteCells(keys) {
  if (!keys.length) return;
  checkpoint();
  const cells = currentPlan().cells;
  keys.forEach((key) => delete cells[key]);
  removeEmptyBeds();
  save();
}

/**
 * Moves a set of squares by (dRow, dCol). Any planted square in the way
 * swaps into the space the moving squares left behind.
 * Returns the new keys, or null if the move would leave the grid.
 */
export function moveCells(keys, dRow, dCol) {
  const coords = keys.map(fromKey);
  if (coords.some(([r, c]) => !isInsideGrid(r + dRow, c + dCol))) return null;
  if (dRow === 0 && dCol === 0) return keys;

  checkpoint();
  const cells = currentPlan().cells;
  const sources = new Set(keys);
  const targets = coords.map(([r, c]) => toKey(r + dRow, c + dCol));
  const targetSet = new Set(targets);

  const moving = keys.map((key) => cells[key]);
  const vacated = keys.filter((key) => !targetSet.has(key));
  const displaced = targets.filter((key) => !sources.has(key) && cells[key]).map((key) => cells[key]);

  keys.forEach((key) => delete cells[key]);
  targets.forEach((key, i) => {
    cells[key] = moving[i];
  });
  displaced.forEach((content, i) => {
    cells[vacated[i]] = content;
  });

  save();
  return targets;
}

/* ---------- Beds ---------- */

export const getBed = (id) => currentPlan().beds.find((bed) => bed.id === id);

export function bedCellKeys(bedId) {
  const cells = currentPlan().cells;
  return Object.keys(cells).filter((key) => cells[key].bed === bedId);
}

export function groupIntoBed(keys, name, description) {
  checkpoint();
  const plan = currentPlan();
  const bed = { id: newId("b"), name, description };
  plan.beds.push(bed);
  keys.forEach((key) => {
    if (plan.cells[key]) plan.cells[key].bed = bed.id;
  });
  removeEmptyBeds();
  save();
  return bed;
}

export function updateBed(id, fields) {
  checkpoint();
  Object.assign(getBed(id), fields);
  save();
}

export function ungroupBed(id) {
  checkpoint();
  const plan = currentPlan();
  bedCellKeys(id).forEach((key) => {
    plan.cells[key].bed = null;
  });
  plan.beds = plan.beds.filter((bed) => bed.id !== id);
  save();
}

function removeEmptyBeds() {
  const plan = currentPlan();
  const used = new Set(Object.values(plan.cells).map((cell) => cell.bed));
  plan.beds = plan.beds.filter((bed) => used.has(bed.id));
}

/** The smallest rectangle that holds every square of a bed: { top, left, bottom, right }. */
export function bedBounds(bedId, cells = currentPlan().cells) {
  const coords = Object.keys(cells)
    .filter((key) => cells[key].bed === bedId)
    .map(fromKey);
  if (!coords.length) return null;
  return coords.reduce(
    (box, [r, c]) => ({
      top: Math.min(box.top, r),
      left: Math.min(box.left, c),
      bottom: Math.max(box.bottom, r),
      right: Math.max(box.right, c),
    }),
    { top: Infinity, left: Infinity, bottom: -Infinity, right: -Infinity },
  );
}

/** Counts how many squares each crop fills within the given keys: [{ crop, count }]. */
export function countCrops(keys, plan = currentPlan()) {
  const counts = keys.reduce((totals, key) => {
    const cropId = plan.cells[key]?.crop;
    if (cropId) totals[cropId] = (totals[cropId] ?? 0) + 1;
    return totals;
  }, {});
  return Object.entries(counts)
    .map(([id, count]) => ({ crop: plan.crops.find((crop) => crop.id === id), count }))
    .filter((entry) => entry.crop);
}

/* ---------- Profile and settings ---------- */

export function updateProfile(fields) {
  Object.assign(model.state.profile, fields);
  save();
}

export function finishOnboarding() {
  model.state.onboardingDone = true;
  save();
}

/** Sets the zoom level. minAllowed lets the view keep the grid at least as big as its frame. */
export function setZoom(value, minAllowed = 0) {
  const { min, max } = model.config.zoom;
  const floor = Math.max(min, Math.ceil(minAllowed * 100) / 100);
  model.state.zoom = Math.min(max, Math.max(floor, Math.round(value * 100) / 100));
  save();
  return model.state.zoom;
}

/* ---------- Landing demo ---------- */

/** Builds the sample garden shown on the landing screen from data.json. */
export function demoPlan() {
  const { crops, beds, blocks } = model.config.demo;
  const cells = {};
  blocks.forEach((block) => {
    for (let r = block.row; r < block.row + block.rows; r += 1) {
      for (let c = block.col; c < block.col + block.cols; c += 1) {
        cells[toKey(r, c)] = { crop: block.crop, bed: block.bed };
      }
    }
  });
  return { crops, beds, cells };
}