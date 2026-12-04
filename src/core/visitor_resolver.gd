class_name VisitorResolver
extends RefCounted
## Evaluates a brewed potion's final properties against a shop visitor's request,
## determining whether the player achieved a Master Twist, Clean Brew, Tainted Side-Effect,
## Botched Brew, or Refusal, and generating sensory potion descriptions.


static func evaluate_potion_for_visitor(
	visitor: Dictionary, potion_properties: Array
) -> Dictionary:
	var props: Array[String] = StateCanonicalizer.canonicalize(potion_properties)
	var twist: Dictionary = visitor.get("twist", {})
	var twist_req: Array[String] = StateCanonicalizer.canonicalize(twist.get("required", []))
	var taboo: Array[String] = StateCanonicalizer.canonicalize(visitor.get("taboo", []))

	# 1. Check special Master Twist first (e.g. glowing corrosion to mark a thief, or lethargy instead of poison!)
	if not twist_req.is_empty() and _has_all(props, twist_req):
		var twist_taboo_hit: Array[String] = []
		for tb in taboo:
			if props.has(tb) and not twist_req.has(tb):
				twist_taboo_hit.append(tb)
		if twist_taboo_hit.is_empty():
			return {
				"outcome": "twist",
				"pay": int(twist.get("pay", visitor.get("base_pay", 25))),
				"rep_delta": int(twist.get("rep", 10)),
				"suspicion_delta": int(twist.get("suspicion", -10)),
				"gift_ingredient": str(twist.get("gift_ingredient", "")),
				"reply_ru": str(twist.get("reply_ru", "")),
				"reply_en": str(twist.get("reply_en", "")),
				"news_ru": str(twist.get("news_ru", "")),
				"news_en": str(twist.get("news_en", "")),
				"tainted_by": [],
			}

	# 2. Check primary `wanted` or `alt_wanted`
	var wanted: Array[String] = StateCanonicalizer.canonicalize(visitor.get("wanted", []))
	var alt_wanted: Array[String] = StateCanonicalizer.canonicalize(visitor.get("alt_wanted", []))
	var core_satisfied: bool = _has_all(props, wanted) or (
		not alt_wanted.is_empty() and _has_all(props, alt_wanted)
	)

	if not core_satisfied:
		return {
			"outcome": "wrong",
			"pay": 0,
			"rep_delta": -10,
			"suspicion_delta": 4,
			"gift_ingredient": "",
			"reply_ru": "«Ты что мне суёшь?! Это вообще не то, о чём я просил! Ни гроша не получишь!»",
			"reply_en": "\"What swill is this?! It does nothing I asked for! Not a copper for you!\"",
			"news_ru": "",
			"news_en": "",
			"tainted_by": [],
		}

	var triggered_taboos: Array[String] = []
	for tb in taboo:
		if props.has(tb):
			triggered_taboos.append(tb)

	if triggered_taboos.is_empty():
		var clean_cfg: Dictionary = visitor.get("clean", {})
		return {
			"outcome": "clean",
			"pay": int(clean_cfg.get("pay", visitor.get("base_pay", 25))),
			"rep_delta": int(clean_cfg.get("rep", 8)),
			"suspicion_delta": int(clean_cfg.get("suspicion", 0)),
			"gift_ingredient": str(clean_cfg.get("gift_ingredient", "")),
			"reply_ru": str(clean_cfg.get("reply_ru", "")),
			"reply_en": str(clean_cfg.get("reply_en", "")),
			"news_ru": str(clean_cfg.get("news_ru", "")),
			"news_en": str(clean_cfg.get("news_en", "")),
			"tainted_by": [],
		}

	var taint_cfg: Dictionary = visitor.get("tainted", {})
	return {
		"outcome": "tainted",
		"pay": int(taint_cfg.get("pay", 8)),
		"rep_delta": int(taint_cfg.get("rep", -10)),
		"suspicion_delta": int(taint_cfg.get("suspicion", 12)),
		"gift_ingredient": "",
		"reply_ru": str(taint_cfg.get("reply_ru", "")),
		"reply_en": str(taint_cfg.get("reply_en", "")),
		"news_ru": str(taint_cfg.get("news_ru", "")),
		"news_en": str(taint_cfg.get("news_en", "")),
		"tainted_by": triggered_taboos,
	}


static func evaluate_refusal(visitor: Dictionary) -> Dictionary:
	var ref_cfg: Dictionary = visitor.get("refuse", {})
	return {
		"outcome": "refuse",
		"pay": 0,
		"rep_delta": int(ref_cfg.get("rep", -2)),
		"suspicion_delta": int(ref_cfg.get("suspicion", 0)),
		"gift_ingredient": "",
		"reply_ru": str(ref_cfg.get("reply_ru", "«Ладно, найду другого алхимика…»")),
		"reply_en": str(ref_cfg.get("reply_en", "\"Fine, I'll find another apothecary...\"")),
		"news_ru": "",
		"news_en": "",
		"tainted_by": [],
	}


static func describe_potion_sensory(
	potion_properties: Array, properties_by_id: Dictionary, locale: String = "ru"
) -> String:
	var props: Array[String] = StateCanonicalizer.canonicalize(potion_properties)
	if props.is_empty():
		return (
			"Котёл пуст и ждёт первой склянки."
			if locale == "ru"
			else "The cauldron stands empty."
		)

	# Pick highest-tier signature property + secondary sensory notes
	var sorted_p: Array = props.duplicate()
	sorted_p.sort_custom(func(a: String, b: String) -> bool:
		var ta: int = int(properties_by_id.get(a, {}).get("tier", 0))
		var tb: int = int(properties_by_id.get(b, {}).get("tier", 0))
		if ta != tb:
			return ta > tb
		return a < b
	)
	var lead: String = str(sorted_p[0])
	var lead_meta: Dictionary = properties_by_id.get(lead, {})
	var lead_desc: String = str(
		lead_meta.get("description_" + locale, lead_meta.get("description_ru", ""))
	)

	var warnings: PackedStringArray = PackedStringArray()
	if props.has("glow") and lead != "glow":
		warnings.append("ярко светится в темноте" if locale == "ru" else "glows brightly in the dark")
	if props.has("smoke") and lead != "smoke":
		warnings.append("клубится едким дымом" if locale == "ru" else "vents acrid smoke")
	if props.has("poison") and lead != "poison":
		warnings.append("таит смертельный яд" if locale == "ru" else "conceals deadly poison")
	if props.has("acid") and lead != "acid":
		warnings.append("обжигает кислотой" if locale == "ru" else "burns with caustic acid")

	if warnings.is_empty():
		return lead_desc
	var suffix: String = (
		" Побочный след: " + ", ".join(warnings) + "."
		if locale == "ru"
		else " Side note: " + ", ".join(warnings) + "."
	)
	return lead_desc + suffix


static func _has_all(haystack: Array[String], needles: Array[String]) -> bool:
	if needles.is_empty():
		return false
	for n in needles:
		if not haystack.has(n):
			return false
	return true
