import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import i18n from "@core/i18n";
import { useThemeStore } from "@core/theme/useThemeStore";
import App from "./App";

describe("NexusPM Jalon 0 — App Shell", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await i18n.changeLanguage("fr");
    useThemeStore.getState().setMode("light");
  });

  it("affiche NexusPM en français par défaut", () => {
    render(<App />);
    expect(screen.getByText("NexusPM")).toBeInTheDocument();
    expect(screen.getByText("Jalon 0 — Socle Technique Opérationnel")).toBeInTheDocument();
  });

  it("bascule dynamiquement la langue de FR vers EN", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^en$/i }));
    expect(await screen.findByText("Milestone 0 — Technical Foundation Ready")).toBeInTheDocument();
  });

  it("bascule le thème Clair / Sombre sur la racine HTML", () => {
    render(<App />);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /sombre/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
