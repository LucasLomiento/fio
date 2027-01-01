"""Pesquisa paginada do Slack. Cada pergunta tem sua fila, seu orçamento e sua memória.
O modelo recebe um lote por vez. A numeração das fontes vale até a resposta final.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import json
import re
import time
import unicodedata

from . import agentes, claude, contagens, idioma
from .consulta import PASSOS, Fontes, citadas
from .idioma import T


@dataclass(frozen=True)
class Limites:
    # As somas conferem mais de uma página do Slack na mesma chamada ao modelo.
    chamadas: int = PASSOS
    minutos: int = 3
    paginas: int = 12
    por_busca: int = 5
    por_rodada: int = 6
    lote: int = 60_000
    mensagem: int = 10_000


def unidade_pedida(pergunta):
    """Uma soma explícita continua sujeita à conferência se o agente esquecer o campo unidade."""
    texto = "".join(c for c in unicodedata.normalize("NFD", pergunta.casefold()) if not unicodedata.combining(c))
    # Um pedido para escrever uma pergunta ou criar uma tarefa continua no fluxo de propostas.
    if re.match(r"^(?:(?:por favor|please)[, ]+)?(?:crie|criar|escrev\w*|redij\w*|rascunh\w*|pergunt\w*|"
                r"agend\w*|lembre|me lembre|create|write|draft|ask|remind|crea|escrib\w*|pregunt\w*)\b", texto):
        return ""
    pedido = re.search(r"\b(?:quant[oa]s|cuant[oa]s|how many|(?:numero|cantidad|quantidade|soma|suma|number|total)"
                       r"(?: total)?(?: de| of)?|sum of)\s+(?:(?:todas as|todas las|all|migrated|delivered) )?"
                       r"(paginas|pages|tickets|arquivos|archivos|files|documentos|documents|palavras|palabras|words)\b", texto)
    if pedido:
        unidade = pedido[1]
        if unidade in ("paginas", "pages"):
            return "pages" if idioma.atual() == "en" else "páginas"
        return unidade
    return ""


def _lista(r, chave):
    valor = r.get(chave)
    return valor if isinstance(valor, list) else []


@dataclass
class Pagina:
    q: str = ""
    relevantes: bool = False
    fonte: int = 0           # número da mensagem para abrir a thread
    numero: int = 1
    cursor: str = ""


class Pesquisa:
    def __init__(self, ponte, cid, avisar, unidade, sessao=None, *, limites=Limites()):
        self.ponte, self.cid, self.avisar = ponte, cid, avisar
        self.limites = lim = limites
        self.max_chamadas, self.minutos = lim.chamadas, lim.minutos
        self.inicio = time.monotonic()
        self.fim = self.inicio + self.minutos * 60
        self.sessao = sessao
        self.agente = sessao.conversa.agente if sessao else agentes.atual()
        self.chamadas = self.paginas = self.falhas = self.cortes = self.threads_lidas = 0
        self.fontes = Fontes((ponte.store.data.get("me") or {}).get("userId"), max_texto=lim.mensagem,
                             max_achados=lim.lote * (self.max_chamadas - 1))
        self.primeira = self.lidas = 0
        self.fila = deque()
        self.buscas = set()
        self.threads = set()
        self.feitas = []
        self.projetos = {}
        self.registros = []
        self.relatorio = {}
        self.unidade = unidade
        self.memoria = self.motivo = self.erro = ""

    def _cancelada(self):
        if self.sessao:
            return self.sessao.cancelado()
        return self.ponte._consulta != self.cid or claude.mudou_destino_perguntas(self.agente)

    def _interrompida(self):
        if self._cancelada():
            self.motivo = "agente"
        elif time.monotonic() >= self.fim:
            self.motivo = "tempo"
        return self.motivo in ("agente", "tempo")

    def _avisar(self, **dados):
        incompletas = len(self.fila) + int(self.lidas < len(self.fontes.linhas))
        self.avisar(pesquisa={
            "chamadas": self.chamadas, "max_chamadas": self.max_chamadas,
            "minutos": self.minutos, "paginas": self.paginas, "mensagens": self.lidas - self.primeira,
            "threads": self.threads_lidas, "projetos": len(self.projetos), "falhas": self.falhas,
            "cortes": self.cortes + self.fontes.cortes + incompletas,
            "segundos": int(time.monotonic() - self.inicio), "motivo": self.motivo,
        }, **dados)

    def _buscar(self, q, relevantes=True):
        if not isinstance(q, str):
            return
        q = " ".join(q.split())[:200]
        chave = q.casefold()
        if q and chave not in self.buscas:
            self.buscas.add(chave)
            self.fila.append(Pagina(q, relevantes))

    def _planejar(self, r):
        for b in _lista(r, "buscas")[:3]:
            if isinstance(b, dict):
                self._buscar(b.get("q"), b.get("ordem") == "relevantes")
        for n in _lista(r, "abrir")[:3]:
            if type(n) is not int or not 1 <= n <= self.lidas:
                continue
            f = self.fontes.itens[n - 1]
            chave = (f.get("channel"), f.get("thread_ts") or f.get("ts"))
            if all(chave) and chave not in self.threads:
                self.threads.add(chave)
                self.fila.append(Pagina(fonte=n))
        # Para somas, reforce a procura por projeto mesmo se o agente tiver sugerido só buscas gerais.
        if self.unidade:
            termos = [contagens.chave_projeto(q) for q in self.buscas]
            for nome in self._sem_total():
                chave = contagens.chave_projeto(nome)
                relacionadas = [q for q in termos if f" {chave} " in f" {q} "]
                if relacionadas:
                    # Há projetos discutidos em mais de um idioma. Tente o termo alternativo
                    # uma vez se a busca inicial por páginas não resolveu a lacuna.
                    outra = {"páginas": "pages", "pages": "páginas"}.get(self.unidade.casefold())
                    if outra and f'"{nome}" {self.unidade}'.casefold() in self.buscas and not any(
                            contagens.chave_projeto(outra) in q.split() for q in relacionadas):
                        self._buscar(f'"{nome}" {outra}')
                    continue
                self._buscar(f'"{nome}" {self.unidade}')

    def _sem_total(self):
        finais = {contagens.chave_projeto(p) for p in self.relatorio.get("projetos_confirmados", [])}
        return [p for k, p in self.projetos.items() if k not in finais]

    def _pagina(self, p):
        if p.fonte:
            if p.numero == 1:
                self.threads_lidas += 1
            f = self.fontes.itens[p.fonte - 1]
            raiz = f.get("thread_ts") or f["ts"]
            args = (f["channel"], raiz, None, 100, p.cursor)
            metodo, campo = "ler", "messages"
            self._avisar(fase="lendo", onde=f.get("label") or "")
        else:
            args = (p.q, p.numero, p.relevantes)
            metodo, campo = "buscar", "itens"
            self._avisar(fase="buscando", **({"q": p.q} if p.numero == 1 else {}))
        self.paginas += 1
        nota = {"q": p.q, "nota": f"página {p.numero}" if p.q else f"thread [{p.fonte}], página {p.numero}"}
        self.feitas.append(nota)
        try:
            expr = f"window.__FIO.{metodo}(" + ", ".join(json.dumps(x) for x in args) + ")"
            r = self.ponte._call(expr, timeout=min(45, max(0.1, self.fim - time.monotonic()))) or {}
        except Exception:
            r = {}
        if self._interrompida():
            self.cortes += 1
            return
        if not isinstance(r, dict):
            r = {}
        if not r.get("ok") or not isinstance(r.get(campo), list):
            nota["nota"] += " falhou"
            self.falhas += 1
            if r.get("error") in ("ratelimited", "rate_limited", "too_many_requests"):
                self.motivo = "limite"
            return
        antes = len(self.fontes.itens)
        for m in self.ponte._preparar(r[campo], timeout=min(25, max(0.1, self.fim - time.monotonic()))):
            if p.fonte and m.get("ts") != raiz:
                m = {**m, "thread_ts": raiz}
            self.fontes.mensagem(m, f if p.fonte else m)
        novas = len(self.fontes.itens) - antes
        if p.fonte:
            cursor = r.get("proxima")
            mais = bool(cursor and cursor != p.cursor)
            if cursor and not mais:
                self.cortes += 1
            p.cursor = cursor or ""
        else:
            total = int(r.get("total") or len(r[campo]))
            nota["nota"] += f", {total} resultados na busca"
            mais = p.numero < max(int(r.get("paginas") or 1), (total + 29) // 30)
        nota["nota"] += f", {novas} mensagens novas"
        if r.get("incompleta") or (mais and p.numero >= self.limites.por_busca):
            self.cortes += 1
            nota["nota"] += ", leitura parcial"
        elif mais:
            p.numero += 1
            self.fila.append(p)  # a próxima consulta também tem vez antes de paginar a anterior
            nota["nota"] += ", próxima página na fila"

    def _coletar(self):
        for _ in range(self.limites.por_rodada):
            if not self.fila or self._interrompida() or self.motivo == "limite":
                break
            if self.paginas >= self.limites.paginas or self.fontes.letras >= self.fontes.max_achados:
                self.motivo = "limite"
                break
            if sum(map(len, self.fontes.linhas[self.lidas:])) >= self.limites.lote:
                break
            self._pagina(self.fila.popleft())

    def _lote(self):
        fim = self.lidas
        espaco = self.limites.lote
        while fim < len(self.fontes.linhas) and len(self.fontes.linhas[fim]) <= espaco:
            espaco -= len(self.fontes.linhas[fim])
            fim += 1
        return self.fontes.linhas[self.lidas:fim]

    def _anotar(self, r):
        if isinstance(r.get("memoria"), str) and r["memoria"].strip():
            self.memoria = r["memoria"].strip()[:4000]
        if not self.unidade:
            return
        registros = _lista(r, "contagens")
        for p in _lista(r, "projetos") + [x.get("projeto") for x in registros if isinstance(x, dict)]:
            if isinstance(p, str) and re.fullmatch(r'[\w .+&/()\-]{1,90}', p.strip()):
                chave = contagens.chave_projeto(p.strip())
                if chave and chave not in self.projetos:
                    if len(self.projetos) >= 100:
                        self.cortes += 1
                        break
                    self.projetos[chave] = p.strip()
        for item in registros:
            if not isinstance(item, dict):
                continue
            n = item.get("fonte")
            if type(n) is not int or not self.primeira < n <= self.lidas:
                self.cortes += 1
                continue  # resumo de caderno, resposta antiga ou fonte ainda não vista
            if len(self.registros) >= 1000:
                self.cortes += 1
                break
            self.registros.append(item)
        self.relatorio = contagens.consolidar(self.registros, self.fontes.itens[:self.lidas], self.unidade)

    def _terminar(self, resposta):
        if not self.sessao and self.ponte._consulta != self.cid:
            return
        texto = resposta or ""
        if self.unidade:
            # Só o somador local escreve valores finais. O texto livre do modelo poderia trazer outra soma.
            texto = self.relatorio.get("texto") or T("Não encontrei um valor confirmado nas mensagens analisadas.")
            faltam = self._sem_total()
            if self.projetos:
                texto += "\n\n" + T("Projetos identificados com total confirmado · {n} de {total}",
                                    n=len(self.projetos) - len(faltam), total=len(self.projetos))
            if faltam:
                texto += "\n\n" + T("Projetos sem total confirmado") + "\n" + ", ".join(faltam)
        texto, fontes = citadas(texto, self.fontes.itens[:self.lidas], ignorar_ate=self.primeira)
        interrompida = self.erro or self.falhas or self.motivo in ("tempo", "agente", "limite")
        if not self.paginas or (not fontes and (interrompida or not self.unidade)):
            self._avisar(ok=False, error=self.erro or T("A pesquisa terminou sem uma resposta com fontes."))
            return
        if self.erro:
            texto += "\n\n" + self.erro
        self._avisar(ok=True, texto=texto, fontes=fontes,
                     buscas=list(dict.fromkeys(b["q"] for b in self.feitas if b["q"])), acoes=[])

    def rodar(self, pergunta, historico):
        if not self.ponte._slack():
            self.motivo = "sem_slack"
            self._avisar(ok=False, error=T("Conecte o Slack para pesquisar nas mensagens."))
            return
        sabe = self.ponte._o_que_o_fio_sabe(self.fontes, pergunta)
        self.primeira = self.lidas = len(self.fontes.linhas)
        pessoas = self.ponte._pessoas_e_canais(pergunta)
        resposta = ""
        while self.chamadas < self.max_chamadas and not self._interrompida():
            self.chamadas += 1
            restante = self.max_chamadas - self.chamadas
            lote = self._lote()
            tudo_no_lote = self.lidas + len(lote) == len(self.fontes.linhas)
            ultima = not restante or (tudo_no_lote and self.motivo in ("limite", "sem_progresso"))
            self._avisar(fase="escrevendo" if ultima else "pensando")
            r = claude.pesquisar(
                self.ponte._nome(), pergunta, historico[-4:], pessoas, sabe, lote, self.feitas[-40:],
                memoria=self.memoria, contagens=self.relatorio.get("memoria", ""),
                unidade=self.unidade, projetos=list(self.projetos.values()), ultima=ultima, restante=restante,
                timeout=max(0.1, self.fim - time.monotonic()), cancelar=self._cancelada, agente=self.agente,
                sessao=self.sessao)
            if self._interrompida():
                break
            if not isinstance(r, dict) or r.get("_erro"):
                erro = r.get("_erro") if isinstance(r, dict) else "agente:formato"
                self.motivo = "tempo" if erro == claude.TEMPO_ESGOTADO else "erro"
                self.erro = T("Não consegui responder agora: {motivo}.", motivo=claude.explicar(erro))
                break
            self.lidas += len(lote)
            self._anotar(r)
            resposta = r.get("resposta") if isinstance(r.get("resposta"), str) else ""
            if ultima:
                if self.fila or not tudo_no_lote or _lista(r, "buscas") or _lista(r, "abrir"):
                    self.motivo = self.motivo or "chamadas"
                break
            if resposta and not self.unidade and self.lidas > self.primeira:
                break
            self._planejar(r)
            if not self.fila and self.lidas >= len(self.fontes.itens):
                if not self.paginas and self.chamadas == 1 and restante > 1:
                    self.feitas.append({"q": "", "nota": "Ainda sem consulta ao Slack. Peça uma busca ou thread agora."})
                    continue
                if resposta or (self.unidade and self.registros and not self._sem_total()):
                    break
                self.motivo = "sem_progresso"
            self._coletar()
        self._terminar(resposta)
