class_name WorldValidator
extends RefCounted
## Validates v0.2 WorldDefinition rules (composite triggers, effects, non-conflict,
## 4 reaction categories, and property reachability across 50 properties).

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

	var seen_signatures: Dictionary = {}
	var category_counts: Dictionary = {
		"standard": 0,
		"catalyst": 0,
		"order": 0,
		"multistage": 0,
	}

	for idx in range(rules.size()):
		if typeof(rules[idx]) != TYPE_DICTIONARY:
			errors.append("rule_not_dict:%d" % idx)
			continue
		var norm: Dictionary = ReactionRuleEngine.normalize_rule(rules[idx], idx)
		var trig: Dictionary = norm["trigger"]
		var reagent: String = str(trig.get("reagent", ""))
		var req_props: Array = trig.get("required_properties", [])
		var forb_props: Array = trig.get("forbidden_properties", [])
		var category: String = str(norm.get("category", ""))

		if not ingredients_by_id.has(reagent):
			errors.append("unknown_reagent:" + reagent)
		if req_props.is_empty():
			errors.append("empty_required_properties:" + str(norm["id"]))
		for rp in req_props:
			if not properties_by_id.has(str(rp)):
				errors.append("unknown_required_property:" + str(rp))
		for fp in forb_props:
			if not properties_by_id.has(str(fp)):
				errors.append("unknown_forbidden_property:" + str(fp))
			if req_props.has(str(fp)):
				errors.append("contradictory_trigger_prop:" + str(fp))

		if not VALID_CATEGORIES.has(category):
			errors.append("invalid_category:" + category)
		elif category_counts.has(category):
			category_counts[category] = int(category_counts[category]) + 1

		for eff in norm.get("effects", []):
			var etype: String = str(eff.get("type", ""))
			if etype == "transform_property":
				var from_p: String = str(eff.get("from", ""))
				var to_p: String = str(eff.get("to", ""))
				if not properties_by_id.has(from_p) or not properties_by_id.has(to_p):
					errors.append("unknown_transform_prop:%s->%s" % [from_p, to_p])
				if from_p == to_p:
					errors.append("degenerate_self_transform:" + from_p)
			elif etype == "add_property" or etype == "remove_property":
				var target_p: String = str(eff.get("property", ""))
				if not properties_by_id.has(target_p):
					errors.append("unknown_effect_prop:" + target_p)
			else:
				errors.append("unknown_effect_type:" + etype)

		var sig_key: String = "%s::%s" % [
			reagent,
			"|".join(PackedStringArray(req_props)),
		]
		if seen_signatures.has(sig_key):
			errors.append("conflicting_trigger_signature:" + sig_key)
		else:
			seen_signatures[sig_key] = true

	var solver: CombinationSolver = CombinationSolver.new(4)
	var max_depth: int = int(balance_gen.get("validation_max_depth", 4))
	var max_states: int = int(balance_gen.get("validation_max_states", 4500))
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

	var min_reach: int = int(balance_gen.get("min_reachable_properties", 42))
	var min_rare: int = int(balance_gen.get("min_reachable_rare_properties", 8))
	var min_mythic: int = int(balance_gen.get("min_reachable_mythic_properties", 4))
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
