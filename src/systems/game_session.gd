extends Node
## Autoload coordinator (`GameSession`) driving the Shady Apothecary shop loop,
## deterministic Seed world generation, and atomic persistence.

signal world_ready(world_def: Dictionary)
signal shop_updated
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
var shop_mgr: ShopManager = null

var current_world: Dictionary = {}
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
	shop_mgr = ShopManager.new()


func create_new_world(seed_input: String, auto_save: bool = true) -> Dictionary:
	var world_cfg: Dictionary = catalogs.get("world_config", {})
	var balance_cfg: Dictionary = catalogs.get("balance", {})
	var gen_ver: String = str(world_cfg.get("generator_version", "3.0.0"))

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
	experiment_mgr.reset_all()
	experiment_mgr.configure(current_world, catalogs.get("ingredients_by_id", {}), world_cfg)
	shop_mgr.configure_new_run(
		current_world,
		catalogs.get("ingredients_list", []),
		catalogs.get("properties_by_id", {}),
		catalogs.get("visitors_list", []),
		world_cfg,
		balance_cfg,
		catalogs.get("quest_grammar", {})
	)

	if auto_save:
		save_current_game()

	world_ready.emit(current_world)
	shop_updated.emit()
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
		"day": int(prog.get("day", 1)),
		"gold": int(prog.get("gold", 35)),
		"reputation": int(prog.get("reputation", 50)),
		"suspicion": int(prog.get("suspicion", 15)),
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
	shop_updated.emit()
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
			str(saved_world.get("generator_version", "3.0.0")),
			catalogs.get("properties_list", []),
			catalogs.get("ingredients_list", []),
			world_cfg,
			balance_cfg
		)

	var saved_settings: Dictionary = data.get("settings", {})
	settings["adaptive_hints"] = bool(saved_settings.get("adaptive_hints", true))
	settings["locale"] = str(saved_settings.get("locale", settings.get("locale", "ru")))
	loc.set_locale(str(settings["locale"]))

	shop_mgr.configure_new_run(
		current_world,
		catalogs.get("ingredients_list", []),
		catalogs.get("properties_by_id", {}),
		catalogs.get("visitors_list", []),
		world_cfg,
		balance_cfg,
		catalogs.get("quest_grammar", {})
	)
	shop_mgr.restore_from_dict(data.get("shop", {}))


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
		puzzle_mgr,
		shop_mgr
	)
	var res: Dictionary = SaveManager.save_atomic(
		payload,
		str(world_cfg.get("save_file_path", "user://savegame.json")),
		str(world_cfg.get("save_tmp_path", "user://savegame.tmp.json")),
		str(world_cfg.get("save_backup_path", "user://savegame.bak.json"))
	)
	save_status_changed.emit(res)
	return res


func set_ui_locale(new_locale: String) -> void:
	loc.set_locale(new_locale)
	settings["locale"] = loc.get_locale()
	settings_updated.emit(settings)
	if not current_world.is_empty():
		save_current_game()
