import { lazy, Suspense, useEffect, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Clock3,
  Plus,
} from "lucide-react";
import {
  api,
  auditLabel,
  money,
  type AuditStatus,
  type Dashboard,
  type Department,
  type Page,
  type Project,
} from "./api";
import { Button, Empty, ErrorNotice, Skeleton, Status, TableSkeleton } from "./components/ui/primitives";
import "./overview.css";

const Chart = lazy(() => import("./Chart"));
const wholeNumber = new Intl.NumberFormat("zh-CN");
const auditColors = { pass: "#10B981", pending: "#F59E0B", fail: "#F43F5E" };
const auditOrder = ["pass", "pending", "fail"] as const;
const donutRadius = 52;
const ringWidth = 10;
const circumference = 2 * Math.PI * donutRadius;

type AuditCounts = Partial<Record<AuditStatus, number | null>>;

type OverviewProps = {
  data: Dashboard | null;
  departments: Department[];
  loading: boolean;
  error: string;
  openProjects: () => void;
  openProject: (project: Project) => void;
  onAuditSelect: (status: AuditStatus) => void;
  onDepartmentSelect: (departmentId: string) => void;
  onNewProject?: () => void;
  revision: number;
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
      <circle cx={60} cy={60} r={donutRadius} stroke="#EEF2F8" strokeWidth={ringWidth} />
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

function AuditOverview({ counts, data, loading, retry, onAuditSelect }: {
  counts: AuditCounts;
  data: Dashboard | null;
  loading: boolean;
  retry: () => void;
  onAuditSelect: (status: AuditStatus) => void;
}) {
  const [hovered, setHovered] = useState<AuditStatus | null>(null);
  const { pass, pending, fail } = counts;
  const total = typeof pass === "number" && typeof pending === "number" && typeof fail === "number"
    ? pass + pending + fail
    : null;
  const percentageTotal = total ?? data?.project_count ?? 0;
  const displayTotal = total ?? data?.project_count;
  const auditLoading = auditOrder.some((status) => counts[status] === undefined);
  const auditFailed = auditOrder.some((status) => counts[status] === null);

  const focusedCount = hovered ? counts[hovered] : displayTotal;
  const centerLabel = hovered ? auditLabel[hovered] : "项目总数";

  return (
    <section className="surface overview-panel overview-audit">
      <div className="overview-panel-head">
        <h2>审计状态与结题概览</h2>
        <span className="overview-hint">点击状态筛选</span>
      </div>
      <div className="overview-audit-body" aria-busy={auditLoading}>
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
                  <span className="overview-audit-share">{typeof count === "number" ? percentage(count, percentageTotal) : "—"}</span>
                  <ChevronRight className="overview-audit-chevron" size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {auditFailed && (
        <div className="overview-audit-error">
          <p role="status">部分审计状态暂时无法加载</p>
          <button type="button" className="overview-link" onClick={retry}>重试</button>
        </div>
      )}
      <div className="overview-closed" aria-busy={loading}>
        <div className="overview-closed-details">
          <span className="overview-closed-icon"><CircleCheck size={18} aria-hidden="true" /></span>
          <span>已结题 <strong>{data ? `${wholeNumber.format(data.closed_count)} 项` : "—"}</strong></span>
          <span className="overview-closed-rate">结题率 <strong>{data ? percentage(data.closed_count, data.project_count) : "—"}</strong></span>
        </div>
        <ProgressBar value={data ? ratio(data.closed_count, data.project_count) : null} label="项目结题进度" />
      </div>
    </section>
  );
}

export default function Overview({
  data,
  departments,
  loading,
  error,
  openProjects,
  openProject,
  onAuditSelect,
  onDepartmentSelect,
  onNewProject,
  revision,
}: OverviewProps) {
  const [recent, setRecent] = useState<Project[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState("");
  const [auditCounts, setAuditCounts] = useState<AuditCounts>({});
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    const options = { signal: request.signal };
    setRecentLoading(true);
    setRecentError("");
    setRecent([]);
    setAuditCounts({});

    async function loadRecent() {
      try {
        const pending = await api<Page>(
          "/projects?audit_status=pending&sort=created_desc&page=1&page_size=5",
          options,
        );
        if (request.signal.aborted) return;
        setAuditCounts((value) => ({ ...value, pending: pending.total }));
        setRecent(pending.items);
        if (pending.items.length < 5) {
          try {
            const latest = await api<Page>("/projects?sort=created_desc&page=1&page_size=5", options);
            if (request.signal.aborted) return;
            const seen = new Set(pending.items.map((project) => project.project_no));
            setRecent([...pending.items, ...latest.items.filter((project) => !seen.has(project.project_no))].slice(0, 5));
          } catch (err) {
            if (!request.signal.aborted) {
              setRecentError(`补充最近项目失败：${err instanceof Error ? err.message : "请重试"}`);
            }
          }
        }
      } catch (err) {
        if (!request.signal.aborted) {
          setAuditCounts((value) => ({ ...value, pending: null }));
          setRecentError(err instanceof Error ? err.message : "加载失败，请重试");
        }
      } finally {
        if (!request.signal.aborted) setRecentLoading(false);
      }
    }

    async function loadAuditCount(status: "pass" | "fail") {
      try {
        const result = await api<Page>(`/projects?audit_status=${status}&page_size=1`, options);
        if (!request.signal.aborted) setAuditCounts((value) => ({ ...value, [status]: result.total }));
      } catch {
        if (!request.signal.aborted) setAuditCounts((value) => ({ ...value, [status]: null }));
      }
    }

    void loadRecent();
    void loadAuditCount("pass");
    void loadAuditCount("fail");
    return () => request.abort();
  }, [revision, retry]);

  const retryOverview = () => setRetry((value) => value + 1);
  const summary = loading ? null : data;
  const count = summary?.project_count ?? 0;
  const departmentCount = summary?.departments.length ?? 0;
  const activeDepartments = summary?.departments.filter((item) => item.project_count > 0).length ?? 0;
  const closedRate = summary ? ratio(summary.closed_count, count) : null;

  function handleDepartmentBarClick(departmentName: string) {
    const matched = departments.find((item) => item.name === departmentName);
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
    },
    {
      title: "待审计",
      unit: "项",
      icon: Clock3,
      color: "amber",
      value: wholeNumber.format(summary?.pending_audit_count ?? 0),
      note: summary && count > 0 && `待审 ${percentage(summary.pending_audit_count, count)}`,
      progress: ratio(summary?.pending_audit_count ?? 0, count),
      progressLabel: "待审计项目占比",
      onClick: () => onAuditSelect("pending"),
      actionLabel: "查看待审计项目",
    },
  ];

  return (
    <div className="overview">
      <div className="overview-header">
        <div className="overview-header-title">
          <h1 className="overview-heading">科研总览</h1>
          {summary && (
            <span className="overview-status-pill" aria-label={`全院结题进度 ${percentage(summary.closed_count, count)}`}>
              <span className="overview-status-pill-dot" aria-hidden="true" />
              全院结题 {summary.closed_count}/{count} · {percentage(summary.closed_count, count)}
            </span>
          )}
        </div>
        <div className="overview-header-actions">
          {summary && summary.pending_audit_count > 0 && (
            <button
              type="button"
              className="overview-pending-pill"
              onClick={() => onAuditSelect("pending")}
            >
              <Clock3 size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>{summary.pending_audit_count} 项待审</span>
              <ChevronRight size={13} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
          {onNewProject && (
            <Button size="sm" onClick={onNewProject}>
              <Plus size={15} strokeWidth={2} /> 新建项目
            </Button>
          )}
        </div>
      </div>

      {error && <ErrorNotice>{error}</ErrorNotice>}

      <div className="overview-kpis" aria-busy={loading}>
        {cards.map((card) => {
          const inner = (
            <>
              <div className="overview-kpi-top">
                <span className="overview-kpi-icon">
                  <card.icon size={21} strokeWidth={1.9} aria-hidden="true" />
                </span>
                {card.onClick && (
                  <span className="overview-kpi-arrow" aria-hidden="true">
                    <ArrowUpRight size={16} strokeWidth={1.85} />
                  </span>
                )}
              </div>
              <div className="overview-kpi-bottom">
                <div className="overview-kpi-main">
                  <h2>{card.title}</h2>
                  {loading ? (
                    <div className="overview-kpi-skeleton">
                      <Skeleton width={card.color === "hero" ? 132 : 76} height={32} radius={10} />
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
            <div>
              <h2>各部门经费与项目分布</h2>
            </div>
            <div className="overview-panel-meta">
              {departments.length > 0 && <span className="overview-hint">点击柱条筛选部门</span>}
              <span className="overview-unit">单位：万元</span>
            </div>
          </div>
          {loading ? (
            <div className="overview-chart-skeleton" role="status" aria-label="正在加载统计数据">
              <Skeleton width="100%" height={268} radius={14} />
            </div>
          ) : !summary ? (
            <div className="overview-message">暂无统计数据</div>
          ) : summary.departments.length ? (
            <Suspense fallback={<div className="overview-chart-skeleton"><Skeleton width="100%" height={268} radius={14} /></div>}>
              <Chart
                data={summary.departments}
                onSelectDepartment={departments.length > 0 ? handleDepartmentBarClick : undefined}
              />
            </Suspense>
          ) : (
            <Empty title="暂无部门数据" description="新增部门后将在这里显示。" />
          )}
        </section>

        <AuditOverview
          counts={{ ...auditCounts, pending: auditCounts.pending ?? summary?.pending_audit_count ?? auditCounts.pending }}
          data={summary}
          loading={loading}
          retry={retryOverview}
          onAuditSelect={onAuditSelect}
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
            <button type="button" className="overview-link" onClick={retryOverview}>重试</button>
          </div>
        )}
        {recent.length ? (
          <div className="overview-projects">
            <div className="overview-projects-header" aria-hidden="true">
              <span>项目</span><span>所属部门</span><span>经费（万元）</span><span>审计状态</span><span />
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
                <Status status={project.closure?.audit_status || "pending"} />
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
