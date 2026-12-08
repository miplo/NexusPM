# Privacy Policy / Politique de confidentialité — NexusPM

*Last updated / Dernière mise à jour : 2026-12-08*

---

## English

**NexusPM will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.**

### 1. Zero Telemetry & Zero Tracking
- NexusPM collects **no telemetry, analytics, crash reports, usage statistics, or advertising identifiers**.
- There is no central NexusPM cloud backend operated by SYNíR Studio.

### 2. Local Mode (Offline — AES-256-GCM)
- All spaces, folders, projects, tasks, comments, chat messages, audit logs, and attachments are stored **exclusively on the user's local machine** inside an AES-256-GCM encrypted vault (`%LOCALAPPDATA%\miplo\NexusPM\data\nexuspm.nxdb`).
- The 256-bit encryption master key is stored locally in **Windows Credential Manager** (`keyring`) and never leaves the device.

### 3. Online Mode (User-Managed PostgreSQL)
- When the user explicitly configures a PostgreSQL connection profile, NexusPM connects **directly** over TLS (Windows Schannel) to that PostgreSQL server.
- Connection passwords are stored locally in Windows Credential Manager and are never saved in plaintext configuration files.
- Data stored in PostgreSQL is governed solely by the server operator (the user or their organization).

### 4. Built-In Auto-Updater
- NexusPM checks `https://github.com/miplo/NexusPM/releases/latest/download/latest.json` over HTTPS to determine if a newer signed version is available.
- This request is a standard static file fetch to GitHub Releases and sends **no personal data, account details, or project content**.

### 5. Build & Code Signing Pipeline
- Official releases are compiled publicly via GitHub Actions and submitted for Open Source code signing (SignPath Foundation). Only public CI build metadata (commit SHA, build artifact hashes) is processed during signing—never any end-user data.

### 6. Contact
For any privacy or security inquiry: **SYNíR Studio** — [synir.studio@gmail.com](mailto:synir.studio@gmail.com).

---

## Français (Résumé)

**NexusPM ne transfère aucune information vers des systèmes réseau tiers, sauf demande ou configuration explicite de l'utilisateur ou de l'administrateur qui l'installe ou l'exploite.**

- **Zéro télémétrie / zéro suivi** : aucune donnée analytique, statistique ou personnelle n'est collectée par SYNíR Studio.
- **Mode Local** : 100 % hors-ligne dans un coffre chiffré AES-256-GCM (`nexuspm.nxdb`), clé protégée dans le Gestionnaire d'identifiants Windows.
- **Mode Online** : connexion directe TLS vers le serveur PostgreSQL choisi par l'utilisateur ou son organisation, sans serveur intermédiaire.
- **Mise à jour automatique** : simple lecture HTTPS de `latest.json` sur GitHub Releases, sans envoi de données utilisateur.
- **Contact** : [synir.studio@gmail.com](mailto:synir.studio@gmail.com).
