extends Control
## Root mobile application shell hosting screen navigation across all 8 screens.

const SCREEN_PATHS: Dictionary = {
	"main_menu": "res://scenes/screens/main_menu.tscn",
	"laboratory": "res://scenes/screens/laboratory.tscn",
	"orders": "res://scenes/screens/orders.tscn",
	"discovery_book": "res://scenes/screens/discovery_book.tscn",
	"encyclopedia": "res://scenes/screens/encyclopedia.tscn",
	"reaction_map": "res://scenes/screens/reaction_map.tscn",
	"world_info": "res://scenes/screens/world_info.tscn",
	"settings": "res://scenes/screens/settings.tscn",
}

var _active_screen_id: String = "main_menu"
var _screen_host: Control
var _nav_bar: HFlowContainer
var _header_seed_label: Label


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.world_ready.connect(func(_w: Dictionary) -> void: _refresh_chrome())
	GameSession.order_changed.connect(func(_o: Dictionary) -> void: _refresh_chrome())
	GameSession.settings_updated.connect(func(_s: Dictionary) -> void: _refresh_chrome())
	_build_shell()
	show_screen("main_menu")


func _build_shell() -> void:
	var bg: ColorRect = ColorRect.new()
	bg.color = UITheme.COLOR_BG
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(bg)

	var root_v: VBoxContainer = VBoxContainer.new()
	root_v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root_v.add_theme_constant_override("separation", 0)
	add_child(root_v)

	# Top Header
	var header: PanelContainer = PanelContainer.new()
	header.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_BORDER, 0, 10, 1)
	)
	var header_row: HBoxContainer = HBoxContainer.new()
	var brand: Label = UITheme.make_section_title("⚗ ALCHEMIX", 19, UITheme.COLOR_GOLD)
	brand.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header_row.add_child(brand)
	_header_seed_label = UITheme.make_body_label("", 13, UITheme.COLOR_ACCENT)
	header_row.add_child(_header_seed_label)
	header.add_child(header_row)
	root_v.add_child(header)

	# Screen Viewport Host
	_screen_host = Control.new()
	_screen_host.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_screen_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root_v.add_child(_screen_host)

	# Bottom Mobile Navigation Bar
	var nav_panel: PanelContainer = PanelContainer.new()
	nav_panel.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_BORDER, 0, 6, 1)
	)
	_nav_bar = HFlowContainer.new()
	_nav_bar.add_theme_constant_override("h_separation", 4)
	_nav_bar.add_theme_constant_override("v_separation", 4)
	nav_panel.add_child(_nav_bar)
	root_v.add_child(nav_panel)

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
	if _header_seed_label != null:
		var seed_str: String = str(GameSession.current_world.get("seed", ""))
		if seed_str.is_empty():
			_header_seed_label.text = ""
		else:
			_header_seed_label.text = "Seed: %s • %d/%d ★" % [
				seed_str,
				GameSession.puzzle_mgr.get_solved_count(),
				GameSession.puzzle_mgr.get_total_count(),
			]

	if _nav_bar == null:
		return
	for child in _nav_bar.get_children():
		child.queue_free()

	var nav_items: Array = [
		["main_menu", "nav_menu"],
		["laboratory", "nav_lab"],
		["orders", "nav_orders"],
		["discovery_book", "nav_book"],
		["encyclopedia", "nav_encyclopedia"],
		["reaction_map", "nav_map"],
		["world_info", "nav_world"],
		["settings", "nav_settings"],
	]
	for item in nav_items:
		var sid: String = item[0]
		var btn: Button = Button.new()
		btn.text = GameSession.loc.t(item[1])
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 13)
		var active: bool = _active_screen_id == sid
		UITheme.apply_button_style(
			btn,
			Color("#1e3a8a") if active else UITheme.COLOR_SURFACE_ALT,
			UITheme.COLOR_ACCENT if active else UITheme.COLOR_BORDER,
			42
		)
		btn.pressed.connect(func() -> void: show_screen(sid))
		_nav_bar.add_child(btn)
