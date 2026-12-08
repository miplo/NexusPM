# NexusPM

Application bureautique Windows (`.exe`) de gestion de projet inspirée des applications modernes et récentes de gestion de projet, bâtie sur **Tauri v2**, **Rust**, **React 19**, **TypeScript** et **Tailwind CSS v4**, distribuée sous licence **GNU Affero General Public License v3.0 (AGPL-3.0)**.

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

## Notes de version — Version 1.1.1 (08 décembre 2026)

### Correctifs & améliorations v1.1.1

- **Estimation en Heures + Minutes** : dans la fiche tâche, le champ Estimation suit désormais la même saisie claire **heures (`h`) + minutes (`min`)** que le Suivi du temps.
- **Kanban — Réorganisation dans une même colonne** : les cartes peuvent être réordonnées librement par glisser-déposer à l'intérieur d'une même colonne (persistance de l'ordre côté SQLite et PostgreSQL).
- **Gantt — Tri par clic sur `TÂCHE`** : un clic sur l'en-tête **`TÂCHE`** trie automatiquement toutes les tâches et sous-tâches par ordre croissant (`A → Z`) puis décroissant (`Z → A`).
- **Carte mentale — Connecteurs & curseur corrigés** : les points de connexion sur chaque carte permettent à nouveau de créer dynamiquement une sous-tâche (glisser un connecteur vers le vide) ou de reparenter une tâche (glisser vers une autre carte), et le curseur redevient normal au survol (main uniquement pendant le déplacement).
- **Vue Plan — Retrait des villes inutiles** : possibilité de retirer n'importe quelle ville prédéfinie ou personnalisée de la carte des sites (avec option pour rétablir les villes par défaut).
- **Navigation & Ergonomie** : **Journal d'audit** déplacé en bas du menu latéral juste au-dessus du profil utilisateur ; suppression du double symbole `©` dans la modale *À propos de NexusPM & Documentation*.
- **Notifications (cloche) fiabilisées** : détection étendue aux tâches non assignées créées par l'utilisateur, retour visuel immédiat lors du clic sur « Vérifier les échéances », navigation directe sur clic et z-index relevé au-dessus des vues Tableur/Gantt.
- **Migration Local → PostgreSQL & Service Informatique** :
  - Nouveaux champs **Email** et **Téléphone du Service Informatique** dans *Paramètres de l'application → Informations sur votre organisation*.
  - Nouvel onglet **Migration** permettant de transférer les données locales (`nexuspm.nxdb`) vers une base PostgreSQL configurée/connectée sans altérer la base locale — ou d'afficher automatiquement un message invitant à contacter le **Service Informatique** avec ses coordonnées lorsqu'aucune connexion PostgreSQL active n'est présente.

### Précédemment en v1.1.0 (08 décembre 2026)

- **Vue Tableur (`TableView`)** : affichage en grille compacte de type tableur avec numéros de ligne, sélection multiple et actions groupées (changement de statut / priorité en masse), colonne **Nom** épinglable, badges colorés de statut, drapeaux de priorité, édition inline, bouton **`+`** pour afficher/masquer les colonnes optionnelles et champs personnalisés, et ajout rapide en pied de tableau.
- **Vue Équipe (`TeamView`)** : vue par collaborateur (et tâches non assignées) avec barre d'avancement, heures estimées/passées, alertes de retard, filtres rapides, création assignée directe et **glisser-déposer d'un collaborateur à un autre** pour réassigner instantanément.
- **Vue Plan (`PlanView`)** : double mode 100 % hors-ligne — **Carte des sites** (carte vectorielle interactive avec épingles colorées par statut, placement de sites personnalisés et affectation rapide des tâches) + **Plan d'action (Phases & Jalons)** (feuille de route chronologique par jalons et phases mensuelles).
- **Réorganisation par glisser-déposer dans la barre de gauche** : réordonnez librement vos **Espaces** entre eux ainsi que vos **Projets** au sein d'un espace ou d'un dossier (ordre mémorisé automatiquement).
- **Calendrier Semaine & Jour enrichis** : les cartes des vues *Calendrier → Semaine* et *Calendrier → Jour* affichent désormais les mêmes informations détaillées qu'en vue Kanban (statut, priorité, jalon, dates, tags, compteur de sous-tâches, checklist, commentaires, pièces jointes, temps passé et avatar assigné).
- **Sécurité anti-suppression accidentelle généralisée** : **toutes** les actions Supprimer de l'application (projet, espace, dossier, tâche, checklist, temps, pièce jointe, commentaire, statut, champ custom, vue sauvegardée, dépendance Gantt, canal/message chat, profil PostgreSQL, accès membre, site personnalisé) affichent désormais une **modale de confirmation explicite** précisant que toute suppression est **définitive et irréversible**.

### Précédemment en v1.0.4 (08 décembre 2026)

- **Vue Kanban** : largeur des colonnes réduite de **10 %** (`288 px` au lieu de `320 px`) pour afficher davantage de colonnes simultanément sans défilement horizontal.
- **Paramètres de l'application** (nouvelle entrée sous *Administration & Droits* dans le menu latéral) :
  - **Jours travaillés** : sélection par cases à cocher des jours ouvrés de la semaine (Lundi à Vendredi par défaut, avec préréglages rapides). Dans la **vue Calendrier**, les jours non cochés sont visuellement grisés et hachurés, restent utilisables pour déposer ou créer des tâches, mais sont exclus du décompte des jours ouvrés affiché en en-tête.
  - **Template de couleurs (6 thèmes harmonieux)** : choix en direct parmi **6 dominantes** (*grise par défaut*, *violette*, *orange*, *rouge*, *bleue* et *verte*), déclinées automatiquement en mode Clair et en mode Sombre tout en conservant l'identité graphique de NexusPM.
  - **Informations sur votre organisation** : fiche légale complète pour un déploiement en entreprise (raison sociale, forme juridique, SIRET/SIREN, n° TVA, adresse complète, téléphone, email, site web, nom et fonction du responsable, référent RGPD/DPO, mentions légales complémentaires) avec aperçu synthétique.
  - **Licence** : consultation directe du texte intégral officiel de la licence **GNU Affero General Public License v3.0 (AGPL-3.0)** issu du dépôt GitHub (`LICENSE`), avec bouton de copie rapide.

### Précédemment en v1.0.3 (08 décembre 2026)

- **Vue Liste** : ajout d'un chevron sur chaque groupe de statut (`À faire`, `En cours`, `Terminé`, etc.) pour replier ou déplier en un clic toutes les tâches du statut.
- **Vue Kanban** : ajout sur chaque carte de tâche disposant de sous-tâches d'un chevron permettant de déplier/replier et cocher directement ses sous-tâches dans la carte.
- **Vue Gantt** : ajout d'un chevron directement dans l'en-tête de colonne **`TÂCHE`** pour replier/déplier en un clic l'ensemble des sous-tâches du diagramme (synchronisé avec le bouton de barre d'outils).
- **Carte mentale repensée (Mind Map)** :
  - Arborescence gauche-droite claire avec connecteurs latéraux (droite → gauche), courbes fluides sans chevauchement et espacement dynamique adapté aux titres multi-lignes.
  - Hauteur agrandie (`calc(100vh - 240px)`, min. `620 px`) et bouton **Plein écran** (icône carré entre `-` et le cadenas) avec sortie via **`Échap` (`Esc`)** ou la croix **`X`**, plus recadrage automatique.
- **Vue Charges** (renommée de *Charge* en **Charges**) : affichage hiérarchique clair tâche parente → sous-tâches (connecteur indenté `↳` dans la grille hebdomadaire et dans le journal de suivi du temps).
- **Tableau de bord projet personnalisable** : même système de personnalisation que l'accueil global (glisser-déposer, choix `1/2 largeur` / `Pleine largeur`, catalogue de 7 cartes dont statuts, priorités, charges, tendance, échéances, tâches prioritaires et jalons), en conservant fixes les **4 compteurs clés** en haut (*Avancement*, *En retard*, *Passé / Estimé*, *Jalons*).

### Précédemment en v1.0.2 (08 décembre 2026)

- **Import / Export natif Windows opérationnel** : écriture directe dans votre dossier `Téléchargements` via commande Rust sécurisée pour tous les formats (**CSV** compatible Excel `;` UTF-8, **Excel `.xlsx`**, **rapport PDF**, **sauvegarde JSON** incluant les sous-tâches, ainsi que les pièces jointes), avec confirmation du chemin exact et bouton **« Afficher dans le dossier »** (Explorateur Windows).
- **Double packaging Windows sans perte de données** :
  - `NexusPM_1.1.1_x64-setup.exe` : **nouvelle installation** complète sur un nouveau poste Windows.
  - `NexusPM_1.1.1_x64-update.exe` : **mise à jour d'une installation existante** avec fermeture propre de NexusPM, sauvegarde automatique de sécurité du coffre local (`nexuspm.nxdb.pre-1.1.1.bak`) et remplacement exclusif de `nexuspm.exe` — **zéro perte de données** (projets, tâches, pièces jointes, clé Windows Credential Manager et profils PostgreSQL conservés intacts).
- **Vue Gantt** : ajout d'un bouton **« Tout replier / Tout déplier »** en un clic dans la barre d'outils pour afficher ou masquer toutes les sous-tâches.
- **Héritage des dates sur les sous-tâches** : toute nouvelle sous-tâche hérite par défaut de la date de début et de la date d'échéance de sa tâche parente.
- **Licence** : passage à la licence **GNU Affero General Public License v3.0 (AGPL-3.0)**.

### Précédemment en v1.0.1 (08 décembre 2026)

- **Administration & Matrice RBAC centralisée** : fiches utilisateurs complètes éditables (Prénom, Nom, email immuable, Téléphone, Organisation, Titre, Service, Rôle global, Activé Oui/Non, Commentaire, 24 couleurs), réinitialisation de mot de passe, protection contre l'auto-désactivation et matrice RBAC par Espace réservée à l'Administrateur.
- **Pilotage projets & paramétrage à la volée** : 3 dates de suivi projet (**Début**, **Échéance**, **Fin réelle**), édition complète des statuts et champs personnalisés, et palette étendue à **24 couleurs** dans toute l'application.
- **Tâches, Suivi du temps & Ergonomie** : **éditeur de texte enrichi** pour la description, cases à cocher & chevrons sous-tâches (Liste & Gantt), tags `#tag` indexés dans `Ctrl+K`, suivi du temps clarifié (chronomètre live + saisie Heures/Minutes éditable & supprimable) exploité dans **Charge → Suivi du temps**, navigation `‹` / `›` entre cartes, fermeture `Échap` généralisée et aide contextuelle `?`.

---

## Fonctionnalités complètes

- **Launcher hybride Local / Online** : ouverture ou création du coffre chiffré local AES-256-GCM, gestion complète des profils PostgreSQL avec test de connectivité/latence/TLS, assistant 1er Administrateur (`Argon2id`) et connexion sécurisée.
- **Espaces, Dossiers, Projets & Templates** : arborescence sidebar, regroupement et glisser-déposer de projets dans les dossiers, 3 dates de pilotage projet, modèles réutilisables et **duplication profonde** avec décalage automatique des dates.
- **Vues & Pilotage** :
  - **Tableau de bord personnalisable** : 4 KPIs fixes (*Avancement*, *En retard*, *Passé / Estimé*, *Jalons*) + cartes graphiques & listes configurables (drag & drop, 1/2 ou pleine largeur).
  - **Vue Liste** (groupement par statut/priorité avec chevron replier/déplier par groupe, tri, édition inline, chevron déplier/replier les sous-tâches), **Vue Tableur** (grille éditable, colonne épinglable, colonnes `+` configurables & actions groupées) & **Vue Kanban** (drag & drop `@dnd-kit`, sous-tâches dépliables et cochables sur chaque carte).
  - **Vue Gantt** : timeline zoomable (Jour/Semaine/Mois/Trimestre), sous-tâches affichées par défaut avec chevron par tâche + chevron global en en-tête `TÂCHE`, déplacement/redimensionnement, **dépendances** (flèches SVG + anti-cycles) et **jalons**.
  - **Vue Calendrier** : Mois / Semaine / Jour avec **drag & drop** des échéances, cartes enrichies façon Kanban en Semaine & Jour, jours non travaillés visuellement grisés et compteur de jours ouvrés.
  - **Vue Carte mentale (Mind Map)** : graphe hiérarchique gauche-droite sans chevauchement (`@xyflow/react`), mode **plein écran** (`Échap` / `X`), création de branches/sous-tâches et réorganisation hiérarchique.
  - **Vue Équipe** (colonnes par collaborateur avec glisser-déposer de réassignation) & **Vue Plan** (carte vectorielle des sites hors-ligne + plan d'action par phases & jalons).
  - **Vue Charges (Workload) & Suivi du temps** : répartition hebdomadaire par collaborateur avec hiérarchie visuelle tâche → sous-tâches et alertes de surcharge **et** onglet dédié **Suivi du temps** (synthèse par collaborateur + journal éditable).
  - **Recherche globale `Ctrl+K`** (espaces, projets, tâches **et `#tags`**, filtrée RBAC) et **Filtres / Vues sauvegardés**.
- **Collaboration, Alertes & Portabilité** :
  - **Espace d'échange (Chat)** : canaux par Espace et par Projet, réponses en fil, `@mentions`, pièces jointes et recherche — synchronisé en temps réel en Mode Online.
  - **Notifications hybrides** : cloche + badge non-lu, centre de notifications, préférences configurables, toasts in-app, rappels d'échéance programmés et alertes **Windows natives** (`tauri-plugin-notification`).
  - **Journal d'activité (Audit Log)** filtrable et **Import / Export** natif Windows (CSV, Excel `.xlsx`, PDF, JSON).

---

## Installation & Mise à jour (Windows)

Deux exécutables sont générés à chaque release Windows (dans les artefacts GitHub Actions `NexusPM-Windows-x64` ou via `npm run tauri:build:release`) :

| Exécutable | Cas d'usage | Impact sur vos données locales |
| --- | --- | --- |
| `NexusPM_1.1.1_x64-setup.exe` | **Nouvelle installation** sur un nouveau PC Windows (crée les raccourcis et l'entrée Windows) | Aucun écrasement du coffre s'il existe déjà |
| `NexusPM_1.1.1_x64-update.exe` | **Mise à jour d'un NexusPM déjà installé** (PC perso ou pro, sans droits admin requis) | **Zéro perte** : sauvegarde auto de `nexuspm.nxdb` dans `data\backups\`, puis remplacement uniquement de `nexuspm.exe` |

> Vos données locales sont toujours isolées dans `%LOCALAPPDATA%\miplo\NexusPM\data\nexuspm.nxdb` et vos clés dans le **Gestionnaire d'identifiants Windows** — totalement séparées du dossier d'installation `%LOCALAPPDATA%\NexusPM\`. Les migrations de schéma (`V001` → `V003`) s'appliquent automatiquement à l'ouverture.

Consultez le guide complet : [docs/INSTALLATION_ET_POSTGRESQL.md](docs/INSTALLATION_ET_POSTGRESQL.md).

---

## Feuille de route

- [x] **Jalon 0** — Socle technique Tauri v2, React 19, Design System Clair/Sombre, i18n FR/EN, Docker & CI/CD Windows
- [x] **Jalon 1** — Stockage local chiffré AES-256-GCM, Auth Argon2id, Admin & RBAC, Espaces/Dossiers/Projets/Templates, Statuts & Champs custom, Tâches complètes, Vues Liste & Kanban, `Ctrl+K` & Vues sauvegardées
- [x] **Jalon 2** — Tableau de bord KPIs/graphiques, Vue Gantt (dépendances & jalons), Vue Calendrier drag & drop, Journal d'audit UI, Import/Export (CSV, Excel `.xlsx`, PDF, JSON)
- [x] **Jalon 3** — Carte mentale (`@xyflow/react`), Vue Charge (Workload), Espace d'échange (Chat), Notifications hybrides In-App + Windows natif & rappels d'échéance
- [x] **Jalon 4** — Adaptateur Online PostgreSQL + TLS natif Windows + temps réel `LISTEN / NOTIFY`, profils Keyring, optimisation bundle, guide d'installation & packaging `.exe` final
- [x] **v1.0.1 (08 décembre 2026)** — Migration SQL `V003`, fiches utilisateurs complètes & RBAC centralisé Admin, 3 dates projet, édition statuts/champs custom, palette 24 couleurs, éditeur riche, sous-tâches cochables + chevrons Liste/Gantt, suivi du temps dans Charge, recherche `#tags`, aide `?`, `‹`/`›` + `Échap`
- [x] **v1.0.2 (08 décembre 2026)** — Exports natifs Windows (CSV/Excel/PDF/JSON + Explorateur), switch Gantt « Tout replier / Tout déplier », héritage automatique des dates parentes sur les sous-tâches, double packaging Windows (`-setup.exe` + `-update.exe` sans perte) & licence GNU AGPL v3.0
- [x] **v1.0.3 (08 décembre 2026)** — Chevrons replier/déplier par statut (Liste), sous-tâches dépliables en Kanban, chevron global en en-tête Gantt (`TÂCHE`), Carte mentale gauche-droite sans chevauchement + plein écran (`Échap`/`X`), vue **Charges** hiérarchisée parent → sous-tâches & tableau de bord projet personnalisable
- [x] **v1.0.4 (08 décembre 2026)** — Colonnes Kanban -10 %, section **Paramètres de l'application** (jours travaillés + grisage/décompte Calendrier, 6 templates de couleurs Clair/Sombre, Informations légales sur votre organisation, texte intégral FR/EN de la Licence GNU AGPL v3.0)
- [x] **v1.1.0 (08 décembre 2026)** — Nouvelles vues **Tableur**, **Équipe** et **Plan** (carte des sites hors-ligne + feuille de route), réorganisation drag & drop des Espaces et Projets dans la sidebar, cartes Calendrier Semaine/Jour enrichies façon Kanban & modale de confirmation irréversible sur toutes les actions Supprimer
- [x] **v1.1.1 (08 décembre 2026)** — Estimation H+min, réordonnancement intra-colonne Kanban, tri croissant/décroissant Gantt sur `TÂCHE`, connecteurs & curseur Carte mentale corrigés, retrait libre des villes dans Plan, Journal d'audit en bas de sidebar, Notifications fiabilisées, correction double `©` À propos, coordonnées Service IT & onglet **Migration** Local → PostgreSQL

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

## PostgreSQL local de développement (Mode Online)

```powershell
docker compose -f docker/docker-compose.yml up -d
```

---

## Licence

Copyright © 2026 **SYNíR Studio** (`synir.studio@gmail.com`).

Ce projet est distribué sous licence **GNU Affero General Public License v3.0 (AGPL-3.0)**. Consultez le fichier [LICENSE](LICENSE) pour le texte complet de la licence.
