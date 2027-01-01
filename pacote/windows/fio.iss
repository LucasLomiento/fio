; Instalador do Fio para Windows (Inno Setup 6). Rodado pelo montar.ps1 com FIO_VERSAO no ambiente.
; Instala só para o seu usuário, sem pedir administrador; os seus dados (%LOCALAPPDATA%\Fio) ficam ao desinstalar.
#define Versao GetEnv("FIO_VERSAO")

[Setup]
AppId={{A6ED9054-E639-40AA-8E8A-2666C94F040E}
AppName=Fio
AppVersion={#Versao}
AppVerName=Fio {#Versao}
AppPublisher=WriteChoice
DefaultDirName={localappdata}\Programs\Fio
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
OutputDir=..\..\dist
OutputBaseFilename=Fio-{#Versao}-setup
SetupIconFile=fio.ico
UninstallDisplayIcon={app}\Fio.exe
UninstallDisplayName=Fio
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
ShowLanguageDialog=no
CloseApplications=yes
AppMutex=WriteChoice.Fio

[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "atalho"; Description: "Criar um atalho na área de trabalho"; Flags: unchecked

[Files]
Source: "..\..\build\windows\dist\Fio\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion createallsubdirs

[InstallDelete]
; a versão anterior inteira sai antes (arquivos que deixaram de existir não ficam para trás)
Type: filesandordirs; Name: "{app}\_internal"

[Icons]
Name: "{userprograms}\Fio"; Filename: "{app}\Fio.exe"; AppUserModelID: "WriteChoice.Fio"; Comment: "Acompanhar conversas e tarefas do Slack"
Name: "{userdesktop}\Fio"; Filename: "{app}\Fio.exe"; AppUserModelID: "WriteChoice.Fio"; Tasks: atalho

[Run]
Filename: "{app}\Fio.exe"; Description: "Abrir o Fio"; Flags: nowait postinstall skipifsilent; Check: not Reabrir
; a atualização pelo próprio Fio (Ajustes > Atualizações) roda calada com /REABRIR=1: o Fio fechou para instalar e
; abre de novo no fim, mesmo sem janelas
Filename: "{app}\Fio.exe"; Flags: nowait; Check: Reabrir

[Code]
{ /REABRIR=1: aberto pelo Fio para atualizar; abre o Fio de novo no fim }
function Reabrir(): Boolean;
begin
  Result := ExpandConstant('{param:REABRIR|0}') = '1';
end;
