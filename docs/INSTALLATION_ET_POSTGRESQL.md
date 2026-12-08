# Guide d'installation Windows & Déploiement PostgreSQL — NexusPM

Ce guide accompagne le Chef de Projet et les administrateurs pour installer l'application bureautique **NexusPM** sous Windows 10/11 et configurer le **Mode Local chiffré** ou le **Mode Online PostgreSQL + TLS + Temps Réel (`LISTEN / NOTIFY`)**.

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
- **Nouvelle installation** (installeur NSIS complet) : `src-tauri/target/release/bundle/nsis/NexusPM_1.0.1_x64-setup.exe`
- **Mise à jour d'une installation existante** (sans perte de données) : `src-tauri/target/release/bundle/nsis/NexusPM_1.0.1_x64-update.exe`
- **Exécutable autonome Release** : `src-tauri/target/release/nexuspm.exe`

### Mettre à jour un poste déjà installé (PC perso ou pro) sans rien perdre
1. Exécutez **`NexusPM_1.0.1_x64-update.exe`** (aucun droit administrateur requis).
2. L'assistant détecte automatiquement le dossier contenant votre installation existante (`%LOCALAPPDATA%\NexusPM\`) ou vous permet de le sélectionner.
3. Il ferme proprement NexusPM s'il est ouvert, crée une **sauvegarde automatique** de votre coffre chiffré dans `%LOCALAPPDATA%\miplo\NexusPM\data\backups\nexuspm.nxdb.pre-1.0.1.bak`, puis met à jour uniquement `nexuspm.exe`.
4. Vos projets, tâches, pièces jointes chiffrées, clé Windows Credential Manager et profils PostgreSQL restent **100 % intacts**. Les éventuelles migrations de base (`V001` → `V003`) s'exécutent automatiquement au redémarrage.

---

## 2. Mode Local (Offline chiffré AES-256-GCM)

Idéal pour un usage individuel, nomade ou confidentiel sans serveur :

1. Au lancement, cliquez sur **Initialiser le mode Local**.
2. NexusPM crée automatiquement une clé maître aléatoire 256 bits dans le **Gestionnaire d'identifiants Windows (`Credential Manager`)** sous `com.miplo.nexuspm`.
3. La base est stockée de manière atomique et chiffrée dans :
   `%LOCALAPPDATA%\miplo\NexusPM\data\nexuspm.nxdb`
4. Toutes les pièces jointes (tâches & chat) sont chiffrées individuellement en **AES-256-GCM** dans des fichiers `.enc` — **aucune donnée métier n'est jamais écrite en clair sur le disque**.
5. Créez le premier compte **Administrateur global** (mot de passe haché **Argon2id**).

> **Sauvegarde recommandée** : sauvegardez régulièrement `nexuspm.nxdb` ainsi que les exports JSON depuis le menu **Import / Export** de vos projets.

---

## 3. Mode Online (PostgreSQL + TLS + Temps réel)

Le Mode Online permet à toute une équipe Windows de travailler en **temps réel** sur la même base PostgreSQL **sans aucun serveur backend supplémentaire** (connexion directe TLS via Windows Schannel + push natif `LISTEN / NOTIFY`).

### Option A — PostgreSQL local de test avec Docker (2 minutes)
Un fichier `docker/docker-compose.yml` est fourni dans le dépôt :

```powershell
docker compose -f docker/docker-compose.yml up -d
```

Paramètres à saisir dans le Launcher (**Ajouter un serveur PostgreSQL**) :
- **Nom du profil** : `Docker Local`
- **Hôte** : `localhost`
- **Port** : `5432`
- **Base de données** : `nexuspm`
- **Utilisateur** : `nexuspm`
- **Mot de passe** : `nexuspm_dev_pwd` (voir `docker/docker-compose.yml`)
- **Chiffrement TLS** : `Désactivé (localhost / Docker dev uniquement)` ou `Préférer TLS`

### Option B — PostgreSQL Cloud gratuit / managé avec TLS (Recommandé pour une équipe distribuée)
Compatible nativement avec **Neon**, **Supabase**, **Scaleway Managed Database**, **AWS RDS**, **Azure Database for PostgreSQL** :

1. Créez une base PostgreSQL 15+ ou 16+ chez votre hébergeur.
2. Récupérez : `Host`, `Port` (5432), `Database`, `Username`, `Password`.
3. Dans le Launcher NexusPM → **Mode Online (PostgreSQL)** → **Ajouter un serveur PostgreSQL** :
   - Sélectionnez **Exiger TLS (Recommandé — Cloud & Production)**.
   - Cliquez sur **Tester la connexion** : NexusPM valide la latence réseau, la version PostgreSQL et le chiffrement TLS Schannel.
   - Cliquez sur **Enregistrer** (le mot de passe est enregistré exclusivement dans le **Gestionnaire d'identifiants Windows**, jamais dans `pg_profiles.json`).
4. Cliquez sur **Connecter** : NexusPM exécute automatiquement les migrations SQL (`V001`, `V002`, `V003`) si la base est vide ou d'une version antérieure, puis ouvre l'assistant de création du premier **Administrateur global**.

### Option C — Serveur PostgreSQL d'entreprise (On-Premise)
```sql
-- À exécuter en superuser sur votre serveur PostgreSQL d'entreprise :
CREATE USER nexuspm_app WITH PASSWORD 'VOTRE_MOT_DE_PASSE_FORT';
CREATE DATABASE nexuspm OWNER nexuspm_app ENCODING 'UTF8';
GRANT ALL PRIVILEGES ON DATABASE nexuspm TO nexuspm_app;
```
Activez `ssl = on` dans `postgresql.conf` et privilégiez `hostssl` dans `pg_hba.conf`.

---

## 4. Fonctionnement du Temps Réel & Stockage Partagé

- **Synchronisation instantanée (`LISTEN / NOTIFY`)** : dès qu'un collaborateur crée, déplace ou commente une tâche, envoie un message de chat ou déclenche une notification, PostgreSQL émet un événement sur le canal `nexuspm_events`. Tous les postes Windows connectés reçoivent l'événement en quelques millisecondes et rafraîchissent automatiquement leurs vues (Kanban, Liste, Gantt, Chat, Notifications).
- **Pièces jointes partagées** : en Mode Online, les pièces jointes des tâches et du chat sont stockées dans PostgreSQL (`BYTEA`), afin que chaque collaborateur autorisé (selon ses droits RBAC) puisse les ouvrir immédiatement depuis son poste.

---

## 5. Sécurité & Bonnes Pratiques

- Les profils de connexion (`%LOCALAPPDATA%\miplo\NexusPM\data\pg_profiles.json`) ne contiennent **aucun mot de passe**.
- Les mots de passe PostgreSQL et la clé AES locale sont isolés dans le **Gestionnaire d'identifiants Windows**.
- Les droits d'accès (`Administrateur`, `Contributeur`, `Lecteur`) par Espace et par Projet sont vérifiés côté Rust avant chaque lecture/écriture.
- L'ensemble des actions critiques est consigné dans le **Journal d'activité (Audit Log)**.
