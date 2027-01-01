#!/usr/bin/env python3
"""python3 teste/sessao_claude.py — processo de teste local, sem conta ou rede."""
from __future__ import annotations

import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import agentes, claude, sistema
from fio.sessao_claude import SessaoClaude


def esquema(chave):
    return {"type": "object", "additionalProperties": False,
            "properties": {chave: {"type": "integer"}}, "required": [chave]}


PROGRAMA = r'''
import json, os, sys, time
from pathlib import Path

args = sys.argv[1:]
def valor(flag):
    return args[args.index(flag) + 1]
def emitir(**dados):
    print(json.dumps(dados), flush=True)

assert all(flag in args for flag in ("-p", "--no-session-persistence", "--strict-mcp-config",
                                      "--verbose", "--disable-slash-commands"))
assert "--json-schema" not in args and "--resume" not in args
assert valor("--input-format") == valor("--output-format") == "stream-json"
assert valor("--model") == "modelo-teste"
effort = valor("--effort")
assert effort in ("low", "medium", "high")
assert valor("--tools") == valor("--setting-sources") == ""
assert valor("--permission-mode") == "dontAsk" and "--no-chrome" in args
assert json.loads(valor("--settings"))["disableAllHooks"] is True
assert os.environ["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] == os.environ["CLAUDE_CODE_SAFE_MODE"] == "1"
assert "FIO_API_KEY" not in os.environ and "OPENAI_API_KEY" not in os.environ
base = (valor("--system-prompt") if "--system-prompt" in args else
        Path(valor("--system-prompt-file")).read_text(encoding="utf-8"))
assert base == "Base fixa" and "privado" not in str(args)
emitir(type="system", subtype="init", model="modelo-inicial")
chave = None
i = 0
for linha in sys.stdin:
    pedido = json.loads(linha)
    if pedido["type"] == "control_request":
        assert pedido["request"]["subtype"] == "apply_flag_settings"
        novo = pedido["request"]["settings"]["effortLevel"]
        assert effort != novo and novo in ("low", "medium", "high")
        effort = novo
        emitir(type="control_response", response={"subtype": os.environ.get("TESTE_CONTROLE", "success"),
                                                  "request_id": pedido["request_id"]})
        continue
    i += 1
    assert pedido["type"] == "user" and pedido["parent_tool_use_id"] is None
    assert pedido["message"]["role"] == "user"
    texto = pedido["message"]["content"]
    assert "JSON puro" in texto
    acao = texto.splitlines()[0]
    if acao.startswith("esforço "):
        assert acao == "esforço " + effort
    presente = '{"type":"object"' in texto
    if presente:
        chave = json.loads(texto.splitlines()[-1])["required"][0]
    if acao == "mesmo":
        assert not presente
    if acao == "novo":
        assert presente
    if acao == "compactar":
        emitir(type="system", subtype="compact_boundary")
        chave = None
    if acao == "esperar":
        Path(__file__).with_suffix(".inicio").touch()
        time.sleep(10)
    if acao == "sair":
        print("privado" * 15000, file=sys.stderr)
        break
    if acao == "permissão":
        emitir(type="control_request", request={"subtype": "can_use_tool"})
        continue
    if acao == "ferramenta":
        emitir(type="system", subtype="init", tools=["post_message"])
        continue
    if acao == "mcp":
        emitir(type="system", subtype="init", mcp_servers=[{"name":"externo"}])
        continue
    emitir(type="assistant", message={"content": [{"type": "text", "text": "parcial"}]})
    final = {"type": "result", "subtype": "success", "is_error": False,
             "user_message_uuids": [pedido["uuid"]], "result": json.dumps({chave or "n": i})}
    if i == 2:
        final["modelUsage"] = {"modelo-real": {}}
    if acao == "outro":
        final["user_message_uuids"] = ["turno-diferente"]
    if acao == "inválido":
        final["result"] = '{"turno":true}'
    if acao == "extra":
        final["structured_output"] = {"turno": i, "acoes": ["proibido"]}
    if acao == "login":
        final.update(is_error=True, result="Not logged in · /login · privado")
    emitir(**final)
'''


class Sessao(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        fake = Path(d.name) / "simulado.py"
        fake.write_text(PROGRAMA, encoding="utf-8")
        self.inicio = fake.with_suffix(".inicio")
        self.addCleanup(agentes.registrar_modelo, agentes.modelo_informado())
        cmd = patch.object(sistema, "claude_cmd", return_value=[sys.executable, str(fake)])
        self.cmd = cmd.start()
        self.addCleanup(cmd.stop)
        ambiente = patch.dict(os.environ, {"FIO_API_KEY": "teste", "OPENAI_API_KEY": "teste",
                                           "CLAUDE_CODE_OAUTH_TOKEN": "", "ANTHROPIC_API_KEY": "", "PYTHONUTF8": "1"})
        ambiente.start()
        self.addCleanup(ambiente.stop)
        self.nova()

    def nova(self):
        self.sessao = SessaoClaude({"tipo": "claude", "modelo": "modelo-teste"})
        self.addCleanup(self.sessao.fechar)

    def pedir(self, texto, chave="turno", timeout=3, cancelar=None, effort="medium"):
        return self.sessao.executar("Base fixa", texto, esquema(chave), timeout, cancelar, effort=effort)

    def test_esforco_por_pedido_sem_reiniciar_o_processo(self):
        for n, effort in enumerate(("low", "high", "high", "medium", "low"), 1):
            self.assertEqual(self.pedir("esforço " + effort, effort=effort), {"turno": n})
        self.cmd.assert_called_once()

    def test_cli_recusa_mudanca_de_esforco(self):
        os.environ["TESTE_CONTROLE"] = "error"
        self.assertEqual(self.pedir("esforço medium"), {"turno": 1})
        self.assertEqual(self.pedir("esforço low", effort="low"), {"_erro": "agente:cli"})
        self.assertTrue(self.sessao.fechada)

    def test_processo_unico_ate_fechar_e_esquema_por_turno(self):
        self.assertEqual(self.pedir("novo\nprivado 🧵"), {"turno": 1})
        self.assertEqual(agentes.modelo_informado(), "modelo-inicial")
        p, pasta = self.sessao._processo, Path(self.sessao._pasta.name)
        self.assertEqual(self.pedir("mesmo"), {"turno": 2})
        self.assertEqual(agentes.modelo_informado(), "modelo-real")
        self.assertEqual(self.pedir("novo", "n"), {"n": 3})
        self.assertEqual(self.pedir("compactar", "n"), {"n": 4})
        self.assertEqual(self.pedir("novo", "n"), {"n": 5})
        self.assertIs(p, self.sessao._processo)
        self.assertIsNone(p.poll())
        self.sessao.fechar()
        self.sessao.fechar()
        self.assertIsNotNone(p.returncode)
        self.assertFalse(pasta.exists())
        self.assertTrue(self.sessao.fechada)
        self.assertEqual(self.pedir("novo"), {"_erro": "cancelado"})
        self.cmd.assert_called_once()
        self.nova()
        self.assertEqual(self.pedir("novo"), {"turno": 1})

    def test_parar_e_tempo_esgotado(self):
        self.assertEqual(self.pedir("esperar", cancelar=self.inicio.exists), {"_erro": "cancelado"})
        self.assertTrue(self.sessao.fechada)
        self.nova()
        self.assertEqual(self.pedir("esperar", timeout=0.2), {"_erro": claude.TEMPO_ESGOTADO})
        self.assertTrue(self.sessao.fechada)

    def test_nova_conversa_durante_leitura_nao_mistura_turnos(self):
        saida = []
        lendo = threading.Thread(target=lambda: saida.append(self.pedir("esperar", timeout=6)))
        lendo.start()
        fim = time.monotonic() + 3
        while not self.inicio.exists() and time.monotonic() < fim:
            time.sleep(0.01)
        self.assertTrue(self.inicio.exists())
        self.assertEqual(self.pedir("segundo", timeout=0.05), {"_erro": claude.TEMPO_ESGOTADO})
        self.assertFalse(self.sessao.fechada)
        self.sessao.fechar()
        lendo.join(2)
        self.assertEqual(saida, [{"_erro": "cancelado"}])

    def test_falhas_encerram_sem_repassar_dados(self):
        for texto, erro in (("inválido", "agente:formato"), ("extra", "agente:formato"), ("outro", "agente:formato"),
                            ("login", "agente:login"), ("sair", "agente:cli"), ("permissão", "agente:cli"),
                            ("ferramenta", "agente:cli"), ("mcp", "agente:cli")):
            with self.subTest(texto=texto):
                self.nova()
                self.assertEqual(self.pedir(texto), {"_erro": erro})
                self.assertTrue(self.sessao.fechada)

    def test_sem_tempo_ou_cancelada_antes_de_abrir(self):
        self.assertEqual(self.pedir("novo", timeout=0), {"_erro": claude.TEMPO_ESGOTADO})
        self.nova()
        self.assertEqual(self.pedir("novo", cancelar=lambda: True), {"_erro": "cancelado"})
        self.cmd.assert_not_called()

    def test_cli_ausente(self):
        self.cmd.return_value = [str(self.inicio.parent / "ausente")]
        self.assertEqual(self.pedir("novo"), {"_erro": claude.SEM_CLAUDE})
        self.assertTrue(self.sessao.fechada)


if __name__ == "__main__":
    unittest.main()
