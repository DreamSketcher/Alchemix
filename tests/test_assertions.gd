class_name TestAssertions
extends RefCounted
## Minimal UI-independent assertion tracker for Godot 4 headless test suites.

var passed: int = 0
var failed: int = 0
var failures: Array[String] = []


func check(condition: bool, message: String) -> void:
	if condition:
		passed += 1
	else:
		failed += 1
		failures.append(message)
		printerr("[FAIL] " + message)


func check_eq(actual: Variant, expected: Variant, message: String) -> void:
	var ok: bool = actual == expected
	check(ok, "%s (expected=%s, actual=%s)" % [message, str(expected), str(actual)])


func check_ne(actual: Variant, unexpected: Variant, message: String) -> void:
	var ok: bool = actual != unexpected
	check(ok, "%s (did not expect=%s)" % [message, str(unexpected)])
