"""Perfis isolados para testar com o Slack. Os testes não abrem uma conta."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import nucleo, sistema, store
from teste import previa_local


class Previa(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.pasta = Path(self.tmp.name)
        self.origem = self.pasta / "fio"
        self.origem.mkdir()
        self.dados = {"config": {"idioma": "pt", "vista": {"fila": "agora"}},
                      "seguidas": {"C1:2.0": {"channel": "C1", "thread_ts": "2.0", "name": "#time",
                                             "caderno": {"titulo": "velho"}, "mensagens": [{"text": "velha"}],
                                             "analise": {"titulo": "velho"}, "last_ts": 10, "lido_claude_em": 9},
                                   "D1": {"notas": True, "channel": "D1"}},
                      "pend_cache": {"id": 32}, "rascunhos": {"r": {"texto": "original"}},
                      "rotinas": {"r": {"id": "r", "nome": "Resumo", "hora": "12:00", "desde": 2,
                                        "destino": {"nome": "#time", "channel": "C1", "tipo": "canal"},
                                        "repete": {"cada": "dia"}, "vezes": {},
                                        "modelos": [{"texto": "meu exemplo", "ts": "2.0"}]}}}
        (self.origem / "state.json").write_text(json.dumps(self.dados))
        (self.origem / "estilo.json").write_text('{"guia":"original"}')
        env = patch.dict(os.environ, XDG_RUNTIME_DIR=str(self.pasta))
        env.start()
        self.addCleanup(env.stop)

    def test_reinicia_sem_cache_mantem_agente_e_ao_fechar_remove_tudo(self):
        perfis = []
        def iniciar(env):
            raiz = Path(env["XDG_DATA_HOME"]).parent
            self.assertTrue(all(not p.exists() and p != raiz for p in perfis))
            self.assertEqual(raiz.stat().st_mode & 0o777, 0o700)
            self.assertTrue(all(Path(env[k]).parent == raiz for k in ("XDG_CACHE_HOME", "XDG_STATE_HOME")))
            with patch.dict(os.environ, env, clear=True):
                self.assertTrue(sistema.previa_temporaria())
            perfis.append(raiz)
            arq = raiz / "dados/fio/state.json"
            d = store._interpretar(arq.read_text())
            self.assertEqual(set(d["seguidas"]), {"C1:2.0"})
            c = d["seguidas"]["C1:2.0"]
            self.assertEqual([c["last_ts"], c["analise"], c["mensagens"], c["caderno"]], [0, None, [], None])
            self.assertFalse(d["rascunhos"] or d["pend_cache"])
            self.assertEqual(d["rotinas"]["r"]["modelos"][0]["texto"], "meu exemplo")
            self.assertEqual((arq.parent/"estilo.json").read_text(), '{"guia":"original"}')
            cfg = d["config"]
            if len(perfis) == 1:
                self.assertTrue(cfg["claude_auto"])
                self.assertEqual(cfg["agente"]["tipo"], "codex")
                cfg.update(agente={"tipo": "claude", "modelo": "opus"}, claude_auto=False)
                cfg["vista"]["esforco"] = "high"
                d["rascunhos"]["r"] = {"texto": "temporário"}
                c["mensagens"].append({"text": "nova"})
                arq.write_text(json.dumps(d))
                (arq.parent/"estilo.json").write_text("{}")
                return sistema.REINICIAR_PREVIA
            self.assertFalse(cfg["claude_auto"])
            self.assertEqual(cfg["agente"]["modelo"], "opus")
            self.assertEqual(cfg["vista"], {"fila": "agora", "esforco": "high"})
            return 0
        self.assertEqual(previa_local.executar(self.origem, {"agente": {"tipo": "codex"}}, iniciar), 0)
        self.assertEqual(len(perfis), 2)
        self.assertEqual(list(self.pasta.iterdir()), [self.origem])
        self.assertEqual(json.loads((self.origem / "state.json").read_text()), self.dados)

    def test_erro_ao_abrir_tambem_remove_a_pasta(self):
        with self.assertRaises(OSError):
            previa_local.executar(self.origem, {}, Mock(side_effect=OSError))
        self.assertEqual(list(self.pasta.iterdir()), [self.origem])

    def test_pedido_de_reset_so_vale_na_previa(self):
        n = nucleo.Nucleo.__new__(nucleo.Nucleo)
        n._sair = Mock()
        for app, teste in (("io.writechoice.fio","1"), ("io.writechoice.fio.previa","0"),
                           ("io.writechoice.fio.previa","1")):
            with patch.dict(os.environ, FIO_APP_ID=app, FIO_PREVIA_TEMPORARIA=teste):
                n._mensagem('{"action":"reiniciar_previa"}')
                self.assertEqual(n._sair.called, app.endswith(".previa") and teste=="1")
        self.assertTrue(n._reiniciar_previa)


if __name__ == "__main__":
    unittest.main()
