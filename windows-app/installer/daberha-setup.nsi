; DABERHA AI Desktop 1.0.0 — Official Windows x64 NSIS Installer
; Per-user installation (zero Administrator elevation required)
; Registers daberha:// protocol for secure external-browser Google OAuth return

Unicode True
!include "MUI2.nsh"
!include "x64.nsh"

!define APP_NAME "DABERHA AI Desktop"
!define PRODUCT_NAME "DABERHA AI"
!define APP_VERSION "1.0.0"
!define APP_VERSION_QUAD "1.0.0.0"
!define PUBLISHER "DABERHA AI"
!define WEBSITE_URL "https://daberha-ai.ai.studio/"
!define SUPPORT_EMAIL "daberha.ai.support@gmail.com"
!define EXE_NAME "daberha-ai-desktop.exe"
!define UNINSTALL_REG_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DABERHA_AI_Desktop"
!define WEBVIEW2_CLIENT_GUID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "DABERHA-AI-Setup-${APP_VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "${UNINSTALL_REG_KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUnInstDetails show

VIProductVersion "${APP_VERSION_QUAD}"
VIAddVersionKey "ProductName" "${PRODUCT_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} Installer"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "LegalCopyright" "Copyright (C) 2026 ${PUBLISHER}"
VIAddVersionKey "FileVersion" "${APP_VERSION_QUAD}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"

!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE_NAME}"
!define MUI_FINISHPAGE_RUN_TEXT "Launch ${APP_NAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Arabic"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "${APP_NAME} requires Windows 10 or Windows 11 (64-bit)."
    Abort
  ${EndIf}
FunctionEnd

Section "DABERHA AI Desktop" SecMain
  SectionIn RO

  SetOutPath "$INSTDIR"
  File "/oname=${EXE_NAME}" "..\src-tauri\target\x86_64-pc-windows-gnu\release\daberha-ai-desktop.exe"
  File "..\src-tauri\icons\icon.ico"

  ; Write uninstaller
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; Start Menu & Desktop Shortcuts
  CreateDirectory "$SMPROGRAMS\${PRODUCT_NAME}"
  CreateShortCut "$SMPROGRAMS\${PRODUCT_NAME}\${APP_NAME}.lnk" "$INSTDIR\${EXE_NAME}" "" "$INSTDIR\icon.ico" 0
  CreateShortCut "$SMPROGRAMS\${PRODUCT_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico" 0
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${EXE_NAME}" "" "$INSTDIR\icon.ico" 0

  ; Register daberha:// custom URI protocol in HKCU (per-user, no Admin required)
  WriteRegStr HKCU "Software\Classes\daberha" "" "URL:DABERHA AI Protocol"
  WriteRegStr HKCU "Software\Classes\daberha" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\daberha\DefaultIcon" "" "$INSTDIR\${EXE_NAME},0"
  WriteRegStr HKCU "Software\Classes\daberha\shell\open\command" "" '"$INSTDIR\${EXE_NAME}" "%1"'

  ; Register Windows Apps & Features Uninstall entry
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "URLInfoAbout" "${WEBSITE_URL}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "HelpLink" "mailto:${SUPPORT_EMAIL}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_REG_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_REG_KEY}" "NoRepair" 1

  ; Verify Microsoft Edge WebView2 Runtime availability (pre-installed on Windows 11 & updated Windows 10)
  ClearErrors
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT_GUID}" "pv"
  ${If} $0 == ""
    ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\${WEBVIEW2_CLIENT_GUID}" "pv"
  ${EndIf}
  ${If} $0 == ""
    MessageBox MB_YESNO|MB_ICONINFORMATION "Microsoft Edge WebView2 Runtime was not detected on this PC. Would you like to open Microsoft's official WebView2 download page now?" IDNO skip_wv2
    ExecShell "open" "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
    skip_wv2:
  ${EndIf}
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}\Uninstall ${APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${PRODUCT_NAME}"

  Delete "$INSTDIR\${EXE_NAME}"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\Classes\daberha"
  DeleteRegKey HKCU "${UNINSTALL_REG_KEY}"
SectionEnd
