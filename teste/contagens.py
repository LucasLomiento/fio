#!/usr/bin/env python3
"""python3 teste/contagens.py — registros e fontes fictícios, sem Slack ou agente."""
from __future__ import annotations

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import contagens, idioma


class Contagens(unittest.TestCase):
    def setUp(self):
        self.addCleanup(idioma.usar, idioma.atual())
        idioma.usar("pt")
        self.fontes = []

    def registro(self, texto, quantidade, projeto="Aurora", escopo="", categoria="confirmado", unidade="páginas", trecho=None):
        n = len(self.fontes) + 1
        self.fontes.append({"channel": "C1", "ts": f"{n}.0", "texto": texto[:240], "inteiro": texto})
        return dict(projeto=projeto, escopo=escopo, categoria=categoria, unidade=unidade,
                    fonte=n, quantidade=quantidade, trecho=trecho or texto)

    def calcular(self, *registros, unidade="páginas"):
        return contagens.consolidar(list(registros), self.fontes, unidade)

    def test_soma_categorias_independentes(self):
        dados = [self.registro("Migramos 120 páginas", 120, escopo="EN"),
                 self.registro("90 páginas entregues", 90, escopo="ES"),
                 self.registro("Já foram 25 páginas até agora", 25, "Sol", categoria="parcial"),
                 self.registro("Por volta de 450 páginas", 450, "Sol", categoria="estimado"),
                 self.registro("Meta de 600 páginas", 600, "Lua", categoria="previsto")]
        r = self.calcular(*dados)
        self.assertEqual(r["totais"], {"confirmado": 210, "parcial": 25, "estimado": 450, "previsto": 600})
        self.assertEqual((r["aceitos"], r["pendentes"], r["projetos_confirmados"]), (5, 0, []))
        self.assertIn("Confirmado · 210 páginas", r["texto"])
        self.assertIn("Sem total do projeto", r["texto"])
        self.assertIn("Aurora — 210 (EN — 120 [1], ES — 90 [2])", r["texto"])
        self.assertIn("previsto · Lua — 600 [5]", r["memoria"])
        self.assertNotIn("1400", r["texto"])

    def test_repetir_rodada_ou_fonte_nao_duplica(self):
        a = self.registro("Migramos 1.250 páginas", 1250, "Órbita", "Inglês")
        b = self.registro("1,250 pages delivered", 1250, "#orbita", "EN", unidade="pages")
        c = self.registro("1 250 páginas entregadas", 1250, "Projeto Orbita", "ES")
        self.fontes[1]["channel"] = "D2"
        r = self.calcular(a, b, c, a, c)
        self.assertEqual((r["totais"], r["aceitos"], r["pendentes"]), ({"confirmado": 2500}, 2, 0))
        self.assertEqual(r["projetos_confirmados"], [])
        self.assertNotIn("[2]", r["texto"])

    def test_validacao_de_unidade_e_chave_do_projeto(self):
        for unidade in ("páginas", "tickets", "artigos publicados", "pull requests", "e-mails"):
            self.assertTrue(contagens.unidade_valida(unidade))
        for unidade in (None, [], "", "porcentagem", "20", "páginas in:#privado", "sites -com", "site\ncliente", "total"):
            self.assertFalse(contagens.unidade_valida(unidade))
        for projeto in ("#orbita-dev", "Órbita Dev", "Projeto Órbita_dev", "Project orbita-dev"):
            self.assertEqual(contagens.chave_projeto(projeto), "orbita dev")

    def test_conflito_em_outra_rodada_retira_valor(self):
        a = self.registro("12 páginas entregues", 12, escopo="lote 1")
        b = self.registro("20 páginas entregues", 20, "Sol")
        self.assertEqual(self.calcular(a, b)["totais"], {"confirmado": 32})
        c = self.registro("Entregamos 14 páginas", 14, escopo="Lote 1")
        r = self.calcular(a, b, c, c)
        self.assertEqual((r["totais"], r["projetos_confirmados"]), ({"confirmado": 20}, ["Sol"]))
        self.assertEqual((r["aceitos"], r["pendentes"]), (1, 2))
        self.assertIn("Conflitos fora da soma", r["texto"])
        self.assertIn("12 [1]", r["texto"])
        self.assertIn("14 [3]", r["texto"])
        self.assertIn("CONFLITO", r["memoria"])

    def test_total_geral_e_totais_de_projeto_ja_incluem_as_partes(self):
        a = self.registro("Total geral de 180 páginas", 180, "")
        b = self.registro("Entregues 100 páginas", 100)
        c = self.registro("Migramos 40 páginas", 40, escopo="EN")
        d = self.registro("Migramos 60 páginas", 60, escopo="PT")
        e = self.registro("Migramos 80 páginas", 80, "Sol")
        for dados in ((a, b, c, d, e), (c, e, b, a, d), (e, d, c, b), (c, d, e)):
            self.assertEqual(self.calcular(*dados)["totais"], {"confirmado": 180})
        self.assertIn("já estão incluídas", self.calcular(a, b, c, d, e)["texto"])
        self.assertEqual(self.calcular(a)["projetos_confirmados"], [])
        self.assertEqual(self.calcular(a, c, d, e)["projetos_confirmados"], ["Sol"])
        self.assertEqual(self.calcular(a, b, c, d, e)["projetos_confirmados"], ["Aurora", "Sol"])
        self.assertEqual(self.calcular(dict(b, projeto=""))["totais"], {})
        baixo = self.registro("Entregamos 50 páginas", 50)
        self.assertEqual(self.calcular(baixo, c, d)["totais"], {})

    def test_ocorrencia_unica_na_fonte_mesmo_se_mudarem_a_chave(self):
        a = self.registro("Sol entregou 15 páginas", 15, "Sol")
        b = dict(a, projeto="Lua", trecho="15 páginas")
        self.assertEqual(self.calcular(a, b)["totais"], {})
        c = self.registro("Sol entregou 15 páginas. Lua entregou 19 páginas.", 15, "Sol", trecho="Sol entregou 15 páginas")
        d = dict(c, projeto="Lua", quantidade=19, trecho="Lua entregou 19 páginas")
        self.assertEqual(self.calcular(c, d)["totais"], {"confirmado": 34})

    def test_renumerar_preserva_fontes_e_lacunas(self):
        from fio.consulta import citadas
        a = self.registro("Previsão de 110 páginas", 110, categoria="previsto")
        b = self.registro("Reunião marcada", 999)
        c = self.registro("Entregamos 22 páginas", 22, "Sol")
        d = self.registro("Entregamos 90 páginas", 90)
        texto, fontes = citadas(self.calcular(a, b, c, d)["texto"], self.fontes)
        self.assertEqual([(f["n"], f["ts"]) for f in fontes], [(1, "3.0"), (2, "4.0"), (3, "1.0")])
        self.assertIn("Sol — 22 [1]", texto)
        self.assertIn("Aurora — 110 [3]", texto)
        self.assertNotIn("999", texto)
        self.assertTrue(all("inteiro" not in f for f in fontes))

    def test_escopos_sobrepostos(self):
        en = self.registro("Foram migradas 50 páginas em inglês", 50, escopo="EN")
        for outro in ("EN + PT", "lote 1", "inglês e espanhol", "EN-US"):
            with self.subTest(outro=outro):
                b = self.registro("Foram migradas 70 páginas", 70, escopo=outro)
                self.assertEqual(self.calcular(en, b)["totais"], {})
        total = self.registro("100 páginas migradas", 100, escopo="todos os idiomas")
        self.assertEqual(self.calcular(en, total)["totais"], {"confirmado": 100})
        pt_es = self.registro("Migramos 70 páginas", 70, escopo="PT + ES")
        self.assertEqual(self.calcular(dict(en, escopo="EN + PT"), pt_es)["totais"], {})

    def test_mesma_mensagem_com_varias_linhas_e_estados(self):
        for separador in ("\n", " ⏎ ", ". ", ", ", " e "):
            with self.subTest(separador=separador):
                texto = "Estimativa de 650 páginas" + separador + "Páginas migradas: 120"
                a = self.registro(texto, 650, categoria="estimado", trecho="Estimativa de 650 páginas")
                b = dict(a, quantidade=120, categoria="confirmado", trecho="Páginas migradas: 120")
                self.assertEqual(self.calcular(a, b)["totais"], {"confirmado": 120, "estimado": 650})
        c = self.registro("A planilha mostra 12 páginas entregues", 12)
        self.assertEqual(self.calcular(c)["totais"], {"confirmado": 12})

    def test_so_vale_trecho_literal_com_unidade_e_fonte_real(self):
        self.fontes.extend([{"texto": "Migramos 10 páginas", "ts": "1", "channel": "C"},
                            {"inteiro": "Migramos 10 páginas", "ts": None, "channel": "C"}])
        a = self.registro("Migramos 10 páginas", 10)
        casos = [dict(a, fonte=n) for n in [1, 2, 4, -1, 0, True, "3", None]]
        casos += [dict(a, quantidade=n) for n in [9, 11, "10", 10.0, -1, True, None]]
        casos += [None, [], {}, dict(a, categoria=[]), dict(a, categoria="incerto"), dict(a, unidade="arquivos"),
                  dict(a, trecho="Entregamos 10 páginas"), dict(a, trecho="10"), dict(a, projeto="Aurora [1]"),
                  dict(a, escopo="incerto"), dict(a, projeto=None), dict(a, unidade={})]
        r = self.calcular(*casos)
        self.assertEqual((r["totais"], r["aceitos"], r["pendentes"]), ({}, 0, len(casos)))
        self.assertNotIn("[1]", r["texto"])
        self.assertEqual(self.calcular(a)["totais"], {"confirmado": 10})

    def test_recorte_nao_trunca_numero_nem_apaga_incerteza(self):
        for texto in ("112 páginas", "1.012 páginas", "1,12 páginas", "-12 páginas", "8 a 12 páginas",
                      "12 páginas?", "Previsão de 12 páginas", "cerca de 12 páginas", "Parcial de 12 páginas",
                      "Não entregamos 12 páginas", "faltam 12 páginas", "pelo menos 12 páginas", "12 páginas a migrar",
                      "12 páginas a entregar", "12 páginas por idioma", "15 ou 12 páginas", "12 páginas em cada lote"):
            with self.subTest(texto=texto):
                a = self.registro(texto, 12, trecho="12 páginas")
                self.assertEqual(self.calcular(a)["totais"], {})
        for texto in ("12% das páginas", "12,5 páginas", "15/12 páginas", "12 a 14 páginas", "12 páginas e 15 itens",
                      "Páginas: 12 mil"):
            with self.subTest(texto=texto):
                self.assertEqual(self.calcular(self.registro(texto, 12))["totais"], {})

    def test_progresso_de_migracao_nao_serve_de_total_entregue(self):
        for de in (" de ", " of ", " out of ", "/", " / "):
            with self.subTest(de=de):
                texto = "Japonês · 407" + de + "652 páginas"
                a = self.registro(texto, 407, categoria="parcial")
                self.assertEqual(self.calcular(a)["totais"], {"parcial": 407})
                b = dict(a, quantidade=652, categoria="confirmado", trecho="652 páginas")
                self.assertEqual(self.calcular(b, dict(a, categoria="confirmado"))["totais"], {})
        a = self.registro("407 de 200 páginas", 407, categoria="parcial")
        self.assertEqual(self.calcular(a)["totais"], {})

    def test_outras_unidades_e_zero_explicito(self):
        for unidade, texto, q in (("mensagens", "Foram 24 mensagens", 24), ("tickets", "Fechamos 0 tickets", 0),
                                  ("páginas migradas", "Migramos 120 páginas", 120),
                                  ("artigos", "Publicado 1 artigo", 1), ("arquivos", "Entregamos 17 files", 17)):
            with self.subTest(unidade=unidade):
                a = self.registro(texto, q, unidade=unidade)
                self.assertEqual(self.calcular(a, unidade=unidade)["totais"], {"confirmado": q})
        self.assertEqual(self.calcular()["totais"], {})
        self.assertEqual(self.calcular()["pendentes"], 0)

    def test_idiomas(self):
        a = self.registro("Migramos 17 páginas", 17)
        for ling, unidade, titulo, nenhuma in (("pt", "páginas", "Confirmado", "Não encontrei"),
                                              ("en", "pages", "Confirmed", "I found no"),
                                              ("es", "páginas", "Confirmado", "No encontré")):
            idioma.usar(ling)
            self.assertIn(f"{titulo} · 17 {unidade}", self.calcular(a, unidade=unidade)["texto"])
            self.assertIn(nenhuma, self.calcular(unidade=unidade)["texto"])


if __name__ == "__main__":
    unittest.main()
