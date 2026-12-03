extends Control
## OrdersScreen (`Заказы`): Displays the 20 campaign commissions generated for the Seed,
## active goal/constraints, progressive logical clues, and alchemist journal fragments.
## Strictly consumes player-safe views (`solution` never exposed).

signal navigate_requested(screen_id: String)


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.order_changed.connect(func(_o: Dictionary) -> void: refresh_screen())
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
	vbox.add_theme_constant_override("separation", 14)
	margin.add_child(vbox)

	# Campaign summary header
	var hdr: PanelContainer = PanelContainer.new()
	hdr.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_GOLD, 14, 14, 1)
	)
	var hv: VBoxContainer = VBoxContainer.new()
	hv.add_theme_constant_override("separation", 6)
	hv.add_child(UITheme.make_section_title(GameSession.loc.t("orders_title"), 22, UITheme.COLOR_GOLD))
	var sub_row: HBoxContainer = HBoxContainer.new()
	sub_row.add_theme_constant_override("separation", 8)
	sub_row.add_child(
		UITheme.make_badge(
			GameSession.loc.t(
				"orders_progress",
				{
					"solved": GameSession.puzzle_mgr.get_solved_count(),
					"total": GameSession.puzzle_mgr.get_total_count(),
				}
			),
			UITheme.COLOR_SUCCESS
		)
	)
	sub_row.add_child(
		UITheme.make_badge(
			GameSession.loc.t(
				"orders_difficulty", {"level": GameSession.puzzle_mgr.recommended_difficulty}
			),
			UITheme.COLOR_ACCENT
		)
	)
	hv.add_child(sub_row)
	hdr.add_child(hv)
	vbox.add_child(hdr)

	# Active order detail card
	var active: Dictionary = GameSession.puzzle_mgr.get_active_player_view()
	if not active.is_empty():
		_build_active_order_card(vbox, active)

	# Full 20-commission selector list
	var all_orders: Array = GameSession.puzzle_mgr.get_all_player_views()
	for ord in all_orders:
		_build_order_list_row(vbox, ord, str(active.get("id", "")))


func _build_active_order_card(vbox: VBoxContainer, ord: Dictionary) -> void:
	var locale: String = GameSession.loc.get_locale()
	var card: PanelContainer = PanelContainer.new()
	card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 14, 16, 2)
	)
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 10)

	var badges: HFlowContainer = HFlowContainer.new()
	badges.add_theme_constant_override("h_separation", 8)
	badges.add_child(UITheme.make_badge(GameSession.loc.t("orders_active_badge"), UITheme.COLOR_ACCENT))
	var ptype: String = str(ord.get("type", "restoration"))
	badges.add_child(UITheme.make_badge(GameSession.loc.t("ptype_" + ptype), UITheme.COLOR_PURPLE))
	badges.add_child(
		UITheme.make_badge(
			GameSession.loc.t("orders_difficulty", {"level": int(ord.get("difficulty", 1))}),
			UITheme.COLOR_GOLD
		)
	)
	if bool(ord.get("solved", false)):
		badges.add_child(UITheme.make_badge(GameSession.loc.t("orders_solved_badge"), UITheme.COLOR_SUCCESS))
	cv.add_child(badges)

	var title_txt: String = str(ord.get("title_" + locale, ord.get("title_ru", "")))
	var story_txt: String = str(ord.get("story_" + locale, ord.get("story_ru", "")))
	cv.add_child(UITheme.make_section_title(title_txt, 20, UITheme.COLOR_TEXT))
	cv.add_child(UITheme.make_body_label(story_txt, 15, UITheme.COLOR_MUTED))

	# Goal properties
	var goal: Dictionary = ord.get("goal", {})
	var req_flow: HFlowContainer = HFlowContainer.new()
	req_flow.add_theme_constant_override("h_separation", 6)
	req_flow.add_child(UITheme.make_body_label(GameSession.loc.t("orders_goal_req") + ":", 15, UITheme.COLOR_TEXT))
	for pid in goal.get("required_properties", []):
		req_flow.add_child(UITheme.make_badge("✓ " + GameSession.loc.property_name(str(pid)), UITheme.COLOR_SUCCESS))
	cv.add_child(req_flow)

	var forb: Array = goal.get("forbidden_properties", [])
	var forb_flow: HFlowContainer = HFlowContainer.new()
	forb_flow.add_theme_constant_override("h_separation", 6)
	forb_flow.add_child(UITheme.make_body_label(GameSession.loc.t("orders_goal_forb") + ":", 15, UITheme.COLOR_TEXT))
	if forb.is_empty():
		forb_flow.add_child(UITheme.make_body_label(GameSession.loc.t("orders_no_forb"), 14, UITheme.COLOR_MUTED))
	else:
		for fpid in forb:
			forb_flow.add_child(UITheme.make_badge("✕ " + GameSession.loc.property_name(str(fpid)), UITheme.COLOR_DANGER))
	cv.add_child(forb_flow)

	# Constraints
	var cons: Dictionary = ord.get("constraints", {})
	var cons_row: HFlowContainer = HFlowContainer.new()
	cons_row.add_theme_constant_override("h_separation", 8)
	cons_row.add_child(
		UITheme.make_badge(
			"%s: ≤ %d" % [GameSession.loc.t("orders_max_ops"), int(cons.get("max_operations", 6))],
			UITheme.COLOR_WARN
		)
	)
	for rc in cons.get("required_categories", []):
		cons_row.add_child(
			UITheme.make_badge(
				"%s: %s" % [
					GameSession.loc.t("orders_req_cats"),
					GameSession.loc.ingredient_category_name(str(rc)),
				],
				UITheme.COLOR_PURPLE
			)
		)
	cv.add_child(cons_row)

	# Progressive logical clues
	cv.add_child(
		UITheme.make_section_title(
			"%s (%d / %d)" % [
				GameSession.loc.t("orders_clues_title"),
				int(ord.get("open_clues_count", 0)),
				int(ord.get("total_clues_count", 0)),
			],
			17,
			UITheme.COLOR_GOLD
		)
	)
	for clue in ord.get("visible_clues", []):
		var ctext: String = "• " + str(clue.get("text_" + locale, clue.get("text_ru", "")))
		cv.add_child(UITheme.make_body_label(ctext, 15, UITheme.COLOR_TEXT))

	if int(ord.get("locked_clues_count", 0)) > 0:
		var unlock_btn: Button = Button.new()
		unlock_btn.text = "%s (+1)" % GameSession.loc.t("orders_unlock_clue")
		UITheme.apply_button_style(unlock_btn, UITheme.COLOR_SURFACE, UITheme.COLOR_GOLD, 44)
		unlock_btn.pressed.connect(func() -> void: GameSession.request_hint(true))
		cv.add_child(unlock_btn)

	# Alchemist journal fragment
	var notes: Array = ord.get("alchemist_notes", [])
	if not notes.is_empty():
		cv.add_child(UITheme.make_section_title(GameSession.loc.t("orders_notes_title"), 16, UITheme.COLOR_PURPLE))
		for n in notes:
			var ntext: String = str(n.get("text_" + locale, n.get("text_ru", "")))
			cv.add_child(UITheme.make_body_label(ntext, 14, UITheme.COLOR_MUTED))

	var go_lab_btn: Button = Button.new()
	go_lab_btn.text = "⚗ " + GameSession.loc.t("lab_title")
	UITheme.apply_button_style(go_lab_btn, Color("#1d4ed8"), UITheme.COLOR_ACCENT, 48)
	go_lab_btn.pressed.connect(func() -> void: navigate_requested.emit("laboratory"))
	cv.add_child(go_lab_btn)

	card.add_child(cv)
	vbox.add_child(card)


func _build_order_list_row(vbox: VBoxContainer, ord: Dictionary, active_id: String) -> void:
	var locale: String = GameSession.loc.get_locale()
	var oid: String = str(ord.get("id", ""))
	var is_active: bool = oid == active_id
	var is_solved: bool = bool(ord.get("solved", false))

	var row_card: PanelContainer = PanelContainer.new()
	var bcol: Color = UITheme.COLOR_SUCCESS if is_solved else (UITheme.COLOR_ACCENT if is_active else UITheme.COLOR_BORDER)
	row_card.add_theme_stylebox_override("panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, bcol, 12, 12, 1))

	var h: HBoxContainer = HBoxContainer.new()
	h.add_theme_constant_override("separation", 10)
	var info_v: VBoxContainer = VBoxContainer.new()
	info_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var title_txt: String = str(ord.get("title_" + locale, ord.get("title_ru", oid)))
	info_v.add_child(UITheme.make_section_title(title_txt, 16, UITheme.COLOR_TEXT))
	var ptype: String = str(ord.get("type", "restoration"))
	info_v.add_child(
		UITheme.make_body_label(
			"%s • ★%d" % [GameSession.loc.t("ptype_" + ptype), int(ord.get("difficulty", 1))],
			14,
			UITheme.COLOR_MUTED
		)
	)
	h.add_child(info_v)

	var sel_btn: Button = Button.new()
	sel_btn.text = "✓" if is_active else GameSession.loc.t("orders_select_btn")
	sel_btn.disabled = is_active
	UITheme.apply_button_style(sel_btn, UITheme.COLOR_SURFACE_ALT, bcol, 42)
	sel_btn.pressed.connect(func() -> void: GameSession.select_order(oid))
	h.add_child(sel_btn)

	row_card.add_child(h)
	vbox.add_child(row_card)
