class_name StateCanonicalizer
extends RefCounted
## Normalizes property lists into canonical sorted unique String arrays and lookup keys.


static func canonicalize(raw_properties: Array) -> Array[String]:
	var seen: Dictionary = {}
	var result: Array[String] = []
	for item in raw_properties:
		if item == null:
			continue
		var prop_id: String = str(item).strip_edges()
		if prop_id.is_empty():
			continue
		if not seen.has(prop_id):
			seen[prop_id] = true
			result.append(prop_id)
	result.sort()
	return result


static func to_key(raw_properties: Array) -> String:
	var canon: Array[String] = canonicalize(raw_properties)
	return "|".join(PackedStringArray(canon))


static func are_equal(props_a: Array, props_b: Array) -> bool:
	return to_key(props_a) == to_key(props_b)
