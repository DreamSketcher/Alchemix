class_name CatalogLoader
extends RefCounted
## Loads JSON data contracts from `res://data/` so no numeric balance or catalog values
## are hardcoded inside game logic.


static func load_json_file(res_path: String) -> Variant:
	if not FileAccess.file_exists(res_path):
		push_error("CatalogLoader: file not found: " + res_path)
		return null
	var file: FileAccess = FileAccess.open(res_path, FileAccess.READ)
	if file == null:
		push_error("CatalogLoader: failed to open: " + res_path)
		return null
	var raw_text: String = file.get_as_text()
	file.close()
	var parsed: Variant = JSON.parse_string(raw_text)
	if parsed == null:
		push_error("CatalogLoader: invalid JSON in: " + res_path)
	return parsed


static func load_all_catalogs(base_dir: String = "res://data") -> Dictionary:
	var world_config: Dictionary = load_json_file(base_dir + "/world_config.json")
	var props_doc: Dictionary = load_json_file(base_dir + "/properties.json")
	var ings_doc: Dictionary = load_json_file(base_dir + "/ingredients.json")
	var cats_doc: Dictionary = load_json_file(base_dir + "/reaction_categories.json")
	var balance_doc: Dictionary = load_json_file(base_dir + "/balance.json")
	var visitors_doc: Dictionary = load_json_file(base_dir + "/visitors.json")
	var grammar_doc: Dictionary = load_json_file(base_dir + "/quest_grammar.json")
	var ru_doc: Dictionary = load_json_file(base_dir + "/i18n/ru.json")
	var en_doc: Dictionary = load_json_file(base_dir + "/i18n/en.json")

	var properties_list: Array = props_doc.get("properties", []) if props_doc != null else []
	var prop_categories: Dictionary = props_doc.get("categories", {}) if props_doc != null else {}
	var ingredients_list: Array = ings_doc.get("ingredients", []) if ings_doc != null else []
	var ing_categories: Dictionary = ings_doc.get("categories", {}) if ings_doc != null else {}
	var ing_classes_raw: Array = ings_doc.get("classes", []) if ings_doc != null else []
	var reaction_cats_list: Array = cats_doc.get("categories", []) if cats_doc != null else []
	var visitors_list: Array = visitors_doc.get("visitors", []) if visitors_doc != null else []

	var ing_classes_list: Array = ing_classes_raw.duplicate(true)
	ing_classes_list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return int(a.get("order", 99)) < int(b.get("order", 99))
	)
	var ing_classes_by_id: Dictionary = {}
	for cls_def in ing_classes_list:
		ing_classes_by_id[str(cls_def.get("id", ""))] = cls_def

	var properties_by_id: Dictionary = {}
	for p in properties_list:
		properties_by_id[str(p.get("id", ""))] = p

	var ingredients_by_id: Dictionary = {}
	var ingredients_by_class: Dictionary = {}
	var base_ingredient_ids: Array[String] = []
	var all_ingredient_ids: Array[String] = []
	for ing in ingredients_list:
		var iid: String = str(ing.get("id", ""))
		var cid: String = str(ing.get("class_id", ing.get("category", "reagent")))
		ingredients_by_id[iid] = ing
		if not ingredients_by_class.has(cid):
			ingredients_by_class[cid] = []
		ingredients_by_class[cid].append(ing)
		all_ingredient_ids.append(iid)
		if bool(ing.get("is_base", false)):
			base_ingredient_ids.append(iid)

	var reaction_categories_by_id: Dictionary = {}
	for rc in reaction_cats_list:
		reaction_categories_by_id[str(rc.get("id", ""))] = rc

	return {
		"world_config": world_config if world_config != null else {},
		"balance": balance_doc if balance_doc != null else {},
		"properties_list": properties_list,
		"properties_by_id": properties_by_id,
		"property_categories": prop_categories,
		"ingredients_list": ingredients_list,
		"ingredients_by_id": ingredients_by_id,
		"ingredient_categories": ing_categories,
		"ingredient_classes_list": ing_classes_list,
		"ingredient_classes_by_id": ing_classes_by_id,
		"ingredients_by_class": ingredients_by_class,
		"base_ingredient_ids": base_ingredient_ids,
		"all_ingredient_ids": all_ingredient_ids,
		"reaction_categories_list": reaction_cats_list,
		"reaction_categories_by_id": reaction_categories_by_id,
		"visitors_list": visitors_list,
		"quest_grammar": grammar_doc if grammar_doc != null else {},
		"i18n": {
			"ru": ru_doc if ru_doc != null else {},
			"en": en_doc if en_doc != null else {},
		},
	}
