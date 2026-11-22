import { Building2, ChevronRight, Clock3, MapPin, Pencil } from "lucide-react";
import { money, type Dashboard, type Department } from "./api";

export function SidebarProgress({ dashboard, onPending }: {
  dashboard: Dashboard | null;
  onPending: () => void;
}) {
  const total = dashboard?.project_count ?? 0;
  const closed = dashboard?.closed_count ?? 0;
  const percent = total > 0 ? closed / total * 100 : 0;

  return (
    <section className="sidebar-progress" aria-label="科研进度">
      <div className="sidebar-progress-heading">
        <span>全院结题进度</span>
        <strong>{dashboard ? `${closed}/${total} · ${percent.toFixed(0)}%` : "—"}</strong>
      </div>
      <div className="sidebar-progress-track" role="progressbar" aria-label="全院结题进度" aria-valuenow={dashboard ? percent : undefined}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <button type="button" className="sidebar-pending" onClick={onPending}>
        <Clock3 size={15} strokeWidth={1.75} aria-hidden="true" />
        <span>当前待审 <strong>{dashboard?.pending_audit_count ?? "—"}</strong> 项</span>
        <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </section>
  );
}

export function DepartmentOverview({ departments, dashboard, edit }: {
  departments: Department[];
  dashboard: Dashboard | null;
  edit?: (department: Department) => void;
}) {
  if (!departments.length) return null;
  const stats = new Map(dashboard?.departments.map((department) => [department.name, department]));
  const totalBudget = Number(dashboard?.total_budget ?? 0);

  return (
    <section className="department-overview" aria-label="部门概览">
      {departments.map((department) => {
        const item = stats.get(department.name);
        const share = item && totalBudget > 0 ? Number(item.total_budget) / totalBudget * 100 : 0;
        const content = (
          <>
            <span className="department-overview-top">
              <span className="department-overview-icon"><Building2 size={20} strokeWidth={1.75} aria-hidden="true" /></span>
              {edit && <Pencil className="department-overview-edit" size={15} strokeWidth={1.75} aria-hidden="true" />}
            </span>
            <strong className="department-overview-name">{department.name}</strong>
            <span className="department-overview-office">
              <MapPin size={14} strokeWidth={1.75} aria-hidden="true" />
              {department.office || "未填写办公地点"}
            </span>
            <span className="department-overview-metrics">
              <span><strong>{item ? money(item.total_budget) : "—"}</strong> 万元</span>
              <span><strong>{item?.project_count ?? "—"}</strong> 个项目</span>
            </span>
            <span className="department-overview-share">
              <span className="department-overview-track" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
              <span>经费占比 {item ? `${share.toFixed(1)}%` : "—"}</span>
            </span>
          </>
        );
        return edit ? (
          <button key={department.id} type="button" className="surface department-overview-card"
            onClick={() => edit(department)}>
            {content}<span className="sr-only">编辑部门</span>
          </button>
        ) : (
          <article key={department.id} className="surface department-overview-card">{content}</article>
        );
      })}
    </section>
  );
}
