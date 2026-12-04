class_name ShopManager
extends RefCounted
## Manages the Shady Apothecary v0.4 ("Лавка сомнительного алхимика") gameplay loop:
## Day/Night cycle, bottle stock, volatile cauldron, experimental Guild Bounties,
## meaningful failure fines & Guild Strikes (`0..3` -> `defeat_reputation`),
## Reputation pay/discount tiers, and 4 permanent Workshop Upgrades.

var day: int = 1
var phase: String = "day"  # "day" | "night" | "victory" | "defeat_arrest" | "defeat_debt" | "defeat_reputation"
var endless_mode: bool = false
var gold: int = 35
var reputation: int = 50
var suspicion: int = 15
var strikes: int = 0
var clean_streak: int = 0
var pot_instability: int = 0
var pot_ingredients: Array[String] = []
var pot_state: MixtureState = MixtureState.new([], 0)
var test_drops_left: int = 1
var stock_by_id: Dictionary = {}
var upgrades_owned: Dictionary = {}
var daily_bounties: Array = []
var revealed_occult: Dictionary = {}
var discovered_recipes: Array = []
var today_news: Array = []
var chronicle_history: Array = []
var last_visitor_feedback: Dictionary = {}

var _world_def: Dictionary = {}
var _ingredients_by_id: Dictionary = {}
var _properties_by_id: Dictionary = {}
var _visitors_catalog: Array = []
var _day_queue: Array = []
var _visitor_idx: int = 0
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
	balance_cfg: Dictionary
) -> void:
	_world_def = world_def
	_properties_by_id = properties_by_id
	_visitors_catalog = visitors_list.duplicate(true)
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
	gold = int(_shop_cfg.get("starting_gold", 35))
	reputation = int(world_cfg.get("starting_reputation", 50))
	suspicion = int(world_cfg.get("starting_suspicion", 15))
	strikes = 0
	clean_streak = 0
	upgrades_owned.clear()
	revealed_occult.clear()
	discovered_recipes.clear()
	today_news.clear()
	chronicle_history.clear()
	_seen_visitor_ids.clear()
	last_visitor_feedback.clear()

	_clear_pot_internal()
	_build_day_visitors()
	_build_daily_bounties()


func get_explosion_threshold() -> int:
	return _base_explode_at + (1 if upgrades_owned.has("upg_coil") else 0)


func get_daily_rent() -> int:
	if upgrades_owned.has("upg_seal"):
		return int(_shop_cfg.get("upgraded_daily_rent", 7))
	return int(_shop_cfg.get("daily_rent", 12))


func get_current_visitor() -> Dictionary:
	if phase != "day" or _visitor_idx >= _day_queue.size():
		return {}
	return _day_queue[_visitor_idx]


func get_visitor_progress() -> Dictionary:
	return {
		"current": mini(_visitor_idx + 1, _day_queue.size()),
		"total": _day_queue.size(),
	}


func pour_ingredient(ing_id: String) -> Dictionary:
	var pre_err: String = _validate_pour_preconditions(ing_id)
	if not pre_err.is_empty():
		return {"ok": false, "error": pre_err}

	stock_by_id[ing_id] = int(stock_by_id[ing_id]) - 1
	var ing_meta: Dictionary = _ingredients_by_id[ing_id]

	var newly_revealed_secret: Dictionary = {}
	if bool(ing_meta.get("is_occult", false)) and not revealed_occult.has(ing_id):
		revealed_occult[ing_id] = true
		newly_revealed_secret = _world_def.get("occult_secrets", {}).get(ing_id, {})

	if pot_ingredients.is_empty():
		var start_props: Array = ing_meta.get("properties", []).duplicate()
		if bool(ing_meta.get("is_occult", false)):
			start_props.append(
				str(_world_def.get("occult_secrets", {}).get(ing_id, {}).get("solo_property", "glow"))
			)
		pot_ingredients.append(ing_id)
		pot_state = MixtureState.from_properties(start_props, 0)
		pot_instability = maxi(0, int(ing_meta.get("volatile", 0)))
		return {
			"ok": true,
			"exploded": false,
			"properties": pot_state.properties.duplicate(),
			"instability": pot_instability,
			"revealed_secret": newly_revealed_secret,
			"transitions": [],
		}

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
	pot_instability = maxi(0, pot_instability + vol_delta)

	if pot_instability >= get_explosion_threshold():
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


func get_matching_guild_bounty() -> Dictionary:
	for b in daily_bounties:
		if not bool(b.get("completed", false)) and VisitorResolver.bounty_matches_pot(
			b, pot_state.properties, pot_ingredients
		):
			return b
	return {}


func submit_guild_bounty(bounty_id: String = "") -> Dictionary:
	var target: Dictionary = {}
	for b in daily_bounties:
		if bool(b.get("completed", false)):
			continue
		var matches: bool = VisitorResolver.bounty_matches_pot(b, pot_state.properties, pot_ingredients)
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
	var vis: Dictionary = get_current_visitor()
	if vis.is_empty():
		return {"ok": false, "error": "no_active_visitor"}
	if pot_ingredients.is_empty():
		return {"ok": false, "error": "pot_empty"}

	var res: Dictionary = VisitorResolver.evaluate_potion_for_visitor(
		vis, pot_state.properties, pot_ingredients
	)
	_apply_visitor_resolution(vis, res)
	_clear_pot_internal()
	_advance_visitor_or_night()
	return {"ok": true, "resolution": res, "phase": phase}


func refuse_current_visitor() -> Dictionary:
	var vis: Dictionary = get_current_visitor()
	if vis.is_empty():
		return {"ok": false, "error": "no_active_visitor"}
	var res: Dictionary = VisitorResolver.evaluate_refusal(vis)
	_apply_visitor_resolution(vis, res)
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
	var rent: int = get_daily_rent()
	gold -= rent
	if gold < 0:
		phase = "defeat_debt"
		return {"ok": true, "phase": phase}

	var campaign_days: int = int(_shop_cfg.get("campaign_days", 7))
	if day >= campaign_days and not endless_mode:
		phase = "victory"
		return {"ok": true, "phase": phase}

	day += 1
	phase = "day"
	if reputation <= int(_shop_cfg.get("low_rep_threshold", 25)):
		suspicion = clampi(suspicion + int(_shop_cfg.get("low_rep_morning_suspicion", 5)), 0, 100)
	today_news.clear()
	last_visitor_feedback.clear()
	_clear_pot_internal()
	_build_day_visitors()
	_build_daily_bounties()
	return {"ok": true, "phase": phase, "day": day}


func continue_endless_after_victory() -> void:
	endless_mode = true
	day += 1
	phase = "day"
	today_news.clear()
	last_visitor_feedback.clear()
	_clear_pot_internal()
	_build_day_visitors()
	_build_daily_bounties()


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
		"stock_by_id": stock_by_id.duplicate(true),
		"upgrades_owned": upgrades_owned.duplicate(true),
		"daily_bounties": daily_bounties.duplicate(true),
		"revealed_occult": revealed_occult.duplicate(true),
		"discovered_recipes": discovered_recipes.duplicate(true),
		"today_news": today_news.duplicate(true),
		"chronicle_history": chronicle_history.duplicate(true),
		"visitor_idx": _visitor_idx,
		"seen_visitor_ids": _seen_visitor_ids.duplicate(true),
	}


func restore_from_dict(data: Dictionary) -> void:
	if data.is_empty():
		return
	day = int(data.get("day", 1))
	phase = str(data.get("phase", "day"))
	endless_mode = bool(data.get("endless_mode", false))
	gold = int(data.get("gold", 35))
	reputation = int(data.get("reputation", 50))
	suspicion = int(data.get("suspicion", 15))
	strikes = int(data.get("strikes", 0))
	clean_streak = int(data.get("clean_streak", 0))
	stock_by_id = data.get("stock_by_id", stock_by_id).duplicate(true)
	upgrades_owned = data.get("upgrades_owned", {}).duplicate(true)
	revealed_occult = data.get("revealed_occult", {}).duplicate(true)
	discovered_recipes = data.get("discovered_recipes", []).duplicate(true)
	today_news = data.get("today_news", []).duplicate(true)
	chronicle_history = data.get("chronicle_history", []).duplicate(true)
	_seen_visitor_ids = data.get("seen_visitor_ids", {}).duplicate(true)
	_build_day_visitors()
	_build_daily_bounties()
	if data.has("daily_bounties") and not data.get("daily_bounties", []).is_empty():
		daily_bounties = data.get("daily_bounties", []).duplicate(true)
	_visitor_idx = clampi(int(data.get("visitor_idx", 0)), 0, maxi(0, _day_queue.size() - 1))


func _scale_positive_suspicion(delta: int) -> int:
	if delta > 0 and upgrades_owned.has("upg_chimney"):
		return maxi(1, int(floor(float(delta) * 0.5)))
	return delta


func _trigger_pot_explosion(reason: String) -> Dictionary:
	var pen: int = _scale_positive_suspicion(int(_shop_cfg.get("explosion_suspicion_penalty", 14)))
	suspicion = clampi(suspicion + pen, 0, 100)
	_clear_pot_internal()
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
	if int(stock_by_id.get(ing_id, 0)) <= 0:
		return "out_of_stock"
	if pot_ingredients.size() >= _max_steps:
		return "pot_full"
	return ""


func _drops_per_visitor() -> int:
	var base_d: int = int(_shop_cfg.get("free_test_drops_per_visitor", 1))
	return base_d + (1 if upgrades_owned.has("upg_litmus") else 0)


func _build_day_visitors() -> void:
	var per_day: int = int(_shop_cfg.get("visitors_per_day", 3))
	var rng: DeterministicRng = DeterministicRng.new(
		"%s::day_%d" % [str(_world_def.get("normalized_seed", "48291")), day],
		str(_world_def.get("generator_version", "4.0.0"))
	)
	var eligible_unseen: Array = []
	var eligible_any: Array = []
	for v in _visitors_catalog:
		if int(v.get("day_min", 1)) <= day:
			eligible_any.append(v)
			if not _seen_visitor_ids.has(str(v.get("id", ""))):
				eligible_unseen.append(v)

	var shuf_new: Array = rng.shuffle_copy(eligible_unseen)
	var shuf_any: Array = rng.shuffle_copy(eligible_any)
	_day_queue.clear()
	for cand in shuf_new:
		if _day_queue.size() >= per_day:
			break
		_day_queue.append(cand)
	for cand2 in shuf_any:
		if _day_queue.size() >= per_day:
			break
		if not _day_queue.has(cand2):
			_day_queue.append(cand2)

	_visitor_idx = 0
	test_drops_left = _drops_per_visitor()


func _build_daily_bounties() -> void:
	daily_bounties = VisitorResolver.build_daily_bounties(_world_def, day)


func _calc_ingredient_cost(ing_id: String) -> int:
	var base_cost: int = int(_ingredients_by_id.get(ing_id, {}).get("cost", 4))
	if reputation >= int(_shop_cfg.get("high_rep_threshold", 75)):
		return maxi(1, base_cost - 1)
	return base_cost


func _apply_visitor_resolution(vis: Dictionary, res: Dictionary) -> void:
	var vid: String = str(vis.get("id", ""))
	_seen_visitor_ids[vid] = true

	var raw_pay: int = int(res.get("pay", 0))
	var final_pay: int = raw_pay
	if raw_pay > 0:
		if reputation >= int(_shop_cfg.get("high_rep_threshold", 75)):
			final_pay = int(round(float(raw_pay) * float(_shop_cfg.get("high_rep_pay_mult", 1.2))))
		elif reputation <= int(_shop_cfg.get("low_rep_threshold", 25)):
			final_pay = int(round(float(raw_pay) * float(_shop_cfg.get("low_rep_pay_mult", 0.75))))

	var base_fine: int = int(res.get("fine", 0))
	if base_fine > 0 and day > 2:
		base_fine += (day - 2) * 2

	var confiscated_ing: String = ""
	if base_fine > 0:
		if gold >= base_fine:
			gold -= base_fine
		else:
			gold = 0
			confiscated_ing = _confiscate_one_bottle()

	gold += final_pay
	reputation = clampi(reputation + int(res.get("rep_delta", 0)), 0, 100)
	var sus_delta: int = _scale_positive_suspicion(int(res.get("suspicion_delta", 0)))
	suspicion = clampi(suspicion + sus_delta, 0, 100)

	var strike_add: int = int(res.get("strike_delta", 0))
	var outcome: String = str(res.get("outcome", ""))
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

	var gift: String = str(res.get("gift_ingredient", ""))
	if not gift.is_empty() and stock_by_id.has(gift):
		stock_by_id[gift] = int(stock_by_id[gift]) + 1

	res["pay"] = final_pay
	res["fine_paid"] = base_fine
	res["confiscated_ingredient"] = confiscated_ing

	last_visitor_feedback = {
		"visitor_name_ru": vis.get("name_ru", ""),
		"visitor_name_en": vis.get("name_en", ""),
		"portrait": vis.get("portrait", "🧪"),
		"outcome": outcome,
		"pay": final_pay,
		"fine": base_fine,
		"strike_delta": strike_add,
		"confiscated_ingredient": confiscated_ing,
		"gift_ingredient": gift,
		"reply_ru": res.get("reply_ru", ""),
		"reply_en": res.get("reply_en", ""),
	}

	var n_ru: String = str(res.get("news_ru", ""))
	var n_en: String = str(res.get("news_en", ""))
	if not n_ru.is_empty():
		var item: Dictionary = {"day": day, "news_ru": n_ru, "news_en": n_en}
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
	_visitor_idx += 1
	test_drops_left = _drops_per_visitor()
	if _visitor_idx >= _day_queue.size():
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
