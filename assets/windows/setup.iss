; ClickPulse Social Installer — Inno Setup Configuration
; Generated installer is unsigned; Windows SmartScreen will show warnings.
; This is a free standard installer that makes it easier for non-technical users
; to install ClickPulse without manually extracting folders.

#define AppName "ClickPulse Social"
#define AppPublisher "ClickPulse Social"
#define AppURL "https://github.com/luoliguang/ClickPulse-Social"
#define AppExeName "ClickPulse.exe"
; Version and OutputBaseFilename are set via /D command-line defines from the Python packager

[Setup]
AppId={{2F8E9A4C-6B3D-4E5F-8C7A-1D9E0B3F4A2C}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}/issues
AppUpdatesURL={#AppURL}/releases
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
LicenseFile={#AppSourceDir}\LICENSE.txt
OutputDir={#OutputDir}
OutputBaseFilename={#OutputBaseFilename}
Compression=lzma
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
ArchitecturesAllowed=x64compatible
MinVersion=10.0
PrivilegesRequired=lowest
UninstallDisplayIcon={app}\{#AppExeName}
SetupIconFile={#SetupIconFile}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#AppSourceDir}\ClickPulse.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppSourceDir}\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppSourceDir}\LICENSE.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppSourceDir}\THIRD-PARTY-NOTICES.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppSourceDir}\README.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#AppSourceDir}\Licenses\*"; DestDir: "{app}\Licenses"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExeName}"
Name: "{group}\{cm:UninstallProgram,{#AppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; Tasks: desktopicon

[Run]
; Do not auto-launch after installation; user manually starts it.

[UninstallDelete]
; User data in %LOCALAPPDATA%\ClickPulse Social is preserved on uninstall.
Type: filesandordirs; Name: "{app}"
