class_name SeedGenerator
extends RefCounted
## Deterministic Seed-based procedural world generator for Alchemix v0.2.
## Generates structured ReactionRules across all 4 mechanics:
## 1. `standard` — Direct property transformations
## 2. `order` — Asymmetric order-sensitive reaction pairs (e.g. A->B != B->A)
## 3. `catalyst` — Conditional stabilization/amplification with forbidden-property guards
## 4. `multistage` — Composite multi-property syntheses unlocking high-tier properties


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
	for raw_r in sorted_rules:
		var r: Dictionary = ReactionRuleEngine.normalize_rule(raw_r)
		var trig: Dictionary = r["trigger"]
		var eff_parts: PackedStringArray = PackedStringArray()
		for eff in r.get("effects", []):
			eff_parts.append(
				"%s:%s>%s%s"
				% [
					str(eff.get("type", "")),
					str(eff.get("from", "")),
					str(eff.get("to", "")),
					str(eff.get("property", "")),
				]
			)
		parts.append(
			"%s|%s|!%s=>%s[%s]"
			% [
				str(trig.get("reagent", "")),
				",".join(PackedStringArray(trig.get("required_properties", []))),
				",".join(PackedStringArray(trig.get("forbidden_properties", []))),
				",".join(eff_parts),
				str(r.get("category", "standard")),
			]
		)
	return DeterministicRng.hash_hex_128(";".join(parts))


static func sort_rules_canonically(rules: Array) -> Array:
	var normalized: Array = []
	for i in range(rules.size()):
		normalized.append(ReactionRuleEngine.normalize_rule(rules[i], i))
	normalized.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var ta: Dictionary = a["trigger"]
		var tb: Dictionary = b["trigger"]
		var ka: String = (
			str(ta.get("reagent", ""))
			+ "::"
			+ "|".join(PackedStringArray(ta.get("required_properties", [])))
		)
		var kb: String = (
			str(tb.get("reagent", ""))
			+ "::"
			+ "|".join(PackedStringArray(tb.get("required_properties", [])))
		)
		return ka < kb
	)
	for idx in range(normalized.size()):
		normalized[idx]["id"] = "reaction_%03d" % (idx + 1)
	return normalized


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
		gen_ver = str(world_config.get("generator_version", "2.0.0"))
	var ruleset_ver: String = str(world_config.get("ruleset_version", "2.0.0"))
	var max_props: int = int(world_config.get("max_mixture_properties", 8))

	var gen_bal: Dictionary = balance_config.get("generator", {})
	var standard_target: int = int(gen_bal.get("standard_rule_target", 44))
	var order_pair_target: int = int(gen_bal.get("order_pair_target", 6))
	var catalyst_target: int = int(gen_bal.get("catalyst_rule_target", 18))
	var multistage_target: int = int(gen_bal.get("multistage_rule_target", 14))

	var rng: DeterministicRng = DeterministicRng.new(normalized_seed, gen_ver)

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

	var ings_sorted: Array = ingredients_list.duplicate(true)
	ings_sorted.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return str(a.get("id", "")) < str(b.get("id", ""))
	)
	var all_reagents: Array[String] = []
	var base_ids: Array[String] = []
	var role_buckets: Dictionary = {
		"base": [],
		"reagent": [],
		"catalyst": [],
		"modifier": [],
		"rare_component": [],
	}
	var ingredients_by_id: Dictionary = {}
	for ing in ings_sorted:
		var iid: String = str(ing.get("id", ""))
		ingredients_by_id[iid] = ing
		all_reagents.append(iid)
		var rcat: String = str(ing.get("category", "reagent"))
		if role_buckets.has(rcat):
			role_buckets[rcat].append(iid)
		if bool(ing.get("is_base", false)):
			base_ids.append(iid)
	if base_ids.is_empty():
		base_ids = all_reagents.duplicate()

	var used_sigs: Dictionary = {}
	var rules: Array = []

	# 1. Order-Sensitive Reaction Pairs (`order`): A -> B yields out_ab, B -> A yields out_ba!
	var order_candidates: Array = rng.shuffle_copy(
		role_buckets["base"] + role_buckets["modifier"] + role_buckets["reagent"]
	)
	var order_outputs: Array = rng.shuffle_copy(tier_props[1] + tier_props[2])
	var pairs_built: int = 0
	var out_cursor: int = 0

	# Ensure classic thermal/phase order pair first using Seed-chosen outputs (e.g. steam vs smoke).
	for idx_a in range(order_candidates.size()):
		if pairs_built >= order_pair_target:
			break
		var ing_a: String = str(order_candidates[idx_a])
		var props_a: Array = ingredients_by_id[ing_a].get("properties", [])
		if props_a.is_empty():
			continue
		for idx_b in range(idx_a + 1, order_candidates.size()):
			if pairs_built >= order_pair_target:
				break
			var ing_b: String = str(order_candidates[idx_b])
			var props_b: Array = ingredients_by_id[ing_b].get("properties", [])
			if props_b.is_empty():
				continue
			var prop_from_a: String = str(props_a[0])
			var prop_from_b: String = str(props_b[0])
			if prop_from_a == prop_from_b or props_b.has(prop_from_a) or props_a.has(prop_from_b):
				continue

			var sig_ab: String = ing_b + "::" + prop_from_a
			var sig_ba: String = ing_a + "::" + prop_from_b
			if used_sigs.has(sig_ab) or used_sigs.has(sig_ba):
				continue

			var out_ab: String = str(order_outputs[out_cursor % order_outputs.size()])
			out_cursor += 1
			var out_ba: String = str(order_outputs[out_cursor % order_outputs.size()])
			out_cursor += 1
			if out_ab == out_ba or out_ab == prop_from_a or out_ba == prop_from_b:
				continue

			used_sigs[sig_ab] = true
			used_sigs[sig_ba] = true
			rules.append(_make_transform_rule(ing_b, [prop_from_a], [out_ba], prop_from_a, out_ab, "order", "uncommon"))
			rules.append(_make_transform_rule(ing_a, [prop_from_b], [out_ab], prop_from_b, out_ba, "order", "uncommon"))
			pairs_built += 1
			break

	# 2. Constructive Standard Backbone (`standard`): guarantee all Tier-1 properties reachable from Bases.
	var shuffled_t1: Array = rng.shuffle_copy(tier_props[1])
	var shuffled_bases: Array = rng.shuffle_copy(base_ids)
	var non_base_reagents: Array = rng.shuffle_copy(
		role_buckets["reagent"] + role_buckets["modifier"] + role_buckets["rare_component"]
	)
	if non_base_reagents.is_empty():
		non_base_reagents = rng.shuffle_copy(all_reagents)

	var t1_recipes: Array = []
	for i in range(shuffled_t1.size()):
		var target_t1: String = str(shuffled_t1[i])
		var chosen_base: String = str(shuffled_bases[i % shuffled_bases.size()])
		var b_props: Array = rng.shuffle_copy(ingredients_by_id[chosen_base].get("properties", []))
		var placed: bool = false
		for in_p in b_props:
			for reag in rng.shuffle_copy(non_base_reagents):
				var sig: String = str(reag) + "::" + str(in_p)
				if not used_sigs.has(sig) and str(in_p) != target_t1:
					used_sigs[sig] = true
					rules.append(
						_make_transform_rule(str(reag), [str(in_p)], [], str(in_p), target_t1, "standard", "common")
					)
					t1_recipes.append({"base": chosen_base, "step1": str(reag), "prop": target_t1})
					placed = true
					break
			if placed:
				break

	# Also add chemical cleansing rules (alkaline/neutrality reagents removing `acidic` or `instability`)!
	var cleansers: Array = rng.shuffle_copy(role_buckets["reagent"] + role_buckets["catalyst"])
	var hazards: Array = []
	for hz in ["acidic", "toxicity", "instability"]:
		if properties_by_id.has(hz):
			hazards.append(hz)
	for h_idx in range(hazards.size()):
		if cleansers.is_empty():
			break
		var hz_prop: String = str(hazards[h_idx])
		var cl_reag: String = str(cleansers[h_idx % cleansers.size()])
		var sig: String = cl_reag + "::" + hz_prop
		var safe_out: String = "neutrality" if properties_by_id.has("neutrality") else str(tier_props[0][0])
		if not used_sigs.has(sig) and hz_prop != safe_out:
			used_sigs[sig] = true
			rules.append(_make_transform_rule(cl_reag, [hz_prop], [], hz_prop, safe_out, "standard", "common"))

	# Fill remaining Standard rules
	var std_pool: Array = _build_single_sig_pool(
		rng, tier_props[0] + tier_props[1], all_reagents
	)
	var std_outputs: Array = tier_props[1] + tier_props[0]
	var std_count: int = _count_cat(rules, "standard")
	for item in std_pool:
		if std_count >= standard_target:
			break
		var in_p: String = item[0]
		var reag: String = item[1]
		var sig: String = reag + "::" + in_p
		if used_sigs.has(sig):
			continue
		var r_own: Array = ingredients_by_id[reag].get("properties", [])
		for cand_out in rng.shuffle_copy(std_outputs):
			if str(cand_out) != in_p and not r_own.has(str(cand_out)):
				used_sigs[sig] = true
				rules.append(
					_make_transform_rule(reag, [in_p], [], in_p, str(cand_out), "standard", "common")
				)
				std_count += 1
				break

	# 3. Catalyst Rules (`catalyst`): require 2 co-occurring properties + forbidden impurity guard!
	var cat_ings: Array = rng.shuffle_copy(role_buckets["catalyst"])
	if cat_ings.is_empty():
		cat_ings = rng.shuffle_copy(all_reagents)
	var cat_outputs: Array = rng.shuffle_copy(tier_props[2])
	var forbid_candidates: Array = []
	for fc in ["acidic", "toxicity", "corrosion", "brittleness"]:
		if properties_by_id.has(fc):
			forbid_candidates.append(fc)

	# Simulate 1-step reachable mixtures so catalyst multi-property triggers are genuinely reachable!
	var step1_states: Array = []
	for b_id in rng.shuffle_copy(base_ids):
		for r_id in rng.shuffle_copy(non_base_reagents).slice(0, 8):
			var sim: Dictionary = RuleEngine.run_sequence(b_id, [r_id], ingredients_by_id, rules, max_props)
			if bool(sim.get("ok", false)) and sim["final_state"].size() >= 2:
				step1_states.append({
					"base": b_id,
					"steps": [r_id],
					"props": sim["final_state"].properties.duplicate(),
				})

	var step2_states: Array = []
	var cat_built: int = 0
	for c_idx in range(maxi(catalyst_target, cat_outputs.size())):
		if cat_built >= catalyst_target or step1_states.is_empty():
			break
		var out_cat: String = str(cat_outputs[c_idx % cat_outputs.size()])
		var st_info: Dictionary = step1_states[(c_idx * 3) % step1_states.size()]
		var st_props: Array = st_info["props"]
		if st_props.size() < 2 or st_props.size() >= max_props:
			continue
		var shuf_st: Array = rng.shuffle_copy(st_props)
		var req_pair: Array[String] = StateCanonicalizer.canonicalize([shuf_st[0], shuf_st[1]])
		if req_pair.size() < 2 or req_pair.has(out_cat):
			continue

		var forb_list: Array[String] = []
		for f_cand in rng.shuffle_copy(forbid_candidates):
			if not st_props.has(str(f_cand)) and str(f_cand) != out_cat:
				forb_list.append(str(f_cand))
				break

		for cat_ing in rng.shuffle_copy(cat_ings):
			var sig: String = str(cat_ing) + "::" + "|".join(PackedStringArray(req_pair))
			if used_sigs.has(sig):
				continue
			var effects: Array = [{"type": "add_property", "property": out_cat}]
			if st_props.has("instability") and out_cat != "instability":
				effects.append({"type": "remove_property", "property": "instability"})
			var cand_rule: Dictionary = {
				"id": "tmp_cat",
				"trigger": {
					"reagent": str(cat_ing),
					"required_properties": req_pair,
					"forbidden_properties": forb_list,
				},
				"effects": effects,
				"category": "catalyst",
				"rarity": "rare",
				"input_property": req_pair[0],
				"reagent": str(cat_ing),
				"output_property": out_cat,
			}
			var trial_cat_rules: Array = rules.duplicate()
			trial_cat_rules.append(cand_rule)
			var check_step: Dictionary = ReactionRuleEngine.apply_step(
				MixtureState.from_properties(st_props, 1),
				str(cat_ing),
				ingredients_by_id,
				trial_cat_rules,
				max_props
			)
			if bool(check_step.get("ok", false)) and check_step["state"].has_property(out_cat):
				used_sigs[sig] = true
				rules.append(cand_rule)
				cat_built += 1
				var new_seq: Array = st_info["steps"].duplicate()
				new_seq.append(str(cat_ing))
				step2_states.append({
					"base": st_info["base"],
					"steps": new_seq,
					"props": check_step["state"].properties.duplicate(),
				})
				break

	# 4. Multistage Rules (`multistage`): synthesize Tier-3 & rare Tier-2 properties from Step-2 intermediates!
	var multi_ings: Array = rng.shuffle_copy(
		role_buckets["rare_component"] + role_buckets["catalyst"] + role_buckets["modifier"]
	)
	if multi_ings.is_empty():
		multi_ings = rng.shuffle_copy(all_reagents)
	var multi_targets: Array = rng.shuffle_copy(tier_props[3]) + rng.shuffle_copy(tier_props[2])
	var multi_sources: Array = step1_states + step2_states
	var multi_built: int = 0

	for m_idx in range(multi_targets.size()):
		if multi_built >= multistage_target or multi_sources.is_empty():
			break
		var out_m: String = str(multi_targets[m_idx])
		var placed_m: bool = false
		for s_off in range(multi_sources.size()):
			var src: Dictionary = multi_sources[(m_idx + s_off) % multi_sources.size()]
			var s_props: Array = src["props"]
			if s_props.size() < 2 or s_props.size() >= max_props or s_props.has(out_m):
				continue
			# Pick at least one derived (tier >= 1) property in the trigger pair.
			var derived: Array = []
			for sp in s_props:
				if int(properties_by_id[str(sp)].get("tier", 0)) >= 1:
					derived.append(str(sp))
			if derived.is_empty():
				continue
			var p_main: String = str(rng.shuffle_copy(derived)[0])
			var p_co: String = ""
			for sp in rng.shuffle_copy(s_props):
				if str(sp) != p_main:
					p_co = str(sp)
					break
			if p_co.is_empty():
				continue
			var req_m: Array[String] = StateCanonicalizer.canonicalize([p_main, p_co])
			for m_ing in rng.shuffle_copy(multi_ings):
				var sig: String = str(m_ing) + "::" + "|".join(PackedStringArray(req_m))
				if used_sigs.has(sig):
					continue
				var m_rule: Dictionary = _make_transform_rule(
					str(m_ing), req_m, [], p_main, out_m, "multistage", "rare"
				)
				var trial_m_rules: Array = rules.duplicate()
				trial_m_rules.append(m_rule)
				var trial: Dictionary = ReactionRuleEngine.apply_step(
					MixtureState.from_properties(s_props, 2),
					str(m_ing),
					ingredients_by_id,
					trial_m_rules,
					max_props
				)
				if bool(trial.get("ok", false)) and trial["state"].has_property(out_m):
					used_sigs[sig] = true
					rules.append(m_rule)
					multi_built += 1
					placed_m = true
					break
			if placed_m:
				break

	var canonical_rules: Array = sort_rules_canonically(rules)
	var world_def: Dictionary = {
		"seed": (
			str(raw_seed)
			if raw_seed != null and not str(raw_seed).strip_edges().is_empty()
			else normalized_seed
		),
		"normalized_seed": normalized_seed,
		"generator_version": gen_ver,
		"ruleset_version": ruleset_ver,
		"world_hash": compute_world_hash(normalized_seed, gen_ver, ruleset_ver, canonical_rules),
		"rules": canonical_rules,
	}

	var val_cfg: Dictionary = gen_bal.duplicate()
	val_cfg["max_mixture_properties"] = max_props
	var validation: Dictionary = WorldValidator.validate_world(
		world_def, properties_by_id, ingredients_by_id, base_ids, val_cfg
	)
	if not bool(validation.get("valid", false)):
		world_def = _bridge_unreachable_properties(
			world_def, rng, properties_by_id, ingredients_by_id, base_ids, used_sigs, max_props
		)

	return world_def


static func _make_transform_rule(
	reagent: String,
	req_props: Array,
	forb_props: Array,
	from_prop: String,
	to_prop: String,
	category: String,
	rarity: String
) -> Dictionary:
	return {
		"id": "tmp",
		"trigger": {
			"reagent": reagent,
			"required_properties": StateCanonicalizer.canonicalize(req_props),
			"forbidden_properties": StateCanonicalizer.canonicalize(forb_props),
		},
		"effects": [
			{
				"type": "transform_property",
				"from": from_prop,
				"to": to_prop,
			}
		],
		"category": category,
		"rarity": rarity,
		"input_property": from_prop,
		"reagent": reagent,
		"output_property": to_prop,
	}


static func _count_cat(rules: Array, cat: String) -> int:
	var c: int = 0
	for r in rules:
		if str(r.get("category", "")) == cat:
			c += 1
	return c


static func _build_single_sig_pool(
	rng: DeterministicRng, props: Array, reagents: Array
) -> Array:
	var pool: Array = []
	var seen: Dictionary = {}
	for p in props:
		for r in reagents:
			var k: String = str(r) + "::" + str(p)
			if not seen.has(k):
				seen[k] = true
				pool.append([str(p), str(r)])
	return rng.shuffle_copy(pool)


static func _bridge_unreachable_properties(
	world_def: Dictionary,
	rng: DeterministicRng,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary,
	base_ids: Array[String],
	used_sigs: Dictionary,
	max_props: int
) -> Dictionary:
	var solver: CombinationSolver = CombinationSolver.new(2)
	var rep: Dictionary = solver.explore_world(
		world_def,
		ingredients_by_id,
		base_ids,
		ingredients_by_id.keys(),
		{"max_depth": 2, "max_states": 4000, "max_properties": max_props, "use_cache": false}
	)
	var reachable: Array = rep.get("reachable_properties", [])
	var prop_paths: Dictionary = rep.get("property_paths", {})
	var rules: Array = world_def["rules"].duplicate(true)
	var all_reagents: Array = rng.shuffle_copy(ingredients_by_id.keys())
	var all_pids: Array = properties_by_id.keys()
	all_pids.sort()

	for pid in all_pids:
		if reachable.has(pid):
			continue
		var ptier: int = int(properties_by_id[pid].get("tier", 1))
		var cat: String = "multistage" if ptier >= 3 else ("catalyst" if ptier == 2 else "standard")
		var bridged: bool = false
		for in_p in rng.shuffle_copy(reachable):
			var state_props: Array = prop_paths.get(str(in_p), {}).get("resulting_properties", [str(in_p)])
			if state_props.size() >= max_props - 1:
				continue
			for reag in all_reagents:
				var sig: String = str(reag) + "::" + str(in_p)
				if used_sigs.has(sig) or str(in_p) == str(pid):
					continue
				var cand_rule: Dictionary = _make_transform_rule(
					str(reag), [str(in_p)], [], str(in_p), str(pid), cat, "rare"
				)
				var trial_b_rules: Array = rules.duplicate()
				trial_b_rules.append(cand_rule)
				var check_step: Dictionary = ReactionRuleEngine.apply_step(
					MixtureState.from_properties(state_props, 1),
					str(reag),
					ingredients_by_id,
					trial_b_rules,
					max_props
				)
				if bool(check_step.get("ok", false)) and check_step["state"].has_property(str(pid)):
					used_sigs[sig] = true
					rules.append(cand_rule)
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
