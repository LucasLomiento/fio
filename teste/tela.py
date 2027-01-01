#!/usr/bin/env python3
"""A tela do Fio dentro do Slack, de ponta a ponta: o botão na barra da esquerda, o quadro que o agente põe
(fio/pagejs/agent.js) e a página que o Fio escreve nele (fio/tela.py, ui/js/dentro.js).

Sobe o Slack de mentira + Chromium sem tela (teste/fotos.sh, em portas próprias). Não abre a janela do Fio,
e o Claude é o de mentira: roda junto com o teste/ponta.py.

    python3 teste/tela.py            # ~40 s; sai com 0 se tudo passou
    python3 teste/tela.py --abas     # só a tela como aba do Slack: o voltar, o avançar e o ícone aceso
"""
from __future__ import annotations

import datetime as dt
import json
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.request

AQUI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FAKE, PORT, TELA = os.environ.get("TELA_FAKE", "8803"), os.environ.get("TELA_PORT", "9303"), os.environ.get("TELA_X", ":171")
DIR = tempfile.mkdtemp(prefix="fio-tela-")
BIN_LOG = os.path.join(DIR, "bin-falso.log")
os.makedirs(os.path.join(DIR, "slack-perfil"))
os.environ.update({
    "PATH": os.pathsep.join([os.path.join(AQUI, "teste", "bin-falso"), os.path.join(AQUI, "teste", "claude-falso"), os.environ["PATH"]]),
    "FIO_CODEX": os.path.join(DIR, "codex-inexistente"),
    "CODEX_HOME": os.path.join(DIR, "codex"), "GEMINI_CLI_HOME": DIR, "CLAUDE_CONFIG_DIR": os.path.join(DIR, "claude"),
    "FIO_IDIOMA": "pt", "FIO_SEM_AVISO": "1", "FIO_ATUALIZACAO": "0", "FIO_SLACK_PORT": PORT,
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
    from fio import caderno
    from fio.bridge import Bridge
    from fio.nucleo import Nucleo
    from fio.store import Store
    from fio.tela import Tela

    store = Store()
    b = Bridge(store, on_change=lambda: None)
    b.emit = lambda *a: None
    b.ciclo()
    rotina = store.rotina_salvar({"nome": "Resumo do dia", "destino": {"channel": "C0SALES", "nome": "#sales-system"}, "tipo": "claude",
                                  "repete": {"cada": "semana", "dias": [dt.date.today().isoweekday() % 7]}, "hora": "00:00", "contexto": "O dia em três linhas.", "modelos": []})
    n = Nucleo.__new__(Nucleo)   # sem a janela: o que iria para ela fica anotado
    n._envios_rotina = set()
    # como no app: a thread da janela atende um de cada vez, e uma resposta só vem depois de o pedido terminar
    fila: queue.Queue = queue.Queue()

    def janela():
        while True:
            fn, a = fila.get()
            try:
                fn(*a)
            except Exception:
                traceback.print_exc()
    threading.Thread(target=janela, daemon=True).start()
    n.store, n.bridge, n._na_ui = store, b, (lambda fn, *a: fila.put((fn, a)))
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
    b.mensagem_da_tela = lambda txt: n._na_ui(n.tela.mensagem, txt)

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
    def abas():
        # ---- a tela é uma aba do próprio Slack: o voltar, o avançar e o ícone aceso são os dele ----
        fechada, no = f"!{aberta}", lambda c: f"location.pathname.endsWith('{c}')"
        seta = lambda d: b._call(f"document.querySelector('[data-qa=history_{d}_button]').click(); 1")
        acesos = "[...document.querySelectorAll('.p-tab_rail__button--active')].map(x => x.dataset.qa || 'fio').join()"
        na_aba = "((history.state || {}).activeTab === 'agents')"
        b._call("""window.piscou = 0; (function olha() { if (!document.documentElement.hasAttribute('data-fio-tela') && !window.semOlhar
        && document.querySelector('.p-view_contents--primary').dataset.aba === 'agents') window.piscou++; setTimeout(olha, 4); })();
        irParaAba('home', null, 'C0NATIVA'); 1""")
        espera(f"{fechada} && {no('C0NATIVA')} && {acesos} === 'tab_rail_home_button'")
        pontos = b._call("navigation.entries().length")
        b._call(trilho + ".click(); 1")
        ok("o botão Fio leva o Slack para a aba dele, como um passo do histórico", espera(f"{aberta} && {na_aba} && navigation.entries().length === {pontos} + 1"))
        ok("e só o ícone do Fio fica aceso", espera(f"{acesos} === 'fio'"), str(b._call(acesos)))
        seta("back")
        ok("a seta do Slack volta para a conversa, com o ícone dela aceso", espera(f"{fechada} && {no('C0NATIVA')} && {acesos} === 'tab_rail_home_button'"), str(b._call(acesos)))
        seta("forward")
        ok("e avança para o Fio", espera(f"{aberta} && {na_aba} && {acesos} === 'fio'"))
        na_tela("(document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true})), 1)")
        b._call("(d => d.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true})))(document); 1") if b._call(aberta + " && " + na_aba) else None
        ok("Alt+seta volta também", espera(f"{fechada} && {no('C0NATIVA')}"))
        b._call("history.forward(); 1")
        ok("o avançar do próprio Slack traz a tela", espera(f"{aberta} && {na_aba}") and b._call("navigation.entries().length") == pontos + 1)
        b._call("document.getElementById('fio-tela').contentDocument.dispatchEvent(new MouseEvent('mouseup', {button: 3, bubbles: true, cancelable: true})); 1")
        ok("e o botão do lado do mouse, dentro da tela, volta", espera(f"{fechada} && {no('C0NATIVA')}"))
        b._call(trilho + ".click(); 1")
        espera(f"{aberta} && {na_aba}")
        na_tela("(selecionar('lista:agora'), selecionar('lista:rotinas'), selecionar('pessoas'), 1)")
        seta("back")
        ok("dentro da tela, a seta passa antes pelos lugares dela", na_tela("UI.sel") == "lista:rotinas" and b._call(f"{aberta} && {na_aba}"), str(na_tela("UI.sel")))
        b._call("irParaAba('home', null, 'C0ABERTA'); 1")
        ok("a conversa aberta pelo Fio cobre a tela", espera(f"{fechada} && {no('C0ABERTA')}"))
        seta("back")
        ok("voltar dela cai no lugar em que a tela estava", espera(aberta) and ate(lambda: na_tela("UI.sel") == "lista:rotinas"), str(na_tela("UI.sel")))
        b._call("document.querySelector('[data-qa=tab_rail_dms_button]').click(); 1")
        ok("outro ícone da barra sai dela", espera(f"{fechada} && {acesos} === 'tab_rail_dms_button'"))
        ok("e a página de baixo não aparece em nenhuma troca", b._call("window.piscou") == 0, str(b._call("window.piscou")))
        b._call(trilho + ".click(); 1")
        espera(f"{aberta} && {na_aba}")
        b.cdp.call("Emulation.setFocusEmulationEnabled", {"enabled": True})
        b._call("(i => { document.querySelector('.p-client_workspace__layout').append(i); i.focus(); })(document.createElement('input')); 1")
        ok("o foco que o Slack põe na página de baixo volta para a tela", b._call("document.activeElement.id") == "fio-tela")
        n.tela.mensagem(json.dumps({"action": "abrir_conversa", "channel": "C0SALES"}))
        time.sleep(.6)
        ok("ela espera a conversa chegar, sem mostrar outra coisa", b._call(aberta))
        b._call("document.querySelector('[data-qa=tab_rail_home_button]').click(); 1")
        espera(fechada)
        b._call("window.semOlhar = 1; irParaAba('agents'); 1")
        time.sleep(.3)
        ok("se o próprio Slack abre essa página, ela é dele", b._call(f"{fechada} && {na_aba}"))
        b._call("irParaAba('home', null, 'C0FIM'); 1")
        espera(no("C0FIM"))
        b._call(trilho + ".click(); 1")
        espera(f"{aberta} && {na_aba}")
        guarda = b._placar
        b._call("window.__FIO.placar(null); 1")
        ok("sem o Fio, o Slack volta para onde estava", espera(f"{fechada} && {no('C0FIM')} && !{trilho}"))
        seta("forward")
        time.sleep(.4)
        ok("e o avançar não para na página vazia", espera(f"{no('C0FIM')} && !{na_aba}"), str(b._call("location.pathname")))
        b._mostrar_placar()
        ok("o Fio de volta traz o botão", bool(guarda) and espera(f"!!{trilho}"))
        b._call("window.funcao = window.irParaAba; document.querySelector('.p-tab_rail [role=tablist]').__reactFiber$falso.return.memoizedProps.tabs.forEach(t => t.onClick = () => {}); " + trilho + ".click(); 1")
        ok("se um dia o Slack não abrir a aba, a tela abre do mesmo jeito", espera(aberta) and not b._call(na_aba))
        time.sleep(2.7)
        seta("back")
        ok("e a seta ainda sai dela", espera(fechada))

    if "--abas" in sys.argv:
        espera("!!" + trilho)
        b._call(trilho + ".click(); 1")
        ok("a tela abre", bool(na_tela("!!document.querySelector('#main .home.inicio')")))
        return abas()
    guardado = b._call("JSON.stringify(Object.keys(localStorage).sort())")
    ok("o botão Fio fica no fim da barra da esquerda", espera(f"{trilho} === document.querySelector('.p-tab_rail [role=tablist]').lastElementChild"
       f" && {trilho}.getBoundingClientRect().height > 40 && !document.getElementById('fio-tela')"))
    b._call("(l => { for (const n of [...l.children].filter(x => !x.classList.contains('fio-trilho'))) { n.remove(); l.append(n); } })(document.querySelector('.p-tab_rail [role=tablist]')); 1")
    ok("o Slack refaz os itens da barra, e o Fio continua embaixo de todos", b._call("(() => { const f = document.querySelector('.fio-trilho'), l = [...f.parentElement.children];"
       "return l.length > 3 && l.every(x => x === f || x.getBoundingClientRect().top < f.getBoundingClientRect().top); })()"))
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
    na_tela("($('[data-act=agenda-semana]').click(), 1)")
    ok("os próximos sete dias incluem a rotina da próxima semana", na_tela(
        f"""UI.semanaAgenda && $$('.dia-previsto [data-sel="rotina:{rotina}"]').length === 1 && !Object.keys(DIAS_AGENDA).length"""))
    na_tela("($('.dias-agenda button').click(), 1)")
    na_tela("(document.querySelector('#faixa [data-sel=\"lista:agora\"]').click(), 1)")
    ok("Pendências começa por projeto", bool(na_tela("UI.quadros === 'projeto' && document.querySelectorAll('.quadros .quadro').length > 0")))
    na_tela("(document.querySelector('[data-act=\"agrupar-fila\"]').click(), [...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Por urgência').click(), 1)")
    ok("a escolha vai para os dados do Fio", ate(lambda: store.config()["vista"].get("quadros") == "urgencia"), str(store.config()["vista"]))
    ok("Pendências por urgência, em cartões", bool(na_tela("!UI.quadros && document.querySelectorAll('.grupo-fila > .cartao .item-fila').length > 0"
       " && [...document.querySelectorAll('.grupo-fila .item-fila')].every(i => i.closest('.cartao, .quadro')) && document.querySelector('.resumo-fila').textContent.includes('com você')")))
    ok("a foto de quem pediu fica ao lado do nome", bool(na_tela("(ESC.usuarios.forEach(u => u.avatar = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='), render(D), !!document.querySelector('.meta-fila .av img'))")))
    ok("a tarefa é um círculo, e concluir ali risca e deixa desfazer", bool(na_tela("(() => { const b = [...document.querySelectorAll('.item-fila')].find(i => i.textContent.includes('Conferir a <b>nota</b>'))?.querySelector('.marcar-fila'); b?.click(); return !!b; })()"))
       and ate(lambda: any(k.startswith("local:") for k in store.data["feitos"])) and bool(na_tela("!!document.querySelector('#toast button')")), str(store.data["feitos"])[:200])
    na_tela("(document.querySelector('#toast button').click(), 1)")
    ok("desfazer traz ela de volta", ate(lambda: not store.data["feitos"]) and bool(na_tela("[...document.querySelectorAll('.item-fila')].some(i => i.textContent.includes('Conferir a <b>nota</b>'))")), str(store.data["feitos"])[:200])
    # ---- o mesmo pedido em várias tarefas: um cartão, com as etapas clicáveis em cada parte ----
    agora, antes = time.time(), store.data["seguidas"].pop("C0GERAL", None)
    parte = lambda i, texto, dias, ts=1, th=1: {"id": i, "texto": texto, "dono": "eu", "tipo": "pediram", "status": "aberta",
        "prazo": time.strftime("%Y-%m-%d", time.localtime(agora + dias * 86400)),
        "origem": {"ts": f"{agora - 9000 + ts:.6f}", "thread_ts": f"{agora - 9000 + th:.6f}" if th else None, "de": "Ana Prado", "texto": "Leva e confere?"}}
    raiz, ler = f"{agora - 9000 + 1:.6f}", lambda k, nome, *ts: caderno.visao({**caderno.novo(), "tarefas": list(ts)}, k, None, {"titulo": nome})
    store.data["seguidas"][f"C0GERAL:{raiz}"] = {"channel": "C0GERAL", "thread_ts": raiz, "name": "#geral", "mensagens": [], "titulo": "Guia do Nimbus",
        "analise": ler(f"C0GERAL:{raiz}", "Guia do Nimbus", parte(1, "Levar o guia", 1), parte(2, "Conferir o guia", 12))}
    store.data["seguidas"]["C0GERAL"] = {"channel": "C0GERAL", "name": "#geral", "mensagens": [],
        "analise": ler("C0GERAL", "Geral", parte(1, "Trocar o rodapé", 1, 50, None), parte(2, "Mandar o orçamento", 1, 60, None))}
    n.tela.atualizar()
    cartao = "[...document.querySelectorAll('.grupo-fila .quadro')].find(q => q.textContent.includes('Guia do Nimbus'))"
    ok("o mesmo pedido em duas tarefas é um cartão, onde está a mais urgente", bool(na_tela(f"(q => !!q && q.querySelectorAll('.item-fila').length === 2 && q.closest('.grupo-fila').querySelector('h3 span').textContent"
       f" !== '' && ![...document.querySelectorAll('.cartao .item-fila')].some(i => /(Levar|Conferir) o guia/.test(i.textContent)))({cartao})")))
    ok("dois pedidos soltos do mesmo canal continuam separados", bool(na_tela("[...document.querySelectorAll('.grupo-fila > .cartao .item-fila')].filter(i => /Trocar o rodapé|Mandar o orçamento/.test(i.textContent)).length === 2")))
    ok("cada tarefa mostra quem pediu e uma bolinha para concluir", bool(na_tela(f"(q => [...q.querySelectorAll('.item-fila')].every(i => i.querySelector('.quem-fila').textContent.includes('Ana pediu') && i.querySelector('.marcar-fila') && !i.querySelector('.trilha')))({cartao})")))
    na_tela(f"({cartao}.querySelectorAll('.linha-fila')[1].click(), 1)")
    ok("aberta, tem as ações com cara de botão, o prazo por extenso, a origem e o histórico, e nenhum botão de concluir a mais", bool(na_tela(
       f"(i => [...i.querySelectorAll('.acoes-trabalho .btn')].length >= 4 && [...i.querySelectorAll('.acoes-trabalho .btn')].every(b => getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)')"
       f" && i.querySelector('.entrega').offsetHeight > 0 && i.querySelector('.entrega').textContent.includes('faltam') && !!i.querySelector('.origem-fila') && !!i.querySelector('.etapas-fila')"
       f" && i.querySelectorAll('[data-it=concluir]').length === 1)({cartao}.querySelectorAll('.item-fila')[1])")))
    na_tela(f"({cartao}.querySelector('.ativa [data-it=fazendo]').click(), 1)")
    ok("clicar em Fazendo marca só aquela parte, e fica guardado", ate(lambda: list(store.data.get("andamento") or {})) == [f"tar:C0GERAL:{raiz}:t2"]
       and bool(na_tela(f"[...{cartao}.querySelectorAll('.item-fila')].map(i => /Fazendo/.test(i.querySelector('.meta-fila').textContent)).join() === 'false,true'")), str(store.data.get("andamento")))
    na_tela(f"({cartao}.querySelectorAll('.marcar-fila')[0].click(), 1)")
    ok("a bolinha conclui só aquela, e a outra continua", ate(lambda: list(store.data["feitos"])) == [f"tar:C0GERAL:{raiz}:t1"]
       and bool(na_tela("(t => t.includes('Conferir o guia') && !t.includes('Levar o guia'))([...document.querySelectorAll('.grupo-fila')].map(g => g.textContent).join())")), str(store.data["feitos"])[:200])
    na_tela("(document.querySelector('#toast button').click(), 1)")
    ate(lambda: not store.data["feitos"])
    # ---- um trabalho com itens: o clique, o campo e o arrasto chegam no arquivo, e o cartão só sai pela bolinha ----
    k_t = f"tar:C0GERAL:{raiz}:t1"
    cad = {**caderno.novo(), "prox": 9, "tarefas": [{**parte(1, "Migrar o guia do Nimbus", 5), "itens": [
        {"id": 5, "texto": "Migrar a instalação", "feito": None, "fazendo": None}, {"id": 6, "texto": "Migrar os exemplos", "feito": None, "fazendo": None, "novo": True}]}]}
    store.data["seguidas"][f"C0GERAL:{raiz}"].update(caderno=cad, analise={**caderno.visao(cad, f"C0GERAL:{raiz}", None, {"titulo": "Guia do Nimbus"}), "resumo": "A Ana quer o guia migrado."})
    n.tela.atualizar()
    trab = "[...document.querySelectorAll('.item-fila')].find(i => i.textContent.includes('Migrar o guia do Nimbus'))"
    no_disco = lambda: [(i["texto"], bool(i["feito"]), bool(i["fazendo"])) for i in cad["tarefas"][0]["itens"]]
    ok("um item novo leva o cartão para o alto, com o andamento", bool(na_tela(f"(i => i === document.querySelector('.item-fila') && i.querySelector('.tag-novo').textContent === '1 item novo' && i.querySelector('.mini-itens').textContent === '0 de 2')({trab})")))
    na_tela(f"({trab}.querySelector('.linha-fila').click(), 1)")
    ok("abrir conta como visto", ate(lambda: not any(i.get("novo") for i in cad["tarefas"][0]["itens"])))
    ok("numa tela larga, os itens ficam à esquerda e o resumo à direita", bool(na_tela(f"(i => i.querySelector('.lado-trabalho').textContent.includes('A Ana quer o guia migrado.')"
       f" && (innerWidth < 960 || i.querySelector('.lado-trabalho').getBoundingClientRect().left >= i.querySelector('.esq-trabalho').getBoundingClientRect().right))({trab})")))
    na_tela(f"({trab}.querySelectorAll('.marca-item')[0].click(), 1)")
    ok("marcar um item guarda, e ele fica riscado no lugar", ate(lambda: no_disco()[0] == ("Migrar a instalação", True, False))
       and bool(na_tela(f"(i => i.querySelectorAll('.sub-item').length === 2 && getComputedStyle(i.querySelector('.feito .texto-item')).textDecorationLine === 'line-through')({trab})")), str(no_disco()))
    na_tela(f"({trab}.querySelectorAll('[data-op=fazendo]')[0].click(), 1)")
    ok("marcar o outro como fazendo", ate(lambda: no_disco()[1] == ("Migrar os exemplos", False, True)), str(no_disco()))
    na_tela(f"({trab}.querySelector('[data-op=abrir]').click(), (c => {{ c.value = 'Conferir <b>tudo</b>'; c.dispatchEvent(new Event('input', {{bubbles: true}})); c.dispatchEvent(new KeyboardEvent('keydown', {{key: 'Enter', bubbles: true, cancelable: true}})); }})(document.querySelector('.campo-item')), 1)")
    ok("adicionar guarda o texto como foi escrito", ate(lambda: len(no_disco()) == 3 and no_disco()[2][0] == "Conferir <b>tudo</b>")
       and bool(na_tela(f"document.activeElement.matches('.campo-item') && [...{trab}.querySelectorAll('.texto-item')].at(-1).textContent === 'Conferir <b>tudo</b>'")), str(no_disco()))
    na_tela(f"(document.querySelector('.campo-item').dispatchEvent(new KeyboardEvent('keydown', {{key: 'Escape', bubbles: true, cancelable: true}})), {trab}.querySelectorAll('.pega')[2].dispatchEvent(new KeyboardEvent('keydown', {{key: 'ArrowUp', bubbles: true, cancelable: true}})), 1)")
    ok("a ordem que você escolhe é guardada", ate(lambda: [x[0] for x in no_disco()] == ["Migrar a instalação", "Conferir <b>tudo</b>", "Migrar os exemplos"]), str(no_disco()))
    na_tela(f"({trab}.querySelectorAll('.marca-item')[1].click(), {trab}.querySelectorAll('.marca-item')[2].click(), 1)")
    ok("tudo marcado não conclui: a bolinha fica verde e espera você", ate(lambda: all(x[1] for x in no_disco())) and k_t not in store.data["feitos"]
       and bool(na_tela(f"!!{trab}.querySelector('.marcar-fila.pronto') && {trab}.querySelector('.prog-itens').textContent.includes('marque a bolinha')")), str(no_disco()))
    na_tela(f"({trab}.querySelector('.marcar-fila').click(), 1)")
    ok("a bolinha conclui o trabalho", ate(lambda: k_t in store.data["feitos"]))
    na_tela("(document.querySelector('#toast button').click(), 1)")
    ate(lambda: not store.data["feitos"])
    for k in ("C0GERAL", f"C0GERAL:{raiz}"):
        store.data["seguidas"].pop(k)
    store.data["seguidas"].update({"C0GERAL": antes} if antes else {})
    store.data.get("andamento", {}).clear()
    n.tela.atualizar()
    store.set_config({"modo_lider": True})
    n.tela.atualizar()
    na_tela("(document.querySelector('#faixa [data-sel=pessoas]').click(), 1)")
    ok("em Pessoas, nada manda arrastar para a lateral, que só existe na janela", bool(na_tela("liderOn() && document.querySelectorAll('.contato').length > 0 && !document.querySelector('#main [data-arr-id], #main [title*=lateral]')")))
    store.set_config({"modo_lider": False})
    n.tela.atualizar()
    para_janela.clear()
    na_tela("(document.querySelector('#faixa [data-sel=ajustes]').click(), 1)")
    ok("Ajustes confere as conexões e responde aqui", bool(na_tela("CHK?.slack_porta && !!document.querySelector('#main .aj')")) and not para_janela)
    # A escolha vale nas duas superfícies. Passe pelos mesmos ciclos que antes desmontavam a aba.
    na_tela("($('#aj-sec-conexoes').click(), $('#main [data-act=agente]').click(), 1)")
    ok("o editor abre em Conexões dentro do Slack", na_tela("editorAgente.open && tipoEmEdicao === 'claude'") and not abertos)
    na_tela("($('#agente-tipo input[value=codex]').click(), $('#agente-modelos').open=true, 1)")
    ok("o Slack mostra os padrões do Codex por função", na_tela("$('#modelo-perguntas').placeholder === cfg().padroes_agentes.codex.perguntas"))
    na_tela("($('#modelo-perguntas').value='modelo-teste', $('#salvar-agente').click(), 1)")
    ok("a troca é salva sem abrir a janela", na_tela("!editorAgente.open && tipoAgente === 'codex'") and not abertos
       and store.config()["agente"].get("modelos") == {"perguntas": "modelo-teste"})
    na_tela("(abrirConsulta('Minha pergunta antes da troca'), $('#consulta-esforco [data-effort=high]').click(), 1)")
    inicial = n.tela._onde
    conversa = na_tela("CONSULTA.conversa")
    for _ in range(2):
        b._garantir_agente()
    ok("a aba sobrevive aos ciclos e o botão do Slack muda de nome", inicial == n.tela._onde and b._call(aberta)
       and b._call("document.querySelector('.fio-follow-btn')?.title") == "Acompanhar com o Codex"
       and na_tela("$('#consulta-agente').textContent.includes('modelo-teste') && dialogoConsulta.open"))
    na_tela("($('#consulta-agente').click(), $('#agente-tipo input[value=claude]').click(), $('#salvar-agente').click(), 1)")
    ok("dá para voltar ao próprio Claude pelo diálogo", na_tela("!editorAgente.open && tipoAgente==='claude' && $('#consulta-agente').textContent.includes('sonnet')"))
    b._garantir_agente()
    ok("a troca preserva rascunho, conversa, esforço e seção", not para_janela and not abertos and inicial == n.tela._onde
       and na_tela("CONSULTA.conversa") == conversa and na_tela("dialogoConsulta.open && $('#consulta-q').value==='Minha pergunta antes da troca'"
       " && perfilConsulta().effort==='high' && UI.ajSecao==='conexoes'"))
    na_tela("(novaConsulta(), dialogoConsulta.close(), $('#aj-sec-geral').click(), 1)")
    na_tela("(document.querySelector('#main [data-act=janela]').click(), 1)")
    ok("a janela só abre por um pedido", ate(lambda: abertos) == ["janela"], str(abertos))
    b._call("(window.__teclas = [], document.addEventListener('keydown', e => window.__teclas.push(e.key)), 1)")
    na_tela("(['k', 'c'].forEach(key => document.body.dispatchEvent(new KeyboardEvent('keydown', {key, ctrlKey: true, bubbles: true, cancelable: true}))), document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'j', bubbles: true})), 1)")
    ok("os atalhos do Slack continuam valendo", b._call("window.__teclas.join()") == "k", str(b._call("window.__teclas.join()")))
    na_tela("(document.querySelector('[data-sel=\"lista:agora\"]').click(), 1)")
    b._call("document.querySelector('[data-qa=tab_rail_dms_button]').click(); 1")
    ok("outro ícone volta para o Slack", espera(f"!{aberta} && getComputedStyle(document.getElementById('fio-tela')).visibility === 'hidden'") and ate(lambda: not n.tela.aberta))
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
    ok("o clique sintético não publica o rascunho", bool(na_tela("!UI.comp.rotina.enviando")) and not enviadas())
    ok("o botão de envio recebe foco", na_tela("(document.querySelector('[data-enviar=rotina]').focus(), document.activeElement.matches('[data-enviar=rotina]'))"))
    for evento in ("rawKeyDown", "char", "keyUp"):
        b.cdp.call("Input.dispatchKeyEvent", {"type": evento, "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13,
                                              **({"text": "\r"} if evento == "char" else {})})
    ok("Enviar manda no Slack e marca a vez", ate(lambda: any(x.get("text") == "Hoje saiu a revisão" and x.get("channel") == "C0SALES" for x in enviadas()))
       and ate(lambda: any(v["como"] == "enviada" for v in store.data["rotinas"][rotina]["vezes"].values())) and bool(na_tela("document.querySelector('#rot-estado').textContent.includes('Enviada hoje')")))
    ok("e a confirmação fica só nela", not para_janela, str(para_janela)[:200])
    na_tela("(abrirEditorRotina({nome: 'Aviso de sexta', destino: {channel: 'C0SALES', uid: null, nome: '#sales-system', tipo: 'canal'}}), ER.escolhendo = true, send({action: 'rotina_pastas'}), 1)")
    ok("no editor, a lista de projetos chega", bool(na_tela("Array.isArray(ER.pastas)")))
    na_tela("(document.querySelector('#salvar-rotina').click(), 1)")
    ok("Criar rotina fecha o editor e abre a rotina nova", bool(na_tela("!document.querySelector('#editor-rotina').open && UI.sel.startsWith('rotina:') && D.rotinas[UI.sel.slice(7)]?.nome === 'Aviso de sexta'")))
    na_tela("(document.querySelector('[data-x=\"rotina-editar\"]').click(), document.querySelector('#excluir-rotina').click(), document.querySelector('#excluir-rotina').click(), 1)")
    ok("Excluir também", bool(na_tela("!document.querySelector('#editor-rotina').open && UI.sel === 'lista:rotinas'")) and not para_janela, str(para_janela)[:200])

    # ---- pedir ao Claude e voltar para o Slack antes da resposta ----
    os.environ["FAKE_CLAUDE_ESPERA"] = "4"   # a resposta só chega com a tela já fechada, mesmo com o computador ocupado
    na_tela("(document.querySelector('#faixa .perguntar-claude').click(), enviarConsulta('Crie uma rotina em #sales-system'), 1)")
    ate(lambda: len(n.tela._pedidas) > 0)
    b._call("document.querySelector('[data-qa=tab_rail_dms_button]').click(); 1")
    ok("o botão Fio avisa que o Claude respondeu", espera(f"{trilho}.hasAttribute('data-pronta') && document.querySelector('.fio-casa').hasAttribute('data-pronta') && !{aberta}"))
    os.environ.pop("FAKE_CLAUDE_ESPERA")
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
    b._call("document.querySelector('[data-qa=tab_rail_dms_button]').click(); 1")
    espera("!" + aberta)
    b._call("document.querySelector('.fio-parte').click(); 1")
    espera("!!document.getElementById('fio-lista')")
    b._call("document.querySelector('.fio-casa').click(); 1")
    ok("nela, o desenho do Fio no topo abre a tela, e a lista aberta sai", espera(f"{aberta} && !document.getElementById('fio-lista') && document.querySelector('.fio-casa').getAttribute('aria-pressed') === 'true'")
       and bool(na_tela(f"UI.sel === 'rotina:{rotina}'")))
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
    # ---- sem a aba do Slack, o voltar e o avançar passam pela tela do Fio, sem gravar nada no histórico dele ----
    b._call("window.semAbas(); 1")
    fechada, no = f"!{aberta}", lambda c: f"location.pathname.endsWith('{c}')"
    # o Slack troca de conversa sem recarregar: o endereço muda e a página é redesenhada
    b._call("window.vai = c => { history.pushState({}, '', '/client/T1/' + c); document.body.append(document.createElement('i')); };"
            " addEventListener('popstate', () => document.body.append(document.createElement('i')));"
            " window.passo = d => document.querySelector(`[data-qa=history_${d}_button]`).click(); vai('C0ANTES'); 1")
    ok("trocar de conversa tira a tela", espera(fechada))
    b._call(trilho + ".click(); 1")
    espera(aberta)
    pontos = b._call("navigation.entries().length")
    b._call("vai('C0DEPOIS'); vai('C0DEPOIS/thread'); 1")
    ok("a conversa aberta pelo Fio cobre a tela", espera(fechada) and b._call("navigation.entries().length") == pontos + 2)
    b._call("passo('back'); 1")
    ok("voltar da conversa volta para a tela do Fio", espera(aberta) and b._call(no("thread")))
    b._call("passo('back'); 1")
    ok("voltar de novo vai para a conversa de antes do Fio", espera(f"{fechada} && {no('C0ANTES')}"),
       str(b._call("[location.pathname, navigation.currentEntry.index, navigation.entries().map(e => e.url).join(' ')]")))
    b._call("passo('forward'); 1")
    ok("avançar passa pelo Fio", espera(aberta) and b._call(no("C0ANTES")))
    b._call("passo('back'); 1")
    ok("e voltar dali mostra a conversa de antes", espera(fechada) and b._call(no("C0ANTES")))
    b._call("passo('forward'); 1")
    espera(aberta)
    b._call("passo('forward'); 1")
    ok("avançar duas vezes chega na conversa seguinte", espera(f"{fechada} && {no('thread')}"))
    b._call("vai('C0OUTRA'); 1")
    b._call("passo('back'); 1")
    ok("onde o Fio não ficou, o Slack volta sozinho", espera(no("thread")) and b._call(fechada))
    # a conversa que o Fio abriu era a que já estava por baixo: nada muda no histórico, e voltar ainda volta para ele
    b._call(trilho + ".click(); 1")
    espera(aberta)
    b._call("document.querySelector('[data-qa=tab_rail_home_button]').click(); 1")
    b._call("document.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true})); 1")
    ok("com o teclado também, e na conversa que já estava aberta", espera(aberta) and b._call(no("thread")))
    # dentro da tela, cada aba, rotina, pessoa e seção dos Ajustes é um passo; só depois deles a seta sai para o Slack
    b._call("vai('C0PASSOS'); 1")
    espera(fechada)
    b._call(trilho + ".click(); 1")
    espera(aberta)
    onde = "UI.sel + (UI.sel === 'ajustes' ? ':' + UI.ajSecao : '')"
    na_tela(f"(selecionar(null), selecionar('lista:rotinas'), selecionar('rotina:{rotina}'), selecionar('ajustes'), abrirSecaoAjustes('avisos'), selecionar('pessoas'), 1)")
    volta = []
    for _ in range(5):
        b._call("passo('back'); 1")
        volta.append(na_tela(onde))
    ok("voltar passa por cada lugar da tela, do último ao primeiro", volta[:4] == ["ajustes:avisos", "ajustes:geral", "rotina:" + rotina, "lista:rotinas"] and b._call(aberta), str(volta))
    b._call("passo('forward'); 1")
    ok("avançar também", na_tela(onde) in ("lista:rotinas", "rotina:" + rotina) and b._call(aberta), str(na_tela(onde)))
    for _ in range(4):
        if b._call(aberta):
            b._call("passo('back'); 1")
            time.sleep(.5)
    ok("acabaram os passos: a seta volta para o Slack", espera(fechada) and b._call(no("C0PASSOS")))
    b._call("passo('forward'); 1")
    ok("e avançar traz a tela de novo", espera(aberta) and b._call(no("C0PASSOS")))
    na_tela("(selecionar('pessoas'), selecionar('lista:agora'), 1)")
    b._call("vai('C0LONGE'); 1")
    espera(fechada)
    b._call("passo('back'); 1")
    espera(aberta)
    b._call("passo('back'); 1")
    ok("voltando da conversa, a tela lembra o caminho dela", na_tela("UI.sel") == "pessoas" and b._call(aberta), str(na_tela("UI.sel")))
    b._call("vai('C0ITEM'); 1")
    espera(fechada)
    b._call(f"window.__FIO.tela('abrir', 'rotina:{rotina}'); 1")
    ok("aberta já numa rotina", espera(aberta) and ate(lambda: na_tela("UI.sel") == "rotina:" + rotina))
    b._call("passo('back'); 1")
    ok("voltar dela vai direto para o Slack", espera(f"{fechada} && {no('C0ITEM')}"))
    # a seta apagada do Slack não dá clique, mas a tela ainda tem para onde voltar
    b._call(trilho + ".click(); 1")
    espera(aberta)
    na_tela("(selecionar('pessoas'), selecionar('lista:rotinas'), 1)")
    x, y = b._call("(b => { b.disabled = true; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })(document.querySelector('[data-qa=history_back_button]'))")
    for t in ("mouseMoved", "mousePressed", "mouseReleased"):
        b.cdp.call("Input.dispatchMouseEvent", {"type": t, "x": x, "y": y, "button": "left", "clickCount": 1})
    ok("a seta apagada ainda volta dentro da tela, um passo só", na_tela("UI.sel") == "pessoas", str(na_tela("UI.sel")))
    b._call("document.querySelector('[data-qa=history_back_button]').disabled = false; 1")
    # Ctrl+Z: a tarefa marcada como feita volta, com o foco na tela ou fora dela
    ctrlz = "new KeyboardEvent('keydown', {key: 'z', ctrlKey: true, bubbles: true, cancelable: true})"
    na_tela("(selecionar('lista:agora'), 1)")
    alvo = na_tela("(i => { registrar('tarefa', i); fecharItem(i.key, ITENS[i.key]); return i.key; })(filaAgora().find(i => i.tipo === 'tarefas'))")
    feito = f"!!D.feitos[{json.dumps(alvo)}]"
    ok("feita: aparece em Concluídas, no pé de Tudo", na_tela(feito) and bool(na_tela("(renderMain(true), document.querySelector('.concluidas-fila'))  ? 1 : 0")))
    na_tela(f"(document.body.dispatchEvent({ctrlz}), 1)")
    ok("Ctrl+Z devolve a tarefa", ate(lambda: not na_tela(feito)) and na_tela("$('#toast').textContent.startsWith(T`Desfeito: ${''}`.trim())"), str(na_tela("$('#toast').textContent")))
    na_tela(f"(fecharItem({json.dumps(alvo)}, ITENS[{json.dumps(alvo)}]), 1)")
    ok("com o foco no Slack também", na_tela(feito) and b._call(f"!document.body.dispatchEvent({ctrlz})") and ate(lambda: not na_tela(feito)))
    ok("num campo de texto do Slack, o Ctrl+Z é dele", b._call(f"(c => {{ document.body.append(c); const r = c.dispatchEvent({ctrlz}); c.remove(); return r; }})(document.createElement('textarea'))"))
    na_tela("(selecionar('lista:agora'), document.querySelector('.filtros [data-sel=\"lista:tarefas\"]').click(), 1)")
    ok("a aba também", ate(lambda: store.config()["vista"].get("fila") == "tarefas"), str(store.config()["vista"]))
    b.cdp.call("Page.reload")
    ok("some quando o Slack recarrega, e o botão volta", espera(f"window.__FIO && !!{trilho} && !{aberta} && !document.getElementById('fio-tela')"))
    b._call(trilho + ".click(); 1")
    ok("e abre de novo, em português", bool(na_tela("document.querySelector('#faixa [aria-current]')?.textContent === 'Meu dia'")))
    na_tela("(document.querySelector('#faixa [data-sel=\"lista:agora\"]').click(), 1)")
    ok("com as Pendências como a pessoa deixou antes de o Slack fechar", bool(na_tela("UI.sel === 'lista:tarefas' && UI.quadros === false && document.querySelector('.filtros [aria-pressed=\"true\"]').dataset.sel === 'lista:tarefas'")))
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
    codigo = main()
    if not codigo:   # com falha, os dados e os prints ficam para olhar
        shutil.rmtree(DIR, ignore_errors=True)
    sys.exit(codigo)
