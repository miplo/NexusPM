import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import i18n from "@core/i18n";
import { resetBrowserMockSession } from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { queryClient } from "@core/query/queryClient";
import { useThemeStore } from "@core/theme/useThemeStore";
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

describe("NexusPM Jalon 1 Complet — Lots 1A, 1B & 1C", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    queryClient.clear();
    resetBrowserMockSession();
    useWorkspaceNavStore.getState().goHome();
    useWorkspaceNavStore.getState().setCommandPaletteOpen(false);
    await i18n.changeLanguage("fr");
    useThemeStore.getState().setMode("light");
  });

  it("gère le Launcher FR/EN et le thème Clair/Sombre", async () => {
    render(<App />);
    expect(await screen.findByText("Choisissez votre mode de travail")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /sombre/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /^en$/i }));
    expect(await screen.findByText("Choose your workspace mode")).toBeInTheDocument();
  });

  it("couvre le flux complet Espace -> Projet -> Tâche -> Checklist/Commentaire -> Kanban -> Ctrl+K -> Admin", async () => {
    await bootstrapAdminSession();

    // 1. Créer un Espace
    fireEvent.click(screen.getByRole("button", { name: /nouvel espace/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "Produit R&D" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "Produit R&D" })).toBeInTheDocument();

    // 2. Créer un Projet (ouvre directement sur la Vue Liste)
    fireEvent.click(screen.getByRole("button", { name: /nouveau projet/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "NexusPM Core" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "NexusPM Core" })).toBeInTheDocument();

    // 3. Créer une tâche dans la Vue Liste
    fireEvent.change(await screen.findByPlaceholderText(/titre de la nouvelle tâche/i), {
      target: { value: "Livrer le Jalon 1" },
    });
    fireEvent.click(screen.getByRole("button", { name: /nouvelle tâche/i }));
    expect(await screen.findByRole("button", { name: "Livrer le Jalon 1" })).toBeInTheDocument();

    // 4. Ouvrir la fiche tâche -> ajouter une checklist & un commentaire @mention
    fireEvent.click(screen.getByRole("button", { name: "Livrer le Jalon 1" }));
    const chkInput = await screen.findByPlaceholderText(/ajouter une étape/i);
    fireEvent.change(chkInput, { target: { value: "Vérifier Kanban" } });
    fireEvent.submit(chkInput.closest("form")!);
    expect(await screen.findByText("Vérifier Kanban")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/écrire un commentaire/i), {
      target: { value: "Super avancée @admin@nexuspm.fr !" },
    });
    fireEvent.click(screen.getByRole("button", { name: /publier/i }));
    expect(await screen.findByText("Super avancée @admin@nexuspm.fr !")).toBeInTheDocument();

    // Fermer la fiche tâche
    fireEvent.click(screen.getByRole("button", { name: /fermer/i }));

    // 5. Basculer sur la Vue Kanban
    fireEvent.click(screen.getByRole("button", { name: /^kanban$/i }));
    expect(await screen.findByRole("button", { name: "Livrer le Jalon 1" })).toBeInTheDocument();

    // 6. Ouvrir la palette de recherche globale Ctrl+K et retrouver la tâche
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const searchInput = await screen.findByPlaceholderText(/rechercher un espace/i);
    fireEvent.change(searchInput, { target: { value: "Jalon 1" } });
    expect(await screen.findByText("Tâche")).toBeInTheDocument();
  });
});
