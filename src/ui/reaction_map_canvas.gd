class_name ReactionMapCanvas
extends Control
## Custom 2D visual node-link canvas rendering discovered properties as category-colored
## nodes and discovered reaction rules as directed edges.

var _nodes: Array = []
var _edges: Array = []
var _props_by_id: Dictionary = {}
var _loc: LocalizationService = null


func set_graph_data(
	graph: Dictionary, props_by_id: Dictionary, loc_service: LocalizationService
) -> void:
	_nodes = graph.get("nodes", [])
	_edges = graph.get("edges", [])
	_props_by_id = props_by_id
	_loc = loc_service
	queue_redraw()


func _draw() -> void:
	var rect_sz: Vector2 = size
	draw_rect(Rect2(Vector2.ZERO, rect_sz), Color("#0b1020"), true)
	if _nodes.is_empty():
		return

	var center: Vector2 = rect_sz * 0.5
	var radius: float = minf(rect_sz.x, rect_sz.y) * 0.37
	var pos_by_id: Dictionary = {}
	var total: int = _nodes.size()
	for i in range(total):
		var angle: float = (TAU * float(i) / float(maxi(1, total))) - PI * 0.5
		var nid: String = str(_nodes[i])
		pos_by_id[nid] = center + Vector2(cos(angle), sin(angle)) * radius

	# Draw directed edges
	for edge in _edges:
		var src: String = str(edge.get("source", ""))
		var dst: String = str(edge.get("target", ""))
		if not pos_by_id.has(src) or not pos_by_id.has(dst):
			continue
		var p1: Vector2 = pos_by_id[src]
		var p2: Vector2 = pos_by_id[dst]
		var cat: String = str(edge.get("category", "standard"))
		var col: Color = _edge_color(cat)
		draw_line(p1, p2, Color(col.r, col.g, col.b, 0.72), 2.5, true)
		# Arrowhead near target
		var dir: Vector2 = (p2 - p1).normalized()
		var tip: Vector2 = p2 - dir * 18.0
		var perp: Vector2 = Vector2(-dir.y, dir.x)
		var pts: PackedVector2Array = PackedVector2Array(
			[tip, tip - dir * 9.0 + perp * 5.0, tip - dir * 9.0 - perp * 5.0]
		)
		draw_colored_polygon(pts, col)

	# Draw property nodes
	var font: Font = ThemeDB.fallback_font
	for nid_raw in _nodes:
		var nid: String = str(nid_raw)
		var pos: Vector2 = pos_by_id[nid]
		var p_meta: Dictionary = _props_by_id.get(nid, {})
		var ncol: Color = Color(str(p_meta.get("color", "#38bdf8")))
		draw_circle(pos, 15.0, Color("#111827"))
		draw_arc(pos, 15.0, 0.0, TAU, 28, ncol, 2.5, true)
		var sym: String = str(p_meta.get("symbol", "•"))
		draw_string(
			font, pos + Vector2(-6.0, 5.0), sym, HORIZONTAL_ALIGNMENT_CENTER, -1, 14, ncol
		)
		var label_txt: String = _loc.property_name(nid) if _loc != null else nid
		draw_string(
			font,
			pos + Vector2(-42.0, 29.0),
			label_txt,
			HORIZONTAL_ALIGNMENT_CENTER,
			84.0,
			12,
			UITheme.COLOR_TEXT
		)


func _edge_color(cat: String) -> Color:
	if cat == "order":
		return UITheme.COLOR_WARN
	if cat == "catalyst":
		return UITheme.COLOR_PURPLE
	if cat == "multistage":
		return UITheme.COLOR_GOLD
	return UITheme.COLOR_ACCENT
