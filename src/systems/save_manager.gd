class_name SaveManager
extends RefCounted
## Atomic JSON local persistence with checksum validation, campaign puzzle progress,
## v1->v2 compatibility, and automatic backup recovery.

const CURRENT_SAVE_VERSION: int = 3


static func compute_payload_checksum(world_block: Dictionary, progress_block: Dictionary) -> String:
	var sig: String = "%s|%s|%d|%d|%d" % [
		str(world_block.get("seed", "")),
		str(world_block.get("world_hash", "")),
		int(progress_block.get("day", progress_block.get("experiments_count", 0))),
		int(progress_block.get("gold", progress_block.get("discoveries_count", 0))),
		int(progress_block.get("reputation", progress_block.get("solved_puzzles_count", 0))),
	]
	return DeterministicRng.hash_hex_128(sig)


static func build_save_payload(
	world_def: Dictionary,
	experiment_mgr: ExperimentManager,
	discovery_mgr: DiscoveryManager,
	inventory_mgr: InventoryManager,
	research_mgr: ResearchManager,
	difficulty_mgr: DifficultyManager,
	settings: Dictionary,
	puzzle_mgr: PuzzleManager = null,
	shop_mgr: ShopManager = null
) -> Dictionary:
	var world_block: Dictionary = {
		"seed": str(world_def.get("seed", "")),
		"normalized_seed": str(world_def.get("normalized_seed", "")),
		"generator_version": str(world_def.get("generator_version", "3.0.0")),
		"ruleset_version": str(world_def.get("ruleset_version", "3.0.0")),
		"world_hash": str(world_def.get("world_hash", "")),
		"rules": world_def.get("rules", []).duplicate(true),
		"occult_secrets": world_def.get("occult_secrets", {}).duplicate(true),
	}
	var solved_cnt: int = puzzle_mgr.get_solved_count() if puzzle_mgr != null else 0
	var total_puzzles: int = puzzle_mgr.get_total_count() if puzzle_mgr != null else 0
	var progress_block: Dictionary = {
		"day": shop_mgr.day if shop_mgr != null else 1,
		"gold": shop_mgr.gold if shop_mgr != null else 35,
		"reputation": shop_mgr.reputation if shop_mgr != null else 50,
		"suspicion": shop_mgr.suspicion if shop_mgr != null else 15,
		"experiments_count": experiment_mgr.get_experiments_count(),
		"discoveries_count": discovery_mgr.get_total_discoveries_count(),
		"confirmed_count": discovery_mgr.get_confirmed_or_mastered_count(),
		"solved_puzzles_count": solved_cnt,
		"total_puzzles_count": total_puzzles,
	}
	var payload: Dictionary = {
		"save_version": CURRENT_SAVE_VERSION,
		"checksum": compute_payload_checksum(world_block, progress_block),
		"world": world_block,
		"progress": progress_block,
		"shop": shop_mgr.to_dict() if shop_mgr != null else {},
		"inventory": inventory_mgr.to_dict(),
		"discoveries": discovery_mgr.serialize_all(),
		"experiments": experiment_mgr.get_experiments(),
		"research": research_mgr.to_dict(),
		"difficulty": difficulty_mgr.to_dict(),
		"puzzles": puzzle_mgr.to_dict() if puzzle_mgr != null else {},
		"settings": settings.duplicate(true),
	}
	return payload


static func validate_save_payload(payload: Variant) -> Dictionary:
	if typeof(payload) != TYPE_DICTIONARY:
		return {"valid": false, "error": "payload_not_dictionary"}
	var sver: int = int(payload.get("save_version", 0))
	if sver < 1 or sver > CURRENT_SAVE_VERSION:
		return {"valid": false, "error": "unsupported_save_version"}

	for req in ["world", "progress", "inventory", "discoveries", "experiments", "settings"]:
		if not payload.has(req):
			return {"valid": false, "error": "missing_key:" + req}

	var world_block: Variant = payload.get("world", null)
	if typeof(world_block) != TYPE_DICTIONARY:
		return {"valid": false, "error": "invalid_world_block"}
	if str(world_block.get("seed", "")).is_empty() or str(world_block.get("world_hash", "")).is_empty():
		return {"valid": false, "error": "incomplete_world_metadata"}

	var expected_sum: String = str(payload.get("checksum", ""))
	if not expected_sum.is_empty() and sver == CURRENT_SAVE_VERSION:
		var actual_sum: String = compute_payload_checksum(world_block, payload.get("progress", {}))
		if expected_sum != actual_sum:
			return {"valid": false, "error": "checksum_mismatch"}

	return {"valid": true, "error": ""}


static func save_atomic(
	payload: Dictionary,
	primary_path: String = "user://savegame.json",
	tmp_path: String = "user://savegame.tmp.json",
	backup_path: String = "user://savegame.bak.json"
) -> Dictionary:
	var check: Dictionary = validate_save_payload(payload)
	if not bool(check.get("valid", false)):
		return {"ok": false, "error": str(check.get("error", "invalid_payload"))}

	var json_text: String = JSON.stringify(payload, "  ")

	var tmp_file: FileAccess = FileAccess.open(tmp_path, FileAccess.WRITE)
	if tmp_file == null:
		return {"ok": false, "error": "tmp_open_failed"}
	tmp_file.store_string(json_text)
	tmp_file.flush()
	tmp_file.close()

	var verify_read: Dictionary = _read_and_validate_file(tmp_path)
	if not bool(verify_read.get("ok", false)):
		return {"ok": false, "error": "tmp_verification_failed:" + str(verify_read.get("error", ""))}

	if FileAccess.file_exists(primary_path):
		var existing_check: Dictionary = _read_and_validate_file(primary_path)
		if bool(existing_check.get("ok", false)):
			var bak_file: FileAccess = FileAccess.open(backup_path, FileAccess.WRITE)
			if bak_file != null:
				bak_file.store_string(str(existing_check["raw_text"]))
				bak_file.flush()
				bak_file.close()

	var abs_tmp: String = ProjectSettings.globalize_path(tmp_path)
	var abs_primary: String = ProjectSettings.globalize_path(primary_path)
	var rename_err: Error = DirAccess.rename_absolute(abs_tmp, abs_primary)
	if rename_err != OK:
		var out_file: FileAccess = FileAccess.open(primary_path, FileAccess.WRITE)
		if out_file == null:
			return {"ok": false, "error": "primary_replace_failed"}
		out_file.store_string(json_text)
		out_file.flush()
		out_file.close()
		DirAccess.remove_absolute(abs_tmp)

	return {"ok": true, "error": "", "path": primary_path}


static func load_with_backup_recovery(
	primary_path: String = "user://savegame.json",
	backup_path: String = "user://savegame.bak.json"
) -> Dictionary:
	if FileAccess.file_exists(primary_path):
		var primary_res: Dictionary = _read_and_validate_file(primary_path)
		if bool(primary_res.get("ok", false)):
			return {
				"ok": true,
				"recovered_from_backup": false,
				"data": primary_res["data"],
			}

	if FileAccess.file_exists(backup_path):
		var backup_res: Dictionary = _read_and_validate_file(backup_path)
		if bool(backup_res.get("ok", false)):
			return {
				"ok": true,
				"recovered_from_backup": true,
				"data": backup_res["data"],
			}

	return {"ok": false, "error": "no_valid_save_found", "recovered_from_backup": false}


static func has_any_save(
	primary_path: String = "user://savegame.json",
	backup_path: String = "user://savegame.bak.json"
) -> bool:
	return FileAccess.file_exists(primary_path) or FileAccess.file_exists(backup_path)


static func _read_and_validate_file(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {"ok": false, "error": "file_missing"}
	var f: FileAccess = FileAccess.open(path, FileAccess.READ)
	if f == null:
		return {"ok": false, "error": "file_open_error"}
	var raw_text: String = f.get_as_text()
	f.close()
	if raw_text.strip_edges().is_empty():
		return {"ok": false, "error": "empty_file"}
	var parsed: Variant = JSON.parse_string(raw_text)
	if parsed == null:
		return {"ok": false, "error": "json_parse_error"}
	var check: Dictionary = validate_save_payload(parsed)
	if not bool(check.get("valid", false)):
		return {"ok": false, "error": str(check.get("error", "validation_failed"))}
	return {"ok": true, "data": parsed, "raw_text": raw_text}
