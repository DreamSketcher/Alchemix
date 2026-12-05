class_name QuestComposer
extends RefCounted
## Combinatorial solver-verified procedural quest generator ("Тысяча заказов").
## Composes >24,000 distinct visitor contracts (20 personas × 10 districts × 20 scenarios
## × 6 constraint modes) and guarantees 100% solvability on the active Seed.

const BAN_CANDIDATES: Array[String] = [
	"spring_water",
	"grape_spirit",
	"wild_honey",
	"ember_coal",
	"frost_salt",
	"firefly_dust",
]


static func count_quest_space(grammar: Dictionary) -> int:
	var p_cnt: int = grammar.get("personas", []).size()
	var d_cnt: int = grammar.get("districts", []).size()
	var s_cnt: int = grammar.get("scenarios", []).size()
	return maxi(1, p_cnt * d_cnt * s_cnt * 7)


static func roll_city_event(world_def: Dictionary, grammar: Dictionary, day: int) -> Dictionary:
	var events: Array = grammar.get("city_events", [])
	if events.is_empty():
		return {}
	var seed_str: String = str(world_def.get("normalized_seed", "48291"))
	var rng: DeterministicRng = DeterministicRng.new(
		"city_event|%s|d=%d" % [seed_str, day],
		str(world_def.get("generator_version", "4.0.0"))
	)
	var idx: int = rng.next_int(events.size())
	return events[idx].duplicate(true)


static func compose_procedural_visitor(
	world_def: Dictionary,
	grammar: Dictionary,
	ingredients_by_id: Dictionary,
	day: int,
	slot_idx: int,
	seen_ids: Dictionary
) -> Dictionary:
	var personas: Array = grammar.get("personas", [])
	var districts: Array = grammar.get("districts", [])
	var scenarios: Array = grammar.get("scenarios", [])
	if personas.is_empty() or districts.is_empty() or scenarios.is_empty():
		return {}

	var seed_str: String = str(world_def.get("normalized_seed", "48291"))
	var rng: DeterministicRng = DeterministicRng.new(
		"proc_quest|%s|d=%d|s=%d" % [seed_str, day, slot_idx],
		str(world_def.get("generator_version", "4.0.0"))
	)

	for _attempt in range(28):
		var persona: Dictionary = personas[rng.next_int(personas.size())]
		var district: Dictionary = districts[rng.next_int(districts.size())]
		var scenario: Dictionary = scenarios[rng.next_int(scenarios.size())]
		var base_vis: Dictionary = _assemble_base_visitor(persona, district, scenario, day)
		var constrained: Dictionary = _attach_verified_constraint(
			world_def, ingredients_by_id, base_vis, rng, day, seen_ids
		)
		if not constrained.is_empty():
			return constrained

	return {}


static func has_valid_recipe(
	world_def: Dictionary,
	ingredients_by_id: Dictionary,
	visitor: Dictionary,
	max_steps_cap: int = 4,
	need_low_heat: bool = false
) -> bool:
	var rules: Array = world_def.get("rules", [])
	var buckets: Dictionary = ReactionRuleEngine.build_reagent_buckets(rules)
	var ing_ids: Array = ingredients_by_id.keys()
	ing_ids.sort()
	var hard_cap: int = int(visitor.get("max_steps", 0))
	var step_limit: int = mini(max_steps_cap, hard_cap) if hard_cap > 0 else max_steps_cap
	var banned: Array = visitor.get("banned_ingredients", [])

	var queue: Array = [
		{"state": MixtureState.new([], 0), "seq": [], "potency": {}, "instab": 0, "has_occ": false}
	]
	var visited: Dictionary = {}
	var head: int = 0

	while head < queue.size() and head < 1800:
		var cur: Dictionary = queue[head]
		head += 1
		var cur_seq: Array = cur["seq"]
		if cur_seq.size() >= step_limit:
			continue
		for iid in ing_ids:
			var sid: String = str(iid)
			if banned.has(sid):
				continue
			var next_node: Dictionary = _step_cauldron_node(
				cur, sid, ingredients_by_id, buckets, world_def
			)
			if next_node.is_empty():
				continue
			var ev: Dictionary = VisitorResolver.evaluate_potion_for_visitor(
				visitor, next_node["state"].properties, next_node["seq"], next_node["potency"]
			)
			var outc: String = str(ev.get("outcome", ""))
			if (outc == "clean" or outc == "twist") and (
				not need_low_heat or int(next_node["instab"]) <= 1
			):
				return true
			var p2_list: Array = []
			for pk in next_node["potency"].keys():
				if int(next_node["potency"][pk]) >= 2:
					p2_list.append(str(pk))
			p2_list.sort()
			var vkey: String = "%s|%s|%d|%d" % [
				next_node["state"].canonical_key(),
				",".join(PackedStringArray(p2_list)),
				int(next_node["instab"]),
				1 if bool(next_node["has_occ"]) else 0,
			]
			if not visited.has(vkey):
				visited[vkey] = true
				queue.append(next_node)
	return false


static func _step_cauldron_node(
	cur: Dictionary,
	sid: String,
	ingredients_by_id: Dictionary,
	buckets: Dictionary,
	world_def: Dictionary
) -> Dictionary:
	var ing_meta: Dictionary = ingredients_by_id.get(sid, {})
	var cur_seq: Array = cur["seq"]
	var is_occ: bool = bool(ing_meta.get("is_occult", false))
	var next_seq: Array = cur_seq.duplicate()
	next_seq.append(sid)

	if cur_seq.is_empty():
		var s_props: Array = ing_meta.get("properties", []).duplicate()
		if is_occ:
			s_props.append(
				str(world_def.get("occult_secrets", {}).get(sid, {}).get("solo_property", "glow"))
			)
		var st0: MixtureState = MixtureState.from_properties(s_props, 0)
		var pot0: Dictionary = {}
		for p0 in st0.properties:
			pot0[p0] = 1
		return {
			"state": st0,
			"seq": next_seq,
			"potency": pot0,
			"instab": maxi(0, int(ing_meta.get("volatile", 0))),
			"has_occ": is_occ,
		}

	var prev_state: MixtureState = cur["state"]
	var step_res: Dictionary = ReactionRuleEngine.apply_step(
		prev_state, sid, ingredients_by_id, buckets, 6
	)
	if not bool(step_res.get("ok", false)):
		return {}
	var next_state: MixtureState = step_res["state"]
	if is_occ and step_res.get("transitions", []).is_empty():
		var extra_p: Array = next_state.properties.duplicate()
		extra_p.append(
			str(world_def.get("occult_secrets", {}).get(sid, {}).get("solo_property", "glow"))
		)
		next_state = MixtureState.from_properties(extra_p, next_state.operation_count)

	var vol_d: int = int(ing_meta.get("volatile", 0))
	if next_state.has_property("blaze") and not prev_state.has_property("blaze"):
		vol_d += 1
	var next_instab: int = maxi(0, int(cur["instab"]) + vol_d)
	if next_instab >= 3:
		return {}
	var next_pot: Dictionary = NemesisArc.compute_next_potency(
		cur["potency"],
		prev_state.properties,
		next_state.properties,
		ing_meta,
		step_res.get("transitions", [])
	)
	return {
		"state": next_state,
		"seq": next_seq,
		"potency": next_pot,
		"instab": next_instab,
		"has_occ": bool(cur["has_occ"]) or is_occ,
	}


static func _assemble_base_visitor(
	persona: Dictionary, district: Dictionary, scenario: Dictionary, day: int
) -> Dictionary:
	var loc_ru: String = str(district.get("loc_ru", ""))
	var loc_en: String = str(district.get("loc_en", ""))
	var in_ru: String = str(district.get("in_ru", ""))
	var in_en: String = str(district.get("in_en", ""))
	var sym_ru: String = str(scenario.get("symptom_ru", "")).replace("{in_loc}", in_ru)
	var sym_en: String = str(scenario.get("symptom_en", "")).replace("{in_loc}", in_en)
	var bpay: int = int(scenario.get("base_pay", 21)) + mini(6, day - 1)
	var tpay: int = int(scenario.get("twist_pay", 36)) + mini(8, day)

	return {
		"id": "pq_%s_%s_%s" % [persona["id"], district["id"], scenario["id"]],
		"is_procedural": true,
		"day_min": 1,
		"task_type": "brew_order",
		"portrait": str(persona.get("portrait", "🧪")),
		"name_ru": "%s · %s" % [str(persona.get("name_ru", "")), loc_ru],
		"name_en": "%s · %s" % [str(persona.get("name_en", "")), loc_en],
		"quote_ru": "«%s %s»" % [sym_ru, str(scenario.get("ask_ru", ""))],
		"quote_en": "\"%s %s\"" % [sym_en, str(scenario.get("ask_en", ""))],
		"hint_ru": str(scenario.get("hint_ru", "")),
		"hint_en": str(scenario.get("hint_en", "")),
		"wanted": scenario.get("wanted", []).duplicate(),
		"taboo": scenario.get("taboo", []).duplicate(),
		"base_pay": bpay,
		"clean": {
			"pay": bpay,
			"rep": 6,
			"suspicion": 0,
			"reply_ru": str(scenario.get("clean_ru", "")),
			"reply_en": str(scenario.get("clean_en", "")),
			"news_ru": str(scenario.get("news_ru", "")).replace("{loc}", loc_ru),
			"news_en": str(scenario.get("news_en", "")).replace("{loc}", loc_en),
		},
		"tainted": {
			"pay": 6,
			"rep": -11,
			"suspicion": 12,
			"reply_ru": "«Тьфу, в склянке полно мутной примеси! Получишь лишь гроши за брак!»",
			"reply_en": "\"Pah, full of murky side-effects! Pennies is all you get for tainted brew!\"",
			"news_ru": "ЖАЛОБЫ (%s): Горожане недовольны грязным осадком в зельях из переулка." % loc_ru,
			"news_en": "COMPLAINTS (%s): Locals grumble over murky impurities in alley potions." % loc_en,
		},
		"twist": {
			"required": scenario.get("twist_req", []).duplicate(),
			"pay": tpay,
			"rep": 8 if int(scenario.get("twist_suspicion", 0)) <= 0 else 2,
			"suspicion": int(scenario.get("twist_suspicion", 0)),
			"reply_ru": str(scenario.get("twist_ru", "")),
			"reply_en": str(scenario.get("twist_en", "")),
			"news_ru": str(scenario.get("news_ru", "")).replace("{loc}", loc_ru),
			"news_en": str(scenario.get("news_en", "")).replace("{loc}", loc_en),
		},
		"refuse": {
			"rep": -3,
			"suspicion": 0,
			"reply_ru": "«Жаль! Пойду искать другую лавку до темноты…»",
			"reply_en": "\"Pity! I'll look for another shop before nightfall...\"",
		},
	}


static func _attach_verified_constraint(
	world_def: Dictionary,
	ingredients_by_id: Dictionary,
	base_vis: Dictionary,
	rng: DeterministicRng,
	day: int,
	seen_ids: Dictionary
) -> Dictionary:
	var max_mode: int = 7 if day >= 3 else 5
	var start_mode: int = rng.next_int(max_mode + 1)
	for offset in range(max_mode + 1):
		var mode: int = (start_mode + offset) % (max_mode + 1)
		var cand: Dictionary = _apply_mode_variant(base_vis, mode, rng)
		var cid: String = str(cand.get("id", ""))
		if seen_ids.has(cid):
			continue
		if has_valid_recipe(world_def, ingredients_by_id, cand, 4):
			return cand
	return {}


static func _apply_mode_variant(
	base_vis: Dictionary, mode: int, rng: DeterministicRng
) -> Dictionary:
	var v: Dictionary = base_vis.duplicate(true)
	var base_id: String = str(v["id"])
	if mode == 1:
		v["id"] = base_id + "_p1"
		v["task_type"] = "exact_formula"
		v["max_extra_properties"] = 1
		v["clean"]["pay"] = int(v["clean"]["pay"]) + 5
	elif mode == 2:
		v["id"] = base_id + "_p0"
		v["task_type"] = "exact_formula"
		v["max_extra_properties"] = 0
		v["clean"]["pay"] = int(v["clean"]["pay"]) + 9
	elif mode == 3:
		v["id"] = base_id + "_s3"
		v["task_type"] = "step_limit"
		v["max_steps"] = 3
		v["clean"]["pay"] = int(v["clean"]["pay"]) + 5
	elif mode == 4:
		v["id"] = base_id + "_s2"
		v["task_type"] = "step_limit"
		v["max_steps"] = 2
		v["clean"]["pay"] = int(v["clean"]["pay"]) + 9
	elif mode == 5:
		var ban_id: String = BAN_CANDIDATES[rng.next_int(BAN_CANDIDATES.size())]
		v["id"] = base_id + "_no_" + ban_id
		v["task_type"] = "forbidden_ingredient"
		v["banned_ingredients"] = [ban_id]
		v["clean"]["pay"] = int(v["clean"]["pay"]) + 8
	elif mode == 6:
		v["id"] = base_id + "_occ"
		v["task_type"] = "relic_assay"
		v["requires_occult"] = true
		v["clean"]["pay"] = int(v["clean"]["pay"]) + 12
	elif mode == 7:
		v["id"] = base_id + "_pot2"
		v["task_type"] = "potency_order"
		v["requires_potency"] = true
		v["clean"]["pay"] = int(v["clean"]["pay"]) + 11
	else:
		v["id"] = base_id + "_std"
	return v
