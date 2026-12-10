import type { ReactNode } from "react";

export type WorkbenchSectionHeaderLevel = 1 | 2 | 3;

export const WorkbenchSectionHeader = ({
  title,
  description,
  action,
  level = 3,
}: Readonly<{
  title: string;
  description?: string;
  action?: ReactNode;
  level?: WorkbenchSectionHeaderLevel;
}>) => {
  const Heading: "h1" | "h2" | "h3" = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
  return (
    <header className="order-workbench-section-header">
      <div>
        <Heading>{title}</Heading>
        {description === undefined ? null : <p>{description}</p>}
      </div>
      {action === undefined ? null : <div>{action}</div>}
    </header>
  );
};
