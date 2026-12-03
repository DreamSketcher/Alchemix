class_name ResearchManager
extends RefCounted
## Tracks property synthesis progress across all 30 properties without exposing hidden rules.

var _discovered_properties: Dictionary = {}
var _properties_by_id: Dictionary = {}


func _init(properties_by_id: Dictionary = {}, ingredients_list: Array = []) -> void:
	configure(properties_by_id, ingredients_list)


func configure(properties_by_id: Dictionary, ingredients_list: Array) -> void:
	_properties_by_id = properties_by_id
	seed_initial_known_properties(ingredients_list)


func clear(ingredients_list: Array = []) -> void:
	_discovered_properties.clear()
	seed_initial_known_properties(ingredients_list)


func seed_initial_known_properties(ingredients_list: Array) -> void:
	for ing in ingredients_list:
		if typeof(ing) != TYPE_DICTIONARY:
			continue
		for prop_id in ing.get("properties", []):
			var pid: String = str(prop_id)
			if not _discovered_properties.has(pid):
				_discovered_properties[pid] = {
					"property_id": pid,
					"source": "intrinsic",
					"first_experiment_id": "",
				}


func register_properties(properties: Array, experiment_id: String) -> Array[String]:
	var newly_unlocked: Array[String] = []
	for prop_id in properties:
		var pid: String = str(prop_id).strip_edges()
		if pid.is_empty():
			continue
		if not _discovered_properties.has(pid):
			_discovered_properties[pid] = {
				"property_id": pid,
				"source": "synthesized",
				"first_experiment_id": experiment_id,
			}
			newly_unlocked.append(pid)
	newly_unlocked.sort()
	return newly_unlocked


func is_property_discovered(prop_id: String) -> bool:
	return _discovered_properties.has(prop_id)


func get_discovered_property_ids() -> Array[String]:
	return StateCanonicalizer.canonicalize(_discovered_properties.keys())


func get_progress_summary() -> Dictionary:
	var total: int = maxi(1, _properties_by_id.size())
	var discovered: int = _discovered_properties.size()
	var by_rarity: Dictionary = {
		"common": {"known": 0, "total": 0},
		"uncommon": {"known": 0, "total": 0},
		"rare": {"known": 0, "total": 0},
		"mythic": {"known": 0, "total": 0},
	}
	for pid in _properties_by_id.keys():
		var rarity: String = str(_properties_by_id[pid].get("rarity", "common"))
		if by_rarity.has(rarity):
			by_rarity[rarity]["total"] = int(by_rarity[rarity]["total"]) + 1
			if _discovered_properties.has(pid):
				by_rarity[rarity]["known"] = int(by_rarity[rarity]["known"]) + 1
	return {
		"discovered_count": discovered,
		"total_count": _properties_by_id.size(),
		"completion_ratio": snappedf(float(discovered) / float(total), 0.001),
		"by_rarity": by_rarity,
	}


func to_dict() -> Dictionary:
	return _discovered_properties.duplicate(true)


func restore_from_dict(data: Dictionary, ingredients_list: Array = []) -> void:
	_discovered_properties.clear()
	seed_initial_known_properties(ingredients_list)
	for pid in data.keys():
		if typeof(data[pid]) == TYPE_DICTIONARY:
			_discovered_properties[str(pid)] = data[pid].duplicate(true)
