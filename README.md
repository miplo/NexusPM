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

## Fonctionnalités disponibles (Jalons 1 & 2 complets)

- **Launcher Local / Online**, coffre chiffré local AES-256-GCM, assistant 1er Administrateur (`Argon2id`) et connexion sécurisée.
- **Administration & Matrice RBAC** : gestion des comptes utilisateurs, réinitialisation de mot de passe, droits par Espace et surcharge par Projet.
- **Espaces, Dossiers, Projets & Templates** : arborescence sidebar, création de modèles réutilisables et **duplication profonde** avec décalage automatique des dates.
- **Paramétrage à la volée** : statuts personnalisés (ordre, couleur, catégorie) et champs personnalisés sur 8 types métier.
- **Gestion complète des tâches** : sous-tâches, checklists, priorités, jalons, tags, champs custom, commentaires `@mentions`, pièces jointes chiffrées AES-256-GCM et suivi du temps (chronomètre live + saisie manuelle).
- **Vues & Pilotage** :
  - **Tableau de bord** : KPIs (avancement, retards, jalons, passé vs estimé) et 4 graphiques interactifs (`Recharts`).
  - **Vue Liste** (groupement, tri, édition inline, colonnes custom) & **Vue Kanban** (drag & drop `@dnd-kit`).
  - **Vue Gantt** : timeline zoomable (Jour/Semaine/Mois/Trimestre), déplacement/redimensionnement des barres, **dépendances** (flèches SVG + détection de cycles) et **jalons**.
  - **Vue Calendrier** : Mois / Semaine / Jour avec **drag & drop** des échéances.
  - **Recherche globale `Ctrl+K`** (filtrée RBAC) et **Filtres / Vues sauvegardés**.
- **Audit & Portabilité** :
  - **Journal d'activité (Audit Log)** consultable et filtrable.
  - **Import / Export** : CSV, Excel (`.xlsx`), rapport PDF et sauvegarde/restauration JSON complète.

---

## Feuille de route

- [x] **Jalon 0** — Socle technique Tauri v2, React 19, Design System Clair/Sombre, i18n FR/EN, Docker & CI/CD Windows
- [x] **Jalon 1** — Stockage local chiffré AES-256-GCM, Auth Argon2id, Admin & RBAC, Espaces/Dossiers/Projets/Templates, Statuts & Champs custom, Tâches complètes, Vues Liste & Kanban, `Ctrl+K` & Vues sauvegardées
- [x] **Jalon 2** — Tableau de bord KPIs/graphiques, Vue Gantt (dépendances & jalons), Vue Calendrier drag & drop, Journal d'audit UI, Import/Export (CSV, Excel `.xlsx`, PDF, JSON)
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
