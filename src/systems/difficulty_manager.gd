class_name DifficultyManager
extends RefCounted
## Adaptive assistance manager (Levels 0..4).
## Adjusts ONLY guidance and hints — NEVER modifies WorldDefinition, Seed, or RuleEngine.

var adaptive_hints_enabled: bool = true
var current_level: int = 0
var experiments_since_discovery: int = 0
var failed_hypotheses_count: int = 0
var hints_used_count: int = 0
var last_discovery_unix: int = 0
var cooldown_remaining: int = 0

var _max_level: int = 4
var _stagnation_per_level: int = 3
var _failures_per_level: int = 2
var _min_exp_before_auto: int = 3
var _cooldown_experiments: int = 2
var _decay_on_discovery: int = 2


func _init(diff_balance: Dictionary = {}) -> void:
	configure(diff_balance)


func configure(diff_balance: Dictionary = {}) -> void:
	_max_level = int(diff_balance.get("max_hint_level", 4))
	_stagnation_per_level = maxi(1, int(diff_balance.get("stagnation_experiments_per_level", 3)))
	_failures_per_level = maxi(1, int(diff_balance.get("failed_hypotheses_per_level", 2)))
	_min_exp_before_auto = maxi(1, int(diff_balance.get("min_experiments_before_first_auto_hint", 3)))
	_cooldown_experiments = maxi(1, int(diff_balance.get("hint_cooldown_experiments", 2)))
	_decay_on_discovery = maxi(1, int(diff_balance.get("level_decay_on_discovery", 2)))


func reset(now_unix: int = 0) -> void:
	current_level = 0
	experiments_since_discovery = 0
	failed_hypotheses_count = 0
	hints_used_count = 0
	last_discovery_unix = now_unix
	cooldown_remaining = 0


func record_rejected_step() -> void:
	failed_hypotheses_count += 1


func record_experiment_outcome(
	made_new_discovery: bool,
	was_novel_mixture: bool,
	total_experiments: int,
	now_unix: int = 0
) -> Dictionary:
	if cooldown_remaining > 0:
		cooldown_remaining -= 1

	if made_new_discovery:
		experiments_since_discovery = 0
		failed_hypotheses_count = 0
		last_discovery_unix = now_unix
		current_level = maxi(0, current_level - _decay_on_discovery)
		return {"auto_hint_ready": false, "level": current_level}

	experiments_since_discovery += 1
	if not was_novel_mixture:
		failed_hypotheses_count += 1

	if not adaptive_hints_enabled:
		return {"auto_hint_ready": false, "level": current_level}

	# Gradual +1 level step only after sustained stagnation, never immediately after 1 failure.
	var should_advance: bool = (
		total_experiments >= _min_exp_before_auto
		and (
			experiments_since_discovery >= _stagnation_per_level * (current_level + 1)
			or failed_hypotheses_count >= _failures_per_level * (current_level + 2)
		)
	)
	if should_advance and current_level < (_max_level - 1):
		# Auto-progression caps at Level 3; Level 4 (partial path) requires explicit request!
		current_level += 1
		cooldown_remaining = _cooldown_experiments
		return {"auto_hint_ready": true, "level": current_level}

	return {"auto_hint_ready": false, "level": current_level}


func generate_hint(
	explicit_request: bool,
	world_def: Dictionary,
	solver: CombinationSolver,
	discovery_mgr: DiscoveryManager,
	research_mgr: ResearchManager,
	loc: LocalizationService,
	catalogs: Dictionary
) -> Dictionary:
	if not adaptive_hints_enabled and not explicit_request:
		return {
			"available": false,
			"level": 0,
			"text": loc.t("hint_disabled"),
			"target_rule": {},
		}

	var effective_level: int = current_level
	if explicit_request:
		effective_level = mini(_max_level, maxi(1, current_level + 1))
		current_level = effective_level

	if effective_level <= 0:
		return {
			"available": false,
			"level": 0,
			"text": loc.t("hint_level_0"),
			"target_rule": {},
		}

	var props_by_id: Dictionary = catalogs.get("properties_by_id", {})
	var ings_by_id: Dictionary = catalogs.get("ingredients_by_id", {})
	var base_ids: Array = catalogs.get("base_ingredient_ids", [])
	var all_ids: Array = catalogs.get("all_ingredient_ids", [])
	var known_props: Array[String] = research_mgr.get_discovered_property_ids()

	# Find an undiscovered rule whose input_property (and catalyst if any) is already known/reachable.
	var candidate_rule: Dictionary = {}
	for r in world_def.get("rules", []):
		var in_p: String = str(r.get("input_property", ""))
		var reag: String = str(r.get("reagent", ""))
		if discovery_mgr.is_rule_known_or_observed(in_p, reag):
			continue
		var req_p: String = str(r.get("required_property", ""))
		if known_props.has(in_p) and (req_p.is_empty() or known_props.has(req_p)):
			candidate_rule = r
			break

	if candidate_rule.is_empty():
		for r in world_def.get("rules", []):
			var in_p: String = str(r.get("input_property", ""))
			var reag: String = str(r.get("reagent", ""))
			if not discovery_mgr.is_rule_known_or_observed(in_p, reag):
				candidate_rule = r
				break

	if candidate_rule.is_empty():
		var done_msg: String = (
			"Все правила этого мира уже исследованы!"
			if loc.get_locale() == "ru"
			else "All reaction rules in this world have been discovered!"
		)
		return {"available": true, "level": effective_level, "text": done_msg, "target_rule": {}}

	hints_used_count += 1
	var in_prop: String = str(candidate_rule["input_property"])
	var reagent: String = str(candidate_rule["reagent"])
	var out_prop: String = str(candidate_rule["output_property"])
	var in_cat: String = str(props_by_id.get(in_prop, {}).get("category", "matter"))
	var out_cat: String = str(props_by_id.get(out_prop, {}).get("category", "energy"))
	var is_ru: bool = loc.get_locale() == "ru"
	var text: String = ""

	if effective_level == 1:
		text = (
			"Уровень 1 • Категория: изучите вещества со свойствами категории «%s» — там скрыта неоткрытая реакция."
			% loc.property_category_name(in_cat)
			if is_ru
			else "Level 1 • Category: investigate substances carrying '%s' properties — an undiscovered reaction awaits."
			% loc.property_category_name(in_cat)
		)
	elif effective_level == 2:
		text = (
			"Уровень 2 • Реагент: попробуйте добавить реагент «%s» к смесям со свойствами категории «%s»."
			% [loc.ingredient_name(reagent), loc.property_category_name(in_cat)]
			if is_ru
			else "Level 2 • Reagent: try adding '%s' to mixtures with '%s' properties."
			% [loc.ingredient_name(reagent), loc.property_category_name(in_cat)]
		)
	elif effective_level == 3:
		discovery_mgr.mark_spoiler_hint_used(in_prop, reagent)
		text = (
			"Уровень 3 • Направление: свойство «%s» вступает в реакцию и создаёт новое свойство категории «%s»."
			% [loc.property_name(in_prop), loc.property_category_name(out_cat)]
			if is_ru
			else "Level 3 • Direction: property '%s' can transform into a '%s' property."
			% [loc.property_name(in_prop), loc.property_category_name(out_cat)]
		)
	else:
		discovery_mgr.mark_spoiler_hint_used(in_prop, reagent)
		var path_res: Dictionary = solver.find_path_to_property(
			out_prop,
			world_def,
			ings_by_id,
			base_ids,
			all_ids,
			{"max_depth": 3, "max_states": 3500}
		)
		if bool(path_res.get("found", false)) and not path_res.get("sequence", []).is_empty():
			var start_base: String = str(path_res["initial_ingredient"])
			var seq: Array = path_res["sequence"]
			var first_reag: String = str(seq[0])
			text = (
				"Уровень 4 • Часть пути: начните опыт с вещества «%s», добавьте «%s»%s."
				% [
					loc.ingredient_name(start_base),
					loc.ingredient_name(first_reag),
					(
						" и продолжите цепочку ещё %d шагом(ами)" % (seq.size() - 1)
						if seq.size() > 1
						else " и оцените изменение свойства «" + loc.property_name(in_prop) + "»"
					),
				]
				if is_ru
				else "Level 4 • Partial Path: begin with '%s', add '%s'%s."
				% [
					loc.ingredient_name(start_base),
					loc.ingredient_name(first_reag),
					(
						", then continue the chain (%d more step(s))" % (seq.size() - 1)
						if seq.size() > 1
						else " and observe how '" + loc.property_name(in_prop) + "' reacts"
					),
				]
			)
		else:
			text = (
				"Уровень 4 • Наводка: соедините свойство «%s» с реагентом «%s»."
				% [loc.property_name(in_prop), loc.ingredient_name(reagent)]
				if is_ru
				else "Level 4 • Partial Solution: combine property '%s' with reagent '%s'."
				% [loc.property_name(in_prop), loc.ingredient_name(reagent)]
			)

	return {
		"available": true,
		"level": effective_level,
		"text": text,
		"target_rule": {
			"input_property": in_prop,
			"reagent": reagent,
			"category": str(candidate_rule.get("category", "common")),
		},
	}


func to_dict() -> Dictionary:
	return {
		"adaptive_hints_enabled": adaptive_hints_enabled,
		"current_level": current_level,
		"experiments_since_discovery": experiments_since_discovery,
		"failed_hypotheses_count": failed_hypotheses_count,
		"hints_used_count": hints_used_count,
		"last_discovery_unix": last_discovery_unix,
		"cooldown_remaining": cooldown_remaining,
	}


func restore_from_dict(data: Dictionary) -> void:
	adaptive_hints_enabled = bool(data.get("adaptive_hints_enabled", true))
	current_level = clampi(int(data.get("current_level", 0)), 0, _max_level)
	experiments_since_discovery = maxi(0, int(data.get("experiments_since_discovery", 0)))
	failed_hypotheses_count = maxi(0, int(data.get("failed_hypotheses_count", 0)))
	hints_used_count = maxi(0, int(data.get("hints_used_count", 0)))
	last_discovery_unix = maxi(0, int(data.get("last_discovery_unix", 0)))
	cooldown_remaining = maxi(0, int(data.get("cooldown_remaining", 0)))
