class_name TestIntegration
extends RefCounted
## Section 11.4 — End-to-End Integration Tests:
## World creation -> Experiments -> Discovery isolation/confirmation/mastery ->
## Adaptive Difficulty -> Atomic Save -> Corrupted Save Recovery -> Restore -> Replay.


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]
	var world: Dictionary = SeedGenerator.generate_world(
		"48291", "2.0.0", catalogs["properties_list"], catalogs["ingredients_list"], wcfg, bal
	)

	var exp_mgr: ExperimentManager = ExperimentManager.new()
	exp_mgr.configure(world, catalogs["ingredients_by_id"], wcfg)
	var disc_mgr: DiscoveryManager = DiscoveryManager.new(bal.get("discovery", {}))
	var inv_mgr: InventoryManager = InventoryManager.new(
		catalogs["base_ingredient_ids"], catalogs["all_ingredient_ids"]
	)
	var res_mgr: ResearchManager = ResearchManager.new(
		catalogs["properties_by_id"], catalogs["ingredients_list"]
	)
	var diff_mgr: DifficultyManager = DifficultyManager.new(bal.get("difficulty", {}))
	var loc: LocalizationService = LocalizationService.new(catalogs, "ru")
	var solver: CombinationSolver = CombinationSolver.new(4)

	# Pick a known common rule from world["rules"] whose input_property is on a base substance.
	var target_rule: Dictionary = {}
	var base_a: String = ""
	var base_b: String = ""
	for r in world["rules"]:
		if str(r.get("category", "")) != "standard":
			continue
		var in_p: String = str(r["input_property"])
		var reag: String = str(r["reagent"])
		var holders: Array[String] = []
		for bid in catalogs["base_ingredient_ids"]:
			var bprops: Array = catalogs["ingredients_by_id"][bid]["properties"]
			if bprops.has(in_p) and bid != reag:
				holders.append(bid)
		if holders.size() >= 2:
			target_rule = r
			base_a = holders[0]
			base_b = holders[1]
			break

	t.check(not target_rule.is_empty(), "11.4 Found testable rule across two base substances")
	var reag_id: String = str(target_rule["reagent"])
	var in_prop: String = str(target_rule["input_property"])

	# Conduct Experiment 1 -> Discovery registered as Observed.
	var run1: Dictionary = exp_mgr.run_complete_experiment(base_a, [reag_id], 1700000100)
	t.check(bool(run1["ok"]), "11.4.2 Experiment 1 executed")
	inv_mgr.record_ingredient_used(base_a)
	inv_mgr.record_ingredient_used(reag_id)
	res_mgr.register_properties(run1["experiment"]["result"], run1["experiment"]["id"])
	disc_mgr.register_experiment_steps(run1["experiment"]["id"], run1["steps"])
	t.check_eq(
		disc_mgr.get_rule_status(in_prop, reag_id),
		DiscoveryManager.STATUS_OBSERVED,
		"11.4.3 First observation sets status to observed (not prematurely mastered/confirmed)"
	)

	# Conduct Experiment 2 on second base substance -> Isolates & upgrades to Confirmed!
	var run2: Dictionary = exp_mgr.run_complete_experiment(base_b, [reag_id], 1700000200)
	t.check(bool(run2["ok"]), "11.4.2 Experiment 2 executed")
	disc_mgr.register_experiment_steps(run2["experiment"]["id"], run2["steps"])
	t.check_eq(
		disc_mgr.get_rule_status(in_prop, reag_id),
		DiscoveryManager.STATUS_CONFIRMED,
		"11.4.3 Isolating second experiment confirms rule"
	)

	# Verify Adaptive Difficulty never mutates world rules.
	var hash_before_hint: String = SeedGenerator.compute_world_hash(
		world["normalized_seed"], world["generator_version"], world["ruleset_version"], world["rules"]
	)
	var hint: Dictionary = diff_mgr.generate_hint(
		true, world, solver, disc_mgr, res_mgr, loc, catalogs
	)
	var hash_after_hint: String = SeedGenerator.compute_world_hash(
		world["normalized_seed"], world["generator_version"], world["ruleset_version"], world["rules"]
	)
	t.check(bool(hint["available"]), "11.4 Explicit hint request returns level 1 guidance")
	t.check_eq(hash_before_hint, hash_after_hint, "11.4 Adaptive hint never alters world rules")

	# Atomic Save -> Backup Rotation -> Corrupted Primary Recovery -> Restore -> Replay!
	var primary_p: String = "user://test_savegame.json"
	var tmp_p: String = "user://test_savegame.tmp.json"
	var bak_p: String = "user://test_savegame.bak.json"

	var payload1: Dictionary = SaveManager.build_save_payload(
		world, exp_mgr, disc_mgr, inv_mgr, res_mgr, diff_mgr, {"adaptive_hints": true, "locale": "ru"}
	)
	var s_res1: Dictionary = SaveManager.save_atomic(payload1, primary_p, tmp_p, bak_p)
	t.check(bool(s_res1["ok"]), "11.4.4 First atomic save succeeds")

	# Second save rotates payload1 into backup!
	var s_res2: Dictionary = SaveManager.save_atomic(payload1, primary_p, tmp_p, bak_p)
	t.check(bool(s_res2["ok"]), "11.4.4 Second atomic save rotates backup")

	# Corrupt primary file and verify automatic recovery from backup!
	var bad_f: FileAccess = FileAccess.open(primary_p, FileAccess.WRITE)
	bad_f.store_string("{corrupted_json_truncated...")
	bad_f.close()

	var recovered: Dictionary = SaveManager.load_with_backup_recovery(primary_p, bak_p)
	t.check(bool(recovered["ok"]), "11.4.6 Corrupted save automatically recovers from backup")
	t.check(bool(recovered["recovered_from_backup"]), "11.4.6 Recovery flag set accurately")

	# Restore into fresh managers (simulating app restart) and replay experiment!
	var exp_mgr_restored: ExperimentManager = ExperimentManager.new()
	exp_mgr_restored.configure(world, catalogs["ingredients_by_id"], wcfg)
	exp_mgr_restored.restore_experiments(recovered["data"]["experiments"])

	var disc_mgr_restored: DiscoveryManager = DiscoveryManager.new(bal.get("discovery", {}))
	disc_mgr_restored.restore_from_array(recovered["data"]["discoveries"])

	t.check_eq(
		disc_mgr_restored.get_rule_status(in_prop, reag_id),
		DiscoveryManager.STATUS_CONFIRMED,
		"11.4.6 Confirmed discovery preserved across restart"
	)

	var replay_res: Dictionary = exp_mgr_restored.replay_experiment("exp_00001", false)
	t.check(bool(replay_res["ok"]), "11.4.7 Logged experiment replays cleanly after restore")
	t.check(
		bool(replay_res["matches_original"]),
		"11.4.7 Replayed experiment produces identical canonical result"
	)

	# Cleanup test save files
	DirAccess.remove_absolute(ProjectSettings.globalize_path(primary_p))
	DirAccess.remove_absolute(ProjectSettings.globalize_path(bak_p))
