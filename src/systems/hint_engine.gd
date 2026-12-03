class_name HintEngine
extends RefCounted
## Controlled puzzle-aware deduction guide.
## Progressively unlocks logical clues on the active PuzzleDefinition and explains
## diagnostic gaps WITHOUT ever exposing `solution.ingredients` or altering world rules.


static func provide_controlled_hint(
	active_puzzle_raw: Dictionary,
	unlocked_clues_count: int,
	last_diagnostics: Array,
	loc: LocalizationService
) -> Dictionary:
	var is_ru: bool = loc.get_locale() == "ru"
	if active_puzzle_raw.is_empty():
		return {
			"unlocked_new_clue": false,
			"new_unlocked_count": unlocked_clues_count,
			"text": (
				"Откройте вкладку «Заказы» и выберите исследовательскую задачу для прицельных улик."
				if is_ru
				else "Open the 'Orders' tab and select a commission to receive targeted deduction leads."
			),
		}

	var clues: Array = active_puzzle_raw.get("clues", [])
	if unlocked_clues_count < clues.size():
		var next_clue: Dictionary = clues[unlocked_clues_count]
		var new_count: int = unlocked_clues_count + 1
		var clue_txt: String = str(next_clue.get("text_ru" if is_ru else "text_en", ""))
		return {
			"unlocked_new_clue": true,
			"new_unlocked_count": new_count,
			"text": (
				"Раскрыта улика %d/%d: %s" % [new_count, clues.size(), clue_txt]
				if is_ru
				else "Clue %d/%d revealed: %s" % [new_count, clues.size(), clue_txt]
			),
		}

	# All 4 clues already unlocked: summarize diagnostic focus from last attempt without spoiling recipe!
	for d in last_diagnostics:
		var code: String = str(d.get("code", ""))
		if code == "property_lost":
			var p_nm: String = loc.property_name(str(d.get("property", "")))
			return {
				"unlocked_new_clue": false,
				"new_unlocked_count": unlocked_clues_count,
				"text": (
					"Вывод: свойство «%s» уже возникало в тигле, но разрушилось следующим компонентом — переставьте порядок шагов."
					% p_nm
					if is_ru
					else "Deduction: '%s' formed earlier in your chain but was overwritten — adjust step order."
					% p_nm
				),
			}
		if code == "forbidden_property_present":
			var f_nm: String = loc.property_name(str(d.get("property", "")))
			return {
				"unlocked_new_clue": false,
				"new_unlocked_count": unlocked_clues_count,
				"text": (
					"Вывод: исключите компонент, вносящий «%s», либо нейтрализуйте его реактивом."
					% f_nm
					if is_ru
					else "Deduction: swap out the ingredient introducing '%s' or neutralize it."
					% f_nm
				),
			}

	return {
		"unlocked_new_clue": false,
		"new_unlocked_count": unlocked_clues_count,
		"text": (
			"Все 4 логические улики заказа открыты — сверьте открытые законы на Карте реакций!"
			if is_ru
			else "All 4 logical clues are open — cross-reference your Reaction Map!"
		),
	}
