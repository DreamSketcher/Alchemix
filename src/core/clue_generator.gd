class_name ClueGenerator
extends RefCounted
## Generates structured logical deduction clues (3-4 progressive clues) and previous
## alchemist journal notes directly from the actual causal structure of a PuzzleDefinition.
## Never exposes the raw `solution.ingredients` array.


static func generate_clues_and_notes(
	goal: Dictionary,
	_constraints: Dictionary,
	analysis: Dictionary,
	properties_by_id: Dictionary,
	ingredients_by_id: Dictionary
) -> Dictionary:
	var seq: Array = analysis.get("ingredients", [])
	var transitions: Array = analysis.get("transitions", [])
	var req_props: Array = goal.get("required_properties", [])
	var forb_props: Array = goal.get("forbidden_properties", [])
	var order_sens: bool = bool(analysis.get("is_order_sensitive", false))

	var base_id: String = str(seq[0]) if not seq.is_empty() else "water"
	var base_props: Array = ingredients_by_id.get(base_id, {}).get("properties", [])
	var first_base_prop: String = str(base_props[0]) if not base_props.is_empty() else "liquid"

	var key_reagent_cat: String = "reagent"
	var key_out_prop: String = str(req_props[0]) if not req_props.is_empty() else "steam"
	var key_in_prop: String = first_base_prop
	var catalyst_step_prop: String = ""

	if not transitions.is_empty():
		var first_tr: Dictionary = transitions[0]
		key_in_prop = str(first_tr.get("input_property", first_base_prop))
		key_out_prop = str(first_tr.get("output_property", key_out_prop))
		var tr_reag: String = str(first_tr.get("reagent", ""))
		key_reagent_cat = str(ingredients_by_id.get(tr_reag, {}).get("category", "reagent"))

	for trans in transitions:
		if str(trans.get("category", "")) == "catalyst" or str(trans.get("category", "")) == "multistage":
			catalyst_step_prop = str(trans.get("input_property", ""))
			break

	var out_cat: String = str(properties_by_id.get(key_out_prop, {}).get("category", "physical"))
	var in_cat: String = str(properties_by_id.get(key_in_prop, {}).get("category", "physical"))
	var last_ing_id: String = str(seq[seq.size() - 1]) if seq.size() >= 2 else ""
	var last_ing_cat: String = str(ingredients_by_id.get(last_ing_id, {}).get("category", "catalyst"))

	# 1. Alchemist's Journal Fragments (3 deductive lore fragments)
	var notes: Array = [
		{
			"id": "note_1",
			"ru": "«Начальная среда со свойством „%s“ задаёт каркас будущего вещества, но сама по себе недостаточна для цели»."
			% _p_ru(properties_by_id, first_base_prop),
			"en": "\"A starting medium bearing '%s' forms the backbone of the brew, yet cannot reach the goal alone.\""
			% _p_en(properties_by_id, first_base_prop),
		},
		{
			"id": "note_2",
			"ru": (
				"«Присутствие свойства „%s“ срывало тонкие реакции и портило чистый образец»."
				% _p_ru(properties_by_id, str(forb_props[0]))
				if not forb_props.is_empty()
				else "«Свойства группы „%s“ рождались лишь после воздействия на „%s“»."
				% [_cat_ru(out_cat), _p_ru(properties_by_id, key_in_prop)]
			),
			"en": (
				"\"Any trace of '%s' disrupted delicate transitions and ruined the sample.\""
				% _p_en(properties_by_id, str(forb_props[0]))
				if not forb_props.is_empty()
				else "\"Traits of the '%s' domain emerged only after acting upon '%s'.\""
				% [out_cat.capitalize(), _p_en(properties_by_id, key_in_prop)]
			),
		},
		{
			"id": "note_3",
			"ru": (
				"«Перестановка очерёдности компонентов полностью меняла исход реакции»."
				if order_sens
				else "«Финальный компонент роли „%s“ закреплял нужные свойства без перегрузки смеси»."
				% _role_ru(last_ing_cat)
			),
			"en": (
				"\"Reversing the order of additions altered the resulting phase completely.\""
				if order_sens
				else "\"A final '%s' component locked the desired traits without overloading the flask.\""
				% _role_en(last_ing_cat)
			),
		},
	]

	# 2. Structured Logical Clues (Clues 1-2 open initially; Clues 3-4 sealed)
	var clues: Array = [
		{
			"id": "clue_001",
			"type": "base_structure",
			"unlocked_by_default": true,
			"text_ru": "Начните с основы, обладающей свойством «%s» (категория: %s)."
			% [_p_ru(properties_by_id, first_base_prop), _cat_ru(in_cat)],
			"text_en": "Begin with a base carrying '%s' (%s domain)."
			% [_p_en(properties_by_id, first_base_prop), in_cat.capitalize()],
		},
		{
			"id": "clue_002",
			"type": "property_relation",
			"unlocked_by_default": true,
			"text_ru": "Свойство «%s» возникает при воздействии компонента группы «%s» на свойство «%s»."
			% [_p_ru(properties_by_id, key_out_prop), _role_ru(key_reagent_cat), _p_ru(properties_by_id, key_in_prop)],
			"text_en": "Property '%s' arises when a '%s' component reacts with '%s'."
			% [_p_en(properties_by_id, key_out_prop), _role_en(key_reagent_cat), _p_en(properties_by_id, key_in_prop)],
		},
		{
			"id": "clue_003",
			"type": "sequence_order",
			"unlocked_by_default": false,
			"text_ru": (
				"Катализатор или усилитель следует вводить только ПОСЛЕ появления свойства «%s»."
				% _p_ru(properties_by_id, catalyst_step_prop)
				if not catalyst_step_prop.is_empty()
				else "Очерёдность критична: в цепочке из %d шагов компонент роли «%s» должен идти ближе к завершению."
				% [seq.size(), _role_ru(last_ing_cat)]
			),
			"text_en": (
				"Introduce the catalyst/amplifier only AFTER '%s' has already formed in the mixture."
				% _p_en(properties_by_id, catalyst_step_prop)
				if not catalyst_step_prop.is_empty()
				else "Sequence timing matters: in a %d-step chain, apply the '%s' component near the end."
				% [seq.size(), _role_en(last_ing_cat)]
			),
		},
		{
			"id": "clue_004",
			"type": "stabilization_lead",
			"unlocked_by_default": false,
			"text_ru": (
				"Избегайте компонентов со свойством «%s», а завершите синтез компонентом роли «%s» (оптимальная длина: %d ком.)."
				% [
					_p_ru(properties_by_id, str(forb_props[0])) if not forb_props.is_empty() else "Нестабильность",
					_role_ru(last_ing_cat),
					seq.size(),
				]
			),
			"text_en": (
				"Avoid introducing '%s', and finish synthesis with a '%s' component (optimal length: %d items)."
				% [
					_p_en(properties_by_id, str(forb_props[0])) if not forb_props.is_empty() else "Instability",
					_role_en(last_ing_cat),
					seq.size(),
				]
			),
		},
	]

	return {
		"journal_fragments": notes,
		"clues": clues,
	}


static func _p_ru(props: Dictionary, pid: String) -> String:
	return str(props.get(pid, {}).get("name_ru", pid))


static func _p_en(props: Dictionary, pid: String) -> String:
	return str(props.get(pid, {}).get("name_en", pid))


static func _cat_ru(cat_id: String) -> String:
	var m: Dictionary = {
		"physical": "Физические",
		"temperature": "Температурные",
		"energy": "Энергетические",
		"chemical": "Химические",
		"magical": "Магические",
		"structural": "Структурные",
	}
	return str(m.get(cat_id, cat_id))


static func _role_ru(role_id: String) -> String:
	var m: Dictionary = {
		"base": "Основы",
		"reagent": "Реактивы",
		"catalyst": "Катализаторы",
		"modifier": "Модификаторы",
		"rare_component": "Редкие компоненты",
	}
	return str(m.get(role_id, role_id))


static func _role_en(role_id: String) -> String:
	var m: Dictionary = {
		"base": "Base",
		"reagent": "Reagent",
		"catalyst": "Catalyst",
		"modifier": "Modifier",
		"rare_component": "Rare Component",
	}
	return str(m.get(role_id, role_id))
