import { TextInput } from "@astryxdesign/core/TextInput";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { Run, RunEvent } from "../../src/core/contracts.ts";
import { isDurableDecisionRequest } from "../../src/core/stage-admission.ts";
import * as api from "./http.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { type ActivityDraft, type ActivityDraftUpdate, activityDraftMatches } from "./workbench-presentation.ts";

export const ActivityComposer = ({
  run,
  pending,
  focusedRequiredInputEventId,
  mutationsDisabled = false,
  draft,
  onDraftChange,
  canReply,
  canRebindDraft,
  stateLabel,
  focusToken = 0,
  requiredRequestEventId = null,
  onRequiredInputFocused,
  onSubmitted,
  onError,
}: Readonly<{
  run: Run;
  pending: RunEvent | null;
  focusedRequiredInputEventId: RunEvent["id"] | null;
  mutationsDisabled?: boolean;
  draft: ActivityDraft | null;
  onDraftChange: ActivityDraftUpdate;
  canReply: boolean;
  canRebindDraft: boolean;
  stateLabel?: string | null;
  focusToken?: number;
  // The exact unresolved request identity from the canonical STAGE interaction.
  requiredRequestEventId?: RunEvent["id"] | null;
  onRequiredInputFocused: (eventId: RunEvent["id"]) => void;
  onSubmitted: (event: RunEvent) => Promise<void>;
  onError?: (error: unknown) => void | Promise<void>;
}>) => {
  const regionRef = useRef<HTMLDivElement>(null);
  const requestId = requiredRequestEventId;
  const matches = draft !== null && activityDraftMatches(draft, run, requestId);
  const message = matches && draft !== null ? draft.text : "";
  const bind = (text: string): ActivityDraft => ({
    workItemId: run.workItemId,
    stage: run.stage,
    runId: run.id,
    requestEventId: requestId,
    text,
    sending: false,
  });

  useEffect(() => {
    if (!canReply || requestId === null || requestId === focusedRequiredInputEventId) return;
    const region = regionRef.current;
    if (region === null) return;
    region.focus({ preventScroll: true });
    onRequiredInputFocused(requestId);
  }, [canReply, focusedRequiredInputEventId, onRequiredInputFocused, requestId]);

  // "Request revision" focuses the retained composer in place. It never
  // submits a preselected message or rebinds an unsent draft.
  useEffect(() => {
    if (focusToken === 0) return;
    regionRef.current?.focus({ preventScroll: true });
  }, [focusToken]);

  const input = useMutation({
    mutationFn: async (submitted: ActivityDraft) => {
      if (
        !canReply ||
        mutationsDisabled ||
        !activityDraftMatches(submitted, run, requestId) ||
        submitted.text.trim().length === 0
      ) {
        throw new TypeError("selected Activity does not accept this human input");
      }
      const text = submitted.text.trim();
      const event = await api.submitRunInput(run.id, text, requestId);
      if (
        event.runId !== submitted.runId ||
        event.event.tag !== "HUMAN_INPUT_RECEIVED" ||
        event.event.requestEventId !== submitted.requestEventId ||
        event.event.text !== text
      ) {
        throw new TypeError("submitted input acceptance did not match the exact draft");
      }
      return event;
    },
    onSuccess: async (event, submitted) => {
      onDraftChange((current) => (current === submitted ? null : current));
      await onSubmitted(event);
    },
    onError: async (error, submitted) => {
      try {
        await onError?.(error);
      } finally {
        onDraftChange((current) => (current === submitted ? { ...submitted, sending: false } : current));
      }
    },
  });
  const required = pending?.event.tag === "HUMAN_INPUT_REQUESTED";
  const durableDecision = pending !== null && isDurableDecisionRequest(pending.event);

  if (draft !== null && (!canReply || !matches)) {
    return (
      <div ref={regionRef} tabIndex={-1} data-testid="activity-unsent-draft" className="order-activity-composer">
        <div className="order-activity-composer-context">
          <strong>Unsent message</strong>
          <span>{draft.text}</span>
          <span>
            {draft.sending
              ? "Waiting for the submitted message to settle."
              : canReply
                ? canRebindDraft
                  ? "This draft belongs to earlier input. Choose whether to use it for the current input."
                  : "This draft belongs to an independent or abandoned workflow attempt. It cannot be sent here."
                : "This message is retained while the workflow is unavailable for input."}
          </span>
        </div>
        <div className="order-inline-actions">
          {canReply && canRebindDraft ? (
            <WorkbenchAction
              label="Use draft for current input"
              tone="secondary"
              disabled={mutationsDisabled || draft.sending || input.isPending}
              onClick={() => onDraftChange((current) => (current === draft ? bind(draft.text) : current))}
            />
          ) : null}
          <WorkbenchAction
            label="Discard unsent message"
            tone="secondary"
            disabled={draft.sending || input.isPending}
            onClick={() => onDraftChange((current) => (current === draft ? null : current))}
          />
        </div>
      </div>
    );
  }
  // Keep the composer slot mounted for the current attempt while a turn is
  // processing or observations converge. Submission stays unavailable in
  // place; no action bar appears or disappears because of a background poll.
  if (!canReply)
    return (
      <div
        ref={regionRef}
        tabIndex={-1}
        data-testid="activity-composer"
        className="order-activity-composer"
        aria-disabled="true"
      >
        <div className="order-activity-composer-context">
          <strong>Conversation</strong>
          <span data-testid="activity-composer-state">
            {stateLabel ?? "The current turn is not accepting messages."}
          </span>
        </div>
        <form className="order-activity-message-form" onSubmit={(event) => event.preventDefault()}>
          <TextInput
            label="Message input"
            isLabelHidden
            width="100%"
            size="sm"
            value={message}
            onChange={() => {
              /* input is unavailable in place */
            }}
            placeholder="Message will be available when the turn settles"
            isDisabled
          />
          <WorkbenchAction label="Send" type="submit" tone="primary" disabled />
        </form>
      </div>
    );

  return (
    <div ref={regionRef} tabIndex={-1} data-testid="activity-composer" className="order-activity-composer">
      {input.error && onError === undefined ? (
        <WorkbenchNotice
          tone="danger"
          title="Workflow action failed"
          description={input.error instanceof Error ? input.error.message : String(input.error)}
        />
      ) : null}
      <div className="order-activity-composer-context">
        <strong>{required ? "Your response" : "Continue conversation"}</strong>
        <span data-testid="activity-current-action">
          {required
            ? "Current action: answer the current agent question."
            : "Current action: continue the current workflow stage."}
        </span>
        {required ? <span>Answer the current agent question to continue.</span> : null}
        {durableDecision ? (
          <span data-testid="durable-decision-guidance">
            Your reply is not itself durable authority. Progression requires adoption of the owning governed artifact or
            proposal.
          </span>
        ) : null}
      </div>
      <form
        className="order-activity-message-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            !mutationsDisabled &&
            !input.isPending &&
            draft !== null &&
            matches &&
            !draft.sending &&
            message.trim().length > 0
          ) {
            const submitted = { ...draft, sending: true };
            onDraftChange((current) => (current === draft ? submitted : current));
            input.mutate(submitted);
          }
        }}
      >
        <TextInput
          label="Message input"
          isLabelHidden
          width="100%"
          size="sm"
          value={message}
          onChange={(text) =>
            onDraftChange((current) =>
              current === null || (activityDraftMatches(current, run, requestId) && !current.sending)
                ? text.length === 0
                  ? null
                  : bind(text)
                : current,
            )
          }
          placeholder={required ? "Answer and continue" : "Send a message"}
          isDisabled={mutationsDisabled || input.isPending || draft?.sending === true}
        />
        <WorkbenchAction
          label="Send"
          type="submit"
          tone="primary"
          disabled={mutationsDisabled || input.isPending || draft?.sending === true || message.trim().length === 0}
          loading={input.isPending || draft?.sending === true}
        />
      </form>
    </div>
  );
};
