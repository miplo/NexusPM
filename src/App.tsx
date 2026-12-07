import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { queryClient } from "@core/query/queryClient";
import { useThemeStore } from "@core/theme/useThemeStore";
import { FoundationView } from "@modules/launcher";

export function App() {
  const initTheme = useThemeStore((s) => s.initTheme);

  useEffect(() => {
    return initTheme();
  }, [initTheme]);

  return (
    <QueryClientProvider client={queryClient}>
      <FoundationView />
    </QueryClientProvider>
  );
}

export default App;
