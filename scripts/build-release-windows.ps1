# =============================================================================
# NexusPM — Script de génération des 2 exécutables Windows Release :
#   1. NexusPM_<VERSION>_x64-setup.exe  (Nouvelle installation complète)
#   2. NexusPM_<VERSION>_x64-update.exe (Mise à jour sans perte de données)
# =============================================================================

param(
    [switch]$SkipTauriBuild
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    $pkg = Get-Content -Path (Join-Path $RepoRoot "package.json") -Raw | ConvertFrom-Json
    $Version = $pkg.version
    if (-not $Version) {
        throw "Impossible de lire la version dans package.json."
    }

    Write-Host "=== NexusPM v$Version — Packaging Windows (Setup + Update) ===" -ForegroundColor Cyan

    if (-not $SkipTauriBuild) {
        Write-Host "[1/2] Construction Tauri Release + installeur complet (-setup.exe)..." -ForegroundColor Yellow
        npm run tauri:build
        if ($LASTEXITCODE -ne 0) {
            throw "Echec de npm run tauri:build (code $LASTEXITCODE)."
        }
    }

    $BinaryPath = Join-Path $RepoRoot "src-tauri\target\release\nexuspm.exe"
    $IconPath   = Join-Path $RepoRoot "src-tauri\icons\icon.ico"
    $NsisDir    = Join-Path $RepoRoot "src-tauri\target\release\bundle\nsis"
    $SetupExe   = Join-Path $NsisDir "NexusPM_${Version}_x64-setup.exe"
    $UpdateExe  = Join-Path $NsisDir "NexusPM_${Version}_x64-update.exe"
    $NsiScript  = Join-Path $RepoRoot "installer\nexuspm-updater.nsi"

    if (-not (Test-Path $BinaryPath)) {
        throw "Binaire introuvable : $BinaryPath. Lancez d'abord npm run tauri:build."
    }

    if (-not (Test-Path $NsisDir)) {
        New-Item -ItemType Directory -Path $NsisDir -Force | Out-Null
    }

    # Localiser makensis.exe (Tauri le télécharge automatiquement dans %LOCALAPPDATA%\tauri\NSIS)
    $MakensisCandidates = @(
        (Get-Command makensis -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source),
        "$env:LOCALAPPDATA\tauri\NSIS\makensis.exe",
        "C:\Program Files (x86)\NSIS\makensis.exe",
        "C:\Program Files\NSIS\makensis.exe"
    ) | Where-Object { $_ -and (Test-Path $_) }

    $Makensis = $MakensisCandidates | Select-Object -First 1
    if (-not $Makensis) {
        throw "makensis.exe introuvable. Installez NSIS 3.x ou exécutez d'abord npm run tauri:build."
    }

    Write-Host "[2/2] Compilation de l'assistant de mise à jour (-update.exe) avec $Makensis..." -ForegroundColor Yellow
    & $Makensis `
        "/INPUTCHARSET" "UTF8" `
        "/DVERSION=$Version" `
        "/DBINARY_PATH=$BinaryPath" `
        "/DICON_PATH=$IconPath" `
        "/DOUTFILE=$UpdateExe" `
        $NsiScript

    if ($LASTEXITCODE -ne 0) {
        throw "Echec de la compilation NSIS de l'updater (code $LASTEXITCODE)."
    }

    Write-Host ""
    Write-Host "=== Packaging terminé avec succès ===" -ForegroundColor Green
    if (Test-Path $SetupExe) {
        Write-Host "  • Nouvelle installation : $SetupExe" -ForegroundColor Green
    } else {
        Write-Host "  • Nouvelle installation : (non généré avec -SkipTauriBuild)" -ForegroundColor DarkYellow
    }
    Write-Host "  • Mise à jour existant  : $UpdateExe" -ForegroundColor Green
    Write-Host "  • Binaire autonome      : $BinaryPath" -ForegroundColor Gray
}
finally {
    Pop-Location
}
