"""Teste do atualizador sem rede, conta do Slack ou instalador de verdade."""
from __future__ import annotations

import hashlib
import io
import json
import os
import subprocess
import sys
import tarfile
import tempfile
import threading
import unittest
import urllib.error
import urllib.response
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fio import atualizacao, atualizacao_linux, releases, sistema  # noqa: E402
from fio.nucleo import Nucleo  # noqa: E402

POPEN, ABRE_AQUI, ABRIR = subprocess.Popen, atualizacao_linux._abre_aqui, releases._abrir


def abre_de_verdade(nova):
    # A conferência da versão nova roda um Python de verdade, só com o pacote de teste.
    with patch("subprocess.Popen", POPEN):
        ABRE_AQUI(nova)


def manifesto(conteudo=b"exemplo"):
    return {"tag_name": "v1.10.0", "draft": False, "prerelease": False,
            "assets": [{"state": "uploaded", "name": nome, "size": len(conteudo), "id": i,
                        "digest": "sha256:" + hashlib.sha256(conteudo).hexdigest()}
                       for i, nome in enumerate(("fio-1.10.0-linux.tar.gz", "Fio-1.10.0-setup.exe"), 21)]}


def empacotar(extra=None, versao="1.10.0", principal=b"pass"):
    dados = io.BytesIO()
    with tarfile.open(fileobj=dados, mode="w:gz") as tar:
        arquivos = {"bin/fio": b"#!/bin/sh\n", "bin/fio-slack": b"bin", "instalar.sh": b"instalar",
                    "ui/index.html": b"<html>", "ui/fio.svg": b"svg", "fio/__main__.py": principal,
                    "VERSAO": versao.encode(), "fio/__init__.py": b'__version__ = "1.10.0"\n'}
        for nome, conteudo in arquivos.items():
            info = tarfile.TarInfo("fio-1.10.0-linux/" + nome)
            info.size = len(conteudo)
            tar.addfile(info, io.BytesIO(conteudo))
        if extra:
            tar.addfile(extra)
    return dados.getvalue()


class Teste(unittest.TestCase):
    def iniciar(self, contexto):
        mock = contexto.start()
        self.addCleanup(contexto.stop)
        return mock

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="fio d'água ")
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.dados = self.home / "dados"
        self.iniciar(patch.dict(os.environ, HOME=tmp.name, XDG_DATA_HOME=str(self.dados), FIO_ATUALIZACAO="1"))
        self.iniciar(patch.object(tempfile, "tempdir", tmp.name))
        self.iniciar(patch.object(sistema, "WINDOWS", False))
        self.iniciar(patch.object(atualizacao, "atual", return_value=(1, 9, 9)))
        self.iniciar(patch("subprocess.Popen", side_effect=AssertionError("processo real")))
        self.iniciar(patch.object(atualizacao_linux, "_abre_aqui", side_effect=abre_de_verdade))
        self.meta = manifesto()
        self.dados_arquivo = b"exemplo"
        self.limitado = False
        self.pagina = releases.SITE + "/tag/v1.10.0"
        self.sha256 = hashlib.sha256(b"exemplo").hexdigest().encode() + b"  pacote\r\n"
        self.tamanho = str(len(b"exemplo"))
        self.abrir = self.iniciar(patch.object(releases, "_abrir", side_effect=self.servidor))

    def servidor(self, url, arquivo=False, metodo="GET"):
        if url == releases.API + "/latest":
            if self.limitado:
                raise releases.Limite("limite")
            return io.BytesIO(json.dumps(self.meta).encode())
        site = releases.SITE + "/download/v1.10.0/"
        nomes = [a["name"] for a in manifesto()["assets"]]
        if url == releases.SITE + "/latest":
            self.assertEqual(metodo, "HEAD")
            corpo, final = b"", self.pagina
        elif url in [site + n + ".sha256" for n in nomes]:
            corpo, final = self.sha256, url
        else:
            self.assertIn(url, [site + n for n in nomes])
            corpo, final = self.dados_arquivo if metodo == "GET" else b"", url
        self.assertEqual(arquivo, url != releases.SITE + "/latest")
        return urllib.response.addinfourl(io.BytesIO(corpo), {"Content-Length": self.tamanho}, final)

    def test_so_consulta_metadados_e_escolhe_pacote(self):
        for win, nome in ((True, "Fio-1.10.0-setup.exe"), (False, "fio-1.10.0-linux.tar.gz")):
            sistema.WINDOWS = win
            oferta = releases.procurar()
            self.assertEqual(oferta["_pacote"].nome, nome)
            self.assertEqual(oferta["versao"], "1.10.0")
            self.assertTrue(oferta["link"].endswith("/releases/tag/v1.10.0"))
        self.assertEqual(self.abrir.call_count, 2)
        self.abrir.assert_called_with(releases.API + "/latest")

    def test_consulta_limitada_usa_o_site_e_da_a_mesma_oferta(self):
        for win in (True, False):
            sistema.WINDOWS = win
            self.limitado = False
            pela_api = releases.procurar()
            self.limitado = True
            self.assertEqual(releases.procurar(), pela_api)
        with patch.object(atualizacao_linux, "instalar", return_value="/fio/novo"):
            self.assertEqual(releases.instalar(releases.procurar(), Mock()), "/fio/novo")
        self.pagina = releases.SITE + "/tag/v1.9.9"
        self.assertEqual(releases.procurar()["estado"], "em_dia")

    def test_site_com_dados_incompletos_nao_oferece_nada(self):
        self.limitado = True
        for alteracao in ({"pagina": releases.SITE}, {"pagina": releases.SITE + "/tag/v2.0.0-beta"},
                          {"pagina": "https://github.com/outra/coisa/releases/tag/v1.10.0"}, {"sha256": b""},
                          {"sha256": b"\xff\xfe"}, {"sha256": b"123  pacote"}, {"tamanho": None}, {"tamanho": "0"},
                          {"tamanho": "abc"}, {"tamanho": str(releases.LIMITE + 1)}):
            with self.subTest(alteracao=alteracao), patch.multiple(self, **alteracao), self.assertRaises(releases.Erro):
                releases.procurar()

    def test_so_403_e_429_contam_como_limite(self):
        self.abrir.side_effect = ABRIR
        for codigo, limite in ((403, True), (429, True), (404, False), (500, False)):
            erro = urllib.error.HTTPError(releases.API, codigo, "", {}, io.BytesIO())
            with patch.object(releases.urllib.request.OpenerDirector, "open", side_effect=erro):
                with self.subTest(codigo=codigo), self.assertRaises(releases.Erro) as c:
                    releases._abrir(releases.API + "/latest")
                self.assertEqual(isinstance(c.exception, releases.Limite), limite)
                # o site também recusou: a mensagem chega à tela, sem repetir para sempre
                with self.assertRaises(releases.Erro):
                    releases.procurar()

    def test_nao_oferece_downgrade_nem_versao_igual(self):
        for tag in ("v1.9.9", "1.9.8", "v1.0.91"):
            self.meta.update(tag_name=tag, assets=[])
            self.assertEqual(releases.procurar()["estado"], "em_dia")

    def test_descarta_rascunhos_pre_lancamentos_e_metadados_incompletos(self):
        for alteracao in ({"draft": True}, {"prerelease": True}, {"tag_name": "v2.0.0-beta"},
                          {"tag_name": "v2.0.0/extra"}, {"assets": []}, {"assets": None}):
            self.meta = {**manifesto(), **alteracao}
            with self.subTest(alteracao=alteracao), self.assertRaises(releases.Erro):
                releases.procurar()
        for alteracao in ({"name": "outro.tar.gz"}, {"state": "new"}, {"size": 0}, {"size": "7"},
                          {"size": releases.LIMITE + 1}, {"digest": None}, {"digest": "sha256:123"}):
            self.meta = manifesto()
            self.meta["assets"][0].update(alteracao)
            with self.subTest(alteracao=alteracao), self.assertRaises(releases.Erro):
                releases.procurar()

    def test_download_interrompido_corrompido_ou_excedente(self):
        oferta = releases.procurar()
        with patch.object(atualizacao_linux, "instalar") as instalador:
            for dados in (b"ex", b"mudados", b"exemplos"):
                self.dados_arquivo = dados
                with self.subTest(dados=dados), self.assertRaises(releases.Erro):
                    releases.instalar(oferta, Mock())
                self.assertFalse(list(self.home.glob("fio-atualizacao-*")))
            instalador.assert_not_called()

    def test_windows_verifica_e_entrega_o_arquivo_ao_instalador(self):
        sistema.WINDOWS = True
        self.dados_arquivo = b"x" * 524288
        self.meta = manifesto(self.dados_arquivo)
        oferta = releases.procurar()
        progresso = []
        with patch("subprocess.Popen") as executar:
            self.assertIsNone(releases.instalar(oferta, progresso.append))
        self.assertEqual(progresso[-2:], [100, None])
        self.abrir.assert_called_with(releases.SITE + "/download/v1.10.0/Fio-1.10.0-setup.exe", arquivo=True)
        executar.assert_called_once()
        comando = executar.call_args.args[0][-1]
        self.assertLess(comando.index("WaitForExit"), comando.index("Get-FileHash"))
        self.assertLess(comando.index("Get-FileHash"), comando.index("Start-Process"))
        for trecho in ("/REABRIR=1", "/CURRENTUSER", "Remove-Item", "d''água", oferta["_pacote"].sha256):
            self.assertIn(trecho, comando)

    def test_pasta_local_rejeita_troca_do_arquivo_depois_da_oferta(self):
        setup = self.home / "Fio-1.10.0-setup.exe"
        for conteudo in (b"versao original", b"outra versao"):
            setup.write_bytes(conteudo)
            Path(str(setup) + ".sha256").write_text(hashlib.sha256(conteudo).hexdigest())
            if conteudo == b"versao original":
                oferta = atualizacao.procurar(str(self.home))
                with patch("subprocess.Popen") as executar:
                    atualizacao.instalar_quando_fechar(oferta["_setup"], esperado=oferta["_hash"])
                    self.assertNotIn("Remove-Item", executar.call_args.args[0][-1])
        with self.assertRaises(ValueError):
            atualizacao.instalar_quando_fechar(oferta["_setup"], esperado=oferta["_hash"])
        self.abrir.assert_not_called()

    @unittest.skipUnless(sys.platform.startswith("linux"), "instalação do Linux")
    def test_linux_muda_atalho_sem_alterar_o_clone_e_os_dados(self):
        self.dados_arquivo = empacotar()
        self.meta = manifesto(self.dados_arquivo)
        clone = self.home / "clone"
        self.iniciar(patch.object(sistema, "AQUI", str(clone)))
        (clone / ".git").mkdir(parents=True)
        (clone / "bin").mkdir()
        (clone / "bin/fio").write_bytes(b"meu trabalho")
        atalho = self.home / ".local/bin/fio"
        atalho.parent.mkdir(parents=True)
        atalho.symlink_to(clone / "bin/fio")
        menu = self.dados / "applications/fio.desktop"
        menu.parent.mkdir(parents=True)
        menu.write_text(f"[Desktop Entry]\nExec={clone}/bin/fio\n")
        estado = self.dados / "fio/state.json"
        estado.parent.mkdir()
        estado.write_bytes(b"minhas tarefas")
        app = atualizacao_linux.destino()
        for _ in range(2):  # primeira instalação e troca da pasta já instalada
            self.assertEqual(releases.instalar(releases.procurar(), Mock()), str(app / "bin/fio"))
            self.assertEqual(atalho.resolve(), app / "bin/fio")
            self.assertIn(f'Exec="{app}/bin/fio"', menu.read_text())
            self.assertTrue(os.access(atalho, os.X_OK))
            self.assertEqual((app / "VERSAO").read_text(), "1.10.0")
            self.assertEqual((clone / "bin/fio").read_bytes(), b"meu trabalho")
            self.assertEqual(estado.read_bytes(), b"minhas tarefas")
            self.assertEqual(list(app.parent.iterdir()), [app])

    @unittest.skipUnless(sys.platform.startswith("linux"), "instalação do Linux")
    def test_reverte_versao_e_atalhos_se_nao_puder_concluir(self):
        app = atualizacao_linux.destino()
        (app / "bin").mkdir(parents=True)
        (app / "VERSAO").write_text("1.9.9")
        (app / "bin/fio").write_bytes(b"anterior")
        self.dados_arquivo = empacotar()
        self.meta = manifesto(self.dados_arquivo)
        # Um comando de outro programa não pode ser apagado.
        conflito = self.home / ".local/bin/fio-slack"
        conflito.parent.mkdir()
        conflito.write_text("personalizado")
        with self.assertRaises(releases.Erro):
            releases.instalar(releases.procurar(), Mock())
        self.assertEqual((app / "bin/fio").read_bytes(), b"anterior")
        self.assertEqual(conflito.read_text(), "personalizado")
        self.assertFalse((conflito.parent / "fio").is_symlink())
        self.assertEqual(list(app.parent.iterdir()), [app])

    @unittest.skipUnless(sys.platform.startswith("linux"), "instalação do Linux")
    def test_recusa_caminhos_links_e_versao_errada(self):
        link = tarfile.TarInfo("fio-1.10.0-linux/bin/outro")
        link.type = tarfile.SYMTYPE
        link.linkname = str(self.home)
        for arquivo in (empacotar(tarfile.TarInfo("fio-1.10.0-linux/../fora")), empacotar(link),
                        empacotar(tarfile.TarInfo("/fora")), empacotar(versao="1.0.0"), empacotar(principal=b"def invalida("),
                        b"corrompido"):
            self.dados_arquivo = arquivo
            self.meta = manifesto(arquivo)
            with self.assertRaises(releases.Erro):
                releases.instalar(releases.procurar(), Mock())
            self.assertFalse(atualizacao_linux.destino().exists())

    @unittest.skipUnless(sys.platform.startswith("linux"), "instalação do Linux")
    def test_versao_que_nao_abre_aqui_nao_troca_a_pasta(self):
        # A sintaxe passa, mas falta um módulo: depois da troca, a pessoa ficaria sem Fio.
        app = atualizacao_linux.destino()
        (app / "bin").mkdir(parents=True)
        (app / "VERSAO").write_text("1.9.9")
        (app / "bin/fio").write_bytes(b"anterior")
        self.dados_arquivo = empacotar(principal=b"import modulo_que_nao_existe\n")
        self.meta = manifesto(self.dados_arquivo)
        with self.assertRaisesRegex(releases.Erro, "não abre neste computador"):
            releases.instalar(releases.procurar(), Mock())
        self.assertEqual((app / "bin/fio").read_bytes(), b"anterior")
        self.assertEqual(list(app.parent.iterdir()), [app])

    @unittest.skipUnless(sys.platform.startswith("linux"), "instalação do Linux")
    def test_copia_sem_versao_se_atualiza_pela_versao_do_codigo(self):
        # O ZIP do GitHub instalado pelo instalar.sh não traz o VERSAO.
        app = atualizacao_linux.destino()
        (app / "bin").mkdir(parents=True)
        (app / "fio").mkdir()
        (app / "bin/fio").write_bytes(b"anterior")
        self.iniciar(patch.object(sistema, "AQUI", str(app)))
        self.dados_arquivo = empacotar()
        self.meta = manifesto(self.dados_arquivo)
        (app / "fio/__init__.py").write_text('__version__ = "2.0.0"\n')
        with self.assertRaisesRegex(releases.Erro, "mais recente"):
            releases.instalar(releases.procurar(), Mock())
        (app / "fio/__init__.py").write_text('__version__ = "1.9.9"\n')
        self.assertEqual(releases.instalar(releases.procurar(), Mock()), str(app / "bin/fio"))
        self.assertEqual((app / "VERSAO").read_text(), "1.10.0")

    @unittest.skipUnless(sys.platform.startswith("linux"), "instalação do Linux")
    def test_atalhos_com_aspas_e_o_slack_do_clone_vao_para_a_copia(self):
        # O instalar.sh grava o Exec entre aspas; o Slack do menu e os links slack:// apontavam para o clone.
        clone = self.home / "meu clone"
        self.iniciar(patch.object(sistema, "AQUI", str(clone)))
        (clone / ".git").mkdir(parents=True)
        apps = self.dados / "applications"
        apps.mkdir(parents=True)
        menu, slack, outro = apps / "fio.desktop", apps / "slack.desktop", apps / "com.slack.Slack.desktop"
        menu.write_text(f'[Desktop Entry]\nExec="{clone}/bin/fio"\n')
        slack.write_text(f'[Desktop Entry]\nExec="{clone}/bin/fio-slack" %U\nMimeType=x-scheme-handler/slack;\n')
        outro.write_text("[Desktop Entry]\nExec=/usr/bin/flatpak run com.slack.Slack %U\n")
        self.dados_arquivo = empacotar()
        self.meta = manifesto(self.dados_arquivo)
        app = atualizacao_linux.destino()
        releases.instalar(releases.procurar(), Mock())
        self.assertEqual(menu.read_text(), f'[Desktop Entry]\nExec="{app}/bin/fio"\n')
        self.assertEqual(slack.read_text(),
                         f'[Desktop Entry]\nExec="{app}/bin/fio-slack" %U\nMimeType=x-scheme-handler/slack;\n')
        self.assertEqual(outro.read_text(), "[Desktop Entry]\nExec=/usr/bin/flatpak run com.slack.Slack %U\n")

    def nucleo(self):
        app = Nucleo()
        with patch("fio.nucleo.Store"), patch("fio.nucleo.tema_mod.carregar"):
            app._iniciar_nucleo()
        app._na_ui = lambda fn, *args: fn(*args)
        app._depois = Mock()
        app._sair = Mock()
        app.store.config.return_value = {"atualizacoes_pasta": None}
        self.iniciar(patch("fio.nucleo._bg", side_effect=lambda fn: fn()))
        return app

    def test_nucleo_exige_confirmacao_da_mesma_oferta_e_bloqueia_duplicatas(self):
        app = self.nucleo()
        terminou = threading.Event()
        app._sair = terminou.set
        app._vigiar_atualizacao()
        app._depois.assert_called_once_with(30 * 60 * 1000, app._vigiar_atualizacao)
        oferta = app._atualizacao_publica()
        self.assertNotIn("_pacote", oferta)
        self.assertNotIn("sha256", json.dumps(oferta))
        numero = oferta["oferta"]

        def enviar(acao, valor):
            app._mensagem(json.dumps({"action": "atualizacao_" + acao, "oferta": valor}))

        enviar("depois", numero)
        self.assertTrue(app._atualizacao_publica()["depois"])
        enviar("procurar", None)
        # a mesma versão e o mesmo pacote (a busca de 30 em 30 min): o diálogo aberto continua valendo
        self.assertEqual(app._atualizacao_publica()["oferta"], numero)
        self.meta = manifesto(b"outro pacote")   # o pacote mudou: a confirmação antiga não vale mais
        enviar("procurar", None)
        self.assertTrue(app._atualizacao_publica()["depois"])
        with patch.object(releases, "instalar", return_value="/fio/novo") as instalar:
            enviar("instalar", None)
            enviar("instalar", numero)
            instalar.assert_not_called()
            nova = app._atualizacao_publica()["oferta"]
            enviar("instalar", nova)
            enviar("instalar", nova)
            enviar("procurar", None)
            self.assertTrue(terminou.wait(timeout=3))
            instalar.assert_called_once()
            self.assertEqual(app._reiniciar, "/fio/novo")
            self.assertEqual(self.abrir.call_count, 3)

    def test_busca_na_pasta_e_retorno_ao_github(self):
        sistema.WINDOWS = True
        app = self.nucleo()
        app._vigiar_atualizacao()
        anterior = app._atualizacao_publica()
        self.assertTrue(anterior["windows"])
        with patch.object(atualizacao, "escolher_pasta", return_value=None):
            app._mensagem('{"action":"atualizacao_pasta"}')
            self.assertEqual(anterior, app._atualizacao_publica())
            app.store.set_config.assert_not_called()
        with patch.object(atualizacao, "escolher_pasta", return_value=str(self.home)):
            app._mensagem('{"action":"atualizacao_pasta"}')
            app.store.set_config.assert_called_once_with({"atualizacoes_pasta": str(self.home)})
            self.assertEqual(app._atualizacao_publica()["estado"], "vazia")
            self.abrir.assert_called_once_with(releases.API + "/latest")
        app.store.config.return_value["atualizacoes_pasta"] = str(self.home)
        app._mensagem('{"action":"atualizacao_pasta_padrao"}')
        app.store.set_config.assert_called_with({"atualizacoes_pasta": None})
        self.assertIsNone(app._atualizacao_publica()["pasta"])
        self.assertEqual(app._atualizacao_publica()["estado"], "nova")
        self.assertEqual(self.abrir.call_count, 2)

    def test_falha_na_instalacao_mantem_aberto_e_permite_nova_busca(self):
        app = self.nucleo()
        app._vigiar_atualizacao()
        self.dados_arquivo = b"incompleto"
        concluiu = threading.Event()
        app._js = lambda nome, dados: concluiu.set() if dados.get("falhou") else None
        app._instalar_atualizacao(app._atualizacao_publica()["oferta"])
        self.assertTrue(concluiu.wait(timeout=3))
        app._sair.assert_not_called()
        self.assertIsNone(app._reiniciar)
        self.assertEqual(app._atualizacao_publica()["estado"], "erro")
        app._mensagem('{"action":"atualizacao_procurar"}')
        self.assertEqual(app._atualizacao_publica()["estado"], "nova")

    def test_previa_nao_consulta_rede_e_atualizador_pode_ser_desligado(self):
        app = self.nucleo()
        for modo in ({"FIO_ATUALIZACAO": "0"}, {"FIO_ATUALIZACAO": "", "FIO_APP_ID": "io.writechoice.fio.teste"}):
            with patch.dict(os.environ, modo):
                self.assertFalse(atualizacao.disponivel())
                app._mensagem('{"action":"atualizacao_procurar"}')
        self.abrir.assert_not_called()


class Rede(unittest.TestCase):
    def test_rede_e_limites_da_api(self):
        with patch("urllib.request.build_opener") as cliente:
            for erro, mensagem in ((urllib.error.URLError("offline"), "conexão"), (TimeoutError(), "conexão"),
                                   (urllib.error.HTTPError("", 403, "", {}, None), "limitou"),
                                   (urllib.error.HTTPError("", 404, "", {}, None), "Nenhuma versão")):
                cliente.return_value.open.side_effect = erro
                with self.assertRaisesRegex(releases.Erro, mensagem):
                    releases.procurar()
            req = cliente.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, "https://api.github.com/repos/LucasLomiento/fio/releases/latest")
            self.assertNotIn("Authorization", req.headers)

    def test_redirecionamento_fora_do_github(self):
        handler = releases._Redirecionamento()
        for destino in ("https://exemplo.com/fio", "http://github.com/outro"):
            with self.assertRaises(releases.Erro):
                handler.redirect_request(None, None, 302, "", {}, destino)


if __name__ == "__main__":
    unittest.main(verbosity=2)
