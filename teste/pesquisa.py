#!/usr/bin/env python3
"""python3 teste/pesquisa.py — orçamentos, paginação, memória e fontes com o Slack e o agente simulados."""
from __future__ import annotations

import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import agentes, claude, idioma, pesquisa
from fio.consulta import ConsultaMixin


def msg(n, texto="", **campos):
    return dict(channel="C1", ts=f"170000{n:04d}.000100", label="#geral", text=texto or f"nota {n}", **campos)


def busca(*itens, total=None):
    return {"ok": True, "total": len(itens) if total is None else total, "itens": list(itens)}


def pedir(q, **resto):
    return {"buscas": [{"q": q, "ordem": "recentes"}], **resto}


def registro(projeto, fonte, quantidade, trecho, categoria="confirmado"):
    return dict(projeto=projeto, fonte=fonte, quantidade=quantidade, trecho=trecho,
                categoria=categoria, escopo="", unidade="páginas")


class Ponte(ConsultaMixin):
    def __init__(self):
        self.store = SimpleNamespace(data={"me": {"userId": "U1"}})
        self.avisos, self.pedidos, self.rodadas = [], [], []
        self.online, self.local = True, False
        self.slack = lambda *a: busca()

    def emit(self, nome, dados):
        self.avisos.append(dados)

    def _nome(self):
        return "Ana"

    def _slack(self):
        return self.online

    def _o_que_o_fio_sabe(self, fontes, contexto=""):
        if self.local:
            fontes.incluir("Caderno", channel="C1", ts="1.0", inteiro="15.600 páginas")
        return "\n".join(fontes.linhas)

    def _pessoas_e_canais(self, contexto=""):
        return "#geral"

    def _preparar(self, msgs, *, timeout=25):
        return msgs

    def _call(self, expr, timeout):
        metodo, resto = expr.split("(", 1)
        args = json.loads("[" + resto[:-1] + "]")
        self.pedidos.append((metodo.split(".")[-1], args, timeout))
        return self.slack(*args)


class Pesquisa(unittest.TestCase):
    def setUp(self):
        self.b = Ponte()
        self.addCleanup(agentes.configurar, agentes.atual())
        self.addCleanup(idioma.usar, idioma.atual())
        idioma.usar("pt")

    def rodar(self, respostas, pergunta="E o projeto?", historico=None, **opcoes):
        def agente(*args, **kw):
            i = len(self.b.rodadas)
            self.b.rodadas.append(dict(kw, historico=args[2], lote=args[5], feitas=args[6]))
            return respostas(i, kw) if callable(respostas) else respostas[i]

        with patch.object(claude, "pesquisar", side_effect=agente):
            self.b._consulta = "id"
            p = pesquisa.Pesquisa(self.b, "id", lambda **x: self.b.emit("__consulta", x),
                                   pesquisa.unidade_pedida(pergunta), limites=pesquisa.Limites(**opcoes))
            p.rodar(pergunta, historico or [])
        return self.b.avisos[-1]

    def test_paginas_threads_memoria_e_fontes_estaveis(self):
        def slack(*args):
            if len(args) == 5:
                if not args[-1]:
                    return {"ok": True, "messages": [msg(80), msg(81)], "proxima": "proxima"}
                return {"ok": True, "messages": [msg(82, "entregue")]}
            p = args[1]
            return busca(*(msg(n) for n in range((p-1)*30 + 1, min(p*30, 80)+1)), total=80)
        self.b.slack = slack
        r = self.rodar([pedir("termo"), {"abrir": [80, 80, 81], "memoria": "versão [26]"},
                        {"resposta": "Entregue [82]. Versão [26].", "acoes": [{"tipo": "feito"}]}],
                       historico=[{"q": str(i)} for i in range(8)])
        self.assertEqual(r["texto"], "Entregue [1]. Versão [2].")
        self.assertEqual([f["ts"] for f in r["fontes"]], [msg(82)["ts"], msg(26)["ts"]])
        self.assertEqual(r["fontes"][0]["thread_ts"], msg(80)["ts"])
        self.assertTrue(all("inteiro" not in f for f in r["fontes"]))
        self.assertEqual((r["buscas"], r["acoes"]), (["termo"], []))
        self.assertEqual([x[1][-1] for x in self.b.pedidos], [False, False, False, "", "proxima"])
        self.assertEqual([len(x["lote"]) for x in self.b.rodadas], [0, 80, 2])
        self.assertEqual(self.b.rodadas[-1]["memoria"], "versão [26]")
        self.assertEqual(len(self.b.rodadas[-1]["historico"]), 4)
        self.assertEqual([r["pesquisa"][k] for k in ("paginas", "threads", "mensagens", "cortes", "motivo")],
                         [5, 1, 82, 0, ""])

    def test_migracoes_separa_categorias_e_busca_projeto_faltante(self):
        def slack(q, *args):
            if q == "pages migrated":
                return busca(msg(1, "Aurora entregou 430 páginas"), msg(2, "Zênite até agora 40 páginas"),
                             msg(3, "Meta de 300 páginas"), msg(4, "Estimativa de 90 páginas"))
            return busca(msg(1), msg(5, "Zenite 70 pages delivered"))
        self.b.slack = slack
        r = self.rodar([pedir("pages migrated"),
                        {"resposta": "15.600", "projetos": ["Aurora", "Zênite"], "contagens": [
                            registro("Aurora", 1, 430, "430 páginas"), registro("Zênite", 2, 40, "40 páginas", "parcial"),
                            registro("Zênite", 3, 300, "300 páginas", "previsto"),
                            registro("Zênite", 4, 90, "90 páginas", "estimado")]},
                        {"resposta": "9000", "contagens": [registro("Zenite", 5, 70, "70 pages")]}],
                       "Qual foi o numero total de paginas migradas de todos os projetos?")
        self.assertEqual(r["buscas"], ["pages migrated", '"Zênite" páginas'])
        self.assertIn("Aurora", self.b.rodadas[2]["contagens"])
        self.assertEqual(self.b.rodadas[2]["projetos"], ["Aurora", "Zênite"])
        self.assertEqual(len(self.b.rodadas[2]["lote"]), 1)
        self.assertEqual(r["pesquisa"]["mensagens"], 5)
        for termo in ("Confirmado · 500 páginas", "Parcial · 40", "Previsão · 300", "Estimativa · 90"):
            self.assertIn(termo, r["texto"])
        for termo in ("15.600", "9000", "Projetos sem total confirmado"):
            self.assertNotIn(termo, r["texto"])

    def test_mesmas_evidencias_geram_a_mesma_conta_em_todos_os_agentes(self):
        # As respostas livres são diferentes. O relatório é formado só pelos registros conferidos.
        self.addCleanup(setattr, claude, "_ultima", claude.ultima_chamada())
        textos = []
        for tipo, palpite in (("claude", "15.600"), ("codex", "Não achei"), ("gemini", "900"), ("api", "30")):
            with self.subTest(tipo=tipo):
                config = {"tipo": tipo, "modelo": "exemplo"}
                if tipo == "api":
                    config["url"] = "http://localhost:9000/v1"
                agentes.configurar(config)
                b = Ponte()
                b.slack = lambda *a: busca(msg(1, "Sol entregou 18 páginas"), msg(2, "Lua entregou 12 páginas"),
                                           msg(3, "Estimativa de 15.600 páginas"))
                inicial = dict(pedir("páginas"), memoria="", projetos=[], unidade="páginas", resposta=None,
                               abrir=[], contagens=[])
                final = dict(inicial, buscas=[], resposta=palpite, projetos=["Sol", "Lua"], contagens=[
                    registro("Sol", 1, 18, "18 páginas"), registro("Lua", 2, 12, "12 páginas"),
                    registro("Sol", 3, 15600, "15.600 páginas", "estimado")])
                dados = [json.dumps(r) for r in (inicial, final)]
                with patch.object(claude, "_executar_claude", side_effect=[inicial, final]), \
                        patch.object(agentes, "_api", side_effect=dados), \
                        patch.object(agentes, "_cli", side_effect=[(x, "") for x in dados]):
                    b.consultar(tipo, "Qual é o total de páginas migradas?")
                r = b.avisos[-1]
                self.assertTrue(r["ok"], r)
                self.assertEqual(r["pesquisa"]["chamadas"], 2)
                self.assertIn("Confirmado · 30 páginas", r["texto"])
                self.assertIn("Estimativa · 15600 páginas", r["texto"])
                textos.append(r["texto"])
        self.assertEqual(len(set(textos)), 1)

    def test_rejeita_resumo_numero_inventado_ou_fonte_ainda_na_fila(self):
        self.b.local = True
        self.b.slack = lambda *args: busca(*(msg(i, "x"*9500 + " 40 páginas") for i in range(1, 16)))
        r = self.rodar([pedir("Aurora"), {"contagens": [registro("Aurora", 1, 15600, "15.600 páginas"),
                          registro("Aurora", 2, 42, "40 páginas"), registro("Aurora", 9, 40, "40 páginas")]},
                        {"resposta": "15.600 [1]", "unidade": None}], "Quantas páginas?", chamadas=3)
        self.assertNotIn("15.600", r["texto"])
        self.assertIn("Projetos sem total confirmado", r["texto"])
        self.assertFalse(r["fontes"])
        self.assertGreaterEqual(r["pesquisa"]["cortes"], 2)
        self.assertEqual(r["pesquisa"]["chamadas"], 3)

    def test_uma_soma_nao_pode_vir_do_texto_livre(self):
        self.b.slack = lambda *a: busca(msg(1, "Algumas páginas"))
        r = self.rodar([pedir("pages"), {"resposta": "15.600 [1]", "unidade": None}],
                       "What was the total number of pages migrated?")
        self.assertNotIn("15.600", r["texto"])
        self.assertFalse(r["fontes"])
        self.assertIn("Não encontrei um valor confirmado", r["texto"])

    def test_busca_por_projeto_em_dois_idiomas_indica_lacunas(self):
        def slack(q, *args):
            return busca(msg(1, "407 of 652 pages")) if q == '"Aurora" pages' else busca()
        self.b.slack = slack
        r = self.rodar([pedir("migrações", projetos=["Aurora"]), {"resposta": "Concluído."},
                        {"resposta": "652 páginas", "contagens": [
                            registro("Aurora", 1, 407, "407 of 652 pages", "parcial")]}],
                       "Qual o total de páginas entregues?")
        self.assertEqual(r["buscas"], ["migrações", '"Aurora" páginas', '"Aurora" pages'])
        self.assertIn("Parcial · 407 páginas", r["texto"])
        self.assertIn("0 de 1", r["texto"])
        self.assertIn("Projetos sem total confirmado\nAurora", r["texto"])
        self.assertNotIn("652 páginas", r["texto"])

    def test_insiste_na_busca_se_agente_so_leu_o_caderno(self):
        self.b.local = True
        self.b.slack = lambda *args: busca(msg(1, "Finalizado"))
        r = self.rodar([{"resposta": "Antigo [1]"}, pedir("Aurora"), {"resposta": "Feito [2]"}])
        self.assertEqual(r["texto"], "Feito [1]")
        self.assertEqual(r["fontes"][0]["texto"], "Finalizado")

    def test_resposta_sem_fontes_do_slack_nao_passa_pelo_caderno(self):
        self.b.local = True
        self.b.slack = lambda *args: busca(msg(1))
        r = self.rodar([pedir("Aurora"), {"resposta": "Não documentado [1, 99]"}])
        self.assertFalse(r["ok"])
        self.assertIn("sem uma resposta com fontes", r["error"])

    def test_limites_e_ultima_rodada(self):
        self.b.slack = lambda *args: busca(msg(args[1]), total=990)
        r = self.rodar([pedir("uma"), {"resposta": "resultado [2]", "abrir": [2]}], chamadas=2, por_rodada=4)
        self.assertEqual([r["pesquisa"][k] for k in ("max_chamadas", "minutos", "paginas", "motivo")],
                         [2, 3, 4, "chamadas"])
        self.assertTrue(self.b.rodadas[1]["ultima"])
        self.assertEqual(r["pesquisa"]["cortes"], 1)
        self.assertEqual([f["texto"] for f in r["fontes"]], ["nota 2"])

    def test_repeticao_sem_progresso_e_teto_de_paginas(self):
        self.b.slack = lambda *args: busca(msg(args[1]), total=1000)
        r = self.rodar([pedir("uma"), pedir("UMA"), {"resposta": "resultado [1]"}])
        self.assertEqual([r["pesquisa"][k] for k in ("chamadas", "paginas", "cortes", "motivo")],
                         [3, 5, 1, "sem_progresso"])
        self.assertEqual(r["buscas"], ["uma"])

    def test_prazo_no_slack_e_resultado_parcial(self):
        relogio = [0.]
        def slack(q, *args):
            relogio[0] += 20 if q == "início" else 60
            return busca(msg(1, "30 páginas entregues"))
        self.b.slack = slack
        with patch.object(pesquisa.time, "monotonic", side_effect=lambda: relogio[0]):
            r = self.rodar([pedir("início"), pedir("outra", contagens=[registro("A", 1, 30, "30 páginas")])],
                           "Quantas páginas?", minutos=1)
        self.assertEqual(r["pesquisa"]["motivo"], "tempo")
        self.assertIn("Confirmado · 30", r["texto"])
        self.assertEqual([x["timeout"] for x in self.b.rodadas], [60, 40])
        self.assertEqual([x[2] for x in self.b.pedidos], [45, 40])

    def test_limite_slack_para_de_ler_sem_inventar_buscas(self):
        self.b.slack = lambda *args: {"ok": False, "error": "ratelimited"}
        r = self.rodar([{"buscas": [{"q": "A"}, {"q": "B"}]}, {"resposta": "Chute sem fonte"}])
        self.assertEqual([r["pesquisa"][k] for k in ("paginas", "falhas", "motivo")], [1, 1, "limite"])
        self.assertFalse(r["ok"])
        self.assertEqual([a["q"] for a in self.b.avisos if "q" in a], ["A"])

    def test_pode_parar_durante_a_chamada(self):
        def parar(i, kw):
            self.b.parar_consulta("id")
            return pedir("depois de parar") if kw["cancelar"]() else {}
        self.rodar(parar)
        self.assertEqual(len(self.b.avisos), 1)
        self.assertEqual(self.b.pedidos, [])

    def test_troca_de_agente(self):
        def trocar(i, kw):
            agentes.configurar({"tipo": "codex" if kw["agente"]["tipo"] == "claude" else "claude"})
            return pedir("outra")
        r = self.rodar(trocar)
        self.assertFalse(r["ok"])
        self.assertEqual(r["pesquisa"]["motivo"], "agente")
        self.assertEqual(self.b.pedidos, [])

    def test_erro_do_agente(self):
        r = self.rodar([{"_erro": "agente:formato"}])
        self.assertFalse(r["ok"])
        self.assertEqual(r["pesquisa"]["motivo"], "erro")

    def test_sem_slack_nao_chama_o_agente(self):
        self.b.online = False
        r = self.rodar([], "Quantas páginas?")
        self.assertFalse(r["ok"])
        self.assertEqual([r["pesquisa"][k] for k in ("chamadas", "max_chamadas", "minutos", "motivo")],
                         [0, 3, 3, "sem_slack"])


if __name__ == "__main__":
    unittest.main()
