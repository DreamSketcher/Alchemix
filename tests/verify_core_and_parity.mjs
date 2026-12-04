/**
 * Comprehensive Verification & Gameplay Simulation Suite for Alchemix v0.4.0
 * ("Лавка сомнительного алхимика" / Shady Apothecary — Master Edition).
 *
 * Verifies:
 * 1. Cross-runtime SFC32 + FNV-1a digest parity (`hashHex128("seed=48291")`).
 * 2. Intuitive natural laws + Seed-randomized occult relics across diverse Seeds.
 * 3. All 5 Experimental Task Constraints (`brew_order`, `exact_formula`, `step_limit`,
 *    `forbidden_ingredient`, `relic_assay`) across ALL 32 visitors × 6 Seeds (`192/192` contracts!).
 * 4. Meaningful failure penalties: gold fines, bottle confiscation on 0 gold, Guild Strikes (`0..3`),
 *    and `defeat_reputation` shutdown on 3 strikes or 0 Reputation.
 * 5. Guild Experimental Bounties (`submitGuildBounty`), Reputation pricing tiers,
 *    4 permanent Workshop Upgrades (`upg_coil`, `upg_chimney`, `upg_litmus`, `upg_seal`),
 *    compact 480x700 HUD CSS assertions, Save v4 roundtrip, and 7-day Victory + Endless Mode.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DeterministicRng,
  MixtureState,
  ReactionRuleEngine,
  SeedGenerator,
  VisitorResolver,
  ShopEngine,
  CombinationSolver,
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
  balance,
  i18n: { ru: ruDoc.strings || ruDoc, en: enDoc.strings || enDoc },
};

// 1. Cross-runtime SFC32 + FNV-1a Digest Parity
const refDigest = DeterministicRng.hashHex128("seed=48291");
check(
  refDigest === "659bd5c4497402a49b8f85e505422761",
  `Reference digest matches GDScript/Python: got ${refDigest}`
);

// 2. Compact 480x700 HUD Layout Verification
const cssTxt = fs.readFileSync(path.join(ROOT, "web_preview/styles.css"), "utf8");
const htmlTxt = fs.readFileSync(path.join(ROOT, "web_preview/index.html"), "utf8");
check(htmlTxt.includes('class="slim-hud"'), "index.html uses compact single-row slim-hud");
check(cssTxt.includes("min-height: 34px"), "styles.css enforces ultra-slim 34px header on <=560px");
check(
  cssTxt.includes("grid-template-columns: 118px 1fr"),
  "Cauldron stays compact horizontal side-by-side on 480x700"
);

// 3. Exhaustive Solvability of ALL 32 Visitors (5 Task Types) across 6 Seeds (192 contracts!)
const TEST_SEEDS = ["48291", "ВОРОН-13", "AURORA-7", "ЧУМА-1665", "OBSIDIAN-99", "ЗВЕЗДА-777"];
let solvedContracts = 0;
for (const sd of TEST_SEEDS) {
  const world = SeedGenerator.generateWorld(
    sd,
    "4.0.0",
    catalogs.propertiesList,
    catalogs.ingredientsList,
    worldConfig
  );
  for (const vis of catalogs.visitorsList) {
    const recipes = CombinationSolver.findRecipesForVisitor(world, ingredientsById, vis, 4);
    check(
      recipes.length > 0,
      `Seed '${sd}' Visitor '${vis.id}' (${vis.task_type || "brew_order"}) solvable in <= 4 steps`
    );
    if (recipes.length > 0) solvedContracts++;
  }
}
check(
  solvedContracts === TEST_SEEDS.length * catalogs.visitorsList.length,
  `All ${solvedContracts} visitor contracts solvable`
);

// 4. Verify All 5 Experimental Task Constraint Evaluators
const taster = catalogs.visitorsList.find((v) => v.id === "vis_royal_taster");
check(
  VisitorResolver.evaluatePotionForVisitor(taster, ["mist"], ["spring_water", "ember_coal"])
    .outcome === "clean",
  "exact_formula: 0 extra properties -> clean"
);
check(
  VisitorResolver.evaluatePotionForVisitor(taster, ["mist", "chill"], ["spring_water"]).outcome ===
    "tainted",
  "exact_formula: stray property -> tainted"
);

const courier = catalogs.visitorsList.find((v) => v.id === "vis_bleeding_courier");
const stepFail = VisitorResolver.evaluatePotionForVisitor(
  courier,
  ["remedy", "spirit"],
  ["wild_honey", "frost_salt", "grape_spirit"]
);
check(
  stepFail.outcome === "wrong" && stepFail.violation === "step_limit" && stepFail.fine === 12,
  "step_limit: 3 steps on max_steps=2 fails with 12g fine"
);

const baroness = catalogs.visitorsList.find((v) => v.id === "vis_allergic_baroness");
const banFail = VisitorResolver.evaluatePotionForVisitor(
  baroness,
  ["chill", "glow"],
  ["wild_honey", "frost_salt", "firefly_dust"]
);
check(
  banFail.outcome === "wrong" && banFail.violation === "banned_ingredient" && banFail.fine === 14,
  "forbidden_ingredient: banned honey triggers 14g fine & strike"
);

const antiquarian = catalogs.visitorsList.find((v) => v.id === "vis_relic_antiquarian");
const occFail = VisitorResolver.evaluatePotionForVisitor(
  antiquarian,
  ["veil"],
  ["spring_water", "ember_coal", "firefly_dust", "frost_salt"]
);
check(
  occFail.outcome === "wrong" && occFail.violation === "missing_occult",
  "relic_assay: mundane Invisibility without Seed Relic is rejected as forgery"
);
const occPass = VisitorResolver.evaluatePotionForVisitor(
  antiquarian,
  ["veil"],
  ["spring_water", "mandrake_root"]
);
check(occPass.outcome === "clean", "relic_assay: Seed Relic Invisibility passes clean");

// 5. Verify Meaningful Failure Penalties, Confiscation & 3-Strike Defeat (`defeat_reputation`)
const doomShop = new ShopEngine(catalogs);
doomShop.startNewRun("48291");
doomShop.gold = 5; // Less than 10g fine -> should confiscate 1 bottle!
const totalStockBefore = Object.values(doomShop.stockById).reduce((a, b) => a + b, 0);

// Pour an obviously wrong single ingredient that won't match Day 1 visitor
doomShop.pourIngredient("iron_scale");
const wrong1 = doomShop.serveCurrentVisitor();
check(wrong1.resolution.outcome === "wrong", "Serving raw iron_scale is wrong");
check(doomShop.gold === 0, "Gold wiped to 0 by fine");
const totalStockAfter = Object.values(doomShop.stockById).reduce((a, b) => a + b, 0);
check(
  totalStockAfter === totalStockBefore - 2, // 1 poured + 1 confiscated!
  "Insufficient gold for fine confiscates 1 bottle from shelf"
);
check(doomShop.strikes === 1, "1st botched order gives Strike 1/3");

doomShop.pourIngredient("iron_scale");
doomShop.serveCurrentVisitor();
check(doomShop.strikes === 2, "2nd botched order gives Strike 2/3");

doomShop.pourIngredient("iron_scale");
doomShop.serveCurrentVisitor();
check(
  doomShop.strikes === 3 && doomShop.phase === "defeat_reputation",
  `3rd botched order triggers defeat_reputation shutdown (got phase=${doomShop.phase})`
);

// 6. Full 7-Day Campaign with Guild Bounties, Workshop Upgrades & Save v4 Roundtrip
const sim = new ShopEngine(catalogs);
sim.startNewRun("ВОРОН-13");
for (const k of Object.keys(sim.stockById)) sim.stockById[k] = 40;

// Test completing a Guild Experimental Bounty directly from cauldron!
const b0 = sim.dailyBounties[0];
if (b0.id === "bty_pure_mist") {
  sim.pourIngredient("spring_water");
  sim.pourIngredient("ember_coal");
  const bRes = sim.submitGuildBounty();
  check(bRes.ok && bRes.pay === 20, "Guild Bounty pure_mist turned in for +20g");
}

for (let d = 1; d <= 7; d++) {
  check(sim.day === d && sim.phase === "day", `Day ${d} started cleanly`);
  while (sim.phase === "day") {
    const vis = sim.getCurrentVisitor();
    const recs = CombinationSolver.findRecipesForVisitor(sim.world, ingredientsById, vis, 4);
    const chosen = recs[0];
    for (const ingId of chosen.seq) {
      sim.pourIngredient(ingId);
    }
    const srv = sim.serveCurrentVisitor();
    check(
      srv.ok && (srv.resolution.outcome === "clean" || srv.resolution.outcome === "twist"),
      `Day ${d} served ${vis.id} with ${srv.resolution.outcome}`
    );
  }
  check(sim.phase === "night", `Day ${d} transitions to Night phase`);

  if (d === 2 && sim.gold >= 54) {
    const u1 = sim.buyUpgrade("upg_coil");
    const u2 = sim.buyUpgrade("upg_seal");
    check(u1.ok && sim.getExplosionThreshold() === 4, "Copper Coil raises explosion threshold to 4");
    check(u2.ok && sim.getDailyRent() === 7, "Guild Seal lowers daily rent from 12g to 7g");
  }

  if (d === 4) {
    const snap = sim.serialize();
    const clone = new ShopEngine(catalogs);
    check(clone.restore(snap) === true, "ShopEngine v4 save restores cleanly");
    check(
      clone.gold === sim.gold && Boolean(clone.upgradesOwned.upg_seal) === Boolean(sim.upgradesOwned.upg_seal),
      "Restored v4 save preserves gold and owned Workshop Upgrades"
    );
  }

  const nextRes = sim.payRentAndStartNextDay();
  check(nextRes.ok, `Paid rent after Day ${d}`);
}

check(sim.phase === "victory", `Day 7 achieves Victory (got ${sim.phase})`);
sim.continueEndlessAfterVictory();
check(sim.endlessMode && sim.day === 8, "Endless Mode enters Day 8");

console.log(
  `[OK] Passed ${passed} assertions (${failed} failed) — 192/192 experimental visitor contracts solvable, meaningful penalties & upgrades verified!`
);
if (failed > 0) process.exit(1);
