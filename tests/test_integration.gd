class_name TestIntegration
extends RefCounted
## End-to-End Integration Tests for Alchemix v0.3.0:
## World generation -> Shop brewing & serving -> SaveManager v3 atomic save ->
## Corrupted primary recovery from backup -> Restore state parity.


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]
	var world: Dictionary = SeedGenerator.generate_world(
		"48291", "3.0.0", catalogs["properties_list"], catalogs["ingredients_list"], wcfg, bal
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
	var puzzle_mgr: PuzzleManager = PuzzleManager.new()
	var shop_mgr: ShopManager = ShopManager.new()
	shop_mgr.configure_new_run(
		world,
		catalogs["ingredients_list"],
		catalogs["properties_by_id"],
		catalogs["visitors_list"],
		wcfg,
		bal
	)

	shop_mgr.pour_ingredient("vitriol")
	shop_mgr.pour_ingredient("iron_scale")
	t.check(shop_mgr.pot_state.has_property("corrosion"), "Acid + Iron Scale produces Corrosion")
	shop_mgr.refuse_current_visitor()

	var primary_p: String = "user://test_savegame_v3.json"
	var tmp_p: String = "user://test_savegame_v3.tmp.json"
	var bak_p: String = "user://test_savegame_v3.bak.json"

	var payload: Dictionary = SaveManager.build_save_payload(
		world,
		exp_mgr,
		disc_mgr,
		inv_mgr,
		res_mgr,
		diff_mgr,
		{"adaptive_hints": true, "locale": "ru"},
		puzzle_mgr,
		shop_mgr
	)
	var s_res1: Dictionary = SaveManager.save_atomic(payload, primary_p, tmp_p, bak_p)
	t.check(bool(s_res1["ok"]), "First v3 atomic save succeeds")
	var s_res2: Dictionary = SaveManager.save_atomic(payload, primary_p, tmp_p, bak_p)
	t.check(bool(s_res2["ok"]), "Second v3 atomic save rotates backup")

	var bad_f: FileAccess = FileAccess.open(primary_p, FileAccess.WRITE)
	bad_f.store_string("{corrupted_json...")
	bad_f.close()

	var recovered: Dictionary = SaveManager.load_with_backup_recovery(primary_p, bak_p)
	t.check(bool(recovered["ok"]), "Corrupted v3 save automatically recovers from backup")
	t.check(bool(recovered["recovered_from_backup"]), "Recovery flag set accurately")

	var restored_shop: ShopManager = ShopManager.new()
	restored_shop.configure_new_run(
		world,
		catalogs["ingredients_list"],
		catalogs["properties_by_id"],
		catalogs["visitors_list"],
		wcfg,
		bal
	)
	restored_shop.restore_from_dict(recovered["data"].get("shop", {}))
	t.check_eq(restored_shop.gold, shop_mgr.gold, "Restored gold matches saved state")

	DirAccess.remove_absolute(ProjectSettings.globalize_path(primary_p))
	DirAccess.remove_absolute(ProjectSettings.globalize_path(bak_p))
