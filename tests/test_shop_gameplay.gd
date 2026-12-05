class_name TestShopGameplay
extends RefCounted
## Headless tests for Alchemix v0.6.0 ("Охота на Фантома, Фракции, Концентрат II и Тайный Подвал"):
## Tests 52,500+ QuestComposer procedural quests, ForensicGenerator crime scene reconstruction,
## NemesisArc clues & factions, Potency II (`concentrate`), Slag Vat recycling, and Night Expeditions.


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]
	var grammar: Dictionary = catalogs.get("quest_grammar", {})
	var world: Dictionary = SeedGenerator.generate_world(
		"48291", "4.0.0", catalogs["properties_list"], catalogs["ingredients_list"], wcfg, bal
	)

	t.check(
		QuestComposer.count_quest_space(grammar) >= 63000,
		"QuestComposer provides >= 63,000 combinatorial quest variations"
	)
	t.check_eq(
		catalogs.get("ingredient_classes_list", []).size(),
		6,
		"Catalog exposes 6 extensible Alchemical Classes"
	)
	t.check_eq(
		catalogs.get("ingredients_list", []).size(),
		28,
		"Catalog exposes 28 ingredients across all 6 classes"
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
	t.check(not sm.nemesis_state.is_empty(), "Seed-rolled Phantom Nemesis initialized")

	# 1. Test Forensic Reconstruction Mode (free samples, Watch faction + Nemesis clue!)
	var stock_water_before: int = int(sm.stock_by_id["spring_water"])
	var tog: Dictionary = sm.perform_forensic_action("toggle")
	t.check(bool(tog.get("forensic_mode", false)), "Entered Forensic Reconstruction Mode")
	for ing_id in sm.forensic_case.get("culprit_seq", []):
		sm.pour_ingredient(str(ing_id))
	var f_sub: Dictionary = sm.perform_forensic_action("submit")
	t.check(bool(f_sub.get("solved", false)), "Exact culprit sequence solves Forensic Case")
	t.check_eq(int(sm.nemesis_state.get("clues_found", 0)), 1, "Solved case unlocks Phantom Clue #1")
	t.check(int(sm.factions.get("watch", 50)) > 50, "Solved case increases Watch faction standing")
	t.check_eq(
		int(sm.stock_by_id["spring_water"]),
		stock_water_before,
		"Forensic Mode uses free Inspector samples without draining personal stock"
	)

	# 2. Test Lab Apparatus (`distill` & `concentrate` Potency II) + Slag Vat (3 drains)
	for k in sm.stock_by_id.keys():
		sm.stock_by_id[k] = 10
	sm.upgrades_owned["upg_retort"] = true
	sm.apparatus_left = 2

	sm.pour_ingredient("wild_honey")
	sm.pour_ingredient("grape_spirit")
	var dist_res: Dictionary = sm.use_apparatus("distill")
	t.check(bool(dist_res.get("ok", false)), "Lab Apparatus distill removes residual spirit")
	t.check(not sm.pot_state.has_property("spirit"), "Spirit carrier filtered out cleanly")
	var conc_res: Dictionary = sm.use_apparatus("concentrate")
	t.check(bool(conc_res.get("ok", false)), "Lab Apparatus concentrate boosts potency to II")
	t.check_eq(int(sm.pot_potency.get("remedy", 1)), 2, "Remedy upgraded to Potency II")

	sm.pour_ingredient("spring_water")
	var d1: Dictionary = sm.dump_pot()
	t.check_eq(int(d1.get("slag_vat", 0)), 1, "Slag Vat reaches 1/3 after draining >=2-bottle brew")
	sm.pour_ingredient("spring_water")
	sm.pour_ingredient("wild_honey")
	sm.dump_pot()
	sm.pour_ingredient("spring_water")
	sm.pour_ingredient("wild_honey")
	var d3: Dictionary = sm.dump_pot()
	t.check(not str(d3.get("recycled_ingredient", "")).is_empty(), "Slag Vat 3/3 recycles 1 reagent")

	# 3. Test meaningful wrong-solution penalty & Night Apprentice Expedition
	var g_before: int = sm.gold
	sm.pour_ingredient("iron_scale")
	var bad_srv: Dictionary = sm.serve_current_visitor()
	if str(bad_srv["resolution"]["outcome"]) == "wrong":
		t.check(sm.gold < g_before, "Wrong brew deducts gold fine")
		t.check_eq(sm.strikes, 1, "Wrong brew increments Guild Strikes")

	sm.phase = "night"
	sm.gold = 50
	var exp_res: Dictionary = sm.perform_night_action("exp_tail")
	t.check(bool(exp_res.get("ok", false)), "Night rooftop surveillance expedition succeeds")
	t.check_eq(int(sm.nemesis_state.get("clues_found", 0)), 2, "Surveillance unlocks Phantom Clue #2")
