extends Node
## Autoload coordinator (`GameSession`) connecting data catalogs, Core modules,
## Game Systems, and UI screens without putting game math inside UI nodes.

signal world_ready(world_def: Dictionary)
signal crucible_changed(state_info: Dictionary)
signal experiment_recorded(experiment: Dictionary, discovery_events: Array)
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

var current_world: Dictionary = {}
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


func create_new_world(seed_input: String, auto_save: bool = true) -> Dictionary:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var balance_cfg: Dictionary = catalogs.get("balance", {})
	var gen_ver: String = str(world_cfg.get("generator_version", "1.0.0"))

	current_world = SeedGenerator.generate_world(
		seed_input,
		gen_ver,
		catalogs.get("properties_list", []),
		catalogs.get("ingredients_list", []),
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
	experiment_mgr.configure(
		current_world, catalogs.get("ingredients_by_id", {}), world_cfg
	)
	last_hint = {}

	if auto_save:
		save_current_game()

	world_ready.emit(current_world)
	return current_world


func has_saved_world() -> bool:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	return SaveManager.has_any_save(
		str(world_cfg.get("save_file_path", "user://savegame.json")),
		str(world_cfg.get("save_backup_path", "user://savegame.bak.json"))
	)


func peek_saved_summary() -> Dictionary:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var loaded: Dictionary = SaveManager.load_with_backup_recovery(
		str(world_cfg.get("save_file_path", "user://savegame.json")),
		str(world_cfg.get("save_backup_path", "user://savegame.bak.json"))
	)
	if not bool(loaded.get("ok", false)):
		return {"exists": false}
	var data: Dictionary = loaded["data"]
	return {
		"exists": true,
		"seed": str(data.get("world", {}).get("seed", "")),
		"experiments_count": int(data.get("progress", {}).get("experiments_count", 0)),
		"discoveries_count": int(data.get("progress", {}).get("discoveries_count", 0)),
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
	return loaded


func restore_from_payload(data: Dictionary) -> void:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var saved_world: Dictionary = data.get("world", {})

	# Version-safe restoration: keep saved rules if present, otherwise regenerate with saved generator_version!
	if saved_world.has("rules") and not saved_world.get("rules", []).is_empty():
		current_world = saved_world.duplicate(true)
	else:
		current_world = SeedGenerator.generate_world(
			str(saved_world.get("seed", "")),
			str(saved_world.get("generator_version", "1.0.0")),
			catalogs.get("properties_list", []),
			catalogs.get("ingredients_list", []),
			world_cfg,
			catalogs.get("balance", {})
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
	research_mgr.restore_from_dict(
		data.get("research", {}), catalogs.get("ingredients_list", [])
	)
	difficulty_mgr.restore_from_dict(data.get("difficulty", {}))
	difficulty_mgr.adaptive_hints_enabled = bool(settings["adaptive_hints"])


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
		settings
	)
	var res: Dictionary = SaveManager.save_atomic(
		payload,
		str(world_cfg.get("save_file_path", "user://savegame.json")),
		str(world_cfg.get("save_tmp_path", "user://savegame.tmp.json")),
		str(world_cfg.get("save_backup_path", "user://savegame.bak.json"))
	)
	save_status_changed.emit(res)
	return res


func select_crucible_base(base_id: String) -> Dictionary:
	var res: Dictionary = experiment_mgr.start_mixture(base_id)
	if bool(res.get("ok", false)):
		crucible_changed.emit(res)
	return res


func add_crucible_reagent(reagent_id: String) -> Dictionary:
	var res: Dictionary = experiment_mgr.add_reagent_to_crucible(reagent_id)
	if not bool(res.get("ok", false)):
		difficulty_mgr.record_rejected_step()
	crucible_changed.emit(res)
	return res


func reset_crucible() -> void:
	experiment_mgr.clear_crucible()
	crucible_changed.emit({"ok": true, "cleared": true})


func finalize_crucible(auto_save: bool = true) -> Dictionary:
	var res: Dictionary = experiment_mgr.finalize_crucible_experiment()
	if not bool(res.get("ok", false)):
		return res
	var exp_rec: Dictionary = res["experiment"]
	var steps: Array = res["steps"]
	var outcome: Dictionary = _process_completed_experiment(exp_rec, steps, auto_save)
	experiment_mgr.clear_crucible()
	crucible_changed.emit({"ok": true, "cleared": true})
	return outcome


func replay_logged_experiment_into_crucible(experiment_id: String) -> Dictionary:
	var exp_rec: Dictionary = experiment_mgr.get_experiment_by_id(experiment_id)
	if exp_rec.is_empty():
		return {"ok": false, "error": "experiment_not_found"}
	var start_res: Dictionary = experiment_mgr.start_mixture(str(exp_rec["initial_ingredient"]))
	if not bool(start_res.get("ok", false)):
		return start_res
	var last_step: Dictionary = start_res
	for reag in exp_rec.get("sequence", []):
		last_step = experiment_mgr.add_reagent_to_crucible(str(reag))
		if not bool(last_step.get("ok", false)):
			return last_step
	crucible_changed.emit(last_step)
	return {"ok": true, "state": experiment_mgr.get_active_state(), "experiment": exp_rec}


func request_hint(explicit_user_click: bool = true) -> Dictionary:
	var hint_res: Dictionary = difficulty_mgr.generate_hint(
		explicit_user_click,
		current_world,
		solver,
		discovery_mgr,
		research_mgr,
		loc,
		catalogs
	)
	last_hint = hint_res
	hint_published.emit(hint_res)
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
	var diff_eval: Dictionary = difficulty_mgr.record_experiment_outcome(
		made_discovery,
		is_novel_sample,
		experiment_mgr.get_experiments_count(),
		int(Time.get_unix_time_from_system())
	)

	var auto_hint: Dictionary = {}
	if bool(diff_eval.get("auto_hint_ready", false)):
		auto_hint = request_hint(false)

	if auto_save:
		save_current_game()

	experiment_recorded.emit(exp_rec, disc_events)
	return {
		"ok": true,
		"experiment": exp_rec,
		"discovery_events": disc_events,
		"newly_unlocked_properties": new_props,
		"auto_hint": auto_hint,
	}
