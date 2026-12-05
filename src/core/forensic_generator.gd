class_name ForensicGenerator
extends RefCounted
## Generates deterministic Reverse-Engineering Forensic Incident Cases ("🕵️ Расследование")
## from real simulated culprit sequences on the active Seed, and evaluates cauldron reconstructions.


static func generate_daily_case(
	world_def: Dictionary,
	grammar: Dictionary,
	ingredients_list: Array,
	ingredients_by_id: Dictionary,
	day: int,
	max_attempts: int = 2
) -> Dictionary:
	var scenes: Array = grammar.get("forensic_scenes", [])
	var districts: Array = grammar.get("districts", [])
	if scenes.is_empty() or districts.is_empty():
		return {}

	var seed_str: String = str(world_def.get("normalized_seed", "48291"))
	var rng: DeterministicRng = DeterministicRng.new(
		"forensic|%s|d=%d" % [seed_str, day],
		str(world_def.get("generator_version", "4.0.0"))
	)
	var target_steps: int = 2 if day <= 2 else 3
	var sim: Dictionary = _pick_culprit_simulation(
		world_def, ingredients_list, ingredients_by_id, rng, target_steps, day >= 5
	)
	if sim.is_empty():
		return {}

	var scene: Dictionary = scenes[rng.next_int(scenes.size())]
	var district: Dictionary = districts[rng.next_int(districts.size())]
	return _package_case_dossier(
		scene, district, sim, ingredients_by_id, day, max_attempts
	)


static func evaluate_reconstruction(
	case_data: Dictionary,
	pot_props: Array,
	pot_ingredients: Array,
	pot_instability: int,
	properties_by_id: Dictionary
) -> Dictionary:
	var expected_props: Array[String] = StateCanonicalizer.canonicalize(
		case_data.get("residue_props", [])
	)
	var actual_props: Array[String] = StateCanonicalizer.canonicalize(pot_props)
	var exp_steps: int = int(case_data.get("step_count", 2))
	var exp_instab: int = int(case_data.get("instability", 0))

	var same_steps: bool = pot_ingredients.size() == exp_steps
	var same_props: bool = actual_props == expected_props
	var same_instab: bool = pot_instability == exp_instab

	if same_steps and same_props and same_instab:
		var exact_order: bool = pot_ingredients == case_data.get("culprit_seq", [])
		return {
			"matched": true,
			"exact_order": exact_order,
			"bonus_gold": 8 if exact_order else 0,
			"diff_ru": "Полное совпадение осадка, числа склянок и теплового следа!",
			"diff_en": "Exact match of residue properties, flask count, and instability trace!",
		}

	var diff_msgs: Dictionary = _build_forensic_diff(
		expected_props,
		actual_props,
		exp_steps,
		pot_ingredients.size(),
		exp_instab,
		pot_instability,
		properties_by_id
	)
	return {
		"matched": false,
		"exact_order": false,
		"bonus_gold": 0,
		"diff_ru": diff_msgs["ru"],
		"diff_en": diff_msgs["en"],
	}


static func _pick_culprit_simulation(
	world_def: Dictionary,
	ingredients_list: Array,
	ingredients_by_id: Dictionary,
	rng: DeterministicRng,
	target_steps: int,
	allow_occult: bool
) -> Dictionary:
	var bases: Array[String] = []
	var reagents: Array[String] = []
	for ing in ingredients_list:
		var iid: String = str(ing.get("id", ""))
		if bool(ing.get("is_occult", false)) and not allow_occult:
			continue
		if bool(ing.get("is_base", false)):
			bases.append(iid)
		else:
			reagents.append(iid)

	var buckets: Dictionary = ReactionRuleEngine.build_reagent_buckets(world_def.get("rules", []))
	for _try in range(56):
		var seq: Array[String] = [bases[rng.next_int(bases.size())]]
		for _s in range(target_steps - 1):
			seq.append(reagents[rng.next_int(reagents.size())])
		var res: Dictionary = _simulate_sequence(seq, ingredients_by_id, buckets, world_def)
		if bool(res.get("valid", false)):
			return res
	return {}


static func _simulate_sequence(
	seq: Array[String],
	ingredients_by_id: Dictionary,
	buckets: Dictionary,
	world_def: Dictionary
) -> Dictionary:
	var first_id: String = seq[0]
	var first_meta: Dictionary = ingredients_by_id.get(first_id, {})
	var s_props: Array = first_meta.get("properties", []).duplicate()
	if bool(first_meta.get("is_occult", false)):
		s_props.append(
			str(world_def.get("occult_secrets", {}).get(first_id, {}).get("solo_property", "glow"))
		)
	var state: MixtureState = MixtureState.from_properties(s_props, 0)
	var instab: int = maxi(0, int(first_meta.get("volatile", 0)))
	var reactions_cnt: int = 0

	for idx in range(1, seq.size()):
		var sid: String = seq[idx]
		var ing_meta: Dictionary = ingredients_by_id.get(sid, {})
		var step_res: Dictionary = ReactionRuleEngine.apply_step(
			state, sid, ingredients_by_id, buckets, 6
		)
		if not bool(step_res.get("ok", false)):
			return {"valid": false}
		var next_state: MixtureState = step_res["state"]
		var trans_cnt: int = step_res.get("transitions", []).size()
		if bool(ing_meta.get("is_occult", false)) and trans_cnt == 0:
			var extra_p: Array = next_state.properties.duplicate()
			extra_p.append(
				str(world_def.get("occult_secrets", {}).get(sid, {}).get("solo_property", "glow"))
			)
			next_state = MixtureState.from_properties(extra_p, next_state.operation_count)
		reactions_cnt += trans_cnt
		var vol_d: int = int(ing_meta.get("volatile", 0))
		if next_state.has_property("blaze") and not state.has_property("blaze"):
			vol_d += 1
		instab = maxi(0, instab + vol_d)
		if instab >= 3:
			return {"valid": false}
		state = next_state

	if reactions_cnt < 1 or state.properties.is_empty():
		return {"valid": false}
	return {
		"valid": true,
		"seq": seq,
		"props": state.properties.duplicate(),
		"instab": instab,
		"reactions": reactions_cnt,
	}


static func _package_case_dossier(
	scene: Dictionary,
	district: Dictionary,
	sim: Dictionary,
	ingredients_by_id: Dictionary,
	day: int,
	max_attempts: int
) -> Dictionary:
	var seq: Array = sim["seq"]
	var base_id: String = str(seq[0])
	var last_id: String = str(seq[seq.size() - 1])
	var base_meta: Dictionary = ingredients_by_id.get(base_id, {})
	var last_meta: Dictionary = ingredients_by_id.get(last_id, {})
	var in_ru: String = str(district.get("in_ru", ""))
	var in_en: String = str(district.get("in_en", ""))
	var loc_ru: String = str(district.get("loc_ru", ""))
	var loc_en: String = str(district.get("loc_en", ""))

	return {
		"id": "case_d%d_%s" % [day, str(scene.get("id", "inc"))],
		"day": day,
		"title_ru": "%s (%s)" % [str(scene.get("title_ru", "")), loc_ru],
		"title_en": "%s (%s)" % [str(scene.get("title_en", "")), loc_en],
		"scene_ru": str(scene.get("scene_ru", "")).replace("{in_loc}", in_ru),
		"scene_en": str(scene.get("scene_en", "")).replace("{in_loc}", in_en),
		"residue_props": sim["props"],
		"step_count": seq.size(),
		"instability": int(sim["instab"]),
		"reactions_count": int(sim["reactions"]),
		"culprit_seq": seq,
		"clue_ru": "След основы на донце: «%s» (%s)." % [
			str(base_meta.get("name_ru", base_id)),
			str(base_meta.get("icon", "💧")),
		],
		"clue_en": "Base trace on flask bottom: '%s' (%s)." % [
			str(base_meta.get("name_en", base_id)),
			str(base_meta.get("icon", "💧")),
		],
		"extra_clue_revealed": false,
		"extra_clue_ru": "Химический соскоб (🔍): завершающий реагент — «%s»!" % str(
			last_meta.get("name_ru", last_id)
		),
		"extra_clue_en": "Deep swab (🔍): the final reagent poured was '%s'!" % str(
			last_meta.get("name_en", last_id)
		),
		"reward_gold": 26 + (seq.size() * 4),
		"suspicion_relief": 15,
		"attempts_left": max_attempts,
		"solved": false,
		"failed": false,
		"last_diff_ru": "",
		"last_diff_en": "",
	}


static func _build_forensic_diff(
	exp_props: Array[String],
	act_props: Array[String],
	exp_steps: int,
	act_steps: int,
	exp_instab: int,
	act_instab: int,
	properties_by_id: Dictionary
) -> Dictionary:
	var ru_parts: PackedStringArray = PackedStringArray()
	var en_parts: PackedStringArray = PackedStringArray()
	if act_steps != exp_steps:
		ru_parts.append("вливаний %d вместо %d" % [act_steps, exp_steps])
		en_parts.append("%d pours instead of %d" % [act_steps, exp_steps])
	if act_instab != exp_instab:
		ru_parts.append("след нагрева %d⚡ вместо %d⚡" % [act_instab, exp_instab])
		en_parts.append("heat trace %d⚡ vs %d⚡" % [act_instab, exp_instab])
	for ep in exp_props:
		if not act_props.has(ep):
			var pr: Dictionary = properties_by_id.get(ep, {})
			ru_parts.append("нет свойства «%s»" % str(pr.get("name_ru", ep)))
			en_parts.append("missing '%s'" % str(pr.get("name_en", ep)))
	for ap in act_props:
		if not exp_props.has(ap):
			var pr2: Dictionary = properties_by_id.get(ap, {})
			ru_parts.append("лишний след «%s»" % str(pr2.get("name_ru", ap)))
			en_parts.append("extra trace '%s'" % str(pr2.get("name_en", ap)))
	return {
		"ru": "Реконструкция не сошлась: " + "; ".join(ru_parts) + ".",
		"en": "Reconstruction mismatch: " + "; ".join(en_parts) + ".",
	}
