import { Markdown } from "@astryxdesign/core/Markdown";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { ExpectedHashWriteResult, Sha256 } from "../../src/core/contracts.ts";
import { MarkdownSourceEditor, type MarkdownSourceEditorHandle } from "./MarkdownSourceEditor.tsx";
import type { MarkdownFormatCommand } from "./markdown-source-formatting.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchIcon, type WorkbenchIconName } from "./primitives/WorkbenchIcon.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { useWorkbenchResponsiveClass } from "./primitives/workbench-responsive.ts";

export type MarkdownEditorProps = Readonly<{
  sourceLabel: string;
  sha256: Sha256;
  markdown: string;
  readOnly: boolean;
  saveDisabled?: boolean;
  discardKey?: string | null;
  draftMarkdown?: string;
  currentReadbackUnavailable?: boolean;
  onSave: (expectedSha256: Sha256, markdown: string) => Promise<ExpectedHashWriteResult | PendingSave>;
  onDirtyChange?: (dirty: boolean, loadedSha256?: Sha256) => void;
  externalDirty?: boolean;
  externalConflict?: boolean;
  onDiscardExternal?: () => void;
  saveConsequence?: string;
  toolbarAccessory?: ReactNode;
  /**
   * Page-owned Save/Cancel: the editor keeps its hash/buffer/settlement guard,
   * but does not render its own Save/Cancel or force text Edit for an external
   * draft. The owning page increments `submitRequest` to submit the same
   * buffer through `onSave`.
   */
  externalSubmit?: boolean;
  submitRequest?: number;
  cancelRequest?: number;
  onPendingChange?: (pending: boolean) => void;
  externalDraftEntersEditor?: boolean;
  /** Observation-owned custody/refresh state; gates terminal feedback on settled facts. */
  pendingSave?: boolean;
  mutationRefreshPending?: boolean;
}>;

type MarkdownPresentationMode = "EDIT" | "PREVIEW" | "SPLIT";

type SubmittedMutation = Readonly<{
  baseSha256: Sha256;
  markdown: string;
  resultSha256: Sha256 | null;
}>;

type PendingSave = Readonly<{ tag: "PENDING"; observe: () => Promise<ExpectedHashWriteResult | null> }>;

type FormatAction = Readonly<{
  command: MarkdownFormatCommand;
  label: string;
  icon: WorkbenchIconName;
}>;

const historyActions = [
  { label: "Undo", icon: "undo" },
  { label: "Redo", icon: "redo" },
] as const;

const inlineActions: readonly FormatAction[] = [
  { command: "BOLD", label: "Bold", icon: "bold" },
  { command: "ITALIC", label: "Italic", icon: "italic" },
  { command: "INLINE_CODE", label: "Inline code", icon: "inlineCode" },
  { command: "LINK", label: "Link", icon: "link" },
];

const presentationMarkdown = (value: string): string =>
  value
    .split("\n")
    .filter((line) => !(line.startsWith("<!-- Order template: ") && line.endsWith(" -->")))
    .join("\n");

const structureActions: readonly FormatAction[] = [
  { command: "HEADING_1", label: "Heading 1", icon: "heading1" },
  { command: "HEADING_2", label: "Heading 2", icon: "heading2" },
  { command: "HEADING_3", label: "Heading 3", icon: "heading3" },
  { command: "BLOCKQUOTE", label: "Blockquote", icon: "quote" },
  { command: "BULLET_LIST", label: "Bulleted list", icon: "bulletList" },
  { command: "NUMBERED_LIST", label: "Numbered list", icon: "numberedList" },
  { command: "FENCED_CODE", label: "Fenced code block", icon: "codeBlock" },
  { command: "HORIZONTAL_RULE", label: "Horizontal rule", icon: "horizontalRule" },
];

export const MarkdownEditor = ({
  sourceLabel,
  sha256,
  markdown,
  readOnly,
  saveDisabled = false,
  discardKey = null,
  draftMarkdown,
  currentReadbackUnavailable = false,
  onSave,
  onDirtyChange,
  externalDirty = false,
  externalConflict = false,
  onDiscardExternal,
  saveConsequence,
  toolbarAccessory,
  externalSubmit = false,
  submitRequest,
  cancelRequest,
  onPendingChange,
  externalDraftEntersEditor = true,
  pendingSave = false,
  mutationRefreshPending = false,
}: MarkdownEditorProps) => {
  const constrained = useWorkbenchResponsiveClass() !== "wide";
  const sourceEditorRef = useRef<MarkdownSourceEditorHandle | null>(null);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const lastSubmitRequest = useRef(submitRequest ?? 0);
  const lastCancelRequest = useRef(cancelRequest ?? 0);
  const inFlight = useRef(false);
  const pendingCallback = useRef(onPendingChange);
  pendingCallback.current = onPendingChange;
  const releasePending = useRef(false);
  const [loadedSha256, setLoadedSha256] = useState(sha256);
  const [loadedMarkdown, setLoadedMarkdown] = useState(markdown);
  const [buffer, setBuffer] = useState(markdown);
  const [conflicted, setConflicted] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<PendingSave | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [saved, setSaved] = useState<Sha256 | null>(null);
  const [submittedMutation, setSubmittedMutation] = useState<SubmittedMutation | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (draftMarkdown !== undefined) {
      setBuffer(draftMarkdown);
      setEditing(true);
    }
  }, [draftMarkdown]);
  const [editing, setEditing] = useState(externalSubmit && !readOnly);
  const editablePresentationMode = useRef<MarkdownPresentationMode>(externalSubmit ? "EDIT" : "SPLIT");
  const [presentationMode, setPresentationMode] = useState<MarkdownPresentationMode>(editablePresentationMode.current);

  const textDirty = buffer !== loadedMarkdown;
  const dirty = textDirty || externalDirty;
  const hasConflict =
    conflicted ||
    (!submittedMutation && (externalConflict || (dirty && sha256 !== loadedSha256 && !currentReadbackUnavailable)));
  const awaitingReadback = submittedMutation !== null && !externalSubmit;
  const sourceVisible = editing && presentationMode !== "PREVIEW";
  const submitDisabled =
    readOnly ||
    saveDisabled ||
    currentReadbackUnavailable ||
    !dirty ||
    hasConflict ||
    saving ||
    pendingSave ||
    mutationRefreshPending ||
    awaitingReadback;
  const formattingDisabled =
    readOnly ||
    saveDisabled ||
    currentReadbackUnavailable ||
    hasConflict ||
    saving ||
    awaitingReadback ||
    !sourceVisible;

  // Terminal feedback is admissible only after the exact submitted write and
  // its custody/refresh observation have settled. `saving`/`inFlight` gate
  // DISPLAY here; the mutation guard above owns admission independently. A
  // failed canonical poll leaves the readback unavailable, so it cannot be
  // mistaken for a settled (final) save outcome; the submitted buffer stays
  // retained until the readback is observed again.
  const writeInFlight = saving || inFlight.current;
  const mutationSettled =
    !writeInFlight &&
    !currentReadbackUnavailable &&
    !pendingSave &&
    !mutationRefreshPending &&
    (submittedMutation === null ||
      (submittedMutation.resultSha256 !== null && sha256 === submittedMutation.resultSha256));

  // Keep the owning navigation guard in sync with the rendered dirty state
  // before the browser can act on a newly clean editor.
  useLayoutEffect(() => {
    onDirtyChangeRef.current?.(dirty, loadedSha256);
  }, [dirty, loadedSha256]);
  useLayoutEffect(() => {
    if (!saving && releasePending.current) {
      releasePending.current = false;
      inFlight.current = false;
      pendingCallback.current?.(false);
    }
  }, [saving]);
  useEffect(() => {
    if (!readOnly && (externalSubmit || (externalDirty && externalDraftEntersEditor))) setEditing(true);
  }, [externalSubmit, externalDirty, externalDraftEntersEditor, readOnly]);
  useEffect(() => () => onDirtyChangeRef.current?.(false), []);

  useEffect(() => {
    if ((readOnly || (!externalSubmit && currentReadbackUnavailable)) && !dirty && !hasConflict && !saving)
      setEditing(false);
  }, [externalSubmit, readOnly, currentReadbackUnavailable, dirty, hasConflict, saving]);

  useEffect(() => {
    if (externalSubmit && constrained && editablePresentationMode.current === "SPLIT") {
      editablePresentationMode.current = "EDIT";
    }
    setPresentationMode(editablePresentationMode.current);
  }, [externalSubmit, constrained, readOnly]);

  useEffect(() => {
    if (saving || currentReadbackUnavailable) return;
    if (submittedMutation !== null) {
      // A successful write is settled only when the canonical identity is
      // observed. Establish the new baseline from the exact submitted text
      // without touching the live buffer: text typed after submit stays dirty
      // instead of being silently rebased or a false conflict report.
      if (submittedMutation.resultSha256 !== null && sha256 === submittedMutation.resultSha256) {
        setLoadedSha256(sha256);
        setLoadedMarkdown(markdown);
        setBuffer((current) => (current === submittedMutation.markdown ? markdown : current));
        setSaved(sha256);
        setSubmittedMutation(null);
        setConflicted(false);
        setSaveError(null);
        return;
      }
      // A mutation response is not itself a refreshed canonical projection.
      // Keep the exact submitted buffer while the original base is still in
      // flight; any other observed identity is a real post-submit conflict.
      if (!unconfirmed && sha256 !== submittedMutation.baseSha256) {
        setConflicted(true);
        setSubmittedMutation(null);
      }
      return;
    }
    if (sha256 === loadedSha256) return;
    if (dirty || hasConflict) {
      setConflicted(true);
      return;
    }
    setLoadedSha256(sha256);
    setLoadedMarkdown(markdown);
    setBuffer(markdown);
  }, [
    currentReadbackUnavailable,
    dirty,
    hasConflict,
    loadedSha256,
    markdown,
    saving,
    sha256,
    submittedMutation,
    unconfirmed,
  ]);

  const reloadCurrent = (): void => {
    if (inFlight.current || currentReadbackUnavailable) return;
    setLoadedSha256(sha256);
    setLoadedMarkdown(markdown);
    setBuffer(markdown);
    setConflicted(false);
    setUnconfirmed(null);
    setSubmittedMutation(null);
    setSaveError(null);
    onDirtyChangeRef.current?.(false);
    onDiscardExternal?.();
  };

  const cancel = (): void => {
    if (inFlight.current || currentReadbackUnavailable) return;
    reloadCurrent();
    setEditing(externalSubmit && !readOnly);
    if (externalSubmit) {
      editablePresentationMode.current = "EDIT";
      setPresentationMode("EDIT");
    }
  };

  const submitDraft = async (): Promise<void> => {
    if (inFlight.current) return;
    if (submitDisabled) {
      // No write was attempted: a stale failure must not survive a path that
      // never reached the daemon.
      setSaveError(null);
      if (externalSubmit) pendingCallback.current?.(false);
      return;
    }
    inFlight.current = true;
    if (externalSubmit) pendingCallback.current?.(true);
    const submitted = {
      baseSha256: loadedSha256,
      markdown: buffer,
      resultSha256: null,
    } satisfies SubmittedMutation;
    setSubmittedMutation(submitted);
    setSaving(true);
    setSaveError(null);
    try {
      const result = await onSave(loadedSha256, buffer);
      if (result.tag === "PENDING") {
        setUnconfirmed(result);
        return;
      }
      if (result.tag === "STALE") {
        setConflicted(true);
        setSubmittedMutation(null);
        return;
      }
      if (externalSubmit) {
        // Configuration PUT has already returned the parsed, accepted snapshot.
        setLoadedSha256(result.sha256);
        setLoadedMarkdown(submitted.markdown);
        setSubmittedMutation(null);
        setConflicted(false);
        editablePresentationMode.current = "EDIT";
        setPresentationMode("EDIT");
      } else {
        setSubmittedMutation((current) =>
          current === null
            ? null
            : {
                ...current,
                resultSha256: result.sha256,
              },
        );
      }
    } catch (error) {
      setSubmittedMutation(null);
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      if (externalSubmit) releasePending.current = true;
      else inFlight.current = false;
      setSaving(false);
    }
  };

  const checkSave = async () => {
    if (!unconfirmed || inFlight.current || !submittedMutation) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const result = await unconfirmed.observe();
      if (!result) return;
      setUnconfirmed(null);
      if (result.tag === "STALE") {
        setSubmittedMutation(null);
        setConflicted(true);
      } else {
        setSubmittedMutation({ ...submittedMutation, resultSha256: result.sha256 });
      }
    } catch (error) {
      setUnconfirmed(null);
      setSubmittedMutation(null);
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (discardKey) setConfirming(discardKey);
    else void submitDraft();
  };

  useLayoutEffect(() => {
    if (!externalSubmit || submitRequest === undefined || submitRequest === lastSubmitRequest.current) return;
    lastSubmitRequest.current = submitRequest;
    void submitDraft();
  }, [externalSubmit, submitDraft, submitRequest]);

  useLayoutEffect(() => {
    if (!externalSubmit || cancelRequest === undefined || cancelRequest === lastCancelRequest.current) return;
    lastCancelRequest.current = cancelRequest;
    cancel();
  }, [externalSubmit, cancelRequest, cancel]);

  const format = (command: MarkdownFormatCommand): void => {
    sourceEditorRef.current?.format(command);
  };

  const preview = (
    <div
      data-testid={readOnly ? "markdown-readonly" : "markdown-preview"}
      className={readOnly ? "order-markdown-readonly" : "order-markdown-preview"}
    >
      <Markdown contentWidth="var(--order-prose-max-width)" contentAlign="start">
        {presentationMarkdown(readOnly && !editing ? markdown : buffer)}
      </Markdown>
    </div>
  );

  const presentation = (
    <SegmentedControl
      label="Document presentation"
      value={presentationMode}
      onChange={(value) => {
        if (value === "EDIT" || value === "PREVIEW" || value === "SPLIT") {
          editablePresentationMode.current = value;
          setPresentationMode(value);
        }
      }}
      size="sm"
    >
      <SegmentedControlItem value="EDIT" label="Edit" />
      <SegmentedControlItem value="PREVIEW" label="Preview" />
      {externalSubmit && constrained ? null : <SegmentedControlItem value="SPLIT" label="Split" />}
    </SegmentedControl>
  );

  const formatting = (
    <div data-testid="markdown-format-toolbar" className="order-markdown-format-toolbar">
      <span className="order-markdown-format-group">
        <WorkbenchAction
          label={historyActions[0].label}
          icon={<WorkbenchIcon name={historyActions[0].icon} />}
          iconOnly
          disabled={formattingDisabled}
          onClick={() => sourceEditorRef.current?.undo()}
        />
        <WorkbenchAction
          label={historyActions[1].label}
          icon={<WorkbenchIcon name={historyActions[1].icon} />}
          iconOnly
          disabled={formattingDisabled}
          onClick={() => sourceEditorRef.current?.redo()}
        />
      </span>
      <span className="order-markdown-format-group">
        {inlineActions.map((action) => (
          <WorkbenchAction
            key={action.command}
            label={action.label}
            icon={<WorkbenchIcon name={action.icon} />}
            iconOnly
            disabled={formattingDisabled}
            onClick={() => format(action.command)}
          />
        ))}
      </span>
      <span className="order-markdown-format-group">
        {structureActions.map((action) => (
          <WorkbenchAction
            key={action.command}
            label={action.label}
            icon={<WorkbenchIcon name={action.icon} />}
            iconOnly
            disabled={formattingDisabled}
            onClick={() => format(action.command)}
          />
        ))}
      </span>
    </div>
  );

  if (!editing) {
    return (
      <div
        className="order-markdown-document-view"
        data-testid={readOnly ? "markdown-document-readonly" : "markdown-document-view"}
      >
        {readOnly ? null : (
          <div className="order-markdown-editor-controls" data-testid="markdown-editor-controls">
            <div className="order-markdown-editor-actions">
              {toolbarAccessory}
              <WorkbenchAction
                label="Edit"
                tone="secondary"
                disabled={saveDisabled || currentReadbackUnavailable}
                onClick={() => {
                  editablePresentationMode.current = "SPLIT";
                  setPresentationMode("SPLIT");
                  setEditing(true);
                }}
              />
            </div>
          </div>
        )}
        {preview}
      </div>
    );
  }

  const editor = (
    <>
      <div className="order-markdown-editor-controls" data-testid="markdown-editor-controls">
        {presentation}
        {formatting}
        <div className="order-markdown-editor-actions">
          {toolbarAccessory}
          <WorkbenchStatus
            tone={saving || submittedMutation !== null ? "info" : dirty ? "warning" : "success"}
            label={
              saving
                ? "Saving…"
                : submittedMutation !== null
                  ? "Waiting for readback"
                  : dirty
                    ? "Unsaved"
                    : saved === sha256
                      ? "Saved"
                      : "No unsaved edits"
            }
          />
          {externalSubmit ? null : (
            <>
              <WorkbenchAction
                type="submit"
                label={saving ? "Saving…" : "Save"}
                tone="primary"
                loading={saving}
                disabled={submitDisabled}
              />
              <WorkbenchAction label="Cancel" disabled={saving || awaitingReadback} onClick={cancel} />
            </>
          )}
        </div>
      </div>

      <div className="order-editor-notices">
        {unconfirmed && (
          <WorkbenchNotice
            tone="warning"
            title="Save not yet confirmed"
            description="Your draft is retained. Check the saved document before continuing."
            action={<WorkbenchAction label="Check Save" disabled={saving} onClick={checkSave} />}
          />
        )}
        {currentReadbackUnavailable ? (
          <WorkbenchNotice
            tone="warning"
            title="Current document readback unavailable"
            description="The exact loaded document and unsaved buffer are retained. Saving and reloading are unavailable until the current identity is observed."
          />
        ) : null}
        {dirty && !readOnly && !saveDisabled && !hasConflict && saveConsequence !== undefined ? (
          <WorkbenchNotice tone="info" title="Effect of saving" description={saveConsequence} />
        ) : null}
        {hasConflict && !writeInFlight ? (
          <WorkbenchNotice
            tone="danger"
            title="Document changed"
            description="The document changed while you were editing. Your draft is retained. Reloading will discard your edits."
            action={
              externalSubmit ? undefined : (
                <WorkbenchAction
                  label="Reload current"
                  disabled={currentReadbackUnavailable || saving}
                  onClick={reloadCurrent}
                />
              )
            }
          />
        ) : null}
        {saveError !== null && mutationSettled ? (
          <WorkbenchNotice tone="danger" title="Document save failed" description={saveError} />
        ) : null}
      </div>

      <div
        className={`order-editor-body order-editor-mode-${presentationMode.toLowerCase()}`}
        data-testid="markdown-editor-body"
      >
        <div
          className={`order-editor-source-pane${sourceVisible ? "" : " order-editor-source-pane-hidden"}`}
          aria-hidden={sourceVisible ? undefined : true}
        >
          <MarkdownSourceEditor
            ref={sourceEditorRef}
            value={buffer}
            disabled={
              readOnly || saveDisabled || currentReadbackUnavailable || hasConflict || saving || awaitingReadback
            }
            ariaLabel={`${sourceLabel} Markdown source`}
            onChange={setBuffer}
          />
        </div>
        {presentationMode !== "EDIT" ? <div className="order-editor-preview-pane">{preview}</div> : null}
      </div>
    </>
  );
  return externalSubmit ? (
    <div className="order-markdown-editor" data-loaded-sha256={loadedSha256} data-current-sha256={sha256}>
      {editor}
    </div>
  ) : (
    <form
      className="order-markdown-editor"
      onSubmit={submit}
      data-loaded-sha256={loadedSha256}
      data-current-sha256={sha256}
    >
      {editor}
      {confirming && confirming === discardKey && !submitDisabled && (
        <WorkbenchConfirmation
          kind="destructive"
          open
          title="Replace the current proposal?"
          description="Saving your edits rejects the current proposal and ends its conversation."
          confirmLabel="Reject proposal and save"
          pending={saving}
          onOpenChange={(open) => {
            if (!open) setConfirming(null);
          }}
          onConfirm={() => {
            setConfirming(null);
            return submitDraft();
          }}
        />
      )}
    </form>
  );
};
