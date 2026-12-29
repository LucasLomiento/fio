"""Janela opcional do Linux. A ponte continua no processo Python.

Duas filas de texto pelos pipes do processo filho. O laço do GTK continua
responsável pela instância única e pela execução serial das ações do Fio.
"""
import json
import os
import queue
import subprocess
import threading
from pathlib import Path

from . import sistema


def executavel(taxas):
    modo = os.getenv("FIO_JANELA", "auto")
    if modo != "electron" and (modo != "auto" or not any(hz > 60_500 for hz in taxas)):
        return None
    # Só o runtime do sistema. Não use o executável privado de outro aplicativo.
    pasta = Path("/usr/bin")
    candidatos = [p for p in pasta.glob("electron*") if p.name[8:].isdigit()]
    candidatos.sort(key=lambda p: int(p.name[8:]), reverse=True)
    return next((p for p in [pasta / "electron", *candidatos] if p.is_file() and os.access(p, os.X_OK)), None)


class Janela:
    def __init__(self, exe, titulo, fundo, ao_receber, ao_fechar, ao_mudar_visibilidade, ao_minimizar=None, ao_escolher_pasta=None,
                 oculta=False):
        self._fila = queue.SimpleQueue()
        script = Path(__file__).with_name("janela.cjs")
        perfil = Path(sistema.pasta_dados()) / "janela"
        perfil.mkdir(parents=True, exist_ok=True)
        args = [exe]
        if os.getenv("GDK_BACKEND") == "x11":
            args.append("--ozone-platform=x11")
        env = {k: v for k, v in os.environ.items() if k != "ELECTRON_RUN_AS_NODE"}
        env["FIO_OCULTA"] = "1" if oculta else "0"   # carrega a página e só aparece quando a pessoa pedir
        env["FIO_MOLDURA"] = "1" if sistema.moldura() else "0"   # a mesma escolha da janela do WebKit
        self.processo = subprocess.Popen(
            [*args, script, perfil, titulo, fundo], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            text=True, encoding="utf-8", env=env)
        threading.Thread(target=self._escrever, daemon=True).start()
        threading.Thread(target=self._ler, args=(ao_receber, ao_fechar, ao_mudar_visibilidade, ao_minimizar, ao_escolher_pasta),
                         daemon=True).start()

    def enviar(self, **dados):
        self._fila.put(dados)

    def _escrever(self):
        # A página pode receber imagens grandes. Nunca bloqueie a thread da janela.
        try:
            with self.processo.stdin as entrada:
                while (dados := self._fila.get()) is not None:
                    entrada.write(json.dumps(dados, ensure_ascii=False) + "\n")
                    entrada.flush()
        except BrokenPipeError:
            pass

    def _ler(self, ao_receber, ao_fechar, ao_mudar_visibilidade, ao_minimizar=None, ao_escolher_pasta=None):
        with self.processo.stdout as saida:
            for linha in saida:
                if linha.startswith("fio:"):
                    ao_receber(linha[4:])
                elif linha.startswith("janela:pasta:") and ao_escolher_pasta:
                    ao_escolher_pasta(json.loads(linha[13:]))
                elif linha.strip() in ("janela:oculta", "janela:visivel"):
                    ao_mudar_visibilidade(linha.strip() == "janela:oculta")
                elif linha.strip() in ("janela:minimizada", "janela:restaurada") and ao_minimizar:
                    ao_minimizar(linha.strip() == "janela:minimizada")
        self._fila.put(None)
        ao_fechar(self.processo.wait())
