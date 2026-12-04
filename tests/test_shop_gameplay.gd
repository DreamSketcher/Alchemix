class_name TestShopGameplay
extends RefCounted
## Headless tests for Alchemix v0.3.0 ("Лавка сомнительного алхимика"):
## Tests VisitorResolver outcomes (`twist`, `clean`, `tainted`, `wrong`, `refuse`),
## ShopManager bottle stock, volatility explosion, litmus occult reveal, and Night economy.


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]
	var world: Dictionary = SeedGenerator.generate_world(
		"48291", "3.0.0", catalogs["properties_list"], catalogs["ingredients_list"], wcfg, bal
	)

	var sm: ShopManager = ShopManager.new()
	sm.configure_new_run(
		world,
		catalogs["ingredients_list"],
		catalogs["properties_by_id"],
		catalogs["visitors_list"],
		wcfg,
		bal
	)

	t.check_eq(sm.day, 1, "Shop starts on Day 1")
	t.check(not sm.get_current_visitor().is_empty(), "Day 1 queues an active visitor")

	# 1. Test intuitive order-sensitive water/fire alchemy
	var p1: Dictionary = sm.pour_ingredient("spring_water")
	t.check(bool(p1["ok"]), "Poured spring_water")
	var p2: Dictionary = sm.pour_ingredient("ember_coal")
	t.check(bool(p2["ok"]), "Poured ember_coal into water")
	t.check(sm.pot_state.has_property("mist"), "Water then Coal yields Dense Mist")
	sm.dump_pot()

	# 2. Test volatility explosion at >= 3
	sm.pour_ingredient("ember_coal")
	sm.pour_ingredient("black_sulfur")
	var boom: Dictionary = sm.pour_ingredient("pale_toadstool")
	t.check(bool(boom.get("exploded", false)), "3 volatile ingredients trigger cauldron explosion")

	# 3. Test Litmus reveal of a Seed occult relic
	var lit: Dictionary = sm.test_occult_with_litmus("mandrake_root")
	t.check(bool(lit.get("ok", false)), "Free litmus drop reveals occult Seed relic")
	t.check(sm.revealed_occult.has("mandrake_root"), "Occult relic marked as revealed")

	# 4. Test VisitorResolver twist vs clean vs tainted on Night Burglar
	var burglar: Dictionary = {}
	for v in catalogs["visitors_list"]:
		if str(v.get("id", "")) == "vis_ferret_thief":
			burglar = v
			break
	t.check(not burglar.is_empty(), "Found vis_ferret_thief")

	var res_clean: Dictionary = VisitorResolver.evaluate_potion_for_visitor(burglar, ["corrosion"])
	t.check_eq(str(res_clean["outcome"]), "clean", "Pure corrosion gives clean outcome")

	var res_twist: Dictionary = VisitorResolver.evaluate_potion_for_visitor(
		burglar, ["corrosion", "glow"]
	)
	t.check_eq(str(res_twist["outcome"]), "twist", "Glowing corrosion triggers Watch trap twist!")

	var res_taint: Dictionary = VisitorResolver.evaluate_potion_for_visitor(
		burglar, ["corrosion", "smoke"]
	)
	t.check_eq(str(res_taint["outcome"]), "tainted", "Smoky corrosion triggers tainted outcome")
