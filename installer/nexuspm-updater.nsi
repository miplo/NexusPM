; =============================================================================
; NexusPM — Assistant de mise à jour Windows (sans perte de données)
; Génère : NexusPM_<VERSION>_x64-update.exe
;
; Cet exécutable met à jour une installation existante de NexusPM :
;   1. Détecte le dossier d'installation existant (ou laisse l'utilisateur choisir)
;   2. Vérifie que nexuspm.exe est bien présent (sinon renvoie vers -setup.exe)
;   3. Ferme proprement nexuspm.exe s'il est en cours d'exécution
;   4. Crée une sauvegarde automatique de sécurité du coffre local nexuspm.nxdb
;   5. Remplace uniquement nexuspm.exe sans jamais toucher aux données locales,
;      pièces jointes, clé Windows Credential Manager ni profils PostgreSQL
;   6. Met à jour la version affichée dans Windows (Applications installées)
; =============================================================================

Unicode true

!ifndef VERSION
  !define VERSION "1.1.1"
!endif

!ifndef BINARY_PATH
  !define BINARY_PATH "..\src-tauri\target\release\nexuspm.exe"
!endif

!ifndef ICON_PATH
  !define ICON_PATH "..\src-tauri\icons\icon.ico"
!endif

!ifndef OUTFILE
  !define OUTFILE "..\src-tauri\target\release\bundle\nsis\NexusPM_${VERSION}_x64-update.exe"
!endif

!include "MUI2.nsh"
!include "LogicLib.nsh"

Name "NexusPM ${VERSION} — Mise à jour"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\NexusPM"
RequestExecutionLevel user
ShowInstDetails show
SetCompressor /SOLID lzma

; Apparence MUI2
!define MUI_ICON "${ICON_PATH}"
!define MUI_ABORTWARNING

; Page d'accueil
!define MUI_WELCOMEPAGE_TITLE "$(WELCOME_TITLE)"
!define MUI_WELCOMEPAGE_TEXT "$(WELCOME_TEXT)"
!insertmacro MUI_PAGE_WELCOME

; Page de sélection du dossier existant (avec validation)
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(DIR_TOP_TEXT)"
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "$(DIR_DEST_TEXT)"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE VerifyExistingInstall
!insertmacro MUI_PAGE_DIRECTORY

; Page d'application de la mise à jour
!insertmacro MUI_PAGE_INSTFILES

; Page de fin avec lancement direct de NexusPM
!define MUI_FINISHPAGE_TITLE "$(FINISH_TITLE)"
!define MUI_FINISHPAGE_TEXT "$(FINISH_TEXT)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\nexuspm.exe"
!define MUI_FINISHPAGE_RUN_TEXT "$(FINISH_RUN_TEXT)"
!insertmacro MUI_PAGE_FINISH

; Langues disponibles (Français par défaut + Anglais)
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "English"

; Métadonnées de fichier Windows (Propriétés > Détails — après chargement des langues)
VIProductVersion "${VERSION}.0"
VIFileVersion "${VERSION}.0"
VIAddVersionKey /LANG=${LANG_FRENCH} "ProductName" "NexusPM"
VIAddVersionKey /LANG=${LANG_FRENCH} "CompanyName" "SYNíR Studio"
VIAddVersionKey /LANG=${LANG_FRENCH} "FileDescription" "Assistant de mise à jour NexusPM (conserve toutes vos données locales)"
VIAddVersionKey /LANG=${LANG_FRENCH} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_FRENCH} "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_FRENCH} "LegalCopyright" "© 2026 SYNíR Studio — GNU AGPL v3.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "NexusPM"
VIAddVersionKey /LANG=${LANG_ENGLISH} "CompanyName" "SYNíR Studio"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "NexusPM Update Wizard (preserves all local data)"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "© 2026 SYNíR Studio — GNU AGPL v3.0"

; -----------------------------------------------------------------------------
; Textes localisés (Français / Anglais)
; -----------------------------------------------------------------------------
LangString WELCOME_TITLE ${LANG_FRENCH} "Mise à jour de NexusPM vers la version ${VERSION}"
LangString WELCOME_TEXT ${LANG_FRENCH} "Cet assistant met à jour votre installation existante de NexusPM vers la version ${VERSION}.$\r$\n$\r$\nVos données sont totalement préservées :$\r$\n• Coffre local chiffré (nexuspm.nxdb) et pièces jointes intacts$\r$\n• Sauvegarde automatique créée avant mise à jour$\r$\n• Clés Windows Credential Manager et profils PostgreSQL conservés$\r$\n$\r$\nPour une toute première installation sur un nouveau PC, utilisez plutôt NexusPM_${VERSION}_x64-setup.exe."

LangString DIR_TOP_TEXT ${LANG_FRENCH} "Sélectionnez le dossier où NexusPM est déjà installé (contenant nexuspm.exe). Seul l'exécutable sera mis à jour ; vos données locales ne seront pas modifiées."
LangString DIR_DEST_TEXT ${LANG_FRENCH} "Dossier de l'installation existante de NexusPM"
LangString MSG_NOT_FOUND ${LANG_FRENCH} "Aucune installation existante de NexusPM (nexuspm.exe) n'a été trouvée dans :$\r$\n$INSTDIR$\r$\n$\r$\nSélectionnez le dossier contenant votre installation actuelle, ou utilisez NexusPM_${VERSION}_x64-setup.exe pour une nouvelle installation."

LangString DETAIL_CHECK_RUNNING ${LANG_FRENCH} "Vérification si NexusPM est en cours d'exécution..."
LangString DETAIL_STOPPING ${LANG_FRENCH} "Fermeture propre de NexusPM avant la mise à jour..."
LangString DETAIL_BACKUP_OK ${LANG_FRENCH} "Sauvegarde de sécurité du coffre local créée dans data\backups\nexuspm.nxdb.pre-${VERSION}.bak"
LangString DETAIL_NO_LOCAL_DB ${LANG_FRENCH} "Aucun coffre local détecté (mode Online ou premier lancement) — aucune donnée modifiée."
LangString DETAIL_COPY_BIN ${LANG_FRENCH} "Mise à jour de nexuspm.exe vers la version ${VERSION}..."
LangString DETAIL_REG_UPDATE ${LANG_FRENCH} "Mise à jour des informations de version dans Windows..."
LangString DETAIL_DONE ${LANG_FRENCH} "Mise à jour vers NexusPM v${VERSION} terminée avec succès."

LangString FINISH_TITLE ${LANG_FRENCH} "NexusPM v${VERSION} est prêt !"
LangString FINISH_TEXT ${LANG_FRENCH} "NexusPM a été mis à jour avec succès vers la version ${VERSION}.$\r$\n$\r$\nToutes vos données locales (projets, tâches, pièces jointes, coffre chiffré) et vos profils PostgreSQL ont été conservés intacts. Les éventuelles migrations de base de données s'appliqueront automatiquement à l'ouverture."
LangString FINISH_RUN_TEXT ${LANG_FRENCH} "Lancer NexusPM maintenant"

LangString WELCOME_TITLE ${LANG_ENGLISH} "Update NexusPM to version ${VERSION}"
LangString WELCOME_TEXT ${LANG_ENGLISH} "This wizard updates your existing NexusPM installation to version ${VERSION}.$\r$\n$\r$\nYour data is completely preserved:$\r$\n• Encrypted local vault (nexuspm.nxdb) and attachments remain untouched$\r$\n• Automatic safety backup created before updating$\r$\n• Windows Credential Manager keys and PostgreSQL profiles preserved$\r$\n$\r$\nFor a fresh installation on a new PC, use NexusPM_${VERSION}_x64-setup.exe instead."

LangString DIR_TOP_TEXT ${LANG_ENGLISH} "Select the folder where NexusPM is already installed (containing nexuspm.exe). Only the executable will be updated; your local data will not be modified."
LangString DIR_DEST_TEXT ${LANG_ENGLISH} "Existing NexusPM installation folder"
LangString MSG_NOT_FOUND ${LANG_ENGLISH} "No existing NexusPM installation (nexuspm.exe) was found in:$\r$\n$INSTDIR$\r$\n$\r$\nSelect the folder containing your current installation, or run NexusPM_${VERSION}_x64-setup.exe for a fresh installation."

LangString DETAIL_CHECK_RUNNING ${LANG_ENGLISH} "Checking if NexusPM is currently running..."
LangString DETAIL_STOPPING ${LANG_ENGLISH} "Closing running NexusPM instance before updating..."
LangString DETAIL_BACKUP_OK ${LANG_ENGLISH} "Safety backup of local vault created in data\backups\nexuspm.nxdb.pre-${VERSION}.bak"
LangString DETAIL_NO_LOCAL_DB ${LANG_ENGLISH} "No local vault found (Online mode or first launch) — no data touched."
LangString DETAIL_COPY_BIN ${LANG_ENGLISH} "Updating nexuspm.exe to version ${VERSION}..."
LangString DETAIL_REG_UPDATE ${LANG_ENGLISH} "Updating version metadata in Windows..."
LangString DETAIL_DONE ${LANG_ENGLISH} "Update to NexusPM v${VERSION} completed successfully."

LangString FINISH_TITLE ${LANG_ENGLISH} "NexusPM v${VERSION} is ready!"
LangString FINISH_TEXT ${LANG_ENGLISH} "NexusPM has been successfully updated to version ${VERSION}.$\r$\n$\r$\nAll local data (projects, tasks, attachments, encrypted vault) and PostgreSQL profiles were preserved intact. Any database schema migrations will apply automatically on launch."
LangString FINISH_RUN_TEXT ${LANG_ENGLISH} "Launch NexusPM now"

; -----------------------------------------------------------------------------
; Initialisation : détection automatique du dossier d'installation existant
; -----------------------------------------------------------------------------
Function .onInit
  !insertmacro MUI_LANGDLL_DISPLAY

  ; 1. Clé Uninstall standard Tauri NSIS (par produit)
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NexusPM" "InstallLocation"
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\nexuspm.exe"
    StrCpy $INSTDIR $0
    Return
  ${EndIf}

  ; 2. Clé Uninstall par identifiant Tauri
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.miplo.nexuspm" "InstallLocation"
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\nexuspm.exe"
    StrCpy $INSTDIR $0
    Return
  ${EndIf}

  ; 3. Clé HKCU\Software\NexusPM
  ReadRegStr $0 HKCU "Software\NexusPM" ""
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\nexuspm.exe"
    StrCpy $INSTDIR $0
    Return
  ${EndIf}

  ; 4. Emplacement par défaut utilisateur courant (Tauri currentUser)
  ${If} ${FileExists} "$LOCALAPPDATA\NexusPM\nexuspm.exe"
    StrCpy $INSTDIR "$LOCALAPPDATA\NexusPM"
    Return
  ${EndIf}

  ; 5. Emplacement machine (si installé dans Program Files)
  ${If} ${FileExists} "$PROGRAMFILES64\NexusPM\nexuspm.exe"
    StrCpy $INSTDIR "$PROGRAMFILES64\NexusPM"
    Return
  ${EndIf}
FunctionEnd

; -----------------------------------------------------------------------------
; Validation : garantit qu'une installation existante est bien ciblée
; -----------------------------------------------------------------------------
Function VerifyExistingInstall
  ${IfNot} ${FileExists} "$INSTDIR\nexuspm.exe"
    MessageBox MB_ICONEXCLAMATION|MB_OK "$(MSG_NOT_FOUND)"
    Abort
  ${EndIf}
FunctionEnd

; -----------------------------------------------------------------------------
; Section principale : sauvegarde de sécurité + remplacement de nexuspm.exe
; -----------------------------------------------------------------------------
Section "UpdateNexusPM"
  ; 1. Fermer NexusPM s'il tourne déjà afin de libérer le verrou sur nexuspm.exe
  DetailPrint "$(DETAIL_CHECK_RUNNING)"
  nsExec::ExecToStack 'cmd.exe /C tasklist /FI "IMAGENAME eq nexuspm.exe" /NH | find /I "nexuspm.exe"'
  Pop $0
  Pop $1
  ${If} $0 == 0
    DetailPrint "$(DETAIL_STOPPING)"
    nsExec::ExecToLog 'taskkill /IM nexuspm.exe'
    Pop $0
    Sleep 1500
    nsExec::ExecToStack 'cmd.exe /C tasklist /FI "IMAGENAME eq nexuspm.exe" /NH | find /I "nexuspm.exe"'
    Pop $0
    Pop $1
    ${If} $0 == 0
      nsExec::ExecToLog 'taskkill /F /IM nexuspm.exe'
      Pop $0
      Sleep 1000
    ${EndIf}
  ${EndIf}

  ; 2. Sauvegarde automatique du coffre local chiffré (sans jamais modifier l'original)
  ${If} ${FileExists} "$LOCALAPPDATA\miplo\NexusPM\data\nexuspm.nxdb"
    CreateDirectory "$LOCALAPPDATA\miplo\NexusPM\data\backups"
    CopyFiles /SILENT "$LOCALAPPDATA\miplo\NexusPM\data\nexuspm.nxdb" "$LOCALAPPDATA\miplo\NexusPM\data\backups\nexuspm.nxdb.pre-${VERSION}.bak"
    DetailPrint "$(DETAIL_BACKUP_OK)"
  ${Else}
    DetailPrint "$(DETAIL_NO_LOCAL_DB)"
  ${EndIf}

  ; 3. Remplacer uniquement le binaire nexuspm.exe dans le dossier d'installation existant
  DetailPrint "$(DETAIL_COPY_BIN)"
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "${BINARY_PATH}"

  ; 4. Mettre à jour DisplayVersion dans Windows si la clé Uninstall existe
  DetailPrint "$(DETAIL_REG_UPDATE)"
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NexusPM" "DisplayName"
  ${If} $0 != ""
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\NexusPM" "DisplayVersion" "${VERSION}"
  ${EndIf}

  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.miplo.nexuspm" "DisplayName"
  ${If} $0 != ""
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.miplo.nexuspm" "DisplayVersion" "${VERSION}"
  ${EndIf}

  DetailPrint "$(DETAIL_DONE)"
SectionEnd
