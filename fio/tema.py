"""Paletas do Fio e integração opcional com o tema e as fontes do Zed."""
from __future__ import annotations

import json
import os
import re

ZED = (os.path.join(os.environ.get("APPDATA", ""), "Zed") if os.name == "nt" else os.path.expanduser("~/.config/zed"))
PADRAO = {
    "bg": "#000000", "fg": "#ffffff", "muted": "#a6a6a6", "accent": "#dedede",
    "elem": "rgba(255,255,255,.055)", "elemHover": "rgba(255,255,255,.1)",
    "sel": "#262626", "border": "rgba(255,255,255,.12)", "hair": "rgba(255,255,255,.07)",
    # cores de estado, como no Crew: verde = em dia, creme = precisa de você
    "ok": "#99d399", "warn": "#e2deba", "err": "#e08a8a",
    "elevated": "#090909", "bar": "#090909", "ghostHover": "rgba(255,255,255,.07)",
    "uiFont": "Geist", "monoFont": "Geist Mono",
}

CLARO = {
    "bg": "#fcfdfa", "fg": "#1e2826", "muted": "#586561", "accent": "#06675b",
    "elem": "rgba(25,54,48,.056)", "elemHover": "rgba(25,54,48,.105)",
    "sel": "#dcefe8", "border": "rgba(25,54,48,.20)", "hair": "rgba(25,54,48,.115)",
    "ok": "#286947", "warn": "#8d530d", "err": "#b23130", "bar": "#f1f4f1",
    "elevated": "#ffffff", "ghostHover": "rgba(25,54,48,.052)", "esquema": "light",
}
GRAFITE = {
    "bg": "#1b2022", "fg": "#edf2f0", "muted": "#a4b1b0", "accent": "#82dcc5",
    "elem": "rgba(229,244,239,.072)", "elemHover": "rgba(229,244,239,.13)",
    "sel": "#253f3b", "border": "rgba(224,241,235,.19)", "hair": "rgba(224,241,235,.102)",
    "ok": "#90d7ac", "warn": "#efbb79", "err": "#ff9690", "bar": "#15191b",
    "elevated": "#242b2d", "ghostHover": "rgba(229,244,239,.06)", "esquema": "dark",
}


def _hex_to_css(c):
    # aceita #rrggbb e #rrggbbaa -> rgba()
    if not isinstance(c, str) or not c.startswith("#"):
        return None
    h = c[1:]
    if len(h) == 8:
        r, g, b, a = (int(h[i:i+2], 16) for i in (0, 2, 4, 6))
        return f"rgba({r},{g},{b},{a/255:.3f})"
    if len(h) == 6:
        return c
    return c


def _sem_alfa(c):
    if isinstance(c, str) and c.startswith("#") and len(c) == 9:
        return c[:7]
    return c


def carregar(aparencia="claro") -> dict:
    t = dict(PADRAO)
    try:
        settings = _read_jsonc(os.path.join(ZED, "settings.json"))
        nome = None
        th = settings.get("theme")
        if isinstance(th, dict):
            nome = th.get("dark") or th.get("light")
        elif isinstance(th, str):
            nome = th
        bf = settings.get("buffer_font_family")
        uf = settings.get("ui_font_family")
        if uf:
            t["uiFont"] = uf
        if bf:
            t["monoFont"] = bf

        theme = _achar_tema(nome)
        if theme:
            s = theme.get("style", {})
            g = lambda k: s.get(k)
            if g("background"):
                fundo = _hex_to_css(g("background"))
                if fundo:
                    # Um tema claro parcial precisa de cores de texto e avisos escuras.
                    if _claro(fundo):
                        t.update(CLARO)
                    t["bg"] = fundo
            if g("text"):
                t["fg"] = _sem_alfa(g("text")) or t["fg"]
            if g("text.muted"):
                t["muted"] = _sem_alfa(g("text.muted")) or t["muted"]
            if g("text.accent"):
                t["accent"] = _sem_alfa(g("text.accent")) or t["accent"]
            if g("element.background"):
                t["elem"] = _hex_to_css(g("element.background")) or t["elem"]
            if g("element.hover"):
                t["elemHover"] = _hex_to_css(g("element.hover")) or t["elemHover"]
            if g("element.selected"):
                t["sel"] = _sem_alfa(g("element.selected")) or t["sel"]
            if g("border"):
                t["border"] = _hex_to_css(g("border")) or t["border"]
            if g("border.variant"):
                t["hair"] = _hex_to_css(g("border.variant")) or t["hair"]
            for chave, nome in (("ok", "success"), ("warn", "warning"),
                                ("elevated", "elevated_surface.background"),
                                ("bar", "title_bar.background"), ("ghostHover", "ghost_element.hover")):
                if g(nome):
                    t[chave] = _hex_to_css(g(nome)) or t[chave]
    except Exception:
        pass
    if aparencia == "zed":
        t["esquema"] = "light" if _claro(t["bg"]) else "dark"
        return t
    return {**t, **(GRAFITE if aparencia == "grafite" else CLARO)}


def _claro(bg):
    rgb = ([int(bg[i:i+2], 16) for i in (1, 3, 5)] if re.fullmatch(r"#[0-9a-fA-F]{6}", bg)
           else [int(n) for n in re.findall(r"\d+", bg)[:3]])
    return sum(rgb) > 3 * 128


def _achar_tema(nome):
    temas = []
    dir_temas = os.path.join(ZED, "themes")
    if os.path.isdir(dir_temas):
        for f in os.listdir(dir_temas):
            if not f.endswith(".json"):
                continue
            try:
                d = _read_jsonc(os.path.join(dir_temas, f))
                temas += d.get("themes", [])
            except Exception:
                pass
    if nome:
        for th in temas:
            if th.get("name") == nome:
                return th
    return temas[0] if temas else None


def _read_jsonc(path):
    with open(path, encoding="utf-8") as f:
        txt = f.read()
    # tira comentários // e /* */ (settings.json do Zed tem comentários)
    txt = re.sub(r"/\*.*?\*/", "", txt, flags=re.S)
    txt = re.sub(r"(^|[^:])//[^\n]*", lambda m: m.group(1), txt)
    txt = re.sub(r",(\s*[}\]])", r"\1", txt)
    return json.loads(txt)


if __name__ == "__main__":
    print(json.dumps(carregar(), indent=2, ensure_ascii=False))
