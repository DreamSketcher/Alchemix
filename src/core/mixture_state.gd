class_name MixtureState
extends RefCounted
## Canonical representation of an alchemical mixture state.
## `operation_count` is metadata and does NOT affect canonical state equality.

var properties: Array[String] = []
var operation_count: int = 0


func _init(raw_properties: Array = [], op_count: int = 0) -> void:
	properties = StateCanonicalizer.canonicalize(raw_properties)
	operation_count = maxi(0, op_count)


static func from_properties(raw_properties: Array, op_count: int = 0) -> MixtureState:
	return MixtureState.new(raw_properties, op_count)


static func from_dict(data: Dictionary) -> MixtureState:
	var raw_props: Array = data.get("properties", [])
	var op_cnt: int = int(data.get("operation_count", 0))
	return MixtureState.new(raw_props, op_cnt)


func to_dict() -> Dictionary:
	return {
		"properties": properties.duplicate(),
		"operation_count": operation_count,
	}


func canonical_key() -> String:
	return "|".join(PackedStringArray(properties))


func equals_state(other: MixtureState) -> bool:
	if other == null:
		return false
	return canonical_key() == other.canonical_key()


func has_property(prop_id: String) -> bool:
	return properties.has(prop_id)


func size() -> int:
	return properties.size()


func clone() -> MixtureState:
	return MixtureState.new(properties, operation_count)
