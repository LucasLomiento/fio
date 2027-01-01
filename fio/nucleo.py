"""O miolo do Fio, igual no Linux e no Windows: recebe as mensagens da página, chama a ponte com o Slack
e devolve o estado para a tela. A janela (GTK no Linux, fio/app.py; WebView2 no Windows, fio/janela_win.py)
só precisa dar quatro coisas: _na_ui (rodar na thread da janela), _depois (rodar daqui a N ms),
_rodar_js (mandar JavaScript para a página) e _apresentar (trazer a janela para a frente).
"""
from __future__ import annotations

import base64
import datetime as dt
import http.client
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time

from . import agentes, atualizacao, claude, idioma, projetos, releases, sistema
from . import tema as tema_mod
from .bridge import Bridge
from .cdp import CDP
from .chat import MAX_ARQUIVO, pasta_downloads
from .idioma import T
from .rotinas import titulo_do_dia
from .store import Store
from .tela import Tela

AQUI = sistema.AQUI
UI = os.path.join(AQUI, "ui", "index.html")
LANCADOR_SLACK = os.path.join(AQUI, "bin", "fio-slack")
PORTA_SLACK = int(os.environ.get("FIO_SLACK_PORT", "9271"))


def _slack_flatpak() -> bool:
    """O Slack desta máquina é o do flatpak (sem o do sistema nem o snap)? Igual ao bin/fio-slack."""
    if sistema.WINDOWS or os.path.exists("/usr/bin/slack") or os.path.exists("/snap/bin/slack"):
        return False
    return any(os.path.isdir(os.path.expanduser(d)) for d in
               ("/var/lib/flatpak/app/com.slack.Slack", "~/.local/share/flatpak/app/com.slack.Slack"))


def _slack_snap() -> bool:
    """O Slack desta máquina é o do snap (sem o do sistema)? Igual ao bin/fio-slack."""
    return not sistema.WINDOWS and not os.path.exists("/usr/bin/slack") and os.path.exists("/snap/bin/slack")


def _tem_slack() -> bool:
    if sistema.WINDOWS:
        return bool(sistema.slack_exe())
    return bool(shutil.which("slack") or os.path.exists("/usr/bin/slack") or os.path.exists("/snap/bin/slack")
                or _slack_flatpak())


# o perfil do Slack aberto pelo Fio (o mesmo que o bin/fio-slack escolhe; no Windows, %APPDATA%\Slack-fio).
# O flatpak e o snap só deixam o Slack gravar na pasta deles: o perfil do Fio fica lá dentro.
if sistema.WINDOWS:
    PERFIL_SLACK = sistema.perfil_slack_windows()[1]
else:
    PERFIL_SLACK = os.environ.get("FIO_SLACK_PERFIL") or os.path.expanduser(
        "~/.var/app/com.slack.Slack/config/Slack-fio" if _slack_flatpak()
        else "~/snap/slack/common/Slack-fio" if _slack_snap() else "~/.config/Slack-fio")
PASTA_ENVIO = os.path.join(sistema.pasta_temporaria(), "fio-envio")
# O protocolo da janela é separado do conjunto de propostas que a IA pode gerar.
ESCRITA_SLACK = frozenset(("enviar_chat", "agendar", "desagendar", "reagir", "editar_msg", "apagar_msg"))


def _bg(fn, *args):
    threading.Thread(target=fn, args=args, daemon=True).start()


class Nucleo:
    tela = None   # a tela do Fio dentro do Slack

    def _iniciar_nucleo(self):
        self.store = Store()
        if self.store.novo:   # quem já usava o Fio continua em português até escolher outro
            self.store.data["config"]["idioma"] = idioma.do_sistema()
            idioma.usar(self.store.config()["idioma"])
        self._checar_trava = threading.Lock()
        self._envios_rotina = set()
        self._checar_ultimo = None
        self.bridge = None
        self.bandeja = None
        self.tela = Tela(self)
        self._tema = tema_mod.carregar(self.store.config()["aparencia"])
        self._pronto = False
        self._atualizacao: dict = {}
        self._atualizacao_depois = None
        self._numero_oferta = 0
        self._reiniciar = None
        self._reiniciar_previa = False

    def _ligar_ponte(self):
        """Liga a ponte com o Slack numa thread (FIO_SEM_PONTE=1 só mostra o estado guardado, para os testes)."""
        self.bridge = Bridge(self.store, on_change=self._agendar_push)
        self.bridge.emit = lambda nome, dados: self._na_ui(self._js, nome, dados)
        self.bridge.abrir_aviso = lambda chave: self._na_ui(self._abrir_do_aviso, chave)
        self.bridge.pedido_do_slack = lambda pedido: self._na_ui(self._pedido_do_slack, pedido)
        self.bridge.mensagem_da_tela = lambda txt: self._na_ui(self.tela.mensagem, txt)
        self.bridge.chat_visivel(not getattr(self, "_oculta", False))   # abriu já na bandeja: o chat espera
        if os.environ.get("FIO_SEM_PONTE") != "1":
            threading.Thread(target=self.bridge.rodar, daemon=True).start()
        if atualizacao.disponivel():
            self._na_ui(self._vigiar_atualizacao)

    # ---- atualizações (GitHub ou pasta escolhida no Windows) ------------------------------------
    def _vigiar_atualizacao(self):
        self._procurar_atualizacao()
        self._depois(atualizacao.INTERVALO * 1000, self._vigiar_atualizacao)
        return False

    def _atualizacao_publica(self):
        # A página só recebe a descrição. Pacote, caminho e hash ficam no processo do Fio.
        estado = {k: v for k, v in self._atualizacao.items() if not k.startswith("_")}
        estado["windows"] = sistema.WINDOWS
        estado["depois"] = bool(estado.get("versao")) and estado["versao"] == self._atualizacao_depois
        return estado

    def _mostrar_atualizacao(self, estado):
        self._atualizacao = estado
        self._js("__atualizacao", self._atualizacao_publica())
        return False

    def _procurar_atualizacao(self, acao="atualizacao_procurar"):
        # As transições passam pela fila da janela. Cliques e timer não enfileiram
        # outra busca no meio da consulta, da transferência ou da instalação.
        anterior = self._atualizacao
        if anterior.get("estado") in ("procurando", "baixando", "instalando"):
            return
        pasta = self.store.config().get("atualizacoes_pasta") if sistema.WINDOWS else None
        self._numero_oferta += 1
        numero = self._numero_oferta
        self._mostrar_atualizacao({"estado": "procurando", "pasta": pasta})

        def buscar():
            fonte = pasta
            try:
                if acao == "atualizacao_pasta":
                    fonte = atualizacao.escolher_pasta(pasta)
                    if not fonte:
                        self._na_ui(self._mostrar_atualizacao, anterior)
                        return
                elif acao == "atualizacao_pasta_padrao":
                    fonte = None
                if fonte != pasta:
                    self.store.set_config({"atualizacoes_pasta": fonte})
                resultado = atualizacao.procurar(fonte) if fonte else releases.procurar()
                if resultado["estado"] == "nova":
                    # a mesma versão e o mesmo pacote (a busca de 30 em 30 min): o diálogo aberto continua valendo
                    mesma = (anterior.get("estado") == "nova" and anterior.get("pasta") == fonte
                             and all(anterior.get(k) == resultado.get(k)
                                     for k in ("versao", "_pacote", "_setup", "_hash")))
                    resultado["oferta"] = anterior["oferta"] if mesma else numero
                    if not sistema.WINDOWS:
                        from .atualizacao_linux import destino
                        resultado["mudar_pasta"] = os.path.realpath(AQUI) != os.path.realpath(destino())
            except releases.Erro as e:
                resultado = {"estado": "erro", "texto": str(e)}
            except Exception:
                resultado = {"estado": "erro", "texto": T("Não consegui verificar as atualizações. Tente de novo.")}
            self._na_ui(self._mostrar_atualizacao, dict(resultado, pasta=fonte, t=time.time()))

        _bg(buscar)

    def _instalar_atualizacao(self, numero):
        oferta = self._atualizacao
        if oferta.get("estado") != "nova" or not numero or numero != oferta.get("oferta"):
            return
        versao = oferta["versao"]
        pasta = oferta.get("pasta")

        def progresso(percentual):
            estado = "instalando" if percentual is None else "baixando"
            self._na_ui(self._mostrar_atualizacao, {"estado": estado, "versao": versao,
                                                    "pasta": pasta, "percentual": percentual})

        def instalar():
            try:
                if pasta:
                    atualizacao.instalar_quando_fechar(oferta["_setup"], esperado=oferta["_hash"])
                else:
                    self._reiniciar = releases.instalar(oferta, progresso)
            except (releases.Erro, ValueError) as e:
                motivo = str(e)
            except OSError:
                motivo = T("Não consegui instalar. Confira o espaço livre e a permissão para gravar arquivos.")
            except Exception:
                motivo = T("Não consegui instalar esta versão. Tente de novo mais tarde.")
            else:
                self._na_ui(self._sair)
                return
            self._na_ui(self._mostrar_atualizacao, {"estado": "erro", "texto": motivo, "pasta": pasta,
                                                    "falhou": True})

        self._mostrar_atualizacao({"estado": "instalando" if pasta else "baixando", "versao": versao,
                                   "pasta": pasta, "percentual": 0})
        # Não interromper a troca de diretórios se a janela for fechada pelo sistema.
        threading.Thread(target=instalar, daemon=False).start()

    # ---- o que cada janela faz do seu jeito -----------------------------------------------------
    def _na_ui(self, fn, *args):
        raise NotImplementedError

    def _depois(self, ms, fn):
        raise NotImplementedError

    def _rodar_js(self, js):
        raise NotImplementedError

    def _apresentar(self):
        return False

    def _copiar(self, texto):
        raise NotImplementedError

    def _sair(self):
        """Fecha o Fio (a atualização instala depois que ele fecha)."""
        raise NotImplementedError

    # ---- mensagens da página ------------------------------------------------
    def _mensagem(self, txt):
        """Uma mensagem da página (JSON). Roda na thread da janela."""
        try:
            msg = json.loads(txt)
        except Exception:
            return
        if not isinstance(msg, dict) or not isinstance(msg.get("action"), str):
            return
        a = msg["action"]
        if self.tela:
            self.tela.pediu(msg)
        if a in ESCRITA_SLACK and msg.get("confirmado") is not True:
            # Antes de preparar arquivos, abrir a thread de uma rotina ou chamar a ponte.
            self._resultado({"acao": a, "pedido": msg.get("pedido"), "ts": msg.get("ts"),
                             "id": msg.get("id"), "channel": msg.get("channel"), "ok": False,
                             "error": T("Use o botão correspondente para confirmar a ação no Slack.")})
            return
        if a == "pronto":
            if sistema.WINDOWS and self.bridge and not self._pronto and os.environ.get("FIO_SEM_PONTE") != "1":
                _bg(self._slack_sozinho)
            self._pronto = True
            self._push(com_tema=True)
            js = os.environ.get("FIO_TESTE_JS")  # só nos testes: abre uma tela específica para o print
            if js:
                self._depois(900, lambda: self._rodar_js(js))
        elif a == "reiniciar_previa" and sistema.previa_temporaria():
            self._reiniciar_previa = True
            self._sair()
        elif a == "refresh":
            threading.Thread(target=self._refresh_now, daemon=True).start()
        elif a == "copiar":
            self._copiar(msg.get("texto", ""))
        elif a == "abrir":
            self._abrir(msg.get("url", ""))
        elif a == "abrir_dm":
            if self.bridge:
                uid = msg.get("id", "")
                _bg(lambda: self._na_ui(self._resultado, self.bridge.abrir_dm(uid)))
        elif a == "abrir_slack":
            self._abrir_slack()
        elif a == "abrir_conversa":
            self._abrir_conversa(msg.get("channel"), msg.get("ts"), msg.get("thread_ts"), msg.get("url"))
        elif a == "estilo_aprender":
            if self.bridge:
                threading.Thread(target=self.bridge.aprender_estilo, daemon=True).start()
        elif a == "estilo_editar":
            if self.bridge:
                self.bridge.editar_estilo(msg.get("guia", ""))
                self._agendar_push()
        elif a == "estilo_esquecer":
            if self.bridge:
                self.bridge.esquecer_estilo()
        elif a == "recentes":
            if self.bridge:
                self.bridge.pedir_recentes()
        elif a == "perguntar":
            if self.bridge:
                threading.Thread(target=self.bridge.perguntar,
                                 args=(msg.get("chave", ""), msg.get("texto", "")), daemon=True).start()
        elif a == "seguir":
            ch = msg.get("channel")
            if ch:
                self._pedir_seguir(ch, msg.get("ts"), msg.get("thread_ts"), msg.get("name"), bool(msg.get("silencioso")))
        elif a == "assumida":
            # "Parece que você assumiu isto": acompanhar, com o que a conversa não mostra, ou não (com volta)
            x = next((x for x in (self.store.data.get("pendencias") or {}).get("assumidas") or [] if x["key"] == msg.get("key")), None)
            if msg.get("tarefa"):   # só a tarefa: o Claude lê uma vez, para o título e os itens, e não acompanha
                try:
                    self.store.tarefa_da_oferta(msg.get("key", ""), msg.get("texto"))
                    if self.bridge and self.store.config()["claude_auto"]:
                        _bg(self.bridge.contexto_oferta, msg["key"])
                except (OSError, ValueError) as e:
                    self._resultado({"acao": "dispensar", "ok": False, "error": str(e) if isinstance(e, ValueError) else T("Não consegui salvar a alteração no computador.")})
                self._push()
                return
            if msg.get("desfazer"):
                self.store.tirar_tarefa_da_oferta(msg["key"])
            if x and msg.get("seguir"):
                passada = {c: x.get(c) for c in ("modo", "quem", "nota", "disse", "ts", "texto", "com", "resposta")}
                self._pedir_seguir(x["channel"], x["root"], x["root"], x.get("label"), passada=passada)
            if x or msg.get("desfazer"):
                self.store.dispensar(msg["key"], desfazer=bool(msg.get("desfazer")))
            self._push()
        elif a == "contexto_oferta":   # abriu o cartão: do que se trata, sem ter de reler a thread
            if self.bridge:
                _bg(self.bridge.contexto_oferta, msg.get("key", ""))
        elif a == "parar":
            if (self.store.get(msg.get("channel", "")) or {}).get("notas"):
                self.store.set_config({"notas": False})   # senão o próximo ciclo voltaria a ler as suas notas
            self.store.parar(msg.get("channel", ""))
            self._push()
        elif a == "separar_projetos":
            if self.bridge:
                _bg(self.bridge.separar_projetos, msg.get("itens"))
        elif a == "projeto_de":
            if self.store.projeto_de(msg.get("assunto"), msg.get("projeto"), bool(msg.get("desfazer"))):
                self._push()
        elif a == "projeto_da_nota":
            if self.store.projeto_da_nota(msg.get("chave", ""), msg.get("id"), msg.get("projeto"), msg.get("duvida")):
                self._push()
        elif a == "placar":
            if self.bridge:
                self.bridge.definir_placar(msg.get("dados"))
        elif a == "ficar_com_tarefas":
            self.store.ficar_com_tarefas(msg.get("chave", ""))
            self._push()
        elif a == "tarefa_certa":
            if self.store.tarefa_certa(msg.get("key", ""), msg.get("motivo")):
                self._push()
        elif a == "voltar_a_acompanhar":
            if self.store.voltar_a_acompanhar(msg.get("chave", "")) and (self.store.get(msg.get("chave", "")) or {}).get("notas"):
                self.store.set_config({"notas": True})
            self._push()
        elif a in ("tarefa_salvar", "tarefa_excluir", "priorizar"):
            try:
                chave = self.store.planejar(msg)
            except (ValueError, OSError) as e:
                erro = str(e) if isinstance(e, ValueError) else T("Não consegui salvar no computador. Tente de novo.")
                self._resultado({"acao": a, "ok": False, "error": erro, "pedido": msg.get("pedido")})
            else:
                self._push()
                self._resultado({"acao": a, "ok": True, "key": chave, "pedido": msg.get("pedido")})
        elif a in ("rotina_salvar", "rotina_excluir", "rotina_pausar", "rotina_vez"):
            self._rotina(a, msg)
        elif a == "rotina_procurar_pasta":
            self._escolher_pasta(T("Escolha a pasta do projeto"), msg.get("inicial"), lambda pasta, m=msg: self._resultado(
                {"acao": a, "pedido": m.get("pedido"), "pasta": pasta or None}))
        elif a in ("rotina_antigas", "rotina_modelo", "rotina_conferir", "rotina_pastas"):
            if self.bridge:
                def _ver(m=msg):
                    try:
                        if a == "rotina_antigas":
                            r = self.bridge.rotina_antigas(m.get("destino") or {}, m.get("busca", ""))
                        elif a == "rotina_modelo":
                            r = self.bridge.rotina_modelo(m.get("destino") or {}, m.get("ts") or "", m.get("th") or "")
                        elif a == "rotina_pastas":
                            r = {"ok": True, "pastas": projetos.conhecidas()}
                        else:
                            r = self.bridge.rotina_conferir(m.get("id") or "", m.get("data"), m.get("desde"))
                    except Exception as e:      # uma pasta estranha não pode deixar a tela esperando para sempre
                        r = {"ok": False, "id": m.get("id"), "error": str(e)[:160]}
                    self._na_ui(self._resultado, {"acao": a, "pedido": m.get("pedido"), **r})
                _bg(_ver)
        elif a == "rotina_escrever":
            if self.bridge and msg.get("id"):
                _bg(self.bridge.rotina_escrever, msg["id"], msg.get("notas", ""), msg.get("arquivos"),
                    msg.get("instrucao"), msg.get("texto", ""), msg.get("revisao"), msg.get("desde"), msg.get("fora"),
                    msg.get("incluir"))
        elif a in ("dispensar", "adiar", "etapa", "item"):
            try:
                if a == "item":
                    self.store.item(msg.get("key", ""), msg.get("op", ""), msg)
                    return self._push()
                if a == "etapa":
                    self.store.etapa(msg.get("key", ""), bool(msg.get("fazendo")))
                elif a == "dispensar":
                    self.store.dispensar(msg.get("key", ""), desfazer=bool(msg.get("desfazer")), titulo=msg.get("titulo"),
                                         lembrete=msg.get("lembrete"))
                    if msg.get("desfazer") and str(msg.get("key")).startswith("as:") and self.bridge:
                        self.bridge.pedir_pendencias()   # volta a ser oferta já
                else:
                    self.store.adiar_varios(msg.get("itens", [msg]))
            except (OSError, ValueError) as e:
                erro = str(e) if isinstance(e, ValueError) else T("Não consegui salvar a alteração no computador.")
                self._resultado({"acao": a, "ok": False, "error": erro})
            self._push()
        # ---- chat (qualquer conversa, ao vivo, sem Claude) ----
        elif a == "abrir_chat":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.abrir_chat, msg["channel"], msg.get("thread_ts"))
        elif a == "chat_vivo":
            if self.bridge:
                self.bridge.chat_vivo(msg.get("abertos") or [])
        elif a == "chat_antigas":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.chat_antigas, msg["channel"], msg.get("thread_ts"), msg.get("antes"))
        elif a == "imagens":
            if self.bridge:
                self.bridge.pedir_imagens(msg.get("itens") or [])
        elif a == "escrita":
            if self.bridge:
                _bg(self.bridge.dados_escrita)
        elif a == "enviar_chat":
            self._enviar_chat(msg)
        elif a in ("reagir", "editar_msg", "apagar_msg"):
            if self.bridge:
                def _msg(m=msg, a=a):
                    ch, ts, th = m.get("channel"), m.get("ts"), m.get("thread_ts")
                    if a == "reagir":
                        r = self.bridge.reagir(ch, ts, m.get("nome"), m.get("tirar"), th)
                    elif a == "editar_msg":
                        r = self.bridge.editar_msg(ch, ts, m.get("texto", ""), th)
                    else:
                        r = self.bridge.apagar_msg(ch, ts, th)
                    self._na_ui(self._resultado, {"acao": a, "ts": ts, **(r or {})})
                _bg(_msg)
        elif a == "marcar_lida":
            if self.bridge and msg.get("channel") and msg.get("ts"):
                _bg(self.bridge.marcar_lida, msg["channel"], msg["ts"])
        elif a == "baixar":
            if self.bridge:
                def _baixar(m=msg):
                    r = self.bridge.baixar(m.get("url"), m.get("nome") or "arquivo")
                    self._na_ui(self._resultado, {"acao": "baixar", **(r or {})})
                _bg(_baixar)
        elif a == "abrir_arquivo":
            self._abrir_baixado(msg.get("caminho", ""), msg.get("pasta"))
        elif a == "rascunhar_chat":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.rascunhar_chat, msg["channel"], msg.get("thread_ts"), msg.get("instrucao"),
                    msg.get("texto", ""), msg.get("revisao"))
        elif a == "rascunho_chat":
            from .chat import chave_chat
            if msg.get("channel") or msg.get("rotina"):
                key = "r:" + str(msg["rotina"]) if msg.get("rotina") else chave_chat(msg["channel"], msg.get("thread_ts"))
                try:
                    self.store.set_rascunho_item(key, msg.get("texto"), bool(msg.get("do_claude")), revisao=msg.get("revisao"),
                                                 mencoes=msg.get("mencoes"), nome=msg.get("nome", ""))
                    ok = True
                except OSError:
                    ok = False
                self._resultado({"acao": a, "ok": ok, "key": key, "revisao": msg.get("revisao")})
        elif a == "resumir_chat":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.resumir_chat, msg["channel"], msg.get("thread_ts"))
        elif a == "analisar_agora":
            if self.bridge:
                self.bridge.analisar_agora(msg.get("chave", ""))
                self._agendar_push()
        # ---- preferências, favoritos, boas-vindas ----
        elif a == "config":
            mud = msg.get("mudancas") or {}
            try:
                self.store.set_config(mud)
            except (ValueError, OSError) as e:
                self._resultado({"acao": a, "pedido": msg.get("pedido"), "ok": False,
                                 "error": str(e) if isinstance(e, ValueError) else T("Não consegui salvar os ajustes.")})
                return
            if "agente" in mud:
                self._checar_ultimo = None
                if self.bridge:
                    self.bridge.agente_mudou()
                    self.bridge._avisou_conta = False
                    self.bridge.acordar()
            if "idioma" in mud and self.bridge:
                self.bridge.idioma_mudou()
            if ("idioma" in mud or "agente" in mud) and self.bandeja is not None and self.bandeja.ativa:
                self.bandeja.traduzir()
            if "notas" in mud and self.bridge:
                self.bridge.acordar()
            if mud.get("modo_lider") and self.bridge:
                self.bridge.pedir_equipe()
            if "aparencia" in mud:
                self._tema = tema_mod.carregar(mud["aparencia"])
            self._push(com_tema="aparencia" in mud)
            if "agente" in mud:
                self._resultado({"acao": a, "pedido": msg.get("pedido"), "ok": True})
        # ---- caderno da conversa ----
        elif a == "reler_zero":
            if self.bridge and msg.get("chave"):
                self.bridge.reler_zero(msg["chave"])
                self._agendar_push()
        elif a == "reabrir_tarefa":
            if self.bridge and msg.get("chave") and msg.get("id") is not None:
                try:
                    self.bridge.reabrir_tarefa(msg["chave"], int(msg["id"]))
                except (TypeError, ValueError):
                    pass
                self._push()
        # ---- extras: busca, agendar, respostas prontas, cobrar ----
        elif a == "buscar":
            if self.bridge and (msg.get("q") or "").strip():
                _bg(self.bridge.buscar, msg["q"], int(msg.get("pagina") or 1))
        elif a == "consultar":
            if self.bridge:
                sessao = self.bridge.iniciar_consulta(msg.get("id"), msg.get("conversa"))
                if sessao:
                    effort = msg.get("effort")
                    sessao.effort = effort if effort in ("low", "medium", "high") else "medium"
                _bg(self.bridge.consultar, msg.get("id"), str(msg.get("q") or ""), msg.get("historico") or [],
                    msg.get("itens") or [], sessao)
        elif a == "consulta_nova":
            if self.bridge and isinstance(msg.get("conversa"), str):
                self.bridge.limpar_consulta(msg["conversa"])
        elif a == "canal_de":       # a conversa direta com uma pessoa, sem abrir a tela dela
            if self.bridge:
                def _canal(m=msg):
                    try:
                        r = {"ok": True, "channel": self.bridge.canal_da_rotina({"uid": m.get("uid")})}
                    except Exception as e:
                        r = {"ok": False, "error": str(e)[:160]}
                    self._na_ui(self._resultado, {"acao": a, "pedido": m.get("pedido"), **r})
                _bg(_canal)
        elif a == "agenda_dia":
            def _dia(m=msg):
                r = self.bridge.agenda_dia(str(m.get("dia") or "")) if self.bridge else {"ok": False}
                self._na_ui(self._resultado, {"acao": a, "dia": m.get("dia"), **r})
            _bg(_dia)
        elif a == "consulta_parar":
            if self.bridge:
                self.bridge.parar_consulta(msg.get("id"))
        elif a == "agendar":
            if self.bridge:
                def _ag(m=msg):
                    th = m.get("thread_ts")
                    try:
                        rotina = self._rotina_do_envio(m)
                        if rotina and rotina["titulo"]:      # a thread do dia precisa existir para receber depois
                            th = (self.bridge.thread_da_rotina(rotina, m.get("data")) or {}).get("ts")
                            if th != rotina["thread_revisada"]:
                                raise ValueError(T("A thread mudou. Confira o destino e tente de novo."))
                            if not th:
                                raise ValueError(T("A thread de hoje ainda não foi aberta. Envie agora ou agende depois que alguém abrir."))
                    except Exception as e:
                        return self._na_ui(self._resultado, {"acao": "agendar", "pedido": m.get("pedido"), "ok": False, "error": str(e)[:160]})
                    r = self.bridge.agendar(m.get("channel"), th, m.get("texto", ""),
                                            float(m.get("quando") or 0), revisao=m.get("revisao"),
                                            exibicao=m.get("exibicao"))
                    if r.get("ok"):
                        self._rotina_foi(m, r, "agendada", mid=r.get("id"), quando=r.get("post_at") or m.get("quando"), th=th)
                    self._na_ui(self._resultado, {"acao": "agendar", "pedido": m.get("pedido"), **(r or {})})
                self._publicar(msg, _ag)
        elif a == "agendadas":
            if self.bridge:
                _bg(self.bridge.agendadas)
        elif a == "desagendar":
            if self.bridge and msg.get("channel") and msg.get("id"):
                def _dz(m=msg):
                    r = self.bridge.desagendar(m["channel"], m["id"])
                    if r.get("ok"):
                        try:
                            self.store.rotina_desagendada(m["id"])
                        except OSError:
                            pass   # o envio já foi cancelado; a vez pode ser reaberta na tela da rotina
                    self._na_ui(self._resultado, {"acao": "desagendar", "id": m["id"], "channel": m["channel"],
                                                    **(r or {})})
                _bg(_dz)
        elif a in ("cobrar", "descobrar"):
            try:
                if self.bridge and a == "cobrar" and msg.get("channel") and msg.get("ts") and msg.get("ate"):
                    self.bridge.cobrar(msg["channel"], msg["ts"], msg.get("thread_ts"), float(msg["ate"]),
                                       msg.get("texto", ""), msg.get("onde", ""), msg.get("avisado"),
                                       msg.get("inconclusivo"))
                elif self.bridge and a == "descobrar" and msg.get("key"):
                    self.bridge.descobrar(msg["key"])
                else:
                    raise ValueError
            except (OSError, ValueError):
                self._resultado({"acao": a, "ok": False, "error": T("Não consegui salvar o lembrete no Fio.")})
                self._push()
        elif a == "pronta_salvar":
            from .extras import nova_pronta
            if (msg.get("texto") or "").strip():
                item = nova_pronta(msg.get("titulo", ""), msg["texto"])
                if msg.get("id"):
                    item["id"] = msg["id"]
                self.store.pronta_salvar(item)
                self._push()
        elif a == "pronta_apagar":
            if msg.get("id"):
                self.store.pronta_apagar(msg["id"])
                self._push()
        # ---- modo líder ----
        elif a == "equipe_add":
            if msg.get("id") and self.store.equipe_add(msg["id"], msg.get("nome") or msg["id"], msg.get("avatar")):
                if self.bridge:
                    self.bridge.pedir_equipe(msg["id"])
                self._push()
        elif a == "equipe_remover":
            if msg.get("id"):
                self.store.equipe_remover(msg["id"])
                self._push()
        elif a == "resumo_pessoa":
            if self.bridge and msg.get("id"):
                _bg(self.bridge.resumo_pessoa, msg["id"])
        elif a == "ver_pessoa":
            if self.bridge and msg.get("id"):
                self.bridge.ver_pessoa(msg["id"])
        elif a == "entender_pessoa":
            if self.bridge and msg.get("id"):
                _bg(self.bridge.entender_pessoa, msg["id"], bool(msg.get("clique")))
        elif a == "favorito":
            if msg.get("id"):
                self.store.favoritar(msg["id"], bool(msg.get("sim")))
                self._push()
        elif a == "checar":
            _bg(lambda: self._na_ui(self._resultado, {"acao": "checar", **self._checar()}))
        elif a == "reabrir_slack":
            _bg(self._reabrir_e_conferir)
        elif a == "trazer_login":
            _bg(self._trazer_login)
        elif a in ("entrar_claude", "instalar_claude"):
            # sem um terminal para abrir, a tela mostra o passo a passo
            ok = self._entrar_claude() if a == "entrar_claude" else sistema.instalar_claude()
            self._resultado({"acao": a, "ok": ok is not False})
        elif a == "lembrar":
            _bg(lambda: self._na_ui(self._resultado, self._lembrar(msg.get("texto", ""), msg.get("prazo"))))
        elif a in ("atualizacao_procurar", "atualizacao_pasta", "atualizacao_pasta_padrao",
                   "atualizacao_instalar", "atualizacao_depois") and atualizacao.disponivel():
            if a == "atualizacao_instalar":
                self._instalar_atualizacao(msg.get("oferta"))
            elif a == "atualizacao_depois":
                if self._atualizacao.get("estado") == "nova" and self._atualizacao["oferta"] == msg.get("oferta"):
                    self._atualizacao_depois = self._atualizacao["versao"]
                    self._mostrar_atualizacao(self._atualizacao)
            elif a == "atualizacao_procurar" or sistema.WINDOWS:
                self._procurar_atualizacao(a)

    def _publicar(self, m, fn):
        """As duas telas despacham na fila da UI. Reserve a vez antes de iniciar o trabalho."""
        if not m.get("rotina"):
            return _bg(fn)
        chave = (str(m["rotina"]), str(m.get("data")))
        if chave in self._envios_rotina:
            return self._resultado({"acao": m["action"], "pedido": m.get("pedido"), "ok": False,
                                    "error": T("Já há um envio em andamento para esta rotina. Aguarde a confirmação.")})
        self._envios_rotina.add(chave)

        def executar():
            try:
                fn()
            finally:
                self._na_ui(self._envios_rotina.discard, chave)

        _bg(executar)

    # ---- chat: arquivos para mandar ------------------------------------------
    def _enviar_chat(self, m):
        pedido = m.get("pedido")
        def falha(erro, incerto=False):
            self._na_ui(self._resultado, {"acao": "enviar_chat", "pedido": pedido, "ok": False, "error": erro, "incerto": incerto})
        if not self.bridge:
            return falha(T("o Fio está sem a ponte com o Slack"))
        if not m.get("arquivos") and not (m.get("texto") or "").strip():
            return falha(T("nada para mandar"))
        def _ir():
            # Decodificar e gravar os anexos (até 10 de 50 MB) aqui fora: na thread da janela, travava tudo.
            arquivos = []
            def descartar():
                for a in arquivos:
                    try:
                        os.remove(a["caminho"])
                    except OSError:
                        pass
            try:
                os.makedirs(PASTA_ENVIO, mode=0o700, exist_ok=True)
                for a in m.get("arquivos") or []:
                    dados = base64.b64decode(a.get("b64") or "")
                    if len(dados) > MAX_ARQUIVO:
                        descartar()
                        return falha(T("{arquivo} passa de 50 MB: mande pelo Slack", arquivo=a.get('nome')))
                    fd, caminho = tempfile.mkstemp(dir=PASTA_ENVIO)
                    with os.fdopen(fd, "wb") as f:
                        f.write(dados)
                    arquivos.append({"caminho": caminho, "nome": os.path.basename(a.get("nome") or "arquivo"),
                                     "mime": a.get("mime") or "application/octet-stream", "tamanho": len(dados)})
            except Exception as e:
                descartar()
                return falha(T("não consegui preparar os arquivos ({erro})", erro=e))
            th = m.get("thread_ts")
            try:
                rotina = self._rotina_do_envio(m)
            except ValueError as e:
                descartar()
                return falha(str(e))
            if rotina and rotina["titulo"]:
                t = self.bridge.abrir_thread_da_rotina(rotina, m.get("data"))
                if not t.get("ok"):
                    descartar()
                    return falha(t.get("error"), t.get("incerto", False))
                th = t["ts"]
            r = self.bridge.enviar_chat(m.get("channel"), th, m.get("texto", ""), arquivos,
                                        revisao=m.get("revisao"))
            if r and r.get("ok"):
                self._rotina_foi(m, r, "enviada", ts=r.get("ts"), th=th)
            self._na_ui(self._resultado, {"acao": "enviar_chat", "pedido": pedido, **(r or {})})
        self._publicar(m, _ir)

    # ---- rotinas ---------------------------------------------------------------
    def _rotina(self, a, m):
        """Criar, editar, apagar, pausar ou marcar uma vez. Uma pessoa sem conversa aberta ganha uma antes de gravar."""
        def gravar():
            r = {"acao": a, "ok": True, "id": m.get("id")}
            try:
                if a == "rotina_salvar":
                    destino = dict(m.get("destino") or {})
                    if not destino.get("channel") and destino.get("uid"):
                        if not self.bridge:
                            raise ValueError(T("Conecte o Slack para criar esta rotina."))
                        destino["channel"] = self.bridge.canal_da_rotina(destino)
                    r["id"] = self.store.rotina_salvar({**m, "destino": destino})
                elif a == "rotina_excluir":
                    self.store.rotina_excluir(m.get("id"))
                elif a == "rotina_pausar":
                    self.store.rotina_pausar(m.get("id"), bool(m.get("sim")))
                else:
                    self.store.rotina_vez(m.get("id"), m.get("data"), m.get("como"))
            except (ValueError, OSError) as e:
                erro = str(e) if isinstance(e, ValueError) else T("Não consegui salvar no computador. Tente de novo.")
                r = {"acao": a, "ok": False, "id": m.get("id"), "error": erro}
            self._na_ui(self._push)
            self._na_ui(self._resultado, {**r, "pedido": m.get("pedido")})
        # só abrir a conversa com alguém novo fala com o Slack: o resto é local e responde na hora
        destino = m.get("destino") or {}
        if a == "rotina_salvar" and not destino.get("channel") and destino.get("uid"):
            _bg(gravar)
        else:
            gravar()

    def _rotina_do_envio(self, m):
        """Canal e título revisados no clique. A outra janela pode ter alterado a rotina."""
        rid = m.get("rotina")
        if not rid:
            return None
        r = self.store.data["rotinas"].get(rid) or {}
        canal = (r.get("destino") or {}).get("channel")
        titulo = r.get("titulo") or ""
        hoje = titulo_do_dia(titulo, dt.date.today())
        if not canal or canal != m.get("channel") or hoje != m.get("titulo_hoje", ""):
            raise ValueError(T("O destino mudou. Revise a mensagem antes de enviar."))
        data = m.get("data")
        if not isinstance(data, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", data):
            raise ValueError(T("Escolha o dia da rotina."))
        if data in r["vezes"]:
            raise ValueError(T("Esta vez da rotina já foi resolvida. Confira a rotina antes de enviar."))
        # null autoriza abrir o título mostrado. Se o campo não veio, a tela não conferiu o destino.
        th = m.get("thread_revisada")
        valida = th is None or isinstance(th, str) and re.fullmatch(r"\d+(\.\d+)?", th)
        if titulo and ("thread_revisada" not in m or not valida):
            raise ValueError(T("Não consegui conferir a thread."))
        return {"id": rid, "destino": {"channel": canal}, "titulo": titulo, "titulo_hoje": hoje, "thread_revisada": th}

    def _rotina_foi(self, m, r, como, **extra):
        """A mensagem escrita na tela de uma rotina saiu: marca a vez e tira o rascunho dela."""
        if not m.get("rotina"):
            return
        try:
            self.store.rotina_vez(m["rotina"], m.get("data"), como, texto=(m.get("exibicao") or "")[:4000], **extra)
            self.store.set_rascunho_item("r:" + m["rotina"], None, se_revisao=m.get("revisao"))
        except (ValueError, OSError):
            r["aviso_local"] = T("Mensagem enviada. Não consegui marcar a rotina neste computador.")
        self._na_ui(self._push)

    def _abrir_baixado(self, caminho, pasta=False):
        # só o que o Fio baixou para a pasta Downloads (no Windows, maiúsculas e minúsculas tanto faz)
        base = os.path.normcase(os.path.realpath(pasta_downloads()))
        alvo = os.path.realpath(caminho or "")
        if not os.path.normcase(alvo).startswith(base + os.sep):
            return
        if pasta:
            sistema.mostrar_na_pasta(alvo)
        else:
            sistema.abrir_baixado(alvo)   # programa ou script só aparece na pasta

    def _js(self, nome, dados):
        if nome == "__resultado":
            return self._resultado(dados)
        if self.tela:
            self.tela.evento(nome, dados)
        if self._pronto:
            self._rodar_js(f"window.{nome} && window.{nome}(" + json.dumps(json.dumps(dados, ensure_ascii=False)) + ")")
        return False

    # ---- boas-vindas: o que já está pronto nesta máquina ---------------------
    def _checar(self) -> dict:
        """Estado do Claude e do Slack para as boas-vindas e os Ajustes. Uma conferência por vez e no máximo
        uma a cada 2 s (a tela pode pedir de novo enquanto a anterior roda)."""
        with self._checar_trava:
            agora = time.time()
            escolha = agentes.atual()
            ultimo = self._checar_ultimo
            if ultimo and agora - ultimo[0] < 2 and escolha == ultimo[2]:
                return dict(ultimo[1])
            out = self._checar_()
            self._checar_ultimo = (time.time(), out, escolha)
            return dict(out)

    def _checar_(self) -> dict:
        out = {"claude": False, "claude_logado": False, "claude_plano": None,
               "slack": _tem_slack(),
               "slack_aberto": False, "slack_porta": False, "slack_logado": False,
               "nome": None, "time": None}
        ponte = getattr(self, "bridge", None)
        if ponte and (self.store.data.get("agenda") or {}).get("estado") == "ausente":
            ponte._proxima_agenda = 0   # acabou de ligar o app do Google Calendar? O próximo ciclo já vê
        escolha = agentes.atual()
        if escolha["tipo"] != "claude":
            st = agentes.status(escolha)
            out.update(agente={**st, "tipo": escolha["tipo"]}, claude=st["instalado"], claude_logado=st["ok"])
        elif sistema.tem_claude():
            out["claude"] = True
            try:
                st = claude.auth_status()   # o mesmo ambiente do claude -p
                out["claude_logado"] = bool(st.get("loggedIn"))
                out["claude_plano"] = st.get("subscriptionType")
            except Exception:
                pass
        if "agente" not in out:
            out["agente"] = {"tipo": "claude", "nome": "Claude", "ok": out["claude_logado"],
                             "instalado": out["claude"], "logado": out["claude_logado"], "erro": ""}
        if (out["agente"]["logado"] and escolha == agentes.atual()
                and (self.store.data.get("claude_pausa") or {}).get("conta")):
            # entrou no Claude: a leitura automática, parada por falta de login, volta já
            self.store.data["claude_pausa"] = None
            if ponte:
                ponte.acordar()
        out["slack_aberto"] = sistema.slack_aberto()
        out["slack_porta"] = self._slack_no_ar()
        # aberto sem a porta do Fio: o mesmo teste do abrir_slack (o Slack do Fio ainda subindo não conta)
        out["slack_sem_porta"] = self._slack_sem_porta(out["slack_porta"], out["slack_aberto"])
        me = self.store.data.get("me") or {}
        out["slack_logado"] = bool(self.store.data.get("slack_ok"))
        # a ponte leu a página e não achou a sessão: só então a tela pede para entrar na conta
        out["slack_sem_login"] = bool(ponte and getattr(ponte, "sem_login", False))
        # no Windows, o login pelo navegador pode ter entrado no outro Slack, o de perfil normal
        out["slack_login_fora"] = sistema.login_no_slack_normal() if out["slack_sem_login"] else ""
        if out["slack_porta"] and not out["slack_logado"] and ponte:
            ponte.acordar()   # a porta abriu: conecta já, sem esperar o próximo ciclo
        out["nome"], out["time"] = me.get("nomeCompleto"), me.get("teamName")
        return out

    def _slack_sozinho(self):
        """No Windows, o Slack abre com o computador e pelo menu do jeito normal, sem a conexão (no Linux, o instalar.sh
        troca o atalho dele). Então, ao abrir, o Fio abre o Slack; e o que aparecer sem a conexão, fecha e abre de novo.
        Cada Slack uma vez só, nunca durante uma chamada, nem se o do Fio estiver sem a conta. Roda numa thread."""
        if not (self.store.config()["boas_vindas"] and _tem_slack()):
            return   # a introdução tem os botões dela
        inicio, visto = True, False
        while True:
            pode = self.store.config()["slack_sozinho"]
            if self._slack_no_ar():
                visto = False
            elif not sistema.slack_aberto():
                visto = False
                if inicio and pode and sistema.slack_do_fio_com_conta():
                    self._abrir_slack_()
            elif not visto:
                visto = True
                if pode and self._slack_sem_porta(False, True) and sistema.slack_do_fio_com_conta():
                    chamada = sistema.slack_em_chamada()
                    self._na_ui(self._resultado, {"acao": "slack_sozinho", "chamada": chamada})
                    if not chamada:
                        self._reabrir_e_conferir()
                        if not self._esperar_porta():
                            return   # este Slack não aceita a conexão: fechar de novo só atrapalharia
            inicio = False
            time.sleep(20)

    def _esperar_porta(self, segundos=40) -> bool:
        fim = time.time() + segundos
        while time.time() < fim:
            if self._slack_no_ar():
                return True
            time.sleep(1)
        return False

    def _reabrir_e_conferir(self):
        self._reabrir_slack()
        time.sleep(4)   # o Slack do Fio subindo: a tela troca o "aberto sem a conexão" pelo "Conectando"
        self._na_ui(self._resultado, {"acao": "checar", **self._checar()})

    def _reabrir_slack(self):
        """Clique em "Fechar e abrir pelo Fio": fecha o Slack aberto do jeito normal e abre pelo lançador."""
        if sistema.WINDOWS:
            sistema.fechar_slack_normal_windows(PERFIL_SLACK)
            self._abrir_slack()
            return
        try:
            # só o Slack desta conta (o de outra pessoa logada no mesmo computador fica)
            p = subprocess.run(["pgrep", "-u", str(os.getuid()), "-x", "slack"], capture_output=True, text=True)
            pids = [int(x) for x in p.stdout.split() if x.strip().isdigit()]
            for pid in pids:
                try:
                    with open(f"/proc/{pid}/cmdline", "rb") as f:
                        cmd = f.read().replace(b"\0", b" ").decode(errors="replace")
                except OSError:
                    continue
                if "--type=" in cmd or f"--user-data-dir={PERFIL_SLACK}" in cmd:
                    continue   # processos filhos e o Slack do Fio ficam
                try:
                    os.kill(pid, 15)
                except OSError:
                    pass   # já tinha fechado: segue para os outros
            for _ in range(40):
                if not sistema.slack_aberto():
                    break
                time.sleep(0.25)
        except Exception:
            pass
        self._abrir_slack()

    def _trazer_login(self):
        """Clique em "Usar essa conta": o Slack do Fio passa a usar a conta que entrou no Slack normal (Windows)."""
        ok = sistema.trazer_login_windows()
        if ok and self.bridge:
            self.bridge.sem_login = self.bridge.conferiu = False   # a página sem conta fechou: conferindo de novo
        self._abrir_slack_()
        time.sleep(4)
        self._na_ui(self._resultado, {"acao": "checar", **self._checar()})

    def _entrar_claude(self):
        """Abre um terminal com o Claude Code, para fazer o login."""
        return sistema.abrir_terminal_claude()

    # ---- ações --------------------------------------------------------------
    def _abrir(self, url):
        # da página só saem links: um caminho ou outro esquema (no link de um anexo de app, por exemplo) não abre
        if not (url or "").lower().startswith(("http://", "https://", "mailto:", "slack://")):
            return
        if url.lower().startswith("slack://"):
            _bg(self._abrir_link_slack, url)
            return
        sistema.abrir(url)

    def _abrir_link_slack(self, link):
        """Um link slack:// vai para o Slack do Fio: o do sistema abriria outro Slack, com o perfil normal."""
        try:
            if sistema.WINDOWS:
                if sistema.abrir_slack_windows(PORTA_SLACK, link):
                    return
            elif os.path.exists(LANCADOR_SLACK):
                sistema.soltar([LANCADOR_SLACK, link])
                return
        except Exception:
            pass
        sistema.abrir(link)

    def _abrir_conversa(self, channel, ts=None, thread_ts=None, url=None):
        """Abre a conversa no app do Slack (link slack://), não no navegador."""
        team = (self.store.data.get("me") or {}).get("teamId")
        if channel and team:
            link = f"slack://channel?team={team}&id={channel}"
            if ts:
                link += f"&message={ts}"
            if thread_ts and thread_ts != ts:
                link += f"&thread_ts={thread_ts}"
            if sistema.WINDOWS:
                # abrir o Slack espera a porta (até uns 3 s): fora da thread da janela, como o _abrir_link_slack
                def _ir():
                    try:
                        if sistema.abrir_slack_windows(PORTA_SLACK, link):
                            return
                    except Exception:
                        pass
                    self._abrir(url or "")
                _bg(_ir)
                return
            try:
                sistema.soltar([LANCADOR_SLACK, link])
                return
            except Exception:
                pass
        self._abrir(url or "")

    def _pedido_do_slack(self, pedido):
        """Um clique no que o Fio mostra dentro do Slack: a conversa abre lá mesmo, e a tela pede os dados dela.
        O ✓ da linha (e o Desfazer) é da página da janela, que sabe o que fechar e não vem para a frente."""
        if pedido.get("acao"):
            if pedido["acao"] == "tela":
                if self.tela:
                    self.tela.pedido(pedido)
            elif pedido["acao"] in ("feito", "desfazer"):
                self._js("__feito", {"tipo": str(pedido.get("tipo") or ""), "k": str(pedido.get("k") or ""),
                                     "volta": pedido["acao"] == "desfazer"})
            return False
        ch, ts, th = (str(pedido.get(k) or "") for k in ("channel", "msg", "thread"))
        if re.fullmatch(r"[CDG][A-Z0-9]+", ch):
            tempo = r"\d+\.\d+"
            self._abrir_conversa(ch, ts if re.fullmatch(tempo, ts) else None, th if re.fullmatch(tempo, th) else None)
        return False

    def _abrir_do_aviso(self, chave):
        """O botão de um aviso da área de trabalho: a rotina abre na tela do Fio dentro do Slack, e a conversa no Slack.
        Sem o Slack conectado (ou com o botão Fio desligado lá), abre a janela."""
        ch, _, th = chave.partition(":")
        if self.tela and self.store.data.get("slack_ok") and self.store.config()["mostrar_no_slack"]:
            if ch != "rotina":
                self._abrir_conversa(ch, th or None, th or None)
            elif self.tela.abrir(chave):
                self._abrir_slack()   # já aberto: vem para a frente
            return False
        self.store.data["foco"] = {"chave": chave, "t": time.time()}
        self._push()
        self._apresentar()
        return False

    def _escolher_pasta(self, titulo, inicial, depois):
        """O seletor de pastas do sistema. depois(caminho, ou None se a pessoa cancelou) roda na thread da janela.
        No Linux, quem abre é a janela (fio/app.py)."""
        _bg(lambda: self._na_ui(depois, atualizacao.escolher_pasta(inicial, titulo)))

    def _resultado(self, r):
        if self.tela and self.tela.resultado(r):
            return False
        if self._pronto:
            self._rodar_js("window.__resultado && window.__resultado(" + json.dumps(json.dumps(r, ensure_ascii=False)) + ")")
        return False

    def _abrir_slack(self):
        _bg(self._abrir_slack_)

    def _abrir_slack_(self):
        # Com o Slack aberto do jeito normal, o lançador só traz esse Slack para a frente (sem a porta).
        # Conferido antes de abrir: depois, o Slack do Fio também contaria como aberto.
        sem_porta = self._slack_sem_porta()
        if sistema.WINDOWS:
            sistema.abrir_slack_windows(PORTA_SLACK)
        else:
            try:
                if os.path.exists(LANCADOR_SLACK):
                    sistema.soltar([LANCADOR_SLACK])
            except Exception:
                pass
        if sem_porta:
            # a janela avisa e oferece "Fechar e reabrir"
            self._na_ui(self._resultado, {"acao": "abrir_slack", "aberto_sem_porta": True})

    def _slack_no_ar(self) -> bool:
        """Há um Slack com a porta do Fio aberta (mesmo que ainda carregando, ou sem login)?"""
        try:
            return bool(CDP.targets(PORTA_SLACK))
        except (OSError, ValueError, http.client.HTTPException):   # porta fechada, resposta cortada ou que não é HTTP
            return False

    def _slack_sem_porta(self, porta=None, aberto=None) -> bool:
        """Um Slack desta conta aberto sem a porta do Fio (o mesmo teste do bin/fio-slack e do abrir_slack_windows).
        A porta e o "aberto" já conferidos (o _checar_) não são conferidos de novo."""
        if porta if porta is not None else self._slack_no_ar():
            return False
        try:
            if not (sistema.slack_aberto() if aberto is None else aberto):
                return False
            if sistema.WINDOWS:
                return not any(f"--user-data-dir={PERFIL_SLACK}".lower() in c.lower() for _, c in sistema.processos_slack())
            # o Slack do Fio ainda subindo (porta fechada) não conta
            return subprocess.run(["pgrep", "-u", str(os.getuid()), "-f", "--", f"--user-data-dir={PERFIL_SLACK}"],
                                  capture_output=True).returncode != 0
        except Exception:
            return False

    def _lembrar(self, texto, prazo):
        resultado = {"acao": "lembrar", "ok": False}
        try:
            instante = dt.datetime.strptime(prazo, "%Y-%m-%dT%H:%M")
            if instante <= dt.datetime.now():
                return {**resultado, "error": T("Escolha um horário futuro para o lembrete.")}
            subprocess.run(["lembrete", "add", instante.date().isoformat(), instante.strftime("%H:%M"), texto],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10, check=True)
        except (OSError, ValueError, TypeError, subprocess.SubprocessError):
            return {**resultado, "error": T("Não consegui confirmar o lembrete. Confira o sino da barra.")}
        return {"acao": "lembrar", "ok": True}

    def _pedir_seguir(self, channel, ts=None, thread_ts=None, nome=None, silencioso=False, passada=None):
        # a ponte descobre se é thread, dá nome e analisa no próximo ciclo (adiantado)
        if self.bridge and os.environ.get("FIO_SEM_PONTE") != "1":
            self.bridge.pedir_seguir(channel, ts=ts, thread_ts=thread_ts, silencioso=silencioso, passada=passada)
        else:
            self.store.seguir(channel, nome or channel, thread_ts=thread_ts, passada=passada)
            self._na_ui(self._push)

    def _refresh_now(self):
        if self.bridge:
            self.bridge.pedir_pendencias()

    # ---- empurrar dados para a página ---------------------------------------
    def _agendar_push(self):
        # junta várias mudanças seguidas num só envio
        if not getattr(self, "_push_marcado", False):
            self._push_marcado = True
            self._depois(120, self._push_agendado)

    def _push_agendado(self):
        self._push_marcado = False
        self._push()
        return False

    def _push(self, com_tema=False):
        if self.tela:
            self.tela.atualizar()
        if self._pronto:
            payload = json.dumps(self._dados(com_tema), ensure_ascii=False)
            self._rodar_js("window.__render(" + json.dumps(payload) + ")")
        return False

    def _dados(self, com_tema=False) -> dict:
        """O que a página desenha: o estado guardado e a situação de agora."""
        data = self.store.snapshot()
        data["config"]["padroes_claude"] = claude.PADROES_CLAUDE
        data["config"]["padroes_agentes"] = claude.PADROES_AGENTES
        if sistema.previa_temporaria():
            data["previa_temporaria"] = True
        data["ultimo_agente"] = claude.ultima_chamada()
        data["teamName"] = (self.store.data.get("me") or {}).get("teamName")
        data["ocupado"] = dict(self.bridge.ocupado) if self.bridge else {}
        data["volta"] = self.bridge.volta if self.bridge else None   # pondo a lista em dia com o Slack, passo a passo
        # sem o Slack: ainda conferindo (o Fio acabou de abrir) ou a conta por entrar. Nada disso é "desconectado"
        data["slack_fase"] = ("" if data.get("slack_ok") or not self.bridge else "conferindo" if not self.bridge.conferiu
                              else "login" if self.bridge.sem_login else "")
        data["estilo"] = self.store.get_estilo()
        data["agora"] = __import__("time").time()
        data["versao"] = atualizacao.__version__
        data["sistema"] = "windows" if sistema.WINDOWS else "linux"   # os Ajustes explicam o fechar da janela
        if self.bandeja is not None:
            data["bandeja"] = self.bandeja.ativa
        if atualizacao.disponivel():
            data["atualizacao"] = self._atualizacao_publica()
        data["tem_lembrete"] = bool(shutil.which("lembrete"))   # o "lembrar" das tarefas usa o lembrete da barra
        if com_tema:
            data["theme"] = self._tema
        return data
