import {
  DeterministicRng,
  StateCanonicalizer,
  MixtureState,
  RuleEngine,
  CombinationSolver,
  WorldValidator,
  SeedGenerator,
  DiscoveryManager,
  ExperimentManager,
  SaveManager,
} from "./engine.js";

const SAVE_KEY = "alchemix_savegame_v1";

const state = {
  catalogs: null,
  locale: "ru",
  activeScreen: "main_menu",
  bookTab: "discoveries",
  encTab: "substances",
  seedDraft: "48291",
  world: null,
  solver: new CombinationSolver(16),
  experimentMgr: new ExperimentManager(),
  discoveryMgr: new DiscoveryManager(),
  usageCounts: {},
  synthesizedSamples: [],
  discoveredProperties: {},
  difficulty: {
    adaptive_hints_enabled: true,
    current_level: 0,
    experiments_since_discovery: 0,
    failed_hypotheses_count: 0,
    hints_used_count: 0,
    last_discovery_unix: 0,
    cooldown_remaining: 0,
  },
  lastStepReport: null,
  feedback: null,
  flashEnergy: 0,
  animFrameId: null,
};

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
  if (!p) return id;
  return p[`name_${state.locale}`] || p.name || id;
}

function propDesc(id) {
  const p = state.catalogs.propertiesById[id];
  if (!p) return "";
  return p[`description_${state.locale}`] || p.description_ru || "";
}

function ingName(id) {
  const ing = state.catalogs.ingredientsById[id];
  if (!ing) return id;
  return ing[`name_${state.locale}`] || ing.name || id;
}

function ingDesc(id) {
  const ing = state.catalogs.ingredientsById[id];
  if (!ing) return "";
  return ing[`description_${state.locale}`] || ing.description_ru || "";
}

function propCatName(catId) {
  const c = state.catalogs.propertyCategories[catId];
  if (!c) return catId;
  return c[`name_${state.locale}`] || c.name || catId;
}

function reactCatName(catId) {
  const c = state.catalogs.reactionCategoriesById[catId];
  if (!c) return t(`cat_${catId}`);
  return c[`name_${state.locale}`] || c.name || catId;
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
  const { worldConfig, balance, propertiesList, ingredientsList, ingredientsById, allIds } =
    state.catalogs;

  state.world = SeedGenerator.generateWorld(
    seedInput,
    worldConfig.generator_version,
    propertiesList,
    ingredientsList,
    worldConfig,
    balance
  );
  state.seedDraft = state.world.seed;
  state.solver.clearCache();
  state.solver.resetCancel();
  state.discoveryMgr.configure(balance.discovery);
  state.discoveryMgr.clear();
  state.experimentMgr.resetAll();
  state.experimentMgr.configure(state.world, ingredientsById, worldConfig);

  state.usageCounts = {};
  for (const id of allIds) state.usageCounts[id] = 0;
  state.synthesizedSamples = [];
  seedIntrinsicResearch();

  state.difficulty = {
    adaptive_hints_enabled: state.difficulty.adaptive_hints_enabled,
    current_level: 0,
    experiments_since_discovery: 0,
    failed_hypotheses_count: 0,
    hints_used_count: 0,
    last_discovery_unix: Math.floor(Date.now() / 1000),
    cooldown_remaining: 0,
  };
  state.lastStepReport = null;
  state.feedback = null;
  saveProgress();
}

function saveProgress() {
  if (!state.world) return { ok: false };
  const payload = SaveManager.buildPayload(
    state.world,
    state.experimentMgr.getExperiments(),
    state.discoveryMgr.serializeAll(),
    { usage_counts: { ...state.usageCounts }, synthesized_samples: structuredClone(state.synthesizedSamples) },
    structuredClone(state.discoveredProperties),
    { ...state.difficulty },
    { adaptive_hints: state.difficulty.adaptive_hints_enabled, locale: state.locale }
  );
  return SaveManager.saveAtomicToStorage(window.localStorage, payload, SAVE_KEY);
}

function loadSavedWorld() {
  const loaded = SaveManager.loadWithBackupRecoveryFromStorage(window.localStorage, SAVE_KEY);
  if (!loaded.ok) return loaded;
  const data = loaded.data;
  const { worldConfig, balance, propertiesList, ingredientsList, ingredientsById } = state.catalogs;

  if (Array.isArray(data.world?.rules) && data.world.rules.length > 0) {
    state.world = structuredClone(data.world);
  } else {
    state.world = SeedGenerator.generateWorld(
      data.world.seed,
      data.world.generator_version,
      propertiesList,
      ingredientsList,
      worldConfig,
      balance
    );
  }
  state.seedDraft = state.world.seed;
  state.locale = data.settings?.locale || state.locale;
  state.solver.clearCache();
  state.experimentMgr.resetAll();
  state.experimentMgr.configure(state.world, ingredientsById, worldConfig);
  state.experimentMgr.restoreExperiments(data.experiments || []);
  state.discoveryMgr.configure(balance.discovery);
  state.discoveryMgr.restoreFromArray(data.discoveries || []);
  state.usageCounts = { ...(data.inventory?.usage_counts || {}) };
  state.synthesizedSamples = structuredClone(data.inventory?.synthesized_samples || []);
  seedIntrinsicResearch();
  Object.assign(state.discoveredProperties, structuredClone(data.research || {}));
  Object.assign(state.difficulty, data.difficulty || {});
  state.difficulty.adaptive_hints_enabled = Boolean(data.settings?.adaptive_hints ?? true);
  state.lastStepReport = null;
  state.feedback = loaded.recovered_from_backup
    ? {
        color: "#f59e0b",
        text:
          state.locale === "ru"
            ? "Основное сохранение было повреждено — прогресс восстановлен из резервной копии!"
            : "Primary save was corrupted — progress automatically restored from backup!",
      }
    : null;
  return loaded;
}

function generateHint(explicitRequest = true) {
  const diffBal = state.catalogs.balance.difficulty;
  const maxLvl = diffBal.max_hint_level ?? 4;

  if (!state.difficulty.adaptive_hints_enabled && !explicitRequest) {
    return { available: false, level: 0, text: t("hint_disabled") };
  }

  let level = state.difficulty.current_level;
  if (explicitRequest) {
    level = Math.min(maxLvl, Math.max(1, level + 1));
    state.difficulty.current_level = level;
  }
  if (level <= 0) {
    return { available: false, level: 0, text: t("hint_level_0") };
  }

  const knownProps = Object.keys(state.discoveredProperties);
  let candidateRule = state.world.rules.find(
    (r) =>
      !state.discoveryMgr.isRuleKnownOrObserved(r.input_property, r.reagent) &&
      knownProps.includes(r.input_property) &&
      (!r.required_property || knownProps.includes(r.required_property))
  );
  if (!candidateRule) {
    candidateRule = state.world.rules.find(
      (r) => !state.discoveryMgr.isRuleKnownOrObserved(r.input_property, r.reagent)
    );
  }
  if (!candidateRule) {
    return {
      available: true,
      level,
      text:
        state.locale === "ru"
          ? "Все правила этого мира уже открыты!"
          : "All rules in this world have been discovered!",
    };
  }

  state.difficulty.hints_used_count++;
  const inProp = candidateRule.input_property;
  const reagent = candidateRule.reagent;
  const outProp = candidateRule.output_property;
  const inCat = state.catalogs.propertiesById[inProp]?.category || "matter";
  const outCat = state.catalogs.propertiesById[outProp]?.category || "energy";
  const isRu = state.locale === "ru";
  let text = "";

  if (level === 1) {
    text = isRu
      ? `Уровень 1 • Категория: изучите вещества со свойствами категории «${propCatName(inCat)}» — там скрыта неоткрытая реакция.`
      : `Level 1 • Category: investigate substances with '${propCatName(inCat)}' properties — an undiscovered reaction awaits.`;
  } else if (level === 2) {
    text = isRu
      ? `Уровень 2 • Реагент: попробуйте добавить реагент «${ingName(reagent)}» к смесям со свойствами категории «${propCatName(inCat)}».`
      : `Level 2 • Reagent: try adding '${ingName(reagent)}' to mixtures carrying '${propCatName(inCat)}' properties.`;
  } else if (level === 3) {
    state.discoveryMgr.markSpoilerHintUsed(inProp, reagent);
    text = isRu
      ? `Уровень 3 • Направление: свойство «${propName(inProp)}» способно превратиться в новое свойство категории «${propCatName(outCat)}».`
      : `Level 3 • Direction: property '${propName(inProp)}' can transform into a '${propCatName(outCat)}' property.`;
  } else {
    state.discoveryMgr.markSpoilerHintUsed(inProp, reagent);
    const pathRes = state.solver.findPathToProperty(
      outProp,
      state.world,
      state.catalogs.ingredientsById,
      state.catalogs.baseIds,
      state.catalogs.allIds,
      { max_depth: 3, max_states: 3500 }
    );
    if (pathRes.found && pathRes.sequence.length > 0) {
      const startBase = ingName(pathRes.initial_ingredient);
      const firstReag = ingName(pathRes.sequence[0]);
      text = isRu
        ? `Уровень 4 • Часть пути: начните с вещества «${startBase}», добавьте «${firstReag}»${
            pathRes.sequence.length > 1
              ? ` и продолжите цепочку ещё ${pathRes.sequence.length - 1} шагом(ами)`
              : ` и проследите за свойством «${propName(inProp)}»`
          }.`
        : `Level 4 • Partial Path: begin with '${startBase}', add '${firstReag}'${
            pathRes.sequence.length > 1
              ? `, then continue for ${pathRes.sequence.length - 1} more step(s)`
              : ` and observe '${propName(inProp)}'`
          }.`;
    } else {
      text = isRu
        ? `Уровень 4 • Наводка: соедините свойство «${propName(inProp)}» с реагентом «${ingName(reagent)}».`
        : `Level 4 • Partial Solution: combine '${propName(inProp)}' with '${ingName(reagent)}'.`;
    }
  }
  saveProgress();
  return { available: true, level, text };
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function navigate(screenId) {
  state.activeScreen = screenId;
  if (screenId !== "main_menu" && !state.world) {
    const saved = loadSavedWorld();
    if (!saved.ok) {
      createNewWorld(state.catalogs.worldConfig.default_seed);
    }
  }
  renderApp();
}

function renderChrome() {
  document.getElementById("header-subtitle").textContent = t("app_subtitle");
  const seedPill = document.getElementById("header-seed-pill");
  seedPill.textContent = state.world ? `Seed: ${state.world.seed}` : "Seed: —";
  const langBtn = document.getElementById("quick-lang-btn");
  langBtn.textContent = state.locale.toUpperCase();

  const navItems = [
    ["main_menu", "⚗", "nav_menu"],
    ["laboratory", "🧪", "nav_lab"],
    ["discovery_book", "📖", "nav_book"],
    ["encyclopedia", "✦", "nav_encyclopedia"],
    ["world_info", "🌐", "nav_world"],
    ["settings", "⚙", "nav_settings"],
  ];
  const navEl = document.getElementById("bottom-nav");
  navEl.innerHTML = navItems
    .map(
      ([id, ico, key]) => `
      <button type="button" class="nav-btn ${state.activeScreen === id ? "active" : ""}" data-nav="${id}">
        <span class="nav-ico">${ico}</span>
        <span>${escapeHtml(t(key))}</span>
      </button>
    `
    )
    .join("");
  navEl.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.nav));
  });
}

function renderMainMenu(container) {
  const peek = SaveManager.loadWithBackupRecoveryFromStorage(window.localStorage, SAVE_KEY);
  const presets = state.catalogs.worldConfig.preset_seeds || ["48291"];

  container.innerHTML = `
    <section class="card card-gold">
      <h1 class="section-title" style="font-size:1.35rem;color:var(--gold);">${escapeHtml(t("app_title"))}</h1>
      <p class="muted-text" style="color:var(--text);">${escapeHtml(t("app_subtitle"))}</p>
      <p class="muted-text">
        ${
          state.locale === "ru"
            ? "Каждый Seed детерминированно создаёт уникальную таблицу скрытых правил. Исследуйте свойства веществ, изолируйте гипотезы и подтверждайте законы мира."
            : "Every Seed deterministically generates a unique table of hidden transformation rules. Experiment, isolate variables, and confirm the laws of your world."
        }
      </p>
    </section>

    <section class="card">
      ${
        peek.ok
          ? `
        <p class="muted-text" style="color:var(--text);">
          ${escapeHtml(
            t("menu_saved_summary", {
              seed: peek.data.world.seed,
              exp: peek.data.progress.experiments_count,
              disc: peek.data.progress.discoveries_count,
            })
          )}
        </p>
        <button type="button" class="btn btn-primary" id="btn-continue-save">${escapeHtml(t("menu_continue"))}</button>
      `
          : `<p class="muted-text">${escapeHtml(t("menu_no_save"))}</p>`
      }
    </section>

    <section class="card">
      <h2 class="section-title">${escapeHtml(t("menu_seed_label"))}</h2>
      <div class="row">
        <input type="text" id="seed-input" class="seed-input" value="${escapeHtml(state.seedDraft)}" placeholder="${escapeHtml(t("menu_seed_placeholder"))}" maxlength="128" />
        <button type="button" class="btn" id="btn-random-seed">${escapeHtml(t("menu_random_seed"))}</button>
      </div>
      <div class="muted-text">${escapeHtml(t("menu_presets"))}</div>
      <div class="flow">
        ${presets
          .map(
            (p) =>
              `<button type="button" class="btn btn-sm" data-preset="${escapeHtml(p)}">${escapeHtml(p)}</button>`
          )
          .join("")}
      </div>
      <button type="button" class="btn btn-success" id="btn-start-world">${escapeHtml(t("menu_new_world"))}</button>
    </section>
  `;

  const inputEl = container.querySelector("#seed-input");
  inputEl.addEventListener("input", () => {
    state.seedDraft = inputEl.value;
  });

  container.querySelector("#btn-random-seed").addEventListener("click", () => {
    const words = ["AETHER", "SOLAR", "IGNIS", "PRIMA", "VITRIOL", "ASTRAL", "QUARTZ"];
    const w = words[Math.floor(Math.random() * words.length)];
    const n = 100 + Math.floor(Math.random() * 900);
    state.seedDraft = `${w}-${n}`;
    inputEl.value = state.seedDraft;
  });

  container.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.seedDraft = btn.dataset.preset;
      inputEl.value = state.seedDraft;
    });
  });

  container.querySelector("#btn-start-world").addEventListener("click", () => {
    createNewWorld(inputEl.value);
    navigate("laboratory");
  });

  const contBtn = container.querySelector("#btn-continue-save");
  if (contBtn) {
    contBtn.addEventListener("click", () => {
      loadSavedWorld();
      navigate("laboratory");
    });
  }
}

function renderLaboratory(container) {
  const { worldConfig, propertiesById, ingredientsById, baseIds, allIds } = state.catalogs;
  const maxProps = worldConfig.max_mixture_properties;
  const maxComps = worldConfig.max_experiment_components;
  const minComps = worldConfig.min_experiment_components;

  const hasMix = state.experimentMgr.hasActiveMixture();
  const activeState = state.experimentMgr.getActiveState();
  const curProps = activeState ? activeState.properties : [];
  const compCount = state.experimentMgr.getActiveComponentCount();

  const chainHtml = hasMix
    ? [
        ingName(state.experimentMgr.getActiveBaseId()),
        ...state.experimentMgr.getActiveSequence().map((r) => `+ ${ingName(r)}`),
      ].join(" ")
    : t("lab_empty_prompt");

  let stepBreakdownHtml = "";
  if (state.lastStepReport && state.lastStepReport.ok) {
    const trans = state.lastStepReport.transitions || [];
    const multi = trans.length > 1;
    stepBreakdownHtml = `
      <section class="card card-accent">
        <h3 class="section-title" style="font-size:0.95rem;color:var(--accent);">${escapeHtml(t("lab_reaction_log"))}</h3>
        ${
          trans.length === 0
            ? `<p class="muted-text">${escapeHtml(t("lab_no_transitions"))}</p>`
            : trans
                .map((tr) => {
                  const inLabel = multi ? "?" : propName(tr.input_property);
                  return `<div style="color:var(--gold);font-weight:700;font-size:0.92rem;">${escapeHtml(inLabel)} + ${escapeHtml(ingName(tr.reagent))} → ${escapeHtml(propName(tr.output_property))}</div>`;
                })
                .join("") +
              (multi
                ? `<p class="muted-text" style="color:var(--warn);font-size:0.78rem;">${escapeHtml(t("book_ambiguous_note"))}</p>`
                : "")
        }
      </section>
    `;
  }

  const shelfIds = hasMix ? allIds : baseIds;
  const shelfTitle = hasMix ? t("lab_select_reagent") : t("lab_select_base");

  container.innerHTML = `
    <section class="card">
      <div class="row-between">
        <h2 class="section-title">${escapeHtml(t("lab_crucible_title"))}</h2>
        <button type="button" class="btn btn-gold btn-sm" id="btn-ask-hint">
          💡 ${escapeHtml(t("lab_btn_hint", { level: state.difficulty.current_level }))}
        </button>
      </div>

      <div class="crucible-wrap">
        <canvas id="crucible-canvas" width="480" height="352"></canvas>
        <div class="row">
          <span class="badge" style="border-color:${curProps.length >= maxProps ? "var(--warn)" : "var(--accent)"};">
            ${escapeHtml(t("lab_properties_count", { current: curProps.length, max: maxProps }))}
          </span>
          <span class="badge" style="border-color:var(--purple);">
            ${escapeHtml(t("lab_components_count", { current: compCount, max: maxComps }))}
          </span>
        </div>
        <div class="chain-trail">${escapeHtml(chainHtml)}</div>
      </div>

      ${
        curProps.length > 0
          ? `<div class="flow">${curProps
              .map((pid) => {
                const p = propertiesById[pid] || {};
                const col = p.color || "#38bdf8";
                return `<span class="badge" style="border-color:${col};color:${col};">${escapeHtml(p.symbol || "•")} ${escapeHtml(propName(pid))}</span>`;
              })
              .join("")}</div>`
          : ""
      }

      <div class="row">
        <button type="button" class="btn btn-success" style="flex:1;" id="btn-finalize" ${compCount < minComps ? "disabled" : ""}>
          ✓ ${escapeHtml(t("lab_btn_finalize"))}
        </button>
        <button type="button" class="btn" id="btn-clear-crucible" ${!hasMix ? "disabled" : ""}>
          ✕ ${escapeHtml(t("lab_btn_reset"))}
        </button>
      </div>

      ${
        state.feedback
          ? `<div class="feedback-banner" style="border-color:${state.feedback.color};color:${state.feedback.color};">${escapeHtml(state.feedback.text)}</div>`
          : ""
      }
    </section>

    ${stepBreakdownHtml}

    <section class="card">
      <h3 class="section-title" style="font-size:0.98rem;">${escapeHtml(shelfTitle)}</h3>
      <div class="ing-grid">
        ${shelfIds
          .map((iid) => {
            const ing = ingredientsById[iid];
            const pNames = (ing.properties || []).map((p) => propName(p)).join(", ");
            const disabled = hasMix && compCount >= maxComps ? "disabled" : "";
            return `
              <button type="button" class="btn ing-btn" data-ing="${escapeHtml(iid)}" ${disabled}>
                <span class="ing-btn-top">${escapeHtml(ing.icon || "•")} ${escapeHtml(ingName(iid))}</span>
                <span class="ing-btn-props">[${escapeHtml(pNames)}]</span>
              </button>
            `;
          })
          .join("")}
      </div>
    </section>
  `;

  container.querySelector("#btn-ask-hint").addEventListener("click", () => {
    const h = generateHint(true);
    state.feedback = { color: "var(--gold)", text: h.text };
    renderApp();
  });

  container.querySelector("#btn-clear-crucible").addEventListener("click", () => {
    state.experimentMgr.clearCrucible();
    state.lastStepReport = null;
    state.feedback = null;
    renderApp();
  });

  container.querySelector("#btn-finalize").addEventListener("click", () => {
    const res = state.experimentMgr.finalizeCrucibleExperiment();
    if (!res.ok) {
      state.feedback = { color: "var(--warn)", text: t("lab_err_min_comp", { min: minComps }) };
      renderApp();
      return;
    }
    processCompletedExperiment(res.experiment, res.steps);
    state.experimentMgr.clearCrucible();
    state.lastStepReport = null;
    state.flashEnergy = 1.0;
    renderApp();
  });

  container.querySelectorAll("[data-ing]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const iid = btn.dataset.ing;
      if (!hasMix) {
        state.experimentMgr.startMixture(iid);
        state.lastStepReport = null;
        state.feedback = null;
        state.flashEnergy = 0.7;
        renderApp();
      } else {
        const step = state.experimentMgr.addReagentToCrucible(iid);
        if (!step.ok) {
          state.difficulty.failed_hypotheses_count++;
          if (step.error === "max_properties_exceeded") {
            state.feedback = {
              color: "var(--danger)",
              text: t("lab_err_limit", { max: maxProps }),
            };
          } else if (step.error === "max_components_reached") {
            state.feedback = {
              color: "var(--warn)",
              text: t("lab_err_max_comp", { max: maxComps }),
            };
          } else {
            state.feedback = { color: "var(--danger)", text: step.error };
          }
          renderApp();
          return;
        }
        state.lastStepReport = step;
        state.feedback = null;
        state.flashEnergy = 1.0;
        renderApp();
      }
    });
  });

  startCrucibleAnimation(curProps, maxProps);
}

function processCompletedExperiment(expRec, steps) {
  const prevSampleCount = state.synthesizedSamples.length;
  state.usageCounts[expRec.initial_ingredient] =
    (state.usageCounts[expRec.initial_ingredient] || 0) + 1;
  for (const r of expRec.sequence) {
    state.usageCounts[r] = (state.usageCounts[r] || 0) + 1;
  }

  const sampleKey = StateCanonicalizer.toKey(expRec.result);
  if (!state.synthesizedSamples.some((s) => s.key === sampleKey)) {
    state.synthesizedSamples.push({
      key: sampleKey,
      properties: expRec.result.slice(),
      first_experiment_id: expRec.id,
    });
  }
  const novelMixture = state.synthesizedSamples.length > prevSampleCount;

  const newProps = [];
  for (const pid of expRec.result) {
    if (!state.discoveredProperties[pid]) {
      state.discoveredProperties[pid] = {
        property_id: pid,
        source: "synthesized",
        first_experiment_id: expRec.id,
      };
      newProps.push(pid);
    }
  }

  const discEvents = state.discoveryMgr.registerExperimentSteps(expRec.id, steps);
  const madeDiscovery = discEvents.length > 0 || newProps.length > 0;
  const diffBal = state.catalogs.balance.difficulty;

  if (madeDiscovery) {
    state.difficulty.experiments_since_discovery = 0;
    state.difficulty.failed_hypotheses_count = 0;
    state.difficulty.last_discovery_unix = Math.floor(Date.now() / 1000);
    state.difficulty.current_level = Math.max(
      0,
      state.difficulty.current_level - (diffBal.level_decay_on_discovery ?? 2)
    );
  } else {
    state.difficulty.experiments_since_discovery++;
    if (!novelMixture) state.difficulty.failed_hypotheses_count++;
    const totalExp = state.experimentMgr.getExperimentsCount();
    const shouldAdvance =
      state.difficulty.adaptive_hints_enabled &&
      totalExp >= (diffBal.min_experiments_before_first_auto_hint ?? 3) &&
      state.difficulty.experiments_since_discovery >=
        (diffBal.stagnation_experiments_per_level ?? 3) * (state.difficulty.current_level + 1);
    if (shouldAdvance && state.difficulty.current_level < 3) {
      state.difficulty.current_level++;
      const autoHint = generateHint(false);
      saveProgress();
      state.feedback = {
        color: "var(--gold)",
        text: `${t("lab_exp_saved", { id: expRec.id })} • ${autoHint.text}`,
      };
      return;
    }
  }

  saveProgress();
  const statusMsg = discEvents
    .map((ev) => `${t(`status_${ev.status}`)}: ${propName(ev.discovery.output_property)}`)
    .join(" • ");
  state.feedback = {
    color: "var(--success)",
    text: statusMsg
      ? `${t("lab_exp_saved", { id: expRec.id })} (${statusMsg})`
      : t("lab_exp_saved", { id: expRec.id }),
  };
}

function startCrucibleAnimation(curProps, maxProps) {
  if (state.animFrameId) cancelAnimationFrame(state.animFrameId);
  const canvas = document.getElementById("crucible-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const propColors = curProps.map((pid) => state.catalogs.propertiesById[pid]?.color || "#38bdf8");
  const fillRatio = Math.min(1, curProps.length / Math.max(1, maxProps));

  let phase = 0;
  function drawFrame() {
    if (!document.body.contains(canvas)) return;
    phase += 0.04;
    if (state.flashEnergy > 0) state.flashEnergy = Math.max(0, state.flashEnergy - 0.035);

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.54;
    const radius = 112;

    ctx.clearRect(0, 0, w, h);

    // Arcane outer circle
    ctx.save();
    ctx.strokeStyle = `rgba(251, 191, 36, ${0.22 + state.flashEnergy * 0.55})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 24, phase * 0.25, phase * 0.25 + Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Neck
    ctx.fillStyle = "#1e293b";
    ctx.strokeStyle = "#94a3b8";
    ctx.lineWidth = 4;
    ctx.fillRect(cx - 28, cy - radius - 34, 56, 40);
    ctx.strokeRect(cx - 28, cy - radius - 34, 56, 40);

    // Flask interior
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = "#0b1120";
    ctx.fill();

    if (fillRatio > 0.01) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 5, 0, Math.PI * 2);
      ctx.clip();

      const liquidTop = cy + radius - fillRatio * (radius * 1.65);
      const primaryColor = propColors[0] || "#38bdf8";
      const secondaryColor = propColors[propColors.length - 1] || primaryColor;
      const grad = ctx.createLinearGradient(cx, liquidTop, cx, cy + radius);
      grad.addColorStop(0, primaryColor);
      grad.addColorStop(1, secondaryColor);

      ctx.beginPath();
      ctx.moveTo(cx - radius, cy + radius);
      for (let x = -radius; x <= radius; x += 8) {
        const wave = Math.sin(x * 0.04 + phase * 2.0) * 6;
        ctx.lineTo(cx + x, liquidTop + wave);
      }
      ctx.lineTo(cx + radius, cy + radius);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1.0;

      propColors.forEach((col, i) => {
        const ang = phase + (i * Math.PI * 2) / Math.max(1, propColors.length);
        const ox = cx + Math.cos(ang) * (radius * 0.52);
        const oy = cy + 16 + Math.sin(ang * 1.3) * (radius * 0.28);
        ctx.beginPath();
        ctx.arc(ox, oy, 9, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 12;
        ctx.fill();
      });
      ctx.restore();
    }

    if (state.flashEnergy > 0.02) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(250, 204, 21, ${state.flashEnergy * 0.28})`;
      ctx.fill();
    }

    // Rim
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 4.5;
    ctx.stroke();

    state.animFrameId = requestAnimationFrame(drawFrame);
  }
  drawFrame();
}

function statusColor(st) {
  if (st === "mastered") return "var(--gold)";
  if (st === "confirmed") return "var(--success)";
  if (st === "observed") return "var(--accent)";
  return "var(--muted)";
}

function renderDiscoveryBook(container) {
  const discoveries = state.discoveryMgr.getPublicDiscoveries();
  const experiments = state.experimentMgr.getExperiments().reverse();

  let bodyHtml = "";
  if (state.bookTab === "discoveries") {
    bodyHtml = discoveries.length
      ? discoveries
          .map((d) => {
            const col = statusColor(d.status);
            const inLabel =
              d.input_property === "?"
                ? "?"
                : `${propName(d.input_property)}${d.status === "observed" ? " (?)" : ""}`;
            const catSuffix = d.required_property
              ? ` [+ ${propName(d.required_property)}]`
              : "";
            return `
              <section class="card" style="border-color:${col};">
                <div class="flow">
                  <span class="badge" style="border-color:${col};color:${col};">${escapeHtml(t(`status_${d.status}`))}</span>
                  <span class="badge" style="border-color:var(--purple);color:var(--purple);">${escapeHtml(reactCatName(d.category))}</span>
                </div>
                <div style="font-size:1.02rem;font-weight:700;">
                  ${escapeHtml(inLabel)} + ${escapeHtml(ingName(d.reagent))} → ${escapeHtml(propName(d.output_property))}${escapeHtml(catSuffix)}
                </div>
                ${
                  d.is_ambiguous
                    ? `<p class="muted-text" style="color:var(--warn);font-size:0.8rem;">${escapeHtml(t("book_ambiguous_note"))}</p>`
                    : d.status === "observed"
                    ? `<p class="muted-text" style="font-size:0.8rem;">${escapeHtml(t("book_observed_note"))}</p>`
                    : ""
                }
                <div class="muted-text" style="font-size:0.75rem;">Evidence: ${escapeHtml(d.evidence.join(", "))}</div>
              </section>
            `;
          })
          .join("")
      : `<section class="card"><p class="muted-text">${escapeHtml(t("book_empty_discoveries"))}</p></section>`;
  } else {
    bodyHtml = experiments.length
      ? experiments
          .map((exp) => {
            const chain = [exp.initial_ingredient, ...exp.sequence].map(ingName).join(" → ");
            const res = exp.result.map(propName).join(", ");
            return `
              <section class="card">
                <div class="row-between">
                  <strong style="color:var(--gold);font-size:0.9rem;">${escapeHtml(exp.id)}: ${escapeHtml(chain)}</strong>
                  <button type="button" class="btn btn-sm" data-replay="${escapeHtml(exp.id)}">↻ ${escapeHtml(t("book_btn_replay"))}</button>
                </div>
                <div class="muted-text" style="color:var(--text);">= [${escapeHtml(res)}]</div>
              </section>
            `;
          })
          .join("")
      : `<section class="card"><p class="muted-text">${escapeHtml(t("book_empty_experiments"))}</p></section>`;
  }

  container.innerHTML = `
    <div class="tabs-row">
      <button type="button" class="btn tab-btn ${state.bookTab === "discoveries" ? "active" : ""}" data-btab="discoveries">
        ${escapeHtml(t("book_tab_discoveries"))} (${discoveries.length})
      </button>
      <button type="button" class="btn tab-btn ${state.bookTab === "experiments" ? "active" : ""}" data-btab="experiments">
        ${escapeHtml(t("book_tab_experiments"))} (${experiments.length})
      </button>
    </div>
    ${bodyHtml}
  `;

  container.querySelectorAll("[data-btab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.bookTab = btn.dataset.btab;
      renderApp();
    });
  });

  container.querySelectorAll("[data-replay]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const exp = state.experimentMgr.getExperimentById(btn.dataset.replay);
      if (!exp) return;
      state.experimentMgr.startMixture(exp.initial_ingredient);
      let last = null;
      for (const r of exp.sequence) {
        last = state.experimentMgr.addReagentToCrucible(r);
      }
      state.lastStepReport = last;
      state.flashEnergy = 0.9;
      navigate("laboratory");
    });
  });
}

function renderEncyclopedia(container) {
  let content = "";
  if (state.encTab === "substances") {
    content = state.catalogs.ingredientsList
      .map((ing) => {
        const used = state.usageCounts[ing.id] || 0;
        return `
          <section class="card">
            <div class="row-between">
              <strong>${escapeHtml(ing.icon)} ${escapeHtml(ingName(ing.id))}</strong>
              <span class="badge" style="border-color:${ing.is_base ? "var(--success)" : "var(--purple)"};">
                ${escapeHtml(t(ing.is_base ? "enc_base_badge" : "enc_reagent_badge"))} • ×${used}
              </span>
            </div>
            <p class="muted-text">${escapeHtml(ingDesc(ing.id))}</p>
            <div class="flow">
              ${ing.properties
                .map((pid) => `<span class="badge">${escapeHtml(propName(pid))}</span>`)
                .join("")}
            </div>
          </section>
        `;
      })
      .join("");
  } else if (state.encTab === "properties") {
    content = state.catalogs.propertiesList
      .map((p) => {
        const known = Boolean(state.discoveredProperties[p.id]);
        if (!known) {
          return `
            <section class="card" style="opacity:0.7;">
              <strong style="color:var(--muted);">? • ${escapeHtml(t("enc_undiscovered_prop"))}</strong>
              <p class="muted-text">${escapeHtml(t("enc_undiscovered_desc"))}</p>
            </section>
          `;
        }
        return `
          <section class="card" style="border-color:${p.color};">
            <div class="row-between">
              <strong style="color:${p.color};">${escapeHtml(p.symbol)} ${escapeHtml(propName(p.id))}</strong>
              <span class="badge">${escapeHtml(propCatName(p.category))} • ${escapeHtml(t(`rarity_${p.rarity}`))}</span>
            </div>
            <p class="muted-text">${escapeHtml(propDesc(p.id))}</p>
          </section>
        `;
      })
      .join("");
  } else {
    content = state.catalogs.reactionCategoriesList
      .map(
        (rc) => `
        <section class="card" style="border-color:${rc.color};">
          <strong style="color:${rc.color};font-size:1rem;">${escapeHtml(reactCatName(rc.id))}</strong>
          <p class="muted-text">${escapeHtml(rc[`description_${state.locale}`] || rc.description_ru)}</p>
        </section>
      `
      )
      .join("");
  }

  container.innerHTML = `
    <div class="tabs-row">
      <button type="button" class="btn tab-btn ${state.encTab === "substances" ? "active" : ""}" data-etab="substances">${escapeHtml(t("enc_tab_substances"))}</button>
      <button type="button" class="btn tab-btn ${state.encTab === "properties" ? "active" : ""}" data-etab="properties">${escapeHtml(t("enc_tab_properties"))}</button>
      <button type="button" class="btn tab-btn ${state.encTab === "guide" ? "active" : ""}" data-etab="guide">${escapeHtml(t("enc_tab_guide"))}</button>
    </div>
    ${content}
  `;

  container.querySelectorAll("[data-etab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.encTab = btn.dataset.etab;
      renderApp();
    });
  });
}

function renderWorldInfo(container) {
  const w = state.world;
  const knownCount = Object.keys(state.discoveredProperties).length;
  const statusCounts = state.discoveryMgr.getCountsByStatus();
  const complexity = state.solver.evaluateWorldComplexity(
    w,
    state.catalogs.propertiesById,
    state.catalogs.ingredientsById,
    state.catalogs.baseIds,
    state.catalogs.allIds,
    { max_depth: 3, max_states: 3500 }
  );

  container.innerHTML = `
    <section class="card card-gold">
      <h2 class="section-title" style="color:var(--gold);">${escapeHtml(t("world_title"))}</h2>
      <div class="muted-text"><strong>${escapeHtml(t("world_seed"))}:</strong> ${escapeHtml(w.seed)}</div>
      <div class="muted-text"><strong>${escapeHtml(t("world_norm_seed"))}:</strong> ${escapeHtml(w.normalized_seed)}</div>
      <div class="muted-text"><strong>${escapeHtml(t("world_gen_ver"))}:</strong> ${escapeHtml(w.generator_version)} • <strong>${escapeHtml(t("world_rule_ver"))}:</strong> ${escapeHtml(w.ruleset_version)}</div>
      <div class="muted-text"><strong>${escapeHtml(t("world_hash"))}:</strong></div>
      <div class="mono-hash">${escapeHtml(w.world_hash)}</div>
    </section>

    <section class="card">
      <h3 class="section-title">${escapeHtml(t("world_progress"))}</h3>
      <div class="flow">
        <span class="badge" style="border-color:var(--accent);">Properties: ${knownCount} / ${state.catalogs.propertiesList.length}</span>
        <span class="badge" style="border-color:var(--accent);">${escapeHtml(t("status_observed"))}: ${statusCounts.observed}</span>
        <span class="badge" style="border-color:var(--success);">${escapeHtml(t("status_confirmed"))}: ${statusCounts.confirmed}</span>
        <span class="badge" style="border-color:var(--gold);">${escapeHtml(t("status_mastered"))}: ${statusCounts.mastered}</span>
      </div>
    </section>

    <section class="card">
      <h3 class="section-title" style="color:var(--purple);">${escapeHtml(t("world_solver_check"))}</h3>
      <p class="muted-text">
        Reachable Properties (≤3 steps): <strong>${complexity.reachable_properties_count} / 30</strong><br/>
        Rare / Mythic Reachable: <strong>${complexity.rare_reachable_count} / 6 • ${complexity.mythic_reachable_count} / 3</strong><br/>
        Unique Mixture States: <strong>${complexity.unique_states_count}</strong><br/>
        Avg Discovery Depth: <strong>${complexity.average_discovery_depth}</strong>
      </p>
    </section>
  `;
}

function renderSettings(container) {
  container.innerHTML = `
    <section class="card">
      <h2 class="section-title" style="color:var(--gold);">${escapeHtml(t("settings_title"))}</h2>

      <label class="row-between" style="cursor:pointer;">
        <span><strong>${escapeHtml(t("settings_adaptive_hints"))}</strong></span>
        <input type="checkbox" id="chk-adaptive" ${state.difficulty.adaptive_hints_enabled ? "checked" : ""} style="width:20px;height:20px;" />
      </label>
      <p class="muted-text">${escapeHtml(t("settings_adaptive_desc"))}</p>

      <h3 class="section-title" style="font-size:0.95rem;">${escapeHtml(t("settings_language"))}</h3>
      <div class="row">
        <button type="button" class="btn tab-btn ${state.locale === "ru" ? "active" : ""}" data-lang="ru">Русский (RU)</button>
        <button type="button" class="btn tab-btn ${state.locale === "en" ? "active" : ""}" data-lang="en">English (EN)</button>
      </div>

      <button type="button" class="btn btn-success" id="btn-manual-save">💾 ${escapeHtml(t("settings_save_now"))}</button>
      <button type="button" class="btn btn-danger" id="btn-reset-world">↺ ${escapeHtml(t("settings_reset_world"))}</button>

      <div id="settings-note" class="muted-text" style="color:var(--success);"></div>
    </section>
  `;

  container.querySelector("#chk-adaptive").addEventListener("change", (e) => {
    state.difficulty.adaptive_hints_enabled = e.target.checked;
    saveProgress();
  });

  container.querySelectorAll("[data-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.locale = btn.dataset.lang;
      saveProgress();
      renderApp();
    });
  });

  container.querySelector("#btn-manual-save").addEventListener("click", () => {
    const res = saveProgress();
    if (res.ok) {
      container.querySelector("#settings-note").textContent = t("settings_saved_ok");
    }
  });

  container.querySelector("#btn-reset-world").addEventListener("click", () => {
    createNewWorld(state.world ? state.world.seed : "48291");
    navigate("laboratory");
  });
}

function renderApp() {
  renderChrome();
  const container = document.getElementById("screen-container");
  if (state.activeScreen === "main_menu") renderMainMenu(container);
  else if (state.activeScreen === "laboratory") renderLaboratory(container);
  else if (state.activeScreen === "discovery_book") renderDiscoveryBook(container);
  else if (state.activeScreen === "encyclopedia") renderEncyclopedia(container);
  else if (state.activeScreen === "world_info") renderWorldInfo(container);
  else if (state.activeScreen === "settings") renderSettings(container);
}

async function boot() {
  state.catalogs = await loadCatalogs();
  state.locale = state.catalogs.worldConfig.default_locale || "ru";
  state.seedDraft = state.catalogs.worldConfig.default_seed || "48291";

  document.getElementById("quick-lang-btn").addEventListener("click", () => {
    state.locale = state.locale === "ru" ? "en" : "ru";
    if (state.world) saveProgress();
    renderApp();
  });

  const saved = loadSavedWorld();
  if (!saved.ok) {
    createNewWorld(state.seedDraft);
    state.activeScreen = "main_menu";
  }
  renderApp();
}

boot();
