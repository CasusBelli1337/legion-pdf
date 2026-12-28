; #seam:openable-extensions
; Explorer's right-click verbs for Legion PDF, written at install time.
;
; WHY a hand-written script: electron-builder's `fileAssociations` only offers
; the plain "Open with" association. What the attorney asked for is Acrobat's
; behaviour — select a folder full of PDFs, Word declarations and scanned
; exhibits, right-click once, and get them all in one combine list. That is a
; SystemFileAssociations verb, and nothing in electron-builder writes one.
;
; WHY HKCU: the installer is per-user (`nsis.perMachine: false`, no UAC), so it
; may only write the per-user class hive. Verbs there apply to this attorney's
; own Explorer, which is the whole machine as far as he is concerned.
;
; WHY MultiSelectModel=Player: without it Explorer shows the verb only when ONE
; file is selected. "Player" is the model that keeps a verb on a multi-file
; selection; Explorer then launches one process per selected file, and
; electron/services/open-files.ts gathers those launches back into one batch.
;
; The extension list below is the SAME list as shared/convert-inputs.ts
; (`OPENABLE_EXTENSIONS`). electron/installer-verbs.test.ts parses this file and
; fails if the two ever drift apart.

!define LEGION_VERB_ROOT "Software\Classes\SystemFileAssociations"
!define LEGION_COMBINE_VERB "LegionPDF.Combine"
!define LEGION_CONVERT_VERB "LegionPDF.Convert"

; --- the file types, in one place -----------------------------------------
; Each macro applies the verb macro it is handed to every extension it covers.

; Everything that has to be converted before it can go in a PDF.
!macro LegionEachConvertible _VERB
  !insertmacro ${_VERB} ".docx"
  !insertmacro ${_VERB} ".doc"
  !insertmacro ${_VERB} ".rtf"
  !insertmacro ${_VERB} ".xlsx"
  !insertmacro ${_VERB} ".xls"
  !insertmacro ${_VERB} ".pptx"
  !insertmacro ${_VERB} ".ppt"
  !insertmacro ${_VERB} ".txt"
  !insertmacro ${_VERB} ".html"
  !insertmacro ${_VERB} ".htm"
  !insertmacro ${_VERB} ".png"
  !insertmacro ${_VERB} ".jpg"
  !insertmacro ${_VERB} ".jpeg"
  !insertmacro ${_VERB} ".tif"
  !insertmacro ${_VERB} ".tiff"
  !insertmacro ${_VERB} ".bmp"
  !insertmacro ${_VERB} ".gif"
  !insertmacro ${_VERB} ".webp"
!macroend

; Everything Legion PDF can open at all: PDFs plus all of the above.
!macro LegionEachOpenable _VERB
  !insertmacro ${_VERB} ".pdf"
  !insertmacro LegionEachConvertible ${_VERB}
!macroend

; --- the verbs -------------------------------------------------------------
; ${APP_EXECUTABLE_FILENAME} is "Legion PDF.exe" (app-builder-lib common.nsh).
;
; WHY the bare "--" before "%1": it is the end-of-switches mark. Chromium, Node
; and electron/services/open-files.ts all read what follows it as a file and
; nothing else, so no file name, however it is spelled ("--inspect.pdf",
; "/x.pdf"), can ever be taken for a switch to the program. Electron itself
; registers its link handlers the same way.

!macro LegionWriteCombineVerb EXT
  !define LEGION_COMBINE_KEY "${LEGION_VERB_ROOT}\${EXT}\shell\${LEGION_COMBINE_VERB}"
  WriteRegStr HKCU "${LEGION_COMBINE_KEY}" "" "Combine in Legion PDF"
  WriteRegStr HKCU "${LEGION_COMBINE_KEY}" "Icon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "${LEGION_COMBINE_KEY}" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${LEGION_COMBINE_KEY}\command" "" \
    '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --combine -- "%1"'
  !undef LEGION_COMBINE_KEY
!macroend

; No --combine flag: opening a non-PDF IS the conversion (the convert lane
; turns the chosen file into an unsaved PDF tab).
!macro LegionWriteConvertVerb EXT
  !define LEGION_CONVERT_KEY "${LEGION_VERB_ROOT}\${EXT}\shell\${LEGION_CONVERT_VERB}"
  WriteRegStr HKCU "${LEGION_CONVERT_KEY}" "" "Convert to PDF with Legion PDF"
  WriteRegStr HKCU "${LEGION_CONVERT_KEY}" "Icon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "${LEGION_CONVERT_KEY}" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${LEGION_CONVERT_KEY}\command" "" \
    '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
  !undef LEGION_CONVERT_KEY
!macroend

; The double-click command for PDFs. electron-builder writes it from
; `fileAssociations` with the program's own path unquoted and nothing between
; the program and the file. This writes it again, right after,
; with the path quoted and the same "--" as the verbs above.
; "PDF Document" is `fileAssociations[0].name` in electron-builder.yml
; (#seam:pdf-file-class; electron/installer-verbs.test.ts holds the two together).
!define LEGION_PDF_FILE_CLASS "PDF Document"
!macro LegionWriteOpenCommand
  WriteRegStr SHELL_CONTEXT "Software\Classes\${LEGION_PDF_FILE_CLASS}\shell\open\command" "" \
    '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" -- "%1"'
!macroend

; Uninstalling takes the verbs away and then tidies up after itself: /ifempty
; leaves any key another program still uses exactly where it is.
!macro LegionDeleteVerbs EXT
  DeleteRegKey HKCU "${LEGION_VERB_ROOT}\${EXT}\shell\${LEGION_COMBINE_VERB}"
  DeleteRegKey HKCU "${LEGION_VERB_ROOT}\${EXT}\shell\${LEGION_CONVERT_VERB}"
  DeleteRegKey /ifempty HKCU "${LEGION_VERB_ROOT}\${EXT}\shell"
  DeleteRegKey /ifempty HKCU "${LEGION_VERB_ROOT}\${EXT}"
!macroend

; --- per-user only ----------------------------------------------------------
; Legion PDF is built to live in the attorney's own profile: the verbs above are
; HKCU, and the self-updater replaces the app without asking for an
; administrator. electron-builder's assisted installer would still ask "Anyone
; who uses this computer (all users)" or "Only for me" (`perMachine: false`
; means "let him choose" there). This answers "Only for me" before the page is
; drawn, so the page never shows – in the installer and the uninstaller alike.
; (NSIS macro names are case-blind, so the template's `customInstallmode` check
; finds this.)

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; With the "all users" page answered above, the folder page would be the first one, and its
; < Back button would step back past the skipped page and close the installer without a word
; (seen on the build VM, 2026-12-15). A welcome page in front gives it somewhere to go, and is
; where the Legion picture (installerSidebar) shows. Skipped during a self-update, like the
; template's own pages.
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend

; --- the installer's own words ------------------------------------------------
; Modern UI's stock lines ("Completing the Legion PDF Setup Wizard") in plain
; English. Each build carries only its own pages, so each block is guarded.

!ifndef BUILD_UNINSTALLER
  !define MUI_WELCOMEPAGE_TITLE "Install Legion PDF"
  !define MUI_WELCOMEPAGE_TEXT "Legion PDF is a PDF editor for litigation attorneys. It installs \
    for you alone and needs no administrator. Your documents stay on your computer.$\r$\n$\r$\n\
    If an earlier Legion PDF is installed, it is replaced; your settings, recent files and \
    signatures are kept.$\r$\n$\r$\nClick Next to continue."
  !define MUI_DIRECTORYPAGE_TEXT_TOP "Legion PDF is installed for you alone, in the folder below. \
    It needs no administrator. Most people keep this folder. Click Install to start."
  !define MUI_FINISHPAGE_TITLE "Legion PDF is installed"
  ; Four lines at most: the "Open Legion PDF now" tick box sits at a fixed place below the text
  ; and covered the last three lines of a longer one (seen on the VM, 2026-12-15).
  !define MUI_FINISHPAGE_TEXT "Find Legion PDF on the Start menu and on your desktop.$\r$\n$\r$\n\
    To open every PDF in it: right-click a PDF, Open with, Choose another app, Legion PDF, Always."
  !define MUI_FINISHPAGE_RUN_TEXT "Open Legion PDF now"
!else
  !define MUI_WELCOMEPAGE_TITLE "Remove Legion PDF"
  !define MUI_WELCOMEPAGE_TEXT "This takes Legion PDF off this computer. Your PDFs and other \
    documents are not touched: they stay where they are.$\r$\n$\r$\n\
    Close Legion PDF first, then click Next."
  ; The template's last uninstaller page (MUI_UNPAGE_FINISH) reads the same two names; without
  ; them it shows NSIS's stock "Completing ... Uninstall" page.
  !define MUI_FINISHPAGE_TITLE "Legion PDF is removed"
  !define MUI_FINISHPAGE_TEXT "Legion PDF is off this computer. Your PDFs and other documents \
    were not touched.$\r$\n$\r$\nYour settings and recent files stay in your user folder, \
    in case you install Legion PDF again.$\r$\n$\r$\nClick Finish to close this window."
!endif

; --- Windows 10 or 11 only ----------------------------------------------------
; The program cannot start on an older Windows and would only show an error about a missing
; system file. WinVer alone is not enough to refuse on: an installer run in compatibility mode is
; told an old version. CurrentMajorVersionNumber exists from Windows 10 on and is never disguised,
; so only a Windows that fails both is turned away.
!macro customInit
  ${IfNot} ${AtLeastWin10}
    ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentMajorVersionNumber"
    ${If} $0 == ""
      MessageBox MB_OK|MB_ICONINFORMATION "Legion PDF needs Windows 10 or 11 (64-bit). This computer has an older Windows, so nothing was installed." /SD IDOK
      Quit
    ${EndIf}
  ${EndIf}
!macroend

; --- never close Legion PDF over unsaved work ----------------------------------
; #seam:installer-app-running
; Replaces electron-builder's own check ("Legion PDF is running. Click OK to close it."), which
; ends the program by force and took unsaved Bates stamps with it (seen on the build VM,
; 2026-12-27). Installing or removing by hand now waits for the attorney to save and close.
;
; Three ways in, told apart by the command line:
;   a person at the wizard          Retry / Cancel, for as long as it takes. Nothing is ever closed.
;   the in-app updater              --updated /S. Legion PDF saved everything and is quitting by
;     (installer, not uninstaller)  itself, so nobody is asked: it gets 15 seconds to finish, and
;                                   only then is a copy that hangs ended, or no update would land.
;   anything else silent            (a script's /S, and the old version's uninstaller that every
;                                   install runs) waits 15 seconds, then stops with exit code 2.
;                                   The installer treats that code as "still open" and changes
;                                   nothing.

!define LEGION_APP_OPEN_TEXT "Legion PDF is open.$\r$\n$\r$\nSave your work and close it, then \
  click Retry. Cancel leaves everything as it is."

; Sets $R0 to 1 while this person has Legion PDF open, else 0. Read from Windows' own process
; list: PowerShell and tasklist, which electron-builder uses, answer "not running" when an office
; policy blocks them. Another person signed in on the same PC has their own copy, which this
; install does not touch: theirs is in another session and cannot be opened from here.
; Uses $0-$4, as electron-builder's own check does.
!macro LegionFindApp
  StrCpy $R0 0
  System::Call 'kernel32::GetCurrentProcessId() i .r0'
  System::Call 'kernel32::ProcessIdToSessionId(i r0, *i .r4)'
  System::Call 'kernel32::CreateToolhelp32Snapshot(i 2, i 0) p .r0'
  System::Alloc 556 ; PROCESSENTRY32W, whose first field is its own size
  Pop $1
  System::Call '*$1(i 556)'
  System::Call 'kernel32::Process32FirstW(p r0, p r1) i .r2'
  ${DoWhile} $2 <> 0
    System::Call '*$1(i, i, i .r2, p, i, i, i, i, i, &w260 .r3)'
    ${If} $3 == "${APP_EXECUTABLE_FILENAME}"
      System::Call 'kernel32::ProcessIdToSessionId(i r2, *i .r3)'
      ${If} $3 == $4
        StrCpy $R0 1
      ${Else}
        ; PROCESS_QUERY_LIMITED_INFORMATION: granted for this person's own programs only.
        System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r2) p .r3'
        ${If} $3 <> 0
          System::Call 'kernel32::CloseHandle(p r3)'
          StrCpy $R0 1
        ${EndIf}
      ${EndIf}
    ${EndIf}
    System::Call 'kernel32::Process32NextW(p r0, p r1) i .r2'
  ${Loop}
  System::Free $1
  System::Call 'kernel32::CloseHandle(p r0)'
!macroend

; Its helper processes take a moment to go after the window has closed.
!macro LegionWaitForApp HALF_SECONDS
  StrCpy $R1 0
  !insertmacro LegionFindApp
  ${DoWhile} $R0 = 1
    ${If} $R1 >= ${HALF_SECONDS}
      ${ExitDo}
    ${EndIf}
    Sleep 500
    IntOp $R1 $R1 + 1
    !insertmacro LegionFindApp
  ${Loop}
!macroend

!macro customCheckAppRunning
  ${If} ${Silent}
    !insertmacro LegionWaitForApp 30
    !ifndef BUILD_UNINSTALLER
      ${If} $R0 = 1
      ${AndIf} ${isUpdated}
        nsExec::Exec `"$CmdPath" /C taskkill /F /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"`
        Pop $R1
        !insertmacro LegionWaitForApp 10
      ${EndIf}
    !endif
    ${If} $R0 = 1
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${Else}
    !insertmacro LegionWaitForApp 2
    ${DoWhile} $R0 = 1
      ${If} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${LEGION_APP_OPEN_TEXT}" IDCANCEL`
        SetErrorLevel 1
        Quit
      ${EndIf}
      !insertmacro LegionWaitForApp 10
    ${Loop}
  ${EndIf}
!macroend

; --- what electron-builder calls -------------------------------------------
; SHChangeNotify(SHCNE_ASSOCCHANGED): Explorer caches the verb list, so without
; it the new menu entries only appear after a sign-out.

!macro customInstall
  !insertmacro LegionWriteOpenCommand
  !insertmacro LegionEachOpenable LegionWriteCombineVerb
  !insertmacro LegionEachConvertible LegionWriteConvertVerb
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

; A real uninstall also takes away the update cache, which electron-builder's own uninstaller
; leaves behind (seen on the build VM, 2026-12-14): the ~170 MB copy of the installer kept there
; for the next differential update, and any update downloaded but never installed. Not when an
; update runs this uninstaller first (--updated): the new installer is running from that folder.
; electron-updater names the folder <package.json name>-updater (#seam:updater-cache-dir).
!macro customUnInstall
  !insertmacro LegionEachOpenable LegionDeleteVerbs
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\legion-librarius-updater"
  ${endIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
