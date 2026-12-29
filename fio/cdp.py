"""Cliente mínimo do Chrome DevTools Protocol, só com a biblioteca padrão.

O Slack (Electron) abre uma porta de depuração em 127.0.0.1; falamos com ela
pelo websocket do DevTools. Sem dependências externas de propósito: é um app
pessoal que roda na máquina dele e não instala nada.
"""
from __future__ import annotations

import base64
import json
import os
import socket
import struct
import threading
import time
import urllib.request
from typing import Any, Callable, Optional


class CDPError(RuntimeError):
    pass


# a porta é sempre 127.0.0.1: sem o proxy do sistema (no Windows, o urllib mandaria pelo proxy e nunca acharia o Slack)
_SEM_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _http_json(url: str) -> Any:
    with _SEM_PROXY.open(url, timeout=5) as r:
        return json.loads(r.read().decode("utf-8"))


class CDP:
    """Uma conexão com um alvo (a página do Slack) via websocket do DevTools."""

    def __init__(self, ws_url: str):
        self.ws_url = ws_url
        self._sock: Optional[socket.socket] = None
        self._id = 0
        self._lock = threading.Lock()
        self._pending: dict[int, Any] = {}
        self._desistidos: set[int] = set()   # chamadas que passaram do tempo: a resposta atrasada é jogada fora
        self._em_curso = 0                   # chamadas esperando resposta agora
        self._fechar_depois = False          # fechar quando a última delas terminar
        self._events: dict[int, Any] = {}
        self._cv = threading.Condition()
        self._on_event: Optional[Callable[[str, dict], None]] = None
        self._alive = False
        self._rx = b""

    # ---- descoberta de alvos -------------------------------------------------
    @staticmethod
    def targets(port: int) -> list[dict]:
        return _http_json(f"http://127.0.0.1:{port}/json/list")

    @staticmethod
    def pick_slack(port: int) -> Optional[str]:
        """O websocket da janela principal do Slack (a que tem o cliente web).

        Como a porta de depuração é aberta pelo próprio processo do Slack (ou,
        nos testes, por um Chromium só nosso), qualquer página servida ali é
        nossa; por isso, se nada casar com a URL do Slack, cai na primeira."""
        best = None
        primeira = None
        local = None   # testes: o Slack de mentira em 127.0.0.1 (um Edge com extensões abre outras páginas junto)
        for t in CDP.targets(port):
            if t.get("type") != "page":
                continue
            ws = t.get("webSocketDebuggerUrl")
            if not ws:
                continue
            url = t.get("url", "")
            if url.startswith(("chrome-extension:", "devtools:", "chrome:", "about:")):
                continue   # páginas de extensão (ex.: 1Password por política) nunca são o Slack
            primeira = primeira or ws
            if url.startswith(("http://127.0.0.1", "http://localhost")):
                local = local or ws
            if "slack.com" in url or "/ssb/" in url:
                if "client" in url or "app.slack.com" in url:
                    return ws
                best = best or ws
        return best or local or primeira

    # ---- websocket (RFC6455, cliente) ---------------------------------------
    def connect(self) -> None:
        if not self.ws_url.startswith("ws://"):
            raise CDPError(f"ws_url inesperada: {self.ws_url}")
        host_port, _, path = self.ws_url[len("ws://"):].partition("/")
        host, _, port_s = host_port.partition(":")
        port = int(port_s or "80")
        s = socket.create_connection((host, port), timeout=10)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            f"GET /{path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        s.sendall(req.encode())
        # ler cabeçalho da resposta até \r\n\r\n
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = s.recv(4096)
            if not chunk:
                raise CDPError("conexão fechada no handshake")
            buf += chunk
        if b" 101 " not in buf.split(b"\r\n", 1)[0]:
            raise CDPError(f"handshake recusado: {buf[:80]!r}")
        self._rx = buf.split(b"\r\n\r\n", 1)[1]
        # o timeout de 10 s era só para conectar: na leitura ele derrubava a conexão
        # sempre que o Slack ficava 10 s calado (ex.: enquanto o Claude pensa)
        s.settimeout(None)
        try:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        except OSError:
            pass
        self._sock = s
        self._alive = True
        threading.Thread(target=self._reader, daemon=True).start()

    def _send_frame(self, payload: bytes) -> None:
        assert self._sock
        header = bytearray([0x81])  # FIN + texto
        mask = os.urandom(4)
        n = len(payload)
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header += struct.pack(">H", n)
        else:
            header.append(0x80 | 127)
            header += struct.pack(">Q", n)
        header += mask
        # máscara rápida (o código do agente tem dezenas de KB)
        m = int.from_bytes((mask * (n // 4 + 1))[:n], "big") if n else 0
        masked = (int.from_bytes(payload, "big") ^ m).to_bytes(n, "big") if n else b""
        with self._lock:
            self._sock.sendall(bytes(header) + masked)

    def _recv_exact(self, n: int) -> bytes:
        if len(self._rx) < n:
            pedacos = [self._rx]
            tem = len(self._rx)
            while tem < n:
                chunk = self._sock.recv(max(65536, n - tem))
                if not chunk:
                    raise CDPError("conexão fechada")
                pedacos.append(chunk)
                tem += len(chunk)
            self._rx = b"".join(pedacos)
        out, self._rx = self._rx[:n], self._rx[n:]
        return out

    def _reader(self) -> None:
        partes: list[bytes] = []  # mensagem que chega em vários pedaços (FIN=0)
        try:
            while self._alive:
                b0, b1 = self._recv_exact(2)
                fin = bool(b0 & 0x80)
                opcode = b0 & 0x0F
                length = b1 & 0x7F
                if length == 126:
                    (length,) = struct.unpack(">H", self._recv_exact(2))
                elif length == 127:
                    (length,) = struct.unpack(">Q", self._recv_exact(8))
                data = self._recv_exact(length) if length else b""
                if opcode == 0x8:  # close
                    break
                if opcode in (0x9, 0xA):  # ping/pong
                    continue
                if opcode in (0x1, 0x2, 0x0):
                    partes.append(data)
                    if fin:
                        texto = b"".join(partes).decode("utf-8", "replace")
                        partes = []
                        self._dispatch(texto)
        except Exception:
            pass
        finally:
            self._alive = False
            with self._cv:
                self._cv.notify_all()

    def _dispatch(self, text: str) -> None:
        try:
            msg = json.loads(text)
        except ValueError:
            return
        if "id" in msg:
            with self._cv:
                if msg["id"] in self._desistidos:
                    self._desistidos.discard(msg["id"])   # ninguém espera mais (ex.: imagem que chegou tarde)
                    return
                self._pending[msg["id"]] = msg
                self._cv.notify_all()
        elif "method" in msg and self._on_event:
            try:
                self._on_event(msg["method"], msg.get("params", {}))
            except Exception:
                pass

    # ---- API ----------------------------------------------------------------
    def on_event(self, fn: Callable[[str, dict], None]) -> None:
        self._on_event = fn

    def call(self, method: str, params: Optional[dict] = None, timeout: float = 15.0) -> dict:
        if not self._alive:
            raise CDPError("não conectado")
        with self._cv:
            self._id += 1
            mid = self._id
            self._em_curso += 1
        try:
            self._send_frame(json.dumps({"id": mid, "method": method, "params": params or {}}).encode())
            with self._cv:
                deadline = time.monotonic() + timeout
                while mid not in self._pending:
                    remaining = deadline - time.monotonic()
                    if remaining <= 0 or not self._alive:
                        # a resposta que chegar depois não fica guardada para sempre
                        self._desistidos.add(mid)
                        raise CDPError(f"timeout em {method}")
                    self._cv.wait(remaining)
                msg = self._pending.pop(mid)
        finally:
            with self._cv:
                self._em_curso -= 1
                fechar = self._fechar_depois and not self._em_curso
            if fechar:
                self.close()
        if "error" in msg:
            raise CDPError(f"{method}: {msg['error'].get('message')}")
        return msg.get("result", {})

    def evaluate(self, expression: str, await_promise: bool = True, timeout: float = 20.0, contexto: Optional[int] = None) -> Any:
        """Roda JS na página (ou no contexto dado, como o da tela do Fio) e devolve o valor (por JSON)."""
        res = self.call(
            "Runtime.evaluate",
            {
                "expression": expression,
                "awaitPromise": await_promise,
                "returnByValue": True,
                "userGesture": True,
                **({"contextId": contexto} if contexto else {}),
            },
            timeout=timeout,
        )
        if res.get("exceptionDetails"):
            exc = res["exceptionDetails"]
            msg = exc.get("exception", {}).get("description") or exc.get("text")
            raise CDPError(f"JS: {msg}")
        return res.get("result", {}).get("value")

    def fechar_quando_livre(self) -> None:
        """Fecha a conexão depois da última chamada em andamento: um envio no meio não é cortado."""
        with self._cv:
            self._fechar_depois = True
            if self._em_curso:
                return
        self.close()

    def close(self) -> None:
        self._alive = False
        try:
            if self._sock:
                # o shutdown antes: só o close não acorda a thread que lê nem encerra a sessão do lado do Slack
                self._sock.shutdown(socket.SHUT_RDWR)
        except Exception:
            pass
        try:
            if self._sock:
                self._sock.close()
        except Exception:
            pass
