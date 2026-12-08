# NexusPM

Application bureautique Windows (`.exe`) de gestion de projet inspirée des applications modernes et récentes de gestion de projet, bâtie sur **Tauri v2**, **Rust**, **React 19**, **TypeScript** et **Tailwind CSS v4**.

---

## Architecture & Sécurité

- **2 modes de fonctionnement indépendants** sélectionnables au lancement sur un même trait `DataStore` Rust :
  - **Mode Local (Offline — opérationnel)** : moteur SQLite embarqué (`rusqlite`) persisté atomiquement en coffre chiffré **AES-256-GCM** (`nexuspm.nxdb`), clé maître 256 bits protégée dans le **Gestionnaire d'identifiants Windows (`keyring`)**, pièces jointes (tâches & chat) chiffrées individuellement en AES-256-GCM (aucune donnée en clair sur disque).
  - **Mode Online (PostgreSQL — opérationnel)** : connexion directe **PostgreSQL + TLS natif Windows Schannel**, profils enregistrés sans mot de passe (secrets isolés dans **Windows Credential Manager**), migrations SQL automatiques (`V001`/`V002`/`V003`), pièces jointes partagées en base (`BYTEA`) et synchronisation **temps réel natif `LISTEN / NOTIFY`** sans serveur intermédiaire.
- **Authentification & Contrôle d'accès (RBAC)** :
  - Mots de passe hachés en **Argon2id** avec sel aléatoire.
  - Comptes créés et édités exclusivement par un **Administrateur global** (assistant dédié au premier lancement, fiche contact complète avec email immuable, protection contre l'auto-désactivation).
  - Droits granulaires (`Administrateur`, `Contributeur`, `Lecteur`) par **Espace**, centralisés dans **Administration & Droits** et appliqués systématiquement côté backend Rust.
- **Interface moderne** :
  - **Multilingue (`i18next`)** : Français par défaut (`src/locales/fr.json`) et Anglais (`src/locales/en.json`), extensible par ajout de fichiers JSON.
  - **Thèmes** : Clair, Sombre et Système via variables sémantiques Tailwind CSS v4.

---

## Fonctionnalités disponibles (Version 1.0.1 — 08 décembre 2026)

- **Launcher hybride Local / Online** : ouverture ou création du coffre chiffré local AES-256-GCM, gestion complète des profils PostgreSQL avec test de connectivité/latence/TLS, assistant 1er Administrateur (`Argon2id`) et connexion sécurisée.
- **Administration & Matrice RBAC centralisée** : fiches utilisateurs complètes (Prénom, Nom, email immuable, Téléphone, Organisation, Titre, Service, Rôle global, Activé Oui/Non, Commentaire, 24 couleurs), réinitialisation de mot de passe, protection contre l'auto-désactivation et matrice RBAC par Espace réservée à l'Administrateur.
- **Espaces, Dossiers, Projets & Templates** : arborescence sidebar, regroupement et glisser-déposer de projets dans les dossiers, 3 dates de pilotage projet (**Début**, **Échéance**, **Fin réelle**), modèles réutilisables et **duplication profonde** avec décalage automatique des dates.
- **Paramétrage à la volée** : création, **modification**, réordonnancement et suppression de statuts personnalisés et champs personnalisés (8 types métier), avec palette étendue à **24 couleurs**.
- **Gestion complète des tâches** : **éditeur de texte enrichi** pour la description, sous-tâches avec validation rapide par case à cocher, checklists, priorités, jalons, tags colorés indexés dans `Ctrl+K`, champs custom, commentaires `@mentions`, pièces jointes sécurisées, suivi du temps clarifié (chronomètre live + saisie Heures/Minutes éditable & supprimable), navigation `‹` / `›` entre cartes et fermeture `Échap` généralisée + aide contextuelle `?`.
- **Vues & Pilotage** :
  - **Tableau de bord** : KPIs et 4 graphiques interactifs (`Recharts`).
  - **Vue Liste** (groupement, tri, édition inline, chevron déplier/replier les sous-tâches) & **Vue Kanban** (drag & drop `@dnd-kit`).
  - **Vue Gantt** : timeline zoomable (Jour/Semaine/Mois/Trimestre), sous-tâches affichées par défaut avec chevron déplier/replier, déplacement/redimensionnement, **dépendances** (flèches SVG + anti-cycles) et **jalons**.
  - **Vue Calendrier** : Mois / Semaine / Jour avec **drag & drop** des échéances.
  - **Vue Carte mentale (Mind Map)** : graphe hiérarchique interactif (`@xyflow/react`), création de branches/sous-tâches et réorganisation hiérarchique.
  - **Vue Charge (Workload) & Suivi du temps** : répartition hebdomadaire par collaborateur vs capacité configurable avec alertes de surcharge **et** onglet dédié **Suivi du temps** (synthèse par collaborateur + journal éditable).
  - **Recherche globale `Ctrl+K`** (espaces, projets, tâches **et `#tags`**, filtrée RBAC) et **Filtres / Vues sauvegardés**.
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
- [x] **v1.0.1 (08 décembre 2026)** — Migration SQL `V003`, fiches utilisateurs complètes & RBAC centralisé Admin, 3 dates projet, édition statuts/champs custom, palette 24 couleurs, éditeur riche, sous-tâches cochables + chevrons Liste/Gantt, suivi du temps clarifié & exploité dans Charge, recherche globale `#tags`, aide contextuelle `?`, navigation `‹`/`›` & fermeture `Échap` généralisée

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
