class_name TestRuleEngine
extends RefCounted
## Section 11.1 — Mandatory Unit Tests for RuleEngine, MixtureState, and StateCanonicalizer.


static func run(t: TestAssertions) -> void:
	var ingredients: Dictionary = {
		"water": {"id": "water", "properties": ["liquid", "cold"]},
		"fire": {"id": "fire", "properties": ["heat"]},
		"crystal": {"id": "crystal", "properties": ["mineral", "luminescent"]},
		"omni": {
			"id": "omni",
			"properties": ["p1", "p2", "p3", "p4", "p5", "p6", "p7"],
		},
	}
	var rules: Array = [
		{"input_property": "cold", "reagent": "fire", "output_property": "steam", "category": "common"},
		{"input_property": "steam", "reagent": "fire", "output_property": "plasma", "category": "rare"},
		{"input_property": "liquid", "reagent": "crystal", "output_property": "viscous", "category": "common"},
		{"input_property": "cold", "reagent": "crystal", "output_property": "frost", "category": "common"},
	]

	# 1 & 2. Single rule application + preservation of unmatched properties + no intra-step cascade!
	var s0: MixtureState = MixtureState.from_properties(["cold", "liquid"], 0)
	var r1: Dictionary = RuleEngine.apply_ingredient(s0, "fire", ingredients, rules, 8)
	t.check(bool(r1["ok"]), "11.1.1 Single rule step succeeds")
	t.check_eq(
		r1["state"].properties,
		["heat", "liquid", "steam"],
		"11.1.1-2 cold->steam, liquid preserved, heat added, no steam->plasma cascade in same step"
	)

	# 3. Multiple simultaneous transformations in one step.
	var r_multi: Dictionary = RuleEngine.apply_ingredient(s0, "crystal", ingredients, rules, 8)
	t.check(bool(r_multi["ok"]), "11.1.3 Multiple rules step succeeds")
	t.check_eq(r_multi["transitions"].size(), 2, "11.1.3 Exactly two properties transformed")
	t.check_eq(
		r_multi["state"].properties,
		["frost", "luminescent", "mineral", "viscous"],
		"11.1.3 Both cold->frost and liquid->viscous applied simultaneously"
	)

	# 4. Duplicate removal.
	var r_dup: Dictionary = RuleEngine.apply_ingredient(s0, "water", ingredients, rules, 8)
	t.check_eq(
		r_dup["state"].properties,
		["cold", "liquid"],
		"11.1.4 Duplicate properties merged cleanly"
	)

	# 5. Mixture max property limit (8) enforced without mutating original state.
	var s_two: MixtureState = MixtureState.from_properties(["cold", "liquid"], 1)
	var r_over: Dictionary = RuleEngine.apply_ingredient(s_two, "omni", ingredients, rules, 8)
	t.check(not bool(r_over["ok"]), "11.1.5 Exceeding 8 properties is rejected")
	t.check_eq(r_over["error"], "max_properties_exceeded", "11.1.5 Rejection error code")
	t.check_eq(
		s_two.properties,
		["cold", "liquid"],
		"11.1.5 Original MixtureState remains untouched after rejected step"
	)

	# 6. Repeated ingredient reuse across consecutive steps (cold -> steam -> plasma).
	var r_repeat: Dictionary = RuleEngine.apply_ingredient(r1["state"], "fire", ingredients, rules, 8)
	t.check(bool(r_repeat["ok"]), "11.1.6 Repeated ingredient reuse succeeds")
	t.check(
		r_repeat["state"].has_property("plasma"),
		"11.1.6 Second addition of fire transforms steam -> plasma"
	)

	# 7. Invalid ingredient handling without mutating state.
	var r_bad: Dictionary = RuleEngine.apply_ingredient(s0, "nonexistent_reagent", ingredients, rules, 8)
	t.check(not bool(r_bad["ok"]), "11.1.7 Unknown ingredient returns ok=false")
	t.check_eq(r_bad["error"], "invalid_ingredient", "11.1.7 Error is invalid_ingredient")
	t.check_eq(r_bad["state"].properties, ["cold", "liquid"], "11.1.7 State preserved on error")

	# 8. State canonicalization & operation_count metadata independence.
	var c1: MixtureState = MixtureState.from_properties(["cold", "liquid", "energy", "cold"], 1)
	var c2: MixtureState = MixtureState.from_properties(["energy", "liquid", "cold"], 5)
	t.check(c1.equals_state(c2), "11.1.8 Permuted property arrays produce identical canonical state")
	t.check_eq(c1.canonical_key(), "cold|energy|liquid", "11.1.8 Canonical key sorted & deduplicated")
