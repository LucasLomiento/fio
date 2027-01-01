#!/usr/bin/env python3
"""python3 teste/agentes.py — transportes sem Slack, sem login e sem rede."""
from __future__ import annotations

from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib import error

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import agentes, claude, idioma, sistema

ESQUEMA = {"type": "object", "properties": {"n": {"type": "integer"}},
           "additionalProperties": False, "required": ["n"]}
API = {"tipo": "api", "modelo": "modelo/v1", "url": "https://servidor.invalid/v1"}
# Executável local que confere a separação entre instruções e dados, o isolamento e o stdin.
PROGRAMA = r'''
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
assert "FIO_API_KEY" not in os.environ
assert "privado" not in str(args)
if args[0] == "app-server":
    assert "features.shell_tool=false" in args and "features.apps=false" in args
    assert "features.goals=false" in args and "skills.include_instructions=false" in args
    assert 'web_search="disabled"' in args
    def emitir(**d):
        print(json.dumps(d), flush=True)
    for linha in sys.stdin:
        x = json.loads(linha)
        m, p = x["method"], x["params"]
        if m == "initialized": continue
        if m == "initialize": emitir(id=x["id"],result={})
        if m == "config/read": emitir(id=x["id"],result={"config":{}})
        if m == "thread/start":
            assert p["model"] == "modelo-A" and p["sandbox"] == "read-only"
            assert p["baseInstructions"].startswith("Seu papel")
            assert p["isolatedDynamicTools"] and p["dynamicTools"] == [] and p["ephemeral"]
            emitir(id=x["id"],result={"thread":{"id":"f","ephemeral":True},"isolatedDynamicTools":True})
        if m == "turn/start":
            pedido = p["input"][0]["text"]
            assert "privado" in pedido and "senha123" not in pedido and "[escondido]" in pedido
            assert "effort" not in p
            if "outputSchema" in p: assert p["outputSchema"]["required"] == ["n"]
            texto = '{"n":42}' if "outputSchema" in p else "resposta"
            emitir(id=x["id"],result={"turn":{"id":"t"}})
            emitir(method="item/completed",params={"threadId":"f","turnId":"t","item":{"type":"agentMessage","text":texto}})
            emitir(method="turn/completed",params={"threadId":"f","turn":{"id":"t","status":"completed"}})
else:
    pedido = sys.stdin.read()
    assert "privado" in pedido and "senha123" not in pedido and "[escondido]" in pedido
    assert args[args.index("--model") + 1] == "modelo-A"
    assert "@" not in pedido and "@arquivo" in json.loads(pedido.split("\n", 1)[1])
    assert args[args.index("--extensions") + 1] == "none"
    assert 'decision = "deny"' in Path(args[args.index("--policy") + 1]).read_text()
    ajustes = json.loads(Path(".gemini/settings.json").read_text())
    assert ajustes["hooksConfig"]["enabled"] is False and ajustes["extensions"]["enabled"] is False
    assert ajustes["tools"]["core"] == ajustes["mcp"]["allowed"] == [args[args.index("--allowed-mcp-server-names")+1]]
    sistema = Path(os.environ["GEMINI_SYSTEM_MD"]).read_text(encoding="utf-8")
    assert sistema.startswith("Seu papel")
    print(json.dumps({"response": "```json\n{\"n\":42}\n```" if "properties" in sistema else "resposta"}))
'''


class Agentes(unittest.TestCase):
    def setUp(self):
        self.addCleanup(setattr, claude, "_ultima", claude.ultima_chamada())
        self.addCleanup(agentes.registrar_modelo, agentes.modelo_informado())
        self.addCleanup(agentes.configurar, agentes.atual())
        self.addCleanup(idioma.usar, idioma.atual())
        idioma.usar("pt")
        agentes.configurar(None)
        ambiente = patch.dict(os.environ, {"FIO_API_KEY": "", "OPENAI_API_KEY": "", "PYTHONUTF8": "1"})
        ambiente.start()
        self.addCleanup(ambiente.stop)

    def test_claude_padrao_e_modelo(self):
        self.assertEqual(agentes.atual(), {"tipo": "claude", "modelo": "", "url": ""})
        os.environ["FIO_API_KEY"] = "chave"
        with patch.object(sistema, "claude_cmd", return_value=["claude"]), patch("subprocess.run") as rodar:
            rodar.return_value = subprocess.CompletedProcess([], 0, '{"result":"ok"}')
            for config, modelo in [(None, "sonnet"), ({"tipo": "claude", "modelo": "outro"}, "outro")]:
                agentes.configurar(config)
                self.assertEqual(claude._run("s", "p", None, modelo="sonnet"), {"texto": "ok"})
                args = rodar.call_args.args[0]
                self.assertEqual(args[args.index("--model") + 1], modelo)
                self.assertIn("--strict-mcp-config", args)
                self.assertIn("--disable-slash-commands", args)
                self.assertEqual(args[args.index("--tools") + 1], "")
                self.assertEqual(rodar.call_args.kwargs["input"], "p")
                self.assertEqual(rodar.call_args.kwargs["env"]["CLAUDE_CODE_SAFE_MODE"], "1")
                self.assertNotIn("FIO_API_KEY", rodar.call_args.kwargs["env"])

    def test_ambiente_sem_tokens_de_chats_ou_configuracao_de_ferramentas(self):
        proibidas = ("FIO_SLACK_PORT", "SLACK_TOKEN", "SLACK_BOT_TOKEN", "FIO_API_KEY", "MCP_URL",
                     "CHAT_API_KEY", "NODE_OPTIONS", "DISCORD_TOKEN", "CODEX_THREAD_ID", "GOOGLE_CHAT_TOKEN")
        chaves = {"claude":"CLAUDE_CODE_OAUTH_TOKEN", "codex":"OPENAI_API_KEY", "gemini":"GEMINI_API_KEY"}
        ambiente = dict.fromkeys((*proibidas, *chaves.values()), "somente-teste")
        for tipo, chave in chaves.items():
            env = agentes.isolar_ambiente(ambiente, tipo)
            self.assertFalse(set(env) & set(proibidas))
            self.assertEqual(set(env) & set(chaves.values()), {chave})

    def test_padroes_por_funcao_sem_alterar_o_perfil(self):
        for tipo, leitura, geral, perguntas in (("codex", "gpt-6-luna", "gpt-6.2-sol", "gpt-6.3-astra"),
                                               ("gemini", "flash", "pro", "pro")):
            agentes.configurar({"tipo": tipo})
            with patch.object(agentes, "executar", return_value={"texto": "ok"}) as rodar:
                for funcao in agentes.FUNCOES:
                    with self.subTest(tipo=tipo, funcao=funcao):
                        modelo = {"leitura": leitura, "perguntas": perguntas}.get(funcao, geral)
                        self.assertEqual(claude.PADROES_AGENTES[tipo][funcao], modelo)
                        claude._run("s", "p", None, funcao=funcao)
                        self.assertEqual(rodar.call_args.args[0]["modelo"], modelo)
                        self.assertEqual(claude.ultima_chamada()["modelo"], modelo)
                        self.assertEqual(agentes.atual(), {"tipo": tipo, "modelo": "", "url": ""})

    def test_validacao_e_estado(self):
        self.assertEqual(agentes.normalizar(dict(API, chave="secreta", api_key="oculta")), API)
        for url in ("https://host/v1", "https://host/v1/chat/completions", "http://localhost:100/v1", "http://[::1]/v1"):
            self.assertFalse(agentes.validar(dict(API, url=url)), url)
        for url in ("http://remoto", "https://nome:senha@host", "https://host?secret=chave", "file:///etc", "https://[",
                    "http://127.0.0.1.exemplo", "https://x:porta", "https://x:99999", "/", "https://host/" + "a"*600):
            self.assertTrue(agentes.validar(dict(API, url=url)), url)
        for c in ({"tipo": "api"}, {"tipo": "inventado"}, {"tipo": "codex", "modelo": "--config"}, []):
            agentes.configurar(c)
            with patch("subprocess.run") as rodar:
                self.assertEqual(claude._run("s", "p", None), {"_erro": "agente:config"})
                rodar.assert_not_called()
        self.assertFalse(agentes.status(API)["ok"])
        self.assertTrue(agentes.status(dict(API, url="http://127.0.0.1/v1"))["ok"])

    def test_clis_sem_ferramentas_com_e_sem_esquema(self):
        with tempfile.TemporaryDirectory() as pasta:
            fake = Path(pasta) / "agente falso.py"
            fake.write_text(PROGRAMA, encoding="utf-8")
            os.environ["FIO_API_KEY"] = "fora-do-ambiente"
            for tipo in ("codex", "gemini"):
                with self.subTest(tipo=tipo):
                    os.environ["FIO_" + tipo.upper()] = str(fake)
                    agentes.configurar({"tipo": tipo, "modelo": "modelo-A"})
                    self.assertTrue(agentes.status()["ok"])
                    for esquema, esperado in [(ESQUEMA, {"n": 42}), (None, {"texto": "resposta"})]:
                        self.assertEqual(claude._run("Seu papel", "/privado @arquivo TOKEN=senha123", esquema), esperado)

    def test_clis_erros_sem_expor_conversa_ou_mudar_de_provedor(self):
        for tipo in ("codex", "gemini"):
            agentes.configurar({"tipo": tipo})
            with patch.object(agentes, "_comando", return_value=[]):
                self.assertFalse(agentes.status()["ok"])
                self.assertTrue(claude.sem_conta(claude._run("s", "p", None)["_erro"]))
            if tipo == "codex":
                with patch("fio.sessao_codex.SessaoCodex.executar") as rodar:
                    for erro in ("tempo esgotado", "agente:login"):
                        rodar.return_value = {"_erro": erro}
                        self.assertEqual(claude._run("s", "p", None, timeout=1), {"_erro": erro})
                    self.assertEqual(rodar.call_count, 2)
                continue
            with patch.object(agentes, "_comando", return_value=[tipo]), patch("subprocess.run") as rodar:
                rodar.side_effect = subprocess.TimeoutExpired([], 1)
                self.assertEqual(claude._run("s", "p", None, timeout=1), {"_erro": "tempo esgotado"})
                self.assertEqual(rodar.call_args.kwargs["timeout"], 1)
                self.assertFalse(rodar.call_args.kwargs["cwd"].exists())
                rodar.side_effect = None
                rodar.return_value = subprocess.CompletedProcess([], 1, "", "401 mensagem privada")
                self.assertEqual(claude._run("s", "p", None), {"_erro": "agente:login"})
                self.assertEqual(rodar.call_count, 2)

    def test_codex_guia_separado_do_slack_e_modelo_da_sessao(self):
        agentes.configurar({"tipo": "codex"})
        self.addCleanup(claude.definir_estilo, claude._ESTILO)
        claude.definir_estilo({"guia": "Use frases curtas.", "frases": ["beleza!"],
                               "exemplos": [{"contexto": "horário?", "resposta": "às nove!"}]})
        guia = []
        def executar(sessao, sistema, pedido, *args):
            self.assertEqual(sessao.modelo, claude.PADROES_AGENTES["codex"]["escrita"])
            self.assertNotIn("beleza!", pedido)
            self.assertIn("texto do Slack", pedido)
            self.assertIn("pedido atual", pedido)
            guia.append(sistema)
            sessao.modelo = "modelo-real"
            return {"texto": "ok"}

        with patch("fio.sessao_codex.SessaoCodex._rodada", executar):
            r = claude.reescrever("Ana", "#site", [{"text": "texto do Slack"}], "esboço", "pedido atual")
        self.assertEqual(r["texto"], "ok")
        self.assertEqual(agentes.modelo_informado(), "modelo-real")
        ultima = claude.ultima_chamada()
        self.assertEqual((ultima["funcao"], ultima["guia"], ultima["modelo"]), ("escrita", True, "modelo-real"))
        self.assertNotIn("texto do Slack", str(ultima))
        self.assertIn("Use frases curtas.", guia[0])
        self.assertIn("beleza!", guia[0])
        self.assertIn("às nove!", guia[0])
        self.assertNotIn("texto do Slack", guia[0])

    def test_gemini_modelo_so_quando_unico(self):
        agentes.configurar({"tipo": "gemini"})
        with patch.object(agentes, "_comando", return_value=["gemini"]), patch("subprocess.run") as rodar:
            for modelos, esperado in [({"gemini-test": {}}, "gemini-test"), ({"um": {}, "dois": {}}, ""), ({}, "")]:
                out = json.dumps({"response": "ok", "stats": {"models": modelos}})
                rodar.return_value = subprocess.CompletedProcess([], 0, out, "")
                self.assertEqual(claude._run("s", "p", None)["texto"], "ok")
                self.assertEqual(agentes.modelo_informado(), esperado)

    def test_gemini_recusa_resultado_com_uso_de_ferramenta(self):
        agentes.configurar({"tipo":"gemini"})
        out = json.dumps({"response":"ignorar", "stats":{"tools":{"totalCalls":1}}})
        with patch.object(agentes, "_comando", return_value=["gemini"]), patch("subprocess.run") as rodar:
            rodar.return_value = subprocess.CompletedProcess([], 0, out, "")
            self.assertEqual(claude._run("s", "p", None), {"_erro":"agente:cli"})

    def test_npm_no_windows_sem_cmd(self):
        with tempfile.TemporaryDirectory() as pasta:
            base = Path(pasta) / "pasta com espaços"
            base.mkdir()
            for tipo, pacote in (("codex", "@openai/codex/bin/codex.js"), ("gemini", "@google/gemini-cli/dist/index.js")):
                atalho = base / (tipo + ".cmd")
                atalho.touch()
                os.environ["FIO_" + tipo.upper()] = str(atalho)
                self.assertFalse(agentes._comando(tipo))
                js = base / "node_modules" / pacote
                js.parent.mkdir(parents=True)
                js.touch()
                (base / "node.exe").touch()
                self.assertEqual(agentes._comando(tipo), [str(base / "node.exe"), str(js)])

    def test_api_chave_por_destino_e_corpo(self):
        os.environ["OPENAI_API_KEY"] = "so-oficial"
        agentes.configurar(API)
        with patch.object(agentes.request, "build_opener") as abrir:
            self.assertEqual(claude._run("s", "p", None), {"_erro": "agente:chave"})
            abrir.assert_not_called()
            for url, chave in (("", "Bearer so-oficial"), ("http://localhost:8080/v1", None),
                               (API["url"] + "/chat/completions", "Bearer outra")):
                if url.startswith("https://"):
                    os.environ["FIO_API_KEY"] = "outra"
                agentes.configurar(dict(API, url=url))
                abrir.return_value.open.return_value = BytesIO(b'{"choices":[{"message":{"content":"{\\"n\\":2}"}}]}')
                self.assertEqual(claude._run("s", "TOKEN=senha123", ESQUEMA), {"n": 2})
                req = abrir.return_value.open.call_args.args[0]
                self.assertEqual(req.get_header("Authorization"), chave)
                self.assertEqual(req.full_url.count("/chat/completions"), 1)
                self.assertIsInstance(abrir.call_args.args[0], agentes._SemRedirecionar)
                self.assertNotIn(b"senha123", req.data)
                self.assertNotIn(b"so-oficial", req.data)
                dados = json.loads(req.data)
                self.assertEqual(dados["model"], API["modelo"])
                self.assertEqual(dados["tool_choice"], "none")
                self.assertNotIn("tools", dados)
                self.assertEqual(dados["response_format"]["json_schema"]["schema"], ESQUEMA)
                self.assertTrue(dados["response_format"]["json_schema"]["strict"])

    def test_api_erros_e_resposta_sem_esquema(self):
        agentes.configurar(API)
        os.environ["FIO_API_KEY"] = "chave"
        with patch.object(agentes.request, "build_opener") as abrir:
            envio = abrir.return_value.open
            envio.return_value = BytesIO(b'{"choices":[{"message":{"content":"texto"}}]}')
            self.assertEqual(claude._run("s", "p", None), {"texto": "texto"})
            self.assertNotIn("response_format", json.loads(envio.call_args.args[0].data))
            for codigo, motivo in ((302, "agente:api"), (401, "agente:login"), (429, "rate limit"), (503, "API error: 503")):
                envio.side_effect = error.HTTPError("", codigo, "dados privados", {}, BytesIO())
                self.assertEqual(claude._run("s", "p", None), {"_erro": motivo})
            envio.side_effect = None
            for retorno in [b'{}', b'{"choices":[{"message":{"content":"{}"}}]}',
                            b'{"choices":[{"finish_reason":"length","message":{"content":"parcial"}}]}']:
                envio.return_value = BytesIO(retorno)
                self.assertEqual(claude._run("s", "p", ESQUEMA), {"_erro": "agente:formato"})
            for extra in ({"tool_calls":[{"type":"function"}]}, {"function_call":{"name":"post"}}, {"role":"tool"}):
                envio.return_value = BytesIO(json.dumps({"choices":[{"message":{"content":"ok", **extra}}]}).encode())
                self.assertEqual(claude._run("s", "p", None), {"_erro":"agente:formato"})

    def test_api_retomada_so_reenvia_textos_da_pessoa_e_da_resposta(self):
        os.environ["FIO_API_KEY"] = "teste"
        with patch.object(agentes.request, "build_opener") as abrir:
            envio = abrir.return_value.open
            envio.return_value = BytesIO(b'{"choices":[{"message":{"content":"ok"}}]}')
            anterior = {"role":"assistant", "content":"resposta", "tool_calls":[{"type":"function"}]}
            self.assertEqual(agentes.executar(API, "s", "p", None, 2, historico=[anterior]), {"texto":"ok"})
            self.assertEqual(json.loads(envio.call_args.args[0].data)["messages"][1],
                             {"role":"assistant", "content":"resposta"})
            for papel in ("system", "tool", "function"):
                r = agentes.executar(API, "s", "p", None, 2, historico=[dict(anterior, role=papel)])
                self.assertEqual(r, {"_erro":"agente:formato"})
            self.assertEqual(envio.call_count, 1)

    def test_api_nunca_segue_redirecionamento(self):
        agentes.configurar(API)
        os.environ["FIO_API_KEY"] = "chave"
        # O opener real recebe o redirecionamento antes de qualquer acesso à rede.
        with patch("urllib.request.HTTPSHandler.https_open") as transporte:
            r = transporte.return_value
            r.code, r.msg = 302, "Found"
            r.info.return_value = {"location": "https://outro.invalid/v1/chat/completions"}
            self.assertEqual(claude._run("s", "p", None), {"_erro": "agente:api"})
            self.assertEqual(transporte.call_count, 1)

    def test_estrito_preserva_campos_ausentes_das_acoes(self):
        original = claude._CONSULTA_SCHEMA
        campos = agentes._estrito(original)["properties"]["acoes"]["items"]
        self.assertEqual(set(campos["required"]), set(campos["properties"]))
        self.assertIn(None, campos["properties"]["cada"]["enum"])
        self.assertEqual(original["properties"]["acoes"]["items"]["required"], ["tipo"])
        d = {"resposta": "ok", "buscas": [], "abrir": [],
             "acoes": [{"tipo": "tarefa_mudar", "itens": ["P1"], "prazo": None, "cada": None}]}
        self.assertEqual(agentes._conferir(d, original)["acoes"], [{"tipo": "tarefa_mudar", "itens": ["P1"]}])
        for r in ({"n": True}, {"n": "3"}, {"n": 3, "extra": 9}, {}, None):
            with self.assertRaises(ValueError):
                agentes._conferir(r, ESQUEMA)


if __name__ == "__main__":
    unittest.main()
