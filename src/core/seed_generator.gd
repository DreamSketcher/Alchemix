class_name SeedGenerator
extends RefCounted
## Deterministic Alchemix v0.3 ("Shady Apothecary") world generator:
## Combines intuitive, human-readable natural alchemical laws (`standard`, `order`, `catalyst`)
## with Seed-randomized secrets for the 4 Occult Relics (`multistage`) and visitor shift order.


static func compute_world_hash(
	normalized_seed: String,
	generator_version: String,
	ruleset_version: String,
	sorted_rules: Array
) -> String:
	var parts: PackedStringArray = PackedStringArray()
	parts.append("seed=" + normalized_seed)
	parts.append("gen=" + generator_version)
	parts.append("rules_ver=" + ruleset_version)
	for raw_r in sorted_rules:
		var r: Dictionary = ReactionRuleEngine.normalize_rule(raw_r)
		var trig: Dictionary = r["trigger"]
		var eff_parts: PackedStringArray = PackedStringArray()
		for eff in r.get("effects", []):
			eff_parts.append(
				"%s:%s>%s%s"
				% [
					str(eff.get("type", "")),
					str(eff.get("from", "")),
					str(eff.get("to", "")),
					str(eff.get("property", "")),
				]
			)
		parts.append(
			"%s|%s|!%s=>%s[%s]"
			% [
				str(trig.get("reagent", "")),
				",".join(PackedStringArray(trig.get("required_properties", []))),
				",".join(PackedStringArray(trig.get("forbidden_properties", []))),
				",".join(eff_parts),
				str(r.get("category", "standard")),
			]
		)
	return DeterministicRng.hash_hex_128(";".join(parts))


static func sort_rules_canonically(rules: Array) -> Array:
	var normalized: Array = []
	for i in range(rules.size()):
		normalized.append(ReactionRuleEngine.normalize_rule(rules[i], i))
	normalized.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		var ta: Dictionary = a["trigger"]
		var tb: Dictionary = b["trigger"]
		var ka: String = (
			str(ta.get("reagent", ""))
			+ "::"
			+ "|".join(PackedStringArray(ta.get("required_properties", [])))
		)
		var kb: String = (
			str(tb.get("reagent", ""))
			+ "::"
			+ "|".join(PackedStringArray(tb.get("required_properties", [])))
		)
		return ka < kb
	)
	for idx in range(normalized.size()):
		normalized[idx]["id"] = "reaction_%03d" % (idx + 1)
	return normalized


static func generate_world(
	raw_seed: Variant,
	generator_version: String,
	_properties_list: Array,
	ingredients_list: Array,
	world_config: Dictionary = {},
	_balance_config: Dictionary = {}
) -> Dictionary:
	var max_seed_len: int = int(world_config.get("max_seed_length", 128))
	var normalized_seed: String = DeterministicRng.normalize_seed(raw_seed, max_seed_len)
	var gen_ver: String = generator_version.strip_edges()
	if gen_ver.is_empty():
		gen_ver = str(world_config.get("generator_version", "3.0.0"))
	var ruleset_ver: String = str(world_config.get("ruleset_version", "3.0.0"))

	var rng: DeterministicRng = DeterministicRng.new(normalized_seed, gen_ver)
	var rules: Array = _build_intuitive_natural_laws()

	# Deterministically assign unique occult powers & quirks to the 4 Seed relics!
	var occult_ids: Array[String] = []
	for ing in ingredients_list:
		if bool(ing.get("is_occult", false)):
			occult_ids.append(str(ing.get("id", "")))
	occult_ids.sort()

	var gifts: Array = rng.shuffle_copy(["veil", "truth", "gold_sheen", "lethargy", "aether", "ward"])
	var triggers: Array = rng.shuffle_copy(["aqua", "spirit", "grease", "remedy", "metal", "alkali"])
	var quirks: Array = rng.shuffle_copy(["chill", "glow", "mist", "purify", "vigor", "crystal"])

	var occult_secrets: Dictionary = {}
	for idx in range(occult_ids.size()):
		var oid: String = occult_ids[idx]
		var gift_prop: String = str(gifts[idx % gifts.size()])
		var trig_prop: String = str(triggers[idx % triggers.size()])
		var quirk_prop: String = str(quirks[idx % quirks.size()])
		if quirk_prop == gift_prop:
			quirk_prop = "chill"

		occult_secrets[oid] = {
			"ingredient_id": oid,
			"trigger_property": trig_prop,
			"gift_property": gift_prop,
			"solo_property": quirk_prop,
		}

		# When added to its resonant medium (`trig_prop`), the relic transmutes it into `gift_prop`!
		rules.append({
			"id": "tmp_occ_" + oid,
			"trigger": {
				"reagent": oid,
				"required_properties": [trig_prop],
				"forbidden_properties": [],
			},
			"effects": [
				{"type": "transform_property", "from": trig_prop, "to": gift_prop},
			],
			"category": "multistage",
			"rarity": "mythic",
			"input_property": trig_prop,
			"reagent": oid,
			"output_property": gift_prop,
		})
		# And if tested in acid (`vitriol`), it reveals its secondary `quirk_prop`!
		if trig_prop != "acid":
			rules.append({
				"id": "tmp_occ_acid_" + oid,
				"trigger": {
					"reagent": oid,
					"required_properties": ["acid"],
					"forbidden_properties": [],
				},
				"effects": [
					{"type": "transform_property", "from": "acid", "to": quirk_prop},
				],
				"category": "multistage",
				"rarity": "rare",
				"input_property": "acid",
				"reagent": oid,
				"output_property": quirk_prop,
			})

	var canonical_rules: Array = sort_rules_canonically(rules)
	var display_seed: String = (
		str(raw_seed)
		if raw_seed != null and not str(raw_seed).strip_edges().is_empty()
		else normalized_seed
	)

	return {
		"seed": display_seed,
		"normalized_seed": normalized_seed,
		"generator_version": gen_ver,
		"ruleset_version": ruleset_ver,
		"world_hash": compute_world_hash(normalized_seed, gen_ver, ruleset_ver, canonical_rules),
		"rules": canonical_rules,
		"occult_secrets": occult_secrets,
	}


static func _build_intuitive_natural_laws() -> Array:
	return [
		# 1. Order-sensitive Water <-> Fire/Blaze
		{
			"id": "nat_water_to_coal",
			"trigger": {"reagent": "ember_coal", "required_properties": ["aqua"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "aqua", "to": "mist"},
				{"type": "remove_property", "property": "chill"},
				{"type": "remove_property", "property": "heat"},
			],
			"category": "order",
			"rarity": "common",
		},
		{
			"id": "nat_quench_heat",
			"trigger": {"reagent": "spring_water", "required_properties": ["heat"], "forbidden_properties": ["aqua"]},
			"effects": [
				{"type": "transform_property", "from": "heat", "to": "smoke"},
				{"type": "remove_property", "property": "aqua"},
			],
			"category": "order",
			"rarity": "common",
		},
		{
			"id": "nat_quench_blaze",
			"trigger": {"reagent": "spring_water", "required_properties": ["blaze"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "blaze", "to": "smoke"},
			],
			"category": "order",
			"rarity": "common",
		},
		# 2. Oil + Heat = Liquid Blaze
		{
			"id": "nat_oil_blaze",
			"trigger": {"reagent": "ember_coal", "required_properties": ["grease"], "forbidden_properties": ["aqua"]},
			"effects": [
				{"type": "transform_property", "from": "grease", "to": "blaze"},
				{"type": "remove_property", "property": "heat"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		{
			"id": "nat_heat_oil_blaze",
			"trigger": {"reagent": "rock_oil", "required_properties": ["heat"], "forbidden_properties": ["aqua"]},
			"effects": [
				{"type": "transform_property", "from": "heat", "to": "blaze"},
				{"type": "remove_property", "property": "grease"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		# 3. Acid + Metal = Corrosion (either order!)
		{
			"id": "nat_acid_iron",
			"trigger": {"reagent": "iron_scale", "required_properties": ["acid"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "acid", "to": "corrosion"},
				{"type": "remove_property", "property": "metal"},
			],
			"category": "standard",
			"rarity": "common",
		},
		{
			"id": "nat_iron_acid",
			"trigger": {"reagent": "vitriol", "required_properties": ["metal"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "metal", "to": "corrosion"},
				{"type": "remove_property", "property": "acid"},
			],
			"category": "standard",
			"rarity": "common",
		},
		# 4. Water + Black Sulfur = Sulfuric Acid (+ smoke)
		{
			"id": "nat_water_sulfur",
			"trigger": {"reagent": "black_sulfur", "required_properties": ["aqua"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "aqua", "to": "acid"},
			],
			"category": "standard",
			"rarity": "common",
		},
		# 5. Frost Salt cleanses Smoke & Heat, and with Honey yields Purification!
		{
			"id": "nat_salt_clears_smoke",
			"trigger": {"reagent": "frost_salt", "required_properties": ["smoke"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "smoke", "to": "crystal"},
			],
			"category": "standard",
			"rarity": "common",
		},
		{
			"id": "nat_honey_salt_purify",
			"trigger": {"reagent": "frost_salt", "required_properties": ["remedy"], "forbidden_properties": ["blaze"]},
			"effects": [
				{"type": "transform_property", "from": "remedy", "to": "purify"},
				{"type": "remove_property", "property": "poison"},
				{"type": "remove_property", "property": "acid"},
			],
			"category": "catalyst",
			"rarity": "rare",
		},
		{
			"id": "nat_salt_honey_purify",
			"trigger": {"reagent": "wild_honey", "required_properties": ["crystal"], "forbidden_properties": ["blaze"]},
			"effects": [
				{"type": "transform_property", "from": "crystal", "to": "purify"},
				{"type": "remove_property", "property": "remedy"},
				{"type": "remove_property", "property": "poison"},
				{"type": "remove_property", "property": "acid"},
			],
			"category": "catalyst",
			"rarity": "rare",
		},
		# 6. Spirit + Dreamleaf = Oblivion (Amnesia)
		{
			"id": "nat_spirit_sleep",
			"trigger": {"reagent": "dreamleaf", "required_properties": ["spirit"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "spirit", "to": "amnesia"},
				{"type": "remove_property", "property": "sleep"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		{
			"id": "nat_sleep_spirit",
			"trigger": {"reagent": "grape_spirit", "required_properties": ["sleep"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "sleep", "to": "amnesia"},
				{"type": "remove_property", "property": "spirit"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		# 7. Poison + Dreamleaf = Feign Death (Lethargy, neutralizing lethal poison!)
		{
			"id": "nat_poison_dreamleaf",
			"trigger": {"reagent": "dreamleaf", "required_properties": ["poison"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "poison", "to": "lethargy"},
				{"type": "remove_property", "property": "sleep"},
			],
			"category": "catalyst",
			"rarity": "rare",
		},
		{
			"id": "nat_dreamleaf_poison",
			"trigger": {"reagent": "pale_toadstool", "required_properties": ["sleep"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "sleep", "to": "lethargy"},
				{"type": "remove_property", "property": "poison"},
			],
			"category": "catalyst",
			"rarity": "rare",
		},
		# 8. Mist + Glow + Frost Salt = Invisibility (`veil`, consuming visible `glow`!)
		{
			"id": "nat_mist_glow_salt_veil",
			"trigger": {
				"reagent": "frost_salt",
				"required_properties": ["glow", "mist"],
				"forbidden_properties": ["smoke"],
			},
			"effects": [
				{"type": "transform_property", "from": "glow", "to": "veil"},
				{"type": "remove_property", "property": "mist"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		{
			"id": "nat_mist_crystal_firefly_veil",
			"trigger": {
				"reagent": "firefly_dust",
				"required_properties": ["crystal", "mist"],
				"forbidden_properties": ["smoke"],
			},
			"effects": [
				{"type": "transform_property", "from": "mist", "to": "veil"},
				{"type": "remove_property", "property": "glow"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		# 9. Spirit + Honey + Firefly = Truth Serum (`truth`)
		{
			"id": "nat_spirit_remedy_firefly_truth",
			"trigger": {
				"reagent": "firefly_dust",
				"required_properties": ["remedy", "spirit"],
				"forbidden_properties": ["poison"],
			},
			"effects": [
				{"type": "transform_property", "from": "spirit", "to": "truth"},
				{"type": "remove_property", "property": "glow"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		# 10. Oil + Iron + Firefly = Fool's Gold (`gold_sheen`)
		{
			"id": "nat_oil_iron_firefly_gold",
			"trigger": {
				"reagent": "firefly_dust",
				"required_properties": ["grease", "metal"],
				"forbidden_properties": ["acid"],
			},
			"effects": [
				{"type": "transform_property", "from": "metal", "to": "gold_sheen"},
				{"type": "remove_property", "property": "glow"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		# 11. Quicklime (`alkali`) Chemistry: Exothermic slaking, Acid neutralization & Stone Ward
		{
			"id": "nat_lime_water_heat",
			"trigger": {"reagent": "quicklime", "required_properties": ["aqua"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "aqua", "to": "heat"},
				{"type": "remove_property", "property": "alkali"},
				{"type": "remove_property", "property": "chill"},
			],
			"category": "standard",
			"rarity": "common",
		},
		{
			"id": "nat_lime_acid_crystal",
			"trigger": {"reagent": "quicklime", "required_properties": ["acid"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "acid", "to": "crystal"},
				{"type": "remove_property", "property": "alkali"},
			],
			"category": "standard",
			"rarity": "common",
		},
		{
			"id": "nat_acid_lime_crystal",
			"trigger": {"reagent": "vitriol", "required_properties": ["alkali"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "alkali", "to": "crystal"},
				{"type": "remove_property", "property": "acid"},
			],
			"category": "standard",
			"rarity": "common",
		},
		{
			"id": "nat_oil_lime_ward",
			"trigger": {"reagent": "quicklime", "required_properties": ["grease"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "grease", "to": "ward"},
				{"type": "remove_property", "property": "alkali"},
			],
			"category": "standard",
			"rarity": "rare",
		},
		# 12. Quicksilver Dew & Moon Quartz: Astral Aether & Stone Ward
		{
			"id": "nat_quicksilver_coal_aether",
			"trigger": {
				"reagent": "ember_coal",
				"required_properties": ["chill", "metal"],
				"forbidden_properties": ["aqua"],
			},
			"effects": [
				{"type": "transform_property", "from": "metal", "to": "aether"},
				{"type": "remove_property", "property": "chill"},
				{"type": "remove_property", "property": "heat"},
			],
			"category": "order",
			"rarity": "mythic",
		},
		{
			"id": "nat_blaze_quicksilver_ward",
			"trigger": {"reagent": "quicksilver_dew", "required_properties": ["blaze"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "blaze", "to": "ward"},
				{"type": "remove_property", "property": "metal"},
			],
			"category": "order",
			"rarity": "rare",
		},
		{
			"id": "nat_glow_quartz_aether",
			"trigger": {"reagent": "moon_quartz", "required_properties": ["glow"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "glow", "to": "aether"},
				{"type": "remove_property", "property": "crystal"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		{
			"id": "nat_metal_quartz_ward",
			"trigger": {"reagent": "moon_quartz", "required_properties": ["metal"], "forbidden_properties": ["acid"]},
			"effects": [
				{"type": "transform_property", "from": "metal", "to": "ward"},
				{"type": "remove_property", "property": "crystal"},
			],
			"category": "standard",
			"rarity": "rare",
		},
		# 13. Botanicals (`marsh_wormwood`, `sun_petal`, `weeping_bark`)
		{
			"id": "nat_poison_wormwood_purify",
			"trigger": {"reagent": "marsh_wormwood", "required_properties": ["poison"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "poison", "to": "purify"},
				{"type": "remove_property", "property": "alkali"},
			],
			"category": "catalyst",
			"rarity": "rare",
		},
		{
			"id": "nat_spirit_aether_wormwood_truth",
			"trigger": {
				"reagent": "marsh_wormwood",
				"required_properties": ["aether", "spirit"],
				"forbidden_properties": ["poison"],
			},
			"effects": [
				{"type": "transform_property", "from": "spirit", "to": "truth"},
				{"type": "remove_property", "property": "alkali"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		{
			"id": "nat_sleep_sunpetal_vigor",
			"trigger": {"reagent": "sun_petal", "required_properties": ["sleep"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "sleep", "to": "vigor"},
				{"type": "remove_property", "property": "heat"},
			],
			"category": "standard",
			"rarity": "rare",
		},
		{
			"id": "nat_chill_remedy_sunpetal_vigor",
			"trigger": {"reagent": "sun_petal", "required_properties": ["chill", "remedy"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "chill", "to": "vigor"},
				{"type": "remove_property", "property": "heat"},
			],
			"category": "catalyst",
			"rarity": "rare",
		},
		{
			"id": "nat_oil_sunpetal_blaze",
			"trigger": {"reagent": "sun_petal", "required_properties": ["grease"], "forbidden_properties": ["aqua"]},
			"effects": [
				{"type": "transform_property", "from": "grease", "to": "blaze"},
				{"type": "remove_property", "property": "heat"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		{
			"id": "nat_corrosion_bark_ward",
			"trigger": {"reagent": "weeping_bark", "required_properties": ["corrosion"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "corrosion", "to": "ward"},
				{"type": "remove_property", "property": "chill"},
			],
			"category": "standard",
			"rarity": "rare",
		},
		{
			"id": "nat_blaze_bark_remedy",
			"trigger": {"reagent": "weeping_bark", "required_properties": ["blaze"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "blaze", "to": "remedy"},
				{"type": "remove_property", "property": "chill"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		# 14. Toxins (`shadow_cap`, `widow_venom`)
		{
			"id": "nat_glow_shadowcap_mist",
			"trigger": {"reagent": "shadow_cap", "required_properties": ["glow"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "glow", "to": "mist"},
				{"type": "remove_property", "property": "smoke"},
				{"type": "remove_property", "property": "sleep"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		{
			"id": "nat_acid_shadowcap_poison",
			"trigger": {"reagent": "shadow_cap", "required_properties": ["acid"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "acid", "to": "poison"},
				{"type": "remove_property", "property": "smoke"},
			],
			"category": "standard",
			"rarity": "uncommon",
		},
		{
			"id": "nat_spirit_venom_vigor",
			"trigger": {"reagent": "widow_venom", "required_properties": ["spirit"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "spirit", "to": "vigor"},
				{"type": "remove_property", "property": "poison"},
				{"type": "remove_property", "property": "acid"},
			],
			"category": "catalyst",
			"rarity": "rare",
		},
		{
			"id": "nat_metal_venom_corrosion",
			"trigger": {"reagent": "widow_venom", "required_properties": ["metal"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "metal", "to": "corrosion"},
				{"type": "remove_property", "property": "acid"},
			],
			"category": "standard",
			"rarity": "rare",
		},
		# 15. Fauna Essences (`electric_eel_bile`, `leviathan_amber`)
		{
			"id": "nat_sleep_eel_vigor",
			"trigger": {"reagent": "electric_eel_bile", "required_properties": ["sleep"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "sleep", "to": "vigor"},
				{"type": "remove_property", "property": "aqua"},
			],
			"category": "standard",
			"rarity": "rare",
		},
		{
			"id": "nat_spirit_crystal_eel_aether",
			"trigger": {"reagent": "electric_eel_bile", "required_properties": ["crystal", "spirit"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "spirit", "to": "aether"},
				{"type": "remove_property", "property": "aqua"},
				{"type": "remove_property", "property": "heat"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		{
			"id": "nat_mist_amber_veil",
			"trigger": {"reagent": "leviathan_amber", "required_properties": ["mist"], "forbidden_properties": ["smoke"]},
			"effects": [
				{"type": "transform_property", "from": "mist", "to": "veil"},
				{"type": "remove_property", "property": "grease"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
		{
			"id": "nat_smoke_amber_aether",
			"trigger": {"reagent": "leviathan_amber", "required_properties": ["smoke"], "forbidden_properties": []},
			"effects": [
				{"type": "transform_property", "from": "smoke", "to": "aether"},
				{"type": "remove_property", "property": "grease"},
			],
			"category": "catalyst",
			"rarity": "mythic",
		},
	]
