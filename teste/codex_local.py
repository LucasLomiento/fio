#!/usr/bin/env python3
"""Integração opcional do app-server real com uma Responses API simulada, em rede isolada.

Linux: unshare --user --map-root-user --net sh -c 'ip link set lo up && exec python3 -B teste/codex_local.py'
"""
from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import socket
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import agentes
from fio.sessao_codex import SessaoCodex

CODEX = "/usr/bin/codex"
SISTEMA = "Teste local do Fio. Responda só com o JSON pedido."
ESQUEMA = {"type": "object", "properties": {"lote": {"type": "integer"}},
           "required": ["lote"], "additionalProperties": False}


def eventos(n):
    texto = json.dumps({"lote": n})
    item = {"id": f"msg_{n}", "role": "assistant", "type": "message", "status": "completed",
            "content": [{"type": "output_text", "text": texto, "annotations": []}]}
    resposta = {"id": f"resp_{n}", "status": "in_progress", "output": []}
    partes = [
        {"type": "response.created", "response": resposta},
        {"type": "response.output_item.added", "output_index": 0, "item": {**item, "status": "in_progress", "content": []}},
        {"type": "response.output_text.delta", "item_id": item["id"], "output_index": 0, "content_index": 0, "delta": texto},
        {"type": "response.output_item.done", "output_index": 0, "item": item},
        {"type": "response.completed", "response": {**resposta, "status": "completed", "output": [item],
                                                    "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}},
    ]
    return "".join("event: " + e["type"] + "\ndata: " + json.dumps(e) + "\n\n" for e in partes).encode()


class Modelo(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path.startswith("/v1/mcp"):
            self.server.outros.append(self.path)
        self.send_error(404)

    def do_POST(self):
        if self.path != "/v1/responses":
            self.server.outros.append(self.path)
            self.send_error(404)
            return
        dados = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.pedidos.append(dados)
        corpo = eventos(len(self.server.pedidos))
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)


def mensagens(pedido):
    return [(m.get("role"), p.get("text")) for m in pedido["input"] if m.get("type") == "message" for p in m["content"]]


@unittest.skipUnless(sys.platform == "linux" and os.access(CODEX, os.X_OK), "requer /usr/bin/codex no Linux")
class CodexLocal(unittest.TestCase):
    def test_duas_rodadas_e_chamada_avulsa(self):
        try:
            interfaces = {nome for _, nome in socket.if_nameindex()}
        except OSError:
            self.skipTest("não foi possível confirmar o isolamento da rede")
        if interfaces != {"lo"}:
            self.skipTest("requer rede isolada, veja o comando no início do arquivo")
        self.addCleanup(agentes.registrar_modelo, agentes.modelo_informado())
        with tempfile.TemporaryDirectory(dir="/tmp") as pasta, ThreadingHTTPServer(("127.0.0.1", 0), Modelo) as servidor:
            servidor.pedidos = []
            servidor.outros = []
            url = f"http://127.0.0.1:{servidor.server_port}/v1"
            home = Path(pasta) / ".codex"
            home.mkdir()
            # Uma configuração herdada deve ser desativada antes que o Codex tente conectar.
            (home / "AGENTS.md").write_text("INSTRUÇÃO INDEVIDA", encoding="utf-8")
            (home / "config.toml").write_text(f'[mcp_servers.ficticio]\nurl = "{url}/mcp"\n', encoding="utf-8")
            env = {"HOME": pasta, "CODEX_HOME": str(home), "PATH": "/usr/bin:/bin", "LANG": "C.UTF-8",
                   "OPENAI_API_KEY": "somente-teste-local", "OPENAI_BASE_URL": url}
            processo = threading.Thread(target=servidor.serve_forever, daemon=True)
            processo.start()
            try:
                with patch.dict(os.environ, env, clear=True), patch.object(tempfile, "tempdir", pasta), \
                        patch.object(agentes, "_comando", side_effect=lambda tipo: [CODEX, "-c", f'openai_base_url="{url}"']):
                    sessao = SessaoCodex({"tipo": "codex", "modelo": "gpt-6.3-astra"})
                    with patch.object(sessao, "_enviar", wraps=sessao._enviar) as stdio:
                        try:
                            for n, pedido in enumerate(("Mensagem fictícia Aurora", "E a Boreal?"), 1):
                                r = sessao.executar(SISTEMA, pedido, ESQUEMA, 12, lambda: False,
                                                  effort="low" if n == 1 else "high")
                                self.assertEqual(r, {"lote": n}, f"{r}, {len(servidor.pedidos)} chamadas locais")
                        finally:
                            sessao.fechar()
                    c = agentes.normalizar({"tipo":"codex", "modelo":"gpt-6.2-sol"})
                    avulsa = agentes.executar(c, SISTEMA, "Apenas a mensagem", None, 12)
                    self.assertEqual(avulsa, {"texto": json.dumps({"lote": 3})})
            finally:
                servidor.shutdown()
                processo.join(timeout=2)
            chamadas = [c.args[0] for c in stdio.call_args_list]
            inicios = [m["params"] for m in chamadas if m.get("method") == "thread/start"]
            rodadas = [m["params"] for m in chamadas if m.get("method") == "turn/start"]
            self.assertEqual(len(inicios), 1)
            self.assertIs(inicios[0]["ephemeral"], True)
            self.assertIs(inicios[0]["isolatedDynamicTools"], True)
            self.assertEqual(inicios[0]["dynamicTools"], [])
            self.assertEqual(inicios[0]["sandbox"], "read-only")
            self.assertEqual(inicios[0]["approvalPolicy"], "never")
            self.assertIs(inicios[0]["config"]["mcp_servers"]["ficticio"]["enabled"], False)
            self.assertEqual(servidor.outros, [])
            self.assertFalse(Path(inicios[0]["cwd"]).exists())
            self.assertFalse(list((home / "sessions").rglob("*.jsonl")))
            self.assertEqual(len(rodadas), 2)
            self.assertEqual(rodadas[0]["threadId"], rodadas[1]["threadId"])
            self.assertEqual(rodadas[1]["input"], [{"type": "text", "text": "E a Boreal?"}])
            self.assertEqual(len(servidor.pedidos), 3)
            for r in servidor.pedidos:
                self.assertFalse(r.get("tools"))
                self.assertNotIn("INSTRUÇÃO INDEVIDA", str(r))
                self.assertIs(r["store"], False)
            avulsa = servidor.pedidos[-1]
            self.assertEqual(avulsa["model"], "gpt-6.2-sol")
            self.assertIn(("user", "Apenas a mensagem"), mensagens(avulsa))
            self.assertNotIn("Aurora", str(avulsa))
            sessao = servidor.pedidos[:2]
            self.assertEqual([p["effort"] for p in rodadas], ["low", "high"])
            self.assertEqual({p["model"] for p in sessao}, {"gpt-6.3-astra"})
            self.assertEqual([p["reasoning"]["effort"] for p in sessao], ["low", "high"])
            for r in sessao:
                self.assertIn(("developer", SISTEMA), mensagens(r))
                self.assertIn(("developer", agentes.INSTRUCOES_CODEX), mensagens(r))
                self.assertEqual(r["text"]["format"]["schema"], ESQUEMA)
            textos = mensagens(servidor.pedidos[1])
            self.assertIn(("user", "Mensagem fictícia Aurora"), textos)
            self.assertIn(("assistant", json.dumps({"lote": 1})), textos)
            self.assertIn(("user", "E a Boreal?"), textos)


if __name__ == "__main__":
    unittest.main()
