import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import i18n from "@core/i18n";
import { resetBrowserMockSession } from "@core/ipc/client";
import { useThemeStore } from "@core/theme/useThemeStore";
import App from "./App";

describe("NexusPM Jalon 1 Lot 1A — Launcher, 1er Admin & Login", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    resetBrowserMockSession();
    await i18n.changeLanguage("fr");
    useThemeStore.getState().setMode("light");
  });

  it("affiche le Launcher en français par défaut et gère le thème Clair/Sombre + langue EN", async () => {
    render(<App />);
    expect(await screen.findByText("Choisissez votre mode de travail")).toBeInTheDocument();

    expect(document.documentElement.classList.contains("dark")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /sombre/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /^en$/i }));
    expect(await screen.findByText("Choose your workspace mode")).toBeInTheDocument();
  });

  it("enchaîne Mode Local -> Assistant 1er Admin -> Session -> Déconnexion -> Reconnexion", async () => {
    render(<App />);

    // 1. Sélection du Mode Local
    fireEvent.click(await screen.findByRole("button", { name: /initialiser le mode local/i }));

    // 2. Assistant 1er Administrateur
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

    // 3. Espace authentifié
    expect(await screen.findByText("Bonjour, Mickaël Ploton")).toBeInTheDocument();

    // 4. Déconnexion -> Écran de connexion
    fireEvent.click(screen.getByRole("button", { name: /déconnexion/i }));
    expect(await screen.findByText("Connexion à NexusPM")).toBeInTheDocument();

    // 5. Mauvais mot de passe -> Erreur affichée
    fireEvent.change(screen.getByLabelText(/adresse email/i), {
      target: { value: "admin@nexuspm.fr" },
    });
    fireEvent.change(screen.getByLabelText(/^mot de passe/i), {
      target: { value: "MauvaisPass!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /se connecter/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/incorrect/i);

    // 6. Bon mot de passe -> Retour dans l'espace
    fireEvent.change(screen.getByLabelText(/^mot de passe/i), {
      target: { value: "SecretPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /se connecter/i }));
    expect(await screen.findByText("Bonjour, Mickaël Ploton")).toBeInTheDocument();
  });
});
