#!/usr/bin/env python3
"""Conversa entre pedidos, mudança de esforço e limpeza com transportes locais simulados."""
from __future__ import annotations

import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import agentes, claude, nucleo
from fio.sessao_codex import SessaoCodex
from teste.pesquisa import Ponte, msg, busca


CODEX = r'''
import os, json, sys
from pathlib import Path
log = Path(os.environ["TESTE_FIO_LOG"])
assert "app-server" in sys.argv and "--stdio" in sys.argv
assert "features.multi_agent=false" in sys.argv and "features.shell_tool=false" in sys.argv
assert "features.reasoning_effort_override=false" in sys.argv
assert "SLACK_TOKEN" not in os.environ and "MCP_SERVER_URL" not in os.environ
def responder(**dados):
    print(json.dumps(dados), flush=True)
thread = str(os.getpid())
n = 0
for linha in sys.stdin:
    x = json.loads(linha)
    with log.open("a", encoding="utf-8") as f:
        f.write(json.dumps([thread,x])+"\n")
    metodo = x.get("method")
    p = x.get("params",{})
    if metodo=="initialize":
        assert p["capabilities"]["experimentalApi"]
        responder(id=x["id"],result={})
    elif metodo=="config/read": responder(id=x["id"],result={"config":{"mcp_servers":{"servidor":{}}}})
    elif metodo=="thread/start":
        assert p["ephemeral"] and p["approvalPolicy"]=="never"
        assert p["isolatedDynamicTools"] and p["dynamicTools"] == p["environments"] == []
        assert p["config"]["mcp_servers"]["servidor"]["enabled"] is False
        confirmado = {} if p["model"]=="antigo" else {"isolatedDynamicTools":True}
        responder(id=x["id"],result={"thread":{"id":thread,"ephemeral":True},"model":"especial",**confirmado})
    elif metodo=="turn/interrupt":
        responder(id=x["id"],result={})
        responder(method="turn/completed",params={"threadId":thread,"turn":{"id":p["turnId"],"status":"interrupted"}})
    elif metodo=="turn/start":
        assert p["threadId"]==thread
        n+=1
        turno = "t"+str(n)
        responder(id=x["id"],result={"turn":{"id":turno}})
        entrada=p["input"][0]["text"]
        if "pedir ferramenta" in entrada:
            responder(method="item/tool/call",id=42,params={"threadId":thread,"tool":"send"})
            continue
        if "esperar" in entrada: continue
        campos=p["outputSchema"]["properties"]
        r={"resposta":"Pronto.","buscas":[],"abrir":[]}
        if "memoria" in campos:
            r["memoria"]=""
            if "MENSAGENS NOVAS:" in entrada:
                r["resposta"]="Encontrada [1]"
            else:
                r.update(resposta=None,buscas=[{"q":"Aurora","ordem":"recentes"}])
        if "contagens" in campos:
            r.update(projetos=["Aurora"],unidade="páginas",contagens=[])
            if r["resposta"]:
                r["contagens"].append({"projeto":"Aurora","escopo":"","categoria":"confirmado","quantidade":34,
                                       "fonte":1,"unidade":"páginas","trecho":"34 páginas"})
        if "acoes" in campos:r["acoes"]=[]
        responder(method="item/completed",params={"threadId":thread,"turnId":turno,"item":{"type":"agentMessage","text":json.dumps(r)}})
        responder(method="turn/completed",params={"threadId":thread,"turn":{"id":turno,"status":"completed"}})
'''


class Conversas(unittest.TestCase):
    def setUp(self):
        self.addCleanup(agentes.configurar, agentes.atual())
        self.addCleanup(setattr, claude, "_ultima", claude.ultima_chamada())
        self.addCleanup(agentes.registrar_modelo, agentes.modelo_informado())
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        pasta = Path(self.tmp.name)
        self.log = pasta / "local.jsonl"
        cli = pasta / "fake.py"
        cli.write_text(CODEX, encoding="utf-8")
        env = patch.dict(os.environ, {"FIO_CODEX": str(cli), "TESTE_FIO_LOG": str(self.log),
                                      "SLACK_TOKEN": "proibido", "MCP_SERVER_URL": "proibido",
                                      "OPENAI_API_KEY": "", "FIO_API_KEY": "", "PYTHONUTF8":"1"})
        env.start()
        self.addCleanup(env.stop)
        agentes.configurar({"tipo": "codex", "modelos": {"perguntas":"especial"}})
        self.b = Ponte()
        self.addCleanup(self.b.limpar_consulta)
        self.b._quadro = lambda *a: Mock(texto=lambda: "quadro de teste")
        self.b._propostas = lambda *a: ([], [])
        self.b.slack = lambda *a: busca(msg(1, "Aurora entregou 34 páginas"))
        self.n = nucleo.Nucleo.__new__(nucleo.Nucleo)
        self.n.bridge = self.b

    def enviar(self, q, effort=None, chat="chat"):
        cid = chat + "-" + str(len(self.b.avisos))
        m = dict(action="consultar", id=cid, q=q, conversa=chat, effort=effort,
                 historico=[{"q":"nunca repassar do navegador","r":"dado indevido"}])
        with patch.object(nucleo, "_bg", side_effect=lambda fn, *args: fn(*args)):
            self.n._mensagem(json.dumps(m))
        r = self.b.avisos[-1]
        self.assertTrue(r.get("ok"), r)
        return r

    def eventos(self, metodo):
        if not self.log.exists():
            return []
        dados = [json.loads(l) for l in self.log.read_text(encoding="utf-8").splitlines()]
        return [(p, x["params"]) for p,x in dados if x.get("method")==metodo]

    def limpar(self, chat="chat"):
        self.n._mensagem(json.dumps({"action":"consulta_nova", "conversa":chat}))

    def test_mesmo_chat_para_esforcos_e_perguntas_limpar_reinicia(self):
        self.enviar("primeira pergunta TOKEN=senha123", "low")
        r = self.enviar("Quantas páginas?", "high")
        self.assertIn("Confirmado · 34", r["texto"])
        self.enviar("E a entrega?", "invalido")
        self.enviar("Agora explique")
        inicios = self.eventos("thread/start")
        self.assertEqual(len(inicios), 1)
        self.assertEqual(inicios[0][1]["model"], "especial")
        self.assertIn("Como buscar", inicios[0][1]["baseInstructions"])
        turnos = self.eventos("turn/start")
        self.assertEqual([x["effort"] for _, x in turnos], ["low", "high", "high", "medium", "medium"])
        self.assertEqual(len({x["threadId"] for _,x in turnos}), 1)
        textos = [p["input"][0]["text"] for _,p in turnos]
        self.assertIn("primeira pergunta", textos[0])
        self.assertNotIn("senha123", str(textos))
        self.assertNotIn("nunca repassar", str(textos))
        self.assertIn("REGRAS DO PEDIDO ATUAL", textos[1])
        self.assertNotIn("REGRAS DO PEDIDO ATUAL", textos[2])
        self.assertNotIn("Quantas páginas?", textos[2])
        self.assertIn("Aurora entregou", textos[2])
        self.assertIn("Confirmado · 34", textos[3])
        self.assertEqual(sum("#geral" in t and "entregou" not in t for t in textos), 1)
        self.assertTrue(all("primeira pergunta" not in t for t in textos[1:]))
        self.limpar()
        self.assertFalse(Path(inicios[0][1]["cwd"]).exists())
        self.enviar("nova", chat="outra")
        self.assertEqual(len(self.eventos("thread/start")), 2)
        novo, params = self.eventos("turn/start")[-1]
        self.assertNotEqual(novo, turnos[0][0])
        self.assertIn("NOVA PERGUNTA 1", params["input"][0]["text"])
        self.assertIn("#geral", params["input"][0]["text"])
        self.assertNotIn("Confirmado", params["input"][0]["text"])

    def test_parar_preserva_thread(self):
        conf = {"tipo":"codex","modelo":"especial"}
        sessao = SessaoCodex(conf)
        self.addCleanup(sessao.fechar)
        parar = threading.Event()
        t = threading.Thread(target=sessao.executar,args=("base","esperar",claude._CONSULTA_SCHEMA,5,parar.is_set))
        t.start()
        fim = time.monotonic()+3
        while not sessao._turno and time.monotonic()<fim:
            time.sleep(.01)
        self.assertTrue(sessao._turno)
        parar.set()
        t.join(3)
        self.assertFalse(t.is_alive())
        self.assertEqual(len(self.eventos("turn/interrupt")), 1)
        r = sessao.executar("base","outra",claude._CONSULTA_SCHEMA,3,lambda:False)
        self.assertEqual(r.get("resposta"), "Pronto.")
        self.assertEqual(len(self.eventos("thread/start")), 1)

    def test_sem_isolamento_nenhum_turno_e_pedido_externo_fecha_a_sessao(self):
        agentes.configurar({"tipo":"codex", "modelo":"antigo"})
        self.assertEqual(claude._run("base", "confidencial", None), {"_erro":"agente:cli"})
        self.assertEqual(self.eventos("turn/start"), [])
        sessao = SessaoCodex({"modelo":"especial"})
        self.addCleanup(sessao.fechar)
        self.assertEqual(sessao.executar("base", "pedir ferramenta", claude._CONSULTA_SCHEMA, 3, lambda:False),
                         {"_erro":"agente:cli"})
        self.assertTrue(sessao.fechada)

    def test_nova_conversa_invalida_trabalho_que_ainda_nao_comecou(self):
        sessao = self.b.iniciar_consulta("anterior","chat")
        self.limpar()
        self.b.consultar("anterior", "tardia", sessao=sessao)
        self.assertEqual(self.b.avisos, [])
        self.assertFalse(self.log.exists())

    def test_reabrir_apos_queda_recupera_contexto_sem_contaminar_outro_chat(self):
        self.enviar("pergunta anterior TOKEN=chavesecreta")
        self.b._chats_consulta["chat"].transporte.fechar()
        self.enviar("e depois?")
        self.limpar()
        self.enviar("nova conversa")
        textos = [x["input"][0]["text"] for _,x in self.eventos("turn/start")]
        self.assertIn("pergunta anterior", textos[1])
        self.assertIn("#geral", textos[1])
        self.assertNotIn("chavesecreta", textos[1])
        self.assertNotIn("pergunta anterior", textos[2])

    def test_slack_e_janela_podem_perguntar_e_parar_independentemente(self):
        slack = self.b.iniciar_consulta("s1", "slack")
        janela = self.b.iniciar_consulta("j1", "janela")
        self.assertFalse(slack.cancelado())
        self.b.parar_consulta("j1")
        self.assertTrue(janela.cancelado())
        self.b.consultar("s1", "Quantas páginas?", sessao=slack)
        self.assertIn("Confirmado · 34", self.b.avisos[-1]["texto"])
        janela = self.b.iniciar_consulta("j2", "janela")
        slack = self.b.iniciar_consulta("s2", "slack")
        self.b.parar_consulta("s2")
        self.assertTrue(slack.cancelado())
        self.b.consultar("j2", "Tudo bem?", sessao=janela)
        self.assertEqual(self.b.avisos[-1]["texto"], "Pronto.")

    def test_troca_de_modelo_encerra_pergunta_mesmo_com_a_aba_oculta(self):
        slack = self.b.iniciar_consulta("s1", "slack")
        anterior = agentes.atual()
        agentes.configurar({"tipo":"claude"})
        self.b.agente_mudou()
        agentes.configurar(anterior)
        self.b.agente_mudou()
        self.assertTrue(slack.cancelado())
        self.assertEqual([(a["id"],a["ok"]) for a in self.b.avisos], [("s1",False)])

    def test_isolamento_de_janelas_e_troca_de_modelo(self):
        self.enviar("a")
        self.enviar("b", chat="janela")
        self.limpar("janela")
        self.enviar("c")
        agentes.configurar({"tipo":"codex","modelo":"novo"})
        self.enviar("d")
        self.assertEqual(len(self.eventos("thread/start")), 3)
        ids = [p for p,_ in self.eventos("turn/start")]
        self.assertEqual(ids[0],ids[2])
        self.assertNotIn(ids[3],ids[:3])

    def test_troca_em_outra_funcao_mantem_o_pedido_e_a_conversa(self):
        self.enviar("primeira pergunta")
        sessao = self.b.iniciar_consulta("segunda", "chat")
        agentes.configurar({"tipo":"codex","modelo":"especial","modelos":{"escrita":"novo"}})
        self.assertFalse(sessao.cancelado())
        self.b.consultar("segunda", "Quantas páginas?", sessao=sessao)
        self.assertIn("Confirmado · 34", self.b.avisos[-1]["texto"])
        self.enviar("e depois?")
        self.assertEqual(len(self.eventos("thread/start")), 1)
        self.assertIn("NOVA PERGUNTA 3", self.eventos("turn/start")[-1][1]["input"][0]["text"])

    def test_api_e_gemini_preservam_pares_e_limpam(self):
        saida = json.dumps({"resposta":"Resposta anterior","buscas":[],"abrir":[],"acoes":[]})
        for tipo in ("gemini","api"):
            with self.subTest(tipo=tipo):
                agentes.configurar({"tipo":tipo,"modelo":"teste","url":"http://localhost:8999"})
                with patch.object(agentes, "_api", return_value=saida) as api, \
                        patch.object(agentes, "_cli", return_value=(saida,"")) as cli:
                    self.enviar("contexto específico")
                    self.enviar("e depois?")
                    self.limpar()
                    self.enviar("zero")
                calls = api.call_args_list if tipo=="api" else cli.call_args_list
                textos = [str(x.args[6] if tipo=="api" else x.args[2]) for x in calls]
                self.assertIn("contexto específico", textos[1])
                self.assertIn("Resposta anterior", textos[1])
                self.assertNotIn("contexto específico", textos[2])
                self.assertNotIn("Resposta anterior", textos[2])


if __name__ == "__main__":
    unittest.main()
