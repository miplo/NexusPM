# =============================================================================
# NexusPM - Script de generation des 2 executables Windows Release :
#   1. NexusPM_<VERSION>_x64-setup.exe  (Nouvelle installation complete)
#   2. NexusPM_<VERSION>_x64-update.exe (Mise a jour sans perte de donnees)
# Note : fichier conserve en ASCII pur pour compatibilite Windows PowerShell 5.1
# =============================================================================

param(
    [switch]$SkipTauriBuild
)

# Important sous Windows PowerShell 5.1 : ne pas mettre "Stop" autour des commandes
# natives (cargo, tauri, makensis) qui ecrivent leur progression normale sur stderr.
$ErrorActionPreference = "Continue"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    $pkg = Get-Content -Path (Join-Path $RepoRoot "package.json") -Raw | ConvertFrom-Json
    $Version = $pkg.version
    if (-not $Version) {
        Write-Error "Impossible de lire la version dans package.json."
        exit 1
    }

    Write-Host "=== NexusPM v$Version - Packaging Windows (Setup + Update) ===" -ForegroundColor Cyan

    if (-not $SkipTauriBuild) {
        Write-Host "[1/2] Construction Tauri Release + installeur complet (-setup.exe)..." -ForegroundColor Yellow
        if ($env:TAURI_SIGNING_PRIVATE_KEY) {
            Write-Host "      Signature Minisign activee (TAURI_SIGNING_PRIVATE_KEY detectee)." -ForegroundColor Cyan
            & npm run tauri:build
        } else {
            Write-Host "      TAURI_SIGNING_PRIVATE_KEY absente : build NSIS sans signature .sig (definissez la cle pour signer latest.json)." -ForegroundColor DarkYellow
            & npm run tauri:build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
        }
        if ($LASTEXITCODE -ne 0) {
            Write-Error "Echec de npm run tauri:build (code $LASTEXITCODE)."
            exit $LASTEXITCODE
        }
    }

    $BinaryPath = Join-Path $RepoRoot "src-tauri\target\release\nexuspm.exe"
    $IconPath   = Join-Path $RepoRoot "src-tauri\icons\icon.ico"
    $NsisDir    = Join-Path $RepoRoot "src-tauri\target\release\bundle\nsis"
    $SetupExe   = Join-Path $NsisDir "NexusPM_${Version}_x64-setup.exe"
    $UpdateExe  = Join-Path $NsisDir "NexusPM_${Version}_x64-update.exe"
    $NsiScript  = Join-Path $RepoRoot "installer\nexuspm-updater.nsi"

    if (-not (Test-Path $BinaryPath)) {
        Write-Error "Binaire introuvable : $BinaryPath. Lancez d'abord npm run tauri:build."
        exit 1
    }

    if (-not (Test-Path $NsisDir)) {
        New-Item -ItemType Directory -Path $NsisDir -Force | Out-Null
    }

    # Localiser makensis.exe (priorite a NSIS complet, puis cache NSIS* versionne de Tauri)
    $MakensisFromPath = Get-Command makensis -ErrorAction SilentlyContinue
    $TauriNsisCandidates = @()
    $TauriCacheDir = Join-Path $env:LOCALAPPDATA "tauri"
    if (Test-Path $TauriCacheDir) {
        $TauriNsisDirs = Get-ChildItem -Path $TauriCacheDir -Directory -Filter "NSIS*" -ErrorAction SilentlyContinue |
            Sort-Object Name -Descending
        foreach ($dir in $TauriNsisDirs) {
            $rootExe = Join-Path $dir.FullName "makensis.exe"
            if (Test-Path $rootExe) {
                $TauriNsisCandidates += $rootExe
            }
        }
        if ($TauriNsisCandidates.Count -eq 0) {
            $TauriNsisCandidates = Get-ChildItem -Path $TauriCacheDir -Recurse -Filter "makensis.exe" -ErrorAction SilentlyContinue |
                Select-Object -ExpandProperty FullName
        }
    }

    $MakensisCandidates = @(
        $(if ($MakensisFromPath) { $MakensisFromPath.Source } else { $null }),
        "C:\Program Files (x86)\NSIS\makensis.exe",
        "C:\Program Files\NSIS\makensis.exe"
    ) + $TauriNsisCandidates
    $MakensisCandidates = $MakensisCandidates | Where-Object { $_ -and (Test-Path $_) }

    $Makensis = $MakensisCandidates | Select-Object -First 1
    if (-not $Makensis) {
        Write-Error "makensis.exe introuvable. Installez NSIS 3.x ou executez d'abord npm run tauri:build."
        exit 1
    }

    Write-Host "[2/2] Compilation de l'assistant de mise a jour (-update.exe) avec $Makensis..." -ForegroundColor Yellow
    & $Makensis `
        "/INPUTCHARSET" "UTF8" `
        "/DVERSION=$Version" `
        "/DBINARY_PATH=$BinaryPath" `
        "/DICON_PATH=$IconPath" `
        "/DOUTFILE=$UpdateExe" `
        $NsiScript

    if ($LASTEXITCODE -ne 0) {
        Write-Error "Echec de la compilation NSIS de l'updater (code $LASTEXITCODE)."
        exit $LASTEXITCODE
    }

    if (-not (Test-Path $UpdateExe)) {
        Write-Error "L'executable de mise a jour n'a pas ete genere : $UpdateExe"
        exit 1
    }

    Write-Host ""
    Write-Host "=== Packaging termine avec succes ===" -ForegroundColor Green
    if (Test-Path $SetupExe) {
        Write-Host "  * Nouvelle installation : $SetupExe" -ForegroundColor Green
    } else {
        Write-Host "  * Nouvelle installation : (non genere avec -SkipTauriBuild)" -ForegroundColor DarkYellow
    }
    Write-Host "  * Mise a jour existant  : $UpdateExe" -ForegroundColor Green
    Write-Host "  * Binaire autonome      : $BinaryPath" -ForegroundColor Gray
}
finally {
    Pop-Location
}
