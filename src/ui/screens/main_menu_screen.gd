extends Control
## MainMenu screen: Create world by Seed, pick preset/random Seed, or load existing SaveGame.

signal navigate_requested(screen_id: String)

var _seed_input: LineEdit
var _root_vbox: VBoxContainer


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.settings_updated.connect(func(_s: Dictionary) -> void: refresh_screen())
	refresh_screen()


func refresh_screen() -> void:
	var prev_seed: String = (
		_seed_input.text
		if _seed_input != null and not _seed_input.text.is_empty()
		else str(GameSession.catalogs.get("world_config", {}).get("default_seed", "48291"))
	)
	for child in get_children():
		child.queue_free()

	var scroll: ScrollContainer = ScrollContainer.new()
	scroll.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(scroll)

	var margin: MarginContainer = MarginContainer.new()
	margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	margin.add_theme_constant_override("margin_left", 20)
	margin.add_theme_constant_override("margin_right", 20)
	margin.add_theme_constant_override("margin_top", 18)
	margin.add_theme_constant_override("margin_bottom", 24)
	scroll.add_child(margin)

	_root_vbox = VBoxContainer.new()
	_root_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_root_vbox.add_theme_constant_override("separation", 16)
	margin.add_child(_root_vbox)

	# Hero banner
	var hero: PanelContainer = PanelContainer.new()
	hero.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_GOLD, 16, 20, 1)
	)
	var hero_v: VBoxContainer = VBoxContainer.new()
	hero_v.add_theme_constant_override("separation", 6)
	hero_v.add_child(UITheme.make_section_title(GameSession.loc.t("app_title"), 32, UITheme.COLOR_GOLD))
	hero_v.add_child(UITheme.make_body_label(GameSession.loc.t("app_subtitle"), 17, UITheme.COLOR_TEXT))
	hero.add_child(hero_v)
	_root_vbox.add_child(hero)

	# Saved World Card
	var save_summary: Dictionary = GameSession.peek_saved_summary()
	var save_card: PanelContainer = PanelContainer.new()
	save_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var save_v: VBoxContainer = VBoxContainer.new()
	save_v.add_theme_constant_override("separation", 10)
	if bool(save_summary.get("exists", false)):
		save_v.add_child(
			UITheme.make_body_label(
				GameSession.loc.t(
					"menu_saved_summary",
					{
						"seed": str(save_summary.get("seed", "")),
						"exp": int(save_summary.get("experiments_count", 0)),
						"disc": int(save_summary.get("discoveries_count", 0)),
						"solved": int(save_summary.get("solved_puzzles_count", 0)),
						"total_puzzles": int(save_summary.get("total_puzzles_count", 20)),
					}
				),
				16,
				UITheme.COLOR_TEXT
			)
		)
		var cont_btn: Button = Button.new()
		cont_btn.text = GameSession.loc.t("menu_continue")
		UITheme.apply_button_style(cont_btn, Color("#1d4ed8"), UITheme.COLOR_ACCENT, 52)
		cont_btn.pressed.connect(_on_continue_pressed)
		save_v.add_child(cont_btn)
	else:
		save_v.add_child(UITheme.make_body_label(GameSession.loc.t("menu_no_save")))
	save_card.add_child(save_v)
	_root_vbox.add_child(save_card)

	# New Seed Card
	var new_card: PanelContainer = PanelContainer.new()
	new_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var new_v: VBoxContainer = VBoxContainer.new()
	new_v.add_theme_constant_override("separation", 12)
	new_v.add_child(UITheme.make_section_title(GameSession.loc.t("menu_seed_label"), 20))

	var seed_row: HBoxContainer = HBoxContainer.new()
	seed_row.add_theme_constant_override("separation", 8)
	_seed_input = LineEdit.new()
	_seed_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_seed_input.custom_minimum_size.y = 48
	_seed_input.placeholder_text = GameSession.loc.t("menu_seed_placeholder")
	_seed_input.text = prev_seed
	_seed_input.add_theme_font_size_override("font_size", 18)
	seed_row.add_child(_seed_input)

	var rand_btn: Button = Button.new()
	rand_btn.text = GameSession.loc.t("menu_random_seed")
	UITheme.apply_button_style(rand_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 48)
	rand_btn.pressed.connect(_on_random_seed_pressed)
	seed_row.add_child(rand_btn)
	new_v.add_child(seed_row)

	new_v.add_child(UITheme.make_body_label(GameSession.loc.t("menu_presets"), 15))
	var presets_flow: HFlowContainer = HFlowContainer.new()
	presets_flow.add_theme_constant_override("h_separation", 8)
	presets_flow.add_theme_constant_override("v_separation", 8)
	var presets: Array = GameSession.catalogs.get("world_config", {}).get("preset_seeds", ["48291"])
	for preset in presets:
		var p_btn: Button = Button.new()
		p_btn.text = str(preset)
		UITheme.apply_button_style(p_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 40)
		p_btn.pressed.connect(func() -> void: _seed_input.text = str(preset))
		presets_flow.add_child(p_btn)
	new_v.add_child(presets_flow)

	var start_btn: Button = Button.new()
	start_btn.text = GameSession.loc.t("menu_new_world")
	UITheme.apply_button_style(start_btn, Color("#0f766e"), UITheme.COLOR_SUCCESS, 54)
	start_btn.pressed.connect(_on_create_world_pressed)
	new_v.add_child(start_btn)

	new_card.add_child(new_v)
	_root_vbox.add_child(new_card)


func _on_random_seed_pressed() -> void:
	var words: Array[String] = ["AETHER", "SOLAR", "IGNIS", "PRIMA", "VITRIOL", "ASTRAL", "QUARTZ"]
	var ticks: int = Time.get_ticks_usec()
	var word: String = words[ticks % words.size()]
	var num: int = 100 + int((ticks / 7) % 900)
	_seed_input.text = "%s-%d" % [word, num]


func _on_create_world_pressed() -> void:
	var seed_txt: String = _seed_input.text if _seed_input != null else "48291"
	GameSession.create_new_world(seed_txt, true)
	navigate_requested.emit("laboratory")


func _on_continue_pressed() -> void:
	var res: Dictionary = GameSession.load_saved_world()
	if bool(res.get("ok", false)):
		navigate_requested.emit("laboratory")
