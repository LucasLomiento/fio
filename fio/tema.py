"""Paletas do Fio e integração opcional com o tema e as fontes do Zed."""
from __future__ import annotations

import json
import os
import re
import subprocess

ZED = (os.path.join(os.environ.get("APPDATA", ""), "Zed") if os.name == "nt" else os.path.expanduser("~/.config/zed"))
# os temas que vêm com as extensões do Zed (installed/<extensão>/themes/*.json)
EXTENSOES = (os.path.join(os.environ.get("LOCALAPPDATA", ""), "Zed", "extensions", "installed") if os.name == "nt"
             else os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"),
                               "zed", "extensions", "installed"))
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

# a tela do Fio dentro do Slack: as cores são as dele, e a letra também
SLACK_CLARO = {
    "bg": "#ffffff", "fg": "#1d1c1d", "muted": "#616061", "accent": "#1d1c1d",
    "elem": "rgba(29,28,29,.055)", "elemHover": "rgba(29,28,29,.1)",
    "sel": "#ececec", "border": "rgba(29,28,29,.2)", "hair": "rgba(29,28,29,.12)",
    "ok": "#286947", "warn": "#8d530d", "err": "#b23130", "bar": "#f8f8f8",
    "elevated": "#ffffff", "ghostHover": "rgba(29,28,29,.045)", "esquema": "light",
}
SLACK_ESCURO = {
    "bg": "#1a1d21", "fg": "#d1d2d3", "muted": "#ababad", "accent": "#e8e8e8",
    "elem": "rgba(232,232,232,.07)", "elemHover": "rgba(232,232,232,.13)",
    "sel": "#2d3035", "border": "rgba(232,232,232,.17)", "hair": "rgba(232,232,232,.1)",
    "ok": "#90d7ac", "warn": "#efbb79", "err": "#ff9690", "bar": "#19171d",
    "elevated": "#222529", "ghostHover": "rgba(232,232,232,.055)", "esquema": "dark",
}


def do_slack(escuro: bool, fundo=None, texto=None, letra=False) -> dict:
    t = dict(SLACK_ESCURO if escuro else SLACK_CLARO)
    for k, cor in (("bg", fundo), ("fg", texto)):
        if re.fullmatch(r"rgb\(\d{1,3}, ?\d{1,3}, ?\d{1,3}\)", str(cor or "")):
            t[k] = cor
    if letra:
        t["uiFont"] = "Slack-Lato"
    return t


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
        nome, claro = None, False
        th = settings.get("theme")
        if isinstance(th, dict):
            # o lado que o Zed mostra: "light", "dark" ou "system" (o esquema do sistema)
            modo = th.get("mode") or "system"
            claro = modo == "light" or (modo == "system" and th.get("light") != th.get("dark") and not _sistema_escuro())
            nome = (th.get("light") if claro else th.get("dark")) or th.get("dark") or th.get("light")
        elif isinstance(th, str):
            nome = th
        bf = settings.get("buffer_font_family")
        uf = settings.get("ui_font_family")
        if uf:
            t["uiFont"] = uf
        if bf:
            t["monoFont"] = bf

        theme = _achar_tema(nome)
        if not theme and claro:
            t.update(CLARO)   # um tema claro que o Fio não acha (os que vêm dentro do Zed): o claro do Fio
        if theme:
            s = theme.get("style", {})
            # as cores trocadas no settings.json do Zed valem por cima do tema
            trocas = settings.get("theme_overrides")
            trocas = trocas.get(theme.get("name")) if isinstance(trocas, dict) else None
            if isinstance(trocas, dict):
                s = {**s, **trocas}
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
        # O item selecionado usa a cor de destaque. Se ela some no fundo da seleção,
        # o destaque vira a cor do texto (senão o selecionado parece desativado).
        contraste = _contraste(t["accent"], t["sel"])
        if contraste is not None and contraste < 4.5:
            t["accent"] = t["fg"]
        return t
    return {**t, **(GRAFITE if aparencia == "grafite" else CLARO)}


def _contraste(a, b):
    """Contraste (WCAG) entre duas cores #rrggbb; None se alguma vier em outro formato."""
    def luz(c):
        if not isinstance(c, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", c):
            return None
        r, g, b = ((x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4)
                   for x in (int(c[i:i+2], 16) / 255 for i in (1, 3, 5)))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    la, lb = luz(a), luz(b)
    if la is None or lb is None:
        return None
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def _claro(bg):
    rgb = ([int(bg[i:i+2], 16) for i in (1, 3, 5)] if re.fullmatch(r"#[0-9a-fA-F]{6}", bg)
           else [int(n) for n in re.findall(r"\d+", bg)[:3]])
    return sum(rgb) > 3 * 128


def _sistema_escuro() -> bool:
    """O sistema está no modo escuro (o "system" do Zed)? Sem como saber, sim: o Fio nasceu escuro."""
    try:
        if os.name == "nt":
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                                r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as k:
                return winreg.QueryValueEx(k, "AppsUseLightTheme")[0] == 0
        p = subprocess.run(["gsettings", "get", "org.gnome.desktop.interface", "color-scheme"],
                           capture_output=True, text=True, timeout=2)
        return p.returncode != 0 or "prefer-dark" in p.stdout
    except Exception:
        return True


def _achar_tema(nome):
    """O tema do Zed com esse nome, nos seus (themes/) e nos das extensões. Sem achar, None: fica o do Fio
    (os temas que vêm dentro do Zed, como o One Dark, não estão em arquivo)."""
    if not nome:
        return None
    pastas = [os.path.join(ZED, "themes")]
    if os.path.isdir(EXTENSOES):
        pastas += [os.path.join(EXTENSOES, e, "themes") for e in sorted(os.listdir(EXTENSOES))]
    for pasta in pastas:
        if not os.path.isdir(pasta):
            continue
        for f in sorted(os.listdir(pasta)):
            if not f.endswith(".json"):
                continue
            try:
                d = _read_jsonc(os.path.join(pasta, f))
            except Exception:
                continue
            for th in d.get("themes", []) if isinstance(d, dict) else []:
                if isinstance(th, dict) and th.get("name") == nome:
                    return th
    return None


# um texto entre aspas inteiro (com \" dentro) ou um comentário; o que está entre aspas fica como está
_JSONC = re.compile(r'"(?:[^"\\]|\\.)*"|//[^\n]*|/\*.*?\*/', re.S)
_VIRGULA = re.compile(r'("(?:[^"\\]|\\.)*")|,(\s*[}\]])', re.S)


def _read_jsonc(path):
    with open(path, encoding="utf-8") as f:
        txt = f.read()
    # tira comentários // e /* */ (settings.json do Zed tem comentários) e a vírgula antes de } ou ],
    # sem mexer no que está entre aspas ("**/*.min.js" não abre um comentário)
    txt = _JSONC.sub(lambda m: m.group(0) if m.group(0).startswith('"') else "", txt)
    txt = _VIRGULA.sub(lambda m: m.group(1) or m.group(2), txt)
    return json.loads(txt)


if __name__ == "__main__":
    print(json.dumps(carregar(), indent=2, ensure_ascii=False))
