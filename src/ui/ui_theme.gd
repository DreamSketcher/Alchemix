class_name UITheme
extends RefCounted
## Shared mobile-friendly dark alchemical UI styling helpers for Godot 4.3+.

const COLOR_BG: Color = Color("#0e121e")
const COLOR_SURFACE: Color = Color("#171e31")
const COLOR_SURFACE_ALT: Color = Color("#1f2942")
const COLOR_BORDER: Color = Color("#334155")
const COLOR_ACCENT: Color = Color("#38bdf8")
const COLOR_GOLD: Color = Color("#fbbf24")
const COLOR_SUCCESS: Color = Color("#22c55e")
const COLOR_WARN: Color = Color("#f59e0b")
const COLOR_DANGER: Color = Color("#ef4444")
const COLOR_PURPLE: Color = Color("#c084fc")
const COLOR_TEXT: Color = Color("#f1f5f9")
const COLOR_MUTED: Color = Color("#94a3b8")


static func make_panel_style(
	bg: Color = COLOR_SURFACE,
	border: Color = COLOR_BORDER,
	radius: int = 14,
	padding: int = 14,
	border_width: int = 1
) -> StyleBoxFlat:
	var box: StyleBoxFlat = StyleBoxFlat.new()
	box.bg_color = bg
	box.border_color = border
	box.set_border_width_all(border_width)
	box.set_corner_radius_all(radius)
	box.content_margin_left = padding
	box.content_margin_right = padding
	box.content_margin_top = padding
	box.content_margin_bottom = padding
	return box


static func apply_button_style(
	btn: Button, bg: Color = COLOR_SURFACE_ALT, border: Color = COLOR_BORDER, min_h: int = 48
) -> void:
	btn.custom_minimum_size.y = min_h
	btn.add_theme_font_size_override("font_size", 18)
	btn.add_theme_color_override("font_color", COLOR_TEXT)
	btn.add_theme_stylebox_override("normal", make_panel_style(bg, border, 10, 10, 1))
	btn.add_theme_stylebox_override(
		"hover", make_panel_style(bg.lightened(0.10), COLOR_ACCENT, 10, 10, 1)
	)
	btn.add_theme_stylebox_override(
		"pressed", make_panel_style(bg.darkened(0.12), COLOR_GOLD, 10, 10, 2)
	)
	btn.add_theme_stylebox_override(
		"disabled", make_panel_style(COLOR_BG.lightened(0.04), COLOR_BORDER.darkened(0.3), 10, 10, 1)
	)


static func make_badge(text: String, accent: Color) -> PanelContainer:
	var panel: PanelContainer = PanelContainer.new()
	var bg: Color = Color(accent.r, accent.g, accent.b, 0.16)
	panel.add_theme_stylebox_override("panel", make_panel_style(bg, accent, 8, 7, 1))
	var lbl: Label = Label.new()
	lbl.text = text
	lbl.add_theme_font_size_override("font_size", 15)
	lbl.add_theme_color_override("font_color", accent.lightened(0.25))
	panel.add_child(lbl)
	return panel


static func make_section_title(text: String, size: int = 22, color: Color = COLOR_TEXT) -> Label:
	var lbl: Label = Label.new()
	lbl.text = text
	lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lbl.add_theme_font_size_override("font_size", size)
	lbl.add_theme_color_override("font_color", color)
	return lbl


static func make_body_label(text: String, size: int = 16, color: Color = COLOR_MUTED) -> Label:
	var lbl: Label = Label.new()
	lbl.text = text
	lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lbl.add_theme_font_size_override("font_size", size)
	lbl.add_theme_color_override("font_color", color)
	return lbl


static func status_color(status: String) -> Color:
	if status == "mastered":
		return COLOR_GOLD
	if status == "confirmed":
		return COLOR_SUCCESS
	if status == "observed":
		return COLOR_ACCENT
	return COLOR_MUTED
