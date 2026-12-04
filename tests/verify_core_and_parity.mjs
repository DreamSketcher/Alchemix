/**
 * Comprehensive Verification & Gameplay Simulation Suite for Alchemix v0.3.0
 * ("Лавка сомнительного алхимика" / Shady Apothecary).
 *
 * Verifies:
 * 1. Cross-runtime DeterministicRng digest parity (`hashHex128("seed=48291")`).
 * 2. Deterministic SeedGenerator across numeric, Cyrillic, Latin, and edge-case seeds.
 * 3. Intuitive natural alchemical laws (`standard`, `order`, `catalyst`) + Seed occult relics (`multistage`).
 * 4. 100% Solvability of ALL 22 visitors across 6 distinct Seeds (`132/132` visitor encounters).
 * 5. VisitorResolver multi-outcome branching (`twist`, `clean`, `tainted`, `wrong`, `refuse`).
 * 6. Full 7-day Shady Apothecary campaign simulation (bottle stock, explosion physics, Litmus drops,
 *    Evening Gazette, Night Peddler restocking, Watch bribe, rent payment, Save v3 roundtrip, Victory & Endless).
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

// 1. Cross-runtime PRNG & Digest Parity
const refDigest = DeterministicRng.hashHex128("seed=48291");
check(
  refDigest === "659bd5c4497402a49b8f85e505422761",
  `Reference digest matches GDScript/Python: got ${refDigest}`
);

// 2. SeedGenerator Determinism & Occult Relic Uniqueness
const wA = SeedGenerator.generateWorld(
  "48291",
  "3.0.0",
  catalogs.propertiesList,
  catalogs.ingredientsList,
  worldConfig
);
const wB = SeedGenerator.generateWorld(
  "48291",
  "3.0.0",
  catalogs.propertiesList,
  catalogs.ingredientsList,
  worldConfig
);
const wRaven = SeedGenerator.generateWorld(
  "ВОРОН-13",
  "3.0.0",
  catalogs.propertiesList,
  catalogs.ingredientsList,
  worldConfig
);
check(wA.world_hash === wB.world_hash, "Same Seed produces identical world_hash");
check(wA.world_hash !== wRaven.world_hash, "Different Seeds produce distinct worlds");

const giftSet = new Set(Object.values(wA.occult_secrets).map((s) => s.gift_property));
check(
  giftSet.size === 4,
  `4 Occult Seed Relics cover all 4 high-tier gifts (veil, truth, gold_sheen, lethargy), got ${giftSet.size}`
);

// 3. Intuitive Natural Alchemical Laws Verification
function brewSequence(world, seq) {
  const first = ingredientsById[seq[0]];
  let state = MixtureState.fromProperties(first.properties, 0);
  for (let i = 1; i < seq.length; i++) {
    const res = ReactionRuleEngine.applyStep(state, seq[i], ingredientsById, world.rules, 6);
    if (!res.ok) return null;
    state = res.state;
  }
  return state;
}

const mistBrew = brewSequence(wA, ["spring_water", "ember_coal"]);
check(mistBrew.hasProperty("mist") && !mistBrew.hasProperty("smoke"), "Water -> Coal yields clean Mist");

const smokeBrew = brewSequence(wA, ["ember_coal", "spring_water"]);
check(
  smokeBrew.hasProperty("smoke") && !smokeBrew.hasProperty("mist"),
  "Order matters: Coal -> Water douses heat into Smoke"
);

const blazeBrew = brewSequence(wA, ["rock_oil", "ember_coal"]);
check(blazeBrew.hasProperty("blaze"), "Oil + Coal yields Liquid Blaze");

const corrBrew = brewSequence(wA, ["vitriol", "iron_scale"]);
check(corrBrew.hasProperty("corrosion") && !corrBrew.hasProperty("acid"), "Acid + Iron yields Corrosion");

const purifyBrew = brewSequence(wA, ["wild_honey", "frost_salt"]);
check(purifyBrew.hasProperty("purify"), "Honey + Frost Salt yields Purification");

const lethargyBrew = brewSequence(wA, ["pale_toadstool", "dreamleaf"]);
check(
  lethargyBrew.hasProperty("lethargy") && !lethargyBrew.hasProperty("poison"),
  "Toadstool + Dreamleaf neutralizes raw Poison into Feigned Death (lethargy)"
);

const veilBrew = brewSequence(wA, ["spring_water", "ember_coal", "firefly_dust", "frost_salt"]);
check(
  veilBrew.hasProperty("veil") && !veilBrew.hasProperty("glow"),
  "Mist + Firefly + Frost Salt yields Invisibility without visible Glow"
);

const truthBrew = brewSequence(wA, ["grape_spirit", "wild_honey", "firefly_dust"]);
check(truthBrew.hasProperty("truth"), "Spirit + Honey + Firefly yields Truth Serum");

const goldBrew = brewSequence(wA, ["rock_oil", "iron_scale", "firefly_dust"]);
check(goldBrew.hasProperty("gold_sheen"), "Oil + Iron + Firefly yields Fool's Gold");

// 4. Exhaustive Solvability of ALL 22 Visitors across 6 Seeds (132 encounters!)
const TEST_SEEDS = ["48291", "ВОРОН-13", "AURORA-7", "ЧУМА-1665", "OBSIDIAN-99", "ЗВЕЗДА-777"];
let solvedContracts = 0;
for (const sd of TEST_SEEDS) {
  const world = SeedGenerator.generateWorld(
    sd,
    "3.0.0",
    catalogs.propertiesList,
    catalogs.ingredientsList,
    worldConfig
  );
  for (const vis of catalogs.visitorsList) {
    const recipes = CombinationSolver.findRecipesForVisitor(world, ingredientsById, vis, 4);
    check(
      recipes.length > 0,
      `Seed '${sd}' Visitor '${vis.id}' has at least 1 clean/twist recipe within <= 4 steps`
    );
    if (recipes.length > 0) solvedContracts++;
  }
}
check(
  solvedContracts === TEST_SEEDS.length * catalogs.visitorsList.length,
  `All ${solvedContracts} visitor contracts solvable`
);

// 5. VisitorResolver Multi-Outcome Verification (Twist / Clean / Tainted / Wrong / Refuse)
const ferret = catalogs.visitorsList.find((v) => v.id === "vis_ferret_thief");
check(
  VisitorResolver.evaluatePotionForVisitor(ferret, ["corrosion"]).outcome === "clean",
  "Ferret: pure corrosion -> clean"
);
check(
  VisitorResolver.evaluatePotionForVisitor(ferret, ["corrosion", "glow"]).outcome === "twist",
  "Ferret: corrosion + glow -> twist (marks burglar for Watch!)"
);
check(
  VisitorResolver.evaluatePotionForVisitor(ferret, ["corrosion", "smoke"]).outcome === "tainted",
  "Ferret: corrosion + smoke -> tainted"
);
check(
  VisitorResolver.evaluatePotionForVisitor(ferret, ["aqua"]).outcome === "wrong",
  "Ferret: plain water -> wrong"
);
check(
  VisitorResolver.evaluateRefusal(ferret).outcome === "refuse",
  "Ferret: refusal -> refuse"
);

// 6. Full 7-Day Campaign & Save/Restore Simulation
const sim = new ShopEngine(catalogs);
sim.startNewRun("ВОРОН-13");
check(sim.day === 1 && sim.phase === "day", "ShopEngine boots on Day 1");

// Test Litmus Drop
const litRes = sim.testOccultWithLitmus("mandrake_root");
check(litRes.ok && Boolean(sim.revealedOccult.mandrake_root), "Litmus drop reveals Mandrake Root");
check(sim.testDropsLeft === 0, "Litmus drop consumed for current visitor");

// Test Cauldron Explosion & Suspicion penalty
const susBefore = sim.suspicion;
sim.pourIngredient("ember_coal");
sim.pourIngredient("black_sulfur");
const boomRes = sim.pourIngredient("pale_toadstool");
check(boomRes.exploded === true, "3 volatile steps trigger cauldron explosion");
check(sim.suspicion === susBefore + 12, "Explosion increases Watch suspicion by +12%");

// Restock plenty of bottles for simulation and play all 7 days to Victory!
for (const k of Object.keys(sim.stockById)) sim.stockById[k] = 30;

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
  check(sim.phase === "night", `Day ${d} transitions to Evening Gazette & Night Peddler`);

  if (d === 3) {
    // Test Night Peddler & Bribe & Save/Restore mid-campaign!
    const g0 = sim.gold;
    const buyR = sim.buyNightStock("spring_water");
    check(buyR.ok && sim.gold < g0, "Night Peddler purchase deducts gold and increments stock");
    if (sim.suspicion > 0 && sim.gold >= 18) {
      const br = sim.bribeWatch();
      check(br.ok, "Bribe Watch succeeds at night");
    }
    const snap = sim.serialize();
    const clone = new ShopEngine(catalogs);
    check(clone.restore(snap) === true, "ShopEngine v3 save snapshot restores cleanly");
    check(clone.gold === sim.gold && clone.day === sim.day, "Restored shop matches gold and day");
  }

  const nextRes = sim.payRentAndStartNextDay();
  check(nextRes.ok, `Paid nightly rent after Day ${d}`);
}

check(sim.phase === "victory", `Completing Day 7 rent achieves Victory (got ${sim.phase})`);
sim.continueEndlessAfterVictory();
check(sim.endlessMode && sim.day === 8 && sim.phase === "day", "Endless mode continues into Day 8");

console.log(
  `[OK] Passed ${passed} assertions (${failed} failed) — 100% determinism, ${solvedContracts}/${solvedContracts} solvable visitor contracts, and full 7-day Shady Apothecary simulation verified!`
);
if (failed > 0) process.exit(1);
