import { ArrowUpRight, Building2, MapPin, Pencil } from "lucide-react";
import { money, type Dashboard, type Department } from "./api";

export function DepartmentOverview({
  departments,
  dashboard,
  edit,
  onViewProjects,
}: {
  departments: Department[];
  dashboard: Dashboard | null;
  edit?: (department: Department) => void;
  onViewProjects?: (departmentId: string) => void;
}) {
  if (!departments.length) return null;
  const stats = new Map(dashboard?.departments.map((department) => [department.name, department]));
  const totalBudget = Number(dashboard?.total_budget ?? 0);

  return (
    <section className="department-overview" aria-label="部门概览">
      {departments.map((department) => {
        const item = stats.get(department.name);
        const share = item && totalBudget > 0 ? (Number(item.total_budget) / totalBudget) * 100 : 0;
        return (
          <article key={department.id} className="surface department-overview-card">
            <div className="department-overview-top">
              <span className="department-overview-icon">
                <Building2 size={19} strokeWidth={1.85} aria-hidden="true" />
              </span>
              <div className="department-overview-top-actions">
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
              </div>
            </div>
            <strong className="department-overview-name">{department.name}</strong>
            <span className="department-overview-office">
              <MapPin size={13.5} strokeWidth={1.8} aria-hidden="true" />
              {department.office || "未填写办公地点"}
            </span>
            <div className="department-overview-metrics">
              <span><strong>{item ? money(item.total_budget) : "—"}</strong> 万元</span>
              <span><strong>{item?.project_count ?? "—"}</strong> 个项目</span>
            </div>
            <div className="department-overview-share">
              <span className="department-overview-track" aria-hidden="true">
                <span style={{ width: `${share}%` }} />
              </span>
              <div className="department-overview-foot">
                <span>经费占比 {item ? `${share.toFixed(1)}%` : "—"}</span>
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
