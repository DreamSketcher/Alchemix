extends Control
## LaboratoryScreen (`Лаборатория`): Active order tracker, Recipe Sequence Composer
## (pick & reorder up to 6 ingredients before running), Crucible visual, category-filtered
## 24-ingredient shelf, and post-experiment GoalEvaluator diagnostic trace.

signal navigate_requested(screen_id: String)

var _selected_cat: String = "all"
var _crucible: CrucibleCanvas = null


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.crucible_changed.connect(func(_s: Dictionary) -> void: refresh_screen())
	GameSession.experiment_recorded.connect(func(_e: Dictionary, _d: Array) -> void: refresh_screen(true))
	GameSession.order_changed.connect(func(_o: Dictionary) -> void: refresh_screen())
	GameSession.settings_updated.connect(func(_s: Dictionary) -> void: refresh_screen())
	refresh_screen()


func refresh_screen(flash_crucible: bool = false) -> void:
	for child in get_children():
		child.queue_free()

	var scroll: ScrollContainer = ScrollContainer.new()
	scroll.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(scroll)

	var margin: MarginContainer = MarginContainer.new()
	margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	margin.add_theme_constant_override("margin_left", 14)
	margin.add_theme_constant_override("margin_right", 14)
	margin.add_theme_constant_override("margin_top", 12)
	margin.add_theme_constant_override("margin_bottom", 24)
	scroll.add_child(margin)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vbox.add_theme_constant_override("separation", 12)
	margin.add_child(vbox)

	_build_active_order_banner(vbox)
	_build_composer_and_crucible(vbox, flash_crucible)
	_build_diagnostics_card(vbox)
	_build_ingredient_shelf(vbox)


func _build_active_order_banner(vbox: VBoxContainer) -> void:
	var ord: Dictionary = GameSession.puzzle_mgr.get_active_player_view()
	if ord.is_empty():
		return
	var locale: String = GameSession.loc.get_locale()
	var card: PanelContainer = PanelContainer.new()
	var bcol: Color = UITheme.COLOR_SUCCESS if bool(ord.get("solved", false)) else UITheme.COLOR_GOLD
	card.add_theme_stylebox_override("panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, bcol, 12, 12, 1))
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 6)

	var top_h: HBoxContainer = HBoxContainer.new()
	var title_lbl: Label = UITheme.make_section_title(
		str(ord.get("title_" + locale, ord.get("title_ru", ""))), 17, UITheme.COLOR_GOLD
	)
	title_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top_h.add_child(title_lbl)

	var details_btn: Button = Button.new()
	details_btn.text = GameSession.loc.t("nav_orders") + " →"
	UITheme.apply_button_style(details_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 38)
	details_btn.pressed.connect(func() -> void: navigate_requested.emit("orders"))
	top_h.add_child(details_btn)
	cv.add_child(top_h)

	var gflow: HFlowContainer = HFlowContainer.new()
	gflow.add_theme_constant_override("h_separation", 6)
	var goal: Dictionary = ord.get("goal", {})
	for pid in goal.get("required_properties", []):
		gflow.add_child(UITheme.make_badge("✓ " + GameSession.loc.property_name(str(pid)), UITheme.COLOR_SUCCESS))
	for fpid in goal.get("forbidden_properties", []):
		gflow.add_child(UITheme.make_badge("✕ " + GameSession.loc.property_name(str(fpid)), UITheme.COLOR_DANGER))
	var max_ops: int = int(ord.get("constraints", {}).get("max_operations", 6))
	gflow.add_child(UITheme.make_badge("≤ %d" % max_ops, UITheme.COLOR_WARN))
	cv.add_child(gflow)
	card.add_child(cv)
	vbox.add_child(card)


func _build_composer_and_crucible(vbox: VBoxContainer, flash: bool) -> void:
	var card: PanelContainer = PanelContainer.new()
	card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 10)

	cv.add_child(UITheme.make_section_title(GameSession.loc.t("lab_composer_title"), 19, UITheme.COLOR_ACCENT))
	cv.add_child(UITheme.make_body_label(GameSession.loc.t("lab_composer_hint"), 14))

	_crucible = CrucibleCanvas.new()
	_crucible.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var colors: Array[Color] = []
	var props_by_id: Dictionary = GameSession.catalogs.get("properties_by_id", {})
	var last_exp: Dictionary = GameSession.last_run_outcome.get("experiment", {})
	for pid in last_exp.get("result", []):
		colors.append(Color(str(props_by_id.get(str(pid), {}).get("color", "#38bdf8"))))
	var seq: Array[String] = GameSession.planned_sequence
	var fill_r: float = float(seq.size()) / 6.0 if colors.is_empty() else 0.85
	_crucible.set_mixture_visual(colors, fill_r, flash)
	cv.add_child(_crucible)

	# Planned sequence slots with reorder & remove buttons
	if seq.is_empty():
		cv.add_child(UITheme.make_body_label(GameSession.loc.t("lab_empty_crucible"), 15, UITheme.COLOR_MUTED))
	else:
		for idx in range(seq.size()):
			_build_composer_slot_row(cv, idx, seq[idx], seq.size())

	# Action row: Run Hypothesis / Clear / Hint
	var act_row: HFlowContainer = HFlowContainer.new()
	act_row.add_theme_constant_override("h_separation", 8)
	act_row.add_theme_constant_override("v_separation", 8)

	var run_btn: Button = Button.new()
	run_btn.text = "▶ " + GameSession.loc.t("lab_run_sequence")
	run_btn.disabled = seq.size() < 2
	run_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	UITheme.apply_button_style(run_btn, Color("#15803d"), UITheme.COLOR_SUCCESS, 48)
	run_btn.pressed.connect(func() -> void: GameSession.execute_planned_sequence(true))
	act_row.add_child(run_btn)

	var clr_btn: Button = Button.new()
	clr_btn.text = GameSession.loc.t("lab_reset")
	clr_btn.disabled = seq.is_empty()
	UITheme.apply_button_style(clr_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 48)
	clr_btn.pressed.connect(func() -> void: GameSession.clear_planned_sequence())
	act_row.add_child(clr_btn)

	var hint_btn: Button = Button.new()
	hint_btn.text = "💡 " + GameSession.loc.t("lab_hint")
	UITheme.apply_button_style(hint_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 48)
	hint_btn.pressed.connect(func() -> void: GameSession.request_hint(true))
	act_row.add_child(hint_btn)

	cv.add_child(act_row)
	card.add_child(cv)
	vbox.add_child(card)


func _build_composer_slot_row(cv: VBoxContainer, idx: int, ing_id: String, total: int) -> void:
	var ing_meta: Dictionary = GameSession.catalogs.get("ingredients_by_id", {}).get(ing_id, {})
	var row: HBoxContainer = HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)

	var role_lbl: String = "1 • Основа" if idx == 0 else str(idx + 1)
	row.add_child(UITheme.make_badge(role_lbl, UITheme.COLOR_GOLD if idx == 0 else UITheme.COLOR_ACCENT))

	var nm: Label = UITheme.make_section_title(
		"%s %s" % [str(ing_meta.get("icon", "•")), GameSession.loc.ingredient_name(ing_id)], 16
	)
	nm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(nm)

	var up_btn: Button = Button.new()
	up_btn.text = "▲"
	up_btn.disabled = idx == 0
	UITheme.apply_button_style(up_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 38)
	up_btn.pressed.connect(func() -> void: GameSession.swap_planned_slots(idx, idx - 1))
	row.add_child(up_btn)

	var dn_btn: Button = Button.new()
	dn_btn.text = "▼"
	dn_btn.disabled = idx >= total - 1
	UITheme.apply_button_style(dn_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 38)
	dn_btn.pressed.connect(func() -> void: GameSession.swap_planned_slots(idx, idx + 1))
	row.add_child(dn_btn)

	var rm_btn: Button = Button.new()
	rm_btn.text = "✕"
	UITheme.apply_button_style(rm_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_DANGER, 38)
	rm_btn.pressed.connect(func() -> void: GameSession.remove_planned_slot(idx))
	row.add_child(rm_btn)

	cv.add_child(row)


func _build_diagnostics_card(vbox: VBoxContainer) -> void:
	if GameSession.last_run_outcome.is_empty():
		return
	var out: Dictionary = GameSession.last_run_outcome
	var card: PanelContainer = PanelContainer.new()
	var eval_block: Dictionary = out.get("order_evaluation", {})
	var solved: bool = bool(eval_block.get("solved", false))
	var bcol: Color = UITheme.COLOR_SUCCESS if solved else UITheme.COLOR_ACCENT
	card.add_theme_stylebox_override("panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, bcol, 14, 14, 1))
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 8)

	cv.add_child(UITheme.make_section_title(GameSession.loc.t("diag_title"), 18, bcol))

	if not bool(out.get("ok", false)):
		cv.add_child(
			UITheme.make_body_label(
				GameSession.loc.t("err_" + str(out.get("error", "overflow"))), 15, UITheme.COLOR_DANGER
			)
		)
	else:
		var exp_rec: Dictionary = out.get("experiment", {})
		var pflow: HFlowContainer = HFlowContainer.new()
		pflow.add_theme_constant_override("h_separation", 6)
		for pid in exp_rec.get("result", []):
			pflow.add_child(UITheme.make_badge(GameSession.loc.property_name(str(pid)), UITheme.COLOR_ACCENT))
		cv.add_child(pflow)

		for diag in eval_block.get("diagnostics", []):
			var sev: String = str(diag.get("severity", "info"))
			var dcol: Color = UITheme.COLOR_WARN
			if sev == "success":
				dcol = UITheme.COLOR_SUCCESS
			elif sev == "error":
				dcol = UITheme.COLOR_DANGER
			cv.add_child(UITheme.make_body_label(GameSession.loc.format_diagnostic(diag), 15, dcol))

	card.add_child(cv)
	vbox.add_child(card)


func _build_ingredient_shelf(vbox: VBoxContainer) -> void:
	vbox.add_child(UITheme.make_section_title(GameSession.loc.t("lab_ingredients"), 19))

	var cat_flow: HFlowContainer = HFlowContainer.new()
	cat_flow.add_theme_constant_override("h_separation", 6)
	cat_flow.add_theme_constant_override("v_separation", 6)
	var cat_ids: Array = ["all", "base", "reagent", "catalyst", "modifier", "rare_component"]
	for cid in cat_ids:
		var cbtn: Button = Button.new()
		cbtn.text = (
			GameSession.loc.t("orders_filter_all")
			if cid == "all"
			else GameSession.loc.ingredient_category_name(str(cid))
		)
		var active: bool = _selected_cat == cid
		UITheme.apply_button_style(
			cbtn,
			Color("#1e3a8a") if active else UITheme.COLOR_SURFACE_ALT,
			UITheme.COLOR_ACCENT if active else UITheme.COLOR_BORDER,
			38
		)
		cbtn.pressed.connect(func() -> void:
			_selected_cat = str(cid)
			refresh_screen()
		)
		cat_flow.add_child(cbtn)
	vbox.add_child(cat_flow)

	for ing in GameSession.catalogs.get("ingredients_list", []):
		var icat: String = str(ing.get("category", "reagent"))
		if _selected_cat != "all" and icat != _selected_cat:
			continue
		var iid: String = str(ing.get("id", ""))
		var icard: PanelContainer = PanelContainer.new()
		icard.add_theme_stylebox_override("panel", UITheme.make_panel_style())
		var ih: HBoxContainer = HBoxContainer.new()
		ih.add_theme_constant_override("separation", 10)

		var iv: VBoxContainer = VBoxContainer.new()
		iv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		iv.add_child(
			UITheme.make_section_title(
				"%s %s" % [str(ing.get("icon", "•")), GameSession.loc.ingredient_name(iid)], 17
			)
		)
		var props_names: PackedStringArray = PackedStringArray()
		for pid in ing.get("properties", []):
			props_names.append(GameSession.loc.property_name(str(pid)))
		iv.add_child(
			UITheme.make_body_label(
				"%s • %s" % [
					GameSession.loc.ingredient_category_name(icat),
					", ".join(props_names),
				],
				13,
				UITheme.COLOR_MUTED
			)
		)
		ih.add_child(iv)

		var add_btn: Button = Button.new()
		add_btn.text = "+ " + GameSession.loc.t("lab_add_slot")
		UITheme.apply_button_style(add_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 44)
		add_btn.pressed.connect(func() -> void: GameSession.append_to_planned_sequence(iid))
		ih.add_child(add_btn)

		icard.add_child(ih)
		vbox.add_child(icard)
