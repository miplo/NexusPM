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

describe("NexusPM Jalon 1 — Lots 1A & 1B", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    queryClient.clear();
    resetBrowserMockSession();
    useWorkspaceNavStore.getState().goHome();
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

  it("crée un Espace, un Projet, un Statut custom, un Champ custom et un utilisateur Admin", async () => {
    await bootstrapAdminSession();

    // 1. Créer un Espace
    fireEvent.click(screen.getByRole("button", { name: /nouvel espace/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "Produit R&D" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "Produit R&D" })).toBeInTheDocument();

    // 2. Créer un Projet dans cet Espace
    fireEvent.click(screen.getByRole("button", { name: /nouveau projet/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "NexusPM Core" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByRole("heading", { name: "NexusPM Core" })).toBeInTheDocument();

    // 3. Ajouter un statut personnalisé à la volée
    fireEvent.click(screen.getByRole("button", { name: /statuts personnalisés/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "En recette" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByText("En recette")).toBeInTheDocument();

    // 4. Ajouter un champ personnalisé à la volée
    fireEvent.click(screen.getByRole("button", { name: /champs personnalisés/i }));
    fireEvent.change(screen.getByLabelText(/^nom$/i), { target: { value: "Budget client" } });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByText("Budget client")).toBeInTheDocument();

    // 5. Ouvrir Administration & créer un compte collaborateur
    fireEvent.click(screen.getByRole("button", { name: /administration & droits/i }));
    expect(await screen.findByText("Administration & Matrice RBAC")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /créer un utilisateur/i }));
    fireEvent.change(screen.getByLabelText(/nom complet/i), { target: { value: "Alice Martin" } });
    fireEvent.change(screen.getByLabelText(/adresse email/i), {
      target: { value: "alice@nexuspm.fr" },
    });
    fireEvent.change(screen.getByLabelText(/mot de passe initial/i), {
      target: { value: "AlicePass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^créer$/i }));
    expect(await screen.findByText("Alice Martin")).toBeInTheDocument();
  });
});
