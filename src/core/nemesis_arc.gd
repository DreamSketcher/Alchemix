class_name NemesisArc
extends RefCounted
## Pure deterministic generator and resolver for:
## 1. The 7-Day Serial Alchemist Hunt ("Охота на Фантома"),
## 2. Three City Factions (`guild`, `watch`, `syndicate`),
## 3. Night Apprentice Expeditions (`exp_marsh`, `exp_mine`, `exp_tail`).

const BASES: Array[String] = [
	"spring_water",
	"rock_oil",
	"grape_spirit",
	"vitriol",
	"wild_honey",
]

const RELICS: Array[String] = [
	"mandrake_root",
	"basilisk_tear",
	"star_resin",
	"phoenix_ash",
]


static func roll_nemesis_state(
	world_def: Dictionary, grammar: Dictionary, ingredients_by_id: Dictionary
) -> Dictionary:
	var profiles: Array = grammar.get("nemesis_profiles", [])
	var districts: Array = grammar.get("districts", [])
	if profiles.is_empty() or districts.is_empty():
		return {}

	var seed_str: String = str(world_def.get("normalized_seed", "48291"))
	var rng: DeterministicRng = DeterministicRng.new(
		"nemesis|%s" % seed_str, str(world_def.get("generator_version", "4.0.0"))
	)
	var prof: Dictionary = profiles[rng.next_int(profiles.size())]
	var dist: Dictionary = districts[rng.next_int(districts.size())]
	var sig_base: String = BASES[rng.next_int(BASES.size())]
	var sig_relic: String = RELICS[rng.next_int(RELICS.size())]
	var b_meta: Dictionary = ingredients_by_id.get(sig_base, {})
	var r_meta: Dictionary = ingredients_by_id.get(sig_relic, {})
	var loc_ru: String = str(dist.get("loc_ru", ""))
	var loc_en: String = str(dist.get("loc_en", ""))

	return {
		"id": str(prof.get("id", "nem_phantom")),
		"portrait": str(prof.get("portrait", "🎭")),
		"alias_ru": str(prof.get("alias_ru", "Фантом")),
		"alias_en": str(prof.get("alias_en", "The Phantom")),
		"cover_name_ru": str(prof.get("cover_name_ru", "Незнакомец")),
		"cover_name_en": str(prof.get("cover_name_en", "Stranger")),
		"sig_base": sig_base,
		"sig_relic": sig_relic,
		"hideout_ru": loc_ru,
		"hideout_en": loc_en,
		"clues_found": 0,
		"confronted": false,
		"unmasked": false,
		"colluded": false,
		"wanted": prof.get("wanted", ["corrosion"]).duplicate(),
		"quote_ru": str(prof.get("quote_ru", "")),
		"quote_en": str(prof.get("quote_en", "")),
		"hint_ru": str(prof.get("hint_ru", "")),
		"hint_en": str(prof.get("hint_en", "")),
		"clue_1_ru": "Почерк №1: во всех инцидентах Фантом берёт за основу «%s»." % str(
			b_meta.get("name_ru", sig_base)
		),
		"clue_1_en": "Calling Card #1: The Phantom favors '%s' as a base." % str(
			b_meta.get("name_en", sig_base)
		),
		"clue_2_ru": "Почерк №2: следы обуви ведут в тайное логово — %s." % loc_ru,
		"clue_2_en": "Calling Card #2: Tracks lead back to a hideout in %s." % loc_en,
		"clue_3_ru": "Почерк №3: это «%s»! Любимая реликвия — «%s». На 6–7 день жди визита в лавку!" % [
			str(prof.get("alias_ru", "")),
			str(r_meta.get("name_ru", sig_relic)),
		],
		"clue_3_en": "Calling Card #3: Identity confirmed — '%s' (uses '%s'). Expect a visit on Day 6–7!" % [
			str(prof.get("alias_en", "")),
			str(r_meta.get("name_en", sig_relic)),
		],
	}


static func build_nemesis_visitor(nem: Dictionary) -> Dictionary:
	var alias_ru: String = str(nem.get("alias_ru", "Фантом"))
	var alias_en: String = str(nem.get("alias_en", "The Phantom"))
	var known: bool = int(nem.get("clues_found", 0)) >= 2
	return {
		"id": "boss_" + str(nem.get("id", "phantom")),
		"is_nemesis": true,
		"archetype": "nemesis",
		"day_min": 6,
		"task_type": "nemesis_showdown",
		"portrait": str(nem.get("portrait", "🎭")),
		"name_ru": ("%s (Тень!)" % alias_ru) if known else str(nem.get("cover_name_ru", "")),
		"name_en": ("%s (Phantom!)" % alias_en) if known else str(nem.get("cover_name_en", "")),
		"quote_ru": str(nem.get("quote_ru", "")),
		"quote_en": str(nem.get("quote_en", "")),
		"hint_ru": str(nem.get("hint_ru", "")),
		"hint_en": str(nem.get("hint_en", "")),
		"wanted": nem.get("wanted", ["corrosion"]).duplicate(),
		"taboo": ["smoke"],
		"base_pay": 48,
		"clean": {
			"pay": 48,
			"rep": -4,
			"suspicion": 20,
			"reply_ru": "«Значит, мы заодно, коллега… Держи полновесное золото и молчи о нашей встрече!»",
			"reply_en": "\"So we're partners in crime, colleague... Keep the gold and hold your tongue!\"",
			"news_ru": "СЕНСАЦИЯ: Серийный отравитель «%s» провернул последнее дело и скрылся из города!" % alias_ru,
			"news_en": "SENSATION: Serial alchemist '%s' pulled off one final job and vanished!" % alias_en,
		},
		"tainted": {
			"pay": 10,
			"rep": -14,
			"suspicion": 18,
			"reply_ru": "«Жалкая стряпня! Неудивительно, что ты прозябаешь в переулке.»",
			"reply_en": "\"Pathetic swill! No wonder you rot in a back alley.\"",
			"news_ru": "СЛУХИ: Таинственный заказчик устроил разнос в лавке Верескового переулка.",
			"news_en": "RUMOR: A mysterious patron mocked the Heather Alley apothecary.",
		},
		"twist": {
			"required": ["truth"],
			"alt_required": ["lethargy"],
			"pay": 65,
			"rep": 25,
			"suspicion": -40,
			"gift_ingredient": "phoenix_ash",
			"reply_ru": "«Что… язык не слушается… Караул?! Проклятье, ты вычислил меня по осколкам!!»",
			"reply_en": "\"Wait... my limbs... The Watch?! Curse you — you traced my shards!!\"",
			"news_ru": "ТРИУМФ СЫСКА: Неуловимый «%s» схвачен с поличным прямо у окна алхимика Верескового переулка!" % alias_ru,
			"news_en": "TRIUMPH: Notorious '%s' was trapped red-handed at the Heather Alley apothecary!" % alias_en,
		},
		"refuse": {
			"rep": -2,
			"suspicion": 4,
			"reply_ru": "«Осторожничаешь? Что ж, прощай, сыщик…»",
			"reply_en": "\"Playing it safe? Farewell then, detective...\"",
		},
	}


static func default_factions() -> Dictionary:
	return {"guild": 50, "watch": 50, "syndicate": 50}


static func apply_visitor_factions(
	factions: Dictionary, vis: Dictionary, res: Dictionary
) -> void:
	var outc: String = str(res.get("outcome", ""))
	var sus_d: int = int(res.get("suspicion_delta", 0))
	if bool(vis.get("is_nemesis", false)):
		if outc == "twist":
			factions["watch"] = clampi(int(factions.get("watch", 50)) + 25, 0, 100)
			factions["guild"] = clampi(int(factions.get("guild", 50)) + 15, 0, 100)
			factions["syndicate"] = clampi(int(factions.get("syndicate", 50)) - 12, 0, 100)
		elif outc == "clean":
			factions["syndicate"] = clampi(int(factions.get("syndicate", 50)) + 20, 0, 100)
			factions["watch"] = clampi(int(factions.get("watch", 50)) - 14, 0, 100)
		return

	if outc == "clean":
		factions["guild"] = clampi(int(factions.get("guild", 50)) + 5, 0, 100)
		factions["watch"] = clampi(int(factions.get("watch", 50)) + 2, 0, 100)
	elif outc == "twist":
		if sus_d > 0:
			factions["syndicate"] = clampi(int(factions.get("syndicate", 50)) + 8, 0, 100)
			factions["watch"] = clampi(int(factions.get("watch", 50)) - 4, 0, 100)
		else:
			factions["guild"] = clampi(int(factions.get("guild", 50)) + 7, 0, 100)
			factions["watch"] = clampi(int(factions.get("watch", 50)) + 4, 0, 100)
	elif outc == "wrong" or outc == "tainted":
		factions["guild"] = clampi(int(factions.get("guild", 50)) - 9, 0, 100)


static func resolve_expedition(
	world_def: Dictionary, ingredients_list: Array, day: int, kind: String
) -> Dictionary:
	var seed_str: String = str(world_def.get("normalized_seed", "48291"))
	var rng: DeterministicRng = DeterministicRng.new(
		"exped|%s|d=%d|%s" % [seed_str, day, kind],
		str(world_def.get("generator_version", "4.0.0"))
	)
	var mundane: Array[String] = []
	var occult: Array[String] = []
	for ing in ingredients_list:
		var iid: String = str(ing.get("id", ""))
		if bool(ing.get("is_occult", false)):
			occult.append(iid)
		else:
			mundane.append(iid)

	if kind == "exp_marsh":
		var loot1: Array[String] = [
			mundane[rng.next_int(mundane.size())],
			mundane[rng.next_int(mundane.size())],
			mundane[rng.next_int(mundane.size())],
		]
		return {"ok": true, "cost": 6, "suspicion_delta": 0, "clue_add": 0, "loot": loot1}
	if kind == "exp_mine":
		var loot2: Array[String] = [
			mundane[rng.next_int(mundane.size())],
			mundane[rng.next_int(mundane.size())],
			occult[rng.next_int(occult.size())],
		]
		return {"ok": true, "cost": 9, "suspicion_delta": 6, "clue_add": 0, "loot": loot2}
	if kind == "exp_tail":
		var loot3: Array[String] = [mundane[rng.next_int(mundane.size())]]
		return {"ok": true, "cost": 10, "suspicion_delta": -8, "clue_add": 1, "loot": loot3}
	return {"ok": false, "error": "unknown_expedition"}


static func roll_slag_reagent(
	world_def: Dictionary, ingredients_list: Array, day: int, quests_served: int
) -> String:
	var pool: Array[String] = []
	for ing in ingredients_list:
		if not bool(ing.get("is_base", false)):
			pool.append(str(ing.get("id", "")))
	if pool.is_empty():
		return ""
	var rng: DeterministicRng = DeterministicRng.new(
		"slag|%s|d=%d|q=%d" % [str(world_def.get("normalized_seed", "48291")), day, quests_served],
		str(world_def.get("generator_version", "4.0.0"))
	)
	return pool[rng.next_int(pool.size())]


static func compute_next_potency(
	prev_potency: Dictionary,
	prev_props: Array,
	next_props: Array,
	ing_meta: Dictionary,
	transitions: Array
) -> Dictionary:
	var reinforced: Dictionary = {}
	for ip in ing_meta.get("properties", []):
		if prev_props.has(str(ip)):
			reinforced[str(ip)] = true
	for trans in transitions:
		var out_p: String = str(trans.get("output_property", ""))
		if prev_props.has(out_p):
			reinforced[out_p] = true
	var next_pot: Dictionary = {}
	for p in next_props:
		var prev_lv: int = int(prev_potency.get(p, 1))
		next_pot[p] = 2 if (prev_lv >= 2 or reinforced.has(p)) else 1
	return next_pot
