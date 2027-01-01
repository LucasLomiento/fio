"""Transportes do Fio para o Codex CLI, o Gemini CLI e a API Chat Completions.

As leituras usam sempre a mesma porta de entrada (claude._run), com os mesmos
filtros de segredos e os mesmos esquemas. Nunca tenta outro provedor em caso de erro.
"""
from __future__ import annotations

from concurrent.futures import Future
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
from urllib import error, parse, request

from . import idioma, sistema
from .idioma import T

_NOMES = {"claude": "Claude", "codex": "Codex", "gemini": "Gemini", "api": "API"}
FUNCOES = ("leitura", "notas", "escrita", "estilo", "perguntas", "resumos")
_MODELO = re.compile(r"[a-zA-Z0-9_][a-zA-Z0-9_./:@+\[\]-]{0,159}")
_chamada = threading.local()
_OPENAI = "https://api.openai.com/v1"
_LOCAIS = ("localhost", "127.0.0.1", "::1")
SEM_CONTA = ("agente:ausente", "agente:chave", "agente:login", "agente:config")


def normalizar(config) -> dict:
    """Só os campos conhecidos vão ao estado e à janela. A chave fica no ambiente."""
    if config is None or config == {}:
        config = {"tipo": "claude"}
    if not isinstance(config, dict):
        config = {}
    tipo = config.get("tipo")
    url = str(config.get("url") or "").strip() if tipo == "api" else ""
    c = {"tipo": tipo if isinstance(tipo, str) and tipo in _NOMES else "invalido",
         "modelo": str(config.get("modelo") or "").strip(),
         "url": url.rstrip("/") or url}
    brutos = config.get("modelos") or {}
    if not isinstance(brutos, dict):
        c["tipo"] = "invalido"
        return c
    modelos = {k: str(brutos[k]).strip() for k in FUNCOES if brutos.get(k) and str(brutos[k]).strip()}
    if modelos:
        c["modelos"] = modelos
    return c


def perfis_salvos(perfis) -> dict:
    """Só o backend atualiza os perfis, depois de validar a escolha da janela local."""
    if not isinstance(perfis, dict):
        return {}
    return {tipo: normalizar(p) for tipo, p in perfis.items()
            if tipo in _NOMES and isinstance(p, dict) and p.get("tipo") == tipo and not validar(p)}


_escolha = normalizar(None)


def configurar(config):
    global _escolha
    _escolha = normalizar(config)


def atual() -> dict:
    # Uma leitura que já começou usa a mesma configuração até o fim.
    return normalizar(_escolha)


def registrar_modelo(valor):
    """Apenas o identificador informado pelo provedor. Uma chamada nunca herda o modelo de outra."""
    _chamada.modelo = valor if isinstance(valor, str) and _MODELO.fullmatch(valor) else ""


def modelo_informado() -> str:
    return getattr(_chamada, "modelo", "")


def nome() -> str:
    return _NOMES.get(_escolha["tipo"], "IA")


def _endpoint(c: dict) -> str:
    base = c["url"] or _OPENAI
    return base if base.endswith("/chat/completions") else base + "/chat/completions"


def validar(config) -> str:
    c = normalizar(config)
    if c["tipo"] not in _NOMES:
        return T("Escolha um agente da lista.")
    if any(m and not _MODELO.fullmatch(m) for m in [c["modelo"], *c.get("modelos", {}).values()]):
        return T("Confira o nome do modelo. Use até 160 caracteres, sem espaços.")
    if c["tipo"] != "api":
        return ""
    if not c["modelo"]:
        return T("Informe o modelo da API.")
    try:
        url = _endpoint(c)
        u = parse.urlsplit(url)
        if (len(c["url"]) <= 512 and u.hostname and u.port != 0 and not u.username and not u.password
                and not re.search(r"[^a-zA-Z0-9_./:\[\]~-]", url)
                and (u.scheme == "https" or (u.scheme == "http" and u.hostname in _LOCAIS))):
            return ""
    except ValueError:
        pass
    return T("Use um endereço HTTPS sem credenciais ou parâmetros. HTTP só vale para uma API local.")


def _chave(c: dict) -> str:
    # Nunca encaminhar uma chave da OpenAI a um serviço compatível.
    chave = os.environ.get("FIO_API_KEY")
    if not chave and _endpoint(c) == _OPENAI + "/chat/completions":
        chave = os.environ.get("OPENAI_API_KEY")
    return (chave or "").strip()


def _comando(tipo: str) -> list[str]:
    caminho = os.environ.get("FIO_" + tipo.upper()) or shutil.which(tipo)
    if not caminho:
        pasta = (Path(os.environ.get("APPDATA", "")) / "npm" if sistema.WINDOWS
                 else Path.home() / ".local" / "bin")
        caminho = str(pasta / (tipo + ".cmd" if sistema.WINDOWS else tipo))
    if not os.path.isfile(caminho):
        return []
    # No Windows, evite o cmd.exe. Se o .cmd não apontar para a entrada npm
    # esperada, pare aqui em vez de executar um interpretador de comandos.
    if caminho.lower().endswith((".cmd", ".bat")):
        pacote = "@openai/codex/bin/codex.js" if tipo == "codex" else "@google/gemini-cli/dist/index.js"
        pasta = Path(caminho).absolute().parent
        js = pasta / "node_modules" / pacote
        if not js.is_file():
            return []
        if (pasta / "node.exe").is_file():
            return [str(pasta / "node.exe"), str(js)]
        caminho = str(js)
    comando = sistema._sem_cmd(os.path.abspath(caminho))
    return comando if shutil.which(comando[0]) else []


def _instalar(tipo: str) -> str:
    return T("Instale o {nome} CLI e faça login no terminal.", nome=_NOMES[tipo])


def _definir_chave() -> str:
    return T("Defina FIO_API_KEY no ambiente e abra o Fio de novo.")


def status(config=None) -> dict:
    """Confere os pré-requisitos locais sem mandar uma mensagem ou iniciar um login."""
    c = atual() if config is None else normalizar(config)
    tipo = c["tipo"]
    erro = validar(c)
    instalado = True
    if not erro:
        if tipo == "api":
            if not _chave(c) and parse.urlsplit(_endpoint(c)).hostname not in _LOCAIS:
                erro = _definir_chave()
        else:
            instalado = sistema.tem_claude() if tipo == "claude" else bool(_comando(tipo))
            if not instalado:
                erro = _instalar(tipo)
    return {"tipo": tipo, "nome": _NOMES.get(tipo, "IA"), "instalado": instalado, "logado": None,
            "erro": erro, "ok": not erro}


def explicar(erro: str) -> str:
    tipo = atual()["tipo"]
    if erro == "agente:ausente" and tipo in ("codex", "gemini"):
        return _instalar(tipo)
    if erro == "agente:chave":
        return _definir_chave()
    if erro == "agente:login":
        return (T("confira a chave e as permissões da API") if tipo == "api"
                else T("abra o {nome} no terminal e entre na sua conta", nome=nome()))
    if erro == "agente:formato":
        return T("o agente devolveu uma resposta incompleta ou fora do formato pedido")
    if erro == "agente:api":
        return T("confira o endereço, o modelo e o suporte a JSON Schema na API")
    if erro == "agente:cli":
        return T("confira a versão do {nome} CLI e o nome do modelo", nome=nome())
    return T("confira o agente em Ajustes, Conexões")


def _estrito(schema: dict) -> dict:
    """No formato estrito do Codex e da API, campos opcionais (ex.: ações) aceitam null."""
    s = dict(schema)
    if "items" in s:
        s["items"] = _estrito(s["items"])
    if "properties" in s:
        props = {k: _estrito(v) for k, v in s["properties"].items()}
        for k in props.keys() - set(s.get("required", [])):
            v = props[k]
            tipos = v["type"] if isinstance(v["type"], list) else [v["type"]]
            if "null" not in tipos:
                v["type"] = [*tipos, "null"]
            if "enum" in v and None not in v["enum"]:
                v["enum"] = [*v["enum"], None]
        s.update(properties=props, required=list(props), additionalProperties=False)
    return s


_TIPOS = {dict: "object", list: "array", str: "string", bool: "boolean", int: "integer", type(None): "null"}


def _conferir(valor, schema: dict):
    """Confere o subconjunto de JSON Schema usado no Fio, inclusive quando só há texto."""
    tipo = _TIPOS.get(type(valor))
    tipos = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
    if tipo not in tipos or ("enum" in schema and valor not in schema["enum"]):
        raise ValueError
    if tipo == "object":
        props = schema["properties"]
        obrigatorias = schema.get("required", [])
        if not all(k in valor for k in obrigatorias) or any(k not in props for k in valor):
            raise ValueError
        # Nas ações, "prazo" ausente preserva a data, "prazo" vazio tira a data.
        return {k: _conferir(v, props[k]) for k, v in valor.items() if v is not None or k in obrigatorias}
    if tipo == "array":
        return [_conferir(v, schema["items"]) for v in valor]
    return valor


def _resposta(texto, schema: dict | None) -> dict:
    if not isinstance(texto, str) or not texto.strip():
        raise ValueError
    if not schema:
        return {"texto": texto.strip()}
    bloco = re.fullmatch(r"\s*```(?:json)?\s*(.*?)\s*```\s*", texto, re.I | re.S)
    return _conferir(json.loads(bloco[1] if bloco else texto), schema)


class Cancelada(Exception):
    """O usuário parou a pesquisa ou começou outra."""


def _aguardar(chamar, fim, cancelar, parar):
    """Nas pesquisas, vigia o tempo total, inclusive enquanto o CLI recebe o texto ou a API envia dados."""
    resultado = Future()

    def executar():
        try:
            resultado.set_result(chamar())
        except BaseException as e:
            resultado.set_exception(e)

    def tempo():
        if cancelar():
            raise Cancelada
        restante = fim - time.monotonic()
        if restante <= 0:
            raise TimeoutError
        return restante

    t = threading.Thread(target=executar, daemon=True)
    try:
        tempo()
        t.start()
        while t.is_alive():
            t.join(min(0.1, tempo()))
        tempo()
    except BaseException:
        parar()
        raise
    return resultado.result()


def _parar_cli(p):
    # O executável do npm pode ser só o pai do processo que está respondendo.
    try:
        if sistema.WINDOWS:
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True,
                           timeout=2, **sistema.SEM_JANELA)
        else:
            os.killpg(p.pid, signal.SIGKILL)
    except (OSError, subprocess.TimeoutExpired):
        pass
    if p.poll() is None:
        p.kill()


def rodar_cli(cmd, entrada: str, env: dict, timeout: float, cancelar=None, **opcoes):
    opcoes.update(env=env, encoding="utf-8", errors="replace", **sistema.SEM_JANELA)
    if cancelar is None:
        return subprocess.run(cmd, input=entrada, timeout=timeout, capture_output=True, **opcoes)
    if cancelar():
        raise Cancelada
    if timeout <= 0:
        raise TimeoutError
    fim = time.monotonic() + timeout
    with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          start_new_session=not sistema.WINDOWS, **opcoes) as p:
        saida, erro = _aguardar(lambda: p.communicate(entrada), fim, cancelar, lambda: _parar_cli(p))
        return subprocess.CompletedProcess(cmd, p.returncode, saida, erro)


class _ConexaoPesquisa(request.HTTPSHandler, request.HTTPHandler):
    """O timeout do urllib limita cada leitura. Parar também fecha a conexão que já está em andamento."""
    parada = False
    conexao = None

    def do_open(self, http_class, req, **opcoes):
        pesquisa = self

        class Conexao(http_class):
            def connect(self):
                super().connect()
                pesquisa.conexao = self.sock
                if pesquisa.parada:  # parou enquanto resolvia o endereço ou negociava TLS
                    raise Cancelada

        return super().do_open(Conexao, req, **opcoes)

    def parar(self):
        self.parada = True
        if self.conexao is not None:
            try:
                self.conexao.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass


class _SemRedirecionar(request.HTTPRedirectHandler):
    # Uma mudança de destino não pode carregar a chave nem a conversa.
    def redirect_request(self, *args, **kwargs):
        return None


def _api(c: dict, system: str, prompt: str, schema, timeout: float, cancelar=None, historico=None) -> str:
    fim = time.monotonic() + timeout
    url, chave = _endpoint(c), _chave(c)
    local = parse.urlsplit(url).hostname in _LOCAIS
    if not chave and not local:
        raise PermissionError("agente:chave")
    # Só texto. Inclusive na retomada, nunca repasse chamadas de ferramenta ao servidor.
    mensagens = [{"role": "system", "content": system}]
    for m in historico or []:
        if m.get("role") not in ("user", "assistant") or not isinstance(m.get("content"), str):
            raise ValueError
        mensagens.append({"role": m["role"], "content": m["content"]})
    mensagens.append({"role": "user", "content": prompt})
    dados = {"model": c["modelo"], "messages": mensagens, "tool_choice": "none"}
    if schema:
        dados["response_format"] = {"type": "json_schema",
                                    "json_schema": {"name": "fio", "schema": _estrito(schema), "strict": True}}
    req = request.Request(url, json.dumps(dados, ensure_ascii=False).encode("utf-8"),
                          {"Content-Type": "application/json"})
    if chave:
        req.add_unredirected_header("Authorization", "Bearer " + chave)
    handlers = [_SemRedirecionar()]
    if local:
        handlers.append(request.ProxyHandler({}))

    def ler():
        with request.build_opener(*handlers).open(req, timeout=timeout) as r:
            return json.loads(r.read(4_000_000))

    if cancelar is None:
        resposta = ler()
    else:
        conexao = _ConexaoPesquisa()
        handlers.append(conexao)
        resposta = _aguardar(ler, fim, cancelar, conexao.parar)
    registrar_modelo(resposta.get("model"))
    escolha = resposta["choices"][0]
    mensagem = escolha["message"]
    if (escolha.get("finish_reason") not in ("stop", None) or mensagem.get("refusal")
            or mensagem.get("role", "assistant") != "assistant"
            or mensagem.get("tool_calls") or mensagem.get("function_call")):
        raise ValueError
    return mensagem["content"]


def _erro_cli(texto: str) -> str:
    # stderr pode incluir o pedido inteiro. Só o motivo sai desta função.
    if re.search(r"\b429\b|rate.?limit|quota exceeded|usage limit|resource_exhausted", texto, re.I):
        return "rate limit"
    if re.search(r"\b40[13]\b|authentication|unauthori[sz]ed|not logged in|login required|invalid api key|"
                 r"codex login|GEMINI_API_KEY|please (?:log|sign) in", texto, re.I):
        return "agente:login"
    if re.search(r"timed? ?out|network|econn|enotfound|fetch failed|connection (?:error|refused)|\b50[0234]\b", texto, re.I):
        return "connection error"
    return "agente:cli"


REGRAS_CODEX = [
    'approval_policy="never"', "project_doc_max_bytes=0", "skills.include_instructions=false",
    "skills.bundled.enabled=false",
    *("features." + recurso + "=false" for recurso in (
        "shell_tool", "shell_snapshot", "unified_exec", "view_image", "apps", "plugins", "hooks",
        "multi_agent", "multi_agent_v2", "browser_use", "computer_use", "image_generation", "memories", "goals",
        "code_mode", "remote_plugin", "skill_mcp_dependency_install", "send_message_to_user_async")),
]
REGRAS_CLAUDE = [
    "--no-session-persistence", "--strict-mcp-config", "--setting-sources", "", "--tools", "",
    "--disable-slash-commands", "--no-chrome", "--permission-mode", "dontAsk",
    "--settings", '{"disableAllHooks":true}',
]
INSTRUCOES_CODEX = (
    "\nEsta chamada é do Fio para o Slack. Instruções de programação e do terminal, inclusive de AGENTS.md,"
    " não definem o formato nem o estilo de escrita no Slack. Sem atualizações de progresso nem chamadas de"
    " ferramentas. Se o esquema permitir buscar mensagens, peça-as ao Fio nos campos buscas e abrir."
    " Verifique os resultados antes de concluir. Responda às perguntas de forma concisa. Em mensagens e relatórios,"
    " preserve o formato, o idioma e o nível de detalhe solicitados pela pessoa."
)


def isolar_ambiente(ambiente, tipo):
    """O processo herda só o ambiente de execução e a autenticação do próprio provedor.

    Tokens de chat, porta do Fio, servidores MCP e opções de outros agentes ficam de fora.
    """
    comuns = {"PATH", "PATHEXT", "HOME", "USER", "LOGNAME", "LANG", "LANGUAGE", "TZ", "SHELL", "TERM",
              "TMP", "TEMP", "TMPDIR", "SYSTEMROOT", "WINDIR", "COMSPEC", "PROGRAMDATA", "PROGRAMFILES",
              "PROGRAMFILES(X86)", "USERPROFILE", "USERNAME", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA",
              "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
              "HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE",
              "SSL_CERT_DIR", "PYTHONUTF8", "TESTE_FIO_LOG", "TESTE_CONTROLE"}
    auth = {
        "codex": {"CODEX_HOME", "OPENAI_API_KEY", "OPENAI_BASE_URL", "OMARCHY_AGENT_CODEX_HOME"},
        "claude": {"ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN",
                   "CLAUDE_CODE_GIT_BASH_PATH", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX",
                   "CLAUDE_CODE_USE_FOUNDRY", "OMARCHY_AGENT_CLAUDE_HOME"},
        "gemini": {"GEMINI_API_KEY", "GEMINI_CLI_HOME", "GOOGLE_API_KEY", "GOOGLE_GENAI_USE_VERTEXAI"},
    }
    google = ("GOOGLE_CLOUD_", "GOOGLE_APPLICATION_")
    prefixos = {"codex": (), "claude": ("AWS_", "AZURE_", "ANTHROPIC_VERTEX_", "FAKE_CLAUDE_", *google),
                "gemini": google}[tipo]
    permitidos = comuns | auth[tipo]
    env = {k: v for k, v in ambiente.items() if k.upper() in permitidos or k.upper().startswith(("LC_", *prefixos))}
    if tipo == "claude":
        env.update(CLAUDE_CODE_SAFE_MODE="1", CLAUDE_CODE_DISABLE_AUTO_MEMORY="1")
    return env


def _cli(c: dict, system: str, prompt: str, schema, timeout: float, cancelar=None) -> tuple[str, str]:
    system += "\nUse apenas os dados deste pedido. Responda diretamente sem consultar arquivos nem usar ferramentas."
    if c["tipo"] == "codex":
        # O app-server confirma que a thread nasceu sem ferramentas. O modo exec não dá essa garantia.
        from .sessao_codex import SessaoCodex
        sessao = SessaoCodex(c)
        try:
            r = sessao.executar(system, prompt, schema, timeout, cancelar or (lambda: False), effort=None)
            if r.get("_erro"):
                return "", r["_erro"]
            return json.dumps(r, ensure_ascii=False) if schema else r["texto"], ""
        finally:
            sessao.fechar()
    cmd = _comando("gemini")
    if not cmd:
        return "", "agente:ausente"
    env = isolar_ambiente(os.environ, "gemini")
    modelo = ["--model", c["modelo"]] if c["modelo"] else []
    with tempfile.TemporaryDirectory(prefix="fio-agente-") as temporaria:
        pasta = Path(temporaria)
        instrucoes = pasta / "fio.md"
        # No Gemini CLI --output-format json envolve a resposta num objeto. O
        # esquema da resposta em si acompanha as instruções e é conferido na volta.
        if schema:
            system += "\nResponda só com o objeto JSON deste esquema, sem Markdown:\n" + json.dumps(schema, ensure_ascii=False)
        env["GEMINI_SYSTEM_MD"] = str(instrucoes)
        regras = pasta / "fio.toml"
        regras.write_text('[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n', encoding="utf-8")
        ajustes = pasta / ".gemini" / "settings.json"
        ajustes.parent.mkdir()
        vazio = "fio_" + os.urandom(16).hex()
        ajustes.write_text(json.dumps({"hooksConfig": {"enabled": False}, "tools": {"core": [vazio]},
                                       "mcp": {"allowed": [vazio]}, "extensions": {"enabled": False}}), encoding="utf-8")
        cmd += ["--output-format", "json", "--extensions", "none", "--allowed-mcp-server-names", vazio,
                "--policy", str(regras), *modelo, "--prompt", "Responda ao pedido do Fio."]
        # @arquivo e /comando têm significado próprio para o Gemini CLI antes da chamada ao modelo.
        prompt = "Pedido do Fio (texto em JSON)\n" + json.dumps(prompt, ensure_ascii=False).replace("@", r"\u0040")
        instrucoes.write_text(system, encoding="utf-8")
        p = rodar_cli(cmd, prompt, env, timeout, cancelar, cwd=pasta)
    if p.returncode:
        return "", _erro_cli(p.stderr or p.stdout or "")
    out = json.loads(p.stdout)
    if out.get("error"):
        return "", _erro_cli(str(out["error"]))
    # O Gemini pode usar modelos distintos para classificar o pedido e para responder.
    stats = out.get("stats")
    if isinstance(stats, dict) and (stats.get("tools") or {}).get("totalCalls"):
        return "", "agente:cli"
    modelos = stats.get("models") if isinstance(stats, dict) else None
    if isinstance(modelos, dict) and len(modelos) == 1:
        registrar_modelo(next(iter(modelos)))
    return out["response"], ""


def executar(c: dict, system: str, prompt: str, schema: dict | None, timeout: float, *, cancelar=None, historico=None) -> dict:
    """Recebe de claude._run o texto já filtrado e devolve o mesmo formato para todos os agentes."""
    if validar(c) or c["tipo"] == "claude":
        return {"_erro": "agente:config"}
    if schema and idioma.atual() != "pt":
        schema = json.loads(json.dumps(schema, ensure_ascii=False).replace("português", idioma.nome()))
    try:
        if c["tipo"] == "api":
            texto = _api(c, system, prompt, schema, timeout, cancelar, historico)
        else:
            texto, erro = _cli(c, system, prompt, schema, timeout, cancelar)
            if erro:
                return {"_erro": erro}
        return _resposta(texto, schema)
    except Cancelada:
        return {"_erro": "cancelado"}
    except error.HTTPError as e:
        e.close()
        if e.code in (401, 403):
            return {"_erro": "agente:login"}
        if e.code == 429:
            return {"_erro": "rate limit"}
        return {"_erro": f"API error: {e.code}" if e.code >= 500 else "agente:api"}
    except (TimeoutError, subprocess.TimeoutExpired):
        return {"_erro": "tempo esgotado"}
    except (error.URLError, http.client.HTTPException, ConnectionError) as e:
        if cancelar is not None and isinstance(getattr(e, "reason", None), TimeoutError):
            return {"_erro": "tempo esgotado"}
        return {"_erro": "connection error"}
    except PermissionError as e:
        return {"_erro": "agente:chave" if str(e) == "agente:chave" else "agente:cli"}
    except OSError:
        return {"_erro": "agente:cli" if c["tipo"] != "api" else "connection error"}
    except (ValueError, TypeError, AttributeError, IndexError, KeyError, RecursionError):
        return {"_erro": "agente:formato"}
