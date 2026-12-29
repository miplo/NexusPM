# Guide d'installation Windows, Déploiement PostgreSQL & Mises à jour — NexusPM v2.0

Ce guide accompagne le Chef de Projet et les administrateurs pour installer l'application bureautique **NexusPM** sous Windows 10/11, configurer le **Mode Local chiffré**, déployer le **Mode Online PostgreSQL + TLS + Temps Réel (`LISTEN / NOTIFY`)**, et activer les **mises à jour automatiques signées (Minisign)**.

---

## 1. Installation de NexusPM sur Windows (`.exe`)

### Prérequis poste utilisateur
- **Windows 10 (version 1803+) ou Windows 11** (architecture 64 bits `x86_64`).
- **Microsoft Edge WebView2 Runtime** (préinstallé sur Windows 11 et sur la majorité des postes Windows 10 à jour).
- Aucune dépendance externe requise en Mode Local (ni Docker, ni Java, ni serveur web).

### Compilation / Packaging des 2 exécutables `.exe` depuis les sources
```powershell
# 1. Installer les dépendances frontend
npm install

# 2. Générer l'installeur complet (-setup.exe) ET l'assistant de mise à jour (-update.exe)
npm run tauri:build:release
```
Les livrables compilés se trouvent dans :
- **Nouvelle installation** (installeur NSIS complet) : `src-tauri/target/release/bundle/nsis/NexusPM_2.1.6_x64-setup.exe`
- **Mise à jour d'une installation existante** (sans perte de données) : `src-tauri/target/release/bundle/nsis/NexusPM_2.1.6_x64-update.exe`
- **Exécutable autonome Release** : `src-tauri/target/release/nexuspm.exe`

### Mettre à jour un poste déjà installé (PC perso ou pro) sans rien perdre
Vous disposez de **deux mécanismes complémentaires** (tous deux créent une sauvegarde automatique du coffre dans `%LOCALAPPDATA%\miplo\NexusPM\data\backups\nexuspm.nxdb.pre-<version>.bak`) :
1. **Mise à jour automatique intégrée** : au lancement (vérification silencieuse) ou via **À propos (`?`) / Paramètres → Mises à jour → Rechercher une mise à jour**. NexusPM vérifie la signature cryptographique **Minisign**, sauvegarde automatiquement `nexuspm.nxdb`, télécharge l'installeur et propose le redémarrage.
2. **Mise à jour hors-ligne (`NexusPM_2.1.6_x64-update.exe`)** : exécutez l'assistant de mise à jour (aucun droit administrateur requis). Il détecte votre installation existante (`%LOCALAPPDATA%\NexusPM\`), ferme proprement NexusPM, sauvegarde `nexuspm.nxdb`, puis remplace uniquement `nexuspm.exe`.

---

## 2. Mise à jour automatique (`tauri-plugin-updater`) & Clé de signature Minisign

NexusPM v2.0 embarque `tauri-plugin-updater` pointant vers GitHub Releases :
`https://github.com/miplo/NexusPM/releases/latest/download/latest.json`

Pour activer la signature cryptographique des releases automatiques sur votre dépôt GitHub :

### Étape 1 — Générer la paire de clés Minisign (une seule fois)
```powershell
npx tauri signer generate -w "$env:USERPROFILE\.tauri\nexuspm.key"
```
Choisissez un mot de passe robuste (optionnel mais recommandé). La commande génère :
- Une **clé privée** : `%USERPROFILE%\.tauri\nexuspm.key` *(ne JAMAIS la commiter dans Git !)*
- Une **clé publique** : `%USERPROFILE%\.tauri\nexuspm.key.pub`

### Étape 2 — Renseigner la clé publique dans `src-tauri/tauri.conf.json`
Copiez le contenu de `nexuspm.key.pub` dans `src-tauri/tauri.conf.json` à la place du placeholder :
```json
"plugins": {
  "updater": {
    "active": true,
    "endpoints": [
      "https://github.com/miplo/NexusPM/releases/latest/download/latest.json"
    ],
    "pubkey": "VOTRE_CLE_PUBLIQUE_MINISIGN_ICI",
    "windows": {
      "installMode": "passive"
    }
  }
}
```

### Étape 3 — Ajouter les secrets dans GitHub Actions
Dans votre dépôt GitHub → **Settings → Secrets and variables → Actions → New repository secret** :
1. **`TAURI_SIGNING_PRIVATE_KEY`** : collez le contenu intégral du fichier `nexuspm.key`.
2. **`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`** : indiquez le mot de passe choisi lors de la génération (laissez vide si aucun mot de passe n'a été défini).

Dès que vous pousserez un tag `v*` (ex. `git tag -a v2.1.6 -m "Release v2.1.6" && git push origin v2.1.6`), le workflow `.github/workflows/ci-windows.yml` compilera, signera les binaires et publiera automatiquement la GitHub Release avec `latest.json` (`includeUpdaterJson: true`).

---

## 3. Mode Local (Offline chiffré AES-256-GCM)

Idéal pour un usage individuel, nomade ou confidentiel sans serveur :

1. Au lancement, cliquez sur **Initialiser le mode Local**.
2. NexusPM crée automatiquement une clé maître aléatoire 256 bits dans le **Gestionnaire d'identifiants Windows (`Credential Manager`)** sous `com.miplo.nexuspm`.
3. La base est stockée de manière atomique et chiffrée dans :
   `%LOCALAPPDATA%\miplo\NexusPM\data\nexuspm.nxdb`
4. Toutes les pièces jointes (tâches & chat) sont chiffrées individuellement en **AES-256-GCM** dans des fichiers `.enc` — **aucune donnée métier n'est jamais écrite en clair sur le disque**.
5. Créez le premier compte **Administrateur global** (mot de passe haché **Argon2id**).

---

## 4. Mode Online (PostgreSQL + TLS + Temps réel) & Migration

Le Mode Online permet à toute une équipe Windows de travailler en **temps réel** sur la même base PostgreSQL **sans aucun serveur backend supplémentaire** (connexion directe TLS via Windows Schannel + push natif `LISTEN / NOTIFY`).

### Option A — PostgreSQL local de test avec Docker (2 minutes)
```powershell
docker compose -f docker/docker-compose.yml up -d
```
Paramètres à saisir dans le Launcher (**Ajouter un serveur PostgreSQL**) :
- **Hôte** : `localhost` · **Port** : `5432` · **Base** : `nexuspm` · **Utilisateur** : `nexuspm` · **Mot de passe** : `nexuspm_dev_pwd`
- **Chiffrement TLS** : `Désactivé (localhost / Docker dev uniquement)` ou `Préférer TLS`

### Option B — PostgreSQL Cloud managé avec TLS (Neon, Supabase, Scaleway, RDS, Azure)
1. Créez une base PostgreSQL 15+ ou 16+ chez votre hébergeur.
2. Dans le Launcher → **Ajouter un serveur PostgreSQL** → sélectionnez **Exiger TLS (Recommandé — Cloud & Production)** → cliquez sur **Tester la connexion** puis **Enregistrer**.
3. Cliquez sur **Connecter** : NexusPM exécute automatiquement les migrations SQL (`V001`, `V002`, `V003`).

### Option C — Serveur PostgreSQL d'entreprise (On-Premise)
```sql
CREATE USER nexuspm_app WITH PASSWORD 'VOTRE_MOT_DE_PASSE_FORT';
CREATE DATABASE nexuspm OWNER nexuspm_app ENCODING 'UTF8';
GRANT ALL PRIVILEGES ON DATABASE nexuspm TO nexuspm_app;
```
Activez `ssl = on` dans `postgresql.conf` et privilégiez `hostssl` dans `pg_hba.conf`.

### Migrer vos données locales (`nexuspm.nxdb`) + pièces jointes vers PostgreSQL
Depuis **Paramètres de l'application → Migration** :
1. Sélectionnez votre profil PostgreSQL cible (ou utilisez la connexion Online active).
2. Choisissez votre **stratégie de résolution des conflits** en cas de doublon de projet :
   - **Ignorer les existants** (défaut, aucun écrasement),
   - **Mettre à jour / Écraser** (remplace les données et pièces jointes existantes),
   - **Importer comme copie** (crée `<Nom> (Import local)`).
3. Lancez la migration : NexusPM déchiffre en mémoire chaque pièce jointe locale (tâches & chat), calcule son empreinte **SHA-256**, l'insère dans PostgreSQL (`BYTEA`) dans une transaction atomique, vérifie `OCTET_LENGTH`, puis affiche un rapport complet d'intégrité — sans jamais modifier votre coffre local.

---

## 5. Sécurité & Bonnes Pratiques

- Les profils de connexion (`%LOCALAPPDATA%\miplo\NexusPM\data\pg_profiles.json`) ne contiennent **aucun mot de passe**.
- Les mots de passe PostgreSQL et la clé AES locale sont isolés dans le **Gestionnaire d'identifiants Windows**.
- Les droits d'accès (`Administrateur`, `Contributeur`, `Lecteur`) par Espace sont vérifiés côté Rust avant chaque lecture/écriture.
- **Limite à connaître :** tous les postes partagent le même compte PostgreSQL. Une personne qui en détient les identifiants peut se connecter à la base avec un autre outil et contourner les droits de NexusPM comme le journal d'activité. Ne communiquez ces identifiants qu'à des personnes de confiance, restreignez l'accès réseau au serveur (`pg_hba.conf`) et changez le mot de passe au départ d'un collaborateur.
- En mode *Préférer TLS*, le repli sans chiffrement est réservé à la machine locale ; utilisez *Exiger TLS* pour tout serveur distant.
- L'ensemble des actions critiques est consigné dans le **Journal d'activité (Audit Log)**.
