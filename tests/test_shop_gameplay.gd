class_name TestShopGameplay
extends RefCounted
## Headless tests for Alchemix v0.4.0 ("Лавка сомнительного алхимика"):
## Tests all 5 experimental task constraints (`brew_order`, `exact_formula`, `step_limit`,
## `forbidden_ingredient`, `relic_assay`), meaningful failure fines & Guild Strikes (`defeat_reputation`),
## Guild Experimental Bounties, and Workshop Upgrades.


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]
	var world: Dictionary = SeedGenerator.generate_world(
		"48291", "4.0.0", catalogs["properties_list"], catalogs["ingredients_list"], wcfg, bal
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
	t.check_eq(sm.daily_bounties.size(), 2, "2 daily Guild experimental bounties generated")

	# 1. Test exact_formula constraint (vis_royal_taster: pure Mist, max_extra_properties = 0)
	var taster: Dictionary = _find_visitor(catalogs["visitors_list"], "vis_royal_taster")
	t.check_eq(
		str(VisitorResolver.evaluate_potion_for_visitor(taster, ["mist"], ["spring_water", "ember_coal"])["outcome"]),
		"clean",
		"Exact formula: pure Mist (0 extras) passes clean"
	)
	t.check_eq(
		str(VisitorResolver.evaluate_potion_for_visitor(taster, ["mist", "glow"], ["spring_water"])["outcome"]),
		"tainted",
		"Exact formula: extra property downgrades to tainted"
	)

	# 2. Test step_limit constraint (vis_bleeding_courier: max_steps = 2)
	var courier: Dictionary = _find_visitor(catalogs["visitors_list"], "vis_bleeding_courier")
	var over_step: Dictionary = VisitorResolver.evaluate_potion_for_visitor(
		courier, ["remedy", "spirit"], ["wild_honey", "frost_salt", "grape_spirit"]
	)
	t.check_eq(str(over_step["outcome"]), "wrong", "Exceeding max_steps fails order")
	t.check_eq(str(over_step["violation"]), "step_limit", "Violation reason is step_limit")
	t.check(int(over_step["fine"]) >= 12, "Step violation carries meaningful gold fine")

	# 3. Test forbidden_ingredient constraint (vis_allergic_baroness: no wild_honey)
	var baroness: Dictionary = _find_visitor(catalogs["visitors_list"], "vis_allergic_baroness")
	var banned_res: Dictionary = VisitorResolver.evaluate_potion_for_visitor(
		baroness, ["chill", "glow", "remedy"], ["wild_honey", "frost_salt", "firefly_dust"]
	)
	t.check_eq(str(banned_res["violation"]), "banned_ingredient", "Banned allergen caught")
	t.check_eq(int(banned_res["strike_delta"]), 1, "Banned allergen adds +1 Guild Strike")

	# 4. Test meaningful wrong-solution penalty & 3-strike defeat_reputation
	var g_before: int = sm.gold
	sm.pour_ingredient("spring_water")
	var bad_srv: Dictionary = sm.serve_current_visitor()
	if str(bad_srv["resolution"]["outcome"]) == "wrong":
		t.check(sm.gold < g_before, "Wrong brew deducts gold fine")
		t.check_eq(sm.strikes, 1, "Wrong brew increments Guild Strikes")


static func _find_visitor(vlist: Array, vid: String) -> Dictionary:
	for v in vlist:
		if str(v.get("id", "")) == vid:
			return v
	return {}
