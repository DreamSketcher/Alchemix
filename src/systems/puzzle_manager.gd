class_name PuzzleManager
extends RefCounted
## Manages the 20 campaign commissions for the active Seed world, tracks solved status,
## unlocked clue counts, attempt diagnostics, and between-puzzle difficulty adaptation (1..8).

var _puzzles_internal: Array = []
var _active_puzzle_id: String = ""
var _solved_by_id: Dictionary = {}
var _unlocked_clues_by_id: Dictionary = {}
var _attempts_by_id: Dictionary = {}
var _last_diagnostics: Array = []

var recommended_difficulty: int = 1
var _default_open_clues: int = 2


func configure_campaign(puzzles: Array, puzzle_balance: Dictionary = {}) -> void:
	_puzzles_internal = puzzles.duplicate(true)
	_default_open_clues = int(puzzle_balance.get("open_clues_initially", 2))
	_solved_by_id.clear()
	_unlocked_clues_by_id.clear()
	_attempts_by_id.clear()
	_last_diagnostics.clear()
	recommended_difficulty = 1

	for p in _puzzles_internal:
		var pid: String = str(p.get("id", ""))
		_unlocked_clues_by_id[pid] = _default_open_clues
		_attempts_by_id[pid] = 0

	_active_puzzle_id = str(_puzzles_internal[0]["id"]) if not _puzzles_internal.is_empty() else ""


func set_active_puzzle(puzzle_id: String) -> bool:
	for p in _puzzles_internal:
		if str(p.get("id", "")) == puzzle_id:
			_active_puzzle_id = puzzle_id
			_last_diagnostics.clear()
			return true
	return false


func get_active_puzzle_id() -> String:
	return _active_puzzle_id


func get_active_player_view() -> Dictionary:
	var raw: Dictionary = _find_internal(_active_puzzle_id)
	if raw.is_empty():
		return {}
	return _decorate_player_view(raw)


func get_all_player_views() -> Array:
	var views: Array = []
	for raw in _puzzles_internal:
		views.append(_decorate_player_view(raw))
	return views


func unlock_next_clue(puzzle_id: String = "") -> Dictionary:
	var pid: String = _active_puzzle_id if puzzle_id.is_empty() else puzzle_id
	var raw: Dictionary = _find_internal(pid)
	if raw.is_empty():
		return {"ok": false}
	var total: int = raw.get("clues", []).size()
	var cur: int = int(_unlocked_clues_by_id.get(pid, _default_open_clues))
	if cur < total:
		cur += 1
		_unlocked_clues_by_id[pid] = cur
	return {
		"ok": true,
		"unlocked_clues_count": cur,
		"puzzle": _decorate_player_view(raw),
	}


func evaluate_active_order_attempt(
	ingredient_sequence: Array,
	sim_result: Dictionary,
	ingredients_by_id: Dictionary,
	adaptive_enabled: bool = true
) -> Dictionary:
	var raw: Dictionary = _find_internal(_active_puzzle_id)
	if raw.is_empty():
		return {"has_active_order": false, "solved": false, "diagnostics": []}

	var pid: String = str(raw["id"])
	_attempts_by_id[pid] = int(_attempts_by_id.get(pid, 0)) + 1
	var eval_res: Dictionary = GoalEvaluator.evaluate_attempt(
		raw, ingredient_sequence, sim_result, ingredients_by_id
	)
	_last_diagnostics = eval_res.get("diagnostics", []).duplicate(true)

	var newly_solved: bool = false
	if bool(eval_res.get("solved", false)) and not _solved_by_id.has(pid):
		_solved_by_id[pid] = {
			"attempts": int(_attempts_by_id[pid]),
			"winning_sequence": ingredient_sequence.duplicate(),
		}
		newly_solved = true
		# Adapt recommended difficulty BETWEEN puzzles, never mutating an active puzzle!
		if adaptive_enabled:
			var att: int = int(_attempts_by_id[pid])
			if att <= 2:
				recommended_difficulty = mini(8, maxi(recommended_difficulty, int(raw["difficulty"])) + 1)
			elif att >= 6:
				recommended_difficulty = maxi(1, int(raw["difficulty"]))
			else:
				recommended_difficulty = mini(8, maxi(recommended_difficulty, int(raw["difficulty"])))

	eval_res["has_active_order"] = true
	eval_res["newly_solved"] = newly_solved
	eval_res["puzzle_id"] = pid
	eval_res["puzzle_title_ru"] = str(raw.get("title_ru", ""))
	eval_res["puzzle_title_en"] = str(raw.get("title_en", ""))
	return eval_res


func request_active_hint(loc: LocalizationService) -> Dictionary:
	var raw: Dictionary = _find_internal(_active_puzzle_id)
	var pid: String = str(raw.get("id", ""))
	var cur_open: int = int(_unlocked_clues_by_id.get(pid, _default_open_clues))
	var res: Dictionary = HintEngine.provide_controlled_hint(
		raw, cur_open, _last_diagnostics, loc
	)
	if bool(res.get("unlocked_new_clue", false)) and not pid.is_empty():
		_unlocked_clues_by_id[pid] = int(res["new_unlocked_count"])
	return res


func get_solved_count() -> int:
	return _solved_by_id.size()


func get_total_count() -> int:
	return _puzzles_internal.size()


func get_last_diagnostics() -> Array:
	return _last_diagnostics.duplicate(true)


func to_dict() -> Dictionary:
	return {
		"active_puzzle_id": _active_puzzle_id,
		"recommended_difficulty": recommended_difficulty,
		"solved_by_id": _solved_by_id.duplicate(true),
		"unlocked_clues_by_id": _unlocked_clues_by_id.duplicate(true),
		"attempts_by_id": _attempts_by_id.duplicate(true),
	}


func restore_from_dict(data: Dictionary) -> void:
	if data.is_empty():
		return
	var saved_active: String = str(data.get("active_puzzle_id", ""))
	if not _find_internal(saved_active).is_empty():
		_active_puzzle_id = saved_active
	recommended_difficulty = clampi(int(data.get("recommended_difficulty", 1)), 1, 8)
	_solved_by_id = data.get("solved_by_id", {}).duplicate(true)
	for k in data.get("unlocked_clues_by_id", {}).keys():
		_unlocked_clues_by_id[str(k)] = int(data["unlocked_clues_by_id"][k])
	for k in data.get("attempts_by_id", {}).keys():
		_attempts_by_id[str(k)] = int(data["attempts_by_id"][k])


func _decorate_player_view(raw: Dictionary) -> Dictionary:
	var pid: String = str(raw.get("id", ""))
	var open_cnt: int = int(_unlocked_clues_by_id.get(pid, _default_open_clues))
	var view: Dictionary = PuzzleValidator.to_player_safe_view(raw, open_cnt)
	view["is_solved"] = _solved_by_id.has(pid)
	view["is_active"] = (pid == _active_puzzle_id)
	view["attempts"] = int(_attempts_by_id.get(pid, 0))
	return view


func _find_internal(puzzle_id: String) -> Dictionary:
	for p in _puzzles_internal:
		if str(p.get("id", "")) == puzzle_id:
			return p
	return {}
