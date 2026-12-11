# Monta o instalador do Fio para Windows: dist\Fio-<versão>-setup.exe.
# Precisa do Python 3.12 (python.org) e do Inno Setup 6 (jrsoftware.org). Roda no Windows:
#   powershell -ExecutionPolicy Bypass -File pacote\windows\montar.ps1
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raiz = (Resolve-Path "$PSScriptRoot\..\..").Path
$build = Join-Path $raiz 'build\windows'
$py = (Get-Command py -ErrorAction SilentlyContinue)
if ($py) { $python = @('py', '-3.12') } else { $python = @('python') }

if (-not (Test-Path "$build\venv\Scripts\python.exe")) {
  & $python[0] $python[1..9] -m venv "$build\venv"
}
$vpy = "$build\venv\Scripts\python.exe"
& $vpy -m pip install -q --disable-pip-version-check -r "$PSScriptRoot\requisitos.txt"
if ($LASTEXITCODE -ne 0) { throw 'pip falhou' }

$ver = & $vpy -c "import sys; sys.path.insert(0, r'$raiz'); import fio; print(fio.__version__)"
$partes = ($ver.Split('.') + @('0','0','0','0'))[0..3] -join ', '
@"
VSVersionInfo(
  ffi=FixedFileInfo(filevers=($partes), prodvers=($partes)),
  kids=[StringFileInfo([StringTable('041604b0', [
    StringStruct('CompanyName', 'WriteChoice'),
    StringStruct('FileDescription', 'Fio'),
    StringStruct('FileVersion', '$ver'),
    StringStruct('ProductName', 'Fio'),
    StringStruct('ProductVersion', '$ver')])]),
    VarFileInfo([VarStruct('Translation', [1046, 1200])])]
)
"@ | Set-Content -Encoding UTF8 "$PSScriptRoot\versao.txt"

Push-Location $raiz   # o PyInstaller recusa rodar de C:\Windows\System32
& $vpy -m PyInstaller --noconfirm --clean --log-level WARN --distpath "$build\dist" --workpath "$build\work" "$PSScriptRoot\fio.spec"
$codigo = $LASTEXITCODE
Pop-Location
if ($codigo -ne 0) { throw 'PyInstaller falhou' }

$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
          "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'não achei o Inno Setup 6 (ISCC.exe)' }
$env:FIO_VERSAO = $ver
& $iscc /Q "$PSScriptRoot\fio.iss"
if ($LASTEXITCODE -ne 0) { throw 'Inno Setup falhou' }
$saida = Join-Path $raiz "dist\Fio-$ver-setup.exe"
(Get-FileHash -Algorithm SHA256 $saida).Hash.ToLower() + "  Fio-$ver-setup.exe" | Set-Content -Encoding ASCII "$saida.sha256"
"pronto: $saida ($([math]::Round((Get-Item $saida).Length / 1MB, 1)) MB)"
