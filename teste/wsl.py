"""Testes do leitor local. Todas as distribuições e conversas são fictícias."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio import projetos, rotinas, sistema, wsl

T = "2026-12-30T20:15:00Z"


class Caminhos(unittest.TestCase):
    def test_conta_padrao_e_falhas_independentes(self):
        nomes = "Ubuntu-24.04\r\nOutra\r\nDebian\r\ndocker-desktop-data\r\n..\\perigo\r\n"
        respostas = [SimpleNamespace(returncode=0, stdout=nomes.encode("utf-16-le")),
                     SimpleNamespace(returncode=0, stdout=b"/home/ana\n"),
                     subprocess.TimeoutExpired("wsl", 8),
                     SimpleNamespace(returncode=0, stdout=b"/root\n")]
        wsl._distribuicoes.cache_clear()
        self.addCleanup(wsl._distribuicoes.cache_clear)
        with patch.object(sistema, "WINDOWS", True), patch.dict(os.environ, FIO_SEM_WSL="0"), \
                patch.object(wsl.subprocess, "run", side_effect=respostas) as executar, \
                patch.object(wsl, "_montagem", return_value="/mnt"), patch.object(wsl.time, "monotonic", return_value=12):
            self.assertEqual(wsl.distribuicoes(), (wsl.Distro("Ubuntu-24.04","/home/ana"), wsl.Distro("Debian","/root")))
            self.assertEqual(len(wsl.distribuicoes()), 2)
            self.assertEqual(executar.call_count, 4)
            self.assertEqual(executar.call_args_list[1].args[0][1:],
                             ["--distribution", "Ubuntu-24.04", "--exec", "/usr/bin/printenv", "HOME"])
            self.assertTrue(all(not c.kwargs.get("shell") for c in executar.call_args_list))
            with patch.dict(os.environ, FIO_SEM_WSL="1"):
                self.assertEqual(wsl.distribuicoes(), ())

    def test_prefixos_longos_e_distribuicoes(self):
        d = wsl.Distro("Ubuntu", "/home/ana")
        self.assertEqual(d.windows("/mnt/d/Work/Docs/../Palo Alto"), r"D:\Work\Palo Alto")
        self.assertEqual(d.windows("/mnt/c/../d/A"), r"D:\A")
        self.assertEqual(d.windows("/home/ana/Work"), r"\\wsl$\Ubuntu\home\ana\Work")
        self.assertEqual(wsl.chave(r"\\?\D:\WORK\.\Palo Alto"), wsl.chave("d:/Work/Palo Alto"))
        self.assertEqual(wsl.chave(r"\\?\UNC\wsl.localhost\ubuntu\home\ana\Work"),
                         wsl.chave(d.windows("/home/ana/Work")))
        self.assertNotEqual(wsl.chave(r"\\wsl$\Debian\home\ana\Work"), wsl.chave(d.windows("/home/ana/Work")))
        self.assertNotEqual(wsl.chave(r"\\wsl$\Ubuntu\home\ana\work"), wsl.chave(d.windows("/home/ana/Work")))
        self.assertEqual(wsl.normal(r"\\?\UNC\servidor\pasta\arquivo"), r"\\servidor\pasta\arquivo")
        self.assertIsNone(d.windows("/home/ana/..\\..\\outra"))

    def test_montagem_personalizada_e_desativada(self):
        for linha, esperado in [("root = /discos/", r"C:\Work"), ("enabled=false", r"\\wsl$\D\discos\c\Work")]:
            with patch("builtins.open", return_value=io.StringIO("[automount]\n" + linha)):
                d = wsl.Distro("D", "/home/ana", wsl._montagem("D"))
            self.assertEqual(d.windows("/discos/c/Work"), esperado)

    def test_pasta_colada_nao_adivinha_distribuicao(self):
        distros = [wsl.Distro(nome, "/home/ana") for nome in ("Ubuntu", "Debian")]
        with patch.object(sistema, "WINDOWS", True), patch.object(wsl, "distribuicoes", return_value=distros), \
                patch.object(os.path, "isdir", return_value=True):
            self.assertEqual(projetos.normal("/mnt/c/Work"), r"C:\Work")
            self.assertEqual(projetos.normal(r"\\wsl.localhost\Ubuntu\mnt\c\Work"), r"C:\Work")
            self.assertEqual(projetos.normal(r"\\?\UNC\wsl$\Debian\mnt\d\Work"), r"D:\Work")
            with self.assertRaisesRegex(ValueError, "WSL"):
                rotinas._pastas(["/home/ana/Work"], [])
            distros.pop()
            self.assertEqual(projetos.normal("/home/ana/Work"), r"\\wsl$\Ubuntu\home\ana\Work")

    @unittest.skipUnless(sistema.WINDOWS, "requer as funções de caminho do Python Windows")
    def test_alias_unc_e_windows_em_uma_sessao(self):
        d = wsl.Distro("Ubuntu", "/home/ana")
        with patch.object(wsl, "distribuicoes", return_value=(d,)):
            projeto = projetos.normal(r"\\?\UNC\wsl.localhost\Ubuntu\home\ana\Palo Alto")
        self.assertTrue(projetos.dentro(d.windows("/home/ana/Palo Alto/a"), projeto))
        self.assertFalse(projetos.dentro(d.windows("/home/ana/palo alto/a"), projeto))
        self.assertFalse(projetos.dentro(r"\\wsl$\Outra\home\ana\Palo Alto", projeto))
        self.assertTrue(projetos.dentro(r"\\?\C:\WORK\docs\a", r"c:\Work\Docs"))
        self.assertFalse(projetos.dentro(r"\\?\C:\WORK\docs-old", r"c:\Work\Docs"))


class HistoricosWSL(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(projetos._da_sessao.cache_clear)
        self.base = Path(temp.name).resolve()
        self.projeto = self.base / "Work" / "Palo Alto"
        self.projeto.mkdir(parents=True)
        self.distro = wsl.Distro("Ubuntu", "/home/ana")
        self.home = self.base / "Ubuntu" / "home" / "ana"
        self.win = self.base / "nativo"
        self.linux = ("/mnt/" + self.base.drive[0].lower() + self.projeto.as_posix()[2:]
                      if self.base.drive else "/mnt/d/Work/Palo Alto")
        converter = wsl.Distro.windows

        def mapear(d, caminho):
            # Só substitui o compartilhamento do WSL por um diretório temporário.
            real = converter(d, caminho)
            if real.startswith(d.raiz + "\\"):
                return str(self.base / d.nome / real[len(d.raiz)+1:].replace("\\", "/"))
            if sistema.WINDOWS:
                return real
            return str(self.base / real[3:].replace("\\", "/"))

        for mock in (patch.dict(os.environ, CODEX_HOME=str(self.win / ".codex"), GEMINI_CLI_HOME=str(self.win),
                                CLAUDE_CONFIG_DIR=str(self.win / ".claude")),
                     patch.object(wsl, "distribuicoes", return_value=(self.distro, wsl.Distro("Debian","/home/ana"))),
                     patch.object(wsl.Distro, "windows", mapear), patch.object(projetos, "_git", return_value="")):
            mock.start()
            self.addCleanup(mock.stop)

    def gravar(self, arq, *linhas):
        arq.parent.mkdir(parents=True, exist_ok=True)
        arq.write_text("".join(json.dumps({"timestamp": T, **o}) + "\n" for o in linhas), encoding="utf-8")

    def codex(self, home, inicio, pedido, cmd, resposta):
        self.gravar(home / ".codex" / "sessions" / "2026" / "rollout-abc.jsonl",
                    {"type":"session_meta","payload":{"cwd":inicio}},
                    {"type":"event_msg","payload":{"type":"user_message","message":pedido}},
                    {"type":"response_item","payload":{"type":"function_call","name":"shell_command",
                      "arguments":json.dumps({"command":cmd})}},
                    {"type":"event_msg","payload":{"type":"task_complete","last_agent_message":resposta}})

    def test_ambos_os_sistemas_tres_agentes_e_mencao(self):
        pasta = str(self.projeto)
        self.codex(self.home, "/home/ana/Mintlify", "Atualize os links", f'cd "{self.linux}"', "Links prontos")
        self.gravar(self.home / ".claude" / "projects" / "work" / "x.jsonl",
                    {"type":"user","cwd":"/home/ana","message":{"content":"Revise o menu"}},
                    {"type":"assistant","cwd":"/home/ana","message":{"content":[
                        {"type":"tool_use","name":"Edit","input":{"file_path":self.linux+"/menu.md"}}]}},
                    {"type":"user","cwd":"/home/ana","message":{"content":"Só cite a PaloAlto"}},
                    {"type":"assistant","message":{"content":[{"type":"text","text":"Não incluir ainda"}]}})
        self.gravar(self.home / ".gemini" / "tmp" / "x" / "chats" / "session-abc.json",
                    {"cwd":self.linux, "messages":[{"timestamp":T, "type":"user", "content":"Ajuste o rodapé"}]})
        self.codex(self.win, pasta, "Revisar prévia", "git status", "Prévia pronta")
        r = projetos.feito([pasta], 1)
        self.assertEqual(set(r["fontes"]), {"Codex CLI", "Codex CLI (WSL · Ubuntu)",
                                            "Claude Code (WSL · Ubuntu)", "Gemini CLI (WSL · Ubuntu)"})
        self.assertEqual(len(r["itens"]), 5)
        material = projetos.para_claude(r)
        for texto in ("Links prontos", "Revise o menu", "Ajuste o rodapé", "Prévia pronta"):
            self.assertIn(texto, material)
        self.assertNotIn("Não incluir ainda", material)
        [mencao] = [i for i in r["itens"] if i["revisar"]]
        self.assertIn("Não incluir ainda", projetos.para_claude(r, incluir=[mencao["id"]]))
        self.assertIn(pasta, {p["pasta"] for p in projetos.conhecidas()})

    def test_repositorio_no_linux_nao_mistura_distribuicoes(self):
        pasta = self.home / "Work" / "cliente"
        pasta.mkdir(parents=True)
        self.codex(self.home, "/home/ana", "Editar guia", "cd ~/Work/cliente", "Guia pronto")
        self.codex(self.base / "Debian" / "home" / "ana", "/home/ana/Work/cliente",
                   "Outra tarefa", "pwd", "Outra empresa")
        r = projetos.feito([str(pasta)], 1)
        self.assertEqual(len(r["itens"]), 1)
        self.assertIn("Guia pronto", projetos.para_claude(r))
        self.assertNotIn("Outra empresa", projetos.para_claude(r))

    def test_mesmo_arquivo_nos_dois_sistemas_conserva_a_distribuicao(self):
        self.codex(self.home, self.linux, "Ajustar links", "git status", "Pronto")
        with patch.dict(os.environ, CODEX_HOME=str(self.home / ".codex")):
            r = projetos.feito([str(self.projeto)], 1)
        self.assertEqual([i["agente"] for i in r["itens"]], ["Codex CLI (WSL · Ubuntu)"])

    @unittest.skipUnless(sistema.WINDOWS, "PowerShell no Python Windows")
    def test_powershell_de_outra_pasta_e_caminhos_estendidos(self):
        projeto = str(self.projeto)
        self.codex(self.win, str(self.base), "Atualizar índices",
                   f"Set-Location -LiteralPath '\\\\?\\{projeto}'", "Índices prontos")
        self.gravar(self.win / ".claude" / "projects" / "w" / "c.jsonl",
                    {"type":"user","cwd":str(self.base),"message":{"content":"Ajustar títulos"}},
                    {"type":"assistant","cwd":str(self.base),"message":{"content":[
                        {"type":"tool_use","name":"PowerShell","input":{"command":f"Push-Location '{projeto}'"}}]}})
        r = projetos.feito(["\\\\?\\" + projeto], 1)
        self.assertEqual(len(r["itens"]), 2)
        self.assertIn("Índices prontos", projetos.para_claude(r))

    @unittest.skipUnless(sistema.WINDOWS, "PowerShell no Python Windows")
    def test_codex_comando_interno_e_exemplo_no_diff(self):
        cmd = json.dumps(f"Set-Location -Path '{self.projeto}'")
        self.gravar(self.win / ".codex" / "sessions" / "rollout-ps.jsonl",
                    {"type":"session_meta","payload":{"cwd":str(self.base)}},
                    {"type":"event_msg","payload":{"type":"user_message","message":"Atualize o topo"}},
                    {"type":"response_item","payload":{"type":"custom_tool_call","name":"exec",
                      "input":'await tools.exec_command({cmd:' + cmd + '})'}},
                    {"type":"event_msg","payload":{"type":"user_message","message":"Outro pedido"}},
                    {"type":"response_item","payload":{"type":"custom_tool_call","name":"apply_patch",
                      "input":f"*** Update File: outro.md\n@@\n Set-Location '{self.projeto}'"}})
        r = projetos.feito([str(self.projeto)], 1)
        self.assertEqual([i["titulo"] for i in r["itens"]], ["Atualize o topo"])


if __name__ == "__main__":
    unittest.main()
