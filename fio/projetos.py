"""O que foi feito numa pasta de projeto, para a rotina que manda um relatório (fio/rotinas.py).

O Claude Code guarda cada conversa num arquivo deste computador, com a pasta em que ela aconteceu. Daqui sai, só
lendo e só quando a pessoa abre a rotina, o que ela pediu desde o último envio, como cada pedido terminou e os
commits. Nada é escrito nas pastas, e o conteúdo dos arquivos lidos ou mudados nas conversas não entra."""
from __future__ import annotations

import datetime as dt
import glob
import hashlib
import json
import os
import re
import subprocess

from . import sistema

MAX_PASTAS = 10
MAX_ITENS = 150        # os mais novos; a tela diz quando ficou algo de fora
MAX_REPOS = 40
CURTO = 24             # "sim, pode": continua o pedido anterior
# letras que vão para o Claude: (tudo, cada resposta)
ESSENCIAL, FUNDO = (30_000, 900), (120_000, 4_000)
_PULAR = {"node_modules", "target", "dist", "build", "vendor", "venv", "__pycache__"}
_SEGREDO = re.compile(r"\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[a-z]|sbp|npm|AKIA|AIza|eyJ)[-_A-Za-z0-9.]{14,}")


# ---- as pastas ------------------------------------------------------------------------------
def _historico() -> str:
    return os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude"), "projects")


def normal(pasta: str) -> str:
    return os.path.normpath(os.path.expanduser(pasta.strip()))


def dentro(caminho, pasta: str) -> bool:
    if not isinstance(caminho, str) or not caminho:
        return False
    c, p = os.path.normcase(os.path.normpath(caminho)), os.path.normcase(pasta)
    return c == p or c.startswith(p.rstrip(os.sep) + os.sep)


def _comeco(arquivo: str) -> str | None:
    """A pasta em que a conversa começou: está nas primeiras linhas."""
    try:
        with open(arquivo, encoding="utf-8", errors="replace") as f:
            for _, linha in zip(range(40), f):
                if '"cwd"' in linha:
                    try:
                        cwd = json.loads(linha).get("cwd")
                    except (ValueError, AttributeError):
                        continue
                    if isinstance(cwd, str) and cwd:
                        return cwd
    except OSError:
        pass
    return None


def _conversas(desde: float = 0) -> list[tuple[str, float]]:
    out = []
    for f in glob.glob(os.path.join(glob.escape(_historico()), "*", "*.jsonl")):
        try:
            t = os.path.getmtime(f)
        except OSError:
            continue
        if t >= desde:
            out.append((f, t))
    return out


def conhecidas() -> list[dict]:
    """As pastas onde a pessoa já usou o Claude Code, da mais recente para a mais antiga."""
    pastas: dict[str, float] = {}
    for f, t in _conversas():
        p = _comeco(f)
        if p and os.path.isdir(p):
            pastas[p] = max(t, pastas.get(p, 0))
    return [{"pasta": p, "t": t} for p, t in sorted(pastas.items(), key=lambda x: -x[1])][:60]


# ---- as conversas ---------------------------------------------------------------------------
def _hora(texto) -> float:
    try:
        return dt.datetime.fromisoformat(str(texto).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def _texto_de(conteudo) -> str:
    if isinstance(conteudo, str):
        return conteudo
    return "\n".join(b.get("text") or "" for b in conteudo or [] if isinstance(b, dict) and b.get("type") == "text")


def _pedido(o: dict) -> str:
    """O que a pessoa escreveu nesta linha ("" quando a linha é do programa: avisos, comandos, resultados)."""
    anexo = o.get("attachment") if isinstance(o.get("attachment"), dict) else {}
    if anexo.get("type") == "queued_command":        # escrito enquanto o Claude trabalhava
        if anexo.get("commandMode") != "prompt":
            return ""
        origem, texto = anexo.get("origin"), _texto_de(anexo.get("prompt"))
    elif o.get("type") == "user" and not o.get("isMeta") and not o.get("isCompactSummary"):
        origem, texto = o.get("origin"), _texto_de((o.get("message") or {}).get("content"))
    else:
        return ""
    if isinstance(origem, dict) and origem.get("kind") not in (None, "human"):
        return ""
    texto = texto.strip()
    if re.match(r"<(?:command-|local-command|task-notification|bash-|agent-message|system-reminder)|\[Request interrupted", texto):
        return ""
    return re.sub(r"\[Image #\d+\]", "", re.sub(r"</?pasted_content[^>]*>", "", texto)).strip()


def _ler(arquivo: str, pasta: str, desde: float, inteira: bool) -> tuple[list[dict], tuple[float, str] | None]:
    """Os pedidos de uma conversa e como cada um terminou, e o último resumo que o Claude Code fez dela.
    Conversa aberta numa pasta acima (inteira=False): só os pedidos que mexeram nesta."""
    pedidos: list[dict] = []
    atual, ultima, resumo = None, "", None

    def fechar():
        nonlocal ultima
        if atual is not None and ultima and ultima not in atual["respostas"]:
            atual["respostas"].append(ultima)
        ultima = ""

    try:
        f = open(arquivo, encoding="utf-8", errors="replace")
    except OSError:
        return [], None
    with f:
        for linha in f:
            # o grosso do arquivo é o conteúdo que as ferramentas devolveram: nem precisa ser interpretado
            if '"timestamp"' not in linha or '"type":"tool_result"' in linha[:4000]:
                continue
            try:
                o = json.loads(linha)
            except ValueError:
                continue
            if not isinstance(o, dict) or o.get("isSidechain"):
                continue
            t = _hora(o.get("timestamp"))
            if o.get("isCompactSummary"):
                resumo = (t, _texto_de((o.get("message") or {}).get("content")))
                continue
            if t < desde:
                continue
            texto = _pedido(o)
            if texto:
                fechar()
                if atual is not None and len(texto) <= CURTO:
                    atual["pedidos"].append(texto)
                else:
                    atual = {"t": t, "pedidos": [texto], "respostas": [], "onde": o.get("cwd") or "",
                             "meu": inteira or dentro(o.get("cwd"), pasta)}
                    pedidos.append(atual)
                continue
            if atual is None:
                continue
            if o.get("type") == "system" and o.get("subtype") == "turn_duration":
                fechar()
            elif o.get("type") == "assistant":
                conteudo = (o.get("message") or {}).get("content")
                for b in conteudo if isinstance(conteudo, list) else []:
                    if not isinstance(b, dict):
                        continue
                    if b.get("type") == "text" and (b.get("text") or "").strip():
                        ultima = b["text"].strip()
                    elif b.get("type") == "tool_use" and not atual["meu"]:
                        e = b.get("input") if isinstance(b.get("input"), dict) else {}
                        atual["meu"] = (dentro(e.get("file_path"), pasta) or dentro(o.get("cwd"), pasta)
                                        or bool(re.search(re.escape(pasta) + r"(?![\w.-])", str(e.get("command") or ""))))
    fechar()
    return [p for p in pedidos if p["meu"]], resumo


# ---- os commits -----------------------------------------------------------------------------
def _git(pasta: str, *args: str) -> str:
    try:
        p = subprocess.run(["git", "-C", pasta, *args], capture_output=True, encoding="utf-8", errors="replace",
                           timeout=20, env={**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0"},
                           stdin=subprocess.DEVNULL, **sistema.SEM_JANELA)
        return p.stdout if p.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def _repos(pasta: str) -> list[str]:
    """O repositório desta pasta ou, se ela só junta projetos, os que estão até quatro níveis abaixo."""
    if _git(pasta, "rev-parse", "--is-inside-work-tree").strip() == "true":
        return [pasta]
    achados, nivel, vistas = [], [pasta], 0
    for _ in range(4):
        proximo = []
        for p in nivel:
            try:
                filhos = [e.path for e in os.scandir(p) if e.is_dir(follow_symlinks=False)
                          and not e.name.startswith(".") and e.name not in _PULAR]
            except OSError:
                continue
            for f in filhos:
                vistas += 1
                if os.path.exists(os.path.join(f, ".git")):
                    achados.append(f)
                else:
                    proximo.append(f)
            if vistas > 4000 or len(achados) >= MAX_REPOS:
                return achados[:MAX_REPOS]
        nivel = proximo
    return achados


def _commits(pasta: str, desde: float) -> list[dict]:
    out, vistos = [], set()
    for repo in _repos(pasta):
        eu = _git(repo, "config", "user.email").strip().lower()
        log = _git(repo, "log", "--branches", "--remotes", "--no-merges", "-n", "200", f"--since={int(desde)}",
                   "--format=%H%x1f%ct%x1f%ae%x1f%an%x1f%s%x1f%b%x1e", "--", ".")
        for r in log.split("\x1e"):
            c = r.strip("\n").split("\x1f")
            # o mesmo trabalho em dois branches (ou em duas cópias da pasta) conta uma vez
            if len(c) != 6 or (c[4], c[3]) in vistos:
                continue
            vistos.add((c[4], c[3]))
            out.append({"id": c[0][:12], "t": float(c[1]), "tipo": "commit", "titulo": c[4], "texto": c[5].strip(),
                        "autor": None if eu and c[2].lower() == eu else c[3], "onde": os.path.basename(repo)})
    return out


# ---- tudo junto -----------------------------------------------------------------------------
def _sem_segredo(texto: str) -> str:
    return _SEGREDO.sub("[segredo]", texto)


def _corta(texto: str, n: int) -> str:
    return texto if len(texto) <= n else texto[:n].rstrip() + "…"


def feito(pastas: list[str], desde: float, fundo: bool = False) -> dict:
    """{itens, sobre, cortados, faltam}: os pedidos e commits desde então, do mais novo para o mais velho.
    fundo: também o que apresenta o projeto (o LEIAME, as instruções e o último resumo de cada conversa)."""
    itens, sobre, faltam, vistos = [], [], [], set()
    for pasta in pastas[:MAX_PASTAS]:
        pasta = normal(pasta)
        if not os.path.isdir(pasta):
            faltam.append(pasta)
            continue
        resumos = []
        # a fundo: o último resumo de uma conversa do mês apresenta o projeto mesmo sem trabalho novo
        for arquivo, _ in _conversas(desde - 30 * 86400 if fundo else desde):
            comeco = _comeco(arquivo)
            inteira = dentro(comeco, pasta)
            if not inteira and not dentro(pasta, os.path.normpath(comeco or os.sep + "?")):
                continue
            pedidos, resumo = _ler(arquivo, pasta, desde, inteira)
            for p in pedidos:
                iid = hashlib.sha1(f"{os.path.basename(arquivo)}:{p['t']}".encode()).hexdigest()[:12]
                if iid not in vistos:
                    vistos.add(iid)
                    itens.append({"id": iid, "t": p["t"], "tipo": "pedido", "titulo": p["pedidos"][0], "pedidos": p["pedidos"],
                                  "respostas": p["respostas"], "autor": None, "onde": os.path.basename(p["onde"] or pasta)})
            if fundo and resumo and (inteira or pasta in resumo[1]):
                resumos.append(resumo)
        for c in _commits(pasta, desde):
            if c["id"] not in vistos:
                vistos.add(c["id"])
                itens.append(c)
        if fundo:
            for nome in ("README.md", "CLAUDE.md"):
                try:
                    with open(os.path.join(pasta, nome), encoding="utf-8", errors="replace") as f:
                        sobre.append(f"{nome} de {os.path.basename(pasta)}:\n{f.read(12_000).strip()}")
                except OSError:
                    pass
            for t, texto in sorted(resumos, reverse=True)[:2]:
                sobre.append(f"Resumo de trabalho de {dt.datetime.fromtimestamp(t):%Y-%m-%d %H:%M} em {os.path.basename(pasta)} "
                             f"(pode falar de coisas já entregues antes):\n{_corta(texto, 14_000)}")
    itens.sort(key=lambda x: -x["t"])
    return {"itens": itens[:MAX_ITENS], "cortados": max(0, len(itens) - MAX_ITENS), "sobre": sobre, "faltam": faltam}


def para_tela(r: dict) -> list[dict]:
    return [{"id": i["id"], "t": i["t"], "tipo": i["tipo"], "titulo": _corta(" ".join(i["titulo"].split()), 220),
             "onde": i["onde"], "autor": i["autor"]} for i in r["itens"]]


def para_claude(r: dict, fora=(), fundo: bool = False) -> str:
    """O material do relatório, do mais velho para o mais novo, no tamanho que a rotina pede."""
    total, cada = FUNDO if fundo else ESSENCIAL
    itens = [i for i in reversed(r["itens"]) if i["id"] not in set(fora)]
    pedidos = [i for i in itens if i["tipo"] == "pedido"]
    # com muitos pedidos, cada resposta encolhe: melhor um pouco de tudo do que metade de fora
    limite = max(250, min(cada, total // max(1, len(pedidos))))
    linhas = []
    for i in itens:
        quando = f"{dt.datetime.fromtimestamp(i['t']):%Y-%m-%d %H:%M}"
        if i["tipo"] == "commit":
            linha = f"[{quando}] COMMIT em {i['onde']}{' por ' + i['autor'] if i['autor'] else ''}: {_corta(i['titulo'], 200)}"
            if fundo and i["texto"]:
                linha += "\n" + _corta(i["texto"], 600)
        else:
            respostas = i["respostas"] if fundo else i["respostas"][-1:]
            linha = f"[{quando}] PEDIDO em {i['onde']}: {_corta(' / '.join(i['pedidos']), 500)}"
            if respostas:
                # a última é a que diz como terminou: ela leva a maior parte do espaço
                antes = [_corta(x, max(150, limite // 4 // len(respostas[:-1]))) for x in respostas[:-1]][-6:]
                linha += "\nCOMO TERMINOU: " + "\n— ".join(antes + [_corta(respostas[-1], limite)])
        linhas.append(linha)
    return _corta(_sem_segredo("\n\n".join(linhas)), total * 2)
