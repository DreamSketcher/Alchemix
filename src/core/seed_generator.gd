class_name SeedGenerator
extends RefCounted
## Deterministic Seed-based procedural world generator for Alchemix.
## Generates Common, Rare, and Hidden reaction rules and verifies reachability.


static func compute_world_hash(
	normalized_seed: String,
	generator_version: String,
	ruleset_version: String,
	sorted_rules: Array
) -> String:
	var parts: PackedStringArray = PackedStringArray()
	parts.append("seed=" + normalized_seed)
	parts.append("gen=" + generator_version)
	parts.append("rules_ver=" + ruleset_version)
	for r in sorted_rules:
		var line: String = "%s+%s(%s)->%s[%s]" % [
			str(r.get("input_property", "")),
			str(r.get("reagent", "")),
			str(r.get("required_property", "")),
			str(r.get("output_property", "")),
			str(r.get("category", "common")),
		]
		parts.append(line)
	return DeterministicRng.hash_hex_128(";".join(parts))


static func sort_rules_canonically(rules: Array) -> Array:
	var copy: Array = rules.duplicate(true)
	copy.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var ka: String = str(a.get("input_property", "")) + "::" + str(a.get("reagent", ""))
		var kb: String = str(b.get("input_property", "")) + "::" + str(b.get("reagent", ""))
		return ka < kb
	)
	return copy


static func generate_world(
	raw_seed: Variant,
	generator_version: String,
	properties_list: Array,
	ingredients_list: Array,
	world_config: Dictionary = {},
	balance_config: Dictionary = {}
) -> Dictionary:
	var max_seed_len: int = int(world_config.get("max_seed_length", 128))
	var normalized_seed: String = DeterministicRng.normalize_seed(raw_seed, max_seed_len)
	var gen_ver: String = generator_version.strip_edges()
	if gen_ver.is_empty():
		gen_ver = str(world_config.get("generator_version", "1.0.0"))
	var ruleset_ver: String = str(world_config.get("ruleset_version", "1.0.0"))
	var max_props: int = int(world_config.get("max_mixture_properties", 8))

	var gen_bal: Dictionary = balance_config.get("generator", {})
	var common_target: int = int(gen_bal.get("common_rule_target", 36))
	var rare_target: int = int(gen_bal.get("rare_rule_target", 18))
	var hidden_target: int = int(gen_bal.get("hidden_rule_target", 7))

	var rng: DeterministicRng = DeterministicRng.new(normalized_seed, gen_ver)

	# Bucket properties deterministically by tier (0..3) sorted by ID first.
	var props_sorted: Array = properties_list.duplicate(true)
	props_sorted.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return str(a.get("id", "")) < str(b.get("id", ""))
	)

	var tier_props: Dictionary = {0: [], 1: [], 2: [], 3: []}
	var properties_by_id: Dictionary = {}
	for p in props_sorted:
		var pid: String = str(p.get("id", ""))
		properties_by_id[pid] = p
		var t: int = clampi(int(p.get("tier", 0)), 0, 3)
		tier_props[t].append(pid)

	# Sort ingredients deterministically by ID and separate base vs all reagents.
	var ings_sorted: Array = ingredients_list.duplicate(true)
	ings_sorted.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return str(a.get("id", "")) < str(b.get("id", ""))
	)

	var all_reagents: Array[String] = []
	var base_ids: Array[String] = []
	var ingredients_by_id: Dictionary = {}
	for ing in ings_sorted:
		var iid: String = str(ing.get("id", ""))
		ingredients_by_id[iid] = ing
		all_reagents.append(iid)
		if bool(ing.get("is_base", false)):
			base_ids.append(iid)
	if base_ids.is_empty():
		base_ids = all_reagents.duplicate()

	var used_pairs: Dictionary = {}
	var rules: Array = []

	# 1. Constructive Backbone: guarantee every Tier-1 property is producible from a Base substance + Reagent.
	var shuffled_t1: Array = rng.shuffle_copy(tier_props[1])
	var shuffled_bases: Array = rng.shuffle_copy(base_ids)
	var t1_recipes: Array = []

	for idx in range(shuffled_t1.size()):
		var out_t1: String = str(shuffled_t1[idx])
		var chosen_base: String = str(shuffled_bases[idx % shuffled_bases.size()])
		var base_props: Array = StateCanonicalizer.canonicalize(
			ingredients_by_id[chosen_base].get("properties", [])
		)
		var shuffled_bp: Array = rng.shuffle_copy(base_props)
		var shuffled_reag: Array = rng.shuffle_copy(all_reagents)
		var placed: bool = false
		for in_p in shuffled_bp:
			for reag in shuffled_reag:
				if str(reag) == chosen_base:
					continue
				var pair_k: String = str(in_p) + "::" + str(reag)
				if not used_pairs.has(pair_k) and str(in_p) != out_t1:
					used_pairs[pair_k] = true
					rules.append({
						"input_property": str(in_p),
						"reagent": str(reag),
						"output_property": out_t1,
						"category": "common",
					})
					t1_recipes.append({"base": chosen_base, "reagent": str(reag), "target": out_t1})
					placed = true
					break
			if placed:
				break

	# 2. Constructive Backbone: guarantee every Tier-2 (rare) property is producible from a Tier-1 property + Reagent.
	var shuffled_t2: Array = rng.shuffle_copy(tier_props[2])
	var t2_recipes: Array = []

	for idx in range(shuffled_t2.size()):
		var out_t2: String = str(shuffled_t2[idx])
		var src_info: Dictionary = t1_recipes[idx % t1_recipes.size()]
		var in_t1: String = str(src_info["target"])
		var shuffled_reag: Array = rng.shuffle_copy(all_reagents)
		for reag in shuffled_reag:
			var pair_k: String = in_t1 + "::" + str(reag)
			if not used_pairs.has(pair_k) and in_t1 != out_t2:
				used_pairs[pair_k] = true
				rules.append({
					"input_property": in_t1,
					"reagent": str(reag),
					"output_property": out_t2,
					"category": "rare",
				})
				t2_recipes.append({
					"base": src_info["base"],
					"step1": src_info["reagent"],
					"step2": str(reag),
					"target": out_t2,
				})
				break

	# 3. Fill remaining Common rules (Tier 0 -> Tier 1 or Tier 0 cross-transmutations) & prevent dead ends.
	var common_candidates_in: Array = []
	common_candidates_in.append_array(tier_props[0])
	common_candidates_in.append_array(tier_props[1])
	var common_outputs: Array = []
	common_outputs.append_array(tier_props[1])
	common_outputs.append_array(tier_props[0])

	var common_count: int = _count_category(rules, "common")
	var common_pool: Array = _build_pair_pool(rng, common_candidates_in, all_reagents)
	for pair_item in common_pool:
		if common_count >= common_target:
			break
		var in_p: String = pair_item[0]
		var reag: String = pair_item[1]
		var pair_k: String = in_p + "::" + reag
		if used_pairs.has(pair_k):
			continue
		var reag_props: Array = ingredients_by_id[reag].get("properties", [])
		var out_choices: Array = rng.shuffle_copy(common_outputs)
		for cand_out in out_choices:
			var out_s: String = str(cand_out)
			if out_s != in_p and not reag_props.has(out_s):
				used_pairs[pair_k] = true
				rules.append({
					"input_property": in_p,
					"reagent": reag,
					"output_property": out_s,
					"category": "common",
				})
				common_count += 1
				break

	# 4. Fill remaining Rare rules (Tier 1 / Tier 2 -> Tier 2 / Tier 1, ensuring Tier 2 is never a dead end).
	# First give every Tier 2 property at least one outgoing rare transformation so no Tier 2 is a dead end.
	for t2_prop in rng.shuffle_copy(tier_props[2]):
		var reag_list: Array = rng.shuffle_copy(all_reagents)
		var out_list: Array = rng.shuffle_copy(tier_props[2] + tier_props[1])
		var added_outgoing: bool = false
		for reag in reag_list:
			var pair_k: String = str(t2_prop) + "::" + str(reag)
			if used_pairs.has(pair_k):
				continue
			for cand_out in out_list:
				if str(cand_out) != str(t2_prop):
					used_pairs[pair_k] = true
					rules.append({
						"input_property": str(t2_prop),
						"reagent": str(reag),
						"output_property": str(cand_out),
						"category": "rare",
					})
					added_outgoing = true
					break
			if added_outgoing:
				break

	var rare_count: int = _count_category(rules, "rare")
	var rare_pool: Array = _build_pair_pool(rng, tier_props[1] + tier_props[2], all_reagents)
	for pair_item in rare_pool:
		if rare_count >= rare_target:
			break
		var in_p: String = pair_item[0]
		var reag: String = pair_item[1]
		var pair_k: String = in_p + "::" + reag
		if used_pairs.has(pair_k):
			continue
		var out_choices: Array = rng.shuffle_copy(tier_props[2])
		for cand_out in out_choices:
			if str(cand_out) != in_p:
				used_pairs[pair_k] = true
				rules.append({
					"input_property": in_p,
					"reagent": reag,
					"output_property": str(cand_out),
					"category": "rare",
				})
				rare_count += 1
				break

	# 5. Construct Hidden rules (conditional on a co-occurring `required_property` catalyst in reachable states!).
	# Simulate current 1-step and 2-step mixtures from t1_recipes and t2_recipes so catalysts actually co-occur!
	var hidden_targets: Array = rng.shuffle_copy(tier_props[3])
	while hidden_targets.size() < hidden_target:
		var extra_pool: Array = rng.shuffle_copy(tier_props[3] + tier_props[2])
		for ep in extra_pool:
			hidden_targets.append(ep)
			if hidden_targets.size() >= hidden_target:
				break

	var sample_states: Array = []
	for rec2 in rng.shuffle_copy(t2_recipes):
		var sim2: Dictionary = RuleEngine.run_sequence(
			str(rec2["base"]),
			[str(rec2["step1"]), str(rec2["step2"])],
			ingredients_by_id,
			rules,
			max_props
		)
		if bool(sim2.get("ok", false)):
			sample_states.append(sim2["final_state"].properties)
	for rec1 in rng.shuffle_copy(t1_recipes):
		var sim1: Dictionary = RuleEngine.run_sequence(
			str(rec1["base"]), [str(rec1["reagent"])], ingredients_by_id, rules, max_props
		)
		if bool(sim1.get("ok", false)):
			sample_states.append(sim1["final_state"].properties)

	var hidden_placed: int = 0
	for h_idx in range(hidden_targets.size()):
		if hidden_placed >= hidden_target or sample_states.is_empty():
			break
		var out_hidden: String = str(hidden_targets[h_idx])
		var placed_h: bool = false
		for s_offset in range(sample_states.size()):
			var st_props: Array = sample_states[(h_idx + s_offset) % sample_states.size()]
			if st_props.size() < 2 or st_props.size() >= max_props:
				continue
			# Prefer derived (tier >= 1) property as input_property and another property in state as catalyst.
			var derived_in_state: Array = []
			var other_in_state: Array = []
			for sp in st_props:
				var ptier: int = int(properties_by_id[str(sp)].get("tier", 0))
				if ptier >= 1 and str(sp) != out_hidden:
					derived_in_state.append(str(sp))
				other_in_state.append(str(sp))
			if derived_in_state.is_empty():
				continue
			var shuf_in: Array = rng.shuffle_copy(derived_in_state)
			var shuf_cat: Array = rng.shuffle_copy(other_in_state)
			var shuf_reag: Array = rng.shuffle_copy(all_reagents)
			for in_p in shuf_in:
				for cat_p in shuf_cat:
					if str(cat_p) == str(in_p) or str(cat_p) == out_hidden:
						continue
					for reag in shuf_reag:
						var pair_k: String = str(in_p) + "::" + str(reag)
						if used_pairs.has(pair_k):
							continue
						# Verify adding `reag` to `st_props` will not exceed max_props.
						var test_rule: Dictionary = {
							"input_property": str(in_p),
							"reagent": str(reag),
							"output_property": out_hidden,
							"category": "hidden",
							"required_property": str(cat_p),
						}
						var trial_rules: Array = rules.duplicate()
						trial_rules.append(test_rule)
						var step_check: Dictionary = RuleEngine.apply_ingredient(
							MixtureState.from_properties(st_props, 2),
							str(reag),
							ingredients_by_id,
							trial_rules,
							max_props
						)
						if bool(step_check.get("ok", false)) and step_check["state"].has_property(out_hidden):
							used_pairs[pair_k] = true
							rules.append(test_rule)
							hidden_placed += 1
							placed_h = true
							break
					if placed_h:
						break
				if placed_h:
					break
			if placed_h:
				break

	var canonical_rules: Array = sort_rules_canonically(rules)
	var world_hash: String = compute_world_hash(
		normalized_seed, gen_ver, ruleset_ver, canonical_rules
	)

	var world_def: Dictionary = {
		"seed": str(raw_seed) if raw_seed != null and not str(raw_seed).strip_edges().is_empty() else normalized_seed,
		"normalized_seed": normalized_seed,
		"generator_version": gen_ver,
		"ruleset_version": ruleset_ver,
		"world_hash": world_hash,
		"rules": canonical_rules,
	}

	# Step 6: Validate and deterministically bridge any unreachable property if needed.
	var val_cfg: Dictionary = gen_bal.duplicate()
	val_cfg["max_mixture_properties"] = max_props
	var validation: Dictionary = WorldValidator.validate_world(
		world_def, properties_by_id, ingredients_by_id, base_ids, val_cfg
	)
	if not bool(validation.get("valid", false)):
		world_def = _deterministic_repair(
			world_def, rng, properties_by_id, ingredients_by_id, base_ids, used_pairs, max_props
		)

	return world_def


static func _count_category(rules: Array, category: String) -> int:
	var c: int = 0
	for r in rules:
		if str(r.get("category", "")) == category:
			c += 1
	return c


static func _build_pair_pool(
	rng: DeterministicRng, input_props: Array, reagents: Array
) -> Array:
	var pairs: Array = []
	var seen: Dictionary = {}
	for p in input_props:
		for r in reagents:
			var k: String = str(p) + "::" + str(r)
			if not seen.has(k):
				seen[k] = true
				pairs.append([str(p), str(r)])
	return rng.shuffle_copy(pairs)


static func _deterministic_repair(
	world_def: Dictionary,
	rng: DeterministicRng,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary,
	base_ids: Array[String],
	used_pairs: Dictionary,
	max_props: int
) -> Dictionary:
	var solver: CombinationSolver = CombinationSolver.new(2)
	var report: Dictionary = solver.explore_world(
		world_def,
		ingredients_by_id,
		base_ids,
		ingredients_by_id.keys(),
		{"max_depth": 2, "max_states": 2000, "max_properties": max_props, "use_cache": false}
	)
	var reachable: Array = report.get("reachable_properties", [])
	var rules: Array = world_def["rules"].duplicate(true)
	var all_reagents: Array = rng.shuffle_copy(ingredients_by_id.keys())

	var all_prop_ids: Array = properties_by_id.keys()
	all_prop_ids.sort()
	for pid in all_prop_ids:
		if reachable.has(pid):
			continue
		var ptier: int = int(properties_by_id[pid].get("tier", 1))
		var cat: String = "hidden" if ptier >= 3 else ("rare" if ptier == 2 else "common")
		var shuf_in: Array = rng.shuffle_copy(reachable)
		var bridged: bool = false
		for in_p in shuf_in:
			for reag in all_reagents:
				var pk: String = str(in_p) + "::" + str(reag)
				if not used_pairs.has(pk) and str(in_p) != str(pid):
					used_pairs[pk] = true
					rules.append({
						"input_property": str(in_p),
						"reagent": str(reag),
						"output_property": str(pid),
						"category": cat,
					})
					bridged = true
					break
			if bridged:
				break

	var canonical_rules: Array = sort_rules_canonically(rules)
	world_def["rules"] = canonical_rules
	world_def["world_hash"] = compute_world_hash(
		str(world_def["normalized_seed"]),
		str(world_def["generator_version"]),
		str(world_def["ruleset_version"]),
		canonical_rules
	)
	return world_def
