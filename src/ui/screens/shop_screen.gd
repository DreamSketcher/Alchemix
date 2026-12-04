extends Control
## Unified "Shady Apothecary" (`Лавка сомнительного алхимика`) gameplay screen for Godot 4.3+:
## Counter window with living visitors, bubbling volatile cauldron, limited bottle shelf,
## occult Seed relic litmus testing, evening Gazette newspaper, and Night Peddler market.

signal navigate_requested(screen_id: String)

var _show_grimoire: bool = false
var _status_banner: String = ""


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	if GameSession.current_world.is_empty():
		GameSession.create_new_world(
			str(GameSession.catalogs.get("world_config", {}).get("default_seed", "48291"))
		)
	GameSession.shop_updated.connect(refresh_screen)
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
	margin.add_theme_constant_override("margin_left", 14)
	margin.add_theme_constant_override("margin_right", 14)
	margin.add_theme_constant_override("margin_top", 10)
	margin.add_theme_constant_override("margin_bottom", 24)
	scroll.add_child(margin)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vbox.add_theme_constant_override("separation", 12)
	margin.add_child(vbox)

	_build_top_meters(vbox)

	if not _status_banner.is_empty():
		var b_card: PanelContainer = PanelContainer.new()
		b_card.add_theme_stylebox_override(
			"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 10, 10, 1)
		)
		b_card.add_child(UITheme.make_body_label(_status_banner, 15, UITheme.COLOR_TEXT))
		vbox.add_child(b_card)

	if _show_grimoire:
		_build_grimoire_panel(vbox)

	var phase: String = GameSession.shop_mgr.phase
	if phase == "day":
		_build_day_shop(vbox)
	elif phase == "night":
		_build_night_gazette_and_market(vbox)
	else:
		_build_ending_card(vbox, phase)


func _build_top_meters(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var flow: HFlowContainer = HFlowContainer.new()
	flow.add_theme_constant_override("h_separation", 6)
	flow.add_theme_constant_override("v_separation", 6)

	flow.add_child(
		UITheme.make_badge(
			GameSession.loc.t("day_badge", {"day": sm.day, "max": 7}), UITheme.COLOR_ACCENT
		)
	)
	flow.add_child(
		UITheme.make_badge(GameSession.loc.t("gold_badge", {"gold": sm.gold}), UITheme.COLOR_GOLD)
	)
	flow.add_child(
		UITheme.make_badge(GameSession.loc.t("rep_badge", {"rep": sm.reputation}), UITheme.COLOR_SUCCESS)
	)
	var sus_col: Color = UITheme.COLOR_DANGER if sm.suspicion >= 65 else UITheme.COLOR_WARN
	flow.add_child(
		UITheme.make_badge(GameSession.loc.t("suspicion_badge", {"sus": sm.suspicion}), sus_col)
	)

	var grim_btn: Button = Button.new()
	grim_btn.text = GameSession.loc.t("btn_grimoire", {"n": sm.discovered_recipes.size()})
	UITheme.apply_button_style(grim_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_PURPLE, 36)
	grim_btn.pressed.connect(func() -> void:
		_show_grimoire = not _show_grimoire
		refresh_screen()
	)
	flow.add_child(grim_btn)
	vbox.add_child(flow)


func _build_day_shop(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var locale: String = GameSession.loc.get_locale()
	var vis: Dictionary = sm.get_current_visitor()

	# 1. Visitor Window
	if not vis.is_empty():
		var v_card: PanelContainer = PanelContainer.new()
		v_card.add_theme_stylebox_override(
			"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_GOLD, 14, 14, 1)
		)
		var vv: VBoxContainer = VBoxContainer.new()
		vv.add_theme_constant_override("separation", 8)

		var vprog: Dictionary = sm.get_visitor_progress()
		var vtitle: String = "%s %s (%d/%d)" % [
			str(vis.get("portrait", "🧪")),
			str(vis.get("name_" + locale, vis.get("name_ru", ""))),
			int(vprog["current"]),
			int(vprog["total"]),
		]
		vv.add_child(UITheme.make_section_title(vtitle, 19, UITheme.COLOR_GOLD))
		vv.add_child(
			UITheme.make_body_label(
				str(vis.get("quote_" + locale, vis.get("quote_ru", ""))), 16, UITheme.COLOR_TEXT
			)
		)
		vv.add_child(
			UITheme.make_body_label(
				"💡 " + str(vis.get("hint_" + locale, vis.get("hint_ru", ""))), 14, UITheme.COLOR_ACCENT
			)
		)
		v_card.add_child(vv)
		vbox.add_child(v_card)

	# 2. Cauldron & Brew Controls
	var c_card: PanelContainer = PanelContainer.new()
	c_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 8)

	var crucible: CrucibleCanvas = CrucibleCanvas.new()
	crucible.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var cols: Array[Color] = []
	var p_map: Dictionary = GameSession.catalogs.get("properties_by_id", {})
	for pid in sm.pot_state.properties:
		cols.append(Color(str(p_map.get(pid, {}).get("color", "#38bdf8"))))
	crucible.set_mixture_visual(cols, float(sm.pot_ingredients.size()) / 5.0, false)
	cv.add_child(crucible)

	var instab_lbl: String = "⚡ %d / 3" % sm.pot_instability
	cv.add_child(
		UITheme.make_badge(
			instab_lbl, UITheme.COLOR_DANGER if sm.pot_instability >= 2 else UITheme.COLOR_MUTED
		)
	)

	var desc: String = VisitorResolver.describe_potion_sensory(sm.pot_state.properties, p_map, locale)
	cv.add_child(UITheme.make_body_label(desc, 15, UITheme.COLOR_TEXT))

	var pflow: HFlowContainer = HFlowContainer.new()
	pflow.add_theme_constant_override("h_separation", 6)
	for pid in sm.pot_state.properties:
		pflow.add_child(UITheme.make_badge(GameSession.loc.property_name(pid), UITheme.COLOR_ACCENT))
	cv.add_child(pflow)

	var act_row: HFlowContainer = HFlowContainer.new()
	act_row.add_theme_constant_override("h_separation", 8)

	var serve_btn: Button = Button.new()
	serve_btn.text = GameSession.loc.t("btn_serve")
	serve_btn.disabled = sm.pot_ingredients.is_empty()
	UITheme.apply_button_style(serve_btn, Color("#15803d"), UITheme.COLOR_SUCCESS, 46)
	serve_btn.pressed.connect(_on_serve_pressed)
	act_row.add_child(serve_btn)

	var dump_btn: Button = Button.new()
	dump_btn.text = GameSession.loc.t("btn_dump")
	dump_btn.disabled = sm.pot_ingredients.is_empty()
	UITheme.apply_button_style(dump_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 46)
	dump_btn.pressed.connect(func() -> void:
		sm.dump_pot()
		GameSession.save_current_game()
		refresh_screen()
	)
	act_row.add_child(dump_btn)

	var ref_btn: Button = Button.new()
	ref_btn.text = GameSession.loc.t("btn_refuse")
	UITheme.apply_button_style(ref_btn, Color("#7f1d1d"), UITheme.COLOR_DANGER, 46)
	ref_btn.pressed.connect(_on_refuse_pressed)
	act_row.add_child(ref_btn)

	cv.add_child(act_row)
	c_card.add_child(cv)
	vbox.add_child(c_card)

	# 3. Bottle Shelf
	_build_bottle_shelf(vbox)


func _build_bottle_shelf(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	for ing in GameSession.catalogs.get("ingredients_list", []):
		var iid: String = str(ing.get("id", ""))
		var qty: int = int(sm.stock_by_id.get(iid, 0))
		var is_occ: bool = bool(ing.get("is_occult", false))
		var known_occ: bool = sm.revealed_occult.has(iid)

		var row_card: PanelContainer = PanelContainer.new()
		row_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
		var h: HBoxContainer = HBoxContainer.new()
		h.add_theme_constant_override("separation", 8)

		var iv: VBoxContainer = VBoxContainer.new()
		iv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		iv.add_child(
			UITheme.make_section_title(
				"%s %s (×%d)" % [str(ing.get("icon", "•")), GameSession.loc.ingredient_name(iid), qty],
				16
			)
		)
		var sub_txt: String = GameSession.loc.ingredient_description(iid)
		if is_occ and known_occ:
			var sec: Dictionary = GameSession.current_world.get("occult_secrets", {}).get(iid, {})
			sub_txt = "%s → %s" % [
				GameSession.loc.property_name(str(sec.get("trigger_property", ""))),
				GameSession.loc.property_name(str(sec.get("gift_property", ""))),
			]
		iv.add_child(UITheme.make_body_label(sub_txt, 13, UITheme.COLOR_MUTED))
		h.add_child(iv)

		if is_occ and not known_occ and sm.test_drops_left > 0:
			var test_btn: Button = Button.new()
			test_btn.text = "🔍"
			UITheme.apply_button_style(test_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_PURPLE, 42)
			test_btn.pressed.connect(func() -> void:
				sm.test_occult_with_litmus(iid)
				GameSession.save_current_game()
				refresh_screen()
			)
			h.add_child(test_btn)

		var pour_btn: Button = Button.new()
		pour_btn.text = "+"
		pour_btn.disabled = qty <= 0 or sm.pot_ingredients.size() >= 5
		UITheme.apply_button_style(pour_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 42)
		pour_btn.pressed.connect(func() -> void: _on_pour_pressed(iid))
		h.add_child(pour_btn)

		row_card.add_child(h)
		vbox.add_child(row_card)


func _build_night_gazette_and_market(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var locale: String = GameSession.loc.get_locale()

	var n_card: PanelContainer = PanelContainer.new()
	n_card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_GOLD, 14, 14, 1)
	)
	var nv: VBoxContainer = VBoxContainer.new()
	nv.add_theme_constant_override("separation", 8)
	nv.add_child(UITheme.make_section_title("📰 " + GameSession.loc.t("night_title"), 20, UITheme.COLOR_GOLD))
	for item in sm.today_news:
		nv.add_child(
			UITheme.make_body_label(
				str(item.get("news_" + locale, item.get("news_ru", ""))), 15, UITheme.COLOR_TEXT
			)
		)

	var bribe_btn: Button = Button.new()
	bribe_btn.text = GameSession.loc.t("btn_bribe")
	bribe_btn.disabled = sm.gold < 18 or sm.suspicion <= 0
	UITheme.apply_button_style(bribe_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_WARN, 44)
	bribe_btn.pressed.connect(func() -> void:
		sm.bribe_watch()
		GameSession.save_current_game()
		refresh_screen()
	)
	nv.add_child(bribe_btn)

	var next_btn: Button = Button.new()
	next_btn.text = GameSession.loc.t("btn_next_day", {"rent": 12})
	UITheme.apply_button_style(next_btn, Color("#15803d"), UITheme.COLOR_SUCCESS, 48)
	next_btn.pressed.connect(func() -> void:
		sm.pay_rent_and_start_next_day()
		_status_banner = ""
		GameSession.save_current_game()
		refresh_screen()
	)
	nv.add_child(next_btn)
	n_card.add_child(nv)
	vbox.add_child(n_card)

	vbox.add_child(UITheme.make_section_title(GameSession.loc.t("market_title"), 18))
	for ing in GameSession.catalogs.get("ingredients_list", []):
		var iid: String = str(ing.get("id", ""))
		var cost: int = int(ing.get("cost", 4))
		var qty: int = int(sm.stock_by_id.get(iid, 0))
		var m_row: HBoxContainer = HBoxContainer.new()
		var mlbl: Label = UITheme.make_body_label(
			"%s %s (×%d)" % [str(ing.get("icon", "•")), GameSession.loc.ingredient_name(iid), qty],
			15,
			UITheme.COLOR_TEXT
		)
		mlbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		m_row.add_child(mlbl)
		var buy_b: Button = Button.new()
		buy_b.text = "+1 (%d 🪙)" % cost
		buy_b.disabled = sm.gold < cost
		UITheme.apply_button_style(buy_b, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 38)
		buy_b.pressed.connect(func() -> void:
			sm.buy_night_stock(iid)
			GameSession.save_current_game()
			refresh_screen()
		)
		m_row.add_child(buy_b)
		vbox.add_child(m_row)


func _build_grimoire_panel(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var g_card: PanelContainer = PanelContainer.new()
	g_card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_PURPLE, 12, 12, 1)
	)
	var gv: VBoxContainer = VBoxContainer.new()
	gv.add_theme_constant_override("separation", 4)
	for rec in sm.discovered_recipes:
		var line: String = "%s + %s → %s" % [
			GameSession.loc.property_name(str(rec.get("input_property", ""))),
			GameSession.loc.ingredient_name(str(rec.get("reagent", ""))),
			GameSession.loc.property_name(str(rec.get("output_property", ""))),
		]
		gv.add_child(UITheme.make_body_label(line, 14, UITheme.COLOR_TEXT))
	g_card.add_child(gv)
	vbox.add_child(g_card)


func _build_ending_card(vbox: VBoxContainer, phase: String) -> void:
	var card: PanelContainer = PanelContainer.new()
	card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 10)

	var tkey: String = "victory_title"
	var dkey: String = "victory_desc"
	if phase == "defeat_arrest":
		tkey = "defeat_arrest_title"
		dkey = "defeat_arrest_desc"
	elif phase == "defeat_debt":
		tkey = "defeat_debt_title"
		dkey = "defeat_debt_desc"

	cv.add_child(UITheme.make_section_title(GameSession.loc.t(tkey), 22, UITheme.COLOR_GOLD))
	cv.add_child(UITheme.make_body_label(GameSession.loc.t(dkey), 16, UITheme.COLOR_TEXT))

	if phase == "victory":
		var end_btn: Button = Button.new()
		end_btn.text = GameSession.loc.t("btn_endless")
		UITheme.apply_button_style(end_btn, Color("#1d4ed8"), UITheme.COLOR_ACCENT, 48)
		end_btn.pressed.connect(func() -> void:
			GameSession.shop_mgr.continue_endless_after_victory()
			GameSession.save_current_game()
			refresh_screen()
		)
		cv.add_child(end_btn)

	var rst_btn: Button = Button.new()
	rst_btn.text = GameSession.loc.t("btn_restart")
	UITheme.apply_button_style(rst_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 48)
	rst_btn.pressed.connect(func() -> void:
		GameSession.create_new_world(str(GameSession.current_world.get("seed", "48291")))
		refresh_screen()
	)
	cv.add_child(rst_btn)
	card.add_child(cv)
	vbox.add_child(card)


func _on_pour_pressed(iid: String) -> void:
	var res: Dictionary = GameSession.shop_mgr.pour_ingredient(iid)
	if bool(res.get("exploded", false)):
		_status_banner = GameSession.loc.t("pot_exploded")
	else:
		_status_banner = ""
	GameSession.save_current_game()
	refresh_screen()


func _on_serve_pressed() -> void:
	var locale: String = GameSession.loc.get_locale()
	var res: Dictionary = GameSession.shop_mgr.serve_current_visitor()
	var r: Dictionary = res.get("resolution", {})
	_status_banner = "%s (+%d 🪙)" % [
		str(r.get("reply_" + locale, r.get("reply_ru", ""))),
		int(r.get("pay", 0)),
	]
	GameSession.save_current_game()
	refresh_screen()


func _on_refuse_pressed() -> void:
	var locale: String = GameSession.loc.get_locale()
	var res: Dictionary = GameSession.shop_mgr.refuse_current_visitor()
	var r: Dictionary = res.get("resolution", {})
	_status_banner = str(r.get("reply_" + locale, r.get("reply_ru", "")))
	GameSession.save_current_game()
	refresh_screen()
