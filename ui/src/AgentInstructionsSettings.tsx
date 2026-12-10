import type { useQueryClient } from "@tanstack/react-query";
import shippedInstructions from "../../resources/agent-instructions.json";
import skillSourceCatalog from "../../resources/agent-skill-library.json";
import {
  type AgentInstructionsConfig,
  AgentInstructionsConfigSchema,
  type AgentInstructionsConfigV2,
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  AgentInstructionsPutSchema,
  type ExpectedHashWriteResult,
  type Sha256,
  SkillLibrarySourceCatalogSchema,
} from "../../src/core/contracts.ts";
import * as api from "./http.ts";
import { workbenchQueryKeys } from "./query-keys.ts";

export type AgentInstructionsSettingsProps = Readonly<{
  onDirtyChange?: (dirty: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onSelectionChange?: (id: string | null) => void;
}>;

export const errorText = (value: unknown): string => (value instanceof Error ? value.message : String(value));

// The immutable reviewed source catalog is read-only browser input. Its strict
// canonical shape is validated at the browser boundary; source qualification,
// notices and omissions remain catalog-owned and are shown verbatim rather
// than converted into a count-based completeness claim.
export const reviewedSkillRecords = SkillLibrarySourceCatalogSchema.parse(skillSourceCatalog).records;
export const shippedConfig = AgentInstructionsConfigSchema.parse(shippedInstructions);

export const asV2Config = (config: AgentInstructionsConfig): AgentInstructionsConfigV2 => {
  if (config.version === 2) return config;
  return {
    version: 2,
    skills: config.skills.map((skill) => ({
      ...skill,
      origin: { kind: "LOCAL" as const },
    })),
    prompts: config.prompts,
    assignments: config.assignments,
    ...(config.modelSelection === undefined ? {} : { modelSelection: config.modelSelection }),
  };
};

export const localSkillOrigin = (
  skill: AgentInstructionsConfig["skills"][number],
): { kind: "LOCAL" } | { kind: "CURATED"; sourceId: string } => {
  if ("origin" in skill && skill.origin !== undefined) return skill.origin;
  return { kind: "LOCAL" as const };
};

export const invalidateInstructions = (queryClient: ReturnType<typeof useQueryClient>): void => {
  void queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.settingsAgentInstructions }).catch(() => {});
};

// Both configuration editors use the same parsed PUT/readback boundary and the
// same expected-SHA custody. A rejected busy admission is not staleness, and
// unavailable evidence is not permission to replay a write. Strict v3 Project
// configuration is written through the v3 transport with the same owner —
// there is no second persistence owner and no cross-file atomic Save.
const canonicalConfigJson = (configuration: AgentInstructionsConfig | AgentInstructionsConfigV3): string =>
  JSON.stringify(
    configuration.version === 3
      ? AgentInstructionsConfigV3Schema.parse(configuration)
      : AgentInstructionsConfigSchema.parse(configuration),
  );

export const saveConfiguration = async (
  queryClient: ReturnType<typeof useQueryClient>,
  configuration: AgentInstructionsConfig | AgentInstructionsConfigV3,
  expectedSha256: Sha256,
  onUncertain: () => void,
): Promise<ExpectedHashWriteResult> => {
  const queryKey = workbenchQueryKeys.settingsAgentInstructions;
  await queryClient.cancelQueries({ queryKey });
  const submitted = canonicalConfigJson(configuration);
  let updated: Awaited<ReturnType<typeof api.putAgentInstructions | typeof api.putProjectAgentInstructions>>;
  try {
    updated =
      configuration.version === 3
        ? await api.putProjectAgentInstructions(configuration, expectedSha256)
        : await api.putAgentInstructions(AgentInstructionsPutSchema.parse({ configuration, expectedSha256 }));
  } catch (error) {
    if (api.isCurrentStateConflict(error)) {
      let observed: Awaited<
        ReturnType<typeof api.getAgentInstructionsState | typeof api.getProjectAgentInstructionsState>
      >;
      try {
        observed =
          configuration.version === 3
            ? await api.getProjectAgentInstructionsState()
            : await api.getAgentInstructionsState();
      } catch {
        onUncertain();
        throw new Error("Configuration readback unavailable. The attempted draft has been retained.", { cause: error });
      }
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, observed);
      if (observed.sha256 !== expectedSha256) {
        return { tag: "STALE", currentSha256: observed.sha256 };
      }
    } else if (!api.isOrderHttpRequestFailure(error) || error.status >= 500) {
      onUncertain();
    }
    throw error;
  }
  // Both values pass the same closed schema, which reconstructs every object
  // in declared field order. Compare the typed values, not persistence bytes.
  if (canonicalConfigJson(updated.configuration) !== submitted) {
    onUncertain();
    throw new Error(
      "The returned configuration does not match the submitted configuration. Reload to reconcile the write.",
    );
  }
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, updated);
  return { tag: "UPDATED", sha256: updated.sha256 };
};
