import {
  SeedGenerator,
  VisitorResolver,
  ShopEngine,
} from "./engine.js";

const STORAGE_KEY = "alchemix_shady_apothecary_v3";

const ARCHETYPE_LABELS = {
  ru: {
    thief: "Ночной взломщик",
    innkeeper: "Трактирщик",
    guard: "Городской Дозор",
    noble: "Благородный дом",
    smuggler: "Контрабанда",
    witch: "Ведьмовской круг",
    monk: "Служитель обители",
    artisan: "Мастеровой цех",
    inquisitor: "Ревизор Инквизиции",
    commoner: "Житель квартала",
    artist: "Сцена и ярмарка",
    doctor: "Чумной лазарет",
  },
  en: {
    thief: "Night Burglar",
    innkeeper: "Innkeeper",
    guard: "City Watch",
    noble: "Noble House",
    smuggler: "Contraband",
    witch: "Coven",
    monk: "Abbey Scribe",
    artisan: "Guild Artisan",
    inquisitor: "Inquisition Auditor",
    commoner: "Townsfolk",
    artist: "Stage & Fair",
    doctor: "Plague Ward",
  },
};

const NATURAL_CHEATSHEET = {
  ru: [
    "💧 Родниковая вода → затем 🔥 Уголь саламандры = 🌫 Густой туман (а если плеснуть воду в уже горящий жар/пламя — повалит 💨 Едкий дым!)",
    "🛢 Каменное масло + 🔥 Уголь саламандры = 🔥 Жидкое пламя",
    "🧪 Купорос + ⚙️ Железная окалина = 🧪 Коррозия (съедает замки и железо)",
    "💧 Родниковая вода + 🌋 Чёрная сера = 🧪 Едкость + 💨 Дым (а ❄️ Морозная соль очищает Дым и гасит Нестабильность котла!)",
    "🍯 Дикий мёд + ❄️ Морозная соль = 💎 Очищение (нейтрализует Яд и Кислоту)",
    "🍷 Виноградный спирт + 🌿 Сон-трава = 🌀 Забвение (стирает недавнюю память)",
    "🍄 Бледная поганка + 🌿 Сон-трава = 💀 Мнимая смерть (убирает смертельный Яд, оставляя летаргию!)",
    "🌫 Туман + ✨ Светлячковая пыль + ❄️ Морозная соль = 👤 Незримость (гасит предательское свечение!)",
    "🍷 Виноградный спирт + 🍯 Дикий мёд + ✨ Светлячковая пыль = 👁 Сыворотка правды",
    "🛢 Каменное масло + ⚙️ Железная окалина + ✨ Светлячковая пыль = 🪙 Ложное золото",
  ],
  en: [
    "💧 Spring Water → then 🔥 Salamander Coal = 🌫 Dense Mist (pouring water onto active Heat/Blaze erupts into 💨 Acrid Smoke!)",
    "🛢 Rock Oil + 🔥 Salamander Coal = 🔥 Liquid Blaze",
    "🧪 Vitriol + ⚙️ Iron Scale = 🧪 Corrosion (eats iron locks)",
    "💧 Spring Water + 🌋 Black Sulfur = 🧪 Acid + 💨 Smoke (❄️ Frost Salt clears Smoke & lowers Cauldron Instability!)",
    "🍯 Wild Honey + ❄️ Frost Salt = 💎 Purification (cleanses Poison & Acid)",
    "🍷 Grape Spirit + 🌿 Dreamleaf = 🌀 Oblivion (wipes recent memory)",
    "🍄 Pale Toadstool + 🌿 Dreamleaf = 💀 Feigned Death (neutralizes raw Poison into Lethargy!)",
    "🌫 Mist + ✨ Firefly Dust + ❄️ Frost Salt = 👤 Invisibility (quenches visible Glow!)",
    "🍷 Grape Spirit + 🍯 Wild Honey + ✨ Firefly Dust = 👁 Truth Serum",
    "🛢 Rock Oil + ⚙️ Iron Scale + ✨ Firefly Dust = 🪙 Fool's Gold",
  ],
};

let catalogs = null;
let shop = null;
let locale = "ru";
let shelfFilter = "all";
let sfxEnabled = true;
let audioCtx = null;
let toastTimer = null;

// Procedural WebAudio synthesizer for tactile workshop feedback (zero external files)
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
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(540, now + 0.11);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === "react") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.22);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.26);
    } else if (kind === "coin") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.setValueAtTime(1318, now + 0.07);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (kind === "boom") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.38);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.start(now);
      osc.stop(now + 0.42);
    }
  } catch (_e) {
    // Ignore autoplay restrictions
  }
}

function showToast(msg, isDanger = false) {
  const host = document.getElementById("toast-area");
  if (!host) return;
  host.innerHTML = `<div class="toast-banner ${isDanger ? "toast-boom" : ""}">${msg}</div>`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    host.innerHTML = "";
  }, 4200);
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

function saveToStorage() {
  try {
    const payload = { ...shop.serialize(), locale, sfxEnabled };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (_e) {
    // Ignore storage quota errors
  }
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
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
  const [worldConfig, propsDoc, ingsDoc, visitorsDoc, balance, ru, en] = await Promise.all([
    fetch("/data/world_config.json").then((r) => r.json()),
    fetch("/data/properties.json").then((r) => r.json()),
    fetch("/data/ingredients.json").then((r) => r.json()),
    fetch("/data/visitors.json").then((r) => r.json()),
    fetch("/data/balance.json").then((r) => r.json()),
    fetch("/data/i18n/ru.json").then((r) => r.json()),
    fetch("/data/i18n/en.json").then((r) => r.json()),
  ]);

  const propertiesById = {};
  for (const p of propsDoc.properties || []) propertiesById[p.id] = p;
  const ingredientsById = {};
  for (const ing of ingsDoc.ingredients || []) ingredientsById[ing.id] = ing;

  return {
    worldConfig,
    propertiesList: propsDoc.properties || [],
    propertiesById,
    ingredientsList: ingsDoc.ingredients || [],
    ingredientCategories: ingsDoc.categories || {},
    ingredientsById,
    visitorsList: visitorsDoc.visitors || [],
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
  renderHeader();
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

function renderHeader() {
  document.getElementById("hdr-subtitle").textContent =
    locale === "ru"
      ? `Лавка в Вересковом переулке · Seed: ${shop.world.seed}`
      : `Heather Alley Apothecary · Seed: ${shop.world.seed}`;

  const vp = shop.getVisitorProgress();
  const dayText =
    locale === "ru"
      ? `День ${shop.day}${shop.endlessMode ? " (∞)" : "/7"} · ${
          shop.phase === "day" ? `Гость ${vp.current}/${vp.total}` : "Вечер"
        }`
      : `Day ${shop.day}${shop.endlessMode ? " (∞)" : "/7"} · ${
          shop.phase === "day" ? `Visitor ${vp.current}/${vp.total}` : "Night"
        }`;
  document.getElementById("val-day").textContent = dayText;
  document.getElementById("val-gold").textContent = `${shop.gold} 🪙`;
  document.getElementById("val-rep").textContent =
    locale === "ru" ? `Репутация: ${shop.reputation}` : `Rep: ${shop.reputation}`;
  document.getElementById("val-sus").textContent =
    locale === "ru" ? `Дозор: ${shop.suspicion}%` : `Watch: ${shop.suspicion}%`;

  const susFill = document.getElementById("sus-mini-fill");
  susFill.style.width = `${Math.min(100, Math.max(0, shop.suspicion))}%`;
  document.getElementById("meter-sus").classList.toggle("danger-pulse", shop.suspicion >= 65);

  const recCount = shop.discoveredRecipes.length + Object.keys(shop.revealedOccult).length;
  document.getElementById("btn-open-grimoire").textContent =
    locale === "ru" ? `📖 Гримуар (${recCount})` : `📖 Grimoire (${recCount})`;
  document.getElementById("btn-sfx-toggle").textContent = sfxEnabled ? "🔊" : "🔇";
  document.getElementById("btn-lang-toggle").textContent = locale.toUpperCase();
}

function renderDayWorkshop() {
  // 1. Last visitor departure echo
  const echoEl = document.getElementById("last-feedback-card");
  const fb = shop.lastVisitorFeedback;
  if (fb) {
    echoEl.className = `feedback-echo outcome-${fb.outcome}`;
    const vName = fb[`visitor_name_${locale}`] || fb.visitor_name_ru;
    const vReply = fb[`reply_${locale}`] || fb.reply_ru;
    const badgeMap = {
      twist: locale === "ru" ? "✨ ХИТРОСТЬ МАСТЕРА!" : "✨ MASTER TWIST!",
      clean: locale === "ru" ? "✓ Чистая сделка" : "✓ Clean Deal",
      tainted: locale === "ru" ? "⚠️ С побочным эффектом!" : "⚠️ Tainted Brew!",
      wrong: locale === "ru" ? "✕ Скандал у прилавка" : "✕ Botched Brew",
      refuse: locale === "ru" ? "🚪 Отказ" : "🚪 Turned Away",
    };
    const giftNote = fb.gift_ingredient
      ? locale === "ru"
        ? ` · 🎁 Подарок: ${ingName(fb.gift_ingredient)}!`
        : ` · 🎁 Gift: ${ingName(fb.gift_ingredient)}!`
      : "";
    echoEl.innerHTML = `
      <div>
        <strong>${fb.portrait} ${vName} — ${badgeMap[fb.outcome] || ""}</strong>
        <div>${vReply}</div>
      </div>
      <div style="white-space:nowrap;font-weight:700;color:var(--brass-bright);">
        ${fb.pay > 0 ? `+${fb.pay} 🪙` : "0 🪙"}${giftNote}
      </div>
    `;
  } else {
    echoEl.classList.add("hidden");
  }

  // 2. Current visitor at the shutter
  const vis = shop.getCurrentVisitor();
  if (vis) {
    const vp = shop.getVisitorProgress();
    const archLabel =
      ARCHETYPE_LABELS[locale]?.[vis.archetype] || vis.archetype || "Visitor";
    document.getElementById("vis-archetype-badge").textContent = archLabel;
    document.getElementById("vis-counter-badge").textContent =
      locale === "ru"
        ? `Гость ${vp.current} из ${vp.total} · до ~${vis.base_pay} 🪙`
        : `Visitor ${vp.current} of ${vp.total} · ~${vis.base_pay} 🪙`;
    document.getElementById("vis-portrait").textContent = vis.portrait || "🧪";
    document.getElementById("vis-name").textContent =
      vis[`name_${locale}`] || vis.name_ru;
    document.getElementById("vis-quote").textContent =
      vis[`quote_${locale}`] || vis.quote_ru;
    document.getElementById("vis-hint").textContent =
      vis[`hint_${locale}`] || vis.hint_ru;
  }

  // 3. Cauldron readout & buttons
  document.getElementById("cauldron-title").textContent =
    locale === "ru" ? "Медный котёл на углях" : "Copper Cauldron over Coals";
  document.getElementById("instability-label").textContent =
    locale === "ru" ? "Нестабильность:" : "Instability:";

  const pips = [0, 1, 2]
    .map((idx) => (idx < shop.potInstability ? "⚡" : "○"))
    .join(" ");
  document.getElementById("instability-pips").textContent = pips;
  document
    .getElementById("instability-box")
    .classList.toggle("instab-warn", shop.potInstability >= 2);

  if (shop.potIngredients.length === 0) {
    document.getElementById("pot-step-trail").textContent =
      locale === "ru"
        ? "Шаги (0/5): котёл пуст — нажми на склянку справа, чтобы плеснуть в котёл"
        : "Steps (0/5): cauldron empty — click any bottle on the shelf to pour";
  } else {
    const names = shop.potIngredients
      .map((id) => `${catalogs.ingredientsById[id]?.icon || "•"} ${ingName(id)}`)
      .join(" → ");
    document.getElementById("pot-step-trail").textContent =
      locale === "ru"
        ? `В котле (${shop.potIngredients.length}/5): ${names}`
        : `In pot (${shop.potIngredients.length}/5): ${names}`;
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
    const chip = document.createElement("span");
    chip.className = "prop-chip";
    chip.style.borderColor = pMeta.color || "#d4a445";
    chip.innerHTML = `<span style="width:8px;height:8px;border-radius:50%;background:${
      pMeta.color || "#d4a445"
    }"></span>${propName(pid)}`;
    propsWrap.appendChild(chip);
  }

  // Subtle alchemist's intuition preview of how the brew looks for this customer
  const verdictEl = document.getElementById("potion-verdict-hint");
  verdictEl.className = "verdict-preview";
  if (vis && shop.potIngredients.length > 0) {
    const preview = VisitorResolver.evaluatePotionForVisitor(vis, shop.potState.properties);
    if (preview.outcome === "twist") {
      verdictEl.classList.add("v-twist");
      verdictEl.textContent =
        locale === "ru"
          ? "✨ Глаз мастера: в котле готов ХИТРЫЙ ПОВОРОТ заказа!"
          : "✨ Master's Eye: this brew triggers a clever TWIST!";
    } else if (preview.outcome === "clean") {
      verdictEl.classList.add("v-clean");
      verdictEl.textContent =
        locale === "ru"
          ? "✓ Чистый состав: гость получит ровно то, о чём просил, без дурных примесей."
          : "✓ Pure draught: fulfills the request cleanly with zero unwanted side effects.";
    } else if (preview.outcome === "tainted") {
      verdictEl.classList.add("v-tainted");
      const badNames = preview.tainted_by.map((p) => propName(p)).join(", ");
      verdictEl.textContent =
        locale === "ru"
          ? `⚠️ Осторожно: заказ выполнен, но в зелье осталась опасная примесь (${badNames})!`
          : `⚠️ Warning: core effect ready, but tainted by side effect (${badNames})!`;
    } else {
      verdictEl.textContent =
        locale === "ru"
          ? "Пока не хватает нужного свойства заказа — добавь реагент или слей в сток."
          : "Missing the requested effect — add a reagent or drain the pot.";
    }
  } else {
    verdictEl.textContent = "";
  }

  const serveBtn = document.getElementById("btn-serve");
  const dumpBtn = document.getElementById("btn-dump");
  const refuseBtn = document.getElementById("btn-refuse");
  serveBtn.disabled = shop.potIngredients.length === 0;
  dumpBtn.disabled = shop.potIngredients.length === 0;
  serveBtn.textContent = t("btn_serve");
  dumpBtn.textContent = t("btn_dump");
  refuseBtn.textContent = t("btn_refuse");

  // 4. Shelves
  renderBottleShelves();
}

function renderBottleShelves() {
  document.getElementById("shelf-title").textContent = t("shelf_title");
  document.getElementById("litmus-indicator").textContent =
    locale === "ru"
      ? `🔍 Бесплатная проба лакмусом для Тайн Seed: ${shop.testDropsLeft}`
      : `🔍 Free Litmus Test Drop for Seed Relics: ${shop.testDropsLeft}`;

  const filterLabels =
    locale === "ru"
      ? { all: "Все (16)", base: "Основы", reagent: "Реагенты", occult: "Тайны Seed" }
      : { all: "All (16)", base: "Bases", reagent: "Reagents", occult: "Seed Relics" };
  document.querySelectorAll("#shelf-filters .filter-pill").forEach((btn) => {
    const f = btn.dataset.filter;
    btn.textContent = filterLabels[f] || f;
    btn.classList.toggle("active", f === shelfFilter);
  });

  const container = document.getElementById("shelves-container");
  container.innerHTML = "";

  const groups = [
    {
      id: "base",
      title:
        locale === "ru"
          ? "Полка I — Жидкие основы"
          : "Shelf I — Liquid Bases",
    },
    {
      id: "reagent",
      title:
        locale === "ru"
          ? "Полка II — Травы, соли и минералы"
          : "Shelf II — Herbs, Salts & Minerals",
    },
    {
      id: "occult",
      title:
        locale === "ru"
          ? "Полка III — Тайные реликвии этого мира (Seed)"
          : "Shelf III — Occult Relics of this Seed",
    },
  ];

  for (const grp of groups) {
    if (shelfFilter !== "all" && shelfFilter !== grp.id) continue;
    const items = catalogs.ingredientsList.filter((i) => i.category === grp.id);
    const wrap = document.createElement("div");
    const heading = document.createElement("div");
    heading.className = "shelf-group-title";
    heading.textContent = grp.title;
    wrap.appendChild(heading);

    const grid = document.createElement("div");
    grid.className = "shelf-cards-grid";

    for (const ing of items) {
      const qty = shop.stockById[ing.id] || 0;
      const isOcc = Boolean(ing.is_occult);
      const isKnownOcc = Boolean(shop.revealedOccult[ing.id]);
      const card = document.createElement("div");
      card.className = `bottle-card ${isOcc ? "bottle-occult" : ""} ${
        qty <= 0 ? "bottle-empty" : ""
      }`;

      let propsHtml = "";
      if (isOcc && !isKnownOcc) {
        propsHtml = `<span class="mini-prop" style="border-left-color:#c084fc;color:#e9d5ff;">${t(
          "occult_unknown"
        )}</span>`;
      } else if (isOcc && isKnownOcc) {
        const sec = shop.world.occult_secrets[ing.id] || {};
        propsHtml = `
          <span class="mini-prop" style="border-left-color:#c084fc;color:#f3e8ff;">
            ${propName(sec.trigger_property)} → <strong>${propName(sec.gift_property)}</strong>
          </span>
          <span class="mini-prop">+${propName(sec.solo_property)}</span>
        `;
      } else {
        propsHtml = (ing.properties || [])
          .map((pid) => {
            const col = catalogs.propertiesById[pid]?.color || "#d4a445";
            return `<span class="mini-prop" style="border-left-color:${col}">${propName(
              pid
            )}</span>`;
          })
          .join("");
      }

      if (ing.volatile > 0) {
        propsHtml += `<span class="mini-vol hot" title="Повышает нестабильность котла">⚡+${ing.volatile}</span>`;
      } else if (ing.volatile < 0) {
        propsHtml += `<span class="mini-vol cool" title="Успокаивает котёл">❄️${ing.volatile}</span>`;
      }

      card.innerHTML = `
        <div class="bottle-top">
          <div class="bottle-title-wrap">
            <span class="bottle-icon">${ing.icon || "🧪"}</span>
            <span class="bottle-name">${ingName(ing.id)}</span>
          </div>
          <span class="stock-badge ${qty <= 0 ? "zero" : ""}">×${qty}</span>
        </div>
        <div class="bottle-props-line">${propsHtml}</div>
        <div class="bottle-desc">${ing[`description_${locale}`] || ing.description_ru}</div>
      `;

      card.addEventListener("click", () => handlePourIngredient(ing.id));

      if (isOcc && !isKnownOcc && shop.testDropsLeft > 0) {
        const litBtn = document.createElement("button");
        litBtn.type = "button";
        litBtn.className = "litmus-mini-btn";
        litBtn.textContent =
          locale === "ru"
            ? "🔍 Раскрыть тайну лакмусом (бесплатно)"
            : "🔍 Reveal with Litmus Drop (free)";
        litBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const res = shop.testOccultWithLitmus(ing.id);
          if (res.ok && res.secret) {
            playSfx("react");
            showToast(
              locale === "ru"
                ? `🔮 Тайна раскрыта: ${ingName(ing.id)} превращает «${propName(
                    res.secret.trigger_property
                  )}» в «${propName(res.secret.gift_property)}»!`
                : `🔮 Secret revealed: ${ingName(ing.id)} transmutes ${propName(
                    res.secret.trigger_property
                  )} into ${propName(res.secret.gift_property)}!`
            );
            saveToStorage();
            renderAll();
          }
        });
        card.appendChild(litBtn);
      }

      grid.appendChild(card);
    }

    wrap.appendChild(grid);
    container.appendChild(wrap);
  }
}

function handlePourIngredient(ingId) {
  const res = shop.pourIngredient(ingId);
  if (!res.ok) {
    if (res.error === "out_of_stock") {
      showToast(
        locale === "ru"
          ? "Склянка пуста! Вечером загляни к ночному старьёвщику."
          : "Out of stock! Restock from the Night Peddler after dusk.",
        true
      );
    } else if (res.error === "pot_full") {
      showToast(
        locale === "ru"
          ? "В котле уже 5 мер — отдай флакон гостю или вылей в сток!"
          : "Cauldron holds 5 measures max — serve or drain!",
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
    showToast(t("pot_exploded"), true);
  } else if (res.transitions && res.transitions.length > 0) {
    playSfx("react");
    const tr = res.transitions[0];
    showToast(
      locale === "ru"
        ? `✨ Реакция в котле: ${propName(tr.input_property)} + ${ingName(
            tr.reagent
          )} → ${propName(tr.output_property)}!`
        : `✨ Alchemical Reaction: ${propName(tr.input_property)} + ${ingName(
            tr.reagent
          )} → ${propName(tr.output_property)}!`
    );
  } else if (res.revealed_secret && res.revealed_secret.gift_property) {
    playSfx("react");
    showToast(
      locale === "ru"
        ? `🔮 Открыта тайна реликвии: в среде «${propName(
            res.revealed_secret.trigger_property
          )}» она даёт «${propName(res.revealed_secret.gift_property)}»!`
        : `🔮 Relic secret learned: with ${propName(
            res.revealed_secret.trigger_property
          )} it creates ${propName(res.revealed_secret.gift_property)}!`
    );
  } else {
    playSfx("pour");
  }

  saveToStorage();
  renderAll();
}

function renderNightPhase() {
  document.getElementById("gazette-title").textContent = t("night_title");
  document.getElementById("gazette-date").textContent =
    locale === "ru"
      ? `Выпуск за День ${shop.day} · Вересковый переулок`
      : `Day ${shop.day} Broadsheet · Heather Alley`;

  const artHost = document.getElementById("gazette-articles");
  artHost.innerHTML = "";
  if (shop.todayNews.length === 0) {
    artHost.innerHTML = `<div class="gazette-item">${
      locale === "ru"
        ? "ТИХАЯ НОЧЬ: Ставни алхимической лавки были на запоре — квартал спал без происшествий."
        : "QUIET NIGHT: The alley apothecary kept a low profile; zero incidents reported."
    }</div>`;
  } else {
    for (const n of shop.todayNews) {
      const div = document.createElement("div");
      div.className = "gazette-item";
      div.textContent = n[`news_${locale}`] || n.news_ru;
      artHost.appendChild(div);
    }
  }

  const rent = Number(catalogs.balance?.shop?.daily_rent || 12);
  document.getElementById("night-rent-note").textContent =
    shop.gold >= rent
      ? locale === "ru"
        ? `Казна лавки: ${shop.gold} 🪙. Вечерняя аренда хозяину дома: ${rent} 🪙 (останется ${
            shop.gold - rent
          } 🪙 на закупки).`
        : `Shop purse: ${shop.gold} 🪙. Nightly rent due: ${rent} 🪙 (${
            shop.gold - rent
          } 🪙 spare for restocking).`
      : locale === "ru"
      ? `⚠️ В казне всего ${shop.gold} 🪙, а аренда стоит ${rent} 🪙! Если не хватит монет — долговая тюрьма!`
      : `⚠️ Only ${shop.gold} 🪙 left, and rent is ${rent} 🪙! Failing rent means debtors' prison!`;

  const bribeBtn = document.getElementById("btn-bribe");
  bribeBtn.textContent = t("btn_bribe");
  bribeBtn.disabled = shop.gold < 18 || shop.suspicion <= 0;

  const nextBtn = document.getElementById("btn-next-day");
  const isFinalCampaignNight = shop.day >= 7 && !shop.endlessMode;
  nextBtn.textContent = isFinalCampaignNight
    ? locale === "ru"
      ? `🏆 Заплатить аренду (${rent} 🪙) и встретить триумф 7-го дня!`
      : `🏆 Pay Rent (${rent} 🪙) & Claim Day 7 Victory!`
    : t("btn_next_day", { rent });

  // Night Peddler Market
  document.getElementById("market-title").textContent = t("market_title");
  document.getElementById("market-gold-badge").textContent = `🪙 ${shop.gold}`;
  const mGrid = document.getElementById("market-grid");
  mGrid.innerHTML = "";

  for (const ing of catalogs.ingredientsList) {
    const qty = shop.stockById[ing.id] || 0;
    const cost = Number(ing.cost || 4);
    const row = document.createElement("div");
    row.className = "market-item";
    row.innerHTML = `
      <div>
        <div style="font-weight:700;font-size:0.86rem;">
          ${ing.icon || "•"} ${ingName(ing.id)} <span style="color:var(--brass-bright)">(×${qty})</span>
        </div>
        <div style="font-size:0.73rem;color:var(--text-muted);">
          ${
            ing.is_occult && !shop.revealedOccult[ing.id]
              ? t("occult_unknown")
              : (ing.properties || []).map((p) => propName(p)).join(", ") || "Seed Relic"
          }
        </div>
      </div>
    `;
    const buyBtn = document.createElement("button");
    buyBtn.type = "button";
    buyBtn.className = "buy-btn";
    buyBtn.disabled = shop.gold < cost;
    buyBtn.textContent = `+1 (${cost} 🪙)`;
    buyBtn.addEventListener("click", () => {
      const bRes = shop.buyNightStock(ing.id);
      if (bRes.ok) {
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
    defeat_arrest: "⛓️",
    defeat_debt: "📜",
  };
  document.getElementById("ending-icon").textContent = iconMap[phase] || "🕯";
  document.getElementById("ending-title").textContent =
    phase === "victory"
      ? t("victory_title")
      : phase === "defeat_arrest"
      ? t("defeat_arrest_title")
      : t("defeat_debt_title");
  document.getElementById("ending-desc").textContent =
    phase === "victory"
      ? t("victory_desc")
      : phase === "defeat_arrest"
      ? t("defeat_arrest_desc")
      : t("defeat_debt_desc");

  document.getElementById("ending-stats").innerHTML = `
    <span class="meter-pill meter-gold">🪙 ${shop.gold}</span>
    <span class="meter-pill meter-rep">★ ${shop.reputation}</span>
    <span class="meter-pill meter-sus">👁 ${shop.suspicion}%</span>
    <span class="meter-pill">📖 ${shop.discoveredRecipes.length}</span>
  `;

  const chron = document.getElementById("ending-chronicle");
  chron.innerHTML = "";
  for (const item of shop.chronicleHistory) {
    const p = document.createElement("div");
    p.textContent = `[${locale === "ru" ? "День" : "Day"} ${item.day}] ${
      item[`news_${locale}`] || item.news_ru
    }`;
    chron.appendChild(p);
  }

  const endBtn = document.getElementById("btn-endless");
  endBtn.classList.toggle("hidden", phase !== "victory");
  endBtn.textContent = t("btn_endless");
  document.getElementById("btn-restart-run").textContent = t("btn_restart");
}

function renderGrimoireModal() {
  document.getElementById("grimoire-heading").textContent =
    locale === "ru"
      ? "📖 Гримуар, естественные законы и тайны Seed"
      : "📖 Alchemist's Grimoire & Seed Secrets";

  const host = document.getElementById("grimoire-content");
  host.innerHTML = "";

  // 1. Occult Seed Relics box
  const occBox = document.createElement("div");
  occBox.className = "grim-section-box";
  occBox.innerHTML = `<h4>🔮 ${
    locale === "ru"
      ? `Тайные реликвии мира Seed «${shop.world.seed}»`
      : `Occult Relics of Seed "${shop.world.seed}"`
  }</h4>`;
  for (const ing of catalogs.ingredientsList.filter((i) => i.is_occult)) {
    const row = document.createElement("div");
    row.className = "grim-rule-row";
    if (shop.revealedOccult[ing.id]) {
      const sec = shop.world.occult_secrets[ing.id] || {};
      row.innerHTML = `
        <span>${ing.icon} <strong>${ingName(ing.id)}</strong></span>
        <span style="color:#e9d5ff;">${propName(sec.trigger_property)} → <strong>${propName(
          sec.gift_property
        )}</strong> (+${propName(sec.solo_property)})</span>
      `;
    } else {
      row.innerHTML = `
        <span>${ing.icon} <strong>${ingName(ing.id)}</strong></span>
        <span style="color:var(--text-muted);">${
          locale === "ru"
            ? "Не изучено — проверь лакмусом или брось в котёл!"
            : "Unrevealed — use Litmus Drop or test in the pot!"
        }</span>
      `;
    }
    occBox.appendChild(row);
  }
  host.appendChild(occBox);

  // 2. Discovered pot reactions
  const discBox = document.createElement("div");
  discBox.className = "grim-section-box";
  discBox.innerHTML = `<h4>⚗️ ${
    locale === "ru"
      ? `Открытые тобой реакции в котле (${shop.discoveredRecipes.length})`
      : `Reactions Discovered in Your Pot (${shop.discoveredRecipes.length})`
  }</h4>`;
  if (shop.discoveredRecipes.length === 0) {
    discBox.innerHTML += `<p style="color:var(--text-muted);">${
      locale === "ru"
        ? "Пока пусто — смешай два ингредиента в котле, и запись появится здесь автоматически."
        : "None yet — mix ingredients in the cauldron to log reactions automatically."
    }</p>`;
  } else {
    for (const rec of shop.discoveredRecipes) {
      const r = document.createElement("div");
      r.className = "grim-rule-row";
      r.innerHTML = `
        <span>${propName(rec.input_property)} + <strong>${ingName(rec.reagent)}</strong></span>
        <span style="color:var(--brass-bright);font-weight:700;">→ ${propName(
          rec.output_property
        )}</span>
      `;
      discBox.appendChild(r);
    }
  }
  host.appendChild(discBox);

  // 3. Natural Alchemy Reference
  const natBox = document.createElement("div");
  natBox.className = "grim-section-box";
  natBox.innerHTML = `<h4>📜 ${
    locale === "ru"
      ? "Памятка подмастерья (неизменные законы природы)"
      : "Apprentice's Primer (Natural Alchemical Laws)"
  }</h4>`;
  for (const line of NATURAL_CHEATSHEET[locale] || NATURAL_CHEATSHEET.ru) {
    const d = document.createElement("div");
    d.className = "grim-rule-row";
    d.textContent = line;
    natBox.appendChild(d);
  }
  host.appendChild(natBox);
}

// 60fps Animated Copper Cauldron Canvas
function startCauldronAnimation() {
  const canvas = document.getElementById("cauldron-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  const bubbles = Array.from({ length: 16 }, (_, i) => ({
    x: 75 + (i * 7) % 90,
    y: 115 + (i * 13) % 35,
    r: 2 + (i % 4),
    speed: 0.35 + (i % 5) * 0.14,
  }));

  function frame(ts) {
    const tSec = ts * 0.001;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const shake =
      shop && shop.potInstability >= 2
        ? Math.sin(tSec * 36) * (shop.potInstability * 1.4)
        : 0;
    ctx.save();
    ctx.translate(shake, 0);

    // 1. Hearth Coals Glow
    const fireFlicker = 0.8 + 0.2 * Math.sin(tSec * 9.5);
    const fireGrad = ctx.createRadialGradient(120, 185, 8, 120, 185, 68);
    fireGrad.addColorStop(0, `rgba(251, 191, 36, ${0.75 * fireFlicker})`);
    fireGrad.addColorStop(0.5, `rgba(234, 88, 12, ${0.42 * fireFlicker})`);
    fireGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = fireGrad;
    ctx.beginPath();
    ctx.ellipse(120, 185, 68, 20, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Rising Steam / Smoke / Glow Sparks above rim
    const props = shop?.potState?.properties || [];
    if (props.length > 0) {
      const hasSmoke = props.includes("smoke");
      const hasMist = props.includes("mist") || props.includes("veil");
      const hasGlow = props.includes("glow") || props.includes("truth") || props.includes("gold_sheen");

      if (hasSmoke || hasMist) {
        for (let i = 0; i < 6; i++) {
          const py = 72 - ((tSec * 22 + i * 12) % 58);
          const px = 95 + i * 10 + Math.sin(tSec * 2 + i) * 8;
          const alpha = Math.max(0, (py - 14) / 65) * 0.42;
          ctx.fillStyle = hasSmoke
            ? `rgba(75, 85, 99, ${alpha})`
            : `rgba(226, 232, 240, ${alpha})`;
          ctx.beginPath();
          ctx.arc(px, py, 9 + (i % 3) * 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (hasGlow) {
        for (let i = 0; i < 7; i++) {
          const sy = 76 - ((tSec * 28 + i * 11) % 62);
          const sx = 86 + i * 11 + Math.cos(tSec * 3.2 + i) * 7;
          ctx.fillStyle = "rgba(253, 224, 71, 0.85)";
          ctx.beginPath();
          ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Copper Cauldron Body
    const bodyGrad = ctx.createLinearGradient(55, 75, 185, 175);
    bodyGrad.addColorStop(0, "#5c341d");
    bodyGrad.addColorStop(0.45, "#3b2012");
    bodyGrad.addColorStop(1, "#1e1009");
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = "#c89246";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(120, 124, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cauldron Iron Legs
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#29180f";
    ctx.beginPath();
    ctx.moveTo(82, 166);
    ctx.lineTo(72, 190);
    ctx.moveTo(158, 166);
    ctx.lineTo(168, 190);
    ctx.stroke();

    // 4. Rim Opening & Potion Liquid
    ctx.fillStyle = "#140c08";
    ctx.beginPath();
    ctx.ellipse(120, 82, 50, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    if (props.length > 0) {
      const leadColor = catalogs?.propertiesById?.[props[props.length - 1]]?.color || "#38bdf8";
      ctx.fillStyle = leadColor;
      ctx.globalAlpha = 0.88;
      ctx.beginPath();
      ctx.ellipse(120, 84, 45, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1.0;

      // Simmering bubbles on surface
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const bx = 84 + ((b.x + i * 9) % 72);
        const pulse = Math.abs(Math.sin(tSec * (1.8 + b.speed) + i));
        const by = 84 + Math.sin(i * 2.1) * 6;
        ctx.beginPath();
        ctx.arc(bx, by, b.r * pulse, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Brass Rim Highlight
    ctx.strokeStyle = "#e0ad58";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(120, 82, 51, 15, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

function wireEvents() {
  document.getElementById("btn-serve").addEventListener("click", () => {
    const res = shop.serveCurrentVisitor();
    if (!res.ok) return;
    const r = res.resolution;
    if (r.pay > 0) playSfx("coin");
    else playSfx("boom");

    if (r.outcome === "twist") {
      showToast(
        locale === "ru"
          ? `✨ ХИТРОСТЬ МАСТЕРА! Гость ушёл довольный (+${r.pay} 🪙)!`
          : `✨ MASTER TWIST! Customer walked out (+${r.pay} 🪙)!`
      );
    } else if (r.outcome === "tainted") {
      showToast(
        locale === "ru"
          ? `⚠️ Продано с побочным эффектом (+${r.pay} 🪙) — жди вечерних газет!`
          : `⚠️ Sold with a side effect (+${r.pay} 🪙) — read tonight's Gazette!`,
        true
      );
    } else if (r.outcome === "wrong") {
      showToast(
        locale === "ru"
          ? "✕ Гость швырнул негодное варево и ушёл ни с чем!"
          : "✕ Customer rejected the wrong potion and stormed out!",
        true
      );
    }
    saveToStorage();
    renderAll();
  });

  document.getElementById("btn-dump").addEventListener("click", () => {
    shop.dumpPot();
    playSfx("pour");
    saveToStorage();
    renderAll();
  });

  document.getElementById("btn-refuse").addEventListener("click", () => {
    shop.refuseCurrentVisitor();
    saveToStorage();
    renderAll();
  });

  document.querySelectorAll("#shelf-filters .filter-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      shelfFilter = btn.dataset.filter || "all";
      renderBottleShelves();
    });
  });

  document.getElementById("btn-bribe").addEventListener("click", () => {
    const res = shop.bribeWatch();
    if (res.ok) {
      playSfx("coin");
      showToast(
        locale === "ru"
          ? "🕵️ Сержант патруля спрятал кошель и вычеркнул пару доносов (-22% Дозора)!"
          : "🕵️ Watch sergeant pocketed the coin and burned two reports (-22% Watch)!"
      );
      saveToStorage();
      renderAll();
    }
  });

  document.getElementById("btn-next-day").addEventListener("click", () => {
    const res = shop.payRentAndStartNextDay();
    if (res.ok) {
      playSfx("coin");
      saveToStorage();
      renderAll();
    }
  });

  document.getElementById("btn-endless").addEventListener("click", () => {
    shop.continueEndlessAfterVictory();
    saveToStorage();
    renderAll();
  });

  document.getElementById("btn-restart-run").addEventListener("click", () => {
    openSeedModal();
  });

  // Grimoire drawer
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

  // Seed modal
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
        ? `🕯 Открыта новая лавка в мире Seed «${shop.world.seed}»!`
        : `🕯 Opened a new shop in Seed "${shop.world.seed}"!`
    );
    renderAll();
  });

  document.getElementById("btn-sfx-toggle").addEventListener("click", () => {
    sfxEnabled = !sfxEnabled;
    saveToStorage();
    renderHeader();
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
    b.className = "brass-btn";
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
  renderAll();
  startCauldronAnimation();
}

boot();
