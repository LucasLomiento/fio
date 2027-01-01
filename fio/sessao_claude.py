"""Uma conversa do Fio em um processo Claude Code. Cada turno termina no evento result."""
from __future__ import annotations

from contextlib import suppress
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import uuid

from . import agentes, claude, idioma, sistema


class SessaoClaude:
    def __init__(self, config: dict):
        self._modelo = config["modelo"]
        self._estado = threading.Lock()
        self._turno = threading.Lock()
        self._processo = self._pasta = None
        self._esquema = self._modelo_real = ""
        self._effort = None
        self.fechada = False

    def _iniciar(self, base: str, effort: str):
        cmd = sistema.claude_cmd() + [
            "-p", "--model", self._modelo, "--effort", effort, "--verbose", "--input-format", "stream-json",
            "--output-format", "stream-json", "--no-session-persistence", "--strict-mcp-config",
            "--setting-sources", "", "--tools", "", "--disable-slash-commands",
        ]
        env = claude._env()
        env.update(CLAUDE_CODE_SAFE_MODE="1", CLAUDE_CODE_DISABLE_AUTO_MEMORY="1")
        with self._estado:
            if self.fechada:
                raise agentes.Cancelada
            self._pasta = tempfile.TemporaryDirectory(prefix="fio-claude-")
            if sistema.WINDOWS:
                arq = Path(self._pasta.name) / "sistema.txt"
                arq.write_text(base, encoding="utf-8")
                cmd += ["--system-prompt-file", str(arq)]
            else:
                cmd += ["--system-prompt", base]
            self._processo = subprocess.Popen(
                cmd, cwd=self._pasta.name, env=env, start_new_session=not sistema.WINDOWS,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                encoding="utf-8", errors="replace", **sistema.SEM_JANELA)
            self._effort = effort
            return self._processo

    def fechar(self):
        """Também pode vir de outra thread, enquanto o processo recebe o lote ou responde."""
        with self._estado:
            if self.fechada:
                return
            self.fechada = True
            p, pasta = self._processo, self._pasta
            self._processo = self._pasta = None
        if p is not None:
            # Pare a árvore antes de fechar os pipes. Outra thread pode estar bloqueada neles.
            if p.poll() is None:
                with suppress(OSError):
                    agentes._parar_cli(p)
            with suppress(OSError, subprocess.TimeoutExpired):
                p.wait(timeout=2)
            for canal in (p.stdin, p.stdout):
                with suppress(OSError, ValueError):
                    canal.close()
        if pasta is not None:
            with suppress(OSError):
                pasta.cleanup()

    def _trocar(self, base, prompt, schema, effort):
        p = self._processo or self._iniciar(base, effort)
        if effort != self._effort:
            # A mudança é local ao processo. Aguarde a confirmação antes de enviar a
            # pergunta para não perder o contexto nem responder com o esforço anterior.
            self._enviar(p, {"type": "control_request", "request_id": str(uuid.uuid4()),
                             "request": {"subtype": "apply_flag_settings", "settings": {"effortLevel": effort}}})
            self._effort = effort
        # --json-schema seria fixo para todo o processo. O formato depende do pedido.
        formato = json.dumps(schema, ensure_ascii=False, separators=(",", ":")).replace("português", idioma.nome())
        prompt += "\n\nResponda somente com um objeto JSON puro, sem Markdown nem explicações fora do objeto."
        if self._esquema != formato:
            prompt += "\nUse este esquema para a resposta atual, substituindo qualquer esquema anterior:\n" + formato
        else:
            prompt += "\nUse o mesmo esquema da última resposta."
        self._esquema = formato
        pedido = {"type": "user", "uuid": str(uuid.uuid4()), "parent_tool_use_id": None,
                  "message": {"role": "user", "content": prompt}}
        return self._enviar(p, pedido)

    def _enviar(self, p, pedido):
        p.stdin.write(json.dumps(pedido, ensure_ascii=False) + "\n")
        p.stdin.flush()
        for linha in p.stdout:
            if not linha.strip():
                continue
            evento = json.loads(linha)
            tipo = evento.get("type")
            if tipo == "system" and evento.get("subtype") == "init":
                self._modelo_real = evento.get("model")
            elif tipo == "system" and evento.get("subtype") == "compact_boundary":
                self._esquema = ""  # a compactação pode ter descartado o último esquema
            elif tipo == "control_request":
                raise OSError  # nenhum pedido de ferramenta ou permissão cabe nesta sessão
            elif tipo == "control_response" and pedido["type"] == "control_request":
                resposta = evento.get("response") or {}
                if resposta.get("request_id") != pedido["request_id"] or resposta.get("subtype") != "success":
                    raise OSError
                return
            elif tipo == "result":
                ids = evento.get("user_message_uuids")
                if pedido["type"] != "user" or (ids and pedido["uuid"] not in ids):
                    raise ValueError
                return evento
        raise EOFError

    def executar(self, sistema: str, prompt: str, schema: dict, timeout: float, cancelar, *, effort="medium") -> dict:
        fim = time.monotonic() + timeout

        def parou():
            return self.fechada or (cancelar is not None and cancelar())

        # Nunca escreva outro pedido antes do result do anterior. O CLI pode juntar dois pedidos.
        while not self._turno.acquire(timeout=max(0, min(0.1, fim - time.monotonic()))):
            if parou():
                return {"_erro": "cancelado"}
            if time.monotonic() >= fim:
                return {"_erro": claude.TEMPO_ESGOTADO}
        try:
            evento = agentes._aguardar(lambda: self._trocar(sistema, prompt, schema, effort), fim, parou, self.fechar)
            uso = evento.get("modelUsage")
            agentes.registrar_modelo(next(iter(uso)) if isinstance(uso, dict) and len(uso) == 1 else self._modelo_real)
            if evento.get("is_error") or evento.get("subtype") not in (None, "success"):
                erro = str(evento.get("result") or evento.get("errors") or "")
                self.fechar()
                return {"_erro": "agente:login" if claude.sem_conta(erro) else agentes._erro_cli(erro)}
            if evento.get("structured_output") is not None:
                return agentes._conferir(evento["structured_output"], schema)
            return agentes._resposta(evento.get("result"), schema)
        except agentes.Cancelada:
            return {"_erro": "cancelado"}
        except TimeoutError:
            return {"_erro": claude.TEMPO_ESGOTADO}
        except FileNotFoundError:
            self.fechar()
            return {"_erro": claude.SEM_CLAUDE}
        except (OSError, EOFError):
            self.fechar()
            return {"_erro": "agente:cli"}
        except (ValueError, AttributeError, TypeError, RecursionError):
            self.fechar()
            return {"_erro": "agente:formato"}
        finally:
            self._turno.release()
