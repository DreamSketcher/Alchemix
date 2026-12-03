extends Control
## DiscoveryBook screen: Displays player-discovered rules (Observed / Confirmed / Mastered)
## with causal ambiguity protection, plus the reproducible Experiment Log.

signal navigate_requested(screen_id: String)

var _active_tab: String = "discoveries"


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.experiment_recorded.connect(func(_e: Dictionary, _d: Array) -> void: refresh_screen())
	GameSession.settings_updated.connect(func(_s: Dictionary) -> void: refresh_screen())
	refresh_screen()


func refresh_screen() -> void:
	for child in get_children():
		child.queue_free()

	var scroll: ScrollContainer = ScrollContainer.new()
	scroll.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(scroll)

	var margin: MarginContainer = MarginContainer.new()
	margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	margin.add_theme_constant_override("margin_left", 16)
	margin.add_theme_constant_override("margin_right", 16)
	margin.add_theme_constant_override("margin_top", 14)
	margin.add_theme_constant_override("margin_bottom", 24)
	scroll.add_child(margin)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vbox.add_theme_constant_override("separation", 12)
	margin.add_child(vbox)

	# Tab Switcher
	var tab_row: HBoxContainer = HBoxContainer.new()
	tab_row.add_theme_constant_override("separation", 8)

	var disc_btn: Button = Button.new()
	disc_btn.text = "%s (%d)" % [
		GameSession.loc.t("book_tab_discoveries"),
		GameSession.discovery_mgr.get_total_discoveries_count(),
	]
	disc_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	UITheme.apply_button_style(
		disc_btn,
		Color("#1e3a8a") if _active_tab == "discoveries" else UITheme.COLOR_SURFACE_ALT,
		UITheme.COLOR_ACCENT if _active_tab == "discoveries" else UITheme.COLOR_BORDER,
		46
	)
	disc_btn.pressed.connect(func() -> void:
		_active_tab = "discoveries"
		refresh_screen()
	)
	tab_row.add_child(disc_btn)

	var exp_btn: Button = Button.new()
	exp_btn.text = "%s (%d)" % [
		GameSession.loc.t("book_tab_experiments"),
		GameSession.experiment_mgr.get_experiments_count(),
	]
	exp_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	UITheme.apply_button_style(
		exp_btn,
		Color("#1e3a8a") if _active_tab == "experiments" else UITheme.COLOR_SURFACE_ALT,
		UITheme.COLOR_ACCENT if _active_tab == "experiments" else UITheme.COLOR_BORDER,
		46
	)
	exp_btn.pressed.connect(func() -> void:
		_active_tab = "experiments"
		refresh_screen()
	)
	tab_row.add_child(exp_btn)
	vbox.add_child(tab_row)

	if _active_tab == "discoveries":
		_build_discoveries_list(vbox)
	else:
		_build_experiments_list(vbox)


func _build_discoveries_list(vbox: VBoxContainer) -> void:
	var items: Array = GameSession.discovery_mgr.get_public_discoveries()
	if items.is_empty():
		vbox.add_child(UITheme.make_body_label(GameSession.loc.t("book_empty_discoveries"), 16))
		return

	for d in items:
		var card: PanelContainer = PanelContainer.new()
		var st: String = str(d.get("status", "observed"))
		var st_col: Color = UITheme.status_color(st)
		card.add_theme_stylebox_override(
			"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, st_col, 12, 14, 1)
		)
		var cv: VBoxContainer = VBoxContainer.new()
		cv.add_theme_constant_override("separation", 6)

		var header: HBoxContainer = HBoxContainer.new()
		header.add_theme_constant_override("separation", 8)
		header.add_child(UITheme.make_badge(GameSession.loc.t("status_" + st), st_col))
		header.add_child(
			UITheme.make_badge(
				GameSession.loc.reaction_category_name(str(d.get("category", "common"))),
				UITheme.COLOR_PURPLE
			)
		)
		cv.add_child(header)

		var in_raw: String = str(d.get("input_property", "?"))
		var in_label: String = "?" if in_raw == "?" else GameSession.loc.property_name(in_raw)
		if st == "observed" and in_raw != "?":
			in_label += " (?)"
		var reag_label: String = GameSession.loc.ingredient_name(str(d.get("reagent", "")))
		var out_label: String = GameSession.loc.property_name(str(d.get("output_property", "")))
		var cat_prop: String = str(d.get("required_property", ""))
		var formula: String = "%s + %s → %s" % [in_label, reag_label, out_label]
		if not cat_prop.is_empty():
			formula += "  [+ %s]" % GameSession.loc.property_name(cat_prop)

		cv.add_child(UITheme.make_section_title(formula, 19, UITheme.COLOR_TEXT))

		if bool(d.get("is_ambiguous", false)):
			cv.add_child(
				UITheme.make_body_label(GameSession.loc.t("book_ambiguous_note"), 14, UITheme.COLOR_WARN)
			)
		elif st == "observed":
			cv.add_child(
				UITheme.make_body_label(GameSession.loc.t("book_observed_note"), 14, UITheme.COLOR_MUTED)
			)

		var ev: Array = d.get("evidence", [])
		cv.add_child(
			UITheme.make_body_label("Evidence: " + ", ".join(PackedStringArray(ev)), 13, UITheme.COLOR_MUTED)
		)
		card.add_child(cv)
		vbox.add_child(card)


func _build_experiments_list(vbox: VBoxContainer) -> void:
	var exps: Array = GameSession.experiment_mgr.get_experiments()
	if exps.is_empty():
		vbox.add_child(UITheme.make_body_label(GameSession.loc.t("book_empty_experiments"), 16))
		return

	exps.reverse()
	for exp_item in exps:
		var card: PanelContainer = PanelContainer.new()
		card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
		var cv: VBoxContainer = VBoxContainer.new()
		cv.add_theme_constant_override("separation", 6)

		var chain: PackedStringArray = PackedStringArray()
		chain.append(GameSession.loc.ingredient_name(str(exp_item.get("initial_ingredient", ""))))
		for r in exp_item.get("sequence", []):
			chain.append(GameSession.loc.ingredient_name(str(r)))

		var res_names: PackedStringArray = PackedStringArray()
		for p in exp_item.get("result", []):
			res_names.append(GameSession.loc.property_name(str(p)))

		var eid: String = str(exp_item.get("id", ""))
		cv.add_child(
			UITheme.make_section_title("%s: %s" % [eid, " → ".join(chain)], 17, UITheme.COLOR_GOLD)
		)
		cv.add_child(UITheme.make_body_label("= [" + ", ".join(res_names) + "]", 15, UITheme.COLOR_TEXT))

		var replay_btn: Button = Button.new()
		replay_btn.text = GameSession.loc.t("book_btn_replay")
		UITheme.apply_button_style(replay_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 40)
		replay_btn.pressed.connect(func() -> void:
			GameSession.replay_logged_experiment_into_crucible(eid)
			navigate_requested.emit("laboratory")
		)
		cv.add_child(replay_btn)
		card.add_child(cv)
		vbox.add_child(card)
