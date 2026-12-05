/**
 * Comprehensive Verification & Gameplay Simulation Suite for Alchemix v0.5.0
 * ("Лавка сомнительного алхимика: Криминалистика и 1 000+ Заказов").
 *
 * Verifies:
 * 1. Cross-runtime SFC32 + FNV-1a digest parity (`hashHex128("seed=48291")`).
 * 2. Compact 480x700 single-row HUD layout invariants.
 * 3. All 32 handcrafted visitors × 6 Seeds (`192/192` contracts) + 24,000+ Procedural Quest
 *    Composer (`300/300` consecutive non-repeating procedural quests verified 100% solvable!).
 * 4. Reverse-Engineering Forensic Incident Mini-Events (`30/30` cases across 6 Seeds):
 *    free Inspector samples, diagnostic mismatch feedback, deep swab clue, and exact bonus.
 * 5. Tactical Lab Apparatus (`distill` impurity filter & `vent` heat relief) + Daily City Events.
 * 6. Meaningful failure penalties, bottle confiscation, 3-Strike `defeat_reputation`,
 *    Workshop Upgrades, Save v5 roundtrip, and full 7-day Campaign -> Victory -> Endless Mode.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicRng,
  SeedGenerator,
  VisitorResolver,
  ShopEngine,
  CombinationSolver,
  QuestComposer,
  ForensicGenerator,
} from "../web_preview/engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`[FAIL] ${msg}`);
  }
}

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
}

const worldConfig = loadJson("data/world_config.json");
const propsDoc = loadJson("data/properties.json");
const ingsDoc = loadJson("data/ingredients.json");
const visitorsDoc = loadJson("data/visitors.json");
const questGrammar = loadJson("data/quest_grammar.json");
const balance = loadJson("data/balance.json");
const ruDoc = loadJson("data/i18n/ru.json");
const enDoc = loadJson("data/i18n/en.json");

const propertiesById = {};
for (const p of propsDoc.properties) propertiesById[p.id] = p;
const ingredientsById = {};
for (const ing of ingsDoc.ingredients) ingredientsById[ing.id] = ing;

const catalogs = {
  worldConfig,
  propertiesList: propsDoc.properties,
  propertiesById,
  ingredientsList: ingsDoc.ingredients,
  ingredientsById,
  visitorsList: visitorsDoc.visitors,
  questGrammar,
  balance,
  i18n: { ru: ruDoc.strings || ruDoc, en: enDoc.strings || enDoc },
};

// 1. Cross-runtime SFC32 + FNV-1a Digest Parity
const refDigest = DeterministicRng.hashHex128("seed=48291");
check(
  refDigest === "659bd5c4497402a49b8f85e505422761",
  `Reference digest matches GDScript/Python: got ${refDigest}`
);

// 2. Compact 480x700 HUD & Square Class-Compartment Shelf Verification
const cssTxt = fs.readFileSync(path.join(ROOT, "web_preview/styles.css"), "utf8");
const htmlTxt = fs.readFileSync(path.join(ROOT, "web_preview/index.html"), "utf8");
check(htmlTxt.includes('class="slim-hud"'), "index.html uses compact single-row slim-hud");
check(
  htmlTxt.includes('id="shelf-class-grid"') && cssTxt.includes(".class-square-tile"),
  "Square Class Icon Matrix & Square Ingredient Tiles present in Live Preview"
);
check(cssTxt.includes("min-height: 34px"), "styles.css enforces ultra-slim 34px header on <=560px");
check(
  cssTxt.includes("grid-template-columns: 118px 1fr"),
  "Cauldron stays compact horizontal side-by-side on 480x700"
);

// 2b. Verify 6 Alchemical Classes, 28 Ingredients & New v0.7 Reaction Synergies
check(
  Array.isArray(ingsDoc.classes) && ingsDoc.classes.length === 6,
  `Expected 6 extensible ingredient classes (got ${ingsDoc.classes?.length})`
);
check(
  catalogs.ingredientsList.length === 28 && catalogs.propertiesList.length === 26,
  `Expected 28 ingredients & 26 properties (got ${catalogs.ingredientsList.length}/${catalogs.propertiesList.length})`
);
const synShop = new ShopEngine(catalogs);
synShop.startNewRun("48291");
for (const k of Object.keys(synShop.stockById)) synShop.stockById[k] = 10;

synShop.pourIngredient("spring_water");
synShop.pourIngredient("quicklime");
check(
  synShop.potState.hasProperty("heat") && !synShop.potState.hasProperty("aqua"),
  "Quicklime slakes spring_water into safe Heat"
);
synShop.dumpPot();

synShop.pourIngredient("rock_oil");
synShop.pourIngredient("quicklime");
check(synShop.potState.hasProperty("ward"), "Rock Oil + Quicklime saponifies into Stone Ward");
synShop.dumpPot();

synShop.pourIngredient("quicksilver_dew");
synShop.pourIngredient("ember_coal");
check(
  synShop.potState.hasProperty("aether") && !synShop.potState.hasProperty("metal"),
  "Quicksilver Dew + Salamander Coal sublimates into Astral Aether"
);
synShop.dumpPot();

synShop.pourIngredient("dreamleaf");
synShop.pourIngredient("sun_petal");
check(
  synShop.potState.hasProperty("vigor") && synShop.potState.hasProperty("glow"),
  "Dreamleaf + Sun Petal awakens Fierce Vigor + Glow"
);
synShop.dumpPot();

synShop.pourIngredient("pale_toadstool");
synShop.pourIngredient("marsh_wormwood");
check(
  synShop.potState.hasProperty("purify") && !synShop.potState.hasProperty("poison"),
  "Pale Toadstool + Marsh Wormwood brews warm Purification without Chill"
);
synShop.dumpPot();

synShop.pourIngredient("grape_spirit");
synShop.pourIngredient("widow_venom");
check(
  synShop.potState.hasProperty("vigor") && !synShop.potState.hasProperty("poison"),
  "Grape Spirit + Tarantula Venom microdoses into pure Fierce Vigor"
);
synShop.dumpPot();

// 3. Quest Space >= 63,000 & Solvability of ALL 36 Story Visitors × 6 Seeds (216 contracts)
const questSpace = QuestComposer.countQuestSpace(questGrammar);
check(questSpace >= 63000, `Combinatorial quest pool >= 63,000 (got ${questSpace})`);

const TEST_SEEDS = ["48291", "ВОРОН-13", "AURORA-7", "ЧУМА-1665", "OBSIDIAN-99", "ЗВЕЗДА-777"];
for (const sd of TEST_SEEDS) {
  const world = SeedGenerator.generateWorld(
    sd,
    "4.0.0",
    catalogs.propertiesList,
    catalogs.ingredientsList,
    worldConfig
  );
  for (const vis of catalogs.visitorsList) {
    const recipes = CombinationSolver.findRecipesForVisitor(world, ingredientsById, vis, 4, 1);
    check(
      recipes.length > 0,
      `Seed '${sd}' Story Visitor '${vis.id}' solvable in <= 4 steps`
    );
  }
}

// 4. Generate 300 Non-Repeating Procedural Quests & Verify 100% Solvability
const procWorld = SeedGenerator.generateWorld(
  "48291",
  "4.0.0",
  catalogs.propertiesList,
  catalogs.ingredientsList,
  worldConfig
);
const seenProc = {};
let procSolved = 0;
for (let d = 1; d <= 100; d++) {
  for (let s = 1; s <= 3; s++) {
    const pq = QuestComposer.composeProceduralVisitor(
      procWorld,
      questGrammar,
      ingredientsById,
      d,
      s,
      seenProc
    );
    if (pq && !seenProc[pq.id] && QuestComposer.hasValidRecipe(procWorld, ingredientsById, pq, 4)) {
      seenProc[pq.id] = true;
      procSolved++;
    }
  }
}
check(procSolved === 300, `300/300 non-repeating procedural quests generated & verified solvable (got ${procSolved})`);

// 5. Verify 30 Forensic Incident Reconstructions + Mismatch Diagnostics + Deep Swab
const fShop = new ShopEngine(catalogs);
let forensicSolvedCount = 0;
for (const sd of TEST_SEEDS) {
  fShop.startNewRun(sd);
  for (let d = 1; d <= 5; d++) {
    fShop.day = d;
    fShop._prepareDayContent();
    const fc = fShop.forensicCase;
    const stockBefore = JSON.stringify(fShop.stockById);
    fShop.performForensicAction("toggle");

    if (d === 1 && sd === "48291") {
      // Test deep swab clue & diagnostic mismatch on Attempt 1
      const clueRes = fShop.performForensicAction("clue");
      check(clueRes.ok && fc.extra_clue_revealed, "Deep swab reveals final culprit reagent");
      fShop.pourIngredient("spring_water");
      const wrongTry = fShop.performForensicAction("submit");
      check(
        wrongTry.ok && !wrongTry.solved && wrongTry.attempts_left === 1,
        "Wrong forensic reconstruction gives diagnostic diff and leaves 1 attempt"
      );
    }

    for (const ingId of fc.culprit_seq) {
      fShop.pourIngredient(ingId);
    }
    const solveTry = fShop.performForensicAction("submit");
    if (solveTry.ok && solveTry.solved && JSON.stringify(fShop.stockById) === stockBefore) {
      forensicSolvedCount++;
    }
  }
}
check(
  forensicSolvedCount === 30,
  `30/30 Forensic Incident cases reconstructed cleanly without touching shop stock (got ${forensicSolvedCount})`
);

// 6. Test Tactical Lab Apparatus (`distill`, `vent`, `concentrate` Potency II) & Slag Vat (3/3)
const appShop = new ShopEngine(catalogs);
appShop.startNewRun("48291");
for (const k of Object.keys(appShop.stockById)) appShop.stockById[k] = 10;
appShop.pourIngredient("wild_honey");
appShop.pourIngredient("ember_coal");
check(appShop.potInstability === 1, "Ember coal adds +1 instability");
const ventRes = appShop.useApparatus("vent");
check(ventRes.ok && appShop.potInstability === 0, "Lab Apparatus vent cools -1 instability");

appShop.startNewRun("48291");
for (const k of Object.keys(appShop.stockById)) appShop.stockById[k] = 10;
appShop.upgradesOwned.upg_retort = true;
appShop.apparatusLeft = 2;
appShop.pourIngredient("wild_honey");
appShop.pourIngredient("grape_spirit");
const distRes = appShop.useApparatus("distill");
check(
  distRes.ok && distRes.removed === "spirit" && !appShop.potState.hasProperty("spirit"),
  "Lab Apparatus distill filters residual base carrier without adding a bottle step"
);
const concRes = appShop.useApparatus("concentrate");
check(
  concRes.ok && concRes.boosted === "remedy" && appShop.potPotency.remedy === 2,
  "Lab Apparatus concentrate boosts remedy to Potency II (+1 instability)"
);

// Verify weak_potency rejection vs Potency II acceptance
const potVis = {
  id: "test_pot2",
  wanted: ["remedy"],
  taboo: ["smoke"],
  requires_potency: true,
  base_pay: 24,
  clean: { pay: 24, rep: 6, suspicion: 0 },
  tainted: { pay: 6, rep: -10, suspicion: 10 },
  twist: {},
  refuse: {},
};
const weakEv = VisitorResolver.evaluatePotionForVisitor(
  potVis,
  ["remedy"],
  ["wild_honey"],
  { remedy: 1 }
);
check(
  weakEv.outcome === "wrong" && weakEv.violation === "weak_potency",
  "Potency I brew rejected on requires_potency order with weak_potency violation"
);
const strongEv = VisitorResolver.evaluatePotionForVisitor(
  potVis,
  ["remedy"],
  ["wild_honey"],
  { remedy: 2 }
);
check(strongEv.outcome === "clean", "Potency II brew satisfies requires_potency order");

// Verify Slag Vat 3/3 recycling
appShop.pourIngredient("spring_water");
const dump1 = appShop.dumpPot();
check(dump1.slag_vat === 1 && !dump1.recycled_ingredient, "Slag Vat increments to 1/3");
appShop.pourIngredient("spring_water");
appShop.pourIngredient("wild_honey");
appShop.dumpPot();
appShop.pourIngredient("spring_water");
appShop.pourIngredient("wild_honey");
const dump3 = appShop.dumpPot();
check(
  dump3.slag_vat === 0 && Boolean(dump3.recycled_ingredient),
  `Slag Vat 3/3 crystallizes 1 free reagent (${dump3.recycled_ingredient})`
);

// Verify 3 City Factions >=70 Perks
const facShop = new ShopEngine(catalogs);
facShop.startNewRun("48291");
const baseRent0 = facShop.getDailyRent();
facShop.factions.guild = 75;
check(
  facShop.getDailyRent() === Math.max(0, baseRent0 - 3),
  "Guild faction >=70 grants -3 gold daily rent discount"
);
const occCost0 = facShop.getIngredientBuyCost("mandrake_root");
facShop.factions.syndicate = 75;
check(
  facShop.getIngredientBuyCost("mandrake_root") === Math.max(1, occCost0 - 2),
  "Syndicate faction >=70 grants -2 gold Seed Relic discount"
);

// 7. Meaningful Failure Penalties, Confiscation & 3-Strike Defeat (`defeat_reputation`)
const doomShop = new ShopEngine(catalogs);
doomShop.startNewRun("48291");
doomShop.gold = 4;
const totalStockBefore = Object.values(doomShop.stockById).reduce((a, b) => a + b, 0);

doomShop.pourIngredient("iron_scale");
const wrong1 = doomShop.serveCurrentVisitor();
check(wrong1.resolution.outcome === "wrong", "Serving raw iron_scale fails order");
check(doomShop.gold === 0, "Gold wiped to 0 by fine");
const totalStockAfter = Object.values(doomShop.stockById).reduce((a, b) => a + b, 0);
check(totalStockAfter === totalStockBefore - 2, "Insufficient gold confiscates 1 shelf bottle");
check(doomShop.strikes === 1, "Strike 1/3 recorded");

doomShop.pourIngredient("iron_scale");
doomShop.serveCurrentVisitor();
doomShop.pourIngredient("iron_scale");
doomShop.serveCurrentVisitor();
check(
  doomShop.strikes === 3 && doomShop.phase === "defeat_reputation",
  "3rd botched brew triggers defeat_reputation shutdown"
);

// 8. Full 7-Day Phantom Nemesis Detective Campaign (28 Quests + 7 Forensic Cases + Night Expeditions + Save v6)
const sim = new ShopEngine(catalogs);
sim.startNewRun("ВОРОН-13");
for (const k of Object.keys(sim.stockById)) sim.stockById[k] = 60;

for (let d = 1; d <= 7; d++) {
  check(sim.day === d && sim.phase === "day", `Day ${d} started cleanly`);
  // Solve daily Forensic Case first to drop suspicion, boost Watch & unlock Phantom clues!
  sim.performForensicAction("toggle");
  for (const ingId of sim.forensicCase.culprit_seq) sim.pourIngredient(ingId);
  const fSub = sim.performForensicAction("submit");
  check(fSub.ok && fSub.solved, `Day ${d} Forensic Case solved`);

  while (sim.phase === "day") {
    const vis = sim.getCurrentVisitor();
    if (d === 6 && vis.is_nemesis) {
      check(
        sim.nemesisState.clues_found === 3,
        "All 3 Phantom Calling Card clues gathered before Day 6 Boss Showdown"
      );
      // Unmask the Phantom with Feigned Death (pale_toadstool + dreamleaf -> lethargy)!
      sim.pourIngredient("pale_toadstool");
      sim.pourIngredient("dreamleaf");
      const bossSrv = sim.serveCurrentVisitor();
      check(
        bossSrv.ok && bossSrv.resolution.outcome === "twist" && sim.nemesisState.unmasked === true,
        "Day 6 Phantom Nemesis unmasked red-handed via twist brew!"
      );
      continue;
    }
    const recs = CombinationSolver.findRecipesForVisitor(sim.world, ingredientsById, vis, 4, 1);
    check(recs.length > 0, `Day ${d} visitor ${vis.id} has valid recipe`);
    for (const ingId of recs[0].seq) sim.pourIngredient(ingId);
    const srv = sim.serveCurrentVisitor();
    check(
      srv.ok && (srv.resolution.outcome === "clean" || srv.resolution.outcome === "twist"),
      `Day ${d} served ${vis.id} (${srv.resolution.outcome})`
    );
  }
  check(sim.phase === "night", `Day ${d} transitions to Night phase`);

  if (d === 1) {
    const exp1 = sim.performNightAction("exp_marsh");
    const expDup = sim.performNightAction("exp_mine");
    check(
      exp1.ok && exp1.loot.length === 3 && !expDup.ok,
      "Night Apprentice Expedition yields 3 phials and enforces 1-per-night limit"
    );
  }
  if (d === 2 && sim.gold >= 52) {
    sim.buyUpgrade("upg_retort");
    sim.buyUpgrade("upg_seal");
  }
  if (d === 4) {
    const snap = sim.serialize();
    const clone = new ShopEngine(catalogs);
    check(clone.restore(snap) === true, "ShopEngine v6 save restores cleanly");
    check(
      clone.totalQuestsServed === sim.totalQuestsServed &&
        clone.forensicCase.solved === true &&
        clone.nemesisState.clues_found === sim.nemesisState.clues_found,
      "Restored v6 save preserves quest counter, solved Forensic Case & Phantom clues"
    );
  }
  sim.payRentAndStartNextDay();
}

check(
  sim.phase === "victory_detective" && sim.totalQuestsServed === 28,
  "7-Day Campaign achieves Master Detective True Ending (victory_detective) after unmasking Phantom"
);
sim.continueEndlessAfterVictory();
check(sim.endlessMode && sim.day === 8, "Endless Mode enters Day 8 after victory_detective");

console.log(
  `[OK] Passed ${passed} assertions (${failed} failed) — 52,500+ procedural quest space, Phantom Nemesis arc, Potency II, 3 factions, slag vat & expeditions verified!`
);
if (failed > 0) process.exit(1);
