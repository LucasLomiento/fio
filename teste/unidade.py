#!/usr/bin/env python3
"""Testes de unidade do caderno (fio/caderno.py): funções puras, sem Slack e sem Claude.

    python3 teste/unidade.py      # uma linha por teste; sai com 0 se tudo passou

Teste com nome BUG_… mostra um defeito conhecido do caderno.py (o que deveria acontecer);
fica falhando até o caderno ser corrigido.
"""
from __future__ import annotations

import copy
import datetime as dt
import hashlib
import os
import re
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from fio import caderno as C  # noqa: E402
from fio import pendencias as PD  # noqa: E402

K = "C0AURO1"
ME, ME_NOME = "U0ME001", "Lucas Lomiento"
AGORA = 1796900000.0
NOMES = {"bia nunes": ("Bia Nunes", "U0BIA01"), "rui campos": ("Rui Campos", "U0RUI01"),
         "ana prado": ("Ana Prado", "U0ANA01")}
TESTES = []


def teste(f):
    TESTES.append(f)
    return f


def igual(veio, esperado, oque=""):
    if veio != esperado:
        raise AssertionError(f"{oque + ': ' if oque else ''}esperado {esperado!r}, veio {veio!r}")


def certo(cond, oque):
    if not cond:
        raise AssertionError(oque)


def msg(n, de="Rui Campos", texto="oi", thread=None, user=None):
    """Mensagem como a ponte entrega ao caderno; ts cresce com n (n minutos antes de AGORA)."""
    ts = f"{AGORA - 3600 + n * 60:.6f}"
    return {"ts": ts, "user": user, "userName": de, "text": texto, "thread_ts": thread,
            "permalink": f"http://slack/archives/{K}/p{ts.replace('.', '')}"}


def mapa(*msgs):
    return C.numerar([], list(msgs))[2]


def tarefa(id, texto, dono="eu", tipo="pediram", status="aberta", **kw):
    t = {"id": id, "texto": texto, "dono": dono, "dono_id": ME if dono == "eu" else NOMES.get(dono.lower(), (0, None))[1],
         "tipo": tipo, "prazo": None, "bloqueante": False, "para": None, "status": status,
         "criada": AGORA - 86400, "visto": AGORA - 86400, "feita_em": None, "origem": None}
    if status == "feita":
        t["feita_em"], t["prova"] = AGORA - 3600, {"ts": "1.000001", "de": "Rui Campos", "texto": "feito"}
    t.update(kw)
    return t


def caderno(*tarefas, **kw):
    cad = C.novo()
    cad["tarefas"] = list(tarefas)
    cad["prox"] = max([t["id"] for t in tarefas], default=0) + 1
    cad.update(kw)
    return cad


def aplicar(cad, delta, mp=None, feitos=None, zero=False):
    return C.aplicar(cad, delta, mp or {}, K, feitos if feitos is not None else {}, ME, ME_NOME, NOMES,
                     agora=AGORA, zero=zero)


def quando(ts):
    return dt.datetime.fromtimestamp(float(ts)).strftime("%d/%m %H:%M")


def data(ts):
    return dt.datetime.fromtimestamp(float(ts)).strftime("%d/%m")


# ---------------------------------------------------------------------------
# numerar
# ---------------------------------------------------------------------------
@teste
def numerar_numera_contexto_e_novas_em_sequencia():
    ctx = [msg(1, texto="a"), msg(2, texto="b")]
    novas = [msg(3, texto="c"), msg(4, texto="d")]
    tc, tn, mp = C.numerar(ctx, novas)
    igual([ln.split(" ")[0] for ln in tc.splitlines()], ["#1", "#2"], "contexto")
    igual([ln.split(" ")[0] for ln in tn.splitlines()], ["#3", "#4"], "novas")
    igual(sorted(mp), [1, 2, 3, 4], "mapa")
    certo(mp[1] is ctx[0] and mp[3] is novas[0] and mp[4] is novas[1], "o mapa aponta para as mensagens certas")
    igual(C.numerar([], []), ("", "", {}), "sem mensagens")


@teste
def numerar_formato_da_linha():
    m = msg(5, de="Rui Campos", texto="deploy na sexta")
    _, tn, _ = C.numerar([], [m])
    igual(tn, f"#1 [{quando(m['ts'])}] Rui Campos: deploy na sexta")
    sem_nome = dict(m, userName=None)
    igual(C.numerar([], [sem_nome])[1], f"#1 [{quando(m['ts'])}] ?: deploy na sexta", "sem nome")


@teste
def numerar_corta_texto_longo():
    longo = msg(1, texto="x" * (C.MAX_TEXTO + 500))
    exato = msg(2, texto="y" * C.MAX_TEXTO)
    _, tn, mp = C.numerar([], [longo, exato])
    l1, l2 = tn.splitlines()
    certo(l1.endswith(": " + "x" * C.MAX_TEXTO + " …(cortado)"), f"corta em MAX_TEXTO ({C.MAX_TEXTO}): {l1[-40:]!r}")
    certo("x" * (C.MAX_TEXTO + 1) not in l1, "não passa de MAX_TEXTO")
    certo(l2.endswith("y" * C.MAX_TEXTO) and "cortado" not in l2, "texto do tamanho exato não é cortado")
    igual(len(mp[1]["text"]), C.MAX_TEXTO + 500, "a mensagem original fica inteira no mapa")


@teste
def numerar_marca_resposta_de_thread():
    solta = msg(1, texto="pergunta no canal")
    resp = msg(2, de="Bia Nunes", texto="resposta", thread=solta["ts"])
    _, tn, _ = C.numerar([], [solta, resp])
    l1, l2 = tn.splitlines()
    certo("↳" not in l1, f"mensagem solta sem ↳: {l1!r}")
    certo("↳" in l2 and l2.endswith("Bia Nunes: resposta"), f"resposta de thread com ↳: {l2!r}")
    igual(l2, f"#2 ↳ [{quando(resp['ts'])}] Bia Nunes: resposta", "formato atual (↳ antes da hora)")


# ---------------------------------------------------------------------------
# texto (o caderno como o Claude lê)
# ---------------------------------------------------------------------------
@teste
def texto_caderno_vazio():
    igual(C.texto(C.novo(), K, {}, ME_NOME), "(vazio: é a primeira leitura desta conversa)")


@teste
def texto_lista_abertas_e_feitas():
    t1 = tarefa(1, "Revisar a seção de onboarding", para="Rui Campos", prazo="2026-12-12T17:00", bloqueante=True)
    t2 = tarefa(2, "Recolocar os diagramas", dono="Bia Nunes", tipo="equipe")
    t3 = tarefa(3, "Mandar o link para a Ana", tipo="prometi", status="feita")
    t4 = tarefa(4, "Revisar o PR #12", dono="Rui Campos", tipo="pedi")
    cad = caderno(t1, t2, t3, t4, assunto="Migração do GitBook",
                  decisoes=[{"texto": "Deploy na sexta às 10h", "data": "10/12", "ts": AGORA - 86400}])
    linhas = C.texto(cad, K, {}, ME_NOME).splitlines()
    d = data(t1["criada"])
    igual(linhas, [
        "Do que se trata: Migração do GitBook",
        "Decisões:",
        "- 10/12: Deploy na sexta às 10h",
        "Tarefas abertas:",
        f"T1 · eu · Revisar a seção de onboarding (pediram a ele, para Rui Campos, prazo 2026-12-12T17:00, bloqueante, desde {d})",
        f"T2 · Bia Nunes · Recolocar os diagramas (de outra pessoa, desde {d})",
        f"T4 · Rui Campos · Revisar o PR #12 (ele pediu, desde {d})",
        "Tarefas já feitas (não recrie):",
        "T3 · eu · Mandar o link para a Ana",
    ])


@teste
def texto_zero_esconde_assunto_e_decisoes():
    cad = caderno(tarefa(1, "Rodar o db/23"), assunto="Fase 8",
                  decisoes=[{"texto": "Rui roda se precisar", "data": "10/12", "ts": AGORA}])
    t = C.texto(cad, K, {}, ME_NOME, zero=True)
    certo("Do que se trata" not in t and "Decisões" not in t and "Rui roda" not in t, f"zero=True mostrou: {t!r}")
    certo("T1 · eu · Rodar o db/23" in t, "as tarefas continuam no caderno")
    so_assunto = caderno(assunto="Fase 8")
    igual(C.texto(so_assunto, K, {}, ME_NOME, zero=True), "(vazio: é a primeira leitura desta conversa)",
          "sem tarefas, zero=True vira caderno vazio")


@teste
def texto_marcadas_por_voce_contam_como_feitas():
    cad = caderno(tarefa(1, "Rodar o db/23"), tarefa(2, "Revisar o PR #12", dono="Rui Campos", tipo="pedi"),
                  tarefa(3, "Mandar o orçamento"))
    feitos = {f"tar:{K}:t1": AGORA, f"ag:{K}:t2": AGORA, "tar:OUTRA:t3": AGORA}
    t = C.texto(cad, K, feitos, ME_NOME)
    abertas, feitas = t.split("Tarefas já feitas (não recrie):")
    certo("T3 · eu · Mandar o orçamento" in abertas, "chave de outra conversa não conta")
    certo("T1 · eu · Rodar o db/23" in feitas, "tar:<k>:t<id> conta como feita")
    certo("T2 · Rui Campos · Revisar o PR #12" in feitas, "ag:<k>:t<id> conta como feita para 'pedi'")
    certo(C.feita(K, cad["tarefas"][1], {f"tar:{K}:t2": 1}), "tar:<k>:t<id> também vale para 'pedi'")
    certo(not C.feita(K, cad["tarefas"][2], {f"ag:{K}:t3": 1}), "ag:<k>:t<id> só vale para 'pedi'")


@teste
def texto_mostra_so_as_ultimas_feitas():
    ts = [tarefa(i, f"tarefa numero{i} pronta", status="feita", feita_em=AGORA - 1000 + i) for i in range(1, 13)]
    t = C.texto(caderno(*ts), K, {}, ME_NOME)
    ids = [ln.split(" ")[0] for ln in t.splitlines() if re.match(r"T\d+ ", ln)]
    igual(ids, [f"T{i}" for i in range(3, 13)], f"as {C.FEITAS_NO_CADERNO} mais recentes, da mais velha à mais nova")


# ---------------------------------------------------------------------------
# aplicar (o que o Claude devolveu)
# ---------------------------------------------------------------------------
@teste
def aplicar_ids_em_sequencia_e_origem_da_mensagem():
    m1, m2 = msg(1, "Ana Prado", "a migração trava na sexta"), msg(2, "Rui Campos", "consegue revisar?", thread="1.0")
    mp = mapa(m1, m2)
    cad = C.novo()
    res = aplicar(cad, {"tarefas_novas": [
        {"texto": "Revisar a seção de onboarding", "dono": "eu", "tipo": "pediram", "prazo": "2026-12-12T17:00",
         "bloqueante": True, "para": "Rui Campos", "msg": 2},
        {"texto": "Mandar o orçamento do GitBook", "dono": "eu", "tipo": "prometi", "msg": None},
        {"texto": "Recolocar os diagramas sumidos", "dono": "Bia Nunes", "tipo": "equipe", "msg": 1},
    ]}, mp)
    igual([t["id"] for t in cad["tarefas"]], [1, 2, 3], "ids")
    igual(cad["prox"], 4, "prox")
    igual([t["id"] for t in res["novas"]], [1, 2, 3], "res['novas']")
    t1, t2, t3 = cad["tarefas"]
    igual(t1["origem"], {"ts": m2["ts"], "de": "Rui Campos", "texto": "consegue revisar?",
                         "permalink": m2["permalink"], "thread_ts": "1.0"}, "origem")
    igual(t1["criada"], float(m2["ts"]), "criada = hora da mensagem")
    igual((t1["status"], t1["prazo"], t1["bloqueante"], t1["para"]), ("aberta", "2026-12-12T17:00", True, "Rui Campos"))
    igual((t2["origem"], t2["criada"]), (None, AGORA), "sem mensagem citada")
    igual(t3["origem"]["ts"], m1["ts"], "origem da tarefa da Bia")
    aplicar(cad, {"tarefas_novas": [{"texto": "Rodar o script de importação", "dono": "eu", "msg": 1}]}, mp)
    igual(cad["tarefas"][-1]["id"], 4, "continua a numeração na leitura seguinte")
    igual(cad["leituras"], 2, "leituras")


@teste
def aplicar_pula_repetida_do_mesmo_dono():
    cad = caderno(tarefa(1, "Rodar a migração do banco"))
    res = aplicar(cad, {"tarefas_novas": [
        {"texto": "rodar a migração do banco hoje", "dono": "eu", "tipo": "pediram"},       # mesma, outras palavras
        {"texto": "Rodar a migração do banco", "dono": "Bia Nunes", "tipo": "equipe"},     # mesma, outra pessoa
        {"texto": "Conferir o forecast de dezembro", "dono": "eu"},
        {"texto": "conferir o forecast de dezembro", "dono": "eu"},                       # repetida na mesma leitura
        {"texto": "ok", "dono": "eu"},                                                    # sem palavras: ignora
    ]})
    igual([(t["texto"], t["dono"]) for t in res["novas"]],
          [("Rodar a migração do banco", "Bia Nunes"), ("Conferir o forecast de dezembro", "eu")])


@teste
def aplicar_feita_ha_pouco_nao_volta_feita_ha_muito_volta():
    recente = tarefa(1, "Subir o hotfix do login", status="feita", feita_em=AGORA - 2 * 86400)
    antiga = tarefa(2, "Atualizar as credenciais do staging", status="feita", feita_em=AGORA - 20 * 86400)
    cad = caderno(recente, antiga)
    res = aplicar(cad, {"tarefas_novas": [{"texto": "Subir o hotfix do login", "dono": "eu"},
                                          {"texto": "Atualizar as credenciais do staging", "dono": "eu"}]})
    igual([t["texto"] for t in res["novas"]], ["Atualizar as credenciais do staging"])


@teste
def aplicar_concluir_exige_mensagem_valida_e_tarefa_aberta():
    m1, m2, m3 = msg(1, texto="pede"), msg(2, "Bia Nunes", "subi o hotfix, pode testar"), msg(3, texto="outra")
    mp = mapa(m1, m2, m3)
    cad = caderno(tarefa(1, "Subir o hotfix", dono="Bia Nunes", tipo="equipe"))
    t = cad["tarefas"][0]
    for x in ({"id": 1, "msg": None}, {"id": 1, "msg": 99}, {"id": 1, "msg": "x"}, {"id": 7, "msg": 2}):
        res = aplicar(cad, {"tarefas_concluidas": [x]}, mp)
        igual((t["status"], res["concluidas"]), ("aberta", []), f"concluir com {x}")
    res = aplicar(cad, {"tarefas_concluidas": [{"id": 1, "msg": 2}]}, mp)
    igual((t["status"], t["feita_em"], [x["id"] for x in res["concluidas"]]), ("feita", AGORA, [1]))
    igual(t["prova"], {"ts": m2["ts"], "de": "Bia Nunes", "texto": "subi o hotfix, pode testar",
                       "permalink": m2["permalink"], "thread_ts": None}, "prova")
    res = aplicar(cad, {"tarefas_concluidas": [{"id": 1, "msg": 3}]}, mp)
    igual((res["concluidas"], t["prova"]["ts"]), ([], m2["ts"]), "já feita: não conclui de novo")


@teste
def aplicar_nao_por_bloqueia_a_mesma_mensagem():
    m1, m2 = msg(1, "Bia Nunes", "subi o hotfix"), msg(2, "Bia Nunes", "agora sim, subi o hotfix")
    mp = mapa(m1, m2)
    cad = caderno(tarefa(1, "Subir o hotfix", dono="Bia Nunes", tipo="equipe", nao_por=[m1["ts"]]))
    res = aplicar(cad, {"tarefas_concluidas": [{"id": 1, "msg": 1}]}, mp)
    igual((cad["tarefas"][0]["status"], res["concluidas"]), ("aberta", []), "a mensagem desfeita não conta")
    aplicar(cad, {"tarefas_concluidas": [{"id": 1, "msg": 2}]}, mp)
    igual((cad["tarefas"][0]["status"], cad["tarefas"][0]["prova"]["ts"]), ("feita", m2["ts"]), "outra mensagem conta")


@teste
def aplicar_alteradas():
    cad = caderno(tarefa(1, "Rodar o db/23", prazo="2026-12-11T18:00"), tarefa(2, "Mandar o link", status="feita"))
    aplicar(cad, {"tarefas_alteradas": [{"id": 1, "texto": "Rodar o db/23 e o db/24", "prazo": "2026-12-12T12:00",
                                          "dono": "Bia"},
                                         {"id": 2, "texto": "não pode mudar", "prazo": "2027-01-01", "dono": "Rui"}]})
    t1, t2 = cad["tarefas"]
    igual((t1["texto"], t1["prazo"], t1["dono"], t1["dono_id"]),
          ("Rodar o db/23 e o db/24", "2026-12-12T12:00", "Bia Nunes", "U0BIA01"), "aberta muda")
    igual((t2["texto"], t2["dono"]), ("Mandar o link", "eu"), "feita não muda")
    aplicar(cad, {"tarefas_alteradas": [{"id": 1, "texto": " ", "prazo": None, "dono": None}]})
    igual((t1["texto"], t1["prazo"], t1["dono"]), ("Rodar o db/23 e o db/24", "2026-12-12T12:00", "Bia Nunes"),
          "vazio/null não apaga")


@teste
def aplicar_decisoes_sem_repetir_e_com_teto():
    m1 = msg(1, texto="deploy na sexta")
    cad = caderno(decisoes=[{"texto": "Deploy na sexta às 10h", "data": "10/12", "ts": AGORA - 86400}])
    aplicar(cad, {"decisoes_novas": [{"texto": "deploy na sexta", "msg": 1},
                                     {"texto": "Rui roda o db/23 se precisar", "msg": 1},
                                     {"texto": "  ", "msg": 1}]}, mapa(m1))
    igual([x["texto"] for x in cad["decisoes"]], ["Deploy na sexta às 10h", "Rui roda o db/23 se precisar"])
    igual((cad["decisoes"][1]["ts"], cad["decisoes"][1]["data"]), (float(m1["ts"]), data(m1["ts"])), "data da mensagem")
    ms = [msg(i) for i in range(1, 21)]
    cad = C.novo()
    aplicar(cad, {"decisoes_novas": [{"texto": f"alfa{i} beta{i} gama{i}", "msg": i} for i in range(20, 0, -1)]},
            mapa(*ms))
    igual(len(cad["decisoes"]), C.MAX_DECISOES, "teto")
    igual([x["texto"] for x in cad["decisoes"]][:2], ["alfa6 beta6 gama6", "alfa7 beta7 gama7"],
          "ficam as mais novas, em ordem de hora")
    aplicar(cad, {"decisoes_novas": [{"texto": "Nova decisão depois de reler", "msg": None}]}, zero=True)
    igual([x["texto"] for x in cad["decisoes"]], ["Nova decisão depois de reler"], "zero=True refaz as decisões")


@teste
def aplicar_resolve_o_dono():
    casos = {"eu": ("eu", ME), "você": ("eu", ME), "": ("eu", ME), "Lucas Lomiento": ("eu", ME), "lucas": ("eu", ME),
             "@Bia Nunes": ("Bia Nunes", "U0BIA01"), "bia nunes": ("Bia Nunes", "U0BIA01"),
             "Bia": ("Bia Nunes", "U0BIA01"), "Rui": ("Rui Campos", "U0RUI01"), "Carlos Souza": ("Carlos Souza", None)}
    for nome, esperado in casos.items():
        igual(C.resolver_dono(nome, NOMES, ME, ME_NOME), esperado, repr(nome))
    duas = {**NOMES, "bia costa": ("Bia Costa", "U0BIA02")}
    igual(C.resolver_dono("Bia", duas, ME, ME_NOME), ("Bia", None), "primeiro nome ambíguo")
    cad = C.novo()
    aplicar(cad, {"tarefas_novas": [{"texto": "Validar a página de budget", "dono": "Bia", "tipo": "equipe"},
                                    {"texto": "Mandar o relatório de horas", "dono": "Lucas", "tipo": "prometi"}]})
    igual([(t["dono"], t["dono_id"]) for t in cad["tarefas"]], [("Bia Nunes", "U0BIA01"), ("eu", ME)], "via aplicar")


@teste
def aplicar_normaliza_o_tipo():
    casos = [("eu", "equipe", "minha"), ("eu", "pedi", "minha"), ("eu", None, "minha"), ("eu", "prometi", "prometi"),
             ("eu", "pediram", "pediram"), ("Bia Nunes", "pediram", "outros"), ("Bia Nunes", "prometi", "outros"),
             ("Bia Nunes", "minha", "outros"), ("Bia Nunes", "pedi", "pedi"), ("Bia Nunes", "equipe", "outros"),
             ("Bia Nunes", "outros", "outros"), ("eu", "outros", "minha")]
    cad = C.novo()
    aplicar(cad, {"tarefas_novas": [{"texto": f"tarefa{i} alfa{i} beta{i}", "dono": d, "tipo": tp}
                                    for i, (d, tp, _) in enumerate(casos)]})
    igual([t["tipo"] for t in cad["tarefas"]], [x[2] for x in casos])


@teste
def aplicar_assunto_e_contadores():
    cad = caderno(assunto="Velho")
    aplicar(cad, {"assunto": "  Novo assunto  "})
    igual((cad["assunto"], cad["leituras"], cad["atualizado"]), ("Novo assunto", 1, AGORA))
    aplicar(cad, {"assunto": "   "})
    igual(cad["assunto"], "Novo assunto", "assunto vazio não apaga")


@teste
def aplicar_guarda_so_as_ultimas_feitas():
    feitas = [tarefa(i, f"feita{i} alfa{i}", status="feita", feita_em=AGORA - 10000 + i) for i in range(1, 46)]
    aberta = tarefa(46, "Ainda aberta")
    cad = caderno(*feitas, aberta)
    aplicar(cad, {})
    ids = [t["id"] for t in cad["tarefas"]]
    igual(len([t for t in cad["tarefas"] if t["status"] == "feita"]), C.MAX_FEITAS, "feitas guardadas")
    certo(46 in ids and 1 not in ids and 45 in ids and 6 in ids and 5 not in ids, f"saem as mais velhas: {ids[:3]}…")


@teste
def aplicar_tarefas_com_o_mesmo_verbo_nao_sao_repetidas():
    """palavras() joga fora o que tem até 2 letras ("PR", "12", "db", "23"): "Revisar o PR #12" vira só {"revisar"},
    e parecidas() divide pelo MENOR conjunto, então qualquer tarefa do mesmo dono com "revisar" vira repetida."""
    cad = C.novo()
    res = aplicar(cad, {"tarefas_novas": [{"texto": "Revisar a seção de onboarding", "dono": "eu", "tipo": "pediram"},
                                          {"texto": "Revisar o PR #12", "dono": "eu", "tipo": "pediram"}]})
    igual([t["texto"] for t in res["novas"]], ["Revisar a seção de onboarding", "Revisar o PR #12"],
          "duas tarefas diferentes")
    cad = caderno(tarefa(1, "Rodar o db/23"))
    res = aplicar(cad, {"tarefas_novas": [{"texto": "Rodar o db/24", "dono": "eu", "tipo": "pediram"}]})
    igual([t["texto"] for t in res["novas"]], ["Rodar o db/24"], "db/24 não é o db/23")


@teste
def alterar_o_dono_reclassifica_o_tipo():
    """Tarefa 'pedi' (você espera do Rui) que o Claude passa para você continua 'pedi': aparece nas suas tarefas
    E em aguardando_de com quem='eu', e o caderno diz "T1 · eu · … (ele pediu…)"."""
    cad = caderno(tarefa(1, "Revisar o PR #12", dono="Rui Campos", tipo="pedi"))
    aplicar(cad, {"tarefas_alteradas": [{"id": 1, "dono": "eu"}]})
    v = C.visao(cad, K, ME, {})
    igual([x["quem"] for x in v["aguardando_de"]], [], "você não espera de você mesmo")
    certo(cad["tarefas"][0]["tipo"] in C.TIPOS_MEUS, f"tipo ficou {cad['tarefas'][0]['tipo']!r}")


@teste
def aplicar_anota_tarefa_entre_outras_pessoas():
    # o caso da thread da Nimbus: o Caio assume a entrega com prazo e pede algo à Lara
    nomes = {**NOMES, "caio moreira lima": ("Caio Moreira Lima", "U0CAI01"),
             "lara mendes": ("Lara Mendes", "U0LAR01")}
    cad = C.novo()
    igual(cad["regras"], 0, "caderno novo ainda não foi lido")
    C.aplicar(cad, {"tarefas_novas": [
        {"texto": "Entregar a migração da Nimbus para o portal novo", "dono": "Caio Moreira Lima", "tipo": "outros",
         "prazo": "2026-12-15", "bloqueante": False, "para": "Lara Mendes", "msg": None},
        {"texto": "Configurar o QA da Nimbus", "dono": "Lara", "tipo": "outros", "prazo": None,
         "bloqueante": False, "para": "Caio Moreira Lima", "msg": None}]}, {}, K, {}, ME, ME_NOME, nomes, AGORA)
    igual([(t["dono"], t["dono_id"], t["tipo"], t["prazo"]) for t in cad["tarefas"]],
          [("Caio Moreira Lima", "U0CAI01", "outros", "2026-12-15"), ("Lara Mendes", "U0LAR01", "outros", None)])
    igual(cad["regras"], C.REGRAS, "lido com as regras de agora")
    v = C.visao(cad, K, ME, {})
    igual([(x["quem_id"], x["para"]) for x in v["outros"]], [("U0CAI01", "Lara Mendes"), ("U0LAR01", "Caio Moreira Lima")])
    igual((v["tarefas"], v["aguardando_de"]), ([], []), "não vira tarefa sua nem 'esperando dos outros'")


# ---------------------------------------------------------------------------
# visao (o "analise" que a janela entende)
# ---------------------------------------------------------------------------
def _cad_visao():
    return caderno(
        tarefa(1, "Revisar a seção de onboarding", para="Rui Campos", prazo="2026-12-12T17:00", bloqueante=True,
               origem={"ts": "1.1"}),
        tarefa(2, "Mandar o link para a Ana", tipo="prometi", status="feita", feita_em=AGORA - 100),
        tarefa(3, "Recolocar os diagramas", dono="Bia Nunes", tipo="equipe"),
        tarefa(4, "Revisar o PR #12", dono="Rui Campos", tipo="pedi", prazo="2026-12-11"),
        tarefa(5, "Conferir o forecast", dono="Lucas", dono_id=ME, tipo="minha"),
        tarefa(6, "Rodar o db/23", tipo="equipe"),
        tarefa(7, "Subir o hotfix", dono="Bia Nunes", tipo="equipe", status="feita", feita_em=AGORA - 50),
        tarefa(8, "Atualizar as credenciais", status="feita", prova=None, feita_em=AGORA - 10),
        tarefa(9, "Mandar o relatório", dono="Ana Prado", tipo="pedi", status="feita"),
        assunto="Migração do GitBook",
        decisoes=[{"texto": f"d{i}", "data": "10/12", "ts": i} for i in range(1, 9)],
    )


@teste
def visao_so_as_minhas_abertas():
    v = C.visao(_cad_visao(), K, ME, {"titulo": "Migração", "tarefas": "velho", "permalink": "p"})
    igual([t["id"] for t in v["tarefas"]], [1, 5, 6], "suas e abertas")
    igual(v["tarefas"][0], {"id": 1, "texto": "Revisar a seção de onboarding", "prazo": "2026-12-12T17:00",
                            "bloqueante": True, "tipo": "pediram", "para": "Rui Campos", "origem": {"ts": "1.1"}})
    igual(v["tarefas"][2]["tipo"], "minha", "tipo que não é seu aparece como 'minha'")
    igual((v["titulo"], v["permalink"]), ("Migração", "p"), "o resto do base fica")


@teste
def texto_releitura_sem_assunto():
    # o assunto citava "Caio pediu à Lara para configurar o QA" e o Claude achava que a tarefa já existia
    cad = caderno(tarefa(1, "Entregar a migração", dono="Caio Moreira Lima", tipo="outros"),
                  assunto="Caio pediu à Lara para configurar o QA da Nimbus.")
    certo("Do que se trata" in C.texto(cad, K, {}, ME_NOME), "leitura comum mostra o assunto")
    t = C.texto(cad, K, {}, ME_NOME, sem_assunto=True)
    certo("Do que se trata" not in t and "T1 · Caio Moreira Lima · Entregar a migração" in t, t)


@teste
def visao_outros_abertas_de_outras_pessoas():
    v = C.visao(_cad_visao(), K, ME, {})
    igual([x["id"] for x in v["outros"]], [3], "a da Bia (nome antigo 'equipe'); a feita e as suas ficam fora")


@teste
def visao_pedi_vira_aguardando_de():
    cad = _cad_visao()
    v = C.visao(cad, K, ME, {})
    t4 = cad["tarefas"][3]
    igual(v["aguardando_de"], [{"id": 4, "quem": "Rui Campos", "quem_id": "U0RUI01", "o_que": "Revisar o PR #12",
                                "desde": t4["criada"], "prazo": "2026-12-11", "origem": None}])


@teste
def visao_feitas_com_prova_decisoes_e_assunto():
    v = C.visao(_cad_visao(), K, ME, {})
    igual([(x["id"], x["dono"]) for x in v["feitas"]], [(7, "Bia Nunes"), (2, "eu"), (9, "Ana Prado")],
          "só com prova, mais nova primeiro")
    igual(v["feitas"][0]["prova"]["texto"], "feito")
    igual([d["texto"] for d in v["decisoes"]], ["d3", "d4", "d5", "d6", "d7", "d8"], "as 6 últimas decisões")
    igual(v["assunto"], "Migração do GitBook")
    muitas = caderno(*[tarefa(i, f"t{i}", status="feita", feita_em=AGORA - i) for i in range(1, 12)])
    igual(len(C.visao(muitas, K, ME, {})["feitas"]), 8, "no máximo 8 feitas")


# ---------------------------------------------------------------------------
# migrar (conversa lida pelo Fio antigo)
# ---------------------------------------------------------------------------
def js_hash(s):
    return hashlib.md5(s.encode()).hexdigest()[:7]


@teste
def migrar_analise_antiga_vira_caderno_com_os_feitos():
    c = {"atualizado": AGORA - 500, "analise": {
        "resumo": "A Ana pediu o orçamento.",
        "tarefas": [{"texto": "Revisar a seção de onboarding", "prazo": "2026-12-12T17:00", "tipo": "pediram",
                     "bloqueante": True, "para": "Rui Campos"},
                    {"texto": "Mandar o orçamento", "prazo": None, "tipo": "prometi", "bloqueante": False, "para": None},
                    {"texto": "  ", "tipo": "minha"}],
        "aguardando_de": [{"quem": "Rui Campos", "o_que": "revisão do PR #12"}]}}
    feitos = {f"tar:{K}:{js_hash('Mandar o orçamento')}": 111,
              f"ag:{K}:{js_hash('Rui Campos|revisão do PR #12')}": 222}
    cad = C.migrar(c, K, feitos, js_hash, ME)
    igual(cad["assunto"], "A Ana pediu o orçamento.")
    igual([(t["id"], t["dono"], t["tipo"], t["texto"]) for t in cad["tarefas"]],
          [(1, "eu", "pediram", "Revisar a seção de onboarding"), (2, "eu", "prometi", "Mandar o orçamento"),
           (3, "Rui Campos", "pedi", "revisão do PR #12")])
    t1 = cad["tarefas"][0]
    igual((t1["dono_id"], t1["prazo"], t1["bloqueante"], t1["para"], t1["status"], t1["criada"]),
          (ME, "2026-12-12T17:00", True, "Rui Campos", "aberta", AGORA - 500))
    igual(cad["prox"], 4)
    igual((feitos.get(f"tar:{K}:t2"), feitos.get(f"ag:{K}:t3")), (111, 222), "marcações levadas para as chaves novas")
    certo(f"tar:{K}:t1" not in feitos, "a que não estava feita continua aberta")
    t = C.texto(cad, K, feitos, ME_NOME)
    certo(t.index("T1 · eu") < t.index("Tarefas já feitas") < t.index("T2 · eu") and "T3 · Rui Campos" in t,
          f"caderno migrado:\n{t}")


@teste
def migrar_sem_analise():
    igual(C.migrar({}, K, {}, js_hash, ME), None, "sem análise")
    igual(C.migrar({"analise": {"_erro": "tempo esgotado"}}, K, {}, js_hash, ME), None, "análise com erro")


# ---------------------------------------------------------------------------
# ritmo: quando o Claude lê (Bridge._ritmo é uma função pura do estado da conversa)
# ---------------------------------------------------------------------------
def _ritmo(msgs, pend, agora, lido=0, ch="C1", falhou=0):
    from fio.bridge import Bridge
    b = Bridge.__new__(Bridge)
    c = {"channel": ch, "mensagens": msgs, "pendentes": [msgs[i]["ts"] for i in pend],
         "lido_claude_em": lido, "falhou_em": falhou}
    return b._ritmo(c, agora)


def _m(t, eu=False, men=False):
    return {"ts": f"{t:.6f}", "eu": eu, "mencionaMe": men}


T0 = 1_800_000_000.0


@teste
def ritmo_conversa_calma_le():
    r = _ritmo([_m(T0)], [0], T0 + 200)
    igual((r["ler"], r["motivo"]), (True, "calma"))


@teste
def ritmo_acabou_de_mexer_espera():
    r = _ritmo([_m(T0)], [0], T0 + 60)
    igual(r["ler"], False)
    igual(round(r["ate"] - T0), 180, "lê quando completar 3 min de calma")


@teste
def ritmo_agitada_espera_e_teto_le():
    msgs = [_m(T0 + i * 15) for i in range(20)]
    igual(_ritmo(msgs, range(20), T0 + 330)["ler"], False, "20 mensagens em 5 min: espera")
    msgs = [_m(T0 - 21 * 60)] + msgs
    r = _ritmo(msgs, range(21), T0 + 330)
    igual((r["ler"], r["motivo"]), (True, "teto"), "a primeira tem 21 min: lê assim mesmo")


@teste
def ritmo_espaco_entre_leituras():
    r = _ritmo([_m(T0)], [0], T0 + 240, lido=T0 - 60)
    igual((r["ler"], r["motivo"]), (False, "espaco"))
    igual(round(r["ate"] - T0), 540, "10 min depois da última leitura")


def _marcacao(n, raiz=None):
    return dict(msg(n, texto="[Portal] @Lucas pode revisar?", user="U0RUI01", thread=raiz),
                channel="G1", channelName="Projeto", mencionaMe=True)


def _fila_grupo(topo, mencoes, minhas=(), seguidas=()):
    def ler(ch, th, oldest, limite):
        if not th:
            return topo
        return [m for m in mencoes if m["channel"] == ch and (m["thread_ts"] or m["ts"]) == th]
    recentes = [{"id": "G1", "tipo": "grupo", "label": "Projeto", "latest": topo[-1]["ts"]}]
    return PD.Varredura(ME, ler, {}, agora=AGORA).rodar(recentes, mencoes, minhas, set(seguidas))["voce"]


@teste
def fila_mesma_mensagem_no_grupo_e_nas_mencoes():
    a = _marcacao(1)
    x, = _fila_grupo([a, msg(2, de="Ana Prado")], [a])
    igual((x["tipo"], x["ultima_ts"], x["de"], x["n"]), ("mencao", a["ts"], "Rui Campos", 1))
    igual([m["ts"] for m in x["marcacoes"]], [a["ts"]])


@teste
def fila_nova_marcacao_na_thread():
    a = _marcacao(1)
    b = _marcacao(2, a["ts"])
    x, = _fila_grupo([a], [a, b])
    igual((x["thread_ts"], x["ultima_ts"]), (a["ts"], b["ts"]))
    igual([m["ts"] for m in x["marcacoes"]], [a["ts"], b["ts"]])
    x, = PD.Varredura(ME, lambda *_: None, {}, agora=AGORA).rodar([], [b, a, b], [], set())["voce"]
    igual([m["ts"] for m in x["marcacoes"]], [a["ts"], b["ts"]])


@teste
def fila_texto_igual_em_mensagens_distintas_e_pergunta_separada():
    a, b = _marcacao(1), _marcacao(3)
    outra = msg(2, de="Ana Prado", texto="Qual é o prazo?")
    itens = _fila_grupo([a, outra, b], [a, b, dict(a, channel="G2")])
    igual({(x["channel"], x["ultima_ts"]) for x in itens},
          {("G1", a["ts"]), ("G1", b["ts"]), ("G2", a["ts"]), ("G1", outra["ts"])})
    igual(next(x["n"] for x in itens if x["tipo"] == "grupo"), 1)


@teste
def fila_thread_respondida_ou_acompanhada_nao_volta_pelo_grupo():
    a = _marcacao(1)
    minha = dict(msg(2, thread=a["ts"], user=ME), channel="G1", eu=True)
    igual(_fila_grupo([a], [a], [minha]), [])
    igual(_fila_grupo([a], [a], seguidas=["G1:" + a["ts"]]), [])


@teste
def fila_guardada_respeita_resolucao_e_adiamento_da_duplicata():
    from fio.store import _unificar_grupos
    a = _marcacao(1)
    x, = _fila_grupo([a], [a])
    g = dict(x, tipo="grupo", key="aw:G1", n=5)
    d = {"pendencias": {"voce": [x, g]}, "feitos": {"ok:aw:G1:" + a["ts"]: AGORA},
         "adiados": {"aw:G1": {"ate": AGORA + 600, "n": 5}}, "rascunhos": {}}
    _unificar_grupos(d)
    igual(d["pendencias"]["voce"], [x])
    igual(d["feitos"]["ok:" + x["key"] + ":" + a["ts"]], AGORA)
    igual(d["adiados"], {x["key"]: {"ate": AGORA + 600, "n": 1}})


def _estado_local():
    """Mantenha todas as escritas dos testes longe do perfil do Fio."""
    from contextlib import ExitStack
    from tempfile import TemporaryDirectory
    from unittest.mock import patch
    from fio import store
    ctx = ExitStack()
    pasta = ctx.enter_context(TemporaryDirectory())
    ctx.enter_context(patch.object(store, "DATA_DIR", pasta))
    ctx.enter_context(patch.object(store, "STATE_FILE", os.path.join(pasta, "state.json")))
    return ctx


@teste
def planejamento_persiste_sem_conversa_e_foco_expira():
    from fio.store import Store
    with _estado_local():
        s = Store()
        igual(s.config()["expediente"], None)
        s.set_config({"aparencia": "grafite", "fuso_extra": "Europe/Lisbon", "expediente": [22, 6]})
        k = s.planejar({"action": "tarefa_salvar", "texto": "  Revisar entrega  ", "passo": "Conferir anexos",
                        "prazo": "2026-12-24", "prioridade": True})
        s = Store()
        t = s.snapshot()["pessoais"][k]
        igual((t["texto"], t["passo"], t["origem"]), ("Revisar entrega", "Conferir anexos", None))
        igual(s.snapshot()["dia"]["prioridades"], [k])
        igual(s.config()["expediente"], [22, 6])
        igual(s.config()["fuso_extra"], "Europe/Lisbon")
        s.set_config({"expediente": None})
        s.data["dia"]["data"] = "ontem"
        s.save()
        dados = Store().snapshot()
        igual(dados["config"]["expediente"], None)
        igual(dados["dia"].get("prioridades", []), [])
        igual(dados["pessoais"][k]["prazo"], "2026-12-24")


@teste
def pessoal_origem_imutavel_sem_duplicar():
    from fio.store import Store
    with _estado_local():
        s = Store()
        origem = {"channel": "G1", "ts": "1783509000.123456", "thread_ts": "1783509000.123450", "de": "Ana"}
        pedido = {"action": "tarefa_salvar", "texto": "Conferir os valores", "origem": origem}
        k = s.planejar(pedido)
        for invalido in (pedido, dict(pedido, origem=None, texto="  "), dict(pedido, origem=None, prazo="2026-02-29"),
                         dict(pedido, origem=None, prazo="2026-02-05T28:70"), dict(pedido, origem={"channel": "G1"})):
            try:
                s.planejar(invalido)
                raise AssertionError("deveria recusar")
            except ValueError:
                pass
        igual(len(s.data["pessoais"]), 1)
        outro = s.planejar(dict(pedido, origem=dict(origem, channel="G2")))
        s.planejar(dict(pedido, key=k, origem=None, texto="Entregar planilha"))
        igual(s.data["pessoais"][k]["origem"]["thread_ts"], origem["thread_ts"])
        igual(s.data["seguidas"], {})
        s.adiar(k, AGORA + 100)
        s.dispensar(k, titulo="Planilha")
        s.planejar({"action": "tarefa_excluir", "key": k})
        dados = Store().snapshot()
        igual(list(dados["pessoais"]), [outro])
        igual((dados["feitos"], dados["adiados"], dados["dia"]["resolvidas"]), ({}, {}, []))


@teste
def planejamento_falha_de_disco_preserva_tarefa():
    from fio.store import Store
    from unittest.mock import patch
    with _estado_local():
        s = Store()
        k = s.planejar({"action": "tarefa_salvar", "texto": "Primeira versão", "prioridade": True})
        antes = s.snapshot()
        with patch.object(s, "save", side_effect=OSError):
            try:
                s.planejar({"action": "tarefa_excluir", "key": k})
                raise AssertionError("deveria recusar")
            except OSError:
                pass
        igual(s.snapshot(), antes)
        igual(Store().snapshot(), antes)


@teste
def lembrete_pessoal_sem_slack_respeita_conclusao_adiamento_e_edicao():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store = Store()
        b._notificar = Mock()
        agora = dt.datetime.now()
        prazo = lambda m: (agora + dt.timedelta(minutes=m)).isoformat(timespec="minutes")
        t = {"action": "tarefa_salvar", "prazo": prazo(20), "texto": "Ligar"}
        k = b.store.planejar(t)
        b.store.adiar(k, agora.timestamp()+300)
        b._lembretes(so_pessoais=True)
        b.store.adiar(k, None)
        b.store.dispensar(k)
        b._lembretes(so_pessoais=True)
        igual(b._notificar.call_count, 0)
        b.store.dispensar(k, desfazer=True)
        b._lembretes(so_pessoais=True)
        b._lembretes()
        igual(b._notificar.call_count, 1)
        b.store.planejar(dict(t, key=k, prazo=prazo(25)))
        b._lembretes()
        igual(b._notificar.call_count, 2)


@teste
def agenda_no_pacote_windows_funciona_sem_arquivo_py():
    import os
    from fio import calendario
    from unittest.mock import patch
    with patch.dict(os.environ, {"FIO_AGENDA_FALSA": "0"}), patch.object(calendario.sys, "platform", "win32"), \
            patch.object(calendario.os.path, "exists", return_value=False), \
            patch.object(calendario, "_tem_thunderbird", return_value=True):
        certo(calendario.disponivel(), "pacote tem o leitor embutido")


@teste
def promessas_de_outras_threads_continuam_visiveis_e_avisam_uma_vez():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store, b._notificar = Store(), Mock()
        prazo = (dt.datetime.now() + dt.timedelta(minutes=15)).isoformat(timespec="minutes")
        raiz = {"key": "pr:C1:10", "channel": "C1", "ts": "10", "texto": "Entregar o relatório", "prazo": prazo}
        outra = dict(raiz, key="pr:C1:25", ts="25", thread_ts="20", texto="Conferir o orçamento")
        b.store.set_pendencias({"promessas": [raiz, outra]})
        b.store.seguir("C1", "#geral", "10")
        igual(b.store.snapshot()["pendencias"]["promessas"], [raiz, outra])
        b.store.data["seguidas"]["C1:10"]["analise"] = {
            "tarefas": [{"tipo": "prometi", "id": 1, "texto": raiz["texto"], "prazo": prazo, "origem": {"ts": "10"}}]}
        igual(b.store.snapshot()["pendencias"]["promessas"], [outra])
        igual(b.store.data["pendencias"]["promessas"], [raiz, outra])
        b._lembretes()
        b._lembretes()
        igual(b._notificar.call_count, 2)
        igual({a.args[1].split(" · ")[0] for a in b._notificar.call_args_list}, {raiz["texto"], outra["texto"]})


@teste
def calendario_indisponivel_nao_significa_agenda_vazia():
    from fio import calendario
    from fio.store import Store
    from unittest.mock import patch
    with _estado_local(), patch.object(calendario, "disponivel") as disponibilidade, patch.object(calendario, "_ler") as ler:
        disponibilidade.return_value = False
        igual(calendario.consultar_hoje(), ("ausente", []))
        ler.assert_not_called()
        disponibilidade.return_value = True
        ler.side_effect = [TimeoutError(), {"ok": False}, {"ok": True}, {"ok": True, "events": []}]
        for _ in range(3):
            igual(calendario.consultar_hoje(), ("erro", []))
        igual(calendario.consultar_hoje(), ("ok", []))
        ler.side_effect = [{"ok": True, "calendars": [{"offline": False}], "events": []},
                           {"ok": True, "calendars": [{"offline": True}], "events": []}]
        igual(calendario.consultar_hoje(), ("ausente", []))
        igual(calendario.consultar_hoje(), ("ok", []))
        s = Store()
        s.set_reunioes([{"titulo": "Revisão"}])
        confirmada = s.data["agenda"]["atualizada"]
        s.set_reunioes([], "erro")
        igual(s.data["agenda"], {"estado": "erro", "atualizada": confirmada})
        igual(s.data["reunioes"], [{"titulo": "Revisão"}])
        s.set_reunioes([], "ausente")
        igual(s.data["reunioes"], [])
        igual(s.data["agenda"]["atualizada"], None)


@teste
def calendario_respeita_intersecao_com_o_dia_local():
    from fio import calendario
    from unittest.mock import patch
    hoje = dt.date.today()
    inicio = dt.datetime.combine(hoje, dt.time())
    fim = inicio + dt.timedelta(days=1)
    ms = lambda d: int(d.timestamp() * 1000)
    eventos = [
        {"title": "virada", "start": ms(inicio)-600000, "end": ms(inicio)+900000},
        {"title": "acabou", "start": ms(inicio)-600000, "end": ms(inicio)},
        {"title": "amanhã", "start": ms(fim), "end": ms(fim)+600000},
        {"title": "sai amanhã", "start": ms(fim)-600000, "end": ms(fim)+600000},
        {"title": "viagem", "allDay": True, "startDate": str(hoje-dt.timedelta(days=1)), "endDate": str(fim.date())},
        {"title": "passou", "allDay": True, "startDate": str(hoje-dt.timedelta(days=1)), "endDate": str(hoje)},
    ]
    with patch.object(calendario, "disponivel", return_value=True), patch.object(calendario, "_ler", return_value={"ok": True, "events": eventos}):
        lista = calendario.reunioes_hoje()
    igual([r["titulo"] for r in lista], ["viagem", "virada", "sai amanhã"])
    igual(ms(dt.datetime.fromisoformat(lista[1]["inicio_iso"])), eventos[0]["start"])
    certo(dt.datetime.fromisoformat(lista[1]["inicio_iso"]).tzinfo is not None, "preserva deslocamento do fuso")


@teste
def lembrete_nao_confunde_falha_na_conversa_com_falta_de_resposta():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock, patch
    with _estado_local(), patch("fio.extras.time.time") as agora:
        b = Bridge.__new__(Bridge)
        b.store, b.on_change, b._notificar = Store(), Mock(), Mock()
        b._me = {"userId": ME}
        agora.return_value = AGORA
        b.cobrar("D1", "10.0", None, AGORA - 1, "Tudo certo?")
        b._call = Mock(side_effect=[{"ok": True, "messages": []}, {"ok": False}] * 5)
        for i in range(5):
            agora.return_value = AGORA + i * 61
            b._ver_cobrancas()
            igual(b._notificar.call_count, 1 if i == 4 else 0)
        certo(b.store.data["cobrar"]["D1:10.0"]["inconclusivo"], "lida só a thread da DM")
        igual(b._notificar.call_args.args[0], "Confira se responderam")
        b._ver_cobrancas()
        igual(b._notificar.call_count, 1)


@teste
def lembrete_trocado_durante_a_leitura_nao_e_perdido():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock, patch
    with _estado_local(), patch("fio.extras.time.time", return_value=AGORA):
        b = Bridge.__new__(Bridge)
        b.store, b.on_change, b._notificar = Store(), Mock(), Mock()
        b._me = {"userId": ME}
        b.cobrar("C1", "10", None, AGORA - 1, "Pergunta")
        def remarcar(*args, **kwargs):
            b.cobrar("C1", "10", None, AGORA + 600, "Pergunta")
            return {"ok": True, "messages": []}
        b._call = remarcar
        b._ver_cobrancas()
        igual(b._notificar.call_count, 0)
        igual(Store().data["cobrar"]["C1:10"]["ate"], AGORA + 600)


@teste
def rascunho_resiste_a_uma_sugestao_e_confirmacao_antigas():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock, patch
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store = Store()
        b._marcar, b.on_change, b.pedir_pendencias = Mock(), Mock(), Mock()
        b._msgs_para_claude, b._rotulo_chat, b._nome = Mock(return_value=[]), Mock(), Mock()
        key = "t:G1:100.000001"
        b.store.set_rascunho_item(key, "Texto inicial", revisao="1")
        b.store.set_rascunho_item(key, "Outra ideia para @Rui", revisao="2", mencoes={"Rui": "U2", "Ana": "U1"})
        with patch("fio.chat.claude.reescrever", return_value={"texto": "Resultado demorado"}):
            b.rascunhar_chat("G1", "100.000001", "Encurtar", "Texto inicial", revisao="1")
        b._depois_de_responder("G1", "100.000001", revisao="1")
        r = Store().data["rascunhos"][key]
        igual((r["texto"], r["revisao"], r["mencoes"]), ("Outra ideia para @Rui", "2", {"Rui": "U2"}))
        b._depois_de_responder("G1", "100.000001", revisao="2")
        igual(Store().data["rascunhos"], {})


@teste
def falha_ao_gravar_ou_ao_limpar_rascunho_nao_repete_envio():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock, patch
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store = Store()
        b._marcar, b.on_change, b.pedir_pendencias = Mock(), Mock(), Mock()
        b._slack, b._call = Mock(return_value=True), Mock(return_value={"ok": True})
        b.store.set_rascunho_item("c:G1", "Texto inicial", revisao="1")
        with patch.object(b.store, "save", side_effect=OSError):
            try:
                b.store.set_rascunho_item("c:G1", "Editado", revisao="2")
                raise AssertionError("erro no disco deveria ser informado")
            except OSError:
                pass
            igual(b.store.data["rascunhos"]["c:G1"]["texto"], "Texto inicial")
            with patch("fio.chat.threading.Thread"):
                r = b.enviar_chat("G1", None, "Texto inicial", [], revisao="1")
            certo(r["ok"] and r.get("aviso_local"), "envio feito não deve oferecer tentar enviar novamente")
            igual(b._call.call_count, 1)


@teste
def leitura_atrasada_preserva_a_mensagem_mais_nova():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store, b.on_change = Store(), Mock()
        b._slack = Mock(return_value=True)
        b._call = Mock(return_value={"ok": True})
        conversa = {"id": "D1", "unread": True, "mentions": 1, "latest": "21.005"}
        b.store.set_recentes([conversa])
        b.marcar_lida("D1", "21.001")
        igual((conversa["unread"], conversa["mentions"]), (True, 1))
        b.marcar_lida("D1", "21.005")
        igual((conversa["unread"], conversa["mentions"]), (False, 0))


@teste
def pergunta_e_resposta_nao_misturam_threads():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store = Store()
        b.on_change, b.pedir_pendencias = Mock(), Mock()
        a = {"key": "aw:G1:10", "tipo": "mencao", "channel": "G1", "root": "10", "thread_ts": "10", "texto": "Primeira"}
        b2 = dict(a, key="aw:G1:20", root="20", thread_ts="20", texto="Segunda")
        b.store.set_pendencias({"voce": [a, b2]})
        igual(b._pergunta_aberta("G1", None), None)
        igual(b._pergunta_aberta("G1", "20"), "Segunda")
        igual(b._pergunta_aberta("G2", "10"), None)
        b._depois_de_responder("G1", None)
        igual(b.store.data["pendencias"]["voce"], [a, b2])
        b._depois_de_responder("G1", "20")
        igual(b.store.data["pendencias"]["voce"], [a])


@teste
def lista_antiga_nao_desfaz_cancelamento_nem_apaga_agendamento():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock, patch
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store, b.on_change = Store(), Mock()
        b._slack = Mock(return_value=True)
        b._call = Mock(return_value={"ok": True, "id": "AG1"})
        instante = dt.datetime.now().timestamp()+3600
        antes = b.store.data["agendadas"]
        b.agendar("G1", "19", "Oi <@U2>", instante, exibicao="Oi @Ana")
        igual(b._call.call_count, 1)
        igual(b.store.sincronizar_agendadas(antes, []), False)
        estado = b.store.data["agendadas"]
        igual(estado["itens"][0]["thread_ts"], "19")
        igual(Store().data["agendadas"]["itens"][0]["text"], "Oi @Ana")
        b.desagendar("G1", "AG1")
        igual(b.store.sincronizar_agendadas(estado, estado["itens"]), False)
        igual(Store().data["agendadas"]["itens"], [])
        with patch.object(b.store, "save", side_effect=OSError):
            r = b.agendar("G1", None, "Teste", instante)
            certo(r["ok"] and r.get("aviso_local"), "informa a falha local e preserva o sucesso do agendamento")
            igual(len(b.store.data["agendadas"]["itens"]), 1)
            r = b.desagendar("G1", "AG1")
            certo(r["ok"] and r.get("aviso_local"), "o cancelamento foi confirmado")
            igual(b.store.data["agendadas"]["itens"], [])


@teste
def resposta_ou_agendamento_afetam_so_o_destino_original():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock
    with _estado_local():
        b = Bridge.__new__(Bridge)
        b.store = Store()
        b.on_change, b.pedir_pendencias, b.agendadas = Mock(), Mock(), Mock()
        b._slack, b._call = Mock(return_value=True), Mock(return_value={"ok": True})
        a = {"key": "aw:G1", "tipo": "grupo", "channel": "G1", "ultima_ts": "20.111"}
        th = {"key": "aw:G1:30.222", "tipo": "mencao", "channel": "G1", "ultima_ts": "32.555", "root": "30.222"}
        b.store.set_pendencias({"voce": [a, th]})
        b.store.adiar(a["key"], AGORA+3600, n=1)
        b.store.set_rascunho_item("c:G1", "Geral", revisao="1")
        b.store.set_rascunho_item("t:G1:30.222", "Resposta", revisao="2")
        b._depois_de_responder("G1", "30.222", revisao="2")
        igual(b.store.data["pendencias"]["voce"], [a])
        igual(list(b.store.data["adiados"]), [a["key"]])
        igual(list(b.store.data["rascunhos"]), ["c:G1"])
        quando = dt.datetime.now().timestamp()+600
        b.agendar("G1", None, "Geral antigo", quando, revisao="0")
        igual(list(b.store.data["rascunhos"]), ["c:G1"])
        b.agendar("G1", None, "Geral", quando, revisao="1")
        igual(Store().data["rascunhos"], {})
        igual(b.store.data["pendencias"]["voce"], [a])


@teste
def adiamento_reabre_na_segunda_marcacao_da_mesma_pessoa():
    from fio.store import Store
    with _estado_local():
        s = Store()
        pedido = {"key": "aw:G1:100", "ultima_ts": "100.000001", "n": 1}
        s.set_pendencias({"voce": [pedido]})
        s.adiar(pedido["key"], AGORA+3600, n=1)
        igual(s.data["adiados"][pedido["key"]]["ts"], pedido["ultima_ts"])
        s.set_pendencias({"voce": [pedido]})
        igual(len(s.data["adiados"]), 1)
        nova = dict(pedido, ultima_ts="100.000002")
        s.set_pendencias({"voce": [nova]})
        igual(Store().data["adiados"], {})
        try:
            s.adiar(pedido["key"], AGORA+3600, n=1, ts=pedido["ultima_ts"])
            raise AssertionError("só a cobrança anterior foi vista")
        except ValueError:
            pass
        s.adiar(nova["key"], AGORA+3600, n=1)
        s.dispensar("ok:" + nova["key"] + ":" + nova["ultima_ts"])
        igual(s.data["adiados"], {})
        s.adiar(nova["key"], AGORA+3600, n=1)
        s.tirar_pendencia(nova["key"])
        igual(s.data["adiados"], {})


@teste
def adiar_o_dia_salva_uma_vez_e_reverte_se_falhar():
    from fio.store import Store
    from unittest.mock import patch
    with _estado_local():
        s = Store()
        itens = [{"key": "tar:C1:t" + str(i), "ate": AGORA+60, "titulo": "Tarefa"} for i in range(15)]
        with patch.object(s, "save", wraps=s.save) as gravar:
            s.adiar_varios(itens)
            igual(gravar.call_count, 1)
        dados = Store().data["adiados"]
        igual(len(dados), len(itens))
        desfazer = [dict(i, ate=None) for i in itens]
        with patch.object(s, "save", return_value=False):
            for fn in [lambda: s.adiar_varios(desfazer), lambda: s.dispensar(itens[0]["key"])]:
                try:
                    fn()
                    raise AssertionError("deveria recusar")
                except OSError:
                    pass
                igual(s.data["adiados"], dados)
                igual(s.data["feitos"], {})
        s.adiar_varios(desfazer)
        igual(Store().data["adiados"], {})


@teste
def retorno_no_mesmo_instante_do_aviso_de_prazo_nao_repete():
    from fio.store import Store
    from fio.bridge import Bridge
    from unittest.mock import Mock, patch
    with _estado_local(), patch("fio.bridge.time.time", return_value=AGORA):
        b = Bridge.__new__(Bridge)
        b.store = Store()
        b._notificar = Mock()
        prazo = dt.datetime.fromtimestamp(AGORA + 1800).isoformat(timespec="minutes")
        k = b.store.planejar({"action": "tarefa_salvar", "prazo": prazo, "texto": "Revisar"})
        b.store.adiar(k, AGORA - 1, "Revisar")
        b._lembretes(so_pessoais=True)
        b._lembretes()
        igual(b._notificar.call_count, 1)
        igual(b._notificar.call_args.args[2], "promessa")


@teste
def agenda_vira_a_meia_noite_mesmo_sem_slack():
    from fio.bridge import Bridge
    from fio.store import Store
    from unittest.mock import Mock, patch
    with _estado_local(), patch("fio.bridge.calendario.consultar_hoje") as ler, patch("fio.bridge.time.time") as relogio:
        b = Bridge.__new__(Bridge)
        b.store = Store()
        b._garantir_agente = Mock(return_value=False)
        b.on_change = Mock()
        ler.side_effect = [("ok", [{"titulo": "Primeiro dia"}]), ("ok", [{"titulo": "Segundo dia"}])]
        meia_noite = dt.datetime(2026, 7, 8).timestamp()
        relogio.return_value = meia_noite - 40
        b._ciclo()
        relogio.return_value = meia_noite - 10
        b._ciclo()
        igual(ler.call_count, 1)
        igual(b.store.data["reunioes"][0]["titulo"], "Primeiro dia")
        relogio.return_value = meia_noite + 5
        b._ciclo()
        igual(ler.call_count, 2)
        igual(b.store.data["reunioes"][0]["titulo"], "Segundo dia")
        igual(b.store.data["slack_ok"], False)


@teste
def lembrete_no_sino_so_confirma_horario_futuro_aceito():
    from unittest.mock import patch
    from fio.nucleo import Nucleo

    nucleo = Nucleo()
    with patch("fio.nucleo.subprocess.run") as executar:
        for invalido in (None, "ontem", "2000-01-01T14:20"):
            igual(nucleo._lembrar("Escrever", invalido)["ok"], False)
        executar.assert_not_called()
        amanha = (dt.date.today() + dt.timedelta(days=1)).isoformat()
        igual(nucleo._lembrar("Escrever", amanha + "T08:30"), {"acao": "lembrar", "ok": True})
        igual(executar.call_args.args[0], ["lembrete", "add", amanha, "08:30", "Escrever"])
        certo(executar.call_args.kwargs["check"], "o comando precisa confirmar o lembrete")
        executar.side_effect = OSError()
        igual(nucleo._lembrar("Escrever", amanha + "T08:30")["ok"], False)


@teste
def contraste_dos_temas_de_leitura():
    from fio.tema import CLARO, GRAFITE, PADRAO
    def luminancia(cor):
        v = [int(cor[i:i+2], 16)/255 for i in (1, 3, 5)]
        return sum(p*(n/12.92 if n<=0.04045 else ((n+0.055)/1.055)**2.4) for n,p in zip(v,(.2126,.7152,.0722)))
    for t in (CLARO, GRAFITE, PADRAO):
        for base in ("bg","bar","elevated","sel"):
            for nome in ("fg","muted","ok","warn","err","accent"):
                a,b = sorted([luminancia(t[base]),luminancia(t[nome])])
                certo((b+.05)/(a+.05)>=4.5, f"contraste de {nome} com {base}")


@teste
def ritmo_dm_e_mencao_sao_urgentes():
    igual(_ritmo([_m(T0)], [0], T0 + 70, lido=T0 - 200, ch="D1")["motivo"], "urgente", "DM")
    igual(_ritmo([_m(T0, men=True)], [0], T0 + 70, lido=T0 - 200)["motivo"], "urgente", "menção")
    igual(_ritmo([_m(T0)], [0], T0 + 70, lido=T0 - 200)["ler"], False, "canal sem menção espera")


@teste
def ritmo_dm_lenta_nao_le_mensagem_por_mensagem():
    r = _ritmo([_m(T0)], [0], T0 + 70, lido=T0 - 30, ch="D1")
    igual(r["ler"], False, "leu há 100 s: espera")
    igual(round(r["ate"] - T0), 150, "3 min depois da última leitura")


def _ritmo_falhas(falhas, falhou, agora):
    from fio.bridge import Bridge
    b = Bridge.__new__(Bridge)
    c = {"channel": "C1", "mensagens": [_m(T0)], "pendentes": [_m(T0)["ts"]], "lido_claude_em": 0,
         "falhou_em": falhou, "falhas": falhas}
    return b._ritmo(c, agora)


@teste
def ritmo_falhas_seguidas_esperam_mais_e_param():
    igual(_ritmo_falhas(1, T0 + 2000, T0 + 2000 + 301)["ler"], True, "1 falha: 5 min")
    igual(_ritmo_falhas(2, T0 + 2000, T0 + 2000 + 301)["ler"], False, "2 falhas: 10 min")
    igual(_ritmo_falhas(2, T0 + 2000, T0 + 2000 + 601)["ler"], True, "2 falhas: passou 10 min")
    igual(_ritmo_falhas(3, T0 + 2000, T0 + 90000)["motivo"], "parou", "3 falhas: só pelo clique")


@teste
def aplicar_ignora_resposta_fora_do_formato():
    cad = caderno(tarefa(1, "Rodar a migração do banco"))
    res = aplicar(cad, {"tarefas_concluidas": [3, "x"], "tarefas_novas": ["solta"], "decisoes_novas": [None],
                        "tarefas_alteradas": [{"id": 1, "dono": 7}]})
    igual((res["novas"], res["concluidas"]), ([], []))


@teste
def seu_nome_completo_e_voce():
    nomes = {"lucas lomiento": ("Lucas Lomiento", ME), "bia nunes": ("Bia Nunes", "U0BIA01")}
    igual(C.resolver_dono("Lucas Lomiento", nomes, ME, "Lucas"), ("eu", ME))
    igual(C.resolver_dono("lucas", nomes, ME, "Lucas"), ("eu", ME))
    igual(C.resolver_dono("Bia", nomes, ME, "Lucas"), ("Bia Nunes", "U0BIA01"))


@teste
def tarefa_parada_ha_30_dias_sai():
    velha = tarefa(1, "Conferir o forecast de novembro", criada=AGORA - 31 * 86400, visto=AGORA - 31 * 86400)
    cad = caderno(velha, tarefa(2, "Revisar o PR #12"))
    res = aplicar(cad, {})
    igual(([t["id"] for t in cad["tarefas"]], res["paradas"]), ([2], 1))


@teste
def ritmo_suas_mensagens_nao_disparam():
    r = _ritmo([_m(T0, eu=True)], [0], T0 + 5000)
    igual((r["ler"], r["n"]), (False, 0))


@teste
def ritmo_depois_de_falhar_espera_5_min():
    r = _ritmo([_m(T0)], [0], T0 + 2000, falhou=T0 + 1900)
    igual((r["ler"], r["motivo"]), (False, "falhou"))
    igual(_ritmo([_m(T0)], [0], T0 + 2000, falhou=T0 + 1600)["ler"], True, "passaram 5 min")


# ---------------------------------------------------------------------------
# promessas sem o Claude (pendencias.py): a busca do modo líder e o "Você prometeu"
# ---------------------------------------------------------------------------
QUI = dt.datetime(2026, 12, 10, 20, 46).timestamp()   # quinta à noite


def _prom(txt, agora=None):
    return PD.promessas([{"ts": str(QUI), "text": txt, "channel": "C1"}], agora or QUI + 3600)


@teste
def promessa_em_ingles_no_meio_de_um_pedido():
    r = _prom("Hi @Lara Mendes ! We can deliver the migration by Tuesday, December 15.\n\nOne more thing: "
              "I still can't see the GitHub repo. Could you add `CaioMoreiraLima` to the org or repo?")
    igual([(x["prazo"], x["texto"]) for x in r], [("2026-12-15", "We can deliver the migration by Tuesday, December 15.")])


@teste
def promessa_datas_escritas():
    casos = {"entregamos dia 15": "2026-12-15", "I can review it 12/15": "2026-12-15",
             "Vamos entregar até 18/12": "2026-12-18", "te mando até 20 de dezembro": "2026-12-20",
             "I'll send it on Dec 14th": "2026-12-14", "Vou mandar o relatório. Até sexta.": "2026-12-11"}
    for txt, esperado in casos.items():
        igual([x["prazo"] for x in _prom(txt)], [esperado], txt)


@teste
def promessa_nao_confunde():
    for txt in ("Could you check it by Friday?", "we'll carry out 3 tests", "a gente fecha 24/7 isso",
                "Can you send it by Dec 18?", "o build 1.12 saiu"):
        igual(_prom(txt), [], txt)


@teste
def promessa_fica_ate_o_prazo():
    velha = {"key": "pr:C1:1", "texto": "We can deliver by Tuesday", "prazo": "2026-12-15", "ts": str(QUI)}
    sexta = QUI + 86400
    igual([p["key"] for p in PD.juntar_promessas([velha], [], sexta)], ["pr:C1:1"], "saiu da busca, prazo pela frente")
    igual(PD.juntar_promessas([velha], [], dt.datetime(2026, 12, 18, 9).timestamp()), [], "prazo passou há mais de 2 dias")
    nova = {**velha, "texto": "outra frase"}
    igual(PD.juntar_promessas([velha], [nova], sexta), [nova], "a busca ainda acha: fica a nova")


@teste
def promessa_nao_le_mensagem_compartilhada():
    # você compartilhou um post seu de outro canal: o Slack resume como "[data hora] autor: texto"
    comp = ("[December 9th, 2026 6:08 PM] bia: [Projeto] @channel\nI'm building a tool that will help you "
            "follow up on unanswered messages. I'll send the beta tomorrow.")
    igual(_prom(comp), [], "só a mensagem compartilhada")
    igual([x["texto"] for x in _prom("Vou mandar a versão nova até sexta 17h.\n" + comp)],
          ["Vou mandar a versão nova até sexta 17h."], "o seu comentário vale, a compartilhada não")
    igual(_prom("[9 de dezembro de 2026 18:08] bia: te mando amanhã às 10h"), [], "compartilhada em português")
    igual(_prom("> te mando amanhã às 10h\nvalendo"), [], "linha citada")
    igual(_prom("I'll send it by December 9"), [], "prazo antes da própria mensagem")
    # guardada antes da regra: sai na próxima rodada
    velha = {"key": "pr:C1:1", "texto": comp[:160], "mensagem": comp, "prazo": "2026-12-09T18:08", "ts": str(QUI)}
    igual(PD.juntar_promessas([velha], [], QUI + 3600), [], "a errada guardada sai")
    boa = {"key": "pr:C1:2", "texto": "te mando amanhã", "mensagem": "te mando amanhã", "prazo": "2026-12-11",
           "ts": str(QUI)}
    igual(PD.juntar_promessas([boa], [], QUI + 3600, relidas=[{"channel": "C1", "ts": "2"}]), [],
          "relida e deixou de ser promessa: sai")


# ---- atualização a partir de uma pasta (fio/atualizacao.py) ------------------------------------------------------
def _pasta_instaladores(arquivos: dict) -> str:
    import atexit
    import shutil
    import tempfile
    d = tempfile.mkdtemp(prefix="fio-unidade-")
    atexit.register(shutil.rmtree, d, True)
    for nome, conteudo in arquivos.items():
        with open(os.path.join(d, nome), "wb") as f:
            f.write(conteudo)
    return d


@teste
def atualizacao_versoes_e_nomes():
    from fio import atualizacao as A
    igual(A.versao("0.1.10"), (0, 1, 10))
    certo(A.versao("0.1.10") > A.versao("0.1.9"), "0.1.10 é mais nova que 0.1.9")
    igual(A.versao("0.1"), None)
    igual(A.versao_do_instalador("Fio-0.2.3-setup.exe"), (0, 2, 3))
    igual(A.versao_do_instalador("fio-0.2.3-SETUP.EXE"), (0, 2, 3), "maiúsculas tanto faz, como no Windows")
    igual(A.versao_do_instalador("Fio-0.2.3-setup.exe.sha256"), None)
    igual(A.versao_do_instalador("fio-0.2.3-linux.tar.gz"), None)
    h = "ab" * 32
    igual(A.ler_sha256(f"{h.upper()}  Fio-0.2.3-setup.exe\r\n"), h, "formato do sha256sum (o do montar.ps1), em minúsculas")
    igual(A.ler_sha256("nada"), None)


@teste
def atualizacao_oferece_so_a_mais_nova_conferida():
    from fio import atualizacao as A
    bom, ruim = b"instalador 0.1.3", b"instalador 0.1.4"
    d = _pasta_instaladores({
        "Fio-0.1.2-setup.exe": b"velho",
        "Fio-0.1.3-setup.exe": bom,
        "Fio-0.1.3-setup.exe.sha256": (hashlib.sha256(bom).hexdigest() + "  Fio-0.1.3-setup.exe\n").encode(),
    })
    r = A.procurar(d, (0, 1, 2))
    igual((r["estado"], r.get("versao")), ("nova", "0.1.3"))
    igual(A.procurar(d, (0, 1, 3))["estado"], "em_dia", "a mesma versão não é atualização")
    # a mais nova sem .sha256 (ou com outro hash) não é oferecida
    with open(os.path.join(d, "Fio-0.1.4-setup.exe"), "wb") as f:
        f.write(ruim)
    igual(A.procurar(d, (0, 1, 2))["estado"], "nao_confere", "sem .sha256")
    with open(os.path.join(d, "Fio-0.1.4-setup.exe.sha256"), "w") as f:
        f.write("0" * 64 + "  Fio-0.1.4-setup.exe\n")
    igual(A.procurar(d, (0, 1, 2))["estado"], "nao_confere", "hash diferente")
    igual(A.procurar(_pasta_instaladores({}), (0, 1, 0))["estado"], "vazia")
    igual(A.procurar(os.path.join(d, "nao-existe"), (0, 1, 0))["estado"], "erro")
    igual(A.procurar(None, (0, 1, 0))["estado"], "sem_pasta")


@teste
def claude_do_npm_roda_o_programa_e_nao_o_cmd():
    # o claude.cmd do npm passaria o texto das conversas pelo cmd.exe: o Fio acha o programa que ele chama
    from fio import sistema as S
    d = _pasta_instaladores({
        "claude.cmd": b'@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\n'
                      b'CALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n'})
    exe = os.path.join(d, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe")
    os.makedirs(os.path.dirname(exe))
    open(exe, "wb").close()
    igual(S._alvo_do_cmd(os.path.join(d, "claude.cmd")), [exe])


def main() -> int:
    falhas = 0
    for f in TESTES:
        try:
            f()
            print(f"ok      {f.__name__}")
        except Exception as e:
            falhas += 1
            quadros = traceback.extract_tb(e.__traceback__)
            onde = next((q for q in reversed(quadros) if q.name == f.__name__), quadros[-1])
            print(f"FALHOU  {f.__name__}: {type(e).__name__}: {e} (linha {onde.lineno})")
    print(f"\n{len(TESTES) - falhas}/{len(TESTES)} passaram" + (f", {falhas} falha(s)" if falhas else ""))
    return 1 if falhas else 0


if __name__ == "__main__":
    sys.exit(main())
