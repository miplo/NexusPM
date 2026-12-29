# Changelog — NexusPM

Toutes les évolutions notables de **NexusPM** sont documentées dans ce fichier.
Le format s'appuie sur [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le versionnage respecte [SemVer](https://semver.org/).

---

## [2.1.6] — 2026-12-29

### Sécurité
- **PostgreSQL — mode « Préférer TLS »** : un échec TLS vers un hôte distant interrompt désormais la connexion, au lieu de basculer sans avertissement vers une session en clair. Le repli non chiffré reste possible vers la machine locale uniquement. S'applique aussi au canal temps réel (`LISTEN / NOTIFY`). **Un serveur distant sans TLS utilisé en mode « Préférer » cessera de se connecter** : activez TLS sur le serveur, ou choisissez explicitement *Désactivé*.
- **Import Excel / CSV** : SheetJS passe de `0.18.5` à `0.20.3` (CVE-2023-30533, CVE-2024-22363). SheetJS ne publiant plus sur npm, le paquet provient de la republication `@e965/xlsx`.
- Mise à jour de `i18next`.

### Documentation
- `PRIVACY.md` : description des données transmises au fournisseur d'IA choisi par l'utilisateur.
- Guide PostgreSQL : portée réelle des droits applicatifs lorsque les identifiants du serveur sont partagés.

---

## [2.1.5] — 2026-12-11

### Corrigé & Optimisé
- **Assistant IA — Optimisation du contexte LLM et plafond de sortie explicite (`src-tauri/src/services/ai_service.rs`)** :
  - **Filtrage strict du contexte envoyé au LLM** : seul le projet ciblé (ou actif) est injecté dans le prompt ; tous les autres projets de l'espace sont exclus afin d'éviter les dépassements de fenêtre de contexte (`400 Bad Request` / `413 Payload Too Large`).
  - **Allègement maximal des entités** : seules les propriétés essentielles sont transmises pour les tâches (`id`, `title`, `status`, `priority`, `assigneeIds`, `estimatedHours`, `dueDate`), les jalons (`id`, `title`, `dueDate`), les membres de l'espace (`id`, `displayName`) et la date du jour (`today`), sans descriptions longues ni historique des commentaires, en JSON compact.
  - **Plafond de sortie explicite (`4096` tokens)** : ajout systématique de `"max_tokens": 4096` (ou `"maxOutputTokens": 4096` pour Google Gemini, et `"max_completion_tokens": 4096` pour les modèles de raisonnement OpenAI `o1`/`o3`) dans toutes les requêtes envoyées aux fournisseurs IA (y compris serveur local compatible OpenAI en mode JSON et fallback).

---

## [2.1.4] — 2026-12-10

### Ajouté
- **Renommage et édition d'un Espace (menu latéral gauche & fenêtre principale)** (`WorkspaceSidebar.tsx`, `SpaceOverviewView.tsx`, `space_service.rs`) :
  - Ajout d'un bouton crayon au survol de chaque espace dans le menu latéral gauche (*Renommer l'espace*) pour les administrateurs, identique au renommage des projets.
  - Ajout d'un bouton crayon à côté du titre de l'espace dans la fenêtre principale (`SpaceOverviewView`) permettant de modifier le **nom**, la **description** et la **couleur** de l'espace.
  - Contrôle d'unicité du nom d'espace côté backend Rust (`space_service.rs`, insensible à la casse) avec journalisation d'audit (`space.updated`).

---

## [2.1.3] — 2026-12-10

### Corrigé & Amélioré
- **Vue Kanban — Glisser-déposer fluide avec suivi curseur (`DragOverlay`) et dépôt dans les colonnes vides (`KanbanView.tsx`, `ProjectWorkspaceView.tsx`)** :
  - Ajout d'un **`DragOverlay`** flottant : la carte attrapée suit désormais fidèlement le curseur de la souris au-dessus de toutes les colonnes sans découpage ni masquage, tandis qu'un emplacement fantôme indique sa position d'origine.
  - Prise de carte facilitée depuis l'ensemble de la carte (en plus de la poignée) avec mise en surbrillance claire de la colonne et de la carte cible.
  - Remplacement de la détection de collision `closestCorners` par une détection prioritaire au pointeur (**`pointerWithin → rectIntersection → closestCorners`**) : le dépôt d'une carte dans une **colonne vide** (notamment une colonne centrale comme *En cours* entourée de colonnes remplies) fonctionne désormais à 100 % avec zone dédiée *« Déposer ici »*.
  - Mise à jour optimiste instantanée du cache React Query lors du déplacement (`moveTaskMut`) pour supprimer tout effet de latence ou de retour visuel au relâchement.

---

## [2.1.2] — 2026-12-10

### Corrigé & Amélioré
- **Vue Liste — Défilement corrigé façon « Figer les volets » Excel (`ProjectWorkspaceView.tsx`, `ListView.tsx`)** :
  - Correction du blocage de scroll causé par le conteneur contraint (`overflow-hidden` / flex-shrink sur les cartes de groupes).
  - La zone haute (en-tête projet, onglets, filtres et barre d'ajout rapide *« Titre de la nouvelle tâche… »*) est désormais épinglée en `sticky top-0`, permettant au reste de la page de défiler naturellement en dessous sur l'ascenseur principal.
- **Vue Tableur — Suppression par lots avec modale de contrôle (`TableView.tsx`, `ProjectWorkspaceView.tsx`)** :
  - Ajout d'un bouton **Supprimer** dans la barre contextuelle d'actions groupées (aux côtés du changement de statut et de priorité par lots), protégé par la modale globale de confirmation de suppression irréversible (`requestDeleteConfirmation`) avec déduplication parent/sous-tâches.
- **Vue Gantt — Réorganisation des lignes par glisser-déposer (`GanttView.tsx`, `ProjectWorkspaceView.tsx`)** :
  - Réordonnancement direct des tâches parentes (avec leurs sous-tâches) et des sous-tâches entre sœurs par glisser-déposer (`@dnd-kit` + poignée `GripVertical`), avec ligne d'insertion synchronisée entre la colonne titres et la timeline, mise à jour optimiste et persistance complète en base (Mode Local AES-256-GCM & Mode Online PostgreSQL).

---

## [2.1.1] — 2026-12-10

### Ajouté & Corrigé
- **Configuration Assistant IA — Google Gemini (`AiSettingsPanel.tsx`)** :
  - Ajout du modèle **`gemini-3.8-flash`** dans la liste des modèles Google Gemini (aux côtés de `gemini-2.5-pro` et `gemini-2.5-flash`).

---

## [2.1.0] — 2026-12-10

### Ajouté (Majeur) — Assistant IA intégré (Architecture BYOK & SAS de validation)
- **Configuration multi-fournisseurs BYOK & sécurité Windows Keyring (`keyring_store.rs`, `ai_service.rs`, `AiSettingsPanel.tsx`)** :
  - Nouvel onglet **Assistant IA** dans *Paramètres de l'application* supportant **Google Gemini** (`gemini-2.5-pro`, `gemini-2.5-flash`), **OpenAI** (`gpt-4o`, `o3-mini`), **Anthropic Claude** (`claude-sonnet-4-5`, `claude-haiku-4-5`) et **Serveur Local compatible OpenAI** (Ollama / LM Studio avec URL personnalisable sans clé obligatoire).
  - Stockage exclusif de la clé API dans le **Gestionnaire d'identifiants Windows** (`keyring::Entry::new("nexuspm", "ai-api-key")`) : aucune clé n'est jamais enregistrée en SQLite/PostgreSQL ni renvoyée au frontend (seul le booléen `hasAiApiKey` est exposé).
  - Boutons **Tester la connexion** (latence en ms et retour d'erreur explicite) et **Supprimer la clé** (avec modale de confirmation).
- **Protocole JSON strict (`AiActionPlan`) & Contrôle RBAC (`domain/ai.rs`, `ai_service.rs`)** :
  - Injection automatique du contexte léger de l'espace actif (projets, statuts Kanban, membres avec rôles RBAC, date du jour).
  - Support complet des actions structurées `CreateProject`, `CreateMilestone`, `CreateTask` (avec dépendances Gantt), `CreateSubtask` et `UpdateTask`.
  - Accès strictement réservé côté Rust aux rôles **Contributeur** et **Administrateur** (bloqué pour le rôle **Lecteur**).
- **Tiroir latéral droit Assistant IA (`Ctrl+J`) & SAS de validation humain interactif (`AiAssistantDrawer.tsx`, `AiValidationSasModal.tsx`)** :
  - Bouton dédié sur le bord droit + raccourci `Ctrl+J`, tiroir glissant fluide, sélecteur d'espace/projet cible et suggestions rapides contextuelles.
  - **SAS de validation avant toute écriture en base** : case *Tout sélectionner / Tout désélectionner*, sélection granulaire par case à cocher (décocher un parent désactive ses enfants), **réordonnancement par glisser-déposer (`@dnd-kit`)** des projets/jalons/tâches/sous-tâches avec mise à jour automatique de `order`, édition rapide inline (titre, priorité, assigné, échéance, jalon) et affinement itératif (**« Affiner le plan »**).
- **Exécution atomique dual-backend (`DataStore::execute_ai_action_plan`)** :
  - Résolution complète `tempId → UUID` en une seule transaction atomique : transaction SQLite + sauvegarde chiffrée `AES-256-GCM` atomique dans `nexuspm.nxdb` (Mode Local), ou transaction PostgreSQL `BEGIN ... COMMIT` + notifications temps réel `LISTEN / NOTIFY` (Mode Online), avec rollback intégral en cas d'erreur.

---

## [2.0.3] — 2026-12-10

### Ajouté & Amélioré
- **Vue Liste figée jusqu'à « Titre de la nouvelle tâche… » (`ProjectWorkspaceView.tsx`, `ListView.tsx`)** :
  - L'en-tête du projet, les onglets de vues, la barre de filtres et la barre d'ajout rapide *« Titre de la nouvelle tâche… »* restent désormais figés en haut de l'écran pendant le défilement des groupes de tâches.
- **Export Excel (`.xlsx`) formaté comme la vue Tableur (`importExportUtils.ts`, `TableView.tsx`)** :
  - Chaque sous-tâche est désormais placée ligne par ligne directement sous sa tâche parente (fin des sous-tâches reléguées en bas de fichier), avec numérotation hiérarchique (`1`, `1.1`, `1.2`, `2`…), indentation `↳`, colonnes fidèles à la vue Tableur (y compris champs personnalisés), largeurs automatiques, filtre automatique et niveaux de plan natifs Excel repliables.
  - Ajout d'un bouton direct **Exporter Excel (.xlsx)** en pied de vue Tableur.
- **Vue Gantt — connecteurs gauche/droite & dépendances 1↔1 à la volée (`GanttView.tsx`, `task_service.rs`)** :
  - Chaque bloc (tâche ou jalon) dispose désormais d'un point de connexion à gauche (prédécesseur) et à droite (successeur) permettant de tirer une liaison en glisser-déposer vers un autre bloc avec aperçu SVG temps réel (aimantation verte sur cible valide, rouge si bloquée).
  - Application stricte de la règle **1↔1** (un seul prédécesseur entrant et un seul successeur sortant par tâche, avec protection anti-cycles) à la fois dans l'interface Gantt et dans le backend Rust.

---

## [2.0.2] — 2026-12-10

### Ajouté & Amélioré
- **Export PDF avec graphiques (Tableau de bord projet & Accueil)** :
  - Capture haute résolution des graphiques Recharts présents sur la page (`pdfChartCapture.ts`) avec adaptation automatique du contraste (y compris depuis le thème sombre) et légendes colorées intégrées au PDF.
  - Bouton **Rapport PDF** direct ajouté dans le Tableau de bord projet et sur la page d'Accueil (`exportHomeToPdf`), et inclusion automatique des graphiques lors d'un export PDF depuis la modale *Import / Export* en vue Tableau de bord.
- **Sous-tâches — héritage par défaut de « Assigné à »** :
  - Lors de la création d'une sous-tâche, si la tâche parente a un collaborateur assigné, celui-ci est désormais copié par défaut sur la sous-tâche (côté backend Rust `task_service.rs`, mode navigateur et fiche tâche).
- **Vue Tableur (`TableView.tsx`)** :
  - Ajout d'un chevron **Tout déplier / Tout replier** à côté de l'en-tête **Nom** pour déplier ou replier en un clic toutes les lignes parentes contenant des sous-tâches (aligné sur la vue Gantt).
- **Journal d'audit (`AuditLogView.tsx`)** :
  - Ajout d'une pagination complète avec sélecteur de taille de page (10 / 25 / 50 / 100 entrées), compteur de résultats, navigation Première / Précédente / pages numérotées / Suivante / Dernière, et plafond de requête relevé à 2 000 entrées côté SQLite et PostgreSQL.

---

## [2.0.1] — 2026-12-08

### Corrigé & Amélioré
- **Modale *À propos* (`AboutReadmeModal.tsx`)** :
  - Tous les liens Markdown (`[texte](url)`), URLs brutes (`https://...`), liens `mailto:` et liens relatifs du dépôt (`CHANGELOG.md`, `LICENSE`, `docs/INSTALLATION_ET_POSTGRESQL.md`) sont désormais pleinement cliquables et s'ouvrent dans le navigateur ou client mail par défaut via `@tauri-apps/plugin-opener`.
  - Rendu natif propre des badges `shields.io`, des citations (`>`) et des tableaux Markdown du `README.md` dans la modale sans requêtes d'images externes bloquées par la CSP.
- **Documentation (`README.md`)** :
  - Nettoyage de la ligne *GitHub Sponsors / Soutien libre* pour afficher directement le lien cliquable `https://github.com/sponsors/miplo`.

---

## [2.0.0] — 2026-12-08

### Ajouté
- **Mise à jour automatique intégrée (`tauri-plugin-updater` + GitHub Releases)** :
  - Intégration Rust (`tauri-plugin-updater` avec `native-tls` Windows Schannel) et Frontend (`@tauri-apps/plugin-updater`) avec permissions `updater:default`.
  - Configuration `plugins.updater` pointant vers `https://github.com/miplo/NexusPM/releases/latest/download/latest.json` (signature Minisign).
  - Sauvegarde automatique du coffre local (`data\backups\nexuspm.nxdb.pre-<version>.bak`) déclenchée côté Rust avant tout appel à `downloadAndInstall()`.
  - Vérification silencieuse au lancement + panneau manuel **« Rechercher une mise à jour »** dans *À propos* (`?`) et *Paramètres de l'application → Mises à jour* (notes de version, barre de progression du téléchargement et bouton de redémarrage).
  - Workflow GitHub Actions (`.github/workflows/ci-windows.yml`) enrichi avec `includeUpdaterJson: true` et signature automatique via `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- **Migration complète des pièces jointes (`AES-256-GCM` → `BYTEA`) & Gestion des conflits** :
  - Transfert intégral des pièces jointes des **tâches** et des **messages de chat** (canaux d'espace et de projet) lors de la migration `Local → PostgreSQL`.
  - Déchiffrement en mémoire via la clé maître Windows Credential Manager, calcul d'empreinte **SHA-256**, insertion dans une transaction PostgreSQL atomique et vérification systématique que `OCTET_LENGTH` correspond exactement à la taille attendue.
  - Sélecteur de résolution des conflits dans *Paramètres de l'application → Migration* : **Ignorer les existants** (défaut), **Mettre à jour / Écraser**, ou **Importer comme nouvelle copie** (`(Import local)`).
  - Rapport récapitulatif enrichi : nombre de pièces jointes transférées et vérifiées, volume total (Ko/Mo), projets écrasés/copiés et alertes d'intégrité éventuelles.
- **Distribution v2.0 100 % Open Source & Soutien libre** :
  - Passage officiel en version **2.0.0** sous licence **GNU AGPL-3.0**, documentation complète de génération de clé Minisign dans `docs/INSTALLATION_ET_POSTGRESQL.md`, création de `CHANGELOG.md` et section *Licence & Soutien (Pay-What-You-Want)* dans `README.md`.

---

## [1.1.1] — 2026-12-08

### Modifié & Corrigé
- **Estimation en Heures + Minutes** dans la fiche tâche (alignée sur le Suivi du temps).
- **Kanban** : réorganisation des cartes par glisser-déposer à l'intérieur d'une même colonne (persistance SQLite & PostgreSQL).
- **Gantt** : tri croissant (A → Z) / décroissant (Z → A) par clic sur l'en-tête `TÂCHE`.
- **Carte mentale** : correction des connecteurs (création dynamique de sous-tâches et reparentage) et du curseur au survol.
- **Vue Plan** : retrait libre des villes prédéfinies ou personnalisées avec restauration par défaut.
- **Navigation & Notifications** : Journal d'audit déplacé en bas de sidebar, suppression du double `©` dans *À propos*, détection des notifications étendue aux tâches non assignées créées par l'utilisateur et z-index relevé.
- **Migration Local → PostgreSQL & Service Informatique** : coordonnées Email/Téléphone du Service IT dans *Informations sur votre organisation* et nouvel onglet *Migration*.

---

## [1.1.0] — 2026-12-08

### Ajouté
- **Vue Tableur (`TableView`)** : grille compacte éditable, sélection multiple et actions groupées, colonne Nom épinglable et colonnes configurables.
- **Vue Équipe (`TeamView`)** : colonnes par collaborateur avec progression, alertes de retard et glisser-déposer de réassignation.
- **Vue Plan (`PlanView`)** : carte vectorielle des sites 100 % hors-ligne + Plan d'action par phases & jalons.
- **Réorganisation drag & drop** des Espaces et des Projets dans la barre latérale.
- **Calendrier Semaine & Jour** enrichis façon Kanban.
- **Sécurité anti-suppression accidentelle** : modale de confirmation explicite sur toutes les suppressions critiques.

---

## [1.0.4] — 2026-12-08

### Ajouté & Modifié
- Réduction de 10 % de la largeur des colonnes Kanban (288 px).
- Section **Paramètres de l'application** : Jours travaillés (grisage/décompte Calendrier), 6 templates de couleurs Clair/Sombre, fiche légale d'organisation et texte intégral FR/EN de la licence GNU AGPL-3.0.

---

## [1.0.3] — 2026-12-08

### Ajouté & Modifié
- Chevrons replier/déplier en **Liste** (par statut), **Kanban** (sous-tâches dépliables/cochables sur carte) et **Gantt** (chevron global sur `TÂCHE`).
- **Carte mentale** gauche-droite sans chevauchement avec mode plein écran (`Échap` / `X`).
- **Vue Charges** hiérarchisée parent → sous-tâches et **Tableau de bord projet personnalisable**.

---

## [1.0.2] — 2026-12-08

### Ajouté
- **Import / Export natif Windows** (écriture directe dans `Téléchargements` pour CSV, Excel `.xlsx`, PDF, JSON et pièces jointes + ouverture dans l'Explorateur).
- **Double packaging Windows** sans perte de données (`-setup.exe` + `-update.exe`).
- Bouton Gantt « Tout replier / Tout déplier » et héritage automatique des dates parentes sur les sous-tâches.
- Adoption de la licence **GNU AGPL-3.0**.

---

## [1.0.1] — 2026-12-08

### Ajouté
- Migration SQL `V003`, fiches utilisateurs complètes et matrice RBAC centralisée Admin.
- 3 dates de suivi projet (Début, Échéance, Fin réelle), édition statuts/champs custom et palette 24 couleurs.
- Éditeur de texte enrichi, cases à cocher sous-tâches, tags `#tag` indexés dans `Ctrl+K`, suivi du temps éditable dans *Charges*, navigation `‹ / ›`, fermeture `Échap` et aide contextuelle `?`.

---

## [1.0.0] — 2026-12-07

### Ajouté
- Socle **Tauri v2 + Rust + React 19 + TypeScript + Tailwind CSS v4** (Jalons 0 à 4).
- Architecture hybride sur trait `DataStore` : **Mode Local** (SQLite chiffré AES-256-GCM + Windows Credential Manager) et **Mode Online** (PostgreSQL + TLS natif Windows Schannel + temps réel `LISTEN / NOTIFY`).
- Authentification **Argon2id**, RBAC granulaire, Espaces/Dossiers/Projets/Templates, Vues Dashboard/Liste/Kanban/Gantt/Calendrier/Mind Map/Charges, Chat d'équipe, Notifications hybrides In-App + Windows natives, Audit Log et Accueil personnalisable.
