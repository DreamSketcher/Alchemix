// Pure deterministic Alchemix v0.2.0 Core + Puzzle Engine + Game Systems module.
// Bit-for-bit identical to GDScript 2.0 implementation in `src/core/` and `src/systems/`.

export class DeterministicRng {
  static FNV_OFFSET_32 = 0x811c9dc5;
  static FNV_PRIME_32 = 0x01000193;

  constructor(seedText = "DEFAULT_SEED", generatorVersion = "2.0.0") {
    this._a = 0;
    this._b = 0;
    this._c = 0;
    this._counter = 1;
    this.seedFromString(seedText, generatorVersion);
  }

  static normalizeSeed(rawSeed, maxLength = 128) {
    if (rawSeed === null || rawSeed === undefined) return "DEFAULT_SEED";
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
      if (cps.length > maxLength) joined = cps.slice(0, maxLength).join("").trim();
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
      l2 = ((l2 << 21) | (l2 >>> 11)) >>> 0;
      l2 = (l2 + t) >>> 0;
      l3 = (l3 ^ t) >>> 0;
      l3 = ((l3 << 7) | (l3 >>> 25)) >>> 0;
    }
    return [l0, l1, l2, l3].map((v) => v.toString(16).padStart(8, "0")).join("");
  }

  seedFromString(seedText, generatorVersion = "2.0.0") {
    const norm = DeterministicRng.normalizeSeed(seedText);
    const ver = String(generatorVersion || "").trim() || "2.0.0";
    const composite = `${norm}::gen=${ver}`;
    this._a = DeterministicRng.fnv1a32Text("SFC_A|" + composite);
    this._b = DeterministicRng.fnv1a32Text("SFC_B|" + composite);
    this._c = DeterministicRng.fnv1a32Text("SFC_C|" + composite);
    this._counter = 1;
    for (let i = 0; i < 16; i++) this.nextU32();
  }

  nextU32() {
    const t = (this._a + this._b + this._counter) >>> 0;
    this._counter = (this._counter + 1) >>> 0;
    this._a = (this._b ^ (this._b >>> 9)) >>> 0;
    this._b = (this._c + ((this._c << 3) >>> 0)) >>> 0;
    this._c = ((this._c << 21) | (this._c >>> 11)) >>> 0;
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
    return { properties: this.properties.slice(), operation_count: this.operationCount };
  }

  canonicalKey() {
    return this.properties.join("|");
  }

  equalsState(other) {
    return Boolean(other) && this.canonicalKey() === other.canonicalKey();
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

export class ReactionRuleEngine {
  static normalizeRule(rawRule, fallbackIndex = 0) {
    if (rawRule && typeof rawRule.trigger === "object" && Array.isArray(rawRule.effects)) {
      const trig = rawRule.trigger;
      const req = StateCanonicalizer.canonicalize(trig.required_properties || []);
      const forb = StateCanonicalizer.canonicalize(trig.forbidden_properties || []);
      const reag = String(trig.reagent || rawRule.reagent || "").trim();
      const ruleId =
        String(rawRule.id || "").trim() || `reaction_${String(fallbackIndex + 1).padStart(3, "0")}`;
      const cat = String(rawRule.category || "standard").trim();
      const rarity = String(rawRule.rarity || "common").trim();
      const effects = (rawRule.effects || [])
        .filter((e) => e && typeof e === "object")
        .map((e) => structuredClone(e));

      let primaryIn = req.length ? req[0] : "";
      let primaryOut = "";
      for (const eff of effects) {
        const etype = String(eff.type || "");
        if (etype === "transform_property") {
          primaryIn = String(eff.from || primaryIn);
          primaryOut = String(eff.to || primaryOut);
          break;
        } else if (etype === "add_property" && !primaryOut) {
          primaryOut = String(eff.property || "");
        }
      }

      return {
        id: ruleId,
        trigger: { reagent: reag, required_properties: req, forbidden_properties: forb },
        effects,
        category: cat,
        rarity,
        input_property: primaryIn,
        reagent: reag,
        output_property: primaryOut,
        required_property: req.length > 1 ? req[1] : "",
      };
    }

    const legacyIn = String(rawRule?.input_property || "").trim();
    const legacyReag = String(rawRule?.reagent || "").trim();
    const legacyOut = String(rawRule?.output_property || "").trim();
    const legacyReq = String(rawRule?.required_property || "").trim();
    const legacyCat = String(rawRule?.category || "standard").trim();
    const reqList = [legacyIn];
    if (legacyReq && legacyReq !== legacyIn) reqList.push(legacyReq);
    const canonReq = StateCanonicalizer.canonicalize(reqList);

    const mappedCat =
      legacyCat === "common"
        ? "standard"
        : legacyCat === "rare"
          ? "multistage"
          : legacyCat === "hidden"
            ? "catalyst"
            : legacyCat;

    return {
      id:
        String(rawRule?.id || "").trim() ||
        `reaction_${String(fallbackIndex + 1).padStart(3, "0")}`,
      trigger: {
        reagent: legacyReag,
        required_properties: canonReq,
        forbidden_properties: [],
      },
      effects: [{ type: "transform_property", from: legacyIn, to: legacyOut }],
      category: mappedCat,
      rarity: String(rawRule?.rarity || (mappedCat === "standard" ? "common" : "rare")),
      input_property: legacyIn,
      reagent: legacyReag,
      output_property: legacyOut,
      required_property: legacyReq,
    };
  }

  static buildReagentBuckets(rules) {
    const buckets = new Map();
    if (!Array.isArray(rules)) return buckets;
    rules.forEach((rawItem, i) => {
      if (!rawItem || typeof rawItem !== "object") return;
      const norm = ReactionRuleEngine.normalizeRule(rawItem, i);
      const reag = norm.trigger.reagent;
      if (!reag) return;
      if (!buckets.has(reag)) buckets.set(reag, []);
      buckets.get(reag).push(norm);
    });
    for (const arr of buckets.values()) {
      arr.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
    return buckets;
  }

  static applyStep(currentState, reagentId, ingredientsById, rulesOrBuckets, maxProperties = 8) {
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
        blocked_rules: [],
        preserved_properties: initialProps.slice(),
        added_intrinsic: [],
      };
    }

    const buckets =
      rulesOrBuckets instanceof Map
        ? rulesOrBuckets
        : ReactionRuleEngine.buildReagentBuckets(rulesOrBuckets);

    const initialSet = new Set(initialProps);
    const candidateRules = buckets.get(cleanReagent) || [];
    const removedSet = new Set();
    const addedList = [];
    const transitions = [];
    const blockedRules = [];

    for (const rule of candidateRules) {
      const trig = rule.trigger;
      const reqProps = trig.required_properties || [];
      if (!reqProps.every((rp) => initialSet.has(rp))) continue;

      const blocking = (trig.forbidden_properties || []).filter((fp) => initialSet.has(fp));
      if (blocking.length > 0) {
        blockedRules.push({
          rule_id: rule.id,
          category: rule.category,
          reagent: cleanReagent,
          blocked_by: blocking,
        });
        continue;
      }

      for (const eff of rule.effects || []) {
        const etype = String(eff.type || "");
        if (etype === "transform_property") {
          const fromP = String(eff.from || "").trim();
          const toP = String(eff.to || "").trim();
          if (fromP && toP) {
            removedSet.add(fromP);
            addedList.push(toP);
            const coProp = reqProps.find((rp) => rp !== fromP) || "";
            transitions.push({
              rule_id: rule.id,
              input_property: fromP,
              reagent: cleanReagent,
              output_property: toP,
              category: rule.category,
              required_property: coProp,
              required_properties: reqProps.slice(),
              forbidden_properties: (trig.forbidden_properties || []).slice(),
              effect_type: "transform_property",
            });
          }
        } else if (etype === "add_property") {
          const addP = String(eff.property || "").trim();
          if (addP) {
            addedList.push(addP);
            const anchor = reqProps[0] || "";
            transitions.push({
              rule_id: rule.id,
              input_property: anchor,
              reagent: cleanReagent,
              output_property: addP,
              category: rule.category,
              required_property: reqProps[1] || "",
              required_properties: reqProps.slice(),
              forbidden_properties: (trig.forbidden_properties || []).slice(),
              effect_type: "add_property",
            });
          }
        } else if (etype === "remove_property") {
          const remP = String(eff.property || "").trim();
          if (remP && initialSet.has(remP)) removedSet.add(remP);
        }
      }
    }

    const nextRaw = [];
    const preserved = [];
    for (const p of initialProps) {
      if (!removedSet.has(p)) {
        nextRaw.push(p);
        preserved.push(p);
      }
    }
    for (const ap of addedList) nextRaw.push(ap);

    const intrinsicProps = StateCanonicalizer.canonicalize(
      ingredientsById[cleanReagent].properties || []
    );
    for (const ownP of intrinsicProps) {
      if (!removedSet.has(ownP)) nextRaw.push(ownP);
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
        blocked_rules: blockedRules,
        preserved_properties: initialProps.slice(),
        added_intrinsic: [],
      };
    }

    return {
      ok: true,
      error: "",
      reagent: cleanReagent,
      previous_state: safeState,
      state: MixtureState.fromProperties(candidateProps, safeState.operationCount + 1),
      transitions,
      blocked_rules: blockedRules,
      preserved_properties: preserved,
      added_intrinsic: intrinsicProps,
    };
  }

  static runFullSequence(ingredientSequence, ingredientsById, rulesOrBuckets, maxProperties = 8) {
    if (!Array.isArray(ingredientSequence) || ingredientSequence.length === 0) {
      return {
        ok: false,
        error: "empty_sequence",
        initial_state: new MixtureState([], 0),
        final_state: new MixtureState([], 0),
        steps: [],
      };
    }
    return ReactionRuleEngine.runFromBase(
      String(ingredientSequence[0]),
      ingredientSequence.slice(1),
      ingredientsById,
      rulesOrBuckets,
      maxProperties
    );
  }

  static runFromBase(initialIngredientId, reagentSequence, ingredientsById, rulesOrBuckets, maxProperties = 8) {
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
    const buckets =
      rulesOrBuckets instanceof Map
        ? rulesOrBuckets
        : ReactionRuleEngine.buildReagentBuckets(rulesOrBuckets);
    const steps = [];

    for (const rawReag of reagentSequence || []) {
      const step = ReactionRuleEngine.applyStep(
        currentState,
        String(rawReag),
        ingredientsById,
        buckets,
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
    return { ok: true, error: "", initial_state: initialState, final_state: currentState, steps };
  }
}

export class RuleEngine {
  static buildRuleIndex(rules) {
    return ReactionRuleEngine.buildReagentBuckets(rules);
  }

  static applyIngredient(currentState, reagentId, ingredientsById, rulesOrIndex, maxProperties = 8) {
    return ReactionRuleEngine.applyStep(currentState, reagentId, ingredientsById, rulesOrIndex, maxProperties);
  }

  static runSequence(initialIngredientId, sequence, ingredientsById, rules, maxProperties = 8) {
    return ReactionRuleEngine.runFromBase(initialIngredientId, sequence, ingredientsById, rules, maxProperties);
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
      return { ...structuredClone(report.property_paths[clean]), found: true, stats: report.stats };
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
        if (!bestMatch || entry.depth < bestMatch.depth) bestMatch = entry;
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
  static VALID_CATEGORIES = new Set([
    "standard",
    "catalyst",
    "order",
    "multistage",
    "common",
    "rare",
    "hidden",
  ]);

  static validateWorld(worldDef, propertiesById, ingredientsById, baseIngredientIds, balanceGen = {}) {
    const errors = [];
    for (const req of ["seed", "generator_version", "ruleset_version", "world_hash", "rules"]) {
      if (!(req in (worldDef || {}))) errors.push(`missing_field:${req}`);
    }
    if (errors.length) return { valid: false, errors, metrics: {} };
    if (!Array.isArray(worldDef.rules) || worldDef.rules.length === 0) {
      return { valid: false, errors: ["empty_or_invalid_rules"], metrics: {} };
    }

    const seenSignatures = new Set();
    const categoryCounts = { standard: 0, catalyst: 0, order: 0, multistage: 0 };

    worldDef.rules.forEach((rawRule, idx) => {
      if (!rawRule || typeof rawRule !== "object") {
        errors.push(`rule_not_dict:${idx}`);
        return;
      }
      const norm = ReactionRuleEngine.normalizeRule(rawRule, idx);
      const trig = norm.trigger;
      const reag = trig.reagent;
      const reqProps = trig.required_properties || [];
      const forbProps = trig.forbidden_properties || [];
      const cat = norm.category;

      if (!ingredientsById[reag]) errors.push(`unknown_reagent:${reag}`);
      if (!reqProps.length) errors.push(`empty_required_properties:${norm.id}`);
      for (const rp of reqProps) {
        if (!propertiesById[rp]) errors.push(`unknown_required_property:${rp}`);
      }
      for (const fp of forbProps) {
        if (!propertiesById[fp]) errors.push(`unknown_forbidden_property:${fp}`);
        if (reqProps.includes(fp)) errors.push(`contradictory_trigger_property:${fp}`);
      }
      if (!WorldValidator.VALID_CATEGORIES.has(cat)) {
        errors.push(`invalid_category:${cat}`);
      } else if (categoryCounts[cat] !== undefined) {
        categoryCounts[cat]++;
      }

      if (!(norm.effects || []).length) errors.push(`empty_effects:${norm.id}`);
      for (const eff of norm.effects || []) {
        const etype = String(eff.type || "");
        if (etype === "transform_property") {
          const fp = String(eff.from || "");
          const tp = String(eff.to || "");
          if (!propertiesById[fp]) errors.push(`unknown_transform_from:${fp}`);
          if (!propertiesById[tp]) errors.push(`unknown_transform_to:${tp}`);
          if (fp === tp) errors.push(`degenerate_self_rule:${fp}`);
        } else if (etype === "add_property" || etype === "remove_property") {
          const p = String(eff.property || "");
          if (!propertiesById[p]) errors.push(`unknown_effect_property:${p}`);
        } else {
          errors.push(`unknown_effect_type:${etype}`);
        }
      }

      const sig = `${reag}::${reqProps.join("|")}::!${forbProps.join("|")}`;
      if (seenSignatures.has(sig)) errors.push(`duplicate_rule_trigger:${sig}`);
      else seenSignatures.add(sig);
    });

    for (const cKey of ["standard", "catalyst", "order", "multistage"]) {
      if (categoryCounts[cKey] === 0) errors.push(`missing_category:${cKey}`);
    }

    const solver = new CombinationSolver(4);
    const metrics = solver.evaluateWorldComplexity(
      worldDef,
      propertiesById,
      ingredientsById,
      baseIngredientIds,
      Object.keys(ingredientsById),
      {
        max_depth: balanceGen.validation_max_depth ?? 4,
        max_states: balanceGen.validation_max_states ?? 4500,
        max_properties: balanceGen.max_mixture_properties ?? 8,
        use_cache: false,
      }
    );
    metrics.category_counts = categoryCounts;

    const minReach = balanceGen.min_reachable_properties ?? 40;
    const minRare = balanceGen.min_reachable_rare_properties ?? 8;
    const minMythic = balanceGen.min_reachable_mythic_properties ?? 4;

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
    for (const rawR of sortedRules) {
      const r = ReactionRuleEngine.normalizeRule(rawR);
      const trig = r.trigger;
      const effParts = (r.effects || []).map(
        (eff) => `${eff.type || ""}:${eff.from || ""}>${eff.to || ""}${eff.property || ""}`
      );
      parts.push(
        `${trig.reagent || ""}|${(trig.required_properties || []).join(",")}|!${(trig.forbidden_properties || []).join(",")}=>${effParts.join(",")}[${r.category || "standard"}]`
      );
    }
    return DeterministicRng.hashHex128(parts.join(";"));
  }

  static sortRulesCanonically(rules) {
    const normalized = rules.map((r, i) => ReactionRuleEngine.normalizeRule(r, i));
    normalized.sort((a, b) => {
      const ka = `${a.trigger.reagent || ""}::${(a.trigger.required_properties || []).join("|")}`;
      const kb = `${b.trigger.reagent || ""}::${(b.trigger.required_properties || []).join("|")}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    normalized.forEach((r, idx) => {
      r.id = `reaction_${String(idx + 1).padStart(3, "0")}`;
    });
    return normalized;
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
    const genVer = String(generatorVersion || "").trim() || worldConfig.generator_version || "2.0.0";
    const rulesetVer = String(worldConfig.ruleset_version || "2.0.0");
    const maxProps = worldConfig.max_mixture_properties ?? 8;

    const genBal = balanceConfig.generator || {};
    const standardTarget = genBal.standard_rule_target ?? 44;
    const orderPairTarget = genBal.order_pair_target ?? 6;
    const catalystTarget = genBal.catalyst_rule_target ?? 18;
    const multistageTarget = genBal.multistage_rule_target ?? 14;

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
    const roleBuckets = { base: [], reagent: [], catalyst: [], modifier: [], rare_component: [] };
    const ingredientsById = {};
    for (const ing of ingsSorted) {
      ingredientsById[ing.id] = ing;
      allReagents.push(ing.id);
      const rcat = ing.category || "reagent";
      if (roleBuckets[rcat]) roleBuckets[rcat].push(ing.id);
      if (ing.is_base) baseIds.push(ing.id);
    }
    if (!baseIds.length) baseIds = allReagents.slice();

    const usedSigs = new Set();
    const rules = [];

    // 1. Order-Sensitive Reaction Pairs
    const orderCandidates = rng.shuffleCopy([
      ...roleBuckets.base,
      ...roleBuckets.modifier,
      ...roleBuckets.reagent,
    ]);
    const orderOutputs = rng.shuffleCopy([...tierProps[1], ...tierProps[2]]);
    let pairsBuilt = 0;
    let outCursor = 0;

    for (let idxA = 0; idxA < orderCandidates.length; idxA++) {
      if (pairsBuilt >= orderPairTarget) break;
      const ingA = orderCandidates[idxA];
      const propsA = ingredientsById[ingA].properties || [];
      if (!propsA.length) continue;
      for (let idxB = idxA + 1; idxB < orderCandidates.length; idxB++) {
        if (pairsBuilt >= orderPairTarget) break;
        const ingB = orderCandidates[idxB];
        const propsB = ingredientsById[ingB].properties || [];
        if (!propsB.length) continue;
        const propFromA = propsA[0];
        const propFromB = propsB[0];
        if (
          propFromA === propFromB ||
          propsB.includes(propFromA) ||
          propsA.includes(propFromB)
        ) {
          continue;
        }
        const sigAb = `${ingB}::${propFromA}`;
        const sigBa = `${ingA}::${propFromB}`;
        if (usedSigs.has(sigAb) || usedSigs.has(sigBa)) continue;

        const outAb = orderOutputs[outCursor++ % orderOutputs.length];
        const outBa = orderOutputs[outCursor++ % orderOutputs.length];
        if (outAb === outBa || outAb === propFromA || outBa === propFromB) continue;

        usedSigs.add(sigAb);
        usedSigs.add(sigBa);
        rules.push(
          SeedGenerator._makeTransformRule(
            ingB,
            [propFromA],
            [outBa],
            propFromA,
            outAb,
            "order",
            "uncommon"
          )
        );
        rules.push(
          SeedGenerator._makeTransformRule(
            ingA,
            [propFromB],
            [outAb],
            propFromB,
            outBa,
            "order",
            "uncommon"
          )
        );
        pairsBuilt++;
        break;
      }
    }

    // 2. Constructive Standard Backbone
    const shuffledT1 = rng.shuffleCopy(tierProps[1]);
    const shuffledBases = rng.shuffleCopy(baseIds);
    let nonBaseReagents = rng.shuffleCopy([
      ...roleBuckets.reagent,
      ...roleBuckets.modifier,
      ...roleBuckets.rare_component,
    ]);
    if (!nonBaseReagents.length) nonBaseReagents = rng.shuffleCopy(allReagents);

    for (let i = 0; i < shuffledT1.length; i++) {
      const targetT1 = shuffledT1[i];
      const chosenBase = shuffledBases[i % shuffledBases.length];
      const bProps = rng.shuffleCopy(ingredientsById[chosenBase].properties || []);
      let placed = false;
      for (const inP of bProps) {
        for (const reag of rng.shuffleCopy(nonBaseReagents)) {
          const sig = `${reag}::${inP}`;
          if (!usedSigs.has(sig) && inP !== targetT1) {
            usedSigs.add(sig);
            rules.push(
              SeedGenerator._makeTransformRule(reag, [inP], [], inP, targetT1, "standard", "common")
            );
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }

    const cleansers = rng.shuffleCopy([...roleBuckets.reagent, ...roleBuckets.catalyst]);
    const hazards = ["acidic", "toxicity", "instability"].filter((hz) => Boolean(propertiesById[hz]));
    for (let hIdx = 0; hIdx < hazards.length; hIdx++) {
      if (!cleansers.length) break;
      const hzProp = hazards[hIdx];
      const clReag = cleansers[hIdx % cleansers.length];
      const sig = `${clReag}::${hzProp}`;
      const safeOut = propertiesById.neutrality ? "neutrality" : tierProps[0][0];
      if (!usedSigs.has(sig) && hzProp !== safeOut) {
        usedSigs.add(sig);
        rules.push(
          SeedGenerator._makeTransformRule(clReag, [hzProp], [], hzProp, safeOut, "standard", "common")
        );
      }
    }

    const stdPool = SeedGenerator._buildSingleSigPool(
      rng,
      [...tierProps[0], ...tierProps[1]],
      allReagents
    );
    const stdOutputs = [...tierProps[1], ...tierProps[0]];
    let stdCount = rules.filter((r) => r.category === "standard").length;
    for (const [inP, reag] of stdPool) {
      if (stdCount >= standardTarget) break;
      const sig = `${reag}::${inP}`;
      if (usedSigs.has(sig)) continue;
      const rOwn = ingredientsById[reag].properties || [];
      for (const candOut of rng.shuffleCopy(stdOutputs)) {
        if (candOut !== inP && !rOwn.includes(candOut)) {
          usedSigs.add(sig);
          rules.push(
            SeedGenerator._makeTransformRule(reag, [inP], [], inP, candOut, "standard", "common")
          );
          stdCount++;
          break;
        }
      }
    }

    // 3. Catalyst Rules
    let catIngs = rng.shuffleCopy(roleBuckets.catalyst);
    if (!catIngs.length) catIngs = rng.shuffleCopy(allReagents);
    const catOutputs = rng.shuffleCopy(tierProps[2]);
    const forbidCandidates = ["acidic", "toxicity", "corrosion", "brittleness"].filter((fc) =>
      Boolean(propertiesById[fc])
    );

    const step1States = [];
    for (const bId of rng.shuffleCopy(baseIds)) {
      for (const rId of rng.shuffleCopy(nonBaseReagents).slice(0, 8)) {
        const sim = RuleEngine.runSequence(bId, [rId], ingredientsById, rules, maxProps);
        if (sim.ok && sim.final_state.size() >= 2) {
          step1States.push({ base: bId, steps: [rId], props: sim.final_state.properties.slice() });
        }
      }
    }

    const step2States = [];
    let catBuilt = 0;
    const catIterMax = Math.max(catalystTarget, catOutputs.length);
    for (let cIdx = 0; cIdx < catIterMax; cIdx++) {
      if (catBuilt >= catalystTarget || !step1States.length) break;
      const outCat = catOutputs[cIdx % catOutputs.length];
      const stInfo = step1States[(cIdx * 3) % step1States.length];
      const stProps = stInfo.props;
      if (stProps.length < 2 || stProps.length >= maxProps) continue;
      const shufSt = rng.shuffleCopy(stProps);
      const reqPair = StateCanonicalizer.canonicalize([shufSt[0], shufSt[1]]);
      if (reqPair.length < 2 || reqPair.includes(outCat)) continue;

      const forbList = [];
      for (const fCand of rng.shuffleCopy(forbidCandidates)) {
        if (!stProps.includes(fCand) && fCand !== outCat) {
          forbList.push(fCand);
          break;
        }
      }

      for (const catIng of rng.shuffleCopy(catIngs)) {
        const sig = `${catIng}::${reqPair.join("|")}`;
        if (usedSigs.has(sig)) continue;
        const effects = [{ type: "add_property", property: outCat }];
        if (stProps.includes("instability") && outCat !== "instability") {
          effects.push({ type: "remove_property", property: "instability" });
        }
        const candRule = {
          id: "tmp_cat",
          trigger: { reagent: catIng, required_properties: reqPair, forbidden_properties: forbList },
          effects,
          category: "catalyst",
          rarity: "rare",
          input_property: reqPair[0],
          reagent: catIng,
          output_property: outCat,
        };
        const checkStep = ReactionRuleEngine.applyStep(
          MixtureState.fromProperties(stProps, 1),
          catIng,
          ingredientsById,
          rules.concat([candRule]),
          maxProps
        );
        if (checkStep.ok && checkStep.state.hasProperty(outCat)) {
          usedSigs.add(sig);
          rules.push(candRule);
          catBuilt++;
          step2States.push({
            base: stInfo.base,
            steps: [...stInfo.steps, catIng],
            props: checkStep.state.properties.slice(),
          });
          break;
        }
      }
    }

    // 4. Multistage Rules
    let multiIngs = rng.shuffleCopy([
      ...roleBuckets.rare_component,
      ...roleBuckets.catalyst,
      ...roleBuckets.modifier,
    ]);
    if (!multiIngs.length) multiIngs = rng.shuffleCopy(allReagents);
    const multiTargets = [...rng.shuffleCopy(tierProps[3]), ...rng.shuffleCopy(tierProps[2])];
    const multiSources = [...step1States, ...step2States];
    let multiBuilt = 0;

    for (let mIdx = 0; mIdx < multiTargets.length; mIdx++) {
      if (multiBuilt >= multistageTarget || !multiSources.length) break;
      const outM = multiTargets[mIdx];
      let placedM = false;
      for (let sOff = 0; sOff < multiSources.length; sOff++) {
        const src = multiSources[(mIdx + sOff) % multiSources.length];
        const sProps = src.props;
        if (sProps.length < 2 || sProps.length >= maxProps || sProps.includes(outM)) continue;
        const derived = sProps.filter((sp) => (propertiesById[sp]?.tier ?? 0) >= 1);
        if (!derived.length) continue;
        const pMain = rng.shuffleCopy(derived)[0];
        const pCo = rng.shuffleCopy(sProps).find((sp) => sp !== pMain) || "";
        if (!pCo) continue;
        const reqM = StateCanonicalizer.canonicalize([pMain, pCo]);
        for (const mIng of rng.shuffleCopy(multiIngs)) {
          const sig = `${mIng}::${reqM.join("|")}`;
          if (usedSigs.has(sig)) continue;
          const mRule = SeedGenerator._makeTransformRule(
            mIng,
            reqM,
            [],
            pMain,
            outM,
            "multistage",
            "rare"
          );
          const trial = ReactionRuleEngine.applyStep(
            MixtureState.fromProperties(sProps, 2),
            mIng,
            ingredientsById,
            rules.concat([mRule]),
            maxProps
          );
          if (trial.ok && trial.state.hasProperty(outM)) {
            usedSigs.add(sig);
            rules.push(mRule);
            multiBuilt++;
            placedM = true;
            break;
          }
        }
        if (placedM) break;
      }
    }

    const canonicalRules = SeedGenerator.sortRulesCanonically(rules);
    let worldDef = {
      seed:
        rawSeed !== null && rawSeed !== undefined && String(rawSeed).trim()
          ? String(rawSeed)
          : normalizedSeed,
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
      worldDef = SeedGenerator._bridgeUnreachableProperties(
        worldDef,
        rng,
        propertiesById,
        ingredientsById,
        baseIds,
        usedSigs,
        maxProps
      );
    }
    return worldDef;
  }

  static _makeTransformRule(reagent, reqProps, forbProps, fromProp, toProp, category, rarity) {
    return {
      id: "tmp",
      trigger: {
        reagent,
        required_properties: StateCanonicalizer.canonicalize(reqProps),
        forbidden_properties: StateCanonicalizer.canonicalize(forbProps),
      },
      effects: [{ type: "transform_property", from: fromProp, to: toProp }],
      category,
      rarity,
      input_property: fromProp,
      reagent,
      output_property: toProp,
    };
  }

  static _buildSingleSigPool(rng, props, reagents) {
    const pool = [];
    const seen = new Set();
    for (const p of props) {
      for (const r of reagents) {
        const k = `${r}::${p}`;
        if (!seen.has(k)) {
          seen.add(k);
          pool.push([p, r]);
        }
      }
    }
    return rng.shuffleCopy(pool);
  }

  static _bridgeUnreachableProperties(
    worldDef,
    rng,
    propertiesById,
    ingredientsById,
    baseIds,
    usedSigs,
    maxProps
  ) {
    const solver = new CombinationSolver(2);
    const rep = solver.exploreWorld(worldDef, ingredientsById, baseIds, Object.keys(ingredientsById), {
      max_depth: 2,
      max_states: 4000,
      max_properties: maxProps,
      use_cache: false,
    });
    const reachable = rep.reachable_properties;
    const propPaths = rep.property_paths || {};
    const rules = structuredClone(worldDef.rules);
    const allReagents = rng.shuffleCopy(Object.keys(ingredientsById));
    const allPids = Object.keys(propertiesById).sort();

    for (const pid of allPids) {
      if (reachable.includes(pid)) continue;
      const ptier = propertiesById[pid]?.tier ?? 1;
      const cat = ptier >= 3 ? "multistage" : ptier === 2 ? "catalyst" : "standard";
      let bridged = false;
      for (const inP of rng.shuffleCopy(reachable)) {
        const stateProps = propPaths[inP]?.resulting_properties || [inP];
        if (stateProps.length >= maxProps - 1) continue;
        for (const reag of allReagents) {
          const sig = `${reag}::${inP}`;
          if (usedSigs.has(sig) || inP === pid) continue;
          const candRule = SeedGenerator._makeTransformRule(
            reag,
            [inP],
            [],
            inP,
            pid,
            cat,
            "rare"
          );
          const checkStep = ReactionRuleEngine.applyStep(
            MixtureState.fromProperties(stateProps, 1),
            reag,
            ingredientsById,
            rules.concat([candRule]),
            maxProps
          );
          if (checkStep.ok && checkStep.state.hasProperty(pid)) {
            usedSigs.add(sig);
            rules.push(candRule);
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

export class RecipeAnalyzer {
  static analyzeSequence(ingredientSequence, ingredientsById, rulesOrBuckets, maxProperties = 8) {
    const sim = ReactionRuleEngine.runFullSequence(
      ingredientSequence,
      ingredientsById,
      rulesOrBuckets,
      maxProperties
    );
    if (!sim.ok) return { ok: false, error: sim.error || "simulation_failed" };

    const allTransitions = [];
    const triggeredCategories = new Set();
    const intermediateProps = new Set();
    const lostProps = {};

    sim.steps.forEach((step, idx) => {
      const prevProps = step.previous_state.properties;
      const nextProps = step.state.properties;
      for (const pp of prevProps) {
        if (!nextProps.includes(pp)) lostProps[pp] = idx + 1;
      }
      if (idx < sim.steps.length - 1) {
        for (const np of nextProps) intermediateProps.add(np);
      }
      for (const tr of step.transitions || []) {
        allTransitions.push(tr);
        triggeredCategories.add(String(tr.category || "standard"));
      }
    });

    const usedCats = new Set();
    for (const ingId of ingredientSequence) {
      usedCats.add(String(ingredientsById[ingId]?.category || "reagent"));
    }

    let orderSensitive = false;
    if (ingredientSequence.length >= 2) {
      const reversed = ingredientSequence.slice().reverse();
      const revSim = ReactionRuleEngine.runFullSequence(
        reversed,
        ingredientsById,
        rulesOrBuckets,
        maxProperties
      );
      if (
        !revSim.ok ||
        !StateCanonicalizer.areEqual(revSim.final_state.properties, sim.final_state.properties)
      ) {
        orderSensitive = true;
      } else if (ingredientSequence.length >= 3) {
        const swapped = ingredientSequence.slice();
        const last = swapped.length - 1;
        [swapped[last - 1], swapped[last]] = [swapped[last], swapped[last - 1]];
        const swapSim = ReactionRuleEngine.runFullSequence(
          swapped,
          ingredientsById,
          rulesOrBuckets,
          maxProperties
        );
        if (
          !swapSim.ok ||
          !StateCanonicalizer.areEqual(swapSim.final_state.properties, sim.final_state.properties)
        ) {
          orderSensitive = true;
        }
      }
    }

    return {
      ok: true,
      ingredients: ingredientSequence.slice(),
      operation_count: ingredientSequence.length,
      initial_properties: sim.initial_state.properties.slice(),
      final_properties: sim.final_state.properties.slice(),
      steps: sim.steps,
      transitions: allTransitions,
      triggered_categories: Array.from(triggeredCategories).sort(),
      used_ingredient_categories: Array.from(usedCats).sort(),
      intermediate_properties: Array.from(intermediateProps).sort(),
      lost_properties_at_step: lostProps,
      is_order_sensitive: orderSensitive,
    };
  }
}

export class GoalEvaluator {
  static evaluateAttempt(puzzleDef, ingredientSequence, simResult, ingredientsById) {
    const diagnostics = [];
    const goal = puzzleDef.goal || {};
    const constraints = puzzleDef.constraints || {};
    const reqProps = StateCanonicalizer.canonicalize(goal.required_properties || []);
    const forbProps = StateCanonicalizer.canonicalize(goal.forbidden_properties || []);
    const maxOps = constraints.max_operations ?? 6;
    const reqCats = StateCanonicalizer.canonicalize(constraints.required_categories || []);

    if (!simResult.ok) {
      const errCode = String(simResult.error || "simulation_failed");
      diagnostics.push({
        code: errCode,
        severity: "error",
        detail: errCode === "max_properties_exceeded" ? "property_overflow" : errCode,
      });
      return {
        solved: false,
        goal_met: false,
        constraints_met: false,
        final_properties: [],
        diagnostics,
      };
    }

    const finalProps = simResult.final_state.properties.slice();
    const steps = simResult.steps || [];

    const seenAndLostStep = {};
    steps.forEach((step, idx) => {
      const before = step.previous_state.properties;
      const after = step.state.properties;
      for (const bp of before) {
        if (!after.includes(bp)) seenAndLostStep[bp] = idx + 1;
      }
      for (const ap of after) {
        if (!finalProps.includes(ap) && seenAndLostStep[ap] === undefined) {
          seenAndLostStep[ap] = idx + 2;
        }
      }
    });

    const metRequired = [];
    const missingRequired = [];
    for (const rp of reqProps) {
      if (finalProps.includes(rp)) {
        metRequired.push(rp);
        diagnostics.push({ code: "target_property_met", severity: "success", property: rp });
      } else {
        missingRequired.push(rp);
        if (seenAndLostStep[rp] !== undefined) {
          diagnostics.push({
            code: "property_lost",
            severity: "warning",
            property: rp,
            step: seenAndLostStep[rp],
          });
        } else {
          diagnostics.push({ code: "target_property_missing", severity: "info", property: rp });
        }
      }
    }

    const presentForbidden = [];
    for (const fp of forbProps) {
      if (finalProps.includes(fp)) {
        presentForbidden.push(fp);
        diagnostics.push({ code: "forbidden_property_present", severity: "error", property: fp });
      }
    }

    if (
      finalProps.includes("instability") &&
      !reqProps.includes("instability") &&
      !presentForbidden.includes("instability")
    ) {
      diagnostics.push({ code: "unwanted_instability", severity: "warning", property: "instability" });
    }

    const opCount = ingredientSequence.length;
    let opsOk = true;
    if (maxOps > 0 && opCount > maxOps) {
      opsOk = false;
      diagnostics.push({
        code: "max_operations_exceeded",
        severity: "error",
        used: opCount,
        max: maxOps,
      });
    }

    const usedCats = new Set(
      ingredientSequence.map((iid) => String(ingredientsById[iid]?.category || ""))
    );
    const missingCats = [];
    for (const rc of reqCats) {
      if (!usedCats.has(rc)) {
        missingCats.push(rc);
        diagnostics.push({ code: "required_category_missing", severity: "warning", category: rc });
      }
    }

    const goalMet = missingRequired.length === 0 && presentForbidden.length === 0;
    const constraintsMet = opsOk && missingCats.length === 0;
    const solved = goalMet && constraintsMet;

    if (solved) diagnostics.push({ code: "puzzle_solved", severity: "success" });

    return {
      solved,
      goal_met: goalMet,
      constraints_met: constraintsMet,
      final_properties: finalProps,
      met_required: metRequired,
      missing_required: missingRequired,
      present_forbidden: presentForbidden,
      missing_categories: missingCats,
      operations_used: opCount,
      max_operations: maxOps,
      diagnostics,
    };
  }
}

export class ClueGenerator {
  static generateCluesAndNotes(goal, _constraints, analysis, propertiesById, ingredientsById) {
    const seq = analysis.ingredients || [];
    const transitions = analysis.transitions || [];
    const reqProps = goal.required_properties || [];
    const forbProps = goal.forbidden_properties || [];
    const orderSens = Boolean(analysis.is_order_sensitive);
    const clues = [];

    if (seq.length) {
      const firstId = String(seq[0]);
      const firstIng = ingredientsById[firstId] || {};
      const fcat = String(firstIng.category || "base");
      const firstProps = firstIng.properties || [];
      const anchorP = firstProps[0] ? String(firstProps[0]) : "";
      const pMeta = propertiesById[anchorP] || {};
      clues.push({
        id: "clue_1",
        kind: "starting_medium",
        open_by_default: true,
        category_hint: fcat,
        property_hint: anchorP,
        text_ru: `Исходная среда относится к классу «${ClueGenerator._catRu(fcat)}» и изначально несёт свойство «${pMeta.name_ru || anchorP}».`,
        text_en: `The starting medium belongs to "${ClueGenerator._catEn(fcat)}" and inherently carries "${pMeta.name_en || anchorP}".`,
      });
    }

    if (transitions.length) {
      const keyTr = transitions[transitions.length - 1];
      const inP = String(keyTr.input_property || "");
      const outP = String(keyTr.output_property || "");
      const coP = String(keyTr.required_property || "");
      const rcat = String(keyTr.category || "standard");
      const inRu = propertiesById[inP]?.name_ru || inP;
      const inEn = propertiesById[inP]?.name_en || inP;
      const outRu = propertiesById[outP]?.name_ru || outP;
      const outEn = propertiesById[outP]?.name_en || outP;

      if (coP) {
        const coRu = propertiesById[coP]?.name_ru || coP;
        const coEn = propertiesById[coP]?.name_en || coP;
        clues.push({
          id: "clue_2",
          kind: "catalyst_law",
          open_by_default: true,
          mechanic: rcat,
          text_ru: `Ключевой синтез «${outRu}» запускается только при одновременном присутствии «${inRu}» и «${coRu}» в тигле.`,
          text_en: `Synthesizing "${outEn}" requires both "${inEn}" and "${coEn}" to be active in the crucible simultaneously.`,
        });
      } else {
        clues.push({
          id: "clue_2",
          kind: "transformation_law",
          open_by_default: true,
          mechanic: rcat,
          text_ru: `Свойство «${outRu}» возникает путём прямой трансформации промежуточного свойства «${inRu}».`,
          text_en: `Property "${outEn}" emerges through a direct transformation of "${inEn}".`,
        });
      }
    }

    if (orderSens) {
      clues.push({
        id: "clue_3",
        kind: "order_sensitivity",
        open_by_default: false,
        text_ru:
          "Порядок критичен: перестановка шагов смешивания разрушает промежуточное состояние и уводит реакцию в побочную ветвь.",
        text_en:
          "Addition order is critical: swapping step order destroys the intermediate state and diverts the reaction.",
      });
    } else if (forbProps.length) {
      const fp = String(forbProps[0]);
      const fpRu = propertiesById[fp]?.name_ru || fp;
      const fpEn = propertiesById[fp]?.name_en || fp;
      clues.push({
        id: "clue_3",
        kind: "impurity_warning",
        open_by_default: false,
        text_ru: `Избегай реагентов, оставляющих примесь «${fpRu}», либо нейтрализуй её до завершения синтеза.`,
        text_en: `Avoid reagents that leave "${fpEn}" behind, or neutralize it before completing synthesis.`,
      });
    } else {
      clues.push({
        id: "clue_3",
        kind: "chain_length",
        open_by_default: false,
        text_ru: `Проверенная формула укладывается ровно в ${seq.length} последовательных введений компонентов.`,
        text_en: `A verified synthesis completes in ${seq.length} sequential component additions.`,
      });
    }

    if (seq.length >= 2) {
      const lastIng = ingredientsById[seq[seq.length - 1]] || {};
      const lcat = String(lastIng.category || "reagent");
      const targetFirst = reqProps[0] || "";
      const tfRu = propertiesById[targetFirst]?.name_ru || targetFirst;
      const tfEn = propertiesById[targetFirst]?.name_en || targetFirst;
      clues.push({
        id: "clue_4",
        kind: "finishing_role",
        open_by_default: false,
        text_ru: `Финальный шаг выполняется компонентом из категории «${ClueGenerator._catRu(lcat)}», закрепляющим «${tfRu}».`,
        text_en: `The final step uses a "${ClueGenerator._catEn(lcat)}" component to lock in "${tfEn}".`,
      });
    }

    const notes = [];
    if (transitions.length) {
      const firstTr = transitions[0];
      const trOut = String(firstTr.output_property || "");
      const outRu = propertiesById[trOut]?.name_ru || trOut;
      const outEn = propertiesById[trOut]?.name_en || trOut;
      notes.push({
        id: "note_1",
        text_ru: `«Из дневника мастера: как только в растворе проявилось "${outRu}", я понял, что верный путь найден — главное не перегрузить смесь лишними примесями».`,
        text_en: `"From the Master's log: once '${outEn}' manifested in the vessel, the path became clear — provided no excess impurities remained."`,
      });
    }
    return { clues, alchemist_notes: notes };
  }

  static _catRu(catId) {
    return (
      {
        base: "Основы",
        reagent: "Реактивы",
        catalyst: "Катализаторы",
        modifier: "Модификаторы",
        rare_component: "Редкие компоненты",
      }[catId] || catId
    );
  }

  static _catEn(catId) {
    return (
      {
        base: "Bases",
        reagent: "Reagents",
        catalyst: "Catalysts",
        modifier: "Modifiers",
        rare_component: "Rare Components",
      }[catId] || catId
    );
  }
}

export class PuzzleValidator {
  static validatePuzzle(puzzleDef, worldDef, ingredientsById, baseIds, maxProperties = 8, searchMaxSolutions = 3) {
    const solSeq = puzzleDef.solution?.ingredients || [];
    if (solSeq.length < 2) {
      return { valid: false, reason: "solution_too_short", alternative_solutions_count: 0 };
    }

    const buckets = ReactionRuleEngine.buildReagentBuckets(worldDef.rules || []);
    const sim = ReactionRuleEngine.runFullSequence(solSeq, ingredientsById, buckets, maxProperties);
    const evalRes = GoalEvaluator.evaluateAttempt(puzzleDef, solSeq, sim, ingredientsById);
    if (!evalRes.solved) {
      return {
        valid: false,
        reason: "canonical_solution_fails_goal",
        evaluation: evalRes,
        alternative_solutions_count: 0,
      };
    }

    const maxOps = Math.min(puzzleDef.constraints?.max_operations ?? 4, 4);
    const allIngIds = Object.keys(ingredientsById).sort();
    const solKey = solSeq.join("->");
    const altSolutions = [];

    const startPool = baseIds.length ? baseIds.slice().sort() : allIngIds;
    const queue = [];
    for (const b of startPool) {
      const initProps = StateCanonicalizer.canonicalize(ingredientsById[b].properties || []);
      if (initProps.length <= maxProperties) {
        queue.push({ seq: [b], state: MixtureState.fromProperties(initProps, 0) });
      }
    }

    let head = 0;
    let statesChecked = 0;
    const visitedStateLen = new Set();

    while (head < queue.length && altSolutions.length < searchMaxSolutions && statesChecked < 1600) {
      const node = queue[head++];
      statesChecked++;
      const curSeq = node.seq;
      if (curSeq.length >= maxOps) continue;

      for (const reag of allIngIds) {
        const step = ReactionRuleEngine.applyStep(
          node.state,
          reag,
          ingredientsById,
          buckets,
          maxProperties
        );
        if (!step.ok) continue;
        const nextSeq = [...curSeq, reag];
        const nextKey = nextSeq.join("->");
        if (nextKey !== solKey) {
          const fakeSim = { ok: true, final_state: step.state, steps: [] };
          const check = GoalEvaluator.evaluateAttempt(puzzleDef, nextSeq, fakeSim, ingredientsById);
          if (check.solved) {
            altSolutions.push(nextSeq);
            if (altSolutions.length >= searchMaxSolutions) break;
          }
        }
        if (nextSeq.length < maxOps) {
          const stateSig = `${step.state.canonicalKey()}@${nextSeq.length}`;
          if (!visitedStateLen.has(stateSig)) {
            visitedStateLen.add(stateSig);
            queue.push({ seq: nextSeq, state: step.state });
          }
        }
      }
    }

    const ptype = String(puzzleDef.type || "restoration");
    const justifiedUnique =
      altSolutions.length === 0 &&
      (ptype === "sequence" || ptype === "optimization" || ptype === "multistage");

    return {
      valid: true,
      solvable: true,
      alternative_solutions_count: altSolutions.length,
      has_alternatives: altSolutions.length > 0,
      justified_unique: justifiedUnique,
      states_checked: statesChecked,
    };
  }

  static toPlayerSafeView(puzzleDef, openCluesCount = 2) {
    const safe = structuredClone(puzzleDef);
    delete safe.solution;
    const allClues = safe.clues || [];
    safe.visible_clues = allClues.slice(0, Math.min(openCluesCount, allClues.length));
    safe.total_clues_count = allClues.length;
    safe.open_clues_count = safe.visible_clues.length;
    safe.locked_clues_count = Math.max(0, allClues.length - safe.visible_clues.length);
    delete safe.clues;
    return safe;
  }
}

export class PuzzleGenerator {
  static PUZZLE_TYPES = ["restoration", "sequence", "constraints", "optimization", "multistage"];

  static generateCampaignPuzzles(
    worldDef,
    propertiesById,
    ingredientsById,
    baseIds,
    worldConfig = {},
    balanceConfig = {}
  ) {
    const puzzleBal = balanceConfig.puzzles || {};
    const targetCount = puzzleBal.campaign_puzzle_count ?? 20;
    const maxProps = worldConfig.max_mixture_properties ?? 8;
    const hardMaxOps = worldConfig.max_experiment_components ?? 6;

    const normSeed = String(worldDef.normalized_seed || "DEFAULT_SEED");
    const genVer = String(worldDef.generator_version || "2.0.0");
    const rng = new DeterministicRng(`${normSeed}::puzzles`, genVer);
    const buckets = ReactionRuleEngine.buildReagentBuckets(worldDef.rules || []);

    const trajectories = PuzzleGenerator._sampleTrajectories(
      rng,
      buckets,
      propertiesById,
      ingredientsById,
      baseIds,
      maxProps
    );

    const puzzles = [];
    const usedGoalSigs = new Set();
    const tierPlan = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8];

    for (let idx = 0; idx < targetCount; idx++) {
      const diffLevel = tierPlan[idx % tierPlan.length];
      const desiredLen = diffLevel <= 2 ? 2 : diffLevel <= 5 ? 3 : 4;
      const candTraj = PuzzleGenerator._pickTrajectory(rng, trajectories, desiredLen, usedGoalSigs);
      if (!candTraj) continue;

      const built = PuzzleGenerator._buildPuzzleFromTrajectory(
        idx + 1,
        diffLevel,
        candTraj,
        rng,
        worldDef,
        propertiesById,
        ingredientsById,
        baseIds,
        hardMaxOps,
        maxProps
      );
      if (built) {
        usedGoalSigs.add(built._goal_sig || "");
        delete built._goal_sig;
        puzzles.push(built);
      }
    }
    return puzzles;
  }

  static _sampleTrajectories(rng, buckets, propertiesById, ingredientsById, baseIds, maxProps) {
    const pool = [];
    const allIngs = rng.shuffleCopy(Object.keys(ingredientsById));
    const bases = rng.shuffleCopy(baseIds.length ? baseIds : allIngs);

    for (const bId of bases) {
      for (const r1 of rng.shuffleCopy(allIngs).slice(0, 14)) {
        if (r1 === bId) continue;
        const seq2 = [bId, r1];
        const an2 = RecipeAnalyzer.analyzeSequence(seq2, ingredientsById, buckets, maxProps);
        if (!an2.ok || !an2.transitions.length) continue;
        pool.push(PuzzleGenerator._scoreAnalysis(an2, propertiesById));

        for (const r2 of rng.shuffleCopy(allIngs).slice(0, 8)) {
          const seq3 = [bId, r1, r2];
          const an3 = RecipeAnalyzer.analyzeSequence(seq3, ingredientsById, buckets, maxProps);
          if (!an3.ok || an3.transitions.length < 2) continue;
          pool.push(PuzzleGenerator._scoreAnalysis(an3, propertiesById));

          for (const r3 of rng.shuffleCopy(allIngs).slice(0, 4)) {
            const seq4 = [bId, r1, r2, r3];
            const an4 = RecipeAnalyzer.analyzeSequence(seq4, ingredientsById, buckets, maxProps);
            if (!an4.ok || an4.transitions.length < 2) continue;
            pool.push(PuzzleGenerator._scoreAnalysis(an4, propertiesById));
          }
        }
      }
    }
    return pool;
  }

  static _scoreAnalysis(analysis, propertiesById) {
    const fprops = analysis.final_properties || [];
    const derivedProps = [];
    let maxTier = 0;
    for (const p of fprops) {
      const t = propertiesById[p]?.tier ?? 0;
      if (t > maxTier) maxTier = t;
      if (t >= 1) derivedProps.push(p);
    }
    analysis.derived_final_properties = derivedProps;
    analysis.max_tier = maxTier;
    return analysis;
  }

  static _pickTrajectory(rng, trajectories, desiredLen, usedGoalSigs) {
    const matching = [];
    const fallback = [];
    for (const tr of trajectories) {
      const derived = tr.derived_final_properties || [];
      if (!derived.length) continue;
      const sig = `${derived.join("|")}@${tr.operation_count}`;
      if (usedGoalSigs.has(sig)) continue;
      if (tr.operation_count === desiredLen) matching.push(tr);
      else fallback.push(tr);
    }
    if (matching.length) return rng.shuffleCopy(matching)[0];
    if (fallback.length) return rng.shuffleCopy(fallback)[0];
    return trajectories.length ? trajectories[0] : null;
  }

  static _buildPuzzleFromTrajectory(
    orderNum,
    difficulty,
    analysis,
    rng,
    worldDef,
    propertiesById,
    ingredientsById,
    baseIds,
    hardMaxOps,
    maxProps
  ) {
    const derived = analysis.derived_final_properties.slice();
    const finalAll = analysis.final_properties.slice();
    derived.sort((a, b) => (propertiesById[b]?.tier ?? 0) - (propertiesById[a]?.tier ?? 0));

    const goalCount = difficulty <= 2 ? 1 : 2;
    const reqList = [];
    for (const dp of derived) {
      if (reqList.length < goalCount) reqList.push(dp);
    }
    for (const fp of finalAll) {
      if (reqList.length >= goalCount) break;
      if (!reqList.includes(fp)) reqList.push(fp);
    }
    const reqCanon = StateCanonicalizer.canonicalize(reqList);

    const forbCandidates = ["toxicity", "instability", "corrosion", "acidic", "smoke"];
    const forbList = [];
    if (difficulty >= 3) {
      for (const fc of rng.shuffleCopy(forbCandidates)) {
        if (propertiesById[fc] && !finalAll.includes(fc) && !reqCanon.includes(fc)) {
          forbList.push(fc);
          if (forbList.length >= (difficulty >= 6 ? 2 : 1)) break;
        }
      }
    }

    const desiredTypes = PuzzleGenerator.PUZZLE_TYPES;
    let ptype = desiredTypes[(orderNum - 1) % desiredTypes.length];
    if (ptype === "sequence" && !analysis.is_order_sensitive) ptype = "restoration";
    if (ptype === "multistage" && analysis.operation_count < 3) ptype = "constraints";
    if (ptype === "constraints" && forbList.length === 0) {
      const extraForb = ["toxicity", "instability", "corrosion", "acidic", "smoke"].find(
        (fc) => propertiesById[fc] && !finalAll.includes(fc) && !reqCanon.includes(fc)
      );
      if (extraForb) forbList.push(extraForb);
    }

    const solLen = analysis.operation_count;
    const slack = ptype === "optimization" ? 0 : difficulty <= 3 ? 2 : 1;
    const maxOps = Math.min(hardMaxOps, solLen + slack);

    const reqCats = [];
    if (ptype === "constraints" && difficulty >= 5) {
      for (const uc of analysis.used_ingredient_categories || []) {
        if (uc === "catalyst" || uc === "modifier" || uc === "rare_component") {
          reqCats.push(uc);
          break;
        }
      }
    }

    const goal = {
      required_properties: reqCanon,
      forbidden_properties: StateCanonicalizer.canonicalize(forbList),
    };
    const constraints = {
      max_operations: maxOps,
      required_categories: StateCanonicalizer.canonicalize(reqCats),
      exact_sequence: ptype === "sequence",
    };
    const cluesPack = ClueGenerator.generateCluesAndNotes(
      goal,
      constraints,
      analysis,
      propertiesById,
      ingredientsById
    );
    const titles = PuzzleGenerator._makeCommissionStory(
      orderNum,
      ptype,
      reqCanon,
      forbList,
      propertiesById
    );

    const puzzleDef = {
      id: `puzzle_${String(orderNum).padStart(3, "0")}`,
      order_index: orderNum,
      difficulty,
      type: ptype,
      title_ru: titles.title_ru,
      title_en: titles.title_en,
      story_ru: titles.story_ru,
      story_en: titles.story_en,
      goal,
      constraints,
      solution: { ingredients: analysis.ingredients.slice() },
      clues: cluesPack.clues,
      alchemist_notes: cluesPack.alchemist_notes,
      _goal_sig: `${reqCanon.join("|")}@${solLen}`,
    };

    const val = PuzzleValidator.validatePuzzle(puzzleDef, worldDef, ingredientsById, baseIds, maxProps);
    if (!val.valid) return null;
    puzzleDef.validation_summary = {
      solvable: true,
      alternative_solutions_count: val.alternative_solutions_count,
      has_alternatives: val.has_alternatives,
      justified_unique: val.justified_unique,
    };
    return puzzleDef;
  }

  static _makeCommissionStory(orderNum, ptype, reqProps, forbProps, propertiesById) {
    const reqRu = reqProps.map((rp) => `«${propertiesById[rp]?.name_ru || rp}»`);
    const reqEn = reqProps.map((rp) => `"${propertiesById[rp]?.name_en || rp}"`);
    const primary = reqProps[0] || "";
    const primaryRu = propertiesById[primary]?.name_ru || primary;
    const primaryEn = propertiesById[primary]?.name_en || primary;

    let forbClauseRu = "";
    let forbClauseEn = "";
    if (forbProps.length) {
      const f0 = forbProps[0];
      forbClauseRu = ` без следов свойства «${propertiesById[f0]?.name_ru || f0}»`;
      forbClauseEn = ` free of "${propertiesById[f0]?.name_en || f0}"`;
    }
    const prefixRu = {
      restoration: "Реконструкция",
      sequence: "Формула порядка",
      constraints: "Чистый синтез",
      optimization: "Экономный рецепт",
      multistage: "Высший дистиллят",
    };
    const prefixEn = {
      restoration: "Reconstruction",
      sequence: "Order Formula",
      constraints: "Purified Compound",
      optimization: "Compact Synthesis",
      multistage: "Grand Distillate",
    };
    const numPad = String(orderNum).padStart(2, "0");
    return {
      title_ru: `Заказ №${numPad} • ${prefixRu[ptype] || "Образец"}: ${primaryRu}`,
      title_en: `Order #${numPad} • ${prefixEn[ptype] || "Sample"}: ${primaryEn}`,
      story_ru: `«Мне требуется образец, объединяющий свойства ${reqRu.join(", ")}.${forbClauseRu} Восстанови последовательность смешивания по законам этого мира».`,
      story_en: `"I require a compound uniting ${reqEn.join(", ")}.${forbClauseEn} Reconstruct a valid mixing sequence using the hidden laws of this world."`,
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
        const ruleId = String(tr.rule_id || "");
        const pairKey = ruleId || `${tr.input_property}::${tr.reagent}`;
        if (!this._byPair.has(pairKey)) {
          const discId = `discovery_${String(this._nextSeq++).padStart(5, "0")}`;
          const initialAmbiguous = simultaneousCount > 1;
          const rec = {
            id: discId,
            rule_id: ruleId,
            input_property: tr.input_property,
            reagent: tr.reagent,
            output_property: tr.output_property,
            category: tr.category || "standard",
            required_property: tr.required_property || "",
            forbidden_properties: (tr.forbidden_properties || []).slice(),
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
    for (const rec of this._byPair.values()) {
      if (rec.input_property === inputProperty && rec.reagent === reagent) {
        rec.used_spoiler_hint = true;
      }
    }
  }

  getRuleStatus(inputProperty, reagent) {
    const direct = this._byPair.get(`${inputProperty}::${reagent}`);
    if (direct) return direct.status;
    for (const rec of this._byPair.values()) {
      if (rec.input_property === inputProperty && rec.reagent === reagent) return rec.status;
    }
    return DiscoveryManager.STATUS_UNKNOWN;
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

  getReactionGraph() {
    const nodesSet = new Set();
    const edges = [];
    for (const d of this.getPublicDiscoveries()) {
      const src = String(d.input_property || "?");
      const dst = String(d.output_property || "");
      if (!dst) continue;
      if (src !== "?" && src) nodesSet.add(src);
      nodesSet.add(dst);
      edges.push({
        id: d.id,
        source: src,
        target: dst,
        reagent: d.reagent,
        category: d.category,
        status: d.status,
        required_property: d.required_property || "",
      });
    }
    return { nodes: Array.from(nodesSet).sort(), edges };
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
      const key = item.rule_id || `${item.input_property}::${item.reagent}`;
      this._byPair.set(key, structuredClone(item));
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
    this._maxComponents = 6;
    this._experiments = [];
    this._nextExpSeq = 1;
    this.clearCrucible();
  }

  configure(worldDef, ingredientsById, worldConfig = {}) {
    this._worldDef = worldDef;
    this._ingredientsById = ingredientsById;
    this._maxProperties = worldConfig.max_mixture_properties ?? 8;
    this._minComponents = worldConfig.min_experiment_components ?? 2;
    this._maxComponents = worldConfig.max_experiment_components ?? 6;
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

export class PuzzleManager {
  constructor() {
    this.recommendedDifficulty = 1;
    this._puzzlesInternal = [];
    this._activePuzzleId = "";
    this._solvedById = {};
    this._unlockedCluesById = {};
    this._attemptsById = {};
    this._defaultOpenClues = 2;
  }

  configureCampaign(puzzles, puzzleBalance = {}) {
    this._puzzlesInternal = structuredClone(puzzles);
    this._defaultOpenClues = puzzleBalance.open_clues_initially ?? 2;
    this._solvedById = {};
    this._unlockedCluesById = {};
    this._attemptsById = {};
    this.recommendedDifficulty = 1;

    for (const p of this._puzzlesInternal) {
      this._unlockedCluesById[p.id] = this._defaultOpenClues;
      this._attemptsById[p.id] = 0;
    }
    this._activePuzzleId = this._puzzlesInternal[0]?.id || "";
  }

  getActivePuzzleId() {
    return this._activePuzzleId;
  }

  setActivePuzzle(puzzleId) {
    if (this._puzzlesInternal.some((p) => p.id === puzzleId)) {
      this._activePuzzleId = puzzleId;
      return true;
    }
    return false;
  }

  getActivePlayerView() {
    return this.getPlayerViewById(this._activePuzzleId);
  }

  getPlayerViewById(puzzleId) {
    const p = this._puzzlesInternal.find((x) => x.id === puzzleId);
    if (!p) return null;
    const openCnt = this._unlockedCluesById[puzzleId] ?? this._defaultOpenClues;
    const safe = PuzzleValidator.toPlayerSafeView(p, openCnt);
    safe.solved = Boolean(this._solvedById[puzzleId]);
    safe.attempts = this._attemptsById[puzzleId] ?? 0;
    return safe;
  }

  getAllPlayerViews() {
    return this._puzzlesInternal.map((p) => this.getPlayerViewById(p.id));
  }

  getSolvedCount() {
    return Object.values(this._solvedById).filter(Boolean).length;
  }

  getTotalCount() {
    return this._puzzlesInternal.length;
  }

  unlockNextClue(puzzleId = "") {
    const pid = puzzleId || this._activePuzzleId;
    const p = this._puzzlesInternal.find((x) => x.id === pid);
    if (!p) return null;
    const clues = p.clues || [];
    const cur = this._unlockedCluesById[pid] ?? this._defaultOpenClues;
    if (cur < clues.length) {
      this._unlockedCluesById[pid] = cur + 1;
      return structuredClone(clues[cur]);
    }
    return null;
  }

  evaluateActiveOrderAttempt(ingredientSequence, simResult, ingredientsById, adaptiveEnabled = true) {
    const p = this._puzzlesInternal.find((x) => x.id === this._activePuzzleId);
    if (!p) return { has_active_order: false, solved: false, diagnostics: [] };

    const pid = p.id;
    this._attemptsById[pid] = (this._attemptsById[pid] || 0) + 1;
    const evalRes = GoalEvaluator.evaluateAttempt(p, ingredientSequence, simResult, ingredientsById);
    evalRes.has_active_order = true;
    evalRes.puzzle_id = pid;

    let newlySolved = false;
    if (evalRes.solved && !this._solvedById[pid]) {
      this._solvedById[pid] = true;
      newlySolved = true;
      if (adaptiveEnabled) {
        const attempts = this._attemptsById[pid] || 1;
        if (attempts <= 2) this.recommendedDifficulty = Math.min(8, this.recommendedDifficulty + 1);
        else if (attempts >= 6) this.recommendedDifficulty = Math.max(1, this.recommendedDifficulty - 1);
      }
      for (const nextP of this._puzzlesInternal) {
        if (!this._solvedById[nextP.id]) {
          this._activePuzzleId = nextP.id;
          break;
        }
      }
    }
    evalRes.newly_solved = newlySolved;
    evalRes.recommended_difficulty = this.recommendedDifficulty;
    return evalRes;
  }

  toDict() {
    return {
      active_puzzle_id: this._activePuzzleId,
      solved_by_id: structuredClone(this._solvedById),
      unlocked_clues_by_id: structuredClone(this._unlockedCluesById),
      attempts_by_id: structuredClone(this._attemptsById),
      recommended_difficulty: this.recommendedDifficulty,
    };
  }

  restoreFromDict(data) {
    if (!data || typeof data !== "object") return;
    if (data.active_puzzle_id) this._activePuzzleId = String(data.active_puzzle_id);
    this._solvedById = structuredClone(data.solved_by_id || {});
    for (const [k, v] of Object.entries(data.unlocked_clues_by_id || {})) {
      this._unlockedCluesById[k] = Number(v);
    }
    for (const [k, v] of Object.entries(data.attempts_by_id || {})) {
      this._attemptsById[k] = Number(v);
    }
    this.recommendedDifficulty = Math.min(8, Math.max(1, Number(data.recommended_difficulty) || 1));
  }
}

export class SaveManager {
  static CURRENT_SAVE_VERSION = 2;

  static computePayloadChecksum(worldBlock, progressBlock) {
    const sig = `${worldBlock.seed || ""}|${worldBlock.world_hash || ""}|${progressBlock.experiments_count || 0}|${progressBlock.discoveries_count || 0}|${progressBlock.solved_puzzles_count || 0}`;
    return DeterministicRng.hashHex128(sig);
  }

  static buildPayload(
    worldDef,
    experiments,
    discoveries,
    inventory,
    research,
    difficulty,
    settings,
    puzzlesState = {}
  ) {
    const worldBlock = {
      seed: worldDef.seed,
      normalized_seed: worldDef.normalized_seed,
      generator_version: worldDef.generator_version,
      ruleset_version: worldDef.ruleset_version,
      world_hash: worldDef.world_hash,
      rules: structuredClone(worldDef.rules),
    };
    const solvedCount = Object.values(puzzlesState.solved_by_id || {}).filter(Boolean).length;
    const progressBlock = {
      experiments_count: experiments.length,
      discoveries_count: discoveries.length,
      confirmed_count: discoveries.filter(
        (d) => d.status === "confirmed" || d.status === "mastered"
      ).length,
      solved_puzzles_count: solvedCount,
      total_puzzles_count: 20,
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
      puzzles: puzzlesState,
      settings: structuredClone(settings),
    };
  }

  static validatePayload(payload) {
    if (!payload || typeof payload !== "object") return { valid: false, error: "not_object" };
    if (payload.save_version !== 1 && payload.save_version !== SaveManager.CURRENT_SAVE_VERSION) {
      return { valid: false, error: "unsupported_save_version" };
    }
    for (const k of ["world", "progress", "inventory", "discoveries", "experiments", "settings"]) {
      if (!(k in payload)) return { valid: false, error: `missing_key:${k}` };
    }
    if (!payload.world?.seed || !payload.world?.world_hash) {
      return { valid: false, error: "incomplete_world_metadata" };
    }
    if (payload.checksum && payload.save_version === SaveManager.CURRENT_SAVE_VERSION) {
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
        // Keep previous valid backup untouched.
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
