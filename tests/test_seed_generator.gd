class_name TestSeedGenerator
extends RefCounted
## Section 11.2 — Mandatory Seed Determinism, Versioning, Input Normalization, and Validation Tests.


static func run(t: TestAssertions, catalogs: Dictionary) -> void:
	var props: Array = catalogs["properties_list"]
	var ings: Array = catalogs["ingredients_list"]
	var wcfg: Dictionary = catalogs["world_config"]
	var bal: Dictionary = catalogs["balance"]

	# 1 & 3. Same Seed produces bit-identical rules & hash across independent invocations.
	var w_a: Dictionary = SeedGenerator.generate_world("48291", "1.0.0", props, ings, wcfg, bal)
	var w_b: Dictionary = SeedGenerator.generate_world("48291", "1.0.0", props, ings, wcfg, bal)
	t.check_eq(w_a["world_hash"], w_b["world_hash"], "11.2.1/3 Identical seed produces identical world_hash")
	t.check_eq(
		JSON.stringify(w_a["rules"]),
		JSON.stringify(w_b["rules"]),
		"11.2.1/3 Identical seed produces identical rule table"
	)

	# 2. Different Seeds produce distinct worlds.
	var w_diff: Dictionary = SeedGenerator.generate_world("AURORA-7", "1.0.0", props, ings, wcfg, bal)
	t.check_ne(w_a["world_hash"], w_diff["world_hash"], "11.2.2 Different seeds produce distinct worlds")

	# 4. Generator version affects output deterministically.
	var w_v2: Dictionary = SeedGenerator.generate_world("48291", "2.0.0", props, ings, wcfg, bal)
	t.check_ne(w_a["world_hash"], w_v2["world_hash"], "11.2.4 Generator version affects world generation")

	# 5. Malformed / whitespace / empty / overlong seeds handled predictably.
	var w_empty1: Dictionary = SeedGenerator.generate_world("", "1.0.0", props, ings, wcfg, bal)
	var w_empty2: Dictionary = SeedGenerator.generate_world("   \t\n  ", "1.0.0", props, ings, wcfg, bal)
	t.check_eq(
		w_empty1["world_hash"],
		w_empty2["world_hash"],
		"11.2.5 Empty and whitespace-only seeds normalize predictably to same default seed"
	)

	var w_space1: Dictionary = SeedGenerator.generate_world("  hello   world ", "1.0.0", props, ings, wcfg, bal)
	var w_space2: Dictionary = SeedGenerator.generate_world("hello world", "1.0.0", props, ings, wcfg, bal)
	t.check_eq(w_space1["world_hash"], w_space2["world_hash"], "11.2.5 Whitespace normalization is stable")

	# 6. All generated worlds pass WorldValidator with zero rule conflicts and full tier reachability.
	for sample_seed in ["48291", "AURORA-7", "HERMES-314", "OBSIDIAN-99", "КИРИЛЛИЦА-42"]:
		var world: Dictionary = SeedGenerator.generate_world(
			sample_seed, "1.0.0", props, ings, wcfg, bal
		)
		var val_cfg: Dictionary = bal.get("generator", {}).duplicate()
		val_cfg["max_mixture_properties"] = int(wcfg.get("max_mixture_properties", 8))
		var validation: Dictionary = WorldValidator.validate_world(
			world,
			catalogs["properties_by_id"],
			catalogs["ingredients_by_id"],
			catalogs["base_ingredient_ids"],
			val_cfg
		)
		t.check(
			bool(validation["valid"]),
			"11.2.6 Generated world '%s' passes WorldValidator: %s"
			% [sample_seed, str(validation.get("errors", []))]
		)
