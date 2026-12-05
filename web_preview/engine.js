/**
 * Alchemix v0.3.0 ("Лавка сомнительного алхимика" / Shady Apothecary) — Pure Deterministic Core Engine (ES Module).
 * Bit-for-bit identical PRNG, Seed World generation, Intuitive + Occult Reaction evaluation,
 * Visitor Twist/Side-Effect resolution, and Shop Simulation matching GDScript `src/core/` & `src/systems/`.
 */

const MASK_32 = 0xffffffff;
const FNV_OFFSET_32 = 0x811c9dc5;
const FNV_PRIME_32 = 0x01000193;

export class DeterministicRng {
  static normalizeSeed(rawSeed, maxLen = 128) {
    if (rawSeed === null || rawSeed === undefined) return "DEFAULT_SEED";
    const text = String(rawSeed);
    const cleaned = [];
    let prevSpace = true;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code <= 32) {
        if (!prevSpace) {
          cleaned.push(" ");
          prevSpace = true;
        }
      } else {
        cleaned.push(text[i]);
        prevSpace = false;
      }
    }
    let joined = cleaned.join("").trim();
    if (!joined) return "DEFAULT_SEED";
    if (maxLen > 0 && joined.length > maxLen) {
      joined = joined.slice(0, maxLen).trim();
    }
    return joined || "DEFAULT_SEED";
  }

  static fnv1a32Text(text) {
    const bytes = new TextEncoder().encode(text);
    let h = FNV_OFFSET_32 >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h = (h ^ (bytes[i] & 0xff)) >>> 0;
      h = Math.imul(h, FNV_PRIME_32) >>> 0;
    }
    return h >>> 0;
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
    return (
      l0.toString(16).padStart(8, "0") +
      l1.toString(16).padStart(8, "0") +
      l2.toString(16).padStart(8, "0") +
      l3.toString(16).padStart(8, "0")
    );
  }

  constructor(seedValue = "DEFAULT_SEED", generatorVersion = "3.0.0") {
    const norm = DeterministicRng.normalizeSeed(seedValue);
    let ver = String(generatorVersion || "").trim();
    if (!ver) ver = "1.0.0";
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
    this._c = (((this._c << 21) | (this._c >>> 11)) >>> 0);
    this._c = (this._c + t) >>> 0;
    return t >>> 0;
  }

  nextInt(bound) {
    if (bound <= 1) return 0;
    return this.nextU32() % bound;
  }

  shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.nextInt(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }

  shuffleCopy(arr) {
    const copy = arr.slice();
    this.shuffleInPlace(copy);
    return copy;
  }
}

export class StateCanonicalizer {
  static canonicalize(rawProps) {
    const set = new Set();
    for (const item of rawProps || []) {
      const s = String(item).trim();
      if (s.length > 0) set.add(s);
    }
    return Array.from(set).sort();
  }

  static keyFromCanonical(sortedProps) {
    return !sortedProps || sortedProps.length === 0 ? "(empty)" : sortedProps.join("|");
  }
}

export class MixtureState {
  constructor(canonicalProps = [], opCount = 0) {
    this.properties = canonicalProps.slice();
    this.operationCount = opCount;
    this.stateKey = StateCanonicalizer.keyFromCanonical(this.properties);
  }

  static fromProperties(rawProps, opCount = 0) {
    return new MixtureState(StateCanonicalizer.canonicalize(rawProps), opCount);
  }

  hasProperty(propId) {
    return this.properties.includes(propId);
  }
}

export class ReactionRuleEngine {
  static normalizeRule(rawRule, fallbackIdx = 0) {
    const rid = String(rawRule.id || `reaction_${String(fallbackIdx + 1).padStart(3, "0")}`);
    const category = String(rawRule.category || "standard");
    const rarity = String(rawRule.rarity || "common");

    if (rawRule.trigger && typeof rawRule.trigger === "object") {
      const trig = rawRule.trigger;
      const req = StateCanonicalizer.canonicalize(trig.required_properties || []);
      const forb = StateCanonicalizer.canonicalize(trig.forbidden_properties || []);
      const reagent = String(trig.reagent || "");
      const effects = Array.isArray(rawRule.effects) ? rawRule.effects.map((e) => ({ ...e })) : [];

      let primaryIn = String(rawRule.input_property || (req[0] || ""));
      let primaryOut = String(rawRule.output_property || "");
      if (!primaryOut) {
        for (const eff of effects) {
          if (eff.type === "transform_property") {
            if (!primaryIn) primaryIn = String(eff.from || "");
            primaryOut = String(eff.to || "");
            break;
          } else if (eff.type === "add_property") {
            primaryOut = String(eff.property || "");
            break;
          }
        }
      }
      return {
        id: rid,
        trigger: { reagent, required_properties: req, forbidden_properties: forb },
        effects,
        category,
        rarity,
        input_property: primaryIn,
        reagent,
        output_property: primaryOut,
      };
    }

    const inProp = String(rawRule.input_property || "");
    const reag = String(rawRule.reagent || "");
    const outProp = String(rawRule.output_property || "");
    return {
      id: rid,
      trigger: {
        reagent: reag,
        required_properties: inProp ? [inProp] : [],
        forbidden_properties: [],
      },
      effects: [{ type: "transform_property", from: inProp, to: outProp }],
      category,
      rarity,
      input_property: inProp,
      reagent: reag,
      output_property: outProp,
    };
  }

  static ruleMatches(normRule, reagentId, snapshotProps) {
    const trig = normRule.trigger;
    if (trig.reagent !== reagentId) return false;
    const req = trig.required_properties || [];
    if (req.length === 0) return false;
    for (const p of req) {
      if (!snapshotProps.includes(p)) return false;
    }
    for (const fp of trig.forbidden_properties || []) {
      if (snapshotProps.includes(fp)) return false;
    }
    return true;
  }

  static _bucketCache = new WeakMap();

  static getBuckets(worldRules) {
    if (!Array.isArray(worldRules)) return {};
    let buckets = ReactionRuleEngine._bucketCache.get(worldRules);
    if (buckets) return buckets;
    buckets = {};
    for (let i = 0; i < worldRules.length; i++) {
      const nr = ReactionRuleEngine.normalizeRule(worldRules[i], i);
      const rg = nr.trigger.reagent || "";
      if (!buckets[rg]) buckets[rg] = [];
      buckets[rg].push(nr);
    }
    ReactionRuleEngine._bucketCache.set(worldRules, buckets);
    return buckets;
  }

  static applyStep(currentState, reagentId, ingredientsById, worldRules, maxProperties = 6) {
    const reagentMeta = ingredientsById[reagentId];
    if (!reagentMeta) {
      return { ok: false, error: "unknown_reagent", state: currentState, transitions: [] };
    }

    const snapshotProps = currentState.properties.slice();
    const matchedRules = [];
    const candRules = ReactionRuleEngine.getBuckets(worldRules)[reagentId] || [];
    for (let i = 0; i < candRules.length; i++) {
      const nr = candRules[i];
      if (ReactionRuleEngine.ruleMatches(nr, reagentId, snapshotProps)) {
        matchedRules.push(nr);
      }
    }

    let nextRaw = [];
    const transitions = [];

    if (matchedRules.length > 0) {
      matchedRules.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const removed = new Set();
      const added = new Set();
      for (const mr of matchedRules) {
        let outSummary = mr.output_property;
        for (const eff of mr.effects) {
          if (eff.type === "transform_property") {
            if (eff.from) removed.add(String(eff.from));
            if (eff.to) {
              added.add(String(eff.to));
              if (!outSummary) outSummary = String(eff.to);
            }
          } else if (eff.type === "add_property" && eff.property) {
            added.add(String(eff.property));
            if (!outSummary) outSummary = String(eff.property);
          } else if (eff.type === "remove_property" && eff.property) {
            removed.add(String(eff.property));
          }
        }
        transitions.push({
          rule_id: mr.id,
          input_property: mr.input_property,
          required_properties: mr.trigger.required_properties.slice(),
          forbidden_properties: mr.trigger.forbidden_properties.slice(),
          reagent: reagentId,
          output_property: outSummary,
          category: mr.category,
          rarity: mr.rarity,
        });
      }
      for (const p of snapshotProps) {
        if (!removed.has(p)) nextRaw.push(p);
      }
      for (const ap of added) nextRaw.push(ap);
      // Infuse reagent's own physical signature unless explicitly removed/transformed by the reaction
      for (const ip of reagentMeta.properties || []) {
        if (!removed.has(ip)) nextRaw.push(ip);
      }
    } else {
      nextRaw = snapshotProps.concat(reagentMeta.properties || []);
    }

    const canonicalNext = StateCanonicalizer.canonicalize(nextRaw);
    if (canonicalNext.length > maxProperties) {
      return {
        ok: false,
        error: "max_properties_exceeded",
        state: currentState,
        transitions: [],
      };
    }

    return {
      ok: true,
      error: "",
      state: new MixtureState(canonicalNext, currentState.operationCount + 1),
      transitions,
    };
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
      const effParts = r.effects.map(
        (e) => `${e.type || ""}:${e.from || ""}>${e.to || ""}${e.property || ""}`
      );
      parts.push(
        `${trig.reagent}|${trig.required_properties.join(",")}|!${trig.forbidden_properties.join(",")}=>${effParts.join(",")}[${r.category}]`
      );
    }
    return DeterministicRng.hashHex128(parts.join(";"));
  }

  static sortRulesCanonically(rules) {
    const normalized = rules.map((r, i) => ReactionRuleEngine.normalizeRule(r, i));
    normalized.sort((a, b) => {
      const ka = `${a.trigger.reagent}::${a.trigger.required_properties.join("|")}`;
      const kb = `${b.trigger.reagent}::${b.trigger.required_properties.join("|")}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    normalized.forEach((r, idx) => {
      r.id = `reaction_${String(idx + 1).padStart(3, "0")}`;
    });
    return normalized;
  }

  static generateWorld(rawSeed, generatorVersion, _propertiesList, ingredientsList, worldConfig = {}) {
    const maxSeedLen = Number(worldConfig.max_seed_length || 128);
    const normalizedSeed = DeterministicRng.normalizeSeed(rawSeed, maxSeedLen);
    const genVer = String(generatorVersion || worldConfig.generator_version || "3.0.0").trim();
    const rulesetVer = String(worldConfig.ruleset_version || "3.0.0");

    const rng = new DeterministicRng(normalizedSeed, genVer);
    const rules = SeedGenerator.buildIntuitiveNaturalLaws();

    const occultIds = ingredientsList
      .filter((ing) => Boolean(ing.is_occult))
      .map((ing) => String(ing.id))
      .sort();

    const gifts = rng.shuffleCopy(["veil", "truth", "gold_sheen", "lethargy", "aether", "ward"]);
    const triggers = rng.shuffleCopy(["aqua", "spirit", "grease", "remedy", "metal", "alkali"]);
    const quirks = rng.shuffleCopy(["chill", "glow", "mist", "purify", "vigor", "crystal"]);

    const occultSecrets = {};
    for (let idx = 0; idx < occultIds.length; idx++) {
      const oid = occultIds[idx];
      const giftProp = String(gifts[idx % gifts.length]);
      const trigProp = String(triggers[idx % triggers.length]);
      let quirkProp = String(quirks[idx % quirks.length]);
      if (quirkProp === giftProp) quirkProp = "chill";

      occultSecrets[oid] = {
        ingredient_id: oid,
        trigger_property: trigProp,
        gift_property: giftProp,
        solo_property: quirkProp,
      };

      rules.push({
        id: `tmp_occ_${oid}`,
        trigger: { reagent: oid, required_properties: [trigProp], forbidden_properties: [] },
        effects: [{ type: "transform_property", from: trigProp, to: giftProp }],
        category: "multistage",
        rarity: "mythic",
        input_property: trigProp,
        reagent: oid,
        output_property: giftProp,
      });

      if (trigProp !== "acid") {
        rules.push({
          id: `tmp_occ_acid_${oid}`,
          trigger: { reagent: oid, required_properties: ["acid"], forbidden_properties: [] },
          effects: [{ type: "transform_property", from: "acid", to: quirkProp }],
          category: "multistage",
          rarity: "rare",
          input_property: "acid",
          reagent: oid,
          output_property: quirkProp,
        });
      }
    }

    const canonicalRules = SeedGenerator.sortRulesCanonically(rules);
    const displaySeed =
      rawSeed !== null && rawSeed !== undefined && String(rawSeed).trim().length > 0
        ? String(rawSeed)
        : normalizedSeed;

    return {
      seed: displaySeed,
      normalized_seed: normalizedSeed,
      generator_version: genVer,
      ruleset_version: rulesetVer,
      world_hash: SeedGenerator.computeWorldHash(normalizedSeed, genVer, rulesetVer, canonicalRules),
      rules: canonicalRules,
      occult_secrets: occultSecrets,
    };
  }

  static buildIntuitiveNaturalLaws() {
    return [
      {
        id: "nat_water_to_coal",
        trigger: { reagent: "ember_coal", required_properties: ["aqua"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "aqua", to: "mist" },
          { type: "remove_property", property: "chill" },
          { type: "remove_property", property: "heat" },
        ],
        category: "order",
        rarity: "common",
      },
      {
        id: "nat_quench_heat",
        trigger: { reagent: "spring_water", required_properties: ["heat"], forbidden_properties: ["aqua"] },
        effects: [
          { type: "transform_property", from: "heat", to: "smoke" },
          { type: "remove_property", property: "aqua" },
        ],
        category: "order",
        rarity: "common",
      },
      {
        id: "nat_quench_blaze",
        trigger: { reagent: "spring_water", required_properties: ["blaze"], forbidden_properties: [] },
        effects: [{ type: "transform_property", from: "blaze", to: "smoke" }],
        category: "order",
        rarity: "common",
      },
      {
        id: "nat_oil_blaze",
        trigger: { reagent: "ember_coal", required_properties: ["grease"], forbidden_properties: ["aqua"] },
        effects: [
          { type: "transform_property", from: "grease", to: "blaze" },
          { type: "remove_property", property: "heat" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      {
        id: "nat_heat_oil_blaze",
        trigger: { reagent: "rock_oil", required_properties: ["heat"], forbidden_properties: ["aqua"] },
        effects: [
          { type: "transform_property", from: "heat", to: "blaze" },
          { type: "remove_property", property: "grease" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      {
        id: "nat_acid_iron",
        trigger: { reagent: "iron_scale", required_properties: ["acid"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "acid", to: "corrosion" },
          { type: "remove_property", property: "metal" },
        ],
        category: "standard",
        rarity: "common",
      },
      {
        id: "nat_iron_acid",
        trigger: { reagent: "vitriol", required_properties: ["metal"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "metal", to: "corrosion" },
          { type: "remove_property", property: "acid" },
        ],
        category: "standard",
        rarity: "common",
      },
      {
        id: "nat_water_sulfur",
        trigger: { reagent: "black_sulfur", required_properties: ["aqua"], forbidden_properties: [] },
        effects: [{ type: "transform_property", from: "aqua", to: "acid" }],
        category: "standard",
        rarity: "common",
      },
      {
        id: "nat_salt_clears_smoke",
        trigger: { reagent: "frost_salt", required_properties: ["smoke"], forbidden_properties: [] },
        effects: [{ type: "transform_property", from: "smoke", to: "crystal" }],
        category: "standard",
        rarity: "common",
      },
      {
        id: "nat_honey_salt_purify",
        trigger: { reagent: "frost_salt", required_properties: ["remedy"], forbidden_properties: ["blaze"] },
        effects: [
          { type: "transform_property", from: "remedy", to: "purify" },
          { type: "remove_property", property: "poison" },
          { type: "remove_property", property: "acid" },
        ],
        category: "catalyst",
        rarity: "rare",
      },
      {
        id: "nat_salt_honey_purify",
        trigger: { reagent: "wild_honey", required_properties: ["crystal"], forbidden_properties: ["blaze"] },
        effects: [
          { type: "transform_property", from: "crystal", to: "purify" },
          { type: "remove_property", property: "remedy" },
          { type: "remove_property", property: "poison" },
          { type: "remove_property", property: "acid" },
        ],
        category: "catalyst",
        rarity: "rare",
      },
      {
        id: "nat_spirit_sleep",
        trigger: { reagent: "dreamleaf", required_properties: ["spirit"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "spirit", to: "amnesia" },
          { type: "remove_property", property: "sleep" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      {
        id: "nat_sleep_spirit",
        trigger: { reagent: "grape_spirit", required_properties: ["sleep"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "sleep", to: "amnesia" },
          { type: "remove_property", property: "spirit" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      {
        id: "nat_poison_dreamleaf",
        trigger: { reagent: "dreamleaf", required_properties: ["poison"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "poison", to: "lethargy" },
          { type: "remove_property", property: "sleep" },
        ],
        category: "catalyst",
        rarity: "rare",
      },
      {
        id: "nat_dreamleaf_poison",
        trigger: { reagent: "pale_toadstool", required_properties: ["sleep"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "sleep", to: "lethargy" },
          { type: "remove_property", property: "poison" },
        ],
        category: "catalyst",
        rarity: "rare",
      },
      {
        id: "nat_mist_glow_salt_veil",
        trigger: { reagent: "frost_salt", required_properties: ["glow", "mist"], forbidden_properties: ["smoke"] },
        effects: [
          { type: "transform_property", from: "glow", to: "veil" },
          { type: "remove_property", property: "mist" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      {
        id: "nat_mist_crystal_firefly_veil",
        trigger: { reagent: "firefly_dust", required_properties: ["crystal", "mist"], forbidden_properties: ["smoke"] },
        effects: [
          { type: "transform_property", from: "mist", to: "veil" },
          { type: "remove_property", property: "glow" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      {
        id: "nat_spirit_remedy_firefly_truth",
        trigger: { reagent: "firefly_dust", required_properties: ["remedy", "spirit"], forbidden_properties: ["poison"] },
        effects: [
          { type: "transform_property", from: "spirit", to: "truth" },
          { type: "remove_property", property: "glow" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      {
        id: "nat_oil_iron_firefly_gold",
        trigger: { reagent: "firefly_dust", required_properties: ["grease", "metal"], forbidden_properties: ["acid"] },
        effects: [
          { type: "transform_property", from: "metal", to: "gold_sheen" },
          { type: "remove_property", property: "glow" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      // 11. Quicklime (`alkali`) Chemistry
      {
        id: "nat_lime_water_heat",
        trigger: { reagent: "quicklime", required_properties: ["aqua"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "aqua", to: "heat" },
          { type: "remove_property", property: "alkali" },
          { type: "remove_property", property: "chill" },
        ],
        category: "standard",
        rarity: "common",
      },
      {
        id: "nat_lime_acid_crystal",
        trigger: { reagent: "quicklime", required_properties: ["acid"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "acid", to: "crystal" },
          { type: "remove_property", property: "alkali" },
        ],
        category: "standard",
        rarity: "common",
      },
      {
        id: "nat_acid_lime_crystal",
        trigger: { reagent: "vitriol", required_properties: ["alkali"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "alkali", to: "crystal" },
          { type: "remove_property", property: "acid" },
        ],
        category: "standard",
        rarity: "common",
      },
      {
        id: "nat_oil_lime_ward",
        trigger: { reagent: "quicklime", required_properties: ["grease"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "grease", to: "ward" },
          { type: "remove_property", property: "alkali" },
        ],
        category: "standard",
        rarity: "rare",
      },
      // 12. Quicksilver Dew & Moon Quartz
      {
        id: "nat_quicksilver_coal_aether",
        trigger: { reagent: "ember_coal", required_properties: ["chill", "metal"], forbidden_properties: ["aqua"] },
        effects: [
          { type: "transform_property", from: "metal", to: "aether" },
          { type: "remove_property", property: "chill" },
          { type: "remove_property", property: "heat" },
        ],
        category: "order",
        rarity: "mythic",
      },
      {
        id: "nat_blaze_quicksilver_ward",
        trigger: { reagent: "quicksilver_dew", required_properties: ["blaze"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "blaze", to: "ward" },
          { type: "remove_property", property: "metal" },
        ],
        category: "order",
        rarity: "rare",
      },
      {
        id: "nat_glow_quartz_aether",
        trigger: { reagent: "moon_quartz", required_properties: ["glow"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "glow", to: "aether" },
          { type: "remove_property", property: "crystal" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      {
        id: "nat_metal_quartz_ward",
        trigger: { reagent: "moon_quartz", required_properties: ["metal"], forbidden_properties: ["acid"] },
        effects: [
          { type: "transform_property", from: "metal", to: "ward" },
          { type: "remove_property", property: "crystal" },
        ],
        category: "standard",
        rarity: "rare",
      },
      // 13. Botanicals (`marsh_wormwood`, `sun_petal`, `weeping_bark`)
      {
        id: "nat_poison_wormwood_purify",
        trigger: { reagent: "marsh_wormwood", required_properties: ["poison"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "poison", to: "purify" },
          { type: "remove_property", property: "alkali" },
        ],
        category: "catalyst",
        rarity: "rare",
      },
      {
        id: "nat_spirit_aether_wormwood_truth",
        trigger: { reagent: "marsh_wormwood", required_properties: ["aether", "spirit"], forbidden_properties: ["poison"] },
        effects: [
          { type: "transform_property", from: "spirit", to: "truth" },
          { type: "remove_property", property: "alkali" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      {
        id: "nat_sleep_sunpetal_vigor",
        trigger: { reagent: "sun_petal", required_properties: ["sleep"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "sleep", to: "vigor" },
          { type: "remove_property", property: "heat" },
        ],
        category: "standard",
        rarity: "rare",
      },
      {
        id: "nat_chill_remedy_sunpetal_vigor",
        trigger: { reagent: "sun_petal", required_properties: ["chill", "remedy"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "chill", to: "vigor" },
          { type: "remove_property", property: "heat" },
        ],
        category: "catalyst",
        rarity: "rare",
      },
      {
        id: "nat_oil_sunpetal_blaze",
        trigger: { reagent: "sun_petal", required_properties: ["grease"], forbidden_properties: ["aqua"] },
        effects: [
          { type: "transform_property", from: "grease", to: "blaze" },
          { type: "remove_property", property: "heat" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      {
        id: "nat_corrosion_bark_ward",
        trigger: { reagent: "weeping_bark", required_properties: ["corrosion"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "corrosion", to: "ward" },
          { type: "remove_property", property: "chill" },
        ],
        category: "standard",
        rarity: "rare",
      },
      {
        id: "nat_blaze_bark_remedy",
        trigger: { reagent: "weeping_bark", required_properties: ["blaze"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "blaze", to: "remedy" },
          { type: "remove_property", property: "chill" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      // 14. Toxins (`shadow_cap`, `widow_venom`)
      {
        id: "nat_glow_shadowcap_mist",
        trigger: { reagent: "shadow_cap", required_properties: ["glow"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "glow", to: "mist" },
          { type: "remove_property", property: "smoke" },
          { type: "remove_property", property: "sleep" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      {
        id: "nat_acid_shadowcap_poison",
        trigger: { reagent: "shadow_cap", required_properties: ["acid"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "acid", to: "poison" },
          { type: "remove_property", property: "smoke" },
        ],
        category: "standard",
        rarity: "uncommon",
      },
      {
        id: "nat_spirit_venom_vigor",
        trigger: { reagent: "widow_venom", required_properties: ["spirit"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "spirit", to: "vigor" },
          { type: "remove_property", property: "poison" },
          { type: "remove_property", property: "acid" },
        ],
        category: "catalyst",
        rarity: "rare",
      },
      {
        id: "nat_metal_venom_corrosion",
        trigger: { reagent: "widow_venom", required_properties: ["metal"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "metal", to: "corrosion" },
          { type: "remove_property", property: "acid" },
        ],
        category: "standard",
        rarity: "rare",
      },
      // 15. Fauna Essences (`electric_eel_bile`, `leviathan_amber`)
      {
        id: "nat_sleep_eel_vigor",
        trigger: { reagent: "electric_eel_bile", required_properties: ["sleep"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "sleep", to: "vigor" },
          { type: "remove_property", property: "aqua" },
        ],
        category: "standard",
        rarity: "rare",
      },
      {
        id: "nat_spirit_crystal_eel_aether",
        trigger: { reagent: "electric_eel_bile", required_properties: ["crystal", "spirit"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "spirit", to: "aether" },
          { type: "remove_property", property: "aqua" },
          { type: "remove_property", property: "heat" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      {
        id: "nat_mist_amber_veil",
        trigger: { reagent: "leviathan_amber", required_properties: ["mist"], forbidden_properties: ["smoke"] },
        effects: [
          { type: "transform_property", from: "mist", to: "veil" },
          { type: "remove_property", property: "grease" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
      {
        id: "nat_smoke_amber_aether",
        trigger: { reagent: "leviathan_amber", required_properties: ["smoke"], forbidden_properties: [] },
        effects: [
          { type: "transform_property", from: "smoke", to: "aether" },
          { type: "remove_property", property: "grease" },
        ],
        category: "catalyst",
        rarity: "mythic",
      },
    ];
  }
}

const OCCULT_IDS = [
  "abyssal_pearl",
  "basilisk_tear",
  "eclipse_wax",
  "mandrake_root",
  "phoenix_ash",
  "star_resin",
];

export class VisitorResolver {
  static hasAll(haystack, needles) {
    if (!needles || needles.length === 0) return false;
    return needles.every((n) => haystack.includes(n));
  }

  static checkHardConstraints(visitor, potIngredients = [], potPotency = {}) {
    if (!potIngredients || potIngredients.length === 0) return null;

    const banned = visitor.banned_ingredients || [];
    for (const bid of banned) {
      if (potIngredients.includes(String(bid))) {
        return {
          outcome: "wrong",
          violation: "banned_ingredient",
          pay: 0,
          fine: 14,
          strike_delta: 1,
          rep_delta: -22,
          suspicion_delta: 22,
          gift_ingredient: "",
          reply_ru:
            "«Кхе-кхе!! Запрещённый ингредиент! У меня приступ — взыщу с тебя крупный штраф через Цех и Дозор!»",
          reply_en:
            '"Gasp!! A banned ingredient! You triggered a fit — paying a heavy Guild & Watch fine!"',
          news_ru:
            "АПТЕКАРСКИЙ СКАНДАЛ: Клиент пострадал от запрещённого компонента в Вересковом переулке!",
          news_en:
            "APOTHECARY SCANDAL: A patron suffered a reaction to a banned reagent in Heather Alley!",
          tainted_by: [],
        };
      }
    }

    const maxSteps = Number(visitor.max_steps || 0);
    if (maxSteps > 0 && potIngredients.length > maxSteps) {
      return {
        outcome: "wrong",
        violation: "step_limit",
        pay: 0,
        fine: 12,
        strike_delta: 1,
        rep_delta: -18,
        suspicion_delta: 14,
        gift_ingredient: "",
        reply_ru: `«Слишком долго возился (${potIngredients.length} шаг. вместо ≤${maxSteps})! Смесь выдохлась — плати неустойку!»`,
        reply_en: `"Too slow (${potIngredients.length} steps instead of ≤${maxSteps})! Order ruined — pay the penalty!"`,
        news_ru:
          "СОРВАННЫЙ СРОЧНЫЙ ЗАКАЗ: В переулке провалили экстренную варку из-за медлительности.",
        news_en: "BOTCHED RUSH ORDER: An urgent commission failed due to sluggish over-brewing.",
        tainted_by: [],
      };
    }

    if (visitor.requires_occult) {
      const usedOcc = potIngredients.some((iid) => OCCULT_IDS.includes(String(iid)));
      if (!usedOcc) {
        return {
          outcome: "wrong",
          violation: "missing_occult",
          pay: 0,
          fine: 12,
          strike_delta: 1,
          rep_delta: -16,
          suspicion_delta: 12,
          gift_ingredient: "",
          reply_ru:
            "«В этом вареве нет ни крупицы подлинной Тайной реликвии! Дешёвая подделка — штраф!»",
          reply_en:
            '"Not a trace of a true Occult Seed Relic in this phial! Cheap forgery — fined!"',
          news_ru:
            "ОБМАН КОЛЛЕКЦИОНЕРА: Лавку уличили в попытке сбыть обычный отвар под видом реликвии.",
          news_en:
            "COLLECTOR DECEIVED: The alley shop tried passing mundane brew without a Seed Relic.",
          tainted_by: [],
        };
      }
    }

    if (visitor.requires_potency) {
      let hasPot2 = false;
      for (const w of visitor.wanted || []) {
        if (Number(potPotency[w] || 1) >= 2) hasPot2 = true;
      }
      if (!hasPot2) {
        return {
          outcome: "wrong",
          violation: "weak_potency",
          pay: 0,
          fine: 9,
          strike_delta: 1,
          rep_delta: -15,
          suspicion_delta: 8,
          gift_ingredient: "",
          reply_ru:
            "«Жидковато! Мне нужен Концентрат II силы (🔥 Концентрат или повторное насыщение)!»",
          reply_en:
            '"Too diluted! I ordered Potency II strength (🔥 Concentrate or double infusion)!"',
          news_ru:
            "ЖАЛОБА В ЦЕХ: Клиент вернул разбавленное зелье вместо заказанного Концентрата II.",
          news_en:
            "GUILD COMPLAINT: A customer rejected a diluted brew instead of Potency II.",
          tainted_by: [],
        };
      }
    }

    return null;
  }

  static matchCoreWanted(visitor, props) {
    const wanted = StateCanonicalizer.canonicalize(visitor.wanted || []);
    if (VisitorResolver.hasAll(props, wanted)) return wanted;
    const altWanted = StateCanonicalizer.canonicalize(visitor.alt_wanted || []);
    if (altWanted.length > 0 && VisitorResolver.hasAll(props, altWanted)) return altWanted;
    const anyList = StateCanonicalizer.canonicalize(visitor.alt_wanted_any || []);
    for (const cand of anyList) {
      if (props.includes(cand)) return [cand];
    }
    return [];
  }

  static evaluatePotionForVisitor(
    visitor,
    potionProperties,
    potIngredients = [],
    potPotency = {}
  ) {
    const props = StateCanonicalizer.canonicalize(potionProperties);
    const hardErr = VisitorResolver.checkHardConstraints(visitor, potIngredients, potPotency);
    if (hardErr) return hardErr;

    const twist = visitor.twist || {};
    const twistReq = StateCanonicalizer.canonicalize(twist.required || []);
    const twistAlt = StateCanonicalizer.canonicalize(twist.alt_required || []);
    const taboo = StateCanonicalizer.canonicalize(visitor.taboo || []);
    const matchedTw =
      twistReq.length > 0 && VisitorResolver.hasAll(props, twistReq)
        ? twistReq
        : twistAlt.length > 0 && VisitorResolver.hasAll(props, twistAlt)
        ? twistAlt
        : [];

    if (matchedTw.length > 0) {
      const twistTabooHit = taboo.filter((tb) => props.includes(tb) && !matchedTw.includes(tb));
      if (twistTabooHit.length === 0) {
        return {
          outcome: "twist",
          violation: "",
          pay: Number(twist.pay ?? visitor.base_pay ?? 25),
          fine: 0,
          strike_delta: 0,
          rep_delta: Number(twist.rep ?? 12),
          suspicion_delta: Number(twist.suspicion ?? -10),
          gift_ingredient: String(twist.gift_ingredient || ""),
          reply_ru: String(twist.reply_ru || ""),
          reply_en: String(twist.reply_en || ""),
          news_ru: String(twist.news_ru || ""),
          news_en: String(twist.news_en || ""),
          tainted_by: [],
        };
      }
    }

    const matchedCore = VisitorResolver.matchCoreWanted(visitor, props);
    if (matchedCore.length === 0) {
      return {
        outcome: "wrong",
        violation: "missing_effect",
        pay: 0,
        fine: 10,
        strike_delta: 1,
        rep_delta: -18,
        suspicion_delta: 16,
        gift_ingredient: "",
        reply_ru:
          "«Ты что мне суёшь?! Это вообще не то, о чём я просил! Плати неустойку за испорченный заказ!»",
        reply_en:
          '"What swill is this?! Nothing like what I asked for! Pay a fine for wasting my time!"',
        news_ru:
          "ЖАЛОБА В ЦЕХ: Клиент устроил скандал в Вересковом переулке из-за негодного зелья!",
        news_en:
          "GUILD COMPLAINT: An angry customer raised an uproar in Heather Alley over a botched brew!",
        tainted_by: [],
      };
    }

    const triggeredTaboos = taboo.filter((tb) => props.includes(tb));
    if (visitor.max_extra_properties !== undefined) {
      const maxEx = Number(visitor.max_extra_properties);
      const extras = props.filter((p) => !matchedCore.includes(p));
      if (extras.length > maxEx) {
        for (const ex of extras) {
          if (!triggeredTaboos.includes(ex)) triggeredTaboos.push(ex);
        }
      }
    }

    if (triggeredTaboos.length === 0) {
      const cleanCfg = visitor.clean || {};
      return {
        outcome: "clean",
        violation: "",
        pay: Number(cleanCfg.pay ?? visitor.base_pay ?? 25),
        fine: 0,
        strike_delta: 0,
        rep_delta: Number(cleanCfg.rep ?? 8),
        suspicion_delta: Number(cleanCfg.suspicion ?? 0),
        gift_ingredient: String(cleanCfg.gift_ingredient || ""),
        reply_ru: String(cleanCfg.reply_ru || ""),
        reply_en: String(cleanCfg.reply_en || ""),
        news_ru: String(cleanCfg.news_ru || ""),
        news_en: String(cleanCfg.news_en || ""),
        tainted_by: [],
      };
    }

    const taintCfg = visitor.tainted || {};
    const lethalTaint = triggeredTaboos.includes("poison");
    return {
      outcome: "tainted",
      violation: "impurity",
      pay: Number(taintCfg.pay ?? 6),
      fine: lethalTaint ? 6 : 0,
      strike_delta: lethalTaint ? 1 : 0,
      rep_delta: Number(taintCfg.rep ?? -12),
      suspicion_delta: Number(taintCfg.suspicion ?? 14),
      gift_ingredient: "",
      reply_ru: String(taintCfg.reply_ru || ""),
      reply_en: String(taintCfg.reply_en || ""),
      news_ru: String(taintCfg.news_ru || ""),
      news_en: String(taintCfg.news_en || ""),
      tainted_by: triggeredTaboos,
    };
  }

  static evaluateRefusal(visitor) {
    const refCfg = visitor.refuse || {};
    return {
      outcome: "refuse",
      violation: "",
      pay: 0,
      fine: 0,
      strike_delta: 0,
      rep_delta: Number(refCfg.rep ?? -3),
      suspicion_delta: Number(refCfg.suspicion ?? 0),
      gift_ingredient: "",
      reply_ru: String(refCfg.reply_ru || "«Ладно, найду другого алхимика…»"),
      reply_en: String(refCfg.reply_en || '"Fine, I will find another apothecary..."'),
      news_ru: "",
      news_en: "",
      tainted_by: [],
    };
  }

  static describeTaskChips(visitor, ingredientsById, locale = "ru") {
    const chips = [];
    if (visitor.is_nemesis) {
      chips.push(locale === "ru" ? "🎭 ПОДОЗРИТЕЛЬНЫЙ ВИЗИТЁР" : "🎭 SUSPECT VISITOR");
    }
    if (visitor.requires_potency) {
      chips.push(locale === "ru" ? "🔥II Концентрат II" : "🔥II Potency II");
    }
    if (visitor.max_steps) {
      chips.push(
        locale === "ru"
          ? `⏱ Спринт: ≤${visitor.max_steps} склянок`
          : `⏱ Sprint: ≤${visitor.max_steps} bottles`
      );
    }
    if (visitor.max_extra_properties !== undefined) {
      chips.push(
        locale === "ru"
          ? `💎 Эталон: ≤${visitor.max_extra_properties} прим.`
          : `💎 Pure: ≤${visitor.max_extra_properties} extra`
      );
    }
    if (visitor.requires_occult) {
      chips.push(locale === "ru" ? "🔮 Нужна Реликвия Seed" : "🔮 Uses Seed Relic");
    }
    if (Array.isArray(visitor.banned_ingredients) && visitor.banned_ingredients.length > 0) {
      const names = visitor.banned_ingredients.map(
        (id) => ingredientsById[id]?.[`name_${locale}`] || ingredientsById[id]?.name_ru || id
      );
      chips.push(
        locale === "ru" ? `🚫 Запрет: ${names.join(", ")}` : `🚫 Banned: ${names.join(", ")}`
      );
    }
    return chips;
  }

  static buildDailyBounties(worldDef, day) {
    const pool = [
      {
        id: "bty_pure_mist",
        title_ru: "Эталон: чистый Густой туман (0 примесей, ≤2 шага)",
        title_en: "Standard: Pure Dense Mist (0 extras, ≤2 steps)",
        hint_ru: "Вода → затем Уголь саламандры",
        hint_en: "Spring Water -> then Salamander Coal",
        wanted: ["mist"],
        max_extra: 0,
        max_steps: 2,
        banned: [],
        requires_occult: false,
        reward_gold: 20,
        gift_ingredient: "",
      },
      {
        id: "bty_pure_corrosion",
        title_ru: "Эталон: чистая Коррозия за 2 шага (0 примесей)",
        title_en: "Standard: Pure Corrosion in 2 steps (0 extras)",
        hint_ru: "Купорос + Железная окалина",
        hint_en: "Vitriol + Iron Scale",
        wanted: ["corrosion"],
        max_extra: 0,
        max_steps: 2,
        banned: [],
        requires_occult: false,
        reward_gold: 22,
        gift_ingredient: "",
      },
      {
        id: "bty_fast_amnesia",
        title_ru: "Спринт: чистое Забвение (≤2 шага)",
        title_en: "Sprint: Pure Oblivion (≤2 steps)",
        hint_ru: "Виноградный спирт + Сон-трава",
        hint_en: "Grape Spirit + Dreamleaf",
        wanted: ["amnesia"],
        max_extra: 0,
        max_steps: 2,
        banned: [],
        requires_occult: false,
        reward_gold: 22,
        gift_ingredient: "",
      },
      {
        id: "bty_safe_lethargy",
        title_ru: "Нейтрализация: Мнимая смерть без Яда (0 примесей)",
        title_en: "Neutralize: Pure Feigned Death (0 extras)",
        hint_ru: "Бледная поганка + Сон-трава",
        hint_en: "Pale Toadstool + Dreamleaf",
        wanted: ["lethargy"],
        max_extra: 0,
        max_steps: 2,
        banned: [],
        requires_occult: false,
        reward_gold: 26,
        gift_ingredient: "dreamleaf",
      },
      {
        id: "bty_no_vitriol_acid",
        title_ru: "Обходной синтез: Кислота + Кристалл БЕЗ Купороса и Дыма",
        title_en: "Bypass: Acid + Crystal WITHOUT Vitriol or Smoke",
        hint_ru: "Вода + Чёрная сера + Морозная соль",
        hint_en: "Water + Black Sulfur + Frost Salt",
        wanted: ["acid", "crystal"],
        max_extra: 2,
        max_steps: 4,
        banned: ["vitriol"],
        requires_occult: false,
        reward_gold: 28,
        gift_ingredient: "frost_salt",
      },
      {
        id: "bty_clean_veil",
        title_ru: "Высший синтез: Незримость без Свечения и Дыма",
        title_en: "High Synthesis: Invisibility without Glow/Smoke",
        hint_ru: "Туман + Светлячки + Морозная соль (или Реликвия Seed)",
        hint_en: "Mist + Firefly + Frost Salt (or Seed Relic)",
        wanted: ["veil"],
        max_extra: 2,
        max_steps: 4,
        banned: [],
        requires_occult: false,
        reward_gold: 30,
        gift_ingredient: "firefly_dust",
      },
      {
        id: "bty_relic_transmute",
        title_ru: "Опыт с Реликвией Seed: любой высший эликсир",
        title_en: "Seed Relic Assay: any high elixir via Relic",
        hint_ru: "Соедини открытую Тайную реликвию с её основой",
        hint_en: "Combine a discovered Seed Relic with its trigger base",
        wanted_any: ["veil", "truth", "gold_sheen", "lethargy", "aether", "ward"],
        max_extra: 2,
        max_steps: 3,
        banned: [],
        requires_occult: true,
        reward_gold: 34,
        gift_ingredient: "mandrake_root",
      },
      {
        id: "bty_pure_aether",
        title_ru: "Синтез башни: Звёздный эфир без Дыма",
        title_en: "Tower Assay: Astral Aether without Smoke",
        hint_ru: "Ртутная роса + Уголь, или Светлячки + Лунный кварц",
        hint_en: "Quicksilver Dew + Coal, or Fireflies + Moon Quartz",
        wanted: ["aether"],
        max_extra: 1,
        max_steps: 3,
        banned: [],
        requires_occult: false,
        reward_gold: 32,
        gift_ingredient: "moon_quartz",
      },
    ];
    const rng = new DeterministicRng(
      `${worldDef.normalized_seed}::bounty_${day}`,
      worldDef.generator_version || "4.0.0"
    );
    const shuf = rng.shuffleCopy(pool);
    return [
      { ...shuf[0], completed: false },
      { ...shuf[1], completed: false },
    ];
  }

  static bountyMatchesPot(bounty, potProps, potIngredients) {
    if (!potIngredients || potIngredients.length === 0) return false;
    if (potProps.includes("smoke") || potProps.includes("poison")) return false;
    if (potIngredients.length > Number(bounty.max_steps || 5)) return false;
    for (const bid of bounty.banned || []) {
      if (potIngredients.includes(bid)) return false;
    }
    if (bounty.requires_occult && !potIngredients.some((id) => OCCULT_IDS.includes(id))) {
      return false;
    }
    let matchedCnt = 0;
    if (Array.isArray(bounty.wanted) && bounty.wanted.length > 0) {
      if (!bounty.wanted.every((w) => potProps.includes(w))) return false;
      matchedCnt = bounty.wanted.length;
    } else if (Array.isArray(bounty.wanted_any) && bounty.wanted_any.length > 0) {
      if (!bounty.wanted_any.some((w) => potProps.includes(w))) return false;
      matchedCnt = 1;
    } else {
      return false;
    }
    return potProps.length - matchedCnt <= Number(bounty.max_extra ?? 5);
  }

  static describePotionSensory(potionProperties, propertiesById, locale = "ru") {
    const props = StateCanonicalizer.canonicalize(potionProperties);
    if (props.length === 0) {
      return locale === "ru"
        ? "Котёл пуст — нажми на склянку на полке."
        : "Cauldron empty — tap a bottle on the shelf.";
    }
    const sorted = props.slice().sort((a, b) => {
      const ta = Number(propertiesById[a]?.tier || 0);
      const tb = Number(propertiesById[b]?.tier || 0);
      if (ta !== tb) return tb - ta;
      return a.localeCompare(b);
    });
    const lead = sorted[0];
    const leadMeta = propertiesById[lead] || {};
    const leadDesc = String(leadMeta[`description_${locale}`] || leadMeta.description_ru || "");

    const warnings = [];
    if (props.includes("glow") && lead !== "glow") {
      warnings.push(locale === "ru" ? "светится" : "glows");
    }
    if (props.includes("smoke") && lead !== "smoke") {
      warnings.push(locale === "ru" ? "дымит" : "smokes");
    }
    if (props.includes("poison") && lead !== "poison") {
      warnings.push(locale === "ru" ? "таит яд" : "hides poison");
    }
    if (props.includes("acid") && lead !== "acid") {
      warnings.push(locale === "ru" ? "жжётся кислотой" : "burns with acid");
    }
    if (warnings.length === 0) return leadDesc;
    return locale === "ru"
      ? `${leadDesc} Примесь: ${warnings.join(", ")}.`
      : `${leadDesc} Trace: ${warnings.join(", ")}.`;
  }
}

export class ShopEngine {
  constructor(catalogs) {
    this.catalogs = catalogs;
    this.world = null;
    this.day = 1;
    this.phase = "day"; // "day" | "night" | "victory" | "defeat_arrest" | "defeat_debt" | "defeat_reputation"
    this.endlessMode = false;
    this.gold = 35;
    this.reputation = 50;
    this.suspicion = 15;
    this.strikes = 0;
    this.cleanStreak = 0;
    this.slagVat = 0;
    this.expeditionDone = false;
    this.potInstability = 0;
    this.potIngredients = [];
    this.potState = new MixtureState([], 0);
    this.potPotency = {};
    this.testDropsLeft = 1;
    this.apparatusLeft = 1;
    this.factions = { guild: 50, watch: 50, syndicate: 50 };
    this.nemesisState = {};
    this.stockById = {};
    this.upgradesOwned = {};
    this.dailyBounties = [];
    this.revealedOccult = {};
    this.discoveredRecipes = [];
    this.todayNews = [];
    this.chronicleHistory = [];
    this.lastVisitorFeedback = null;
    this._dayQueue = [];
    this._visitorIdx = 0;
    this._seenVisitorIds = {};
  }

  startNewRun(seedInput = "48291") {
    const wc = this.catalogs.worldConfig || {};
    const shopCfg = this.catalogs.balance?.shop || {};
    this.world = SeedGenerator.generateWorld(
      seedInput,
      wc.generator_version || "4.0.0",
      this.catalogs.propertiesList,
      this.catalogs.ingredientsList,
      wc
    );
    this.day = 1;
    this.phase = "day";
    this.endlessMode = false;
    this.gold = Number(shopCfg.starting_gold ?? 38);
    this.reputation = Number(wc.starting_reputation ?? 50);
    this.suspicion = Number(wc.starting_suspicion ?? 15);
    this.strikes = 0;
    this.cleanStreak = 0;
    this.slagVat = 0;
    this.expeditionDone = false;
    this.stockById = {};
    for (const ing of this.catalogs.ingredientsList) {
      this.stockById[ing.id] = Number(ing.starting_stock ?? 2);
    }
    this.upgradesOwned = {};
    this.revealedOccult = {};
    this.discoveredRecipes = [];
    this.todayNews = [];
    this.chronicleHistory = [];
    this.lastVisitorFeedback = null;
    this.totalQuestsServed = 0;
    this.forensicMode = false;
    this.forensicCase = null;
    this.factions = NemesisArc.defaultFactions();
    this.nemesisState = NemesisArc.rollNemesisState(
      this.world,
      this.catalogs.questGrammar || {},
      this.catalogs.ingredientsById
    );
    this.cityEvent = {};
    this._seenVisitorIds = {};
    this._clearPot();
    this._prepareDayContent();
    return this.world;
  }

  getExplosionThreshold() {
    if (this.forensicMode) return 3;
    const base = Number(this.catalogs.worldConfig?.explosion_instability_threshold || 3);
    return base + (this.upgradesOwned.upg_coil ? 1 : 0);
  }

  getDailyRent() {
    const shopCfg = this.catalogs.balance?.shop || {};
    let baseRent = this.upgradesOwned.upg_seal
      ? Number(shopCfg.upgraded_daily_rent || 7)
      : Number(shopCfg.daily_rent || 12);
    if (Number(this.factions?.guild ?? 50) >= 70) baseRent -= 3;
    return Math.max(0, baseRent + Number(this.cityEvent?.rent_delta || 0));
  }

  getIngredientBuyCost(ingId) {
    const ing = this.catalogs.ingredientsById[ingId] || {};
    let cost = Number(ing.cost || 4);
    if (this.cityEvent?.scarce_ing === ingId) cost += 2;
    const discCat = String(this.cityEvent?.discount_cat || "");
    if (discCat === "occult" && ing.is_occult) cost -= 3;
    else if (discCat && ing.category === discCat) cost -= 1;
    if (ing.is_occult && Number(this.factions?.syndicate ?? 50) >= 70) cost -= 2;
    const highRep = Number(this.catalogs.balance?.shop?.high_rep_threshold || 75);
    if (this.reputation >= highRep) cost -= 1;
    return Math.max(1, cost);
  }

  getCurrentVisitor() {
    if (this.phase !== "day" || this._visitorIdx >= this._dayQueue.length) return null;
    return this._dayQueue[this._visitorIdx];
  }

  getVisitorProgress() {
    return {
      current: Math.min(this._visitorIdx + 1, this._dayQueue.length),
      total: this._dayQueue.length,
    };
  }

  pourIngredient(ingId) {
    if (this.phase !== "day") return { ok: false, error: "not_in_day_phase" };
    const ingMeta = this.catalogs.ingredientsById[ingId];
    if (!ingMeta) return { ok: false, error: "invalid_ingredient" };
    if (!this.forensicMode && (this.stockById[ingId] || 0) <= 0) {
      return { ok: false, error: "out_of_stock" };
    }
    const maxSteps = Number(this.catalogs.worldConfig?.max_pot_steps || 5);
    if (this.potIngredients.length >= maxSteps) return { ok: false, error: "pot_full" };

    if (!this.forensicMode) {
      this.stockById[ingId] = (this.stockById[ingId] || 0) - 1;
    }
    let newlyRevealedSecret = null;
    if (ingMeta.is_occult && !this.revealedOccult[ingId]) {
      this.revealedOccult[ingId] = true;
      newlyRevealedSecret = this.world.occult_secrets[ingId] || null;
    }

    if (this.potIngredients.length === 0) {
      const startProps = (ingMeta.properties || []).slice();
      if (ingMeta.is_occult) {
        const soloP = this.world.occult_secrets[ingId]?.solo_property || "glow";
        startProps.push(soloP);
      }
      this.potIngredients.push(ingId);
      this.potState = MixtureState.fromProperties(startProps, 0);
      this.potPotency = {};
      for (const p of this.potState.properties) this.potPotency[p] = 1;
      let vol = Number(ingMeta.volatile || 0);
      if (ingMeta.is_occult && !this.forensicMode) {
        vol -= Number(this.cityEvent?.occult_calm || 0);
      }
      this.potInstability = Math.max(0, vol);
      return {
        ok: true,
        exploded: false,
        properties: this.potState.properties.slice(),
        potency: { ...this.potPotency },
        instability: this.potInstability,
        revealed_secret: newlyRevealedSecret,
        transitions: [],
      };
    }

    const prevProps = this.potState.properties.slice();
    const maxProps = Number(this.catalogs.worldConfig?.max_mixture_properties || 6);
    const stepRes = ReactionRuleEngine.applyStep(
      this.potState,
      ingId,
      this.catalogs.ingredientsById,
      this.world.rules,
      maxProps
    );
    if (!stepRes.ok) {
      return this._triggerExplosion("overflow");
    }

    let nextState = stepRes.state;
    if (ingMeta.is_occult && stepRes.transitions.length === 0) {
      const soloProp = this.world.occult_secrets[ingId]?.solo_property || "glow";
      nextState = MixtureState.fromProperties(
        nextState.properties.concat([soloProp]),
        nextState.operationCount
      );
    }

    let volDelta = Number(ingMeta.volatile || 0);
    if (nextState.hasProperty("blaze") && !this.potState.hasProperty("blaze")) {
      volDelta += 1;
    }
    if (ingMeta.is_occult && !this.forensicMode) {
      volDelta -= Number(this.cityEvent?.occult_calm || 0);
    }
    this.potInstability = Math.max(0, this.potInstability + volDelta);

    if (this.potInstability >= this.getExplosionThreshold()) {
      return this._triggerExplosion("instability");
    }

    this.potIngredients.push(ingId);
    this.potState = nextState;
    this.potPotency = NemesisArc.computeNextPotency(
      this.potPotency,
      prevProps,
      this.potState.properties,
      ingMeta,
      stepRes.transitions
    );
    this._recordDiscoveredTransitions(stepRes.transitions);

    return {
      ok: true,
      exploded: false,
      properties: this.potState.properties.slice(),
      potency: { ...this.potPotency },
      instability: this.potInstability,
      revealed_secret: newlyRevealedSecret,
      transitions: stepRes.transitions,
    };
  }

  useApparatus(action) {
    if (
      this.phase !== "day" ||
      this.forensicMode ||
      this.apparatusLeft <= 0 ||
      this.potIngredients.length === 0
    ) {
      return { ok: false, error: "apparatus_unavailable" };
    }
    if (action === "vent") {
      if (this.potInstability <= 0) return { ok: false, error: "already_stable" };
      this.apparatusLeft -= 1;
      this.potInstability = Math.max(0, this.potInstability - 1);
      return { ok: true, action: "vent", instability: this.potInstability };
    }
    if (action === "distill") {
      const baseImpurities = [
        "aqua",
        "heat",
        "chill",
        "grease",
        "spirit",
        "metal",
        "crystal",
        "alkali",
      ];
      const cur = this.potState.properties.slice();
      if (cur.length <= 1) return { ok: false, error: "no_base_impurity" };
      const target = baseImpurities.find((imp) => cur.includes(imp));
      if (!target) return { ok: false, error: "no_base_impurity" };
      this.apparatusLeft -= 1;
      delete this.potPotency[target];
      this.potState = MixtureState.fromProperties(
        cur.filter((p) => p !== target),
        this.potState.operationCount
      );
      return {
        ok: true,
        action: "distill",
        removed: target,
        properties: this.potState.properties.slice(),
      };
    }
    if (action === "concentrate") {
      if (this.potInstability + 1 >= this.getExplosionThreshold()) {
        return { ok: false, error: "too_unstable" };
      }
      const vis = this.getCurrentVisitor() || {};
      const pref = [...(vis.wanted || []), ...(vis.twist?.required || [])];
      let bestProp = "";
      let bestScore = -1;
      for (const p of this.potState.properties) {
        if (Number(this.potPotency[p] || 1) >= 2) continue;
        const sc =
          Number(this.catalogs.propertiesById[p]?.tier || 0) + (pref.includes(p) ? 10 : 0);
        if (sc > bestScore) {
          bestScore = sc;
          bestProp = p;
        }
      }
      if (!bestProp) return { ok: false, error: "already_max_potency" };
      this.apparatusLeft -= 1;
      this.potInstability += 1;
      this.potPotency[bestProp] = 2;
      return {
        ok: true,
        action: "concentrate",
        boosted: bestProp,
        instability: this.potInstability,
      };
    }
    return { ok: false, error: "unknown_action" };
  }

  performForensicAction(action) {
    if (this.phase !== "day" || !this.forensicCase) {
      return { ok: false, error: "no_active_case" };
    }
    if (action === "toggle") {
      if (this.forensicCase.solved || this.forensicCase.failed) {
        this.forensicMode = false;
        this._clearPot();
        return { ok: false, error: "case_closed" };
      }
      if (!this.forensicMode) {
        for (const ing of this.potIngredients) {
          if (this.stockById[ing] !== undefined) this.stockById[ing] += 1;
        }
        this.forensicMode = true;
      } else {
        this.forensicMode = false;
      }
      this._clearPot();
      return { ok: true, forensicMode: this.forensicMode };
    }
    if (action === "clue") {
      if (this.forensicCase.extra_clue_revealed) return { ok: false, error: "already_revealed" };
      if (this.testDropsLeft <= 0) return { ok: false, error: "no_test_drops" };
      this.testDropsLeft -= 1;
      this.forensicCase.extra_clue_revealed = true;
      return {
        ok: true,
        clue_ru: this.forensicCase.extra_clue_ru,
        clue_en: this.forensicCase.extra_clue_en,
      };
    }
    if (action === "submit") {
      if (this.forensicCase.solved || this.forensicCase.failed) {
        return { ok: false, error: "case_closed" };
      }
      if (this.potIngredients.length === 0) return { ok: false, error: "pot_empty" };
      const ev = ForensicGenerator.evaluateReconstruction(
        this.forensicCase,
        this.potState.properties,
        this.potIngredients,
        this.potInstability,
        this.catalogs.propertiesById
      );
      this._clearPot();
      if (ev.matched) {
        this.forensicCase.solved = true;
        this.forensicMode = false;
        const pay =
          Number(this.forensicCase.reward_gold || 30) +
          Number(ev.bonus_gold || 0) +
          Number(this.cityEvent?.forensic_bonus_gold || 0);
        const relief =
          Number(this.forensicCase.suspicion_relief || 15) +
          Number(this.cityEvent?.forensic_bonus_sus || 0);
        this.gold += pay;
        this.reputation = Math.max(0, Math.min(100, this.reputation + 10));
        this.suspicion = Math.max(0, Math.min(100, this.suspicion - relief));
        this.factions.watch = Math.max(0, Math.min(100, Number(this.factions.watch ?? 50) + 14));
        const prevClues = Number(this.nemesisState?.clues_found || 0);
        if (this.nemesisState && prevClues < 3) {
          this.nemesisState.clues_found = prevClues + 1;
        }
        const item = {
          day: this.day,
          news_ru: `РАСКРЫТО (${this.forensicCase.title_ru}): Алхимик блестяще восстановил картину инцидента!`,
          news_en: `SOLVED (${this.forensicCase.title_en}): The Heather Alley apothecary reconstructed the incident!`,
          outcome: "forensic",
        };
        this.todayNews.push(item);
        this.chronicleHistory.push(item);
        return {
          ok: true,
          solved: true,
          pay,
          suspicion_relief: relief,
          nemesis_clue_unlocked: Number(this.nemesisState?.clues_found || 0) > prevClues,
          eval: ev,
        };
      }
      const rem = Number(this.forensicCase.attempts_left || 1) - 1;
      this.forensicCase.attempts_left = rem;
      this.forensicCase.last_diff_ru = ev.diff_ru;
      this.forensicCase.last_diff_en = ev.diff_en;
      if (rem <= 0) {
        this.forensicCase.failed = true;
        this.forensicMode = false;
        const shopCfg = this.catalogs.balance?.shop || {};
        this.gold = Math.max(0, this.gold - Number(shopCfg.forensic_fail_fine || 8));
        this.reputation = Math.max(
          0,
          Math.min(100, this.reputation + Number(shopCfg.forensic_fail_rep ?? -10))
        );
        this.suspicion = Math.max(
          0,
          Math.min(
            100,
            this.suspicion +
              this._scalePositiveSuspicion(Number(shopCfg.forensic_fail_suspicion || 12))
          )
        );
        if (this.suspicion >= 100) this.phase = "defeat_arrest";
        else if (this.reputation <= 0) this.phase = "defeat_reputation";
      }
      return { ok: true, solved: false, failed: rem <= 0, attempts_left: rem, eval: ev };
    }
    return { ok: false, error: "unknown_forensic_action" };
  }

  getMatchingGuildBounty() {
    if (this.forensicMode) return null;
    for (const b of this.dailyBounties) {
      if (
        !b.completed &&
        VisitorResolver.bountyMatchesPot(b, this.potState.properties, this.potIngredients)
      ) {
        return b;
      }
    }
    return null;
  }

  submitGuildBounty(bountyId = "") {
    const target = this.dailyBounties.find(
      (b) =>
        !b.completed &&
        (!bountyId || b.id === bountyId) &&
        VisitorResolver.bountyMatchesPot(b, this.potState.properties, this.potIngredients)
    );
    if (!target) return { ok: false, error: "no_matching_bounty" };

    target.completed = true;
    const pay = Number(target.reward_gold || 24);
    this.gold += pay;
    this.reputation = Math.max(0, Math.min(100, this.reputation + 6));
    this.suspicion = Math.max(0, Math.min(100, this.suspicion - 4));
    this.factions.guild = Math.max(0, Math.min(100, Number(this.factions.guild ?? 50) + 8));
    const gift = String(target.gift_ingredient || "");
    if (gift && this.stockById[gift] !== undefined) {
      this.stockById[gift] += 1;
    }
    this._clearPot();
    return { ok: true, bounty: target, pay, gift };
  }

  testOccultWithLitmus(ingId) {
    if (this.testDropsLeft <= 0) return { ok: false, error: "no_test_drops" };
    const meta = this.catalogs.ingredientsById[ingId];
    if (!meta || !meta.is_occult) return { ok: false, error: "not_occult" };
    this.testDropsLeft -= 1;
    this.revealedOccult[ingId] = true;
    return { ok: true, secret: this.world.occult_secrets[ingId] || null };
  }

  dumpPot() {
    let recycledIngredient = "";
    if (!this.forensicMode && this.potIngredients.length >= 2) {
      this.slagVat += 1;
      if (this.slagVat >= 3) {
        this.slagVat = 0;
        recycledIngredient = NemesisArc.rollSlagReagent(
          this.world,
          this.catalogs.ingredientsList,
          this.day,
          this.totalQuestsServed
        );
        if (recycledIngredient && this.stockById[recycledIngredient] !== undefined) {
          this.stockById[recycledIngredient] += 1;
        }
      }
    }
    this._clearPot();
    return { ok: true, slag_vat: this.slagVat, recycled_ingredient: recycledIngredient };
  }

  serveCurrentVisitor() {
    if (this.forensicMode) return { ok: false, error: "in_forensic_mode" };
    const vis = this.getCurrentVisitor();
    if (!vis) return { ok: false, error: "no_active_visitor" };
    if (this.potIngredients.length === 0) return { ok: false, error: "pot_empty" };

    const res = VisitorResolver.evaluatePotionForVisitor(
      vis,
      this.potState.properties,
      this.potIngredients,
      this.potPotency
    );
    this._applyVisitorResolution(vis, res, this.potState.properties, this.potIngredients);
    this._clearPot();
    this._advanceVisitorOrNight();
    return { ok: true, resolution: res, phase: this.phase };
  }

  refuseCurrentVisitor() {
    if (this.forensicMode) {
      this.forensicMode = false;
      this._clearPot();
    }
    const vis = this.getCurrentVisitor();
    if (!vis) return { ok: false, error: "no_active_visitor" };
    const res = VisitorResolver.evaluateRefusal(vis);
    this._applyVisitorResolution(vis, res, [], []);
    this._clearPot();
    this._advanceVisitorOrNight();
    return { ok: true, resolution: res, phase: this.phase };
  }

  buyNightStock(ingId) {
    if (this.phase !== "night") return { ok: false, error: "not_night" };
    const meta = this.catalogs.ingredientsById[ingId];
    if (!meta) return { ok: false, error: "invalid_ingredient" };
    const cost = this.getIngredientBuyCost(ingId);
    if (this.gold < cost) return { ok: false, error: "not_enough_gold" };
    this.gold -= cost;
    this.stockById[ingId] = (this.stockById[ingId] || 0) + 1;
    return { ok: true, gold: this.gold, new_stock: this.stockById[ingId] };
  }

  buyUpgrade(upgradeId) {
    if (this.phase !== "night") return { ok: false, error: "not_night" };
    if (this.upgradesOwned[upgradeId]) return { ok: false, error: "already_owned" };
    const upgs = this.catalogs.balance?.shop?.upgrades || [];
    const found = upgs.find((u) => u.id === upgradeId);
    if (!found) return { ok: false, error: "unknown_upgrade" };
    const cost = Number(found.cost || 25);
    if (this.gold < cost) return { ok: false, error: "not_enough_gold" };
    this.gold -= cost;
    this.upgradesOwned[upgradeId] = true;
    return { ok: true, gold: this.gold, upgradeId };
  }

  performNightAction(action) {
    if (this.phase !== "night") return { ok: false, error: "not_night" };
    if (action === "bribe") return this.bribeWatch();
    if (action === "clear_strike") return this.clearGuildStrike();
    if (String(action).startsWith("exp_")) {
      if (this.expeditionDone) return { ok: false, error: "already_sent" };
      const res = NemesisArc.resolveExpedition(
        this.world,
        this.catalogs.ingredientsList,
        this.day,
        action
      );
      if (!res.ok) return res;
      if (this.gold < res.cost) return { ok: false, error: "not_enough_gold" };
      this.gold -= res.cost;
      this.expeditionDone = true;
      for (const iid of res.loot) {
        if (this.stockById[iid] !== undefined) this.stockById[iid] += 1;
      }
      let susD = Number(res.suspicion_delta || 0);
      if (susD > 0) susD = this._scalePositiveSuspicion(susD);
      this.suspicion = Math.max(0, Math.min(100, this.suspicion + susD));
      if (res.clue_add > 0 && this.nemesisState) {
        this.nemesisState.clues_found = Math.min(
          3,
          Number(this.nemesisState.clues_found || 0) + res.clue_add
        );
      }
      return {
        ok: true,
        loot: res.loot,
        clue_added: res.clue_add > 0,
        clues_found: Number(this.nemesisState?.clues_found || 0),
      };
    }
    return { ok: false, error: "unknown_night_action" };
  }

  bribeWatch() {
    const shopCfg = this.catalogs.balance?.shop || {};
    const cost = Number(shopCfg.bribe_cost || 18);
    const red = Number(shopCfg.bribe_suspicion_reduction || 22);
    if (this.gold < cost || this.suspicion <= 0) return { ok: false, error: "cannot_bribe" };
    this.gold -= cost;
    this.suspicion = Math.max(0, Math.min(100, this.suspicion - red));
    return { ok: true, gold: this.gold, suspicion: this.suspicion };
  }

  clearGuildStrike() {
    const cost = Number(this.catalogs.balance?.shop?.clear_strike_cost || 20);
    if (this.gold < cost || this.strikes <= 0) return { ok: false, error: "cannot_clear_strike" };
    this.gold -= cost;
    this.strikes = Math.max(0, this.strikes - 1);
    this.reputation = Math.max(0, Math.min(100, this.reputation + 8));
    return { ok: true, gold: this.gold, strikes: this.strikes };
  }

  payRentAndStartNextDay() {
    if (this.phase !== "night") return { ok: false, error: "not_night" };
    const shopCfg = this.catalogs.balance?.shop || {};
    const rent = this.getDailyRent();
    this.gold -= rent;
    if (this.gold < 0) {
      this.phase = "defeat_debt";
      return { ok: true, phase: this.phase };
    }
    const campaignDays = Number(shopCfg.campaign_days || 7);
    if (this.day >= campaignDays && !this.endlessMode) {
      this.phase = this.nemesisState?.unmasked ? "victory_detective" : "victory";
      return { ok: true, phase: this.phase };
    }
    this.day += 1;
    this.phase = "day";
    this.forensicMode = false;
    this.expeditionDone = false;
    if (Number(this.factions?.watch ?? 50) >= 70) {
      this.suspicion = Math.max(0, Math.min(100, this.suspicion - 8));
    }
    if (this.reputation <= Number(shopCfg.low_rep_threshold || 25)) {
      this.suspicion = Math.max(
        0,
        Math.min(100, this.suspicion + Number(shopCfg.low_rep_morning_suspicion || 5))
      );
    }
    this.todayNews = [];
    this.lastVisitorFeedback = null;
    this._clearPot();
    this._prepareDayContent();
    return { ok: true, phase: this.phase, day: this.day };
  }

  continueEndlessAfterVictory() {
    this.endlessMode = true;
    this.day += 1;
    this.phase = "day";
    this.forensicMode = false;
    this.expeditionDone = false;
    this.todayNews = [];
    this.lastVisitorFeedback = null;
    this._clearPot();
    this._prepareDayContent();
  }

  serialize() {
    return {
      save_version: 6,
      seed: this.world?.seed || "48291",
      day: this.day,
      phase: this.phase,
      endlessMode: this.endlessMode,
      gold: this.gold,
      reputation: this.reputation,
      suspicion: this.suspicion,
      strikes: this.strikes,
      cleanStreak: this.cleanStreak,
      slagVat: this.slagVat,
      expeditionDone: this.expeditionDone,
      totalQuestsServed: this.totalQuestsServed,
      stockById: { ...this.stockById },
      upgradesOwned: { ...this.upgradesOwned },
      factions: { ...this.factions },
      nemesisState: this.nemesisState ? { ...this.nemesisState } : {},
      dailyBounties: this.dailyBounties.map((b) => ({ ...b })),
      forensicCase: this.forensicCase ? { ...this.forensicCase } : null,
      cityEvent: this.cityEvent ? { ...this.cityEvent } : {},
      revealedOccult: { ...this.revealedOccult },
      discoveredRecipes: this.discoveredRecipes.slice(),
      todayNews: this.todayNews.slice(),
      chronicleHistory: this.chronicleHistory.slice(),
      visitorIdx: this._visitorIdx,
      seenVisitorIds: { ...this._seenVisitorIds },
      lastVisitorFeedback: this.lastVisitorFeedback,
    };
  }

  restore(data) {
    if (!data || ![3, 4, 5, 6].includes(Number(data.save_version))) return false;
    this.startNewRun(data.seed || "48291");
    this.day = Number(data.day || 1);
    this.phase = String(data.phase || "day");
    this.endlessMode = Boolean(data.endlessMode);
    this.gold = Number(data.gold ?? 38);
    this.reputation = Number(data.reputation ?? 50);
    this.suspicion = Number(data.suspicion ?? 15);
    this.strikes = Number(data.strikes ?? 0);
    this.cleanStreak = Number(data.cleanStreak ?? 0);
    this.slagVat = Number(data.slagVat ?? 0);
    this.expeditionDone = Boolean(data.expeditionDone);
    this.totalQuestsServed = Number(data.totalQuestsServed ?? 0);
    this.forensicMode = false;
    this.stockById = { ...this.stockById, ...(data.stockById || {}) };
    this.upgradesOwned = { ...(data.upgradesOwned || {}) };
    if (data.factions) this.factions = { ...this.factions, ...data.factions };
    if (data.nemesisState) this.nemesisState = { ...this.nemesisState, ...data.nemesisState };
    this.revealedOccult = { ...(data.revealedOccult || {}) };
    this.discoveredRecipes = Array.isArray(data.discoveredRecipes) ? data.discoveredRecipes : [];
    this.todayNews = Array.isArray(data.todayNews) ? data.todayNews : [];
    this.chronicleHistory = Array.isArray(data.chronicleHistory) ? data.chronicleHistory : [];
    this._seenVisitorIds = { ...(data.seenVisitorIds || {}) };
    this.lastVisitorFeedback = data.lastVisitorFeedback || null;
    this._prepareDayContent();
    if (Array.isArray(data.dailyBounties) && data.dailyBounties.length > 0) {
      this.dailyBounties = data.dailyBounties;
    }
    if (data.forensicCase) {
      this.forensicCase = { ...data.forensicCase };
    }
    this._visitorIdx = Math.max(
      0,
      Math.min(Number(data.visitorIdx || 0), Math.max(0, this._dayQueue.length - 1))
    );
    return true;
  }

  _prepareDayContent() {
    const grammar = this.catalogs.questGrammar || {};
    this.cityEvent = QuestComposer.rollCityEvent(this.world, grammar, this.day);
    this._buildDayVisitors();
    this.dailyBounties = VisitorResolver.buildDailyBounties(this.world, this.day);
    this.forensicCase = ForensicGenerator.generateDailyCase(
      this.world,
      grammar,
      this.catalogs.ingredientsList,
      this.catalogs.ingredientsById,
      this.day,
      Number(this.catalogs.balance?.shop?.forensic_attempts_per_case || 2)
    );
  }

  _scalePositiveSuspicion(delta) {
    if (delta > 0 && this.upgradesOwned.upg_chimney) {
      return Math.max(1, Math.floor(delta * 0.5));
    }
    return delta;
  }

  _clearPot() {
    this.potIngredients = [];
    this.potState = new MixtureState([], 0);
    this.potPotency = {};
    this.potInstability = 0;
  }

  _triggerExplosion(reason) {
    this._clearPot();
    if (this.forensicMode) {
      return {
        ok: true,
        exploded: true,
        reason,
        suspicion_added: 0,
        suspicion: this.suspicion,
        phase: this.phase,
      };
    }
    const rawPen = Number(this.catalogs.balance?.shop?.explosion_suspicion_penalty || 14);
    const pen = this._scalePositiveSuspicion(rawPen);
    this.suspicion = Math.max(0, Math.min(100, this.suspicion + pen));
    this.factions.watch = Math.max(0, Math.min(100, Number(this.factions.watch ?? 50) - 5));
    if (this.suspicion >= 100) {
      this.phase = "defeat_arrest";
    }
    return {
      ok: true,
      exploded: true,
      reason,
      suspicion_added: pen,
      suspicion: this.suspicion,
      phase: this.phase,
    };
  }

  _dropsPerVisitor() {
    const base = Number(this.catalogs.balance?.shop?.free_test_drops_per_visitor ?? 1);
    return base + (this.upgradesOwned.upg_litmus ? 1 : 0);
  }

  _apparatusPerVisitor() {
    let base = Number(this.catalogs.balance?.shop?.free_apparatus_per_visitor ?? 1);
    if (this.upgradesOwned.upg_retort) base += 1;
    if (Number(this.factions?.guild ?? 50) >= 70) base += 1;
    return base;
  }

  _buildDayVisitors() {
    const perDay = Number(this.catalogs.balance?.shop?.visitors_per_day || 4);
    const rng = new DeterministicRng(
      `${this.world.normalized_seed}::day_${this.day}`,
      this.world.generator_version
    );
    this._dayQueue = [];

    if (
      this.day >= 6 &&
      this.nemesisState &&
      Object.keys(this.nemesisState).length > 0 &&
      !this.nemesisState.confronted
    ) {
      this._dayQueue.push(NemesisArc.buildNemesisVisitor(this.nemesisState));
    }

    const eligibleUnseen = [];
    const eligibleAny = [];
    for (const v of this.catalogs.visitorsList) {
      if (Number(v.day_min || 1) <= this.day) {
        eligibleAny.push(v);
        if (!this._seenVisitorIds[v.id]) eligibleUnseen.push(v);
      }
    }
    const shufStory = rng.shuffleCopy(eligibleUnseen.length > 0 ? eligibleUnseen : eligibleAny);
    if (shufStory.length > 0 && this._dayQueue.length < perDay) {
      this._dayQueue.push(shufStory[0]);
    }

    const grammar = this.catalogs.questGrammar || {};
    let slot = 1;
    while (this._dayQueue.length < perDay && slot <= perDay + 5) {
      const pvis = QuestComposer.composeProceduralVisitor(
        this.world,
        grammar,
        this.catalogs.ingredientsById,
        this.day,
        slot,
        this._seenVisitorIds
      );
      slot += 1;
      if (pvis && !this._dayQueue.some((q) => q.id === pvis.id)) {
        this._dayQueue.push(pvis);
      }
    }

    for (const c2 of shufStory) {
      if (this._dayQueue.length >= perDay) break;
      if (!this._dayQueue.some((q) => q.id === c2.id)) this._dayQueue.push(c2);
    }
    this._visitorIdx = 0;
    this.testDropsLeft = this._dropsPerVisitor();
    this.apparatusLeft = this._apparatusPerVisitor();
  }

  _confiscateOneBottle() {
    for (const k of Object.keys(this.stockById)) {
      if (this.stockById[k] > 0) {
        this.stockById[k] -= 1;
        return k;
      }
    }
    return "";
  }

  _applyVisitorResolution(vis, res, potProps = [], usedIngs = []) {
    this._seenVisitorIds[vis.id] = true;
    this.totalQuestsServed += 1;
    const shopCfg = this.catalogs.balance?.shop || {};

    if (vis.is_nemesis && this.nemesisState) {
      this.nemesisState.confronted = true;
      if (res.outcome === "twist") this.nemesisState.unmasked = true;
      else if (res.outcome === "clean") this.nemesisState.colluded = true;
    }

    let p = Number(res.pay || 0);
    if (p > 0) {
      if (this.reputation >= Number(shopCfg.high_rep_threshold || 75)) {
        p *= Number(shopCfg.high_rep_pay_mult || 1.2);
      } else if (this.reputation <= Number(shopCfg.low_rep_threshold || 25)) {
        p *= Number(shopCfg.low_rep_pay_mult || 0.75);
      }
      const bonusProps = this.cityEvent?.bonus_props || [];
      if (bonusProps.some((bp) => potProps.includes(bp))) {
        p *= Number(this.cityEvent?.pay_mult || 1.0);
      }
      if (res.outcome === "twist") {
        if (this.cityEvent?.twist_mult) p *= Number(this.cityEvent.twist_mult);
        if (Number(this.factions?.syndicate ?? 50) >= 70) p *= 1.2;
      }
      if (
        (res.outcome === "clean" || res.outcome === "twist") &&
        Object.values(this.potPotency || {}).some((lv) => Number(lv) >= 2)
      ) {
        p *= 1.2;
      }
      p = Math.round(p);
      if (res.outcome === "clean") p += Number(this.cityEvent?.pure_bonus || 0);
      if (
        Number(this.cityEvent?.occult_bonus || 0) > 0 &&
        usedIngs.some((iid) => Boolean(this.catalogs.ingredientsById[iid]?.is_occult))
      ) {
        p += Number(this.cityEvent.occult_bonus);
      }
    }
    const finalPay = Math.max(0, Math.round(p));

    let baseFine = Number(res.fine || 0);
    if (baseFine > 0) {
      baseFine += Number(this.cityEvent?.fine_delta || 0);
      if (this.day > 2) baseFine += (this.day - 2) * 2;
    }
    let confiscatedIng = "";
    if (baseFine > 0) {
      if (this.gold >= baseFine) {
        this.gold -= baseFine;
      } else {
        this.gold = 0;
        if (Number(this.factions?.watch ?? 50) < 70) {
          confiscatedIng = this._confiscateOneBottle();
        }
      }
    }

    this.gold += finalPay;
    let repAdd = Number(res.rep_delta || 0);
    if (res.outcome === "clean" || res.outcome === "twist") {
      repAdd += Number(this.cityEvent?.rep_bonus || 0);
    }
    this.reputation = Math.max(0, Math.min(100, this.reputation + repAdd));
    const susDelta = this._scalePositiveSuspicion(Number(res.suspicion_delta || 0));
    this.suspicion = Math.max(0, Math.min(100, this.suspicion + susDelta));
    NemesisArc.applyVisitorFactions(this.factions, vis, res);

    const strikeAdd = Number(res.strike_delta || 0);
    if (strikeAdd > 0) {
      this.strikes += strikeAdd;
      this.cleanStreak = 0;
    } else if (res.outcome === "clean" || res.outcome === "twist") {
      this.cleanStreak += 1;
      if (
        this.cleanStreak >= Number(shopCfg.clean_streak_to_heal_strike || 3) &&
        this.strikes > 0
      ) {
        this.strikes -= 1;
        this.cleanStreak = 0;
      }
    } else if (res.outcome === "tainted") {
      this.cleanStreak = 0;
    }

    const gift = String(res.gift_ingredient || "");
    if (gift && this.stockById[gift] !== undefined) {
      this.stockById[gift] += 1;
    }

    res.pay = finalPay;
    res.fine_paid = baseFine;
    res.confiscated_ingredient = confiscatedIng;

    this.lastVisitorFeedback = {
      visitor_name_ru: vis.name_ru,
      visitor_name_en: vis.name_en,
      portrait: vis.portrait || "🧪",
      outcome: res.outcome,
      violation: res.violation || "",
      pay: finalPay,
      fine: baseFine,
      strike_delta: strikeAdd,
      confiscated_ingredient: confiscatedIng,
      rep_delta: repAdd,
      suspicion_delta: susDelta,
      gift_ingredient: gift,
      reply_ru: res.reply_ru,
      reply_en: res.reply_en,
      tainted_by: res.tainted_by || [],
    };

    if (res.news_ru) {
      const item = { day: this.day, news_ru: res.news_ru, news_en: res.news_en, outcome: res.outcome };
      this.todayNews.push(item);
      this.chronicleHistory.push(item);
    }
  }

  _advanceVisitorOrNight() {
    if (this.suspicion >= 100) {
      this.phase = "defeat_arrest";
      return;
    }
    const maxSt = Number(this.catalogs.balance?.shop?.max_strikes || 3);
    if (this.strikes >= maxSt || this.reputation <= 0) {
      this.phase = "defeat_reputation";
      return;
    }
    this._visitorIdx += 1;
    this.testDropsLeft = this._dropsPerVisitor();
    this.apparatusLeft = this._apparatusPerVisitor();
    if (this._visitorIdx >= this._dayQueue.length) {
      this.phase = "night";
    }
  }

  _recordDiscoveredTransitions(transitions) {
    for (const tr of transitions || []) {
      const key = `${tr.input_property}+${tr.reagent}->${tr.output_property}`;
      if (!this.discoveredRecipes.some((d) => d.key === key)) {
        this.discoveredRecipes.push({
          key,
          input_property: tr.input_property,
          reagent: tr.reagent,
          output_property: tr.output_property,
          category: tr.category,
        });
      }
    }
  }
}

export class CombinationSolver {
  static findRecipesForVisitor(
    worldDef,
    ingredientsById,
    visitor,
    maxDepth = 4,
    maxResults = 3,
    needLowHeat = false
  ) {
    const banned = new Set(visitor.banned_ingredients || []);
    const allIds = Object.keys(ingredientsById)
      .filter((id) => !banned.has(id))
      .sort();
    const effMaxDepth = visitor.max_steps
      ? Math.min(maxDepth, Number(visitor.max_steps))
      : maxDepth;
    const results = [];

    const queue = [];
    for (const bid of allIds) {
      const meta = ingredientsById[bid];
      const props = (meta.properties || []).slice();
      if (meta.is_occult && worldDef.occult_secrets?.[bid]?.solo_property) {
        props.push(worldDef.occult_secrets[bid].solo_property);
      }
      const st = MixtureState.fromProperties(props, 0);
      const initInstab = Math.max(0, Number(meta.volatile || 0));
      if (initInstab >= 3) continue;
      const pot0 = {};
      for (const p0 of st.properties) pot0[p0] = 1;
      queue.push({
        state: st,
        seq: [bid],
        potency: pot0,
        instab: initInstab,
        hasOcc: Boolean(meta.is_occult),
      });
    }

    const visited = new Set();
    while (queue.length > 0 && results.length < maxResults) {
      const cur = queue.shift();
      const evalRes = VisitorResolver.evaluatePotionForVisitor(
        visitor,
        cur.state.properties,
        cur.seq,
        cur.potency
      );
      if (
        (evalRes.outcome === "clean" || evalRes.outcome === "twist") &&
        (!needLowHeat || cur.instab <= 1)
      ) {
        results.push({ seq: cur.seq, outcome: evalRes.outcome, properties: cur.state.properties });
        continue;
      }
      if (cur.seq.length >= effMaxDepth) continue;

      for (const rid of allIds) {
        const meta = ingredientsById[rid] || {};
        const step = ReactionRuleEngine.applyStep(
          cur.state,
          rid,
          ingredientsById,
          worldDef.rules,
          6
        );
        if (!step.ok) continue;
        let nextSt = step.state;
        const isOcc = Boolean(meta.is_occult);
        if (isOcc && step.transitions.length === 0) {
          const sp = worldDef.occult_secrets?.[rid]?.solo_property || "glow";
          nextSt = MixtureState.fromProperties(
            nextSt.properties.concat([sp]),
            nextSt.operationCount
          );
        }
        let volD = Number(meta.volatile || 0);
        if (nextSt.hasProperty("blaze") && !cur.state.hasProperty("blaze")) volD += 1;
        const nextInstab = Math.max(0, cur.instab + volD);
        if (nextInstab >= 3) continue;

        const nextPot = NemesisArc.computeNextPotency(
          cur.potency,
          cur.state.properties,
          nextSt.properties,
          meta,
          step.transitions
        );
        const p2Key = Object.keys(nextPot)
          .filter((k) => Number(nextPot[k]) >= 2)
          .sort()
          .join(",");
        const nextOcc = cur.hasOcc || isOcc;
        const vKey = `${nextSt.stateKey}@${p2Key}@${cur.seq.length + 1}@${nextInstab}@${nextOcc ? 1 : 0}`;
        if (visited.has(vKey)) continue;
        visited.add(vKey);
        queue.push({
          state: nextSt,
          seq: cur.seq.concat([rid]),
          potency: nextPot,
          instab: nextInstab,
          hasOcc: nextOcc,
        });
      }
    }
    return results;
  }
}

const BAN_CANDIDATES = [
  "spring_water",
  "grape_spirit",
  "wild_honey",
  "ember_coal",
  "frost_salt",
  "firefly_dust",
];

export class QuestComposer {
  static countQuestSpace(grammar) {
    const pCnt = (grammar?.personas || []).length;
    const dCnt = (grammar?.districts || []).length;
    const sCnt = (grammar?.scenarios || []).length;
    return Math.max(1, pCnt * dCnt * sCnt * 7);
  }

  static rollCityEvent(worldDef, grammar, day) {
    const events = grammar?.city_events || [];
    if (events.length === 0) return {};
    const rng = new DeterministicRng(
      `city_event|${worldDef.normalized_seed || "48291"}|d=${day}`,
      worldDef.generator_version || "4.0.0"
    );
    return { ...events[rng.nextInt(events.length)] };
  }

  static composeProceduralVisitor(worldDef, grammar, ingredientsById, day, slotIdx, seenIds = {}) {
    const personas = grammar?.personas || [];
    const districts = grammar?.districts || [];
    const scenarios = grammar?.scenarios || [];
    if (personas.length === 0 || districts.length === 0 || scenarios.length === 0) return null;

    const rng = new DeterministicRng(
      `proc_quest|${worldDef.normalized_seed || "48291"}|d=${day}|s=${slotIdx}`,
      worldDef.generator_version || "4.0.0"
    );

    for (let attempt = 0; attempt < 28; attempt++) {
      const persona = personas[rng.nextInt(personas.length)];
      const district = districts[rng.nextInt(districts.length)];
      const scenario = scenarios[rng.nextInt(scenarios.length)];
      const baseVis = QuestComposer._assembleBaseVisitor(persona, district, scenario, day);
      const constrained = QuestComposer._attachVerifiedConstraint(
        worldDef,
        ingredientsById,
        baseVis,
        rng,
        day,
        seenIds
      );
      if (constrained) return constrained;
    }
    return null;
  }

  static hasValidRecipe(worldDef, ingredientsById, visitor, maxStepsCap = 4, needLowHeat = false) {
    return (
      CombinationSolver.findRecipesForVisitor(
        worldDef,
        ingredientsById,
        visitor,
        maxStepsCap,
        1,
        needLowHeat
      ).length > 0
    );
  }

  static _assembleBaseVisitor(persona, district, scenario, day) {
    const locRu = String(district.loc_ru || "");
    const locEn = String(district.loc_en || "");
    const symRu = String(scenario.symptom_ru || "").replace("{in_loc}", String(district.in_ru || ""));
    const symEn = String(scenario.symptom_en || "").replace("{in_loc}", String(district.in_en || ""));
    const bpay = Number(scenario.base_pay || 21) + Math.min(6, day - 1);
    const tpay = Number(scenario.twist_pay || 36) + Math.min(8, day);

    return {
      id: `pq_${persona.id}_${district.id}_${scenario.id}`,
      is_procedural: true,
      day_min: 1,
      task_type: "brew_order",
      portrait: String(persona.portrait || "🧪"),
      name_ru: `${persona.name_ru} · ${locRu}`,
      name_en: `${persona.name_en} · ${locEn}`,
      quote_ru: `«${symRu} ${scenario.ask_ru}»`,
      quote_en: `"${symEn} ${scenario.ask_en}"`,
      hint_ru: String(scenario.hint_ru || ""),
      hint_en: String(scenario.hint_en || ""),
      wanted: (scenario.wanted || []).slice(),
      taboo: (scenario.taboo || []).slice(),
      base_pay: bpay,
      clean: {
        pay: bpay,
        rep: 6,
        suspicion: 0,
        reply_ru: String(scenario.clean_ru || ""),
        reply_en: String(scenario.clean_en || ""),
        news_ru: String(scenario.news_ru || "").replace("{loc}", locRu),
        news_en: String(scenario.news_en || "").replace("{loc}", locEn),
      },
      tainted: {
        pay: 6,
        rep: -11,
        suspicion: 12,
        reply_ru: "«Тьфу, в склянке полно мутной примеси! Получишь лишь гроши за брак!»",
        reply_en: '"Pah, full of murky side-effects! Pennies is all you get for tainted brew!"',
        news_ru: `ЖАЛОБЫ (${locRu}): Горожане недовольны грязным осадком в зельях из переулка.`,
        news_en: `COMPLAINTS (${locEn}): Locals grumble over murky impurities in alley potions.`,
      },
      twist: {
        required: (scenario.twist_req || []).slice(),
        pay: tpay,
        rep: Number(scenario.twist_suspicion || 0) <= 0 ? 8 : 2,
        suspicion: Number(scenario.twist_suspicion || 0),
        reply_ru: String(scenario.twist_ru || ""),
        reply_en: String(scenario.twist_en || ""),
        news_ru: String(scenario.news_ru || "").replace("{loc}", locRu),
        news_en: String(scenario.news_en || "").replace("{loc}", locEn),
      },
      refuse: {
        rep: -3,
        suspicion: 0,
        reply_ru: "«Жаль! Пойду искать другую лавку до темноты…»",
        reply_en: "\"Pity! I'll look for another shop before nightfall...\"",
      },
    };
  }

  static _attachVerifiedConstraint(worldDef, ingredientsById, baseVis, rng, day, seenIds) {
    const maxMode = day >= 3 ? 7 : 5;
    const startMode = rng.nextInt(maxMode + 1);
    for (let offset = 0; offset <= maxMode; offset++) {
      const mode = (startMode + offset) % (maxMode + 1);
      const cand = QuestComposer._applyModeVariant(baseVis, mode, rng);
      if (seenIds[cand.id]) continue;
      if (QuestComposer.hasValidRecipe(worldDef, ingredientsById, cand, 4)) {
        return cand;
      }
    }
    return null;
  }

  static _applyModeVariant(baseVis, mode, rng) {
    const v = JSON.parse(JSON.stringify(baseVis));
    const baseId = v.id;
    if (mode === 1) {
      v.id = `${baseId}_p1`;
      v.task_type = "exact_formula";
      v.max_extra_properties = 1;
      v.clean.pay += 5;
    } else if (mode === 2) {
      v.id = `${baseId}_p0`;
      v.task_type = "exact_formula";
      v.max_extra_properties = 0;
      v.clean.pay += 9;
    } else if (mode === 3) {
      v.id = `${baseId}_s3`;
      v.task_type = "step_limit";
      v.max_steps = 3;
      v.clean.pay += 5;
    } else if (mode === 4) {
      v.id = `${baseId}_s2`;
      v.task_type = "step_limit";
      v.max_steps = 2;
      v.clean.pay += 9;
    } else if (mode === 5) {
      const banId = BAN_CANDIDATES[rng.nextInt(BAN_CANDIDATES.length)];
      v.id = `${baseId}_no_${banId}`;
      v.task_type = "forbidden_ingredient";
      v.banned_ingredients = [banId];
      v.clean.pay += 8;
    } else if (mode === 6) {
      v.id = `${baseId}_occ`;
      v.task_type = "relic_assay";
      v.requires_occult = true;
      v.clean.pay += 12;
    } else if (mode === 7) {
      v.id = `${baseId}_pot2`;
      v.task_type = "potency_order";
      v.requires_potency = true;
      v.clean.pay += 11;
    } else {
      v.id = `${baseId}_std`;
    }
    return v;
  }
}

export class ForensicGenerator {
  static generateDailyCase(
    worldDef,
    grammar,
    ingredientsList,
    ingredientsById,
    day,
    maxAttempts = 2
  ) {
    const scenes = grammar?.forensic_scenes || [];
    const districts = grammar?.districts || [];
    if (scenes.length === 0 || districts.length === 0) return null;

    const rng = new DeterministicRng(
      `forensic|${worldDef.normalized_seed || "48291"}|d=${day}`,
      worldDef.generator_version || "4.0.0"
    );
    const targetSteps = day <= 2 ? 2 : 3;
    const sim = ForensicGenerator._pickCulpritSimulation(
      worldDef,
      ingredientsList,
      ingredientsById,
      rng,
      targetSteps,
      day >= 5
    );
    if (!sim) return null;

    const scene = scenes[rng.nextInt(scenes.length)];
    const district = districts[rng.nextInt(districts.length)];
    const seq = sim.seq;
    const baseMeta = ingredientsById[seq[0]] || {};
    const lastMeta = ingredientsById[seq[seq.length - 1]] || {};

    return {
      id: `case_d${day}_${scene.id}`,
      day,
      title_ru: `${scene.title_ru} (${district.loc_ru})`,
      title_en: `${scene.title_en} (${district.loc_en})`,
      scene_ru: String(scene.scene_ru || "").replace("{in_loc}", String(district.in_ru || "")),
      scene_en: String(scene.scene_en || "").replace("{in_loc}", String(district.in_en || "")),
      residue_props: sim.props.slice(),
      step_count: seq.length,
      instability: sim.instab,
      reactions_count: sim.reactions,
      culprit_seq: seq.slice(),
      clue_ru: `След основы на донце: «${baseMeta.name_ru || seq[0]}» (${baseMeta.icon || "💧"}).`,
      clue_en: `Base trace on flask bottom: '${baseMeta.name_en || seq[0]}' (${baseMeta.icon || "💧"}).`,
      extra_clue_revealed: false,
      extra_clue_ru: `Химический соскоб (🔍): завершающий реагент — «${lastMeta.name_ru || seq[seq.length - 1]}»!`,
      extra_clue_en: `Deep swab (🔍): the final reagent poured was '${lastMeta.name_en || seq[seq.length - 1]}'!`,
      reward_gold: 26 + seq.length * 4,
      suspicion_relief: 15,
      attempts_left: maxAttempts,
      solved: false,
      failed: false,
      last_diff_ru: "",
      last_diff_en: "",
    };
  }

  static evaluateReconstruction(caseData, potProps, potIngredients, potInstability, propertiesById) {
    const expProps = StateCanonicalizer.canonicalize(caseData.residue_props || []);
    const actProps = StateCanonicalizer.canonicalize(potProps || []);
    const expSteps = Number(caseData.step_count || 2);
    const expInstab = Number(caseData.instability || 0);

    const sameSteps = potIngredients.length === expSteps;
    const sameProps =
      actProps.length === expProps.length && actProps.every((p, idx) => p === expProps[idx]);
    const sameInstab = potInstability === expInstab;

    if (sameSteps && sameProps && sameInstab) {
      const exactOrder =
        potIngredients.length === caseData.culprit_seq.length &&
        potIngredients.every((id, idx) => id === caseData.culprit_seq[idx]);
      return {
        matched: true,
        exact_order: exactOrder,
        bonus_gold: exactOrder ? 8 : 0,
        diff_ru: "Полное совпадение осадка, числа склянок и теплового следа!",
        diff_en: "Exact match of residue properties, flask count, and instability trace!",
      };
    }

    const ruParts = [];
    const enParts = [];
    if (!sameSteps) {
      ruParts.push(`вливаний ${potIngredients.length} вместо ${expSteps}`);
      enParts.push(`${potIngredients.length} pours instead of ${expSteps}`);
    }
    if (!sameInstab) {
      ruParts.push(`след нагрева ${potInstability}⚡ вместо ${expInstab}⚡`);
      enParts.push(`heat trace ${potInstability}⚡ vs ${expInstab}⚡`);
    }
    for (const ep of expProps) {
      if (!actProps.includes(ep)) {
        const pr = propertiesById?.[ep] || {};
        ruParts.push(`нет свойства «${pr.name_ru || ep}»`);
        enParts.push(`missing '${pr.name_en || ep}'`);
      }
    }
    for (const ap of actProps) {
      if (!expProps.includes(ap)) {
        const pr = propertiesById?.[ap] || {};
        ruParts.push(`лишний след «${pr.name_ru || ap}»`);
        enParts.push(`extra trace '${pr.name_en || ap}'`);
      }
    }
    return {
      matched: false,
      exact_order: false,
      bonus_gold: 0,
      diff_ru: `Реконструкция не сошлась: ${ruParts.join("; ")}.`,
      diff_en: `Reconstruction mismatch: ${enParts.join("; ")}.`,
    };
  }

  static _pickCulpritSimulation(
    worldDef,
    ingredientsList,
    ingredientsById,
    rng,
    targetSteps,
    allowOccult
  ) {
    const bases = [];
    const reagents = [];
    for (const ing of ingredientsList) {
      if (ing.is_occult && !allowOccult) continue;
      if (ing.is_base) bases.push(ing.id);
      else reagents.push(ing.id);
    }
    for (let t = 0; t < 56; t++) {
      const seq = [bases[rng.nextInt(bases.length)]];
      for (let s = 1; s < targetSteps; s++) {
        seq.push(reagents[rng.nextInt(reagents.length)]);
      }
      const sim = ForensicGenerator._simulateSequence(seq, ingredientsById, worldDef);
      if (sim) return sim;
    }
    return null;
  }

  static _simulateSequence(seq, ingredientsById, worldDef) {
    const firstMeta = ingredientsById[seq[0]] || {};
    const sProps = (firstMeta.properties || []).slice();
    if (firstMeta.is_occult) {
      sProps.push(worldDef.occult_secrets?.[seq[0]]?.solo_property || "glow");
    }
    let state = MixtureState.fromProperties(sProps, 0);
    let instab = Math.max(0, Number(firstMeta.volatile || 0));
    if (instab >= 3) return null;
    let reactions = 0;

    for (let i = 1; i < seq.length; i++) {
      const sid = seq[i];
      const meta = ingredientsById[sid] || {};
      const stepRes = ReactionRuleEngine.applyStep(state, sid, ingredientsById, worldDef.rules, 6);
      if (!stepRes.ok) return null;
      let nextSt = stepRes.state;
      if (meta.is_occult && stepRes.transitions.length === 0) {
        nextSt = MixtureState.fromProperties(
          nextSt.properties.concat([worldDef.occult_secrets?.[sid]?.solo_property || "glow"]),
          nextSt.operationCount
        );
      }
      reactions += stepRes.transitions.length;
      let volD = Number(meta.volatile || 0);
      if (nextSt.hasProperty("blaze") && !state.hasProperty("blaze")) volD += 1;
      instab = Math.max(0, instab + volD);
      if (instab >= 3) return null;
      state = nextSt;
    }
    if (reactions < 1 || state.properties.length === 0) return null;
    return { seq, props: state.properties.slice(), instab, reactions };
  }
}

export class NemesisArc {
  static BASES = ["spring_water", "rock_oil", "grape_spirit", "vitriol", "wild_honey"];
  static RELICS = ["mandrake_root", "basilisk_tear", "star_resin", "phoenix_ash"];

  static rollNemesisState(worldDef, grammar, ingredientsById) {
    const profiles = grammar?.nemesis_profiles || [];
    const districts = grammar?.districts || [];
    if (profiles.length === 0 || districts.length === 0) return {};

    const seedStr = String(worldDef.normalized_seed || "48291");
    const rng = new DeterministicRng(
      `nemesis|${seedStr}`,
      String(worldDef.generator_version || "4.0.0")
    );
    const prof = profiles[rng.nextInt(profiles.length)];
    const dist = districts[rng.nextInt(districts.length)];
    const sigBase = NemesisArc.BASES[rng.nextInt(NemesisArc.BASES.length)];
    const sigRelic = NemesisArc.RELICS[rng.nextInt(NemesisArc.RELICS.length)];
    const bMeta = ingredientsById[sigBase] || {};
    const rMeta = ingredientsById[sigRelic] || {};
    const locRu = String(dist.loc_ru || "");
    const locEn = String(dist.loc_en || "");

    return {
      id: String(prof.id || "nem_phantom"),
      portrait: String(prof.portrait || "🎭"),
      alias_ru: String(prof.alias_ru || "Фантом"),
      alias_en: String(prof.alias_en || "The Phantom"),
      cover_name_ru: String(prof.cover_name_ru || "Незнакомец"),
      cover_name_en: String(prof.cover_name_en || "Stranger"),
      sig_base: sigBase,
      sig_relic: sigRelic,
      hideout_ru: locRu,
      hideout_en: locEn,
      clues_found: 0,
      confronted: false,
      unmasked: false,
      colluded: false,
      wanted: (prof.wanted || ["corrosion"]).slice(),
      quote_ru: String(prof.quote_ru || ""),
      quote_en: String(prof.quote_en || ""),
      hint_ru: String(prof.hint_ru || ""),
      hint_en: String(prof.hint_en || ""),
      clue_1_ru: `Почерк №1: во всех инцидентах Фантом берёт за основу «${bMeta.name_ru || sigBase}».`,
      clue_1_en: `Calling Card #1: The Phantom favors '${bMeta.name_en || sigBase}' as a base.`,
      clue_2_ru: `Почерк №2: следы обуви ведут в тайное логово — ${locRu}.`,
      clue_2_en: `Calling Card #2: Tracks lead back to a hideout in ${locEn}.`,
      clue_3_ru: `Почерк №3: это «${prof.alias_ru || ""}»! Любимая реликвия — «${rMeta.name_ru || sigRelic}». На 6–7 день жди визита в лавку!`,
      clue_3_en: `Calling Card #3: Identity confirmed — '${prof.alias_en || ""}' (uses '${rMeta.name_en || sigRelic}'). Expect a visit on Day 6–7!`,
    };
  }

  static buildNemesisVisitor(nem) {
    const aliasRu = String(nem.alias_ru || "Фантом");
    const aliasEn = String(nem.alias_en || "The Phantom");
    const known = Number(nem.clues_found || 0) >= 2;
    return {
      id: `boss_${nem.id || "phantom"}`,
      is_nemesis: true,
      archetype: "nemesis",
      day_min: 6,
      task_type: "nemesis_showdown",
      portrait: String(nem.portrait || "🎭"),
      name_ru: known ? `${aliasRu} (Тень!)` : String(nem.cover_name_ru || ""),
      name_en: known ? `${aliasEn} (Phantom!)` : String(nem.cover_name_en || ""),
      quote_ru: String(nem.quote_ru || ""),
      quote_en: String(nem.quote_en || ""),
      hint_ru: String(nem.hint_ru || ""),
      hint_en: String(nem.hint_en || ""),
      wanted: (nem.wanted || ["corrosion"]).slice(),
      taboo: ["smoke"],
      base_pay: 48,
      clean: {
        pay: 48,
        rep: -4,
        suspicion: 20,
        reply_ru:
          "«Значит, мы заодно, коллега… Держи полновесное золото и молчи о нашей встрече!»",
        reply_en:
          "\"So we're partners in crime, colleague... Keep the gold and hold your tongue!\"",
        news_ru: `СЕНСАЦИЯ: Серийный отравитель «${aliasRu}» провернул последнее дело и скрылся из города!`,
        news_en: `SENSATION: Serial alchemist '${aliasEn}' pulled off one final job and vanished!`,
      },
      tainted: {
        pay: 10,
        rep: -14,
        suspicion: 18,
        reply_ru: "«Жалкая стряпня! Неудивительно, что ты прозябаешь в переулке.»",
        reply_en: '"Pathetic swill! No wonder you rot in a back alley."',
        news_ru: "СЛУХИ: Таинственный заказчик устроил разнос в лавке Верескового переулка.",
        news_en: "RUMOR: A mysterious patron mocked the Heather Alley apothecary.",
      },
      twist: {
        required: ["truth"],
        alt_required: ["lethargy"],
        pay: 65,
        rep: 25,
        suspicion: -40,
        gift_ingredient: "phoenix_ash",
        reply_ru:
          "«Что… язык не слушается… Караул?! Проклятье, ты вычислил меня по осколкам!!»",
        reply_en: '"Wait... my limbs... The Watch?! Curse you — you traced my shards!!"',
        news_ru: `ТРИУМФ СЫСКА: Неуловимый «${aliasRu}» схвачен с поличным прямо у окна алхимика Верескового переулка!`,
        news_en: `TRIUMPH: Notorious '${aliasEn}' was trapped red-handed at the Heather Alley apothecary!`,
      },
      refuse: {
        rep: -2,
        suspicion: 4,
        reply_ru: "«Осторожничаешь? Что ж, прощай, сыщик…»",
        reply_en: '"Playing it safe? Farewell then, detective..."',
      },
    };
  }

  static defaultFactions() {
    return { guild: 50, watch: 50, syndicate: 50 };
  }

  static applyVisitorFactions(factions, vis, res) {
    const clamp = (v) => Math.max(0, Math.min(100, v));
    const outc = String(res.outcome || "");
    const susD = Number(res.suspicion_delta || 0);
    if (vis.is_nemesis) {
      if (outc === "twist") {
        factions.watch = clamp(Number(factions.watch ?? 50) + 25);
        factions.guild = clamp(Number(factions.guild ?? 50) + 15);
        factions.syndicate = clamp(Number(factions.syndicate ?? 50) - 12);
      } else if (outc === "clean") {
        factions.syndicate = clamp(Number(factions.syndicate ?? 50) + 20);
        factions.watch = clamp(Number(factions.watch ?? 50) - 14);
      }
      return;
    }
    if (outc === "clean") {
      factions.guild = clamp(Number(factions.guild ?? 50) + 5);
      factions.watch = clamp(Number(factions.watch ?? 50) + 2);
    } else if (outc === "twist") {
      if (susD > 0) {
        factions.syndicate = clamp(Number(factions.syndicate ?? 50) + 8);
        factions.watch = clamp(Number(factions.watch ?? 50) - 4);
      } else {
        factions.guild = clamp(Number(factions.guild ?? 50) + 7);
        factions.watch = clamp(Number(factions.watch ?? 50) + 4);
      }
    } else if (outc === "wrong" || outc === "tainted") {
      factions.guild = clamp(Number(factions.guild ?? 50) - 9);
    }
  }

  static resolveExpedition(worldDef, ingredientsList, day, kind) {
    const rng = new DeterministicRng(
      `exped|${worldDef.normalized_seed || "48291"}|d=${day}|${kind}`,
      String(worldDef.generator_version || "4.0.0")
    );
    const mundane = [];
    const occult = [];
    for (const ing of ingredientsList) {
      if (ing.is_occult) occult.push(ing.id);
      else mundane.push(ing.id);
    }
    if (kind === "exp_marsh") {
      return {
        ok: true,
        cost: 6,
        suspicion_delta: 0,
        clue_add: 0,
        loot: [
          mundane[rng.nextInt(mundane.length)],
          mundane[rng.nextInt(mundane.length)],
          mundane[rng.nextInt(mundane.length)],
        ],
      };
    }
    if (kind === "exp_mine") {
      return {
        ok: true,
        cost: 9,
        suspicion_delta: 6,
        clue_add: 0,
        loot: [
          mundane[rng.nextInt(mundane.length)],
          mundane[rng.nextInt(mundane.length)],
          occult[rng.nextInt(occult.length)],
        ],
      };
    }
    if (kind === "exp_tail") {
      return {
        ok: true,
        cost: 10,
        suspicion_delta: -8,
        clue_add: 1,
        loot: [mundane[rng.nextInt(mundane.length)]],
      };
    }
    return { ok: false, error: "unknown_expedition" };
  }

  static rollSlagReagent(worldDef, ingredientsList, day, questsServed) {
    const pool = ingredientsList.filter((ing) => !ing.is_base).map((ing) => ing.id);
    if (pool.length === 0) return "";
    const rng = new DeterministicRng(
      `slag|${worldDef.normalized_seed || "48291"}|d=${day}|q=${questsServed}`,
      String(worldDef.generator_version || "4.0.0")
    );
    return pool[rng.nextInt(pool.length)];
  }

  static computeNextPotency(prevPotency, prevProps, nextProps, ingMeta, transitions) {
    const reinforced = new Set();
    for (const ip of ingMeta.properties || []) {
      if (prevProps.includes(String(ip))) reinforced.add(String(ip));
    }
    for (const tr of transitions || []) {
      const outP = String(tr.output_property || "");
      if (prevProps.includes(outP)) reinforced.add(outP);
    }
    const nextPot = {};
    for (const p of nextProps) {
      const prevLv = Number(prevPotency[p] || 1);
      nextPot[p] = prevLv >= 2 || reinforced.has(p) ? 2 : 1;
    }
    return nextPot;
  }
}

