class_name TestPuzzleEngine
extends RefCounted
## Tests for Stage A-C Reverse Puzzle Engine (`ReactionRuleEngine`, `PuzzleGenerator`,
## `PuzzleValidator`, `GoalEvaluator`, `ClueGenerator`, and solution-hiding guarantees).


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	# 1. Order-sensitive reaction pair (`water -> fire = steam` vs `fire -> water = smoke`)
	var order_ings: Dictionary = {
		"water": {"id": "water", "category": "base", "properties": ["liquid", "moisture"]},
		"fire": {"id": "fire", "category": "modifier", "properties": ["heat"]},
		"crystal": {"id": "crystal", "category": "catalyst", "properties": ["crystallinity"]},
		"acid": {"id": "acid", "category": "base", "properties": ["acidic"]},
	}
	var order_rules: Array = [
		{
			"id": "r_steam",
			"trigger": {"reagent": "fire", "required_properties": ["moisture"], "forbidden_properties": []},
			"effects": [{"type": "transform_property", "from": "moisture", "to": "steam"}],
			"category": "order",
		},
		{
			"id": "r_smoke",
			"trigger": {"reagent": "water", "required_properties": ["heat"], "forbidden_properties": []},
			"effects": [{"type": "transform_property", "from": "heat", "to": "smoke"}],
			"category": "order",
		},
		{
			"id": "r_cat",
			"trigger": {
				"reagent": "crystal",
				"required_properties": ["heat", "steam"],
				"forbidden_properties": ["acidic"],
			},
			"effects": [{"type": "add_property", "property": "radiance"}],
			"category": "catalyst",
		},
	]

	var wf: Dictionary = ReactionRuleEngine.run_full_sequence(["water", "fire"], order_ings, order_rules, 8)
	var fw: Dictionary = ReactionRuleEngine.run_full_sequence(["fire", "water"], order_ings, order_rules, 8)
	t.check(wf["final_state"].has_property("steam"), "Order mechanic: Water -> Fire produces steam")
	t.check(fw["final_state"].has_property("smoke"), "Order mechanic: Fire -> Water produces smoke")
	t.check(not wf["final_state"].equals_state(fw["final_state"]), "Order mechanic: sequence order changes state")

	# 2. Catalyst rule fires when required pair present, blocked when forbidden property present
	var cat_ok: Dictionary = ReactionRuleEngine.run_full_sequence(
		["water", "fire", "crystal"], order_ings, order_rules, 8
	)
	t.check(cat_ok["final_state"].has_property("radiance"), "Catalyst fires when heat + steam present")

	var cat_blocked: Dictionary = ReactionRuleEngine.run_full_sequence(
		["water", "fire", "acid", "crystal"], order_ings, order_rules, 8
	)
	t.check(
		not cat_blocked["final_state"].has_property("radiance"),
		"Catalyst blocked when forbidden acidic impurity is present"
	)

	# 3. Campaign generation (20 puzzles, 100% solvable, Seed deterministic, solution hidden)
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]
	var world: Dictionary = SeedGenerator.generate_world(
		"48291", "2.0.0", catalogs["properties_list"], catalogs["ingredients_list"], wcfg, bal
	)
	var p_list_a: Array = PuzzleGenerator.generate_campaign_puzzles(
		world,
		catalogs["properties_by_id"],
		catalogs["ingredients_by_id"],
		catalogs["base_ingredient_ids"],
		wcfg,
		bal
	)
	var p_list_b: Array = PuzzleGenerator.generate_campaign_puzzles(
		world,
		catalogs["properties_by_id"],
		catalogs["ingredients_by_id"],
		catalogs["base_ingredient_ids"],
		wcfg,
		bal
	)
	t.check_eq(p_list_a.size(), 20, "First research campaign generates 20 puzzles")
	t.check_eq(
		JSON.stringify(p_list_a),
		JSON.stringify(p_list_b),
		"Puzzle campaign generation is 100% deterministic for Seed"
	)

	for p in p_list_a:
		var sol_seq: Array = p["solution"]["ingredients"]
		var sim: Dictionary = ReactionRuleEngine.run_full_sequence(
			sol_seq, catalogs["ingredients_by_id"], world["rules"], 8
		)
		var ev: Dictionary = GoalEvaluator.evaluate_attempt(p, sol_seq, sim, catalogs["ingredients_by_id"])
		t.check(bool(ev["solved"]), "Every generated puzzle is verified solvable: " + str(p["id"]))
		var safe_view: Dictionary = PuzzleValidator.to_player_safe_view(p, 2)
		t.check(not safe_view.has("solution"), "Player-safe view strictly strips internal solution")
