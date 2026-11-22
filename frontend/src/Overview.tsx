import { lazy, Suspense, useEffect, useState } from "react";
import { BadgeCheck, Banknote, ChevronRight, CircleCheck, ClipboardList, Clock3 } from "lucide-react";
import { api, auditLabel, money, type AuditStatus, type Dashboard, type Page, type Project } from "./api";
import { Empty, ErrorNotice, Status } from "./components/ui/primitives";
import "./overview.css";

const Chart = lazy(() => import("./Chart"));
const wholeNumber = new Intl.NumberFormat("zh-CN");
const auditColors = { pass: "#10B981", pending: "#F59E0B", fail: "#F43F5E" };
const auditOrder = ["pass", "pending", "fail"] as const;
const donutRadius = 53;
const ringWidth = 10;
const circumference = 2 * Math.PI * donutRadius;

type AuditCounts = Partial<Record<AuditStatus, number | null>>;

type OverviewProps = {
  data: Dashboard | null;
  loading: boolean;
  error: string;
  openProjects: () => void;
  openProject: (project: Project) => void;
  onAuditSelect: (status: AuditStatus) => void;
  revision: number;
};

function ratio(part: number, total: number) {
  return total > 0 ? Math.min(100, Math.max(0, part / total * 100)) : null;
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
    <span className="overview-progress" role="progressbar" aria-label={label}
      aria-valuenow={Number(value.toFixed(1))} aria-valuetext={description}>
      <span style={{ width: `${value}%` }} />
    </span>
  );
}

function AuditRing({ counts, total }: { counts: AuditCounts; total: number | null }) {
  const active = auditOrder.filter(status => (counts[status] ?? 0) > 0);
  let position = 0;

  return (
    <svg className="overview-donut-ring" viewBox="0 0 120 120" aria-hidden="true">
      {!total && <circle cx={60} cy={60} r={donutRadius} stroke="#F1F5F9" strokeWidth={ringWidth} />}
      {total ? active.map(status => {
        const length = (counts[status] ?? 0) / total * circumference;
        const start = position;
        position += length;
        const single = active.length === 1;
        // Trim the stroke and its rounded caps inside the segment's true share.
        const width = Math.min(ringWidth, length * .55);
        const gap = Math.min(4, length * .2);
        return (
          <circle key={status} cx={60} cy={60} r={donutRadius} stroke={auditColors[status]}
            strokeWidth={width} strokeLinecap="round" transform="rotate(-90 60 60)"
            strokeDasharray={single ? undefined : `${length - width - gap} ${circumference}`}
            strokeDashoffset={single ? undefined : -start - (width + gap) / 2} />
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
  const { pass, pending, fail } = counts;
  const total = typeof pass === "number" && typeof pending === "number" && typeof fail === "number"
    ? pass + pending + fail
    : null;
  const percentageTotal = total ?? data?.project_count ?? 0;
  const displayTotal = total ?? data?.project_count;
  const auditLoading = auditOrder.some(status => counts[status] === undefined);
  const auditFailed = auditOrder.some(status => counts[status] === null);

  return (
    <section className="surface overview-panel overview-audit">
      <div className="overview-panel-head">
        <h2>审计状态与结题概览</h2>
      </div>
      <div className="overview-audit-body" aria-busy={auditLoading}>
        <div className="overview-donut">
          <AuditRing counts={counts} total={total} />
          <div className="overview-donut-center">
            <strong>{displayTotal === undefined ? "—" : wholeNumber.format(displayTotal)}</strong>
            <span>项目总数</span>
          </div>
        </div>
        <ul className="overview-audit-statuses">
          {auditOrder.map(status => {
            const count = counts[status];
            return (
              <li key={status}>
                <button type="button" className="overview-audit-status" data-audit-status={status}
                  onClick={() => onAuditSelect(status)}>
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
          <span className="overview-closed-icon"><CircleCheck size={19} aria-hidden="true" /></span>
          <span>已结题 <strong>{data ? `${wholeNumber.format(data.closed_count)} 项` : "—"}</strong></span>
          <span className="overview-closed-rate">结题率 <strong>{data ? percentage(data.closed_count, data.project_count) : "—"}</strong></span>
        </div>
        <ProgressBar value={data ? ratio(data.closed_count, data.project_count) : null} label="项目结题进度" />
      </div>
    </section>
  );
}

export default function Overview({
  data, loading, error, openProjects, openProject, onAuditSelect, revision,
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
        setAuditCounts(value => ({ ...value, pending: pending.total }));
        setRecent(pending.items);
        if (pending.items.length < 5) {
          try {
            const latest = await api<Page>("/projects?sort=created_desc&page=1&page_size=5", options);
            if (request.signal.aborted) return;
            const seen = new Set(pending.items.map(project => project.project_no));
            setRecent([...pending.items, ...latest.items.filter(project => !seen.has(project.project_no))].slice(0, 5));
          } catch (err) {
            if (!request.signal.aborted) {
              setRecentError(`补充最近项目失败：${err instanceof Error ? err.message : "请重试"}`);
            }
          }
        }
      } catch (err) {
        if (!request.signal.aborted) {
          setAuditCounts(value => ({ ...value, pending: null }));
          setRecentError(err instanceof Error ? err.message : "加载失败，请重试");
        }
      } finally {
        if (!request.signal.aborted) setRecentLoading(false);
      }
    }

    async function loadAuditCount(status: "pass" | "fail") {
      try {
        const result = await api<Page>(`/projects?audit_status=${status}&page_size=1`, options);
        if (!request.signal.aborted) setAuditCounts(value => ({ ...value, [status]: result.total }));
      } catch {
        if (!request.signal.aborted) setAuditCounts(value => ({ ...value, [status]: null }));
      }
    }

    void loadRecent();
    void loadAuditCount("pass");
    void loadAuditCount("fail");
    return () => request.abort();
  }, [revision, retry]);

  const retryOverview = () => setRetry(value => value + 1);
  const summary = loading ? null : data;
  const count = summary?.project_count ?? 0;
  const departmentCount = summary?.departments.length ?? 0;
  const activeDepartments = summary?.departments.filter(item => item.project_count > 0).length ?? 0;
  const cards = [
    {
      title: "经费总额", unit: "万元", icon: Banknote, color: "hero",
      value: money(summary?.total_budget),
      note: summary && count > 0 && `均项 ${money(Number(summary.total_budget) / count)} 万`,
    },
    {
      title: "项目总数", unit: "项", icon: ClipboardList, color: "blue",
      value: wholeNumber.format(count),
      note: summary && `${activeDepartments} 个部门`,
      progress: ratio(activeDepartments, departmentCount), progressLabel: "参与项目的部门比例",
      progressDescription: `${activeDepartments} / ${departmentCount} 个部门参与`,
    },
    {
      title: "已结题项目", unit: "项", icon: BadgeCheck, color: "indigo",
      value: wholeNumber.format(summary?.closed_count ?? 0),
      note: summary && count > 0 && `结题率 ${percentage(summary.closed_count, count)}`,
      progress: ratio(summary?.closed_count ?? 0, count), progressLabel: "结题率",
    },
    {
      title: "待审计", unit: "项", icon: Clock3, color: "amber",
      value: wholeNumber.format(summary?.pending_audit_count ?? 0),
      note: summary && count > 0 && `待审 ${percentage(summary.pending_audit_count, count)}`,
      progress: ratio(summary?.pending_audit_count ?? 0, count), progressLabel: "待审计项目占比",
    },
  ];

  return (
    <div className="overview">
      <h1 className="overview-heading">科研总览</h1>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className="overview-kpis" aria-busy={loading}>
        {cards.map(card => (
          <article className={`overview-kpi surface overview-kpi-${card.color}`} key={card.title}>
            <span className="overview-kpi-icon"><card.icon size={23} strokeWidth={1.85} aria-hidden="true" /></span>
            <div className="overview-kpi-bottom">
              <div className="overview-kpi-main">
                <h2>{card.title}</h2>
                <div className="overview-kpi-value">
                  {summary ? card.value : "—"}<small>{card.unit}</small>
                </div>
              </div>
              {card.note && <span className="overview-kpi-note">{card.note}</span>}
            </div>
            {card.progressLabel && (
              <ProgressBar value={card.progress} label={card.progressLabel} description={card.progressDescription} />
            )}
          </article>
        ))}
      </div>

      <div className="overview-panels">
        <section className="surface overview-panel overview-comparison" aria-busy={loading}>
          <div className="overview-panel-head">
            <h2>各部门经费与项目分布</h2>
            <span className="overview-unit">单位：万元</span>
          </div>
          {loading ? <div className="overview-message" role="status">正在加载统计数据…</div>
            : !summary ? <div className="overview-message">暂无统计数据</div>
            : summary.departments.length ? (
              <Suspense fallback={<div className="overview-message" role="status">正在加载图表…</div>}>
                <Chart data={summary.departments} />
              </Suspense>
            ) : <Empty title="暂无部门数据" description="新增部门后将在这里显示。" />}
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
            查看全部台账 <ChevronRight size={15} strokeWidth={1.75} aria-hidden="true" />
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
            {recent.map(project => (
              <button className="overview-project-row" type="button" key={project.project_no} onClick={() => openProject(project)} aria-label={`查看${project.name}`}>
                <span className="overview-project-name"><strong>{project.name}</strong><small>{project.project_no}</small></span>
                <span className="overview-project-department">{project.department_name}</span>
                <span className="overview-project-budget">{money(project.budget)}<small> 万元</small></span>
                <Status status={project.closure?.audit_status || "pending"} />
                <ChevronRight className="overview-row-chevron" size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : recentLoading ? <div className="overview-message" role="status">正在加载项目…</div>
          : !recentError && <Empty title="暂无项目" description="新增项目后将在这里显示。" />}
      </section>
    </div>
  );
}
