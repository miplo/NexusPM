import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import i18n from "@core/i18n";
import { ipcClient, resetBrowserMockSession } from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { queryClient } from "@core/query/queryClient";
import { useAppSettingsStore } from "@core/settings/useAppSettingsStore";
import { useThemeStore } from "@core/theme/useThemeStore";
import * as XLSX from "xlsx";
import { buildProjectExcelWorkbook } from "@modules/audit-export";
import { kanbanCollisionDetection } from "@modules/views";
import App from "./App";

async function bootstrapAdminSession() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: /initialiser le mode local/i }));
  expect(await screen.findByText("Créer le compte Administrateur")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/nom complet/i), {
    target: { value: "Mickaël Ploton" },
  });
  fireEvent.change(screen.getByLabelText(/adresse email/i), {
    target: { value: "admin@nexuspm.fr" },
  });
  fireEvent.change(screen.getByLabelText(/^mot de passe/i), {
    target: { value: "SecretPass123!" },
  });
  fireEvent.change(screen.getByLabelText(/confirmer le mot de passe/i), {
    target: { value: "SecretPass123!" },
  });
  fireEvent.click(screen.getByRole("button", { name: /créer l'administrateur/i }));
  expect(await screen.findByText("Bonjour, Mickaël Ploton")).toBeInTheDocument();
}

describe("NexusPM Jalons 1 & 2 — Flux complet", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    queryClient.clear();
    resetBrowserMockSession();
    useWorkspaceNavStore.getState().goHome();
    useWorkspaceNavStore.getState().setCommandPaletteOpen(false);
    await i18n.changeLanguage("fr");
    useThemeStore.getState().setMode("light");
    useAppSettingsStore.getState().initSettings();
  });

  it("gère le Launcher FR/EN et le thème Clair/Sombre", async () => {
    render(<App />);
    expect(await screen.findByText("Choisissez votre mode de travail")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /sombre/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /^en$/i }));
    expect(await screen.findByText("Choose your workspace mode")).toBeInTheDocument();
  });

  it("couvre Espace -> Projet -> Liste/Kanban/Dashboard/Gantt/Calendrier -> Import/Export -> Audit -> Ctrl+K", async () => {
    await bootstrapAdminSession();

    // 1. Créer un Espace et un Projet
    fireEvent.click(screen.getByRole("button", { name: /nouvel espace/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "Produit R&D" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "Produit R&D" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /nouveau projet/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "NexusPM Core" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "NexusPM Core" })).toBeInTheDocument();

    // 2. Créer une tâche en Vue Liste
    fireEvent.change(await screen.findByPlaceholderText(/titre de la nouvelle tâche/i), {
      target: { value: "Planifier Jalon 2" },
    });
    fireEvent.click(screen.getByRole("button", { name: /nouvelle tâche/i }));
    expect(await screen.findByRole("button", { name: "Planifier Jalon 2" })).toBeInTheDocument();

    // 3. Tableau de bord (KPIs & Graphiques + Personnalisation)
    fireEvent.click(screen.getByRole("button", { name: /tableau de bord/i }));
    expect(await screen.findByText("Répartition par statut")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /personnaliser le tableau de bord/i }));
    expect(await screen.findByText("Personnaliser le tableau de bord du projet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retour au tableau de bord/i }));
    expect(await screen.findByText("Répartition par statut")).toBeInTheDocument();

    // 4. Vue Gantt (Zoom & Dépendances)
    fireEvent.click(screen.getByRole("button", { name: /^gantt$/i }));
    expect(await screen.findByText(/dépendances/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Planifier Jalon 2" })).toBeInTheDocument();

    // 5. Vue Calendrier
    fireEvent.click(screen.getByRole("button", { name: /^calendrier$/i }));
    expect(await screen.findByText(/glissez une tâche/i)).toBeInTheDocument();

    // 5b. Vues Tableur, Carte mentale, Équipe, Plan, Charges & Discussion
    fireEvent.click(screen.getByRole("button", { name: /^tableur$/i }));
    expect(await screen.findByRole("button", { name: /ajouter une ligne/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /carte mentale/i }));
    expect(await screen.findByPlaceholderText(/ajouter une branche racine/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^équipe$/i }));
    expect(await screen.findByText(/glissez une tâche d'un collaborateur/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^plan$/i }));
    expect(await screen.findByText(/localisation des tâches par site/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^charges$/i }));
    expect(await screen.findByRole("button", { name: /planification \(capacité\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^suivi du temps$/i }));
    expect(await screen.findByText(/journal des temps saisis/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^discussion$/i }));
    const chatInput = await screen.findByPlaceholderText(/écrire un message dans #général/i);
    fireEvent.change(chatInput, { target: { value: "Hello équipe Jalon 3 !" } });
    fireEvent.click(screen.getByRole("button", { name: /envoyer/i }));
    expect(await screen.findByText("Hello équipe Jalon 3 !")).toBeInTheDocument();

    // 5c. Centre de notifications
    fireEvent.click(screen.getByRole("button", { name: /^notifications$/i }));
    expect(await screen.findByRole("dialog", { name: /^notifications$/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /fermer/i }));

    // 6. Modale Import / Export (CSV, Excel, PDF, JSON)
    fireEvent.click(screen.getByRole("button", { name: /import \/ export/i }));
    expect(await screen.findByText("Import & Export du projet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /exporter excel/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /rapport pdf/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /fermer/i }));

    // 7. Journal d'audit UI
    fireEvent.click(screen.getByRole("button", { name: /journal d'audit/i }));
    expect(await screen.findByText("Journal d'activité (Audit Log)")).toBeInTheDocument();

    // 8. Recherche globale Ctrl+K
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const searchInput = await screen.findByPlaceholderText(/rechercher un espace/i);
    fireEvent.change(searchInput, { target: { value: "Jalon 2" } });
    expect(await screen.findByText("Tâche")).toBeInTheDocument();
  });

  it("gère les profils Mode Online PostgreSQL (création, test TLS et connexion)", async () => {
    render(<App />);
    expect(await screen.findByText("Mode Online (PostgreSQL)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /ajouter un serveur postgresql/i }));
    fireEvent.change(await screen.findByLabelText(/nom du profil/i), {
      target: { value: "Serveur Équipe" },
    });
    fireEvent.change(screen.getByLabelText(/hôte/i), {
      target: { value: "db.nexuspm.local" },
    });
    fireEvent.change(screen.getByLabelText(/mot de passe/i), {
      target: { value: "SuperPgSecret!" },
    });

    fireEvent.click(screen.getByRole("button", { name: /tester la connexion/i }));
    expect(await screen.findByText(/connexion réussie/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^enregistrer$/i }));
    expect(await screen.findByText("Serveur Équipe")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^connecter$/i }));
    expect(await screen.findByText("Créer le compte Administrateur")).toBeInTheDocument();
  });

  it("couvre renommage unique, roue crantée Paramètres, Accueil personnalisable et modale À propos SYNíR Studio", async () => {
    await bootstrapAdminSession();

    // 1. Modale ? -> SYNíR Studio + synir.studio@gmail.com + v2.1.4 + 10 décembre 2026 + GNU AGPL v3.0 + Updater + README
    fireEvent.click(screen.getByRole("button", { name: /aide, à propos/i }));
    expect((await screen.findAllByText(/SYNíR Studio/i)).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("synir.studio@gmail.com").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("v2.1.4").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("10 décembre 2026").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("GNU AGPL v3.0").length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: /rechercher une mise à jour/i }));
    expect(
      await screen.findByText(/votre version v2\.1\.4 de nexuspm est à jour/i),
    ).toBeInTheDocument();
    expect(screen.getByText("README.md")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /fermer/i }));

    // 2. Accueil : Annonces masquables + page dédiée Personnaliser l'accueil
    expect(await screen.findByText("Nouveautés & Feuille de route")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /masquer les annonces/i }));
    expect(screen.queryByText("Nouveautés & Feuille de route")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /personnaliser l'accueil/i }));
    expect(await screen.findByText("Personnaliser ma page d'accueil")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retour à l'accueil/i }));

    // 3. Créer un Espace + 2 Projets -> tester renommage unique + roue crantée Paramètres
    fireEvent.click(screen.getByRole("button", { name: /nouvel espace/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "Studio" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "Studio" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /nouveau projet/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "Projet Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "Projet Alpha" })).toBeInTheDocument();

    // Roue crantée Paramètres -> 2 onglets à gauche (Statuts & Champs custom, RBAC centralisé dans Admin)
    fireEvent.click(screen.getByRole("button", { name: /paramètres du projet/i }));
    expect(await screen.findByText(/statuts personnalisés à la volée/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /champs custom/i }));
    expect(await screen.findByText(/champs personnalisés à la volée/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /droits \(rbac\)/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /fermer/i }));

    // Modifier le projet (nom + dates) via le crayon d'en-tête
    fireEvent.click(screen.getByRole("button", { name: /modifier le projet/i }));
    const renameInput = await screen.findByLabelText(/^nom$/i);
    fireEvent.change(renameInput, { target: { value: "Projet Alpha Renommé" } });
    fireEvent.change(screen.getByLabelText(/date de fin réelle/i), {
      target: { value: "2026-12-20" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^enregistrer$/i }));
    expect(await screen.findByRole("heading", { name: "Projet Alpha Renommé" })).toBeInTheDocument();
    expect(await screen.findByText("2026-12-20")).toBeInTheDocument();

    // Garde-fou de confirmation sur Supprimer un projet (annulation conserve le projet intact)
    fireEvent.click(screen.getByRole("button", { name: /^supprimer$/i }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText(/suppression définitive/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^annuler$/i }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Projet Alpha Renommé" })).toBeInTheDocument();

    // 4. Paramètres de l'application (Jours ouvrés, 6 templates couleurs, Organisation, Licence AGPL)
    fireEvent.click(screen.getByRole("button", { name: /paramètres de l'application/i }));
    expect(await screen.findByText("Définition des jours travaillés")).toBeInTheDocument();
    expect(screen.getByText(/5 jour\(s\) ouvré\(s\) \/ semaine/i)).toBeInTheDocument();

    // Changer de template de couleurs -> dominante violette
    fireEvent.click(screen.getByRole("button", { name: /template de couleurs/i }));
    fireEvent.click(await screen.findByRole("button", { name: /dominante violette/i }));
    expect(document.documentElement.getAttribute("data-color-template")).toBe("violet");

    // Informations sur votre organisation + Service Informatique
    fireEvent.click(screen.getByRole("button", { name: /informations sur votre organisation/i }));
    fireEvent.change(await screen.findByLabelText(/raison sociale/i), {
      target: { value: "SYNíR Entreprise SAS" },
    });
    fireEvent.change(screen.getByLabelText(/email du service informatique/i), {
      target: { value: "support-it@synir.fr" },
    });
    fireEvent.change(screen.getByLabelText(/téléphone du service informatique/i), {
      target: { value: "01 23 45 67 89" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^enregistrer$/i }));
    expect(await screen.findByText("SYNíR Entreprise SAS")).toBeInTheDocument();

    // Onglet Migration sans connexion PostgreSQL active -> affiche les coordonnées du Service IT
    fireEvent.click(screen.getByRole("button", { name: /^migration$/i }));
    expect(
      await screen.findByText(/aucune connexion postgresql active n'est actuellement présente/i),
    ).toBeInTheDocument();
    expect(screen.getByText("support-it@synir.fr")).toBeInTheDocument();
    expect(screen.getByText("01 23 45 67 89")).toBeInTheDocument();

    // Licence complète (Français par défaut + bascule vers l'original anglais GitHub)
    fireEvent.click(screen.getByRole("button", { name: /^licence$/i }));
    expect(await screen.findByText(/LICENCE PUBLIQUE GÉNÉRALE GNU AFFERO/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /english \(officiel\)/i }));
    expect((await screen.findAllByText(/GNU AFFERO GENERAL PUBLIC LICENSE/i)).length).toBeGreaterThanOrEqual(2);
  });

  it("couvre les nouveautés v2.0.2 : héritage assigné sous-tâche, chevron Tableur, pagination Journal d'audit et bouton PDF Accueil", async () => {
    await bootstrapAdminSession();

    // 1. Bouton Rapport PDF disponible sur la page d'Accueil
    expect(await screen.findByRole("button", { name: /rapport pdf/i })).toBeInTheDocument();

    // 2. Créer un Espace + Projet + Tâche assignée + Sous-tâche -> hérite de l'assigné par défaut
    const space = await ipcClient.createSpace({ name: "Espace V202", color: "#6366F1" });
    const project = await ipcClient.createProject({
      spaceId: space.id,
      name: "Projet V202",
      color: "#10B981",
    });
    const users = await ipcClient.listDirectoryUsers();
    const adminUser = users[0]!;
    const parentTask = await ipcClient.createTask({
      projectId: project.id,
      title: "Tâche Parente",
      assigneeId: adminUser.id,
      dueDate: "2026-12-31",
    });
    const childTask = await ipcClient.createTask({
      projectId: project.id,
      parentTaskId: parentTask.id,
      title: "Sous-tâche Héritée",
    });
    expect(childTask.assigneeId).toBe(adminUser.id);
    expect(childTask.dueDate).toBe("2026-12-31");
    await queryClient.invalidateQueries({ queryKey: ["workspace", "tree"] });

    // 3. Ouvrir le Projet -> vue Tableau de bord (bouton Rapport PDF présent) puis vue Tableur (chevron Tout déplier / Tout replier)
    fireEvent.click(await screen.findByText("Projet V202"));
    expect(await screen.findByRole("heading", { name: "Projet V202" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /rapport pdf/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /tableur/i }));
    expect(await screen.findByText("Tâche Parente")).toBeInTheDocument();
    expect(screen.queryByText("Sous-tâche Héritée")).not.toBeInTheDocument();

    const expandAllBtn = screen.getByRole("button", { name: /tout déplier/i });
    fireEvent.click(expandAllBtn);
    expect(await screen.findByText("Sous-tâche Héritée")).toBeInTheDocument();

    const collapseAllBtn = screen.getByRole("button", { name: /tout replier/i });
    fireEvent.click(collapseAllBtn);
    expect(screen.queryByText("Sous-tâche Héritée")).not.toBeInTheDocument();

    // 4. Journal d'audit : pagination opérationnelle (génère > 10 entrées via exportProjectJson)
    for (let i = 0; i < 12; i += 1) {
      await ipcClient.exportProjectJson(project.id);
    }
    fireEvent.click(screen.getByRole("button", { name: /journal d'audit/i }));
    expect(await screen.findByRole("navigation", { name: /pagination du journal d'audit/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/par page/i), { target: { value: "10" } });
    expect(await screen.findByText(/affichage 1–10 sur/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /page suivante/i }));
    expect(await screen.findByText(/affichage 11–/i)).toBeInTheDocument();
  });

  it("couvre les nouveautés v2.0.3 : en-tête figé vue Liste, export Excel hiérarchique sous parents et connecteurs Gantt 1↔1", async () => {
    await bootstrapAdminSession();

    const space = await ipcClient.createSpace({ name: "Espace V203", color: "#6366F1" });
    const project = await ipcClient.createProject({
      spaceId: space.id,
      name: "Projet V203",
      color: "#10B981",
    });
    const details = await ipcClient.getProjectDetails(project.id);
    const users = await ipcClient.listDirectoryUsers();

    // Créer 2 tâches parentes + 1 jalon, puis des sous-tâches ajoutées APRÈS (en fin de tableau brut)
    const t1 = await ipcClient.createTask({
      projectId: project.id,
      title: "Phase 1 - Cadrage",
      startDate: "2026-12-11",
      dueDate: "2026-12-15",
    });
    const t2 = await ipcClient.createTask({
      projectId: project.id,
      title: "Phase 2 - Développement",
      startDate: "2026-12-16",
      dueDate: "2026-12-20",
    });
    const t3 = await ipcClient.createTask({
      projectId: project.id,
      title: "Jalon Livraison",
      startDate: "2026-12-21",
      dueDate: "2026-12-21",
      isMilestone: true,
    });
    const st1a = await ipcClient.createTask({
      projectId: project.id,
      parentTaskId: t1.id,
      title: "Atelier besoin",
    });
    const st1b = await ipcClient.createTask({
      projectId: project.id,
      parentTaskId: t1.id,
      title: "Validation cahier des charges",
    });
    const st2a = await ipcClient.createTask({
      projectId: project.id,
      parentTaskId: t2.id,
      title: "API & UI",
    });

    // 1. Export Excel (.xlsx) : les sous-tâches doivent apparaître ligne par ligne juste sous leur tâche parente
    const allTasks = await ipcClient.listProjectAllTasks(project.id);
    const wb = buildProjectExcelWorkbook(allTasks, details.statuses, details.customFields, users);
    const ws = wb.Sheets.Taches!;
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(ws);
    expect(rows.map((r) => [r["#"], r["Nom"]])).toEqual([
      ["1", "Phase 1 - Cadrage"],
      ["1.1", `  ↳ ${st1a.title}`],
      ["1.2", `  ↳ ${st1b.title}`],
      ["2", "Phase 2 - Développement"],
      ["2.1", `  ↳ ${st2a.title}`],
      ["3", "Jalon Livraison"],
    ]);
    // Niveaux de plan Excel sur les sous-tâches
    expect(ws["!rows"]?.[1]?.level).toBeUndefined();
    expect(ws["!rows"]?.[2]?.level).toBe(1);
    expect(ws["!rows"]?.[3]?.level).toBe(1);
    expect(ws["!rows"]?.[4]?.level).toBeUndefined();
    expect(ws["!rows"]?.[5]?.level).toBe(1);

    // 2. Vue Liste : zone haute + barre "Titre de la nouvelle tâche…" figées au-dessus du corps scrollable
    await queryClient.invalidateQueries({ queryKey: ["workspace", "tree"] });
    fireEvent.click(await screen.findByText("Projet V203"));
    expect(await screen.findByRole("heading", { name: "Projet V203" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^liste$/i }));
    expect(await screen.findByText("Phase 1 - Cadrage")).toBeInTheDocument();
    expect(document.querySelector('[data-list-frozen-top="true"]')).toBeInTheDocument();
    expect(document.querySelector('[data-list-frozen-quick-add="true"]')).toBeInTheDocument();
    expect(document.querySelector('[data-list-scroll-body="true"]')).toBeInTheDocument();

    // 3. Vue Gantt : points de connexion gauche/droite sur chaque bloc + règle stricte 1↔1
    fireEvent.click(screen.getByRole("button", { name: /^gantt$/i }));
    expect(
      await screen.findByRole("button", { name: /connecteur sortie \(successeur\) — Phase 1 - Cadrage/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /connecteur entrée \(prédécesseur\) — Jalon Livraison/i }),
    ).toBeInTheDocument();

    // Dépendance 1↔1 : t1 -> t2 autorisée, puis t1 -> t3 (2e sortie sur t1) et t3 -> t2 (2e entrée sur t2) refusées,
    // tandis que la chaîne t2 -> t3 est autorisée !
    await ipcClient.addTaskDependency(t2.id, t1.id);
    await expect(ipcClient.addTaskDependency(t3.id, t1.id)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(ipcClient.addTaskDependency(t2.id, t3.id)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(ipcClient.addTaskDependency(t3.id, t2.id)).resolves.toMatchObject({
      taskId: t3.id,
      dependsOnTaskId: t2.id,
    });
  });

  it("couvre la v2.1.0 : configuration Assistant IA (BYOK), tiroir Ctrl+J et SAS de validation interactif", async () => {
    await bootstrapAdminSession();

    // Créer un espace cible
    await ipcClient.createSpace({ name: "Espace IA", color: "#6366F1" });
    await queryClient.invalidateQueries({ queryKey: ["workspace", "tree"] });

    // 1. Paramètres -> onglet Assistant IA -> saisir une clé BYOK et tester la connexion
    fireEvent.click(screen.getByRole("button", { name: /paramètres de l'application/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^assistant ia$/i }));
    expect(await screen.findByText(/configuration de l'assistant ia/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^modèle$/i), {
      target: { value: "gemini-3.8-flash" },
    });
    expect(screen.getByLabelText(/^modèle$/i)).toHaveValue("gemini-3.8-flash");
    fireEvent.change(screen.getByLabelText(/clé api/i), {
      target: { value: "demo-secret-key-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: /tester la connexion/i }));
    expect(await screen.findByText(/connexion réussie/i)).toBeInTheDocument();
    expect(screen.getByText(/clé protégée \(keyring windows\)/i)).toBeInTheDocument();

    // 2. Ouvrir le tiroir Assistant IA via le bouton latéral droit
    fireEvent.click(await screen.findByRole("button", { name: /ouvrir l'assistant ia/i }));
    const promptBox = await screen.findByLabelText(/décrivez ce que vous souhaitez/i);
    fireEvent.change(promptBox, {
      target: { value: "Refonte Intranet Entreprise" },
    });
    fireEvent.click(screen.getByRole("button", { name: /générer le plan d'actions/i }));

    // 3. Le SAS de validation s'ouvre (aucune écriture tant qu'on n'a pas validé)
    expect(await screen.findByText(/sas de validation — plan d'actions ia/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /appliquer la sélection \(6 éléments\)/i })).toBeInTheDocument();

    // Décocher la tâche parente "Cadrage & spécifications fonctionnelles" désactive automatiquement ses 2 sous-tâches (6 -> 3)
    const parentTaskCheckbox = screen.getByRole("checkbox", {
      name: /cadrage & spécifications fonctionnelles/i,
    });
    fireEvent.click(parentTaskCheckbox);
    expect(screen.getByRole("button", { name: /appliquer la sélection \(3 éléments\)/i })).toBeInTheDocument();

    // Recocher et appliquer la sélection
    fireEvent.click(parentTaskCheckbox);
    fireEvent.click(screen.getByRole("button", { name: /appliquer la sélection \(6 éléments\)/i }));

    // 4. Retour de l'exécution atomique
    expect(await screen.findByText(/plan ia appliqué avec succès/i)).toBeInTheDocument();
  });

  it("couvre la v2.1.2 : volet figé Excel scrollable en Liste, suppression par lots Tableur avec modale et poignées Gantt", async () => {
    await bootstrapAdminSession();

    const sp = await ipcClient.createSpace({ name: "Espace V212", color: "#6366F1" });
    const pr = await ipcClient.createProject({ spaceId: sp.id, name: "Projet V212" });
    const tA = await ipcClient.createTask({
      projectId: pr.id,
      title: "Ligne Alpha",
      startDate: "2026-12-10",
      dueDate: "2026-12-12",
    });
    const tB = await ipcClient.createTask({
      projectId: pr.id,
      title: "Ligne Beta",
      startDate: "2026-12-13",
      dueDate: "2026-12-15",
    });
    const tC = await ipcClient.createTask({
      projectId: pr.id,
      title: "Ligne Gamma",
      startDate: "2026-12-16",
      dueDate: "2026-12-18",
    });
    await queryClient.invalidateQueries({ queryKey: ["workspace", "tree"] });

    fireEvent.click(await screen.findByText("Projet V212"));
    expect(await screen.findByRole("heading", { name: "Projet V212" })).toBeInTheDocument();

    // 1. Vue Liste : volet figé sticky (modèle Excel) sans overflow-hidden bloquant le scroll
    fireEvent.click(screen.getByRole("button", { name: /^liste$/i }));
    expect(await screen.findByText("Ligne Alpha")).toBeInTheDocument();
    const frozenTop = document.querySelector('[data-list-frozen-top="true"]');
    const frozenQuickAdd = document.querySelector('[data-list-frozen-quick-add="true"]');
    const scrollBody = document.querySelector('[data-list-scroll-body="true"]');
    expect(frozenTop).toBeInTheDocument();
    expect(frozenTop?.className).toContain("sticky");
    expect(frozenTop?.className).toContain("top-0");
    expect(frozenTop?.contains(frozenQuickAdd)).toBe(true);
    expect(scrollBody).toBeInTheDocument();
    expect(scrollBody?.className).not.toContain("overflow-hidden");

    // 2. Vue Gantt : poignées de réorganisation par glisser-déposer présentes sur chaque ligne
    fireEvent.click(screen.getByRole("button", { name: /^gantt$/i }));
    expect((await screen.findAllByText("Ligne Alpha")).length).toBeGreaterThanOrEqual(1);
    expect(document.querySelector(`[data-gantt-row-id="${tA.id}"]`)).toBeInTheDocument();
    expect(document.querySelector(`[data-gantt-drag-handle="${tA.id}"]`)).toBeInTheDocument();
    expect(document.querySelector(`[data-gantt-drag-handle="${tB.id}"]`)).toBeInTheDocument();
    expect(document.querySelector(`[data-gantt-drag-handle="${tC.id}"]`)).toBeInTheDocument();

    // 3. Vue Tableur : sélection de 2 lignes -> bouton Supprimer -> modale de contrôle -> annulation puis confirmation
    fireEvent.click(screen.getByRole("button", { name: /^tableur$/i }));
    expect(await screen.findByText("Ligne Alpha")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Ligne Alpha" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ligne Beta" }));

    const bulkBar = document.querySelector<HTMLElement>('[data-table-bulk-bar="true"]');
    expect(bulkBar).toBeInTheDocument();
    fireEvent.click(within(bulkBar!).getByRole("button", { name: /^supprimer$/i }));

    // Modale de contrôle de suppression irréversible
    const alertDialog = await screen.findByRole("alertdialog");
    expect(alertDialog).toBeInTheDocument();
    expect(screen.getByText(/2 tâches sélectionnées/i)).toBeInTheDocument();

    // Annuler ne supprime rien
    fireEvent.click(within(alertDialog).getByRole("button", { name: /annuler/i }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Ligne Alpha")).toBeInTheDocument();
    expect(screen.getByText("Ligne Beta")).toBeInTheDocument();

    // Confirmer supprime les 2 lignes sélectionnées et conserve Ligne Gamma
    fireEvent.click(within(bulkBar!).getByRole("button", { name: /^supprimer$/i }));
    const confirmDialog = await screen.findByRole("alertdialog");
    fireEvent.click(
      within(confirmDialog).getByRole("button", { name: /supprimer définitivement/i }),
    );

    await waitFor(() => {
      expect(screen.queryByText("Ligne Alpha")).not.toBeInTheDocument();
      expect(screen.queryByText("Ligne Beta")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Ligne Gamma")).toBeInTheDocument();
  });

  it("couvre la v2.1.3 : détection collision Kanban sur colonne centrale vide (En cours) depuis gauche et droite", () => {
    const mkRect = (left: number, top: number, width: number, height: number) => ({
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
    });

    // 3 colonnes : À faire (x=0..288, pleine), En cours (x=304..592, VIDE), Terminé (x=608..896, pleine)
    const droppableRects = new Map([
      ["kanban-col:todo", mkRect(0, 0, 288, 600)],
      ["card-left-1", mkRect(12, 60, 264, 120)],
      ["card-left-2", mkRect(12, 196, 264, 120)],
      ["kanban-col:in_progress", mkRect(304, 0, 288, 600)],
      ["kanban-col:done", mkRect(608, 0, 288, 600)],
      ["card-right-1", mkRect(620, 60, 264, 120)],
      ["card-right-2", mkRect(620, 196, 264, 120)],
    ]);

    const droppableContainers = Array.from(droppableRects.keys()).map((id) => ({
      id,
      key: id,
      disabled: false,
      node: { current: null },
      rect: { current: droppableRects.get(id)! },
      data: { current: {} },
    }));

    // Glisser depuis la colonne gauche au milieu de la colonne centrale vide "En cours" (x=448, y=250)
    const hitFromLeft = kanbanCollisionDetection({
      active: {
        id: "card-left-1",
        data: { current: {} },
        rect: { current: { initial: mkRect(12, 60, 264, 120), translated: mkRect(316, 190, 264, 120) } },
      },
      collisionRect: mkRect(316, 190, 264, 120),
      droppableRects,
      droppableContainers,
      pointerCoordinates: { x: 448, y: 250 },
    });
    expect(hitFromLeft[0]?.id).toBe("kanban-col:in_progress");

    // Glisser depuis la colonne droite au milieu de la colonne centrale vide "En cours" (x=420, y=240)
    const hitFromRight = kanbanCollisionDetection({
      active: {
        id: "card-right-1",
        data: { current: {} },
        rect: { current: { initial: mkRect(620, 60, 264, 120), translated: mkRect(310, 180, 264, 120) } },
      },
      collisionRect: mkRect(310, 180, 264, 120),
      droppableRects,
      droppableContainers,
      pointerCoordinates: { x: 420, y: 240 },
    });
    expect(hitFromRight[0]?.id).toBe("kanban-col:in_progress");

    // Survoler une carte précise dans la colonne droite retourne bien la carte (pas juste la colonne)
    const hitRightCard = kanbanCollisionDetection({
      active: {
        id: "card-left-1",
        data: { current: {} },
        rect: { current: { initial: mkRect(12, 60, 264, 120), translated: mkRect(620, 200, 264, 120) } },
      },
      collisionRect: mkRect(620, 200, 264, 120),
      droppableRects,
      droppableContainers,
      pointerCoordinates: { x: 700, y: 250 },
    });
    expect(hitRightCard[0]?.id).toBe("card-right-2");
  });

  it("couvre la v2.1.4 : renommage d'un espace depuis le menu gauche et édition depuis la fenêtre principale", async () => {
    await bootstrapAdminSession();

    await ipcClient.createSpace({ name: "Espace Initial", color: "#6366F1" });
    await ipcClient.createSpace({ name: "Espace Existant", color: "#10B981" });
    await queryClient.invalidateQueries({ queryKey: ["workspace", "tree"] });

    // 1. Renommage depuis le menu latéral gauche (crayon au survol) + contrôle unicité
    const sidebarRenameBtn = await screen.findByRole("button", {
      name: /renommer l'espace espace initial/i,
    });
    fireEvent.click(sidebarRenameBtn);

    const renameDialog = await screen.findByRole("dialog", { name: /renommer l'espace/i });
    const sidebarInput = within(renameDialog).getByLabelText(/^nom$/i);

    // Tentative de doublon -> erreur affichée
    fireEvent.change(sidebarInput, { target: { value: "Espace Existant" } });
    fireEvent.click(within(renameDialog).getByRole("button", { name: /enregistrer/i }));
    expect(await within(renameDialog).findByRole("alert")).toBeInTheDocument();

    // Nom valide -> renommé dans la sidebar
    fireEvent.change(sidebarInput, { target: { value: "Espace Renommé" } });
    fireEvent.click(within(renameDialog).getByRole("button", { name: /enregistrer/i }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /renommer l'espace/i })).not.toBeInTheDocument();
    });
    expect((await screen.findAllByText("Espace Renommé")).length).toBeGreaterThanOrEqual(1);

    // 2. Ouvrir la fenêtre principale de l'espace et modifier via le bouton crayon du titre
    fireEvent.click(screen.getAllByText("Espace Renommé")[0]!);
    expect(await screen.findByRole("heading", { name: "Espace Renommé" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /modifier l'espace/i }));
    const editDialog = await screen.findByRole("dialog", { name: /modifier l'espace/i });
    fireEvent.change(within(editDialog).getByLabelText(/^nom$/i), {
      target: { value: "Espace Final" },
    });
    fireEvent.change(within(editDialog).getByLabelText(/^description$/i), {
      target: { value: "Description mise à jour" },
    });
    fireEvent.click(within(editDialog).getByRole("button", { name: /enregistrer/i }));

    expect(await screen.findByRole("heading", { name: "Espace Final" })).toBeInTheDocument();
    expect(screen.getByText("Description mise à jour")).toBeInTheDocument();
  });
});
