import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DeterministicRng,
  StateCanonicalizer,
  MixtureState,
  ReactionRuleEngine,
  RuleEngine,
  CombinationSolver,
  WorldValidator,
  SeedGenerator,
  RecipeAnalyzer,
  GoalEvaluator,
  ClueGenerator,
  PuzzleValidator,
  PuzzleGenerator,
  DiscoveryManager,
  ExperimentManager,
  PuzzleManager,
  SaveManager,
} from "../web_preview/engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "data");

const worldConfig = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "world_config.json"), "utf8"));
const propsDoc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "properties.json"), "utf8"));
const ingsDoc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "ingredients.json"), "utf8"));
const balance = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "balance.json"), "utf8"));

const propertiesList = propsDoc.properties;
const propertiesById = Object.fromEntries(propertiesList.map((p) => [p.id, p]));
const ingredientsList = ingsDoc.ingredients;
const ingredientsById = Object.fromEntries(ingredientsList.map((i) => [i.id, i]));
const baseIds = ingredientsList.filter((i) => i.is_base).map((i) => i.id);
const allIds = ingredientsList.map((i) => i.id);

let passed = 0;
function check(cond, msg) {
  assert.ok(cond, msg);
  passed++;
}

// ============================================================================
// 1. Cross-language Hash & PRNG Determinism Check
// ============================================================================
check(
  DeterministicRng.hashHex128("seed=48291") === "659bd5c4497402a49b8f85e505422761",
  "Cross-runtime 128-bit digest matches Python & GDScript reference exactly"
);
const rng1 = new DeterministicRng("48291", "2.0.0");
const rng2 = new DeterministicRng("48291", "2.0.0");
for (let i = 0; i < 20; i++) {
  assert.equal(rng1.nextU32(), rng2.nextU32());
}
passed++;

// ============================================================================
// 2. Stage A — Expanded Catalog & Composite ReactionRuleEngine (4 Mechanics)
// ============================================================================
check(ingredientsList.length === 24, "24 ingredients in catalog");
check(propertiesList.length === 50, "50 properties in catalog");
check(baseIds.length === 6, "6 base substances");

{
  const testIngs = {
    water: { id: "water", category: "base", properties: ["liquid", "moisture"] },
    fire: { id: "fire", category: "modifier", properties: ["heat"] },
    crystal: { id: "crystal", category: "catalyst", properties: ["crystallinity"] },
    acid: { id: "acid", category: "base", properties: ["acidic"] },
    omni: { id: "omni", category: "reagent", properties: ["p1", "p2", "p3", "p4", "p5", "p6", "p7"] },
  };
  const testRules = [
    {
      id: "r_steam",
      trigger: { reagent: "fire", required_properties: ["moisture"], forbidden_properties: [] },
      effects: [{ type: "transform_property", from: "moisture", to: "steam" }],
      category: "order",
    },
    {
      id: "r_smoke",
      trigger: { reagent: "water", required_properties: ["heat"], forbidden_properties: [] },
      effects: [{ type: "transform_property", from: "heat", to: "smoke" }],
      category: "order",
    },
    {
      id: "r_cat",
      trigger: {
        reagent: "crystal",
        required_properties: ["heat", "steam"],
        forbidden_properties: ["acidic"],
      },
      effects: [{ type: "add_property", property: "radiance" }],
      category: "catalyst",
    },
  ];

  // Order-sensitive reaction: Water -> Fire = Steam vs Fire -> Water = Smoke
  const simWF = ReactionRuleEngine.runFullSequence(["water", "fire"], testIngs, testRules, 8);
  const simFW = ReactionRuleEngine.runFullSequence(["fire", "water"], testIngs, testRules, 8);
  check(simWF.ok && simWF.final_state.hasProperty("steam"), "Order mechanic: Water -> Fire = steam");
  check(simFW.ok && simFW.final_state.hasProperty("smoke"), "Order mechanic: Fire -> Water = smoke");
  check(!simWF.final_state.equalsState(simFW.final_state), "Order mechanic: A->B != B->A");

  // Catalyst fires when required pair present, blocked when forbidden impurity present
  const simCatOk = ReactionRuleEngine.runFullSequence(
    ["water", "fire", "crystal"],
    testIngs,
    testRules,
    8
  );
  check(simCatOk.ok && simCatOk.final_state.hasProperty("radiance"), "Catalyst fires when heat + steam present");

  const simCatBlk = ReactionRuleEngine.runFullSequence(
    ["water", "fire", "acid", "crystal"],
    testIngs,
    testRules,
    8
  );
  check(
    simCatBlk.ok && !simCatBlk.final_state.hasProperty("radiance"),
    "Catalyst blocked by forbidden acidic property"
  );
  check(simCatBlk.steps[2].blocked_rules.length === 1, "Blocked catalyst rule reported for diagnostics");

  // Max 8 properties rejection without mutating original state
  const sKeep = MixtureState.fromProperties(["cold", "liquid"], 1);
  const rOver = ReactionRuleEngine.applyStep(sKeep, "omni", testIngs, testRules, 8);
  check(!rOver.ok && rOver.error === "max_properties_exceeded", "Limit >8 properties rejected safely");
  assert.deepEqual(sKeep.properties, ["cold", "liquid"]);
  passed++;
}

// ============================================================================
// 3. SeedGenerator v2 & WorldValidator across Multiple Seeds
// ============================================================================
{
  const wA = SeedGenerator.generateWorld("48291", "2.0.0", propertiesList, ingredientsList, worldConfig, balance);
  const wB = SeedGenerator.generateWorld("48291", "2.0.0", propertiesList, ingredientsList, worldConfig, balance);
  check(wA.world_hash === wB.world_hash, "Same Seed -> identical world_hash");
  check(JSON.stringify(wA.rules) === JSON.stringify(wB.rules), "Same Seed -> identical composite rules");

  const wDiff = SeedGenerator.generateWorld("AURORA-7", "2.0.0", propertiesList, ingredientsList, worldConfig, balance);
  check(wA.world_hash !== wDiff.world_hash, "Different Seeds -> distinct worlds");

  for (const seed of ["48291", "AURORA-7", "HERMES-314", "OBSIDIAN-99", "КИРИЛЛИЦА-42", "OMEGA-999"]) {
    const w = SeedGenerator.generateWorld(seed, "2.0.0", propertiesList, ingredientsList, worldConfig, balance);
    const val = WorldValidator.validateWorld(w, propertiesById, ingredientsById, baseIds, {
      ...balance.generator,
      max_mixture_properties: worldConfig.max_mixture_properties,
    });
    check(val.valid, `Seed '${seed}' passes WorldValidator (${val.errors.join(",")})`);
  }
}

// ============================================================================
// 4. Stage B, C & E — 120-Puzzle Batch Benchmark (6 Seeds × 20 Campaign Puzzles)
// ============================================================================
const BENCHMARK_SEEDS = [
  "48291",
  "AURORA-7",
  "HERMES-314",
  "OBSIDIAN-99",
  "PARACELSUS-88",
  "SOLARIS-2026",
];

let totalPuzzlesGenerated = 0;
let solvableCount = 0;
let diverseOrJustifiedCount = 0;
let altSolutionsAcceptedCount = 0;
const typeCounts = { restoration: 0, sequence: 0, constraints: 0, optimization: 0, multistage: 0 };
const stepsByDifficulty = {};

for (const seed of BENCHMARK_SEEDS) {
  const world = SeedGenerator.generateWorld(
    seed,
    "2.0.0",
    propertiesList,
    ingredientsList,
    worldConfig,
    balance
  );
  const campaignA = PuzzleGenerator.generateCampaignPuzzles(
    world,
    propertiesById,
    ingredientsById,
    baseIds,
    worldConfig,
    balance
  );
  const campaignB = PuzzleGenerator.generateCampaignPuzzles(
    world,
    propertiesById,
    ingredientsById,
    baseIds,
    worldConfig,
    balance
  );

  check(campaignA.length === 20, `Seed '${seed}' generates 20 campaign puzzles`);
  check(
    JSON.stringify(campaignA) === JSON.stringify(campaignB),
    `Seed '${seed}' puzzle generation is 100% deterministic`
  );

  for (const p of campaignA) {
    totalPuzzlesGenerated++;
    typeCounts[p.type] = (typeCounts[p.type] || 0) + 1;
    const d = p.difficulty;
    if (!stepsByDifficulty[d]) stepsByDifficulty[d] = [];
    stepsByDifficulty[d].push(p.solution.ingredients.length);

    // Verify canonical solution solves the puzzle
    const sim = ReactionRuleEngine.runFullSequence(
      p.solution.ingredients,
      ingredientsById,
      world.rules,
      worldConfig.max_mixture_properties
    );
    const evalRes = GoalEvaluator.evaluateAttempt(p, p.solution.ingredients, sim, ingredientsById);
    if (evalRes.solved) solvableCount++;
    check(evalRes.solved, `Seed '${seed}' ${p.id} is solvable`);

    // Verify player-safe view strictly strips internal solution
    const safeView = PuzzleValidator.toPlayerSafeView(p, 2);
    check(!("solution" in safeView), `Seed '${seed}' ${p.id} strips internal solution`);
    check(
      safeView.visible_clues.length === 2 && safeView.total_clues_count >= 3,
      `Seed '${seed}' ${p.id} exposes 2 progressive clues initially`
    );

    if (p.validation_summary.has_alternatives || p.validation_summary.justified_unique) {
      diverseOrJustifiedCount++;
    }
  }

  // Test PuzzleManager accepting ANY valid alternative solution (not just internal `solution`)
  const pm = new PuzzleManager();
  pm.configureCampaign(campaignA, balance.puzzles);
  for (const p of campaignA) {
    if (p.validation_summary.has_alternatives) {
      pm.setActivePuzzle(p.id);
      // Find an alternative sequence and verify PuzzleManager marks the order solved!
      const buckets = ReactionRuleEngine.buildReagentBuckets(world.rules);
      const solKey = p.solution.ingredients.join("->");
      let foundAlt = null;
      for (const b of baseIds) {
        for (const r of allIds) {
          const cand = [b, r];
          if (cand.join("->") === solKey) continue;
          const s = ReactionRuleEngine.runFullSequence(cand, ingredientsById, buckets, 8);
          if (s.ok && GoalEvaluator.evaluateAttempt(p, cand, s, ingredientsById).solved) {
            foundAlt = { seq: cand, sim: s };
            break;
          }
        }
        if (foundAlt) break;
      }
      if (foundAlt) {
        const altOut = pm.evaluateActiveOrderAttempt(foundAlt.seq, foundAlt.sim, ingredientsById, true);
        check(altOut.solved, `PuzzleManager accepts non-canonical valid solution for ${p.id}`);
        altSolutionsAcceptedCount++;
        break;
      }
    }
  }
}

const diversityRatio = diverseOrJustifiedCount / totalPuzzlesGenerated;
check(solvableCount === totalPuzzlesGenerated, "100% solvability across all 120 generated puzzles");
check(
  diversityRatio >= 0.7,
  `Solution diversity / justified uniqueness >= 70% (actual: ${(diversityRatio * 100).toFixed(1)}%)`
);
check(altSolutionsAcceptedCount > 0, "Alternative non-canonical solutions verified accepted");

// ============================================================================
// 5. Diagnostic Feedback (`GoalEvaluator`) & SaveManager v2 Recovery Tests
// ============================================================================
{
  const mockPuzzle = {
    id: "diag_test",
    goal: { required_properties: ["steam"], forbidden_properties: ["toxicity"] },
    constraints: { max_operations: 3, required_categories: ["modifier"] },
  };
  const mockSimBad = {
    ok: true,
    final_state: MixtureState.fromProperties(["liquid", "toxicity", "instability"], 2),
    steps: [
      {
        previous_state: MixtureState.fromProperties(["steam"], 0),
        state: MixtureState.fromProperties(["liquid", "toxicity", "instability"], 1),
      },
    ],
  };
  const diagEval = GoalEvaluator.evaluateAttempt(
    mockPuzzle,
    ["water", "poison", "ash", "salt"],
    mockSimBad,
    ingredientsById
  );
  const codes = diagEval.diagnostics.map((d) => d.code);
  check(!diagEval.solved, "Failed attempt marked unsolved");
  check(codes.includes("property_lost"), "Detects required property obtained then lost on later step");
  check(codes.includes("forbidden_property_present"), "Detects forbidden impurity");
  check(codes.includes("unwanted_instability"), "Detects unwanted instability");
  check(codes.includes("max_operations_exceeded"), "Detects operation budget exceeded");
  check(codes.includes("required_category_missing"), "Detects missing required ingredient category");

  // Atomic Save v2 + Corrupted Save Backup Recovery
  const memStore = new Map();
  const mockStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };
  const world = SeedGenerator.generateWorld("48291", "2.0.0", propertiesList, ingredientsList, worldConfig, balance);
  const payload = SaveManager.buildPayload(
    world,
    [],
    [],
    { usage_counts: {}, synthesized_samples: [] },
    { discovered_properties: {} },
    { adaptive_hints_enabled: true },
    { adaptive_hints: true, locale: "ru" },
    { active_puzzle_id: "puzzle_001", solved_by_id: { puzzle_001: true } }
  );
  check(SaveManager.saveAtomicToStorage(mockStorage, payload, "alx_v2").ok, "Save v2 succeeds");
  check(SaveManager.saveAtomicToStorage(mockStorage, payload, "alx_v2").ok, "Save v2 rotates backup");
  mockStorage.setItem("alx_v2", "{corrupted_json...");
  const rec = SaveManager.loadWithBackupRecoveryFromStorage(mockStorage, "alx_v2");
  check(rec.ok && rec.recovered_from_backup, "Save v2 recovers automatically from backup");
  check(rec.data.puzzles.solved_by_id.puzzle_001 === true, "Campaign progress restored intact");
}

console.log("=========================================================");
console.log(`[OK] ALL ${passed} AUTOMATED V0.2.0 ASSERTIONS PASSED!`);
console.log(`  • Total Benchmark Puzzles: ${totalPuzzlesGenerated} (across ${BENCHMARK_SEEDS.length} Seeds)`);
console.log(`  • Verified Solvability:    ${solvableCount}/${totalPuzzlesGenerated} (100.0%)`);
console.log(`  • Diversity / Justified:   ${diverseOrJustifiedCount}/${totalPuzzlesGenerated} (${(diversityRatio * 100).toFixed(1)}%)`);
console.log(`  • Puzzle Type Breakdown:   ${JSON.stringify(typeCounts)}`);
const avgStepsSummary = Object.entries(stepsByDifficulty)
  .map(([d, arr]) => `D${d}:${(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)}`)
  .join(" ");
console.log(`  • Avg Steps by Difficulty: ${avgStepsSummary}`);
console.log("=========================================================");
