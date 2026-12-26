import type { useQueryClient } from "@tanstack/react-query";
import shippedInstructions from "../../resources/agent-instructions.json";
import skillSourceCatalog from "../../resources/agent-skill-library.json";
import {
  type AgentInstructionsConfigV3,
  AgentInstructionsConfigV3Schema,
  type ExpectedHashWriteResult,
  type InstructionSkillOrigin,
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
export const shippedConfig: AgentInstructionsConfigV3 = AgentInstructionsConfigV3Schema.parse(shippedInstructions);

// A shipped v3 skill always carries its closed origin; there is no version
// branch and no synthesized LOCAL predecessor representation.
export const localSkillOrigin = (skill: AgentInstructionsConfigV3["skills"][number]): InstructionSkillOrigin =>
  skill.origin;

export const invalidateInstructions = (queryClient: ReturnType<typeof useQueryClient>): void => {
  void queryClient.invalidateQueries({ queryKey: workbenchQueryKeys.settingsAgentInstructions }).catch(() => {});
};

// The one whole-document CAS: a strict v3 document plus the instruction
// Settings expected SHA, written through the one authenticated v3 PUT. A
// rejected busy admission is not staleness, and unavailable evidence is not
// permission to replay a write. There is no second persistence owner and no
// cross-file atomic Save.
const canonicalConfigJson = (configuration: AgentInstructionsConfigV3): string =>
  JSON.stringify(AgentInstructionsConfigV3Schema.parse(configuration));

export const saveConfiguration = async (
  queryClient: ReturnType<typeof useQueryClient>,
  configuration: AgentInstructionsConfigV3,
  expectedSha256: Sha256,
  onUncertain: () => void,
): Promise<ExpectedHashWriteResult> => {
  const queryKey = workbenchQueryKeys.settingsAgentInstructions;
  await queryClient.cancelQueries({ queryKey });
  const submitted = canonicalConfigJson(configuration);
  let updated: Awaited<ReturnType<typeof api.putProjectAgentInstructions>>;
  try {
    updated = await api.putProjectAgentInstructions(configuration, expectedSha256);
  } catch (error) {
    if (api.isCurrentStateConflict(error)) {
      let observed: Awaited<ReturnType<typeof api.getProjectAgentInstructionsState>>;
      try {
        observed = await api.getProjectAgentInstructionsState();
      } catch {
        onUncertain();
        throw new Error("Configuration readback unavailable. The attempted draft has been retained.", { cause: error });
      }
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, observed);
      if (observed.sha256 !== expectedSha256) {
        // A rejected CAS changes no material, but an external writer made all
        // Project-qualified readiness observations stale. Never substitute
        // the unscoped state for one exact Project/root projection.
        await queryClient.invalidateQueries({
          queryKey: [...queryKey, "project"],
          refetchType: "none",
        });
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
  // The PUT returns shared v3 configuration, not any Project's independent
  // model-readiness projection. Invalidate those cached identities without
  // refetching an obsolete one during the owning editor's Save.
  await queryClient.invalidateQueries({
    queryKey: [...queryKey, "project"],
    refetchType: "none",
  });
  return { tag: "UPDATED", sha256: updated.sha256 };
};
