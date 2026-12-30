"""O que foi feito numa pasta de projeto, para a rotina que manda um relatório (fio/rotinas.py).

O Claude Code guarda cada conversa num arquivo deste computador, com a pasta em que ela aconteceu. Daqui sai, só
lendo e só quando a pessoa abre a rotina, o que ela pediu desde o último envio, como cada pedido terminou, os
commits e quais projetos mudaram, com os que começaram agora. Nada é escrito nas pastas, e o conteúdo dos arquivos
lidos ou mudados nas conversas não entra."""
from __future__ import annotations

import datetime as dt
import glob
import hashlib
import json
import os
import re
import subprocess
import time
from collections import Counter

from . import segredos, sistema

MAX_PASTAS = 10
MAX_ITENS = 150        # os mais novos; a tela diz quando ficou algo de fora
MAX_REPOS = 40
CURTO = 24             # "sim, pode": continua o pedido anterior
MAX_MEXIDOS = 1000     # arquivos: daí em diante, "mais de 1000"
MAX_OLHADOS = 60_000   # arquivos de um projeto parado
ANTES = 60 * 86400     # até onde se procura trabalho antigo, para dizer que um projeto é novo
ANTES_SEGUNDOS = 4     # se a procura passar disso, ninguém é chamado de novo
# letras que vão para o Claude: (tudo, cada resposta)
ESSENCIAL, FUNDO = (30_000, 900), (120_000, 4_000)
_PULAR = {"node_modules", "target", "dist", "build", "vendor", "venv", "__pycache__"}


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


class _Nomes:
    """De que projeto é um caminho, quando a pasta escolhida junta vários: o repositório ou, sem git, a pasta do
    projeto dentro dela. "checks" e "scripts" de um projeto são do projeto; a própria pasta escolhida não é nenhum."""

    def __init__(self, pasta: str, repos: list[str]):
        self.pasta, self.caminhos = pasta, repos
        # mais fundo, vai com a pasta de cima: "nimbus/docs" e "aurora/docs", porque "docs" sozinho não diz qual é
        self.repos = {os.path.normcase(r): "/".join(os.path.relpath(r, pasta).split(os.sep)[-2:]) if r != pasta
                      else os.path.basename(pasta) for r in repos}
        self._projeto: dict[str, str] = {}      # nome -> a pasta do projeto
        self._junta: dict[str, bool] = {}
        self._no_comando = re.compile(re.escape(pasta) + r"[\\/][^\s'\"`;|&<>()]+")

    def _filhos(self, pasta: str) -> list[str]:
        try:
            return sorted(e.path for e in os.scandir(pasta) if e.is_dir(follow_symlinks=False)
                          and not e.name.startswith(".") and e.name not in _PULAR)
        except OSError:
            return []

    def so_junta(self, pasta: str) -> bool:
        """Se é só um lugar de guardar projetos: a maioria das pastas dela é, ou tem dentro, um repositório. "nimbus" com
        docs (repositório), scripts e fontes é um projeto. Na escolhida, metade já basta."""
        c = os.path.normcase(pasta)
        if c not in self._junta:
            filhos = self._filhos(pasta)
            com = 2 * sum(any(dentro(r, f) for r in self.caminhos) for f in filhos)
            self._junta[c] = c not in self.repos and (com > len(filhos) or com == len(filhos) > 0 and c == os.path.normcase(self.pasta))
        return self._junta[c]

    def pasta_do_projeto(self, caminho: str) -> str:
        """A pasta do projeto deste caminho; a escolhida, quando não dá para saber."""
        aqui = self.pasta
        for x in (x for x in re.split(r"[\\/]", os.path.normpath(caminho)[len(self.pasta):]) if x):
            if not self.so_junta(aqui):
                return aqui
            alvo = os.path.join(aqui, x)
            # no Windows o mesmo caminho chega com maiúsculas diferentes: vale o nome que está no disco
            aqui = next((f for f in self._filhos(aqui) if os.path.normcase(f) == os.path.normcase(alvo)), alvo)
            if not os.path.isdir(aqui):
                return self.pasta
        return self.pasta if self.so_junta(aqui) else aqui

    def titulo(self, projeto: str) -> str:
        """Como a pasta do projeto é chamada: sozinha numa pasta de cima, vai com ela ("aurora/site")."""
        cima = os.path.dirname(projeto)
        so = projeto != self.pasta and cima != self.pasta and len(self._filhos(cima)) == 1
        return "/".join(projeto.split(os.sep)[-2:]) if so else os.path.basename(projeto)

    def projeto(self, nome) -> str:
        return self._projeto.get(nome) or self.pasta

    def repos_de(self, pastas: set[str]) -> list[str]:
        return [r for r in self.caminhos if any(dentro(r, p) or dentro(p, r) for p in pastas)]

    def todos(self) -> list[str]:
        """As pastas de projeto que existem dentro da escolhida (ou ela mesma)."""
        achados, fila = [], [self.pasta]
        while fila and len(achados) < MAX_REPOS * 2:
            p = fila.pop(0)
            if self.so_junta(p):
                fila += self._filhos(p)
            else:
                achados.append(p)
        return achados

    def de(self, caminho) -> str | None:
        nome = self._de(caminho)
        if nome and nome not in self._projeto:
            self._projeto[nome] = self.pasta_do_projeto(caminho)
        return nome

    def _de(self, caminho) -> str | None:
        if not isinstance(caminho, str) or not dentro(caminho, self.pasta):
            return None
        c, p = os.path.normcase(os.path.normpath(caminho)), os.path.normcase(self.pasta)
        achado = c
        while len(achado) >= len(p):
            if achado in self.repos:
                return self.repos[achado]
            cima = os.path.dirname(achado)
            if cima == achado:   # a raiz do disco é a pasta de cima dela mesma
                break
            achado = cima
        # sem git: a primeira pasta que não é só um lugar de guardar outros projetos. Um arquivo solto não conta
        aqui, nome = self.pasta, []
        for x in (x for x in re.split(r"[\\/]", os.path.normpath(caminho)[len(self.pasta):]) if x):
            aqui = os.path.join(aqui, x)
            if not os.path.isdir(aqui):
                break
            nome.append(x)
            if not any(r.startswith(os.path.normcase(aqui) + os.sep) for r in self.repos):
                break
        return "/".join(nome[-2:]) or None

    def da_ferramenta(self, cwd, e: dict) -> list[str]:
        """Os projetos em que uma ferramenta mexeu: pelo arquivo, pelo comando ou pela pasta em que ela rodou."""
        cwd, comando = cwd if isinstance(cwd, str) else "", str(e.get("command") or "")
        nomes = {self.de(e.get("file_path") or e.get("notebook_path") or e.get("path"))}
        nomes |= {self.de(c) for c in self._no_comando.findall(comando)}
        nomes |= {self.de(os.path.join(cwd, c.strip("'\""))) for c in re.findall(r"(?:^|[;&|(]\s*)cd\s+([^\s;&|)]+)", comando)}
        return [n for n in (nomes - {None}) or {self.de(cwd)} if n]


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


def _onde_trabalhou(o: dict, nomes: _Nomes) -> set[str]:
    """Os projetos em que esta linha trabalhou: a pasta em que rodou ou o arquivo que mudou (olhar não conta)."""
    achados = {nomes.de(o.get("cwd"))}
    conteudo = (o.get("message") or {}).get("content") if o.get("type") == "assistant" else None
    for b in conteudo if isinstance(conteudo, list) else []:
        if isinstance(b, dict) and b.get("type") == "tool_use" and b.get("name") in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
            e = b.get("input") if isinstance(b.get("input"), dict) else {}
            achados.add(nomes.de(e.get("file_path") or e.get("notebook_path")))
    return {nomes.projeto(n) for n in achados if n}


def _ler(arquivo: str, pasta: str, desde: float, inteira: bool, nomes: _Nomes, antigos: set) -> tuple[list[dict], tuple[float, str] | None]:
    """Os pedidos de uma conversa e como cada um terminou, e o último resumo que o Claude Code fez dela.
    Conversa aberta numa pasta acima (inteira=False): só os pedidos que mexeram nesta.
    antigos: ganha os projetos em que já se trabalhava antes de `desde`."""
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
                antigos |= _onde_trabalhou(o, nomes)
                continue
            texto = _pedido(o)
            if texto:
                fechar()
                if atual is not None and len(texto) <= CURTO:
                    atual["pedidos"].append(texto)
                else:
                    atual = {"t": t, "pedidos": [texto], "respostas": [], "onde": nomes.de(o.get("cwd")), "mexeu": Counter(),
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
                    elif b.get("type") == "tool_use":
                        e = b.get("input") if isinstance(b.get("input"), dict) else {}
                        atual["mexeu"].update(nomes.da_ferramenta(o.get("cwd"), e))
                        atual["meu"] = (atual["meu"] or dentro(e.get("file_path"), pasta) or dentro(o.get("cwd"), pasta)
                                        or bool(re.search(re.escape(pasta) + r"(?![\w.-])", str(e.get("command") or ""))))
    fechar()
    # pedido feito da pasta de cima: vale o projeto em que o Claude mais mexeu; sem nenhum, o do pedido anterior
    antes = None
    for p in pedidos:
        p["onde"] = antes = p["onde"] or (p["mexeu"].most_common(1)[0][0] if p["mexeu"] else antes)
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


def _commits(repos: list[str], nomes: _Nomes, desde: float) -> list[dict]:
    out, vistos = [], set()
    for repo in repos:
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
                        "autor": None if eu and c[2].lower() == eu else c[3], "onde": nomes.de(repo), "projeto": nomes.pasta_do_projeto(repo)})
    return out


# ---- os projetos desta vez ------------------------------------------------------------------
def _ja_vinham(candidatos: set[str], antigos: set[str], nomes: _Nomes, desde: float) -> set[str]:
    """Dos candidatos, os que já tinham trabalho seu antes de `desde`: conversa ou commit. Para quando acha todos."""
    fim = time.monotonic() + ANTES_SEGUNDOS
    achados = candidatos & antigos
    for repo in nomes.repos_de(candidatos - achados):
        eu = _git(repo, "config", "user.email").strip()
        # sem o e-mail não dá para separar o histórico que veio com o clone do que a pessoa fez
        if eu and _git(repo, "log", "--branches", "--remotes", "-F", "-i", f"--author=<{eu}>", "-n", "1", f"--until={int(desde) - 1}", "--format=%H").strip():
            achados.add(nomes.pasta_do_projeto(repo))
    # as conversas mexidas depois de `desde` já foram lidas: o que tinham de antes está em `antigos`
    for arquivo, _ in sorted((x for x in _conversas(desde - ANTES) if x[1] < desde), key=lambda x: -x[1]):
        if candidatos <= achados:
            break
        if time.monotonic() > fim:
            return candidatos
        comeco = _comeco(arquivo)
        if dentro(comeco, nomes.pasta) or dentro(nomes.pasta, os.path.normpath(comeco or os.sep + "?")):
            aqui: set[str] = set()
            _ler(arquivo, nomes.pasta, float("inf"), False, nomes, aqui)
            achados |= candidatos & aqui
    return achados


def _mexidos(pasta: str, desde: float) -> dict | None:
    """Quantos arquivos mudaram ali desde então, o último e se são todos (a pasta chegou agora). None se nenhum."""
    n, ultimo, olhados, todos = 0, (0.0, ""), 0, True
    for aqui, dirs, arquivos in os.walk(pasta):
        dirs[:] = [d for d in dirs if d not in _PULAR and not d.startswith(".")]
        for f in arquivos:
            olhados += 1
            try:
                t = os.stat(os.path.join(aqui, f), follow_symlinks=False).st_mtime
            except OSError:
                continue
            todos = todos and t >= desde
            if t >= desde and not f.startswith("."):
                n, ultimo = n + 1, max(ultimo, (t, os.path.relpath(os.path.join(aqui, f), pasta)))
        if n > MAX_MEXIDOS or olhados > MAX_OLHADOS:
            break
    return {"arquivos": min(n, MAX_MEXIDOS + 1), "t": ultimo[0], "ultimo": ultimo[1].replace(os.sep, "/"), "todos": todos} if n else None


def _projetos(itens: list[dict], nomes: _Nomes, antigos: set[str], desde: float) -> list[dict]:
    """Os projetos com trabalho desde então e os que só tiveram arquivos mexidos, do mais recente para o mais antigo."""
    # raiz: a própria pasta escolhida. solto: ela só junta projetos, e não deu para saber de qual é
    solto = nomes.so_junta(nomes.pasta)

    def novo_item(pasta):
        raiz = pasta == nomes.pasta
        return {"pasta": pasta, "nome": nomes.titulo(pasta), "raiz": raiz, "solto": raiz and solto, "novo": False, "pedidos": 0, "commits": 0, "t": 0.0}
    achados: dict[str, dict] = {}
    for i in itens:
        p = achados.setdefault(i["projeto"], novo_item(i["projeto"]))
        p["pedidos" if i["tipo"] == "pedido" else "commits"] += 1
        p["t"] = max(p["t"], i["t"])
    for pasta in [p for p in nomes.todos() if p not in achados]:
        m = _mexidos(pasta, desde)
        if m:
            achados[pasta] = {**novo_item(pasta), **m}
    # o que só tem commit de outra pessoa, ou arquivo mexido no meio dos antigos, não começou agora
    meus = {i["projeto"] for i in itens if not i["autor"]}
    chegou = {p for p, x in achados.items() if x.pop("todos", False)}
    candidatos = {p for p, x in achados.items() if not x["raiz"]} & (meus | chegou)
    for p in candidatos - _ja_vinham(candidatos, antigos, nomes, desde):
        achados[p]["novo"] = True
    return sorted(achados.values(), key=lambda x: -x["t"])


# ---- tudo junto -----------------------------------------------------------------------------
def _corta(texto: str, n: int) -> str:
    return texto if len(texto) <= n else texto[:n].rstrip() + "…"


def _sem_segredo(texto: str, n: int) -> str:
    """Sem senhas e chaves, e só depois cortado: metade de uma chave já não pareceria chave."""
    return _corta(segredos.esconder(texto), n)


def _repartir(itens: list[dict], cabe) -> list[dict]:
    """Os que cabem, do mais novo para o mais velho. Uma vez de cada projeto (pedidos e commits à parte): um projeto
    agitado não tira os outros do relatório. cabe(item) diz se ainda há lugar."""
    n: Counter = Counter()
    fila = []
    for i in sorted(itens, key=lambda x: -x["t"]):
        n[i["onde"], i["tipo"]] += 1
        fila.append((n[i["onde"], i["tipo"]], -i["t"], i))
    fila.sort(key=lambda x: x[:2])
    ficam = []
    for _, _, i in fila:
        if not cabe(i):
            break
        ficam.append(i)
    return sorted(ficam, key=lambda x: -x["t"])


def feito(pastas: list[str], desde: float, fundo: bool = False) -> dict:
    """{itens, projetos, sobre, cortados, faltam}: os pedidos e commits desde então, do mais novo para o mais velho.
    fundo: também o que apresenta o projeto (o LEIAME, as instruções e o último resumo de cada conversa)."""
    itens, sobre, faltam, vistos, projs = [], [], [], set(), []
    for pasta in pastas[:MAX_PASTAS]:
        pasta = normal(pasta)
        if not os.path.isdir(pasta):
            faltam.append(pasta)
            continue
        repos, resumos, daqui, antigos = _repos(pasta), [], [], set()
        nomes = _Nomes(pasta, repos)
        # a fundo: o último resumo de uma conversa do mês apresenta o projeto mesmo sem trabalho novo
        for arquivo, _ in _conversas(desde - 30 * 86400 if fundo else desde):
            comeco = _comeco(arquivo)
            inteira = dentro(comeco, pasta)
            if not inteira and not dentro(pasta, os.path.normpath(comeco or os.sep + "?")):
                continue
            pedidos, resumo = _ler(arquivo, pasta, desde, inteira, nomes, antigos)
            for p in pedidos:
                iid = hashlib.sha1(f"{os.path.basename(arquivo)}:{p['t']}".encode()).hexdigest()[:12]
                if iid not in vistos:
                    vistos.add(iid)
                    daqui.append({"id": iid, "t": p["t"], "tipo": "pedido", "titulo": p["pedidos"][0], "pedidos": p["pedidos"],
                                  "respostas": p["respostas"], "autor": None, "onde": p["onde"] or os.path.basename(pasta),
                                  "projeto": nomes.projeto(p["onde"])})
            if fundo and resumo and (inteira or pasta in resumo[1]):
                resumos.append(resumo)
        for c in _commits(repos, nomes, desde):
            if c["id"] not in vistos:
                vistos.add(c["id"])
                daqui.append(c)
        projs += [p for p in _projetos(daqui, nomes, antigos, desde) if p["pasta"] not in {x["pasta"] for x in projs}]
        itens += [{**i, "raiz": pasta} for i in daqui]
        if fundo:
            for nome in ("README.md", "CLAUDE.md"):
                try:
                    with open(os.path.join(pasta, nome), encoding="utf-8", errors="replace") as f:
                        sobre.append((pasta, False, f"{nome} de {os.path.basename(pasta)}:\n{f.read(12_000).strip()}"))
                except OSError:
                    pass
            for t, texto in sorted(resumos, reverse=True)[:2]:
                sobre.append((pasta, True, f"Resumo de trabalho de {dt.datetime.fromtimestamp(t):%Y-%m-%d %H:%M} em {os.path.basename(pasta)} "
                                           f"(pode falar de coisas já entregues antes):\n{_sem_segredo(texto, 14_000)}"))
    # o nome da pasta; se duas se chamam igual, com a de cima
    iguais = Counter(p["nome"] for p in projs)
    chamado = {p["pasta"]: "/".join(p["pasta"].split(os.sep)[-2:]) if iguais[p["nome"]] > 1 else p["nome"] for p in projs}
    for x in projs:
        x["nome"] = chamado[x.pop("pasta")]
    for i in itens:
        i["projeto"] = chamado[i["projeto"]]
    vagas = iter(range(MAX_ITENS))
    return {"itens": _repartir(itens, lambda _: next(vagas, None) is not None), "cortados": max(0, len(itens) - MAX_ITENS), "sobre": sobre, "faltam": faltam,
            "projetos": sorted(projs, key=lambda x: -x["t"])}


def para_tela(r: dict) -> list[dict]:
    return [{"id": i["id"], "t": i["t"], "tipo": i["tipo"], "titulo": _corta(" ".join(i["titulo"].split()), 220),
             "onde": i["onde"], "projeto": i["projeto"], "autor": i["autor"]} for i in r["itens"]]


def sobre(r: dict, fora=()) -> list[str]:
    """O que apresenta cada projeto, sem o dos desmarcados: o de um cliente não vai no relatório de outro. Na pasta que
    junta vários, o LEIAME é de todos e fica; o resumo de uma conversa pode falar de qualquer um: só vai com todos marcados."""
    marcados: dict = {}
    for i in r["itens"]:
        projs = marcados.setdefault(i["raiz"], {})
        projs[i["projeto"]] = projs.get(i["projeto"], False) or not {i["id"], i["projeto"]} & set(fora)
    return [texto for pasta, mistura, texto in r["sobre"]
            if pasta not in marcados or (all if mistura else any)(marcados[pasta].values())]


def para_claude(r: dict, fora=(), fundo: bool = False) -> str:
    """O material do relatório, do mais velho para o mais novo, no tamanho que a rotina pede.
    fora: ids de itens ou nomes de projetos desmarcados."""
    total, cada = FUNDO if fundo else ESSENCIAL
    itens = [i for i in reversed(r["itens"]) if not {i["id"], i.get("projeto")} & set(fora)]
    pedidos = [i for i in itens if i["tipo"] == "pedido"]
    # com muitos pedidos, cada resposta encolhe: melhor um pouco de tudo do que metade de fora
    limite = max(250, min(cada, total // max(1, len(pedidos))))
    linhas, cabe = {}, total * 2
    for i in itens:
        quando = f"{dt.datetime.fromtimestamp(i['t']):%Y-%m-%d %H:%M}"
        if i["tipo"] == "commit":
            linha = f"[{quando}] COMMIT em {i['onde']}{' por ' + i['autor'] if i['autor'] else ''}: {_sem_segredo(i['titulo'], 200)}"
            if fundo and i["texto"]:
                linha += "\n" + _sem_segredo(i["texto"], 600)
        else:
            respostas = i["respostas"] if fundo else i["respostas"][-1:]
            linha = f"[{quando}] PEDIDO em {i['onde']}: {_sem_segredo(' / '.join(i['pedidos']), 500)}"
            if respostas:
                # a última é a que diz como terminou: ela leva a maior parte do espaço
                antes = [_sem_segredo(x, max(150, limite // 4 // len(respostas[:-1]))) for x in respostas[:-1]][-6:]
                linha += "\nCOMO TERMINOU: " + "\n— ".join(antes + [_sem_segredo(respostas[-1], limite)])
        linhas[i["id"]] = linha

    def ha_lugar(i):
        nonlocal cabe
        cabe -= len(linhas[i["id"]]) + 2
        return cabe >= 0
    ficam = _repartir(itens, ha_lugar)
    cabeca = []
    for p in r.get("projetos") or []:
        pastas = sorted({i["onde"] for i in ficam if i["projeto"] == p["nome"]})
        if pastas:
            cabeca.append(f"- {p['nome']}" + (" (NOVO: começou depois do último envio)" if p["novo"] else "")
                          + (" (só junta projetos: o texto do pedido diz de qual é)" if p["solto"] else "")
                          + (f", pastas: {', '.join(pastas)}" if pastas != [p["nome"]] else ""))
    return "\n\n".join((["PROJETOS COM TRABALHO:\n" + "\n".join(cabeca)] if cabeca else []) + [linhas[i["id"]] for i in reversed(ficam)]
                       + ([f"[mais {len(itens) - len(ficam)} itens não couberam]"] if len(ficam) < len(itens) else []))
