"""Janela Linux com recarga da interface. Use teste/rodar.sh --previa."""
import json
import os
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
UI = RAIZ / "ui"
sys.path.insert(0, str(RAIZ))
if (os.environ.get("FIO_APP_ID") != "io.writechoice.fio.previa" or
        os.environ.get("FIO_SLACK_PORT") != "9281" or
        os.environ.get("FIO_CLAUDE") != str(RAIZ / "teste/claude-falso/claude") or
        os.environ.get("FIO_AGENDA_FALSA") != "1"):
    sys.exit("Use teste/rodar.sh --previa")

from fio.app import FioApp, GLib


def versoes():
    return {p: p.stat().st_mtime_ns for p in UI.rglob("*") if p.suffix in (".css", ".js", ".html")}


class Previa(FioApp):
    titulo = "Fio · Prévia local"

    def do_activate(self):
        ja_aberta = bool(self.win or self.electron)
        self.store.set_config({"boas_vindas": True, "modo_lider": True})
        super().do_activate()
        if not ja_aberta:
            self.versoes = versoes()
            GLib.timeout_add(450, self.conferir)

    def conferir(self):
        try:
            atual = versoes()
            if atual == self.versoes:
                return True
            mudou = {p for p in set(atual) | set(self.versoes) if atual.get(p) != self.versoes.get(p)}
            self.versoes = atual
            print("Atualizando", ", ".join(p.name for p in mudou), flush=True)
            if mudou == {UI / "fio.css"}:
                css = json.dumps((UI / "fio.css").read_text())
                self._rodar_js("""(() => {
                    const estilo=document.createElement('style');
                    estilo.textContent=%s;
                    document.querySelector('link[rel=stylesheet],style#previa').replaceWith(estilo);
                    estilo.id='previa';
                })()""" % css)
            else:
                self._rodar_js("""(() => {
                    sessionStorage.previa=JSON.stringify({itemAgora:UI.itemAgora,expandido:UI.expandido,
                        buscaFila:UI.buscaFila,buscaPessoas:UI.buscaPessoas,rolagem:$('#main .home')?.scrollTop});
                    location.reload();
                })()""")
        except OSError:
            pass
        return True

    def _mensagem(self, txt):
        acao = json.loads(txt).get("action")
        if acao in ("abrir_slack", "reabrir_slack", "entrar_claude", "abrir_conversa", "lembrar", "abrir"):
            self._rodar_js("toast('Ação externa desativada na prévia')")
            return
        super()._mensagem(txt)
        if acao == "pronto":
            self._rodar_js("""(() => {
                UI.passosEscondidos=true;
                if(sessionStorage.previa){
                    const estado=JSON.parse(sessionStorage.previa);
                    Object.assign(UI,estado);
                    renderMain(); renderRight();
                    const el=$('#main .home'); if(el) el.scrollTop=estado.rolagem||0;
                }else if(!UI.sel) selecionar('lista:agora');
                document.querySelector('#brand span').textContent='Fio · Prévia';
                console.log('Prévia pronta',UI.sel);
            })()""")


Previa().run(None)
