import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  DeterministicRng.hashHex128("seed=48291").length === 32,
  "Hash digest is 128-bit (32 hex chars)"
);
const rng1 = new DeterministicRng("48291", "1.0.0");
const rng2 = new DeterministicRng("48291", "1.0.0");
for (let i = 0; i < 20; i++) {
  assert.equal(rng1.nextU32(), rng2.nextU32());
}
passed++;

// ============================================================================
// 2. Section 11.1 — Unit Tests (RuleEngine, MixtureState, Canonicalizer)
// ============================================================================
{
  const testIngs = {
    water: { id: "water", properties: ["liquid", "cold"] },
    fire: { id: "fire", properties: ["heat"] },
    crystal: { id: "crystal", properties: ["mineral", "luminescent"] },
    omni: { id: "omni", properties: ["p1", "p2", "p3", "p4", "p5", "p6", "p7"] },
  };
  const testRules = [
    { input_property: "cold", reagent: "fire", output_property: "steam", category: "common" },
    { input_property: "steam", reagent: "fire", output_property: "plasma", category: "rare" },
    { input_property: "liquid", reagent: "crystal", output_property: "viscous", category: "common" },
    { input_property: "cold", reagent: "crystal", output_property: "frost", category: "common" },
  ];

  // Single rule + preservation + no intra-step cascade
  const s0 = MixtureState.fromProperties(["cold", "liquid"], 0);
  const r1 = RuleEngine.applyIngredient(s0, "fire", testIngs, testRules, 8);
  check(r1.ok, "11.1.1 Single rule step succeeds");
  assert.deepEqual(r1.state.properties, ["heat", "liquid", "steam"]);
  passed++;

  // Multiple simultaneous rules
  const rMulti = RuleEngine.applyIngredient(s0, "crystal", testIngs, testRules, 8);
  check(rMulti.ok && rMulti.transitions.length === 2, "11.1.3 Multiple rules fire simultaneously");
  assert.deepEqual(rMulti.state.properties, ["frost", "luminescent", "mineral", "viscous"]);
  passed++;

  // Duplicate removal
  const rDup = RuleEngine.applyIngredient(s0, "water", testIngs, testRules, 8);
  assert.deepEqual(rDup.state.properties, ["cold", "liquid"]);
  passed++;

  // Max 8 properties rejection without mutating original state
  const sKeep = MixtureState.fromProperties(["cold", "liquid"], 1);
  const rOver = RuleEngine.applyIngredient(sKeep, "omni", testIngs, testRules, 8);
  check(!rOver.ok && rOver.error === "max_properties_exceeded", "11.1.5 Limit >8 rejected");
  assert.deepEqual(sKeep.properties, ["cold", "liquid"]);
  passed++;

  // Repeated ingredient reuse (second fire turns steam -> plasma)
  const rRepeat = RuleEngine.applyIngredient(r1.state, "fire", testIngs, testRules, 8);
  check(rRepeat.ok && rRepeat.state.hasProperty("plasma"), "11.1.6 Repeated ingredient reuse");

  // Invalid ingredient handling
  const rBad = RuleEngine.applyIngredient(s0, "unknown_reagent", testIngs, testRules, 8);
  check(!rBad.ok && rBad.error === "invalid_ingredient", "11.1.7 Invalid ingredient rejected safely");
  assert.deepEqual(rBad.state.properties, ["cold", "liquid"]);
  passed++;

  // Canonicalization & metadata independence
  const c1 = MixtureState.fromProperties(["cold", "liquid", "energy", "cold"], 1);
  const c2 = MixtureState.fromProperties(["energy", "liquid", "cold"], 9);
  check(c1.equalsState(c2) && c1.canonicalKey() === "cold|energy|liquid", "11.1.8 Canonical state");
}

// ============================================================================
// 3. Section 11.2 — Seed Generator & WorldValidator Tests
// ============================================================================
{
  const wA = SeedGenerator.generateWorld("48291", "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
  const wB = SeedGenerator.generateWorld("48291", "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
  check(wA.world_hash === wB.world_hash, "11.2.1 Same seed -> identical world_hash");
  check(JSON.stringify(wA.rules) === JSON.stringify(wB.rules), "11.2.3 Same seed -> identical rules");

  const wDiff = SeedGenerator.generateWorld("AURORA-7", "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
  check(wA.world_hash !== wDiff.world_hash, "11.2.2 Different seeds -> distinct worlds");

  const wV2 = SeedGenerator.generateWorld("48291", "2.0.0", propertiesList, ingredientsList, worldConfig, balance);
  check(wA.world_hash !== wV2.world_hash, "11.2.4 Generator version affects output");

  const wEmpty1 = SeedGenerator.generateWorld("", "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
  const wEmpty2 = SeedGenerator.generateWorld("  \t\n ", "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
  check(wEmpty1.world_hash === wEmpty2.world_hash, "11.2.5 Empty/whitespace seeds handled predictably");

  for (const seed of ["48291", "AURORA-7", "HERMES-314", "OBSIDIAN-99", "КИРИЛЛИЦА-42", "OMEGA-999"]) {
    const w = SeedGenerator.generateWorld(seed, "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
    const val = WorldValidator.validateWorld(w, propertiesById, ingredientsById, baseIds, {
      ...balance.generator,
      max_mixture_properties: worldConfig.max_mixture_properties,
    });
    check(val.valid, `11.2.6 Seed '${seed}' passes WorldValidator (${val.errors.join(",")})`);
  }
}

// ============================================================================
// 4. Section 11.3 — Combination Solver Tests
// ============================================================================
{
  const solver = new CombinationSolver(8);
  const synthIngs = {
    a: { id: "a", properties: ["p1", "p2"] },
    b: { id: "b", properties: ["p2", "p1"] },
    c: { id: "c", properties: ["p3"] },
  };
  const synthWorld = {
    seed: "SYN",
    generator_version: "1.0.0",
    ruleset_version: "1.0.0",
    world_hash: "syn_01",
    rules: [{ input_property: "p1", reagent: "c", output_property: "goal", category: "common" }],
  };

  // State merging
  const rep = solver.exploreWorld(synthWorld, synthIngs, ["a", "b"], ["c"], { max_depth: 2, use_cache: false });
  check(rep.stats.unique_states === 2, "11.3.1 Equivalent states merge in BFS");

  // Path reproducibility for mythic property
  const world = SeedGenerator.generateWorld("48291", "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
  const realSolver = new CombinationSolver(8);
  for (const mythic of ["philosopher_spark", "prima_materia", "astral_resonance"]) {
    const pathRes = realSolver.findPathToProperty(mythic, world, ingredientsById, baseIds, allIds, {
      max_depth: 3,
      max_states: 4000,
    });
    check(pathRes.found, `11.3.2 Solver finds path to mythic property ${mythic}`);
    const replay = RuleEngine.runSequence(
      pathRes.initial_ingredient,
      pathRes.sequence,
      ingredientsById,
      world.rules,
      worldConfig.max_mixture_properties
    );
    check(replay.ok && replay.final_state.hasProperty(mythic), `11.3.2 Solver path for ${mythic} reproduces`);
  }

  // Unreachable target
  const unreach = solver.findPathToProperty("nonexistent_prop", synthWorld, synthIngs, ["a"], ["c"], { max_depth: 3 });
  check(!unreach.found, "11.3.3 Unreachable target returns found=false");

  // Search limits
  const limited = realSolver.exploreWorld(world, ingredientsById, baseIds, allIds, {
    max_depth: 1,
    max_states: 10,
    use_cache: false,
  });
  check(limited.stats.states_explored <= 10 && limited.stats.max_depth_reached <= 1, "11.3.4 Search limits enforced");

  // Cancellation
  realSolver.resetCancel();
  const cancelled = realSolver.exploreWorld(world, ingredientsById, baseIds, allIds, {
    max_depth: 3,
    max_states: 5000,
    cancel_after_states: 6,
    use_cache: false,
  });
  check(cancelled.stats.cancelled && cancelled.stats.states_explored === 6, "11.3.5 Cancellation stops BFS");
  realSolver.resetCancel();

  // Cache consistency
  realSolver.clearCache();
  const fresh = realSolver.exploreWorld(world, ingredientsById, baseIds, allIds, { max_depth: 2, use_cache: true });
  const cached = realSolver.exploreWorld(world, ingredientsById, baseIds, allIds, { max_depth: 2, use_cache: true });
  check(cached.stats.from_cache, "11.3.6 Solver hits cache on repeated query");
  assert.deepEqual(fresh.reachable_properties, cached.reachable_properties);
  passed++;
}

// ============================================================================
// 5. Section 11.4 — Integration, Epistemic Discovery Isolation, & Save Recovery
// ============================================================================
{
  // Test multi-property ambiguity protection (Section 6.4)
  const ambigRules = [
    { input_property: "cold", reagent: "crystal", output_property: "frost", category: "common" },
    { input_property: "liquid", reagent: "crystal", output_property: "viscous", category: "common" },
  ];
  const dm = new DiscoveryManager({ confirm_min_isolated_evidence: 2, mastery_min_distinct_contexts: 3 });
  const stepAmbig = RuleEngine.applyIngredient(
    MixtureState.fromProperties(["cold", "liquid"], 0),
    "crystal",
    ingredientsById,
    ambigRules,
    8
  );
  dm.registerExperimentSteps("exp_00001", [stepAmbig]);
  const pub1 = dm.getPublicDiscoveries();
  check(pub1.every((d) => d.status === "observed" && d.is_ambiguous && d.input_property === "?"),
    "6.4 Simultaneous multi-property transformation masks input as '?' and stays observed");

  // Repeating exact same ambiguous mixture does NOT falsely confirm!
  dm.registerExperimentSteps("exp_00002", [stepAmbig]);
  check(dm.getRuleStatus("cold", "crystal") === "observed",
    "6.4 Repeating identical ambiguous mixture does NOT falsely confirm rule");

  // Isolating with `mist` (["cold", "vapor"]) + `crystal` -> only `cold` transforms -> confirms!
  const stepIsolate = RuleEngine.applyIngredient(
    MixtureState.fromProperties(["cold", "vapor"], 0),
    "crystal",
    ingredientsById,
    ambigRules,
    8
  );
  dm.registerExperimentSteps("exp_00003", [stepIsolate]);
  check(dm.getRuleStatus("cold", "crystal") === "confirmed",
    "6.4 Isolating experiment upgrades status to confirmed");

  // Third distinct context (`frost_shard` = ["cold", "solid"]) upgrades confirmed -> mastered!
  const stepMaster = RuleEngine.applyIngredient(
    MixtureState.fromProperties(["cold", "solid"], 0),
    "crystal",
    ingredientsById,
    ambigRules,
    8
  );
  dm.registerExperimentSteps("exp_00004", [stepMaster]);
  check(dm.getRuleStatus("cold", "crystal") === "mastered",
    "6.2 Applying confirmed rule in 3rd distinct context without spoiler hints upgrades to mastered");

  // Atomic Save + Backup Recovery + Experiment Replay
  const world = SeedGenerator.generateWorld("48291", "1.0.0", propertiesList, ingredientsList, worldConfig, balance);
  const em = new ExperimentManager();
  em.configure(world, ingredientsById, worldConfig);
  const expRun = em.runCompleteExperiment("water", ["fire", "crystal"], 1700000500);
  check(expRun.ok && expRun.experiment.id === "exp_00001", "11.4 Experiment recorded");

  const memStorage = {
    _map: new Map(),
    getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
    setItem(k, v) { this._map.set(k, String(v)); },
    removeItem(k) { this._map.delete(k); },
  };
  const payload = SaveManager.buildPayload(
    world,
    em.getExperiments(),
    dm.serializeAll(),
    { usage_counts: { water: 1 } },
    { liquid: { property_id: "liquid", source: "intrinsic" } },
    { adaptive_hints_enabled: true, current_level: 0 },
    { adaptive_hints: true, locale: "ru" }
  );
  check(SaveManager.saveAtomicToStorage(memStorage, payload, "slot").ok, "11.4.4 First atomic save");
  check(SaveManager.saveAtomicToStorage(memStorage, payload, "slot").ok, "11.4.4 Second atomic save populates backup");

  // Corrupt primary save and verify automatic recovery from backup
  memStorage.setItem("slot", "{corrupted_json");
  const recovered = SaveManager.loadWithBackupRecoveryFromStorage(memStorage, "slot");
  check(recovered.ok && recovered.recovered_from_backup, "11.4.6 Automatic backup recovery on corrupted save");

  const emRestored = new ExperimentManager();
  emRestored.configure(world, ingredientsById, worldConfig);
  emRestored.restoreExperiments(recovered.data.experiments);
  const replayed = emRestored.replayExperiment("exp_00001");
  check(replayed.ok && replayed.matches_original, "11.4.7 Restored experiment replays identically");
}

console.log(`[OK] ALL ${passed} AUTOMATED CORE, SEED, SOLVER, DISCOVERY & INTEGRATION ASSERTIONS PASSED!`);
