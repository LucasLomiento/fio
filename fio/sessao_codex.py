"""Um app-server local por conversa. Somente stdio, sem porta nem thread persistida."""
from __future__ import annotations

import json
import os
import subprocess
import tempfile
import threading
import time

from . import __version__, agentes, sistema


class _Erro(Exception):
    pass


class SessaoCodex:
    def __init__(self, config):
        self.modelo = config["modelo"]
        self._pasta = None
        self._processo = None
        self._thread = self._turno = None
        self._seq = 0
        self._vida = threading.RLock()
        self._leitura = threading.Lock()
        self.fechada = False

    def _enviar(self, mensagem):
        with self._vida:
            if self.fechada:
                raise agentes.Cancelada
            p = self._processo
        p.stdin.write(json.dumps(mensagem, ensure_ascii=False) + "\n")
        p.stdin.flush()

    def _ler(self):
        linha = self._processo.stdout.readline()
        if not linha:
            raise EOFError
        return json.loads(linha)

    def _chamar(self, metodo, params):
        self._seq += 1
        self._enviar({"id": self._seq, "method": metodo, "params": params})
        while True:
            r = self._ler()
            self._recusar_pedido(r)
            if r.get("id") != self._seq or "method" in r:
                continue
            if r.get("error"):
                raise _Erro(agentes._erro_cli(str(r["error"])))
            return r["result"]

    def _recusar_pedido(self, evento):
        if "method" in evento and "id" in evento:
            # Nem ferramentas nem aprovações externas fazem parte deste protocolo.
            self._enviar({"id": evento["id"], "error": {"code": -32601, "message": "Unsupported"}})
            raise OSError

    def _iniciar(self, instrucoes):
        cmd = agentes._comando("codex")
        if not cmd:
            raise _Erro("agente:ausente")
        env = agentes.isolar_ambiente(os.environ, "codex")
        with self._vida:
            if self.fechada:
                raise agentes.Cancelada
            self._pasta = tempfile.TemporaryDirectory(prefix="fio-codex-")
            pasta = self._pasta.name
            cmd += ["app-server", "--stdio", "--log-dir", pasta]
            # O Codex 0.180 conserva o esforço inicial no corpo da requisição
            # com reasoning_effort_override. Envie explicitamente o do turno.
            for regra in [*agentes.REGRAS_CODEX, 'web_search="disabled"', 'history.persistence="none"',
                          'features.reasoning_effort_override=false',
                          'model_provider="openai"', 'notify=[]', 'analytics.enabled=false']:
                cmd += ["-c", regra]
            self._processo = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                              stderr=subprocess.DEVNULL, encoding="utf-8", errors="replace",
                                              cwd=pasta, env=env, start_new_session=not sistema.WINDOWS,
                                              **sistema.SEM_JANELA)
        self._chamar("initialize", {"clientInfo": {"name": "fio", "title": "Fio", "version": __version__},
                                    "capabilities": {"experimentalApi": True}})
        self._enviar({"method": "initialized", "params": {}})
        # O app-server lê a configuração da conta. Uma tabela vazia não apaga servidores herdados.
        cfg = self._chamar("config/read", {"cwd": pasta, "includeLayers": False, "excludeOrigins": True})["config"]
        desativados = {nome: {"enabled": False} for nome in cfg.get("mcp_servers") or {}}
        params = {"cwd": pasta, "approvalPolicy": "never", "sandbox": "read-only", "ephemeral": True,
                  "isolatedDynamicTools": True, "dynamicTools": [], "environments": [],
                  "baseInstructions": instrucoes, "developerInstructions": agentes.INSTRUCOES_CODEX,
                  "config": {"mcp_servers": desativados}}
        if self.modelo:
            params["model"] = self.modelo
        iniciado = self._chamar("thread/start", params)
        # Sem confirmação explícita do isolamento, não entregue o texto do usuário a essa versão do CLI.
        if iniciado["thread"].get("ephemeral") is not True or iniciado.get("isolatedDynamicTools") is not True:
            raise _Erro("agente:cli")
        self._thread = iniciado["thread"]["id"]
        self.modelo = iniciado.get("model") or self.modelo

    def _rodada(self, instrucoes, prompt, schema, cancelar, effort):
        with self._leitura:
            if cancelar() or self.fechada:
                raise agentes.Cancelada
            if not self._thread:
                self._iniciar(instrucoes)
            if cancelar():
                raise agentes.Cancelada
            pedido = {"threadId": self._thread, "input": [{"type": "text", "text": prompt}]}
            if schema:
                pedido["outputSchema"] = agentes._estrito(schema)
            if effort:
                pedido["effort"] = effort
            inicio = self._chamar("turn/start", pedido)
            self._turno = inicio["turn"]["id"]
            texto = ""
            while True:
                evento = self._ler()
                self._recusar_pedido(evento)
                dados = evento.get("params") or {}
                if dados.get("threadId") != self._thread:
                    continue
                if evento.get("method") == "item/completed" and dados.get("turnId") == self._turno:
                    item = dados["item"]
                    if item["type"] == "agentMessage":
                        texto = item["text"]
                if evento.get("method") != "turn/completed" or dados["turn"]["id"] != self._turno:
                    continue
                self._turno = None
                fim = dados["turn"]
                if fim["status"] == "interrupted":
                    raise agentes.Cancelada
                if fim["status"] != "completed":
                    erro = fim.get("error") or {}
                    if "unauthorized" in str(erro).lower():
                        raise _Erro("agente:login")
                    raise _Erro(agentes._erro_cli(str(erro)))
                return agentes._resposta(texto, schema)

    def _interromper(self):
        # Parar interrompe só o turno. A thread continua disponível para a próxima pergunta.
        turno = self._turno
        if turno and not self.fechada:
            try:
                self._enviar({"method": "turn/interrupt", "id": "parar-" + turno,
                              "params": {"threadId": self._thread, "turnId": turno}})
                if self._leitura.acquire(timeout=1.5):
                    self._leitura.release()
                    return
            except (OSError, ValueError, agentes.Cancelada):
                pass
        self.fechar()

    def executar(self, sistema, prompt, schema, timeout, cancelar, *, effort="medium"):
        try:
            resultado = agentes._aguardar(lambda: self._rodada(sistema, prompt, schema, cancelar, effort),
                                           time.monotonic() + timeout, cancelar, self._interromper)
            agentes.registrar_modelo(self.modelo)
            return resultado
        except agentes.Cancelada:
            return {"_erro": "cancelado"}
        except TimeoutError:
            return {"_erro": "tempo esgotado"}
        except _Erro as e:
            if not self._thread:
                self.fechar()
            return {"_erro": str(e)}
        except (ValueError, TypeError, KeyError, AttributeError):
            self.fechar()
            return {"_erro": "agente:formato"}
        except (OSError, EOFError):
            self.fechar()
            return {"_erro": "agente:cli"}

    def fechar(self):
        with self._vida:
            if self.fechada:
                return
            self.fechada = True
            p = self._processo
        if p is not None:
            if p.poll() is None:
                agentes._parar_cli(p)
            p.wait(timeout=3)
            for f in (p.stdin, p.stdout):
                try:
                    f.close()
                except OSError:
                    pass
        if self._pasta:
            self._pasta.cleanup()
