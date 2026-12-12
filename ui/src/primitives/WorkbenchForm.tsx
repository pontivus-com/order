import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { FormEventHandler, ReactNode } from "react";
import { WorkbenchAction } from "./WorkbenchAction.tsx";
import { WorkbenchIcon, type WorkbenchIconName } from "./WorkbenchIcon.tsx";
import { WorkbenchSectionHeader } from "./WorkbenchSectionHeader.tsx";
import { useWorkbenchResponsiveClass } from "./workbench-responsive.ts";

export type WorkbenchChoice = Readonly<{ id: string; label: string; detail?: string; disabled?: boolean }>;
export type WorkbenchControlledChoice = Readonly<{
  label: string;
  value: string | null;
  items: readonly WorkbenchChoice[];
  onChange: (id: string) => void;
  disabled?: boolean;
}>;
export type WorkbenchCommand = Readonly<{
  id: string;
  label: string;
  onInvoke: () => void;
  disabled?: boolean;
  icon?: WorkbenchIconName;
  iconOnly?: boolean;
  testId?: string;
}>;
export type WorkbenchPeerSelection = WorkbenchControlledChoice &
  Readonly<{
    identity: Readonly<{ id: string; title: string; description?: string }> | null;
    category?: WorkbenchControlledChoice;
    search?: Readonly<{ label: string; value: string; onChange: (value: string) => void; disabled?: boolean }>;
    commands?: readonly WorkbenchCommand[];
  }>;
export type WorkbenchFormField = Readonly<{ id: string; control: ReactNode }>;
export type WorkbenchFormRow = Readonly<{
  id: string;
  label?: string;
  detail?: string;
  fields: readonly WorkbenchFormField[];
  commands?: readonly WorkbenchCommand[];
}>;
export type WorkbenchFormGroup = Readonly<{
  id: string;
  title: string;
  description?: string;
  placement: "before" | "after";
  fields?: readonly WorkbenchFormField[];
  rows?: readonly WorkbenchFormRow[];
  addFields?: readonly WorkbenchFormField[];
  commands?: readonly WorkbenchCommand[];
}>;

export const WorkbenchChoiceField = ({ label, value, items, onChange, disabled }: WorkbenchControlledChoice) => (
  <Selector
    label={label}
    value={value ?? ""}
    options={items.map((item) => ({
      value: item.id,
      label: item.label,
      description: item.detail,
      disabled: item.disabled,
    }))}
    variant="secondary"
    presentation="adaptive"
    isDisabled={disabled}
    onChange={(id) => {
      if (!disabled && items.some((item) => item.id === id && !item.disabled)) onChange(id);
    }}
  />
);

export const WorkbenchCommandAction = ({
  command,
  tone = "ghost",
}: Readonly<{
  command: WorkbenchCommand;
  tone?: "ghost" | "secondary";
}>) => (
  <WorkbenchAction
    label={command.label}
    tone={tone}
    disabled={command.disabled}
    icon={command.icon === undefined ? undefined : <WorkbenchIcon name={command.icon} />}
    iconOnly={command.iconOnly}
    testId={command.testId}
    onClick={command.onInvoke}
  />
);

const fields = (items: readonly WorkbenchFormField[] = []): ReactNode =>
  items.map((field) => (
    <div key={field.id} className="order-workbench-form-field">
      {field.control}
    </div>
  ));

const commands = (items: readonly WorkbenchCommand[] = []): ReactNode =>
  items.map((command) => <WorkbenchCommandAction key={command.id} command={command} />);

const FieldGroup = ({ group }: Readonly<{ group: WorkbenchFormGroup }>) => (
  <section className="order-workbench-form-group">
    <WorkbenchSectionHeader title={group.title} description={group.description} />
    {fields(group.fields)}
    {group.rows?.map((row) => (
      <div className="order-workbench-form-row" key={row.id}>
        {row.label === undefined && row.detail === undefined ? null : (
          <div className="order-workbench-form-row-identity">
            {row.label === undefined ? null : <strong>{row.label}</strong>}
            {row.detail === undefined ? null : <span>{row.detail}</span>}
          </div>
        )}
        {fields(row.fields)}
        {commands(row.commands)}
      </div>
    ))}
    {(group.addFields?.length ?? 0) + (group.commands?.length ?? 0) === 0 ? null : (
      <div className="order-workbench-form-row">
        {fields(group.addFields)}
        {commands(group.commands)}
      </div>
    )}
  </section>
);

const PeerSelection = ({ selection }: Readonly<{ selection: WorkbenchPeerSelection }>) => {
  const constrained = useWorkbenchResponsiveClass() !== "wide";
  return (
    <nav className="order-workbench-form-peers" aria-label={selection.label}>
      {selection.category === undefined ? null : <WorkbenchChoiceField {...selection.category} />}
      {selection.search === undefined ? null : (
        <TextInput
          label={selection.search.label}
          type="search"
          value={selection.search.value}
          isDisabled={selection.search.disabled}
          onChange={selection.search.onChange}
        />
      )}
      {!selection.commands?.length ? null : (
        <div className="order-workbench-form-peer-commands">{commands(selection.commands)}</div>
      )}
      {constrained ? (
        <WorkbenchChoiceField
          {...selection}
          items={
            selection.identity !== null &&
            !selection.items.some((item) => item.id === selection.value) &&
            selection.identity.id === selection.value
              ? [{ id: selection.identity.id, label: selection.identity.title }, ...selection.items]
              : selection.items
          }
        />
      ) : (
        <div className="order-workbench-form-peer-list">
          <List header={selection.label} density="compact" hasDividers edge="flush">
            {selection.items.map((item) => (
              <ListItem
                key={item.id}
                itemKey={item.id}
                label={<span className="order-workbench-form-peer-label">{item.label}</span>}
                description={item.detail}
                isSelected={selection.value === item.id}
                aria-current={selection.value === item.id ? "true" : undefined}
                isDisabled={selection.disabled || item.disabled}
                onClick={() => {
                  if (!selection.disabled && !item.disabled) selection.onChange(item.id);
                }}
              />
            ))}
          </List>
        </div>
      )}
    </nav>
  );
};

export const WorkbenchForm = ({
  content,
  actions,
  feedback,
  onSubmit,
  peerSelection,
  fieldGroups = [],
}: Readonly<{
  content: ReactNode;
  actions: ReactNode;
  feedback?: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  peerSelection?: WorkbenchPeerSelection;
  fieldGroups?: readonly WorkbenchFormGroup[];
}>) => (
  <form
    className={
      peerSelection === undefined ? "order-workbench-form" : "order-workbench-form order-workbench-form-peer-editor"
    }
    onSubmit={onSubmit}
  >
    {peerSelection === undefined ? (
      <div className="order-workbench-form-content">{content}</div>
    ) : (
      <div
        className={
          "order-workbench-form-body" +
          (fieldGroups.some((group) => group.placement === "after")
            ? " order-workbench-form-body-flow"
            : " order-workbench-form-body-bounded")
        }
      >
        <PeerSelection selection={peerSelection} />
        <div className="order-workbench-form-content">
          {peerSelection.identity === null ? null : (
            <WorkbenchSectionHeader
              title={peerSelection.identity.title}
              description={peerSelection.identity.description}
            />
          )}
          {fieldGroups
            .filter((group) => group.placement === "before")
            .map((group) => (
              <FieldGroup key={group.id} group={group} />
            ))}
          <div className="order-workbench-form-editor">{content}</div>
          {fieldGroups
            .filter((group) => group.placement === "after")
            .map((group) => (
              <FieldGroup key={group.id} group={group} />
            ))}
        </div>
      </div>
    )}
    {feedback === undefined ? null : <div className="order-workbench-form-feedback">{feedback}</div>}
    <div className="order-workbench-form-actions">{actions}</div>
  </form>
);
