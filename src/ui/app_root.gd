extends Control
## Root application shell with an ultra-compact single-row HUD bar (~36px height)
## optimized for 480x700+ portrait and desktop viewports.

const SCREEN_PATHS: Dictionary = {
	"shop": "res://scenes/screens/shop.tscn",
	"main_menu": "res://scenes/screens/main_menu.tscn",
}

var _active_screen_id: String = "shop"
var _screen_host: Control
var _hud_summary_label: Label
var _lang_btn: Button


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.world_ready.connect(func(_w: Dictionary) -> void: _refresh_chrome())
	GameSession.shop_updated.connect(_refresh_chrome)
	GameSession.settings_updated.connect(func(_s: Dictionary) -> void: _refresh_chrome())
	_build_shell()
	show_screen("shop")


func _build_shell() -> void:
	var bg: ColorRect = ColorRect.new()
	bg.color = UITheme.COLOR_BG
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(bg)

	var root_v: VBoxContainer = VBoxContainer.new()
	root_v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root_v.add_theme_constant_override("separation", 0)
	add_child(root_v)

	# Ultra-slim single-row top bar (no bulky multi-line title!)
	var header: PanelContainer = PanelContainer.new()
	header.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_BORDER, 0, 5, 1)
	)
	var header_row: HBoxContainer = HBoxContainer.new()
	header_row.add_theme_constant_override("separation", 6)

	var brand: Label = UITheme.make_section_title("🕯", 15, UITheme.COLOR_GOLD)
	header_row.add_child(brand)

	_hud_summary_label = UITheme.make_body_label("", 12, UITheme.COLOR_TEXT)
	_hud_summary_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header_row.add_child(_hud_summary_label)

	var new_seed_btn: Button = Button.new()
	new_seed_btn.text = "🎲"
	UITheme.apply_button_style(new_seed_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 28)
	new_seed_btn.pressed.connect(func() -> void:
		var next_s: String = "ВОРОН-%d" % (10 + (Time.get_ticks_msec() % 89))
		GameSession.create_new_world(next_s)
		show_screen("shop")
	)
	header_row.add_child(new_seed_btn)

	_lang_btn = Button.new()
	_lang_btn.text = "RU"
	UITheme.apply_button_style(_lang_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 28)
	_lang_btn.pressed.connect(func() -> void:
		var next_loc: String = "en" if GameSession.loc.get_locale() == "ru" else "ru"
		GameSession.set_ui_locale(next_loc)
	)
	header_row.add_child(_lang_btn)

	header.add_child(header_row)
	root_v.add_child(header)

	_screen_host = Control.new()
	_screen_host.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_screen_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root_v.add_child(_screen_host)

	_refresh_chrome()


func show_screen(screen_id: String) -> void:
	if not SCREEN_PATHS.has(screen_id):
		return
	_active_screen_id = screen_id
	for child in _screen_host.get_children():
		child.queue_free()

	var packed: PackedScene = load(SCREEN_PATHS[screen_id])
	if packed != null:
		var inst: Control = packed.instantiate()
		if inst.has_signal("navigate_requested"):
			inst.connect("navigate_requested", show_screen)
		_screen_host.add_child(inst)

	_refresh_chrome()


func _refresh_chrome() -> void:
	if _hud_summary_label != null and GameSession.shop_mgr != null:
		var sm: ShopManager = GameSession.shop_mgr
		_hud_summary_label.text = "Д%d/7 · 🪙%d · ★%d · 👁%d%% · ☠%d/3" % [
			sm.day,
			sm.gold,
			sm.reputation,
			sm.suspicion,
			sm.strikes,
		]
	if _lang_btn != null and GameSession.loc != null:
		_lang_btn.text = GameSession.loc.get_locale().to_upper()
