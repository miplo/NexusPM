# NexusPM

Application bureautique Windows (`.exe`) de gestion de projet inspirée des applications modernes et récentes de gestion de projet, bâtie sur **Tauri v2**, **Rust**, **React 19**, **TypeScript** et **Tailwind CSS v4**.

## Architecture

- **Mode Local (Offline)** : base SQLite chiffrée AES-256 sur disque (Jalon 1).
- **Mode Online** : connexion directe PostgreSQL + TLS + temps réel natif `LISTEN/NOTIFY` (Jalon 4).
- **Multilingue** : Français par défaut (`src/locales/fr.json`) et Anglais (`src/locales/en.json`).
- **Thèmes** : Clair, Sombre et Système via variables sémantiques Tailwind CSS v4.

## Démarrage en développement

```powershell
# Installer les dépendances frontend
npm install

# Lancer l'application bureautique en mode développement (Tauri + Vite)
npm run tauri:dev

# Contrôles qualité
npm run typecheck
npm run lint
npm run test
cargo test --manifest-path src-tauri/Cargo.toml

# Build Windows (.exe NSIS)
npm run tauri:build
```

## PostgreSQL local de développement (Mode Online)

```powershell
docker compose -f docker/docker-compose.yml up -d
```
