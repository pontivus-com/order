import type { ReactNode } from "react";
import { WorkbenchDisclosure } from "./WorkbenchDisclosure.tsx";
import { WorkbenchSectionHeader } from "./WorkbenchSectionHeader.tsx";

export type WorkbenchDocumentProps = Readonly<{
  title: string;
  description?: string;
  status?: ReactNode;
  action?: ReactNode;
  content: ReactNode;
  details?: Readonly<{
    label: string;
    content: ReactNode;
  }>;
  // Selectively suppress the redundant document identity/currentness header
  // for an instance whose identity is already owned by a higher chrome row.
  // Other documents keep their canonical title/status presentation.
  omitHeader?: boolean;
}>;

export const WorkbenchDocument = ({
  title,
  description,
  status,
  action,
  content,
  details,
  omitHeader = false,
}: WorkbenchDocumentProps) => (
  <section className="order-workbench-document" data-testid="workbench-document">
    {omitHeader ? null : (
      <WorkbenchSectionHeader
        title={title}
        description={description}
        action={
          status === undefined && action === undefined ? undefined : (
            <span className="order-workbench-document-actions">
              {status}
              {action}
            </span>
          )
        }
      />
    )}
    <div className="order-workbench-document-content">{content}</div>
    {details === undefined ? null : (
      <div className="order-workbench-document-details">
        <WorkbenchDisclosure label={details.label} content={details.content} />
      </div>
    )}
  </section>
);
