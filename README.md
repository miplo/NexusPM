# NexusPM

![Version](https://img.shields.io/badge/version-2.1.5-6366F1?style=flat-square)
![License](https://img.shields.io/badge/licence-GNU%20AGPL--3.0-10B981?style=flat-square)
![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D6?style=flat-square)
![Tauri](https://img.shields.io/badge/Tauri-v2-FFC131?style=flat-square)
![Rust](https://img.shields.io/badge/Rust-1.77%2B-DEA584?style=flat-square)
![React](https://img.shields.io/badge/React-19%20%2B%20TypeScript-61DAFB?style=flat-square)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-TLS%20%2B%20LISTEN%2FNOTIFY-336791?style=flat-square)

Application bureautique Windows (`.exe`) de gestion de projet inspirée des applications modernes et récentes de gestion de projet, bâtie sur **Tauri v2**, **Rust**, **React 19**, **TypeScript** et **Tailwind CSS v4**, distribuée **100 % gratuitement et Open Source** sous licence **GNU Affero General Public License v3.0 (AGPL-3.0)**.

- [NexusPM](https://github.com/miplo/NexusPM) - Open-source (AGPL-3.0) Windows desktop project manager with an AES-256-GCM encrypted local vault and direct self-hosted PostgreSQL support.

---

## Architecture hybride & Sécurité

- **2 modes de fonctionnement indépendants** sélectionnables au lancement sur un même trait `DataStore` Rust :
  - **Mode Local (Offline — AES-256-GCM)** : moteur SQLite embarqué (`rusqlite`) persisté atomiquement en coffre chiffré **AES-256-GCM** (`nexuspm.nxdb`), clé maître 256 bits protégée dans le **Gestionnaire d'identifiants Windows (`keyring`)**, pièces jointes (tâches & chat) chiffrées individuellement en AES-256-GCM (aucune donnée métier en clair sur disque).
  - **Mode Online (PostgreSQL — TLS + Temps réel)** : connexion directe **PostgreSQL + TLS natif Windows Schannel**, profils enregistrés sans mot de passe (secrets isolés dans **Windows Credential Manager**), migrations SQL automatiques (`V001`/`V002`/`V003`), pièces jointes partagées en base (`BYTEA`) et synchronisation **temps réel natif `LISTEN / NOTIFY`** sans serveur intermédiaire.
- **Migration intégrale `Local → PostgreSQL` (v2.0)** :
  - Transfert de tous les espaces, dossiers, projets, statuts, champs personnalisés, tâches, sous-tâches, checklists, commentaires, dépendances, canaux/messages de chat **et pièces jointes chiffrées**.
  - Déchiffrement `AES-256-GCM` en mémoire, calcul d'empreinte **SHA-256**, insertion atomique dans PostgreSQL (`BYTEA`) et vérification stricte de `OCTET_LENGTH` avec rapport d'intégrité.
  - 3 stratégies de résolution de conflits configurables : **Ignorer les existants**, **Mettre à jour / Écraser**, ou **Importer comme copie (`(Import local)`)**.
- **Authentification & Contrôle d'accès (RBAC)** :
  - Mots de passe hachés en **Argon2id** avec sel aléatoire.
  - Comptes créés et édités exclusivement par un **Administrateur global** (assistant dédié au premier lancement, fiche contact complète avec email immuable, protection contre l'auto-désactivation).
  - Droits granulaires (`Administrateur`, `Contributeur`, `Lecteur`) par **Espace**, centralisés dans *Administration & Droits* et appliqués systématiquement côté backend Rust.
- **Interface moderne & personnalisable** :
  - **Multilingue (`i18next`)** : Français par défaut (`src/locales/fr.json`) et Anglais (`src/locales/en.json`), extensible par ajout de fichiers JSON.
  - **Thèmes & Palettes** : mode Clair / Sombre / Système + **6 templates de couleurs** harmonieux.

---

## Nouveautés majeures — Version 2.1.5

- **Assistant IA — Optimisation anti-dépassement de contexte (`400` / `413`)** :
  - **Filtrage strict du contexte LLM** : seul le projet ciblé/actif est transmis au modèle (les autres projets de l'espace sont exclus), avec uniquement les champs légers des tâches (`id`, `title`, `status`, `priority`, `assigneeIds`, `estimatedHours`, `dueDate`), des jalons (`id`, `title`, `dueDate`), des membres (`id`, `displayName`) et la date du jour, sans descriptions longues ni commentaires.
  - **Plafond de sortie systématique (`4096` tokens)** : ajout de `"max_tokens": 4096` (ou `maxOutputTokens: 4096` pour Google Gemini / `max_completion_tokens: 4096` pour `o1`/`o3`) dans tous les appels fournisseurs IA.

### Rappels — Versions 2.0.0 → 2.1.4

- **v2.1.4** : Renommage et édition d'un Espace depuis le menu latéral gauche (crayon au survol) et la fenêtre principale (`SpaceOverviewView` : nom, description, couleur) avec contrôle d'unicité et journalisation d'audit.

- **v2.1.3** : Vue Kanban avec **`DragOverlay`** flottant suivant le curseur, prise sur toute la carte, détection de collision `pointerWithin` corrigeant le dépôt en colonne centrale vide (*En cours*) et mise à jour optimiste instantanée.
- **v2.1.2** : Vue Liste « Figer les volets » façon Excel (défilement vertical corrigé), suppression par lots avec modale de contrôle en Vue Tableur et réorganisation des lignes par glisser-déposer en Vue Gantt.
- **v2.1.0 & v2.1.1 (Assistant IA BYOK)** : Assistant IA multi-fournisseurs (**Google Gemini** dont `gemini-3.8-flash`, **OpenAI**, **Anthropic Claude**, **Groq / Serveur local compatible OpenAI**), clé API isolée dans **Windows Credential Manager**, tiroir `Ctrl+J`, **SAS de validation humain interactif (`@dnd-kit`)** et exécution atomique SQLite / PostgreSQL (`LISTEN / NOTIFY`).
- **v2.0.3** : Export Excel (`.xlsx`) hiérarchique aligné sur la vue Tableur et connecteurs Gantt gauche/droite 1↔1 à la volée.
- **v2.0.2** : Export PDF avec graphiques (Tableau de bord projet & Accueil), héritage par défaut de *« Assigné à »* sur les sous-tâches, chevron *Tout déplier / Tout replier* en vue Tableur et pagination du Journal d'audit.
- **v2.0.0 & v2.0.1** : Mise à jour automatique intégrée (`tauri-plugin-updater` + GitHub Releases avec sauvegarde auto `nexuspm.nxdb.pre-<ver>.bak`), migration complète des pièces jointes (`AES-256-GCM` → `BYTEA` vérifié SHA-256 + `OCTET_LENGTH`) et distribution 100 % Open Source (GNU AGPL-3.0).

> Consultez [CHANGELOG.md](CHANGELOG.md) pour l'historique détaillé des versions (`v1.0.0` → `v2.1.5`).

---

## Vue d'ensemble des fonctionnalités

- **Launcher hybride & Administration** : coffre local chiffré AES-256-GCM, gestion de profils PostgreSQL (test latence/TLS), assistant 1er Administrateur, fiches utilisateurs complètes, matrice RBAC, Paramètres de l'application (Jours travaillés, 6 thèmes, fiche légale & Service IT, Migration, Mises à jour, Licence).
- **Accueil & Tableaux de bord personnalisables** : KPIs fixes + cartes graphiques & listes réordonnables par glisser-déposer (1/2 ou pleine largeur), panneau Nouveautés masquable.
- **10 vues projet complémentaires** :
  - **Tableau de bord** personnalisable (`Recharts`)
  - **Vue Liste** (groupement/tri, chevrons par statut et sous-tâches, édition inline)
  - **Vue Tableur (`TableView`)** (grille compacte, chevron tout déplier/replier, actions groupées statut/priorité/suppression, colonne épinglable, colonnes `+`)
  - **Vue Kanban** (drag & drop inter- et intra-colonnes `@dnd-kit`, sous-tâches cochables sur carte)
  - **Vue Gantt** (zoom Jour/Semaine/Mois/Trimestre, réorganisation des lignes par glisser-déposer, tri sur `TÂCHE`, dépendances SVG 1↔1 anti-cycles, jalons, chevrons sous-tâches)
  - **Vue Calendrier** (Mois / Semaine / Jour avec drag & drop, cartes enrichies, jours non travaillés grisés)
  - **Vue Carte mentale (`MindMapView`)** (graphe gauche-droite `@xyflow/react`, connecteurs dynamiques, plein écran)
  - **Vue Équipe (`TeamView`)** (colonnes par collaborateur, drag & drop de réassignation)
  - **Vue Plan (`PlanView`)** (carte vectorielle des sites hors-ligne + Plan d'action par phases & jalons)
  - **Vue Charges (`WorkloadView`) & Suivi du temps** (hiérarchie parent → sous-tâches, alertes de surcharge, chronomètre live + saisie H/min)
- **Collaboration, Recherche & Portabilité** :
  - **Chat d'équipe** par Espace et par Projet (fils, `@mentions`, pièces jointes, temps réel PostgreSQL)
  - **Notifications hybrides** (cloche + centre, préférences, toasts, rappels d'échéance, alertes natives Windows)
  - **Recherche globale `Ctrl+K`** (espaces, projets, tâches, `#tags`, filtrée RBAC), **Journal d'audit paginé**, **Confirmations anti-suppression** et **Import / Export natif Windows** (CSV, Excel `.xlsx`, PDF avec graphiques, JSON).

---

## Installation & Mise à jour (Windows)

Deux exécutables sont produits à chaque release Windows (disponibles dans GitHub Releases / artefacts `NexusPM-Windows-x64` ou via `npm run tauri:build:release`) :

| Exécutable | Cas d'usage | Impact sur vos données locales |
| --- | --- | --- |
| `NexusPM_2.1.5_x64-setup.exe` | Nouvelle installation sur un poste Windows (mode `currentUser`, sans droits admin) | Aucun écrasement du coffre s'il existe déjà |
| `NexusPM_2.1.5_x64-update.exe` | Mise à jour hors-ligne d'une installation existante | Zéro perte : sauvegarde auto dans `data\backups\`, remplacement exclusif de `nexuspm.exe` |
| **Mise à jour auto intégrée** | Notification in-app via GitHub Releases (`latest.json` signé Minisign) | Zéro perte : sauvegarde auto `nexuspm.nxdb.pre-<ver>.bak` avant installation |

Vos données locales sont isolées dans `%LOCALAPPDATA%\miplo\NexusPM\data\nexuspm.nxdb` et vos secrets dans le Gestionnaire d'identifiants Windows — totalement séparés du dossier d'installation `%LOCALAPPDATA%\NexusPM\`.

> **Sécurité, Windows Defender SmartScreen & Vérification SHA-256** : L'exécutable étant tout récent, Windows Defender SmartScreen affichera probablement son alerte habituelle au premier lancement (*« Windows a protégé votre ordinateur » → Informations complémentaires → Exécuter quand même*). C'est normal en l'absence de certificat de signature commerciale : le dossier d'adhésion au programme **SignPath Foundation** (signature de code gratuite pour les projets Open Source) est en cours d'instruction (voir [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md)). En attendant, les binaires sont compilés directement et publiquement depuis le code source via GitHub Actions, et leur empreinte SHA-256 est vérifiable sur la page de Release :

```powershell
Get-FileHash .\NexusPM_2.1.5_x64-setup.exe -Algorithm SHA256
```

Consultez le guide complet (installation, PostgreSQL, migration & génération de clé Minisign) : [docs/INSTALLATION_ET_POSTGRESQL.md](docs/INSTALLATION_ET_POSTGRESQL.md).

---

## Démarrage en développement

```powershell
# Installer les dépendances frontend
npm install

# Lancer l'application bureautique en mode développement (Tauri + Vite)
npm run tauri:dev

# Contrôles qualité complets
npm run typecheck
npm run lint
npm run test
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

# Générer les 2 exécutables Windows Release (-setup.exe + -update.exe)
npm run tauri:build:release
```

### PostgreSQL local de développement (Mode Online)

```powershell
docker compose -f docker/docker-compose.yml up -d
```

---

## Licence & Soutien

Copyright © 2026 **SYNíR Studio** ([synir.studio@gmail.com](mailto:synir.studio@gmail.com)).

**NexusPM** est un logiciel **100 % gratuit et Open Source**, distribué sous licence **GNU Affero General Public License v3.0 (AGPL-3.0)**. Toutes les fonctionnalités (Mode Local chiffré, Mode Online PostgreSQL temps réel, toutes les vues, migration et mises à jour automatiques) sont accessibles librement sans aucune restriction ni abonnement obligatoire. Consultez le fichier [LICENSE](LICENSE) pour le texte intégral, ainsi que nos engagements de sécurité et confidentialité dans [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) et [PRIVACY.md](PRIVACY.md).

### Soutenir le projet (*Pay-What-You-Want*)

Si NexusPM vous fait gagner du temps au quotidien (en usage personnel ou en entreprise), vous pouvez soutenir son développement indépendant par une contribution libre du montant de votre choix :

- **GitHub Sponsors / Soutien libre** : [https://github.com/sponsors/miplo](https://github.com/sponsors/miplo)
- **Contact & entreprises** : [synir.studio@gmail.com](mailto:synir.studio@gmail.com)
