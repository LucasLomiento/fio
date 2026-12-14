"""Paletas do Fio e integração opcional com o tema e as fontes do Zed."""
from __future__ import annotations

import json
import os
import re

ZED = (os.path.join(os.environ.get("APPDATA", ""), "Zed") if os.name == "nt" else os.path.expanduser("~/.config/zed"))
PADRAO = {
    "bg": "#000000", "fg": "#ffffff", "muted": "#7b7b7b", "accent": "#8d8d8d",
    "elem": "rgba(255,255,255,.055)", "elemHover": "rgba(255,255,255,.1)",
    "sel": "#383838", "border": "rgba(255,255,255,.12)", "hair": "rgba(255,255,255,.07)",
    # cores de estado, como no Crew: verde = em dia, creme = precisa de você
    "ok": "#99d399", "warn": "#e2deba", "err": "#e08a8a",
    "elevated": "#090909", "bar": "rgba(9,9,9,.85)", "ghostHover": "rgba(255,255,255,.07)",
    "uiFont": "IBM Plex Sans", "monoFont": "Lilex",
}

CLARO = {
    "bg": "#fdfdfc", "fg": "#212325", "muted": "#606469", "accent": "#505459",
    "elem": "rgba(24,28,32,.068)", "elemHover": "rgba(24,28,32,.115)",
    "sel": "#d9dee3", "border": "rgba(24,28,32,.18)", "hair": "rgba(24,28,32,.125)",
    "ok": "#28704f", "warn": "#885c14", "err": "#af3838", "bar": "#f4f5f4",
    "elevated": "#ffffff", "ghostHover": "rgba(24,28,32,.049)", "esquema": "light",
}
GRAFITE = {
    "bg": "#292b2e", "fg": "#f5f6f7", "muted": "#bcc1c6", "accent": "#c6cbd1",
    "elem": "rgba(245,248,250,.087)", "elemHover": "rgba(245,248,250,.14)",
    "sel": "#50545a", "border": "rgba(245,248,250,.19)", "hair": "rgba(245,248,250,.12)",
    "ok": "#9adebc", "warn": "#efce8e", "err": "#ffa3a3", "bar": "#232528",
    "elevated": "#373a3f", "ghostHover": "rgba(245,248,250,.062)", "esquema": "dark",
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
                t["bg"] = _hex_to_css(g("background")) or t["bg"]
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
        bg = t["bg"]
        rgb = ([int(bg[i:i+2], 16) for i in (1, 3, 5)] if re.fullmatch(r"#[0-9a-fA-F]{6}", bg)
               else [int(n) for n in re.findall(r"\d+", bg)[:3]])
        t["esquema"] = "light" if sum(rgb) > 3 * 128 else "dark"
        return t
    return {**t, **(GRAFITE if aparencia == "grafite" else CLARO)}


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
