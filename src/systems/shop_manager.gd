class_name ShopManager
extends RefCounted
## Manages the Shady Apothecary v0.5 ("Криминалистика и 1 000+ Заказов") loop:
## Day/Night cycle, 24,000+ solver-verified QuestComposer quests, Forensic Incident
## Reconstruction mini-events, Tactical Lab Apparatus (`distill` / `vent`), Daily City
## World Events, Guild Bounties, fines & Guild Strikes (`defeat_reputation`), and Upgrades.

const BASE_IMPURITIES: Array[String] = [
	"aqua",
	"heat",
	"chill",
	"grease",
	"spirit",
	"metal",
	"crystal",
]

var day: int = 1
var phase: String = "day"
var endless_mode: bool = false
var gold: int = 38
var reputation: int = 50
var suspicion: int = 15
var strikes: int = 0
var clean_streak: int = 0
var pot_instability: int = 0
var pot_ingredients: Array[String] = []
var pot_state: MixtureState = MixtureState.new([], 0)
var test_drops_left: int = 1
var apparatus_left: int = 1
var forensic_mode: bool = false
var forensic_case: Dictionary = {}
var city_event: Dictionary = {}
var day_queue: Array = []
var visitor_idx: int = 0
var stock_by_id: Dictionary = {}
var upgrades_owned: Dictionary = {}
var daily_bounties: Array = []
var revealed_occult: Dictionary = {}
var discovered_recipes: Array = []
var today_news: Array = []
var chronicle_history: Array = []
var last_visitor_feedback: Dictionary = {}
var total_quests_served: int = 0

var _world_def: Dictionary = {}
var _ingredients_list: Array = []
var _ingredients_by_id: Dictionary = {}
var _properties_by_id: Dictionary = {}
var _visitors_catalog: Array = []
var _quest_grammar: Dictionary = {}
var _seen_visitor_ids: Dictionary = {}
var _shop_cfg: Dictionary = {}
var _max_props: int = 6
var _max_steps: int = 5
var _base_explode_at: int = 3


func configure_new_run(
	world_def: Dictionary,
	ingredients_list: Array,
	properties_by_id: Dictionary,
	visitors_list: Array,
	world_cfg: Dictionary,
	balance_cfg: Dictionary,
	quest_grammar: Dictionary = {}
) -> void:
	_world_def = world_def
	_ingredients_list = ingredients_list.duplicate(true)
	_properties_by_id = properties_by_id
	_visitors_catalog = visitors_list.duplicate(true)
	_quest_grammar = quest_grammar
	_shop_cfg = balance_cfg.get("shop", {})
	_max_props = int(world_cfg.get("max_mixture_properties", 6))
	_max_steps = int(world_cfg.get("max_pot_steps", 5))
	_base_explode_at = int(world_cfg.get("explosion_instability_threshold", 3))

	_ingredients_by_id.clear()
	stock_by_id.clear()
	for ing in ingredients_list:
		var iid: String = str(ing.get("id", ""))
		_ingredients_by_id[iid] = ing
		stock_by_id[iid] = int(ing.get("starting_stock", 2))

	day = 1
	phase = "day"
	endless_mode = false
	gold = int(_shop_cfg.get("starting_gold", 38))
	reputation = int(world_cfg.get("starting_reputation", 50))
	suspicion = int(world_cfg.get("starting_suspicion", 15))
	strikes = 0
	clean_streak = 0
	total_quests_served = 0
	forensic_mode = false
	upgrades_owned.clear()
	revealed_occult.clear()
	discovered_recipes.clear()
	today_news.clear()
	chronicle_history.clear()
	_seen_visitor_ids.clear()
	last_visitor_feedback.clear()

	_clear_pot_internal()
	_prepare_day_content()


func get_explosion_threshold() -> int:
	return _base_explode_at + (1 if upgrades_owned.has("upg_coil") else 0)


func get_daily_rent() -> int:
	var base_r: int = int(_shop_cfg.get("daily_rent", 12))
	if upgrades_owned.has("upg_seal"):
		base_r = int(_shop_cfg.get("upgraded_daily_rent", 7))
	return maxi(0, base_r + int(city_event.get("rent_delta", 0)))


func get_current_visitor() -> Dictionary:
	if phase != "day" or visitor_idx >= day_queue.size():
		return {}
	return day_queue[visitor_idx]


func pour_ingredient(ing_id: String) -> Dictionary:
	var pre_err: String = _validate_pour_preconditions(ing_id)
	if not pre_err.is_empty():
		return {"ok": false, "error": pre_err}

	if not forensic_mode:
		stock_by_id[ing_id] = int(stock_by_id[ing_id]) - 1
	var ing_meta: Dictionary = _ingredients_by_id[ing_id]

	var newly_revealed_secret: Dictionary = {}
	if bool(ing_meta.get("is_occult", false)) and not revealed_occult.has(ing_id):
		revealed_occult[ing_id] = true
		newly_revealed_secret = _world_def.get("occult_secrets", {}).get(ing_id, {})

	if pot_ingredients.is_empty():
		return _pour_first_ingredient(ing_id, ing_meta, newly_revealed_secret)
	return _pour_subsequent_ingredient(ing_id, ing_meta, newly_revealed_secret)


func use_apparatus(action: String) -> Dictionary:
	if phase != "day" or forensic_mode or apparatus_left <= 0 or pot_ingredients.is_empty():
		return {"ok": false, "error": "apparatus_unavailable"}
	if action == "vent":
		if pot_instability <= 0:
			return {"ok": false, "error": "already_stable"}
		apparatus_left -= 1
		pot_instability = maxi(0, pot_instability - 1)
		return {"ok": true, "action": "vent", "instability": pot_instability}
	if action == "distill":
		var filtered: String = _strip_first_base_impurity()
		if filtered.is_empty():
			return {"ok": false, "error": "no_base_impurity"}
		apparatus_left -= 1
		return {
			"ok": true,
			"action": "distill",
			"removed": filtered,
			"properties": pot_state.properties.duplicate(),
		}
	return {"ok": false, "error": "unknown_action"}


func perform_forensic_action(action: String) -> Dictionary:
	if phase != "day" or forensic_case.is_empty():
		return {"ok": false, "error": "no_active_case"}
	if action == "toggle":
		return _toggle_forensic_workbench()
	if action == "clue":
		return _unlock_forensic_deep_clue()
	if action == "submit":
		return _submit_forensic_reconstruction()
	return {"ok": false, "error": "unknown_forensic_action"}


func submit_guild_bounty(bounty_id: String = "") -> Dictionary:
	if forensic_mode:
		return {"ok": false, "error": "in_forensic_mode"}
	var target: Dictionary = {}
	for b in daily_bounties:
		if bool(b.get("completed", false)):
			continue
		var matches: bool = VisitorResolver.bounty_matches_pot(
			b, pot_state.properties, pot_ingredients
		)
		if (bounty_id.is_empty() or str(b.get("id", "")) == bounty_id) and matches:
			target = b
			break
	if target.is_empty():
		return {"ok": false, "error": "no_matching_bounty"}

	target["completed"] = true
	var pay: int = int(target.get("reward_gold", 24))
	gold += pay
	reputation = clampi(reputation + 6, 0, 100)
	suspicion = clampi(suspicion - 4, 0, 100)
	var gift: String = str(target.get("gift_ingredient", ""))
	if not gift.is_empty() and stock_by_id.has(gift):
		stock_by_id[gift] = int(stock_by_id[gift]) + 1
	_clear_pot_internal()
	return {"ok": true, "bounty": target, "pay": pay, "gift": gift}


func test_occult_with_litmus(ing_id: String) -> Dictionary:
	if test_drops_left <= 0:
		return {"ok": false, "error": "no_test_drops"}
	if not _ingredients_by_id.has(ing_id) or not bool(_ingredients_by_id[ing_id].get("is_occult", false)):
		return {"ok": false, "error": "not_occult"}
	test_drops_left -= 1
	revealed_occult[ing_id] = true
	return {
		"ok": true,
		"secret": _world_def.get("occult_secrets", {}).get(ing_id, {}),
	}


func dump_pot() -> void:
	_clear_pot_internal()


func serve_current_visitor() -> Dictionary:
	if forensic_mode:
		return {"ok": false, "error": "in_forensic_mode"}
	var vis: Dictionary = get_current_visitor()
	if vis.is_empty():
		return {"ok": false, "error": "no_active_visitor"}
	if pot_ingredients.is_empty():
		return {"ok": false, "error": "pot_empty"}

	var res: Dictionary = VisitorResolver.evaluate_potion_for_visitor(
		vis, pot_state.properties, pot_ingredients
	)
	_apply_visitor_resolution(vis, res, pot_state.properties, pot_ingredients)
	_clear_pot_internal()
	_advance_visitor_or_night()
	return {"ok": true, "resolution": res, "phase": phase}


func refuse_current_visitor() -> Dictionary:
	if forensic_mode:
		forensic_mode = false
		_clear_pot_internal()
	var vis: Dictionary = get_current_visitor()
	if vis.is_empty():
		return {"ok": false, "error": "no_active_visitor"}
	var res: Dictionary = VisitorResolver.evaluate_refusal(vis)
	_apply_visitor_resolution(vis, res, [], [])
	_clear_pot_internal()
	_advance_visitor_or_night()
	return {"ok": true, "resolution": res, "phase": phase}


func buy_night_stock(ing_id: String) -> Dictionary:
	if phase != "night":
		return {"ok": false, "error": "not_night"}
	if not _ingredients_by_id.has(ing_id):
		return {"ok": false, "error": "invalid_ingredient"}
	var cost: int = _calc_ingredient_cost(ing_id)
	if gold < cost:
		return {"ok": false, "error": "not_enough_gold"}
	gold -= cost
	stock_by_id[ing_id] = int(stock_by_id.get(ing_id, 0)) + 1
	return {"ok": true, "gold": gold, "new_stock": stock_by_id[ing_id]}


func buy_upgrade(upgrade_id: String) -> Dictionary:
	if phase != "night":
		return {"ok": false, "error": "not_night"}
	if upgrades_owned.has(upgrade_id):
		return {"ok": false, "error": "already_owned"}
	var found: Dictionary = {}
	for u in _shop_cfg.get("upgrades", []):
		if str(u.get("id", "")) == upgrade_id:
			found = u
			break
	if found.is_empty():
		return {"ok": false, "error": "unknown_upgrade"}
	var cost: int = int(found.get("cost", 25))
	if gold < cost:
		return {"ok": false, "error": "not_enough_gold"}
	gold -= cost
	upgrades_owned[upgrade_id] = true
	return {"ok": true, "gold": gold, "upgrade_id": upgrade_id}


func bribe_watch() -> Dictionary:
	var cost: int = int(_shop_cfg.get("bribe_cost", 18))
	var red: int = int(_shop_cfg.get("bribe_suspicion_reduction", 22))
	if gold < cost or suspicion <= 0:
		return {"ok": false, "error": "cannot_bribe"}
	gold -= cost
	suspicion = clampi(suspicion - red, 0, 100)
	return {"ok": true, "gold": gold, "suspicion": suspicion}


func clear_guild_strike() -> Dictionary:
	var cost: int = int(_shop_cfg.get("clear_strike_cost", 20))
	if gold < cost or strikes <= 0:
		return {"ok": false, "error": "cannot_clear_strike"}
	gold -= cost
	strikes = maxi(0, strikes - 1)
	reputation = clampi(reputation + 8, 0, 100)
	return {"ok": true, "gold": gold, "strikes": strikes}


func pay_rent_and_start_next_day() -> Dictionary:
	if phase != "night":
		return {"ok": false, "error": "not_night"}
	gold -= get_daily_rent()
	if gold < 0:
		phase = "defeat_debt"
		return {"ok": true, "phase": phase}

	var campaign_days: int = int(_shop_cfg.get("campaign_days", 7))
	if day >= campaign_days and not endless_mode:
		phase = "victory"
		return {"ok": true, "phase": phase}

	day += 1
	phase = "day"
	forensic_mode = false
	if reputation <= int(_shop_cfg.get("low_rep_threshold", 25)):
		suspicion = clampi(suspicion + int(_shop_cfg.get("low_rep_morning_suspicion", 5)), 0, 100)
	today_news.clear()
	last_visitor_feedback.clear()
	_clear_pot_internal()
	_prepare_day_content()
	return {"ok": true, "phase": phase, "day": day}


func continue_endless_after_victory() -> void:
	endless_mode = true
	day += 1
	phase = "day"
	forensic_mode = false
	today_news.clear()
	last_visitor_feedback.clear()
	_clear_pot_internal()
	_prepare_day_content()


func to_dict() -> Dictionary:
	return {
		"day": day,
		"phase": phase,
		"endless_mode": endless_mode,
		"gold": gold,
		"reputation": reputation,
		"suspicion": suspicion,
		"strikes": strikes,
		"clean_streak": clean_streak,
		"total_quests_served": total_quests_served,
		"stock_by_id": stock_by_id.duplicate(true),
		"upgrades_owned": upgrades_owned.duplicate(true),
		"daily_bounties": daily_bounties.duplicate(true),
		"forensic_case": forensic_case.duplicate(true),
		"city_event": city_event.duplicate(true),
		"revealed_occult": revealed_occult.duplicate(true),
		"discovered_recipes": discovered_recipes.duplicate(true),
		"today_news": today_news.duplicate(true),
		"chronicle_history": chronicle_history.duplicate(true),
		"visitor_idx": visitor_idx,
		"seen_visitor_ids": _seen_visitor_ids.duplicate(true),
	}


func restore_from_dict(data: Dictionary) -> void:
	if data.is_empty():
		return
	day = int(data.get("day", 1))
	phase = str(data.get("phase", "day"))
	endless_mode = bool(data.get("endless_mode", false))
	gold = int(data.get("gold", 38))
	reputation = int(data.get("reputation", 50))
	suspicion = int(data.get("suspicion", 15))
	strikes = int(data.get("strikes", 0))
	clean_streak = int(data.get("clean_streak", 0))
	total_quests_served = int(data.get("total_quests_served", 0))
	forensic_mode = false
	stock_by_id = data.get("stock_by_id", stock_by_id).duplicate(true)
	upgrades_owned = data.get("upgrades_owned", {}).duplicate(true)
	revealed_occult = data.get("revealed_occult", {}).duplicate(true)
	discovered_recipes = data.get("discovered_recipes", []).duplicate(true)
	today_news = data.get("today_news", []).duplicate(true)
	chronicle_history = data.get("chronicle_history", []).duplicate(true)
	_seen_visitor_ids = data.get("seen_visitor_ids", {}).duplicate(true)
	_prepare_day_content()
	if data.has("daily_bounties") and not data.get("daily_bounties", []).is_empty():
		daily_bounties = data.get("daily_bounties", []).duplicate(true)
	if data.has("forensic_case") and not data.get("forensic_case", {}).is_empty():
		forensic_case = data.get("forensic_case", {}).duplicate(true)
	visitor_idx = clampi(int(data.get("visitor_idx", 0)), 0, maxi(0, day_queue.size() - 1))


func _prepare_day_content() -> void:
	city_event = QuestComposer.roll_city_event(_world_def, _quest_grammar, day)
	_build_day_visitors()
	daily_bounties = VisitorResolver.build_daily_bounties(_world_def, day)
	forensic_case = ForensicGenerator.generate_daily_case(
		_world_def,
		_quest_grammar,
		_ingredients_list,
		_ingredients_by_id,
		day,
		int(_shop_cfg.get("forensic_attempts_per_case", 2))
	)


func _pour_first_ingredient(
	ing_id: String, ing_meta: Dictionary, newly_revealed_secret: Dictionary
) -> Dictionary:
	var start_props: Array = ing_meta.get("properties", []).duplicate()
	if bool(ing_meta.get("is_occult", false)):
		start_props.append(
			str(_world_def.get("occult_secrets", {}).get(ing_id, {}).get("solo_property", "glow"))
		)
	pot_ingredients.append(ing_id)
	pot_state = MixtureState.from_properties(start_props, 0)
	var vol: int = int(ing_meta.get("volatile", 0))
	if bool(ing_meta.get("is_occult", false)) and not forensic_mode:
		vol -= int(city_event.get("occult_calm", 0))
	pot_instability = maxi(0, vol)
	return {
		"ok": true,
		"exploded": false,
		"properties": pot_state.properties.duplicate(),
		"instability": pot_instability,
		"revealed_secret": newly_revealed_secret,
		"transitions": [],
	}


func _pour_subsequent_ingredient(
	ing_id: String, ing_meta: Dictionary, newly_revealed_secret: Dictionary
) -> Dictionary:
	var step_res: Dictionary = ReactionRuleEngine.apply_step(
		pot_state, ing_id, _ingredients_by_id, _world_def.get("rules", []), _max_props
	)
	if not bool(step_res.get("ok", false)):
		return _trigger_pot_explosion("overflow")

	var next_state: MixtureState = step_res["state"]
	if bool(ing_meta.get("is_occult", false)) and step_res.get("transitions", []).is_empty():
		var solo_prop: String = str(
			_world_def.get("occult_secrets", {}).get(ing_id, {}).get("solo_property", "glow")
		)
		var extra_raw: Array = next_state.properties.duplicate()
		extra_raw.append(solo_prop)
		next_state = MixtureState.from_properties(extra_raw, next_state.operation_count)

	var vol_delta: int = int(ing_meta.get("volatile", 0))
	if next_state.has_property("blaze") and not pot_state.has_property("blaze"):
		vol_delta += 1
	if bool(ing_meta.get("is_occult", false)) and not forensic_mode:
		vol_delta -= int(city_event.get("occult_calm", 0))
	pot_instability = maxi(0, pot_instability + vol_delta)

	var exp_thresh: int = 3 if forensic_mode else get_explosion_threshold()
	if pot_instability >= exp_thresh:
		return _trigger_pot_explosion("instability")

	pot_ingredients.append(ing_id)
	pot_state = next_state
	_record_discovered_transitions(step_res.get("transitions", []))
	return {
		"ok": true,
		"exploded": false,
		"properties": pot_state.properties.duplicate(),
		"instability": pot_instability,
		"revealed_secret": newly_revealed_secret,
		"transitions": step_res.get("transitions", []),
	}


func _strip_first_base_impurity() -> String:
	var cur_props: Array = pot_state.properties.duplicate()
	if cur_props.size() <= 1:
		return ""
	for imp in BASE_IMPURITIES:
		if cur_props.has(imp):
			cur_props.erase(imp)
			pot_state = MixtureState.from_properties(cur_props, pot_state.operation_count)
			return imp
	return ""


func _toggle_forensic_workbench() -> Dictionary:
	if bool(forensic_case.get("solved", false)) or bool(forensic_case.get("failed", false)):
		forensic_mode = false
		_clear_pot_internal()
		return {"ok": false, "error": "case_closed"}
	if not forensic_mode:
		for ing in pot_ingredients:
			if stock_by_id.has(ing):
				stock_by_id[ing] = int(stock_by_id[ing]) + 1
		forensic_mode = true
	else:
		forensic_mode = false
	_clear_pot_internal()
	return {"ok": true, "forensic_mode": forensic_mode}


func _unlock_forensic_deep_clue() -> Dictionary:
	if bool(forensic_case.get("extra_clue_revealed", false)):
		return {"ok": false, "error": "already_revealed"}
	if test_drops_left <= 0:
		return {"ok": false, "error": "no_test_drops"}
	test_drops_left -= 1
	forensic_case["extra_clue_revealed"] = true
	return {"ok": true, "clue_ru": forensic_case["extra_clue_ru"], "clue_en": forensic_case["extra_clue_en"]}


func _submit_forensic_reconstruction() -> Dictionary:
	if bool(forensic_case.get("solved", false)) or bool(forensic_case.get("failed", false)):
		return {"ok": false, "error": "case_closed"}
	if pot_ingredients.is_empty():
		return {"ok": false, "error": "pot_empty"}

	var ev: Dictionary = ForensicGenerator.evaluate_reconstruction(
		forensic_case, pot_state.properties, pot_ingredients, pot_instability, _properties_by_id
	)
	_clear_pot_internal()
	if bool(ev.get("matched", false)):
		return _finalize_forensic_success(ev)
	return _finalize_forensic_mismatch(ev)


func _finalize_forensic_success(ev: Dictionary) -> Dictionary:
	forensic_case["solved"] = true
	forensic_mode = false
	var pay: int = (
		int(forensic_case.get("reward_gold", 30))
		+ int(ev.get("bonus_gold", 0))
		+ int(city_event.get("forensic_bonus_gold", 0))
	)
	var relief: int = (
		int(forensic_case.get("suspicion_relief", 15))
		+ int(city_event.get("forensic_bonus_sus", 0))
	)
	gold += pay
	reputation = clampi(reputation + 10, 0, 100)
	suspicion = clampi(suspicion - relief, 0, 100)
	var t_ru: String = str(forensic_case.get("title_ru", ""))
	var t_en: String = str(forensic_case.get("title_en", ""))
	var item: Dictionary = {
		"day": day,
		"news_ru": "РАСКРЫТО (%s): Алхимик блестяще восстановил картину инцидента!" % t_ru,
		"news_en": "SOLVED (%s): The Heather Alley apothecary reconstructed the incident!" % t_en,
	}
	today_news.append(item)
	chronicle_history.append(item)
	return {"ok": true, "solved": true, "pay": pay, "suspicion_relief": relief, "eval": ev}


func _finalize_forensic_mismatch(ev: Dictionary) -> Dictionary:
	var rem: int = int(forensic_case.get("attempts_left", 1)) - 1
	forensic_case["attempts_left"] = rem
	forensic_case["last_diff_ru"] = str(ev.get("diff_ru", ""))
	forensic_case["last_diff_en"] = str(ev.get("diff_en", ""))
	if rem <= 0:
		forensic_case["failed"] = true
		forensic_mode = false
		var fine: int = int(_shop_cfg.get("forensic_fail_fine", 8))
		gold = maxi(0, gold - fine)
		reputation = clampi(reputation + int(_shop_cfg.get("forensic_fail_rep", -10)), 0, 100)
		suspicion = clampi(
			suspicion + _scale_positive_suspicion(int(_shop_cfg.get("forensic_fail_suspicion", 12))),
			0,
			100
		)
		if suspicion >= 100:
			phase = "defeat_arrest"
		elif reputation <= 0:
			phase = "defeat_reputation"
	return {"ok": true, "solved": false, "failed": rem <= 0, "attempts_left": rem, "eval": ev}


func _scale_positive_suspicion(delta: int) -> int:
	if delta > 0 and upgrades_owned.has("upg_chimney"):
		return maxi(1, int(floor(float(delta) * 0.5)))
	return delta


func _trigger_pot_explosion(reason: String) -> Dictionary:
	_clear_pot_internal()
	if forensic_mode:
		return {
			"ok": true,
			"exploded": true,
			"reason": reason,
			"suspicion_added": 0,
			"suspicion": suspicion,
			"phase": phase,
		}
	var pen: int = _scale_positive_suspicion(int(_shop_cfg.get("explosion_suspicion_penalty", 14)))
	suspicion = clampi(suspicion + pen, 0, 100)
	if suspicion >= 100:
		phase = "defeat_arrest"
	return {
		"ok": true,
		"exploded": true,
		"reason": reason,
		"suspicion_added": pen,
		"suspicion": suspicion,
		"phase": phase,
	}


func _clear_pot_internal() -> void:
	pot_ingredients.clear()
	pot_state = MixtureState.new([], 0)
	pot_instability = 0


func _validate_pour_preconditions(ing_id: String) -> String:
	if phase != "day":
		return "not_in_day_phase"
	if not _ingredients_by_id.has(ing_id):
		return "invalid_ingredient"
	if not forensic_mode and int(stock_by_id.get(ing_id, 0)) <= 0:
		return "out_of_stock"
	if pot_ingredients.size() >= _max_steps:
		return "pot_full"
	return ""


func _drops_per_visitor() -> int:
	var base_d: int = int(_shop_cfg.get("free_test_drops_per_visitor", 1))
	return base_d + (1 if upgrades_owned.has("upg_litmus") else 0)


func _apparatus_per_visitor() -> int:
	var base_a: int = int(_shop_cfg.get("free_apparatus_per_visitor", 1))
	return base_a + (1 if upgrades_owned.has("upg_retort") else 0)


func _build_day_visitors() -> void:
	var per_day: int = int(_shop_cfg.get("visitors_per_day", 4))
	var rng: DeterministicRng = DeterministicRng.new(
		"%s::day_%d" % [str(_world_def.get("normalized_seed", "48291")), day],
		str(_world_def.get("generator_version", "4.0.0"))
	)
	day_queue.clear()

	# 1. Include 1 signature handcrafted story visitor first
	var eligible_unseen: Array = []
	var eligible_any: Array = []
	for v in _visitors_catalog:
		if int(v.get("day_min", 1)) <= day:
			eligible_any.append(v)
			if not _seen_visitor_ids.has(str(v.get("id", ""))):
				eligible_unseen.append(v)
	var shuf_story: Array = rng.shuffle_copy(
		eligible_unseen if not eligible_unseen.is_empty() else eligible_any
	)
	if not shuf_story.is_empty():
		day_queue.append(shuf_story[0])

	# 2. Fill remaining slots from the 24,000+ solver-verified QuestComposer pool!
	var slot: int = 1
	while day_queue.size() < per_day and slot <= per_day + 4:
		var pvis: Dictionary = QuestComposer.compose_procedural_visitor(
			_world_def, _quest_grammar, _ingredients_by_id, day, slot, _seen_visitor_ids
		)
		slot += 1
		if not pvis.is_empty() and not _queue_has_id(str(pvis.get("id", ""))):
			day_queue.append(pvis)

	# Fallback if quest_grammar wasn't passed (e.g. legacy unit tests)
	for cand in shuf_story:
		if day_queue.size() >= per_day:
			break
		if not _queue_has_id(str(cand.get("id", ""))):
			day_queue.append(cand)

	visitor_idx = 0
	test_drops_left = _drops_per_visitor()
	apparatus_left = _apparatus_per_visitor()


func _queue_has_id(vid: String) -> bool:
	for q in day_queue:
		if str(q.get("id", "")) == vid:
			return true
	return false


func _calc_ingredient_cost(ing_id: String) -> int:
	var ing: Dictionary = _ingredients_by_id.get(ing_id, {})
	var cost: int = int(ing.get("cost", 4))
	if str(city_event.get("scarce_ing", "")) == ing_id:
		cost += 2
	var disc_cat: String = str(city_event.get("discount_cat", ""))
	if disc_cat == "occult" and bool(ing.get("is_occult", false)):
		cost -= 3
	elif not disc_cat.is_empty() and (str(ing.get("category", "")) == disc_cat or str(ing.get("category", "")) == "fungi"):
		cost -= 1
	if reputation >= int(_shop_cfg.get("high_rep_threshold", 75)):
		cost -= 1
	return maxi(1, cost)


func _compute_event_adjusted_pay(
	raw_pay: int, outcome: String, pot_props: Array, used_ings: Array
) -> int:
	if raw_pay <= 0:
		return 0
	var p: float = float(raw_pay)
	if reputation >= int(_shop_cfg.get("high_rep_threshold", 75)):
		p *= float(_shop_cfg.get("high_rep_pay_mult", 1.2))
	elif reputation <= int(_shop_cfg.get("low_rep_threshold", 25)):
		p *= float(_shop_cfg.get("low_rep_pay_mult", 0.75))

	for bp in city_event.get("bonus_props", []):
		if pot_props.has(str(bp)):
			p *= float(city_event.get("pay_mult", 1.0))
			break
	if outcome == "twist" and city_event.has("twist_mult"):
		p *= float(city_event.get("twist_mult", 1.0))

	var final_p: int = int(round(p))
	if outcome == "clean":
		final_p += int(city_event.get("pure_bonus", 0))
	if int(city_event.get("occult_bonus", 0)) > 0:
		for iid in used_ings:
			if bool(_ingredients_by_id.get(str(iid), {}).get("is_occult", false)):
				final_p += int(city_event.get("occult_bonus", 0))
				break
	return final_p


func _apply_visitor_resolution(
	vis: Dictionary, res: Dictionary, pot_props: Array, used_ings: Array
) -> void:
	_seen_visitor_ids[str(vis.get("id", ""))] = true
	total_quests_served += 1

	var outcome: String = str(res.get("outcome", ""))
	var final_pay: int = _compute_event_adjusted_pay(
		int(res.get("pay", 0)), outcome, pot_props, used_ings
	)
	var base_fine: int = int(res.get("fine", 0))
	if base_fine > 0:
		base_fine += int(city_event.get("fine_delta", 0))
		if day > 2:
			base_fine += (day - 2) * 2

	var confiscated_ing: String = _settle_fine_or_confiscate(base_fine)
	gold += final_pay
	var rep_add: int = int(res.get("rep_delta", 0))
	if outcome == "clean" or outcome == "twist":
		rep_add += int(city_event.get("rep_bonus", 0))
	reputation = clampi(reputation + rep_add, 0, 100)
	suspicion = clampi(
		suspicion + _scale_positive_suspicion(int(res.get("suspicion_delta", 0))), 0, 100
	)
	_update_strikes_and_streak(int(res.get("strike_delta", 0)), outcome)

	var gift: String = str(res.get("gift_ingredient", ""))
	if not gift.is_empty() and stock_by_id.has(gift):
		stock_by_id[gift] = int(stock_by_id[gift]) + 1

	res["pay"] = final_pay
	res["fine_paid"] = base_fine
	res["confiscated_ingredient"] = confiscated_ing
	_store_feedback_and_news(vis, res, outcome, final_pay, base_fine, confiscated_ing, gift)


func _settle_fine_or_confiscate(base_fine: int) -> String:
	if base_fine <= 0:
		return ""
	if gold >= base_fine:
		gold -= base_fine
		return ""
	gold = 0
	return _confiscate_one_bottle()


func _update_strikes_and_streak(strike_add: int, outcome: String) -> void:
	if strike_add > 0:
		strikes += strike_add
		clean_streak = 0
	elif outcome == "clean" or outcome == "twist":
		clean_streak += 1
		if clean_streak >= int(_shop_cfg.get("clean_streak_to_heal_strike", 3)) and strikes > 0:
			strikes -= 1
			clean_streak = 0
	elif outcome == "tainted":
		clean_streak = 0


func _store_feedback_and_news(
	vis: Dictionary,
	res: Dictionary,
	outcome: String,
	final_pay: int,
	base_fine: int,
	confiscated_ing: String,
	gift: String
) -> void:
	last_visitor_feedback = {
		"visitor_name_ru": vis.get("name_ru", ""),
		"visitor_name_en": vis.get("name_en", ""),
		"portrait": vis.get("portrait", "🧪"),
		"outcome": outcome,
		"pay": final_pay,
		"fine": base_fine,
		"strike_delta": int(res.get("strike_delta", 0)),
		"confiscated_ingredient": confiscated_ing,
		"gift_ingredient": gift,
		"reply_ru": res.get("reply_ru", ""),
		"reply_en": res.get("reply_en", ""),
	}
	var n_ru: String = str(res.get("news_ru", ""))
	if not n_ru.is_empty():
		var item: Dictionary = {
			"day": day,
			"news_ru": n_ru,
			"news_en": str(res.get("news_en", "")),
		}
		today_news.append(item)
		chronicle_history.append(item)


func _confiscate_one_bottle() -> String:
	for k in stock_by_id.keys():
		if int(stock_by_id[k]) > 0:
			stock_by_id[k] = int(stock_by_id[k]) - 1
			return str(k)
	return ""


func _advance_visitor_or_night() -> void:
	if suspicion >= 100:
		phase = "defeat_arrest"
		return
	var max_st: int = int(_shop_cfg.get("max_strikes", 3))
	if strikes >= max_st or reputation <= 0:
		phase = "defeat_reputation"
		return
	visitor_idx += 1
	test_drops_left = _drops_per_visitor()
	apparatus_left = _apparatus_per_visitor()
	if visitor_idx >= day_queue.size():
		phase = "night"


func _record_discovered_transitions(transitions: Array) -> void:
	for tr in transitions:
		var rec_key: String = "%s+%s->%s" % [
			str(tr.get("input_property", "")),
			str(tr.get("reagent", "")),
			str(tr.get("output_property", "")),
		]
		var exists: bool = false
		for d in discovered_recipes:
			if str(d.get("key", "")) == rec_key:
				exists = true
				break
		if not exists:
			discovered_recipes.append({
				"key": rec_key,
				"input_property": str(tr.get("input_property", "")),
				"reagent": str(tr.get("reagent", "")),
				"output_property": str(tr.get("output_property", "")),
				"category": str(tr.get("category", "standard")),
			})
