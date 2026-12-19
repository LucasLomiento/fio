"""Teste a janela real no Linux com dados fictícios. Não inicia a ponte."""
import json
import os
import sys
import tempfile
from pathlib import Path

PASTA = Path(__file__).resolve().parent
sys.path.insert(0, str(PASTA.parent))
fluidez = "--fluidez" in sys.argv
script = (PASTA / ("fluidez.js" if fluidez else "interface.js")).read_text(encoding="utf-8")
pasta = tempfile.TemporaryDirectory(prefix="fio-interface-")
os.environ.update(XDG_DATA_HOME=pasta.name, XDG_CACHE_HOME=pasta.name, FIO_SEM_PONTE="1", FIO_SEM_BANDEJA="1",
                  FIO_APP_ID="io.writechoice.fio.teste.p" + str(os.getpid()), FIO_SIZE="1280x820",
                  FIO_MOLDURA="0")   # sem moldura: o teste não muda com o desktop de quem roda

from fio.app import FioApp  # noqa: E402


class Teste(FioApp):
    titulo = "Fio · Teste local"
    passou = False

    def _ligar_ponte(self):
        self._depois(20000, self._sair)

    def _mensagem(self, txt):
        msg = json.loads(txt)
        if msg.get("action") == "pronto":
            recarregar = not fluidez and not self._pronto
            self._pronto = True
            if recarregar:
                # A prévia precisa conseguir recarregar o HTML e reconectar a página.
                self._rodar_js("location.reload()")
                return
            self._rodar_js("((responder)=>{const resultado=texto=>responder({action:'resultado',texto});"
                           + script + "\n})(send)")
        elif msg.get("action") in ("tarefa_salvar", "tarefa_excluir", "priorizar", "config", "adiar", "dispensar", "rascunho_chat"):
            # Só estas ações locais podem chegar ao núcleo. O estado é temporário.
            super()._mensagem(txt)
        elif msg.get("action") == "resultado":
            motor = "electron" if self.electron else "webkit"
            print(motor, msg["texto"], flush=True)
            self.passou = msg["texto"].startswith("OK")
            if os.getenv("FIO_JANELA") == "electron" and not self.electron:
                print("O Electron solicitado não abriu.")
                self.passou = False
            if self.electron:
                self._rodar_js("window.close()")
            else:
                self.quit()


teste = Teste()
teste.run([])
sys.exit(0 if teste.passou else 1)
