extends Control
## WorldInfo screen: Displays Seed passport, versioning, World Hash, research metrics,
## and non-spoiling CombinationSolver reachability verification.

signal navigate_requested(screen_id: String)


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	GameSession.world_ready.connect(func(_w: Dictionary) -> void: refresh_screen())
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
	vbox.add_theme_constant_override("separation", 14)
	margin.add_child(vbox)

	var world: Dictionary = GameSession.current_world
	if world.is_empty():
		return

	# Metadata card
	var meta_card: PanelContainer = PanelContainer.new()
	meta_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var mv: VBoxContainer = VBoxContainer.new()
	mv.add_theme_constant_override("separation", 8)
	mv.add_child(UITheme.make_section_title(GameSession.loc.t("world_title"), 22, UITheme.COLOR_GOLD))
	mv.add_child(
		UITheme.make_body_label("%s: %s" % [GameSession.loc.t("world_seed"), str(world.get("seed", ""))], 16, UITheme.COLOR_TEXT)
	)
	mv.add_child(
		UITheme.make_body_label("%s: %s" % [GameSession.loc.t("world_norm_seed"), str(world.get("normalized_seed", ""))], 15)
	)
	mv.add_child(
		UITheme.make_body_label("%s: %s" % [GameSession.loc.t("world_gen_ver"), str(world.get("generator_version", ""))], 15)
	)
	mv.add_child(
		UITheme.make_body_label("%s: %s" % [GameSession.loc.t("world_rule_ver"), str(world.get("ruleset_version", ""))], 15)
	)
	mv.add_child(
		UITheme.make_body_label(
			"%s:\n%s" % [GameSession.loc.t("world_hash"), str(world.get("world_hash", ""))],
			14,
			UITheme.COLOR_ACCENT
		)
	)
	meta_card.add_child(mv)
	vbox.add_child(meta_card)

	# Research Progress card
	var prog: Dictionary = GameSession.research_mgr.get_progress_summary()
	var status_counts: Dictionary = GameSession.discovery_mgr.get_counts_by_status()
	var prog_card: PanelContainer = PanelContainer.new()
	prog_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var pv: VBoxContainer = VBoxContainer.new()
	pv.add_theme_constant_override("separation", 8)
	pv.add_child(UITheme.make_section_title(GameSession.loc.t("world_progress"), 20))
	pv.add_child(
		UITheme.make_body_label(
			"Properties: %d / %d (%.0f%%)" % [
				int(prog["discovered_count"]),
				int(prog["total_count"]),
				float(prog["completion_ratio"]) * 100.0,
			],
			16,
			UITheme.COLOR_TEXT
		)
	)
	pv.add_child(
		UITheme.make_body_label(
			"Observed: %d • Confirmed: %d • Mastered: %d" % [
				int(status_counts.get("observed", 0)),
				int(status_counts.get("confirmed", 0)),
				int(status_counts.get("mastered", 0)),
			],
			16,
			UITheme.COLOR_SUCCESS
		)
	)
	prog_card.add_child(pv)
	vbox.add_child(prog_card)

	# Solver Verification card (no recipe spoilers!)
	var complexity: Dictionary = GameSession.solver.evaluate_world_complexity(
		world,
		GameSession.catalogs.get("properties_by_id", {}),
		GameSession.catalogs.get("ingredients_by_id", {}),
		GameSession.catalogs.get("base_ingredient_ids", []),
		GameSession.catalogs.get("all_ingredient_ids", []),
		{"max_depth": 3, "max_states": 3500}
	)
	var solv_card: PanelContainer = PanelContainer.new()
	solv_card.add_theme_stylebox_override("panel", UITheme.make_panel_style())
	var sv: VBoxContainer = VBoxContainer.new()
	sv.add_theme_constant_override("separation", 6)
	sv.add_child(UITheme.make_section_title(GameSession.loc.t("world_solver_check"), 19, UITheme.COLOR_PURPLE))
	var solv_tpl: String = (
		"Reachable Properties (≤3 steps): %d / %d\nUnique Mixture States: %d\n"
		+ "Avg Synthesis Depth: %.2f\nCampaign Orders Solved: %d / %d"
	)
	sv.add_child(
		UITheme.make_body_label(
			solv_tpl
			% [
				int(complexity["reachable_properties_count"]),
				int(prog["total_count"]),
				int(complexity["unique_states_count"]),
				float(complexity["average_discovery_depth"]),
				GameSession.puzzle_mgr.get_solved_count(),
				GameSession.puzzle_mgr.get_total_count(),
			],
			15
		)
	)
	solv_card.add_child(sv)
	vbox.add_child(solv_card)
