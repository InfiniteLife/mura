Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetFont "Segoe UI" 9
!include "MUI2.nsh"
!include "x64.nsh"
Name "Mura Preview"
BrandingText "Mura Preview ${VERSION}"
OutFile "${OUTPUT}"
Icon "${ICON}"
UninstallIcon "${ICON}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Mura Preview"
VIAddVersionKey "FileDescription" "Mura Preview for Windows x64"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Mura contributors"
SetCompressor /SOLID lzma
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\InfiniteLife.Mura.Preview"
!define TARGET "$LOCALAPPDATA\Programs\Mura Preview"
!define SHORTCUT "$SMPROGRAMS\Mura Preview.lnk"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define PICTURES "${__FILEDIR__}\..\resources\brand\windows-installer"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${PICTURES}\100.bmp"
!define MUI_CUSTOMFUNCTION_GUIINIT PickPicture
!define MUI_WELCOMEPAGE_TITLE "Welcome to Mura Preview"
!define MUI_WELCOMEPAGE_TEXT "A desktop reference board for concept art. Pictures, notes, PDFs and 3D models sit together on one canvas.$\r$\n$\r$\nMura is installed only for you and doesn't need an administrator password. Your projects stay in the folders you choose.$\r$\n$\r$\nClick Next to continue."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${WORK}\license.txt"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Mura Preview is installed"
!define MUI_FINISHPAGE_TEXT "You can open it from Start.$\r$\n$\r$\nClick Finish to close this window."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Stretching would blur the picture, so there is one for each common display scale.
!macro PICTURE SCALE DPI
  ${If} $0 >= ${DPI}
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${PICTURES}\${SCALE}.bmp"
  ${EndIf}
!macroend
Function PickPicture
  System::Call 'user32::GetDpiForSystem() i .r0'
  !insertmacro PICTURE 125 120
  !insertmacro PICTURE 150 144
  !insertmacro PICTURE 175 168
  !insertmacro PICTURE 200 192
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Mura Preview requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  StrCpy $INSTDIR "${TARGET}"
  IfFileExists "$INSTDIR\*.*" 0 +3
    MessageBox MB_OK|MB_ICONSTOP "Uninstall the previous Mura Preview first. If the folder still contains your own files, move them before installing." /SD IDOK
    Abort
FunctionEnd

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "${WORK}\files\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "${SHORTCUT}" "$INSTDIR\Mura.exe"
  WinShell::SetLnkAUMI "${SHORTCUT}" "InfiniteLife.Mura.Preview"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Mura Preview"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Mura.exe"
  WriteRegStr HKCU "${KEY}" "Publisher" "InfiniteLife"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  StrCpy $INSTDIR "${TARGET}"
  ClearErrors
  Delete "$INSTDIR\Mura.exe"
  IfErrors 0 +3
    MessageBox MB_OK|MB_ICONSTOP "Close Mura Preview and run the uninstaller again." /SD IDOK
    Abort
  !include "${WORK}\uninstall.nsh"
  Delete "${SHORTCUT}"
  DeleteRegKey HKCU "${KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
