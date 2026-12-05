class_name DeterministicRng
extends RefCounted
## Custom platform-independent 32-bit SFC32 PRNG and FNV-1a hasher.
## Never touches Godot's global RNG, OS clock, or platform-specific APIs.

const MASK_32: int = 0xFFFFFFFF
const FNV_OFFSET_32: int = 0x811C9DC5
const FNV_PRIME_32: int = 0x01000193

var _a: int = 0
var _b: int = 0
var _c: int = 0
var _counter: int = 1


func _init(seed_text: String = "DEFAULT_SEED", generator_version: String = "1.0.0") -> void:
	seed_from_string(seed_text, generator_version)


static func normalize_seed(raw_seed: Variant, max_length: int = 128) -> String:
	if raw_seed == null:
		return "DEFAULT_SEED"
	var text: String = str(raw_seed)
	var cleaned_chars: PackedStringArray = PackedStringArray()
	var prev_space: bool = true
	for i in range(text.length()):
		var code: int = text.unicode_at(i)
		if code <= 32:
			if not prev_space:
				cleaned_chars.append(" ")
				prev_space = true
		else:
			cleaned_chars.append(char(code))
			prev_space = false
	var joined: String = "".join(cleaned_chars).strip_edges()
	if joined.is_empty():
		return "DEFAULT_SEED"
	if max_length > 0 and joined.length() > max_length:
		joined = joined.substr(0, max_length).strip_edges()
	if joined.is_empty():
		return "DEFAULT_SEED"
	return joined


static func fnv1a_32_bytes(bytes: PackedByteArray, offset_basis: int = FNV_OFFSET_32) -> int:
	var h: int = offset_basis & MASK_32
	for b in bytes:
		h = (h ^ (b & 0xFF)) & MASK_32
		h = (h * FNV_PRIME_32) & MASK_32
	return h


static func fnv1a_32_text(text: String) -> int:
	return fnv1a_32_bytes(text.to_utf8_buffer(), FNV_OFFSET_32)


static func hash_hex_128(text: String) -> String:
	var l0: int = fnv1a_32_text("ALX_H0|" + text)
	var l1: int = fnv1a_32_text("ALX_H1|" + text)
	var l2: int = fnv1a_32_text("ALX_H2|" + text)
	var l3: int = fnv1a_32_text("ALX_H3|" + text)
	var cnt: int = 1
	for _round in range(12):
		var t: int = (l0 + l1 + cnt) & MASK_32
		cnt = (cnt + 1) & MASK_32
		l0 = (l1 ^ (l1 >> 9)) & MASK_32
		l1 = (l2 + ((l2 << 3) & MASK_32)) & MASK_32
		l2 = (((l2 << 21) | (l2 >> 11)) & MASK_32)
		l2 = (l2 + t) & MASK_32
		l3 = (l3 ^ t) & MASK_32
		l3 = (((l3 << 7) | (l3 >> 25)) & MASK_32)
	return "%08x%08x%08x%08x" % [l0, l1, l2, l3]


func seed_from_string(seed_text: String, generator_version: String = "1.0.0") -> void:
	var norm: String = normalize_seed(seed_text)
	var ver: String = generator_version.strip_edges()
	if ver.is_empty():
		ver = "1.0.0"
	var composite: String = norm + "::gen=" + ver
	_a = fnv1a_32_text("SFC_A|" + composite)
	_b = fnv1a_32_text("SFC_B|" + composite)
	_c = fnv1a_32_text("SFC_C|" + composite)
	_counter = 1
	for _i in range(16):
		next_u32()


func next_u32() -> int:
	var t: int = (_a + _b + _counter) & MASK_32
	_counter = (_counter + 1) & MASK_32
	_a = (_b ^ (_b >> 9)) & MASK_32
	_b = (_c + ((_c << 3) & MASK_32)) & MASK_32
	_c = (((_c << 21) | (_c >> 11)) & MASK_32)
	_c = (_c + t) & MASK_32
	return t


func next_float() -> float:
	return float(next_u32()) / 4294967296.0


func next_range(bound: int) -> int:
	if bound <= 1:
		return 0
	return next_u32() % bound


func next_int(bound: int) -> int:
	return next_range(bound)


func shuffle_copy(items: Array) -> Array:
	var copy: Array = items.duplicate()
	var n: int = copy.size()
	for i in range(n - 1, 0, -1):
		var j: int = next_range(i + 1)
		var tmp: Variant = copy[i]
		copy[i] = copy[j]
		copy[j] = tmp
	return copy
