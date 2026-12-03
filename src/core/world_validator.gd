class_name WorldValidator
extends RefCounted
## Validates structural integrity, rule non-conflict, category correctness,
## and reachability constraints of a generated or loaded WorldDefinition.

const VALID_CATEGORIES: Array[String] = ["common", "rare", "hidden"]


static func validate_world(
	world_def: Dictionary,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary,
	base_ingredient_ids: Array,
	balance_gen: Dictionary = {}
) -> Dictionary:
	var errors: Array[String] = []

	for required_key in ["seed", "generator_version", "ruleset_version", "world_hash", "rules"]:
		if not world_def.has(required_key):
			errors.append("missing_field:" + required_key)

	if not errors.is_empty():
		return {"valid": false, "errors": errors, "metrics": {}}

	var rules: Variant = world_def.get("rules", null)
	if typeof(rules) != TYPE_ARRAY or rules.is_empty():
		errors.append("empty_or_invalid_rules")
		return {"valid": false, "errors": errors, "metrics": {}}

	var seen_pairs: Dictionary = {}
	var category_counts: Dictionary = {"common": 0, "rare": 0, "hidden": 0}

	for idx in range(rules.size()):
		var rule: Variant = rules[idx]
		if typeof(rule) != TYPE_DICTIONARY:
			errors.append("rule_not_dict:%d" % idx)
			continue

		var in_prop: String = str(rule.get("input_property", "")).strip_edges()
		var reagent: String = str(rule.get("reagent", "")).strip_edges()
		var out_prop: String = str(rule.get("output_property", "")).strip_edges()
		var category: String = str(rule.get("category", "")).strip_edges()
		var req_prop: String = str(rule.get("required_property", "")).strip_edges()

		if not properties_by_id.has(in_prop):
			errors.append("unknown_input_property:%s" % in_prop)
		if not ingredients_by_id.has(reagent):
			errors.append("unknown_reagent:%s" % reagent)
		if not properties_by_id.has(out_prop):
			errors.append("unknown_output_property:%s" % out_prop)
		if in_prop == out_prop:
			errors.append("degenerate_self_rule:%s" % in_prop)
		if not VALID_CATEGORIES.has(category):
			errors.append("invalid_category:%s" % category)
		else:
			category_counts[category] = int(category_counts[category]) + 1

		if not req_prop.is_empty():
			if not properties_by_id.has(req_prop):
				errors.append("unknown_required_property:%s" % req_prop)
			if req_prop == in_prop:
				errors.append("duplicate_required_property:%s" % req_prop)

		var pair_key: String = in_prop + "::" + reagent
		if seen_pairs.has(pair_key):
			errors.append("conflicting_rule_pair:" + pair_key)
		else:
			seen_pairs[pair_key] = true

	if int(category_counts["common"]) == 0:
		errors.append("missing_common_rules")
	if int(category_counts["rare"]) == 0:
		errors.append("missing_rare_rules")
	if int(category_counts["hidden"]) == 0:
		errors.append("missing_hidden_rules")

	var solver: CombinationSolver = CombinationSolver.new(4)
	var max_depth: int = int(balance_gen.get("validation_max_depth", 3))
	var max_states: int = int(balance_gen.get("validation_max_states", 3500))
	var max_props: int = int(balance_gen.get("max_mixture_properties", 8))

	var metrics: Dictionary = solver.evaluate_world_complexity(
		world_def,
		properties_by_id,
		ingredients_by_id,
		base_ingredient_ids,
		ingredients_by_id.keys(),
		{
			"max_depth": max_depth,
			"max_states": max_states,
			"max_properties": max_props,
			"use_cache": false,
		}
	)
	metrics["category_counts"] = category_counts

	var min_reach: int = int(balance_gen.get("min_reachable_properties", 24))
	var min_rare: int = int(balance_gen.get("min_reachable_rare_properties", 5))
	var min_mythic: int = int(balance_gen.get("min_reachable_mythic_properties", 3))

	if int(metrics["reachable_properties_count"]) < min_reach:
		errors.append(
			"insufficient_reachable_properties:%d<%d"
			% [int(metrics["reachable_properties_count"]), min_reach]
		)
	if int(metrics["rare_reachable_count"]) < min_rare:
		errors.append(
			"insufficient_rare_properties:%d<%d"
			% [int(metrics["rare_reachable_count"]), min_rare]
		)
	if int(metrics["mythic_reachable_count"]) < min_mythic:
		errors.append(
			"insufficient_mythic_properties:%d<%d"
			% [int(metrics["mythic_reachable_count"]), min_mythic]
		)

	return {
		"valid": errors.is_empty(),
		"errors": errors,
		"metrics": metrics,
	}
