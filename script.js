/* =========================================================
   Sprout: Garden Plot Plan
   Loads starter data from data.json, then saves the user's
   garden in localStorage so it's still there on return.
   ========================================================= */

const STORAGE_KEY = "sprout-garden-v1";
const ZOOM_STEPS = [24, 32, 40, 52, 64];

let config = null;   // static content from data.json (onboarding copy, empty states, palettes)
let state = null;    // the user's garden (crops, plantings, beds, settings)
let mode = "plant";  // "plant" | "select" | "erase"
let selectedCropId = null;
let selectedCells = new Set();
let pointerDown = false;

/* ---------- Helpers ---------- */
const $ = (sel) => document.querySelector(sel);
const key = (r, c) => `${r}-${c}`;
const parseKey = (k) => k.split("-").map(Number);
const cropById = (id) => state.crops.find((c) => c.id === id);
const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function isDark(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
}

function setStatus(msg) { $("#statusMsg").textContent = msg; }

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { setStatus("Your changes couldn't be saved in this browser."); }
}

/* ---------- Load data ---------- */
async function init() {
  try {
    const res = await fetch("data.json");
    if (!res.ok) throw new Error(res.status);
    config = await res.json();
  } catch (err) {
    document.querySelector(".app").innerHTML =
      `<p class="status">Couldn't load data.json. If you opened this file directly, run it through a local server (for example, VS Code Live Server) or GitHub Pages.</p>`;
    return;
  }

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) { saved = null; }
  state = saved || freshState();

  renderHeader();
  renderOnboarding();
  renderEmptyStates();
  renderColorAndIconOptions();
  setupTabs();
  setupToolbar();
  setupCropForm();
  setupBedDialog();
  setupSidebarButtons();

  showSidebar(state.onboardingDone ? "crops" : "onboarding");
  applyZoom();
  renderAll();
}

function freshState() {
  const plantings = {};
  config.plantings.forEach((p) => { plantings[key(p.row, p.col)] = p.cropId; });
  return {
    userName: config.user.name,
    seasons: config.seasons,
    currentSeason: config.currentSeason,
    grid: { ...config.grid },
    crops: structuredClone(config.crops),
    plantings,
    beds: structuredClone(config.beds),
    onboardingDone: false,
    zoomIndex: 2
  };
}

/* ---------- Header ---------- */
function renderHeader() {
  const hour = new Date().getHours();
  const part = hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";
  $("#greeting").textContent = `Good ${part}, ${state.userName}`;
  $("#seasonLabel").textContent = state.currentSeason;

  const step = (dir) => {
    const i = state.seasons.indexOf(state.currentSeason);
    const next = Math.min(state.seasons.length - 1, Math.max(0, i + dir));
    state.currentSeason = state.seasons[next];
    $("#seasonLabel").textContent = state.currentSeason;
    save();
  };
  $("#prevSeason").addEventListener("click", () => step(-1));
  $("#nextSeason").addEventListener("click", () => step(1));
}

/* ---------- Tabs (with arrow-key support) ---------- */
function setupTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const select = (tab) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") select(tabs[(i + 1) % tabs.length]);
      if (e.key === "ArrowLeft") select(tabs[(i - 1 + tabs.length) % tabs.length]);
    });
  });
}

/* ---------- Empty states ---------- */
function renderEmptyStates() {
  ["harvest", "seed", "diary"].forEach((name) => {
    const data = config.emptyStates[name];
    const icon = document.querySelector(`#tab-${name} svg`).outerHTML;
    $(`#panel-${name}`).innerHTML = `
      <div class="empty-state">
        <div class="empty-inner">
          <div class="empty-icon" style="background: var(--${name})">${icon}</div>
          <h2>${data.title}</h2>
          <p>${data.body}</p>
        </div>
      </div>`;
  });
}

/* ---------- Onboarding accordion ---------- */
function renderOnboarding() {
  const wrap = $("#accordion");
  wrap.innerHTML = "";
  config.onboarding.forEach((step, i) => {
    const div = document.createElement("div");
    div.className = "step";
    div.innerHTML = `
      <button class="step-btn" aria-expanded="${i === 0}" aria-controls="step-${i}">${step.title}</button>
      <div class="step-body" id="step-${i}" ${i === 0 ? "" : "hidden"}>
        <div class="step-media" aria-hidden="true"></div>
        <p>${step.body}</p>
      </div>`;
    wrap.appendChild(div);
  });

  wrap.addEventListener("click", (e) => {
    const btn = e.target.closest(".step-btn");
    if (!btn) return;
    wrap.querySelectorAll(".step-btn").forEach((b) => {
      const open = b === btn;
      b.setAttribute("aria-expanded", open);
      document.getElementById(b.getAttribute("aria-controls")).hidden = !open;
    });
  });
}

function showSidebar(which) {
  $("#onboarding").hidden = which !== "onboarding";
  $("#cropPanel").hidden = which !== "crops";
}

function setupSidebarButtons() {
  $("#startBtn").addEventListener("click", () => {
    state.onboardingDone = true;
    save();
    showSidebar("crops");
  });
  $("#howBtn").addEventListener("click", () => showSidebar("onboarding"));
  $("#resetBtn").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    state = freshState();
    state.onboardingDone = true;
    selectedCropId = null;
    selectedCells.clear();
    save();
    applyZoom();
    renderAll();
    setStatus("Garden reset to the sample plan.");
  });
}

/* ---------- Toolbar: modes, grouping, zoom ---------- */
function setupToolbar() {
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });
  $("#groupBtn").addEventListener("click", openBedDialog);
  $("#clearSelBtn").addEventListener("click", () => { selectedCells.clear(); renderGrid(); });
  $("#zoomIn").addEventListener("click", () => changeZoom(1));
  $("#zoomOut").addEventListener("click", () => changeZoom(-1));
  document.addEventListener("pointerup", () => { pointerDown = false; });
}

function setMode(next) {
  mode = next;
  document.querySelectorAll("[data-mode]").forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle("is-active", on);
    b.setAttribute("aria-pressed", on);
  });
  if (mode !== "select") selectedCells.clear();
  const tips = {
    plant: selectedCropId ? `Planting ${cropById(selectedCropId).name}. Tap or drag across squares.` : "Select a crop card, then tap the grid.",
    select: "Tap planted squares to select them, then choose Group into bed.",
    erase: "Tap or drag across squares to clear them."
  };
  setStatus(tips[mode]);
  renderGrid();
}

function changeZoom(dir) {
  state.zoomIndex = Math.min(ZOOM_STEPS.length - 1, Math.max(0, state.zoomIndex + dir));
  applyZoom();
  save();
}

function applyZoom() {
  const size = ZOOM_STEPS[state.zoomIndex];
  document.documentElement.style.setProperty("--cell", `${size}px`);
  $("#zoomLabel").textContent = `${Math.round((size / ZOOM_STEPS[2]) * 100)}%`;
}

/* ---------- Grid ---------- */
function renderGrid() {
  const grid = $("#grid");
  const { rows, cols } = state.grid;
  grid.style.setProperty("--rows", rows);
  grid.style.setProperty("--cols", cols);

  // Build the squares once, then update them in place (keeps drag-painting smooth)
  if (grid.querySelectorAll(".cell").length !== rows * cols) {
    grid.innerHTML = "";
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = document.createElement("button");
        cell.className = "cell";
        cell.dataset.key = key(r, c);
        cell.style.gridRow = r + 1;
        cell.style.gridColumn = c + 1;
        grid.appendChild(cell);
      }
    }
  }

  grid.querySelectorAll(".cell").forEach((cell) => {
    const k = cell.dataset.key;
    const [r, c] = parseKey(k);
    const crop = cropById(state.plantings[k]);
    cell.classList.toggle("is-planted", !!crop);
    cell.classList.toggle("is-selected", selectedCells.has(k));
    cell.style.background = crop ? crop.color : "";
    cell.textContent = crop ? crop.icon : "";
    cell.setAttribute("aria-label", `Row ${r + 1}, column ${c + 1}: ${crop ? crop.name : "empty"}`);
  });

  // Bed outlines sit on top of the cells, sized to each bed's bounding box
  grid.querySelectorAll(".bed-outline").forEach((el) => el.remove());
  state.beds.forEach((bed) => {
    if (!bed.cells.length) return;
    const coords = bed.cells.map(parseKey);
    const rs = coords.map((p) => p[0]), cs = coords.map((p) => p[1]);
    const outline = document.createElement("div");
    outline.className = "bed-outline";
    outline.style.gridRow = `${Math.min(...rs) + 1} / ${Math.max(...rs) + 2}`;
    outline.style.gridColumn = `${Math.min(...cs) + 1} / ${Math.max(...cs) + 2}`;
    outline.innerHTML = `<span class="bed-label"></span>`;
    outline.querySelector(".bed-label").textContent = bed.name;
    grid.appendChild(outline);
  });

  $("#groupBtn").disabled = selectedCells.size === 0;
  $("#clearSelBtn").disabled = selectedCells.size === 0;
}

function handleCell(k) {
  if (mode === "plant") {
    if (!selectedCropId) { setStatus("Select a crop card first, then tap the grid."); return; }
    if (state.plantings[k] === selectedCropId && !pointerDown) {
      delete state.plantings[k];          // tapping the same crop again clears the square
      removeFromBeds(k);
    } else {
      state.plantings[k] = selectedCropId;
    }
  } else if (mode === "erase") {
    delete state.plantings[k];
    removeFromBeds(k);
  } else if (mode === "select") {
    if (!state.plantings[k]) { setStatus("Only planted squares can be grouped into a bed."); return; }
    selectedCells.has(k) ? selectedCells.delete(k) : selectedCells.add(k);
    setStatus(`${selectedCells.size} square${selectedCells.size === 1 ? "" : "s"} selected.`);
  }
  save();
  renderGrid();
  renderCropList();
  renderBedList();
}

function setupGridEvents() {
  const grid = $("#grid");
  // Tap or click a square (pointer), then drag with a mouse to paint more squares
  grid.addEventListener("pointerdown", (e) => {
    const cell = e.target.closest(".cell");
    if (!cell || e.button > 0) return;
    e.preventDefault();
    handleCell(cell.dataset.key);
    if (e.pointerType === "mouse") pointerDown = true;
  });
  grid.addEventListener("pointerover", (e) => {
    if (!pointerDown || mode === "select") return;
    const cell = e.target.closest(".cell");
    if (cell) handleCell(cell.dataset.key);
  });
  // Keyboard: Enter or Space on a focused square (click events with detail 0)
  grid.addEventListener("click", (e) => {
    const cell = e.target.closest(".cell");
    if (cell && e.detail === 0) {
      handleCell(cell.dataset.key);
      grid.querySelector(`[data-key="${cell.dataset.key}"]`)?.focus();
    }
  });
}

function removeFromBeds(k) {
  state.beds.forEach((b) => { b.cells = b.cells.filter((x) => x !== k); });
  state.beds = state.beds.filter((b) => b.cells.length > 0);
}

/* ---------- Crop cards ---------- */
function renderCropList() {
  const list = $("#cropList");
  list.innerHTML = "";
  const counts = {};
  Object.values(state.plantings).forEach((id) => { counts[id] = (counts[id] || 0) + 1; });

  if (!state.crops.length) {
    list.innerHTML = `<li class="crop-meta">No crops yet. Add your first crop below.</li>`;
    return;
  }

  state.crops.forEach((crop) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.className = "crop-card";
    btn.setAttribute("aria-pressed", crop.id === selectedCropId);
    btn.innerHTML = `
      <span class="crop-swatch" style="background:${crop.color}">${crop.icon}</span>
      <span>
        <span class="crop-name"></span>
        <span class="crop-meta"></span>
      </span>
      <span class="crop-count">${counts[crop.id] || 0} sq</span>`;
    btn.querySelector(".crop-name").textContent = crop.name;
    btn.querySelector(".crop-meta").textContent =
      [crop.variety, crop.spacing ? `${crop.spacing}" apart` : "", crop.sun].filter(Boolean).join(" · ");

    btn.addEventListener("click", () => {
      selectedCropId = selectedCropId === crop.id ? null : crop.id;
      setMode("plant");
      renderCropList();
    });
    li.appendChild(btn);
    list.appendChild(li);
  });
}

/* ---------- Add-crop form with validation ---------- */
let chosenColor = null;
let chosenIcon = null;

function renderColorAndIconOptions() {
  const makeRadioGroup = (container, items, isColor, onPick) => {
    container.setAttribute("role", "radiogroup");
    items.forEach((item, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = isColor ? "swatch" : "icon-opt";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", i === 0);
      b.setAttribute("aria-label", isColor ? `Color ${item}` : `Icon ${item}`);
      if (isColor) b.style.background = item; else b.textContent = item;
      b.addEventListener("click", () => {
        container.querySelectorAll("[role=radio]").forEach((x) => x.setAttribute("aria-checked", x === b));
        onPick(item);
      });
      container.appendChild(b);
    });
    onPick(items[0]);
  };
  makeRadioGroup($("#colorOptions"), config.colors, true, (v) => { chosenColor = v; });
  makeRadioGroup($("#iconOptions"), config.icons, false, (v) => { chosenIcon = v; });
}

function setupCropForm() {
  const form = $("#cropForm");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const name = data.get("name").trim();
    const spacing = data.get("spacing");
    const days = data.get("days");
    const err = $("#formError");
    const nameInput = form.elements.name;

    // Validation
    let message = "";
    if (!name) message = "Please give your crop a name.";
    else if (state.crops.some((c) => c.name.toLowerCase() === name.toLowerCase() &&
             c.variety.toLowerCase() === data.get("variety").trim().toLowerCase()))
      message = "You already have a card for that crop and variety.";
    else if (spacing && (spacing < 1 || spacing > 72)) message = "Spacing should be between 1 and 72 inches.";
    else if (days && (days < 1 || days > 365)) message = "Days to maturity should be between 1 and 365.";

    nameInput.setAttribute("aria-invalid", !name);
    err.textContent = message;
    if (message) return;

    const crop = {
      id: newId("c"),
      name,
      variety: data.get("variety").trim(),
      color: chosenColor,
      icon: chosenIcon,
      spacing: spacing ? Number(spacing) : null,
      sun: data.get("sun"),
      days: days ? Number(days) : null
    };
    state.crops.push(crop);
    selectedCropId = crop.id;
    save();
    form.reset();
    $("#cropFormWrap").open = false;
    setMode("plant");
    renderCropList();
    setStatus(`${crop.name} card created and selected. Tap the grid to plant it.`);
  });
}

/* ---------- Beds ---------- */
function renderBedList() {
  const list = $("#bedList");
  list.innerHTML = "";
  if (!state.beds.length) {
    list.innerHTML = `<li class="crop-meta">No beds yet. Use Select to group crops.</li>`;
    return;
  }
  state.beds.forEach((bed) => {
    const li = document.createElement("li");
    li.className = "bed-item";
    li.innerHTML = `<span></span><button class="link-btn">Ungroup</button>`;
    li.querySelector("span").textContent = `${bed.name} (${bed.cells.length} sq)`;
    li.querySelector("button").addEventListener("click", () => {
      state.beds = state.beds.filter((b) => b.id !== bed.id);
      save();
      renderGrid();
      renderBedList();
      setStatus(`${bed.name} ungrouped. Your crops are still planted.`);
    });
    list.appendChild(li);
  });
}

function openBedDialog() {
  if (!selectedCells.size) return;
  $("#bedName").value = "";
  $("#bedError").textContent = "";
  $("#bedDialog").showModal();
  $("#bedName").focus();
}

function setupBedDialog() {
  const dialog = $("#bedDialog");
  $("#bedCancel").addEventListener("click", () => dialog.close());
  $("#bedForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#bedName").value.trim();
    if (!name) { $("#bedError").textContent = "Please name your bed."; return; }
    if (state.beds.some((b) => b.name.toLowerCase() === name.toLowerCase())) {
      $("#bedError").textContent = "You already have a bed with that name."; return;
    }
    // A square can only belong to one bed
    selectedCells.forEach((k) => removeFromBeds(k));
    state.beds.push({ id: newId("b"), name, cells: [...selectedCells] });
    selectedCells.clear();
    save();
    dialog.close();
    renderGrid();
    renderBedList();
    setStatus(`"${name}" bed created.`);
  });
}

/* ---------- Render everything ---------- */
function renderAll() {
  renderGrid();
  renderCropList();
  renderBedList();
}

document.addEventListener("DOMContentLoaded", () => {
  setupGridEvents();
  init();
});
