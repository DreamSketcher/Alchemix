extends Control
## ReactionMapScreen (`Карта реакций`): Displays the visual node-link graph of
## player-discovered property transitions and reaction laws (`standard`, `order`,
## `catalyst`, `multistage`).

signal navigate_requested(screen_id: String)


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

	var graph: Dictionary = GameSession.discovery_mgr.get_reaction_graph()
	var nodes: Array = graph.get("nodes", [])
	var edges: Array = graph.get("edges", [])

	var hdr: PanelContainer = PanelContainer.new()
	hdr.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var hv: VBoxContainer = VBoxContainer.new()
	hv.add_theme_constant_override("separation", 6)
	hv.add_child(UITheme.make_section_title(GameSession.loc.t("map_title"), 22, UITheme.COLOR_GOLD))
	hv.add_child(UITheme.make_body_label(GameSession.loc.t("map_subtitle"), 15))
	hv.add_child(
		UITheme.make_badge(
			GameSession.loc.t("map_stats", {"nodes": nodes.size(), "edges": edges.size()}),
			UITheme.COLOR_ACCENT
		)
	)
	hdr.add_child(hv)
	vbox.add_child(hdr)

	if edges.is_empty():
		vbox.add_child(UITheme.make_body_label(GameSession.loc.t("map_empty"), 16))
		return

	var map_card: PanelContainer = PanelContainer.new()
	map_card.add_theme_stylebox_override("panel", UITheme.make_panel_style(Color("#0b1020"), UITheme.COLOR_BORDER, 14, 8, 1))
	var canvas: ReactionMapCanvas = ReactionMapCanvas.new()
	canvas.custom_minimum_size = Vector2(0, 380)
	canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	canvas.set_graph_data(graph, GameSession.catalogs.get("properties_by_id", {}), GameSession.loc)
	map_card.add_child(canvas)
	vbox.add_child(map_card)

	# Edge legend & discovered connections list
	for edge in edges:
		var ecard: PanelContainer = PanelContainer.new()
		ecard.add_theme_stylebox_override("panel", UITheme.make_panel_style())
		var eh: HBoxContainer = HBoxContainer.new()
		eh.add_theme_constant_override("separation", 8)
		var src_lbl: String = "?" if str(edge["source"]) == "?" else GameSession.loc.property_name(str(edge["source"]))
		var dst_lbl: String = GameSession.loc.property_name(str(edge["target"]))
		var reag_lbl: String = GameSession.loc.ingredient_name(str(edge["reagent"]))
		var line_lbl: Label = UITheme.make_section_title("%s  + %s  →  %s" % [src_lbl, reag_lbl, dst_lbl], 16)
		line_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		eh.add_child(line_lbl)
		eh.add_child(
			UITheme.make_badge(
				GameSession.loc.reaction_category_name(str(edge["category"])),
				UITheme.COLOR_PURPLE
			)
		)
		ecard.add_child(eh)
		vbox.add_child(ecard)
