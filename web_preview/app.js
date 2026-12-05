import {
  MixtureState,
  ReactionRuleEngine,
  SeedGenerator,
  VisitorResolver,
  ShopEngine,
  QuestComposer,
  ForensicGenerator,
} from "./engine.js";

const STORAGE_KEY = "alchemix_shady_apothecary_v6";

const ARCHETYPE_LABELS = {
  ru: {
    nemesis: "🎭 ОХОТА НА ФАНТОМА",
    thief: "Взломщик",
    innkeeper: "Трактир",
    guard: "Дозор",
    noble: "Знать",
    smuggler: "Контрабанда",
    witch: "Ложа",
    monk: "Обитель",
    artisan: "Цех",
    inquisitor: "Ревизор",
    commoner: "Квартал",
    artist: "Сцена",
    doctor: "Лазарет",
  },
  en: {
    nemesis: "🎭 PHANTOM SHOWDOWN",
    thief: "Burglar",
    innkeeper: "Innkeeper",
    guard: "Watch",
    noble: "Nobility",
    smuggler: "Smuggler",
    witch: "Coven",
    monk: "Abbey",
    artisan: "Guild",
    inquisitor: "Auditor",
    commoner: "Townsfolk",
    artist: "Stage",
    doctor: "Infirmary",
  },
};

const NATURAL_CHEATSHEET = {
  ru: [
    "💧 Вода → затем 🔥 Уголь = 🌫 Густой туман (0 примесей! А вода поверх жара = 💨 Едкий дым)",
    "💧 Вода + 🧱 Известь = 🔥 Жар без угля | 🧪 Купорос + 🧱 Известь = 💎 Кристалл",
    "🫒 Масло + 🧱 Известь (или ⚙️ Железо + 💎 Кварц) = 🛡️ Каменный оберег",
    "🪞 Ртутная роса → затем 🔥 Уголь (или ✨ Светлячки + 💎 Кварц) = 🌌 Звёздный эфир",
    "🌿 Сон-трава + 🌻 Солнечный лепесток (или 🍶 Спирт + 🕷️ Яд тарантула) = ⚡ Ярый тонус",
    "☠️ Поганка + 🌾 Болотная полынь = 🕊 Очищение без Стужи | ☠️ Поганка + 🌿 Сон-трава = ⚰ Мнимая смерть",
    "🧪 Купорос + ⚙️ Железо = 🗝 Коррозия (+ 🪵 Плакучая кора = 🛡️ Оберег + 💚 Целебность)",
    "🍶 Спирт + 🌿 Сон-трава = 🌀 Забвение | 🌫 Туман + 🐋 Серая амбра = 👁 Незримость",
    "🍶 Спирт + 🍯 Мёд + ✨ Светлячки (или 🍶 Спирт + 🌌 Эфир + 🌾 Полынь) = ⚖ Сыворотка правды",
    "🫒 Масло + ⚙️ Железо + ✨ Светлячки = 🪙 Ложное золото",
  ],
  en: [
    "💧 Water → then 🔥 Coal = 🌫 Dense Mist (0 extras! Water onto active heat = 💨 Smoke)",
    "💧 Water + 🧱 Quicklime = 🔥 Safe Heat | 🧪 Vitriol + 🧱 Quicklime = 💎 Crystal",
    "🫒 Oil + 🧱 Quicklime (or ⚙️ Iron + 💎 Moon Quartz) = 🛡️ Stone Ward",
    "🪞 Quicksilver Dew → then 🔥 Coal (or ✨ Firefly + 💎 Quartz) = 🌌 Astral Aether",
    "🌿 Dreamleaf + 🌻 Sun Petal (or 🍶 Spirit + 🕷️ Tarantula Venom) = ⚡ Fierce Vigor",
    "☠️ Toadstool + 🌾 Marsh Wormwood = 🕊 Warm Purification | ☠️ Toadstool + 🌿 Dreamleaf = ⚰ Feigned Death",
    "🧪 Vitriol + ⚙️ Iron = 🗝 Corrosion (+ 🪵 Weeping Bark = 🛡️ Ward + 💚 Remedy)",
    "🍶 Spirit + 🌿 Dreamleaf = 🌀 Oblivion | 🌫 Mist + 🐋 Ambergris = 👁 Invisibility",
    "🍶 Spirit + 🍯 Honey + ✨ Firefly (or 🍶 Spirit + 🌌 Aether + 🌾 Wormwood) = ⚖ Truth Serum",
    "🫒 Oil + ⚙️ Iron + ✨ Firefly = 🪙 Fool's Gold",
  ],
};

let catalogs = null;
let shop = null;
let locale = "ru";
let shelfFilter = "bases";
let marketClassFilter = "all";
let enableShelfEntrance = false;
let sfxEnabled = true;
let audioCtx = null;
let toastTimer = null;
let pourFlashUntil = 0;
let reduceMotion = false;


function playSfx(kind) {
  if (!sfxEnabled) return;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (kind === "pour") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(330, now);
      osc.frequency.exponentialRampToValueAtTime(550, now + 0.1);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.start(now);
      osc.stop(now + 0.14);
    } else if (kind === "react") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(900, now + 0.2);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      osc.start(now);
      osc.stop(now + 0.24);
    } else if (kind === "coin") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.setValueAtTime(1318, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (kind === "boom") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.36);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.start(now);
      osc.stop(now + 0.4);
    }
  } catch (_e) {
    // Ignore autoplay policy
  }
}

function showToast(msg, isDanger = false) {
  const host = document.getElementById("toast-area");
  if (!host) return;
  host.innerHTML = `<div class="toast-banner ${isDanger ? "toast-boom" : ""}">${msg}</div>`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    host.innerHTML = "";
  }, 3800);
}

function propName(pid) {
  const meta = catalogs.propertiesById[pid];
  if (!meta) return pid;
  return meta[`name_${locale}`] || meta.name_ru || pid;
}

function ingName(iid) {
  const meta = catalogs.ingredientsById[iid];
  if (!meta) return iid;
  return meta[`name_${locale}`] || meta.name_ru || iid;
}

// Convert "#rrggbb" to an rgba() string with the given alpha (falls back to white)
function hexToRgba(hex, a) {
  if (typeof hex !== "string" || hex[0] !== "#") return `rgba(255,255,255,${a})`;
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

function saveToStorage() {
  try {
    const payload = { ...shop.serialize(), locale, sfxEnabled };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (_e) {
    // Ignore storage quota
  }
}

function loadFromStorage() {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem("alchemix_shady_apothecary_v5") ||
      localStorage.getItem("alchemix_shady_apothecary_v4") ||
      localStorage.getItem("alchemix_shady_apothecary_v3");
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (parsed.locale === "en" || parsed.locale === "ru") locale = parsed.locale;
    if (typeof parsed.sfxEnabled === "boolean") sfxEnabled = parsed.sfxEnabled;
    return shop.restore(parsed);
  } catch (_e) {
    return false;
  }
}

async function loadCatalogs() {
  const [worldConfig, propsDoc, ingsDoc, visitorsDoc, questGrammar, balance, ru, en] =
    await Promise.all([
      fetch("/data/world_config.json").then((r) => r.json()),
      fetch("/data/properties.json").then((r) => r.json()),
      fetch("/data/ingredients.json").then((r) => r.json()),
      fetch("/data/visitors.json").then((r) => r.json()),
      fetch("/data/quest_grammar.json").then((r) => r.json()),
      fetch("/data/balance.json").then((r) => r.json()),
      fetch("/data/i18n/ru.json").then((r) => r.json()),
      fetch("/data/i18n/en.json").then((r) => r.json()),
    ]);

  const propertiesById = {};
  for (const p of propsDoc.properties || []) propertiesById[p.id] = p;
  const ingredientsById = {};
  for (const ing of ingsDoc.ingredients || []) ingredientsById[ing.id] = ing;
  const ingredientClassesList = (ingsDoc.classes || [])
    .slice()
    .sort((a, b) => Number(a.order || 99) - Number(b.order || 99));
  const ingredientClassesById = {};
  for (const cls of ingredientClassesList) ingredientClassesById[cls.id] = cls;

  return {
    worldConfig,
    propertiesList: propsDoc.properties || [],
    propertiesById,
    ingredientsList: ingsDoc.ingredients || [],
    ingredientsById,
    ingredientClassesList,
    ingredientClassesById,
    visitorsList: visitorsDoc.visitors || [],
    questGrammar,
    balance,
    i18n: { ru: ru.strings || ru || {}, en: en.strings || en || {} },
  };
}

function t(key, params = {}) {
  let str = catalogs?.i18n?.[locale]?.[key] || catalogs?.i18n?.ru?.[key] || key;
  for (const [k, v] of Object.entries(params)) {
    str = str.replaceAll(`{${k}}`, String(v));
  }
  return str;
}

function renderAll() {
  renderSlimHeader();
  const phase = shop.phase;
  document.getElementById("phase-day").classList.toggle("hidden", phase !== "day");
  document.getElementById("phase-night").classList.toggle("hidden", phase !== "night");
  document.getElementById("phase-ending").classList.toggle(
    "hidden",
    phase === "day" || phase === "night"
  );

  if (phase === "day") {
    renderDayWorkshop();
  } else if (phase === "night") {
    renderNightPhase();
  } else {
    renderEndingPhase();
  }
}

function applyLocaleUI() {
  document.documentElement.lang = locale;
  const langBtn = document.getElementById("btn-lang-toggle");
  if (langBtn) langBtn.textContent = locale === "ru" ? "RU" : "EN";
}

function renderSlimHeader() {
  const vp = shop.getVisitorProgress();
  const dayCap = shop.endlessMode ? "∞" : "7";
  const prefix = locale === "ru" ? "Д" : "D";
  document.getElementById("val-day").textContent =
    shop.phase === "day"
      ? `${prefix}${shop.day}/${dayCap}·${vp.current}/${vp.total}`
      : `${prefix}${shop.day}/${dayCap}·🌙`;

  document.getElementById("val-gold").textContent = String(shop.gold);
  document.getElementById("val-rep").textContent = String(shop.reputation);
  document.getElementById("meter-rep").classList.toggle("rep-low", shop.reputation <= 25);

  document.getElementById("val-sus").textContent = `${shop.suspicion}%`;
  document.getElementById("meter-sus").classList.toggle("danger-pulse", shop.suspicion >= 65);

  const maxSt = Number(catalogs.balance?.shop?.max_strikes || 3);
  document.getElementById("val-strikes").textContent = `${shop.strikes}/${maxSt}`;
  const stChip = document.getElementById("meter-strikes");
  stChip.classList.toggle("has-strike", shop.strikes > 0);
  stChip.classList.toggle("danger-pulse", shop.strikes >= maxSt - 1);

  const activeBounties = shop.dailyBounties.filter((b) => !b.completed).length;
  document.getElementById("bounties-count-pill").textContent = String(activeBounties);

  const fc = shop.forensicCase;
  const fBtn = document.getElementById("btn-open-forensic");
  const fPill = document.getElementById("forensic-status-pill");
  if (fc) {
    fBtn.classList.toggle("case-solved", Boolean(fc.solved));
    fPill.textContent = fc.solved ? "✓" : fc.failed ? "✕" : `${fc.attempts_left}`;
  }

  const recCount = shop.discoveredRecipes.length + Object.keys(shop.revealedOccult).length;
  document.getElementById("grimoire-count-pill").textContent = String(recCount);

  document.getElementById("btn-sfx-toggle").textContent = sfxEnabled ? "🔊" : "🔇";
  document.getElementById("btn-lang-toggle").textContent = locale.toUpperCase();
  document.getElementById("hud-brand").title = `ALCHEMIX · Seed: ${shop.world.seed}`;
}

function renderDayWorkshop() {
  // 0. Daily City Event + Forensic Quick Strip
  const ce = shop.cityEvent || {};
  const ceEl = document.getElementById("city-event-text");
  if (ce.name_ru) {
    const cName = ce[`name_${locale}`] || ce.name_ru;
    const cDesc = ce[`desc_${locale}`] || ce.desc_ru;
    ceEl.textContent = `${ce.icon || "🌍"} ${cName}: ${cDesc}`;
    ceEl.title = `${cName}: ${cDesc}`;
  } else {
    ceEl.textContent = "";
  }

  const fc = shop.forensicCase;
  const inlineFBtn = document.getElementById("btn-inline-forensic");
  if (fc) {
    inlineFBtn.classList.remove("hidden");
    inlineFBtn.classList.toggle("active-mode", shop.forensicMode);
    inlineFBtn.classList.toggle("closed", Boolean(fc.solved || fc.failed));
    if (fc.solved) {
      inlineFBtn.textContent = locale === "ru" ? "🕵️ Дело раскрыто ✓" : "🕵️ Case Solved ✓";
    } else if (fc.failed) {
      inlineFBtn.textContent = locale === "ru" ? "🕵️ Дело провалено" : "🕵️ Case Failed";
    } else if (shop.forensicMode) {
      inlineFBtn.textContent = locale === "ru" ? "↩ К очереди гостей" : "↩ Back to Guest";
    } else {
      inlineFBtn.textContent =
        locale === "ru"
          ? `🕵️ Расследование (+${fc.reward_gold}🪙)`
          : `🕵️ Investigate (+${fc.reward_gold}🪙)`;
    }
  } else {
    inlineFBtn.classList.add("hidden");
  }

  // 1. Compact Departure Echo
  const echoEl = document.getElementById("last-feedback-card");
  const fb = shop.lastVisitorFeedback;
  if (fb && !shop.forensicMode) {
    echoEl.className = `feedback-echo outcome-${fb.outcome}`;
    const vName = fb[`visitor_name_${locale}`] || fb.visitor_name_ru;
    const vReply = fb[`reply_${locale}`] || fb.reply_ru;
    let deltaText = fb.pay > 0 ? `+${fb.pay} 🪙` : "0 🪙";
    if (fb.fine > 0) deltaText = `-${fb.fine} 🪙 · +1 ☠`;
    if (fb.confiscated_ingredient) {
      deltaText += ` (-1 ${ingName(fb.confiscated_ingredient)})`;
    }
    if (fb.gift_ingredient) {
      deltaText += ` · 🎁 ${ingName(fb.gift_ingredient)}`;
    }
    echoEl.innerHTML = `
      <div style="min-width:0;">
        <strong>${fb.portrait} ${vName}:</strong> ${vReply}
      </div>
      <div style="white-space:nowrap;font-weight:700;color:${
        fb.fine > 0 ? "#fca5a5" : "var(--brass-bright)"
      }">${deltaText}</div>
    `;
  } else {
    echoEl.classList.add("hidden");
  }

  const visCard = document.getElementById("visitor-card");
  const extraDossier = document.getElementById("forensic-dossier-extra");
  const vis = shop.getCurrentVisitor();

  if (shop.forensicMode && fc) {
    visCard.classList.remove("nemesis-active-card");
    visCard.classList.add("forensic-active-card");
    document.getElementById("vis-archetype-badge").textContent =
      locale === "ru"
        ? "🕵️ РЕКОНСТРУКЦИЯ МЕСТА ИНЦИДЕНТА"
        : "🕵️ CRIME SCENE RECONSTRUCTION";
    document.getElementById("vis-counter-badge").textContent =
      locale === "ru"
        ? `Попыток: ${fc.attempts_left} · Казённые склянки ∞`
        : `Tries: ${fc.attempts_left} · Free Samples ∞`;
    document.getElementById("vis-portrait").textContent = "🕵️";
    document.getElementById("vis-name").textContent = fc[`title_${locale}`] || fc.title_ru;
    document.getElementById("vis-quote").textContent = fc[`scene_${locale}`] || fc.scene_ru;
    document.getElementById("vis-hint-summary").textContent =
      locale === "ru" ? "📌 Улики с места происшествия" : "📌 Crime Scene Evidence";
    document.getElementById("vis-hint").textContent = fc[`clue_${locale}`] || fc.clue_ru;

    const cRow = document.getElementById("vis-constraints-row");
    cRow.classList.remove("hidden");
    cRow.innerHTML = `
      <span class="constraint-chip">🧪 ${
        locale === "ru" ? `Ровно ${fc.step_count} скл.` : `Exactly ${fc.step_count} pours`
      }</span>
      <span class="constraint-chip">⚡ ${
        locale === "ru" ? `След нагрева: ${fc.instability}⚡` : `Heat trace: ${fc.instability}⚡`
      }</span>
      <span class="constraint-chip">⚗️ ${
        locale === "ru" ? `Реакций: ${fc.reactions_count}` : `Reactions: ${fc.reactions_count}`
      }</span>
    `;

    extraDossier.classList.remove("hidden");
    const resBadges = (fc.residue_props || [])
      .map((pid) => {
        const col = catalogs.propertiesById[pid]?.color || "#38bdf8";
        return `<span class="prop-chip" style="border-color:${col}">${propName(pid)}</span>`;
      })
      .join("");

    let deepHtml = "";
    if (fc.extra_clue_revealed) {
      deepHtml = `<div style="color:#bae6fd;font-weight:600;">${
        fc[`extra_clue_${locale}`] || fc.extra_clue_ru
      }</div>`;
    } else if (shop.testDropsLeft > 0) {
      deepHtml = `<button id="btn-forensic-deep-clue" type="button" class="forensic-clue-btn">🔍 ${
        locale === "ru"
          ? `Сделать химический соскоб (${shop.testDropsLeft} доступно)`
          : `Run Deep Swab (${shop.testDropsLeft} left)`
      }</button>`;
    }

    const diffTxt = fc[`last_diff_${locale}`] || fc.last_diff_ru || "";
    const diffHtml = diffTxt ? `<div class="forensic-diff-alert">⚠️ ${diffTxt}</div>` : "";

    extraDossier.innerHTML = `
      <div class="forensic-residue-row">
        <strong>${locale === "ru" ? "Осадок на осколках:" : "Shard residue:"}</strong>
        ${resBadges}
      </div>
      ${deepHtml}
      ${diffHtml}
    `;

    const deepBtn = document.getElementById("btn-forensic-deep-clue");
    if (deepBtn) {
      deepBtn.addEventListener("click", () => {
        const cr = shop.performForensicAction("clue");
        if (cr.ok) {
          playSfx("react");
          showToast(cr[`clue_${locale}`] || cr.clue_ru);
          saveToStorage();
          renderAll();
        }
      });
    }
  } else {
    visCard.classList.remove("forensic-active-card");
    extraDossier.classList.add("hidden");
    extraDossier.innerHTML = "";

    // 2. Current Visitor & Experimental Constraints
    if (vis) {
      visCard.classList.toggle("nemesis-active-card", Boolean(vis.is_nemesis));
      const vp = shop.getVisitorProgress();
      const qSpace = QuestComposer.countQuestSpace(catalogs.questGrammar);
      const archText = vis.is_procedural
        ? locale === "ru"
          ? `📜 Городской заказ (из ${qSpace.toLocaleString("ru-RU")})`
          : `📜 Citizen Order (1 of ${qSpace.toLocaleString("en-US")})`
        : ARCHETYPE_LABELS[locale]?.[vis.archetype] || vis.archetype || "Visitor";
      document.getElementById("vis-archetype-badge").textContent = archText;
      document.getElementById("vis-counter-badge").textContent =
        locale === "ru"
          ? `Гость ${vp.current}/${vp.total} · ~${vis.base_pay} 🪙`
          : `Guest ${vp.current}/${vp.total} · ~${vis.base_pay} 🪙`;
      document.getElementById("vis-portrait").textContent = vis.portrait || "🧪";
      document.getElementById("vis-name").textContent = vis[`name_${locale}`] || vis.name_ru;
      document.getElementById("vis-quote").textContent = vis[`quote_${locale}`] || vis.quote_ru;
      document.getElementById("vis-hint-summary").textContent =
        locale === "ru" ? "💡 Зацепка и возможная хитрость" : "💡 Clue & Master Twist";
      document.getElementById("vis-hint").textContent = vis[`hint_${locale}`] || vis.hint_ru;

      const chips = VisitorResolver.describeTaskChips(vis, catalogs.ingredientsById, locale);
      const cRow = document.getElementById("vis-constraints-row");
      if (chips.length > 0) {
        cRow.classList.remove("hidden");
        cRow.innerHTML = chips.map((c) => `<span class="constraint-chip">${c}</span>`).join("");
      } else {
        cRow.classList.add("hidden");
        cRow.innerHTML = "";
      }
    }
  }

  // 3. Cauldron Readout & Lab Apparatus
  document.getElementById("cauldron-title").textContent = shop.forensicMode
    ? locale === "ru"
      ? "Тигель экспертизы"
      : "Forensic Crucible"
    : locale === "ru"
    ? "Медный котёл"
    : "Copper Cauldron";

  const concBtn = document.getElementById("btn-app-concentrate");
  const distBtn = document.getElementById("btn-app-distill");
  const ventBtn = document.getElementById("btn-app-vent");
  concBtn.classList.toggle("hidden", shop.forensicMode);
  distBtn.classList.toggle("hidden", shop.forensicMode);
  ventBtn.classList.toggle("hidden", shop.forensicMode);
  concBtn.textContent = `🔥II·${shop.apparatusLeft}`;
  distBtn.textContent = `💧${shop.apparatusLeft}`;
  ventBtn.textContent = `❄️${shop.apparatusLeft}`;
  const baseImps = ["aqua", "heat", "chill", "grease", "spirit", "metal", "crystal"];
  const maxInstab = shop.getExplosionThreshold();
  const canConcentrate =
    !shop.forensicMode &&
    shop.apparatusLeft > 0 &&
    shop.potIngredients.length > 0 &&
    shop.potInstability + 1 < maxInstab &&
    shop.potState.properties.some((p) => Number(shop.potPotency?.[p] || 1) < 2);
  const canDistill =
    !shop.forensicMode &&
    shop.apparatusLeft > 0 &&
    shop.potState.properties.length > 1 &&
    shop.potState.properties.some((p) => baseImps.includes(p));
  const canVent = !shop.forensicMode && shop.apparatusLeft > 0 && shop.potInstability > 0;
  concBtn.disabled = !canConcentrate;
  distBtn.disabled = !canDistill;
  ventBtn.disabled = !canVent;

  const pips = Array.from({ length: maxInstab }, (_, idx) =>
    idx < shop.potInstability ? "⚡" : "○"
  ).join(" ");
  document.getElementById("instability-pips").textContent = pips;
  document
    .getElementById("instability-box")
    .classList.toggle("instab-warn", shop.potInstability >= maxInstab - 1);

  if (shop.potIngredients.length === 0) {
    document.getElementById("pot-step-trail").textContent =
      locale === "ru" ? "Шаги: 0/5" : "Steps: 0/5";
  } else {
    const icons = shop.potIngredients
      .map((id) => `${catalogs.ingredientsById[id]?.icon || "•"} ${ingName(id)}`)
      .join(" → ");
    document.getElementById("pot-step-trail").textContent = `(${shop.potIngredients.length}/5) ${icons}`;
  }

  document.getElementById("potion-sensory").textContent =
    VisitorResolver.describePotionSensory(
      shop.potState.properties,
      catalogs.propertiesById,
      locale
    );

  const propsWrap = document.getElementById("potion-props-list");
  propsWrap.innerHTML = "";
  for (const pid of shop.potState.properties) {
    const pMeta = catalogs.propertiesById[pid] || {};
    const isPot2 = Number(shop.potPotency?.[pid] || 1) >= 2;
    const chip = document.createElement("span");
    chip.className = `prop-chip ${isPot2 ? "potency-2" : ""}`;
    chip.style.borderColor = pMeta.color || "#d4a445";
    const potBadge = isPot2 ? `<span class="potency-roman">II</span>` : "";
    chip.innerHTML = `<span style="width:7px;height:7px;border-radius:50%;background:${
      pMeta.color || "#d4a445"
    }"></span>${propName(pid)}${potBadge}`;
    propsWrap.appendChild(chip);
  }

  // Live Verdict & Penalty / Forensic Match Preview
  const verdictEl = document.getElementById("potion-verdict-hint");
  verdictEl.className = "verdict-preview";
  if (shop.forensicMode && fc && shop.potIngredients.length > 0) {
    const fev = ForensicGenerator.evaluateReconstruction(
      fc,
      shop.potState.properties,
      shop.potIngredients,
      shop.potInstability,
      catalogs.propertiesById
    );
    if (fev.matched) {
      verdictEl.classList.add("v-clean");
      verdictEl.textContent =
        locale === "ru"
          ? "✓ 100% СОВПАДЕНИЕ УЛИК! Сдавай реконструкцию инспектору!"
          : "✓ 100% FORENSIC MATCH! Submit reconstruction now!";
    } else {
      verdictEl.classList.add("v-tainted");
      verdictEl.textContent = fev[`diff_${locale}`] || fev.diff_ru;
    }
  } else if (vis && shop.potIngredients.length > 0) {
    const preview = VisitorResolver.evaluatePotionForVisitor(
      vis,
      shop.potState.properties,
      shop.potIngredients,
      shop.potPotency
    );
    const hasMasterPot2 = Object.values(shop.potPotency || {}).some((lv) => Number(lv) >= 2);
    if (preview.outcome === "twist") {
      verdictEl.classList.add("v-twist");
      verdictEl.textContent =
        locale === "ru"
          ? `✨ ХИТРОСТЬ МАСТЕРА готова к подаче!${hasMasterPot2 ? " (+20% за Концентрат II!)" : ""}`
          : `✨ MASTER TWIST ready to serve!${hasMasterPot2 ? " (+20% Potency II bonus!)" : ""}`;
    } else if (preview.outcome === "clean") {
      verdictEl.classList.add("v-clean");
      verdictEl.textContent =
        locale === "ru"
          ? `✓ Чистая формула — все условия соблюдены.${hasMasterPot2 ? " (+20% за Концентрат II!)" : ""}`
          : `✓ Clean formula — all conditions met.${hasMasterPot2 ? " (+20% Potency II bonus!)" : ""}`;
    } else if (preview.outcome === "tainted") {
      verdictEl.classList.add("v-tainted");
      const badNames = preview.tainted_by.map((p) => propName(p)).join(", ");
      verdictEl.textContent =
        locale === "ru"
          ? `⚠️ Примесь (${badNames}): урезанная плата и скандал в газете!`
          : `⚠️ Impurity (${badNames}): reduced pay & Gazette scandal!`;
    } else if (preview.violation === "weak_potency") {
      verdictEl.classList.add("v-tainted");
      verdictEl.textContent =
        locale === "ru"
          ? "🔥 Нужен Концентрат II! Нажми 🔥II или насыть свойство повторно."
          : "🔥 Needs Potency II! Press 🔥II or reinforce the property.";
    } else {
      verdictEl.classList.add("v-danger");
      const estFine =
        preview.fine +
        Number(shop.cityEvent?.fine_delta || 0) +
        (shop.day > 2 ? (shop.day - 2) * 2 : 0);
      verdictEl.textContent =
        locale === "ru"
          ? `⛔ Не сдавай так: штраф -${estFine} 🪙, -18 ★, +16% 👁 и выговор ☠!`
          : `⛔ Do not serve yet: -${estFine} 🪙 fine, -18 ★, +16% 👁 & +1 ☠ strike!`;
    }
  } else {
    verdictEl.textContent = "";
  }

  // Guild Experimental Bounty Instant Turn-In Button
  const matchedBounty = shop.getMatchingGuildBounty();
  const btyBtn = document.getElementById("btn-turnin-bounty");
  if (matchedBounty && !shop.forensicMode) {
    btyBtn.classList.remove("hidden");
    const bTitle = matchedBounty[`title_${locale}`] || matchedBounty.title_ru;
    btyBtn.textContent =
      locale === "ru"
        ? `⚗️ Сдать в Гильдию: «${bTitle}» (+${matchedBounty.reward_gold} 🪙)`
        : `⚗️ Submit Guild Assay: "${bTitle}" (+${matchedBounty.reward_gold} 🪙)`;
  } else {
    btyBtn.classList.add("hidden");
  }

  const serveBtn = document.getElementById("btn-serve");
  const dumpBtn = document.getElementById("btn-dump");
  const refuseBtn = document.getElementById("btn-refuse");
  serveBtn.disabled = shop.potIngredients.length === 0;
  dumpBtn.disabled = shop.potIngredients.length === 0;
  if (shop.forensicMode && fc) {
    const fPay = Number(fc.reward_gold || 30) + Number(shop.cityEvent?.forensic_bonus_gold || 0);
    const fSus =
      Number(fc.suspicion_relief || 15) + Number(shop.cityEvent?.forensic_bonus_sus || 0);
    serveBtn.textContent = t("btn_forensic_submit", { pay: fPay, sus: fSus });
    refuseBtn.textContent = t("btn_forensic_exit");
    dumpBtn.textContent = t("btn_dump");
  } else {
    serveBtn.textContent = t("btn_serve");
    refuseBtn.textContent = t("btn_refuse");
    dumpBtn.textContent = `${t("btn_dump")} · ♻️${shop.slagVat || 0}/3`;
  }

  renderBottleShelves(shop.forensicMode ? null : vis);
}

function previewHoverReaction(ingId) {
  const bar = document.getElementById("reaction-hover-preview");
  if (!bar) return;
  const meta = catalogs.ingredientsById[ingId];
  if (!meta) return;

  if (shop.potIngredients.length === 0) {
    const pNames = meta.is_occult && !shop.revealedOccult[ingId]
      ? t("occult_unknown")
      : (meta.properties || []).map((p) => propName(p)).join(", ");
    bar.textContent =
      locale === "ru"
        ? `${meta.icon} ${ingName(ingId)} → создаст основу: ${pNames}`
        : `${meta.icon} ${ingName(ingId)} → starts base: ${pNames}`;
    return;
  }

  if (meta.is_occult && !shop.revealedOccult[ingId]) {
    bar.textContent =
      locale === "ru"
        ? `🔮 ${ingName(ingId)}: неизвестная реакция Seed — проверь лакмусом или рискни!`
        : `🔮 ${ingName(ingId)}: unknown Seed reaction — use Litmus or take the risk!`;
    return;
  }

  const sim = ReactionRuleEngine.applyStep(
    shop.potState,
    ingId,
    catalogs.ingredientsById,
    shop.world.rules,
    6
  );
  if (!sim.ok) {
    bar.textContent =
      locale === "ru"
        ? `💥 ОПАСНО: добавление «${ingName(ingId)}» перегрузит и взорвёт котёл!`
        : `💥 DANGER: adding "${ingName(ingId)}" will overflow and explode the pot!`;
    return;
  }
  const nextVol =
    shop.potInstability +
    Number(meta.volatile || 0) +
    (sim.state.hasProperty("blaze") && !shop.potState.hasProperty("blaze") ? 1 : 0);
  if (nextVol >= shop.getExplosionThreshold()) {
    bar.textContent =
      locale === "ru"
        ? `💥 ВЗРЫВООПАСНО (${nextVol}/${shop.getExplosionThreshold()} ⚡): сначала остуди котёл Морозной солью!`
        : `💥 EXPLOSION RISK (${nextVol}/${shop.getExplosionThreshold()} ⚡): cool the pot with Frost Salt first!`;
    return;
  }
  const resProps = sim.state.properties.map((p) => propName(p)).join(", ");
  bar.textContent =
    sim.transitions.length > 0
      ? locale === "ru"
        ? `✨ Реакция с «${ingName(ingId)}» → в котле будет: ${resProps}`
        : `✨ Reaction with "${ingName(ingId)}" → yields: ${resProps}`
      : locale === "ru"
      ? `+ «${ingName(ingId)}» → в котле будет: ${resProps}`
      : `+ "${ingName(ingId)}" → pot becomes: ${resProps}`;
}

function getOrderedIngredientClasses() {
  if (catalogs.ingredientClassesList && catalogs.ingredientClassesList.length > 0) {
    return catalogs.ingredientClassesList;
  }
  return [
    { id: "bases", icon: "🫙", color: "#38bdf8", tint: "rgba(56,189,248,0.14)", short_ru: "Основы", short_en: "Bases", name_ru: "Основы", name_en: "Bases" },
    { id: "minerals", icon: "⛏️", color: "#2dd4bf", tint: "rgba(45,212,191,0.14)", short_ru: "Руды", short_en: "Minerals", name_ru: "Руды", name_en: "Minerals" },
    { id: "occult", icon: "🔮", color: "#c084fc", tint: "rgba(192,132,252,0.16)", short_ru: "Seed", short_en: "Relics", name_ru: "Seed", name_en: "Relics" },
  ];
}

function renderBottleShelves(vis) {
  document.getElementById("shelf-title").textContent = t("shelf_title");
  document.getElementById("litmus-indicator").textContent = `🔍${shop.testDropsLeft}`;

  const stagger = enableShelfEntrance;
  let classIdx = 0;

  const classesList = getOrderedIngredientClasses();
  if (shelfFilter !== "all" && !classesList.some((c) => c.id === shelfFilter)) {
    shelfFilter = classesList[0]?.id || "all";
  }

  const allBtn = document.getElementById("btn-shelf-all");
  if (allBtn) {
    allBtn.textContent = `⊞ ${t("shelf_all_classes")}`;
    allBtn.classList.toggle("active", shelfFilter === "all");
  }

  const isFreeSample = shop.forensicMode;
  const classGrid = document.getElementById("shelf-class-grid");
  classGrid.innerHTML = "";

  for (const cls of classesList) {
    const clsItems = catalogs.ingredientsList.filter(
      (i) => (i.class_id || i.category) === cls.id
    );
    const totalStock = clsItems.reduce((sum, i) => sum + (shop.stockById[i.id] || 0), 0);
    const miniIcons = clsItems
      .slice(0, 6)
      .map((i) => `<span>${i.icon || "🧪"}</span>`)
      .join("");
    const overflowHtml =
      clsItems.length > 6 ? `<span class="class-tile-more">+${clsItems.length - 6}</span>` : "";

    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = `class-square-tile ${shelfFilter === cls.id ? "active" : ""}`;
    tile.style.setProperty("--cls-color", cls.color || "#d4a445");
    tile.style.setProperty("--cls-tint", cls.tint || "rgba(212,164,69,0.14)");
    tile.title = `${cls[`name_${locale}`] || cls.name_ru}: ${
      cls[`desc_${locale}`] || cls.desc_ru || ""
    }`;

    tile.innerHTML = `
      <div class="class-tile-top">
        <span class="class-tile-crest">${cls.icon || "⚗️"}</span>
        <span class="class-tile-stock">${isFreeSample ? "∞" : `×${totalStock}`}</span>
      </div>
      <div class="class-tile-mini-items">${miniIcons}${overflowHtml}</div>
      <div class="class-tile-label">${cls[`short_${locale}`] || cls.short_ru || cls.id}</div>
    `;

    tile.addEventListener("click", () => {
      shelfFilter = shelfFilter === cls.id ? "all" : cls.id;
      renderBottleShelves(shop.forensicMode ? null : shop.getCurrentVisitor());
    });
    if (stagger) {
      tile.classList.add("anim-in");
      tile.style.animationDelay = `${classIdx * 0.045}s`;
      classIdx++;
    }
    classGrid.appendChild(tile);
  }

  const bannedSet = new Set(vis?.banned_ingredients || []);
  const container = document.getElementById("shelves-container");
  container.innerHTML = "";

  let cardIdx = 0;

  for (const cls of classesList) {
    if (shelfFilter !== "all" && shelfFilter !== cls.id) continue;
    const items = catalogs.ingredientsList.filter(
      (i) => (i.class_id || i.category) === cls.id
    );
    if (items.length === 0) continue;

    const wrap = document.createElement("div");
    const heading = document.createElement("div");
    heading.className = "shelf-group-title";
    heading.style.color = cls.color || "var(--brass-bright)";
    heading.innerHTML = `
      <span>${cls.icon || "⚗️"} ${cls[`name_${locale}`] || cls.name_ru}</span>
      <span style="font-size:0.66rem;color:var(--text-muted);">${items.length} ${
        locale === "ru" ? "шт." : "types"
      }</span>
    `;
    wrap.appendChild(heading);

    if (shelfFilter === cls.id && (cls[`desc_${locale}`] || cls.desc_ru)) {
      const desc = document.createElement("div");
      desc.className = "shelf-group-desc";
      desc.textContent = cls[`desc_${locale}`] || cls.desc_ru;
      wrap.appendChild(desc);
    }

    const grid = document.createElement("div");
    grid.className = "shelf-cards-grid";

    for (const ing of items) {
      const qty = shop.stockById[ing.id] || 0;
      const isOcc = Boolean(ing.is_occult);
      const isKnownOcc = Boolean(shop.revealedOccult[ing.id]);
      const isBanned = bannedSet.has(ing.id);

      const card = document.createElement("div");
      card.className = `bottle-card ${isOcc ? "bottle-occult" : ""} ${
        isBanned ? "bottle-banned" : ""
      } ${!isFreeSample && qty <= 0 ? "bottle-empty" : ""}`;
      card.style.setProperty("--cls-color", cls.color || "#d4a445");
      card.style.setProperty("--cls-tint", cls.tint || "rgba(212,164,69,0.12)");
      card.title = ing[`description_${locale}`] || ing.description_ru;

      let topVolHtml = "";
      if (isBanned) {
        topVolHtml = `<span class="mini-vol hot">🚫</span>`;
      } else if (ing.volatile > 0) {
        topVolHtml = `<span class="mini-vol hot">⚡+${ing.volatile}</span>`;
      } else if (ing.volatile < 0) {
        topVolHtml = `<span class="mini-vol cool">❄️${ing.volatile}</span>`;
      }

      let propsHtml = "";
      if (isOcc && !isKnownOcc) {
        propsHtml = `<span class="mini-prop" style="border-left-color:#c084fc;color:#e9d5ff;">??? Seed</span>`;
      } else if (isOcc && isKnownOcc) {
        const sec = shop.world.occult_secrets[ing.id] || {};
        propsHtml = `<span class="mini-prop" style="border-left-color:#c084fc;color:#f3e8ff;">${
          catalogs.propertiesById[sec.trigger_property]?.symbol || ""
        }→<b>${propName(sec.gift_property)}</b></span>`;
      } else {
        propsHtml = (ing.properties || [])
          .map((pid) => {
            const pMeta = catalogs.propertiesById[pid] || {};
            return `<span class="mini-prop" style="border-left-color:${
              pMeta.color || "#d4a445"
            }">${pMeta.symbol || ""}${propName(pid)}</span>`;
          })
          .join("");
      }

      card.innerHTML = `
        <div class="bottle-top">
          <span class="bottle-class-tag">${cls.icon || "•"}${topVolHtml}</span>
          <span class="stock-badge ${!isFreeSample && qty <= 0 ? "zero" : ""}">${
            isFreeSample ? "∞" : `×${qty}`
          }</span>
        </div>
        <div class="bottle-center-socket">${ing.icon || "🧪"}</div>
        <div class="bottle-bottom">
          <span class="bottle-name">${ingName(ing.id)}</span>
          <div class="bottle-props-line">${propsHtml}</div>
        </div>
      `;

      card.addEventListener("mouseenter", () => previewHoverReaction(ing.id));
      card.addEventListener("click", () => handlePourIngredient(ing.id, card));
      card.dataset.ingId = ing.id;

      if (isOcc && !isKnownOcc && shop.testDropsLeft > 0) {
        const litBtn = document.createElement("button");
        litBtn.type = "button";
        litBtn.className = "litmus-corner-btn";
        litBtn.title =
          locale === "ru" ? "🔍 Бесплатная проба лакмусом" : "🔍 Free Litmus Reveal";
        litBtn.textContent = "🔍";
        litBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const res = shop.testOccultWithLitmus(ing.id);
          if (res.ok && res.secret) {
            playSfx("react");
            showToast(
              `🔮 ${ingName(ing.id)}: ${propName(res.secret.trigger_property)} → ${propName(
                res.secret.gift_property
              )}!`
            );
            saveToStorage();
            renderAll();
          }
        });
        card.appendChild(litBtn);
      }

      if (stagger) {
        card.classList.add("anim-in");
        card.style.animationDelay = `${Math.min(cardIdx * 0.03, 0.5)}s`;
        cardIdx++;
      }
      grid.appendChild(card);
    }

    wrap.appendChild(grid);
    container.appendChild(wrap);
  }

  // Entrance stagger fires only on explicit re-open (boot / new day), not on every pour
  enableShelfEntrance = false;
}

function handlePourIngredient(ingId, cardEl) {
  const res = shop.pourIngredient(ingId);
  if (!res.ok) {
    if (res.error === "out_of_stock") {
      showToast(
        locale === "ru"
          ? "Склянка пуста! Пополни у старьёвщика вечером."
          : "Phial empty! Restock at night.",
        true
      );
    } else if (res.error === "pot_full") {
      showToast(
        locale === "ru" ? "Котёл полон (5/5)!" : "Cauldron full (5/5)!",
        true
      );
    }
    return;
  }

  if (res.exploded) {
    playSfx("boom");
    const cCard = document.getElementById("cauldron-card");
    cCard.classList.remove("exploded-flash");
    void cCard.offsetWidth;
    cCard.classList.add("exploded-flash");
    showToast(t("pot_exploded", { sus: res.suspicion_added || 14 }), true);
  } else if (res.transitions && res.transitions.length > 0) {
    playSfx("react");
    const tr = res.transitions[0];
    showToast(
      `✨ ${propName(tr.input_property)} + ${ingName(tr.reagent)} → ${propName(
        tr.output_property
      )}!`
    );
  } else if (res.revealed_secret && res.revealed_secret.gift_property) {
    playSfx("react");
    showToast(
      `🔮 ${ingName(ingId)}: ${propName(res.revealed_secret.trigger_property)} → ${propName(
        res.revealed_secret.gift_property
      )}!`
    );
  } else {
    playSfx("pour");
  }

  // Visual splash feedback: canvas flash ring + holder pulse + card ripple
  pourFlashUntil = performance.now() + 400;
  const holder = document.querySelector(".canvas-holder");
  if (holder) {
    holder.classList.remove("flash");
    void holder.offsetWidth;
    holder.classList.add("flash");
  }

  saveToStorage();
  renderAll();

  // Re-apply the ripple to the freshly rendered card (renderAll rebuilt the DOM)
  const fresh = document.querySelector(`.bottle-card[data-ing-id="${ingId}"]`);
  if (fresh) {
    fresh.classList.add("pour-ripple");
    setTimeout(() => fresh.classList.remove("pour-ripple"), 520);
  }
}

function renderNightPhase() {
  document.getElementById("gazette-title").textContent = t("night_title");
  document.getElementById("gazette-date").textContent =
    locale === "ru"
      ? `Выпуск за День ${shop.day} · Вересковый переулок`
      : `Day ${shop.day} Issue · Heather Alley`;

  const artHost = document.getElementById("gazette-articles");
  artHost.innerHTML = "";
  if (shop.todayNews.length === 0) {
    artHost.innerHTML = `<div class="gazette-item">${
      locale === "ru"
        ? "ТИХАЯ СМЕНА: Ночь в переулке прошла без громких происшествий."
        : "QUIET SHIFT: The alley slept peacefully without scandal."
    }</div>`;
  } else {
    for (const n of shop.todayNews) {
      const div = document.createElement("div");
      div.className = "gazette-item";
      div.textContent = n[`news_${locale}`] || n.news_ru;
      artHost.appendChild(div);
    }
  }

  const rent = shop.getDailyRent();
  document.getElementById("night-rent-note").textContent =
    shop.gold >= rent
      ? locale === "ru"
        ? `Казна: ${shop.gold} 🪙 · Вечерняя аренда: ${rent} 🪙 (свободно на покупки: ${
            shop.gold - rent
          } 🪙)`
        : `Purse: ${shop.gold} 🪙 · Nightly rent: ${rent} 🪙 (${shop.gold - rent} 🪙 free to spend)`
      : locale === "ru"
      ? `⚠️ В казне ${shop.gold} 🪙, а аренда ${rent} 🪙 — грозит долговая тюрьма!`
      : `⚠️ Purse ${shop.gold} 🪙 < Rent ${rent} 🪙 — eviction looms!`;

  const bribeBtn = document.getElementById("btn-bribe");
  bribeBtn.textContent = t("btn_bribe");
  bribeBtn.disabled = shop.gold < 18 || shop.suspicion <= 0;

  const strikeBtn = document.getElementById("btn-clear-strike");
  strikeBtn.classList.toggle("hidden", shop.strikes <= 0);
  strikeBtn.textContent = t("btn_clear_strike");
  strikeBtn.disabled = shop.gold < 20;

  const nextBtn = document.getElementById("btn-next-day");
  const isFinalNight = shop.day >= 7 && !shop.endlessMode;
  nextBtn.textContent = isFinalNight
    ? locale === "ru"
      ? `🏆 Оплатить аренду (${rent} 🪙) и завершить 7-й день Победой!`
      : `🏆 Pay Rent (${rent} 🪙) & Claim Day 7 Victory!`
    : t("btn_next_day", { rent });

  // Night Apprentice Expeditions
  document.getElementById("expeditions-title").textContent =
    locale === "ru" ? "🌙 Ночные вылазки подмастерья" : "🌙 Apprentice Night Expeditions";
  document.getElementById("expeditions-sub").textContent = shop.expeditionDone
    ? locale === "ru"
      ? "✓ Подмастерье уже вернулся с вылазки этой ночью"
      : "✓ Apprentice already returned from tonight's expedition"
    : locale === "ru"
    ? "Одна вылазка за ночь — сбор реагентов или слежка за Фантомом"
    : "One dispatch per night — forage reagents or tail the Phantom";
  document.getElementById("market-gold-badge").textContent = `🪙 ${shop.gold}`;

  const expDefs = [
    {
      id: "exp_marsh",
      cost: 6,
      title_ru: "🌿 Болотный сбор",
      title_en: "🌿 Marsh Forage",
      desc_ru: "3 обычные склянки (0% 👁)",
      desc_en: "3 mundane phials (0% 👁)",
    },
    {
      id: "exp_mine",
      cost: 9,
      title_ru: "⛏️ Старые штольни",
      title_en: "⛏️ Deep Mineshaft",
      desc_ru: "2 склянки + 1 Реликвия Seed (+6% 👁)",
      desc_en: "2 phials + 1 Seed Relic (+6% 👁)",
    },
    {
      id: "exp_tail",
      cost: 10,
      title_ru: "🕵️ Слежка по крышам",
      title_en: "🕵️ Rooftop Surveillance",
      desc_ru: "-8% 👁 Дозора, +1 улика Фантома и 1 склянка",
      desc_en: "-8% 👁 Watch, +1 Phantom clue & 1 phial",
    },
  ];
  const expGrid = document.getElementById("expeditions-grid");
  expGrid.innerHTML = "";
  for (const ex of expDefs) {
    const eCard = document.createElement("div");
    eCard.className = `upgrade-card ${shop.expeditionDone ? "owned" : ""}`;
    eCard.innerHTML = `
      <div>
        <div style="font-weight:700;font-size:0.78rem;color:#fde68a;">
          ${ex[`title_${locale}`]}
        </div>
        <div style="font-size:0.7rem;color:var(--text-muted);margin-top:2px;">
          ${ex[`desc_${locale}`]}
        </div>
      </div>
    `;
    const eBtn = document.createElement("button");
    eBtn.type = "button";
    eBtn.className = "buy-btn";
    eBtn.disabled = shop.expeditionDone || shop.gold < ex.cost;
    eBtn.textContent = shop.expeditionDone ? "✓" : `${ex.cost} 🪙`;
    eBtn.addEventListener("click", () => {
      const er = shop.performNightAction(ex.id);
      if (er.ok) {
        playSfx("react");
        const lootTxt = (er.loot || []).map((id) => ingName(id)).join(", ");
        const clueTxt = er.clue_added
          ? locale === "ru"
            ? ` · 🕸️ Улика Фантома (${er.clues_found}/3)!`
            : ` · 🕸️ Phantom Clue (${er.clues_found}/3)!`
          : "";
        showToast(`🌙 ${lootTxt}${clueTxt}`);
        saveToStorage();
        renderAll();
      }
    });
    eCard.appendChild(eBtn);
    expGrid.appendChild(eCard);
  }

  // Workshop Upgrades
  document.getElementById("upgrades-title").textContent = t("upgrades_title");
  const upgGrid = document.getElementById("upgrades-grid");
  upgGrid.innerHTML = "";
  for (const u of catalogs.balance?.shop?.upgrades || []) {
    const owned = Boolean(shop.upgradesOwned[u.id]);
    const uCard = document.createElement("div");
    uCard.className = `upgrade-card ${owned ? "owned" : ""}`;
    uCard.innerHTML = `
      <div>
        <div style="font-weight:700;font-size:0.8rem;color:#f3e8ff;">
          ${u.icon} ${u[`name_${locale}`] || u.name_ru}
        </div>
        <div style="font-size:0.71rem;color:var(--text-muted);margin-top:2px;">
          ${u[`desc_${locale}`] || u.desc_ru}
        </div>
      </div>
    `;
    const bBtn = document.createElement("button");
    bBtn.type = "button";
    bBtn.className = "buy-btn";
    bBtn.disabled = owned || shop.gold < u.cost;
    bBtn.textContent = owned
      ? locale === "ru"
        ? "✓ Куплено"
        : "✓ Owned"
      : `${u.cost} 🪙`;
    bBtn.addEventListener("click", () => {
      if (shop.buyUpgrade(u.id).ok) {
        playSfx("react");
        saveToStorage();
        renderAll();
      }
    });
    uCard.appendChild(bBtn);
    upgGrid.appendChild(uCard);
  }

  // Night Peddler Stock (grouped/filtered by Alchemical Classes)
  document.getElementById("market-title").textContent = t("market_title");
  const mClassBar = document.getElementById("market-class-bar");
  const classesList = getOrderedIngredientClasses();
  if (mClassBar) {
    mClassBar.innerHTML = "";
    const allChip = document.createElement("button");
    allChip.type = "button";
    allChip.className = `filter-pill ${marketClassFilter === "all" ? "active" : ""}`;
    allChip.textContent = `⊞ ${t("shelf_all_classes")}`;
    allChip.addEventListener("click", () => {
      marketClassFilter = "all";
      renderNightPhase();
    });
    mClassBar.appendChild(allChip);

    for (const cls of classesList) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-pill ${marketClassFilter === cls.id ? "active" : ""}`;
      chip.textContent = `${cls.icon} ${cls[`short_${locale}`] || cls.short_ru}`;
      chip.addEventListener("click", () => {
        marketClassFilter = cls.id;
        renderNightPhase();
      });
      mClassBar.appendChild(chip);
    }
  }

  const mGrid = document.getElementById("market-grid");
  mGrid.innerHTML = "";
  for (const ing of catalogs.ingredientsList) {
    const cid = ing.class_id || ing.category;
    if (marketClassFilter !== "all" && cid !== marketClassFilter) continue;
    const clsMeta = catalogs.ingredientClassesById?.[cid] || {};
    const qty = shop.stockById[ing.id] || 0;
    const cost = shop.getIngredientBuyCost(ing.id);
    const row = document.createElement("div");
    row.className = "market-item";
    row.style.borderLeft = `3px solid ${clsMeta.color || "#d4a445"}`;
    row.innerHTML = `
      <div style="min-width:0;">
        <div style="font-weight:700;font-size:0.78rem;">
          <span title="${clsMeta[`name_${locale}`] || ""}">${clsMeta.icon || ""}</span>
          ${ing.icon || "•"} ${ingName(ing.id)} <span style="color:var(--brass-bright)">(×${qty})</span>
        </div>
      </div>
    `;
    const buyBtn = document.createElement("button");
    buyBtn.type = "button";
    buyBtn.className = "buy-btn";
    buyBtn.disabled = shop.gold < cost;
    buyBtn.textContent = `+1 (${cost} 🪙)`;
    buyBtn.addEventListener("click", () => {
      if (shop.buyNightStock(ing.id).ok) {
        playSfx("coin");
        saveToStorage();
        renderAll();
      }
    });
    row.appendChild(buyBtn);
    mGrid.appendChild(row);
  }
}

function renderEndingPhase() {
  const phase = shop.phase;
  const iconMap = {
    victory: "🏆",
    victory_detective: "🕵️‍♂️",
    defeat_arrest: "⛓️",
    defeat_debt: "📜",
    defeat_reputation: "☠️",
  };
  document.getElementById("ending-icon").textContent = iconMap[phase] || "🕯";
  const titleKeyMap = {
    victory: "victory_title",
    victory_detective: "victory_detective_title",
    defeat_arrest: "defeat_arrest_title",
    defeat_debt: "defeat_debt_title",
    defeat_reputation: "defeat_rep_title",
  };
  const descKeyMap = {
    victory: "victory_desc",
    victory_detective: "victory_detective_desc",
    defeat_arrest: "defeat_arrest_desc",
    defeat_debt: "defeat_debt_desc",
    defeat_reputation: "defeat_rep_desc",
  };
  document.getElementById("ending-title").textContent = t(titleKeyMap[phase] || "victory_title");
  document.getElementById("ending-desc").textContent = t(descKeyMap[phase] || "victory_desc");

  document.getElementById("ending-stats").innerHTML = `
    <span class="hud-chip chip-gold">🪙 ${shop.gold}</span>
    <span class="hud-chip chip-rep">★ ${shop.reputation}</span>
    <span class="hud-chip chip-sus">👁 ${shop.suspicion}%</span>
    <span class="hud-chip chip-strikes">☠ ${shop.strikes}/3</span>
  `;

  const chron = document.getElementById("ending-chronicle");
  chron.innerHTML = "";
  for (const item of shop.chronicleHistory) {
    const p = document.createElement("div");
    p.textContent = `[${locale === "ru" ? "Д" : "D"}${item.day}] ${
      item[`news_${locale}`] || item.news_ru
    }`;
    chron.appendChild(p);
  }

  const endBtn = document.getElementById("btn-endless");
  endBtn.classList.toggle("hidden", phase !== "victory" && phase !== "victory_detective");
  endBtn.textContent = t("btn_endless");
  document.getElementById("btn-restart-run").textContent = t("btn_restart");
}

function renderBountiesModal() {
  document.getElementById("bounties-heading").textContent =
    locale === "ru"
      ? `⚗️ Досье лавки: Контракты, Фракции и Фантом (День ${shop.day})`
      : `⚗️ Shop Dossier: Contracts, Factions & Phantom (Day ${shop.day})`;

  const host = document.getElementById("bounties-content");
  host.innerHTML = "";

  // 1. Three City Factions (`guild`, `watch`, `syndicate`)
  const fac = shop.factions || { guild: 50, watch: 50, syndicate: 50 };
  const facBox = document.createElement("div");
  facBox.className = "grim-section-box";
  facBox.innerHTML = `
    <h4>🏛️ ${
      locale === "ru"
        ? "Влияние в трёх кругах города (бонусы при ≥70)"
        : "City Factions Influence (perks active at ≥70)"
    }</h4>
    <div class="factions-row-grid">
      <div class="faction-pill-card ${Number(fac.guild) >= 70 ? "perk-unlocked" : ""}">
        <div><b>⚖️ ${locale === "ru" ? "Цех" : "Guild"}: ${fac.guild}</b></div>
        <div style="color:var(--text-muted);margin-top:2px;">${
          locale === "ru" ? "-3🪙 аренда, +1 прибор" : "-3🪙 rent, +1 apparatus"
        }</div>
      </div>
      <div class="faction-pill-card ${Number(fac.watch) >= 70 ? "perk-unlocked" : ""}">
        <div><b>🛡️ ${locale === "ru" ? "Дозор" : "Watch"}: ${fac.watch}</b></div>
        <div style="color:var(--text-muted);margin-top:2px;">${
          locale === "ru" ? "-8% 👁 утром, без конфиск." : "-8% 👁 dawn, no seizure"
        }</div>
      </div>
      <div class="faction-pill-card ${Number(fac.syndicate) >= 70 ? "perk-unlocked" : ""}">
        <div><b>🗡️ ${locale === "ru" ? "Тени" : "Syndicate"}: ${fac.syndicate}</b></div>
        <div style="color:var(--text-muted);margin-top:2px;">${
          locale === "ru" ? "+20% за twist, -2🪙 Seed" : "+20% twist pay, -2🪙 Seed"
        }</div>
      </div>
    </div>
  `;
  host.appendChild(facBox);

  // 2. Phantom Nemesis Dossier
  const nem = shop.nemesisState || {};
  if (nem.id) {
    const clues = Number(nem.clues_found || 0);
    const nemBox = document.createElement("div");
    nemBox.className = "grim-section-box";
    let statusBadge =
      locale === "ru" ? `Улик собрано: ${clues}/3` : `Clues gathered: ${clues}/3`;
    if (nem.unmasked) {
      statusBadge = locale === "ru" ? "✓ ФАНТОМ СХВАЧЕН!" : "✓ PHANTOM UNMASKED!";
    } else if (nem.colluded) {
      statusBadge = locale === "ru" ? "🗡️ ТАЙНЫЙ СГОВОР" : "🗡️ DARK COLLUSION";
    }
    const clueLines = [1, 2, 3]
      .map((idx) => {
        if (clues >= idx) {
          return `<div style="color:#fde68a;margin-top:3px;">✓ ${
            nem[`clue_${idx}_${locale}`] || nem[`clue_${idx}_ru`]
          }</div>`;
        }
        return `<div style="color:var(--text-muted);margin-top:3px;">🔒 ${
          locale === "ru"
            ? `Улика #${idx} скрыта (раскрой дело 🕵️ или отправь ночную слежку)`
            : `Clue #${idx} locked (solve a 🕵️ case or run rooftop surveillance)`
        }</div>`;
      })
      .join("");
    nemBox.innerHTML = `
      <div class="grim-rule-row">
        <h4>🎭 ${locale === "ru" ? "Охота на Фантома (6–7 день)" : "Hunt for the Phantom (Day 6–7)"}</h4>
        <span style="color:#f43f5e;font-weight:700;">${statusBadge}</span>
      </div>
      ${clueLines}
    `;
    host.appendChild(nemBox);
  }

  const infoBox = document.createElement("div");
  infoBox.className = "grim-section-box";
  infoBox.innerHTML = `
    <p style="color:var(--text-muted);">
      ${
        locale === "ru"
          ? "Свари подходящую смесь прямо в котле — появится фиолетовая кнопка мгновенной сдачи в Гильдию без траты очереди гостя!"
          : "Brew a matching formula right in your cauldron — a purple button will appear to cash it in without spending your current visitor!"
      }
    </p>
  `;
  host.appendChild(infoBox);

  for (const b of shop.dailyBounties) {
    const box = document.createElement("div");
    box.className = "grim-section-box";
    const statusBadge = b.completed
      ? `<span style="color:#4ade80;font-weight:700;">✓ ${
          locale === "ru" ? "Сдано" : "Completed"
        }</span>`
      : `<span style="color:var(--brass-bright);font-weight:700;">+${b.reward_gold} 🪙 · +6 ★</span>`;
    box.innerHTML = `
      <div class="grim-rule-row">
        <strong>${b[`title_${locale}`] || b.title_ru}</strong>
        ${statusBadge}
      </div>
      <div style="font-size:0.75rem;color:#bae6fd;">
        💡 ${b[`hint_${locale}`] || b.hint_ru || ""}
        ${
          b.gift_ingredient
            ? ` · 🎁 ${ingName(b.gift_ingredient)}`
            : ""
        }
      </div>
    `;
    host.appendChild(box);
  }

  // Reputation & Penalties reminder
  const rulesBox = document.createElement("div");
  rulesBox.className = "grim-section-box";
  rulesBox.innerHTML = `
    <h4>⚖️ ${locale === "ru" ? "Законы Цеха и Репутации" : "Guild Rules & Reputation"}</h4>
    <div>• ${
      locale === "ru"
        ? "Грубая ошибка / срыв условий гостя = денежный штраф (или конфискация склянки), -18 ★, +16% 👁 и +1 выговор Цеха ☠ (при 3/3 ☠ или 0 ★ лавку закроют!)."
        : "Botched brew / broken constraint = gold fine (or bottle seizure), -18 ★, +16% 👁 & +1 Guild Strike ☠ (3/3 ☠ or 0 ★ shuts down your shop!)."
    }</div>
    <div>• ${
      locale === "ru"
        ? "Серия из 3 чистых/хитрых сделок подряд автоматически списывает 1 выговор ☠!"
        : "3 clean/twist deals in a row automatically heals 1 Guild Strike ☠!"
    }</div>
    <div>• ${
      locale === "ru"
        ? "Репутация ≥75 ★ даёт +20% к оплате гостей и скидку -1 🪙 у старьёвщика."
        : "Reputation ≥75 ★ grants +20% customer payout & -1 🪙 night market discount."
    }</div>
  `;
  host.appendChild(rulesBox);
}

function renderGrimoireModal() {
  document.getElementById("grimoire-heading").textContent =
    locale === "ru" ? "📖 Гримуар и законы природы" : "📖 Grimoire & Natural Laws";
  const host = document.getElementById("grimoire-content");
  host.innerHTML = "";

  const occBox = document.createElement("div");
  occBox.className = "grim-section-box";
  occBox.innerHTML = `<h4>🔮 ${
    locale === "ru"
      ? `Тайные реликвии мира Seed «${shop.world.seed}»`
      : `Seed Relics ("${shop.world.seed}")`
  }</h4>`;
  for (const ing of catalogs.ingredientsList.filter((i) => i.is_occult)) {
    const row = document.createElement("div");
    row.className = "grim-rule-row";
    if (shop.revealedOccult[ing.id]) {
      const sec = shop.world.occult_secrets[ing.id] || {};
      row.innerHTML = `
        <span>${ing.icon} <b>${ingName(ing.id)}</b></span>
        <span style="color:#e9d5ff;">${propName(sec.trigger_property)} → <b>${propName(
          sec.gift_property
        )}</b> (+${propName(sec.solo_property)})</span>
      `;
    } else {
      row.innerHTML = `
        <span>${ing.icon} <b>${ingName(ing.id)}</b></span>
        <span style="color:var(--text-muted);">${t("occult_unknown")}</span>
      `;
    }
    occBox.appendChild(row);
  }
  host.appendChild(occBox);

  const discBox = document.createElement("div");
  discBox.className = "grim-section-box";
  discBox.innerHTML = `<h4>⚗️ ${
    locale === "ru"
      ? `Открытые реакции (${shop.discoveredRecipes.length})`
      : `Discovered Reactions (${shop.discoveredRecipes.length})`
  }</h4>`;
  if (shop.discoveredRecipes.length === 0) {
    discBox.innerHTML += `<div style="color:var(--text-muted);">${
      locale === "ru" ? "Смешай реагенты в котле для записи." : "Mix reagents in the pot to log."
    }</div>`;
  } else {
    for (const rec of shop.discoveredRecipes) {
      const r = document.createElement("div");
      r.className = "grim-rule-row";
      r.innerHTML = `
        <span>${propName(rec.input_property)} + <b>${ingName(rec.reagent)}</b></span>
        <span style="color:var(--brass-bright);font-weight:700;">→ ${propName(
          rec.output_property
        )}</span>
      `;
      discBox.appendChild(r);
    }
  }
  host.appendChild(discBox);

  const natBox = document.createElement("div");
  natBox.className = "grim-section-box";
  natBox.innerHTML = `<h4>📜 ${
    locale === "ru" ? "Шпаргалка природных реакций" : "Natural Alchemy Primer"
  }</h4>`;
  for (const line of NATURAL_CHEATSHEET[locale] || NATURAL_CHEATSHEET.ru) {
    const d = document.createElement("div");
    d.className = "grim-rule-row";
    d.textContent = line;
    natBox.appendChild(d);
  }
  host.appendChild(natBox);
}

function startBackgroundAnimation() {
  const c = document.getElementById("bg-canvas");
  if (!c) return;
  const ctx = c.getContext("2d");
  reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let W = 0,
    H = 0;
  let embers = [];
  let dust = [];

  function resize() {
    W = c.width = window.innerWidth;
    H = c.height = window.innerHeight;
    embers = [];
    for (let i = 0; i < 42; i++) embers.push(spawnEmber(true));
    dust = [];
    for (let i = 0; i < 70; i++) {
      dust.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.6 + 0.4,
        a: Math.random() * 0.3 + 0.08,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -(Math.random() * 0.22 + 0.04),
        tw: Math.random() * 6,
      });
    }
  }

  function spawnEmber(initial) {
    return {
      x: Math.random() * W,
      y: initial ? Math.random() * H : H + Math.random() * 40,
      r: Math.random() * 1.7 + 0.6,
      a: Math.random() * 0.5 + 0.2,
      vx: (Math.random() - 0.5) * 0.3,
      vy: -(Math.random() * 0.5 + 0.25),
      tw: Math.random() * 6,
      hue: Math.random() < 0.5 ? "251,191,36" : "234,120,40",
    };
  }

  function draw(ts) {
    const tSec = ts * 0.001;
    ctx.clearRect(0, 0, W, H);

    // Warm hearth glow rising from the bottom
    const glow = ctx.createLinearGradient(0, H, 0, H * 0.55);
    glow.addColorStop(0, "rgba(120, 60, 14, 0.22)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);

    // Dust motes
    for (const d of dust) {
      d.x += d.vx;
      d.y += d.vy;
      if (d.y < -4) {
        d.y = H + 4;
        d.x = Math.random() * W;
      }
      if (d.x < -4) d.x = W + 4;
      if (d.x > W + 4) d.x = -4;
      const tw = 0.6 + 0.4 * Math.sin(tSec * 1.6 + d.tw);
      ctx.fillStyle = `rgba(244, 222, 168, ${d.a * tw})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rising embers
    for (const e of embers) {
      e.x += e.vx + Math.sin(tSec * 1.2 + e.tw) * 0.18;
      e.y += e.vy;
      if (e.y < -6) Object.assign(e, spawnEmber(false));
      const tw = 0.5 + 0.5 * Math.sin(tSec * 4 + e.tw * 2.2);
      const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 3.4);
      grad.addColorStop(0, `rgba(${e.hue}, ${e.a * tw})`);
      grad.addColorStop(1, `rgba(${e.hue}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  resize();
  window.addEventListener("resize", resize);
  if (reduceMotion) {
    draw(0);
  } else {
    requestAnimationFrame(function loop(ts) {
      draw(ts);
      requestAnimationFrame(loop);
    });
  }
}

function startCauldronAnimation() {
  const canvas = document.getElementById("cauldron-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  function frame(ts) {
    const tSec = ts * 0.001;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const shake =
      shop && shop.potInstability >= shop.getExplosionThreshold() - 1
        ? Math.sin(tSec * 36) * 2.2
        : 0;
    ctx.save();
    ctx.translate(shake, 0);

    // Soft colored halo behind the pot, scaling with how many properties brew
    if (props.length > 0) {
      const leadColor =
        catalogs?.propertiesById?.[props[props.length - 1]]?.color || "#38bdf8";
      const haloR = 52 + props.length * 6 + Math.sin(tSec * 2.4) * 3;
      const halo = ctx.createRadialGradient(100, 100, 10, 100, 100, haloR);
      halo.addColorStop(0, hexToRgba(leadColor, 0.34));
      halo.addColorStop(1, hexToRgba(leadColor, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(100, 100, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Reaction flash ring when an ingredient just splashed in
    if (ts < pourFlashUntil) {
      const f = (pourFlashUntil - ts) / 400;
      ctx.strokeStyle = `rgba(255, 224, 130, ${0.7 * f})`;
      ctx.lineWidth = 3 * f + 0.5;
      ctx.beginPath();
      ctx.ellipse(100, 67, 42 + (1 - f) * 26, 13 + (1 - f) * 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Coals glow
    const fireFlicker = 0.8 + 0.2 * Math.sin(tSec * 9.5);
    const fireGrad = ctx.createRadialGradient(100, 152, 6, 100, 152, 56);
    fireGrad.addColorStop(0, `rgba(251, 191, 36, ${0.75 * fireFlicker})`);
    fireGrad.addColorStop(0.55, `rgba(234, 88, 12, ${0.4 * fireFlicker})`);
    fireGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = fireGrad;
    ctx.beginPath();
    ctx.ellipse(100, 152, 56, 16, 0, 0, Math.PI * 2);
    ctx.fill();

    // Vapors & sparks
    const props = shop?.potState?.properties || [];
    if (props.length > 0) {
      const hasSmoke = props.includes("smoke");
      const hasMist = props.includes("mist") || props.includes("veil");
      const hasGlow =
        props.includes("glow") || props.includes("truth") || props.includes("gold_sheen");

      if (hasSmoke || hasMist) {
        for (let i = 0; i < 5; i++) {
          const py = 58 - ((tSec * 20 + i * 11) % 46);
          const px = 78 + i * 10 + Math.sin(tSec * 2 + i) * 6;
          const alpha = Math.max(0, (py - 10) / 52) * 0.42;
          ctx.fillStyle = hasSmoke
            ? `rgba(75, 85, 99, ${alpha})`
            : `rgba(226, 232, 240, ${alpha})`;
          ctx.beginPath();
          ctx.arc(px, py, 7 + (i % 3) * 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (hasGlow) {
        for (let i = 0; i < 6; i++) {
          const sy = 62 - ((tSec * 25 + i * 9) % 50);
          const sx = 74 + i * 10 + Math.cos(tSec * 3 + i) * 6;
          ctx.fillStyle = "rgba(253, 224, 71, 0.88)";
          ctx.beginPath();
          ctx.arc(sx, sy, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Pot body
    const bodyGrad = ctx.createLinearGradient(50, 62, 150, 146);
    bodyGrad.addColorStop(0, "#5c341d");
    bodyGrad.addColorStop(0.5, "#3b2012");
    bodyGrad.addColorStop(1, "#1e1009");
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = "#c89246";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(100, 102, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rim & liquid
    ctx.fillStyle = "#140c08";
    ctx.beginPath();
    ctx.ellipse(100, 67, 41, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    if (props.length > 0) {
      const leadColor = catalogs?.propertiesById?.[props[props.length - 1]]?.color || "#38bdf8";
      // Wobbling liquid surface
      const surfY = 68 + Math.sin(tSec * 3.0) * 1.6;
      ctx.fillStyle = leadColor;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.ellipse(100, surfY, 37, 9.5 + Math.sin(tSec * 2.1) * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1.0;

      // Surface highlight crescent
      ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      ctx.beginPath();
      ctx.ellipse(94, surfY - 2.2, 16, 3.4, 0, Math.PI * 0.05, Math.PI * 0.95);
      ctx.fill();

      // Rising bubbles (vary size + horizontal wobble, pop near the surface)
      for (let i = 0; i < 12; i++) {
        const phase = (tSec * (0.7 + (i % 4) * 0.18) + i * 0.7) % 1;
        const by = surfY + 36 - phase * 40;
        const bx = 72 + ((i * 12.3) % 56) + Math.sin(tSec * 2.4 + i) * 3.2;
        const br = (1.2 + (i % 3)) * (0.5 + phase * 0.8);
        ctx.fillStyle = `rgba(255, 255, 255, ${0.5 * (1 - phase) + 0.1})`;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = "#e0ad58";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(100, 67, 42, 12, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

function wireEvents() {
  const handleToggleForensic = () => {
    const fc = shop.forensicCase;
    if (!fc) return;
    if (fc.solved || fc.failed) {
      showToast(
        fc.solved
          ? locale === "ru"
            ? "🕵️ Сегодняшнее дело уже блестяще раскрыто!"
            : "🕵️ Today's forensic case is already solved!"
          : locale === "ru"
          ? "🕵️ Попытки реконструкции по этому делу исчерпаны."
          : "🕵️ Reconstruction attempts for today's case are exhausted."
      );
      return;
    }
    const res = shop.performForensicAction("toggle");
    if (res.ok) {
      playSfx("pour");
      if (res.forensicMode) {
        showToast(t("forensic_mode_banner"));
      }
      saveToStorage();
      renderAll();
    }
  };

  document.getElementById("btn-open-forensic").addEventListener("click", handleToggleForensic);
  document.getElementById("btn-inline-forensic").addEventListener("click", handleToggleForensic);

  document.getElementById("btn-app-concentrate").addEventListener("click", () => {
    const res = shop.useApparatus("concentrate");
    if (res.ok) {
      playSfx("react");
      showToast(
        locale === "ru"
          ? `🔥 Концентрат II! «${propName(res.boosted)}» усилено (+1 ⚡, +20% к оплате)!`
          : `🔥 Potency II! "${propName(res.boosted)}" concentrated (+1 ⚡, +20% pay)!`
      );
      saveToStorage();
      renderAll();
    }
  });

  document.getElementById("btn-app-distill").addEventListener("click", () => {
    const res = shop.useApparatus("distill");
    if (res.ok) {
      playSfx("react");
      showToast(
        locale === "ru"
          ? `💧 Выпарена примесь «${propName(res.removed)}» без добавления шага!`
          : `💧 Filtered out "${propName(res.removed)}" without adding a step!`
      );
      saveToStorage();
      renderAll();
    }
  });

  document.getElementById("btn-app-vent").addEventListener("click", () => {
    const res = shop.useApparatus("vent");
    if (res.ok) {
      playSfx("pour");
      showToast(
        locale === "ru"
          ? "❄️ Тигель охлаждён (-1 ⚡ нагрева)!"
          : "❄️ Crucible cooled (-1 ⚡ instability)!"
      );
      saveToStorage();
      renderAll();
    }
  });

  document.getElementById("btn-turnin-bounty").addEventListener("click", () => {
    const res = shop.submitGuildBounty();
    if (!res.ok) return;
    playSfx("coin");
    const giftMsg = res.gift ? ` + 🎁 ${ingName(res.gift)}` : "";
    showToast(
      locale === "ru"
        ? `⚗️ Опыт принят Гильдией! +${res.pay} 🪙, +6 ★${giftMsg}`
        : `⚗️ Guild Assay Complete! +${res.pay} 🪙, +6 ★${giftMsg}`
    );
    saveToStorage();
    renderAll();
  });

  document.getElementById("btn-serve").addEventListener("click", () => {
    if (shop.forensicMode) {
      const fres = shop.performForensicAction("submit");
      if (!fres.ok) return;
      if (fres.solved) {
        playSfx("coin");
        const exactTxt = fres.eval?.exact_order
          ? locale === "ru"
            ? " (+8 🪙 за точный порядок!)"
            : " (+8 🪙 exact order bonus!)"
          : "";
        const clueNote = fres.nemesis_clue_unlocked
          ? locale === "ru"
            ? " · 🕸️ Новая улика Фантома!"
            : " · 🕸️ New Phantom Clue!"
          : "";
        showToast(
          locale === "ru"
            ? `🕵️ ДЕЛО РАСКРЫТО! +${fres.pay} 🪙${exactTxt}, -${fres.suspicion_relief}% 👁 Дозора, +10 ★!${clueNote}`
            : `🕵️ CASE SOLVED! +${fres.pay} 🪙${exactTxt}, -${fres.suspicion_relief}% 👁 Watch, +10 ★!${clueNote}`
        );
      } else if (fres.failed) {
        playSfx("boom");
        showToast(
          locale === "ru"
            ? `⛔ Экспертиза провалена (-8 🪙, -10 ★, +12% 👁)! ${fres.eval?.diff_ru || ""}`
            : `⛔ Investigation failed (-8 🪙, -10 ★, +12% 👁)! ${fres.eval?.diff_en || ""}`,
          true
        );
      } else {
        playSfx("boom");
        showToast(
          `⚠️ ${fres.eval?.[`diff_${locale}`] || fres.eval?.diff_ru} (${
            locale === "ru" ? `Осталась ${fres.attempts_left} попытка` : `${fres.attempts_left} try left`
          })`,
          true
        );
      }
      saveToStorage();
      renderAll();
      return;
    }

    const res = shop.serveCurrentVisitor();
    if (!res.ok) return;
    const r = res.resolution;
    if (r.pay > 0 && r.outcome !== "wrong") playSfx("coin");
    else playSfx("boom");

    if (r.outcome === "twist") {
      showToast(
        locale === "ru"
          ? `✨ ХИТРОСТЬ МАСТЕРА! +${r.pay} 🪙`
          : `✨ MASTER TWIST! +${r.pay} 🪙`
      );
    } else if (r.outcome === "tainted") {
      showToast(
        locale === "ru"
          ? `⚠️ С побочкой (+${r.pay} 🪙) — жди скандала в газете!`
          : `⚠️ Tainted brew (+${r.pay} 🪙) — expect Gazette fallout!`,
        true
      );
    } else if (r.outcome === "wrong") {
      const fineNote = r.confiscated_ingredient
        ? locale === "ru"
          ? `Конфискована склянка «${ingName(r.confiscated_ingredient)}»`
          : `Confiscated 1 ${ingName(r.confiscated_ingredient)}`
        : `-${r.fine_paid} 🪙`;
      showToast(
        locale === "ru"
          ? `⛔ ПРОВАЛ ЗАКАЗА! Штраф: ${fineNote}, -18 ★ и выговор Цеха ☠!`
          : `⛔ BOTCHED ORDER! Penalty: ${fineNote}, -18 ★ & +1 Guild Strike ☠!`,
        true
      );
    }
    saveToStorage();
    renderAll();
  });

  document.getElementById("btn-dump").addEventListener("click", () => {
    const dres = shop.dumpPot();
    if (dres?.recycled_ingredient) {
      playSfx("coin");
      showToast(
        locale === "ru"
          ? `♻️ Отстойник шлака (3/3) дал реагент: «${ingName(dres.recycled_ingredient)}»!`
          : `♻️ Slag Vat (3/3) crystallized 1 "${ingName(dres.recycled_ingredient)}"!`
      );
    } else {
      playSfx("pour");
    }
    saveToStorage();
    renderAll();
  });

  document.getElementById("btn-refuse").addEventListener("click", () => {
    if (shop.forensicMode) {
      shop.performForensicAction("toggle");
      saveToStorage();
      renderAll();
      return;
    }
    shop.refuseCurrentVisitor();
    saveToStorage();
    renderAll();
  });

  const allShelfBtn = document.getElementById("btn-shelf-all");
  if (allShelfBtn) {
    allShelfBtn.addEventListener("click", () => {
      shelfFilter = shelfFilter === "all" ? "bases" : "all";
      renderBottleShelves(shop.forensicMode ? null : shop.getCurrentVisitor());
    });
  }

  document.getElementById("btn-bribe").addEventListener("click", () => {
    if (shop.bribeWatch().ok) {
      playSfx("coin");
      showToast(
        locale === "ru"
          ? "🕵️ Патруль подкуплен (-22% Дозора)!"
          : "🕵️ Patrol bribed (-22% Watch)!"
      );
      saveToStorage();
      renderAll();
    }
  });

  document.getElementById("btn-clear-strike").addEventListener("click", () => {
    if (shop.clearGuildStrike().ok) {
      playSfx("coin");
      showToast(
        locale === "ru"
          ? "⚖️ Выговор Цеха снят (-1 ☠, +8 ★)!"
          : "⚖️ Guild Strike expunged (-1 ☠, +8 ★)!"
      );
      saveToStorage();
      renderAll();
    }
  });

  document.getElementById("btn-next-day").addEventListener("click", () => {
    if (shop.payRentAndStartNextDay().ok) {
      playSfx("coin");
      saveToStorage();
      enableShelfEntrance = true;
      renderAll();
    }
  });

  document.getElementById("btn-endless").addEventListener("click", () => {
    shop.continueEndlessAfterVictory();
    saveToStorage();
    renderAll();
  });

  document.getElementById("btn-restart-run").addEventListener("click", openSeedModal);

  // Bounties Modal
  const btyDrawer = document.getElementById("bounties-drawer");
  document.getElementById("btn-open-bounties").addEventListener("click", () => {
    renderBountiesModal();
    btyDrawer.classList.remove("hidden");
  });
  document.getElementById("btn-close-bounties").addEventListener("click", () => {
    btyDrawer.classList.add("hidden");
  });
  btyDrawer.addEventListener("click", (e) => {
    if (e.target === btyDrawer) btyDrawer.classList.add("hidden");
  });

  // Grimoire Drawer
  const grimDrawer = document.getElementById("grimoire-drawer");
  document.getElementById("btn-open-grimoire").addEventListener("click", () => {
    renderGrimoireModal();
    grimDrawer.classList.remove("hidden");
  });
  document.getElementById("btn-close-grimoire").addEventListener("click", () => {
    grimDrawer.classList.add("hidden");
  });
  grimDrawer.addEventListener("click", (e) => {
    if (e.target === grimDrawer) grimDrawer.classList.add("hidden");
  });

  // Seed Modal
  const seedModal = document.getElementById("seed-modal");
  document.getElementById("btn-open-seed").addEventListener("click", openSeedModal);
  document.getElementById("btn-close-seed").addEventListener("click", () => {
    seedModal.classList.add("hidden");
  });
  seedModal.addEventListener("click", (e) => {
    if (e.target === seedModal) seedModal.classList.add("hidden");
  });

  document.getElementById("btn-random-seed").addEventListener("click", () => {
    const prefixes = ["ВОРОН", "ТУМАН", "AURORA", "ЧУМА", "ЗВЕЗДА", "КОТЁЛ"];
    const p = prefixes[Math.floor(Math.random() * prefixes.length)];
    const num = Math.floor(10 + Math.random() * 980);
    const inp = document.getElementById("input-seed");
    inp.value = `${p}-${num}`;
    previewSeedHash(inp.value);
  });

  document.getElementById("input-seed").addEventListener("input", (e) => {
    previewSeedHash(e.target.value);
  });

  document.getElementById("btn-confirm-new-seed").addEventListener("click", () => {
    const val = document.getElementById("input-seed").value || "48291";
    shop.startNewRun(val);
    saveToStorage();
    seedModal.classList.add("hidden");
    showToast(
      locale === "ru"
        ? `🕯 Открыта лавка в мире Seed «${shop.world.seed}»!`
        : `🕯 Opened shop in Seed "${shop.world.seed}"!`
    );
    renderAll();
  });

  document.getElementById("btn-sfx-toggle").addEventListener("click", () => {
    sfxEnabled = !sfxEnabled;
    saveToStorage();
    renderSlimHeader();
  });

  document.getElementById("btn-lang-toggle").addEventListener("click", () => {
    locale = locale === "ru" ? "en" : "ru";
    document.documentElement.lang = locale;
    saveToStorage();
    renderAll();
  });
}

function openSeedModal() {
  const seedModal = document.getElementById("seed-modal");
  const inp = document.getElementById("input-seed");
  inp.value = shop.world?.seed || "48291";
  const presetHost = document.getElementById("preset-seeds-row");
  presetHost.innerHTML = "";
  for (const ps of catalogs.worldConfig.preset_seeds || ["48291", "ВОРОН-13", "AURORA-7"]) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hud-btn";
    b.textContent = ps;
    b.addEventListener("click", () => {
      inp.value = ps;
      previewSeedHash(ps);
    });
    presetHost.appendChild(b);
  }
  previewSeedHash(inp.value);
  seedModal.classList.remove("hidden");
}

function previewSeedHash(rawSeed) {
  const w = SeedGenerator.generateWorld(
    rawSeed,
    catalogs.worldConfig.generator_version,
    catalogs.propertiesList,
    catalogs.ingredientsList,
    catalogs.worldConfig
  );
  document.getElementById("seed-hash-readout").textContent = `World Hash: ${w.world_hash.slice(
    0,
    16
  )}…`;
}

async function boot() {
  catalogs = await loadCatalogs();
  shop = new ShopEngine(catalogs);
  if (!loadFromStorage()) {
    shop.startNewRun(catalogs.worldConfig.default_seed || "48291");
    saveToStorage();
  }
  wireEvents();
  applyLocaleUI();
  reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  enableShelfEntrance = true;
  renderAll();
  startBackgroundAnimation();
  startCauldronAnimation();
  dismissSplash();
}

function dismissSplash() {
  const splash = document.getElementById("splash");
  if (!splash) return;
  const sub = document.getElementById("splash-sub");
  if (sub) {
    sub.textContent =
      locale === "ru"
        ? "Лавка сомнительного алхимика"
        : "Shady Apothecary";
  }
  // Let the load bar finish, then fade out
  setTimeout(() => {
    splash.classList.add("gone");
    setTimeout(() => splash.remove(), 750);
  }, reduceMotion ? 120 : 1150);
}

boot();
