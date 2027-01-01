#!/usr/bin/env python3
"""python3 teste/pesquisa_agente.py — rodadas de pesquisa com processos de teste e HTTP sem rede."""
from __future__ import annotations

from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import agentes, claude, contagens, idioma

PARCIAL = {"resposta": None, "buscas": [{"q": "Aurora", "ordem": "recentes"}], "abrir": [12],
           "memoria": "Aurora [12], falta a versão final."}
API = {"tipo": "api", "url": "http://127.0.0.1/v1", "modelo": "geral", "modelos": {"perguntas": "especial"}}


def rodada(**mudancas):
    dados = dict(me_nome="Ana", pergunta="E as páginas migradas?",
                 historico=[{"q": "Aurora?", "r": "Previsão [357].", "acoes": ["ação antiga"]}],
                 pessoas="Lia <@U1>", sabe="[1] Um resumo.", achadas=["[12] Aurora entregou 8 páginas. TOKEN=segredo123"],
                 feitas=[{"q": "entregas", "nota": "2 páginas lidas"}, {"q": "", "nota": "thread [11] já lida"}],
                 memoria="Versão preliminar [11]", contagens="quantidades anteriores", unidade="",
                 projetos=["Aurora", "Boreal"], ultima=False, restante=5, timeout=5, cancelar=lambda: False)
    return claude.pesquisar(**{**dados, **mudancas})


class Rodadas(unittest.TestCase):
    def setUp(self):
        self.addCleanup(agentes.configurar, agentes.atual())
        self.addCleanup(setattr, claude, "_ultima", claude.ultima_chamada())
        self.addCleanup(agentes.registrar_modelo, agentes.modelo_informado())
        self.addCleanup(claude.definir_estilo, claude._ESTILO)
        self.addCleanup(idioma.usar, idioma.atual())
        idioma.usar("pt")
        claude.definir_estilo({"guia": "guia particular"})
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        self.cli = Path(pasta.name) / "teste.py"
        self.inicio = self.cli.with_suffix(".pid")
        self.cli.write_text('import os, pathlib, time\n'
                            'pathlib.Path(__file__).with_suffix(".pid").write_text(str(os.getpid()))\n'
                            'time.sleep(8)\n', encoding="utf-8")
        ambiente = patch.dict(os.environ, {"FIO_CLAUDE": str(self.cli), "FIO_CODEX": str(self.cli),
                                           "FIO_GEMINI": str(self.cli), "PYTHONUTF8": "1",
                                           "FIO_API_KEY": "", "OPENAI_API_KEY": "", "ANTHROPIC_API_KEY": "",
                                           "GEMINI_API_KEY": "", "CLAUDE_CODE_OAUTH_TOKEN": ""})
        ambiente.start()
        self.addCleanup(ambiente.stop)

    def test_pesquisa_envia_memoria_sem_acoes_guia_ou_segredos(self):
        agentes.configurar({"tipo": "claude", "modelo": "geral", "modelos": {"perguntas": "especial"}})
        with patch.object(claude, "_executar_claude", return_value=PARCIAL) as chamar:
            self.assertEqual(rodada(), PARCIAL)
        sistema, pedido, schema, prazo, modelo = chamar.call_args.args
        self.assertTrue(0 < prazo <= 5)
        self.assertEqual(modelo, "especial")
        self.assertEqual(set(schema["required"]), set(PARCIAL))
        self.assertEqual(set(schema["properties"]), set(PARCIAL))
        self.assertIn("acoes", claude._CONSULTA_SCHEMA["required"])
        for esperado in ("Versão preliminar [11]", "[12] Aurora", "Previsão.", "2 páginas lidas",
                         "thread [11] já lida", "Lia <@U1>", "[escondido]", "até 5 chamadas"):
            self.assertIn(esperado, pedido)
        for ausente in ("[357]", "ação antiga", "guia particular", "segredo123", "quantidades anteriores", "Boreal"):
            self.assertNotIn(ausente, sistema + pedido)
        self.assertFalse(claude.ultima_chamada()["guia"])
        self.assertEqual(claude.ultima_chamada()["funcao"], "perguntas")

    def test_contagem_api_envia_unidade_projetos_e_contagens(self):
        agentes.configurar(API)
        item = {"projeto": "Aurora", "escopo": "", "quantidade": 8, "unidade": "páginas", "fonte": 12,
                "categoria": "confirmado", "trecho": "Aurora entregou 8 páginas."}
        resposta = dict(PARCIAL, resposta="Falta confirmar Boreal.", abrir=[], buscas=[],
                        projetos=["Aurora", "Boreal"], unidade="páginas", contagens=[item])
        corpo = {"model": "especial-v2", "choices": [{"message": {"content": json.dumps(resposta)}}]}
        with patch.object(agentes.request, "build_opener") as abrir:
            envio = abrir.return_value.open
            envio.return_value = BytesIO(json.dumps(corpo).encode())
            self.assertEqual(rodada(unidade="páginas", ultima=True, restante=0), resposta)
            dados = json.loads(envio.call_args.args[0].data)
        self.assertEqual(dados["model"], "especial")
        self.assertEqual(claude.ultima_chamada()["modelo"], "especial-v2")
        schema = dados["response_format"]["json_schema"]["schema"]
        self.assertEqual(set(schema["required"]), set(resposta))
        self.assertEqual(schema["properties"]["contagens"], contagens.SCHEMA)
        self.assertIn(contagens.INSTRUCOES, dados["messages"][0]["content"])
        for trecho in ("Boreal", "UNIDADE PEDIDA: páginas", "quantidades anteriores", "Não há mais buscas"):
            self.assertIn(trecho, dados["messages"][1]["content"])

    def test_recusa_resposta_fora_do_esquema_inclusive_no_claude(self):
        agentes.configurar(None)
        for resposta in (None, dict(PARCIAL, acoes=["enviar"]), dict(PARCIAL, abrir=[True]), {"memoria": ""}):
            with patch.object(claude, "_executar_claude", return_value=resposta):
                self.assertEqual(rodada(), {"_erro": "agente:formato"})
                self.assertFalse(claude.ultima_chamada()["ok"])

    def test_sucesso_em_cada_cli_sem_mensagens_na_linha_de_comando(self):
        self.cli.write_text(
            'import json, sys\n'
            'assert "Aurora" not in str(sys.argv)\n'
            f'r = {PARCIAL!r}\n'
            'if "app-server" in sys.argv:\n'
            '    def emitir(**x): print(json.dumps(x), flush=True)\n'
            '    for linha in sys.stdin:\n'
            '        x = json.loads(linha)\n'
            '        if x["method"] == "initialized": continue\n'
            '        if x["method"] != "turn/start":\n'
            '            emitir(id=x["id"], result={"thread":{"id":"f","ephemeral":True},"config":{},"isolatedDynamicTools":True})\n'
            '            continue\n'
            '        assert "Aurora" in linha and "segredo123" not in linha\n'
            '        emitir(id=x["id"],result={"turn":{"id":"t"}})\n'
            '        emitir(method="item/completed",params={"threadId":"f","turnId":"t","item":{"type":"agentMessage","text":json.dumps(r)}})\n'
            '        emitir(method="turn/completed",params={"threadId":"f","turn":{"id":"t","status":"completed"}})\n'
            '        sys.exit(0)\n'
            'entrada = sys.stdin.read()\n'
            'assert "Aurora" in entrada and "segredo123" not in entrada\n'
            'if "-p" in sys.argv: r = {"structured_output": r}\n'
            'elif "--extensions" in sys.argv: r = {"response": json.dumps(r)}\n'
            'print(json.dumps(r))\n', encoding="utf-8")
        for tipo in ("claude", "codex", "gemini"):
            with self.subTest(tipo=tipo):
                agentes.configurar({"tipo": tipo})
                self.assertEqual(rodada(), PARCIAL)

    def test_sem_tempo_ou_cancelada_nao_envia(self):
        with patch.object(claude, "_run") as rodar:
            self.assertEqual(rodada(cancelar=lambda: True), {"_erro": "cancelado"})
            self.assertEqual(rodada(timeout=0), {"_erro": "tempo esgotado"})
            rodar.assert_not_called()

    def test_trocar_de_agente_cancela_e_nunca_redireciona_a_pesquisa(self):
        agentes.configurar(API)
        original = agentes.atual()
        outro = dict(API, url="http://localhost:9000/v1")
        agentes.configurar(outro)
        with patch.object(agentes, "executar") as enviar:
            self.assertEqual(rodada(agente=original), {"_erro": "cancelado"})
            enviar.assert_not_called()

        def trocar(texto):
            agentes.configurar(outro)
            return texto

        # A troca ocorre depois da primeira verificação e é desfeita antes do envio.
        def voltar(config):
            agentes.configurar(original)
            return ""

        agentes.configurar(original)
        with patch.object(claude.segredos, "esconder", side_effect=trocar), \
                patch.object(agentes, "validar", side_effect=voltar), \
                patch.object(agentes, "executar", return_value=PARCIAL) as enviar:
            self.assertEqual(rodada(agente=original), PARCIAL)
            self.assertEqual(enviar.call_args.args[0]["url"], API["url"])
            self.assertEqual(enviar.call_args.args[0]["modelo"], "especial")
        self.assertEqual(original, API)

    def test_parar_encerra_cada_cli_mesmo_com_escrita_bloqueada(self):
        for tipo in ("claude", "codex", "gemini"):
            with self.subTest(tipo=tipo):
                self.inicio.unlink(missing_ok=True)
                agentes.configurar({"tipo": tipo})
                processos = []
                popen = subprocess.Popen

                def criar(*args, **opcoes):
                    processos.append(popen(*args, **opcoes))
                    return processos[-1]

                with patch.object(subprocess, "Popen", side_effect=criar):
                    r = rodada(cancelar=self.inicio.exists, achadas=["[12] " + "texto longo " * 10000])
                self.assertEqual(r, {"_erro": "cancelado"})
                self.assertEqual(int(self.inicio.read_text()), processos[0].pid)
                self.assertIsNotNone(processos[0].returncode)
                self.assertNotEqual(processos[0].returncode, 0)

    def test_tempo_do_cli(self):
        agentes.configurar({"tipo": "codex"})
        antes = time.monotonic()
        self.assertEqual(rodada(timeout=0.2), {"_erro": "tempo esgotado"})
        self.assertLess(time.monotonic() - antes, 3)

    def test_api_interrompe_leitura_ao_parar_e_ao_esgotar_o_tempo(self):
        agentes.configurar(API)
        for parar in (True, False):
            with self.subTest(parar=parar):
                lendo, fechou = threading.Event(), threading.Event()

                class RespostaLenta(BytesIO):
                    def read(self, *args):
                        lendo.set()
                        fechou.wait(5)
                        return b""

                s = Mock()
                s.makefile.return_value = RespostaLenta(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\n")
                s.shutdown.side_effect = lambda _: fechou.set()
                with patch("socket.create_connection", return_value=s) as conectar:
                    antes = time.monotonic()
                    r = rodada(cancelar=lambda: parar and lendo.is_set(), timeout=3 if parar else 0.3)
                    self.assertLess(time.monotonic() - antes, 2)
                self.assertTrue(lendo.is_set() and fechou.is_set())
                self.assertEqual(r, {"_erro": "cancelado" if parar else "tempo esgotado"})
                self.assertEqual(conectar.call_count, 1)

    def test_parar_antes_de_conectar_nao_envia_depois(self):
        agentes.configurar(API)
        iniciou, liberar, fechou = threading.Event(), threading.Event(), threading.Event()
        s = Mock()
        s.close.side_effect = fechou.set

        def conectar(*args):
            iniciou.set()
            liberar.wait(4)
            return s

        with patch("socket.create_connection", side_effect=conectar):
            try:
                self.assertEqual(rodada(cancelar=iniciou.is_set), {"_erro": "cancelado"})
            finally:
                liberar.set()
            self.assertTrue(fechou.wait(2))
        s.sendall.assert_not_called()


if __name__ == "__main__":
    unittest.main()
