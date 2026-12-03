// Pure deterministic Alchemix Core + Game Systems module.
// Bit-for-bit identical to GDScript 2.0 implementation in `src/core/` and `src/systems/`.

export class DeterministicRng {
  static FNV_OFFSET_32 = 0x811c9dc5;
  static FNV_PRIME_32 = 0x01000193;

  constructor(seedText = "DEFAULT_SEED", generatorVersion = "1.0.0") {
    this._a = 0;
    this._b = 0;
    this._c = 0;
    this._counter = 1;
    this.seedFromString(seedText, generatorVersion);
  }

  static normalizeSeed(rawSeed, maxLength = 128) {
    if (rawSeed === null || rawSeed === undefined) {
      return "DEFAULT_SEED";
    }
    const text = String(rawSeed);
    const chars = [];
    let prevSpace = true;
    for (const ch of text) {
      const code = ch.codePointAt(0);
      if (code <= 32) {
        if (!prevSpace) {
          chars.push(" ");
          prevSpace = true;
        }
      } else {
        chars.push(ch);
        prevSpace = false;
      }
    }
    let joined = chars.join("").trim();
    if (!joined) return "DEFAULT_SEED";
    if (maxLength > 0) {
      const cps = Array.from(joined);
      if (cps.length > maxLength) {
        joined = cps.slice(0, maxLength).join("").trim();
      }
    }
    return joined || "DEFAULT_SEED";
  }

  static fnv1a32Bytes(bytes, offsetBasis = DeterministicRng.FNV_OFFSET_32) {
    let h = offsetBasis >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h = (h ^ (bytes[i] & 0xff)) >>> 0;
      h = Math.imul(h, DeterministicRng.FNV_PRIME_32) >>> 0;
    }
    return h >>> 0;
  }

  static fnv1a32Text(text) {
    const bytes = new TextEncoder().encode(String(text));
    return DeterministicRng.fnv1a32Bytes(bytes, DeterministicRng.FNV_OFFSET_32);
  }

  static hashHex128(text) {
    let l0 = DeterministicRng.fnv1a32Text("ALX_H0|" + text);
    let l1 = DeterministicRng.fnv1a32Text("ALX_H1|" + text);
    let l2 = DeterministicRng.fnv1a32Text("ALX_H2|" + text);
    let l3 = DeterministicRng.fnv1a32Text("ALX_H3|" + text);
    let cnt = 1;
    for (let round = 0; round < 12; round++) {
      const t = (l0 + l1 + cnt) >>> 0;
      cnt = (cnt + 1) >>> 0;
      l0 = (l1 ^ (l1 >>> 9)) >>> 0;
      l1 = (l2 + ((l2 << 3) >>> 0)) >>> 0;
      l2 = (((l2 << 21) | (l2 >>> 11)) >>> 0);
      l2 = (l2 + t) >>> 0;
      l3 = (l3 ^ t) >>> 0;
      l3 = (((l3 << 7) | (l3 >>> 25)) >>> 0);
    }
    return [l0, l1, l2, l3].map((v) => v.toString(16).padStart(8, "0")).join("");
  }

  seedFromString(seedText, generatorVersion = "1.0.0") {
    const norm = DeterministicRng.normalizeSeed(seedText);
    const ver = String(generatorVersion || "").trim() || "1.0.0";
    const composite = `${norm}::gen=${ver}`;
    this._a = DeterministicRng.fnv1a32Text("SFC_A|" + composite);
    this._b = DeterministicRng.fnv1a32Text("SFC_B|" + composite);
    this._c = DeterministicRng.fnv1a32Text("SFC_C|" + composite);
    this._counter = 1;
    for (let i = 0; i < 16; i++) {
      this.nextU32();
    }
  }

  nextU32() {
    const t = (this._a + this._b + this._counter) >>> 0;
    this._counter = (this._counter + 1) >>> 0;
    this._a = (this._b ^ (this._b >>> 9)) >>> 0;
    this._b = (this._c + ((this._c << 3) >>> 0)) >>> 0;
    this._c = (((this._c << 21) | (this._c >>> 11)) >>> 0);
    this._c = (this._c + t) >>> 0;
    return t >>> 0;
  }

  nextFloat() {
    return this.nextU32() / 4294967296.0;
  }

  nextRange(bound) {
    if (bound <= 1) return 0;
    return this.nextU32() % bound;
  }

  shuffleCopy(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = this.nextRange(i + 1);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }
}

export class StateCanonicalizer {
  static canonicalize(rawProperties) {
    if (!Array.isArray(rawProperties)) return [];
    const seen = new Set();
    const result = [];
    for (const item of rawProperties) {
      if (item === null || item === undefined) continue;
      const pid = String(item).trim();
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      result.push(pid);
    }
    result.sort();
    return result;
  }

  static toKey(rawProperties) {
    return StateCanonicalizer.canonicalize(rawProperties).join("|");
  }

  static areEqual(propsA, propsB) {
    return StateCanonicalizer.toKey(propsA) === StateCanonicalizer.toKey(propsB);
  }
}

export class MixtureState {
  constructor(rawProperties = [], opCount = 0) {
    this.properties = StateCanonicalizer.canonicalize(rawProperties);
    this.operationCount = Math.max(0, Number(opCount) || 0);
  }

  static fromProperties(rawProperties, opCount = 0) {
    return new MixtureState(rawProperties, opCount);
  }

  toDict() {
    return {
      properties: this.properties.slice(),
      operation_count: this.operationCount,
    };
  }

  canonicalKey() {
    return this.properties.join("|");
  }

  equalsState(other) {
    if (!other) return false;
    return this.canonicalKey() === other.canonicalKey();
  }

  hasProperty(propId) {
    return this.properties.includes(propId);
  }

  size() {
    return this.properties.length;
  }

  clone() {
    return new MixtureState(this.properties, this.operationCount);
  }
}

export class RuleEngine {
  static buildRuleIndex(rules) {
    const index = new Map();
    if (!Array.isArray(rules)) return index;
    for (const rule of rules) {
      if (!rule || typeof rule !== "object") continue;
      const inProp = String(rule.input_property || "").trim();
      const reagent = String(rule.reagent || "").trim();
      const outProp = String(rule.output_property || "").trim();
      if (!inProp || !reagent || !outProp) continue;
      const key = `${inProp}::${reagent}`;
      if (!index.has(key)) {
        index.set(key, rule);
      }
    }
    return index;
  }

  static applyIngredient(currentState, reagentId, ingredientsById, rulesOrIndex, maxProperties = 8) {
    const safeState = currentState ? currentState.clone() : new MixtureState([], 0);
    const initialProps = safeState.properties.slice();
    const cleanReagent = String(reagentId || "").trim();

    if (!cleanReagent || !ingredientsById[cleanReagent]) {
      return {
        ok: false,
        error: "invalid_ingredient",
        reagent: cleanReagent,
        previous_state: safeState.clone(),
        state: safeState.clone(),
        transitions: [],
        preserved_properties: initialProps.slice(),
        added_intrinsic: [],
      };
    }

    const ruleIndex =
      rulesOrIndex instanceof Map ? rulesOrIndex : RuleEngine.buildRuleIndex(rulesOrIndex);
    const initialSet = new Set(initialProps);

    const nextRaw = [];
    const transitions = [];
    const preserved = [];

    for (const propId of initialProps) {
      const matchedRule = ruleIndex.get(`${propId}::${cleanReagent}`);
      let canFire = false;
      if (matchedRule) {
        const reqProp = String(matchedRule.required_property || "").trim();
        if (!reqProp || initialSet.has(reqProp)) {
          canFire = true;
        }
      }
      if (canFire) {
        const outProp = String(matchedRule.output_property).trim();
        nextRaw.push(outProp);
        transitions.push({
          input_property: propId,
          reagent: cleanReagent,
          output_property: outProp,
          category: String(matchedRule.category || "common"),
          required_property: String(matchedRule.required_property || ""),
        });
      } else {
        nextRaw.push(propId);
        preserved.push(propId);
      }
    }

    const intrinsicProps = StateCanonicalizer.canonicalize(
      ingredientsById[cleanReagent].properties || []
    );
    for (const ownProp of intrinsicProps) {
      nextRaw.push(ownProp);
    }

    const candidateProps = StateCanonicalizer.canonicalize(nextRaw);
    if (maxProperties > 0 && candidateProps.length > maxProperties) {
      return {
        ok: false,
        error: "max_properties_exceeded",
        attempted_count: candidateProps.length,
        max_properties: maxProperties,
        reagent: cleanReagent,
        previous_state: safeState.clone(),
        state: safeState.clone(),
        transitions: [],
        preserved_properties: initialProps.slice(),
        added_intrinsic: [],
      };
    }

    const newState = MixtureState.fromProperties(candidateProps, safeState.operationCount + 1);
    return {
      ok: true,
      error: "",
      reagent: cleanReagent,
      previous_state: safeState,
      state: newState,
      transitions,
      preserved_properties: preserved,
      added_intrinsic: intrinsicProps,
    };
  }

  static runSequence(initialIngredientId, sequence, ingredientsById, rules, maxProperties = 8) {
    const cleanInit = String(initialIngredientId || "").trim();
    if (!cleanInit || !ingredientsById[cleanInit]) {
      return {
        ok: false,
        error: "invalid_initial_ingredient",
        initial_state: new MixtureState([], 0),
        final_state: new MixtureState([], 0),
        steps: [],
      };
    }
    const baseProps = StateCanonicalizer.canonicalize(ingredientsById[cleanInit].properties || []);
    if (maxProperties > 0 && baseProps.length > maxProperties) {
      return {
        ok: false,
        error: "max_properties_exceeded",
        initial_state: new MixtureState([], 0),
        final_state: new MixtureState([], 0),
        steps: [],
      };
    }

    const initialState = MixtureState.fromProperties(baseProps, 0);
    let currentState = initialState.clone();
    const ruleIndex = RuleEngine.buildRuleIndex(rules);
    const steps = [];

    for (const rawReagent of sequence || []) {
      const step = RuleEngine.applyIngredient(
        currentState,
        String(rawReagent),
        ingredientsById,
        ruleIndex,
        maxProperties
      );
      if (!step.ok) {
        return {
          ok: false,
          error: step.error || "step_failed",
          initial_state: initialState,
          final_state: currentState,
          steps,
          failed_step: step,
        };
      }
      currentState = step.state;
      steps.push(step);
    }

    return {
      ok: true,
      error: "",
      initial_state: initialState,
      final_state: currentState,
      steps,
    };
  }
}

export class CombinationSolver {
  constructor(cacheCapacity = 16) {
    this._cancelled = false;
    this._cache = new Map();
    this._cacheCapacity = Math.max(1, cacheCapacity);
  }

  cancel() {
    this._cancelled = true;
  }

  resetCancel() {
    this._cancelled = false;
  }

  clearCache() {
    this._cache.clear();
  }

  exploreWorld(worldDef, ingredientsById, baseIngredientIds, reagentIds, options = {}) {
    const maxDepth = options.max_depth ?? 3;
    const maxStates = options.max_states ?? 5000;
    const maxProperties = options.max_properties ?? 8;
    const timeBudgetMs = options.time_budget_ms ?? 1500;
    const useCache = options.use_cache ?? true;
    const cancelAfterStates = options.cancel_after_states ?? -1;

    const sortedBases = StateCanonicalizer.canonicalize(baseIngredientIds);
    const sortedReagents = StateCanonicalizer.canonicalize(reagentIds);
    const worldHash =
      worldDef.world_hash || DeterministicRng.hashHex128(JSON.stringify(worldDef.rules || []));
    const cacheKey = `${worldHash}|d=${maxDepth}|s=${maxStates}|p=${maxProperties}|b=${sortedBases.join(",")}|r=${sortedReagents.join(",")}`;

    if (useCache && cancelAfterStates < 0 && !this._cancelled && this._cache.has(cacheKey)) {
      const cached = structuredClone(this._cache.get(cacheKey));
      cached.stats.from_cache = true;
      return cached;
    }

    const startMs = Date.now();
    const ruleIndex = RuleEngine.buildRuleIndex(worldDef.rules || []);
    const transitionMemo = new Map();
    const queue = [];
    let head = 0;
    const visited = new Map();
    const firstPropertyPaths = {};

    let statesExplored = 0;
    let transitionsEvaluated = 0;
    let memoHits = 0;
    let maxDepthReached = 0;
    let truncatedByLimit = false;

    for (const baseId of sortedBases) {
      if (!ingredientsById[baseId]) continue;
      const baseState = MixtureState.fromProperties(ingredientsById[baseId].properties || [], 0);
      if (maxProperties > 0 && baseState.size() > maxProperties) continue;
      const key = baseState.canonicalKey();
      if (!visited.has(key)) {
        const entry = {
          state: baseState,
          key,
          depth: 0,
          initial_ingredient: baseId,
          sequence: [],
          used_ingredients: [baseId],
          properties: baseState.properties.slice(),
        };
        visited.set(key, entry);
        queue.push(entry);
        for (const propId of baseState.properties) {
          if (!firstPropertyPaths[propId]) {
            firstPropertyPaths[propId] = {
              property: propId,
              depth: 0,
              initial_ingredient: baseId,
              sequence: [],
              resulting_properties: baseState.properties.slice(),
            };
          }
        }
      }
    }

    while (head < queue.length) {
      if (this._cancelled) break;
      if (cancelAfterStates >= 0 && statesExplored >= cancelAfterStates) {
        this._cancelled = true;
        break;
      }
      if (maxStates > 0 && statesExplored >= maxStates) {
        truncatedByLimit = true;
        break;
      }
      if (timeBudgetMs > 0 && statesExplored % 32 === 0 && Date.now() - startMs >= timeBudgetMs) {
        truncatedByLimit = true;
        break;
      }

      const node = queue[head++];
      statesExplored++;
      if (node.depth > maxDepthReached) maxDepthReached = node.depth;
      if (node.depth >= maxDepth) continue;

      for (const reagentId of sortedReagents) {
        const memoKey = `${node.key}@@${reagentId}`;
        let nextState = null;
        if (transitionMemo.has(memoKey)) {
          memoHits++;
          nextState = transitionMemo.get(memoKey);
        } else {
          transitionsEvaluated++;
          const res = RuleEngine.applyIngredient(
            node.state,
            reagentId,
            ingredientsById,
            ruleIndex,
            maxProperties
          );
          nextState = res.ok ? res.state : null;
          transitionMemo.set(memoKey, nextState);
        }

        if (!nextState) continue;

        const nextKey = nextState.canonicalKey();
        const nextDepth = node.depth + 1;
        const nextSeq = node.sequence.concat([reagentId]);

        for (const propId of nextState.properties) {
          if (!firstPropertyPaths[propId]) {
            firstPropertyPaths[propId] = {
              property: propId,
              depth: nextDepth,
              initial_ingredient: node.initial_ingredient,
              sequence: nextSeq.slice(),
              resulting_properties: nextState.properties.slice(),
            };
          }
        }

        if (!visited.has(nextKey)) {
          if (maxStates > 0 && visited.size >= maxStates) {
            truncatedByLimit = true;
            break;
          }
          const usedIng = node.used_ingredients.includes(reagentId)
            ? node.used_ingredients.slice()
            : node.used_ingredients.concat([reagentId]);
          const nextEntry = {
            state: nextState,
            key: nextKey,
            depth: nextDepth,
            initial_ingredient: node.initial_ingredient,
            sequence: nextSeq,
            used_ingredients: usedIng,
            properties: nextState.properties.slice(),
          };
          visited.set(nextKey, nextEntry);
          queue.push(nextEntry);
        }
      }
    }

    const serializedStates = {};
    for (const [k, item] of visited.entries()) {
      serializedStates[k] = {
        key: item.key,
        depth: item.depth,
        initial_ingredient: item.initial_ingredient,
        sequence: item.sequence.slice(),
        used_ingredients: item.used_ingredients.slice(),
        properties: item.properties.slice(),
      };
    }

    const report = {
      reachable_properties: StateCanonicalizer.canonicalize(Object.keys(firstPropertyPaths)),
      property_paths: firstPropertyPaths,
      states: serializedStates,
      stats: {
        states_explored: statesExplored,
        unique_states: visited.size,
        transitions_evaluated: transitionsEvaluated,
        memo_hits: memoHits,
        max_depth_reached: maxDepthReached,
        elapsed_ms: Date.now() - startMs,
        truncated_by_limit: truncatedByLimit,
        cancelled: this._cancelled,
        from_cache: false,
      },
    };

    if (useCache && !this._cancelled && !truncatedByLimit) {
      if (this._cache.size >= this._cacheCapacity) {
        const oldest = this._cache.keys().next().value;
        this._cache.delete(oldest);
      }
      this._cache.set(cacheKey, structuredClone(report));
    }

    return report;
  }

  findPathToProperty(targetPropertyId, worldDef, ingredientsById, baseIds, reagentIds, options = {}) {
    const report = this.exploreWorld(worldDef, ingredientsById, baseIds, reagentIds, options);
    const clean = String(targetPropertyId || "").trim();
    if (report.property_paths[clean]) {
      return {
        ...structuredClone(report.property_paths[clean]),
        found: true,
        stats: report.stats,
      };
    }
    return {
      found: false,
      property: clean,
      depth: -1,
      initial_ingredient: "",
      sequence: [],
      resulting_properties: [],
      stats: report.stats,
    };
  }

  findPathToCombination(targetProperties, worldDef, ingredientsById, baseIds, reagentIds, options = {}) {
    const required = StateCanonicalizer.canonicalize(targetProperties);
    const report = this.exploreWorld(worldDef, ingredientsById, baseIds, reagentIds, options);
    if (!required.length) return { found: false, sequence: [], stats: report.stats };

    let bestMatch = null;
    for (const entry of Object.values(report.states)) {
      if (required.every((req) => entry.properties.includes(req))) {
        if (!bestMatch || entry.depth < bestMatch.depth) {
          bestMatch = entry;
        }
      }
    }
    if (bestMatch) {
      return {
        found: true,
        target_properties: required,
        depth: bestMatch.depth,
        initial_ingredient: bestMatch.initial_ingredient,
        sequence: bestMatch.sequence.slice(),
        resulting_properties: bestMatch.properties.slice(),
        stats: report.stats,
      };
    }
    return {
      found: false,
      target_properties: required,
      depth: -1,
      initial_ingredient: "",
      sequence: [],
      resulting_properties: [],
      stats: report.stats,
    };
  }

  evaluateWorldComplexity(worldDef, propertiesById, ingredientsById, baseIds, reagentIds, options = {}) {
    const report = this.exploreWorld(worldDef, ingredientsById, baseIds, reagentIds, options);
    let totalDepth = 0;
    let derivedCount = 0;
    let rareReachable = 0;
    let mythicReachable = 0;

    for (const [propId, info] of Object.entries(report.property_paths)) {
      if (info.depth > 0) {
        totalDepth += info.depth;
        derivedCount++;
      }
      const rarity = propertiesById[propId]?.rarity || "common";
      if (rarity === "rare") rareReachable++;
      else if (rarity === "mythic") mythicReachable++;
    }
    const avgDepth = Math.round((totalDepth / Math.max(1, derivedCount)) * 100) / 100;
    return {
      reachable_properties_count: Object.keys(report.property_paths).length,
      unique_states_count: report.stats.unique_states,
      rare_reachable_count: rareReachable,
      mythic_reachable_count: mythicReachable,
      average_discovery_depth: avgDepth,
      stats: report.stats,
    };
  }
}

export class WorldValidator {
  static VALID_CATEGORIES = new Set(["common", "rare", "hidden"]);

  static validateWorld(worldDef, propertiesById, ingredientsById, baseIngredientIds, balanceGen = {}) {
    const errors = [];
    for (const req of ["seed", "generator_version", "ruleset_version", "world_hash", "rules"]) {
      if (!(req in (worldDef || {}))) errors.push(`missing_field:${req}`);
    }
    if (errors.length) return { valid: false, errors, metrics: {} };

    if (!Array.isArray(worldDef.rules) || worldDef.rules.length === 0) {
      return { valid: false, errors: ["empty_or_invalid_rules"], metrics: {} };
    }

    const seenPairs = new Set();
    const categoryCounts = { common: 0, rare: 0, hidden: 0 };

    worldDef.rules.forEach((rule, idx) => {
      if (!rule || typeof rule !== "object") {
        errors.push(`rule_not_dict:${idx}`);
        return;
      }
      const inProp = String(rule.input_property || "").trim();
      const reagent = String(rule.reagent || "").trim();
      const outProp = String(rule.output_property || "").trim();
      const category = String(rule.category || "").trim();
      const reqProp = String(rule.required_property || "").trim();

      if (!propertiesById[inProp]) errors.push(`unknown_input_property:${inProp}`);
      if (!ingredientsById[reagent]) errors.push(`unknown_reagent:${reagent}`);
      if (!propertiesById[outProp]) errors.push(`unknown_output_property:${outProp}`);
      if (inProp === outProp) errors.push(`degenerate_self_rule:${inProp}`);
      if (!WorldValidator.VALID_CATEGORIES.has(category)) {
        errors.push(`invalid_category:${category}`);
      } else {
        categoryCounts[category]++;
      }
      if (reqProp) {
        if (!propertiesById[reqProp]) errors.push(`unknown_required_property:${reqProp}`);
        if (reqProp === inProp) errors.push(`duplicate_required_property:${reqProp}`);
      }

      const pairKey = `${inProp}::${reagent}`;
      if (seenPairs.has(pairKey)) errors.push(`conflicting_rule_pair:${pairKey}`);
      else seenPairs.add(pairKey);
    });

    if (categoryCounts.common === 0) errors.push("missing_common_rules");
    if (categoryCounts.rare === 0) errors.push("missing_rare_rules");
    if (categoryCounts.hidden === 0) errors.push("missing_hidden_rules");

    const solver = new CombinationSolver(4);
    const metrics = solver.evaluateWorldComplexity(
      worldDef,
      propertiesById,
      ingredientsById,
      baseIngredientIds,
      Object.keys(ingredientsById),
      {
        max_depth: balanceGen.validation_max_depth ?? 3,
        max_states: balanceGen.validation_max_states ?? 3500,
        max_properties: balanceGen.max_mixture_properties ?? 8,
        use_cache: false,
      }
    );
    metrics.category_counts = categoryCounts;

    const minReach = balanceGen.min_reachable_properties ?? 24;
    const minRare = balanceGen.min_reachable_rare_properties ?? 5;
    const minMythic = balanceGen.min_reachable_mythic_properties ?? 3;

    if (metrics.reachable_properties_count < minReach) {
      errors.push(`insufficient_reachable_properties:${metrics.reachable_properties_count}<${minReach}`);
    }
    if (metrics.rare_reachable_count < minRare) {
      errors.push(`insufficient_rare_properties:${metrics.rare_reachable_count}<${minRare}`);
    }
    if (metrics.mythic_reachable_count < minMythic) {
      errors.push(`insufficient_mythic_properties:${metrics.mythic_reachable_count}<${minMythic}`);
    }

    return { valid: errors.length === 0, errors, metrics };
  }
}

export class SeedGenerator {
  static computeWorldHash(normalizedSeed, generatorVersion, rulesetVersion, sortedRules) {
    const parts = [
      `seed=${normalizedSeed}`,
      `gen=${generatorVersion}`,
      `rules_ver=${rulesetVersion}`,
    ];
    for (const r of sortedRules) {
      parts.push(
        `${r.input_property || ""}+${r.reagent || ""}(${r.required_property || ""})->${r.output_property || ""}[${r.category || "common"}]`
      );
    }
    return DeterministicRng.hashHex128(parts.join(";"));
  }

  static sortRulesCanonically(rules) {
    return structuredClone(rules).sort((a, b) => {
      const ka = `${a.input_property || ""}::${a.reagent || ""}`;
      const kb = `${b.input_property || ""}::${b.reagent || ""}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  }

  static generateWorld(
    rawSeed,
    generatorVersion,
    propertiesList,
    ingredientsList,
    worldConfig = {},
    balanceConfig = {}
  ) {
    const maxSeedLen = worldConfig.max_seed_length ?? 128;
    const normalizedSeed = DeterministicRng.normalizeSeed(rawSeed, maxSeedLen);
    const genVer = String(generatorVersion || "").trim() || worldConfig.generator_version || "1.0.0";
    const rulesetVer = String(worldConfig.ruleset_version || "1.0.0");
    const maxProps = worldConfig.max_mixture_properties ?? 8;

    const genBal = balanceConfig.generator || {};
    const commonTarget = genBal.common_rule_target ?? 36;
    const rareTarget = genBal.rare_rule_target ?? 18;
    const hiddenTarget = genBal.hidden_rule_target ?? 7;

    const rng = new DeterministicRng(normalizedSeed, genVer);

    const propsSorted = structuredClone(propertiesList).sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    );
    const tierProps = { 0: [], 1: [], 2: [], 3: [] };
    const propertiesById = {};
    for (const p of propsSorted) {
      propertiesById[p.id] = p;
      const t = Math.min(3, Math.max(0, Number(p.tier) || 0));
      tierProps[t].push(p.id);
    }

    const ingsSorted = structuredClone(ingredientsList).sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    );
    const allReagents = [];
    let baseIds = [];
    const ingredientsById = {};
    for (const ing of ingsSorted) {
      ingredientsById[ing.id] = ing;
      allReagents.push(ing.id);
      if (ing.is_base) baseIds.push(ing.id);
    }
    if (!baseIds.length) baseIds = allReagents.slice();

    const usedPairs = new Set();
    const rules = [];

    // 1. Constructive Backbone: Tier-1 properties from Base + Reagent
    const shuffledT1 = rng.shuffleCopy(tierProps[1]);
    const shuffledBases = rng.shuffleCopy(baseIds);
    const t1Recipes = [];

    for (let idx = 0; idx < shuffledT1.length; idx++) {
      const outT1 = shuffledT1[idx];
      const chosenBase = shuffledBases[idx % shuffledBases.length];
      const baseProps = StateCanonicalizer.canonicalize(ingredientsById[chosenBase].properties || []);
      const shuffledBp = rng.shuffleCopy(baseProps);
      const shuffledReag = rng.shuffleCopy(allReagents);
      let placed = false;
      for (const inP of shuffledBp) {
        for (const reag of shuffledReag) {
          if (reag === chosenBase) continue;
          const pairK = `${inP}::${reag}`;
          if (!usedPairs.has(pairK) && inP !== outT1) {
            usedPairs.add(pairK);
            rules.push({
              input_property: inP,
              reagent: reag,
              output_property: outT1,
              category: "common",
            });
            t1Recipes.push({ base: chosenBase, reagent: reag, target: outT1 });
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }

    // 2. Constructive Backbone: Tier-2 properties from Tier-1 + Reagent
    const shuffledT2 = rng.shuffleCopy(tierProps[2]);
    const t2Recipes = [];
    for (let idx = 0; idx < shuffledT2.length; idx++) {
      const outT2 = shuffledT2[idx];
      const srcInfo = t1Recipes[idx % t1Recipes.length];
      const inT1 = srcInfo.target;
      const shuffledReag = rng.shuffleCopy(allReagents);
      for (const reag of shuffledReag) {
        const pairK = `${inT1}::${reag}`;
        if (!usedPairs.has(pairK) && inT1 !== outT2) {
          usedPairs.add(pairK);
          rules.push({
            input_property: inT1,
            reagent: reag,
            output_property: outT2,
            category: "rare",
          });
          t2Recipes.push({
            base: srcInfo.base,
            step1: srcInfo.reagent,
            step2: reag,
            target: outT2,
          });
          break;
        }
      }
    }

    // 3. Fill remaining Common rules
    const commonCandidatesIn = tierProps[0].concat(tierProps[1]);
    const commonOutputs = tierProps[1].concat(tierProps[0]);
    let commonCount = rules.filter((r) => r.category === "common").length;
    const commonPool = SeedGenerator._buildPairPool(rng, commonCandidatesIn, allReagents);

    for (const [inP, reag] of commonPool) {
      if (commonCount >= commonTarget) break;
      const pairK = `${inP}::${reag}`;
      if (usedPairs.has(pairK)) continue;
      const reagProps = ingredientsById[reag].properties || [];
      const outChoices = rng.shuffleCopy(commonOutputs);
      for (const outS of outChoices) {
        if (outS !== inP && !reagProps.includes(outS)) {
          usedPairs.add(pairK);
          rules.push({
            input_property: inP,
            reagent: reag,
            output_property: outS,
            category: "common",
          });
          commonCount++;
          break;
        }
      }
    }

    // 4. Outgoing edges for Tier-2 (no dead ends) + fill Rare rules
    for (const t2Prop of rng.shuffleCopy(tierProps[2])) {
      const reagList = rng.shuffleCopy(allReagents);
      const outList = rng.shuffleCopy(tierProps[2].concat(tierProps[1]));
      let addedOutgoing = false;
      for (const reag of reagList) {
        const pairK = `${t2Prop}::${reag}`;
        if (usedPairs.has(pairK)) continue;
        for (const candOut of outList) {
          if (candOut !== t2Prop) {
            usedPairs.add(pairK);
            rules.push({
              input_property: t2Prop,
              reagent: reag,
              output_property: candOut,
              category: "rare",
            });
            addedOutgoing = true;
            break;
          }
        }
        if (addedOutgoing) break;
      }
    }

    let rareCount = rules.filter((r) => r.category === "rare").length;
    const rarePool = SeedGenerator._buildPairPool(rng, tierProps[1].concat(tierProps[2]), allReagents);
    for (const [inP, reag] of rarePool) {
      if (rareCount >= rareTarget) break;
      const pairK = `${inP}::${reag}`;
      if (usedPairs.has(pairK)) continue;
      const outChoices = rng.shuffleCopy(tierProps[2]);
      for (const candOut of outChoices) {
        if (candOut !== inP) {
          usedPairs.add(pairK);
          rules.push({
            input_property: inP,
            reagent: reag,
            output_property: candOut,
            category: "rare",
          });
          rareCount++;
          break;
        }
      }
    }

    // 5. Hidden rules conditional on co-occurring catalyst property in reachable states
    const hiddenTargets = rng.shuffleCopy(tierProps[3]);
    while (hiddenTargets.length < hiddenTarget) {
      const extraPool = rng.shuffleCopy(tierProps[3].concat(tierProps[2]));
      for (const ep of extraPool) {
        hiddenTargets.push(ep);
        if (hiddenTargets.length >= hiddenTarget) break;
      }
    }

    const sampleStates = [];
    for (const rec2 of rng.shuffleCopy(t2Recipes)) {
      const sim2 = RuleEngine.runSequence(
        rec2.base,
        [rec2.step1, rec2.step2],
        ingredientsById,
        rules,
        maxProps
      );
      if (sim2.ok) sampleStates.push(sim2.final_state.properties);
    }
    for (const rec1 of rng.shuffleCopy(t1Recipes)) {
      const sim1 = RuleEngine.runSequence(rec1.base, [rec1.reagent], ingredientsById, rules, maxProps);
      if (sim1.ok) sampleStates.push(sim1.final_state.properties);
    }

    let hiddenPlaced = 0;
    for (let hIdx = 0; hIdx < hiddenTargets.length; hIdx++) {
      if (hiddenPlaced >= hiddenTarget || !sampleStates.length) break;
      const outHidden = hiddenTargets[hIdx];
      let placedH = false;
      for (let sOffset = 0; sOffset < sampleStates.length; sOffset++) {
        const stProps = sampleStates[(hIdx + sOffset) % sampleStates.length];
        if (stProps.length < 2 || stProps.length >= maxProps) continue;
        const derivedInState = stProps.filter(
          (sp) => (propertiesById[sp]?.tier ?? 0) >= 1 && sp !== outHidden
        );
        if (!derivedInState.length) continue;
        const shufIn = rng.shuffleCopy(derivedInState);
        const shufCat = rng.shuffleCopy(stProps);
        const shufReag = rng.shuffleCopy(allReagents);

        for (const inP of shufIn) {
          for (const catP of shufCat) {
            if (catP === inP || catP === outHidden) continue;
            for (const reag of shufReag) {
              const pairK = `${inP}::${reag}`;
              if (usedPairs.has(pairK)) continue;
              const testRule = {
                input_property: inP,
                reagent: reag,
                output_property: outHidden,
                category: "hidden",
                required_property: catP,
              };
              const trialRules = rules.concat([testRule]);
              const stepCheck = RuleEngine.applyIngredient(
                MixtureState.fromProperties(stProps, 2),
                reag,
                ingredientsById,
                trialRules,
                maxProps
              );
              if (stepCheck.ok && stepCheck.state.hasProperty(outHidden)) {
                usedPairs.add(pairK);
                rules.push(testRule);
                hiddenPlaced++;
                placedH = true;
                break;
              }
            }
            if (placedH) break;
          }
          if (placedH) break;
        }
        if (placedH) break;
      }
    }

    const canonicalRules = SeedGenerator.sortRulesCanonically(rules);
    const displaySeed =
      rawSeed !== null && rawSeed !== undefined && String(rawSeed).trim()
        ? String(rawSeed)
        : normalizedSeed;
    let worldDef = {
      seed: displaySeed,
      normalized_seed: normalizedSeed,
      generator_version: genVer,
      ruleset_version: rulesetVer,
      world_hash: SeedGenerator.computeWorldHash(normalizedSeed, genVer, rulesetVer, canonicalRules),
      rules: canonicalRules,
    };

    const valCfg = { ...genBal, max_mixture_properties: maxProps };
    const validation = WorldValidator.validateWorld(
      worldDef,
      propertiesById,
      ingredientsById,
      baseIds,
      valCfg
    );
    if (!validation.valid) {
      worldDef = SeedGenerator._deterministicRepair(
        worldDef,
        rng,
        propertiesById,
        ingredientsById,
        baseIds,
        usedPairs,
        maxProps
      );
    }
    return worldDef;
  }

  static _buildPairPool(rng, inputProps, reagents) {
    const pairs = [];
    const seen = new Set();
    for (const p of inputProps) {
      for (const r of reagents) {
        const k = `${p}::${r}`;
        if (!seen.has(k)) {
          seen.add(k);
          pairs.push([p, r]);
        }
      }
    }
    return rng.shuffleCopy(pairs);
  }

  static _deterministicRepair(
    worldDef,
    rng,
    propertiesById,
    ingredientsById,
    baseIds,
    usedPairs,
    maxProps
  ) {
    const solver = new CombinationSolver(2);
    const report = solver.exploreWorld(
      worldDef,
      ingredientsById,
      baseIds,
      Object.keys(ingredientsById),
      { max_depth: 2, max_states: 2000, max_properties: maxProps, use_cache: false }
    );
    const reachable = report.reachable_properties;
    const rules = structuredClone(worldDef.rules);
    const allReagents = rng.shuffleCopy(Object.keys(ingredientsById));
    const allPropIds = Object.keys(propertiesById).sort();

    for (const pid of allPropIds) {
      if (reachable.includes(pid)) continue;
      const ptier = propertiesById[pid]?.tier ?? 1;
      const cat = ptier >= 3 ? "hidden" : ptier === 2 ? "rare" : "common";
      const shufIn = rng.shuffleCopy(reachable);
      let bridged = false;
      for (const inP of shufIn) {
        for (const reag of allReagents) {
          const pk = `${inP}::${reag}`;
          if (!usedPairs.has(pk) && inP !== pid) {
            usedPairs.add(pk);
            rules.push({
              input_property: inP,
              reagent: reag,
              output_property: pid,
              category: cat,
            });
            bridged = true;
            break;
          }
        }
        if (bridged) break;
      }
    }

    const canonicalRules = SeedGenerator.sortRulesCanonically(rules);
    return {
      ...worldDef,
      rules: canonicalRules,
      world_hash: SeedGenerator.computeWorldHash(
        worldDef.normalized_seed,
        worldDef.generator_version,
        worldDef.ruleset_version,
        canonicalRules
      ),
    };
  }
}

export class DiscoveryManager {
  static STATUS_UNKNOWN = "unknown";
  static STATUS_OBSERVED = "observed";
  static STATUS_CONFIRMED = "confirmed";
  static STATUS_MASTERED = "mastered";

  constructor(discoveryBalance = {}) {
    this._byPair = new Map();
    this._nextSeq = 1;
    this.configure(discoveryBalance);
  }

  configure(discoveryBalance = {}) {
    this._confirmMinEvidence = Math.max(1, discoveryBalance.confirm_min_isolated_evidence ?? 2);
    this._masteryMinContexts = Math.max(2, discoveryBalance.mastery_min_distinct_contexts ?? 3);
  }

  clear() {
    this._byPair.clear();
    this._nextSeq = 1;
  }

  registerExperimentSteps(experimentId, steps) {
    const events = [];
    for (const step of steps || []) {
      if (!step || !step.ok || !step.transitions?.length) continue;
      const contextKey = step.previous_state ? step.previous_state.canonicalKey() : "";
      const simultaneousCount = step.transitions.length;
      const changedInputsInStep = StateCanonicalizer.canonicalize(
        step.transitions.map((t) => t.input_property)
      );

      for (const tr of step.transitions) {
        const pairKey = `${tr.input_property}::${tr.reagent}`;
        if (!this._byPair.has(pairKey)) {
          const discId = `discovery_${String(this._nextSeq++).padStart(5, "0")}`;
          const initialAmbiguous = simultaneousCount > 1;
          const rec = {
            id: discId,
            input_property: tr.input_property,
            reagent: tr.reagent,
            output_property: tr.output_property,
            category: tr.category || "common",
            required_property: tr.required_property || "",
            status: DiscoveryManager.STATUS_OBSERVED,
            is_ambiguous: initialAmbiguous,
            candidate_inputs: changedInputsInStep.slice(),
            isolated_observations: initialAmbiguous ? 0 : 1,
            evidence: [experimentId],
            contexts: contextKey ? [contextKey] : [],
            used_spoiler_hint: false,
          };
          this._byPair.set(pairKey, rec);
          events.push({
            type: "new_observation",
            discovery_id: discId,
            status: rec.status,
            is_ambiguous: initialAmbiguous,
            discovery: this._toPublicView(rec),
          });
        } else {
          const rec = this._byPair.get(pairKey);
          const oldStatus = rec.status;
          if (!rec.evidence.includes(experimentId)) rec.evidence.push(experimentId);
          if (contextKey && !rec.contexts.includes(contextKey)) rec.contexts.push(contextKey);

          const narrowed = rec.candidate_inputs.filter((c) => changedInputsInStep.includes(c));
          if (narrowed.length) rec.candidate_inputs = narrowed;

          if (simultaneousCount === 1 || rec.candidate_inputs.length === 1) {
            rec.is_ambiguous = false;
            rec.isolated_observations += 1;
          }

          if (oldStatus === DiscoveryManager.STATUS_OBSERVED) {
            if (!rec.is_ambiguous && rec.evidence.length >= this._confirmMinEvidence) {
              rec.status = DiscoveryManager.STATUS_CONFIRMED;
            }
          } else if (oldStatus === DiscoveryManager.STATUS_CONFIRMED) {
            if (!rec.used_spoiler_hint && rec.contexts.length >= this._masteryMinContexts) {
              rec.status = DiscoveryManager.STATUS_MASTERED;
            }
          }

          if (rec.status !== oldStatus) {
            events.push({
              type: "status_upgraded",
              discovery_id: rec.id,
              old_status: oldStatus,
              status: rec.status,
              is_ambiguous: rec.is_ambiguous,
              discovery: this._toPublicView(rec),
            });
          }
        }
      }
    }
    return events;
  }

  markSpoilerHintUsed(inputProperty, reagent) {
    const rec = this._byPair.get(`${inputProperty}::${reagent}`);
    if (rec) rec.used_spoiler_hint = true;
  }

  getRuleStatus(inputProperty, reagent) {
    return this._byPair.get(`${inputProperty}::${reagent}`)?.status || DiscoveryManager.STATUS_UNKNOWN;
  }

  isRuleKnownOrObserved(inputProperty, reagent) {
    return this.getRuleStatus(inputProperty, reagent) !== DiscoveryManager.STATUS_UNKNOWN;
  }

  getTotalDiscoveriesCount() {
    return this._byPair.size;
  }

  getConfirmedOrMasteredCount() {
    let c = 0;
    for (const rec of this._byPair.values()) {
      if (rec.status === "confirmed" || rec.status === "mastered") c++;
    }
    return c;
  }

  getCountsByStatus() {
    const counts = { observed: 0, confirmed: 0, mastered: 0 };
    for (const rec of this._byPair.values()) {
      if (counts[rec.status] !== undefined) counts[rec.status]++;
    }
    return counts;
  }

  getPublicDiscoveries() {
    return Array.from(this._byPair.values())
      .map((r) => this._toPublicView(r))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  _toPublicView(rec) {
    const st = rec.status;
    return {
      id: rec.id,
      input_property: rec.is_ambiguous && st === "observed" ? "?" : rec.input_property,
      reagent: rec.reagent,
      output_property: rec.output_property,
      category: rec.category,
      required_property: st === "confirmed" || st === "mastered" ? rec.required_property : "",
      status: st,
      is_ambiguous: rec.is_ambiguous,
      candidate_inputs: rec.candidate_inputs.slice(),
      evidence: rec.evidence.slice(),
      contexts_count: rec.contexts.length,
    };
  }

  serializeAll() {
    return Array.from(this._byPair.values())
      .map((r) => structuredClone(r))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  restoreFromArray(arr) {
    this.clear();
    let maxNum = 0;
    for (const item of arr || []) {
      if (!item?.input_property || !item?.reagent) continue;
      const did = item.id || `discovery_${String(this._nextSeq).padStart(5, "0")}`;
      if (did.startsWith("discovery_")) {
        const n = parseInt(did.slice(10), 10) || 0;
        if (n > maxNum) maxNum = n;
      }
      this._byPair.set(`${item.input_property}::${item.reagent}`, structuredClone(item));
    }
    this._nextSeq = maxNum + 1;
  }
}

export class ExperimentManager {
  constructor() {
    this._worldDef = {};
    this._ingredientsById = {};
    this._maxProperties = 8;
    this._minComponents = 2;
    this._maxComponents = 4;
    this._experiments = [];
    this._nextExpSeq = 1;
    this.clearCrucible();
  }

  configure(worldDef, ingredientsById, worldConfig = {}) {
    this._worldDef = worldDef;
    this._ingredientsById = ingredientsById;
    this._maxProperties = worldConfig.max_mixture_properties ?? 8;
    this._minComponents = worldConfig.min_experiment_components ?? 2;
    this._maxComponents = worldConfig.max_experiment_components ?? 4;
    this.clearCrucible();
  }

  resetAll() {
    this._experiments = [];
    this._nextExpSeq = 1;
    this.clearCrucible();
  }

  clearCrucible() {
    this._activeBaseId = "";
    this._activeInitialState = null;
    this._activeState = null;
    this._activeSequence = [];
    this._activeSteps = [];
  }

  hasActiveMixture() {
    return Boolean(this._activeState && this._activeBaseId);
  }

  getActiveBaseId() {
    return this._activeBaseId;
  }

  getActiveState() {
    return this._activeState ? this._activeState.clone() : null;
  }

  getActiveSequence() {
    return this._activeSequence.slice();
  }

  getActiveComponentCount() {
    return this.hasActiveMixture() ? 1 + this._activeSequence.length : 0;
  }

  getActiveSteps() {
    return this._activeSteps.slice();
  }

  startMixture(baseId) {
    const clean = String(baseId || "").trim();
    if (!clean || !this._ingredientsById[clean]) {
      return { ok: false, error: "invalid_base_ingredient" };
    }
    const initState = MixtureState.fromProperties(this._ingredientsById[clean].properties || [], 0);
    if (this._maxProperties > 0 && initState.size() > this._maxProperties) {
      return { ok: false, error: "max_properties_exceeded" };
    }
    this._activeBaseId = clean;
    this._activeInitialState = initState.clone();
    this._activeState = initState.clone();
    this._activeSequence = [];
    this._activeSteps = [];
    return { ok: true, base_ingredient: clean, state: this._activeState.clone(), component_count: 1 };
  }

  addReagentToCrucible(reagentId) {
    if (!this.hasActiveMixture()) return { ok: false, error: "no_active_mixture" };
    if (this.getActiveComponentCount() >= this._maxComponents) {
      return {
        ok: false,
        error: "max_components_reached",
        max_components: this._maxComponents,
        state: this._activeState.clone(),
      };
    }
    const prevSnapshot = this._activeState.clone();
    const stepRes = RuleEngine.applyIngredient(
      this._activeState,
      reagentId,
      this._ingredientsById,
      this._worldDef.rules || [],
      this._maxProperties
    );
    if (!stepRes.ok) {
      this._activeState = prevSnapshot;
      return stepRes;
    }
    this._activeState = stepRes.state;
    this._activeSequence.push(stepRes.reagent);
    this._activeSteps.push(stepRes);
    stepRes.component_count = this.getActiveComponentCount();
    return stepRes;
  }

  finalizeCrucibleExperiment(createdAtUnix = 0) {
    if (!this.hasActiveMixture()) return { ok: false, error: "no_active_mixture" };
    if (this.getActiveComponentCount() < this._minComponents) {
      return { ok: false, error: "min_components_not_met", min_components: this._minComponents };
    }
    const record = this._createRecord(
      this._activeBaseId,
      this._activeSequence,
      this._activeInitialState,
      this._activeState,
      this._activeSteps,
      createdAtUnix
    );
    return { ok: true, experiment: record, steps: this._activeSteps.slice() };
  }

  runCompleteExperiment(initialIngredientId, sequence, createdAtUnix = 0) {
    const total = 1 + (sequence?.length || 0);
    if (total < this._minComponents) return { ok: false, error: "min_components_not_met" };
    if (total > this._maxComponents) return { ok: false, error: "max_components_reached" };
    const sim = RuleEngine.runSequence(
      initialIngredientId,
      sequence,
      this._ingredientsById,
      this._worldDef.rules || [],
      this._maxProperties
    );
    if (!sim.ok) return sim;
    const record = this._createRecord(
      String(initialIngredientId).trim(),
      sequence,
      sim.initial_state,
      sim.final_state,
      sim.steps,
      createdAtUnix
    );
    return { ok: true, experiment: record, steps: sim.steps };
  }

  replayExperiment(experimentId) {
    const found = this.getExperimentById(experimentId);
    if (!found) return { ok: false, error: "experiment_not_found" };
    const sim = RuleEngine.runSequence(
      found.initial_ingredient,
      found.sequence,
      this._ingredientsById,
      this._worldDef.rules || [],
      this._maxProperties
    );
    if (!sim.ok) return sim;
    return {
      ok: true,
      matches_original: StateCanonicalizer.areEqual(sim.final_state.properties, found.result),
      original_experiment: found,
      replayed_result: sim.final_state.properties.slice(),
      steps: sim.steps,
    };
  }

  getExperimentById(id) {
    const item = this._experiments.find((e) => e.id === id);
    return item ? structuredClone(item) : null;
  }

  getExperiments() {
    return structuredClone(this._experiments);
  }

  getExperimentsCount() {
    return this._experiments.length;
  }

  restoreExperiments(saved) {
    this._experiments = [];
    let maxNum = 0;
    for (const item of saved || []) {
      const eid = item.id || `exp_${String(this._nextExpSeq).padStart(5, "0")}`;
      if (eid.startsWith("exp_")) {
        const n = parseInt(eid.slice(4), 10) || 0;
        if (n > maxNum) maxNum = n;
      }
      this._experiments.push(structuredClone(item));
    }
    this._nextExpSeq = maxNum + 1;
  }

  _createRecord(baseId, sequence, initialState, finalState, steps, createdAtUnix) {
    const expId = `exp_${String(this._nextExpSeq++).padStart(5, "0")}`;
    const record = {
      id: expId,
      initial_ingredient: baseId,
      initial_properties: initialState.properties.slice(),
      sequence: sequence.map(String),
      result: finalState.properties.slice(),
      changes: steps.map((st) => ({
        reagent: st.reagent,
        before: st.previous_state.properties.slice(),
        after: st.state.properties.slice(),
        transitions_count: st.transitions.length,
      })),
      created_at: createdAtUnix || Math.floor(Date.now() / 1000),
    };
    this._experiments.push(record);
    return structuredClone(record);
  }
}

export class SaveManager {
  static CURRENT_SAVE_VERSION = 1;

  static computePayloadChecksum(worldBlock, progressBlock) {
    const sig = `${worldBlock.seed || ""}|${worldBlock.world_hash || ""}|${progressBlock.experiments_count || 0}|${progressBlock.discoveries_count || 0}`;
    return DeterministicRng.hashHex128(sig);
  }

  static buildPayload(worldDef, experiments, discoveries, inventory, research, difficulty, settings) {
    const worldBlock = {
      seed: worldDef.seed,
      normalized_seed: worldDef.normalized_seed,
      generator_version: worldDef.generator_version,
      ruleset_version: worldDef.ruleset_version,
      world_hash: worldDef.world_hash,
      rules: structuredClone(worldDef.rules),
    };
    const progressBlock = {
      experiments_count: experiments.length,
      discoveries_count: discoveries.length,
      confirmed_count: discoveries.filter(
        (d) => d.status === "confirmed" || d.status === "mastered"
      ).length,
    };
    return {
      save_version: SaveManager.CURRENT_SAVE_VERSION,
      checksum: SaveManager.computePayloadChecksum(worldBlock, progressBlock),
      world: worldBlock,
      progress: progressBlock,
      inventory,
      discoveries,
      experiments,
      research,
      difficulty,
      settings: structuredClone(settings),
    };
  }

  static validatePayload(payload) {
    if (!payload || typeof payload !== "object") return { valid: false, error: "not_object" };
    if (payload.save_version !== SaveManager.CURRENT_SAVE_VERSION) {
      return { valid: false, error: "unsupported_save_version" };
    }
    for (const k of ["world", "progress", "inventory", "discoveries", "experiments", "settings"]) {
      if (!(k in payload)) return { valid: false, error: `missing_key:${k}` };
    }
    if (!payload.world?.seed || !payload.world?.world_hash) {
      return { valid: false, error: "incomplete_world_metadata" };
    }
    if (payload.checksum) {
      const actual = SaveManager.computePayloadChecksum(payload.world, payload.progress);
      if (actual !== payload.checksum) return { valid: false, error: "checksum_mismatch" };
    }
    return { valid: true, error: "" };
  }

  static saveAtomicToStorage(storage, payload, keyBase = "alchemix_savegame") {
    const check = SaveManager.validatePayload(payload);
    if (!check.valid) return { ok: false, error: check.error };
    const jsonText = JSON.stringify(payload, null, 2);
    const tmpKey = `${keyBase}_tmp`;
    const bakKey = `${keyBase}_bak`;

    storage.setItem(tmpKey, jsonText);
    const verifyRaw = storage.getItem(tmpKey);
    const verifyParsed = JSON.parse(verifyRaw);
    if (!SaveManager.validatePayload(verifyParsed).valid) {
      return { ok: false, error: "tmp_verification_failed" };
    }

    const existingRaw = storage.getItem(keyBase);
    if (existingRaw) {
      try {
        const existingParsed = JSON.parse(existingRaw);
        if (SaveManager.validatePayload(existingParsed).valid) {
          storage.setItem(bakKey, existingRaw);
        }
      } catch {
        // Keep previous valid backup untouched if primary was already corrupted.
      }
    }

    storage.setItem(keyBase, verifyRaw);
    storage.removeItem(tmpKey);
    return { ok: true };
  }

  static loadWithBackupRecoveryFromStorage(storage, keyBase = "alchemix_savegame") {
    const bakKey = `${keyBase}_bak`;
    const primaryRaw = storage.getItem(keyBase);
    if (primaryRaw) {
      try {
        const parsed = JSON.parse(primaryRaw);
        if (SaveManager.validatePayload(parsed).valid) {
          return { ok: true, recovered_from_backup: false, data: parsed };
        }
      } catch {
        // Fall through to backup recovery!
      }
    }
    const backupRaw = storage.getItem(bakKey);
    if (backupRaw) {
      try {
        const parsedBak = JSON.parse(backupRaw);
        if (SaveManager.validatePayload(parsedBak).valid) {
          return { ok: true, recovered_from_backup: true, data: parsedBak };
        }
      } catch {
        // Both invalid
      }
    }
    return { ok: false, error: "no_valid_save_found", recovered_from_backup: false };
  }
}
