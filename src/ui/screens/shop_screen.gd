extends Control
## Unified "Shady Apothecary" (`Лавка сомнительного алхимика`) v0.4 screen for Godot 4.3+:
## Compact 480x700-friendly layout, 5 experimental task constraints, Guild Assays,
## meaningful failure fines & Guild Strikes, and Night Workshop Upgrades.

var _show_grimoire: bool = false
var _show_bounties: bool = false
var _active_class_id: String = "bases"
var _status_banner: String = ""
var _fx_layer: Control = null
var _soft_glow: ImageTexture = null
var _breathe_tween: Tween = null


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	if GameSession.current_world.is_empty():
		var loaded: Dictionary = GameSession.load_saved_world()
		if not bool(loaded.get("ok", false)):
			GameSession.create_new_world(
				str(GameSession.catalogs.get("world_config", {}).get("default_seed", "48291"))
			)
	GameSession.shop_updated.connect(refresh_screen)
	GameSession.settings_updated.connect(func(_s: Dictionary) -> void: refresh_screen())
	_init_fx_layer()
	refresh_screen()


func refresh_screen() -> void:
	if _breathe_tween != null and is_instance_valid(_breathe_tween):
		_breathe_tween.kill()
		_breathe_tween = null
	for child in get_children():
		if child.name == "FxLayer":
			continue
		child.queue_free()

	var scroll: ScrollContainer = ScrollContainer.new()
	scroll.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(scroll)

	var margin: MarginContainer = MarginContainer.new()
	margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	margin.add_theme_constant_override("margin_left", 8)
	margin.add_theme_constant_override("margin_right", 8)
	margin.add_theme_constant_override("margin_top", 6)
	margin.add_theme_constant_override("margin_bottom", 16)
	scroll.add_child(margin)

	var vbox: VBoxContainer = VBoxContainer.new()
	vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vbox.add_theme_constant_override("separation", 8)
	margin.add_child(vbox)

	_build_quick_toolbar(vbox)

	if not _status_banner.is_empty():
		var b_card: PanelContainer = PanelContainer.new()
		b_card.add_theme_stylebox_override(
			"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 8, 8, 1)
		)
		b_card.add_child(UITheme.make_body_label(_status_banner, 13, UITheme.COLOR_TEXT))
		vbox.add_child(b_card)

	if _show_bounties:
		_build_bounties_panel(vbox)
	if _show_grimoire:
		_build_grimoire_panel(vbox)

	var phase: String = GameSession.shop_mgr.phase
	if phase == "day":
		_build_day_shop(vbox)
	elif phase == "night":
		_build_night_gazette_and_market(vbox)
	else:
		_build_ending_card(vbox, phase)


func _build_quick_toolbar(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var locale: String = GameSession.loc.get_locale()
	if not sm.city_event.is_empty():
		var ce_txt: String = "%s %s: %s" % [
			str(sm.city_event.get("icon", "🌍")),
			str(sm.city_event.get("name_" + locale, sm.city_event.get("name_ru", ""))),
			str(sm.city_event.get("desc_" + locale, sm.city_event.get("desc_ru", ""))),
		]
		vbox.add_child(UITheme.make_body_label(ce_txt, 12, UITheme.COLOR_GOLD))

	var row: HBoxContainer = HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)

	if sm.phase == "day" and not sm.forensic_case.is_empty():
		var f_btn: Button = Button.new()
		f_btn.text = GameSession.loc.t("btn_forensic_toggle")
		UITheme.apply_button_style(f_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 30)
		f_btn.pressed.connect(func() -> void:
			sm.perform_forensic_action("toggle")
			GameSession.save_current_game()
			refresh_screen()
		)
		row.add_child(f_btn)

	var bty_btn: Button = Button.new()
	bty_btn.text = GameSession.loc.t("btn_bounties", {"n": sm.daily_bounties.size()})
	UITheme.apply_button_style(bty_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_PURPLE, 30)
	bty_btn.pressed.connect(func() -> void:
		_show_bounties = not _show_bounties
		refresh_screen()
	)
	row.add_child(bty_btn)

	var grim_btn: Button = Button.new()
	grim_btn.text = GameSession.loc.t("btn_grimoire", {"n": sm.discovered_recipes.size()})
	UITheme.apply_button_style(grim_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 30)
	grim_btn.pressed.connect(func() -> void:
		_show_grimoire = not _show_grimoire
		refresh_screen()
	)
	row.add_child(grim_btn)
	vbox.add_child(row)


func _build_day_shop(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var locale: String = GameSession.loc.get_locale()
	var vis: Dictionary = sm.get_current_visitor()

	if sm.forensic_mode and not sm.forensic_case.is_empty():
		_build_forensic_card(vbox, sm.forensic_case, locale)
	elif not vis.is_empty():
		_build_visitor_card(vbox, vis, locale)

	_build_cauldron_card(vbox, locale)
	_build_bottle_shelf(vbox, {} if sm.forensic_mode else vis)


func _build_forensic_card(vbox: VBoxContainer, fc: Dictionary, locale: String) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var f_card: PanelContainer = PanelContainer.new()
	f_card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_ACCENT, 10, 10, 1)
	)
	var fv: VBoxContainer = VBoxContainer.new()
	fv.add_theme_constant_override("separation", 5)
	fv.add_child(
		UITheme.make_section_title(
			"🕵️ " + str(fc.get("title_" + locale, fc.get("title_ru", ""))), 16, UITheme.COLOR_ACCENT
		)
	)
	var meta_line: String = "🧪 %d · ⚡ %d · ⚗️ %d" % [
		int(fc.get("step_count", 2)),
		int(fc.get("instability", 0)),
		int(fc.get("reactions_count", 1)),
	]
	fv.add_child(UITheme.make_badge(meta_line, UITheme.COLOR_PURPLE))
	fv.add_child(
		UITheme.make_body_label(
			str(fc.get("scene_" + locale, fc.get("scene_ru", ""))), 13, UITheme.COLOR_TEXT
		)
	)
	fv.add_child(
		UITheme.make_body_label(
			"📌 " + str(fc.get("clue_" + locale, fc.get("clue_ru", ""))), 12, UITheme.COLOR_GOLD
		)
	)
	if bool(fc.get("extra_clue_revealed", false)):
		fv.add_child(
			UITheme.make_body_label(
				str(fc.get("extra_clue_" + locale, fc.get("extra_clue_ru", ""))),
				12,
				UITheme.COLOR_ACCENT
			)
		)
	elif sm.test_drops_left > 0:
		var cb: Button = Button.new()
		cb.text = GameSession.loc.t("btn_forensic_clue", {"n": sm.test_drops_left})
		UITheme.apply_button_style(cb, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 30)
		cb.pressed.connect(func() -> void:
			sm.perform_forensic_action("clue")
			GameSession.save_current_game()
			refresh_screen()
		)
		fv.add_child(cb)
	f_card.add_child(fv)
	vbox.add_child(f_card)


func _build_visitor_card(vbox: VBoxContainer, vis: Dictionary, locale: String) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var v_card: PanelContainer = PanelContainer.new()
	var v_border: Color = (
		UITheme.COLOR_DANGER if bool(vis.get("is_nemesis", false)) else UITheme.COLOR_GOLD
	)
	v_card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, v_border, 10, 10, 1)
	)
	var vv: VBoxContainer = VBoxContainer.new()
	vv.add_theme_constant_override("separation", 5)

	var vcur: int = mini(sm.visitor_idx + 1, sm.day_queue.size())
	var vtot: int = sm.day_queue.size()
	var vtitle: String = "%s %s (%d/%d)" % [
		str(vis.get("portrait", "🧪")),
		str(vis.get("name_" + locale, vis.get("name_ru", ""))),
		vcur,
		vtot,
	]
	vv.add_child(UITheme.make_section_title(vtitle, 16, UITheme.COLOR_GOLD))

	var task_badge: String = VisitorResolver.describe_task_badge(
		vis, GameSession.catalogs.get("ingredients_by_id", {}), locale
	)
	if not task_badge.is_empty():
		vv.add_child(UITheme.make_badge(task_badge, UITheme.COLOR_PURPLE))

	vv.add_child(
		UITheme.make_body_label(
			str(vis.get("quote_" + locale, vis.get("quote_ru", ""))), 14, UITheme.COLOR_TEXT
		)
	)
	vv.add_child(
		UITheme.make_body_label(
			"💡 " + str(vis.get("hint_" + locale, vis.get("hint_ru", ""))), 12, UITheme.COLOR_ACCENT
		)
	)
	v_card.add_child(vv)
	vbox.add_child(v_card)


func _build_cauldron_card(vbox: VBoxContainer, locale: String) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var c_card: PanelContainer = PanelContainer.new()
	c_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 6)

	var p_map: Dictionary = GameSession.catalogs.get("properties_by_id", {})
	var instab_lbl: String = "⚡ %d / %d" % [sm.pot_instability, sm.get_explosion_threshold()]
	cv.add_child(
		UITheme.make_badge(
			instab_lbl, UITheme.COLOR_DANGER if sm.pot_instability >= 2 else UITheme.COLOR_MUTED
		)
	)

	var desc: String = VisitorResolver.describe_potion_sensory(sm.pot_state.properties, p_map, locale)
	cv.add_child(UITheme.make_body_label(desc, 13, UITheme.COLOR_TEXT))

	var pflow: HFlowContainer = HFlowContainer.new()
	pflow.add_theme_constant_override("h_separation", 5)
	for pid in sm.pot_state.properties:
		var is_p2: bool = int(sm.pot_potency.get(pid, 1)) >= 2
		var p_txt: String = GameSession.loc.property_name(pid) + (" II" if is_p2 else "")
		pflow.add_child(
			UITheme.make_badge(p_txt, UITheme.COLOR_GOLD if is_p2 else UITheme.COLOR_ACCENT)
		)
	cv.add_child(pflow)

	if not sm.forensic_mode:
		var app_row: HBoxContainer = HBoxContainer.new()
		app_row.add_theme_constant_override("separation", 6)
		var conc_btn: Button = Button.new()
		conc_btn.text = GameSession.loc.t("btn_concentrate", {"n": sm.apparatus_left})
		conc_btn.disabled = (
			sm.apparatus_left <= 0
			or sm.pot_ingredients.is_empty()
			or sm.pot_instability + 1 >= sm.get_explosion_threshold()
		)
		UITheme.apply_button_style(conc_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 30)
		conc_btn.pressed.connect(func() -> void:
			sm.use_apparatus("concentrate")
			GameSession.save_current_game()
			refresh_screen()
		)
		app_row.add_child(conc_btn)
		var dist_btn: Button = Button.new()
		dist_btn.text = GameSession.loc.t("btn_distill", {"n": sm.apparatus_left})
		dist_btn.disabled = sm.apparatus_left <= 0 or sm.pot_state.properties.size() <= 1
		UITheme.apply_button_style(dist_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 30)
		dist_btn.pressed.connect(func() -> void:
			sm.use_apparatus("distill")
			GameSession.save_current_game()
			refresh_screen()
		)
		app_row.add_child(dist_btn)
		var vent_btn: Button = Button.new()
		vent_btn.text = GameSession.loc.t("btn_vent", {"n": sm.apparatus_left})
		vent_btn.disabled = sm.apparatus_left <= 0 or sm.pot_instability <= 0
		UITheme.apply_button_style(vent_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_ACCENT, 30)
		vent_btn.pressed.connect(func() -> void:
			sm.use_apparatus("vent")
			GameSession.save_current_game()
			refresh_screen()
		)
		app_row.add_child(vent_btn)
		cv.add_child(app_row)

	var matched_bounty: Dictionary = (
		{}
		if sm.forensic_mode
		else VisitorResolver.find_matching_bounty(
			sm.daily_bounties, sm.pot_state.properties, sm.pot_ingredients
		)
	)
	if not matched_bounty.is_empty():
		var b_btn: Button = Button.new()
		b_btn.text = GameSession.loc.t(
			"btn_bounty_turnin", {"pay": int(matched_bounty.get("reward_gold", 24))}
		)
		UITheme.apply_button_style(b_btn, Color("#581c87"), UITheme.COLOR_PURPLE, 38)
		b_btn.pressed.connect(func() -> void:
			sm.submit_guild_bounty()
			GameSession.save_current_game()
			GameSession.shop_updated.emit()
		)
		cv.add_child(b_btn)

	var act_row: HBoxContainer = HBoxContainer.new()
	act_row.add_theme_constant_override("separation", 6)

	var serve_btn: Button = Button.new()
	serve_btn.text = GameSession.loc.t("btn_serve")
	serve_btn.disabled = sm.pot_ingredients.is_empty()
	serve_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	UITheme.apply_button_style(serve_btn, Color("#15803d"), UITheme.COLOR_SUCCESS, 38)
	serve_btn.pressed.connect(_on_serve_pressed)
	act_row.add_child(serve_btn)

	var dump_btn: Button = Button.new()
	dump_btn.text = (
		GameSession.loc.t("btn_dump")
		if sm.forensic_mode
		else "%s · ♻️%d/3" % [GameSession.loc.t("btn_dump"), sm.slag_vat]
	)
	dump_btn.disabled = sm.pot_ingredients.is_empty()
	UITheme.apply_button_style(dump_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 38)
	dump_btn.pressed.connect(func() -> void:
		var dres: Dictionary = sm.dump_pot()
		var rec_ing: String = str(dres.get("recycled_ingredient", ""))
		if not rec_ing.is_empty():
			_status_banner = "♻️ +1 %s" % GameSession.loc.ingredient_name(rec_ing)
		GameSession.save_current_game()
		refresh_screen()
	)
	act_row.add_child(dump_btn)

	var ref_btn: Button = Button.new()
	ref_btn.text = GameSession.loc.t("btn_refuse")
	UITheme.apply_button_style(ref_btn, Color("#7f1d1d"), UITheme.COLOR_DANGER, 38)
	ref_btn.pressed.connect(_on_refuse_pressed)
	act_row.add_child(ref_btn)

	cv.add_child(act_row)
	c_card.add_child(cv)
	var breathe := create_tween().set_loops()
	breathe.tween_property(c_card, "self_modulate", Color(1.06, 0.97, 0.9, 1.0), 1.9)
	breathe.tween_property(c_card, "self_modulate", Color(1.0, 1.0, 1.0, 1.0), 1.9)
	_breathe_tween = breathe
	vbox.add_child(c_card)


func _build_bottle_shelf(vbox: VBoxContainer, vis: Dictionary) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var classes_list: Array = GameSession.catalogs.get("ingredient_classes_list", [])
	var by_class: Dictionary = GameSession.catalogs.get("ingredients_by_class", {})
	var banned: Array = vis.get("banned_ingredients", [])

	var hdr: HBoxContainer = HBoxContainer.new()
	hdr.add_theme_constant_override("separation", 6)
	var stitle: Label = UITheme.make_section_title(GameSession.loc.t("shelf_title"), 15, UITheme.COLOR_GOLD)
	stitle.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hdr.add_child(stitle)

	var all_btn: Button = Button.new()
	all_btn.text = "⊞ " + GameSession.loc.t("shelf_all_classes")
	UITheme.apply_button_style(
		all_btn,
		UITheme.COLOR_SURFACE_ALT,
		UITheme.COLOR_GOLD if _active_class_id == "all" else UITheme.COLOR_BORDER,
		28
	)
	all_btn.pressed.connect(func() -> void:
		_active_class_id = "bases" if _active_class_id == "all" else "all"
		refresh_screen()
	)
	hdr.add_child(all_btn)
	vbox.add_child(hdr)

	# Square Class Icon Matrix (each square displays its nested ingredient icons)
	var cls_flow: HFlowContainer = HFlowContainer.new()
	cls_flow.add_theme_constant_override("h_separation", 6)
	cls_flow.add_theme_constant_override("v_separation", 6)
	var cls_idx := 0
	for cls_def in classes_list:
		cls_flow.add_child(_make_class_square_tile(cls_def, by_class.get(str(cls_def.get("id", "")), []), sm, cls_idx * 0.05))
		cls_idx += 1
	vbox.add_child(cls_flow)

	for cls_def in classes_list:
		var cid: String = str(cls_def.get("id", ""))
		if _active_class_id != "all" and _active_class_id != cid:
			continue
		var items: Array = by_class.get(cid, [])
		if items.is_empty():
			continue
		var cls_col: Color = Color.from_string(str(cls_def.get("color", "#d4a445")), UITheme.COLOR_GOLD)
		vbox.add_child(
			UITheme.make_section_title(
				"%s %s (%d)" % [str(cls_def.get("icon", "⚗️")), GameSession.loc.ingredient_class_name(cid), items.size()],
				13,
				cls_col
			)
		)
		var ing_flow: HFlowContainer = HFlowContainer.new()
		ing_flow.add_theme_constant_override("h_separation", 6)
		ing_flow.add_theme_constant_override("v_separation", 6)
		var ing_idx := 0
		for ing in items:
			ing_flow.add_child(_make_ingredient_square_tile(ing, cls_def, cls_col, banned, sm, ing_idx * 0.04))
			ing_idx += 1
		vbox.add_child(ing_flow)


func _make_class_square_tile(cls_def: Dictionary, cls_items: Array, sm: ShopManager, delay := 0.0) -> Button:
	var cid: String = str(cls_def.get("id", ""))
	var cls_col: Color = Color.from_string(str(cls_def.get("color", "#d4a445")), UITheme.COLOR_GOLD)
	var is_active: bool = _active_class_id == cid
	var total_qty: int = 0
	var icons_arr: PackedStringArray = PackedStringArray()
	for idx in range(cls_items.size()):
		var item: Dictionary = cls_items[idx]
		total_qty += int(sm.stock_by_id.get(str(item.get("id", "")), 0))
		if idx < 6:
			icons_arr.append(str(item.get("icon", "•")))
	var mini_preview: String = "".join(icons_arr)
	if cls_items.size() > 6:
		mini_preview += "+%d" % (cls_items.size() - 6)

	var btn: Button = Button.new()
	btn.custom_minimum_size = Vector2(78, 78)
	btn.text = "%s %s\n%s\n%s" % [
		str(cls_def.get("icon", "⚗️")),
		"∞" if sm.forensic_mode else ("×%d" % total_qty),
		mini_preview,
		GameSession.loc.ingredient_class_short_name(cid),
	]
	btn.add_theme_font_size_override("font_size", 11)
	UITheme.apply_button_style(
		btn,
		UITheme.COLOR_SURFACE_ALT if is_active else UITheme.COLOR_SURFACE,
		cls_col if is_active else cls_col.darkened(0.45),
		78
	)
	btn.pressed.connect(func() -> void:
		_active_class_id = "all" if _active_class_id == cid else cid
		refresh_screen()
	)
	btn.pivot_offset = Vector2(39, 39)
	btn.modulate = Color(1, 1, 1, 0)
	btn.mouse_entered.connect(func() -> void: _tween_hover(btn, true))
	btn.mouse_exited.connect(func() -> void: _tween_hover(btn, false))
	var tw := create_tween()
	tw.tween_property(btn, "modulate:a", 1.0, 0.3).set_delay(delay)
	tw.parallel().tween_property(btn, "scale", Vector2.ONE, 0.3).from(Vector2(0.82, 0.82)).set_delay(delay)
	return btn


func _make_ingredient_square_tile(
	ing: Dictionary, cls_def: Dictionary, cls_col: Color, banned: Array, sm: ShopManager, delay := 0.0
) -> PanelContainer:
	var iid: String = str(ing.get("id", ""))
	var qty: int = int(sm.stock_by_id.get(iid, 0))
	var is_occ: bool = bool(ing.get("is_occult", false))
	var known_occ: bool = sm.revealed_occult.has(iid)
	var is_banned: bool = banned.has(iid)
	var border_c: Color = UITheme.COLOR_DANGER if is_banned else cls_col.darkened(0.2)

	var cell: PanelContainer = PanelContainer.new()
	cell.custom_minimum_size = Vector2(108, 108)
	cell.tooltip_text = GameSession.loc.ingredient_description(iid)
	cell.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, border_c, 8, 5, 1)
	)
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 3)

	var top_h: HBoxContainer = HBoxContainer.new()
	var tag_lbl: Label = UITheme.make_body_label(
		"%s%s" % [str(cls_def.get("icon", "•")), "🚫" if is_banned else ""], 11, cls_col
	)
	tag_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top_h.add_child(tag_lbl)
	top_h.add_child(
		UITheme.make_body_label("∞" if sm.forensic_mode else ("×%d" % qty), 11, UITheme.COLOR_GOLD)
	)
	cv.add_child(top_h)

	var pour_btn: Button = Button.new()
	pour_btn.text = "%s\n%s" % [str(ing.get("icon", "🧪")), GameSession.loc.ingredient_name(iid)]
	pour_btn.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	pour_btn.disabled = (not sm.forensic_mode and qty <= 0) or sm.pot_ingredients.size() >= 5
	pour_btn.size_flags_vertical = Control.SIZE_EXPAND_FILL
	UITheme.apply_button_style(pour_btn, UITheme.COLOR_SURFACE_ALT, cls_col.darkened(0.35), 54)
	pour_btn.pressed.connect(func() -> void: _on_pour_pressed(iid))
	cv.add_child(pour_btn)

	if is_occ and not known_occ and sm.test_drops_left > 0:
		var test_btn: Button = Button.new()
		test_btn.text = "🔍 Seed"
		UITheme.apply_button_style(test_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_PURPLE, 22)
		test_btn.pressed.connect(func() -> void:
			sm.test_occult_with_litmus(iid)
			GameSession.save_current_game()
			refresh_screen()
		)
		cv.add_child(test_btn)

	cell.add_child(cv)
	cell.pivot_offset = Vector2(54, 54)
	cell.modulate = Color(1, 1, 1, 0)
	cell.mouse_entered.connect(func() -> void: _tween_hover(cell, true))
	cell.mouse_exited.connect(func() -> void: _tween_hover(cell, false))
	var tw2 := create_tween()
	tw2.tween_property(cell, "modulate:a", 1.0, 0.3).set_delay(delay)
	tw2.parallel().tween_property(cell, "scale", Vector2.ONE, 0.3).from(Vector2(0.82, 0.82)).set_delay(delay)
	return cell


func _build_night_gazette_and_market(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var locale: String = GameSession.loc.get_locale()

	var n_card: PanelContainer = PanelContainer.new()
	n_card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE, UITheme.COLOR_GOLD, 10, 10, 1)
	)
	var nv: VBoxContainer = VBoxContainer.new()
	nv.add_theme_constant_override("separation", 6)
	nv.add_child(UITheme.make_section_title("📰 " + GameSession.loc.t("night_title"), 17, UITheme.COLOR_GOLD))
	for item in sm.today_news:
		nv.add_child(
			UITheme.make_body_label(
				str(item.get("news_" + locale, item.get("news_ru", ""))), 14, UITheme.COLOR_TEXT
			)
		)

	var bribe_btn: Button = Button.new()
	bribe_btn.text = GameSession.loc.t("btn_bribe")
	bribe_btn.disabled = sm.gold < 18 or sm.suspicion <= 0
	UITheme.apply_button_style(bribe_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_WARN, 38)
	bribe_btn.pressed.connect(func() -> void:
		sm.perform_night_action("bribe")
		GameSession.save_current_game()
		GameSession.shop_updated.emit()
	)
	nv.add_child(bribe_btn)

	if sm.strikes > 0:
		var st_btn: Button = Button.new()
		st_btn.text = GameSession.loc.t("btn_clear_strike")
		st_btn.disabled = sm.gold < 20
		UITheme.apply_button_style(st_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_DANGER, 38)
		st_btn.pressed.connect(func() -> void:
			sm.perform_night_action("clear_strike")
			GameSession.save_current_game()
			GameSession.shop_updated.emit()
		)
		nv.add_child(st_btn)

	var next_btn: Button = Button.new()
	next_btn.text = GameSession.loc.t("btn_next_day", {"rent": sm.get_daily_rent()})
	UITheme.apply_button_style(next_btn, Color("#15803d"), UITheme.COLOR_SUCCESS, 42)
	next_btn.pressed.connect(func() -> void:
		sm.pay_rent_and_start_next_day()
		_status_banner = ""
		GameSession.save_current_game()
		GameSession.shop_updated.emit()
	)
	nv.add_child(next_btn)
	n_card.add_child(nv)
	vbox.add_child(n_card)

	_build_night_upgrades_and_stock(vbox, locale)


func _build_night_upgrades_and_stock(vbox: VBoxContainer, locale: String) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var exp_title: String = (
		"🌙 Ночные вылазки подмастерья" if locale == "ru" else "🌙 Apprentice Night Expeditions"
	)
	vbox.add_child(UITheme.make_section_title(exp_title, 16, UITheme.COLOR_GOLD))
	var exp_row: HBoxContainer = HBoxContainer.new()
	exp_row.add_theme_constant_override("separation", 6)
	var exp_defs: Array = [
		{"id": "exp_marsh", "cost": 6, "ru": "🌿 Болота (6🪙)", "en": "🌿 Marsh (6🪙)"},
		{"id": "exp_mine", "cost": 9, "ru": "⛏️ Штольни (9🪙)", "en": "⛏️ Mine (9🪙)"},
		{"id": "exp_tail", "cost": 10, "ru": "🕵️ Слежка (10🪙)", "en": "🕵️ Tail (10🪙)"},
	]
	for ex in exp_defs:
		var eid: String = str(ex["id"])
		var ecost: int = int(ex["cost"])
		var eb: Button = Button.new()
		eb.text = "✓" if sm.expedition_done else str(ex[locale])
		eb.disabled = sm.expedition_done or sm.gold < ecost
		eb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		UITheme.apply_button_style(eb, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 34)
		eb.pressed.connect(func() -> void:
			sm.perform_night_action(eid)
			GameSession.save_current_game()
			GameSession.shop_updated.emit()
		)
		exp_row.add_child(eb)
	vbox.add_child(exp_row)

	vbox.add_child(UITheme.make_section_title(GameSession.loc.t("upgrades_title"), 16, UITheme.COLOR_PURPLE))
	var upgs: Array = GameSession.catalogs.get("balance", {}).get("shop", {}).get("upgrades", [])
	for u in upgs:
		var uid: String = str(u.get("id", ""))
		var owned: bool = sm.upgrades_owned.has(uid)
		var ucost: int = int(u.get("cost", 25))
		var urow: HBoxContainer = HBoxContainer.new()
		var ulbl: Label = UITheme.make_body_label(
			"%s %s" % [str(u.get("icon", "")), str(u.get("name_" + locale, u.get("name_ru", "")))],
			14,
			UITheme.COLOR_TEXT
		)
		ulbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		urow.add_child(ulbl)
		var ub: Button = Button.new()
		ub.text = "✓" if owned else ("%d 🪙" % ucost)
		ub.disabled = owned or sm.gold < ucost
		UITheme.apply_button_style(ub, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_PURPLE, 32)
		ub.pressed.connect(func() -> void:
			sm.buy_upgrade(uid)
			GameSession.save_current_game()
			GameSession.shop_updated.emit()
		)
		urow.add_child(ub)
		vbox.add_child(urow)

	vbox.add_child(UITheme.make_section_title(GameSession.loc.t("market_title"), 16))
	for ing in GameSession.catalogs.get("ingredients_list", []):
		var iid: String = str(ing.get("id", ""))
		var cost: int = int(ing.get("cost", 4))
		var qty: int = int(sm.stock_by_id.get(iid, 0))
		var m_row: HBoxContainer = HBoxContainer.new()
		var mlbl: Label = UITheme.make_body_label(
			"%s %s (×%d)" % [str(ing.get("icon", "•")), GameSession.loc.ingredient_name(iid), qty],
			14,
			UITheme.COLOR_TEXT
		)
		mlbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		m_row.add_child(mlbl)
		var buy_b: Button = Button.new()
		buy_b.text = "+1 (%d 🪙)" % cost
		buy_b.disabled = sm.gold < cost
		UITheme.apply_button_style(buy_b, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 32)
		buy_b.pressed.connect(func() -> void:
			sm.buy_night_stock(iid)
			GameSession.save_current_game()
			GameSession.shop_updated.emit()
		)
		m_row.add_child(buy_b)
		vbox.add_child(m_row)


func _build_bounties_panel(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var locale: String = GameSession.loc.get_locale()
	var card: PanelContainer = PanelContainer.new()
	card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_PURPLE, 8, 8, 1)
	)
	var gv: VBoxContainer = VBoxContainer.new()
	gv.add_theme_constant_override("separation", 4)
	var fac_line: String = "⚖️ %d · 🛡️ %d · 🗡️ %d" % [
		int(sm.factions.get("guild", 50)),
		int(sm.factions.get("watch", 50)),
		int(sm.factions.get("syndicate", 50)),
	]
	gv.add_child(UITheme.make_badge(fac_line, UITheme.COLOR_GOLD))
	var nem: Dictionary = sm.nemesis_state
	if not nem.is_empty():
		var clues: int = int(nem.get("clues_found", 0))
		gv.add_child(
			UITheme.make_body_label("🎭 Улики Фантома: %d/3" % clues, 13, UITheme.COLOR_ACCENT)
		)
		for idx in [1, 2, 3]:
			if clues >= idx:
				var c_txt: String = str(nem.get("clue_%d_%s" % [idx, locale], ""))
				gv.add_child(UITheme.make_body_label("✓ " + c_txt, 12, UITheme.COLOR_TEXT))
	for b in sm.daily_bounties:
		var mark: String = "✓ " if bool(b.get("completed", false)) else "⚗️ "
		var line: String = "%s%s (+%d 🪙)" % [
			mark,
			str(b.get("title_" + locale, b.get("title_ru", ""))),
			int(b.get("reward_gold", 22)),
		]
		gv.add_child(UITheme.make_body_label(line, 13, UITheme.COLOR_TEXT))
	card.add_child(gv)
	vbox.add_child(card)


func _build_grimoire_panel(vbox: VBoxContainer) -> void:
	var sm: ShopManager = GameSession.shop_mgr
	var g_card: PanelContainer = PanelContainer.new()
	g_card.add_theme_stylebox_override(
		"panel", UITheme.make_panel_style(UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_BORDER, 8, 8, 1)
	)
	var gv: VBoxContainer = VBoxContainer.new()
	gv.add_theme_constant_override("separation", 4)
	for rec in sm.discovered_recipes:
		var line: String = "%s + %s → %s" % [
			GameSession.loc.property_name(str(rec.get("input_property", ""))),
			GameSession.loc.ingredient_name(str(rec.get("reagent", ""))),
			GameSession.loc.property_name(str(rec.get("output_property", ""))),
		]
		gv.add_child(UITheme.make_body_label(line, 13, UITheme.COLOR_TEXT))
	g_card.add_child(gv)
	vbox.add_child(g_card)


func _build_ending_card(vbox: VBoxContainer, phase: String) -> void:
	var card: PanelContainer = PanelContainer.new()
	card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var cv: VBoxContainer = VBoxContainer.new()
	cv.add_theme_constant_override("separation", 8)

	var tkey: String = "victory_title"
	var dkey: String = "victory_desc"
	if phase == "victory_detective":
		tkey = "victory_detective_title"
		dkey = "victory_detective_desc"
	elif phase == "defeat_arrest":
		tkey = "defeat_arrest_title"
		dkey = "defeat_arrest_desc"
	elif phase == "defeat_debt":
		tkey = "defeat_debt_title"
		dkey = "defeat_debt_desc"
	elif phase == "defeat_reputation":
		tkey = "defeat_rep_title"
		dkey = "defeat_rep_desc"

	cv.add_child(UITheme.make_section_title(GameSession.loc.t(tkey), 20, UITheme.COLOR_GOLD))
	cv.add_child(UITheme.make_body_label(GameSession.loc.t(dkey), 15, UITheme.COLOR_TEXT))

	if phase == "victory" or phase == "victory_detective":
		var end_btn: Button = Button.new()
		end_btn.text = GameSession.loc.t("btn_endless")
		UITheme.apply_button_style(end_btn, Color("#1d4ed8"), UITheme.COLOR_ACCENT, 42)
		end_btn.pressed.connect(func() -> void:
			GameSession.shop_mgr.continue_endless_after_victory()
			GameSession.save_current_game()
			GameSession.shop_updated.emit()
		)
		cv.add_child(end_btn)

	var rst_btn: Button = Button.new()
	rst_btn.text = GameSession.loc.t("btn_restart")
	UITheme.apply_button_style(rst_btn, UITheme.COLOR_SURFACE_ALT, UITheme.COLOR_GOLD, 42)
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
		_status_banner = GameSession.loc.t(
			"pot_exploded", {"sus": int(res.get("suspicion_added", 14))}
		)
	else:
		_status_banner = ""
	GameSession.save_current_game()
	GameSession.shop_updated.emit()
	var pcol := Color(1.0, 0.8, 0.3, 1.0)
	if bool(res.get("exploded", false)):
		pcol = Color(1.0, 0.35, 0.3, 1.0)
	_flash_screen(pcol)


func _on_serve_pressed() -> void:
	var sm: ShopManager = GameSession.shop_mgr
	if sm.forensic_mode:
		var fres: Dictionary = sm.perform_forensic_action("submit")
		if bool(fres.get("solved", false)):
			_status_banner = "🕵️ +%d 🪙" % int(fres.get("pay", 0))
		else:
			_status_banner = str(fres.get("eval", {}).get("diff_" + GameSession.loc.get_locale(), ""))
		GameSession.save_current_game()
		GameSession.shop_updated.emit()
		return

	var locale: String = GameSession.loc.get_locale()
	var res: Dictionary = sm.serve_current_visitor()
	var r: Dictionary = res.get("resolution", {})
	var fine: int = int(r.get("fine_paid", 0))
	if fine > 0:
		_status_banner = "%s (-%d 🪙, +1 ☠)" % [
			str(r.get("reply_" + locale, r.get("reply_ru", ""))),
			fine,
		]
	else:
		_status_banner = "%s (+%d 🪙)" % [
			str(r.get("reply_" + locale, r.get("reply_ru", ""))),
			int(r.get("pay", 0)),
		]
	GameSession.save_current_game()
	GameSession.shop_updated.emit()


func _on_refuse_pressed() -> void:
	var locale: String = GameSession.loc.get_locale()
	var res: Dictionary = GameSession.shop_mgr.refuse_current_visitor()
	var r: Dictionary = res.get("resolution", {})
	_status_banner = str(r.get("reply_" + locale, r.get("reply_ru", "")))
	GameSession.save_current_game()
	GameSession.shop_updated.emit()


# ---------------------------------------------------------------------------
# Alpha visual FX (Godot 4.3+ native): ambient embers + dust, entrance motion,
# hover lift, cauldron "breathing" and a warm pour-flash behind the UI.
# ---------------------------------------------------------------------------


func _init_fx_layer() -> void:
	if _soft_glow == null:
		_soft_glow = _make_soft_glow_texture()
	_fx_layer = Control.new()
	_fx_layer.name = "FxLayer"
	_fx_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_fx_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(_fx_layer)
	_fx_layer.add_child(_spawn_particles(true))
	_fx_layer.add_child(_spawn_particles(false))


func _make_soft_glow_texture() -> ImageTexture:
	var sz: int = 64
	var img := Image.create(sz, sz, false, Image.FORMAT_RGBA8)
	for y in range(sz):
		for x in range(sz):
			var d: float = Vector2(x - sz / 2, y - sz / 2).length() / (sz / 2.0)
			var a: float = 1.0 - d
			if a < 0.0:
				a = 0.0
			elif a > 1.0:
				a = 1.0
			a = a * a
			img.set_pixel(x, y, Color(1.0, 1.0, 1.0, a))
	var tex := ImageTexture.new()
	tex.create_from_image(img)
	return tex


func _spawn_particles(p_warm: bool) -> GPUParticles2D:
	var p := GPUParticles2D.new()
	p.texture = _soft_glow
	p.amount = 46 if p_warm else 64
	p.lifetime = 6.0
	p.emitting = true
	p.z_index = -1
	var mat := ParticleProcessMaterial.new()
	mat.direction = Vector3(0.0, -1.0, 0.0)
	mat.spread = 42.0
	mat.initial_velocity_min = (14.0 if p_warm else 6.0)
	mat.initial_velocity_max = (42.0 if p_warm else 16.0)
	mat.gravity = Vector3(0.0, -9.0 if p_warm else -3.0, 0.0)
	mat.scale_min = (0.12 if p_warm else 0.05)
	mat.scale_max = (0.42 if p_warm else 0.18)
	mat.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	mat.emission_box_extents = Vector3(size.x * 0.5 if size.x > 0.0 else 480.0, 6.0, 1.0)
	var grad := Gradient.new()
	if p_warm:
		grad.add_point(0.0, Color(1.0, 0.78, 0.32, 0.0))
		grad.add_point(0.22, Color(1.0, 0.7, 0.24, 0.85))
		grad.add_point(1.0, Color(1.0, 0.45, 0.12, 0.0))
	else:
		grad.add_point(0.0, Color(1.0, 0.95, 0.82, 0.0))
		grad.add_point(0.32, Color(1.0, 0.95, 0.82, 0.5))
		grad.add_point(1.0, Color(1.0, 0.95, 0.82, 0.0))
	var grad_tex := GradientTexture1D.new()
	grad_tex.gradient = grad
	mat.color_ramp = grad_tex
	p.process_material = mat
	var h := size.y if size.y > 0.0 else 720.0
	p.position = Vector2(size.x * 0.5 if size.x > 0.0 else 400.0, h)
	return p


func _tween_hover(nd: Control, on: bool) -> void:
	var tw := create_tween()
	tw.tween_property(nd, "scale", (Vector2(1.06, 1.06) if on else Vector2.ONE), 0.14)


func _flash_screen(col: Color) -> void:
	if _fx_layer == null:
		return
	_fx_layer.modulate = col
	var tw := create_tween()
	tw.tween_property(_fx_layer, "modulate", Color(1.0, 1.0, 1.0, 1.0), 0.45)
