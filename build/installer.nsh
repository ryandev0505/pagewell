; The GitHub installer's own registry entries, beside those electron-builder writes for
; package.json's fileAssociations (EPUB, PDF, MOBI, AZW3, FB2 and CBZ, which Pagewell may
; take). A .zip is not among them: it is File Explorer's to open, comic or not.
;
; Plain text and older Kindle books only add Pagewell to File Explorer's "Open with":
; electron-builder's association writes the extension's default value, which for .txt
; would take it from Notepad (and leave it pointing nowhere after an uninstall). An
; OpenWithProgids entry offers Pagewell and changes no default.
;
; Pagewell also registers with Windows' Default apps (RegisteredApplications), so
; Settings > Default reader can open Pagewell's own page there. For that page Pagewell
; needs to know whether it was installed for this user or for all users: install-mode.txt
; next to Pagewell.exe says which ("CurrentUser" or "all").

!macro pagewellProgId PROGID DESCRIPTION
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}" "" "${DESCRIPTION}"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}\shell\open" "" "Open with Pagewell"
  WriteRegStr SHELL_CONTEXT "Software\Classes\${PROGID}\shell\open\command" "" '"$appExe" "%1"'
!macroend

!macro customInstall
  !insertmacro pagewellProgId "Pagewell.Text" "Text document"
  !insertmacro pagewellProgId "Pagewell.Kindle" "Kindle e-book"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.txt\OpenWithProgids" "Pagewell.Text"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.azw\OpenWithProgids" "Pagewell.Kindle"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.prc\OpenWithProgids" "Pagewell.Kindle"

  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities" "ApplicationName" "Pagewell"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities" "ApplicationDescription" "An e-book reader for EPUB, PDF, TXT, MOBI, AZW3, FB2 and comics (CBZ)"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".epub" "EPUB"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".pdf" "PDF"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".mobi" "MOBI"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".azw3" "AZW3"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".fb2" "FB2"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".cbz" "CBZ"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".txt" "Pagewell.Text"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".azw" "Pagewell.Kindle"
  WriteRegStr SHELL_CONTEXT "Software\Pagewell\Capabilities\FileAssociations" ".prc" "Pagewell.Kindle"
  WriteRegStr SHELL_CONTEXT "Software\RegisteredApplications" "Pagewell" "Software\Pagewell\Capabilities"

  ; for this user, or for all users: where Windows keeps the registration above
  Push $0
  FileOpen $0 "$INSTDIR\install-mode.txt" w
  FileWrite $0 "$installMode"
  FileClose $0
  Pop $0

  ; tell File Explorer its associations changed
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)"
!macroend

!macro customUnInstall
  ; an update uninstalls the old version and installs the new one, which writes all this
  ; again: leave it for the new one instead of taking Pagewell out of Open with meanwhile
  ${ifNot} ${isUpdated}
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.txt\OpenWithProgids" "Pagewell.Text"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.azw\OpenWithProgids" "Pagewell.Kindle"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.prc\OpenWithProgids" "Pagewell.Kindle"
    ; the lists other apps share are left while they name anything else
    DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.txt\OpenWithProgids"
    DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.azw\OpenWithProgids"
    DeleteRegKey /ifempty SHELL_CONTEXT "Software\Classes\.prc\OpenWithProgids"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\Pagewell.Text"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\Pagewell.Kindle"
    DeleteRegValue SHELL_CONTEXT "Software\RegisteredApplications" "Pagewell"
    DeleteRegKey SHELL_CONTEXT "Software\Pagewell\Capabilities"
    DeleteRegKey /ifempty SHELL_CONTEXT "Software\Pagewell"
    System::Call "shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)"
  ${endIf}
!macroend
