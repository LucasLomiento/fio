# Monta o instalador do Fio para Windows: dist\Fio-<versão>-setup.exe (+ .sha256). Fica só o mais novo: os das
# outras versões são apagados depois que o novo sai.
# Precisa do Python 3.12 (python.org, ou o do uv) e do Inno Setup 6 (jrsoftware.org). Roda no Windows:
#   powershell -ExecutionPolicy Bypass -File pacote\windows\montar.ps1
#   powershell -ExecutionPolicy Bypass -File pacote\windows\montar.ps1 -SubirVersao patch
#       só sobe a versão (patch, minor ou major) no fio\__init__.py e para: faça o commit e rode de novo sem ele
#       (o Fio instalado só oferece o instalador novo se a versão for maior)
# Como o pacote/montar.sh do Linux, só monta com fio, ui e pacote\windows salvos no git: o instalador sai do
# último commit, igual ao pacote do Linux da mesma versão.
param(
  [ValidateSet('patch', 'minor', 'major')]
  [string]$SubirVersao
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$raiz = (Resolve-Path "$PSScriptRoot\..\..").Path
$build = Join-Path $raiz 'build\windows'

# --- subir a versão (fio\__init__.py) -------------------------------------------------------------
if ($SubirVersao) {
  $init = Join-Path $raiz 'fio\__init__.py'
  $texto = [System.IO.File]::ReadAllText($init)
  $m = [regex]::Match($texto, '(?m)^(__version__\s*=\s*")(\d+)\.(\d+)\.(\d+)(")')
  if (-not $m.Success) { throw 'não achei __version__ = "x.y.z" em fio\__init__.py' }
  $v = @([int]$m.Groups[2].Value, [int]$m.Groups[3].Value, [int]$m.Groups[4].Value)
  $antiga = $v -join '.'
  switch ($SubirVersao) {
    'major' { $v = @(($v[0] + 1), 0, 0) }
    'minor' { $v = @($v[0], ($v[1] + 1), 0) }
    'patch' { $v = @($v[0], $v[1], ($v[2] + 1)) }
  }
  $texto = $texto.Substring(0, $m.Index) + $m.Groups[1].Value + ($v -join '.') + $m.Groups[5].Value + $texto.Substring($m.Index + $m.Length)
  [System.IO.File]::WriteAllText($init, $texto, (New-Object System.Text.UTF8Encoding $false))
  Write-Host "Versão: $antiga -> $($v -join '.') (fio\__init__.py). Faça o commit e rode de novo, sem o -SubirVersao."
  exit 0
}

# --- só o que está salvo no git ---------------------------------------------------------------------
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'falta o git: o instalador só sai do que está salvo no git' }
# (um aviso do git no stderr não pode virar erro com o 'Stop': conta só o código de saída)
$ErrorActionPreference = 'Continue'
$sujo = & git -C $raiz status --porcelain -- fio ui pacote/windows 2>$null
$codigo = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($codigo -ne 0) {
  # o motivo vem no stderr do git (fora de um clone, ou "dubious ownership" numa pasta da VM ou do WSL): roda de
  # novo só para lê-lo, sem misturar no $sujo (um aviso de CRLF ali viraria "mudanças não salvas")
  $ErrorActionPreference = 'Continue'
  $motivo = (& git -C $raiz status --porcelain -- fio ui pacote/windows 2>&1 |
    Where-Object { $_ -is [System.Management.Automation.ErrorRecord] }) -join "`n"
  $ErrorActionPreference = 'Stop'
  throw "não consegui conferir o git em ${raiz}:`n$motivo"
}
if ($sujo) {
  throw "há mudanças não salvas no git em fio, ui ou pacote\windows: faça o commit antes de montar o instalador`n$($sujo -join "`n")"
}

if (-not (Test-Path "$build\venv\Scripts\python.exe")) {
  # o Python 3.12: $env:FIO_PYTHON, o py do python.org ou o do uv (uv python install 3.12)
  $python = $null
  if ($env:FIO_PYTHON -and (Test-Path $env:FIO_PYTHON)) { $python = @($env:FIO_PYTHON) }
  # (no Windows PowerShell, o que o programa escreve no stderr vira erro com o 'Stop': por isso o try)
  if (-not $python -and (Get-Command py -ErrorAction SilentlyContinue)) {
    try { & py -3.12 -c "pass" 2>$null; if ($LASTEXITCODE -eq 0) { $python = @('py', '-3.12') } } catch { }
  }
  if (-not $python -and (Get-Command uv -ErrorAction SilentlyContinue)) {
    try { $achado = & uv python find 3.12 2>$null; if ($LASTEXITCODE -eq 0 -and $achado) { $python = @($achado) } } catch { }
  }
  if (-not $python) { throw 'falta o Python 3.12 (python.org, ou: uv python install 3.12)' }
  & $python[0] $python[1..9] -m venv "$build\venv"
  if ($LASTEXITCODE -ne 0) { throw 'não consegui criar o ambiente do build' }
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

$saidaDir = Join-Path $raiz 'dist'
New-Item -ItemType Directory -Force $saidaDir | Out-Null

$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
          "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'não achei o Inno Setup 6 (ISCC.exe)' }
$env:FIO_VERSAO = $ver
& $iscc /Q "$PSScriptRoot\fio.iss"
if ($LASTEXITCODE -ne 0) { throw 'Inno Setup falhou' }
$saida = Join-Path $raiz "dist\Fio-$ver-setup.exe"
(Get-FileHash -Algorithm SHA256 $saida).Hash.ToLower() + "  Fio-$ver-setup.exe" | Set-Content -Encoding ASCII "$saida.sha256"
"pronto: $saida ($([math]::Round((Get-Item $saida).Length / 1MB, 1)) MB)"

# só o mais novo fica: os instaladores das outras versões saem (só os deste script, pelo nome)
$nome = Split-Path -Leaf $saida
$antigos = Get-ChildItem $saidaDir -File | Where-Object { $_.Name -match '^Fio-.+-setup\.exe(\.sha256)?$' -and $_.Name -ne $nome -and $_.Name -ne "$nome.sha256" }
foreach ($a in $antigos) { Remove-Item -LiteralPath $a.FullName -Force }
if ($antigos) { "apagados os instaladores antigos: $(($antigos | ForEach-Object Name) -join ', ')" }
