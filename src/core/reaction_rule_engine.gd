class_name ReactionRuleEngine
extends RefCounted
## Evaluates structured Alchemix v0.2 ReactionRules with composite triggers
## (`reagent`, `required_properties`, `forbidden_properties`) and multi-action `effects`
## (`add_property`, `remove_property`, `transform_property`), plus legacy rule normalization.


static func normalize_rule(raw_rule: Dictionary, fallback_idx: int = 0) -> Dictionary:
	if raw_rule.has("trigger") and raw_rule.has("effects"):
		var trig: Dictionary = raw_rule.get("trigger", {})
		var reqs: Array[String] = StateCanonicalizer.canonicalize(
			trig.get("required_properties", [])
		)
		var forbs: Array[String] = StateCanonicalizer.canonicalize(
			trig.get("forbidden_properties", [])
		)
		var reag: String = str(trig.get("reagent", "")).strip_edges()
		var effs: Array = raw_rule.get("effects", []).duplicate(true)
		var primary_in: String = reqs[0] if not reqs.is_empty() else ""
		var primary_out: String = _extract_primary_output(effs)
		return {
			"id": str(raw_rule.get("id", "reaction_%03d" % (fallback_idx + 1))),
			"trigger": {
				"reagent": reag,
				"required_properties": reqs,
				"forbidden_properties": forbs,
			},
			"effects": effs,
			"category": str(raw_rule.get("category", "standard")),
			"rarity": str(raw_rule.get("rarity", "common")),
			"input_property": str(raw_rule.get("input_property", primary_in)),
			"reagent": reag,
			"output_property": str(raw_rule.get("output_property", primary_out)),
		}

	# Legacy v0.1 format compatibility: {input_property, reagent, output_property, required_property}
	var in_prop: String = str(raw_rule.get("input_property", "")).strip_edges()
	var reagent: String = str(raw_rule.get("reagent", "")).strip_edges()
	var out_prop: String = str(raw_rule.get("output_property", "")).strip_edges()
	var extra_req: String = str(raw_rule.get("required_property", "")).strip_edges()
	var req_list: Array = [in_prop]
	if not extra_req.is_empty() and extra_req != in_prop:
		req_list.append(extra_req)
	return {
		"id": str(raw_rule.get("id", "reaction_%03d" % (fallback_idx + 1))),
		"trigger": {
			"reagent": reagent,
			"required_properties": StateCanonicalizer.canonicalize(req_list),
			"forbidden_properties": [],
		},
		"effects": [
			{
				"type": "transform_property",
				"from": in_prop,
				"to": out_prop,
			}
		],
		"category": str(raw_rule.get("category", "standard")),
		"rarity": str(raw_rule.get("rarity", "common")),
		"input_property": in_prop,
		"reagent": reagent,
		"output_property": out_prop,
	}


static func build_reagent_buckets(rules: Array) -> Dictionary:
	var buckets: Dictionary = {}
	for idx in range(rules.size()):
		if typeof(rules[idx]) != TYPE_DICTIONARY:
			continue
		var norm: Dictionary = normalize_rule(rules[idx], idx)
		var reag: String = str(norm["trigger"]["reagent"])
		if reag.is_empty():
			continue
		if not buckets.has(reag):
			buckets[reag] = []
		buckets[reag].append(norm)
	return buckets


static func apply_step(
	current_state: MixtureState,
	reagent_id: String,
	ingredients_by_id: Dictionary,
	rules_or_buckets: Variant,
	max_properties: int = 8
) -> Dictionary:
	var safe_state: MixtureState = (
		current_state.clone() if current_state != null else MixtureState.new([], 0)
	)
	var initial_props: Array[String] = safe_state.properties.duplicate()

	var clean_reagent: String = reagent_id.strip_edges()
	if clean_reagent.is_empty() or not ingredients_by_id.has(clean_reagent):
		return {
			"ok": false,
			"error": "invalid_ingredient",
			"reagent": clean_reagent,
			"previous_state": safe_state.clone(),
			"state": safe_state.clone(),
			"transitions": [],
			"fired_rules": [],
			"blocked_rules": [],
			"preserved_properties": initial_props.duplicate(),
			"added_intrinsic": [],
		}

	var buckets: Dictionary = (
		rules_or_buckets
		if typeof(rules_or_buckets) == TYPE_DICTIONARY
		else build_reagent_buckets(rules_or_buckets)
	)
	var candidate_rules: Array = buckets.get(clean_reagent, [])

	var initial_set: Dictionary = {}
	for p in initial_props:
		initial_set[p] = true

	var removed_props: Dictionary = {}
	var transformed_inputs: Dictionary = {}
	var added_from_effects: Array = []
	var explicitly_removed_all: Dictionary = {}
	var transitions: Array = []
	var fired_rules: Array = []
	var blocked_rules: Array = []

	for rule in candidate_rules:
		var trig: Dictionary = rule["trigger"]
		var req_props: Array = trig.get("required_properties", [])
		if req_props.is_empty():
			continue

		var all_req_met: bool = true
		for rp in req_props:
			if not initial_set.has(str(rp)):
				all_req_met = false
				break
		if not all_req_met:
			continue

		var blocking: Array[String] = []
		for fp in trig.get("forbidden_properties", []):
			if initial_set.has(str(fp)):
				blocking.append(str(fp))
		if not blocking.is_empty():
			blocked_rules.append({
				"rule_id": rule["id"],
				"reagent": clean_reagent,
				"category": rule["category"],
				"blocking_properties": blocking,
			})
			continue

		# Check if primary transform input was already consumed by an earlier rule in this step.
		var conflict_on_input: bool = false
		for eff in rule.get("effects", []):
			if str(eff.get("type", "")) == "transform_property":
				var from_p: String = str(eff.get("from", ""))
				if transformed_inputs.has(from_p):
					conflict_on_input = true
					break
		if conflict_on_input:
			continue

		var rule_fired: bool = false
		for eff in rule.get("effects", []):
			var etype: String = str(eff.get("type", ""))
			if etype == "transform_property":
				var from_p: String = str(eff.get("from", "")).strip_edges()
				var to_p: String = str(eff.get("to", "")).strip_edges()
				if not from_p.is_empty() and not to_p.is_empty() and initial_set.has(from_p):
					transformed_inputs[from_p] = true
					removed_props[from_p] = true
					added_from_effects.append(to_p)
					transitions.append({
						"rule_id": rule["id"],
						"input_property": from_p,
						"reagent": clean_reagent,
						"output_property": to_p,
						"category": rule["category"],
						"required_properties": req_props.duplicate(),
						"forbidden_properties": trig.get("forbidden_properties", []).duplicate(),
					})
					rule_fired = true
			elif etype == "add_property":
				var add_p: String = str(eff.get("property", "")).strip_edges()
				if not add_p.is_empty():
					added_from_effects.append(add_p)
					transitions.append({
						"rule_id": rule["id"],
						"input_property": str(req_props[0]),
						"reagent": clean_reagent,
						"output_property": add_p,
						"category": rule["category"],
						"required_properties": req_props.duplicate(),
						"forbidden_properties": trig.get("forbidden_properties", []).duplicate(),
					})
					rule_fired = true
			elif etype == "remove_property":
				var rem_p: String = str(eff.get("property", "")).strip_edges()
				if not rem_p.is_empty():
					removed_props[rem_p] = true
					explicitly_removed_all[rem_p] = true
					rule_fired = true

		if rule_fired:
			fired_rules.append(rule["id"])

	var next_raw: Array = []
	var preserved: Array[String] = []
	for p in initial_props:
		if not removed_props.has(p):
			next_raw.append(p)
			preserved.append(p)

	for eff_p in added_from_effects:
		if not explicitly_removed_all.has(str(eff_p)):
			next_raw.append(str(eff_p))

	var ingredient_def: Dictionary = ingredients_by_id[clean_reagent]
	var intrinsic_props: Array[String] = StateCanonicalizer.canonicalize(
		ingredient_def.get("properties", [])
	)
	for own_p in intrinsic_props:
		if not explicitly_removed_all.has(own_p):
			next_raw.append(own_p)

	var candidate_props: Array[String] = StateCanonicalizer.canonicalize(next_raw)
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
			"fired_rules": [],
			"blocked_rules": blocked_rules,
			"preserved_properties": initial_props.duplicate(),
			"added_intrinsic": [],
		}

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
		"fired_rules": fired_rules,
		"blocked_rules": blocked_rules,
		"preserved_properties": preserved,
		"added_intrinsic": intrinsic_props,
	}


static func run_full_sequence(
	full_sequence: Array,
	ingredients_by_id: Dictionary,
	rules: Array,
	max_properties: int = 8
) -> Dictionary:
	if full_sequence.is_empty():
		return {
			"ok": false,
			"error": "empty_sequence",
			"initial_state": MixtureState.new([], 0),
			"final_state": MixtureState.new([], 0),
			"steps": [],
		}
	return RuleEngine.run_sequence(
		str(full_sequence[0]), full_sequence.slice(1), ingredients_by_id, rules, max_properties
	)


static func _extract_primary_output(effects: Array) -> String:
	for eff in effects:
		if typeof(eff) != TYPE_DICTIONARY:
			continue
		var etype: String = str(eff.get("type", ""))
		if etype == "transform_property":
			return str(eff.get("to", ""))
		if etype == "add_property":
			return str(eff.get("property", ""))
	return ""
