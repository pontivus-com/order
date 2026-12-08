import type { useQueryClient } from "@tanstack/react-query";

import { workbenchQueryKeys } from "./query-keys.ts";

export type SettingsSection =
  | "repositories"
  | "opencode"
  | "model"
  | "skills"
  | "workflows";

export const invalidateSettings = async (
  queryClient: ReturnType<typeof useQueryClient>,
): Promise<void> => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemDocumentationGitStatusRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.workItemSourceRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.lifecycleArtifactsRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.signoffPackageRoot }),
    queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.currentApprovalRoot }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsConfig,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsAgentInstructions,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsReadiness,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsRepositories,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.settingsModels,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.projects,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.workItems,
    }),
    queryClient.invalidateQueries({
      queryKey: workbenchQueryKeys.workItemSourceDiagnostics,
    }),
  ]);
};
