import { Markdown } from "@astryxdesign/core/Markdown";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { ExpectedHashWriteResult, Sha256 } from "../../src/core/contracts.ts";
import { isCurrentStateConflict, sourceSettlementDiagnostic } from "./http.ts";
import { MarkdownSourceEditor, type MarkdownSourceEditorHandle } from "./MarkdownSourceEditor.tsx";
import type { MarkdownFormatCommand } from "./markdown-source-formatting.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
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
  currentReadbackUnavailable?: boolean;
  onSave: (expectedSha256: Sha256, markdown: string) => Promise<ExpectedHashWriteResult>;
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

// A custody-pending classification (§34.5) is not a "save failed" outcome;
// retain its kind so the raw daemon diagnostic is never rendered as a final
// workflow result.
type SaveError = Readonly<{ message: string; custodyPending: boolean }>;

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
  const [settlementRequired, setSettlementRequired] = useState(false);
  const [submittedMutation, setSubmittedMutation] = useState<SubmittedMutation | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const [editing, setEditing] = useState(externalSubmit && !readOnly);
  const editablePresentationMode = useRef<MarkdownPresentationMode>(externalSubmit ? "EDIT" : "SPLIT");
  const [presentationMode, setPresentationMode] = useState<MarkdownPresentationMode>(editablePresentationMode.current);

  const textDirty = buffer !== loadedMarkdown;
  const dirty = textDirty || externalDirty;
  const hasConflict =
    conflicted ||
    externalConflict ||
    settlementRequired ||
    (dirty && sha256 !== loadedSha256 && !currentReadbackUnavailable);
  const sourceVisible = editing && presentationMode !== "PREVIEW";
  const formattingDisabled =
    readOnly || saveDisabled || currentReadbackUnavailable || hasConflict || saving || !sourceVisible;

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
        setLoadedMarkdown(submittedMutation.markdown);
        setSubmittedMutation(null);
        setConflicted(false);
        setSettlementRequired(false);
        setSaveError(null);
        return;
      }
      // A §34.5 custody failure retains the exact submission with no result
      // digest. A changed canonical identity is that outstanding submit's
      // reconciliation: consume it as an explicit settlement transition,
      // preserving the submitted buffer. A real conflict exists only when the
      // reconciled canonical text actually diverges from the submitted text;
      // otherwise the retained buffer is now the canonical baseline.
      if (settlementRequired && submittedMutation.resultSha256 === null && sha256 !== submittedMutation.baseSha256) {
        setLoadedSha256(sha256);
        setLoadedMarkdown(markdown);
        setSubmittedMutation(null);
        setSettlementRequired(false);
        setSaveError(null);
        setConflicted(markdown !== submittedMutation.markdown);
        return;
      }
      // A mutation response is not itself a refreshed canonical projection.
      // Keep the exact submitted buffer while the original base is still in
      // flight; any other observed identity is a real post-submit conflict.
      if (sha256 !== submittedMutation.baseSha256) setConflicted(true);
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
  }, [currentReadbackUnavailable, dirty, hasConflict, loadedSha256, markdown, saving, sha256, submittedMutation]);

  const reloadCurrent = (): void => {
    if (inFlight.current || currentReadbackUnavailable) return;
    setLoadedSha256(sha256);
    setLoadedMarkdown(markdown);
    setBuffer(markdown);
    setConflicted(false);
    setSettlementRequired(false);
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
    if (readOnly || saveDisabled || currentReadbackUnavailable || !dirty || hasConflict || saving) {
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
      if (result.tag === "STALE") {
        setConflicted(true);
        setSubmittedMutation((current) =>
          current === null
            ? null
            : {
                ...current,
                resultSha256: null,
              },
        );
        return;
      }
      if (externalSubmit) {
        // Configuration PUT has already returned the parsed, accepted snapshot.
        setLoadedSha256(result.sha256);
        setLoadedMarkdown(submitted.markdown);
        setSubmittedMutation(null);
        setConflicted(false);
        setSettlementRequired(false);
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
      // Lane F's typed source-settlement diagnostic is the only signal that
      // locks this buffer into replay-guard state. A busy mutation guard is
      // not a conflict and does not clear the submitted replay identity.
      const custodyPending = sourceSettlementDiagnostic(error) !== null;
      if (custodyPending) setSettlementRequired(true);
      else if (externalSubmit || isCurrentStateConflict(error)) setSubmittedMutation(null);
      // Keep the submitted buffer and its exact identity for §34.5 custody so
      // a pending settlement is never relabelled a final document-save failure.
      setSaveError({ message: error instanceof Error ? error.message : String(error), custodyPending });
    } finally {
      if (externalSubmit) releasePending.current = true;
      else inFlight.current = false;
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitDraft();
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
                disabled={readOnly || saveDisabled || currentReadbackUnavailable || !dirty || hasConflict || saving}
              />
              <WorkbenchAction label="Cancel" disabled={saving} onClick={cancel} />
            </>
          )}
        </div>
      </div>

      <div className="order-editor-notices">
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
            title={settlementRequired ? "Source settlement required" : "Canonical document changed"}
            description={
              settlementRequired
                ? "The submitted buffer is retained. Reconcile the source before retrying, or explicitly discard the buffer and reload."
                : "The canonical file changed while this buffer was open. The local buffer was not rebased or overwritten."
            }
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
        {saveError !== null && mutationSettled && !saveError.custodyPending ? (
          <WorkbenchNotice tone="danger" title="Document save failed" description={saveError.message} />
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
            disabled={readOnly || saveDisabled || currentReadbackUnavailable || hasConflict || saving}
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
    </form>
  );
};
