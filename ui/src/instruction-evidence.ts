import * as api from "./http.ts";
import { instructionPromptId } from "./instruction-presentation.ts";

export const readExactEvidence = async (runId: string, path: string, expectedSha256: string): Promise<Uint8Array> => {
  const bytes = await api.readEvidence(runId, path);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes.slice());
  const actual = `sha256:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  if (actual !== expectedSha256) {
    throw new TypeError("linked historical evidence bytes do not match their recorded identity");
  }
  return bytes;
};

export const validateTurnEvidence = <
  TRef extends Readonly<{ relativePath: string; sha256: string }>,
  TPrepared extends Readonly<{
    runId: string;
    promptId: string;
    rootRunId: string;
    bindingSha256: string;
    providerSessionId: string;
    triggeringRunEventId: string;
    request?: TRef;
  }>,
  TSubmission extends Readonly<{ runId: string; promptId: string; preparedSha256: string }>,
>({
  promptId,
  runId,
  rootRunId,
  rootExpectedSha,
  preparedRef,
  prepared,
  submissionRef,
  submission,
  requests,
  requestBytes,
  providerSessionId,
  triggerEventIds,
}: Readonly<{
  promptId: string;
  runId: string;
  rootRunId: string | null;
  rootExpectedSha: string | null;
  preparedRef: TRef | null;
  prepared: TPrepared | null;
  submissionRef: TRef | null;
  submission: TSubmission | null;
  requests: readonly TRef[];
  requestBytes?: Uint8Array;
  providerSessionId: string | null;
  triggerEventIds: readonly string[];
}>): Readonly<{ prepared: TPrepared | null; submission: TSubmission | null; requestRef: TRef | null }> => {
  const preparedPathIsValid = preparedRef !== null && instructionPromptId(preparedRef.relativePath) === promptId;
  const preparedIsValid =
    preparedPathIsValid &&
    prepared?.runId === runId &&
    prepared?.promptId === promptId &&
    prepared?.rootRunId === rootRunId &&
    prepared?.bindingSha256 === rootExpectedSha &&
    prepared?.providerSessionId === providerSessionId &&
    triggerEventIds.includes(prepared?.triggeringRunEventId ?? "");
  const validPrepared = preparedIsValid ? prepared : null;
  const preparedRequest = validPrepared?.request;
  const requestRef =
    preparedRequest !== undefined
      ? instructionPromptId(preparedRequest.relativePath) === promptId && requestBytes !== undefined
        ? (requests.find(
            (ref) => ref.relativePath === preparedRequest.relativePath && ref.sha256 === preparedRequest.sha256,
          ) ?? null)
        : null
      : null;
  const submissionPathIsValid = submissionRef !== null && instructionPromptId(submissionRef.relativePath) === promptId;
  const submissionIsValid =
    preparedIsValid &&
    submissionPathIsValid &&
    submission?.runId === runId &&
    submission?.promptId === promptId &&
    submission?.preparedSha256 === preparedRef?.sha256;
  return {
    prepared: validPrepared,
    submission: submissionIsValid ? submission : null,
    requestRef,
  };
};
