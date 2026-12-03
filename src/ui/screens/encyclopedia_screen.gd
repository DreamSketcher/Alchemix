extends Control
## Encyclopedia screen: Reference codex for the 24 Ingredients (across 5 categories),
## 50 Properties (shrouding undiscovered synthesized properties as `???`), and 4 Reaction Mechanics.

signal navigate_requested(screen_id: String)

var _tab: String = "substances"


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

	var tabs_row: HBoxContainer = HBoxContainer.new()
	tabs_row.add_theme_constant_override("separation", 6)
	for tab_def in [
		["substances", "enc_tab_substances"],
		["properties", "enc_tab_properties"],
		["guide", "enc_tab_guide"],
	]:
		var tid: String = tab_def[0]
		var tbtn: Button = Button.new()
		tbtn.text = GameSession.loc.t(tab_def[1])
		tbtn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		UITheme.apply_button_style(
			tbtn,
			Color("#1e3a8a") if _tab == tid else UITheme.COLOR_SURFACE_ALT,
			UITheme.COLOR_ACCENT if _tab == tid else UITheme.COLOR_BORDER,
			44
		)
		tbtn.pressed.connect(func() -> void:
			_tab = tid
			refresh_screen()
		)
		tabs_row.add_child(tbtn)
	vbox.add_child(tabs_row)

	if _tab == "substances":
		_render_substances(vbox)
	elif _tab == "properties":
		_render_properties(vbox)
	else:
		_render_guide(vbox)


func _render_substances(vbox: VBoxContainer) -> void:
	for ing in GameSession.catalogs.get("ingredients_list", []):
		var iid: String = str(ing.get("id", ""))
		var icat: String = str(ing.get("category", "reagent"))
		var card: PanelContainer = PanelContainer.new()
		card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
		var cv: VBoxContainer = VBoxContainer.new()
		cv.add_theme_constant_override("separation", 6)

		var h: HBoxContainer = HBoxContainer.new()
		var title: Label = UITheme.make_section_title(
			"%s %s" % [str(ing.get("icon", "•")), GameSession.loc.ingredient_name(iid)], 18
		)
		title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		h.add_child(title)
		var is_base: bool = bool(ing.get("is_base", false))
		h.add_child(
			UITheme.make_badge(
				GameSession.loc.ingredient_category_name(icat),
				UITheme.COLOR_SUCCESS if is_base else UITheme.COLOR_PURPLE
			)
		)
		cv.add_child(h)
		cv.add_child(UITheme.make_body_label(GameSession.loc.ingredient_description(iid), 15))

		var pflow: HFlowContainer = HFlowContainer.new()
		pflow.add_theme_constant_override("h_separation", 6)
		for pid in ing.get("properties", []):
			pflow.add_child(UITheme.make_badge(GameSession.loc.property_name(str(pid)), UITheme.COLOR_ACCENT))
		cv.add_child(pflow)
		card.add_child(cv)
		vbox.add_child(card)


func _render_properties(vbox: VBoxContainer) -> void:
	for prop in GameSession.catalogs.get("properties_list", []):
		var pid: String = str(prop.get("id", ""))
		var known: bool = GameSession.research_mgr.is_property_discovered(pid)
		var card: PanelContainer = PanelContainer.new()
		var col: Color = Color(str(prop.get("color", "#64748b"))) if known else UITheme.COLOR_BORDER
		card.add_theme_stylebox_override("panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, col))
		var cv: VBoxContainer = VBoxContainer.new()
		cv.add_theme_constant_override("separation", 4)

		if known:
			var top: HBoxContainer = HBoxContainer.new()
			var nm: Label = UITheme.make_section_title(
				"%s %s" % [str(prop.get("symbol", "•")), GameSession.loc.property_name(pid)],
				18,
				col.lightened(0.2)
			)
			nm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			top.add_child(nm)
			top.add_child(
				UITheme.make_badge(
					GameSession.loc.property_category_name(str(prop.get("category", "physical"))),
					col
				)
			)
			cv.add_child(top)
			cv.add_child(UITheme.make_body_label(GameSession.loc.property_description(pid), 14))
		else:
			cv.add_child(UITheme.make_section_title(GameSession.loc.t("enc_unknown_prop"), 17, UITheme.COLOR_MUTED))
			cv.add_child(UITheme.make_body_label(GameSession.loc.t("enc_unknown_desc"), 14))

		card.add_child(cv)
		vbox.add_child(card)


func _render_guide(vbox: VBoxContainer) -> void:
	var gcard: PanelContainer = PanelContainer.new()
	gcard.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	gcard.add_child(UITheme.make_body_label(GameSession.loc.t("enc_guide_body"), 16, UITheme.COLOR_TEXT))
	vbox.add_child(gcard)

	var locale: String = GameSession.loc.get_locale()
	for rc in GameSession.catalogs.get("reaction_categories_list", []):
		var rcard: PanelContainer = PanelContainer.new()
		rcard.add_theme_stylebox_override("panel", UITheme.make_panel_style())
		var rv: VBoxContainer = VBoxContainer.new()
		rv.add_theme_constant_override("separation", 4)
		rv.add_child(
			UITheme.make_section_title(
				str(rc.get("name_" + locale, rc.get("name_ru", ""))), 18, UITheme.COLOR_GOLD
			)
		)
		rv.add_child(
			UITheme.make_body_label(
				str(rc.get("description_" + locale, rc.get("description_ru", ""))), 15
			)
		)
		rcard.add_child(rv)
		vbox.add_child(rcard)
