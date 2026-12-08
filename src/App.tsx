import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { queryClient } from "@core/query/queryClient";
import { useSessionStore } from "@core/session/useSessionStore";
import { useAppSettingsStore } from "@core/settings/useAppSettingsStore";
import { useThemeStore } from "@core/theme/useThemeStore";
import { useUpdaterStore } from "@core/updater/useUpdaterStore";
import { FirstAdminWizard, LoginScreen } from "@modules/auth";
import { LauncherScreen } from "@modules/launcher";
import { WorkspaceShell } from "@modules/spaces";
import { GlobalConfirmDeleteModal } from "@shared/index";

function AppRouter() {
  const status = useSessionStore((s) => s.status);
  const refresh = useSessionStore((s) => s.refresh);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!status || !status.connected) {
    return <LauncherScreen />;
  }

  if (status.needsInitialSetup) {
    return <FirstAdminWizard />;
  }

  if (!status.currentUser) {
    return <LoginScreen />;
  }

  return <WorkspaceShell />;
}

export function App() {
  const initTheme = useThemeStore((s) => s.initTheme);
  const initSettings = useAppSettingsStore((s) => s.initSettings);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);

  useEffect(() => {
    initSettings();
    void checkForUpdates({ silent: true });
    return initTheme();
  }, [initTheme, initSettings, checkForUpdates]);

  return (
    <QueryClientProvider client={queryClient}>
      <AppRouter />
      <GlobalConfirmDeleteModal />
    </QueryClientProvider>
  );
}

export default App;
