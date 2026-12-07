# NexusPM

Application bureautique Windows (`.exe`) de gestion de projet inspirée des applications modernes et récentes de gestion de projet, bâtie sur **Tauri v2**, **Rust**, **React 19**, **TypeScript** et **Tailwind CSS v4**.

---

## Architecture & Sécurité

- **2 modes de fonctionnement indépendants** sélectionnables au lancement sur un même trait `DataStore` Rust :
  - **Mode Local (Offline — opérationnel)** : moteur SQLite embarqué (`rusqlite`) persisté atomiquement en coffre chiffré **AES-256-GCM** (`nexuspm.nxdb`), clé maître 256 bits protégée dans le **Gestionnaire d'identifiants Windows (`keyring`)**, pièces jointes chiffrées individuellement en AES-256-GCM (aucune donnée en clair sur disque).
  - **Mode Online (Jalon 4)** : connexion directe **PostgreSQL + TLS** + temps réel natif `LISTEN / NOTIFY` sans serveur intermédiaire.
- **Authentification & Contrôle d'accès (RBAC)** :
  - Mots de passe hachés en **Argon2id** avec sel aléatoire.
  - Comptes créés exclusivement par un **Administrateur global** (assistant dédié au premier lancement).
  - Droits granulaires (`Administrateur`, `Contributeur`, `Lecteur`) par **Espace** avec surcharge possible par **Projet**, appliqués systématiquement côté backend Rust.
- **Interface moderne** :
  - **Multilingue (`i18next`)** : Français par défaut (`src/locales/fr.json`) et Anglais (`src/locales/en.json`), extensible par ajout de fichiers JSON.
  - **Thèmes** : Clair, Sombre et Système via variables sémantiques Tailwind CSS v4.

---

## Fonctionnalités disponibles (Jalon 1 complet)

- **Launcher Local / Online**, initialisation du coffre chiffré local, assistant 1er Administrateur et connexion sécurisée.
- **Administration & Matrice RBAC** : création/activation/désactivation d'utilisateurs, réinitialisation de mot de passe, affectation des droits par Espace et surcharge par Projet.
- **Espaces, Dossiers & Projets** : navigation arborescente dans la sidebar, couleurs, dates cibles et permissions dédiées.
- **Templates de projets** : création de modèles réutilisables et **duplication profonde** dans n'importe quel espace/dossier (statuts, champs personnalisés, tâches, sous-tâches, checklists, dépendances et décalage automatique des dates).
- **Paramétrage à la volée** :
  - **Statuts personnalisés** (nom, couleur, catégorie `À faire` / `En cours` / `Terminé`, réordonnancement).
  - **Champs personnalisés** (8 types : texte, nombre, date, liste déroulante, case à cocher, utilisateur, URL, devise).
- **Gestion complète des tâches** : fiche latérale détaillée, sous-tâches, checklists avec progression, priorités, jalons, tags, champs personnalisés, commentaires avec `@mentions`, pièces jointes chiffrées AES-256-GCM et suivi du temps (chronomètre live + saisie manuelle).
- **Vues & Productivité** : **Vue Liste** (groupement, tri, édition inline, colonnes custom), **Vue Kanban** (drag & drop `@dnd-kit` entre statuts), **Filtres / Vues sauvegardés** et **Recherche globale `Ctrl+K`** filtrée par RBAC.

---

## Feuille de route

- [x] **Jalon 0** — Socle technique Tauri v2, React 19, Design System Clair/Sombre, i18n FR/EN, Docker & CI/CD Windows
- [x] **Jalon 1** — Stockage local chiffré AES-256-GCM, Auth Argon2id, Admin & RBAC, Espaces/Dossiers/Projets/Templates, Statuts & Champs custom, Tâches complètes, Vues Liste & Kanban, `Ctrl+K` & Vues sauvegardées
- [ ] **Jalon 2** — Tableau de bord KPIs/graphiques, Vue Gantt (dépendances & jalons), Vue Calendrier, Journal d'audit UI, Import/Export (CSV, Excel, PDF, JSON)
- [ ] **Jalon 3** — Carte mentale (Mind Map), Vue Charge (Workload), Espace d'échange (Chat), Notifications hybrides In-App + Windows natif
- [ ] **Jalon 4** — Adaptateur Online PostgreSQL + TLS + temps réel `LISTEN / NOTIFY`, audit sécurité & packaging `.exe` final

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

# Build Windows (.exe NSIS)
npm run tauri:build
```

## PostgreSQL local de développement (Mode Online)

```powershell
docker compose -f docker/docker-compose.yml up -d
```
