/* =========================================================
   VIEW: everything that draws Sprout on the page.
   Functions here read data they are given and update the DOM.
   They never change the model.
   ========================================================= */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Escapes text the user typed before it goes into HTML. */
export function esc(text = "") {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/* ---------- Icons ----------
   Every icon is an SVG file in images/icons/ (crop icons by the designer,
   interface icons from Lucide). They are fetched once at start-up and
   placed inline so they take the color of the text around them. */

const svgCache = new Map();
const FALLBACK_ICON = "plant";

/** Turns an SVG file's text into inline markup sized by CSS and hidden from screen readers. */
function prepareSvg(text) {
  const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.removeAttribute("class");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  return new XMLSerializer().serializeToString(svg);
}

/** Loads every icon in parallel. Resolves with the names that failed, so the app can still start. */
export async function loadIcons(names) {
  const results = await Promise.allSettled(
    names.map(async (name) => {
      const response = await fetch(`images/icons/${name}.svg`);
      if (!response.ok) throw new Error(name);
      svgCache.set(name, prepareSvg(await response.text()));
    }),
  );
  return names.filter((name, i) => results[i].status === "rejected");
}

/** Returns the SVG markup for an icon name, or a seedling if that icon isn't available. */
export function iconSvg(name) {
  return svgCache.get(name) ?? svgCache.get(FALLBACK_ICON) ?? "";
}

/** Fills every <span data-icon="name"> inside root with its SVG. */
export function hydrateIcons(root = document) {
  $$("[data-icon]", root).forEach((el) => {
    if (el.dataset.iconDone === el.dataset.icon) return;
    el.innerHTML = iconSvg(el.dataset.icon);
    el.classList.add("icon");
    el.dataset.iconDone = el.dataset.icon;
  });
}

/** A square icon tile in a crop's own colors. */
export function iconTile(crop, size = "") {
  return `<span class="icon-tile ${size}" style="background:${esc(crop.bgColor)};color:${esc(crop.iconColor)}">${iconSvg(crop.icon)}</span>`;
}

/* ---------- Loading and errors ---------- */

export function showApp() {
  $("#loadingMsg").hidden = true;
  $("#app").setAttribute("aria-busy", "false");
  $$(".app-header, .tabs, #panel-plot").forEach((el) => {
    el.hidden = false;
  });
}

export function showLoadError(message) {
  $("#app").setAttribute("aria-busy", "false");
  $("#loadingMsg").innerHTML = `<strong>Sprout couldn't load its data.</strong> ${esc(message)}.
    If you opened index.html directly, open it with VS Code Live Server or a local web server instead.`;
}

/* ---------- Header ---------- */

let avatarIds = [];
let defaultAvatar = "";

export const isPhoto = (avatar) => String(avatar).startsWith("data:");

/** Builds the picture choices in the profile modal from data.json, before the "Upload photo" option. */
export function renderAvatarOptions(avatars, fallback) {
  avatarIds = avatars.map((avatar) => avatar.id);
  defaultAvatar = fallback;
  const upload = $(".avatar-option--upload");
  upload.insertAdjacentHTML(
    "beforebegin",
    avatars
      .map(
        (avatar) => `
        <label class="avatar-option">
          <input type="radio" name="avatarChoice" value="${avatar.id}" />
          <img src="images/avatars/${avatar.id}.svg" alt="" /><span>${esc(avatar.label)}</span>
        </label>`,
      )
      .join(""),
  );
}

/** An uploaded photo (saved as a data URL) or one of the icons. Unknown values fall back to the default icon. */
export function avatarSrc(avatar) {
  if (isPhoto(avatar)) return avatar;
  const id = avatarIds.includes(avatar) ? avatar : defaultAvatar;
  return `images/avatars/${id}.svg`;
}

export function renderHeader(state) {
  const hour = new Date().getHours();
  const partOfDay = hour < 12 ? "Morning" : hour < 18 ? "Afternoon" : "Evening";
  $("#greeting").textContent = `Good ${partOfDay}, ${state.profile.name}`;
  $("#seasonLabel").textContent = state.currentSeason;
  const img = $("#avatarImg");
  img.src = avatarSrc(state.profile.avatar);
  $("#avatarBtn").classList.toggle("is-photo", isPhoto(state.profile.avatar));
}

/* ---------- Main tabs and empty states ---------- */

export function selectMainTab(tab) {
  $$('.tabs [role="tab"]').forEach((t) => {
    const selected = t === tab;
    t.setAttribute("aria-selected", String(selected));
    t.tabIndex = selected ? 0 : -1;
    $(`#${t.getAttribute("aria-controls")}`).hidden = !selected;
  });
}

function emptyState({ icon, title, body }, tint, extra = "") {
  return `
    <div class="empty-state">
      <div class="empty-icon" style="background:var(--${tint})">${icon}</div>
      <h2>${esc(title)}</h2>
      <p>${esc(body)}</p>
      ${extra}
    </div>`;
}

export function renderComingSoonTabs(emptyStates) {
  ["harvest", "seed", "diary"].forEach((name) => {
    const data = emptyStates[name];
    $(`#panel-${name}`).innerHTML = emptyState({ ...data, icon: iconSvg(data.icon) }, name);
  });
}

/* ---------- Onboarding accordion ---------- */

export function renderAccordion(steps) {
  $("#accordion").innerHTML = steps
    .map(
      (step, i) => `
      <div class="step-card">
        <h3>
          <button class="step-toggle" type="button" id="step-btn-${i}" aria-expanded="${i === 0}" aria-controls="step-body-${i}">
            ${esc(step.title)}
          </button>
        </h3>
        <div class="step-body" id="step-body-${i}" role="region" aria-labelledby="step-btn-${i}" ${i === 0 ? "" : "hidden"}>
          <img class="step-media" src="${esc(step.image)}" alt="${esc(step.alt)}" width="640" height="256" />
          <p>${esc(step.body)}</p>
        </div>
      </div>`,
    )
    .join("");
}

export function openAccordionStep(button) {
  $$(".step-toggle").forEach((b) => {
    const open = b === button;
    b.setAttribute("aria-expanded", String(open));
    $(`#${b.getAttribute("aria-controls")}`).hidden = !open;
  });
}

export function showSidebarView(name) {
  $("#onboardingView").hidden = name !== "onboarding";
  $("#plannerView").hidden = name !== "planner";
  $("#canvasWrap").classList.toggle("is-landing", name === "onboarding");
  $("#board").setAttribute("aria-label", name === "onboarding" ? "Example garden plan" : "Garden canvas");
  $("#board").tabIndex = name === "onboarding" ? -1 : 0;
}

/* ---------- Canvas ---------- */

export function sizeBoard({ rows, cols }, cellPx) {
  const board = $("#board");
  board.style.setProperty("--cell", `${cellPx}px`);
  board.style.width = `${cols * cellPx}px`;
  board.style.height = `${rows * cellPx}px`;
}

/**
 * Draws planted squares and bed outlines.
 * options.selection: Set of selected keys; options.selectedBed: id of a fully selected bed.
 */
export function renderBoard(plan, options = {}) {
  const selection = options.selection ?? new Set();
  const cropsById = Object.fromEntries(plan.crops.map((crop) => [crop.id, crop]));

  $("#boardTiles").innerHTML = Object.entries(plan.cells)
    .map(([key, cell]) => {
      const crop = cropsById[cell.crop];
      if (!crop) return "";
      const [r, c] = key.split("-");
      const selected = selection.has(key) ? " is-selected" : "";
      return `<div class="tile${selected}" data-key="${key}" style="--r:${r};--c:${c};background:${esc(crop.bgColor)};color:${esc(crop.iconColor)}">${iconSvg(crop.icon)}</div>`;
    })
    .join("");

  $("#boardBeds").innerHTML = plan.beds
    .map((bed) => {
      const box = options.bounds(bed.id);
      if (!box) return "";
      const selected = bed.id === options.selectedBed ? " is-selected" : "";
      return `
        <div class="bed-outline${selected}" data-bed="${bed.id}"
          style="--r:${box.top};--c:${box.left};--h:${box.bottom - box.top + 1};--w:${box.right - box.left + 1}">
          <button class="bed-label" type="button" data-bed-label="${bed.id}" tabindex="-1">${esc(bed.name)}</button>
        </div>`;
    })
    .join("");
}

/** Shifts the squares (and beds) being dragged so the user sees where they'll land. */
export function previewDrag(keys, bedIds, dx, dy) {
  const transform = dx || dy ? `translate(${dx}px, ${dy}px)` : "";
  keys.forEach((key) => {
    const tile = $(`.tile[data-key="${key}"]`);
    if (tile) {
      tile.style.transform = transform;
      tile.classList.toggle("is-dragging", Boolean(transform));
    }
  });
  bedIds.forEach((id) => {
    const bed = $(`.bed-outline[data-bed="${id}"]`);
    if (bed) bed.style.transform = transform;
  });
}

export function showMarquee(rect) {
  const marquee = $("#marquee");
  marquee.hidden = !rect;
  if (!rect) return;
  Object.assign(marquee.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
}

export function showCursor(cursor) {
  const el = $("#boardCursor");
  el.hidden = !cursor;
  if (cursor) el.style.cssText = `--r:${cursor.row};--c:${cursor.col}`;
}

export function updateToolbar({ mode, canUndo, canRedo, canGroup, canUngroup }) {
  [
    ["#plantTool", mode === "plant"],
    ["#selectTool", mode === "select"],
  ].forEach(([id, on]) => {
    $(id).classList.toggle("is-active", on);
    $(id).setAttribute("aria-pressed", String(on));
  });
  $("#undoBtn").disabled = !canUndo;
  $("#redoBtn").disabled = !canRedo;
  $("#groupBtn").disabled = !canGroup;
  $("#ungroupBtn").disabled = !canUngroup;
  $("#board").dataset.mode = mode ?? "none";
}

export function announce(message) {
  const el = $("#announcer");
  el.textContent = "";
  window.setTimeout(() => {
    el.textContent = message;
  }, 50);
}

/* ---------- Sidebar: crops and beds ---------- */

export function selectSubtab(name) {
  ["crops", "beds"].forEach((tab) => {
    const selected = tab === name;
    const btn = $(`#subtab-${tab}`);
    btn.setAttribute("aria-selected", String(selected));
    btn.tabIndex = selected ? 0 : -1;
    $(`#${tab}Panel`).hidden = !selected;
  });
}

const detailCell = (label, value, wide = false) =>
  `<div class="detail${wide ? " detail--wide" : ""}"><strong>${label}:</strong> ${esc(value)}</div>`;

export function renderCropList(plan, { activeCropId, expanded, emptyState: copy }) {
  const list = $("#cropList");
  $("#addCropBtn").hidden = plan.crops.length === 0;

  if (!plan.crops.length) {
    list.innerHTML = `<li class="empty-item">${emptyState(
      {
        ...copy,
        icon: `<span class="icon-stack">${iconSvg("wheat")}<span class="icon-badge">${iconSvg("plus")}</span></span>`,
      },
      "plot",
      `<button class="primary-btn" type="button" data-action="add-crop">Add New Crop ${iconSvg("plus")}</button>`,
    )}</li>`;
    return;
  }

  list.innerHTML = plan.crops
    .map((crop) => {
      const isOpen = expanded.has(crop.id);
      const isActive = crop.id === activeCropId;
      const more = isOpen
        ? `${detailCell("Avg. Mature Size", crop.matureSize)}${detailCell("Soil", crop.soil)}
           ${detailCell("Light Requirement", crop.light, true)}${detailCell("Days to Maturity", crop.days, true)}`
        : "";
      const notes = isOpen && crop.notes ? `<p class="card-notes">${esc(crop.notes)}</p>` : "";
      return `
      <li class="crop-card${isActive ? " is-active" : ""}" style="--stroke:${esc(crop.bgColor)}" data-crop="${crop.id}">
        <button class="card-select" type="button" data-action="activate" aria-pressed="${isActive}"
          aria-label="${esc(crop.name)}, ${esc(crop.variety)}. ${isActive ? "Selected for planting" : "Select to plant"}">
          ${iconTile(crop, "icon-tile--lg")}
          <span class="card-titles">
            <span class="card-name">${esc(crop.name)}</span>
            <span class="card-variety">${esc(crop.variety)}</span>
          </span>
        </button>
        <button class="edit-btn" type="button" data-action="edit-crop" aria-label="Edit ${esc(crop.name)}">
          ${iconSvg("pencil")}<span>Edit</span>
        </button>
        <div class="details" id="details-${crop.id}">
          ${detailCell("Spacing", crop.spacing)}${detailCell("Depth", crop.depth)}${more}
        </div>
        ${notes}
        <button class="text-link" type="button" data-action="toggle-card" aria-expanded="${isOpen}" aria-controls="details-${crop.id}">
          ${isOpen ? "Collapse" : "View Full Card"}
        </button>
      </li>`;
    })
    .join("");
}

export function renderBedList(plan, { countsFor, emptyState: copy }) {
  const list = $("#bedList");
  if (!plan.beds.length) {
    list.innerHTML = `<li class="empty-item">${emptyState({ ...copy, icon: iconSvg("group") }, "plot")}</li>`;
    return;
  }
  list.innerHTML = plan.beds
    .map(
      (bed) => `
      <li class="bed-card" data-bed="${bed.id}">
        <div class="bed-card-head">
          <h3>${esc(bed.name)}</h3>
          <button class="edit-btn" type="button" data-action="edit-bed" aria-label="Edit ${esc(bed.name)}">
            ${iconSvg("pencil")}<span>Edit</span>
          </button>
        </div>
        ${bed.description ? `<p class="bed-desc">${esc(bed.description)}</p>` : ""}
        <ul class="bed-crop-list">${bedCropRows(countsFor(bed.id))}</ul>
      </li>`,
    )
    .join("");
}

export function bedCropRows(entries) {
  return entries
    .map(
      ({ crop, count }) => `
      <li class="bed-crop" style="--stroke:${esc(crop.bgColor)}">
        ${iconTile(crop)}
        <span class="card-titles">
          <span class="bed-crop-name">${esc(crop.name)}</span>
          <span class="card-variety">${esc(crop.variety ?? "")}</span>
        </span>
        <span class="count" aria-label="${count} squares">${count}</span>
      </li>`,
    )
    .join("");
}

/* ---------- Crop modal ---------- */

export function renderIconPicker(icons) {
  $("#iconPicker").innerHTML = icons
    .map(
      (icon) => `
      <button type="button" class="icon-option" role="radio" aria-checked="false" data-icon-id="${icon.id}"
        aria-label="${esc(icon.label)}" title="${esc(icon.label)}" tabindex="-1">${iconSvg(icon.id)}</button>`,
    )
    .join("");
}

export function markIcon(iconId) {
  $$("#iconPicker .icon-option").forEach((btn) => {
    const on = btn.dataset.iconId === iconId;
    btn.setAttribute("aria-checked", String(on));
    btn.tabIndex = on ? 0 : -1;
  });
}

export function renderLightOptions(options) {
  $("#lightSelect").innerHTML =
    `<option value="">Select level</option>` + options.map((o) => `<option>${esc(o)}</option>`).join("");
}

export function renderReuseOptions(crops) {
  $("#reuseField").hidden = crops.length === 0;
  $("#reuseSelect").innerHTML =
    `<option value="">Start from scratch</option>` +
    crops
      .map((crop, i) => `<option value="${i}">${esc(crop.name)} (${esc(crop.variety)}) · ${esc(crop.season)}</option>`)
      .join("");
}

export function updateCropPreview({ name, icon, iconColor, bgColor }, isEdit) {
  const tile = $("#cropPreview");
  tile.style.background = bgColor;
  tile.style.color = iconColor;
  tile.innerHTML = iconSvg(icon);
  $("#cropDialogTitle").textContent = name.trim() || (isEdit ? "Edit Crop" : "Add a New Crop");
}

export function showFormStep(step, total, completed) {
  $$("#cropForm .form-step").forEach((fs) => {
    fs.hidden = Number(fs.dataset.step) !== step;
  });
  $$("#stepper button").forEach((btn) => {
    const n = Number(btn.dataset.goto);
    btn.setAttribute("aria-current", n === step ? "step" : "false");
    btn.classList.toggle("is-done", completed.includes(n));
  });
  $("#stepCount").textContent = `Step ${step} of ${total}`;
  $("#stepBack").disabled = step === 1;
  $("#stepNext").disabled = step === total;
}

export function setCropModalMode(isEdit) {
  $("#cropSubmit").innerHTML = isEdit ? "Save Changes" : `Add New Crop ${iconSvg("plus")}`;
  $("#cropCancel").hidden = !isEdit;
  $("#cropDelete").hidden = !isEdit;
}