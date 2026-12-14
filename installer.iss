#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif

[Setup]
AppId={{8F3B6A52-5C1D-4E7B-9A21-SNIPWAVE0001}
AppName=Snipwave
AppVersion={#AppVersion}
AppPublisher=Nitoeus
AppPublisherURL=https://github.com/Nitoeus/Snipwave
DefaultDirName={localappdata}\Programs\Snipwave
DefaultGroupName=Snipwave
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
OutputDir=dist
OutputBaseFilename=Snipwave-Setup
SetupIconFile=assets\snipwave.ico
UninstallDisplayIcon={app}\Snipwave.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Languages]
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "dist\Snipwave.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Snipwave"; Filename: "{app}\Snipwave.exe"
Name: "{autodesktop}\Snipwave"; Filename: "{app}\Snipwave.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Snipwave.exe"; Description: "{cm:LaunchProgram,Snipwave}"; Flags: nowait postinstall skipifsilent
