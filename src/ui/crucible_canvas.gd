class_name CrucibleCanvas
extends Control
## Custom 2D procedural crucible visual node rendering animated alchemical liquid,
## property orbs, and reaction flash feedback without external bitmap dependencies.

var liquid_color: Color = Color("#38bdf8")
var property_colors: Array[Color] = []
var fill_ratio: float = 0.0
var flash_energy: float = 0.0
var _phase: float = 0.0


func _ready() -> void:
	custom_minimum_size = Vector2(220, 170)


func _process(delta: float) -> void:
	_phase += delta * 2.4
	if flash_energy > 0.0:
		flash_energy = maxf(0.0, flash_energy - delta * 2.2)
	queue_redraw()


func set_mixture_visual(colors: Array[Color], fill: float, trigger_flash: bool = false) -> void:
	property_colors = colors.duplicate()
	fill_ratio = clampf(fill, 0.0, 1.0)
	if property_colors.is_empty():
		liquid_color = Color("#334155")
	else:
		var r: float = 0.0
		var g: float = 0.0
		var b: float = 0.0
		for c in property_colors:
			r += c.r
			g += c.g
			b += c.b
		var cnt: float = float(property_colors.size())
		liquid_color = Color(r / cnt, g / cnt, b / cnt, 0.92)
	if trigger_flash:
		flash_energy = 1.0
	queue_redraw()


func _draw() -> void:
	var center: Vector2 = size * 0.5
	var radius: float = minf(size.x, size.y) * 0.36

	# Outer arcane ring
	draw_arc(
		center,
		radius + 16.0,
		0.0,
		TAU,
		48,
		Color(0.98, 0.75, 0.14, 0.22 + flash_energy * 0.5),
		2.0
	)

	# Flask neck & body
	var neck_rect: Rect2 = Rect2(center.x - 18.0, center.y - radius - 22.0, 36.0, 26.0)
	draw_rect(neck_rect, Color("#1e293b"), true)
	draw_rect(neck_rect, Color("#94a3b8"), false, 2.5)

	draw_circle(center, radius, Color("#0f172a"))

	if fill_ratio > 0.02:
		var liq_radius: float = radius - 5.0
		var glow_col: Color = liquid_color.lightened(flash_energy * 0.45)
		draw_circle(center + Vector2(0.0, (1.0 - fill_ratio) * 14.0), liq_radius * (0.45 + 0.50 * fill_ratio), glow_col)

		# Orbiting property motes
		for idx in range(property_colors.size()):
			var angle: float = _phase + float(idx) * (TAU / float(maxi(1, property_colors.size())))
			var orbit_r: float = liq_radius * 0.56
			var pos: Vector2 = center + Vector2(cos(angle), sin(angle) * 0.65) * orbit_r
			draw_circle(pos, 6.0, property_colors[idx].lightened(0.2))

	draw_arc(center, radius, 0.0, TAU, 48, Color("#cbd5e1"), 3.0)
