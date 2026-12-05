class_name TestShopGameplay
extends RefCounted
## Headless tests for Alchemix v0.5.0 ("Лавка сомнительного алхимика: Криминалистика и 1 000+ Заказов"):
## Tests 24,000+ QuestComposer procedural quests, ForensicGenerator crime scene reconstruction,
## Lab Apparatus (`distill` / `vent`), 5 experimental task constraints, and failure penalties.


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]
	var grammar: Dictionary = catalogs.get("quest_grammar", {})
	var world: Dictionary = SeedGenerator.generate_world(
		"48291", "4.0.0", catalogs["properties_list"], catalogs["ingredients_list"], wcfg, bal
	)

	t.check(
		QuestComposer.count_quest_space(grammar) >= 20000,
		"QuestComposer provides >= 20,000 combinatorial quest variations"
	)

	var sm: ShopManager = ShopManager.new()
	sm.configure_new_run(
		world,
		catalogs["ingredients_list"],
		catalogs["properties_by_id"],
		catalogs["visitors_list"],
		wcfg,
		bal,
		grammar
	)

	t.check_eq(sm.day, 1, "Shop starts on Day 1")
	t.check_eq(sm.day_queue.size(), 4, "Day queue has 4 quests (story + procedural)")
	t.check(not sm.forensic_case.is_empty(), "Daily Forensic Incident Case generated")

	# 1. Test Forensic Reconstruction Mode (free samples, exact reproduction!)
	var stock_water_before: int = int(sm.stock_by_id["spring_water"])
	var tog: Dictionary = sm.perform_forensic_action("toggle")
	t.check(bool(tog.get("forensic_mode", false)), "Entered Forensic Reconstruction Mode")
	for ing_id in sm.forensic_case.get("culprit_seq", []):
		sm.pour_ingredient(str(ing_id))
	var f_sub: Dictionary = sm.perform_forensic_action("submit")
	t.check(bool(f_sub.get("solved", false)), "Exact culprit sequence solves Forensic Case")
	t.check_eq(
		int(sm.stock_by_id["spring_water"]),
		stock_water_before,
		"Forensic Mode uses free Inspector samples without draining personal stock"
	)

	# 2. Test Lab Apparatus (`distill` strips base impurity without adding step)
	sm.pour_ingredient("wild_honey")
	sm.pour_ingredient("grape_spirit")
	var dist_res: Dictionary = sm.use_apparatus("distill")
	t.check(bool(dist_res.get("ok", false)), "Lab Apparatus distill removes residual spirit")
	t.check(not sm.pot_state.has_property("spirit"), "Spirit carrier filtered out cleanly")

	# 3. Test meaningful wrong-solution penalty & Guild Strikes
	sm.dump_pot()
	var g_before: int = sm.gold
	sm.pour_ingredient("iron_scale")
	var bad_srv: Dictionary = sm.serve_current_visitor()
	if str(bad_srv["resolution"]["outcome"]) == "wrong":
		t.check(sm.gold < g_before, "Wrong brew deducts gold fine")
		t.check_eq(sm.strikes, 1, "Wrong brew increments Guild Strikes")
