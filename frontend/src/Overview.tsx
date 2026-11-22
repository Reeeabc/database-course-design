import { lazy, Suspense, useEffect, useState } from "react";
import { BadgeCheck, Banknote, ClipboardList, Clock3, ChevronRight } from "lucide-react";
import { api, money, type Dashboard, type Page, type Project } from "./api";
import { Status, ErrorNotice, Empty } from "./components/ui/primitives";
import "./overview.css";

const Chart = lazy(() => import("./Chart"));

type OverviewProps = {
  data: Dashboard | null;
  loading: boolean;
  error: string;
  openProjects: () => void;
  openProject: (project: Project) => void;
  revision: number;
};

function percentage(part: number, total: number) {
  return total > 0 ? `${(part / total * 100).toFixed(1)}%` : "—";
}

export default function Overview({
  data, loading, error, openProjects, openProject, revision,
}: OverviewProps) {
  const [recent, setRecent] = useState<Project[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    async function loadProjects() {
      setRecentLoading(true);
      setRecentError("");
      setRecent([]);
      try {
        const pending = await api<Page>(
          "/projects?audit_status=pending&sort=created_desc&page=1&page_size=5",
        );
        let projects = pending.items;
        if (current) setRecent(projects);
        if (projects.length < 5) {
          try {
            const latest = await api<Page>("/projects?sort=created_desc&page=1&page_size=5");
            const seen = new Set(projects.map((project) => project.project_no));
            projects = [...projects, ...latest.items.filter((project) => !seen.has(project.project_no))].slice(0, 5);
          } catch (err) {
            if (current) setRecentError(`补充最近项目失败：${err instanceof Error ? err.message : "请重试"}`);
          }
        }
        if (current) setRecent(projects);
      } catch (err) {
        if (current) setRecentError(err instanceof Error ? err.message : "加载失败，请重试");
      } finally {
        if (current) setRecentLoading(false);
      }
    }
    void loadProjects();
    return () => { current = false; };
  }, [revision, retry]);

  const count = data?.project_count ?? 0;
  const budget = Number(data?.total_budget ?? 0);
  const cards = [
    { title: "项目总数", value: String(count), unit: "项", icon: ClipboardList,
      note: data ? `${data.departments.filter(item => item.project_count > 0).length} 个部门参与` : "" },
    { title: "经费总额", value: money(data?.total_budget), unit: "万元", icon: Banknote,
      note: count ? `平均 ${money(budget / count)} 万元 / 项` : "暂无项目" },
    { title: "已结题项目", value: String(data?.closed_count ?? 0), unit: "项", icon: BadgeCheck,
      note: `占项目总数 ${percentage(data?.closed_count ?? 0, count)}` },
    { title: "待审计", value: String(data?.pending_audit_count ?? 0), unit: "项", icon: Clock3,
      note: `占项目总数 ${percentage(data?.pending_audit_count ?? 0, count)}` },
  ];
  const ranking = [...(data?.departments ?? [])].sort(
    (a, b) => Number(b.total_budget) - Number(a.total_budget),
  );

  return (
    <div className="overview">
      <div className="overview-heading">
        <h1>科研总览</h1>
      </div>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <div className="overview-kpis">
        {cards.map((card) => (
          <article className="overview-kpi surface" key={card.title}>
            <div className="overview-kpi-top">
              <span>{card.title}</span>
              <span className="overview-kpi-icon"><card.icon size={17} strokeWidth={1.75} aria-hidden="true" /></span>
            </div>
            <div className="overview-kpi-value">
              {loading || !data ? "—" : card.value}<small>{card.unit}</small>
            </div>
            <p>{loading || !data ? "等待数据" : card.note}</p>
          </article>
        ))}
      </div>

      <div className="overview-panels">
        <section className="surface overview-panel overview-comparison">
          <div className="overview-panel-head">
            <div><h2>部门项目与经费</h2><p>各部门占全部项目及经费的比例</p></div>
          </div>
          <div className="overview-legend" aria-label="图例">
            <span><i className="overview-legend-budget" />经费占比</span>
            <span><i className="overview-legend-projects" />项目占比</span>
          </div>
          {loading ? <div className="overview-message">正在加载统计数据…</div>
            : !data ? <div className="overview-message">暂无统计数据</div>
            : data.departments.length ? (
              <Suspense fallback={<div className="overview-message">正在加载图表…</div>}>
                <Chart data={data.departments} />
              </Suspense>
            ) : <Empty title="暂无部门数据" description="添加部门和项目后显示统计。" />}
        </section>
        <section className="surface overview-panel overview-ranking">
          <div className="overview-panel-head">
            <div><h2>部门经费排名</h2><p>按项目经费总额排序</p></div>
            <span className="overview-unit">单位：万元</span>
          </div>
          {loading ? <div className="overview-message">正在加载统计数据…</div>
            : !data ? <div className="overview-message">暂无统计数据</div>
            : ranking.length ? <div className="overview-rank-list">
              {ranking.map((department) => {
                const share = budget ? Number(department.total_budget) / budget * 100 : 0;
                return <div className="overview-rank" key={department.name}>
                  <div className="overview-rank-line">
                    <strong>{department.name}</strong><span>{money(department.total_budget)}</span>
                  </div>
                  <div className="overview-rank-bar" role="progressbar" aria-label={`${department.name}经费占比`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(share.toFixed(1))}><span style={{ width: `${Math.min(100, share)}%` }} /></div>
                  <div className="overview-rank-meta"><span>{department.project_count} 个项目</span><span>{share.toFixed(1)}%</span></div>
                </div>;
              })}
            </div> : <Empty title="暂无部门数据" description="添加部门和项目后显示统计。" />}
        </section>
      </div>

      <section className="surface overview-recent">
        <div className="overview-panel-head overview-recent-head">
          <div><h2>待审及最近项目</h2><p>优先展示待审项目，最多显示 5 项</p></div>
          <button type="button" className="overview-link" onClick={openProjects}>查看全部台账 <ChevronRight size={16} strokeWidth={1.75} /></button>
        </div>
        {recentError && <div className="overview-recent-error"><ErrorNotice>{recentError}</ErrorNotice><button type="button" className="overview-link" onClick={() => setRetry(value => value + 1)}>重试</button></div>}
        {recentLoading ? <div className="overview-message">正在加载项目…</div>
          : recentError && !recent.length ? null
          : recent.length ? <div className="overview-projects">
            <div className="overview-projects-header" aria-hidden="true"><span>项目</span><span>所属部门</span><span>经费（万元）</span><span>审计状态</span><span /></div>
            {recent.map((project) => (
              <button className="overview-project-row" type="button" key={project.project_no} onClick={() => openProject(project)} aria-label={`查看${project.name}`}>
                <span className="overview-project-name"><strong>{project.name}</strong><small>{project.project_no}</small></span>
                <span className="overview-project-department">{project.department_name}</span>
                <span className="overview-project-budget">{money(project.budget)}<small> 万元</small></span>
                <Status status={project.closure?.audit_status || "pending"} />
                <ChevronRight className="overview-row-chevron" size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            ))}
          </div> : <Empty title="暂无项目" description="新增项目后将在这里显示。" />}
      </section>
    </div>
  );
}
