class_name DiscoveryManager
extends RefCounted
## Tracks epistemic player knowledge about world rules (Unknown / Observed / Confirmed / Mastered).
## Strictly separates engine rules from player-known rules and prevents false conclusions
## when multiple properties transform simultaneously in a single step.

const STATUS_UNKNOWN: String = "unknown"
const STATUS_OBSERVED: String = "observed"
const STATUS_CONFIRMED: String = "confirmed"
const STATUS_MASTERED: String = "mastered"

var _discoveries_by_pair: Dictionary = {}
var _next_seq: int = 1
var _confirm_min_evidence: int = 2
var _mastery_min_contexts: int = 3


func _init(discovery_balance: Dictionary = {}) -> void:
	configure(discovery_balance)


func configure(discovery_balance: Dictionary = {}) -> void:
	_confirm_min_evidence = maxi(1, int(discovery_balance.get("confirm_min_isolated_evidence", 2)))
	_mastery_min_contexts = maxi(2, int(discovery_balance.get("mastery_min_distinct_contexts", 3)))


func clear() -> void:
	_discoveries_by_pair.clear()
	_next_seq = 1


func register_experiment_steps(experiment_id: String, steps: Array) -> Array:
	var events: Array = []
	for step in steps:
		if typeof(step) != TYPE_DICTIONARY or not bool(step.get("ok", false)):
			continue
		var transitions: Array = step.get("transitions", [])
		if transitions.is_empty():
			continue

		var prev_state: MixtureState = step.get("previous_state", null)
		var context_key: String = prev_state.canonical_key() if prev_state != null else ""
		var simultaneous_count: int = transitions.size()
		var changed_inputs_in_step: Array[String] = []
		for trans in transitions:
			changed_inputs_in_step.append(str(trans.get("input_property", "")))
		changed_inputs_in_step = StateCanonicalizer.canonicalize(changed_inputs_in_step)

		for trans in transitions:
			var rule_id: String = str(trans.get("rule_id", ""))
			var in_prop: String = str(trans.get("input_property", ""))
			var reagent: String = str(trans.get("reagent", ""))
			var out_prop: String = str(trans.get("output_property", ""))
			var category: String = str(trans.get("category", "standard"))
			var req_prop: String = str(trans.get("required_property", ""))
			var forb_props: Array = trans.get("forbidden_properties", [])
			var pair_key: String = rule_id if not rule_id.is_empty() else (in_prop + "::" + reagent)

			if not _discoveries_by_pair.has(pair_key):
				var disc_id: String = "discovery_%05d" % _next_seq
				_next_seq += 1
				var initial_ambiguous: bool = simultaneous_count > 1
				var record: Dictionary = {
					"id": disc_id,
					"rule_id": rule_id,
					"input_property": in_prop,
					"reagent": reagent,
					"output_property": out_prop,
					"category": category,
					"required_property": req_prop,
					"forbidden_properties": forb_props.duplicate(),
					"status": STATUS_OBSERVED,
					"is_ambiguous": initial_ambiguous,
					"candidate_inputs": changed_inputs_in_step.duplicate(),
					"isolated_observations": 0 if initial_ambiguous else 1,
					"evidence": [experiment_id],
					"contexts": [context_key] if not context_key.is_empty() else [],
					"used_spoiler_hint": false,
				}
				_discoveries_by_pair[pair_key] = record
				events.append({
					"type": "new_observation",
					"discovery_id": disc_id,
					"status": STATUS_OBSERVED,
					"is_ambiguous": initial_ambiguous,
					"discovery": _to_public_view(record),
				})
			else:
				var rec: Dictionary = _discoveries_by_pair[pair_key]
				var old_status: String = str(rec["status"])
				if not rec["evidence"].has(experiment_id):
					rec["evidence"].append(experiment_id)
				if not context_key.is_empty() and not rec["contexts"].has(context_key):
					rec["contexts"].append(context_key)

				# Narrow candidate inputs via set intersection across observations!
				var narrowed: Array[String] = []
				for existing_cand in rec["candidate_inputs"]:
					if changed_inputs_in_step.has(str(existing_cand)):
						narrowed.append(str(existing_cand))
				if not narrowed.is_empty():
					rec["candidate_inputs"] = narrowed

				if simultaneous_count == 1 or rec["candidate_inputs"].size() == 1:
					rec["is_ambiguous"] = false
					rec["isolated_observations"] = int(rec["isolated_observations"]) + 1

				# Evaluate upgrade Observed -> Confirmed -> Mastered
				if old_status == STATUS_OBSERVED:
					var has_enough_evidence: bool = rec["evidence"].size() >= _confirm_min_evidence
					var is_isolated: bool = not bool(rec["is_ambiguous"])
					if is_isolated and has_enough_evidence:
						rec["status"] = STATUS_CONFIRMED
				elif old_status == STATUS_CONFIRMED:
					if (
						not bool(rec["used_spoiler_hint"])
						and rec["contexts"].size() >= _mastery_min_contexts
					):
						rec["status"] = STATUS_MASTERED

				if str(rec["status"]) != old_status:
					events.append({
						"type": "status_upgraded",
						"discovery_id": rec["id"],
						"old_status": old_status,
						"status": rec["status"],
						"is_ambiguous": rec["is_ambiguous"],
						"discovery": _to_public_view(rec),
					})

	return events


func verify_hypothesis(discovery_id: String, isolating_experiment_id: String) -> bool:
	for pair_key in _discoveries_by_pair.keys():
		var rec: Dictionary = _discoveries_by_pair[pair_key]
		if str(rec["id"]) == discovery_id:
			if not rec["evidence"].has(isolating_experiment_id):
				rec["evidence"].append(isolating_experiment_id)
			if str(rec["status"]) == STATUS_CONFIRMED and not bool(rec["used_spoiler_hint"]):
				rec["status"] = STATUS_MASTERED
				return true
	return false


func mark_spoiler_hint_used(input_property: String, reagent: String) -> void:
	for rec in _discoveries_by_pair.values():
		if str(rec.get("input_property", "")) == input_property and str(rec.get("reagent", "")) == reagent:
			rec["used_spoiler_hint"] = true


func get_rule_status(input_property: String, reagent: String) -> String:
	var pair_key: String = input_property + "::" + reagent
	if _discoveries_by_pair.has(pair_key):
		return str(_discoveries_by_pair[pair_key]["status"])
	for rec in _discoveries_by_pair.values():
		if str(rec.get("input_property", "")) == input_property and str(rec.get("reagent", "")) == reagent:
			return str(rec["status"])
	return STATUS_UNKNOWN


func is_rule_known_or_observed(input_property: String, reagent: String) -> bool:
	return get_rule_status(input_property, reagent) != STATUS_UNKNOWN


func get_confirmed_or_mastered_count() -> int:
	var cnt: int = 0
	for rec in _discoveries_by_pair.values():
		var st: String = str(rec["status"])
		if st == STATUS_CONFIRMED or st == STATUS_MASTERED:
			cnt += 1
	return cnt


func get_total_discoveries_count() -> int:
	return _discoveries_by_pair.size()


func get_counts_by_status() -> Dictionary:
	var counts: Dictionary = {
		STATUS_OBSERVED: 0,
		STATUS_CONFIRMED: 0,
		STATUS_MASTERED: 0,
	}
	for rec in _discoveries_by_pair.values():
		var st: String = str(rec["status"])
		if counts.has(st):
			counts[st] = int(counts[st]) + 1
	return counts


func get_public_discoveries() -> Array:
	var result: Array = []
	for rec in _discoveries_by_pair.values():
		result.append(_to_public_view(rec))
	result.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return str(a.get("id", "")) < str(b.get("id", ""))
	)
	return result


func get_reaction_graph() -> Dictionary:
	var nodes_map: Dictionary = {}
	var edges: Array = []
	for d in get_public_discoveries():
		var src: String = str(d.get("input_property", "?"))
		var dst: String = str(d.get("output_property", ""))
		if dst.is_empty():
			continue
		if src != "?" and not src.is_empty():
			nodes_map[src] = true
		nodes_map[dst] = true
		edges.append({
			"id": d["id"],
			"source": src,
			"target": dst,
			"reagent": d["reagent"],
			"category": d["category"],
			"status": d["status"],
			"required_property": d.get("required_property", ""),
		})
	var nodes: Array[String] = []
	for k in nodes_map.keys():
		nodes.append(str(k))
	nodes.sort()
	return {"nodes": nodes, "edges": edges}


func _to_public_view(rec: Dictionary) -> Dictionary:
	var ambiguous: bool = bool(rec.get("is_ambiguous", false))
	var st: String = str(rec.get("status", STATUS_OBSERVED))
	var shown_input: String = "?" if ambiguous and st == STATUS_OBSERVED else str(rec["input_property"])
	var shown_catalyst: String = (
		str(rec.get("required_property", ""))
		if (st == STATUS_CONFIRMED or st == STATUS_MASTERED)
		else ""
	)
	return {
		"id": rec["id"],
		"input_property": shown_input,
		"reagent": rec["reagent"],
		"output_property": rec["output_property"],
		"category": rec["category"],
		"required_property": shown_catalyst,
		"status": st,
		"is_ambiguous": ambiguous,
		"candidate_inputs": rec["candidate_inputs"].duplicate(),
		"evidence": rec["evidence"].duplicate(),
		"contexts_count": rec["contexts"].size(),
	}


func serialize_all() -> Array:
	var arr: Array = []
	for rec in _discoveries_by_pair.values():
		arr.append(rec.duplicate(true))
	arr.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return str(a.get("id", "")) < str(b.get("id", ""))
	)
	return arr


func restore_from_array(saved_discoveries: Array) -> void:
	clear()
	var max_num: int = 0
	for item in saved_discoveries:
		if typeof(item) != TYPE_DICTIONARY:
			continue
		var in_prop: String = str(item.get("input_property", ""))
		var reagent: String = str(item.get("reagent", ""))
		if in_prop.is_empty() or reagent.is_empty():
			continue
		var did: String = str(item.get("id", "discovery_%05d" % (_next_seq)))
		if did.begins_with("discovery_"):
			var num_part: int = int(did.substr(10))
			if num_part > max_num:
				max_num = num_part
		var rid: String = str(item.get("rule_id", ""))
		var pair_key: String = rid if not rid.is_empty() else (in_prop + "::" + reagent)
		_discoveries_by_pair[pair_key] = {
			"id": did,
			"rule_id": rid,
			"input_property": in_prop,
			"reagent": reagent,
			"output_property": str(item.get("output_property", "")),
			"category": str(item.get("category", "standard")),
			"required_property": str(item.get("required_property", "")),
			"forbidden_properties": item.get("forbidden_properties", []).duplicate(),
			"status": str(item.get("status", STATUS_OBSERVED)),
			"is_ambiguous": bool(item.get("is_ambiguous", false)),
			"candidate_inputs": item.get("candidate_inputs", [in_prop]).duplicate(),
			"isolated_observations": int(item.get("isolated_observations", 1)),
			"evidence": item.get("evidence", []).duplicate(),
			"contexts": item.get("contexts", []).duplicate(),
			"used_spoiler_hint": bool(item.get("used_spoiler_hint", false)),
		}
	_next_seq = max_num + 1
