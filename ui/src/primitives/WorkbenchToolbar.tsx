import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Link } from "@astryxdesign/core/Link";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";

import { WorkbenchIcon } from "./WorkbenchIcon.tsx";
import { WorkbenchUtilityLink } from "./WorkbenchUtilityLink.tsx";
import { useWorkbenchResponsiveClass } from "./workbench-responsive.ts";

type WorkbenchToolbarTone = "neutral" | "success" | "warning" | "danger";
type WorkbenchThemePreference = "system" | "light" | "dark";

const navigate = (
  onNavigate: (() => void) | undefined,
): ((event: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => void) | undefined =>
  onNavigate === undefined
    ? undefined
    : (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onNavigate();
      };

const themes = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

export const WORK_ITEM_TOOLBAR_SLOT_ID = "order-workitem-toolbar-slot";

export const WorkbenchToolbar = ({
  orientation,
  workItemSlotActive,
  projectContext,
  configureProject,
  account,
  navigation,
  theme,
}: Readonly<{
  orientation: Readonly<{
    productLabel: string;
    destinationLabel: string;
  }>;
  workItemSlotActive: boolean;
  projectContext?: Readonly<{
    value: string;
    options: readonly string[];
    href: string;
    onNavigate: () => void;
    onChange: (projectId: string) => void;
  }>;
  configureProject?: Readonly<{
    href: string;
    onNavigate?: () => void;
  }>;
  account?: Readonly<{
    label: string;
    readiness?: Readonly<{
      label: string;
      tone: WorkbenchToolbarTone;
    }>;
    href: string;
    onNavigate?: () => void;
  }>;
  navigation: Readonly<{
    label: "Settings";
    href: string;
    onNavigate?: () => void;
  }>;
  theme: Readonly<{
    value: WorkbenchThemePreference;
    onChange: (value: string) => void;
  }>;
}>) => {
  const compact = useWorkbenchResponsiveClass() === "narrow";
  const selectedTheme = themes.find((item) => item.value === theme.value)?.label ?? "System";

  return (
    <header className="order-workbench-toolbar" data-testid="workbench-toolbar" aria-label="Order application toolbar">
      <nav className="order-workbench-toolbar-main" aria-label="Current application destination">
        <ol className="order-application-orientation">
          <li className="order-workbench-product-label">{orientation.productLabel}</li>
          {projectContext === undefined ? null : (
            <li className="order-workbench-toolbar-project">
              <Icon icon="chevronRight" size="sm" color="secondary" />
              <Link
                href={projectContext.href}
                onClick={navigate(projectContext.onNavigate)}
                color="secondary"
                isStandalone
                size="sm"
                maxLines={1}
                data-testid="project-queue-link"
              >
                {projectContext.value}
              </Link>
              {configureProject === undefined ? null : (
                <Link
                  href={configureProject.href}
                  onClick={navigate(configureProject.onNavigate)}
                  color="secondary"
                  isStandalone
                  size="sm"
                  maxLines={1}
                  data-testid="configure-project-link"
                >
                  Configure Project
                </Link>
              )}
              {projectContext.options.length <= 1 ? null : (
                <DropdownMenu
                  presentation="adaptive"
                  menuWidth="max-content"
                  renderTrigger={(props) => (
                    <IconButton
                      {...props}
                      label="Switch project"
                      variant="ghost"
                      size="sm"
                      icon={<Icon icon="chevronDown" size="sm" />}
                    />
                  )}
                  items={projectContext.options
                    .filter((id) => id !== projectContext.value)
                    .map((id) => ({
                      id,
                      label: id,
                      onClick: () => projectContext.onChange(id),
                    }))}
                />
              )}
            </li>
          )}
          <li className="order-workbench-current-destination" aria-current="page">
            <Icon icon="chevronRight" size="sm" color="secondary" />
            {workItemSlotActive ? (
              <div id={WORK_ITEM_TOOLBAR_SLOT_ID} />
            ) : (
              <span className="order-workbench-destination-label" title={orientation.destinationLabel}>
                {orientation.destinationLabel}
              </span>
            )}
          </li>
        </ol>
      </nav>
      <nav
        className="order-workbench-toolbar-utilities"
        data-testid="workbench-utilities"
        aria-label="Application utilities"
      >
        {account === undefined ? null : (
          <div className="order-workbench-toolbar-account" title={account.label}>
            <WorkbenchUtilityLink
              label="OpenCode"
              detail={
                <span className="order-workbench-account-detail">
                  {account.readiness === undefined ? null : (
                    <span className="order-workbench-account-readiness" data-tone={account.readiness.tone}>
                      {account.readiness.label}
                    </span>
                  )}
                  <span className="order-workbench-account-label" title={account.label}>
                    {account.label}
                  </span>
                </span>
              }
              href={account.href}
              testId="opencode-account-trigger"
              onNavigate={navigate(account.onNavigate)}
            />
          </div>
        )}
        {compact ? (
          <Link
            label={navigation.label}
            href={navigation.href}
            isStandalone
            color="secondary"
            onClick={navigate(navigation.onNavigate)}
          >
            <Icon icon="wrench" size="md" />
          </Link>
        ) : (
          <WorkbenchUtilityLink
            label={navigation.label}
            href={navigation.href}
            onNavigate={navigate(navigation.onNavigate)}
          />
        )}
        <div className="order-workbench-toolbar-theme">
          {compact ? (
            <DropdownMenu
              presentation="adaptive"
              renderTrigger={(props) => (
                <IconButton
                  {...props}
                  label={`Theme: ${selectedTheme}`}
                  variant="ghost"
                  size="sm"
                  icon={<WorkbenchIcon name={theme.value} />}
                />
              )}
              items={themes.map((item) => ({
                id: item.value,
                label: item.label,
                icon: item.value === theme.value ? "check" : undefined,
                onClick: () => theme.onChange(item.value),
              }))}
            />
          ) : (
            <SegmentedControl label="Theme" value={theme.value} onChange={theme.onChange} size="sm">
              {themes.map((item) => (
                <SegmentedControlItem key={item.value} value={item.value} label={item.label} />
              ))}
            </SegmentedControl>
          )}
        </div>
      </nav>
    </header>
  );
};
