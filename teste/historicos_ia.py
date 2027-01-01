"""Amostras fictícias dos históricos de trabalho. Nenhuma conta é usada."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import historicos_ia as h, projetos, segredos

T = "2026-12-30T20:15:00Z"


def linha(tipo, **x):
    return {"timestamp": T, "type": tipo, "payload": x}


def evento(k, **x):
    return linha("event_msg", type=k, **x)


def item(k, **x):
    return linha("response_item", type=k, **x)


class Historicos(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.projeto = self.base / "projeto"
        self.projeto.mkdir()
        self.codex = self.base / "codex" / "sessions" / "2026" / "12" / "30" / "rollout-abc.jsonl"
        self.codex.parent.mkdir(parents=True)
        self.gemini = self.base / ".gemini" / "tmp" / "azul" / "chats" / "session-xyz.jsonl"
        self.gemini.parent.mkdir(parents=True)
        env = patch.dict(os.environ, CODEX_HOME=str(self.base / "codex"), GEMINI_CLI_HOME=str(self.base))
        env.start()
        self.addCleanup(env.stop)

    def gravar(self, p, *linhas):
        p.write_text("\n".join(json.dumps(l) for l in linhas) + "\n", encoding="utf-8")

    def cab(self, **kwargs):
        return linha("session_meta", cwd=str(self.base), **kwargs)

    def test_conversas_e_datas(self):
        self.gravar(self.codex, self.cab())
        self.gravar(self.gemini, {"sessionId": "x"})
        arquivo = self.gemini.with_suffix(".json.bak")
        arquivo.touch()
        os.utime(self.codex, (51, 51))
        self.assertEqual(set(h.conversas(51)), {(str(self.codex), 51), (str(self.gemini), self.gemini.stat().st_mtime)})
        self.assertEqual([p for p, _ in h.conversas(52)], [str(self.gemini)])
        self.assertEqual(h.agente(self.codex), "Codex CLI")
        self.assertEqual(h.agente(self.gemini), "Gemini CLI")
        self.assertIsNone(h.agente(arquivo))
        self.assertIsNone(h.agente(self.base / "claude.jsonl"))

    def test_codex_usa_falas_visiveis_so_uma_vez_e_workdir(self):
        self.gravar(self.codex,
            self.cab(source="cli", base_instructions="ocultar"),
            linha("turn_context", cwd=str(self.base), developer_instructions="ocultar"),
            item("message", role="user", content=[{"type":"input_text","text":"# AGENTS.md instructions\nocultar"}]),
            item("message", role="user", content=[{"type":"input_text","text":"<environment_context>ocultar"}]),
            item("message", role="user", content=[{"type":"input_text","text":"Ajuste o menu"}]),
            evento("item_completed", item={"type":"UserMessage","content":[{"type":"text","text":"Ajuste o menu"}]}),
            evento("user_message", message="Ajuste o menu"),
            item("reasoning", summary="ocultar"),
            item("agent_message", content="ocultar"),
            evento("item_completed", item={"type":"AgentMessage","phase":"commentary","content":"ocultar"}),
            item("function_call", name="exec_command", arguments=json.dumps({"cmd":"ocultar","workdir":"projeto"})),
            item("function_call_output", output="ocultar"),
            item("message", role="assistant", phase="final_answer", content=[{"type":"output_text","text":"Menu pronto"}]),
            evento("item_completed", item={"type":"AgentMessage","phase":"final_answer","content":[{"type":"Text","text":"Menu pronto"}]}),
            evento("task_complete", last_agent_message="Menu pronto"))
        self.assertEqual(h.comeco(self.codex), str(self.base))
        falas = list(h.eventos(self.codex))
        self.assertEqual([x["type"] for x in falas], ["user", "assistant", "assistant"])
        self.assertEqual(projetos._pedido(falas[0]), "Ajuste o menu")
        self.assertEqual(falas[1]["message"]["content"][0]["input"], {"file_path": str(self.projeto)})
        self.assertEqual(projetos._texto_de(falas[2]["message"]["content"]), "Menu pronto")
        self.assertNotIn("ocultar", str(falas))

    def test_codex_coleta_caminhos_sem_comandos_nem_diffs(self):
        self.gravar(self.codex, self.cab(), evento("user_message", message="Arrume os links. API_KEY=ocultar"),
            item("custom_tool_call", name="exec",
                 input='store("raiz", "projeto"); tools.exec_command({cmd:"ocultar",workdir:"projeto"})'),
            item("custom_tool_call", name="apply_patch", input="*** Update File: projeto/a.md\n@@\n+ocultar"),
            item("function_call", name="shell_command", arguments=json.dumps({"command": "cd projeto && echo ocultar"})),
            evento("agent_message", phase="commentary", message="ocultar"),
            evento("agent_message", phase="final_answer", message="Pronto. A senha é ocultar"),
            evento("task_complete"))
        falas = list(h.eventos(self.codex))
        self.assertEqual([x["message"]["content"][0]["input"]["file_path"] for x in falas[1:-1]],
                         [str(self.projeto), str(self.projeto / "a.md"), str(self.projeto)])
        self.assertNotIn("ocultar", str(falas))
        self.assertIn(segredos.marca(), str(falas))

    def test_codex_arquivo_parcial_linha_grande_e_troca_de_pasta(self):
        self.gravar(self.codex, self.cab(), linha("turn_context", cwd=str(self.projeto)),
                    item("message", role="user", content="Prepare o material"),
                    item("function_call_output", output="ocultar" * 120000),
                    item("message", role="assistant", content="Pronto"),
                    item("message", role="user", content="E a revisão?"),
                    item("message", role="assistant", content="Já revisei"))
        with self.codex.open("a", encoding="utf-8") as f:
            f.write('{"incompleto"')
        falas = list(h.eventos(self.codex))
        self.assertEqual([x["cwd"] for x in falas], [str(self.projeto)]*4)
        self.assertEqual([projetos._texto_de(x["message"]["content"]) for x in falas],
                         ["Prepare o material", "Pronto", "E a revisão?", "Já revisei"])

    def test_ignora_subagentes_automacao_e_arquivos_ausentes(self):
        self.assertFalse(list(h.eventos(self.codex)))
        for extra in ({"source":{"subagent":"thread_spawn"}}, {"parent_thread_id":"outra"}, {"source":"exec"}):
            self.gravar(self.codex, self.cab(**extra), evento("user_message", message="ocultar"))
            self.assertIsNone(h.comeco(self.codex))
            self.assertFalse(list(h.eventos(self.codex)))
        self.gravar(self.gemini, {"kind":"subagent","cwd":str(self.base)}, {"type":"user","timestamp":T,"content":"ocultar"})
        self.assertIsNone(h.comeco(self.gemini))
        self.assertFalse(list(h.eventos(self.gemini)))

    def test_gemini_jsonl_usa_marcador_e_conteudo_visivel(self):
        (self.gemini.parent.parent / ".project_root").write_text(str(self.base)+"\n")
        self.gravar(self.gemini, {"sessionId":"abc","projectHash":"x"},
            {"type":"user","timestamp":T,"content":"<session_context>ocultar"},
            {"type":"user","timestamp":T,"content":"ocultar","displayContent":[{"text":"Melhore a busca"}]},
            {"type":"gemini","timestamp":T,"content":"ocultar","toolCalls":[
                {"name":"write_file","args":{"file_path":"projeto/busca","content":"ocultar"},"result":"ocultar"}]},
            {"type":"gemini","timestamp":T,"thoughts":["ocultar"],"content":[
                {"thought":True,"text":"ocultar"},{"text":"Busca pronta"}]})
        self.assertEqual(h.comeco(self.gemini), str(self.base))
        falas = list(h.eventos(self.gemini))
        self.assertEqual(projetos._pedido(falas[0]), "Melhore a busca")
        self.assertEqual(falas[1]["message"]["content"][0]["input"], {"file_path":str(self.projeto / "busca")})
        self.assertEqual(projetos._texto_de(falas[2]["message"]["content"]), "Busca pronta")
        self.assertNotIn("ocultar", str(falas))

    def test_gemini_ignora_turno_desfeito_e_automacao_do_fio(self):
        self.gravar(self.gemini, {"sessionId":"x", "cwd":str(self.projeto)},
                    {"type":"user","timestamp":T,"content":"Pedido do Fio (texto em JSON)\\nocultar"},
                    {"type":"gemini","timestamp":T,"content":"ocultar"},
                    {"id":"a","type":"user","timestamp":T,"content":"Ajuste o atalho"},
                    {"id":"b","type":"gemini","timestamp":T,"content":"Pronto."},
                    {"id":"c","type":"user","timestamp":T,"content":"ocultar"},
                    {"id":"d","type":"gemini","timestamp":T,"content":"ocultar"},
                    {"$rewindTo":"c"})
        falas = list(h.eventos(self.gemini))
        self.assertEqual([x["type"] for x in falas], ["user", "assistant"])
        self.assertNotIn("ocultar", str(falas))

    def test_gemini_json_e_registro_de_projetos(self):
        p = self.gemini.with_suffix(".json")
        self.gravar(p, {"projectHash":"opaco","messages":[
            {"type":"user","timestamp":T,"content":"Faça o ajuste"},
            {"type":"gemini","timestamp":T,"content":"Pronto."}]})
        self.assertIsNone(h.comeco(p))
        self.assertEqual(list(h.eventos(p)), [])
        self.gravar(self.base / ".gemini" / "projects.json", {"projects":{str(self.projeto):"azul"}})
        self.assertEqual(h.comeco(p), str(self.projeto))
        self.assertEqual([x["type"] for x in h.eventos(p)], ["user","assistant"])


if __name__ == "__main__":
    unittest.main()
