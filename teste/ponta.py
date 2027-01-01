#!/usr/bin/env python3
"""Teste de ponta a ponta da ponte (sem a janela): ritmo, caderno, modo líder e chat.

Sobe o Slack de mentira + Chromium sem tela (via teste/fotos.sh, em portas próprias), usa o
Claude de mentira (não gasta o plano) e roda os ciclos da ponte de verdade, com os tempos do
ritmo encurtados (FIO_RITMO_ESCALA). Confere quantas vezes o Claude foi chamado e o que ficou
guardado.

    python3 teste/ponta.py            # sai com 0 se tudo passou
"""
from __future__ import annotations

import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

AQUI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# portas próprias (outro teste pode estar usando as do fotos.sh); PONTA_FAKE/PONTA_PORT/PONTA_TELA mudam
FAKE = int(os.environ.get("PONTA_FAKE", "8801"))
PORT = int(os.environ.get("PONTA_PORT", "9301"))
TELA = os.environ.get("PONTA_TELA", ":169")
DIR = tempfile.mkdtemp(prefix="fio-ponta-")
LOG = os.path.join(DIR, "claude.log")
ESCALA = 0.02   # calma 3,6 s · espaço 12 s · teto 24 s · urgente 1,2 s

BIN_LOG = os.path.join(DIR, "bin-falso.log")
os.makedirs(os.path.join(DIR, "slack-perfil"))
os.environ.update({
    # lembrete e app do Slack de mentira (teste/bin-falso): "Lembrar" e "Abrir no Slack" só ficam no BIN_LOG
    "PATH": os.pathsep.join([os.path.join(AQUI, "teste", "bin-falso"), os.path.join(AQUI, "teste", "claude-falso"),
                             os.environ["PATH"]]),
    "FIO_IDIOMA": "pt", "FIO_SEM_AVISO": "1", "FIO_SLACK_PORT": str(PORT), "XDG_DATA_HOME": os.path.join(DIR, "data"),
    "CODEX_HOME": os.path.join(DIR, "codex"), "GEMINI_CLI_HOME": DIR, "CLAUDE_CONFIG_DIR": os.path.join(DIR, "claude"),
    "FIO_RITMO_ESCALA": str(ESCALA), "FAKE_CLAUDE_LOG": LOG, "FIO_CADENCIA": "2",
    "FAKE_BIN_LOG": BIN_LOG, "FIO_SLACK_BIN": os.path.join(AQUI, "teste", "bin-falso", "slack"),
    "FIO_SLACK_PERFIL": os.path.join(DIR, "slack-perfil"), "XDG_STATE_HOME": os.path.join(DIR, "state"),
    "FIO_MOLDURA": "0",   # qualquer janela aberta daqui sai igual em todo desktop
})
sys.path.insert(0, AQUI)

AMB = dict(os.environ, FOTOS=os.path.join(DIR, "fotos"), FAKE=str(FAKE), PORT=str(PORT), TELA=TELA,
           APPID="io.writechoice.fio.ponta")
falhas: list[str] = []


def ok(nome: str, cond: bool, extra: str = ""):
    print(("ok    " if cond else "FALHOU") + f"  {nome}" + (f"  ({extra})" if extra else ""))
    if not cond:
        falhas.append(nome)


def chamadas() -> list[dict]:
    try:
        with open(LOG, encoding="utf-8") as f:
            return [json.loads(x) for x in f if x.strip()]
    except OSError:
        return []


def bin_falso() -> list[dict]:
    try:
        with open(BIN_LOG, encoding="utf-8") as f:
            return [json.loads(x) for x in f if x.strip()]
    except OSError:
        return []


def enviadas() -> list[dict]:
    """O que o Fio mandou ao Slack falso (mensagens, arquivos, reações, edições, apagadas)."""
    with urllib.request.urlopen(f"http://127.0.0.1:{FAKE}/_enviadas", timeout=5) as r:
        return json.loads(r.read())


def injetar(channel: str, user: str, text: str, thread_ts: str | None = None, anexos: list | None = None) -> str:
    body = json.dumps({"channel": channel, "user": user, "text": text, "thread_ts": thread_ts, "attachments": anexos}).encode()
    req = urllib.request.Request(f"http://127.0.0.1:{FAKE}/_injetar", data=body,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.loads(r.read()).get("ts")


def main() -> int:
    subprocess.run([os.path.join(AQUI, "teste", "fotos.sh"), "preparar"], env=AMB, check=True,
                   stdout=subprocess.DEVNULL)
    try:
        return rodar()
    finally:
        subprocess.run([os.path.join(AQUI, "teste", "fotos.sh"), "parar"], env=AMB)


def rodar() -> int:
    from fio.bridge import Bridge
    from fio.caderno import REGRAS
    from fio.store import Store

    store = Store()
    b = Bridge(store, on_change=lambda: None)
    emitidos: list = []
    b.emit = lambda nome, dados: emitidos.append((nome, dados))

    def ciclo():
        """Um ciclo e a leitura do Claude que ele começou (ela corre à parte)."""
        b.ciclo()
        fim = time.time() + 130
        while b._lendo_fila and time.time() < fim:
            time.sleep(0.05)

    # 1) as 3 conversas marcadas no Slack falso entram e o Claude monta o caderno de cada uma
    for _ in range(3):
        ciclo()
    seg = store.data["seguidas"]
    ok("3 conversas acompanhadas", len(seg) == 3, ", ".join(seg))
    cads = [c for c in seg.values() if c.get("caderno")]
    ok("cada conversa tem caderno", len(cads) == 3)
    leituras = [x for x in chamadas() if x.get("tipo") == "caderno"]
    ok("uma leitura do Claude por conversa", len(leituras) == 3, f"{len(leituras)} leituras")
    tarefas = [t for c in seg.values() for t in (c.get("analise") or {}).get("tarefas") or []]
    ok("tarefas com número fixo", bool(tarefas) and all(isinstance(t.get("id"), int) for t in tarefas),
       f"{len(tarefas)} tarefas")
    ok("tarefas com a mensagem de origem", any(t.get("origem") for t in tarefas))
    # sem modo líder e sem equipe: a tarefa de outra pessoa na conversa é anotada mesmo assim (regras 2)
    dela = [(k, t) for k, c in seg.items() for t in (c.get("caderno") or {}).get("tarefas") or []
            if t.get("dono_id") == "U0BIA01" and t.get("tipo") == "outros"]
    ok("tarefa de outra pessoa anotada sem ela estar na equipe", bool(dela), str(len(dela)))
    ok("e aparece na conversa", any(x.get("quem_id") == "U0BIA01" for k, _ in dela
                                    for x in (seg[k].get("analise") or {}).get("outros") or []))
    ok("cadernos com as regras novas", all((c.get("caderno") or {}).get("regras") == REGRAS for c in seg.values()))

    # 1b) caderno feito pelas regras antigas (o caso da thread da Nimbus): uma releitura só, que anota
    # o que faltou e mantém o resto; depois disso, nada de Claude sem novidade
    if dela:
        k0, t0 = dela[0]
        cad0 = seg[k0]["caderno"]
        cad0["tarefas"] = [t for t in cad0["tarefas"] if t["id"] != t0["id"]]
        cad0["regras"] = REGRAS - 1
        ids_antes = sorted(t["id"] for t in cad0["tarefas"])
        base = len([x for x in chamadas() if x.get("tipo") == "caderno"])
        fim = time.time() + 20
        while time.time() < fim and cad0.get("regras") != REGRAS:
            ciclo()
            time.sleep(0.3)
        ok("caderno antigo relido uma vez", len([x for x in chamadas() if x.get("tipo") == "caderno"]) - base == 1
           and cad0.get("regras") == REGRAS)
        de_novo = [t for t in cad0["tarefas"] if t.get("dono_id") == "U0BIA01" and t["status"] == "aberta"]
        ok("a tarefa que faltava entrou", len(de_novo) == 1, str([t["texto"] for t in de_novo]))
        ok("as que já estavam ficaram com o mesmo número",
           sorted(t["id"] for t in cad0["tarefas"] if t["id"] in ids_antes) == ids_antes)
        for _ in range(2):
            ciclo()
        ok("releitura só uma vez", len([x for x in chamadas() if x.get("tipo") == "caderno"]) - base == 1)

    # 2) ciclos sem novidade: o Claude não é chamado
    antes = len(chamadas())
    for _ in range(3):
        ciclo()
    ok("sem novidade, sem Claude", len(chamadas()) == antes)

    # 3) uma mensagem nova: espera a conversa acalmar e o espaço entre leituras, e lê UMA vez
    k = next(k for k in seg if k.startswith("C0SALES"))
    th_sales = seg[k].get("thread_ts")   # o Slack falso marca a thread da "fase 8"
    base3 = len([x for x in chamadas() if x.get("tipo") == "caderno"])
    injetar("C0SALES", "U0RUI01", "pessoal, a reunião de amanhã mudou para as 10h", th_sales)
    c = seg[k]
    fim = time.time() + 15   # thread acompanhada: o Fio olha a cada minuto (aqui, segundos)
    while time.time() < fim and not c.get("pendentes"):
        ciclo()
        time.sleep(0.5)
    ok("mensagem nova fica pendente", len(c.get("pendentes") or []) >= 1, str(c.get("pendentes")))
    ok("não lê na hora (conversa acabou de mexer)", len([x for x in chamadas() if x.get("tipo") == "caderno"]) == base3,
       str((c.get("ritmo") or {}).get("motivo")))
    fim = time.time() + 40
    while time.time() < fim and c.get("pendentes"):
        time.sleep(1)
        ciclo()
    ok("leu depois de acalmar", not c.get("pendentes"))
    ok("só uma leitura a mais", len([x for x in chamadas() if x.get("tipo") == "caderno"]) == base3 + 1)

    # 3b) marcaram você enquanto o Claude lê outra conversa, devagar: o ciclo não espera por ele, e o pedido aparece já
    os.environ["FAKE_CLAUDE_ESPERA"] = "6"
    kn = next(x for x in seg if x.startswith("C0AURO1"))
    injetar("C0SALES", "U0RUI01", "a sala mudou também", th_sales)
    fim = time.time() + 40
    while time.time() < fim and not b._lendo_fila:
        b.ciclo()
        time.sleep(0.3)
    lendo, t0 = b._lendo_fila, time.time()
    ts = injetar("C0AURO1", "U0ANA01", "<@U0ME001> consegue conferir a pauta?")
    b.ciclo()
    ok("pedido em conversa acompanhada aparece com o Claude ocupado", lendo and b._lendo_fila
       and (seg[kn].get("esperando") or {}).get("ultima_ts") == ts, f"ciclo de {time.time() - t0:.1f} s")
    os.environ["FAKE_CLAUDE_ESPERA"] = AMB.get("FAKE_CLAUDE_ESPERA", "1.2")
    fim = time.time() + 40
    while time.time() < fim and seg[kn].get("pendentes"):
        ciclo()
        time.sleep(0.5)
    ok("lido, vale o que o Claude disser", not seg[kn].get("esperando") and not seg[kn].get("pendentes"))

    # 3c) um trabalho com partes é uma tarefa com itens; o que pedem a mais depois de concluído traz ela de volta
    def ler_tudo():
        fim = time.time() + 40
        ciclo()
        while time.time() < fim and seg[kn].get("pendentes"):
            time.sleep(0.5)
            ciclo()
    injetar("C0AURO1", "U0ANA01", "<@U0ME001> pode migrar o site da Nimbus: guias de uso; blog antigo; rodapé?")
    ler_tudo()
    minhas = lambda: [t for t in seg[kn]["analise"]["tarefas"] if "site da Nimbus" in t["texto"]]
    ok("trabalho com partes: uma tarefa com os itens dentro", [[i["texto"] for i in t.get("itens") or []] for t in minhas()] == [["guias de uso", "blog antigo", "rodapé"]],
       str([(t["texto"], t.get("itens")) for t in seg[kn]["analise"]["tarefas"]])[:400])
    chave = f"tar:{kn}:t{minhas()[0]['id']}" if minhas() else ""
    if chave:
        store.dispensar(chave, titulo="Migrar o site da Nimbus")
        time.sleep(1.1)   # o pedido seguinte tem de ser de depois da conclusão
        injetar("C0AURO1", "U0ANA01", "<@U0ME001> pode incluir a busca no site da Nimbus também?")
        ler_tudo()
    ok("pedido a mais: a concluída volta, com um item novo e o resto dado por feito", chave not in store.data["feitos"] and len(minhas()) == 1
       and [(bool(i["feito"]), bool(i.get("novo"))) for i in minhas()[0]["itens"]] == [(True, False)] * 3 + [(False, True)], str(minhas())[:400])

    # 3d) encaminharam a você uma thread em que outra pessoa foi marcada: o Fio oferece, e o Claude só lê depois do clique
    raiz = injetar("C0GERAL", "U0ANA01", "<@U0RUI01> consegue mover as pastas do guia?")
    injetar("D0RUI01", "U0RUI01", "", anexos=[{"is_share": True, "author_id": "U0ANA01", "author_name": "Ana Prado", "channel_id": "C0GERAL", "ts": raiz,
            "text": "<@U0RUI01> consegue mover as pastas do guia?", "fallback": "[hoje] ana: consegue mover", "from_url": f"http://t/archives/C0GERAL/p{raiz.replace('.', '')}"}])
    injetar("D0RUI01", "U0RUI01", "resolve isso aí?")
    injetar("D0RUI01", "U0ME001", "sim")
    ofertas = lambda: [x for x in (store.data.get("pendencias") or {}).get("assumidas") or [] if x["root"] == raiz]
    base = len(chamadas())
    (store.data.get("pend_cache") or {}).pop("as:D0RUI01", None)   # a mesma direta só é relida depois de 5 min
    fim = time.time() + 40
    while time.time() < fim and not ofertas():
        b.pedir_recentes()
        b.pedir_pendencias()
        ciclo()
        time.sleep(0.5)
    x = (ofertas() or [{}])[0]
    ok("a thread que te passaram vira uma oferta, sem o Claude", x.get("quem", "").startswith("Rui") and x.get("nota") == "resolve isso aí?" and x.get("disse") == "sim"
       and not any(c.get("tipo") == "caderno" and "mover as pastas" in str(c) for c in chamadas()[base:]), str(x)[:300])

    # 3e) ele fala de outra mensagem do mesmo canal, que não marca ninguém; o que você avisa que terminou vai para as concluídas
    outra = injetar("C0GERAL", "U0ANA01", "Could you please take the q3 numbers out of the report?")
    injetar("D0RUI01", "U0RUI01", "olhou a última lá, sem o q3?")
    injetar("C0GERAL", "U0ME001", "<@U0ANA01> done!", raiz)
    (store.data.get("pend_cache") or {}).pop("as:D0RUI01", None)
    acha = lambda: next((x for x in (store.data.get("pendencias") or {}).get("assumidas") or [] if x["root"] == outra), {})
    entregue = lambda: next((h for h in store.data["historico"].values() if h["thread_ts"] == raiz), {})
    fim = time.time() + 40
    while time.time() < fim and not (acha() and entregue()):
        b.pedir_recentes()
        b.pedir_pendencias()
        ciclo()
        time.sleep(0.5)
    ok("viu o último ali: acha a mensagem no canal", acha().get("modo") == "apontou" and "q3" in acha().get("texto", ""), str(acha())[:200])
    ok("o que já foi entregue fica nas concluídas", "done" in ((entregue().get("prova") or {}).get("texto") or "") and not ofertas(), str(entregue())[:200])

    # 3e2) depois do seu "pronto", pedem mais uma coisa na mesma thread, sem marcar você, e o colega responde por vocês
    injetar("C0GERAL", "U0ANA01", "Here are the new photos. Please put them on the last page too", raiz)
    injetar("C0GERAL", "U0RUI01", "We'll send it on thursday.", raiz)
    for ck in [k for k in store.data.get("pend_cache") or {} if k.startswith("vo:")]:
        store.data["pend_cache"].pop(ck)   # a mesma thread só é relida depois de 10 min
    fim = time.time() + 40
    while time.time() < fim and not ofertas():
        b.pedir_recentes()
        b.pedir_pendencias()
        ciclo()
        time.sleep(0.5)
    x = (ofertas() or [{}])[0]
    ok("pedido novo depois do seu pronto vira oferta, com o prazo que o colega deu", x.get("modo") == "voltou" and "photos" in x.get("texto", "")
       and "thursday" in (x.get("resposta") or {}).get("texto", "") and (x.get("resposta") or {}).get("prazo"), str(x)[:300])

    b.contexto_oferta(x.get("key", ""))
    contexto = (store.data.get("contextos") or {}).get(x.get("key")) or {}
    ok("abrir a oferta traz o resumo do Claude", bool(contexto.get("resumo") and contexto.get("titulo")) and not b.ocupado, str(contexto)[:200])

    store.tarefa_da_oferta(x.get("key", ""), "crua")
    t = store.data["pessoais"].get("local:" + x.get("key", "")) or {}
    ok("criar só a tarefa: com o título do Claude, sem acompanhar a conversa", t.get("texto") == contexto.get("titulo") and t.get("resumo")
       and "C0GERAL:" + raiz not in store.data["seguidas"], str(t)[:200])

    # 3f) por projeto: o Claude diz de que projeto é cada pendência, uma vez só
    lista = [{"assunto": "C0GERAL:" + outra, "onde": "#geral", "titulo": "", "texto": "tirar os números velhos do relatório da Aurora"},
             {"assunto": "D0RUI01:1.0", "onde": "@Rui Campos", "titulo": "", "texto": "separa as páginas da aurora?"},
             {"assunto": "D0RUI01:2.0", "onde": "@Rui Campos", "titulo": "", "texto": "almoço amanhã?"}]
    b.separar_projetos(lista)
    b.separar_projetos(lista)
    ditos = [(store.data["projeto_de"].get(x["assunto"]) or {}).get("nome") for x in lista]
    ok("o mesmo projeto em canais diferentes", ditos == ["Aurora", "Aurora", ""], str(ditos))
    ok("e só pergunta uma vez", len([x for x in chamadas() if x.get("tipo") == "projetos"]) == 1)

    # 4) rajada de mensagens: nenhuma leitura durante a rajada, uma só depois
    kp = next(k for k in seg if k.startswith("C0AURO1"))
    cp = seg[kp]
    base = len([x for x in chamadas() if x.get("tipo") == "caderno"])
    for i in range(8):
        injetar("C0AURO1", "U0ANA01" if i % 2 else "U0RUI01", f"discussão rápida, ponto {i + 1}")
        ciclo()
        time.sleep(0.3)
    durante = len([x for x in chamadas() if x.get("tipo") == "caderno"]) - base
    ok("nenhuma leitura no meio da rajada", durante == 0, f"{durante} leituras")
    fim = time.time() + 45
    while time.time() < fim and cp.get("pendentes"):
        time.sleep(1)
        ciclo()
    depois = len([x for x in chamadas() if x.get("tipo") == "caderno"]) - base
    ok("uma leitura para a rajada inteira", depois == 1, f"{depois} leituras")

    # 4b) o Fio ficou fechado e a conversa andou 45 mensagens: nenhuma fica de fora, e é uma leitura só
    base = len([x for x in chamadas() if x.get("tipo") == "caderno"])
    for i in range(45):
        injetar("C0AURO1", "U0ANA01" if i % 3 else "U0RUI01", f"enquanto você estava fora, mensagem {i + 1}")
    ciclo()
    pend = len(cp.get("pendentes") or [])
    ok("depois de muito tempo fechado, traz todas as mensagens", pend >= 45, f"{pend} pendentes")
    fim = time.time() + 45
    while time.time() < fim and cp.get("pendentes"):
        time.sleep(1)
        ciclo()
    ok("e lê tudo numa leitura", len([x for x in chamadas() if x.get("tipo") == "caderno"]) - base == 1,
       f"{len([x for x in chamadas() if x.get('tipo') == 'caderno']) - base} leituras, "
       f"{len(cp.get('pendentes') or [])} pendentes, ritmo {cp.get('ritmo')}, falhas {cp.get('falhas')}")

    # 5) quem tinha a tarefa diz que fez: o Claude conclui com a mensagem que prova; dá para desfazer
    abertas = [t for t in cp["caderno"]["tarefas"] if t["status"] == "aberta"]
    alvo = next((t for t in abertas if t.get("dono_id") == "U0RUI01" or t.get("dono") == "Rui Campos"), None)
    if alvo:
        ts = injetar("C0AURO1", "U0RUI01", f"feito: {alvo['texto'].lower()}, pode conferir")
        fim = time.time() + 45
        ciclo()
        while time.time() < fim and cp.get("pendentes"):
            time.sleep(1)
            ciclo()
        t = next(x for x in cp["caderno"]["tarefas"] if x["id"] == alvo["id"])
        ok("tarefa concluída com a mensagem que prova", t["status"] == "feita" and (t.get("prova") or {}).get("ts") == ts,
           f"{t['texto']}: {t.get('status')}")
        if t["status"] == "feita":
            b.reabrir_tarefa(kp, t["id"])
            ok("desfazer reabre a tarefa", t["status"] == "aberta" and ts in (t.get("nao_por") or []))
            ok("visão atualizada ao desfazer", any(x.get("o_que") == t["texto"] or x.get("texto") == t["texto"]
                                                   for x in (cp["analise"].get("aguardando_de") or [])
                                                   + (cp["analise"].get("tarefas") or [])))
    else:
        ok("havia uma tarefa do Rui para concluir", False, str([(t["texto"], t.get("dono")) for t in abertas]))

    # 5b) depois do Desfazer, Rui confirma o mesmo pedido na direta, com o link que o Slack mostra como texto
    if alvo:
        origem = dict(alvo["origem"])
        link = f"https://teste.slack.com/archives/C0AURO1/p{origem['ts'].replace('.', '')}"
        b.pedir_seguir("D0RUI01")
        ciclo()
        dm = seg["D0RUI01"]
        base = len(chamadas())
        ts = injetar("D0RUI01", "U0RUI01", f"Feito! <{link}|pedido original>")
        fim = time.time() + 40
        while time.time() < fim and (dm["last_ts"] < float(ts) or dm.get("pendentes")):
            ciclo()
            time.sleep(0.5)
        prova = alvo.get("prova") or {}
        ok("confirmação por link na direta fecha a tarefa no canal", alvo["status"] == "feita" and alvo["origem"] == origem
           and prova.get("channel") == "D0RUI01" and prova.get("ts") == ts and not prova.get("thread_ts")
           and prova.get("uid") == "U0RUI01", str(prova))
        ok("uma leitura da direta atualiza a visão do canal sem duplicar a tarefa", len(chamadas()) == base + 1
           and any(x["id"] == alvo["id"] and x["prova"] == prova for x in cp["analise"]["feitas"])
           and not any(t["texto"] == alvo["texto"] for t in dm["caderno"]["tarefas"]))
        ok("desfazer no canal recusa a confirmação da direta", b.reabrir_tarefa(kp, alvo["id"]) and alvo["status"] == "aberta"
           and ts in alvo["nao_por"] and not alvo["prova"])

    # 6) leitura automática desligada: só marca, não chama o Claude
    store.set_config({"claude_auto": False})
    base = len(chamadas())
    injetar("C0SALES", "U0BIA01", "alguém viu o deploy de hoje?", th_sales)
    fim = time.time() + 30
    while time.time() < fim and not c.get("analise_pendente"):
        time.sleep(1)
        ciclo()
    ok("sem leitura automática: fica esperando o clique", bool(c.get("analise_pendente")) and len(chamadas()) == base)
    store.set_config({"claude_auto": True})

    # 7) modo líder: dados da Bia sem Claude, e o resumo por clique
    store.set_config({"modo_lider": True})
    store.equipe_add("U0BIA01", "Bia Nunes", None)
    base = len(chamadas())
    b._atualizar_equipe()
    d = (store.data.get("equipe_dados") or {}).get("U0BIA01") or {}
    ok("modo líder: status da pessoa", bool((d.get("info") or {}).get("status")), (d.get("info") or {}).get("status", ""))
    ok("modo líder: promessas dela", len(d.get("promessas") or []) >= 1, str(len(d.get("promessas") or [])))
    ok("modo líder: esperam dela", len(d.get("esperam") or []) >= 1, str(len(d.get("esperam") or [])))
    ok("modo líder: ela espera de alguém", len(d.get("espera") or []) >= 1, str(len(d.get("espera") or [])))
    ok("modo líder: sem Claude", len(chamadas()) == base)
    ok("modo líder: a entrega dela que o Claude já tinha anotado", any(
        t.get("dono_id") == "U0BIA01" and t["status"] == "aberta"
        for c in seg.values() for t in (c.get("caderno") or {}).get("tarefas") or []))
    b.entender_pessoa("U0BIA01")
    ent = store.data["equipe_dados"]["U0BIA01"].get("entendido") or {}
    ok("modo líder: abrir a página junta as entregas por assunto", bool(ent.get("assuntos")) and len(chamadas()) == base + 1, str(ent)[:300])
    b.resumo_pessoa("U0BIA01")
    d = store.data["equipe_dados"]["U0BIA01"]
    ok("resumo da semana por clique", bool((d.get("resumo") or {}).get("texto")))
    snap = store.snapshot()
    ok("cache da varredura fica fora da janela", "equipe_cache" not in snap)

    # 7b) limite do plano: uma tentativa, depois para de chamar o Claude até a hora de voltar
    os.environ["FAKE_CLAUDE_LIMITE"] = "1"
    base = len([x for x in chamadas() if x.get("tipo") == "caderno"])
    injetar("C0AURO1", "U0RUI01", "outra coisa: alguém sabe do cliente novo?")
    fim = time.time() + 45
    while time.time() < fim and not store.data.get("claude_pausa"):
        time.sleep(1)
        ciclo()
    ok("limite do plano: pausa a leitura", bool(store.data.get("claude_pausa")))
    tentativas = len([x for x in chamadas() if x.get("tipo") == "caderno"]) - base
    for _ in range(8):
        time.sleep(1)
        ciclo()
    depois = len([x for x in chamadas() if x.get("tipo") == "caderno"]) - base
    ok("limite do plano: não fica tentando", depois == tentativas, f"{tentativas} → {depois}")
    ok("limite do plano: o painel sabe até quando", (cp.get("ritmo") or {}).get("motivo") == "limite")
    del os.environ["FAKE_CLAUDE_LIMITE"]
    store.data["claude_pausa"] = None

    # 7b) agenda: o app Google Calendar do Slack, hoje sozinho e outro dia só com o clique
    for _ in range(40):
        if (store.data.get("agenda") or {}).get("estado") == "ok":
            break
        time.sleep(.5)
    ok("reuniões de hoje pelo app do Slack, sem a recusada", [r["titulo"] for r in store.data["reunioes"]] == ["Daily da equipe"],
       str(store.data.get("agenda")))
    amanha = b.agenda_dia((dt.date.today() + dt.timedelta(days=1)).isoformat())
    ok("amanhã, em ordem e com a sala", [(r["titulo"], bool(r["url"])) for r in amanha.get("eventos") or []]
       == [("Planejamento da Aurora", True), ("Revisão do guia & exemplos", False)], str(amanha)[:200])
    ok("ver amanhã não mexe em hoje", [r["titulo"] for r in store.data["reunioes"]] == ["Daily da equipe"])

    # 7c) as suas notas: você escreve para você mesmo e, um minuto depois (aqui, encurtado), já é tarefa
    base = len(chamadas())
    injetar("D0EU001", "U0ME001", "sales:\n1. trocar o menu e deixar um rodape so\n2. cores do painel")
    notas = lambda: store.data["seguidas"].get("D0EU001") or {}
    fim = time.time() + 60
    while time.time() < fim and not (notas().get("analise") or {}).get("tarefas"):
        time.sleep(1)
        ciclo()
    feitas = [x["tipo"] for x in chamadas()[base:]]
    ok("nota para você mesmo vira tarefa sozinha, sem verbo nem prazo", [t["texto"] for t in (notas().get("analise") or {}).get("tarefas") or []]
       == ["trocar o menu e deixar um rodape so", "cores do painel"] and feitas.count("notas") == 1, str(notas().get("analise"))[:300] + str(feitas))
    injetar("D0EU001", "U0ME001", "feito: cores do painel")
    fim = time.time() + 60
    while time.time() < fim and len((notas().get("analise") or {}).get("tarefas") or []) != 1:
        time.sleep(1)
        ciclo()
    ok("escrever que fez conclui a tarefa", [t["texto"] for t in notas()["analise"]["tarefas"]] == ["trocar o menu e deixar um rodape so"],
       str(notas().get("analise"))[:300])

    # 8) extras: busca, agendar envio, "me lembre se ninguém responder"
    b.buscar("hotfix")
    r = next((d for n, d in emitidos if n == "__busca"), {})
    ok("busca em todas as mensagens", r.get("ok") and len(r.get("itens") or []) >= 1, f"{len(r.get('itens') or [])} achadas")
    r = b.agendar("C0GERAL", None, "lembrete agendado pelo teste", time.time() + 3600)
    ok("agendar envio", bool(r.get("ok")), str(r.get("error") or ""))
    b.agendadas()
    itens = (store.data.get("agendadas") or {}).get("itens") or []
    ok("lista de agendadas", any(x.get("id") == r.get("id") for x in itens), f"{len(itens)} agendadas")
    if r.get("ok"):
        ok("cancelar agendada", bool(b.desagendar("C0GERAL", r["id"]).get("ok")))
    ok("agendar no passado é recusado", not b.agendar("C0GERAL", None, "x", time.time() - 10).get("ok"))
    # cobrar: uma sem resposta (avisa) e uma que respondem (some)
    t1 = injetar("C0GERAL", "U0ME001", "alguém consegue revisar o texto do onboarding?")
    t2 = injetar("C0GERAL", "U0ME001", "quem fecha a pauta de sexta?")
    injetar("C0GERAL", "U0ANA01", "eu fecho!", t2)
    b.cobrar("C0GERAL", t1, None, time.time() - 1, "alguém consegue revisar…", "#geral")
    b.cobrar("C0GERAL", t2, None, time.time() - 1, "quem fecha a pauta…", "#geral")
    b._ver_cobrancas()
    cb = store.data.get("cobrar") or {}
    ok("lembrete: sem resposta fica avisado", bool((cb.get(f"C0GERAL:{t1}") or {}).get("avisado")))
    ok("lembrete: respondida some", f"C0GERAL:{t2}" not in cb)

    # 9) conversa com mensagens longas: o primeiro pedido passa de 128 KiB e vai pela entrada padrão
    tam = os.path.join(DIR, "tamanhos.txt")
    os.environ["FAKE_CLAUDE_TAMANHO"] = tam
    b.pedir_seguir("C0GERAL")
    fim = time.time() + 60
    while time.time() < fim and not (seg.get("C0GERAL") or {}).get("caderno"):
        ciclo()
        time.sleep(1)
    longa = "relatório do cliente com muitos detalhes sobre a migração e os prazos combinados. " * 12
    for i in range(140):
        injetar("C0GERAL", "U0ANA01" if i % 2 else "U0BIA01", f"parte {i + 1}: {longa}")
    cg = seg["C0GERAL"]
    ciclo()
    fim = time.time() + 60
    while time.time() < fim and cg.get("pendentes"):
        time.sleep(1)
        ciclo()
    maior = max((int(x) for x in open(tam).read().split()), default=0) if os.path.exists(tam) else 0
    ok("pedido grande ao Claude (mais de 128 KiB) funciona", not cg.get("pendentes") and not cg.get("falhas")
       and maior > 131072, f"{maior // 1024} KiB, falhas {cg.get('falhas')}")
    del os.environ["FAKE_CLAUDE_TAMANHO"]

    # 10) o Claude falha sempre: espera cada vez mais e para depois de 3 (não fica gastando)
    os.environ["FAKE_CLAUDE_ERRO"] = "1"
    cg = seg["C0GERAL"]
    base = len(chamadas())
    injetar("C0GERAL", "U0RUI01", "e a pauta de sexta, alguém fechou?")
    fim = time.time() + 90
    while time.time() < fim and (cg.get("ritmo") or {}).get("motivo") != "parou":
        ciclo()
        time.sleep(1)
    feitas = len(chamadas()) - base
    for _ in range(10):
        ciclo()
        time.sleep(1)
    ok("falha sempre: para depois de 3 tentativas", (cg.get("ritmo") or {}).get("motivo") == "parou" and feitas == 3
       and len(chamadas()) - base == 3, f"{feitas} → {len(chamadas()) - base} tentativas, {cg.get('ritmo')}")
    ok("e fica esperando o clique", bool(cg.get("analise_pendente")))
    del os.environ["FAKE_CLAUDE_ERRO"]
    b.analisar_agora("C0GERAL")
    fim = time.time() + 30
    while time.time() < fim and cg.get("falhas"):
        time.sleep(0.5)
    ok("o clique em Ler agora volta ao normal", not cg.get("falhas") and not cg.get("ritmo"), str(cg.get("ritmo")))

    r = b.abrir_dm("U0RUI01")
    ok("abrir a DM com alguém da equipe", r.get("ok") and r.get("channel") == "D0RUI01", str(r))

    # 11) chat pelo Fio: texto, arquivo, resposta na thread, reação, edição e apagar chegam ao Slack
    r = b.enviar_chat("C0GERAL", None, "mensagem do teste pelo chat", [])
    raiz = r.get("ts")
    ok("chat: enviar texto", bool(r.get("ok")) and any(e.get("text") == "mensagem do teste pelo chat"
                                                       and not e.get("thread_ts") for e in enviadas()), str(r))
    arq = os.path.join(DIR, "nota-teste.txt")
    with open(arq, "w", encoding="utf-8") as f:
        f.write("anotação do teste do Fio\n")
    tam = os.path.getsize(arq)
    r = b.enviar_chat("C0GERAL", None, "Segue o arquivo",
                      [{"nome": "nota-teste.txt", "tamanho": tam, "caminho": arq, "mime": "text/plain"}])
    ok("chat: enviar arquivo", bool(r.get("ok")) and any(e.get("text") == "Segue o arquivo"
                                                         and e.get("arquivos") == [["nota-teste.txt", tam]]
                                                         for e in enviadas()), str(r))
    ok("chat: a cópia do arquivo é apagada depois do envio", not os.path.exists(arq))
    r = b.enviar_chat("C0GERAL", raiz, "resposta na thread pelo chat", [])
    resp = r.get("ts")
    ok("chat: responder na thread", bool(r.get("ok")) and any(e.get("thread_ts") == raiz
                                                              and e.get("text") == "resposta na thread pelo chat"
                                                              for e in enviadas()), str(r))
    r = b.reagir("C0GERAL", resp, "eyes", False, th=raiz)
    ok("chat: reagir", bool(r.get("ok")) and {"reacao": "eyes", "tirar": False, "ts": resp} in enviadas(), str(r))
    r = b.editar_msg("C0GERAL", resp, "resposta editada", th=raiz)
    ok("chat: editar", bool(r.get("ok")) and {"editada": resp, "text": "resposta editada"} in enviadas(), str(r))
    r = b.apagar_msg("C0GERAL", raiz)
    ok("chat: apagar", bool(r.get("ok")) and {"apagada": raiz} in enviadas(), str(r))
    # a raiz apagada de uma thread com resposta: o Slack deixa um "tombstone" e a thread continua abrindo
    r = b._ler_chat("C0GERAL", raiz, forcar=True) or {}
    msgs = r.get("mensagens") or []
    ok("chat: thread com a raiz apagada ainda abre", bool(r.get("ok")) and len(msgs) == 2
       and msgs[0].get("sistema") == "mensagem apagada" and msgs[1].get("text") == "resposta editada", str(r)[:300])

    # 12) o que sai do Fio fica no teste: "Lembrar" e "Abrir no Slack" vão para teste/bin-falso
    from fio.nucleo import Nucleo
    falso = os.path.join(AQUI, "teste", "bin-falso", "lembrete")
    ok("o lembrete do teste é o de mentira", shutil.which("lembrete") == falso, str(shutil.which("lembrete")))
    if shutil.which("lembrete") == falso:
        n = Nucleo()
        n.store = store
        quando = (dt.datetime.now() + dt.timedelta(days=1)).replace(hour=8, minute=30)
        r = n._lembrar("Conferir o importador", quando.strftime("%Y-%m-%dT%H:%M"))
        ok("lembrar: chama o lembrete com dia, hora e texto", bool(r.get("ok")) and {
            "cmd": "lembrete", "args": ["add", quando.strftime("%Y-%m-%d"), "08:30", "Conferir o importador"]}
           in bin_falso(), str(r))
        n._abrir_conversa("C0GERAL", resp, raiz)
        fim = time.time() + 15
        while time.time() < fim and not any(x["cmd"] == "slack" for x in bin_falso()):
            time.sleep(0.3)
        abriu = [x["args"] for x in bin_falso() if x["cmd"] == "slack"]
        ok("abrir no Slack: vai para o Slack de mentira, com o link da conversa",
           any(a and a[-1].startswith("slack://channel?") and "id=C0GERAL" in a[-1] for a in abriu), str(abriu))

    # 13) pergunta sobre o Slack inteiro: o Claude pede a busca, o Fio procura e lê a thread, e a resposta traz a fonte
    avisos, emit = [], b.emit
    b.emit = lambda nome, dados: avisos.append(dados) if nome == "__consulta" else None
    try:
        antes, mandadas = len(chamadas()), len(enviadas())
        b.consultar("p1", "Quem cuida do onboarding?", [], sessao=b.iniciar_consulta("p1", "chat"))
    finally:
        b.emit = emit
    fim, novas = avisos[-1] if avisos else {}, chamadas()[antes:]
    ok("pergunta: procura no Slack e responde com a fonte", bool(fim.get("ok")) and "[1]" in fim.get("texto", "")
       and "onboarding" in (fim.get("fontes") or [{}])[0].get("texto", "").lower() and fim["fontes"][0].get("channel"), str(fim)[:300])
    ok("pergunta: diz o que está fazendo", [a.get("fase") for a in avisos if a.get("fase") in ("buscando", "lendo")][:1] == ["buscando"]
       and "lendo" in [a.get("fase") for a in avisos], str(avisos)[:300])
    ok("pergunta: três chamadas no máximo, com o Sonnet, e nada mandado no Slack",
       1 < len([c for c in novas if c["tipo"] == "consulta"]) <= 3 and all(c["modelo"] == "sonnet" for c in novas if c["tipo"] == "consulta")
       and len(enviadas()) == mandadas, str(novas))

    # 13b) pedido ao Claude: volta como proposta conferida; nada é gravado nem mandado
    avisos, b.emit = [], lambda nome, dados: avisos.append(dados) if nome == "__consulta" else None
    try:
        antes, mandadas, tinha = len(chamadas()), len(enviadas()), json.dumps(store.data["rotinas"])
        b.consultar("p2", "Crie uma rotina de resumo no #geral", [], [])
        b.consultar("p3", "Crie uma rotina", [], [])
        b.consultar("p4", "Adie tudo para segunda", [], [{"k": "local:a", "t": "Pagar", "meu": True}, {"k": "local:b", "t": "Ligar", "meu": True}])
    finally:
        b.emit = emit
    rot, falta, adia = ([a for a in avisos if a.get("id") == i and a.get("ok")] or [{}] for i in ("p2", "p3", "p4"))
    a = (rot[0].get("acoes") or [{}])[0]
    ok("pedido: a rotina vem pronta para confirmar, com o canal de verdade", a.get("tipo") == "rotina" and not a.get("falta")
       and a["dados"]["destino"]["channel"] == "C0GERAL" and a["dados"]["repete"] == {"cada": "semana", "dias": [5]}, str(rot)[:300])
    ok("pedido: faltando para quem, pergunta em vez de propor", "Para quem" in falta[0].get("texto", "") and not falta[0].get("acoes"), str(falta)[:200])
    ok("pedido: adiar leva as pendências da tela", [x.get("keys") for x in adia[0].get("acoes") or []] == [["local:a", "local:b"]], str(adia)[:300])
    ok("pedido: uma chamada cada, e nada é gravado nem mandado", len(chamadas()) == antes + 3 and len(enviadas()) == mandadas
       and json.dumps(store.data["rotinas"]) == tinha)

    # 14) rotina: cria, acha as mensagens antigas, escreve só quando pedido e, no envio, marca a vez
    from fio.nucleo import Nucleo as _N
    n = _N.__new__(_N)
    n._envios_rotina = set()
    n.store, n.bridge, saidas = store, b, []
    n._push, n._resultado, n._na_ui = (lambda *a: None), saidas.append, (lambda fn, *a: fn(*a))
    hoje, antes, mandadas = dt.date.today().isoformat(), len(chamadas()), len(enviadas())
    n._mensagem(json.dumps({"action": "rotina_salvar", "nome": "Resumo da semana", "hora": "00:00", "tipo": "claude", "repete": {"cada": "dia"},
                            "destino": {"channel": "C0GERAL", "nome": "#geral", "tipo": "canal"}, "contexto": "Resumo para o time"}))
    rid = saidas[-1].get("id")
    r = b.rotina_antigas({"channel": "C0GERAL"})
    ok("rotina: acha as mensagens antigas da pessoa na conversa", bool(r.get("ok")) and bool(r.get("itens"))
       and all(x.get("texto") or x.get("arquivos") for x in r["itens"]), str(r)[:300])
    b._avisar_rotinas()
    ok("rotina: no dia, só avisa", store.snapshot()["rotinas"][rid]["vez"] == hoje and len(chamadas()) == antes
       and len(enviadas()) == mandadas and "r:" + rid not in store.data["rascunhos"])
    b.rotina_escrever(rid, "Fechamos a API", ["horas.xlsx"])
    ras = store.data["rascunhos"].get("r:" + rid) or {}
    ok("rotina: o Claude escreve quando pedem, e o texto espera a revisão", bool(ras.get("texto")) and ras.get("do_claude")
       and len(chamadas()) == antes + 1 and chamadas()[-1]["modelo"] == "sonnet" and len(enviadas()) == mandadas, str(ras)[:200])
    n._mensagem(json.dumps({"action": "enviar_chat", "pedido": "sem-clique", "channel": "C0GERAL", "texto": "Rascunho", "rotina": rid, "data": hoje}))
    ok("rotina: a ponte recusa envio sem confirmação", saidas[-1].get("pedido") == "sem-clique" and not saidas[-1]["ok"]
       and len(enviadas()) == mandadas and store.data["rascunhos"]["r:" + rid] == ras)
    n._mensagem(json.dumps({"action": "enviar_chat", "confirmado": True, "pedido": "r1", "channel": "C0GERAL", "texto": "Resumo de hoje", "exibicao": "Resumo de hoje",
                            "arquivos": [], "revisao": ras.get("revisao"), "rotina": rid, "data": hoje}))
    fim = time.time() + 20
    while time.time() < fim and not any(x.get("pedido") == "r1" for x in saidas):
        time.sleep(0.2)
    v = store.data["rotinas"][rid]["vezes"].get(hoje) or {}
    ok("rotina: enviada pela tela, marca a vez e tira o rascunho", v.get("como") == "enviada" and bool(v.get("ts"))
       and len(enviadas()) == mandadas + 1 and "r:" + rid not in store.data["rascunhos"], str(v))

    # relatório numa thread com título: abre a thread uma vez, e o texto seguinte entra nela
    n._mensagem(json.dumps({"action": "rotina_salvar", "nome": "Relatório", "hora": "00:00", "tipo": "claude", "repete": {"cada": "dia"},
                            "destino": {"channel": "C0GERAL", "nome": "#geral", "tipo": "canal"}, "titulo": "[Relatório - 2026-12-18] <@U0ANA01|Ana Prado>"}))
    rid = saidas[-1].get("id")
    ok("relatório: antes de alguém abrir, não há thread", b.rotina_conferir(rid).get("thread") is None and len(enviadas()) == mandadas + 1)
    for i in (1, 2):
        if i == 2:  # a pessoa desfez a marca da primeira parte e conferiu de novo antes da segunda
            n._mensagem(json.dumps({"action": "rotina_vez", "id": rid, "data": hoje, "como": None}))
        thread = (b.rotina_conferir(rid).get("thread") or {}).get("ts")
        n._mensagem(json.dumps({"action": "enviar_chat", "confirmado": True, "pedido": f"t{i}", "channel": "C0GERAL", "texto": f"parte {i}", "exibicao": f"parte {i}",
                                "arquivos": [], "revisao": "", "rotina": rid, "data": hoje, "thread_revisada": thread,
                                "titulo_hoje": store.snapshot()["rotinas"][rid]["titulo_hoje"]}))
        fim = time.time() + 20
        while time.time() < fim and not any(x.get("pedido") == f"t{i}" for x in saidas):
            time.sleep(0.2)
    novas = enviadas()[mandadas + 1:]
    ok("relatório: o título abre a thread uma vez e os textos entram nela", len(novas) == 3 and novas[0]["text"] == f"[Relatório - {hoje}] <@U0ANA01>"
       and not novas[0]["thread_ts"] and novas[1]["thread_ts"] and novas[1]["thread_ts"] == novas[2]["thread_ts"]
       and [x["text"] for x in novas[1:]] == ["parte 1", "parte 2"], str(novas))
    ok("relatório: a tela mostra a thread de hoje", (b.rotina_conferir(rid).get("thread") or {}).get("ts") == novas[1]["thread_ts"])
    feita = store.data["rotinas"][rid]["vezes"][hoje]
    t = b.rotina_modelo({"channel": "C0GERAL"}, feita["ts"], feita["th"])
    ok("relatório: reconhece o título de um modelo escrito na thread", t.get("titulo", "").startswith(f"[Relatório - {hoje}] <@U0ANA01|")
       and t.get("texto") == "parte 2", str(t))

    # 15) o placar na barra do Slack: aparece, abre a lista, o clique chega ao Fio, volta depois de recarregar e some no fim
    def espera(js, seg=10):
        fim = time.time() + seg
        while time.time() < fim:
            try:
                if b._call(js):
                    return True
            except Exception:
                pass
            time.sleep(0.2)
        return False
    pedidos, vigia = [], __import__("threading").Thread(target=b._vigiar_placar, daemon=True)
    b.pedido_do_slack = lambda p: (pedidos.append(p), n._pedido_do_slack(p))
    vigia.start()
    linha = {"k": "aw:C0GERAL", "t": "Consegue revisar o <b>texto</b>?", "d": "Ana Prado · #geral", "q": "há 2 h", "channel": "C0GERAL", "msg": "1783000000.000100",
             "ok": "Não preciso responder", "pronto": "Saiu da lista"}
    hoje = {"k": "tar:C0GERAL:t1", "t": "Mandar as horas", "d": "#geral", "q": "hoje", "ok": "Marcar como feita", "pronto": "Tarefa concluída"}
    dados = {"partes": [{"tipo": "responder", "n": 1, "c": "responder", "txt": "1 para responder"}, {"tipo": "hoje", "n": 1, "c": "hoje", "txt": "1 para hoje"}],
             "listas": [{"tipo": "responder", "titulo": "Para responder", "n": 1, "itens": [linha], "mais": ""},
                        {"tipo": "hoje", "titulo": "Para hoje", "n": 1, "itens": [hoje], "mais": ""}],
             "titulo": "O que espera você", "vazio": "Nada para hoje", "nada": "Nada vence hoje.", "pronto": "Tudo certo por aqui.", "abrir": "Abrir no Fio", "desfazer": "Desfazer", "dica": "Fio"}
    n._mensagem(json.dumps({"action": "placar", "dados": dados}))
    ok("placar: aparece na barra do Slack", espera("document.querySelector('.p-ia4_top_nav__right_container .fio-placar .fio-parte[data-tipo=responder]')?.getAttribute('aria-label') === '1 para responder'"))
    ok("placar: cada assunto tem a sua cor", b._call("new Set([...document.querySelectorAll('.fio-placar .fio-n')].map(e => getComputedStyle(e).color)).size") == 2)
    ok("placar: sem lugar, ficam o desenho e o número, com o nome para quem usa leitor de tela",
       b._call("(() => { const m = document.querySelector('.p-ia4_top_nav__middle_container'); m.style.flex = '0 0 120px'; window.dispatchEvent(new Event('resize'));"
               " const t = document.querySelector('.fio-placar .fio-txt'), curto = !t.offsetWidth; m.style.flex = ''; window.dispatchEvent(new Event('resize'));"
               " return curto; })()"))
    b._call("document.querySelector('.fio-placar').remove(); document.body.appendChild(document.createElement('i')); 1")
    ok("placar: volta se o Slack redesenha a barra", espera("document.body.appendChild(document.createElement('i')) && !!document.querySelector('.fio-placar')"))
    b._call("document.querySelector('.fio-parte').click(); 1")
    ok("placar: a lista mostra o texto da mensagem sem virar HTML",
       b._call("document.querySelector('#fio-lista .fio-t').textContent") == linha["t"])
    veio = b._call("(() => { const p = t => document.querySelector(`.fio-parte[data-tipo=${t}]`), l = () => document.getElementById('fio-lista');"
               " const ve = () => [l().dataset.tipo, l().querySelectorAll('.fio-item').length, l().getAttribute('aria-label')].join('/'), so = t => p(t).getAttribute('aria-expanded');"
               " p('hoje').click(); const x = ve(), perto = Math.abs(l().getBoundingClientRect().left - p('hoje').getBoundingClientRect().left) < 2 || Math.abs(document.documentElement.clientWidth - 8 - l().getBoundingClientRect().right) < 2;"
               " p('responder').click(); const y = ve(), um = document.querySelectorAll('#fio-lista').length; p('responder').click(); const z = !l();"
               " p('responder').click(); return [x, perto, y, um, z, so('responder'), so('hoje')].join(); })()")
    ok("placar: cada assunto abre só a lista dele, embaixo do botão, e o mesmo fecha",
       veio == "hoje/1/Para hoje,true,responder/1/Para responder,1,true,true,false", str(veio))
    ok("placar: a lista tem a cor do assunto dela",
       b._call("(() => { const p = t => document.querySelector(`.fio-parte[data-tipo=${t}]`), c = s => getComputedStyle(document.querySelector(s)).color, t = c('#fio-lista .fio-t'), x = c('#fio-lista .fio-tit');"
               " p('hoje').click(); const y = c('#fio-lista .fio-tit'); p('responder').click(); return x !== y && x !== t && y !== t; })()"))
    ok("placar: a letra é a do Slack, no tamanho das mensagens",
       b._call("(() => { document.body.style.fontFamily = 'Georgia'; const f = s => getComputedStyle(document.querySelector(s)); const r = [f('#fio-lista .fio-t').fontFamily, f('#fio-lista .fio-t').fontSize,"
               " f('.fio-parte').fontFamily].join(); document.body.style.fontFamily = ''; return r; })()") == "Georgia,15px,Georgia")
    marcas, n_js = [], n._js
    n._js = lambda nome, d: marcas.append((nome, d))
    estado = "[...document.querySelectorAll('.fio-parte')].map(p => p.dataset.tipo).join() + '|' + document.querySelectorAll('#fio-lista .fio-item').length + '|' + (document.querySelector('.fio-feito span')?.textContent || '')"
    b._call("document.querySelector('#fio-lista .fio-ok').click(); document.querySelector('#fio-lista .fio-ok')?.click(); 1")
    ok("placar: o ✓ tira a linha na hora, com a lista aberta, e o clique duplo tira uma só", b._call(estado) == "hoje|0|Saiu da lista", b._call(estado))
    b._call(f"window.__FIO.placar({json.dumps(dados)}); 1")
    ok("placar: uma conta antiga não traz a linha de volta", b._call(estado) == "hoje|0|Saiu da lista", b._call(estado))
    b._call("document.querySelector('.fio-volta').click(); 1")
    ok("placar: desfazer devolve a linha", b._call(estado) == "responder,hoje|1|", b._call(estado))
    b._call("document.querySelector('.fio-parte[data-tipo=hoje]').click(); document.querySelector('.fio-parte[data-tipo=responder]').click(); 1")
    fim = time.time() + 5
    while time.time() < fim and len(marcas) < 2:
        time.sleep(0.1)
    ok("placar: o ✓ e o desfazer chegam ao Fio sem abrir a janela nem a conversa",
       marcas == [("__feito", {"tipo": "responder", "k": "aw:C0GERAL", "volta": v}) for v in (False, True)], str(marcas))
    n._js = n_js
    b._call("document.querySelector('#fio-lista .fio-item').click(); 1")
    fim = time.time() + 10
    while time.time() < fim and not any("id=C0GERAL&message=1783000000.000100" in " ".join(x["args"]) for x in bin_falso() if x["cmd"] == "slack"):
        time.sleep(0.2)
    ok("placar: o clique abre a conversa no Slack", bool(pedidos) and any("id=C0GERAL&message=1783000000.000100" in " ".join(x["args"])
       for x in bin_falso() if x["cmd"] == "slack") and b._call("!document.getElementById('fio-lista')"), str(pedidos))
    b.cdp.call("Page.reload")
    voltou = espera("window.__FIO && !!document.querySelector('.fio-placar') && typeof window.__fioPedido === 'function'")
    ok("placar: volta sozinho depois que o Slack recarrega", voltou)

    b._call("document.querySelector('.fio-parte').click(); document.querySelector('.fio-abrir').click(); 1")
    ok("placar: Abrir no Fio abre a tela dentro do Slack (teste/tela.py)", espera("document.documentElement.hasAttribute('data-fio-tela') && !!document.getElementById('fio-tela')"))
    # O total precisa da segunda página e o mesmo relatório veio de duas pessoas.
    antiga = injetar("C0GERAL", "U0ANA01", "ensaiohistorico Aurora entregou 430 páginas")
    for i in range(30):
        injetar("C0GERAL", "U0ANA01", f"ensaiohistorico atualização {i}")
    for pessoa in ("U0RUI01", "U0ANA01"):
        injetar("C0GERAL", pessoa, "ensaiohistorico Zênite entregou 70 páginas")
    avisos, emit, mandadas = [], b.emit, len(enviadas())
    b.emit = lambda nome, dados: avisos.append(dados) if nome == "__consulta" else None
    try:
        b.consultar("p5", "Qual o total de páginas entregues no ensaiohistorico?",
                    sessao=b.iniciar_consulta("p5", "chat"))
    finally:
        b.emit = emit
    fim = avisos[-1] if avisos else {}
    p = fim.get("pesquisa", {})
    ok("pesquisa: chega à segunda página, preserva a fonte antiga e soma sem repetir o relatório",
       fim.get("ok") and "500 páginas" in fim["texto"] and p.get("paginas") == 2 and p.get("mensagens") == 33
       and antiga in [f["ts"] for f in fim["fontes"]] and len(fim["fontes"]) == 2, str(fim)[:600])
    ok("pesquisa: encerra assim que as fontes bastam, sem ações nem envio ao Slack",
       p.get("chamadas") == 2 and not p.get("motivo") and not fim.get("acoes") and len(enviadas()) == mandadas)
    turnos = [c for c in chamadas() if c.get("sessao")]
    ok("mesmo chat nas perguntas e na conferência de totais",
       len({c["sessao"] for c in turnos}) == 1 and {c["tipo"] for c in turnos} == {"consulta", "pesquisa"}
       and [c["turno"] for c in turnos] == list(range(1, len(turnos) + 1)), str(turnos)[:400])
    n._mensagem(json.dumps({"action": "consulta_nova", "conversa": "chat"}))
    b.consultar("p6", "Crie uma rotina", sessao=b.iniciar_consulta("p6", "nova"))
    nova = chamadas()[-1]
    ok("nova conversa recomeça do zero", nova.get("turno") == 1 and nova.get("sessao") != turnos[0]["sessao"])
    b.despedir()
    ok("placar: some quando o Fio fecha", b._call("!document.querySelector('.fio-placar') && !document.getElementById('fio-lista') && !document.getElementById('fio-tela')"))

    print(f"\n{len(falhas)} falha(s)" if falhas else "\ntudo certo")
    return 1 if falhas else 0


if __name__ == "__main__":
    codigo = main()
    if not codigo:   # com falha, os dados e os prints ficam para olhar
        shutil.rmtree(DIR, ignore_errors=True)
    sys.exit(codigo)
