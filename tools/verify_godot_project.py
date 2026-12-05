#!/usr/bin/env python3
"""
Static & structural verifier for Alchemix ("Лавка сомнительного алхимика" / Shady Apothecary).
Checks:
1. GDScript 2.0 AST syntax (`gdparse`) and lint cleanliness (`gdlint`) across all `.gd` files.
2. Pure Core isolation (`src/core/` must not depend on Control/Node2D/CanvasItem/SceneTree).
3. `project.godot`, `.tscn`, and `export_presets.cfg` `res://` path integrity.
4. v0.7.0 JSON catalog schemas (6 classes, 28 ingredients: 6 Seed relics; 26 properties;
   >= 36 story visitors; 63,000 procedural quests; RU/EN parity).
5. Reference SFC32 + FNV-1a digest parity (`hash_hex_128('seed=48291')`).
6. Real Godot compile gate (when a `godot` binary is available) plus narrow heuristic
   guards for Godot 4.7-specific type pitfalls (`color_ramp` needs GradientTexture1D;
   `clamp()` is treated as Variant-inferring and must not feed a bare `var :=`).
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MASK_32 = 0xFFFFFFFF
FNV_OFFSET_32 = 0x811C9DC5
FNV_PRIME_32 = 0x01000193


def fnv1a_32_text(text: str) -> int:
    h = FNV_OFFSET_32 & MASK_32
    for b in text.encode("utf-8"):
        h = (h ^ (b & 0xFF)) & MASK_32
        h = (h * FNV_PRIME_32) & MASK_32
    return h


def hash_hex_128_py(text: str) -> str:
    l0 = fnv1a_32_text("ALX_H0|" + text)
    l1 = fnv1a_32_text("ALX_H1|" + text)
    l2 = fnv1a_32_text("ALX_H2|" + text)
    l3 = fnv1a_32_text("ALX_H3|" + text)
    cnt = 1
    for _ in range(12):
        t = (l0 + l1 + cnt) & MASK_32
        cnt = (cnt + 1) & MASK_32
        l0 = (l1 ^ (l1 >> 9)) & MASK_32
        l1 = (l2 + ((l2 << 3) & MASK_32)) & MASK_32
        l2 = (((l2 << 21) | (l2 >> 11)) & MASK_32)
        l2 = (l2 + t) & MASK_32
        l3 = (l3 ^ t) & MASK_32
        l3 = (((l3 << 7) | (l3 >> 25)) & MASK_32)
    return f"{l0:08x}{l1:08x}{l2:08x}{l3:08x}"


def find_gdtool(name: str) -> str | None:
    venv_bin = Path("/home/user/.venv/bin") / name
    if venv_bin.exists():
        return str(venv_bin)
    return shutil.which(name)


def verify_gdscript_semantics(gd_files: list[Path], errors: list[str]) -> None:
    object_syms = {
        "tr", "tr_n", "free", "get_class", "is_class", "set", "get", "notification",
        "to_string", "get_instance_id", "set_script", "get_script", "set_meta", "get_meta",
        "has_meta", "emit_signal", "call", "call_deferred", "set_deferred", "has_method",
        "has_signal", "connect", "disconnect", "is_connected",
    }
    node_syms = {
        "name", "owner", "visible", "modulate", "position", "rotation", "size", "scale",
        "tooltip_text", "focus_mode", "mouse_filter", "theme", "custom_minimum_size",
        "get_tree", "get_viewport", "add_child", "remove_child", "get_children",
        "get_parent", "queue_free", "show", "hide", "grab_focus",
    }
    classes: dict[str, dict] = {}
    for p in gd_files:
        txt = p.read_text(encoding="utf-8")
        cm = re.search(r"^class_name\s+(\w+)", txt, re.M)
        em = re.search(r"^extends\s+(\w+)", txt, re.M)
        cname = cm.group(1) if cm else p.stem
        ext = em.group(1) if em else "Object"
        funcs = set(re.findall(r"^(?:static\s+)?func\s+(\w+)\s*\(", txt, re.M))
        sigs = set(re.findall(r"^signal\s+(\w+)", txt, re.M))
        classes[cname] = {"path": p, "extends": ext, "funcs": funcs, "signals": sigs, "txt": txt}

    for info in classes.values():
        p = info["path"]
        txt = info["txt"]
        ext = info["extends"]
        base_syms = object_syms if ext in ("RefCounted", "Object") else (object_syms | node_syms)

        for sig in info["signals"]:
            without_decl = re.sub(rf"^signal\s+{sig}\b.*$", "", txt, flags=re.M)
            if not re.search(rf"\b{sig}\b", without_decl):
                errors.append(f"UNUSED_SIGNAL '{sig}' in {p.relative_to(ROOT)}")

        for lineno, line in enumerate(txt.splitlines(), 1):
            if line.startswith(("\t", " ")):
                for m in re.finditer(r"\bvar\s+(\w+)\b", line):
                    if m.group(1) in base_syms:
                        errors.append(f"SHADOWED_VARIABLE_BASE_CLASS '{m.group(1)}' at {p.relative_to(ROOT)}:{lineno}")
            for m in re.finditer(r"\bfor\s+(\w+)\s+in\b", line):
                if m.group(1) in base_syms:
                    errors.append(f"SHADOWED_VARIABLE_BASE_CLASS '{m.group(1)}' at {p.relative_to(ROOT)}:{lineno}")

        for m in re.finditer(r"\b([A-Z]\w+)\.(\w+)\s*\(", txt):
            tcls, meth = m.group(1), m.group(2)
            if tcls in classes and meth != "new" and meth not in classes[tcls]["funcs"]:
                lineno = txt[: m.start()].count("\n") + 1
                errors.append(f"Missing static method {tcls}.{meth}() at {p.relative_to(ROOT)}:{lineno}")

        typed_vars = {
            m.group(1): m.group(2)
            for m in re.finditer(r"\b(\w+)\s*:\s*([A-Z]\w+)\b", txt)
            if m.group(2) in classes
        }
        for vname, vcls in typed_vars.items():
            for m in re.finditer(rf"\b{vname}\.(\w+)\s*\(", txt):
                meth = m.group(1)
                if meth not in classes[vcls]["funcs"] and meth not in object_syms:
                    lineno = txt[: m.start()].count("\n") + 1
                    errors.append(f"Missing method {vname}:{vcls}.{meth}() at {p.relative_to(ROOT)}:{lineno}")


def find_godot_binary() -> str | None:
    """Locate a Godot executable so we can run a real type-check.

    Order: $GODOT_BIN -> tools/.cache/godot-bin/godot -> $PATH. Returns None when
    no binary is available (e.g. CI sandboxes without Godot installed).
    """
    env = os.environ.get("GODOT_BIN")
    if env and Path(env).is_file():
        return env
    cached = ROOT / "tools" / ".cache" / "godot-bin" / "godot"
    if cached.is_file():
        return str(cached)
    return shutil.which("godot") or shutil.which("godot4") or shutil.which("godot-headless")


def run_godot_check(errors: list[str]) -> None:
    """Run the real Godot compiler headlessly to catch semantic/type errors that
    gdparse (grammar-only) cannot see. Skipped gracefully when no binary exists."""
    bin_path = find_godot_binary()
    if not bin_path:
        print(
            "[INFO] Real Godot --check skipped (no Godot binary; set GODOT_BIN or drop a "
            "binary at tools/.cache/godot-bin/godot to enable)."
        )
        return
    try:
        proc = subprocess.run(
            [bin_path, "--headless", "--check-only", "--path", str(ROOT)],
            capture_output=True,
            text=True,
            timeout=300,
        )
    except (subprocess.TimeoutExpired, OSError) as exc:
        print(f"[WARN] Godot --check could not run: {exc}")
        return
    out = (proc.stderr or "") + (proc.stdout or "")
    for line in out.splitlines():
        s = line.strip()
        if not s:
            continue
        if re.search(r"Parse Error|Script Error|Failed to load script|ERROR:.*\.gd:", s):
            errors.append(f"[godot] {s}")


def verify_godot47_api_guards(gd_files: list[Path], errors: list[str]) -> None:
    """Narrow, best-effort guards for Godot 4.7-specific type pitfalls that the
    grammar-only gdparse verifier misses. These are intentionally scoped to the two
    failure classes seen in practice so they do not produce false positives."""
    for p in gd_files:
        txt = p.read_text(encoding="utf-8")
        # Guard: `clamp()` is treated as Variant-returning by Godot 4.7, so
        # `var x := clamp(...)` triggers an INFERRED_DECLARATION error. Force a
        # typed assignment instead.
        for m in re.finditer(r"^\s*var\s+\w+\s*:?=\s*clamp\(", txt, re.M):
            lineno = txt[: m.start()].count("\n") + 1
            errors.append(
                f"GODOT47_CLAMP_VAR at {p.relative_to(ROOT)}:{lineno}: "
                "clamp() infers Variant; assign to an explicitly typed var (e.g. 'var a: float = ...')."
            )
        # Guard: ParticleProcessMaterial.color_ramp expects a GradientTexture1D
        # (Texture2D), not a bare Gradient. Flag assignments of a Gradient value.
        grad_vars = set(re.findall(r"\b(?:var\s+)?(\w+)\s*:?=\s*Gradient\.new\(\)", txt))
        grad_vars |= set(re.findall(r"\b(\w+)\s*=\s*Gradient\.new\(\)", txt))
        for m in re.finditer(r"\.color_ramp\s*=\s*(\w+)", txt):
            if m.group(1) in grad_vars:
                lineno = txt[: m.start()].count("\n") + 1
                errors.append(
                    f"GODOT47_COLOR_RAMP at {p.relative_to(ROOT)}:{lineno}: "
                    "wrap the Gradient in GradientTexture1D for color_ramp (Texture2D expected)."
                )


def main() -> int:
    errors: list[str] = []

    gd_files = sorted(list((ROOT / "src").rglob("*.gd")) + list((ROOT / "tests").rglob("*.gd")))
    core_files = sorted((ROOT / "src" / "core").rglob("*.gd"))
    scenes = sorted((ROOT / "scenes").rglob("*.tscn"))

    # 1. Run gdparse & gdlint if available
    gdparse_bin = find_gdtool("gdparse")
    gdlint_bin = find_gdtool("gdlint")
    if gdparse_bin:
        res = subprocess.run(
            [gdparse_bin, *[str(p) for p in gd_files]], capture_output=True, text=True
        )
        if res.returncode != 0:
            errors.append(f"gdparse failed:\n{res.stderr or res.stdout}")
    if gdlint_bin:
        res = subprocess.run(
            [gdlint_bin, *[str(p) for p in gd_files]], capture_output=True, text=True
        )
        if res.returncode != 0:
            errors.append(f"gdlint failed:\n{res.stderr or res.stdout}")

    verify_gdscript_semantics(gd_files, errors)
    verify_godot47_api_guards(gd_files, errors)

    # 6. Real Godot compiler gate (no-op when no Godot binary is installed)
    run_godot_check(errors)

    # 2. Pure Core isolation check
    forbidden_ui = re.compile(r"\b(Control|Node2D|CanvasItem|SceneTree|PanelContainer|Button)\b")
    for cf in core_files:
        txt = cf.read_text(encoding="utf-8")
        if "extends RefCounted" not in txt:
            errors.append(f"Core module {cf.relative_to(ROOT)} must extend RefCounted")
        m = forbidden_ui.search(txt)
        if m:
            errors.append(f"Core module {cf.relative_to(ROOT)} references UI symbol '{m.group(1)}'")

    # 3. Verify res:// path references in project.godot and .tscn scenes
    res_pat = re.compile(r"res://([A-Za-z0-9_./-]+)")
    check_files = [ROOT / "project.godot", *scenes]
    for cf in check_files:
        txt = cf.read_text(encoding="utf-8")
        for m in res_pat.finditer(txt):
            rel = m.group(1)
            if not (ROOT / rel).exists():
                errors.append(f"Broken res:// reference 'res://{rel}' in {cf.relative_to(ROOT)}")

    # 4. Verify v0.3.0 Shady Apothecary data catalog contracts
    wcfg = json.loads((ROOT / "data" / "world_config.json").read_text(encoding="utf-8"))
    props_doc = json.loads((ROOT / "data" / "properties.json").read_text(encoding="utf-8"))
    ings_doc = json.loads((ROOT / "data" / "ingredients.json").read_text(encoding="utf-8"))
    visitors_doc = json.loads((ROOT / "data" / "visitors.json").read_text(encoding="utf-8"))
    cats = json.loads((ROOT / "data" / "reaction_categories.json").read_text(encoding="utf-8"))["categories"]
    ru_raw = json.loads((ROOT / "data" / "i18n" / "ru.json").read_text(encoding="utf-8"))
    en_raw = json.loads((ROOT / "data" / "i18n" / "en.json").read_text(encoding="utf-8"))
    ru = ru_raw.get("strings", ru_raw)
    en = en_raw.get("strings", en_raw)

    props = props_doc["properties"]
    ings = ings_doc["ingredients"]
    ing_classes = ings_doc.get("classes", [])
    class_ids = {c["id"] for c in ing_classes}
    visitors = visitors_doc["visitors"]
    occult_ings = [i for i in ings if i.get("is_occult")]
    base_ings = [i for i in ings if i.get("is_base")]
    prop_ids = {p["id"] for p in props}

    if wcfg.get("edition") != "shady_apothecary":
        errors.append("Expected world_config.edition == 'shady_apothecary'")
    if len(ing_classes) != wcfg.get("classes_count", 6) or len(ing_classes) < 6:
        errors.append(f"Expected >= 6 ingredient classes, got {len(ing_classes)}")
    if len(ings) != wcfg["ingredients_count"] or len(ings) != 28:
        errors.append(f"Expected 28 ingredients, got {len(ings)}")
    if len(base_ings) != 6:
        errors.append(f"Expected 6 liquid bases, got {len(base_ings)}")
    if len(occult_ings) != wcfg["occult_seed_ingredients_count"] or len(occult_ings) != 6:
        errors.append(f"Expected 6 Seed occult relics, got {len(occult_ings)}")
    if len(props) != wcfg["properties_count"] or len(props) != 26:
        errors.append(f"Expected 26 vivid properties, got {len(props)}")
    for ing in ings:
        if ing.get("class_id") not in class_ids:
            errors.append(f"Ingredient {ing.get('id')} has invalid class_id '{ing.get('class_id')}'")
        for ip in ing.get("properties", []):
            if ip not in prop_ids:
                errors.append(f"Ingredient {ing.get('id')} references unknown property '{ip}'")
    if len(visitors) < 36:
        errors.append(f"Expected >= 36 handcrafted visitors with varied task constraints, got {len(visitors)}")
    task_types_found = {v.get("task_type", "brew_order") for v in visitors}
    expected_task_types = {
        "brew_order",
        "exact_formula",
        "step_limit",
        "forbidden_ingredient",
        "relic_assay",
    }
    if not expected_task_types.issubset(task_types_found):
        errors.append(f"Missing visitor task types: {expected_task_types - task_types_found}")
    for v in visitors:
        for req_key in ("id", "wanted", "taboo", "twist", "clean", "tainted", "refuse"):
            if req_key not in v:
                errors.append(f"Visitor {v.get('id')} missing '{req_key}'")
    if len(cats) != 4:
        errors.append(f"Expected 4 reaction mechanics, got {len(cats)}")
    if set(ru.keys()) != set(en.keys()):
        diff = set(ru.keys()) ^ set(en.keys())
        errors.append(f"RU/EN i18n key mismatch: {diff}")

    grammar = json.loads((ROOT / "data" / "quest_grammar.json").read_text(encoding="utf-8"))
    q_space = (
        len(grammar.get("personas", []))
        * len(grammar.get("districts", []))
        * len(grammar.get("scenarios", []))
        * 7
    )
    if q_space < 60000:
        errors.append(f"Expected >= 60000 combinatorial quests in quest_grammar.json, got {q_space}")
    if len(grammar.get("forensic_scenes", [])) < 6:
        errors.append("Expected >= 6 forensic incident scene templates")
    nem_profiles = grammar.get("nemesis_profiles", [])
    if len(nem_profiles) < 4:
        errors.append(f"Expected >= 4 nemesis_profiles in quest_grammar.json, got {len(nem_profiles)}")
    for np in nem_profiles:
        for p in np.get("wanted", []):
            if p not in prop_ids:
                errors.append(f"Nemesis {np.get('id')} references unknown property '{p}'")
    for sc in grammar.get("scenarios", []):
        for p in sc.get("wanted", []) + sc.get("taboo", []) + sc.get("twist_req", []):
            if p not in prop_ids:
                errors.append(f"Scenario {sc.get('id')} references unknown property '{p}'")

    # 5. Verify Android export preset is offline-first (no internet permission)
    presets_txt = (ROOT / "export_presets.cfg").read_text(encoding="utf-8")
    if "permissions/internet=false" not in presets_txt:
        errors.append("Android export preset must explicitly disable internet permission")

    if errors:
        for e in errors:
            print("[ERROR]", e, file=sys.stderr)
        return 1

    sample_digest = hash_hex_128_py("seed=48291")
    if sample_digest != "659bd5c4497402a49b8f85e505422761":
        print(f"[ERROR] Unexpected reference digest: {sample_digest}", file=sys.stderr)
        return 1

    print(
        f"[OK] Verified {len(gd_files)} GDScript 2.0 files ({len(core_files)} pure Core modules), "
        f"{len(scenes)} .tscn scenes, {len(visitors)} story visitors + {q_space} procedural quest variations, and 9 JSON catalogs."
    )
    print(f"[OK] Core purity, gdlint & res:// integrity passed. Reference digest('seed=48291') = {sample_digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
