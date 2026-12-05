class_name LocalizationService
extends RefCounted
## Separates internal property/ingredient IDs from localized player-facing strings (RU / EN).

var _locale: String = "ru"
var _tables: Dictionary = {}
var _properties_by_id: Dictionary = {}
var _ingredients_by_id: Dictionary = {}
var _property_categories: Dictionary = {}
var _ingredient_categories: Dictionary = {}
var _ingredient_classes: Dictionary = {}
var _reaction_categories: Dictionary = {}


func _init(catalogs: Dictionary = {}, initial_locale: String = "ru") -> void:
	configure(catalogs, initial_locale)


func configure(catalogs: Dictionary, initial_locale: String = "ru") -> void:
	_tables = catalogs.get("i18n", {})
	_properties_by_id = catalogs.get("properties_by_id", {})
	_ingredients_by_id = catalogs.get("ingredients_by_id", {})
	_property_categories = catalogs.get("property_categories", {})
	_ingredient_categories = catalogs.get("ingredient_categories", {})
	_ingredient_classes = catalogs.get("ingredient_classes_by_id", {})
	_reaction_categories = catalogs.get("reaction_categories_by_id", {})
	set_locale(initial_locale)


func set_locale(new_locale: String) -> void:
	var clean: String = new_locale.strip_edges().to_lower()
	if _tables.has(clean):
		_locale = clean
	elif _tables.has("ru"):
		_locale = "ru"


func get_locale() -> String:
	return _locale


func t(key: String, params: Dictionary = {}) -> String:
	var table: Dictionary = _tables.get(_locale, {})
	var fallback: Dictionary = _tables.get("ru", {})
	var template: String = str(table.get(key, fallback.get(key, key)))
	for param_key in params.keys():
		template = template.replace("{" + str(param_key) + "}", str(params[param_key]))
	return template


func property_name(prop_id: String) -> String:
	if not _properties_by_id.has(prop_id):
		return prop_id
	var entry: Dictionary = _properties_by_id[prop_id]
	return str(entry.get("name_" + _locale, entry.get("name", prop_id)))


func property_description(prop_id: String) -> String:
	if not _properties_by_id.has(prop_id):
		return ""
	var entry: Dictionary = _properties_by_id[prop_id]
	return str(entry.get("description_" + _locale, entry.get("description_ru", "")))


func ingredient_name(ing_id: String) -> String:
	if not _ingredients_by_id.has(ing_id):
		return ing_id
	var entry: Dictionary = _ingredients_by_id[ing_id]
	return str(entry.get("name_" + _locale, entry.get("name", ing_id)))


func ingredient_description(ing_id: String) -> String:
	if not _ingredients_by_id.has(ing_id):
		return ""
	var entry: Dictionary = _ingredients_by_id[ing_id]
	return str(entry.get("description_" + _locale, entry.get("description_ru", "")))


func property_category_name(cat_id: String) -> String:
	if not _property_categories.has(cat_id):
		return cat_id
	var entry: Dictionary = _property_categories[cat_id]
	return str(entry.get("name_" + _locale, entry.get("name", cat_id)))


func ingredient_category_name(cat_id: String) -> String:
	if not _ingredient_categories.has(cat_id):
		return cat_id
	var entry: Dictionary = _ingredient_categories[cat_id]
	return str(entry.get("name_" + _locale, entry.get("name", cat_id)))


func ingredient_class_name(class_id: String) -> String:
	if not _ingredient_classes.has(class_id):
		return class_id
	var entry: Dictionary = _ingredient_classes[class_id]
	return str(entry.get("name_" + _locale, entry.get("name_ru", class_id)))


func ingredient_class_short_name(class_id: String) -> String:
	if not _ingredient_classes.has(class_id):
		return class_id
	var entry: Dictionary = _ingredient_classes[class_id]
	return str(entry.get("short_" + _locale, entry.get("short_ru", class_id)))


func reaction_category_name(cat_id: String) -> String:
	if not _reaction_categories.has(cat_id):
		return t("cat_" + cat_id)
	var entry: Dictionary = _reaction_categories[cat_id]
	return str(entry.get("name_" + _locale, entry.get("name", cat_id)))


func format_diagnostic(diag: Dictionary) -> String:
	var code: String = str(diag.get("code", ""))
	var out: String = str(diag.get("detail", code))
	match code:
		"target_property_met":
			out = t("diag_met", {"prop": property_name(str(diag.get("property", "")))})
		"property_lost":
			out = t("diag_lost", {"prop": property_name(str(diag.get("property", "")))})
		"target_property_missing":
			out = t("diag_missing", {"prop": property_name(str(diag.get("property", "")))})
		"forbidden_property_present":
			out = t("diag_forbidden", {"prop": property_name(str(diag.get("property", "")))})
		"unwanted_instability":
			out = t("diag_instability")
		"max_operations_exceeded":
			out = t("diag_ops_exceeded", {"used": diag.get("used", 0), "max": diag.get("max", 6)})
		"required_category_missing":
			out = t(
				"diag_cat_missing",
				{"cat": ingredient_category_name(str(diag.get("category", "")))}
			)
		"puzzle_solved":
			out = t("diag_solved")
	return out
