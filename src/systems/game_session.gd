extends Node
## Autoload coordinator (`GameSession`) connecting data catalogs, Core modules,
## Puzzle Campaign systems, Recipe Composer, and 2D UI screens.

signal world_ready(world_def: Dictionary)
signal crucible_changed(state_info: Dictionary)
signal experiment_recorded(experiment: Dictionary, discovery_events: Array)
signal order_changed(order_view: Dictionary)
signal hint_published(hint_info: Dictionary)
signal settings_updated(settings: Dictionary)
signal save_status_changed(result: Dictionary)

var catalogs: Dictionary = {}
var loc: LocalizationService = null
var solver: CombinationSolver = null
var experiment_mgr: ExperimentManager = null
var discovery_mgr: DiscoveryManager = null
var inventory_mgr: InventoryManager = null
var research_mgr: ResearchManager = null
var difficulty_mgr: DifficultyManager = null
var puzzle_mgr: PuzzleManager = null

var current_world: Dictionary = {}
var planned_sequence: Array[String] = []
var last_run_outcome: Dictionary = {}
var last_hint: Dictionary = {}
var settings: Dictionary = {
	"adaptive_hints": true,
	"locale": "ru",
}


func _ready() -> void:
	initialize_systems()


func initialize_systems(data_dir: String = "res://data") -> void:
	catalogs = CatalogLoader.load_all_catalogs(data_dir)
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var balance_cfg: Dictionary = catalogs.get("balance", {})

	var default_locale: String = str(world_cfg.get("default_locale", "ru"))
	settings["locale"] = default_locale
	loc = LocalizationService.new(catalogs, default_locale)

	var solver_bal: Dictionary = balance_cfg.get("solver", {})
	solver = CombinationSolver.new(int(solver_bal.get("cache_capacity", 16)))
	discovery_mgr = DiscoveryManager.new(balance_cfg.get("discovery", {}))
	inventory_mgr = InventoryManager.new(
		catalogs.get("base_ingredient_ids", []), catalogs.get("all_ingredient_ids", [])
	)
	research_mgr = ResearchManager.new(
		catalogs.get("properties_by_id", {}), catalogs.get("ingredients_list", [])
	)
	difficulty_mgr = DifficultyManager.new(balance_cfg.get("difficulty", {}))
	experiment_mgr = ExperimentManager.new()
	puzzle_mgr = PuzzleManager.new()


func create_new_world(seed_input: String, auto_save: bool = true) -> Dictionary:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var balance_cfg: Dictionary = catalogs.get("balance", {})
	var gen_ver: String = str(world_cfg.get("generator_version", "2.0.0"))

	current_world = SeedGenerator.generate_world(
		seed_input,
		gen_ver,
		catalogs.get("properties_list", []),
		catalogs.get("ingredients_list", []),
		world_cfg,
		balance_cfg
	)

	var generated_puzzles: Array = PuzzleGenerator.generate_campaign_puzzles(
		current_world,
		catalogs.get("properties_by_id", {}),
		catalogs.get("ingredients_by_id", {}),
		catalogs.get("base_ingredient_ids", []),
		world_cfg,
		balance_cfg
	)

	solver.clear_cache()
	solver.reset_cancel()
	discovery_mgr.clear()
	inventory_mgr.clear()
	research_mgr.clear(catalogs.get("ingredients_list", []))
	difficulty_mgr.reset(int(Time.get_unix_time_from_system()))
	difficulty_mgr.adaptive_hints_enabled = bool(settings.get("adaptive_hints", true))
	experiment_mgr.reset_all()
	experiment_mgr.configure(current_world, catalogs.get("ingredients_by_id", {}), world_cfg)
	puzzle_mgr.configure_campaign(generated_puzzles, balance_cfg.get("puzzles", {}))
	planned_sequence.clear()
	last_run_outcome = {}
	last_hint = {}

	if auto_save:
		save_current_game()

	world_ready.emit(current_world)
	order_changed.emit(puzzle_mgr.get_active_player_view())
	return current_world


func peek_saved_summary() -> Dictionary:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var loaded: Dictionary = SaveManager.load_with_backup_recovery(
		str(world_cfg.get("save_file_path", "user://savegame.json")),
		str(world_cfg.get("save_backup_path", "user://savegame.bak.json"))
	)
	if not bool(loaded.get("ok", false)):
		return {"exists": false}
	var data: Dictionary = loaded["data"]
	var prog: Dictionary = data.get("progress", {})
	return {
		"exists": true,
		"seed": str(data.get("world", {}).get("seed", "")),
		"experiments_count": int(prog.get("experiments_count", 0)),
		"discoveries_count": int(prog.get("discoveries_count", 0)),
		"solved_puzzles_count": int(prog.get("solved_puzzles_count", 0)),
		"total_puzzles_count": int(prog.get("total_puzzles_count", 20)),
		"recovered_from_backup": bool(loaded.get("recovered_from_backup", false)),
	}


func load_saved_world() -> Dictionary:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var loaded: Dictionary = SaveManager.load_with_backup_recovery(
		str(world_cfg.get("save_file_path", "user://savegame.json")),
		str(world_cfg.get("save_backup_path", "user://savegame.bak.json"))
	)
	if not bool(loaded.get("ok", false)):
		return loaded

	restore_from_payload(loaded["data"])
	world_ready.emit(current_world)
	order_changed.emit(puzzle_mgr.get_active_player_view())
	return loaded


func restore_from_payload(data: Dictionary) -> void:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var balance_cfg: Dictionary = catalogs.get("balance", {})
	var saved_world: Dictionary = data.get("world", {})

	if saved_world.has("rules") and not saved_world.get("rules", []).is_empty():
		current_world = saved_world.duplicate(true)
	else:
		current_world = SeedGenerator.generate_world(
			str(saved_world.get("seed", "")),
			str(saved_world.get("generator_version", "2.0.0")),
			catalogs.get("properties_list", []),
			catalogs.get("ingredients_list", []),
			world_cfg,
			balance_cfg
		)

	var generated_puzzles: Array = PuzzleGenerator.generate_campaign_puzzles(
		current_world,
		catalogs.get("properties_by_id", {}),
		catalogs.get("ingredients_by_id", {}),
		catalogs.get("base_ingredient_ids", []),
		world_cfg,
		balance_cfg
	)

	var saved_settings: Dictionary = data.get("settings", {})
	settings["adaptive_hints"] = bool(saved_settings.get("adaptive_hints", true))
	settings["locale"] = str(saved_settings.get("locale", settings.get("locale", "ru")))
	loc.set_locale(str(settings["locale"]))

	solver.clear_cache()
	solver.reset_cancel()
	experiment_mgr.reset_all()
	experiment_mgr.configure(current_world, catalogs.get("ingredients_by_id", {}), world_cfg)
	experiment_mgr.restore_experiments(data.get("experiments", []))
	discovery_mgr.restore_from_array(data.get("discoveries", []))
	inventory_mgr.restore_from_dict(data.get("inventory", {}))
	research_mgr.restore_from_dict(data.get("research", {}), catalogs.get("ingredients_list", []))
	difficulty_mgr.restore_from_dict(data.get("difficulty", {}))
	difficulty_mgr.adaptive_hints_enabled = bool(settings["adaptive_hints"])
	puzzle_mgr.configure_campaign(generated_puzzles, balance_cfg.get("puzzles", {}))
	puzzle_mgr.restore_from_dict(data.get("puzzles", {}))
	planned_sequence.clear()
	last_run_outcome = {}


func save_current_game() -> Dictionary:
	if current_world.is_empty():
		return {"ok": false, "error": "no_active_world"}
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var payload: Dictionary = SaveManager.build_save_payload(
		current_world,
		experiment_mgr,
		discovery_mgr,
		inventory_mgr,
		research_mgr,
		difficulty_mgr,
		settings,
		puzzle_mgr
	)
	var res: Dictionary = SaveManager.save_atomic(
		payload,
		str(world_cfg.get("save_file_path", "user://savegame.json")),
		str(world_cfg.get("save_tmp_path", "user://savegame.tmp.json")),
		str(world_cfg.get("save_backup_path", "user://savegame.bak.json"))
	)
	save_status_changed.emit(res)
	return res


# --- Recipe Sequence Composer & Hypothesis Execution ---
func append_to_planned_sequence(ingredient_id: String) -> bool:
	var max_ops: int = int(catalogs.get("world_config", {}).get("max_experiment_components", 6))
	var active_order: Dictionary = puzzle_mgr.get_active_player_view()
	if not active_order.is_empty():
		max_ops = mini(max_ops, int(active_order.get("constraints", {}).get("max_operations", max_ops)))
	if planned_sequence.size() >= max_ops:
		return false
	planned_sequence.append(ingredient_id)
	crucible_changed.emit({"planned_sequence": planned_sequence.duplicate()})
	return true


func remove_planned_slot(index: int) -> void:
	if index >= 0 and index < planned_sequence.size():
		planned_sequence.remove_at(index)
		crucible_changed.emit({"planned_sequence": planned_sequence.duplicate()})


func swap_planned_slots(index_a: int, index_b: int) -> void:
	if (
		index_a >= 0
		and index_b >= 0
		and index_a < planned_sequence.size()
		and index_b < planned_sequence.size()
	):
		var tmp: String = planned_sequence[index_a]
		planned_sequence[index_a] = planned_sequence[index_b]
		planned_sequence[index_b] = tmp
		crucible_changed.emit({"planned_sequence": planned_sequence.duplicate()})


func clear_planned_sequence() -> void:
	planned_sequence.clear()
	crucible_changed.emit({"planned_sequence": []})


func execute_planned_sequence(auto_save: bool = true) -> Dictionary:
	var min_ops: int = int(catalogs.get("world_config", {}).get("min_experiment_components", 2))
	if planned_sequence.size() < min_ops:
		return {"ok": false, "error": "min_components_not_met", "min_components": min_ops}

	var base_id: String = planned_sequence[0]
	var tail: Array = planned_sequence.slice(1)
	var exp_res: Dictionary = experiment_mgr.run_complete_experiment(base_id, tail)
	if not bool(exp_res.get("ok", false)):
		difficulty_mgr.record_rejected_step()
		last_run_outcome = exp_res
		return exp_res

	var exp_rec: Dictionary = exp_res["experiment"]
	var steps: Array = exp_res["steps"]

	# Evaluate against active order via GoalEvaluator!
	var sim_for_eval: Dictionary = {
		"ok": true,
		"initial_state": MixtureState.from_properties(exp_rec.get("initial_properties", []), 0),
		"final_state": MixtureState.from_properties(exp_rec.get("result", []), tail.size()),
		"steps": steps,
	}
	var order_eval: Dictionary = puzzle_mgr.evaluate_active_order_attempt(
		planned_sequence,
		sim_for_eval,
		catalogs.get("ingredients_by_id", {}),
		bool(settings.get("adaptive_hints", true))
	)

	var core_outcome: Dictionary = _process_completed_experiment(exp_rec, steps, false)
	core_outcome["order_evaluation"] = order_eval
	core_outcome["steps"] = steps
	last_run_outcome = core_outcome

	if auto_save:
		save_current_game()
	if bool(order_eval.get("newly_solved", false)):
		order_changed.emit(puzzle_mgr.get_active_player_view())
	return core_outcome


func select_order(puzzle_id: String) -> void:
	if puzzle_mgr.set_active_puzzle(puzzle_id):
		planned_sequence.clear()
		last_run_outcome = {}
		order_changed.emit(puzzle_mgr.get_active_player_view())
		save_current_game()


func load_experiment_into_composer(experiment_id: String) -> bool:
	var exp_rec: Dictionary = experiment_mgr.get_experiment_by_id(experiment_id)
	if exp_rec.is_empty():
		return false
	planned_sequence.clear()
	planned_sequence.append(str(exp_rec["initial_ingredient"]))
	for r in exp_rec.get("sequence", []):
		planned_sequence.append(str(r))
	crucible_changed.emit({"planned_sequence": planned_sequence.duplicate()})
	return true


func request_hint(_explicit_user_click: bool = true) -> Dictionary:
	var hint_res: Dictionary = puzzle_mgr.request_active_hint(loc)
	last_hint = hint_res
	save_current_game()
	hint_published.emit(hint_res)
	order_changed.emit(puzzle_mgr.get_active_player_view())
	return hint_res


func set_adaptive_hints(enabled: bool) -> void:
	settings["adaptive_hints"] = enabled
	difficulty_mgr.adaptive_hints_enabled = enabled
	settings_updated.emit(settings)
	if not current_world.is_empty():
		save_current_game()


func set_ui_locale(new_locale: String) -> void:
	loc.set_locale(new_locale)
	settings["locale"] = loc.get_locale()
	settings_updated.emit(settings)
	if not current_world.is_empty():
		save_current_game()


func _process_completed_experiment(
	exp_rec: Dictionary, steps: Array, auto_save: bool
) -> Dictionary:
	var prev_samples_count: int = inventory_mgr.get_synthesized_samples().size()
	inventory_mgr.record_ingredient_used(str(exp_rec["initial_ingredient"]))
	for reag in exp_rec.get("sequence", []):
		inventory_mgr.record_ingredient_used(str(reag))
	inventory_mgr.record_synthesized_sample(str(exp_rec["id"]), exp_rec.get("result", []))
	var is_novel_sample: bool = inventory_mgr.get_synthesized_samples().size() > prev_samples_count

	var new_props: Array[String] = research_mgr.register_properties(
		exp_rec.get("result", []), str(exp_rec["id"])
	)
	var disc_events: Array = discovery_mgr.register_experiment_steps(str(exp_rec["id"]), steps)

	var made_discovery: bool = (not disc_events.is_empty()) or (not new_props.is_empty())
	difficulty_mgr.record_experiment_outcome(
		made_discovery,
		is_novel_sample,
		experiment_mgr.get_experiments_count(),
		int(Time.get_unix_time_from_system())
	)

	if auto_save:
		save_current_game()

	experiment_recorded.emit(exp_rec, disc_events)
	return {
		"ok": true,
		"experiment": exp_rec,
		"discovery_events": disc_events,
		"newly_unlocked_properties": new_props,
	}
