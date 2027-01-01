"""Relatórios de rotina com título fixo, link e listas. Só os itens variam a cada envio."""
from __future__ import annotations

from dataclasses import dataclass
import re

from . import segredos


_ITEM = re.compile(r"^(?:[-•◦▪‣*]\ufe0e?|\d+[.)])\s+")
_ROTULO = re.compile(r"^\*?[^:*\n]{1,55}:\*?$")
_URL = re.compile(r"https?://[^\s<>|]+")
_LINK = re.compile(r"^(\*?[^:*\n]{1,55}:\*?)\s+(.+)$")


def _link(linha):
    """O campo de texto pode trazer endereço, <url|nome> ou nome abreviado (url)."""
    m = _LINK.fullmatch(linha)
    if not m:
        return None
    valor = m[2]
    if valor.startswith("<") and valor.endswith(">"):
        valor = valor[1:-1].partition("|")[0]
    elif " (" in valor and valor.endswith(")"):
        valor = valor.rsplit(" (", 1)[1][:-1]
    if _URL.fullmatch(valor) and segredos.esconder(valor) == valor:
        return m[1], valor
    return None


def _linhas(texto):
    return [l.strip() for l in texto.splitlines() if l.strip()]


def escolhidos(rotina):
    return sorted(rotina.get("modelos") or [], key=lambda m: float(m.get("ts") or 0), reverse=True)


def da_rotina(rotina):
    if rotina.get("arquivos") or rotina.get("texto"):
        return None
    return reconhecer([m["texto"] for m in escolhidos(rotina)])


def reconhecer(modelos):
    """Só fixa partes estáveis do modelo mais recente. Mensagens livres continuam livres."""
    if not modelos:
        return None
    linhas = _linhas(modelos[0])
    if len(linhas) < 5 or not re.fullmatch(r"\*[^*\n]{1,100}\*", linhas[0]) or not _ITEM.match(linhas[2]):
        return None
    link = _link(linhas[1])
    if not link or re.search(r"\d{1,4}[-/]\d", linhas[0]):
        return None
    # Um título ou link diferente por edição não é parte fixa do formato.
    for texto in modelos[1:]:
        outras = _linhas(texto)
        if outras and outras[0] != linhas[0]:
            return None
        if len(outras) > 1 and (outro := _link(outras[1])) and outro[1] != link[1]:
            return None
    secoes = [""]
    tem_item = False
    for linha in linhas[2:]:
        if _ITEM.match(linha):
            tem_item = True
        elif tem_item and _ROTULO.fullmatch(linha):
            secoes.append(linha)
            tem_item = False
        else:
            return None  # não descarte parágrafos, subtítulos ou blocos livres
    if not tem_item or not 2 <= len(secoes) <= 6:
        return None
    return Modelo(linhas[0], *link, tuple(secoes))


def _compacto(texto):
    return " ".join(texto.split()).casefold()


@dataclass(frozen=True)
class Modelo:
    titulo: str
    rotulo: str
    link: str
    secoes: tuple[str, ...]

    def menciona(self, texto):
        """O nome pode aparecer junto, separado ou no caminho de um link."""
        palavras = re.split(r"[\s._-]+", self.titulo.strip("* "))
        padrao = r"[\s._-]*".join(re.escape(p) for p in palavras if p)
        return bool(padrao and re.search(r"(?<!\w)" + padrao + r"(?!\w)", texto, re.I))

    def esquema(self):
        item = {"type": "object", "additionalProperties": False, "required": ["texto", "trecho"],
                "properties": {"texto": {"type": "string"}, "trecho": {"type": "string"}}}
        campos = {"link_novo": {"type": ["string", "null"]}}
        for n in range(len(self.secoes)):
            campos[f"lista_{n}"] = {"type": "array", "items": item}
        return {"type": "object", "additionalProperties": False, "required": list(campos), "properties": campos}

    def pedido(self):
        return ("O Fio já monta o título, o link e os rótulos do modelo. Devolva só os dados em JSON. "
                "Use o idioma e o nível de detalhe do exemplo mais recente. Para cada ponto, preencha texto com"
                " uma única linha, sem marcador, e trecho com uma passagem literal curta do MATERIAL ATUAL que o"
                " comprova, no idioma original. Separe assuntos e pendências. Não junte itens para encurtar."
                " Inclua caminhos, medidas e links relevantes quando comprovados. Se só houver pendências,"
                " preencha apenas a lista delas. Deixe listas sem evidência vazias, sem marcadores de lacuna."
                " Nunca deduza que não houve novidades ou que uma pendência antiga continua aberta."
                " link_novo é null, exceto se o material atual trouxer um endereço substituto explícito.\n"
                + "\n".join(f"lista_{n} = {nome or 'atualizações do período'}" for n, nome in enumerate(self.secoes)))

    def montar(self, dados, material):
        """Só seções com fatos do período vão para a caixa. Sem fatos, preserve o rascunho."""
        if not isinstance(dados, dict):
            return {"_erro": "agente:formato"}
        if dados.get("_erro"):
            return dados
        link = dados.get("link_novo")
        if not isinstance(link, str) or not _URL.fullmatch(link) or link not in material:
            link = self.link
        linhas = [self.titulo, f"{self.rotulo} {link}"]
        fontes = _compacto(material)
        vistos = set()
        for n, nome in enumerate(self.secoes):
            itens = dados.get(f"lista_{n}")
            if not isinstance(itens, list):
                return {"_erro": "agente:formato"}
            grupo = []
            for item in itens:
                if not isinstance(item, dict) or not all(isinstance(item.get(k), str) for k in ("texto", "trecho")):
                    return {"_erro": "agente:formato"}
                texto = _ITEM.sub("", " ".join(item["texto"].split()))
                trecho = _compacto(item["trecho"])
                if (not texto or "[[" in texto or len(trecho) < 5 or trecho not in fontes
                        or _compacto(segredos.marca()) in trecho):
                    continue
                if _compacto(texto) not in vistos:
                    grupo.append(texto)
                    vistos.add(_compacto(texto))
            if grupo and nome:
                linhas.append(nome)
            linhas.extend(f"- {texto}" for texto in grupo)
        return {"texto": "\n".join(linhas)} if vistos else {"_erro": "rotina:sem_fatos"}
