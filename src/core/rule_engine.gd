class_name RuleEngine
extends RefCounted
## Unified deterministic entry point delegating to ReactionRuleEngine.
## Supports both v0.2 composite ReactionRules and v0.1 simple transformation rules.


static func build_rule_index(rules: Array) -> Dictionary:
	return ReactionRuleEngine.build_reagent_buckets(rules)


static func apply_ingredient(
	current_state: MixtureState,
	reagent_id: String,
	ingredients_by_id: Dictionary,
	rules_or_index: Variant,
	max_properties: int = 8
) -> Dictionary:
	return ReactionRuleEngine.apply_step(
		current_state, reagent_id, ingredients_by_id, rules_or_index, max_properties
	)


static func run_sequence(
	initial_ingredient_id: String,
	sequence: Array,
	ingredients_by_id: Dictionary,
	rules: Array,
	max_properties: int = 8
) -> Dictionary:
	var clean_init: String = initial_ingredient_id.strip_edges()
	if clean_init.is_empty() or not ingredients_by_id.has(clean_init):
		return {
			"ok": false,
			"error": "invalid_initial_ingredient",
			"initial_state": MixtureState.new([], 0),
			"final_state": MixtureState.new([], 0),
			"steps": [],
		}
	var base_def: Dictionary = ingredients_by_id[clean_init]
	var base_props: Array[String] = StateCanonicalizer.canonicalize(base_def.get("properties", []))
	if max_properties > 0 and base_props.size() > max_properties:
		return {
			"ok": false,
			"error": "max_properties_exceeded",
			"initial_state": MixtureState.new([], 0),
			"final_state": MixtureState.new([], 0),
			"steps": [],
		}

	var initial_state: MixtureState = MixtureState.from_properties(base_props, 0)
	var current_state: MixtureState = initial_state.clone()
	var buckets: Dictionary = ReactionRuleEngine.build_reagent_buckets(rules)
	var step_reports: Array = []

	for idx in range(sequence.size()):
		var raw_reagent: Variant = sequence[idx]
		var step: Dictionary = ReactionRuleEngine.apply_step(
			current_state, str(raw_reagent), ingredients_by_id, buckets, max_properties
		)
		if not bool(step.get("ok", false)):
			step["failed_step_index"] = idx + 1
			return {
				"ok": false,
				"error": str(step.get("error", "step_failed")),
				"failed_step_index": idx + 1,
				"initial_state": initial_state,
				"final_state": current_state,
				"steps": step_reports,
				"failed_step": step,
			}
		current_state = step["state"]
		step_reports.append(step)

	return {
		"ok": true,
		"error": "",
		"initial_state": initial_state,
		"final_state": current_state,
		"steps": step_reports,
	}
