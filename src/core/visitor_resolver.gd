class_name VisitorResolver
extends RefCounted
## Evaluates a brewed potion's properties AND brewing sequence (`pot_ingredients`)
## against a visitor's order and experimental constraints (`exact_formula`, `step_limit`,
## `forbidden_ingredient`, `relic_assay`), enforcing meaningful penalties on failures.

const OCCULT_IDS: Array[String] = [
	"abyssal_pearl",
	"basilisk_tear",
	"eclipse_wax",
	"mandrake_root",
	"phoenix_ash",
	"star_resin",
]


static func evaluate_potion_for_visitor(
	visitor: Dictionary,
	potion_properties: Array,
	pot_ingredients: Array = [],
	pot_potency: Dictionary = {}
) -> Dictionary:
	var props: Array[String] = StateCanonicalizer.canonicalize(potion_properties)
	var constraint_err: Dictionary = _check_hard_constraints(
		visitor, pot_ingredients, pot_potency
	)
	if not constraint_err.is_empty():
		return constraint_err

	var twist_res: Dictionary = _try_match_twist(visitor, props)
	if not twist_res.is_empty():
		return twist_res

	var matched_core: Array[String] = _match_core_wanted(visitor, props)
	if matched_core.is_empty():
		return _build_wrong_result(
			"missing_effect",
			10,
			-18,
			16,
			"«Ты что мне суёшь?! Это вообще не то, о чём я просил! Плати неустойку за потраченное время!»",
			"\"What swill is this?! Nothing like what I asked for! Pay a fine for wasting my time!\"",
			"ЖАЛОБА В ЦЕХ: Клиент устроил скандал в Вересковом переулке из-за негодного зелья!",
			"GUILD COMPLAINT: An angry customer raised an uproar in Heather Alley over a botched brew!"
		)

	return _finalize_clean_or_tainted(visitor, props, matched_core)


static func evaluate_refusal(visitor: Dictionary) -> Dictionary:
	var ref_cfg: Dictionary = visitor.get("refuse", {})
	return {
		"outcome": "refuse",
		"violation": "",
		"pay": 0,
		"fine": 0,
		"strike_delta": 0,
		"rep_delta": int(ref_cfg.get("rep", -3)),
		"suspicion_delta": int(ref_cfg.get("suspicion", 0)),
		"gift_ingredient": "",
		"reply_ru": str(ref_cfg.get("reply_ru", "«Ладно, найду другого алхимика…»")),
		"reply_en": str(ref_cfg.get("reply_en", "\"Fine, I'll find another apothecary...\"")),
		"news_ru": "",
		"news_en": "",
		"tainted_by": [],
	}


static func describe_task_badge(
	visitor: Dictionary, ingredients_by_id: Dictionary, locale: String = "ru"
) -> String:
	var parts: PackedStringArray = PackedStringArray()
	var max_steps: int = int(visitor.get("max_steps", 0))
	if max_steps > 0:
		parts.append(("⏱ ≤%d шаг." % max_steps) if locale == "ru" else ("⏱ ≤%d steps" % max_steps))
	if visitor.has("max_extra_properties"):
		var me: int = int(visitor.get("max_extra_properties", 0))
		parts.append(
			("💎 Эталон (≤%d прим.)" % me) if locale == "ru" else ("💎 Pure (≤%d extra)" % me)
		)
	if bool(visitor.get("requires_occult", false)):
		parts.append("🔮 Нужна реликвия Seed" if locale == "ru" else "🔮 Needs Seed Relic")
	if bool(visitor.get("requires_potency", false)):
		parts.append("🔥 Концентрат II" if locale == "ru" else "🔥 Potency II")
	if bool(visitor.get("is_nemesis", false)):
		parts.append("🎭 ОСОБЫЙ ВИЗИТ" if locale == "ru" else "🎭 BOSS ENCOUNTER")
	var banned: Array = visitor.get("banned_ingredients", [])
	if not banned.is_empty():
		var bnames: PackedStringArray = PackedStringArray()
		for bid in banned:
			var meta: Dictionary = ingredients_by_id.get(str(bid), {})
			bnames.append(str(meta.get("name_" + locale, meta.get("name_ru", str(bid)))))
		parts.append(
			("🚫 Без: " + ", ".join(bnames))
			if locale == "ru"
			else ("🚫 No: " + ", ".join(bnames))
		)
	return " · ".join(parts)


static func build_daily_bounties(world_def: Dictionary, day: int) -> Array:
	var pool: Array = [
		{
			"id": "bty_pure_mist",
			"title_ru": "Эталон: чистый Туман (0 примесей, ≤2 шага)",
			"title_en": "Standard: Pure Mist (0 extras, ≤2 steps)",
			"wanted": ["mist"],
			"max_extra": 0,
			"max_steps": 2,
			"banned": [],
			"requires_occult": false,
			"reward_gold": 20,
			"gift_ingredient": "",
		},
		{
			"id": "bty_pure_corrosion",
			"title_ru": "Эталон: чистая Коррозия за 2 шага",
			"title_en": "Standard: Pure Corrosion in 2 steps",
			"wanted": ["corrosion"],
			"max_extra": 0,
			"max_steps": 2,
			"banned": [],
			"requires_occult": false,
			"reward_gold": 22,
			"gift_ingredient": "",
		},
		{
			"id": "bty_fast_amnesia",
			"title_ru": "Спринт: Забвение без примесей (≤2 шага)",
			"title_en": "Sprint: Pure Oblivion (≤2 steps)",
			"wanted": ["amnesia"],
			"max_extra": 0,
			"max_steps": 2,
			"banned": [],
			"requires_occult": false,
			"reward_gold": 22,
			"gift_ingredient": "",
		},
		{
			"id": "bty_safe_lethargy",
			"title_ru": "Нейтрализация: Мнимая смерть без Яда (0 прим.)",
			"title_en": "Neutralize: Pure Feigned Death (0 extras)",
			"wanted": ["lethargy"],
			"max_extra": 0,
			"max_steps": 2,
			"banned": [],
			"requires_occult": false,
			"reward_gold": 26,
			"gift_ingredient": "dreamleaf",
		},
		{
			"id": "bty_no_vitriol_acid",
			"title_ru": "Обход: Кислота + Кристалл без Купороса и Дыма",
			"title_en": "Bypass: Acid + Crystal without Vitriol/Smoke",
			"wanted": ["acid", "crystal"],
			"max_extra": 2,
			"max_steps": 4,
			"banned": ["vitriol"],
			"requires_occult": false,
			"reward_gold": 28,
			"gift_ingredient": "frost_salt",
		},
		{
			"id": "bty_clean_veil",
			"title_ru": "Синтез: Незримость без Свечения и Дыма",
			"title_en": "Synthesis: Invisibility without Glow/Smoke",
			"wanted": ["veil"],
			"max_extra": 2,
			"max_steps": 4,
			"banned": [],
			"requires_occult": false,
			"reward_gold": 30,
			"gift_ingredient": "firefly_dust",
		},
		{
			"id": "bty_relic_transmute",
			"title_ru": "Опыт с Реликвией: любой высший эликсир",
			"title_en": "Relic Assay: any high elixir via Relic",
			"wanted_any": ["veil", "truth", "gold_sheen", "lethargy", "aether", "ward"],
			"max_extra": 2,
			"max_steps": 3,
			"banned": [],
			"requires_occult": true,
			"reward_gold": 34,
			"gift_ingredient": "mandrake_root",
		},
		{
			"id": "bty_pure_aether",
			"title_ru": "Синтез башни: Звёздный эфир без Дыма",
			"title_en": "Tower Assay: Astral Aether without Smoke",
			"wanted": ["aether"],
			"max_extra": 1,
			"max_steps": 3,
			"banned": [],
			"requires_occult": false,
			"reward_gold": 32,
			"gift_ingredient": "moon_quartz",
		},
	]
	var rng: DeterministicRng = DeterministicRng.new(
		"%s::bounty_%d" % [str(world_def.get("normalized_seed", "48291")), day],
		str(world_def.get("generator_version", "4.0.0"))
	)
	var shuf: Array = rng.shuffle_copy(pool)
	var b0: Dictionary = shuf[0].duplicate(true)
	var b1: Dictionary = shuf[1].duplicate(true)
	b0["completed"] = false
	b1["completed"] = false
	return [b0, b1]


static func find_matching_bounty(
	bounties: Array, pot_props: Array[String], pot_ingredients: Array
) -> Dictionary:
	for b in bounties:
		if not bool(b.get("completed", false)) and bounty_matches_pot(b, pot_props, pot_ingredients):
			return b
	return {}


static func bounty_matches_pot(
	bounty: Dictionary, pot_props: Array[String], pot_ingredients: Array
) -> bool:
	if pot_ingredients.is_empty() or pot_props.has("smoke") or pot_props.has("poison"):
		return false
	if pot_ingredients.size() > int(bounty.get("max_steps", 5)):
		return false
	if not _bounty_ingredients_valid(bounty, pot_ingredients):
		return false
	var matched_cnt: int = _count_bounty_wanted_match(bounty, pot_props)
	if matched_cnt <= 0:
		return false
	return (pot_props.size() - matched_cnt) <= int(bounty.get("max_extra", 5))


static func _bounty_ingredients_valid(bounty: Dictionary, pot_ingredients: Array) -> bool:
	for bid in bounty.get("banned", []):
		if pot_ingredients.has(str(bid)):
			return false
	if not bool(bounty.get("requires_occult", false)):
		return true
	for iid in pot_ingredients:
		if OCCULT_IDS.has(str(iid)):
			return true
	return false


static func _count_bounty_wanted_match(bounty: Dictionary, pot_props: Array[String]) -> int:
	var wanted: Array = bounty.get("wanted", [])
	if not wanted.is_empty():
		for w in wanted:
			if not pot_props.has(str(w)):
				return 0
		return wanted.size()
	for wa in bounty.get("wanted_any", []):
		if pot_props.has(str(wa)):
			return 1
	return 0


static func describe_potion_sensory(
	potion_properties: Array, properties_by_id: Dictionary, locale: String = "ru"
) -> String:
	var props: Array[String] = StateCanonicalizer.canonicalize(potion_properties)
	if props.is_empty():
		return (
			"Котёл пуст — выбери склянку на полке."
			if locale == "ru"
			else "Cauldron empty — pick a phial from the shelf."
		)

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
		warnings.append("светится" if locale == "ru" else "glows")
	if props.has("smoke") and lead != "smoke":
		warnings.append("дымит" if locale == "ru" else "smokes")
	if props.has("poison") and lead != "poison":
		warnings.append("содержит яд" if locale == "ru" else "hides poison")
	if props.has("acid") and lead != "acid":
		warnings.append("жжётся кислотой" if locale == "ru" else "burns with acid")

	if warnings.is_empty():
		return lead_desc
	var suffix: String = (
		" Примесь: " + ", ".join(warnings) + "."
		if locale == "ru"
		else " Trace: " + ", ".join(warnings) + "."
	)
	return lead_desc + suffix


static func _check_hard_constraints(
	visitor: Dictionary, pot_ingredients: Array, pot_potency: Dictionary = {}
) -> Dictionary:
	if pot_ingredients.is_empty():
		return {}

	var banned_err: Dictionary = _check_banned_and_steps(visitor, pot_ingredients)
	if not banned_err.is_empty():
		return banned_err

	if bool(visitor.get("requires_occult", false)):
		var used_occ: bool = false
		for iid in pot_ingredients:
			if OCCULT_IDS.has(str(iid)):
				used_occ = true
				break
		if not used_occ:
			return _build_wrong_result(
				"missing_occult",
				12,
				-16,
				12,
				"«В этом вареве нет ни крупицы подлинной Тайной реликвии! Дешёвая подделка — штраф!»",
				"\"Not a trace of a true Occult Seed Relic in this phial! Cheap forgery — fined!\"",
				"ОБМАН КОЛЛЕКЦИОНЕРА: Лавку уличили в попытке сбыть обычный отвар под видом реликвии.",
				"COLLECTOR DECEIVED: The alley shop tried passing mundane brew without a Seed Relic."
			)

	if bool(visitor.get("requires_potency", false)):
		var has_pot2: bool = false
		for k in pot_potency.keys():
			if int(pot_potency[k]) >= 2:
				has_pot2 = true
				break
		if not has_pot2:
			return _build_wrong_result(
				"weak_potency",
				11,
				-15,
				10,
				"«Жидковато! Я заказывал Концентрат II степени (используй 🔥 Накал или двойную реакцию)!»",
				"\"Too diluted! I ordered Potency II (use 🔥 Concentrate or double infusion)!\"",
				"ПРЕТЕНЗИЯ К КРЕПОСТИ: Заказчик забраковал слабый раствор из Верескового переулка.",
				"DILUTED BREW: A discerning patron fined the shop over weak potency."
			)

	return {}


static func _check_banned_and_steps(visitor: Dictionary, pot_ingredients: Array) -> Dictionary:
	var banned: Array = visitor.get("banned_ingredients", [])
	for bid in banned:
		if pot_ingredients.has(str(bid)):
			return _build_wrong_result(
				"banned_ingredient",
				14,
				-22,
				22,
				"«Кхе-кхе!! Запрещённый ингредиент! У меня приступ — я взыщу с тебя штраф через Цех и Дозор!»",
				"\"Gasp!! A banned ingredient! You triggered a fit — paying a heavy Guild & Watch fine!\"",
				"АПТЕКАРСКИЙ СКАНДАЛ: Клиент пострадал от запрещённого компонента в Вересковом переулке!",
				"APOTHECARY SCANDAL: A patron suffered a reaction to a banned reagent in Heather Alley!"
			)

	var max_steps: int = int(visitor.get("max_steps", 0))
	if max_steps > 0 and pot_ingredients.size() > max_steps:
		return _build_wrong_result(
			"step_limit",
			12,
			-18,
			14,
			"«Слишком долго возился и перегрузил смесь (%d шаг. вместо ≤%d)! Заказ сорван — гони неустойку!»"
			% [pot_ingredients.size(), max_steps],
			"\"Too slow and over-mixed (%d steps instead of ≤%d)! Order ruined — pay the penalty!\""
			% [pot_ingredients.size(), max_steps],
			"СОРВАННЫЙ СРОЧНЫЙ ЗАКАЗ: В переулке провалили экстренную варку из-за медлительности.",
			"BOTCHED RUSH ORDER: An urgent commission failed due to sluggish over-brewing."
		)
	return {}


static func _try_match_twist(visitor: Dictionary, props: Array[String]) -> Dictionary:
	var twist: Dictionary = visitor.get("twist", {})
	var twist_req: Array[String] = StateCanonicalizer.canonicalize(twist.get("required", []))
	var alt_req: Array[String] = StateCanonicalizer.canonicalize(twist.get("alt_required", []))
	var matched_req: Array[String] = []
	if not twist_req.is_empty() and _has_all(props, twist_req):
		matched_req = twist_req
	elif not alt_req.is_empty() and _has_all(props, alt_req):
		matched_req = alt_req
	if matched_req.is_empty():
		return {}
	var taboo: Array[String] = StateCanonicalizer.canonicalize(visitor.get("taboo", []))
	for tb in taboo:
		if props.has(tb) and not matched_req.has(tb):
			return {}
	return {
		"outcome": "twist",
		"violation": "",
		"pay": int(twist.get("pay", visitor.get("base_pay", 25))),
		"fine": 0,
		"strike_delta": 0,
		"rep_delta": int(twist.get("rep", 12)),
		"suspicion_delta": int(twist.get("suspicion", -10)),
		"gift_ingredient": str(twist.get("gift_ingredient", "")),
		"reply_ru": str(twist.get("reply_ru", "")),
		"reply_en": str(twist.get("reply_en", "")),
		"news_ru": str(twist.get("news_ru", "")),
		"news_en": str(twist.get("news_en", "")),
		"tainted_by": [],
	}


static func _match_core_wanted(visitor: Dictionary, props: Array[String]) -> Array[String]:
	var wanted: Array[String] = StateCanonicalizer.canonicalize(visitor.get("wanted", []))
	if _has_all(props, wanted):
		return wanted
	var alt_wanted: Array[String] = StateCanonicalizer.canonicalize(visitor.get("alt_wanted", []))
	if not alt_wanted.is_empty() and _has_all(props, alt_wanted):
		return alt_wanted
	var any_list: Array[String] = StateCanonicalizer.canonicalize(visitor.get("alt_wanted_any", []))
	for cand in any_list:
		if props.has(cand):
			var single: Array[String] = [cand]
			return single
	var empty: Array[String] = []
	return empty


static func _finalize_clean_or_tainted(
	visitor: Dictionary, props: Array[String], matched_core: Array[String]
) -> Dictionary:
	var taboo: Array[String] = StateCanonicalizer.canonicalize(visitor.get("taboo", []))
	var triggered_taboos: Array[String] = []
	for tb in taboo:
		if props.has(tb):
			triggered_taboos.append(tb)

	if visitor.has("max_extra_properties"):
		var max_extra: int = int(visitor.get("max_extra_properties", 0))
		var extras: Array[String] = []
		for p in props:
			if not matched_core.has(p):
				extras.append(p)
		if extras.size() > max_extra:
			for ex in extras:
				if not triggered_taboos.has(ex):
					triggered_taboos.append(ex)

	if triggered_taboos.is_empty():
		var clean_cfg: Dictionary = visitor.get("clean", {})
		return {
			"outcome": "clean",
			"violation": "",
			"pay": int(clean_cfg.get("pay", visitor.get("base_pay", 25))),
			"fine": 0,
			"strike_delta": 0,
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
	var lethal_taint: bool = triggered_taboos.has("poison")
	return {
		"outcome": "tainted",
		"violation": "impurity",
		"pay": int(taint_cfg.get("pay", 6)),
		"fine": 6 if lethal_taint else 0,
		"strike_delta": 1 if lethal_taint else 0,
		"rep_delta": int(taint_cfg.get("rep", -12)),
		"suspicion_delta": int(taint_cfg.get("suspicion", 14)),
		"gift_ingredient": "",
		"reply_ru": str(taint_cfg.get("reply_ru", "")),
		"reply_en": str(taint_cfg.get("reply_en", "")),
		"news_ru": str(taint_cfg.get("news_ru", "")),
		"news_en": str(taint_cfg.get("news_en", "")),
		"tainted_by": triggered_taboos,
	}


static func _build_wrong_result(
	violation: String,
	fine: int,
	rep_delta: int,
	sus_delta: int,
	reply_ru: String,
	reply_en: String,
	news_ru: String,
	news_en: String
) -> Dictionary:
	return {
		"outcome": "wrong",
		"violation": violation,
		"pay": 0,
		"fine": fine,
		"strike_delta": 1,
		"rep_delta": rep_delta,
		"suspicion_delta": sus_delta,
		"gift_ingredient": "",
		"reply_ru": reply_ru,
		"reply_en": reply_en,
		"news_ru": news_ru,
		"news_en": news_en,
		"tainted_by": [],
	}


static func _has_all(haystack: Array[String], needles: Array[String]) -> bool:
	if needles.is_empty():
		return false
	for n in needles:
		if not haystack.has(n):
			return false
	return true
