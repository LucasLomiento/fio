"""Relatórios no formato da rotina. Somente exemplos fictícios."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import agentes, claude, relatorio, rotinas
from fio.bridge import Bridge

URL = "https://docs.example.org/azul/preview"
MODELO = f"""*Blue Sky*
Preview: docs.example.org/… ({URL})

• Sidebar order: mirrors the site
• Sidebar names: match the books
Pending:
• Files: waiting for the originals
• Images: limited to 300 px"""
ROTINA = {"nome": "Reports", "titulo": "[Report - 2026-12-16]", "destino": {"nome": "#reports"},
          "contexto": "Blue Sky only. Orange Sky is another team's project. Write in English.",
          "modelos": [{"texto": MODELO.replace("Pending:", "*Pending:*"), "ts": "100.0"},
                      {"texto": MODELO, "ts": "200.0"}]}
NOTAS = "12 páginas migradas. Imagens corrigidas. Navegação por teclado pronta. A busca inclui /resources."
TRABALHO = {"desde": 300, "feito": "Faltam os PDFs originais.", "sobre": ["Images: limited to 300 px"]}


def item(texto, trecho):
    return {"texto": texto, "trecho": trecho}


class Rotina(unittest.TestCase):
    def setUp(self):
        self.addCleanup(agentes.configurar, agentes.atual())
        self.addCleanup(claude.definir_estilo, claude._ESTILO)
        self.addCleanup(setattr, claude, "_ultima", claude.ultima_chamada())
        agentes.configurar({"tipo": "codex"})
        claude.definir_estilo({"guia": "Fale em uma frase.", "exemplos": [{"resposta": "assunto de outro cliente"}]})

    def escrever(self, resposta, notas=NOTAS, **kwargs):
        with patch.object(agentes, "_cli", return_value=(json.dumps(resposta), "")) as cli:
            r = claude.rotina("Ana", ROTINA, ["No new updates."],
                              [{"ts":"210.0","text":"Images: limited to 300 px"}], notas, [],
                              respostas=[{"ts":"310.0","text":"Tradução aguarda aprovação."}],
                              trabalho=TRABALHO, **kwargs)
            self.assertEqual(cli.call_count, 1)
            self.config, self.sistema, self.pedido, self.esquema = cli.call_args.args[:4]
        return r

    def test_relatorio_monta_o_formato_do_modelo_mais_recente(self):
        texto = self.escrever({"link_novo": None,
            "lista_0": [item("• 12 pages migrated", "12 páginas migradas"), item("Images fixed", "Imagens corrigidas"),
                        item("Keyboard navigation ready", "Navegação por teclado pronta"),
                        item("Search includes /resources", "A busca inclui /resources")],
            "lista_1": [item("Translation: waiting for approval", "Tradução aguarda aprovação"),
                        item("PDFs: waiting for originals", "Faltam os PDFs originais")]})["texto"]
        self.assertEqual(texto.splitlines(), ["*Blue Sky*", "Preview: " + URL, "• 12 pages migrated",
                         "• Images fixed", "• Keyboard navigation ready", "• Search includes /resources",
                         "Pending:", "• Translation: waiting for approval", "• PDFs: waiting for originals"])
        self.assertEqual(self.config["modelo"], claude.PADROES_AGENTES["codex"]["escrita"])
        self.assertNotIn("assunto de outro cliente", self.sistema)
        self.assertNotIn("diga isso em uma linha", self.sistema)
        self.assertIn("MODELO ESCOLHIDO (formato principal):\n"+MODELO, self.pedido)
        self.assertIn("ENVIOS ANTERIORES (já comunicados):\nNo new updates.", self.pedido)
        self.assertNotIn("300 px", self.pedido.split("MATERIAL ATUAL\n")[-1])
        self.assertEqual(set(self.esquema["required"]), {"link_novo","lista_0","lista_1"})

    def test_nao_carrega_fatos_antigos_ou_link_inventado(self):
        r = self.escrever({"link_novo": "https://outro.invalid", "lista_0": [],
                           "lista_1": [item("Still limited to 300 px", "Images: limited to 300 px")]}, notas="")
        self.assertEqual(r, {"_erro": "rotina:sem_fatos"})

    def test_so_pendencias_sem_secao_vazia_ou_lacunas(self):
        texto = self.escrever({"link_novo": None, "lista_0": [],
                              "lista_1": [item("Translation: waiting for approval", "Tradução aguarda aprovação"),
                                          item("[[Files]]", "Faltam os PDFs"),
                                          item("Images: 300 px", "Sem fonte atual")]}, notas="")["texto"]
        self.assertEqual(texto, f"*Blue Sky*\nPreview: {URL}\nPending:\n• Translation: waiting for approval")

    def test_pode_atualizar_link_sem_duplicar_rotulo_ou_itens(self):
        m = relatorio.reconhecer([MODELO])
        link = "https://docs.example.org/novo"
        a = item("• Images fixed", "Imagens corrigidas")
        r = m.montar({"link_novo":link,"lista_0":[a,a],"lista_1":[]}, NOTAS + " Preview: " + link)
        self.assertEqual(r["texto"].count("Images fixed"), 1)
        self.assertIn("Preview: " + link, r["texto"])
        self.assertNotIn(URL, r["texto"])
        self.assertNotIn("Pending", r["texto"])
        self.assertNotIn("[[", r["texto"])

    def test_ajuste_explicito_e_modelos_livres(self):
        with patch.object(claude, "_run", return_value={"texto":"One line."}) as run:
            r = claude.rotina("Ana", ROTINA, [], [], "", [], "Draft", "Agora em uma frase", TRABALHO)
            self.assertEqual(r["texto"], "One line.")
            self.assertIsNone(run.call_args.args[2])
        for textos in ([MODELO+"\nOutras informações"], [MODELO, MODELO.replace(URL,URL+"2")],
                       [MODELO, MODELO.replace("Blue Sky","Orange Sky")], ["Olá!"]):
            self.assertIsNone(relatorio.reconhecer(textos))

    def test_busca_apenas_no_destino_e_so_com_fatos_do_periodo(self):
        b = rotinas.RotinasMixin()
        b._slack = lambda: True
        b._preparar = lambda msgs, **kwargs: msgs
        r = {**ROTINA, "destino": {"channel":"C01", "nome":"#reports", "tipo":"canal"}}
        def msg(ts, canal="C01"):
            return {"channel":canal, "text":"Blue Sky", "ts":ts}
        b._call = Mock(return_value={"ok":True, "itens":[msg("401", "C02"), msg("400"), msg("399"),
                                                        msg("399"), msg("300"), msg("299")]})
        novas = b._mensagens_do_projeto(r, 300, [msg("400")])
        self.assertEqual(novas, [msg("399")])
        self.assertIn('in:#reports after:', b._call.call_args.args[0])
        b._call.side_effect = TimeoutError
        self.assertEqual(b._mensagens_do_projeto(r, 300, []), [])
        self.assertEqual(b._mensagens_do_projeto(ROTINA, 300, []), [])
        self.assertEqual(b._call.call_count, 2)

    def test_nome_escrito_junto_na_thread_e_canal_movimentado(self):
        b = rotinas.RotinasMixin()
        b._slack = lambda: True
        b._preparar = lambda msgs, **kwargs: msgs
        r = {**ROTINA, "destino": {"channel":"C01", "nome":"#reports", "tipo":"canal"}}
        def msg(ts, texto):
            return {"channel":"C01", "ts":ts, "thread_ts":"301", "text":texto}
        item1 = msg("420", "BlueSky\n• Files: still waiting")
        item2 = msg("350", "docs.example.org/blue-sky/preview")
        b._call = Mock(side_effect=[
            {"ok":True, "paginas":2, "itens":[msg("425", "Orange Sky"), item1, msg("376","Blue Skyway")]},
            {"ok":True, "itens":[item1, item2, msg("299", "Blue Sky")]}])
        self.assertEqual(b._mensagens_do_projeto(r, 300, []), [item2, item1])
        self.assertIn('Blue*', b._call.call_args.args[0])

    def test_sem_fatos_preserva_o_rascunho_e_avisa(self):
        b = rotinas.RotinasMixin()
        b.store = Mock()
        b.store.data = {"rotinas": {"r1": {**ROTINA, "desde": 1, "repete": {"cada":"dia"}, "vezes": {}}}}
        b._marcar = Mock()
        b.emit = Mock()
        b._nome = lambda: "Ana"
        dados = {"link_novo": None, "lista_0": [], "lista_1": []}
        with patch.object(claude, "_run", return_value=dados):
            b.rotina_escrever("r1", rascunho="Minha edição")
        b.store.set_rascunho_item.assert_not_called()
        self.assertIn("O que entra desta vez", b.emit.call_args.args[1]["error"])
        b._marcar.assert_called_with("r:r1", None)

    def test_sem_pasta_rele_a_thread_e_usa_so_o_projeto_certo(self):
        b = Bridge.__new__(Bridge)
        b.store = Mock()
        b.store.data = {"rotinas": {"r1": {**ROTINA, "vezes": {},
                         "destino":{"nome":"#reports", "channel":"C1", "tipo":"canal"}}}}
        b._me = {"userName":"Ana"}
        b._marcar = Mock()
        b._slack = lambda: True
        b._chat_cache = {("C1","200.0"):{"msgs":[{"ts":"305", "text":"stale"}]}}
        b._ler_chat = Mock(side_effect=[{"mensagens":[]},{"mensagens":[{"ts":"310", "text":"Blue Sky: approval pending"}]}])
        b._call = Mock(return_value={"ok":True, "itens":[
            {"channel":"C1","ts":"320","text":"BlueSky\n• Files: waiting for PDFs","thread_ts":"319"},
            {"channel":"C1","ts":"321","text":"Orange Sky: 3 new articles","thread_ts":"319"}]})
        dados = {"link_novo":None, "lista_0":[], "lista_1":[item("Approval pending","approval pending"),
                item("Files: waiting for PDFs","waiting for PDFs")]}
        with patch.object(rotinas, "desde_quando", return_value=300), patch.object(claude, "_run", return_value=dados) as run:
            b.rotina_escrever("r1")
        material = run.call_args.args[1].split("MATERIAL ATUAL\n")[1]
        self.assertIn("BlueSky", material)
        self.assertNotIn("Orange Sky", material)
        self.assertNotIn("stale", material)
        self.assertNotIn("O QUE FOI FEITO NO PROJETO", material)
        self.assertEqual(b.store.set_rascunho_item.call_args.args[1],
                         f"*Blue Sky*\nPreview: {URL}\nPending:\n• Approval pending\n• Files: waiting for PDFs")

    def test_dados_quebrados_nao_substituem_rascunho(self):
        m = relatorio.reconhecer([MODELO])
        for valor in (None, "Sem alterações", {"texto":"No updates."}, {"lista_0":[{}]}):
            self.assertEqual(m.montar(valor, ""), {"_erro":"agente:formato"})


if __name__ == "__main__":
    unittest.main()
