# NexusPM

Application bureautique Windows (`.exe`) de gestion de projet inspirée des applications modernes et récentes de gestion de projet, bâtie sur **Tauri v2**, **Rust**, **React 19**, **TypeScript** et **Tailwind CSS v4**.

---

## Architecture & Sécurité

- **2 modes de fonctionnement indépendants** sélectionnables au lancement sur un même trait `DataStore` Rust :
  - **Mode Local (Offline — opérationnel)** : moteur SQLite embarqué (`rusqlite`) persisté atomiquement en coffre chiffré **AES-256-GCM** (`nexuspm.nxdb`), clé maître 256 bits protégée dans le **Gestionnaire d'identifiants Windows (`keyring`)**, pièces jointes (tâches & chat) chiffrées individuellement en AES-256-GCM (aucune donnée en clair sur disque).
  - **Mode Online (PostgreSQL — opérationnel)** : connexion directe **PostgreSQL + TLS natif Windows Schannel**, profils enregistrés sans mot de passe (secrets isolés dans **Windows Credential Manager**), migrations SQL automatiques (`V001`/`V002`), pièces jointes partagées en base (`BYTEA`) et synchronisation **temps réel natif `LISTEN / NOTIFY`** sans serveur intermédiaire.
- **Authentification & Contrôle d'accès (RBAC)** :
  - Mots de passe hachés en **Argon2id** avec sel aléatoire.
  - Comptes créés exclusivement par un **Administrateur global** (assistant dédié au premier lancement).
  - Droits granulaires (`Administrateur`, `Contributeur`, `Lecteur`) par **Espace** avec surcharge possible par **Projet**, appliqués systématiquement côté backend Rust.
- **Interface moderne** :
  - **Multilingue (`i18next`)** : Français par défaut (`src/locales/fr.json`) et Anglais (`src/locales/en.json`), extensible par ajout de fichiers JSON.
  - **Thèmes** : Clair, Sombre et Système via variables sémantiques Tailwind CSS v4.

---

## Fonctionnalités disponibles (Version 1.0 complète — Jalons 1 à 4)

- **Launcher hybride Local / Online** : ouverture ou création du coffre chiffré local AES-256-GCM, gestion complète des profils PostgreSQL avec test de connectivité/latence/TLS, assistant 1er Administrateur (`Argon2id`) et connexion sécurisée.
- **Administration & Matrice RBAC** : gestion des comptes utilisateurs, réinitialisation de mot de passe, droits par Espace et surcharge par Projet.
- **Espaces, Dossiers, Projets & Templates** : arborescence sidebar, regroupement et glisser-déposer de projets dans les dossiers, modèles réutilisables et **duplication profonde** avec décalage automatique des dates.
- **Paramétrage à la volée** : statuts personnalisés (ordre, couleur, catégorie) et champs personnalisés sur 8 types métier.
- **Gestion complète des tâches** : sous-tâches, checklists, priorités, jalons, tags, champs custom, commentaires `@mentions`, pièces jointes sécurisées et suivi du temps (chronomètre live + saisie manuelle).
- **Vues & Pilotage** :
  - **Tableau de bord** : KPIs et 4 graphiques interactifs (`Recharts`).
  - **Vue Liste** (groupement, tri, édition inline) & **Vue Kanban** (drag & drop `@dnd-kit`).
  - **Vue Gantt** : timeline zoomable (Jour/Semaine/Mois/Trimestre), déplacement/redimensionnement, **dépendances** (flèches SVG + anti-cycles) et **jalons**.
  - **Vue Calendrier** : Mois / Semaine / Jour avec **drag & drop** des échéances.
  - **Vue Carte mentale (Mind Map)** : graphe hiérarchique interactif (`@xyflow/react`), création de branches/sous-tâches et réorganisation hiérarchique.
  - **Vue Charge (Workload)** : répartition hebdomadaire par collaborateur vs capacité configurable avec alertes visuelles de surcharge.
  - **Recherche globale `Ctrl+K`** (filtrée RBAC) et **Filtres / Vues sauvegardés**.
- **Collaboration, Alertes & Portabilité** :
  - **Espace d'échange (Chat)** : canaux par Espace et par Projet, réponses en fil, `@mentions`, pièces jointes et recherche — synchronisé en temps réel en Mode Online.
  - **Notifications hybrides** : cloche + badge non-lu, centre de notifications, préférences configurables, toasts in-app, rappels d'échéance programmés et alertes **Windows natives** (`tauri-plugin-notification`).
  - **Journal d'activité (Audit Log)** filtrable et **Import / Export** (CSV, Excel `.xlsx`, PDF, JSON).

---

## Feuille de route

- [x] **Jalon 0** — Socle technique Tauri v2, React 19, Design System Clair/Sombre, i18n FR/EN, Docker & CI/CD Windows
- [x] **Jalon 1** — Stockage local chiffré AES-256-GCM, Auth Argon2id, Admin & RBAC, Espaces/Dossiers/Projets/Templates, Statuts & Champs custom, Tâches complètes, Vues Liste & Kanban, `Ctrl+K` & Vues sauvegardées
- [x] **Jalon 2** — Tableau de bord KPIs/graphiques, Vue Gantt (dépendances & jalons), Vue Calendrier drag & drop, Journal d'audit UI, Import/Export (CSV, Excel `.xlsx`, PDF, JSON)
- [x] **Jalon 3** — Carte mentale (`@xyflow/react`), Vue Charge (Workload), Espace d'échange (Chat), Notifications hybrides In-App + Windows natif & rappels d'échéance
- [x] **Jalon 4** — Adaptateur Online PostgreSQL + TLS natif Windows + temps réel `LISTEN / NOTIFY`, profils Keyring, optimisation bundle, guide d'installation & packaging `.exe` final

---

## Documentation & Déploiement

Consultez le guide complet : [docs/INSTALLATION_ET_POSTGRESQL.md](docs/INSTALLATION_ET_POSTGRESQL.md).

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

# Build Windows (.exe Release / NSIS)
npm run tauri:build
```

## PostgreSQL local de développement (Mode Online)

```powershell
docker compose -f docker/docker-compose.yml up -d
```
