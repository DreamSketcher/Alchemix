class_name InventoryManager
extends RefCounted
## Tracks base substances, reagents, usage statistics, and saved mixture samples.
## Prototype uses unlimited experimental supply (no monetization or artificial paywalls).

var _usage_counts: Dictionary = {}
var _synthesized_samples: Array = []
var _base_ids: Array[String] = []
var _all_ids: Array[String] = []


func _init(base_ids: Array = [], all_ids: Array = []) -> void:
	configure(base_ids, all_ids)


func configure(base_ids: Array, all_ids: Array) -> void:
	_base_ids = StateCanonicalizer.canonicalize(base_ids)
	_all_ids = StateCanonicalizer.canonicalize(all_ids)
	for iid in _all_ids:
		if not _usage_counts.has(iid):
			_usage_counts[iid] = 0


func clear() -> void:
	_usage_counts.clear()
	_synthesized_samples.clear()
	for iid in _all_ids:
		_usage_counts[iid] = 0


func record_ingredient_used(ingredient_id: String) -> void:
	var clean: String = ingredient_id.strip_edges()
	if clean.is_empty():
		return
	_usage_counts[clean] = int(_usage_counts.get(clean, 0)) + 1


func record_synthesized_sample(experiment_id: String, properties: Array) -> void:
	var canon: Array[String] = StateCanonicalizer.canonicalize(properties)
	var key: String = "|".join(PackedStringArray(canon))
	for existing in _synthesized_samples:
		if str(existing.get("key", "")) == key:
			return
	_synthesized_samples.append({
		"key": key,
		"properties": canon,
		"first_experiment_id": experiment_id,
	})


func get_usage_count(ingredient_id: String) -> int:
	return int(_usage_counts.get(ingredient_id, 0))


func get_base_substance_ids() -> Array[String]:
	return _base_ids.duplicate()


func get_all_ingredient_ids() -> Array[String]:
	return _all_ids.duplicate()


func get_synthesized_samples() -> Array:
	return _synthesized_samples.duplicate(true)


func to_dict() -> Dictionary:
	return {
		"usage_counts": _usage_counts.duplicate(),
		"synthesized_samples": _synthesized_samples.duplicate(true),
	}


func restore_from_dict(data: Dictionary) -> void:
	clear()
	var saved_usage: Dictionary = data.get("usage_counts", {})
	for k in saved_usage.keys():
		_usage_counts[str(k)] = int(saved_usage[k])
	var samples: Array = data.get("synthesized_samples", [])
	_synthesized_samples = samples.duplicate(true)
