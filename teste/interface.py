"""Teste a janela real no Linux com dados fictícios. Não inicia a ponte.

--fluidez mede a rolagem; --idiomas abre as telas em inglês e em espanhol e procura texto que ficou em português."""
import json
import os
import sys
import tempfile
from pathlib import Path

PASTA = Path(__file__).resolve().parent
sys.path.insert(0, str(PASTA.parent))
fluidez, idiomas = "--fluidez" in sys.argv, ["en", "es"] if "--idiomas" in sys.argv else []
script = (PASTA / ("fluidez.js" if fluidez else "idiomas.js" if idiomas else "interface.js")).read_text(encoding="utf-8")
pasta = tempfile.TemporaryDirectory(prefix="fio-interface-")
os.environ.update(XDG_DATA_HOME=pasta.name, XDG_CACHE_HOME=pasta.name, FIO_SEM_PONTE="1", FIO_SEM_BANDEJA="1",
                  FIO_APP_ID="io.writechoice.fio.teste.p" + str(os.getpid()), FIO_SIZE="1280x820", FIO_IDIOMA="pt",
                  FIO_MOLDURA="0")   # sem moldura: o teste não muda com o desktop de quem roda

from fio.app import FioApp  # noqa: E402


class Teste(FioApp):
    titulo = "Fio · Teste local"
    passou, idioma = False, ""

    def _no_idioma(self, i):
        # como na troca de verdade: a escolha vai para o localStorage e a janela recarrega
        self.idioma = idiomas[i]
        self._rodar_js(f"localStorage.setItem('fio.idioma','{self.idioma}');location.reload()")

    def _ligar_ponte(self):
        self._depois(20000, self._sair)

    def _mensagem(self, txt):
        msg = json.loads(txt)
        if msg.get("action") == "pronto":
            recarregar = not fluidez and not self._pronto
            self._pronto = True
            if idiomas and not self.idioma:
                self._no_idioma(0)
                return
            if recarregar and not idiomas:
                # A prévia precisa conseguir recarregar o HTML e reconectar a página.
                self._rodar_js("location.reload()")
                return
            self._rodar_js("((responder)=>{const resultado=texto=>responder({action:'resultado',texto});"
                           + script + "\n})(send)")
        elif msg.get("action") in ("tarefa_salvar", "tarefa_excluir", "priorizar", "config", "adiar", "dispensar", "item", "rascunho_chat"):
            # Só estas ações locais podem chegar ao núcleo. O estado é temporário.
            super()._mensagem(txt)
        elif msg.get("action") == "resultado":
            motor = "electron" if self.electron else "webkit"
            print(motor, msg["texto"], flush=True)
            self.passou = msg["texto"].startswith("OK")
            if self.passou and self.idioma and self.idioma != idiomas[-1]:
                self._no_idioma(idiomas.index(self.idioma) + 1)
                return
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
