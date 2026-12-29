#!/usr/bin/env python3
"""A tela do Fio dentro do Slack, de ponta a ponta: o botão na barra da esquerda, o quadro que o agente põe
(fio/pagejs/agent.js) e a página que o Fio escreve nele (fio/tela.py, ui/js/dentro.js).

Sobe o Slack de mentira + Chromium sem tela (teste/fotos.sh, em portas próprias). Não abre a janela do Fio,
e o Claude é o de mentira: roda junto com o teste/ponta.py.

    python3 teste/tela.py            # ~40 s; sai com 0 se tudo passou
"""
from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

AQUI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAKE, PORT, TELA = os.environ.get("TELA_FAKE", "8803"), os.environ.get("TELA_PORT", "9303"), os.environ.get("TELA_X", ":171")
DIR = tempfile.mkdtemp(prefix="fio-tela-")
BIN_LOG = os.path.join(DIR, "bin-falso.log")
os.makedirs(os.path.join(DIR, "slack-perfil"))
os.environ.update({
    "PATH": os.pathsep.join([os.path.join(AQUI, "teste", "bin-falso"), os.path.join(AQUI, "teste", "claude-falso"), os.environ["PATH"]]),
    "FIO_IDIOMA": "pt", "FIO_SEM_AVISO": "1", "FIO_AGENDA_FALSA": "1", "FIO_ATUALIZACAO": "0", "FIO_SLACK_PORT": PORT,
    "XDG_DATA_HOME": os.path.join(DIR, "data"), "XDG_STATE_HOME": os.path.join(DIR, "state"), "FAKE_BIN_LOG": BIN_LOG,
    "FIO_SLACK_BIN": os.path.join(AQUI, "teste", "bin-falso", "slack"), "FIO_SLACK_PERFIL": os.path.join(DIR, "slack-perfil"),
})
sys.path.insert(0, AQUI)
AMB = dict(os.environ, FOTOS=os.path.join(DIR, "fotos"), FAKE=FAKE, PORT=PORT, TELA=TELA, APPID="io.writechoice.fio.tela")
falhas: list[str] = []


def ok(nome: str, cond, extra: str = ""):
    print(("ok    " if cond else "FALHOU") + f"  {nome}" + (f"  ({extra})" if extra and not cond else ""), flush=True)
    if not cond:
        falhas.append(nome)


def bin_falso() -> list[dict]:
    try:
        with open(BIN_LOG, encoding="utf-8") as f:
            return [json.loads(x) for x in f if x.strip()]
    except OSError:
        return []


def enviadas() -> list[dict]:
    with urllib.request.urlopen(f"http://127.0.0.1:{FAKE}/_enviadas", timeout=5) as r:
        return json.load(r)


def rodar():
    from fio.bridge import Bridge
    from fio.nucleo import Nucleo
    from fio.store import Store
    from fio.tela import Tela

    store = Store()
    b = Bridge(store, on_change=lambda: None)
    b.emit = lambda *a: None
    b.ciclo()
    rotina = store.rotina_salvar({"nome": "Resumo do dia", "destino": {"channel": "C0SALES", "nome": "#sales-system"}, "tipo": "claude",
                                  "repete": {"cada": "semana", "dias": [dt.date.today().isoweekday()]}, "hora": "00:00", "contexto": "O dia em três linhas.", "modelos": []})
    n = Nucleo.__new__(Nucleo)   # sem a janela: o que iria para ela fica anotado
    n.store, n.bridge, n._na_ui = store, b, (lambda fn, *a: fn(*a))
    b.pedido_do_slack, b.emit, b.on_change = n._pedido_do_slack, (lambda nome, d: n._js(nome, d)), (lambda: n._push())

    def espera(js, seg=10):
        fim = time.time() + seg
        while time.time() < fim:
            try:
                if b._call(js):
                    return True
            except Exception:
                pass
            time.sleep(0.1)
        return False
    b.definir_placar({"partes": [{"tipo": "responder", "n": 1, "c": "responder", "txt": "1 para responder"}, {"tipo": "rotinas", "n": 1, "c": "rotina", "txt": "1 rotina"}],
                      "listas": [{"tipo": "responder", "titulo": "Para responder", "n": 1, "itens": [], "mais": ""},
                                 {"tipo": "rotinas", "titulo": "Rotinas", "n": 1, "mais": "", "ir": "lista:rotinas", "itens": [{"k": "rotina:" + rotina, "t": "Resumo do dia", "d": "#sales-system", "q": "00:00"}]}],
                      "titulo": "O que espera você", "vazio": "", "nada": "", "pronto": "", "abrir": "Abrir no Fio", "desfazer": "Desfazer", "dica": "Fio"})
    b.cdp.call("Emulation.setDeviceMetricsOverride", {"width": 1266, "height": 900, "deviceScaleFactor": 1, "mobile": False})
    threading.Thread(target=b._vigiar_placar, daemon=True).start()

    abertos, para_janela = [], []
    n._apresentar = lambda: abertos.append("janela")
    n._checar_trava, n._checar_ultimo = threading.Lock(), None
    n._pronto, n.bandeja, n._tema, n._rodar_js, n._depois = True, None, {}, (lambda js: para_janela.append(js) if "__resultado" in js else None), (lambda ms, fn: fn())
    n._push = lambda *a, **k: n.tela.atualizar()   # a janela na bandeja: só a tela recebe
    n._resultado = lambda r: type(n)._resultado(n, r)
    n.tela = Tela(n)
    b.mensagem_da_tela = n.tela.mensagem

    def na_tela(js, seg=10):
        fim = time.time() + seg
        while time.time() < fim:
            try:
                r = n.tela._onde and b.cdp.evaluate(js, contexto=n.tela._onde[1])
                if r:
                    return r
            except Exception:
                pass
            time.sleep(0.1)
        return False

    def ate(cond, seg=8):
        fim = time.time() + seg
        while time.time() < fim and not cond():
            time.sleep(0.05)
        return cond()
    trilho, aberta = "document.querySelector('.fio-trilho')", "document.documentElement.hasAttribute('data-fio-tela')"
    guardado = b._call("JSON.stringify(Object.keys(localStorage).sort())")
    ok("o botão Fio fica no fim da barra da esquerda", espera(f"{trilho} === document.querySelector('.p-tab_rail [role=tablist]').lastElementChild"
       f" && {trilho}.getBoundingClientRect().height > 40 && !document.getElementById('fio-tela')"))
    # os arquivos de letra com os nomes de lá (o endereço não existe aqui: só importa que a tela use os mesmos)
    b._call("document.body.style.fontFamily = 'Slack-Lato, sans-serif'; for (const n of ['regular-e68', 'bold-227']) { const l = document.createElement('link');"
            " Object.assign(l, {rel: 'preload', as: 'font', href: `/files/lato-3-lato-${n}.woff2`}); document.head.append(l); } 1")
    b._call(trilho + ".click(); 1")
    ok("abre Meu dia", bool(na_tela("!!document.querySelector('#main .home.inicio') && document.querySelector('#faixa [aria-current]').textContent === 'Meu dia'")))
    ok("fica no lugar das conversas, com o ícone do Fio aceso e os menus do Slack por cima", b._call("(() => {"
       "const r = s => { const x = document.querySelector(s).getBoundingClientRect(); return [x.x, x.y, x.width, x.height].join(); }, bg = b => getComputedStyle(b.querySelector('.p-tab_rail__button__icon')).backgroundColor;"
       "const menu = document.body.appendChild(document.createElement('div')); menu.style.cssText = 'position:fixed;z-index:1000;left:300px;top:200px;width:50px;height:50px';"
       "const porCima = document.elementFromPoint(320, 220) === menu, tela = document.elementFromPoint(600, 400).id; menu.remove();"
       "return r('#fio-tela') === r('.p-client_workspace__layout') && porCima && tela === 'fio-tela' && document.querySelector('.fio-trilho').getAttribute('aria-selected') === 'true'"
       " && bg(document.querySelector('.fio-trilho')) !== 'rgba(0, 0, 0, 0)' && bg(document.querySelector('[data-qa=tab_rail_home_button]')) === 'rgba(0, 0, 0, 0)'; })()"))
    ok("só com o que o Slack não tem, em uma coluna", na_tela("(() => { const v = s => !!document.querySelector(s)?.getClientRects().length; return !v('#side') && !v('#right') && !v('.rodape') && v('#main'); })()"))
    ok("o Slack não enxerga os scripts, e nada fica guardado no navegador dele",
       b._call("(w => typeof w.fioDentro + typeof w.fioLocal + typeof w.D + typeof w.__FIO)(document.getElementById('fio-tela').contentWindow)") == "undefined" * 4
       and na_tela("(localStorage.setItem('fio.teste', '1'), localStorage.getItem('fio.teste'))") == "1"
       and b._call("JSON.stringify(Object.keys(localStorage).sort())") == guardado)
    ok("usa a letra do Slack, dos mesmos arquivos", na_tela("getComputedStyle(document.body).fontFamily").startswith(("Slack-Lato", '"Slack-Lato"'))
       and na_tela(f"(document.querySelector('style').textContent.match(/@font-face[^}}]*127.0.0.1:{FAKE}.files.lato-3-lato-/g) || []).length") == 2)
    ok("usa as cores do Slack", na_tela("(c => c.backgroundColor + c.color)(getComputedStyle(document.body))") == "rgb(26, 29, 33)rgb(209, 210, 211)")
    na_tela("(document.querySelector('[data-act=nova-tarefa]').click(), document.querySelector('#tarefa-texto').value = 'Conferir a <b>nota</b>', document.querySelector('#salvar-tarefa').click(), 1)")
    ok("a tarefa criada nela é guardada e aparece, com a janela na bandeja",
       bool(na_tela("!document.querySelector('#editor-tarefa').open && [...document.querySelectorAll('#main *')].some(e => !e.children.length && e.textContent === 'Conferir a <b>nota</b>')"))
       and any(t["texto"] == "Conferir a <b>nota</b>" for t in store.data["pessoais"].values()))
    ok("a resposta vai só para quem pediu", not para_janela, str(para_janela)[:200])
    n._resultado({"acao": "adiar", "ok": False, "error": "da janela"})
    n.tela._pedidas.add("lembrar")
    n._resultado({"acao": "lembrar", "ok": False, "error": "da tela"})
    ok("a que demora também", len(para_janela) == 1 and "da janela" in para_janela[0] and bool(na_tela("document.querySelector('#toast').textContent.includes('da tela')")))
    na_tela("(send({action: 'placar', dados: null}), 1)")
    ok("a conta da barra continua sendo da janela", bool(b._placar))
    # ---- o visual: cartões por urgência, com a cor de cada tipo e a foto de quem pediu ----
    ok("Meu dia em duas colunas, com o próximo passo e a agenda", bool(na_tela("document.querySelectorAll('.colunas-dia > div').length === 2 && !!document.querySelector('.colunas-dia .proximo-passo') && !!document.querySelector('.agenda-dia.cartao')")))
    na_tela("(document.querySelector('#faixa [data-sel=\"lista:agora\"]').click(), 1)")
    ok("Pendências por urgência, um cartão por grupo", bool(na_tela("!UI.quadros && document.querySelectorAll('.grupo-fila > .cartao .item-fila').length > 0"
       " && [...document.querySelectorAll('.grupo-fila')].every(g => g.querySelectorAll(':scope > .cartao').length === 1) && document.querySelector('.resumo-fila').textContent.includes('com você')")))
    ok("a foto de quem pediu fica ao lado do nome", bool(na_tela("(ESC.usuarios.forEach(u => u.avatar = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='), render(D), !!document.querySelector('.meta-fila .av img'))")))
    ok("a tarefa é um círculo, e concluir ali risca e deixa desfazer", bool(na_tela("(() => { const b = [...document.querySelectorAll('.item-fila')].find(i => i.textContent.includes('Conferir a <b>nota</b>'))?.querySelector('.marcar-fila'); b?.click(); return !!b; })()"))
       and ate(lambda: any(k.startswith("local:") for k in store.data["feitos"])) and bool(na_tela("!!document.querySelector('#toast button')")), str(store.data["feitos"])[:200])
    na_tela("(document.querySelector('#toast button').click(), 1)")
    ok("desfazer traz ela de volta", ate(lambda: not store.data["feitos"]) and bool(na_tela("[...document.querySelectorAll('.item-fila')].some(i => i.textContent.includes('Conferir a <b>nota</b>'))")), str(store.data["feitos"])[:200])
    store.set_config({"modo_lider": True})
    n.tela.atualizar()
    na_tela("(document.querySelector('#faixa [data-sel=pessoas]').click(), 1)")
    ok("em Pessoas, nada manda arrastar para a lateral, que só existe na janela", bool(na_tela("liderOn() && document.querySelectorAll('.contato').length > 0 && !document.querySelector('#main [data-arr-id], #main [title*=lateral]')")))
    store.set_config({"modo_lider": False})
    n.tela.atualizar()
    para_janela.clear()
    na_tela("(document.querySelector('#faixa [data-sel=ajustes]').click(), 1)")
    ok("Ajustes confere as conexões e responde aqui", bool(na_tela("CHK?.slack_porta && !!document.querySelector('#main .aj')")) and not para_janela)
    na_tela("(document.querySelector('[data-act=janela]').click(), 1)")
    ok("a janela só abre por um pedido", ate(lambda: abertos) == ["janela"], str(abertos))
    b._call("(window.__teclas = [], document.addEventListener('keydown', e => window.__teclas.push(e.key)), 1)")
    na_tela("(['k', 'c'].forEach(key => document.body.dispatchEvent(new KeyboardEvent('keydown', {key, ctrlKey: true, bubbles: true, cancelable: true}))), document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'j', bubbles: true})), 1)")
    ok("os atalhos do Slack continuam valendo", b._call("window.__teclas.join()") == "k", str(b._call("window.__teclas.join()")))
    na_tela("(document.querySelector('[data-sel=\"lista:agora\"]').click(), 1)")
    b._call("document.querySelector('[data-qa=tab_rail_dms_button]').click(); 1")
    ok("outro ícone volta para o Slack", b._call(f"!{aberta} && getComputedStyle(document.getElementById('fio-tela')).visibility") == "hidden" and ate(lambda: not n.tela.aberta))
    b._call("document.querySelector('.fio-parte').click(); document.querySelector('.fio-abrir').click(); 1")
    ok("Abrir no Fio, na barra, abre a tela onde ela estava", espera(aberta) and bool(na_tela("UI.sel === 'lista:agora'")))

    # ---- rotinas: da barra até a mensagem enviada ----
    b._call("document.querySelectorAll('.fio-parte')[1].click(); document.querySelector('#fio-lista .fio-ir').click(); 1")
    ok("a rotina da barra abre na tela", bool(na_tela(f"UI.sel === 'rotina:{rotina}' && !!document.querySelector('#rot-pedir button') && document.querySelector('#faixa [aria-current]').textContent.startsWith('Rotinas')")))
    ok("cada parte dela num cartão, com o contexto ao lado", bool(na_tela("document.querySelectorAll('.partes-rotina .cartao').length >= 2 && !!document.querySelector('.mensagem-rotina .cbox') && !document.querySelector('#rot-estado').textContent")))
    ok("e todo botão com nome parece botão", bool(na_tela("(bs => bs.length > 6 && bs.every(b => getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)'))"
       "([...document.querySelectorAll('#faixa .btn, .perguntar-claude, #main .btn, #main .fb[data-x]')].filter(b => b.getClientRects().length))")))
    na_tela("(document.querySelector('[data-x=\"rotina-escrever\"]').click(), 1)")
    ok("o Claude escreve a mensagem na caixa", bool(na_tela("document.querySelector('#resp-rotina').value.trim()")) and not enviadas())
    para_janela.clear()
    na_tela("(document.querySelector('#resp-rotina').value = 'Hoje saiu a revisão', digitou('rotina'), document.querySelector('[data-enviar=rotina]').click(), 1)")
    ok("Enviar manda no Slack e marca a vez", ate(lambda: any(x.get("text") == "Hoje saiu a revisão" and x.get("channel") == "C0SALES" for x in enviadas()))
       and ate(lambda: any(v["como"] == "enviada" for v in store.data["rotinas"][rotina]["vezes"].values())) and bool(na_tela("document.querySelector('#rot-estado').textContent.includes('Enviada hoje')")))
    ok("e a confirmação fica só nela", not para_janela, str(para_janela)[:200])

    # ---- pedir ao Claude e voltar para o Slack antes da resposta ----
    na_tela("(document.querySelector('#faixa .perguntar-claude').click(), enviarConsulta('Crie uma rotina em #sales-system'), 1)")
    ate(lambda: len(n.tela._pedidas) > 0)
    b._call("document.querySelector('[data-qa=tab_rail_dms_button]').click(); 1")
    ok("o botão Fio avisa que o Claude respondeu", espera(f"{trilho}.hasAttribute('data-pronta') && !{aberta}"))
    b._call(trilho + ".click(); 1")
    ok("a resposta está na tela, e o aviso sai", bool(na_tela("CONSULTA.itens.at(-1).texto === 'Preparei a rotina.' && document.querySelector('#consulta').open && !!document.querySelector('#consulta .acao')"))
       and espera(f"!{trilho}.hasAttribute('data-pronta')"))
    na_tela("(document.querySelector('#consulta [data-x=\"consulta-acao-fazer\"]').click(), 1)")
    ok("o cartão dela só vale com o clique", ate(lambda: len(store.data["rotinas"]) == 2) and bool(na_tela("document.querySelector('#consulta .feita')?.textContent.includes('Rotina criada')")), str(na_tela("document.querySelector('#consulta .acao').outerHTML")))
    antes = len(bin_falso())
    na_tela("(document.execCommand = () => { window.copiado = document.activeElement.value; }, CONSULTA.itens.at(-1).acoes = [{tipo: 'rascunho', nome: '#sales-system', channel: 'C0SALES', texto: 'até sexta'}],"
            " pintarConsulta(), document.querySelector('#consulta [data-x=\"consulta-acao-fazer\"]').click(), 1)")
    ok("o rascunho vai copiado, e a conversa abre no Slack", na_tela("window.copiado") == "até sexta" and ate(lambda: any("id=C0SALES" in " ".join(x["args"]) for x in bin_falso()[antes:])) and "c:C0SALES" not in store.data["rascunhos"])
    na_tela("(document.querySelector('#consulta').close(), 1)")

    # ---- o clique num aviso da área de trabalho ----
    b._call("history.pushState({}, '', '/client/T1/D0ANA01'); document.body.appendChild(document.createElement('i')); 1")
    espera("!" + aberta)
    antes = len(bin_falso())
    n._abrir_do_aviso("rotina:" + rotina)
    ok("o aviso da rotina abre a tela nela, com o Slack na frente", espera(aberta) and bool(na_tela(f"UI.sel === 'rotina:{rotina}'")) and ate(lambda: len(bin_falso()) > antes) and abertos == ["janela"], str(abertos))
    n._abrir_do_aviso("C0SALES:1783000000.000200")
    ok("o da tarefa abre a conversa", ate(lambda: any("id=C0SALES&message=1783000000.000200" in " ".join(x["args"]) for x in bin_falso()[antes:])) and abertos == ["janela"], str(bin_falso()[antes:]))

    def altura(h):
        b.cdp.call("Emulation.setDeviceMetricsOverride", {"width": 1266, "height": h, "deviceScaleFactor": 1, "mobile": False})
        b._call("window.dispatchEvent(new Event('resize')); 1")   # sem tela, o Chromium não avisa sozinho
    altura(420)
    ok("numa janela baixa, o botão não cobre os do pé da barra", espera(f"!{trilho}.offsetHeight") and espera("document.getElementById('fio-tela').getBoundingClientRect().height < 400"))
    altura(900)
    ok("e volta com ela", espera(f"{trilho}.offsetHeight > 40"))
    na_tela("(document.querySelector('[data-sel=\"lista:agora\"]').click(), 1)")
    antes = len(bin_falso())
    na_tela("(abrirChat('C0SALES', {msg: '1783000000.000200'}), 1)")
    ok("a conversa abre no Slack, e a tela espera ela chegar", ate(lambda: any("id=C0SALES&message=1783000000.000200" in " ".join(x["args"]) for x in bin_falso()[antes:])) and b._call(aberta))
    b._call("history.pushState({}, '', '/client/T1/C0SALES'); document.body.appendChild(document.createElement('i')); 1")
    ok("e sai da frente quando chega", espera("!" + aberta, 1.5))
    b._call(trilho + ".click(); 1")
    na_tela("(window.marca = 'a mesma', 1)")
    velha, n.tela = n.tela, Tela(n)   # o Fio fechou de repente e abriu de novo, com a tela aberta
    b.mensagem_da_tela, b._sessao = n.tela.mensagem, "outra"
    b._mostrar_placar()
    ok("o Fio reaberto continua na mesma página", na_tela("window.marca") == "a mesma" and velha is not n.tela)
    store.set_config({"idioma": "en"})
    n.tela.atualizar()
    ok("outro idioma monta a página de novo", bool(na_tela("!window.marca && document.querySelector('#faixa [aria-current]')?.textContent === 'My day'")))
    store.set_config({"idioma": "pt"})
    b.cdp.call("Page.reload")
    ok("some quando o Slack recarrega, e o botão volta", espera(f"window.__FIO && !!{trilho} && !{aberta} && !document.getElementById('fio-tela')"))
    b._call(trilho + ".click(); 1")
    ok("e abre de novo, em português", bool(na_tela("document.querySelector('#faixa [aria-current]')?.textContent === 'Meu dia'")))
    na_tela("(send({action: 'config', mudancas: {mostrar_no_slack: false}}), 1)")
    ok("desligar o Fio no Slack devolve a janela", ate(lambda: len(abertos) == 2) and not n.tela.abrir(""), str(abertos))
    store.set_config({"mostrar_no_slack": True})
    n.tela.pedido({"aberta": False})
    b.despedir()
    ok("some quando o Fio fecha, com o botão", b._call(f"!{trilho} && !{aberta} && !document.getElementById('fio-tela')"))


def main() -> int:
    fotos = os.path.join(AQUI, "teste", "fotos.sh")
    subprocess.run([fotos, "preparar"], env=AMB, check=True, stdout=subprocess.DEVNULL)
    try:
        rodar()
    finally:
        subprocess.run([fotos, "parar"], env=AMB)
    print(f"\n{len(falhas)} falha(s)" if falhas else "\ntudo certo")
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
