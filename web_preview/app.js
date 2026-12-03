import {
  StateCanonicalizer,
  MixtureState,
  CombinationSolver,
  SeedGenerator,
  PuzzleGenerator,
  DiscoveryManager,
  ExperimentManager,
  PuzzleManager,
  SaveManager,
} from "./engine.js";

const SAVE_KEY = "alchemix_savegame_v2";

const state = {
  catalogs: null,
  locale: "ru",
  activeScreen: "main_menu",
  bookTab: "discoveries",
  encTab: "substances",
  labCatFilter: "all",
  ordersTypeFilter: "all",
  selectedGraphNode: "",
  seedDraft: "48291",
  world: null,
  solver: new CombinationSolver(16),
  experimentMgr: new ExperimentManager(),
  discoveryMgr: new DiscoveryManager(),
  puzzleMgr: new PuzzleManager(),
  plannedSequence: [],
  lastRunOutcome: null,
  usageCounts: {},
  synthesizedSamples: [],
  discoveredProperties: {},
  difficulty: {
    adaptive_hints_enabled: true,
    current_level: 1,
  },
  feedback: null,
  flashEnergy: 0,
  animFrameId: null,
};

function esc(raw) {
  return String(raw ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function loadCatalogs() {
  const [worldConfig, propsDoc, ingsDoc, catsDoc, balance, ru, en] = await Promise.all([
    fetch("/data/world_config.json").then((r) => r.json()),
    fetch("/data/properties.json").then((r) => r.json()),
    fetch("/data/ingredients.json").then((r) => r.json()),
    fetch("/data/reaction_categories.json").then((r) => r.json()),
    fetch("/data/balance.json").then((r) => r.json()),
    fetch("/data/i18n/ru.json").then((r) => r.json()),
    fetch("/data/i18n/en.json").then((r) => r.json()),
  ]);

  const propertiesById = {};
  for (const p of propsDoc.properties) propertiesById[p.id] = p;

  const ingredientsById = {};
  const baseIds = [];
  const allIds = [];
  for (const ing of ingsDoc.ingredients) {
    ingredientsById[ing.id] = ing;
    allIds.push(ing.id);
    if (ing.is_base) baseIds.push(ing.id);
  }

  const reactionCategoriesById = {};
  for (const rc of catsDoc.categories) reactionCategoriesById[rc.id] = rc;

  return {
    worldConfig,
    balance,
    propertiesList: propsDoc.properties,
    propertiesById,
    propertyCategories: propsDoc.categories,
    ingredientsList: ingsDoc.ingredients,
    ingredientsById,
    ingredientCategories: ingsDoc.categories || {},
    baseIds,
    allIds,
    reactionCategoriesList: catsDoc.categories,
    reactionCategoriesById,
    i18n: { ru, en },
  };
}

function t(key, params = {}) {
  const table = state.catalogs.i18n[state.locale] || state.catalogs.i18n.ru;
  let str = table[key] ?? state.catalogs.i18n.ru[key] ?? key;
  for (const [k, v] of Object.entries(params)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

function propName(id) {
  const p = state.catalogs.propertiesById[id];
  return p ? p[`name_${state.locale}`] || p.name || id : id;
}

function propDesc(id) {
  const p = state.catalogs.propertiesById[id];
  return p ? p[`description_${state.locale}`] || p.description_ru || "" : "";
}

function ingName(id) {
  const ing = state.catalogs.ingredientsById[id];
  return ing ? ing[`name_${state.locale}`] || ing.name || id : id;
}

function ingDesc(id) {
  const ing = state.catalogs.ingredientsById[id];
  return ing ? ing[`description_${state.locale}`] || ing.description_ru || "" : "";
}

function propCatName(catId) {
  const c = state.catalogs.propertyCategories[catId];
  return c ? c[`name_${state.locale}`] || c.name || catId : catId;
}

function ingCatName(catId) {
  const c = state.catalogs.ingredientCategories[catId];
  return c ? c[`name_${state.locale}`] || c.name || catId : catId;
}

function reactCatName(catId) {
  const c = state.catalogs.reactionCategoriesById[catId];
  return c ? c[`name_${state.locale}`] || c.name || catId : t(`cat_${catId}`);
}

function formatDiagnostic(diag) {
  switch (diag.code) {
    case "target_property_met":
      return t("diag_met", { prop: propName(diag.property) });
    case "property_lost":
      return t("diag_lost", { prop: propName(diag.property) });
    case "target_property_missing":
      return t("diag_missing", { prop: propName(diag.property) });
    case "forbidden_property_present":
      return t("diag_forbidden", { prop: propName(diag.property) });
    case "unwanted_instability":
      return t("diag_instability");
    case "max_operations_exceeded":
      return t("diag_ops_exceeded", { used: diag.used, max: diag.max });
    case "required_category_missing":
      return t("diag_cat_missing", { cat: ingCatName(diag.category) });
    case "puzzle_solved":
      return t("diag_solved");
    default:
      return diag.detail || diag.code;
  }
}

function seedIntrinsicResearch() {
  state.discoveredProperties = {};
  for (const ing of state.catalogs.ingredientsList) {
    for (const pid of ing.properties) {
      if (!state.discoveredProperties[pid]) {
        state.discoveredProperties[pid] = {
          property_id: pid,
          source: "intrinsic",
          first_experiment_id: "",
        };
      }
    }
  }
}

function createNewWorld(seedInput) {
  const { worldConfig, balance, propertiesList, propertiesById, ingredientsList, ingredientsById, baseIds, allIds } =
    state.catalogs;

  state.world = SeedGenerator.generateWorld(
    seedInput,
    worldConfig.generator_version || "2.0.0",
    propertiesList,
    ingredientsList,
    worldConfig,
    balance
  );

  const generatedPuzzles = PuzzleGenerator.generateCampaignPuzzles(
    state.world,
    propertiesById,
    ingredientsById,
    baseIds,
    worldConfig,
    balance
  );

  state.solver.clearCache();
  state.solver.resetCancel();
  state.discoveryMgr.clear();
  state.discoveryMgr.configure(balance.discovery || {});
  state.experimentMgr.resetAll();
  state.experimentMgr.configure(state.world, ingredientsById, worldConfig);
  state.puzzleMgr.configureCampaign(generatedPuzzles, balance.puzzles || {});

  state.usageCounts = {};
  for (const id of allIds) state.usageCounts[id] = 0;
  state.synthesizedSamples = [];
  seedIntrinsicResearch();
  state.plannedSequence = [];
  state.lastRunOutcome = null;
  state.feedback = null;
  state.selectedGraphNode = "";

  persistState();
}

function persistState() {
  if (!state.world) return;
  const payload = SaveManager.buildPayload(
    state.world,
    state.experimentMgr.getExperiments(),
    state.discoveryMgr.serializeAll(),
    {
      usage_counts: state.usageCounts,
      synthesized_samples: state.synthesizedSamples,
    },
    { discovered_properties: state.discoveredProperties },
    state.difficulty,
    {
      adaptive_hints: state.difficulty.adaptive_hints_enabled,
      locale: state.locale,
    },
    state.puzzleMgr.toDict()
  );
  SaveManager.saveAtomicToStorage(localStorage, payload, SAVE_KEY);
}

function restoreFromSaved() {
  const loaded = SaveManager.loadWithBackupRecoveryFromStorage(localStorage, SAVE_KEY);
  if (!loaded.ok) return false;
  const d = loaded.data;
  const { worldConfig, balance, propertiesById, ingredientsById, baseIds } = state.catalogs;

  state.world = d.world;
  if (d.settings?.locale) state.locale = d.settings.locale;
  state.difficulty.adaptive_hints_enabled = d.settings?.adaptive_hints ?? true;

  const generatedPuzzles = PuzzleGenerator.generateCampaignPuzzles(
    state.world,
    propertiesById,
    ingredientsById,
    baseIds,
    worldConfig,
    balance
  );

  state.solver.clearCache();
  state.experimentMgr.resetAll();
  state.experimentMgr.configure(state.world, ingredientsById, worldConfig);
  state.experimentMgr.restoreExperiments(d.experiments || []);
  state.discoveryMgr.configure(balance.discovery || {});
  state.discoveryMgr.restoreFromArray(d.discoveries || []);
  state.puzzleMgr.configureCampaign(generatedPuzzles, balance.puzzles || {});
  state.puzzleMgr.restoreFromDict(d.puzzles || {});

  state.usageCounts = d.inventory?.usage_counts || {};
  state.synthesizedSamples = d.inventory?.synthesized_samples || [];
  seedIntrinsicResearch();
  if (d.research?.discovered_properties) {
    Object.assign(state.discoveredProperties, d.research.discovered_properties);
  }
  state.plannedSequence = [];
  state.lastRunOutcome = null;
  return true;
}

function peekSavedSummary() {
  const loaded = SaveManager.loadWithBackupRecoveryFromStorage(localStorage, SAVE_KEY);
  if (!loaded.ok) return { exists: false };
  const p = loaded.data.progress || {};
  return {
    exists: true,
    seed: loaded.data.world.seed,
    experiments: p.experiments_count || 0,
    discoveries: p.discoveries_count || 0,
    solved: p.solved_puzzles_count || 0,
    totalPuzzles: p.total_puzzles_count || 20,
  };
}

// --- Recipe Sequence Composer Actions ---
function addIngredientToComposer(ingId) {
  const activeOrder = state.puzzleMgr.getActivePlayerView();
  const hardMax = state.catalogs.worldConfig.max_experiment_components || 6;
  const orderMax = activeOrder?.constraints?.max_operations ?? hardMax;
  const limit = Math.min(hardMax, orderMax);
  if (state.plannedSequence.length >= limit) {
    state.feedback = { type: "warn", text: t("err_max_components", { max: limit }) };
    render();
    return;
  }
  state.plannedSequence.push(ingId);
  state.feedback = null;
  render();
}

function removeComposerSlot(idx) {
  state.plannedSequence.splice(idx, 1);
  render();
}

function swapComposerSlots(idxA, idxB) {
  if (
    idxA >= 0 &&
    idxB >= 0 &&
    idxA < state.plannedSequence.length &&
    idxB < state.plannedSequence.length
  ) {
    const tmp = state.plannedSequence[idxA];
    state.plannedSequence[idxA] = state.plannedSequence[idxB];
    state.plannedSequence[idxB] = tmp;
    render();
  }
}

function executePlannedSequence() {
  const minOps = state.catalogs.worldConfig.min_experiment_components || 2;
  if (state.plannedSequence.length < minOps) {
    state.feedback = { type: "warn", text: t("err_min_components", { min: minOps }) };
    render();
    return;
  }

  const baseId = state.plannedSequence[0];
  const tail = state.plannedSequence.slice(1);
  const expRes = state.experimentMgr.runCompleteExperiment(baseId, tail);

  if (!expRes.ok) {
    state.lastRunOutcome = { ok: false, error: expRes.error, orderEvaluation: { diagnostics: [] } };
    state.feedback = { type: "danger", text: t("err_overflow") };
    render();
    return;
  }

  const expRec = expRes.experiment;
  const steps = expRes.steps;

  for (const iid of state.plannedSequence) {
    state.usageCounts[iid] = (state.usageCounts[iid] || 0) + 1;
  }
  const sampleKey = StateCanonicalizer.toKey(expRec.result);
  if (!state.synthesizedSamples.some((s) => s.key === sampleKey)) {
    state.synthesizedSamples.push({
      key: sampleKey,
      properties: expRec.result.slice(),
      first_experiment_id: expRec.id,
    });
  }
  for (const pid of expRec.result) {
    if (!state.discoveredProperties[pid]) {
      state.discoveredProperties[pid] = {
        property_id: pid,
        source: "experiment",
        first_experiment_id: expRec.id,
      };
    }
  }

  const discEvents = state.discoveryMgr.registerExperimentSteps(expRec.id, steps);

  const simForEval = {
    ok: true,
    initial_state: MixtureState.fromProperties(expRec.initial_properties, 0),
    final_state: MixtureState.fromProperties(expRec.result, tail.length),
    steps,
  };
  const orderEval = state.puzzleMgr.evaluateActiveOrderAttempt(
    state.plannedSequence,
    simForEval,
    state.catalogs.ingredientsById,
    state.difficulty.adaptive_hints_enabled
  );

  state.lastRunOutcome = {
    ok: true,
    experiment: expRec,
    steps,
    discoveryEvents: discEvents,
    orderEvaluation: orderEval,
  };
  state.flashEnergy = 1.0;

  if (orderEval.newly_solved) {
    state.feedback = { type: "success", text: t("diag_solved") };
  } else {
    state.feedback = null;
  }

  persistState();
  render();
}

function requestClueOrHint() {
  const unlocked = state.puzzleMgr.unlockNextClue();
  if (unlocked) {
    const txt = unlocked[`text_${state.locale}`] || unlocked.text_ru;
    state.feedback = { type: "gold", text: `💡 ${txt}` };
    persistState();
  } else {
    const active = state.puzzleMgr.getActivePlayerView();
    const firstClue = active?.visible_clues?.[0];
    const txt = firstClue ? firstClue[`text_${state.locale}`] || firstClue.text_ru : t("hint_none");
    state.feedback = { type: "info", text: `💡 ${txt}` };
  }
  render();
}

// --- Rendering ---
function renderChrome() {
  document.getElementById("header-subtitle").textContent = t("app_subtitle");
  const seedPill = document.getElementById("header-seed-pill");
  if (state.world) {
    seedPill.textContent = `Seed: ${state.world.seed} • ${state.puzzleMgr.getSolvedCount()}/${state.puzzleMgr.getTotalCount()} ★`;
  } else {
    seedPill.textContent = "Seed: —";
  }
  document.getElementById("quick-lang-btn").textContent = state.locale.toUpperCase();

  const navItems = [
    ["main_menu", "🏛", "nav_menu"],
    ["laboratory", "⚗", "nav_lab"],
    ["orders", "📜", "nav_orders"],
    ["discovery_book", "📖", "nav_book"],
    ["encyclopedia", "🔮", "nav_encyclopedia"],
    ["reaction_map", "🕸", "nav_map"],
    ["world_info", "🧭", "nav_world"],
    ["settings", "⚙", "nav_settings"],
  ];

  const navEl = document.getElementById("bottom-nav");
  navEl.innerHTML = navItems
    .map(
      ([id, ico, key]) => `
      <button type="button" class="nav-btn ${state.activeScreen === id ? "active" : ""}" data-nav="${id}">
        <span class="nav-ico">${ico}</span>
        <span>${esc(t(key))}</span>
      </button>`
    )
    .join("");

  navEl.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.nav;
      if (!state.world && target !== "main_menu" && target !== "settings") {
        createNewWorld(state.seedDraft || "48291");
      }
      state.activeScreen = target;
      state.feedback = null;
      render();
    });
  });
}

function renderMainMenu(host) {
  const saved = peekSavedSummary();
  const presets = state.catalogs.worldConfig.preset_seeds || ["48291"];

  host.innerHTML = `
    <section class="card card-gold">
      <h1 class="section-title" style="font-size:1.35rem;color:var(--gold)">⚗ ${esc(t("app_title"))}</h1>
      <p class="muted-text">${esc(t("app_subtitle"))}</p>
      <div class="flow">
        <span class="badge">24 ${state.locale === "ru" ? "ингредиента" : "ingredients"}</span>
        <span class="badge">50 ${state.locale === "ru" ? "свойств" : "properties"}</span>
        <span class="badge">20 ${state.locale === "ru" ? "заказов на Seed" : "orders / Seed"}</span>
      </div>
    </section>

    <section class="card">
      ${
        saved.exists
          ? `
        <p class="muted-text" style="color:var(--text)">${esc(
          t("menu_saved_summary", {
            seed: saved.seed,
            exp: saved.experiments,
            disc: saved.discoveries,
            solved: saved.solved,
            total_puzzles: saved.totalPuzzles,
          })
        )}</p>
        <button type="button" class="btn btn-primary" id="btn-continue">${esc(t("menu_continue"))}</button>`
          : `<p class="muted-text">${esc(t("menu_no_save"))}</p>`
      }
    </section>

    <section class="card">
      <h2 class="section-title">${esc(t("menu_seed_label"))}</h2>
      <div class="row">
        <input id="seed-input" class="seed-input" type="text" value="${esc(state.seedDraft)}" placeholder="${esc(t("menu_seed_placeholder"))}" />
        <button type="button" class="btn" id="btn-rand-seed">${esc(t("menu_random_seed"))}</button>
      </div>
      <div class="muted-text">${esc(t("menu_presets"))}</div>
      <div class="flow">
        ${presets
          .map(
            (p) =>
              `<button type="button" class="btn btn-sm" data-preset="${esc(p)}">${esc(p)}</button>`
          )
          .join("")}
      </div>
      <button type="button" class="btn btn-success" id="btn-start-world">${esc(t("menu_create_world"))}</button>
    </section>
  `;

  const seedInput = host.querySelector("#seed-input");
  seedInput.addEventListener("input", () => {
    state.seedDraft = seedInput.value;
  });

  host.querySelector("#btn-rand-seed").addEventListener("click", () => {
    state.seedDraft = `ALX-${Math.floor(10000 + Math.random() * 89999)}`;
    render();
  });

  host.querySelectorAll("[data-preset]").forEach((b) => {
    b.addEventListener("click", () => {
      state.seedDraft = b.dataset.preset;
      render();
    });
  });

  host.querySelector("#btn-start-world").addEventListener("click", () => {
    createNewWorld(state.seedDraft || "48291");
    state.activeScreen = "orders";
    render();
  });

  const contBtn = host.querySelector("#btn-continue");
  if (contBtn) {
    contBtn.addEventListener("click", () => {
      if (restoreFromSaved()) {
        state.activeScreen = "laboratory";
        render();
      }
    });
  }
}

function renderLaboratory(host) {
  const activeOrder = state.puzzleMgr.getActivePlayerView();
  const seq = state.plannedSequence;
  const hardMax = state.catalogs.worldConfig.max_experiment_components || 6;
  const maxOps = activeOrder ? Math.min(hardMax, activeOrder.constraints?.max_operations || hardMax) : hardMax;

  const orderBannerHtml = activeOrder
    ? `
    <section class="card ${activeOrder.solved ? "card-success" : "card-gold"}">
      <div class="row-between">
        <strong style="font-size:0.92rem;color:var(--gold)">${esc(
          activeOrder[`title_${state.locale}`] || activeOrder.title_ru
        )}</strong>
        <button type="button" class="btn btn-sm" id="btn-goto-orders">${esc(t("nav_orders"))} →</button>
      </div>
      <div class="flow">
        ${(activeOrder.goal?.required_properties || [])
          .map(
            (pid) =>
              `<span class="badge" style="border-color:var(--success);color:#86efac">✓ ${esc(propName(pid))}</span>`
          )
          .join("")}
        ${(activeOrder.goal?.forbidden_properties || [])
          .map(
            (pid) =>
              `<span class="badge" style="border-color:var(--danger);color:#fca5a5">✕ ${esc(propName(pid))}</span>`
          )
          .join("")}
        <span class="badge" style="border-color:var(--warn);color:#fcd34d">${esc(t("orders_max_ops"))}: ≤ ${maxOps}</span>
      </div>
    </section>`
    : "";

  const slotsHtml = seq.length
    ? `<div class="composer-slots">
        ${seq
          .map((iid, idx) => {
            const ing = state.catalogs.ingredientsById[iid] || {};
            const stepLabel =
              idx === 0
                ? state.locale === "ru"
                  ? "1 • Основа"
                  : "1 • Base"
                : `${idx + 1}`;
            return `
              <div class="composer-slot">
                <div class="composer-slot-left">
                  <span class="slot-step-num ${idx === 0 ? "slot-step-base" : ""}">${stepLabel}</span>
                  <span>${esc(ing.icon || "•")} <strong>${esc(ingName(iid))}</strong></span>
                </div>
                <div class="composer-slot-actions">
                  <button type="button" class="btn btn-sm" data-up="${idx}" ${idx === 0 ? "disabled" : ""}>▲</button>
                  <button type="button" class="btn btn-sm" data-dn="${idx}" ${idx === seq.length - 1 ? "disabled" : ""}>▼</button>
                  <button type="button" class="btn btn-sm btn-danger" data-rm="${idx}">✕</button>
                </div>
              </div>`;
          })
          .join("")}
      </div>`
    : `<p class="muted-text">${esc(t("lab_empty_crucible"))}</p>`;

  let diagHtml = "";
  if (state.lastRunOutcome) {
    const out = state.lastRunOutcome;
    const ev = out.orderEvaluation || {};
    const stepLines = (out.steps || [])
      .map((st, sIdx) => {
        const trTxt = (st.transitions || [])
          .map(
            (tr) =>
              `${propName(tr.input_property)} + ${ingName(tr.reagent)} → ${propName(tr.output_property)} [${reactCatName(tr.category)}]`
          )
          .join("; ");
        const blkTxt = (st.blocked_rules || [])
          .map(
            (b) =>
              `⚠ ${state.locale === "ru" ? "Катализатор заблокирован примесью" : "Catalyst blocked by"}: ${b.blocked_by.map(propName).join(", ")}`
          )
          .join("; ");
        return `<div class="muted-text" style="font-size:0.78rem"><strong>#${sIdx + 2} (${esc(ingName(st.reagent))}):</strong> ${esc(trTxt || (state.locale === "ru" ? "без трансформаций" : "no reaction"))} ${blkTxt ? `<span style="color:var(--warn)">${esc(blkTxt)}</span>` : ""}</div>`;
      })
      .join("");

    diagHtml = `
      <section class="card ${ev.solved ? "card-success" : "card-accent"}">
        <h3 class="section-title">${esc(t("diag_title"))}</h3>
        ${
          out.ok
            ? `<div class="flow">
                ${(out.experiment.result || [])
                  .map((pid) => {
                    const col = state.catalogs.propertiesById[pid]?.color || "#38bdf8";
                    return `<span class="badge" style="border-color:${col};color:${col}">${esc(state.catalogs.propertiesById[pid]?.symbol || "•")} ${esc(propName(pid))}</span>`;
                  })
                  .join("")}
              </div>`
            : ""
        }
        <div class="diag-list">
          ${(ev.diagnostics || [])
            .map(
              (dg) =>
                `<div class="diag-item diag-${esc(dg.severity || "info")}">${esc(formatDiagnostic(dg))}</div>`
            )
            .join("")}
        </div>
        ${stepLines ? `<div style="border-top:1px solid var(--border);padding-top:8px;display:flex;flex-direction:column;gap:4px">${stepLines}</div>` : ""}
      </section>`;
  }

  const catKeys = ["all", "base", "reagent", "catalyst", "modifier", "rare_component"];
  const filteredIngs = state.catalogs.ingredientsList.filter(
    (ing) => state.labCatFilter === "all" || ing.category === state.labCatFilter
  );

  host.innerHTML = `
    ${orderBannerHtml}

    ${
      state.feedback
        ? `<div class="feedback-banner" style="border-color:var(--${state.feedback.type === "gold" ? "gold" : state.feedback.type === "success" ? "success" : "accent"})">${esc(state.feedback.text)}</div>`
        : ""
    }

    <section class="card">
      <div class="row-between">
        <h2 class="section-title" style="color:var(--accent)">${esc(t("lab_composer_title"))}</h2>
        <span class="badge">${seq.length} / ${maxOps}</span>
      </div>
      <p class="muted-text">${esc(t("lab_composer_hint"))}</p>
      <div class="crucible-wrap">
        <canvas id="crucible-canvas" width="440" height="312"></canvas>
      </div>
      ${slotsHtml}
      <div class="flow">
        <button type="button" class="btn btn-success" id="btn-run-seq" style="flex:1" ${seq.length < 2 ? "disabled" : ""}>▶ ${esc(t("lab_run_sequence"))}</button>
        <button type="button" class="btn" id="btn-clear-seq" ${seq.length === 0 ? "disabled" : ""}>${esc(t("lab_reset"))}</button>
        <button type="button" class="btn btn-gold" id="btn-lab-hint">💡 ${esc(t("lab_hint"))}</button>
      </div>
    </section>

    ${diagHtml}

    <section class="card">
      <h2 class="section-title">${esc(t("lab_ingredients"))} (${filteredIngs.length})</h2>
      <div class="flow">
        ${catKeys
          .map(
            (cid) => `
          <button type="button" class="btn btn-sm ${state.labCatFilter === cid ? "chip-active" : ""}" data-cat="${cid}">
            ${esc(cid === "all" ? t("orders_filter_all") : ingCatName(cid))}
          </button>`
          )
          .join("")}
      </div>
      <div class="ing-grid">
        ${filteredIngs
          .map(
            (ing) => `
          <button type="button" class="btn ing-btn" data-add-ing="${esc(ing.id)}" ${seq.length >= maxOps ? "disabled" : ""}>
            <span class="ing-btn-top">${esc(ing.icon)} ${esc(ingName(ing.id))}</span>
            <span class="ing-btn-cat">${esc(ingCatName(ing.category))}</span>
            <span class="ing-btn-props">${esc(ing.properties.map(propName).join(", "))}</span>
          </button>`
          )
          .join("")}
      </div>
    </section>
  `;

  const gotoBtn = host.querySelector("#btn-goto-orders");
  if (gotoBtn) {
    gotoBtn.addEventListener("click", () => {
      state.activeScreen = "orders";
      render();
    });
  }

  host.querySelectorAll("[data-up]").forEach((b) =>
    b.addEventListener("click", () => {
      const i = Number(b.dataset.up);
      swapComposerSlots(i, i - 1);
    })
  );
  host.querySelectorAll("[data-dn]").forEach((b) =>
    b.addEventListener("click", () => {
      const i = Number(b.dataset.dn);
      swapComposerSlots(i, i + 1);
    })
  );
  host.querySelectorAll("[data-rm]").forEach((b) =>
    b.addEventListener("click", () => removeComposerSlot(Number(b.dataset.rm)))
  );

  host.querySelector("#btn-run-seq").addEventListener("click", executePlannedSequence);
  host.querySelector("#btn-clear-seq").addEventListener("click", () => {
    state.plannedSequence = [];
    render();
  });
  host.querySelector("#btn-lab-hint").addEventListener("click", requestClueOrHint);

  host.querySelectorAll("[data-cat]").forEach((b) =>
    b.addEventListener("click", () => {
      state.labCatFilter = b.dataset.cat;
      render();
    })
  );
  host.querySelectorAll("[data-add-ing]").forEach((b) =>
    b.addEventListener("click", () => addIngredientToComposer(b.dataset.addIng))
  );

  startCrucibleLoop();
}

function renderOrders(host) {
  const active = state.puzzleMgr.getActivePlayerView();
  const allOrders = state.puzzleMgr.getAllPlayerViews();
  const ptypes = ["all", "restoration", "sequence", "constraints", "optimization", "multistage"];
  const filtered = allOrders.filter(
    (o) => state.ordersTypeFilter === "all" || o.type === state.ordersTypeFilter
  );

  const activeHtml = active
    ? `
    <section class="card card-accent">
      <div class="flow">
        <span class="badge" style="border-color:var(--accent);color:var(--accent)">${esc(t("orders_active_badge"))}</span>
        <span class="badge" style="border-color:var(--purple);color:#e9d5ff">${esc(t("ptype_" + active.type))}</span>
        <span class="badge" style="border-color:var(--gold);color:var(--gold)">${esc(t("orders_difficulty", { level: active.difficulty }))}</span>
        ${active.solved ? `<span class="badge" style="border-color:var(--success);color:#86efac">${esc(t("orders_solved_badge"))}</span>` : ""}
      </div>
      <h2 class="section-title">${esc(active[`title_${state.locale}`] || active.title_ru)}</h2>
      <p class="muted-text">${esc(active[`story_${state.locale}`] || active.story_ru)}</p>

      <div class="flow">
        <strong style="font-size:0.82rem">${esc(t("orders_goal_req"))}:</strong>
        ${(active.goal?.required_properties || [])
          .map((p) => `<span class="badge" style="border-color:var(--success);color:#86efac">✓ ${esc(propName(p))}</span>`)
          .join("")}
      </div>

      <div class="flow">
        <strong style="font-size:0.82rem">${esc(t("orders_goal_forb"))}:</strong>
        ${
          (active.goal?.forbidden_properties || []).length
            ? active.goal.forbidden_properties
                .map((p) => `<span class="badge" style="border-color:var(--danger);color:#fca5a5">✕ ${esc(propName(p))}</span>`)
                .join("")
            : `<span class="muted-text" style="font-size:0.8rem">${esc(t("orders_no_forb"))}</span>`
        }
      </div>

      <div class="flow">
        <span class="badge" style="border-color:var(--warn);color:#fcd34d">${esc(t("orders_max_ops"))}: ≤ ${active.constraints?.max_operations || 6}</span>
        ${(active.constraints?.required_categories || [])
          .map((c) => `<span class="badge">${esc(t("orders_req_cats"))}: ${esc(ingCatName(c))}</span>`)
          .join("")}
      </div>

      <h3 class="section-title" style="font-size:0.92rem;color:var(--gold)">
        ${esc(t("orders_clues_title"))} (${active.open_clues_count} / ${active.total_clues_count})
      </h3>
      ${(active.visible_clues || [])
        .map((cl) => `<div class="clue-box">${esc(cl[`text_${state.locale}`] || cl.text_ru)}</div>`)
        .join("")}

      ${
        active.locked_clues_count > 0
          ? `<button type="button" class="btn btn-gold btn-sm" id="btn-unlock-clue">+ ${esc(t("orders_unlock_clue"))} (${active.locked_clues_count})</button>`
          : `<div class="muted-text" style="font-size:0.78rem">${esc(t("orders_all_clues_open"))}</div>`
      }

      ${(active.alchemist_notes || [])
        .map((n) => `<div class="journal-quote">${esc(n[`text_${state.locale}`] || n.text_ru)}</div>`)
        .join("")}

      <button type="button" class="btn btn-primary" id="btn-solve-in-lab">⚗ ${esc(t("lab_title"))}</button>
    </section>`
    : "";

  host.innerHTML = `
    <section class="card card-gold">
      <div class="row-between">
        <h1 class="section-title" style="color:var(--gold)">${esc(t("orders_title"))}</h1>
        <span class="badge" style="border-color:var(--success);color:#86efac">
          ${esc(t("orders_progress", { solved: state.puzzleMgr.getSolvedCount(), total: state.puzzleMgr.getTotalCount() }))}
        </span>
      </div>
      <div class="flow">
        <span class="badge">${esc(t("orders_difficulty", { level: state.puzzleMgr.recommendedDifficulty }))}</span>
      </div>
    </section>

    ${activeHtml}

    <section class="card">
      <div class="flow">
        ${ptypes
          .map(
            (pt) => `
          <button type="button" class="btn btn-sm ${state.ordersTypeFilter === pt ? "chip-active" : ""}" data-ptype="${pt}">
            ${esc(pt === "all" ? t("orders_filter_all") : t("ptype_" + pt))}
          </button>`
          )
          .join("")}
      </div>

      <div style="display:flex;flex-direction:column;gap:8px">
        ${filtered
          .map((ord) => {
            const isAct = active && ord.id === active.id;
            return `
              <div class="composer-slot" style="border-color:${ord.solved ? "var(--success)" : isAct ? "var(--accent)" : "var(--border)"}">
                <div style="display:flex;flex-direction:column;gap:3px">
                  <strong style="font-size:0.86rem">${ord.solved ? "✓ " : ""}${esc(ord[`title_${state.locale}`] || ord.title_ru)}</strong>
                  <span class="muted-text" style="font-size:0.75rem">${esc(t("ptype_" + ord.type))} • ★${ord.difficulty}</span>
                </div>
                <button type="button" class="btn btn-sm ${isAct ? "chip-active" : ""}" data-sel-order="${esc(ord.id)}" ${isAct ? "disabled" : ""}>
                  ${isAct ? "✓" : esc(t("orders_select_btn"))}
                </button>
              </div>`;
          })
          .join("")}
      </div>
    </section>
  `;

  const unlockBtn = host.querySelector("#btn-unlock-clue");
  if (unlockBtn) {
    unlockBtn.addEventListener("click", () => {
      state.puzzleMgr.unlockNextClue();
      persistState();
      render();
    });
  }

  const labBtn = host.querySelector("#btn-solve-in-lab");
  if (labBtn) {
    labBtn.addEventListener("click", () => {
      state.activeScreen = "laboratory";
      render();
    });
  }

  host.querySelectorAll("[data-ptype]").forEach((b) =>
    b.addEventListener("click", () => {
      state.ordersTypeFilter = b.dataset.ptype;
      render();
    })
  );

  host.querySelectorAll("[data-sel-order]").forEach((b) =>
    b.addEventListener("click", () => {
      state.puzzleMgr.setActivePuzzle(b.dataset.selOrder);
      state.plannedSequence = [];
      state.lastRunOutcome = null;
      persistState();
      render();
    })
  );
}

function renderDiscoveryBook(host) {
  const discoveries = state.discoveryMgr.getPublicDiscoveries();
  const experiments = state.experimentMgr.getExperiments().slice().reverse();

  let bodyHtml = "";
  if (state.bookTab === "discoveries") {
    bodyHtml = discoveries.length
      ? discoveries
          .map((d) => {
            const inTxt = d.input_property === "?" ? "?" : propName(d.input_property);
            const catExtra = d.required_property ? ` [+ ${propName(d.required_property)}]` : "";
            return `
              <section class="card">
                <div class="flow">
                  <span class="badge">${esc(t("status_" + d.status))}</span>
                  <span class="badge" style="border-color:var(--purple);color:#e9d5ff">${esc(reactCatName(d.category))}</span>
                </div>
                <strong style="font-size:0.96rem">${esc(inTxt)} + ${esc(ingName(d.reagent))} → ${esc(propName(d.output_property))}${esc(catExtra)}</strong>
                ${d.is_ambiguous ? `<p class="muted-text" style="color:var(--warn)">${esc(t("book_ambiguous_note"))}</p>` : ""}
                <div class="muted-text" style="font-size:0.76rem">Evidence: ${esc(d.evidence.join(", "))}</div>
              </section>`;
          })
          .join("")
      : `<section class="card"><p class="muted-text">${esc(t("book_empty_discoveries"))}</p></section>`;
  } else {
    bodyHtml = experiments.length
      ? experiments
          .map((exp) => {
            const chain = [exp.initial_ingredient, ...exp.sequence].map(ingName).join(" → ");
            return `
              <section class="card">
                <div class="row-between">
                  <strong style="color:var(--gold)">${esc(exp.id)}: ${esc(chain)}</strong>
                  <button type="button" class="btn btn-sm" data-load-exp="${esc(exp.id)}">${esc(t("book_btn_replay"))}</button>
                </div>
                <div class="flow">
                  ${exp.result.map((p) => `<span class="badge">${esc(propName(p))}</span>`).join("")}
                </div>
              </section>`;
          })
          .join("")
      : `<section class="card"><p class="muted-text">${esc(t("book_empty_experiments"))}</p></section>`;
  }

  host.innerHTML = `
    <div class="tabs-row">
      <button type="button" class="btn tab-btn ${state.bookTab === "discoveries" ? "active" : ""}" data-btab="discoveries">
        ${esc(t("book_tab_discoveries"))} (${discoveries.length})
      </button>
      <button type="button" class="btn tab-btn ${state.bookTab === "experiments" ? "active" : ""}" data-btab="experiments">
        ${esc(t("book_tab_experiments"))} (${experiments.length})
      </button>
    </div>
    ${bodyHtml}
  `;

  host.querySelectorAll("[data-btab]").forEach((b) =>
    b.addEventListener("click", () => {
      state.bookTab = b.dataset.btab;
      render();
    })
  );

  host.querySelectorAll("[data-load-exp]").forEach((b) =>
    b.addEventListener("click", () => {
      const exp = state.experimentMgr.getExperimentById(b.dataset.loadExp);
      if (exp) {
        state.plannedSequence = [exp.initial_ingredient, ...exp.sequence];
        state.activeScreen = "laboratory";
        render();
      }
    })
  );
}

function renderEncyclopedia(host) {
  let contentHtml = "";
  if (state.encTab === "substances") {
    contentHtml = state.catalogs.ingredientsList
      .map(
        (ing) => `
        <section class="card">
          <div class="row-between">
            <strong style="font-size:0.96rem">${esc(ing.icon)} ${esc(ingName(ing.id))}</strong>
            <span class="badge" style="border-color:var(--purple);color:#e9d5ff">${esc(ingCatName(ing.category))}</span>
          </div>
          <p class="muted-text">${esc(ingDesc(ing.id))}</p>
          <div class="flow">
            ${ing.properties.map((pid) => `<span class="badge">${esc(propName(pid))}</span>`).join("")}
          </div>
        </section>`
      )
      .join("");
  } else if (state.encTab === "properties") {
    contentHtml = state.catalogs.propertiesList
      .map((p) => {
        const known = Boolean(state.discoveredProperties[p.id]);
        if (!known) {
          return `
            <section class="card" style="opacity:0.68">
              <strong>${esc(t("enc_unknown_prop"))}</strong>
              <p class="muted-text">${esc(t("enc_unknown_desc"))}</p>
            </section>`;
        }
        return `
          <section class="card" style="border-color:${esc(p.color)}">
            <div class="row-between">
              <strong style="color:${esc(p.color)}">${esc(p.symbol)} ${esc(propName(p.id))}</strong>
              <span class="badge">${esc(propCatName(p.category))}</span>
            </div>
            <p class="muted-text">${esc(propDesc(p.id))}</p>
          </section>`;
      })
      .join("");
  } else {
    contentHtml = `
      <section class="card"><p class="muted-text" style="color:var(--text)">${esc(t("enc_guide_body"))}</p></section>
      ${state.catalogs.reactionCategoriesList
        .map(
          (rc) => `
        <section class="card">
          <strong style="color:var(--gold)">${esc(rc[`name_${state.locale}`] || rc.name_ru)}</strong>
          <p class="muted-text">${esc(rc[`description_${state.locale}`] || rc.description_ru)}</p>
        </section>`
        )
        .join("")}
    `;
  }

  host.innerHTML = `
    <div class="tabs-row">
      <button type="button" class="btn tab-btn ${state.encTab === "substances" ? "active" : ""}" data-etab="substances">${esc(t("enc_tab_substances"))} (24)</button>
      <button type="button" class="btn tab-btn ${state.encTab === "properties" ? "active" : ""}" data-etab="properties">${esc(t("enc_tab_properties"))} (50)</button>
      <button type="button" class="btn tab-btn ${state.encTab === "guide" ? "active" : ""}" data-etab="guide">${esc(t("enc_tab_guide"))}</button>
    </div>
    ${contentHtml}
  `;

  host.querySelectorAll("[data-etab]").forEach((b) =>
    b.addEventListener("click", () => {
      state.encTab = b.dataset.etab;
      render();
    })
  );
}

function renderReactionMap(host) {
  const graph = state.discoveryMgr.getReactionGraph();
  const { nodes, edges } = graph;

  let svgHtml = "";
  if (edges.length > 0 && nodes.length > 0) {
    const cx = 280;
    const cy = 180;
    const rad = 132;
    const pos = {};
    nodes.forEach((nid, i) => {
      const ang = (Math.PI * 2 * i) / nodes.length - Math.PI / 2;
      pos[nid] = { x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad };
    });

    const catEdgeColor = (cat) =>
      cat === "order"
        ? "#f59e0b"
        : cat === "catalyst"
          ? "#c084fc"
          : cat === "multistage"
            ? "#fbbf24"
            : "#38bdf8";

    const linesSvg = edges
      .filter((e) => pos[e.source] && pos[e.target])
      .map((e) => {
        const p1 = pos[e.source];
        const p2 = pos[e.target];
        const active =
          !state.selectedGraphNode ||
          e.source === state.selectedGraphNode ||
          e.target === state.selectedGraphNode;
        const col = catEdgeColor(e.category);
        return `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${col}" stroke-width="${active ? 2.6 : 1.1}" stroke-opacity="${active ? 0.9 : 0.22}" marker-end="url(#arrow)" />`;
      })
      .join("");

    const nodesSvg = nodes
      .map((nid) => {
        const p = pos[nid];
        const meta = state.catalogs.propertiesById[nid] || {};
        const col = meta.color || "#38bdf8";
        const isSel = state.selectedGraphNode === nid;
        return `
          <g data-gnode="${esc(nid)}" style="cursor:pointer">
            <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isSel ? 17 : 13}" fill="#111827" stroke="${col}" stroke-width="${isSel ? 3 : 2}" />
            <text x="${p.x.toFixed(1)}" y="${(p.y + 4).toFixed(1)}" text-anchor="middle" fill="${col}" font-size="11" font-weight="700">${esc(meta.symbol || "•")}</text>
            <text x="${p.x.toFixed(1)}" y="${(p.y + 27).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="10">${esc(propName(nid))}</text>
          </g>`;
      })
      .join("");

    svgHtml = `
      <div class="reaction-svg-wrap">
        <svg class="reaction-svg" viewBox="0 0 560 360">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="20" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
            </marker>
          </defs>
          ${linesSvg}
          ${nodesSvg}
        </svg>
      </div>`;
  }

  const shownEdges = state.selectedGraphNode
    ? edges.filter((e) => e.source === state.selectedGraphNode || e.target === state.selectedGraphNode)
    : edges;

  host.innerHTML = `
    <section class="card card-gold">
      <h1 class="section-title" style="color:var(--gold)">${esc(t("map_title"))}</h1>
      <p class="muted-text">${esc(t("map_subtitle"))}</p>
      <div class="flow">
        <span class="badge">${esc(t("map_stats", { nodes: nodes.length, edges: edges.length }))}</span>
        ${state.selectedGraphNode ? `<button type="button" class="btn btn-sm" id="btn-clear-gnode">✕ ${esc(propName(state.selectedGraphNode))}</button>` : ""}
      </div>
    </section>

    ${edges.length === 0 ? `<section class="card"><p class="muted-text">${esc(t("map_empty"))}</p></section>` : svgHtml}

    ${shownEdges
      .map(
        (e) => `
      <section class="card">
        <div class="row-between">
          <strong>${esc(e.source === "?" ? "?" : propName(e.source))} + ${esc(ingName(e.reagent))} → ${esc(propName(e.target))}</strong>
          <span class="badge" style="border-color:var(--purple);color:#e9d5ff">${esc(reactCatName(e.category))}</span>
        </div>
      </section>`
      )
      .join("")}
  `;

  host.querySelectorAll("[data-gnode]").forEach((g) =>
    g.addEventListener("click", () => {
      const id = g.dataset.gnode;
      state.selectedGraphNode = state.selectedGraphNode === id ? "" : id;
      render();
    })
  );
  const clrBtn = host.querySelector("#btn-clear-gnode");
  if (clrBtn) {
    clrBtn.addEventListener("click", () => {
      state.selectedGraphNode = "";
      render();
    });
  }
}

function renderWorldInfo(host) {
  const w = state.world;
  const knownCount = Object.keys(state.discoveredProperties).length;
  const totalProps = state.catalogs.propertiesList.length;
  const complexity = state.solver.evaluateWorldComplexity(
    w,
    state.catalogs.propertiesById,
    state.catalogs.ingredientsById,
    state.catalogs.baseIds,
    state.catalogs.allIds,
    { max_depth: 3, max_states: 3500 }
  );

  host.innerHTML = `
    <section class="card card-gold">
      <h1 class="section-title" style="color:var(--gold)">${esc(t("world_title"))}</h1>
      <div class="muted-text"><strong>${esc(t("world_seed"))}:</strong> ${esc(w.seed)}</div>
      <div class="muted-text"><strong>${esc(t("world_norm_seed"))}:</strong> ${esc(w.normalized_seed)}</div>
      <div class="muted-text"><strong>${esc(t("world_gen_ver"))}:</strong> ${esc(w.generator_version)} • <strong>${esc(t("world_rule_ver"))}:</strong> ${esc(w.ruleset_version)}</div>
      <div class="mono-hash">${esc(w.world_hash)}</div>
    </section>

    <section class="card">
      <h2 class="section-title">${esc(t("world_progress"))}</h2>
      <div class="flow">
        <span class="badge">${esc(t("enc_tab_properties"))}: ${knownCount} / ${totalProps}</span>
        <span class="badge">${esc(t("orders_progress", { solved: state.puzzleMgr.getSolvedCount(), total: state.puzzleMgr.getTotalCount() }))}</span>
      </div>
    </section>

    <section class="card">
      <h2 class="section-title" style="color:var(--purple)">${esc(t("world_solver_check"))}</h2>
      <div class="muted-text">Reachable Properties (≤3 steps): <strong>${complexity.reachable_properties_count} / ${totalProps}</strong></div>
      <div class="muted-text">Unique Mixture States: <strong>${complexity.unique_states_count}</strong></div>
      <div class="muted-text">Avg Synthesis Depth: <strong>${complexity.average_discovery_depth}</strong></div>
    </section>
  `;
}

function renderSettings(host) {
  host.innerHTML = `
    <section class="card">
      <h1 class="section-title">${esc(t("settings_title"))}</h1>
      <label class="row" style="cursor:pointer">
        <input type="checkbox" id="chk-adaptive" ${state.difficulty.adaptive_hints_enabled ? "checked" : ""} />
        <span>${esc(t("settings_adaptive"))}</span>
      </label>
      <p class="muted-text">${esc(t("settings_adaptive_desc"))}</p>
    </section>

    <section class="card">
      <h2 class="section-title">${esc(t("settings_lang"))}</h2>
      <div class="row">
        <button type="button" class="btn ${state.locale === "ru" ? "chip-active" : ""}" data-lang="ru">Русский (RU)</button>
        <button type="button" class="btn ${state.locale === "en" ? "chip-active" : ""}" data-lang="en">English (EN)</button>
      </div>
    </section>
  `;

  host.querySelector("#chk-adaptive").addEventListener("change", (e) => {
    state.difficulty.adaptive_hints_enabled = e.target.checked;
    persistState();
  });
  host.querySelectorAll("[data-lang]").forEach((b) =>
    b.addEventListener("click", () => {
      state.locale = b.dataset.lang;
      persistState();
      render();
    })
  );
}

function startCrucibleLoop() {
  if (state.animFrameId) cancelAnimationFrame(state.animFrameId);
  let phase = 0;

  const draw = () => {
    const canvas = document.getElementById("crucible-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    phase += 0.04;
    if (state.flashEnergy > 0) state.flashEnergy = Math.max(0, state.flashEnergy - 0.03);

    const cx = w / 2;
    const cy = h / 2 + 10;
    const r = 92;

    // Arcane ring
    ctx.beginPath();
    ctx.arc(cx, cy, r + 18, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(251, 191, 36, ${0.24 + state.flashEnergy * 0.5})`;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Flask body
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    const activeProps = state.lastRunOutcome?.experiment?.result || [];
    const fillRatio = activeProps.length ? 0.82 : state.plannedSequence.length / 6;

    if (fillRatio > 0.02) {
      const cols = activeProps.length
        ? activeProps.map((pid) => state.catalogs.propertiesById[pid]?.color || "#38bdf8")
        : state.plannedSequence.map((iid) => {
            const p0 = state.catalogs.ingredientsById[iid]?.properties?.[0];
            return state.catalogs.propertiesById[p0]?.color || "#38bdf8";
          });

      ctx.fillStyle = cols[0] || "#38bdf8";
      ctx.globalAlpha = 0.42 + state.flashEnergy * 0.35;
      ctx.beginPath();
      ctx.arc(cx, cy + (1 - fillRatio) * 18, (r - 8) * (0.45 + 0.5 * fillRatio), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      cols.forEach((c, idx) => {
        const ang = phase + (idx * Math.PI * 2) / Math.max(1, cols.length);
        const mx = cx + Math.cos(ang) * (r * 0.48);
        const my = cy + Math.sin(ang) * (r * 0.34);
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(mx, my, 8, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    state.animFrameId = requestAnimationFrame(draw);
  };
  draw();
}

function render() {
  if (state.animFrameId) {
    cancelAnimationFrame(state.animFrameId);
    state.animFrameId = null;
  }
  renderChrome();
  const host = document.getElementById("screen-container");
  switch (state.activeScreen) {
    case "laboratory":
      renderLaboratory(host);
      break;
    case "orders":
      renderOrders(host);
      break;
    case "discovery_book":
      renderDiscoveryBook(host);
      break;
    case "encyclopedia":
      renderEncyclopedia(host);
      break;
    case "reaction_map":
      renderReactionMap(host);
      break;
    case "world_info":
      renderWorldInfo(host);
      break;
    case "settings":
      renderSettings(host);
      break;
    default:
      renderMainMenu(host);
  }
}

async function init() {
  state.catalogs = await loadCatalogs();
  state.seedDraft = state.catalogs.worldConfig.default_seed || "48291";
  document.getElementById("quick-lang-btn").addEventListener("click", () => {
    state.locale = state.locale === "ru" ? "en" : "ru";
    persistState();
    render();
  });
  render();
}

init();
