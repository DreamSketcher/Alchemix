extends SceneTree
## Headless CLI test runner for Godot 4.x:
## Run via: `godot --headless -s res://tests/run_tests.gd`


func _init() -> void:
	print("=== ALCHEMIX v0.2.0 HEADLESS TEST SUITE ===")
	var t: TestAssertions = TestAssertions.new()
	var catalogs: Dictionary = CatalogLoader.load_all_catalogs("res://data")

	TestRuleEngine.run(t)
	TestSeedGenerator.run(t, catalogs)
	TestCombinationSolver.run(t, catalogs)
	TestPuzzleEngine.run(t, catalogs)
	TestIntegration.run(t, catalogs)

	print("-------------------------------------------")
	print("Passed: %d | Failed: %d" % [t.passed, t.failed])
	if t.failed > 0:
		quit(1)
	else:
		print("ALL TESTS PASSED!")
		quit(0)
