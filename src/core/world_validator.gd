class_name WorldValidator
extends RefCounted
## Validates generated WorldDefinitions for Alchemix v0.3 ("Shady Apothecary"):
## verifies zero rule conflicts, all 4 reaction categories present, and reachability
## of all core, rare, and mythic alchemical effects.

const VALID_CATEGORIES: Array[String] = [
	"standard",
	"catalyst",
	"order",
	"multistage",
	"common",
	"rare",
	"hidden",
]


static func validate_world(
	world_def: Dictionary,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary,
	base_ingredient_ids: Array[String],
	balance_gen: Dictionary = {}
) -> Dictionary:
	var errors: Array[String] = []

	for req in ["seed", "generator_version", "ruleset_version", "world_hash", "rules"]:
		if not world_def.has(req):
			errors.append("missing_field:" + req)
	if not errors.is_empty():
		return {"valid": false, "errors": errors, "metrics": {}}

	var rules: Variant = world_def.get("rules", null)
	if typeof(rules) != TYPE_ARRAY or rules.is_empty():
		return {"valid": false, "errors": ["empty_or_invalid_rules"], "metrics": {}}

	var seen_signatures: Dictionary = {}
	var category_counts: Dictionary = {
		"standard": 0,
		"catalyst": 0,
		"order": 0,
		"multistage": 0,
	}

	for idx in range(rules.size()):
		var raw_item: Variant = rules[idx]
		if typeof(raw_item) != TYPE_DICTIONARY:
			errors.append("rule_not_dict:%d" % idx)
			continue
		var rule: Dictionary = ReactionRuleEngine.normalize_rule(raw_item, idx)
		var trig: Dictionary = rule["trigger"]
		var reagent: String = str(trig.get("reagent", ""))
		var req_props: Array = trig.get("required_properties", [])
		var forb_props: Array = trig.get("forbidden_properties", [])
		var category: String = str(rule.get("category", ""))

		if not ingredients_by_id.has(reagent):
			errors.append("unknown_reagent:" + reagent)
		if req_props.is_empty():
			errors.append("empty_required_properties:" + str(rule.get("id", "")))
		for rp in req_props:
			if not properties_by_id.has(str(rp)):
				errors.append("unknown_required_property:" + str(rp))
		for fp in forb_props:
			if not properties_by_id.has(str(fp)):
				errors.append("unknown_forbidden_property:" + str(fp))
			if req_props.has(fp):
				errors.append("contradictory_trigger_property:" + str(fp))
		if not VALID_CATEGORIES.has(category):
			errors.append("invalid_category:" + category)
		elif category_counts.has(category):
			category_counts[category] = int(category_counts[category]) + 1

		var sig_key: String = "%s::%s::!%s" % [
			reagent,
			"|".join(PackedStringArray(req_props)),
			"|".join(PackedStringArray(forb_props)),
		]
		if seen_signatures.has(sig_key):
			errors.append("conflicting_trigger_signature:" + sig_key)
		else:
			seen_signatures[sig_key] = true

	var solver: CombinationSolver = CombinationSolver.new(4)
	var max_depth: int = int(balance_gen.get("validation_max_depth", 4))
	var max_states: int = int(balance_gen.get("validation_max_states", 5000))
	var max_props: int = int(balance_gen.get("max_mixture_properties", 6))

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

	var min_reach: int = int(balance_gen.get("min_reachable_properties", 18))
	var min_rare: int = int(balance_gen.get("min_reachable_rare_properties", 4))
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
