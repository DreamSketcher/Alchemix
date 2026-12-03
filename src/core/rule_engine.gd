class_name RuleEngine
extends RefCounted
## Deterministic property transformation engine implementing S_{n+1} = T(S_n, I_n, R).
## Follows the strict 9-step reaction order without intra-step cascading.


static func build_rule_index(rules: Array) -> Dictionary:
	var index: Dictionary = {}
	for rule in rules:
		if typeof(rule) != TYPE_DICTIONARY:
			continue
		var in_prop: String = str(rule.get("input_property", "")).strip_edges()
		var reagent: String = str(rule.get("reagent", "")).strip_edges()
		var out_prop: String = str(rule.get("output_property", "")).strip_edges()
		if in_prop.is_empty() or reagent.is_empty() or out_prop.is_empty():
			continue
		var key: String = in_prop + "::" + reagent
		if not index.has(key):
			index[key] = rule
	return index


static func apply_ingredient(
	current_state: MixtureState,
	reagent_id: String,
	ingredients_by_id: Dictionary,
	rules_or_index: Variant,
	max_properties: int = 8
) -> Dictionary:
	# Step 1: Obtain current canonical mixture state.
	var safe_state: MixtureState = (
		current_state.clone() if current_state != null else MixtureState.new([], 0)
	)
	var initial_props: Array[String] = safe_state.properties.duplicate()

	# Step 2: Validate added ingredient ID.
	var clean_reagent: String = reagent_id.strip_edges()
	if clean_reagent.is_empty() or not ingredients_by_id.has(clean_reagent):
		return {
			"ok": false,
			"error": "invalid_ingredient",
			"reagent": clean_reagent,
			"previous_state": safe_state.clone(),
			"state": safe_state.clone(),
			"transitions": [],
			"preserved_properties": initial_props.duplicate(),
			"added_intrinsic": [],
		}

	var rule_index: Dictionary = (
		rules_or_index
		if typeof(rules_or_index) == TYPE_DICTIONARY
		else build_rule_index(rules_or_index)
	)

	var initial_set: Dictionary = {}
	for p in initial_props:
		initial_set[p] = true

	# Steps 3, 4, 5: Match rules against initial state ONLY, transform once, keep unmatched.
	var next_raw: Array = []
	var transitions: Array = []
	var preserved: Array[String] = []

	for prop_id in initial_props:
		var lookup_key: String = prop_id + "::" + clean_reagent
		var matched_rule: Variant = rule_index.get(lookup_key, null)
		var can_fire: bool = false
		if matched_rule != null:
			var req_prop: String = str(matched_rule.get("required_property", "")).strip_edges()
			if req_prop.is_empty() or initial_set.has(req_prop):
				can_fire = true
		if can_fire:
			var out_prop: String = str(matched_rule.get("output_property", "")).strip_edges()
			next_raw.append(out_prop)
			transitions.append({
				"input_property": prop_id,
				"reagent": clean_reagent,
				"output_property": out_prop,
				"category": str(matched_rule.get("category", "common")),
				"required_property": str(matched_rule.get("required_property", "")),
			})
		else:
			next_raw.append(prop_id)
			preserved.append(prop_id)

	# Step 6: Add the new ingredient's own intrinsic properties.
	var ingredient_def: Dictionary = ingredients_by_id[clean_reagent]
	var intrinsic_props: Array[String] = StateCanonicalizer.canonicalize(
		ingredient_def.get("properties", [])
	)
	for own_prop in intrinsic_props:
		next_raw.append(own_prop)

	# Step 7: Deduplicate and canonicalize.
	var candidate_props: Array[String] = StateCanonicalizer.canonicalize(next_raw)

	# Step 8: Enforce maximum mixture property limit without mutating original state.
	if max_properties > 0 and candidate_props.size() > max_properties:
		return {
			"ok": false,
			"error": "max_properties_exceeded",
			"attempted_count": candidate_props.size(),
			"max_properties": max_properties,
			"reagent": clean_reagent,
			"previous_state": safe_state.clone(),
			"state": safe_state.clone(),
			"transitions": [],
			"preserved_properties": initial_props.duplicate(),
			"added_intrinsic": [],
		}

	# Step 9: Commit new MixtureState.
	var new_state: MixtureState = MixtureState.from_properties(
		candidate_props, safe_state.operation_count + 1
	)
	return {
		"ok": true,
		"error": "",
		"reagent": clean_reagent,
		"previous_state": safe_state,
		"state": new_state,
		"transitions": transitions,
		"preserved_properties": preserved,
		"added_intrinsic": intrinsic_props,
	}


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
	var rule_index: Dictionary = build_rule_index(rules)
	var step_reports: Array = []

	for raw_reagent in sequence:
		var step: Dictionary = apply_ingredient(
			current_state, str(raw_reagent), ingredients_by_id, rule_index, max_properties
		)
		if not bool(step.get("ok", false)):
			return {
				"ok": false,
				"error": str(step.get("error", "step_failed")),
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
