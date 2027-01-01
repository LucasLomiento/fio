"""Prévia Linux ligada ao Slack. Cada execução do Fio ganha uma pasta privada nova."""
import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
from tempfile import TemporaryDirectory

from fio import sistema, store


def preparar(origem, destino, escolhas):
    """Importe as referências do usuário. Mensagens, cadernos e rascunhos ficam de fora."""
    arquivo = origem / "state.json"
    dados = store._interpretar(arquivo.read_text(encoding="utf-8") if arquivo.is_file() else "{}")
    cfg = {**dados["config"], "janela_ao_iniciar": True, "estilo_auto": False, **escolhas}
    cfg.setdefault("claude_auto", True)
    if "vista" in escolhas:
        cfg["vista"] = {**dados["config"].get("vista", {}), **escolhas["vista"]}
    estado = {k: dados[k] for k in ("rotinas", "favoritos", "prontas", "equipe")}
    estado["config"] = cfg
    estado["seguidas"] = {}
    for chave, c in dados["seguidas"].items():
        if c.get("channel") and not c.get("notas"):
            estado["seguidas"][chave] = store.conversa_nova(c["channel"], c.get("name") or c["channel"],
                                                           c.get("thread_ts"), c.get("titulo"))
    destino.mkdir(parents=True, mode=0o700)
    (destino / "state.json").write_text(json.dumps(estado, ensure_ascii=False), encoding="utf-8")
    if (origem / "estilo.json").is_file():
        shutil.copyfile(origem / "estilo.json", destino / "estilo.json")


def executar(origem, escolhas, iniciar):
    while True:
        with TemporaryDirectory(prefix="fio-teste-", dir=sistema.pasta_temporaria()) as pasta:
            raiz = Path(pasta)
            destino = raiz / "dados" / "fio"
            preparar(origem, destino, escolhas)
            (raiz / "tmp").mkdir(mode=0o700)
            env = dict(os.environ, FIO_APP_ID="io.writechoice.fio.previa", FIO_SEM_BANDEJA="1",
                       FIO_ATUALIZACAO="0", FIO_PREVIA_TEMPORARIA="1",
                       XDG_DATA_HOME=str(destino.parent), XDG_CACHE_HOME=str(raiz / "cache"),
                       XDG_STATE_HOME=str(raiz / "estado"), TMPDIR=str(raiz / "tmp"))
            codigo = iniciar(env)
            if codigo != sistema.REINICIAR_PREVIA:
                return codigo
            # O novo processo começa depois da saída da ponte antiga e da remoção da pasta.
            cfg = json.loads((destino / "state.json").read_text(encoding="utf-8"))["config"]
            escolhas = {k: cfg[k] for k in ("agente", "perfis_agentes", "claude_auto") if k in cfg}
            if "esforco" in cfg.get("vista", {}):
                escolhas["vista"] = {"esforco": cfg["vista"]["esforco"]}


def abrir(env):
    with subprocess.Popen(["./bin/fio"], env=env) as app:
        try:
            return app.wait()
        except (KeyboardInterrupt, SystemExit):
            app.terminate()
            try:
                app.wait(timeout=5)
            except subprocess.TimeoutExpired:
                app.kill()
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agente", choices=("codex", "claude", "gemini"), help="Testar os padrões deste agente")
    args = parser.parse_args()
    escolhas = {"agente": {"tipo": args.agente}} if args.agente else {}
    signal.signal(signal.SIGTERM, encerrar)
    return executar(Path(sistema.pasta_dados()), escolhas, abrir)


def encerrar(sinal, _quadro):
    raise SystemExit(128 + sinal)


if __name__ == "__main__":
    raise SystemExit(main())
