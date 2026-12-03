extends Control
## Settings screen: Adaptive hints toggle, RU/EN language switcher,
## manual atomic save trigger, and current world reset.

signal navigate_requested(screen_id: String)

var _status_note: String = ""


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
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

	var card: PanelContainer = PanelContainer.new()
	card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 14)
	cv.add_child(UITheme.make_section_title(GameSession.loc.t("settings_title"), 22, UITheme.COLOR_GOLD))

	# Adaptive hints toggle
	var check: CheckButton = CheckButton.new()
	check.text = GameSession.loc.t("settings_adaptive_hints")
	check.button_pressed = bool(GameSession.settings.get("adaptive_hints", true))
	check.add_theme_font_size_override("font_size", 18)
	check.toggled.connect(func(pressed: bool) -> void:
		GameSession.set_adaptive_hints(pressed)
	)
	cv.add_child(check)
	cv.add_child(UITheme.make_body_label(GameSession.loc.t("settings_adaptive_desc"), 14))

	# Language switcher
	cv.add_child(UITheme.make_section_title(GameSession.loc.t("settings_language"), 18))
	var lang_row: HBoxContainer = HBoxContainer.new()
	lang_row.add_theme_constant_override("separation", 10)
	for pair in [["ru", "Русский (RU)"], ["en", "English (EN)"]]:
		var code: String = pair[0]
		var lbtn: Button = Button.new()
		lbtn.text = pair[1]
		lbtn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var active: bool = GameSession.loc.get_locale() == code
		UITheme.apply_button_style(
			lbtn,
			Color("#1e3a8a") if active else UITheme.COLOR_SURFACE_ALT,
			UITheme.COLOR_ACCENT if active else UITheme.COLOR_BORDER,
			46
		)
		lbtn.pressed.connect(func() -> void: GameSession.set_ui_locale(code))
		lang_row.add_child(lbtn)
	cv.add_child(lang_row)

	# Save now
	var save_btn: Button = Button.new()
	save_btn.text = GameSession.loc.t("settings_save_now")
	UITheme.apply_button_style(save_btn, Color("#15803d"), UITheme.COLOR_SUCCESS, 48)
	save_btn.pressed.connect(func() -> void:
		var r: Dictionary = GameSession.save_current_game()
		if bool(r.get("ok", false)):
			_status_note = GameSession.loc.t("settings_saved_ok")
			refresh_screen()
	)
	cv.add_child(save_btn)

	# Reset current world
	var reset_btn: Button = Button.new()
	reset_btn.text = GameSession.loc.t("settings_reset_world")
	UITheme.apply_button_style(reset_btn, Color("#7f1d1d"), UITheme.COLOR_DANGER, 48)
	reset_btn.pressed.connect(func() -> void:
		var seed_now: String = str(GameSession.current_world.get("seed", "48291"))
		GameSession.create_new_world(seed_now, true)
		_status_note = ""
		navigate_requested.emit("laboratory")
	)
	cv.add_child(reset_btn)

	if not _status_note.is_empty():
		cv.add_child(UITheme.make_body_label(_status_note, 15, UITheme.COLOR_SUCCESS))

	card.add_child(cv)
	vbox.add_child(card)
