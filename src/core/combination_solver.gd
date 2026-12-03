class_name CombinationSolver
extends RefCounted
## Breadth-First Search (BFS) state-space explorer for Alchemix worlds.
## Uses canonical state merging, transition memoization, strict resource limits,
## cancellation support, and result caching. Never runs during normal gameplay steps.

var _cancelled: bool = false
var _exploration_cache: Dictionary = {}
var _cache_order: Array[String] = []
var _cache_capacity: int = 16


func _init(cache_capacity: int = 16) -> void:
	_cache_capacity = maxi(1, cache_capacity)


func cancel() -> void:
	_cancelled = true


func reset_cancel() -> void:
	_cancelled = false


func is_cancelled() -> bool:
	return _cancelled


func clear_cache() -> void:
	_exploration_cache.clear()
	_cache_order.clear()


func explore_world(
	world_def: Dictionary,
	ingredients_by_id: Dictionary,
	base_ingredient_ids: Array,
	reagent_ids: Array,
	options: Dictionary = {}
) -> Dictionary:
	var max_depth: int = int(options.get("max_depth", 3))
	var max_states: int = int(options.get("max_states", 5000))
	var max_properties: int = int(options.get("max_properties", 8))
	var time_budget_ms: int = int(options.get("time_budget_ms", 1500))
	var use_cache: bool = bool(options.get("use_cache", true))
	var cancel_after_states: int = int(options.get("cancel_after_states", -1))

	var sorted_bases: Array[String] = StateCanonicalizer.canonicalize(base_ingredient_ids)
	var sorted_reagents: Array[String] = StateCanonicalizer.canonicalize(reagent_ids)
	var world_hash: String = str(world_def.get("world_hash", ""))
	if world_hash.is_empty():
		world_hash = DeterministicRng.hash_hex_128(JSON.stringify(world_def.get("rules", [])))

	var cache_key: String = "%s|d=%d|s=%d|p=%d|b=%s|r=%s" % [
		world_hash,
		max_depth,
		max_states,
		max_properties,
		",".join(PackedStringArray(sorted_bases)),
		",".join(PackedStringArray(sorted_reagents)),
	]

	if use_cache and cancel_after_states < 0 and not _cancelled and _exploration_cache.has(cache_key):
		var cached: Dictionary = _exploration_cache[cache_key].duplicate(true)
		cached["stats"]["from_cache"] = true
		return cached

	var start_ticks: int = Time.get_ticks_msec()
	var rules: Array = world_def.get("rules", [])
	var rule_index: Dictionary = RuleEngine.build_rule_index(rules)
	var transition_memo: Dictionary = {}

	var queue: Array = []
	var head: int = 0
	var visited: Dictionary = {}
	var first_property_paths: Dictionary = {}

	var states_explored: int = 0
	var transitions_evaluated: int = 0
	var memo_hits: int = 0
	var max_depth_reached: int = 0
	var truncated_by_limit: bool = false

	# Seed BFS queue with initial base substances (depth = 0).
	for base_id in sorted_bases:
		if not ingredients_by_id.has(base_id):
			continue
		var base_def: Dictionary = ingredients_by_id[base_id]
		var base_state: MixtureState = MixtureState.from_properties(
			base_def.get("properties", []), 0
		)
		if max_properties > 0 and base_state.size() > max_properties:
			continue
		var key: String = base_state.canonical_key()
		if not visited.has(key):
			var entry: Dictionary = {
				"state": base_state,
				"key": key,
				"depth": 0,
				"initial_ingredient": base_id,
				"sequence": [],
				"used_ingredients": [base_id],
				"properties": base_state.properties.duplicate(),
			}
			visited[key] = entry
			queue.append(entry)
			for prop_id in base_state.properties:
				if not first_property_paths.has(prop_id):
					first_property_paths[prop_id] = {
						"property": prop_id,
						"depth": 0,
						"initial_ingredient": base_id,
						"sequence": [],
						"resulting_properties": base_state.properties.duplicate(),
					}

	while head < queue.size():
		if _cancelled:
			break
		if cancel_after_states >= 0 and states_explored >= cancel_after_states:
			_cancelled = true
			break
		if max_states > 0 and states_explored >= max_states:
			truncated_by_limit = true
			break
		if time_budget_ms > 0 and (states_explored % 32 == 0):
			if (Time.get_ticks_msec() - start_ticks) >= time_budget_ms:
				truncated_by_limit = true
				break

		var node: Dictionary = queue[head]
		head += 1
		states_explored += 1

		var cur_depth: int = int(node["depth"])
		if cur_depth > max_depth_reached:
			max_depth_reached = cur_depth
		if cur_depth >= max_depth:
			continue

		var cur_state: MixtureState = node["state"]
		var cur_key: String = node["key"]

		for reagent_id in sorted_reagents:
			var memo_key: String = cur_key + "@@" + reagent_id
			var next_state: MixtureState = null
			var step_ok: bool = false

			if transition_memo.has(memo_key):
				memo_hits += 1
				var memo_val: Variant = transition_memo[memo_key]
				if memo_val != null:
					step_ok = true
					next_state = memo_val
			else:
				transitions_evaluated += 1
				var res: Dictionary = RuleEngine.apply_ingredient(
					cur_state, reagent_id, ingredients_by_id, rule_index, max_properties
				)
				if bool(res.get("ok", false)):
					step_ok = true
					next_state = res["state"]
					transition_memo[memo_key] = next_state
				else:
					transition_memo[memo_key] = null

			if not step_ok or next_state == null:
				continue

			var next_key: String = next_state.canonical_key()
			var next_depth: int = cur_depth + 1
			var next_seq: Array = node["sequence"].duplicate()
			next_seq.append(reagent_id)

			for prop_id in next_state.properties:
				if not first_property_paths.has(prop_id):
					first_property_paths[prop_id] = {
						"property": prop_id,
						"depth": next_depth,
						"initial_ingredient": node["initial_ingredient"],
						"sequence": next_seq.duplicate(),
						"resulting_properties": next_state.properties.duplicate(),
					}

			if not visited.has(next_key):
				if max_states > 0 and visited.size() >= max_states:
					truncated_by_limit = true
					break
				var used_ing: Array = node["used_ingredients"].duplicate()
				if not used_ing.has(reagent_id):
					used_ing.append(reagent_id)
				var next_entry: Dictionary = {
					"state": next_state,
					"key": next_key,
					"depth": next_depth,
					"initial_ingredient": node["initial_ingredient"],
					"sequence": next_seq,
					"used_ingredients": used_ing,
					"properties": next_state.properties.duplicate(),
				}
				visited[next_key] = next_entry
				queue.append(next_entry)

	var elapsed_ms: int = Time.get_ticks_msec() - start_ticks
	var reachable_props: Array[String] = StateCanonicalizer.canonicalize(
		first_property_paths.keys()
	)

	var serialized_states: Dictionary = {}
	for k in visited.keys():
		var item: Dictionary = visited[k]
		serialized_states[k] = {
			"key": item["key"],
			"depth": item["depth"],
			"initial_ingredient": item["initial_ingredient"],
			"sequence": item["sequence"].duplicate(),
			"used_ingredients": item["used_ingredients"].duplicate(),
			"properties": item["properties"].duplicate(),
		}

	var report: Dictionary = {
		"reachable_properties": reachable_props,
		"property_paths": first_property_paths,
		"states": serialized_states,
		"stats": {
			"states_explored": states_explored,
			"unique_states": visited.size(),
			"transitions_evaluated": transitions_evaluated,
			"memo_hits": memo_hits,
			"max_depth_reached": max_depth_reached,
			"elapsed_ms": elapsed_ms,
			"truncated_by_limit": truncated_by_limit,
			"cancelled": _cancelled,
			"from_cache": false,
		},
	}

	if use_cache and not _cancelled and not truncated_by_limit:
		_store_in_cache(cache_key, report)

	return report


func find_path_to_property(
	target_property_id: String,
	world_def: Dictionary,
	ingredients_by_id: Dictionary,
	base_ingredient_ids: Array,
	reagent_ids: Array,
	options: Dictionary = {}
) -> Dictionary:
	var report: Dictionary = explore_world(
		world_def, ingredients_by_id, base_ingredient_ids, reagent_ids, options
	)
	var clean_target: String = target_property_id.strip_edges()
	var prop_paths: Dictionary = report.get("property_paths", {})
	if prop_paths.has(clean_target):
		var path_info: Dictionary = prop_paths[clean_target].duplicate(true)
		path_info["found"] = true
		path_info["stats"] = report["stats"]
		return path_info
	return {
		"found": false,
		"property": clean_target,
		"depth": -1,
		"initial_ingredient": "",
		"sequence": [],
		"resulting_properties": [],
		"stats": report["stats"],
	}


func find_path_to_combination(
	target_properties: Array,
	world_def: Dictionary,
	ingredients_by_id: Dictionary,
	base_ingredient_ids: Array,
	reagent_ids: Array,
	options: Dictionary = {}
) -> Dictionary:
	var required: Array[String] = StateCanonicalizer.canonicalize(target_properties)
	var report: Dictionary = explore_world(
		world_def, ingredients_by_id, base_ingredient_ids, reagent_ids, options
	)
	if required.is_empty():
		return {"found": false, "sequence": [], "stats": report["stats"]}

	var best_match: Variant = null
	var states: Dictionary = report.get("states", {})
	for state_key in states.keys():
		var entry: Dictionary = states[state_key]
		var state_props: Array = entry.get("properties", [])
		var all_present: bool = true
		for req in required:
			if not state_props.has(req):
				all_present = false
				break
		if all_present:
			if best_match == null or int(entry["depth"]) < int(best_match["depth"]):
				best_match = entry

	if best_match != null:
		return {
			"found": true,
			"target_properties": required,
			"depth": best_match["depth"],
			"initial_ingredient": best_match["initial_ingredient"],
			"sequence": best_match["sequence"].duplicate(),
			"resulting_properties": best_match["properties"].duplicate(),
			"stats": report["stats"],
		}
	return {
		"found": false,
		"target_properties": required,
		"depth": -1,
		"initial_ingredient": "",
		"sequence": [],
		"resulting_properties": [],
		"stats": report["stats"],
	}


func evaluate_world_complexity(
	world_def: Dictionary,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary,
	base_ingredient_ids: Array,
	reagent_ids: Array,
	options: Dictionary = {}
) -> Dictionary:
	var report: Dictionary = explore_world(
		world_def, ingredients_by_id, base_ingredient_ids, reagent_ids, options
	)
	var prop_paths: Dictionary = report.get("property_paths", {})
	var total_depth: int = 0
	var derived_count: int = 0
	var rare_reachable: int = 0
	var mythic_reachable: int = 0

	for prop_id in prop_paths.keys():
		var p_info: Dictionary = prop_paths[prop_id]
		var d: int = int(p_info.get("depth", 0))
		if d > 0:
			total_depth += d
			derived_count += 1
		if properties_by_id.has(prop_id):
			var rarity: String = str(properties_by_id[prop_id].get("rarity", "common"))
			if rarity == "rare":
				rare_reachable += 1
			elif rarity == "mythic":
				mythic_reachable += 1

	var avg_depth: float = float(total_depth) / float(maxi(1, derived_count))
	return {
		"reachable_properties_count": prop_paths.size(),
		"unique_states_count": report["stats"]["unique_states"],
		"rare_reachable_count": rare_reachable,
		"mythic_reachable_count": mythic_reachable,
		"average_discovery_depth": snappedf(avg_depth, 0.01),
		"stats": report["stats"],
	}


func _store_in_cache(key: String, report: Dictionary) -> void:
	if _exploration_cache.has(key):
		return
	if _cache_order.size() >= _cache_capacity:
		var oldest: String = _cache_order.pop_front()
		_exploration_cache.erase(oldest)
	_cache_order.append(key)
	_exploration_cache[key] = report.duplicate(true)
