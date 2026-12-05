class_name GoalEvaluator
extends RefCounted
## Evaluates an experimental sequence against a PuzzleDefinition's goal and constraints.
## Accepts ANY valid solution satisfying goal + constraints (unless `exact_sequence` is true)
## and produces detailed causal diagnostics without exposing the hidden solution.


static func evaluate_attempt(
	puzzle_def: Dictionary,
	ingredient_sequence: Array,
	sim_result: Dictionary,
	ingredients_by_id: Dictionary
) -> Dictionary:
	if not bool(sim_result.get("ok", false)):
		return {
			"solved": false,
			"simulation_failed": true,
			"error": str(sim_result.get("error", "simulation_failed")),
			"diagnostics": [
				{
					"code": "simulation_error",
					"severity": "error",
					"detail": str(sim_result.get("error", "simulation_failed")),
				}
			],
		}

	var goal: Dictionary = puzzle_def.get("goal", {})
	var constraints: Dictionary = puzzle_def.get("constraints", {})

	var req_props: Array[String] = StateCanonicalizer.canonicalize(
		goal.get("required_properties", [])
	)
	var forb_props: Array[String] = StateCanonicalizer.canonicalize(
		goal.get("forbidden_properties", [])
	)
	var max_ops: int = int(constraints.get("max_operations", 6))
	var req_cats: Array[String] = StateCanonicalizer.canonicalize(
		constraints.get("required_categories", [])
	)
	var exact_seq: bool = bool(constraints.get("exact_sequence", false))

	var final_props: Array[String] = sim_result["final_state"].properties.duplicate()
	var steps: Array = sim_result.get("steps", [])

	# Collect properties seen at any earlier point to detect properties that were created/present then lost!
	var seen_earlier: Dictionary = {}
	for p0 in sim_result["initial_state"].properties:
		seen_earlier[p0] = true
	for st in steps:
		for sp in st["previous_state"].properties:
			seen_earlier[sp] = true

	var diagnostics: Array = []
	var met_required: Array[String] = []
	var missing_required: Array[String] = []
	var lost_required: Array[String] = []
	var triggered_forbidden: Array[String] = []

	for rp in req_props:
		if final_props.has(rp):
			met_required.append(rp)
			diagnostics.append({
				"code": "target_property_met",
				"severity": "success",
				"property": rp,
			})
		elif seen_earlier.has(rp):
			missing_required.append(rp)
			lost_required.append(rp)
			diagnostics.append({
				"code": "property_lost",
				"severity": "warning",
				"property": rp,
			})
		else:
			missing_required.append(rp)
			diagnostics.append({
				"code": "target_property_missing",
				"severity": "info",
				"property": rp,
			})

	for fp in forb_props:
		if final_props.has(fp):
			triggered_forbidden.append(fp)
			diagnostics.append({
				"code": "forbidden_property_present",
				"severity": "error",
				"property": fp,
			})

	if final_props.has("instability") and not req_props.has("instability") and not forb_props.has("instability"):
		diagnostics.append({
			"code": "unwanted_instability",
			"severity": "warning",
			"property": "instability",
		})

	var ops_ok: bool = ingredient_sequence.size() <= max_ops
	if not ops_ok:
		diagnostics.append({
			"code": "max_operations_exceeded",
			"severity": "error",
			"used": ingredient_sequence.size(),
			"max": max_ops,
		})

	# Check used ingredient categories AND triggered reaction categories
	var present_cats: Dictionary = {}
	for iid_raw in ingredient_sequence:
		var iid: String = str(iid_raw)
		if ingredients_by_id.has(iid):
			present_cats[str(ingredients_by_id[iid].get("category", ""))] = true
	for st in steps:
		for trans in st.get("transitions", []):
			present_cats[str(trans.get("category", ""))] = true

	var missing_cats: Array[String] = []
	for rc in req_cats:
		if not present_cats.has(rc):
			missing_cats.append(rc)
			diagnostics.append({
				"code": "required_category_missing",
				"severity": "warning",
				"category": rc,
			})

	var seq_ok: bool = true
	if exact_seq and puzzle_def.has("solution"):
		var expected_ings: Array = puzzle_def.get("solution", {}).get("ingredients", [])
		if ingredient_sequence.size() != expected_ings.size():
			seq_ok = false
		else:
			for idx in range(expected_ings.size()):
				if str(ingredient_sequence[idx]) != str(expected_ings[idx]):
					seq_ok = false
					break

	var solved: bool = (
		missing_required.is_empty()
		and triggered_forbidden.is_empty()
		and ops_ok
		and missing_cats.is_empty()
		and seq_ok
	)

	if solved:
		diagnostics.append({
			"code": "puzzle_solved",
			"severity": "solved",
		})

	return {
		"solved": solved,
		"simulation_failed": false,
		"met_required": met_required,
		"missing_required": missing_required,
		"lost_required": lost_required,
		"triggered_forbidden": triggered_forbidden,
		"missing_categories": missing_cats,
		"operations_ok": ops_ok,
		"diagnostics": diagnostics,
	}
