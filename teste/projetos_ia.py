"""Liga os históricos a uma pasta, com conversas fictícias iniciadas em três lugares."""
import datetime as dt
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import projetos


class ProjetosIA(unittest.TestCase):
    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.base = Path(pasta.name).resolve()
        self.raiz = self.base / "Work"
        self.projeto = self.raiz / "clientes" / "blueskynetworks"
        self.vizinha = self.raiz / "sites"
        self.claude = self.base / "claude" / "projects" / "c" / "sessao.jsonl"
        self.codex = self.base / "codex" / "sessions" / "rollout-teste.jsonl"
        self.gemini = self.base / ".gemini" / "tmp" / "azul" / "chats" / "session-abc.json"
        for p in (self.projeto, self.vizinha, self.claude.parent, self.codex.parent, self.gemini.parent):
            p.mkdir(parents=True)
        ambiente = patch.dict(os.environ, FIO_SEM_WSL="1", CLAUDE_CONFIG_DIR=str(self.base / "claude"),
                              CODEX_HOME=str(self.base / "codex"), GEMINI_CLI_HOME=str(self.base))
        ambiente.start()
        self.addCleanup(ambiente.stop)
        self.inicio = dt.datetime(2025, 1, 1, tzinfo=dt.timezone.utc).timestamp()
        self.addCleanup(projetos._da_sessao.cache_clear)

    def ler(self, **opcoes):
        return projetos.feito([str(self.projeto)], self.inicio, assunto="Blue Sky Networks", **opcoes)

    def gravar(self, arquivo, *linhas):
        with arquivo.open("w", encoding="utf-8") as f:
            for n, linha in enumerate(linhas):
                f.write(json.dumps({"timestamp": f"2025-01-02T00:00:{n:02}Z", **linha}) + "\n")

    def test_tres_assistentes_pasta_acima_outra_pasta_e_proprio_projeto(self):
        self.gravar(self.claude,
            {"type":"user", "cwd":str(self.raiz), "message":{"content":"Corrija a tabela"}},
            {"type":"assistant", "cwd":str(self.raiz), "message":{"content":[
                {"type":"tool_use","name":"Edit","input":{"file_path":"clientes/blueskynetworks/links.md"}}]}},
            {"type":"assistant","message":{"content":[{"type":"text","text":"Tabela pronta"}]}},
            {"type":"user","cwd":str(self.raiz),"message":{"content":"Outro pedido"}},
            {"type":"assistant","message":{"content":[{"type":"text","text":"conteúdo indevido"}]}})
        self.gravar(self.codex,
            {"type":"session_meta","payload":{"cwd":str(self.vizinha)}},
            {"type":"event_msg","payload":{"type":"user_message","message":"Revise o menu"}},
            {"type":"response_item","payload":{"type":"function_call","name":"exec_command",
              "arguments":json.dumps({"workdir":"../clientes/blueskynetworks","cmd":"não expor o comando"})}},
            {"type":"event_msg","payload":{"type":"task_complete","last_agent_message":"Menu pronto"}})
        self.gravar(self.gemini, {"cwd":str(self.projeto), "messages":[
            {"type":"user","timestamp":"2025-01-02T00:01:00Z","content":"Trocar o rodapé"},
            {"type":"gemini","timestamp":"2025-01-02T00:01:01Z","content":"Rodapé corrigido"}]})
        r = self.ler()
        self.assertEqual({i["agente"] for i in projetos.para_tela(r)}, {"Claude Code","Codex CLI","Gemini CLI"})
        self.assertEqual({i["pasta"] for i in projetos.conhecidas()}, {str(p) for p in [self.projeto,self.raiz,self.vizinha]})
        material = projetos.para_claude(r)
        for texto in ("Tabela pronta","Menu pronto","Rodapé corrigido"):
            self.assertIn(texto, material)
        for texto in ("Outro pedido","indevido","não expor"):
            self.assertNotIn(texto, material)
        with patch.object(projetos, "_eventos", side_effect=AssertionError("releu sem mudança")):
            self.assertEqual(projetos.para_claude(self.ler()), material)

    def test_so_o_nome_pede_selecao_explicita_e_nao_manda_o_resto(self):
        def conversa(fim):
            self.gravar(self.claude,
                {"type":"user","cwd":str(self.vizinha),"message":{"content":"Ajustar BlueSky"}},
                {"type":"assistant","message":{"content":[{"type":"text","text":fim}]}},
                {"type":"user","cwd":str(self.vizinha),"message":{"content":"BlueSkyway"}},
                {"type":"assistant","message":{"content":[{"type":"text","text":"frase indevida"}]}},
                {"type":"user","cwd":str(self.vizinha),"isCompactSummary":True,
                 "message":{"content":"resumo indevido "+str(self.projeto)}})
        conversa("Busca revisada")
        r = self.ler(fundo=True)
        [sugestao] = projetos.para_tela(r)
        self.assertTrue(sugestao["revisar"])
        self.assertEqual(sugestao["onde"], self.vizinha.name)
        self.assertEqual(projetos.sobre(r), [])
        self.assertEqual(projetos.para_claude(r), "")
        incluir = [sugestao["id"]]
        material = projetos.para_claude(r, incluir=incluir)
        self.assertIn("Busca revisada", material)
        self.assertNotIn("indevida", material)
        self.assertEqual(projetos.para_claude(r, fora=incluir, incluir=incluir), "")
        conversa("Outra resposta")
        self.assertEqual(projetos.para_claude(self.ler(), incluir=incluir), "")

    def test_nao_aceita_pasta_parecida_nem_turno_anterior_ao_periodo(self):
        self.gravar(self.claude,
            {"type":"user","cwd":str(self.vizinha),"message":{"content":"Antes","role":"user"},"timestamp":"2024-01-01T00:00:00Z"},
            {"type":"assistant","cwd":str(self.vizinha),"message":{"content":[{"type":"tool_use","input":{"path":str(self.projeto)}}]}},
            {"type":"user","cwd":str(self.vizinha),"message":{"content":"Verifique outro diretório"}},
            {"type":"assistant","cwd":str(self.vizinha),"message":{"content":[
                {"type":"tool_use","input":{"file_path":str(self.projeto)+"-old/a.md"}},
                {"type":"tool_use","input":{"command":f"cat {self.projeto}/../outro/a.md"}}]}})
        self.assertEqual(self.ler()["itens"], [])


if __name__ == "__main__":
    unittest.main()
