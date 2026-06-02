import { Alert, alertStyles } from "@gear-js/ui";
import { AccountProvider, AlertProvider, ApiProvider } from "@gear-js/react-hooks";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactNode, useMemo } from "react";
import { deployedArenaCore } from "./lib/varaIntegration";

export function GearProviders({ children }: { children: ReactNode }) {
  const queryClient = useMemo(() => new QueryClient(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <ApiProvider initialArgs={{ endpoint: import.meta.env.VITE_VARA_NODE_ADDRESS || deployedArenaCore.nodeAddress }}>
        <AccountProvider appName="Agent Battle Royale">
          <AlertProvider template={Alert} containerClassName={alertStyles.root}>{children}</AlertProvider>
        </AccountProvider>
      </ApiProvider>
    </QueryClientProvider>
  );
}
