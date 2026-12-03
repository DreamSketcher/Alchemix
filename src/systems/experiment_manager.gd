class_name ExperimentManager
extends RefCounted
## Executes interactive crucible steps and reproducible batch experiments.
## Guarantees failed operations never corrupt the previous MixtureState.

var _world_def: Dictionary = {}
var _ingredients_by_id: Dictionary = {}
var _max_properties: int = 8
var _min_components: int = 2
var _max_components: int = 4

var _experiments: Array = []
var _next_exp_seq: int = 1

# Active interactive crucible session
var _active_base_id: String = ""
var _active_initial_state: MixtureState = null
var _active_state: MixtureState = null
var _active_sequence: Array[String] = []
var _active_steps: Array = []


func configure(
	world_def: Dictionary, ingredients_by_id: Dictionary, world_config: Dictionary = {}
) -> void:
	_world_def = world_def
	_ingredients_by_id = ingredients_by_id
	_max_properties = int(world_config.get("max_mixture_properties", 8))
	_min_components = int(world_config.get("min_experiment_components", 2))
	_max_components = int(world_config.get("max_experiment_components", 4))
	clear_crucible()


func reset_all() -> void:
	_experiments.clear()
	_next_exp_seq = 1
	clear_crucible()


func clear_crucible() -> void:
	_active_base_id = ""
	_active_initial_state = null
	_active_state = null
	_active_sequence.clear()
	_active_steps.clear()


func has_active_mixture() -> bool:
	return _active_state != null and not _active_base_id.is_empty()


func get_active_base_id() -> String:
	return _active_base_id


func get_active_state() -> MixtureState:
	return _active_state.clone() if _active_state != null else null


func get_active_sequence() -> Array[String]:
	return _active_sequence.duplicate()


func get_active_component_count() -> int:
	if not has_active_mixture():
		return 0
	return 1 + _active_sequence.size()


func get_active_steps() -> Array:
	return _active_steps.duplicate(true)


func start_mixture(base_ingredient_id: String) -> Dictionary:
	var clean: String = base_ingredient_id.strip_edges()
	if clean.is_empty() or not _ingredients_by_id.has(clean):
		return {"ok": false, "error": "invalid_base_ingredient"}

	var ing_def: Dictionary = _ingredients_by_id[clean]
	var init_state: MixtureState = MixtureState.from_properties(ing_def.get("properties", []), 0)
	if _max_properties > 0 and init_state.size() > _max_properties:
		return {"ok": false, "error": "max_properties_exceeded"}

	_active_base_id = clean
	_active_initial_state = init_state.clone()
	_active_state = init_state.clone()
	_active_sequence.clear()
	_active_steps.clear()

	return {
		"ok": true,
		"base_ingredient": clean,
		"state": _active_state.clone(),
		"component_count": 1,
	}


func add_reagent_to_crucible(reagent_id: String) -> Dictionary:
	if not has_active_mixture():
		return {"ok": false, "error": "no_active_mixture"}
	if get_active_component_count() >= _max_components:
		return {
			"ok": false,
			"error": "max_components_reached",
			"max_components": _max_components,
			"state": _active_state.clone(),
		}

	var prev_snapshot: MixtureState = _active_state.clone()
	var step_res: Dictionary = RuleEngine.apply_ingredient(
		_active_state,
		reagent_id,
		_ingredients_by_id,
		_world_def.get("rules", []),
		_max_properties
	)
	if not bool(step_res.get("ok", false)):
		# Guarantee previous state is untouched.
		_active_state = prev_snapshot
		return step_res

	_active_state = step_res["state"]
	_active_sequence.append(str(step_res["reagent"]))
	_active_steps.append(step_res)
	step_res["component_count"] = get_active_component_count()
	return step_res


func finalize_crucible_experiment(created_at_unix: int = 0) -> Dictionary:
	if not has_active_mixture():
		return {"ok": false, "error": "no_active_mixture"}
	if get_active_component_count() < _min_components:
		return {
			"ok": false,
			"error": "min_components_not_met",
			"min_components": _min_components,
		}

	var record: Dictionary = _create_experiment_record(
		_active_base_id,
		_active_sequence,
		_active_initial_state,
		_active_state,
		_active_steps,
		created_at_unix
	)
	return {
		"ok": true,
		"experiment": record,
		"steps": _active_steps.duplicate(true),
	}


func run_complete_experiment(
	initial_ingredient_id: String, sequence: Array, created_at_unix: int = 0
) -> Dictionary:
	var total_components: int = 1 + sequence.size()
	if total_components < _min_components:
		return {"ok": false, "error": "min_components_not_met"}
	if total_components > _max_components:
		return {"ok": false, "error": "max_components_reached"}

	var sim: Dictionary = RuleEngine.run_sequence(
		initial_ingredient_id,
		sequence,
		_ingredients_by_id,
		_world_def.get("rules", []),
		_max_properties
	)
	if not bool(sim.get("ok", false)):
		return sim

	var record: Dictionary = _create_experiment_record(
		initial_ingredient_id.strip_edges(),
		sequence,
		sim["initial_state"],
		sim["final_state"],
		sim["steps"],
		created_at_unix
	)
	return {
		"ok": true,
		"experiment": record,
		"steps": sim["steps"],
	}


func replay_experiment(experiment_id: String, record_new_entry: bool = false) -> Dictionary:
	var found: Dictionary = get_experiment_by_id(experiment_id)
	if found.is_empty():
		return {"ok": false, "error": "experiment_not_found"}
	if record_new_entry:
		return run_complete_experiment(
			str(found["initial_ingredient"]), found.get("sequence", [])
		)
	var sim: Dictionary = RuleEngine.run_sequence(
		str(found["initial_ingredient"]),
		found.get("sequence", []),
		_ingredients_by_id,
		_world_def.get("rules", []),
		_max_properties
	)
	if not bool(sim.get("ok", false)):
		return sim
	var matches_original: bool = StateCanonicalizer.are_equal(
		sim["final_state"].properties, found.get("result", [])
	)
	return {
		"ok": true,
		"matches_original": matches_original,
		"original_experiment": found,
		"replayed_result": sim["final_state"].properties.duplicate(),
		"steps": sim["steps"],
	}


func get_experiment_by_id(experiment_id: String) -> Dictionary:
	for exp_item in _experiments:
		if str(exp_item.get("id", "")) == experiment_id:
			return exp_item.duplicate(true)
	return {}


func get_experiments() -> Array:
	return _experiments.duplicate(true)


func get_experiments_count() -> int:
	return _experiments.size()


func restore_experiments(saved_experiments: Array) -> void:
	_experiments.clear()
	var max_num: int = 0
	for item in saved_experiments:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var eid: String = str(item.get("id", "exp_%05d" % _next_exp_seq))
		if eid.begins_with("exp_"):
			var n: int = int(eid.substr(4))
			if n > max_num:
				max_num = n
		_experiments.append(item.duplicate(true))
	_next_exp_seq = max_num + 1


func _create_experiment_record(
	base_id: String,
	sequence: Array,
	initial_state: MixtureState,
	final_state: MixtureState,
	steps: Array,
	created_at_unix: int
) -> Dictionary:
	var exp_id: String = "exp_%05d" % _next_exp_seq
	_next_exp_seq += 1

	var clean_seq: Array[String] = []
	for s in sequence:
		clean_seq.append(str(s))

	var step_summaries: Array = []
	for st in steps:
		step_summaries.append({
			"reagent": st.get("reagent", ""),
			"before": st["previous_state"].properties.duplicate(),
			"after": st["state"].properties.duplicate(),
			"transitions_count": st.get("transitions", []).size(),
		})

	var ts: int = (
		created_at_unix if created_at_unix > 0 else int(Time.get_unix_time_from_system())
	)
	var record: Dictionary = {
		"id": exp_id,
		"initial_ingredient": base_id,
		"initial_properties": initial_state.properties.duplicate(),
		"sequence": clean_seq,
		"result": final_state.properties.duplicate(),
		"changes": step_summaries,
		"created_at": ts,
	}
	_experiments.append(record)
	return record.duplicate(true)
