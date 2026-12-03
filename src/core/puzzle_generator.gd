class_name PuzzleGenerator
extends RefCounted
## Reverse puzzle generator: Rules -> Solver Trajectories -> Analyzed Recipes ->
## 20 Guaranteed-Solvable Alchemical Commissions spanning 5 puzzle types & difficulty progression.

const PUZZLE_TYPES: Array[String] = [
	"restoration",
	"sequence",
	"constraints",
	"optimization",
	"multistage",
]


static func generate_campaign_puzzles(
	world_def: Dictionary,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary,
	base_ingredient_ids: Array,
	world_config: Dictionary = {},
	balance_config: Dictionary = {}
) -> Array:
	var puzzle_bal: Dictionary = balance_config.get("puzzles", {})
	var target_count: int = int(puzzle_bal.get("campaign_count", 20))
	var max_props: int = int(world_config.get("max_mixture_properties", 8))
	var max_puzzle_ops: int = int(world_config.get("max_puzzle_operations", 6))

	var rng: DeterministicRng = DeterministicRng.new(
		str(world_def.get("normalized_seed", "48291")) + "::puzzles",
		str(world_def.get("generator_version", "2.0.0"))
	)

	# 1. Explore reachable reaction trajectories via CombinationSolver (depth 1..4 -> 2..5 ingredients).
	var solver: CombinationSolver = CombinationSolver.new(4)
	var all_ing_ids: Array = ingredients_by_id.keys()
	all_ing_ids.sort()

	var report: Dictionary = solver.explore_world(
		world_def,
		ingredients_by_id,
		base_ingredient_ids,
		all_ing_ids,
		{"max_depth": 4, "max_states": 4000, "max_properties": max_props, "use_cache": false}
	)

	var candidates: Array = []
	var states_dict: Dictionary = report.get("states", {})
	var state_keys: Array = states_dict.keys()
	state_keys.sort()

	for skey in state_keys:
		var st_entry: Dictionary = states_dict[skey]
		var depth: int = int(st_entry.get("depth", 0))
		if depth < 1 or (1 + depth) > max_puzzle_ops:
			continue
		var full_seq: Array = [str(st_entry["initial_ingredient"])]
		full_seq.append_array(st_entry.get("sequence", []))

		var analysis: Dictionary = RecipeAnalyzer.analyze_sequence(
			full_seq, world_def, ingredients_by_id, properties_by_id, max_props
		)
		if not bool(analysis.get("ok", false)):
			continue
		if analysis.get("transitions", []).is_empty():
			continue
		if analysis.get("derived_properties", []).is_empty():
			continue
		candidates.append(analysis)

	# Also add pure 2-component order-pair trajectories (including Modifier->Base like Fire->Water!)
	for r in world_def.get("rules", []):
		if str(r.get("category", "")) != "order":
			continue
		var req_p: Array = r.get("trigger", {}).get("required_properties", [])
		var reag_b: String = str(r.get("reagent", ""))
		if req_p.is_empty():
			continue
		for ing_a in all_ing_ids:
			if ing_a == reag_b:
				continue
			if ingredients_by_id[ing_a].get("properties", []).has(str(req_p[0])):
				var o_seq: Array = [ing_a, reag_b]
				var o_an: Dictionary = RecipeAnalyzer.analyze_sequence(
					o_seq, world_def, ingredients_by_id, properties_by_id, max_props
				)
				if bool(o_an.get("ok", false)) and not o_an.get("transitions", []).is_empty():
					candidates.append(o_an)
				break

	# Sort deterministically by difficulty, then canonical final properties.
	var shuffled_cands: Array = rng.shuffle_copy(candidates)
	shuffled_cands.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var da: int = int(a.get("difficulty", 1))
		var db: int = int(b.get("difficulty", 1))
		if da != db:
			return da < db
		return "|".join(PackedStringArray(a["final_properties"])) < "|".join(PackedStringArray(b["final_properties"]))
	)

	var puzzles: Array = []
	var used_goal_signatures: Dictionary = {}

	# Build 20 varied puzzles progressing cleanly in difficulty (Levels 1..5 core + 6..8 master).
	for idx in range(shuffled_cands.size()):
		if puzzles.size() >= target_count:
			break
		var cand: Dictionary = shuffled_cands[idx]
		var order_num: int = puzzles.size() + 1
		var desired_ptype: String = PUZZLE_TYPES[(order_num - 1) % PUZZLE_TYPES.size()]

		var puzzle: Dictionary = _build_puzzle_from_analysis(
			order_num,
			desired_ptype,
			cand,
			properties_by_id,
			ingredients_by_id,
			max_puzzle_ops,
			rng
		)
		var g_sig: String = (
			"|".join(PackedStringArray(puzzle["goal"]["required_properties"]))
			+ "!"
			+ "|".join(PackedStringArray(puzzle["goal"]["forbidden_properties"]))
			+ "@"
			+ puzzle["puzzle_type"]
		)
		if used_goal_signatures.has(g_sig):
			continue

		var val: Dictionary = PuzzleValidator.validate_puzzle(
			puzzle, world_def, ingredients_by_id, shuffled_cands.slice(0, 60), max_props
		)
		if bool(val.get("valid", false)):
			used_goal_signatures[g_sig] = true
			puzzle["alternative_solutions_count"] = int(val.get("alternative_solutions_count", 0))
			puzzles.append(puzzle)

	# Re-number cleanly sorted by difficulty 1 -> 8 so campaign progression feels natural!
	puzzles.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if int(a["difficulty"]) != int(b["difficulty"]):
			return int(a["difficulty"]) < int(b["difficulty"])
		return str(a["id"]) < str(b["id"])
	)
	for i in range(puzzles.size()):
		puzzles[i]["order_number"] = i + 1
		puzzles[i]["id"] = "puzzle_%03d" % (i + 1)

	return puzzles


static func _build_puzzle_from_analysis(
	order_num: int,
	desired_type: String,
	analysis: Dictionary,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary,
	max_puzzle_ops: int,
	rng: DeterministicRng
) -> Dictionary:
	var final_props: Array = analysis["final_properties"]
	var derived: Array = analysis["derived_properties"]
	var seq: Array = analysis["ingredients"]
	var ing_cats: Array = analysis["ingredient_categories"]
	var react_cats: Array = analysis["reaction_categories"]
	var order_sens: bool = bool(analysis["is_order_sensitive"])

	# Choose actual puzzle_type compatible with this trajectory's properties.
	var ptype: String = desired_type
	if ptype == "sequence" and not order_sens:
		ptype = "restoration"
	if ptype == "multistage" and seq.size() < 3:
		ptype = "constraints"

	# Select 2-3 meaningful target required_properties (always including a synthesized derived property!).
	var req_props: Array[String] = []
	if not derived.is_empty():
		req_props.append(str(derived[derived.size() - 1]))
	for p in rng.shuffle_copy(final_props):
		if req_props.size() >= (2 if order_num <= 8 else 3):
			break
		if not req_props.has(str(p)):
			req_props.append(str(p))
	req_props = StateCanonicalizer.canonicalize(req_props)

	# Select 1 forbidden_property (not in final_props!) for `constraints`, `catalyst`, or higher difficulty.
	var forb_props: Array[String] = []
	if ptype == "constraints" or order_num >= 4:
		var hazard_pool: Array[String] = [
			"acidic",
			"instability",
			"toxicity",
			"smoke",
			"brittleness",
			"corrosion",
		]
		for hz in rng.shuffle_copy(hazard_pool):
			if properties_by_id.has(str(hz)) and not final_props.has(str(hz)):
				forb_props.append(str(hz))
				break

	var req_cats: Array[String] = []
	if ing_cats.has("catalyst") or react_cats.has("catalyst"):
		req_cats.append("catalyst")

	# Allow +1 slack operation on non-optimization puzzles so creative alternative paths are rewarded!
	var max_ops: int = (
		seq.size()
		if ptype == "optimization"
		else mini(max_puzzle_ops, seq.size() + 1)
	)

	var goal: Dictionary = {
		"required_properties": req_props,
		"forbidden_properties": forb_props,
	}
	var constraints: Dictionary = {
		"max_operations": max_ops,
		"required_categories": req_cats,
		"exact_sequence": false,
	}

	var clue_bundle: Dictionary = ClueGenerator.generate_clues_and_notes(
		goal, constraints, analysis, properties_by_id, ingredients_by_id
	)

	var flavor: Dictionary = _generate_order_flavor(
		order_num, ptype, req_props, forb_props, properties_by_id
	)

	var diff: int = int(analysis.get("difficulty", 1))
	if not forb_props.is_empty() and diff < 6 and order_num > 12:
		diff = maxi(diff, 6)

	return {
		"id": "puzzle_%03d" % order_num,
		"order_number": order_num,
		"puzzle_type": ptype,
		"difficulty": clampi(diff, 1, 8),
		"title_ru": flavor["title_ru"],
		"title_en": flavor["title_en"],
		"story_ru": flavor["story_ru"],
		"story_en": flavor["story_en"],
		"goal": goal,
		"constraints": constraints,
		"solution": {
			"ingredients": seq.duplicate(),
		},
		"journal_fragments": clue_bundle["journal_fragments"],
		"clues": clue_bundle["clues"],
	}


static func _generate_order_flavor(
	order_num: int,
	ptype: String,
	req_props: Array[String],
	forb_props: Array[String],
	properties_by_id: Dictionary
) -> Dictionary:
	var primary_id: String = req_props[0] if not req_props.is_empty() else "ethereality"
	var primary_ru: String = str(properties_by_id.get(primary_id, {}).get("name_ru", primary_id))
	var primary_en: String = str(properties_by_id.get(primary_id, {}).get("name_en", primary_id))

	var req_ru: PackedStringArray = PackedStringArray()
	var req_en: PackedStringArray = PackedStringArray()
	for rp in req_props:
		req_ru.append("«" + str(properties_by_id.get(rp, {}).get("name_ru", rp)) + "»")
		req_en.append("'" + str(properties_by_id.get(rp, {}).get("name_en", rp)) + "'")

	var forb_clause_ru: String = ""
	var forb_clause_en: String = ""
	if not forb_props.is_empty():
		var f_id: String = forb_props[0]
		forb_clause_ru = " Примесь свойства «%s» категорически недопустима." % str(
			properties_by_id.get(f_id, {}).get("name_ru", f_id)
		)
		forb_clause_en = " Any trace of '%s' will ruin the commission." % str(
			properties_by_id.get(f_id, {}).get("name_en", f_id)
		)

	var prefix_ru: Dictionary = {
		"restoration": "Эликсир",
		"sequence": "Формула порядка",
		"constraints": "Чистый состав",
		"optimization": "Лаконичный синтез",
		"multistage": "Высший дистиллят",
	}
	var prefix_en: Dictionary = {
		"restoration": "Elixir",
		"sequence": "Order Formula",
		"constraints": "Purified Compound",
		"optimization": "Compact Synthesis",
		"multistage": "Grand Distillate",
	}

	var ru_tpl: String = (
		"«Мне требуется образец, объединяющий свойства %s.%s "
		+ "Восстанови последовательность смешивания по законам этого мира»."
	)
	var en_tpl: String = (
		"\"I require a compound uniting %s.%s "
		+ "Reconstruct a valid mixing sequence using the hidden laws of this world.\""
	)
	return {
		"title_ru": "Заказ №%02d • %s: %s" % [order_num, prefix_ru.get(ptype, "Образец"), primary_ru],
		"title_en": "Order #%02d • %s: %s" % [order_num, prefix_en.get(ptype, "Sample"), primary_en],
		"story_ru": ru_tpl % [", ".join(req_ru), forb_clause_ru],
		"story_en": en_tpl % [", ".join(req_en), forb_clause_en],
	}
