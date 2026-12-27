import { lazy, Suspense, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  ChevronRight,
  ClipboardList,
  Clock3,
  Layers,
  Plus,
} from "lucide-react";
import {
  auditLabel,
  auditStatusOf,
  isClosedProject,
  money,
  type AuditStatus,
  type Dashboard,
  type Page,
  type Project,
} from "./api";
import { Button, Empty, ErrorNotice, Skeleton, Status, TableSkeleton } from "./components/ui/primitives";
import { type ApiResource } from "./useApiResource";
import "./overview.css";

const Chart = lazy(() => import("./Chart"));
const wholeNumber = new Intl.NumberFormat("zh-CN");
const auditColors: Record<AuditStatus, string> = {
  pass: "#10B981",
  pending: "#F59E0B",
  fail: "#F43F5E",
  none: "#94A3B8",
};
const auditOrder = ["pass", "pending", "fail", "none"] as const;
const levelMeta = [
  { name: "国家级", color: "#2F5FF6" },
  { name: "省部级", color: "#6366F1" },
  { name: "市级", color: "#0EA5E9" },
  { name: "校级", color: "#14B8A6" },
] as const;
const donutRadius = 52;
const ringWidth = 10;
const circumference = 2 * Math.PI * donutRadius;

type AuditCounts = Partial<Record<AuditStatus, number>>;

type OverviewProps = {
  statistics: ApiResource<Dashboard>;
  recentProjects: ApiResource<Page>;
  openProjects: () => void;
  openProject: (project: Project) => void;
  onAuditSelect: (status: AuditStatus) => void;
  onClosedSelect: () => void;
  onDepartmentSelect: (departmentId: string) => void;
  onLevelSelect: (level: string) => void;
  onNewProject?: () => void;
};

function ratio(part: number, total: number) {
  return total > 0 ? Math.min(100, Math.max(0, (part / total) * 100)) : null;
}

function percentage(part: number, total: number) {
  const value = ratio(part, total);
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function ProgressBar({ value, label, description }: {
  value: number | null;
  label: string;
  description?: string;
}) {
  if (value === null) return <span className="overview-progress" aria-hidden="true" />;
  return (
    <span
      className="overview-progress"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Number(value.toFixed(1))}
      aria-valuetext={description}
    >
      <span style={{ width: `${value}%` }} />
    </span>
  );
}

function AuditRing({
  counts,
  total,
  activeStatus,
}: {
  counts: AuditCounts;
  total: number | null;
  activeStatus: AuditStatus | null;
}) {
  const active = auditOrder.filter((status) => (counts[status] ?? 0) > 0);
  let position = 0;

  return (
    <svg className="overview-donut-ring" viewBox="0 0 120 120" aria-hidden="true">
      <circle cx={60} cy={60} r={donutRadius} stroke="#E8EEF6" strokeWidth={ringWidth} />
      {total ? active.map((status) => {
        const length = ((counts[status] ?? 0) / total) * circumference;
        const start = position;
        position += length;
        const single = active.length === 1;
        const focused = activeStatus === status;
        const dimmed = activeStatus !== null && !focused;
        const baseWidth = Math.min(ringWidth, length * 0.55);
        const width = focused ? Math.min(baseWidth + 2, 12.5) : baseWidth;
        const gap = Math.min(4, length * 0.2);
        return (
          <circle
            key={status}
            className="overview-donut-arc"
            cx={60}
            cy={60}
            r={donutRadius}
            stroke={auditColors[status]}
            strokeWidth={width}
            strokeLinecap="round"
            transform="rotate(-90 60 60)"
            strokeDasharray={single ? undefined : `${Math.max(1, length - baseWidth - gap)} ${circumference}`}
            strokeDashoffset={single ? undefined : -start - (baseWidth + gap) / 2}
            style={{ opacity: dimmed ? 0.26 : 1 }}
          />
        );
      }) : null}
    </svg>
  );
}

function AuditOverview({
  data,
  loading,
  onAuditSelect,
  onLevelSelect,
}: {
  data: Dashboard | null;
  loading: boolean;
  onAuditSelect: (status: AuditStatus) => void;
  onLevelSelect: (level: string) => void;
}) {
  const [hovered, setHovered] = useState<AuditStatus | null>(null);
  const counts: AuditCounts = data?.audit_counts ?? {};
  const total = data?.project_count ?? null;
  const focusedCount = hovered ? counts[hovered] : total;
  const centerLabel = hovered ? auditLabel[hovered] : "项目总数";
  const levelBreakdown = levelMeta.map((item) => {
    const count = data?.level_counts[item.name] ?? 0;
    return { ...item, count, pct: total ? (count / total) * 100 : 0 };
  });

  return (
    <section className="surface overview-panel overview-audit">
      <div className="overview-panel-head">
        <h2>审计状态分布</h2>
        <span className="overview-hint">点击筛选台账</span>
      </div>
      <div className="overview-audit-body" aria-busy={loading}>
        <div className="overview-donut">
          <AuditRing counts={counts} total={total} activeStatus={hovered} />
          <div className="overview-donut-center">
            <strong style={hovered ? { color: auditColors[hovered] } : undefined}>
              {typeof focusedCount === "number" ? wholeNumber.format(focusedCount) : "—"}
            </strong>
            <span>{centerLabel}</span>
          </div>
        </div>
        <ul className="overview-audit-statuses">
          {auditOrder.map((status) => {
            const count = counts[status];
            return (
              <li key={status}>
                <button
                  type="button"
                  className={`overview-audit-status ${hovered === status ? "overview-audit-status-active" : ""}`}
                  data-audit-status={status}
                  onMouseEnter={() => setHovered(status)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setHovered(status)}
                  onBlur={() => setHovered(null)}
                  onClick={() => onAuditSelect(status)}
                >
                  <span className="overview-audit-dot" style={{ backgroundColor: auditColors[status] }} aria-hidden="true" />
                  <span className="overview-audit-label">{auditLabel[status]}</span>
                  <strong>{typeof count === "number" ? `${wholeNumber.format(count)} 项` : "—"}</strong>
                  <span className="overview-audit-share">{typeof count === "number" ? percentage(count, total ?? 0) : "—"}</span>
                  <ChevronRight className="overview-audit-chevron" size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="overview-levels" aria-label="项目级别分布">
        <div className="overview-levels-head">
          <span className="overview-levels-title">
            <Layers size={14} strokeWidth={1.9} aria-hidden="true" />
            项目级别构成
          </span>
          <span className="overview-levels-sub">点击级别下钻</span>
        </div>
        <div className="overview-levels-bar" aria-hidden="true">
          {levelBreakdown.map((item) =>
            item.count > 0 ? (
              <span
                key={item.name}
                style={{ width: `${item.pct}%`, backgroundColor: item.color }}
                title={`${item.name} ${item.count} 项（${item.pct.toFixed(0)}%）`}
              />
            ) : null,
          )}
        </div>
        <div className="overview-levels-legend">
          {levelBreakdown.map((item) => (
            <button
              key={item.name}
              type="button"
              className="overview-level-chip"
              disabled={item.count === 0}
              onClick={() => onLevelSelect(item.name)}
              aria-label={`查看${item.name}项目（${item.count}项）`}
            >
              <span className="overview-level-dot" style={{ backgroundColor: item.color }} aria-hidden="true" />
              <span>{item.name}</span>
              <strong>{item.count}</strong>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Overview({
  statistics,
  recentProjects,
  openProjects,
  openProject,
  onAuditSelect,
  onClosedSelect,
  onDepartmentSelect,
  onLevelSelect,
  onNewProject,
}: OverviewProps) {
  const { data: summary, loading, error, retry } = statistics;
  const recent = recentProjects.data?.items ?? [];
  const { loading: recentLoading, error: recentError } = recentProjects;
  const count = summary?.project_count ?? 0;
  const departmentCount = summary?.departments.length ?? 0;
  const activeDepartments = summary?.departments.filter((item) => item.project_count > 0).length ?? 0;
  const closedRate = summary ? ratio(summary.closed_count, count) : null;

  function handleDepartmentBarClick(departmentName: string) {
    const matched = summary?.departments.find((item) => item.name === departmentName);
    if (matched) onDepartmentSelect(String(matched.id));
  }

  const cards = [
    {
      title: "经费总额",
      unit: "万元",
      icon: Banknote,
      color: "hero",
      value: money(summary?.total_budget),
      note: summary && count > 0 && `均项 ${money(Number(summary.total_budget) / count)} 万`,
    },
    {
      title: "项目总数",
      unit: "项",
      icon: ClipboardList,
      color: "blue",
      value: wholeNumber.format(count),
      note: summary && `${activeDepartments} 个部门参与`,
      progress: ratio(activeDepartments, departmentCount),
      progressLabel: "参与项目的部门比例",
      progressDescription: `${activeDepartments} / ${departmentCount} 个部门参与`,
      onClick: openProjects,
      actionLabel: "查看全部项目台账",
    },
    {
      title: "已结题项目",
      unit: "项",
      icon: BadgeCheck,
      color: "teal",
      value: wholeNumber.format(summary?.closed_count ?? 0),
      note: summary && count > 0 && `结题率 ${percentage(summary.closed_count, count)}`,
      progress: closedRate,
      progressLabel: "结题率",
      onClick: onClosedSelect,
      actionLabel: "查看已结题项目",
    },
    {
      title: "待审计",
      unit: "项",
      icon: Clock3,
      color: "amber",
      value: wholeNumber.format(summary?.pending_audit_count ?? 0),
      note: summary && count > 0 && `占比 ${percentage(summary.pending_audit_count, count)}`,
      progress: ratio(summary?.pending_audit_count ?? 0, count),
      progressLabel: "待审计项目占比",
      onClick: () => onAuditSelect("pending"),
      actionLabel: "查看待审计项目",
    },
  ];

  return (
    <div className="overview">
      <div className="overview-header">
        <h1 className="overview-heading">科研总览</h1>
        {onNewProject && (
          <Button size="sm" onClick={onNewProject}>
            <Plus size={15} strokeWidth={2} /> 新建项目
          </Button>
        )}
      </div>

      {error && (
        <div className="overview-recent-error">
          <ErrorNotice>{error}</ErrorNotice>
          <button type="button" className="overview-link" onClick={retry}>重试</button>
        </div>
      )}

      <div className="overview-kpis" aria-busy={loading}>
        {cards.map((card) => {
          const inner = (
            <>
              <div className="overview-kpi-top">
                <span className="overview-kpi-icon">
                  <card.icon size={20} strokeWidth={1.9} aria-hidden="true" />
                </span>
                {card.onClick && (
                  <span className="overview-kpi-arrow" aria-hidden="true">
                    <ArrowUpRight size={15} strokeWidth={1.9} />
                  </span>
                )}
              </div>
              <div className="overview-kpi-bottom">
                <div className="overview-kpi-main">
                  <h2>{card.title}</h2>
                  {loading ? (
                    <div className="overview-kpi-skeleton">
                      <Skeleton width={card.color === "hero" ? 132 : 76} height={32} radius={8} />
                    </div>
                  ) : (
                    <div className="overview-kpi-value">
                      {summary ? card.value : "—"}<small>{card.unit}</small>
                    </div>
                  )}
                </div>
                {card.note && <span className="overview-kpi-note">{card.note}</span>}
              </div>
              {card.progressLabel && (
                <ProgressBar value={card.progress ?? null} label={card.progressLabel} description={card.progressDescription} />
              )}
            </>
          );

          if (card.onClick) {
            return (
              <button
                type="button"
                className={`overview-kpi overview-kpi-interactive surface overview-kpi-${card.color}`}
                key={card.title}
                onClick={card.onClick}
                aria-label={card.actionLabel}
              >
                {inner}
              </button>
            );
          }

          return (
            <article className={`overview-kpi surface overview-kpi-${card.color}`} key={card.title}>
              {inner}
            </article>
          );
        })}
      </div>

      <div className="overview-panels">
        <section className="surface overview-panel overview-comparison" aria-busy={loading}>
          <div className="overview-panel-head">
            <h2>各部门经费与项目分布</h2>
            <div className="overview-panel-meta">
              {summary && summary.departments.length > 0 && <span className="overview-hint">点击柱条筛选部门</span>}
              <span className="overview-unit">单位：万元</span>
            </div>
          </div>
          {loading ? (
            <div className="overview-chart-skeleton" role="status" aria-label="正在加载统计数据">
              <Skeleton width="100%" height={268} radius={10} />
            </div>
          ) : !summary ? (
            <div className="overview-message">暂无统计数据</div>
          ) : summary.departments.length ? (
            <Suspense fallback={<div className="overview-chart-skeleton"><Skeleton width="100%" height={268} radius={10} /></div>}>
              <Chart
                data={summary.departments}
                onSelectDepartment={handleDepartmentBarClick}
              />
            </Suspense>
          ) : (
            <Empty title="暂无部门数据" description="新增部门后将在这里显示。" />
          )}
        </section>

        <AuditOverview
          data={summary}
          loading={loading}
          onAuditSelect={onAuditSelect}
          onLevelSelect={onLevelSelect}
        />
      </div>

      <section className="surface overview-recent" aria-busy={recentLoading}>
        <div className="overview-panel-head overview-recent-head">
          <h2>待审及最近项目</h2>
          <button type="button" className="overview-link" onClick={openProjects}>
            查看全部台账 <ChevronRight size={15} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>
        {recentError && (
          <div className="overview-recent-error">
            <ErrorNotice>{recentError}</ErrorNotice>
            <button type="button" className="overview-link" onClick={recentProjects.retry}>重试</button>
          </div>
        )}
        {recent.length ? (
          <div className="overview-projects">
            <div className="overview-projects-header" aria-hidden="true">
              <span>项目</span><span>所属部门</span><span>经费（万元）</span><span>结题 / 审计</span><span />
            </div>
            {recent.map((project) => (
              <button
                className="overview-project-row"
                type="button"
                key={project.project_no}
                onClick={() => openProject(project)}
                aria-label={`查看${project.name}`}
              >
                <span className="overview-project-name">
                  <strong>{project.name}</strong>
                  <small>{project.project_no}</small>
                </span>
                <span className="overview-project-department">{project.department_name}</span>
                <span className="overview-project-budget">{money(project.budget)}<small> 万元</small></span>
                <span className="overview-project-badges">
                  <span className={`closure-badge ${isClosedProject(project) ? "closure-badge-closed" : "closure-badge-open"}`}>
                    {isClosedProject(project) ? "已结题" : "进行中"}
                  </span>
                  <Status status={auditStatusOf(project)} emptyAsDash />
                </span>
                <ChevronRight className="overview-row-chevron" size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : recentLoading ? (
          <TableSkeleton rows={4} />
        ) : (
          !recentError && <Empty title="暂无项目" description="新增项目后将在这里显示。" />
        )}
      </section>
    </div>
  );
}
