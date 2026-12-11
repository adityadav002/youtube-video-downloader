; Vidora Windows Per-User Installer (Inno Setup 6+)
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#ifndef ExtensionId
  #define ExtensionId "bcdcjdlfghpoklnkhimikdijbpbokleo"
#endif

[Setup]
AppId={{8D6B5A9E-4F2C-4E81-A8E5-92F0E2E7D1A4}
AppName=Vidora
AppVersion={#AppVersion}
AppPublisher=Vidora Contributors
AppPublisherURL=https://github.com/adityadav002/youtube-video-downloader
DefaultDirName={localappdata}\Vidora
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\dist
OutputBaseFilename=Vidora-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName=Vidora
UninstallDisplayIcon={app}\host\vidora-host.exe

[Files]
Source: "..\extension\.output\chrome-mv3\*"; DestDir: "{app}\extension"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\host\dist\vidora-host\*"; DestDir: "{app}\host"; Flags: ignoreversion recursesubdirs createallsubdirs

[Registry]
Root: HKCU; Subkey: "Software\Google\Chrome\NativeMessagingHosts\com.vidora.host"; ValueType: string; ValueName: ""; ValueData: "{app}\host\com.vidora.host.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Microsoft\Edge\NativeMessagingHosts\com.vidora.host"; ValueType: string; ValueName: ""; ValueData: "{app}\host\com.vidora.host.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Chromium\NativeMessagingHosts\com.vidora.host"; ValueType: string; ValueName: ""; ValueData: "{app}\host\com.vidora.host.json"; Flags: uninsdeletekey

[UninstallDelete]
Type: files; Name: "{app}\host\com.vidora.host.json"

[Code]
function CommandOnPath(const ExeName: string): Boolean;
var
  ResultCode: Integer;
begin
  Result := Exec('cmd.exe', '/c where "' + ExeName + '" >nul 2>&1', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
end;

procedure WriteNativeManifest();
var
  HostExe, EscapedExe, ManifestPath, JsonText: string;
begin
  HostExe := ExpandConstant('{app}\host\vidora-host.exe');
  EscapedExe := HostExe;
  StringChangeEx(EscapedExe, '\', '\\', True);
  ManifestPath := ExpandConstant('{app}\host\com.vidora.host.json');
  JsonText :=
    '{' + #13#10 +
    '  "name": "com.vidora.host",' + #13#10 +
    '  "description": "Vidora local YouTube downloader native messaging host (yt-dlp + FFmpeg)",' + #13#10 +
    '  "path": "' + EscapedExe + '",' + #13#10 +
    '  "type": "stdio",' + #13#10 +
    '  "allowed_origins": [' + #13#10 +
    '    "chrome-extension://{#ExtensionId}/"' + #13#10 +
    '  ]' + #13#10 +
    '}' + #13#10;
  SaveStringToFile(ManifestPath, JsonText, False);
end;

procedure CheckAndOfferPrerequisites();
var
  ResultCode: Integer;
begin
  if not CommandOnPath('ffmpeg.exe') then
  begin
    if MsgBox('FFmpeg was not found on PATH. It is required for 1080p+/4K MP4 merging and MP3/M4A audio extraction.' + #13#10 + #13#10 +
              'Install FFmpeg now via winget (Gyan.FFmpeg)?', mbConfirmation, MB_YESNO) = IDYES then
    begin
      Exec('winget', 'install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements', '', SW_SHOW, ewWaitUntilTerminated, ResultCode);
    end;
  end;

  if (not CommandOnPath('deno.exe')) and (not CommandOnPath('node.exe')) and (not CommandOnPath('qjs.exe')) and (not CommandOnPath('bun.exe')) then
  begin
    if MsgBox('No JavaScript runtime (Deno or Node.js) was found on PATH. Modern yt-dlp requires one for YouTube extraction.' + #13#10 + #13#10 +
              'Install Deno now via winget (DenoLand.Deno)?', mbConfirmation, MB_YESNO) = IDYES then
    begin
      Exec('winget', 'install --id DenoLand.Deno -e --accept-source-agreements --accept-package-agreements', '', SW_SHOW, ewWaitUntilTerminated, ResultCode);
    end;
  end;
end;

procedure CopyExtensionPathAndOpenChrome();
var
  ExtPath: string;
  ResultCode: Integer;
begin
  ExtPath := ExpandConstant('{app}\extension');
  Exec('powershell.exe', '-NoProfile -Command "Set-Clipboard -Value ''' + ExtPath + '''"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);

  if not ShellExec('', 'chrome.exe', 'chrome://extensions', '', SW_SHOWNORMAL, ewNoWait, ResultCode) then
  begin
    ShellExec('', 'msedge.exe', 'edge://extensions', '', SW_SHOWNORMAL, ewNoWait, ResultCode);
  end;

  MsgBox(
    'Vidora host is installed and registered!' + #13#10 + #13#10 +
    'Final step to load the Chrome extension:' + #13#10 +
    '1. In the chrome://extensions window that just opened, enable "Developer mode" (top-right).' + #13#10 +
    '2. Click "Load unpacked".' + #13#10 +
    '3. Paste the extension folder path (already copied to your clipboard):' + #13#10 +
    '   ' + ExtPath,
    mbInformation,
    MB_OK
  );
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    WriteNativeManifest();
    CheckAndOfferPrerequisites();
    CopyExtensionPathAndOpenChrome();
  end;
end;

