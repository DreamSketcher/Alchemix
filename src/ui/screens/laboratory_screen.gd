extends Control
## Laboratory screen: Interactive sequential mixing, animated 2D crucible,
## causal transformation breakdown, property limit enforcement, and adaptive hints.

signal navigate_requested(screen_id: String)

var _crucible_visual: CrucibleCanvas
var _feedback_message: String = ""
var _feedback_color: Color = UITheme.COLOR_MUTED
var _last_step_report: Dictionary = {}


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.world_ready.connect(func(_w: Dictionary) -> void:
		_last_step_report = {}
		_feedback_message = ""
		refresh_screen()
	)
	GameSession.settings_updated.connect(func(_s: Dictionary) -> void: refresh_screen())
	GameSession.hint_published.connect(_on_hint_published)
	refresh_screen()


func refresh_screen(trigger_flash: bool = false) -> void:
	for child in get_children():
		child.queue_free()

	if GameSession.current_world.is_empty():
		GameSession.create_new_world(
			str(GameSession.catalogs.get("world_config", {}).get("default_seed", "48291")), true
		)
		return

	var scroll: ScrollContainer = ScrollContainer.new()
	scroll.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(scroll)

	var margin: MarginContainer = MarginContainer.new()
	margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	margin.add_theme_constant_override("margin_left", 16)
	margin.add_theme_constant_override("margin_right", 16)
	margin.add_theme_constant_override("margin_top", 12)
	margin.add_theme_constant_override("margin_bottom", 24)
	scroll.add_child(margin)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vbox.add_theme_constant_override("separation", 14)
	margin.add_child(vbox)

	var world_cfg: Dictionary = GameSession.catalogs.get("world_config", {})
	var max_props: int = int(world_cfg.get("max_mixture_properties", 8))
	var max_comps: int = int(world_cfg.get("max_experiment_components", 4))
	var min_comps: int = int(world_cfg.get("min_experiment_components", 2))

	var exp_mgr: ExperimentManager = GameSession.experiment_mgr
	var has_mix: bool = exp_mgr.has_active_mixture()
	var active_state: MixtureState = exp_mgr.get_active_state()
	var cur_props: Array[String] = []
	if active_state != null:
		cur_props = active_state.properties
	var comp_count: int = exp_mgr.get_active_component_count()

	# 1. Crucible Card
	var cruc_card: PanelContainer = PanelContainer.new()
	cruc_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var cruc_v: VBoxContainer = VBoxContainer.new()
	cruc_v.add_theme_constant_override("separation", 10)

	var top_bar: HBoxContainer = HBoxContainer.new()
	var title_lbl: Label = UITheme.make_section_title(GameSession.loc.t("lab_crucible_title"), 20)
	title_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top_bar.add_child(title_lbl)

	var hint_btn: Button = Button.new()
	hint_btn.text = GameSession.loc.t(
		"lab_btn_hint", {"level": GameSession.difficulty_mgr.current_level}
	)
	UITheme.apply_button_style(hint_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 40)
	hint_btn.pressed.connect(func() -> void: GameSession.request_hint(true))
	top_bar.add_child(hint_btn)
	cruc_v.add_child(top_bar)

	_crucible_visual = CrucibleCanvas.new()
	var colors: Array[Color] = []
	var props_by_id: Dictionary = GameSession.catalogs.get("properties_by_id", {})
	for pid in cur_props:
		var col_hex: String = str(props_by_id.get(pid, {}).get("color", "#38bdf8"))
		colors.append(Color(col_hex))
	_crucible_visual.set_mixture_visual(
		colors, float(cur_props.size()) / float(maxi(1, max_props)), trigger_flash
	)
	cruc_v.add_child(_crucible_visual)

	# Meters
	var meters_row: HBoxContainer = HBoxContainer.new()
	meters_row.add_theme_constant_override("separation", 12)
	meters_row.add_child(
		UITheme.make_badge(
			GameSession.loc.t("lab_properties_count", {"current": cur_props.size(), "max": max_props}),
			UITheme.COLOR_ACCENT if cur_props.size() < max_props else UITheme.COLOR_WARN
		)
	)
	meters_row.add_child(
		UITheme.make_badge(
			GameSession.loc.t("lab_components_count", {"current": comp_count, "max": max_comps}),
			UITheme.COLOR_PURPLE
		)
	)
	cruc_v.add_child(meters_row)

	# Active chain & property badges
	if not has_mix:
		cruc_v.add_child(UITheme.make_body_label(GameSession.loc.t("lab_empty_prompt"), 16))
	else:
		var chain_names: PackedStringArray = PackedStringArray()
		chain_names.append(GameSession.loc.ingredient_name(exp_mgr.get_active_base_id()))
		for r_id in exp_mgr.get_active_sequence():
			chain_names.append("+ " + GameSession.loc.ingredient_name(r_id))
		cruc_v.add_child(UITheme.make_body_label(" ".join(chain_names), 16, UITheme.COLOR_GOLD))

		var prop_flow: HFlowContainer = HFlowContainer.new()
		prop_flow.add_theme_constant_override("h_separation", 6)
		prop_flow.add_theme_constant_override("v_separation", 6)
		for pid in cur_props:
			var p_entry: Dictionary = props_by_id.get(pid, {})
			var sym: String = str(p_entry.get("symbol", "•"))
			var p_col: Color = Color(str(p_entry.get("color", "#38bdf8")))
			prop_flow.add_child(
				UITheme.make_badge(sym + " " + GameSession.loc.property_name(pid), p_col)
			)
		cruc_v.add_child(prop_flow)

	# Action buttons
	var actions_row: HBoxContainer = HBoxContainer.new()
	actions_row.add_theme_constant_override("separation", 10)
	var fin_btn: Button = Button.new()
	fin_btn.text = GameSession.loc.t("lab_btn_finalize")
	fin_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	fin_btn.disabled = comp_count < min_comps
	UITheme.apply_button_style(fin_btn, Color("#15803d"), UITheme.COLOR_SUCCESS, 48)
	fin_btn.pressed.connect(_on_finalize_pressed)
	actions_row.add_child(fin_btn)

	var clr_btn: Button = Button.new()
	clr_btn.text = GameSession.loc.t("lab_btn_reset")
	clr_btn.disabled = not has_mix
	UITheme.apply_button_style(clr_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 48)
	clr_btn.pressed.connect(_on_clear_pressed)
	actions_row.add_child(clr_btn)
	cruc_v.add_child(actions_row)

	if not _feedback_message.is_empty():
		cruc_v.add_child(UITheme.make_body_label(_feedback_message, 16, _feedback_color))

	cruc_card.add_child(cruc_v)
	vbox.add_child(cruc_card)

	# 2. Causal Reaction Breakdown
	if not _last_step_report.is_empty() and bool(_last_step_report.get("ok", false)):
		var log_card: PanelContainer = PanelContainer.new()
		log_card.add_theme_stylebox_override(
			"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 12, 12, 1)
		)
		var log_v: VBoxContainer = VBoxContainer.new()
		log_v.add_theme_constant_override("separation", 6)
		log_v.add_child(UITheme.make_section_title(GameSession.loc.t("lab_reaction_log"), 17, UITheme.COLOR_ACCENT))
		var trans: Array = _last_step_report.get("transitions", [])
		if trans.is_empty():
			log_v.add_child(UITheme.make_body_label(GameSession.loc.t("lab_no_transitions"), 15))
		else:
			var multi: bool = trans.size() > 1
			for tr in trans:
				var in_name: String = (
					"?"
					if multi
					else GameSession.loc.property_name(str(tr["input_property"]))
				)
				var reag_name: String = GameSession.loc.ingredient_name(str(tr["reagent"]))
				var out_name: String = GameSession.loc.property_name(str(tr["output_property"]))
				log_v.add_child(
					UITheme.make_body_label(
						"%s + %s → %s" % [in_name, reag_name, out_name], 16, UITheme.COLOR_GOLD
					)
				)
			if multi:
				log_v.add_child(
					UITheme.make_body_label(
						GameSession.loc.t("book_ambiguous_note"), 14, UITheme.COLOR_WARN
					)
				)
		log_card.add_child(log_v)
		vbox.add_child(log_card)

	# 3. Ingredient Selector Shelf (Base Substances when empty, 16 Reagents when active)
	var shelf_card: PanelContainer = PanelContainer.new()
	shelf_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var shelf_v: VBoxContainer = VBoxContainer.new()
	shelf_v.add_theme_constant_override("separation", 10)

	var ings_by_id: Dictionary = GameSession.catalogs.get("ingredients_by_id", {})
	if not has_mix:
		shelf_v.add_child(UITheme.make_section_title(GameSession.loc.t("lab_select_base"), 19))
		var base_grid: GridContainer = GridContainer.new()
		base_grid.columns = 2
		base_grid.add_theme_constant_override("h_separation", 8)
		base_grid.add_theme_constant_override("v_separation", 8)
		for bid in GameSession.catalogs.get("base_ingredient_ids", []):
			base_grid.add_child(_make_ingredient_button(bid, ings_by_id[bid], true))
		shelf_v.add_child(base_grid)
	else:
		shelf_v.add_child(UITheme.make_section_title(GameSession.loc.t("lab_select_reagent"), 19))
		var reag_grid: GridContainer = GridContainer.new()
		reag_grid.columns = 2
		reag_grid.add_theme_constant_override("h_separation", 8)
		reag_grid.add_theme_constant_override("v_separation", 8)
		for rid in GameSession.catalogs.get("all_ingredient_ids", []):
			var btn: Button = _make_ingredient_button(rid, ings_by_id[rid], false)
			btn.disabled = comp_count >= max_comps
			reag_grid.add_child(btn)
		shelf_v.add_child(reag_grid)

	shelf_card.add_child(shelf_v)
	vbox.add_child(shelf_card)


func _make_ingredient_button(ing_id: String, ing_def: Dictionary, is_base_pick: bool) -> Button:
	var btn: Button = Button.new()
	btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var prop_labels: PackedStringArray = PackedStringArray()
	for p in ing_def.get("properties", []):
		prop_labels.append(GameSession.loc.property_name(str(p)))
	btn.text = "%s %s\n[%s]" % [
		str(ing_def.get("icon", "•")),
		GameSession.loc.ingredient_name(ing_id),
		", ".join(prop_labels),
	]
	UITheme.apply_button_style(btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 62)
	if is_base_pick:
		btn.pressed.connect(func() -> void: _on_base_selected(ing_id))
	else:
		btn.pressed.connect(func() -> void: _on_reagent_added(ing_id))
	return btn


func _on_base_selected(base_id: String) -> void:
	_last_step_report = {}
	_feedback_message = ""
	GameSession.select_crucible_base(base_id)
	refresh_screen(true)


func _on_reagent_added(reagent_id: String) -> void:
	var res: Dictionary = GameSession.add_crucible_reagent(reagent_id)
	if not bool(res.get("ok", false)):
		var err: String = str(res.get("error", ""))
		var world_cfg: Dictionary = GameSession.catalogs.get("world_config", {})
		if err == "max_properties_exceeded":
			_feedback_message = GameSession.loc.t(
				"lab_err_limit", {"max": world_cfg.get("max_mixture_properties", 8)}
			)
		elif err == "max_components_reached":
			_feedback_message = GameSession.loc.t(
				"lab_err_max_comp", {"max": world_cfg.get("max_experiment_components", 4)}
			)
		else:
			_feedback_message = err
		_feedback_color = UITheme.COLOR_DANGER
		refresh_screen(false)
		return

	_last_step_report = res
	_feedback_message = ""
	refresh_screen(true)


func _on_finalize_pressed() -> void:
	var outcome: Dictionary = GameSession.finalize_crucible(true)
	if not bool(outcome.get("ok", false)):
		_feedback_message = GameSession.loc.t("lab_err_min_comp", {"min": 2})
		_feedback_color = UITheme.COLOR_WARN
		refresh_screen(false)
		return

	var exp_rec: Dictionary = outcome["experiment"]
	_last_step_report = {}
	_feedback_message = GameSession.loc.t("lab_exp_saved", {"id": exp_rec["id"]})
	_feedback_color = UITheme.COLOR_SUCCESS
	refresh_screen(true)


func _on_clear_pressed() -> void:
	_last_step_report = {}
	_feedback_message = ""
	GameSession.reset_crucible()
	refresh_screen(false)


func _on_hint_published(hint_info: Dictionary) -> void:
	_feedback_message = str(hint_info.get("text", ""))
	_feedback_color = UITheme.COLOR_GOLD
	refresh_screen(false)
