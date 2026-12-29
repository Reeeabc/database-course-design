import { ArrowUpRight, Building2, MapPin, Pencil, Trash2 } from "lucide-react";
import { money, type Department } from "./api";

export type DepartmentRow = {
  department: Department;
  projectCount: number;
  totalBudget: number;
  share: number;
};

export function DepartmentCards({
  items,
  edit,
  onDelete,
  onViewProjects,
}: {
  items: DepartmentRow[];
  edit?: (department: Department) => void;
  onDelete?: (row: DepartmentRow) => void;
  onViewProjects?: (departmentId: string) => void;
}) {
  if (!items.length) return null;

  return (
    <section className="department-overview" aria-label="部门卡片列表">
      {items.map((row) => {
        const { department, projectCount, totalBudget, share } = row;
        return (
        <article key={department.id} className="surface department-overview-card">
          <div className="department-overview-top">
            <div className="department-overview-head-left">
              <span className="department-overview-icon">
                <Building2 size={18} strokeWidth={1.85} aria-hidden="true" />
              </span>
              <span className="department-code-tag">{department.code}</span>
            </div>
            {(edit || onDelete) && (
              <div className="department-overview-actions">
                {edit && (
                  <button
                    type="button"
                    className="department-overview-edit-btn"
                    onClick={() => edit(department)}
                    aria-label={`编辑${department.name}`}
                    title="编辑部门"
                  >
                    <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                    <span>编辑</span>
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    className="department-overview-delete-btn"
                    onClick={() => onDelete(row)}
                    aria-label={`删除${department.name}`}
                    title="删除部门"
                  >
                    <Trash2 size={13.5} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
          <strong className="department-overview-name">{department.name}</strong>
          <span className="department-overview-office">
            <MapPin size={13.5} strokeWidth={1.8} aria-hidden="true" />
            {department.office || "未填写办公地点"}
          </span>
          <p
            className="department-overview-desc"
            title={department.description || undefined}
          >
            {department.description || "暂无部门备注说明"}
          </p>
          <div className="department-overview-metrics">
            <span><strong>{money(totalBudget)}</strong> 万元</span>
            <span><strong>{projectCount}</strong> 个项目</span>
          </div>
          <div className="department-overview-share">
            <span className="department-overview-track" aria-hidden="true">
              <span style={{ width: `${share}%` }} />
            </span>
            <div className="department-overview-foot">
              <span>经费占比 {share.toFixed(1)}%</span>
              {onViewProjects && (
                <button
                  type="button"
                  className="department-overview-drill"
                  onClick={() => onViewProjects(String(department.id))}
                >
                  查看项目 <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </article>
        );
      })}
    </section>
  );
}
