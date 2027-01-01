"""Extração de caminhos de comandos fictícios. Não depende do sistema que executa o teste."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fio.comandos_projeto import caminhos


class ComandosProjeto(unittest.TestCase):
    def windows(self, comando):
        return list(caminhos(comando, r"D:\Trabalho\Mintlify", windows=True))

    def test_powershell_literais_e_aspas(self):
        for verbo in ("Set-Location", "sl", "CD", "chdir", "Push-Location", "pushd"):
            with self.subTest(verbo=verbo):
                self.assertEqual(self.windows(verbo + r' -LiteralPath "C:\Work\Palo Alto [docs]"'),
                                 [r"C:\Work\Palo Alto [docs]"])
        self.assertEqual(self.windows(r"Set-Location -Path '..\D''Água; edição & links'"),
                         [r"D:\Trabalho\D'Água; edição & links"])
        self.assertEqual(self.windows("sl ..\\Palo\x60 Alto"),
                         [r"D:\Trabalho\Palo Alto"])

    def test_encadeados_e_pilha(self):
        comando = r"""
            sl ..\Clientes
            push-location '.\Palo Alto' ; git -C docs -C v2 status
            Get-Content -Raw -LiteralPath .\guia.md | Out-String
            Pop-Location && SET-CONTENT -Path ../notas.txt -Value 'cd C:\Outra'
        """
        self.assertEqual(self.windows(comando), [
            r"D:\Trabalho\Clientes", r"D:\Trabalho\Clientes\Palo Alto",
            r"D:\Trabalho\Clientes\Palo Alto\docs", r"D:\Trabalho\Clientes\Palo Alto\docs\v2",
            r"D:\Trabalho\Clientes\Palo Alto\guia.md", r"D:\Trabalho\notas.txt"])

    def test_cmd_e_powershell_com_comando_explicito(self):
        self.assertEqual(self.windows(r'cmd.exe /d /c cd /d "E:\Palo Alto"'), [r"E:\Palo Alto"])
        self.assertEqual(self.windows(r"""pwsh -NoProfile -Command "sl 'E:\Palo Alto'; git -C .\pages status" """),
                         [r"E:\Palo Alto", r"E:\Palo Alto\pages"])
        self.assertEqual(self.windows(r"""& 'C:\Tools\git.exe' -C 'E:\Palo Alto' status"""), [r"E:\Palo Alto"])

    def test_unc_e_prefixos_estendidos(self):
        for pasta in (r"\\?\D:\Work\Palo Alto", r"\\?\UNC\wsl$\Ubuntu\home\ana\projeto",
                      r"\\wsl.localhost\Ubuntu\home\ana\projeto", r"\\wsl$\Ubuntu\home\ana\projeto"):
            self.assertEqual(self.windows(f'cd "{pasta}"'), [pasta])

    def test_evitar_falsos_positivos(self):
        for comando in (r'Write-Output "antes; cd D:\Pasta"', r'Write-Host x # ; sl D:\Pasta',
                        r'git -c core.autocrlf=true status', r'Get-Content -Path $env:PROJETO',
                        r"cd '$outra'; git -C relativa status", r"cd %DIRETORIO%",
                        r"Set-Location 'sem fim", r"Set-Location HKCU:\Software", r"Set-Location C:relativa",
                        "Write-Host @'\ncd C:\\Pasta\n'@", r'Set-Content "" "C:\Pasta"'):
            with self.subTest(comando=comando):
                self.assertEqual(self.windows(comando), [])

    def test_til_usa_apenas_a_home_fornecida_pela_sessao(self):
        self.assertEqual(list(caminhos("cd ~/Work", "/mnt/d/docs", windows=False, home="/home/ana")),
                         ["/home/ana/Work"])
        self.assertEqual(list(caminhos(r"cd ~\Work", r"D:\docs", windows=True, home=r"C:\Users\Ana")),
                         [r"C:\Users\Ana\Work"])
        self.assertFalse(self.windows("cd ~/Work"))
        self.assertFalse(list(caminhos("cd ~outra/Work", "/mnt/d/docs", windows=False, home="/home/ana")))

    def test_posix_e_wsl(self):
        def wsl(comando):
            return list(caminhos(comando, "/home/ana/work", windows=False))
        self.assertEqual(wsl('cd "../Palo Alto" && cp a /mnt/c/Work/solto/b'),
                         ["/home/ana/Palo Alto", "/home/ana/Palo Alto/a", "/mnt/c/Work/solto/b"])
        self.assertEqual(wsl("git -C /mnt/d/Docs\\ Cliente status; ls ./links"),
                         ["/mnt/d/Docs Cliente", "/home/ana/work/links"])
        self.assertEqual(wsl("cd repo && python - <<'PY'\ncd outro\nPY"), ["/home/ana/work/repo"])
        self.assertEqual(wsl("echo 'cd inventado'; # cd outro\nls ../arquivo"), ["/home/ana/arquivo"])


if __name__ == "__main__":
    unittest.main()
