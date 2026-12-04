class_name PuzzleValidator
extends RefCounted
## Verifies 100% puzzle solvability, discovers valid alternative solutions,
## checks uniqueness justification, and strips `solution` from player-visible views.


static func validate_puzzle(
	puzzle_def: Dictionary,
	world_def: Dictionary,
	ingredients_by_id: Dictionary,
	candidate_trajectories: Array = [],
	max_properties: int = 8
) -> Dictionary:
	var errors: Array[String] = []

	if not puzzle_def.has("solution") or not puzzle_def.has("goal") or not puzzle_def.has("constraints"):
		return {"valid": false, "errors": ["missing_core_puzzle_fields"]}

	var witness_seq: Array = puzzle_def["solution"].get("ingredients", [])
	if witness_seq.size() < 2:
		return {"valid": false, "errors": ["witness_sequence_too_short"]}

	var sim: Dictionary = RuleEngine.run_sequence(
		str(witness_seq[0]),
		witness_seq.slice(1),
		ingredients_by_id,
		world_def.get("rules", []),
		max_properties
	)
	var eval_res: Dictionary = GoalEvaluator.evaluate_attempt(
		puzzle_def, witness_seq, sim, ingredients_by_id
	)
	if not bool(eval_res.get("solved", false)):
		errors.append("witness_solution_does_not_satisfy_goal")

	var clues: Array = puzzle_def.get("clues", [])
	if clues.size() < 3 or clues.size() > 4:
		errors.append("invalid_clues_count:%d" % clues.size())

	# Count alternative distinct ingredient sequences satisfying goal + constraints!
	var witness_key: String = "->".join(PackedStringArray(witness_seq))
	var alt_keys: Dictionary = {}

	# Check candidate trajectories from BFS + extra harmless stabilizer/modifier extensions if within max_operations!
	for traj in candidate_trajectories:
		var seq: Array = traj.get("ingredients", [])
		var skey: String = "->".join(PackedStringArray(seq))
		if skey == witness_key or alt_keys.has(skey):
			continue
		var t_sim: Dictionary = traj.get("sim", {})
		if t_sim.is_empty():
			t_sim = RuleEngine.run_sequence(
				str(seq[0]), seq.slice(1), ingredients_by_id, world_def.get("rules", []), max_properties
			)
		var t_eval: Dictionary = GoalEvaluator.evaluate_attempt(
			puzzle_def, seq, t_sim, ingredients_by_id
		)
		if bool(t_eval.get("solved", false)):
			alt_keys[skey] = true

	var max_ops: int = int(puzzle_def["constraints"].get("max_operations", 6))
	if alt_keys.is_empty() and witness_seq.size() < max_ops and bool(sim.get("ok", false)):
		# Check 1-step extensions of witness_seq that still preserve goal + constraints!
		for extra_id in ingredients_by_id.keys():
			var ext_seq: Array = witness_seq.duplicate()
			ext_seq.append(str(extra_id))
			var ext_sim: Dictionary = RuleEngine.run_sequence(
				str(ext_seq[0]), ext_seq.slice(1), ingredients_by_id, world_def.get("rules", []), max_properties
			)
			if bool(ext_sim.get("ok", false)):
				var ext_eval: Dictionary = GoalEvaluator.evaluate_attempt(
					puzzle_def, ext_seq, ext_sim, ingredients_by_id
				)
				if bool(ext_eval.get("solved", false)):
					alt_keys["->".join(PackedStringArray(ext_seq))] = true
					if alt_keys.size() >= 3:
						break

	var ptype: String = str(puzzle_def.get("puzzle_type", "restoration"))
	var justified_unique: bool = (ptype == "sequence" or ptype == "optimization")

	return {
		"valid": errors.is_empty(),
		"errors": errors,
		"alternative_solutions_count": alt_keys.size(),
		"has_alternatives_or_justified": (alt_keys.size() > 0) or justified_unique,
	}


static func to_player_safe_view(puzzle_def: Dictionary, unlocked_clues_count: int = 2) -> Dictionary:
	# Strictly omits `solution` so player UI NEVER receives the recipe!
	var safe_clues: Array = []
	var visible_clues: Array = []
	var raw_clues: Array = puzzle_def.get("clues", [])
	for idx in range(raw_clues.size()):
		var c: Dictionary = raw_clues[idx]
		var is_open: bool = bool(c.get("unlocked_by_default", false)) or (idx < unlocked_clues_count)
		if is_open:
			var open_entry: Dictionary = {
				"id": c.get("id", ""),
				"type": c.get("type", ""),
				"unlocked": true,
				"text_ru": c.get("text_ru", ""),
				"text_en": c.get("text_en", ""),
			}
			safe_clues.append(open_entry)
			visible_clues.append(open_entry)
		else:
			safe_clues.append({
				"id": c.get("id", ""),
				"type": c.get("type", ""),
				"unlocked": false,
				"text_ru": "",
				"text_en": "",
			})

	var ptype: String = str(puzzle_def.get("puzzle_type", puzzle_def.get("type", "restoration")))
	var j_notes: Array = puzzle_def.get("journal_fragments", puzzle_def.get("alchemist_notes", []))
	return {
		"id": puzzle_def.get("id", ""),
		"order_number": puzzle_def.get("order_number", 1),
		"type": ptype,
		"puzzle_type": ptype,
		"difficulty": puzzle_def.get("difficulty", 1),
		"title_ru": puzzle_def.get("title_ru", ""),
		"title_en": puzzle_def.get("title_en", ""),
		"story_ru": puzzle_def.get("story_ru", ""),
		"story_en": puzzle_def.get("story_en", ""),
		"goal": puzzle_def.get("goal", {}).duplicate(true),
		"constraints": puzzle_def.get("constraints", {}).duplicate(true),
		"journal_fragments": j_notes.duplicate(true),
		"alchemist_notes": j_notes.duplicate(true),
		"clues": safe_clues,
		"visible_clues": visible_clues,
		"open_clues_count": visible_clues.size(),
		"locked_clues_count": maxi(0, raw_clues.size() - visible_clues.size()),
		"unlocked_clues_count": visible_clues.size(),
		"total_clues_count": raw_clues.size(),
	}
