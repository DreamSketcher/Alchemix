class_name TestCombinationSolver
extends RefCounted
## Section 11.3 — Mandatory Solver Tests (state merging, path replay, unreachability,
## search limits, cancellation, and cache integrity).


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var ings_by_id: Dictionary = {
		"a": {"id": "a", "properties": ["p1", "p2"]},
		"b": {"id": "b", "properties": ["p2", "p1"]},
		"c": {"id": "c", "properties": ["p3"]},
	}
	var synthetic_world: Dictionary = {
		"seed": "SYNTH",
		"generator_version": "1.0.0",
		"ruleset_version": "1.0.0",
		"world_hash": "synth_hash_01",
		"rules": [
			{"input_property": "p1", "reagent": "c", "output_property": "goal_prop", "category": "common"},
		],
	}

	var solver: CombinationSolver = CombinationSolver.new(8)

	# 1. Identical canonical states from different bases are merged.
	var rep: Dictionary = solver.explore_world(
		synthetic_world, ings_by_id, ["a", "b"], ["c"], {"max_depth": 2, "use_cache": false}
	)
	t.check_eq(
		int(rep["stats"]["unique_states"]),
		2,
		"11.3.1 Equivalent canonical states [p1,p2] and [p2,p1] merge into 1 initial state (+1 derived)"
	)

	# 2. Found path is genuinely reproducible in RuleEngine on a real Seed world.
	var real_world: Dictionary = SeedGenerator.generate_world(
		"48291",
		"1.0.0",
		catalogs["properties_list"],
		catalogs["ingredients_list"],
		catalogs["world_config"],
		catalogs["balance"]
	)
	var real_solver: CombinationSolver = CombinationSolver.new(8)
	var path_res: Dictionary = real_solver.find_path_to_property(
		"philosopher_spark",
		real_world,
		catalogs["ingredients_by_id"],
		catalogs["base_ingredient_ids"],
		catalogs["all_ingredient_ids"],
		{"max_depth": 3, "max_states": 4000}
	)
	t.check(bool(path_res["found"]), "11.3.2 Solver finds path to mythic property philosopher_spark")
	if bool(path_res["found"]):
		var sim: Dictionary = RuleEngine.run_sequence(
			str(path_res["initial_ingredient"]),
			path_res["sequence"],
			catalogs["ingredients_by_id"],
			real_world["rules"],
			int(catalogs["world_config"]["max_mixture_properties"])
		)
		t.check(bool(sim["ok"]), "11.3.2 Replaying solver path succeeds in RuleEngine")
		t.check(
			sim["final_state"].has_property("philosopher_spark"),
			"11.3.2 Replayed solver path actually produces philosopher_spark"
		)

	# 3. Unreachable property is never falsely claimed reachable.
	var unreach: Dictionary = solver.find_path_to_property(
		"impossible_omega", synthetic_world, ings_by_id, ["a"], ["c"], {"max_depth": 3}
	)
	t.check(not bool(unreach["found"]), "11.3.3 Unreachable property returns found=false")

	# 4. Search limits (`max_states`, `max_depth`) are strictly respected.
	var limited: Dictionary = real_solver.explore_world(
		real_world,
		catalogs["ingredients_by_id"],
		catalogs["base_ingredient_ids"],
		catalogs["all_ingredient_ids"],
		{"max_depth": 1, "max_states": 12, "use_cache": false}
	)
	t.check(
		int(limited["stats"]["states_explored"]) <= 12,
		"11.3.4 Solver respects max_states limit"
	)
	t.check(
		int(limited["stats"]["max_depth_reached"]) <= 1,
		"11.3.4 Solver respects max_depth limit"
	)

	# 5. Cancellation stops search cleanly.
	real_solver.reset_cancel()
	var cancelled_rep: Dictionary = real_solver.explore_world(
		real_world,
		catalogs["ingredients_by_id"],
		catalogs["base_ingredient_ids"],
		catalogs["all_ingredient_ids"],
		{"max_depth": 3, "max_states": 5000, "cancel_after_states": 5, "use_cache": false}
	)
	t.check(bool(cancelled_rep["stats"]["cancelled"]), "11.3.5 Solver cancellation flag works")
	t.check_eq(int(cancelled_rep["stats"]["states_explored"]), 5, "11.3.5 Stopped right at cancel bound")
	real_solver.reset_cancel()

	# 6. Cache returns identical results without distorting computations.
	real_solver.clear_cache()
	var fresh_res: Dictionary = real_solver.explore_world(
		real_world,
		catalogs["ingredients_by_id"],
		catalogs["base_ingredient_ids"],
		catalogs["all_ingredient_ids"],
		{"max_depth": 2, "max_states": 3000, "use_cache": true}
	)
	var cached_res: Dictionary = real_solver.explore_world(
		real_world,
		catalogs["ingredients_by_id"],
		catalogs["base_ingredient_ids"],
		catalogs["all_ingredient_ids"],
		{"max_depth": 2, "max_states": 3000, "use_cache": true}
	)
	t.check(bool(cached_res["stats"]["from_cache"]), "11.3.6 Second identical query hits solver cache")
	t.check_eq(
		fresh_res["reachable_properties"],
		cached_res["reachable_properties"],
		"11.3.6 Cached solver output matches uncached computation identically"
	)
