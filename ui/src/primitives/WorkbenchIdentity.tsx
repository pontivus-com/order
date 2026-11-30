import type { ReactNode } from "react";

export const WorkbenchIdentity = ({
  identity,
  utilities,
}: Readonly<{ identity: ReactNode; utilities: ReactNode }>) => (
  <header className="order-workbench-identity" data-testid="workbench-identity" aria-label="Selected work item">
    <div className="order-workbench-identity-primary">{identity}</div>
    <div className="order-workbench-identity-utilities" role="group" aria-label="Work item actions">
      {utilities}
    </div>
  </header>
);
