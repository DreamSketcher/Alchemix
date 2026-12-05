class_name RecipeAnalyzer
extends RefCounted
## Analyzes an ingredient sequence `[ing_0, ing_1, ...]` against WorldDefinition rules:
## computes intermediate states, fired mechanics, order sensitivity, and difficulty (1..8).


static func analyze_sequence(
	ingredient_sequence: Array,
	world_def: Dictionary,
	ingredients_by_id: Dictionary,
	properties_by_id: Dictionary,
	max_properties: int = 8
) -> Dictionary:
	if ingredient_sequence.size() < 2:
		return {"ok": false, "error": "sequence_too_short"}

	var init_id: String = str(ingredient_sequence[0]).strip_edges()
	var tail: Array = ingredient_sequence.slice(1)
	var rules: Array = world_def.get("rules", [])

	var sim: Dictionary = RuleEngine.run_sequence(
		init_id, tail, ingredients_by_id, rules, max_properties
	)
	if not bool(sim.get("ok", false)):
		return sim

	var fired_rule_ids: Array[String] = []
	var reaction_categories: Array[String] = []
	var ingredient_categories: Array[String] = []
	var all_seen_props: Dictionary = {}
	var transitions_list: Array = []

	for ing_raw in ingredient_sequence:
		var iid: String = str(ing_raw)
		if ingredients_by_id.has(iid):
			var rcat: String = str(ingredients_by_id[iid].get("category", "reagent"))
			if not ingredient_categories.has(rcat):
				ingredient_categories.append(rcat)

	for p0 in sim["initial_state"].properties:
		all_seen_props[p0] = true

	for step in sim["steps"]:
		for sp in step["state"].properties:
			all_seen_props[sp] = true
		for fid in step.get("fired_rules", []):
			if not fired_rule_ids.has(str(fid)):
				fired_rule_ids.append(str(fid))
		for trans in step.get("transitions", []):
			transitions_list.append(trans)
			var cat: String = str(trans.get("category", "standard"))
			if not reaction_categories.has(cat):
				reaction_categories.append(cat)

	var final_props: Array[String] = sim["final_state"].properties.duplicate()
	var intermediate_only: Array[String] = []
	for seen_p in all_seen_props.keys():
		if not final_props.has(str(seen_p)):
			intermediate_only.append(str(seen_p))
	intermediate_only.sort()

	# Check order sensitivity by testing reversed / swapped reagent order.
	var order_sensitive: bool = _check_order_sensitivity(
		ingredient_sequence, final_props, ingredients_by_id, rules, max_properties
	)

	var derived_final: Array[String] = []
	var max_tier: int = 0
	for fp in final_props:
		var ptier: int = int(properties_by_id.get(fp, {}).get("tier", 0))
		if ptier > max_tier:
			max_tier = ptier
		if ptier >= 1:
			derived_final.append(fp)

	var difficulty: int = estimate_difficulty(
		ingredient_sequence.size(),
		transitions_list.size(),
		reaction_categories,
		ingredient_categories,
		order_sensitive,
		intermediate_only.size(),
		max_tier
	)

	return {
		"ok": true,
		"ingredients": ingredient_sequence.duplicate(),
		"initial_state": sim["initial_state"],
		"final_state": sim["final_state"],
		"final_properties": final_props,
		"derived_properties": derived_final,
		"intermediate_properties": intermediate_only,
		"steps": sim["steps"],
		"transitions": transitions_list,
		"fired_rule_ids": fired_rule_ids,
		"reaction_categories": reaction_categories,
		"ingredient_categories": ingredient_categories,
		"is_order_sensitive": order_sensitive,
		"max_tier": max_tier,
		"difficulty": difficulty,
	}


static func estimate_difficulty(
	seq_len: int,
	transitions_count: int,
	reaction_cats: Array,
	ing_cats: Array,
	order_sensitive: bool,
	intermediate_count: int,
	max_tier: int
) -> int:
	var score: int = 1
	if transitions_count >= 2 or seq_len >= 3:
		score = 2
	if ing_cats.has("catalyst") or reaction_cats.has("catalyst"):
		score = maxi(score, 3)
	if order_sensitive or reaction_cats.has("order"):
		score = maxi(score, 4)
	if seq_len >= 4 and transitions_count >= 2:
		score = maxi(score, 5)
	if reaction_cats.has("multistage") or max_tier >= 3:
		score = maxi(score, 7)
	if seq_len >= 4 and max_tier >= 3 and intermediate_count >= 2:
		score = 8
	return clampi(score, 1, 8)


static func _check_order_sensitivity(
	seq: Array,
	expected_final: Array[String],
	ingredients_by_id: Dictionary,
	rules: Array,
	max_props: int
) -> bool:
	if seq.size() == 2:
		var rev2: Dictionary = RuleEngine.run_sequence(
			str(seq[1]), [str(seq[0])], ingredients_by_id, rules, max_props
		)
		if not bool(rev2.get("ok", false)):
			return true
		return not StateCanonicalizer.are_equal(rev2["final_state"].properties, expected_final)

	if seq.size() >= 3:
		var swapped_tail: Array = seq.slice(1)
		swapped_tail.reverse()
		var alt_sim: Dictionary = RuleEngine.run_sequence(
			str(seq[0]), swapped_tail, ingredients_by_id, rules, max_props
		)
		if not bool(alt_sim.get("ok", false)):
			return true
		if not StateCanonicalizer.are_equal(alt_sim["final_state"].properties, expected_final):
			return true
	return false
