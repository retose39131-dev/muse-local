import type { ReactNode } from "react";
import type { PermissionOverviewItem } from "@muse/shared";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";
import {
  DetailRows,
  PermissionDetailSection,
  PermissionItemRow,
} from "./permissions-detail-page";

export interface PermissionItemsSectionProps {
  label: string;
  testId: string;
  items: PermissionOverviewItem[];
  action?: ReactNode;
  emptyTestId: string;
  emptyTitle: string;
  emptyActionLabel: string;
  emptyActionTestId: string;
  onEmptyAction: () => void;
  rowActionLabel: string;
  rowActionTestId: (item: PermissionOverviewItem) => string;
  onRowAction: (item: PermissionOverviewItem) => void;
}

export function PermissionItemsSection({
  label,
  testId,
  items,
  action,
  emptyTestId,
  emptyTitle,
  emptyActionLabel,
  emptyActionTestId,
  onEmptyAction,
  rowActionLabel,
  rowActionTestId,
  onRowAction,
}: PermissionItemsSectionProps) {
  return (
    <PermissionDetailSection label={label} testId={testId} action={action}>
      {items.length === 0 ? (
        <EmptyState
          testId={emptyTestId}
          title={emptyTitle}
          className="py-6"
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={emptyActionTestId}
              onClick={onEmptyAction}
            >
              {emptyActionLabel}
            </Button>
          }
        />
      ) : (
        <DetailRows>
          {items.map((item) => (
            <PermissionItemRow
              key={item.id}
              item={item}
              actionTestId={rowActionTestId(item)}
              actionLabel={rowActionLabel}
              onAction={() => onRowAction(item)}
            />
          ))}
        </DetailRows>
      )}
    </PermissionDetailSection>
  );
}
