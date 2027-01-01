"""Confere as contagens propostas durante uma pesquisa. Só o Fio calcula os totais.

Os números de fonte são os da pesquisa inteira, desde 1. Uma mensagem pode provar mais
de uma quantidade, mas uma mesma ocorrência de um número não vale por dois projetos.
"""
from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from dataclasses import dataclass

from .idioma import T

CATEGORIAS = ("confirmado", "parcial", "estimado", "previsto")
SCHEMA = {
    "type": "array",
    "description": "Contagens novas encontradas nas mensagens. Vazia se a pergunta não pede uma soma.",
    "items": {
        "type": "object", "additionalProperties": False,
        "required": ["projeto", "escopo", "categoria", "quantidade", "unidade", "fonte", "trecho"],
        "properties": {
            "projeto": {"type": "string", "description": "Nome estável do projeto. Vazio só para um total geral explícito."},
            "escopo": {"type": "string", "description": "Idioma ou entrega independente. Vazio para o total do projeto."},
            "categoria": {"type": "string", "enum": [*CATEGORIAS, "incerto"]},
            "quantidade": {"type": "integer", "description": "Número de unidades na mensagem, sem calcular."},
            "unidade": {"type": "string", "description": "A mesma unidade da pergunta, por exemplo páginas ou tickets."},
            "fonte": {"type": "integer", "description": "Número [n] da mensagem original."},
            "trecho": {"type": "string", "description": "Trecho literal com a quantidade e a unidade. Em progresso X de Y, inclua ambos."},
        },
    },
}
INSTRUCOES = (
    " Se a pergunta pede uma contagem, em cada rodada registre os números explícitos das mensagens no período e"
    " no escopo pedidos. Nunca use resumos, totais da busca, datas, percentuais ou contas suas como fonte."
    " Copie um trecho literal com o número e a unidade, preservando o que indica o estado da entrega."
    " Use o mesmo nome de projeto e escopo em canais, threads, DMs e idiomas diferentes. Para um idioma use o código"
    " (EN, PT, ES). Separe apenas entregas comprovadamente distintas. Um acumulado é um total, não uma nova entrega."
    " Projeto vazio só se a fonte disser que é o total geral de todos os projetos. Escopo vazio para o total do projeto."
    " Use um nome simples de unidade, sem qualificadores (páginas, não páginas migradas), no idioma da resposta."
    " Confirmado é a quantidade final comprovada (por exemplo páginas de fato migradas ou entregues)."
    " Parcial é progresso até agora, estimado é uma aproximação e previsto é plano ou meta."
    " Em progresso como '407 de 652 páginas', copie a expressão toda e registre apenas 407 como parcial."
    " Registre números divergentes para o mesmo escopo e marque como incerto o que não puder atribuir com segurança."
    " Não faça a soma. O Fio confere as fontes e soma cada categoria separadamente."
)


def _normal(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t.casefold()) if not unicodedata.combining(c))


def _chave(t: str) -> str:
    return " ".join(re.findall(r"[^\W_]+", _normal(t)))


def chave_projeto(nome: str) -> str:
    """Mesma identidade na lista de projetos a pesquisar e nos números já encontrados."""
    return re.sub(r"^(projeto|proyecto|project) ", "", _chave(nome)) if isinstance(nome, str) else ""


_IDIOMAS = {"ingles": "en", "english": "en", "portugues": "pt", "portuguese": "pt",
            "espanhol": "es", "espanol": "es", "spanish": "es", "frances": "fr", "french": "fr",
            "alemao": "de", "aleman": "de", "german": "de", "italiano": "it", "italian": "it"}
_UNIDADES = {"page": "pagina", "pag": "pagina", "pg": "pagina", "mensagens": "mensagem", "message": "mensagem",
             "mensaje": "mensagem", "file": "arquivo", "archivo": "arquivo", "task": "tarefa", "tarea": "tarefa",
             "document": "documento", "word": "palavra", "palabra": "palavra", "project": "projeto", "proyecto": "projeto"}
_QUALIFICADOR = re.compile(r"\b(?:migrad[oa]s?|migrated|entregues?|entregad[oa]s?|delivered|nov[oa]s?|new|"
                           r"previst[oa]s?|estimad[oa]s?|planned|estimated|publicad[oa]s?|published)\b")


def _unidade(t) -> str:
    if not isinstance(t, str) or len(t) > 40 or not re.fullmatch(r"[^\W\d_]+(?:[ -][^\W\d_]+){0,3}", t):
        return ""
    u = " ".join(_QUALIFICADOR.sub("", _chave(t)).split())
    singular = u.removesuffix("s")
    return _UNIDADES.get(u, _UNIDADES.get(singular, singular))


def unidade_valida(unidade) -> bool:
    """Só nomes curtos de coisas contáveis, sem filtros de busca, identificadores ou medidas percentuais."""
    u = _unidade(unidade)
    return len(u) > 1 and u not in ("total", "quantidade", "incerto", "unknown", "null", "none",
                                    "porcentagem", "percentual", "percent", "percentage", "porcentaje")


_GERAL = re.compile(r"\b(total geral|total general|grand total|overall total|todos (?:os |los )?projetos|"
                    r"todos los proyectos|all projects)\b")
_INCERTO = re.compile(r"\b(nao|nunca|not|never|no (?:se|hemos|han)|talvez|maybe|quiza|a confirmar|pelo menos|"
                      r"mais de|menos de|at least|more than|less than|mas de|entre|between|cada|each|per|"
                      r"por (?:idioma|projeto|dia|semana|mes|pessoa))\b|[?<>]")
_ESTIMADO = re.compile(r"\b(estim\w*|aprox\w*|approx\w*|cerca de|por volta de|quase|casi|about|around|roughly|uns|umas)\b|[~≈]")
_PARCIAL = re.compile(r"\b(parcia\w*|partial\w*|ate agora|por enquanto|ate o momento|so far|hasta ahora|por ahora|"
                      r"em andamento|en curso|in progress|"
                      r"de um total de|out of)\b")
_PREVISTO = re.compile(r"\b(previst\w*|previsao|planeja\w*|plan(?:ned|eado|eada)?s?|meta|target|expected|forecast|"
                       r"vamos|serao|vao ser|faltam|faltando|restam|(?:a|para) (?:migrar|entregar)|to (?:migrate|deliver)|"
                       r"pendentes?|pendientes?|pending)\b")
_SEPARA = re.compile(r"\s*⏎\s*|[;.!?,]\s+|\s+(?:e|y|and|mas|but|pero)\s+(?=\D{0,30}\d)", re.I)
_NUMERO = re.compile(r"[0-9]+(?:[., ][0-9]+)*")
_INTEIRO = re.compile(r"0|[1-9][0-9]*|[1-9][0-9]{0,2}([., ])[0-9]{3}(?:\1[0-9]{3})*")
_DE = r"(?:de(?: um total de)?|(?:out )?of|/)"


def _confere(texto, trecho, quantidade, unidade, categoria, geral):
    """Valida a ocorrência no original, inclusive o que ficou logo fora do recorte."""
    t = " ".join(texto.replace("\n", " ⏎ ").split())
    s = " ".join(trecho.replace("\n", " ⏎ ").split())
    pos = t.find(s)
    if not s or pos < 0 or t.find(s, pos + 1) >= 0:
        return None
    numeros = list(_NUMERO.finditer(s))
    if not 1 <= len(numeros) <= 2 or not all(_INTEIRO.fullmatch(x[0]) for x in numeros):
        return None
    m, ultimo = numeros[0], numeros[-1]
    if re.sub(r"[., ]", "", m[0]) != str(quantidade):
        return None
    if len(numeros) == 2:
        # "407 de 652 páginas" documenta progresso e não comprova a entrega das 652.
        separador = s[m.end():ultimo.start()].strip()
        if categoria != "parcial" or not re.fullmatch(_DE, separador, re.I):
            return None
        meta = re.sub(r"[., ]", "", ultimo[0])
        if len(meta) > 16 or quantidade >= int(meta):
            return None
    ini, fim = pos + m.start(), pos + ultimo.end()
    n = t[ini:fim]
    antes, depois = t[:ini], t[fim:]
    if (re.search(rf"[\w-]$|[+$€£<>−]\s*$|\d[., /]$|\d\s*(?:a|to|até|{_DE}|e|y|and|ou|or|[-–—])\s*$", antes, re.I)
            or re.match(rf"\w|\s*[%+‰]|[., /]\d|\s*(?:a|to|até|{_DE}|[-–—])\s*\d|\s*(?:mil|thousand|milh\w*|million)\b", depois, re.I)):
        return None
    # A unidade deve acompanhar este número. Não basta aparecer em algum lugar da mensagem.
    esq = _chave(s[:m.start()]).split()
    direita = _chave(s[ultimo.end():]).split()
    if not any(unidade in (_unidade(" ".join(esq[-i:])), _unidade(" ".join(direita[:i]))) for i in range(1, 5)):
        return None
    contexto = _normal(_SEPARA.split(antes + n)[-1] + _SEPARA.split(depois, 1)[0])
    if _INCERTO.search(contexto) or re.match(r"[^.!?;⏎]*\?", depois) or geral != bool(_GERAL.search(contexto)):
        return None
    for sinal, tipo in ((_ESTIMADO, "estimado"), (_PARCIAL, "parcial"), (_PREVISTO, "previsto")):
        if sinal.search(contexto):
            if categoria != tipo:
                return None
            break
    return ini


@dataclass(frozen=True)
class _Dado:
    projeto: str
    escopo: str
    categoria: str
    quantidade: int
    fonte: int
    ocorrencia: tuple

    @property
    def chave(self):
        escopo = " ".join(_IDIOMAS.get(p, p) for p in _chave(self.escopo).split())
        return self.categoria, chave_projeto(self.projeto), escopo

    def linha(self):
        nome = self.projeto or T("Total geral")
        return f"{nome}{' · ' + self.escopo if self.escopo else ''} — {self.quantidade} [{self.fonte}]"


def _validar(r, fontes, unidade):
    if not isinstance(r, dict) or not unidade or _unidade(r.get("unidade")) != unidade:
        return None
    n, q, c = r.get("fonte"), r.get("quantidade"), r.get("categoria")
    if type(n) is not int or not 1 <= n <= len(fontes) or type(q) is not int or not 0 <= q < 10**16 or c not in CATEGORIAS:
        return None
    f = fontes[n - 1]
    if not isinstance(f, dict) or not all(isinstance(f.get(k), str) and f[k].strip() for k in ("channel", "ts", "inteiro")):
        return None
    p, e, trecho = r.get("projeto"), r.get("escopo"), r.get("trecho")
    if not isinstance(trecho, str) or not 1 <= len(trecho) <= 700:
        return None
    for nome in (p, e):
        if not isinstance(nome, str) or not re.fullmatch(r"[\w #.()&/+:—–-]{0,100}", nome):
            return None
        if nome and _chave(nome) in ("", "incerto", "indefinido", "desconhecido", "unknown", "desconocido", "n a",
                                     "sem projeto", "nao informado", "nao identificado", "outros"):
            return None
    p, e = p.strip(), e.strip()
    if _chave(e) in ("total", "geral", "total do projeto", "total del proyecto", "project total", "todos", "all",
                     "todos os idiomas", "todos los idiomas", "all languages"):
        e = ""
    if (not p and e) or _chave(p) in ("total", "todos", "geral", "all", "projeto", "project", "proyecto"):
        return None
    pos = _confere(f["inteiro"], trecho, q, unidade, c, not p)
    return _Dado(p, e, c, q, n, (f["channel"], f["ts"], pos)) if pos is not None else None


def _sobrepostos(dados):
    """'EN + PT' com 'EN', ou 'EN' com 'lote 1', podem contar as mesmas páginas."""
    escopos = [d.chave[2].split() for d in dados if d.escopo]
    # Escopos que só identificam idiomas se sobrepõem a lotes desses mesmos idiomas.
    idiomas = set()
    outros = []
    for escopo in escopos:
        codigos = {p for p in escopo if re.fullmatch("[a-z]{2}", p)}
        if not codigos or set(escopo) - codigos - {"e", "y", "and"}:
            outros.append(codigos)
        elif idiomas.intersection(codigos):
            return True
        else:
            idiomas.update(codigos)
    return bool(idiomas and any(not codigos or idiomas.intersection(codigos) for codigos in outros))


def _linha_projeto(soma, total, dados):
    if len(dados) == 1:
        return dados[0].linha()
    cabecalho = total.linha() if total else f"{dados[0].projeto} — {soma}"
    partes = ", ".join(f"{d.escopo} — {d.quantidade} [{d.fonte}]" for d in dados if d.escopo)
    return f"{cabecalho} ({partes})"


def consolidar(registros: list, fontes: list[dict], unidade: str) -> dict:
    """Refaz a conta a cada rodada. Repetir uma evidência não aumenta o total."""
    u = _unidade(unidade) if unidade_valida(unidade) else ""
    grupos, usos = defaultdict(dict), defaultdict(set)
    pendentes = 0
    for r in registros:
        d = _validar(r, fontes, u)
        if d is None:
            pendentes += 1
            continue
        grupos[d.chave].setdefault(d.quantidade, d)
        usos[d.ocorrencia].add(d.chave)

    conflitos = {k for ks in usos.values() if len(ks) > 1 for k in ks}
    conflitos.update(k for k, vs in grupos.items() if len(vs) > 1)
    por_projeto = defaultdict(list)
    for k, vs in grupos.items():
        por_projeto[k[:2]].extend(vs.values())
    titulos = {"confirmado": T("Confirmado"), "parcial": T("Parcial"), "estimado": T("Estimativa"), "previsto": T("Previsão")}
    totais, projetos, linhas, memoria = {}, {}, [], []
    aceitos, incluidas, sem_total = 0, False, False
    for cat in CATEGORIAS:
        partes, geral = {}, None
        for (categoria, projeto), dados in por_projeto.items():
            if cat != categoria:
                continue
            if any(d.chave in conflitos for d in dados) or _sobrepostos(dados):
                conflitos.update(d.chave for d in dados)
                continue
            if not projeto:
                geral = dados[0]
                continue
            total = next((d for d in dados if not d.escopo), None)
            soma = sum(d.quantidade for d in dados if d.escopo)
            if total and soma > total.quantidade:
                conflitos.update(d.chave for d in dados)
                continue
            partes[projeto] = (total.quantidade if total else soma, total, dados)
        soma = sum(n for n, _, _ in partes.values())
        if geral and geral.quantidade < soma:
            conflitos.add(geral.chave)
            geral = None
        if not partes and not geral:
            continue
        totais[cat] = geral.quantidade if geral else soma
        linhas.append(f"**{titulos[cat]} · {totais[cat]} {unidade}**")
        if geral:
            linhas.append("- " + geral.linha())
            incluidas |= bool(partes)
            aceitos += 1
        for projeto, (subtotal, total, dados) in partes.items():
            if cat == "confirmado" and total:
                projetos[projeto] = total.projeto
            sem_total |= not total and not geral
            incluidas |= len(dados) > 1 and bool(total)
            linhas.append("- " + _linha_projeto(subtotal, total, dados))
            aceitos += len(dados)
    if "confirmado" not in totais:
        linhas.insert(0, T("Não encontrei um valor confirmado nas mensagens analisadas."))
    if totais:
        linhas.append(T("Só somei valores com fonte para a mesma unidade. Cada seção é independente."))
    if sem_total:
        linhas.append(T("Sem total do projeto, somei apenas as partes documentadas."))
    if incluidas:
        linhas.append(T("Usei o total informado uma única vez. As partes já estão incluídas."))
    if pendentes:
        linhas.append(f"{T('Registros sem evidência suficiente ou com escopo incerto')} · {pendentes}")
    if conflitos:
        linhas.append(f"**{T('Conflitos fora da soma')}**")
    for chave, valores in grupos.items():
        for d in valores.values():
            conflito = chave in conflitos
            if conflito:
                pendentes += 1
                linhas.append(f"- {titulos[d.categoria]} · {d.linha()}")
            memoria.append(f"{'CONFLITO ' if conflito else ''}{d.categoria} · {d.linha()}")
    return {"texto": "\n".join(linhas), "memoria": "\n".join(memoria)[:8000], "aceitos": aceitos,
            "pendentes": pendentes, "totais": totais, "projetos_confirmados": list(projetos.values())}
