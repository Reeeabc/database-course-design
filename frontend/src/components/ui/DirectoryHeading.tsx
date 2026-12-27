import { Download, Plus } from "lucide-react";
import { Button } from "./primitives";

export function DirectoryHeading({
  title, count, unit, newLabel, onNew, onExport,
}: {
  title: string;
  count: number;
  unit: string;
  newLabel?: string;
  onNew?: () => void;
  onExport: () => void;
}) {
  return (
    <div className="page-heading">
      <div className="page-heading-title">
        <h1>{title}</h1>
        <span className="record-count">{count} {unit}</span>
      </div>
      <div className="page-heading-actions">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={count === 0}
          onClick={onExport}
        >
          <Download size={14} strokeWidth={1.9} /> 导出 CSV
        </Button>
        {onNew && (
          <Button size="sm" onClick={onNew}>
            <Plus size={16} strokeWidth={1.9} /> {newLabel}
          </Button>
        )}
      </div>
    </div>
  );
}
