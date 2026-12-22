import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Link, Navigate, matchRoutes, useLocation, useNavigate } from "react-router";
import * as Dialog from "./components/ui/dialog";
import { DatePicker } from "./components/ui/DatePicker";
import { Badge, Button, Card, Empty, ErrorNotice, Field, Input, Select, Status, TableSkeleton } from "./components/ui/primitives";
import { SegmentedControl, type SegmentedOption } from "./components/ui/SegmentedControl";
import { ToastViewport, useToasts, type ToastTone } from "./components/ui/Toast";
import Overview from "./Overview";
import ProjectSearch from "./ProjectSearch";
import { DepartmentCards, type DepartmentRow } from "./WorkspaceInsights";
import { downloadCsv } from "./utils/exportCsv";
import {
  ArrowDownUp,
  ArrowUpRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Download,
  ExternalLink,
  FlaskConical,
  LayoutDashboard,
  LayoutGrid,
  List,
  LogOut,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  auditLabel,
  fetchAllProjects,
  isClosedProject,
  money,
  send,
  type AuditStatus,
  type Closure,
  type Dashboard,
  type Department,
  type History,
  type Page,
  type Project,
  type Researcher,
  type User,
} from "./api";



const screenPaths = {
  overview: "/",
  projects: "/projects",
  departments: "/departments",
  researchers: "/researchers",
} as const;
type Screen = keyof typeof screenPaths;
const screenRoutes = (Object.keys(screenPaths) as Screen[]).map((screen) => ({
  path: screenPaths[screen],
  screen,
}));

type ProjectDraft = {
  name: string;
  department_id: string;
  leader_id: string;
  start_date: string;
  end_date: string;
  main_member_count: string;
  commissioning_org: string;
  project_type: string;
  level: string;
  discipline: string;
  contract_url: string;
  budget: string;
};
type ClosureDraft = {
  actual_end_date: string;
  completion_summary: string;
  audit_status: AuditStatus;
  report_url: string;
  grade: string;
  evaluation: string;
};
const emptyProject: ProjectDraft = {
  name: "",
  department_id: "",
  leader_id: "",
  start_date: "",
  end_date: "",
  main_member_count: "",
  commissioning_org: "",
  project_type: "纵向",
  level: "校级",
  discipline: "",
  contract_url: "",
  budget: "",
};
const emptyClosure: ClosureDraft = {
  actual_end_date: "",
  completion_summary: "",
  audit_status: "pending",
  report_url: "",
  grade: "",
  evaluation: "",
};
const levels = ["国家级", "省部级", "市级", "校级"];
const emptyPage: Page = { items: [], total: 0, page: 1, page_size: 10 };
const detailValue = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === "" ? <span className="empty-value">—</span> : value;
const inputDate = (value: string | null | undefined) =>
  value ? value.slice(0, 10) : "";
const displayDate = (value: string | null | undefined) =>
  detailValue(value ? value.slice(0, 10).replaceAll("-", ".") : null);
const auditTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "请求失败，请稍后重试";

function DialogFrame({
  title,
  subtitle,
  onClose,
  children,
  drawer = false,
  drawerSummary,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  drawer?: boolean;
  drawerSummary?: ReactNode;
  wide?: boolean;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className={drawer ? "drawer-overlay" : "overlay"} />
        <Dialog.Content
          className={drawer ? "drawer" : `modal ${wide ? "modal-wide" : ""}`}
          onCloseAutoFocus={() => {
            if (!open) onClose();
          }}
          {...(!subtitle ? { "aria-describedby": undefined } : {})}
        >
          <header className={drawer ? "drawer-header" : undefined}>
            <div className={drawer ? "drawer-top" : "modal-head"}>
              <div>
                <Dialog.Title asChild>
                  <h2>{title}</h2>
                </Dialog.Title>
                {subtitle && (
                  <Dialog.Description asChild>
                    <p>{subtitle}</p>
                  </Dialog.Description>
                )}
              </div>
              <Dialog.Close asChild>
                <button
                  className="icon-button dialog-close"
                  aria-label={drawer ? "关闭详情" : "关闭"}
                >
                  <X size={18} strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            {drawerSummary}
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Modal({
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <DialogFrame
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      wide={wide}
    >
      {children}
    </DialogFrame>
  );
}
function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(
        await api<User>("/auth/login", send("POST", { username, password })),
      );
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <section className="login-form-panel" aria-labelledby="login-title">
        <div className="login-card">
          <div className="login-brand-row">
            <div className="login-brand-halo" aria-hidden="true">
              <div className="brand-mark">
                <FlaskConical size={22} strokeWidth={1.85} />
              </div>
            </div>
            <h1 id="login-title">科研项目管理系统</h1>
            <p className="login-subtitle">项目台账 · 结题管理 · 经费审计</p>
          </div>
          <form className="login-form" onSubmit={submit}>
            <Field label="用户名">
              <Input
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="请输入用户名"
                required
              />
            </Field>
            <Field label="密码">
              <Input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入密码"
                required
              />
            </Field>
            {error && <ErrorNotice>{error}</ErrorNotice>}
            <Button disabled={busy} className="login-submit">
              {busy ? "正在登录…" : "登录工作台"}
            </Button>
          </form>
          <div className="login-form-foot">
            <CircleHelp size={14} strokeWidth={1.75} aria-hidden="true" />
            如需账号或权限调整，请联系系统管理员
          </div>
        </div>
      </section>
    </main>
  );
}

const col = createColumnHelper<Project>();
function ProjectTable({
  projects,
  open,
  highlightedNo,
}: {
  projects: Project[];
  open: (project: Project) => void;
  highlightedNo?: string | null;
}) {
  const columns = useMemo(
    () => [
      col.accessor("name", {
        header: "项目名称",
        cell: (info) => (
          <button
            className="project-link"
            type="button"
            aria-label={`查看${info.getValue()}`}
            onClick={(event) => {
              event.stopPropagation();
              open(info.row.original);
            }}
          >
            <strong>{info.getValue()}</strong>
            <span className="project-id">{info.row.original.project_no}</span>
          </button>
        ),
      }),
      col.accessor("department_name", {
        header: "所属部门",
        cell: (info) => <span>{detailValue(info.getValue())}</span>,
      }),
      col.accessor("leader_name", {
        header: "负责人",
        cell: (info) => (
          <span className="leader">
            <span className="avatar-small">{info.getValue()?.slice(0, 1)}</span>
            {detailValue(info.getValue())}
          </span>
        ),
      }),
      col.accessor("level", {
        header: "项目级别",
        cell: (info) => <Badge>{info.getValue()}</Badge>,
      }),
      col.accessor("budget", {
        header: "经费（万元）",
        cell: (info) => (
          <span className="table-number">{money(info.getValue())}</span>
        ),
      }),
      col.display({
        id: "closure_state",
        header: "结题状态",
        cell: (info) => {
          const closed = isClosedProject(info.row.original);
          const dateStr = info.row.original.closure?.actual_end_date;
          return (
            <span className="closure-cell">
              <span className={`closure-badge ${closed ? "closure-badge-closed" : "closure-badge-open"}`}>
                {closed ? "已结题" : "进行中"}
              </span>
              {closed && dateStr && (
                <small className="closure-date">{dateStr.slice(0, 10).replaceAll("-", ".")}</small>
              )}
            </span>
          );
        },
      }),
      col.accessor("closure", {
        header: "审计状态",
        cell: (info) => (
          <Status status={info.getValue()?.audit_status || "pending"} />
        ),
      }),
      col.display({
        id: "action",
        header: "",
        cell: () => (
          <span className="table-action" aria-hidden="true">
            <ChevronRight size={16} strokeWidth={1.75} />
          </span>
        ),
      }),
    ],
    [open],
  );
  const table = useReactTable({
    data: projects,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });
  return (
    <>
      <div className="table-scroll project-table-desktop">
        <table>
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col" className={header.column.id === "budget" ? "table-budget" : undefined}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                className={row.original.project_no === highlightedNo ? "row-highlight" : undefined}
                onClick={() => open(row.original)}
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className={cell.column.id === "budget" ? "table-budget" : undefined}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="project-list-mobile">
        {projects.map((project) => (
          <button
            type="button"
            className={`project-mobile-card ${project.project_no === highlightedNo ? "row-highlight" : ""}`}
            key={project.project_no}
            onClick={() => open(project)}
            aria-label={`查看${project.name}`}
          >
            <span className="project-mobile-heading">
              <strong>{project.name}</strong>
              <ChevronRight size={17} aria-hidden="true" strokeWidth={1.75} />
            </span>
            <span className="project-mobile-number">{project.project_no}</span>
            <span className="project-mobile-meta">
              <span>{project.department_name}</span>
              <span>{money(project.budget)} 万元</span>
              <span className={`closure-badge ${isClosedProject(project) ? "closure-badge-closed" : "closure-badge-open"}`}>
                {isClosedProject(project) ? "已结题" : "进行中"}
              </span>
              <Status status={project.closure?.audit_status || "pending"} />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

function ProjectForm({
  project,
  departments,
  researchers,
  onClose,
  onSaved,
}: {
  project: Project | null;
  departments: Department[];
  researchers: Researcher[];
  onClose: () => void;
  onSaved: (project: Project) => void;
}) {
  const [draft, setDraft] = useState<ProjectDraft>(() =>
    project
      ? {
          name: project.name,
          department_id: String(project.department_id),
          leader_id: String(project.leader_id),
          start_date: inputDate(project.start_date),
          end_date: inputDate(project.end_date),
          main_member_count:
            project.main_member_count === null
              ? ""
              : String(project.main_member_count),
          commissioning_org: project.commissioning_org || "",
          project_type: project.project_type,
          level: project.level,
          discipline: project.discipline || "",
          contract_url: project.contract_url || "",
          budget: String(project.budget),
        }
      : emptyProject,
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const update = (key: keyof ProjectDraft, value: string) =>
    setDraft((previous) => ({ ...previous, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = {
        ...draft,
        department_id: Number(draft.department_id),
        leader_id: Number(draft.leader_id),
        main_member_count: Number(draft.main_member_count),
        start_date: draft.start_date,
        end_date: draft.end_date || null,
      };
      const saved = await api<Project>(
        project
          ? `/projects/${encodeURIComponent(project.project_no)}`
          : "/projects",
        send(project ? "PATCH" : "POST", body),
      );
      onSaved(saved);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={project ? "编辑项目信息" : "新建科研项目"}
      subtitle="填写项目基本信息，带 * 为必填项。"
      onClose={onClose}
      wide
    >
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="form-section-title">基本信息</div>
          <div className="form-grid">
            <Field label="项目名称 *" wide>
              <Input
                required
                maxLength={60}
                value={draft.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder="请输入项目名称"
              />
            </Field>
            <Field label="所属部门 *">
              <Select
                required
                value={draft.department_id}
                onChange={(e) => update("department_id", e.target.value)}
              >
                <option value="">请选择部门</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="项目负责人 *">
              <Select
                required
                value={draft.leader_id}
                onChange={(e) => update("leader_id", e.target.value)}
              >
                <option value="">请选择负责人</option>
                {researchers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}（{r.employee_no} ·{" "}
                    {departments.find((d) => d.id === r.department_id)?.name ||
                      "未设置部门"}
                    ）
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="项目类型 *">
              <Select
                value={draft.project_type}
                onChange={(e) => update("project_type", e.target.value)}
              >
                <option>纵向</option>
                <option>横向</option>
              </Select>
            </Field>
            <Field label="项目级别 *">
              <Select
                value={draft.level}
                onChange={(e) => update("level", e.target.value)}
              >
                {levels.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
            <Field label="学科领域">
              <Input
                maxLength={20}
                value={draft.discipline}
                onChange={(e) => update("discipline", e.target.value)}
                placeholder="如：管理科学与工程"
              />
            </Field>
            <Field label="主要承担人数 *">
              <Input
                type="number"
                min="1"
                step="1"
                required
                value={draft.main_member_count}
                onChange={(e) => update("main_member_count", e.target.value)}
                placeholder="请输入人数"
              />
            </Field>
            <Field label="项目开始日期 *">
              <DatePicker
                required
                ariaLabel="项目开始日期"
                placeholder="选择开始日期"
                value={draft.start_date}
                onChange={(val) => update("start_date", val)}
              />
            </Field>
            <Field label="计划结束日期">
              <DatePicker
                ariaLabel="计划结束日期"
                placeholder="选择计划结束日期"
                value={draft.end_date}
                onChange={(val) => update("end_date", val)}
              />
            </Field>
          </div>
          <div className="form-section-title section-spaced">
            项目经费与合同
          </div>
          <div className="form-grid">
            <Field label="项目委托单位">
              <Input
                maxLength={60}
                value={draft.commissioning_org}
                onChange={(e) => update("commissioning_org", e.target.value)}
                placeholder="请输入委托单位"
              />
            </Field>
            <Field label="经费总额（万元） *">
              <Input
                type="number"
                min="0"
                step="0.01"
                required
                value={draft.budget}
                onChange={(e) => update("budget", e.target.value)}
                placeholder="0.00"
              />
            </Field>
            <Field label="项目合同链接" wide>
              <Input
                type="url"
                maxLength={100}
                value={draft.contract_url}
                onChange={(e) => update("contract_url", e.target.value)}
                placeholder="https://"
              />
            </Field>
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <div className="modal-actions">
          <Dialog.Close asChild>
            <Button type="button" variant="secondary">取消</Button>
          </Dialog.Close>
          <Button disabled={busy}>{busy ? "保存中…" : "保存项目"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function ClosureForm({
  project,
  onClose,
  onSaved,
}: {
  project: Project;
  onClose: () => void;
  onSaved: (project: Project) => void;
}) {
  const [draft, setDraft] = useState<ClosureDraft>(() =>
    project.closure
      ? {
          actual_end_date: inputDate(project.closure.actual_end_date),
          completion_summary: project.closure.completion_summary || "",
          audit_status: project.closure.audit_status,
          report_url: project.closure.report_url || "",
          grade: project.closure.grade || "",
          evaluation: project.closure.evaluation || "",
        }
      : emptyClosure,
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const update = (key: keyof ClosureDraft, value: string) =>
    setDraft((previous) => ({ ...previous, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = {
        ...draft,
        actual_end_date: draft.actual_end_date || null,
        grade: draft.grade || null,
      };
      onSaved(
        await api<Project>(
          `/projects/${encodeURIComponent(project.project_no)}/closure`,
          send("PUT", body),
        ),
      );
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="结题与审计" subtitle={project.name} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="form-grid">
            <Field label="实际结束日期">
              <DatePicker
                ariaLabel="实际结束日期"
                placeholder="选择实际结束日期"
                value={draft.actual_end_date}
                onChange={(val) => update("actual_end_date", val)}
              />
            </Field>
            <Field label="经费审计">
              <Select
                value={draft.audit_status}
                onChange={(e) => update("audit_status", e.target.value)}
              >
                <option value="pending">待审计</option>
                <option value="pass">已通过</option>
                <option value="fail">未通过</option>
              </Select>
            </Field>
            <Field label="结题评价">
              <Select
                value={draft.grade}
                onChange={(e) => update("grade", e.target.value)}
              >
                <option value="">暂未评价</option>
                {["优", "良", "中", "差"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
            <Field label="结题报告链接">
              <Input
                type="url"
                maxLength={50}
                value={draft.report_url}
                onChange={(e) => update("report_url", e.target.value)}
                placeholder="https://"
              />
            </Field>
            <Field label="任务完成情况" wide>
              <textarea
                rows={3}
                value={draft.completion_summary}
                onChange={(e) => update("completion_summary", e.target.value)}
                placeholder="记录项目任务完成情况"
              />
            </Field>
            <Field label="评价内容" wide>
              <textarea
                rows={3}
                value={draft.evaluation}
                onChange={(e) => update("evaluation", e.target.value)}
                placeholder="填写项目结题评价"
              />
            </Field>
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <div className="modal-actions">
          <Dialog.Close asChild>
            <Button type="button" variant="secondary">取消</Button>
          </Dialog.Close>
          <Button disabled={busy}>{busy ? "保存中…" : "保存结题信息"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function Detail({
  project,
  admin,
  onClose,
  onEdit,
  onClosure,
}: {
  project: Project;
  admin: boolean;
  onClose: () => void;
  onEdit: () => void;
  onClosure: () => void;
}) {
  const [history, setHistory] = useState<History[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    api<History[]>(
      `/projects/${encodeURIComponent(project.project_no)}/audit-history`,
    )
      .then((value) => {
        if (current) {
          setHistory(value);
          setError("");
        }
      })
      .catch((e) => {
        if (current) setError(messageOf(e));
      });
    return () => {
      current = false;
    };
  }, [project.project_no, project.closure?.audit_status]);
  const closure = project.closure;
  return (
    <DialogFrame
      title="项目详情"
      onClose={onClose}
      drawer
      drawerSummary={
        <div className="drawer-summary">
          <div className="detail-type">
            <Badge>{project.level}</Badge>
            <Badge>{project.project_type}</Badge>
          </div>
          <h3>{project.name}</h3>
          <div className="detail-id">项目编号 <strong>{project.project_no}</strong></div>
          <div className="detail-highlight">
            <div>
              <span>项目经费</span>
              <strong>{money(project.budget)} <small>万元</small></strong>
            </div>
            <div>
              <span>经费审计</span>
              <Status status={closure?.audit_status || "pending"} />
            </div>
          </div>
        </div>
      }
    >
      <div className="drawer-scroll">
        <div className="detail-section">
          <div className="detail-section-head">
            <h4>基本信息</h4>
            {admin && (
              <button onClick={onEdit}>
                <Pencil size={14} strokeWidth={1.75} /> 编辑
              </button>
            )}
          </div>
          <dl className="detail-grid">
            <div>
              <dt>所属部门</dt>
              <dd>{detailValue(project.department_name)}</dd>
            </div>
            <div>
              <dt>项目负责人</dt>
              <dd>{detailValue(project.leader_name)}</dd>
            </div>
            <div>
              <dt>学科领域</dt>
              <dd>{detailValue(project.discipline)}</dd>
            </div>
            <div>
              <dt>主要承担人数</dt>
              <dd>
                {detailValue(project.main_member_count === null ? null : `${project.main_member_count} 人`)}
              </dd>
            </div>
            <div>
              <dt>开始日期</dt>
              <dd>{displayDate(project.start_date)}</dd>
            </div>
            <div>
              <dt>计划结束日期</dt>
              <dd>{displayDate(project.end_date)}</dd>
            </div>
            <div className="detail-full">
              <dt>项目委托单位</dt>
              <dd>{detailValue(project.commissioning_org)}</dd>
            </div>
            <div className="detail-full">
              <dt>项目合同</dt>
              <dd>
                {project.contract_url ? (
                  <a
                    href={project.contract_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    查看合同 <ExternalLink size={13} strokeWidth={1.75} />
                  </a>
                ) : (
                  detailValue(null)
                )}
              </dd>
            </div>
          </dl>
        </div>
        <div className="detail-section">
          <div className="detail-section-head">
            <h4>结题与审计</h4>
            {admin && (
              <button onClick={onClosure}>
                <Pencil size={14} strokeWidth={1.75} /> {closure ? "编辑" : "填写"}
              </button>
            )}
          </div>
          {closure ? (
            <dl className="detail-grid">
              <div>
                <dt>实际结束日期</dt>
                <dd>{displayDate(closure.actual_end_date)}</dd>
              </div>
              <div>
                <dt>结题评价</dt>
                <dd>{detailValue(closure.grade)}</dd>
              </div>
              <div className="detail-full">
                <dt>任务完成情况</dt>
                <dd className="multiline">
                  {detailValue(closure.completion_summary)}
                </dd>
              </div>
              <div className="detail-full">
                <dt>评价内容</dt>
                <dd className="multiline">{detailValue(closure.evaluation)}</dd>
              </div>
              <div className="detail-full">
                <dt>结题报告</dt>
                <dd>
                  {closure.report_url ? (
                    <a
                      href={closure.report_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      查看报告 <ExternalLink size={13} strokeWidth={1.75} />
                    </a>
                  ) : (
                    detailValue(null)
                  )}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="detail-empty">尚未录入结题信息</div>
          )}
        </div>
        <div className="detail-section">
          <div className="detail-section-head">
            <h4>审计记录</h4>
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
          {history.length ? (
            <ol className="timeline">
              {history.map((item) => (
                <li key={item.id} className="timeline-item">
                  <span className="timeline-dot" aria-hidden="true" />
                  <div className="timeline-transition">
                    {item.old_status && <>
                      <Status status={item.old_status} />
                      <span className="timeline-arrow">→</span>
                    </>}
                    <Status status={item.new_status} />
                  </div>
                  <time dateTime={item.changed_at}>{auditTime.format(new Date(item.changed_at))}</time>
                </li>
              ))}
            </ol>
          ) : (
            <div className="detail-empty">暂无审计记录</div>
          )}
        </div>
      </div>
    </DialogFrame>
  );
}

function PaginationBar({
  total,
  page,
  pageSize,
  pageSizeOptions = [10, 20, 50],
  onPageChange,
  onPageSizeChange,
}: {
  total: number;
  page: number;
  pageSize: number;
  pageSizeOptions?: number[];
  onPageChange: (next: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pages: number[] = [];
  const start = Math.max(1, Math.min(page - 2, totalPages - 4));
  const end = Math.min(totalPages, start + 4);
  for (let p = start; p <= end; p++) pages.push(p);

  return (
    <div className="pagination">
      <div className="pagination-meta">
        <span>
          共 <strong>{total}</strong> 项 · 第 {page} / {totalPages} 页
        </span>
        <Select
          aria-label="每页显示条数"
          className="pagination-size"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
        >
          {pageSizeOptions.map((size) => (
            <option key={size} value={size}>
              {size} 条/页
            </option>
          ))}
        </Select>
      </div>
      <div className="pagination-nav">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="上一页"
        >
          <ChevronLeft size={16} strokeWidth={1.8} />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            className={p === page ? "pagination-current" : undefined}
            aria-current={p === page ? "page" : undefined}
            onClick={() => onPageChange(p)}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="下一页"
        >
          <ChevronRight size={16} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}

const researcherTitles = ["全部", "教授", "副教授", "讲师"] as const;
const researcherTitleOptions: SegmentedOption<(typeof researcherTitles)[number]>[] = researcherTitles.map(
  (title) => ({ value: title, label: title }),
);
const researcherTitleStyles = new Map([
  ["教授", "professor"],
  ["副教授", "associate"],
  ["讲师", "lecturer"],
]);

type AuditFilter = "" | AuditStatus;
const auditFilterOptions: SegmentedOption<AuditFilter>[] = [
  { value: "", label: "全部" },
  { value: "pending", label: "待审计", dotColor: "#F59E0B" },
  { value: "pass", label: "已通过", dotColor: "#10B981" },
  { value: "fail", label: "未通过", dotColor: "#F43F5E" },
];

type DeptViewMode = "cards" | "table";
const deptViewOptions: SegmentedOption<DeptViewMode>[] = [
  { value: "cards", label: "卡片", icon: <LayoutGrid size={14} strokeWidth={1.85} aria-hidden="true" /> },
  { value: "table", label: "列表", icon: <List size={14} strokeWidth={1.85} aria-hidden="true" /> },
];

function Directory({
  kind,
  departments,
  researchers,
  allProjects,
  dashboard,
  admin,
  reload,
  notify,
  onViewDepartmentProjects,
  onViewLeaderProjects,
}: {
  kind: "departments" | "researchers";
  departments: Department[];
  researchers: Researcher[];
  allProjects: Project[];
  dashboard: Dashboard | null;
  admin: boolean;
  reload: () => void;
  notify: (message: string, tone?: ToastTone) => void;
  onViewDepartmentProjects?: (departmentId: string) => void;
  onViewLeaderProjects?: (leaderId: string) => void;
}) {
  const isDepartment = kind === "departments";
  const [queries, setQueries] = useState({ departments: "", researchers: "" });
  const [deptSort, setDeptSort] = useState<"budget_desc" | "projects_desc" | "name_asc">("budget_desc");
  const [deptView, setDeptView] = useState<DeptViewMode>("cards");
  const [deptPage, setDeptPage] = useState(1);
  const [deptPageSize, setDeptPageSize] = useState(12);
  const [researcherDepartment, setResearcherDepartment] = useState("");
  const [researcherTitle, setResearcherTitle] = useState<(typeof researcherTitles)[number]>("全部");
  const [researcherSort, setResearcherSort] = useState<"default" | "projects_desc" | "budget_desc">("default");
  const [researcherPage, setResearcherPage] = useState(1);
  const [researcherPageSize, setResearcherPageSize] = useState(10);

  const query = queries[kind].trim().toLowerCase();
  const departmentNames = useMemo(
    () => new Map(departments.map((item) => [item.id, item.name])),
    [departments],
  );
  const matches = (...fields: (string | null | undefined)[]) =>
    !query || fields.some((field) => field?.toLowerCase().includes(query));

  const departmentRows: DepartmentRow[] = useMemo(() => {
    const stats = new Map(dashboard?.departments.map((d) => [d.name, d]));
    const totalBudget = Number(dashboard?.total_budget ?? 0);
    const list = departments
      .filter((item) => matches(item.name, item.code, item.office, item.description))
      .map((department) => {
        const stat = stats.get(department.name);
        const budget = stat ? Number(stat.total_budget) : 0;
        const count = stat?.project_count ?? 0;
        const share = totalBudget > 0 ? (budget / totalBudget) * 100 : 0;
        return { department, projectCount: count, totalBudget: budget, share };
      });
    return [...list].sort((a, b) => {
      if (deptSort === "budget_desc") {
        return b.totalBudget - a.totalBudget || a.department.name.localeCompare(b.department.name, "zh-CN");
      }
      if (deptSort === "projects_desc") {
        return b.projectCount - a.projectCount || b.totalBudget - a.totalBudget;
      }
      return a.department.name.localeCompare(b.department.name, "zh-CN");
    });
  }, [departments, dashboard, query, deptSort]);

  const researcherMetrics = useMemo(() => {
    const map = new Map<number, { count: number; budget: number }>();
    for (const p of allProjects) {
      const current = map.get(p.leader_id) ?? { count: 0, budget: 0 };
      current.count += 1;
      current.budget += Number(p.budget || 0);
      map.set(p.leader_id, current);
    }
    return map;
  }, [allProjects]);

  const researcherRows = useMemo(() => {
    const filtered = researchers
      .filter(
        (item) =>
          (!researcherDepartment || String(item.department_id) === researcherDepartment) &&
          (researcherTitle === "全部" || item.title?.trim() === researcherTitle) &&
          matches(item.name, item.employee_no, item.title, departmentNames.get(item.department_id)),
      )
      .map((researcher) => {
        const stat = researcherMetrics.get(researcher.id) ?? { count: 0, budget: 0 };
        return { researcher, projectCount: stat.count, totalBudget: stat.budget };
      });
    if (researcherSort === "projects_desc") {
      return [...filtered].sort((a, b) => b.projectCount - a.projectCount || b.totalBudget - a.totalBudget);
    }
    if (researcherSort === "budget_desc") {
      return [...filtered].sort((a, b) => b.totalBudget - a.totalBudget || b.projectCount - a.projectCount);
    }
    return filtered;
  }, [researchers, researcherDepartment, researcherTitle, query, departmentNames, researcherMetrics, researcherSort]);

  const visibleCount = isDepartment ? departmentRows.length : researcherRows.length;
  const hasFilter = query || (!isDepartment && (researcherDepartment || researcherTitle !== "全部"));

  const safeDeptPage = Math.min(deptPage, Math.max(1, Math.ceil(departmentRows.length / deptPageSize)));
  const pagedDepartments = departmentRows.slice(
    (safeDeptPage - 1) * deptPageSize,
    safeDeptPage * deptPageSize,
  );

  const safeResearcherPage = Math.min(
    researcherPage,
    Math.max(1, Math.ceil(researcherRows.length / researcherPageSize)),
  );
  const pagedResearchers = researcherRows.slice(
    (safeResearcherPage - 1) * researcherPageSize,
    safeResearcherPage * researcherPageSize,
  );

  const [editing, setEditing] = useState<
    Department | Researcher | "new" | null
  >(null);
  const [form, setForm] = useState({
    name: "",
    code: "",
    office: "",
    description: "",
    employee_no: "",
    department_id: "",
    title: "",
  });
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  function start(item: Department | Researcher | "new") {
    setError("");
    setEditing(item);
    if (item === "new")
      setForm({
        name: "",
        code: "",
        office: "",
        description: "",
        employee_no: "",
        department_id: "",
        title: "",
      });
    else if ("code" in item)
      setForm({
        name: item.name,
        code: item.code,
        office: item.office || "",
        description: item.description || "",
        employee_no: "",
        department_id: "",
        title: "",
      });
    else
      setForm({
        name: item.name,
        code: "",
        office: "",
        description: "",
        employee_no: item.employee_no,
        department_id: String(item.department_id),
        title: item.title || "",
      });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = isDepartment
      ? {
          name: form.name,
          code: form.code,
          office: form.office,
          description: form.description,
        }
      : {
          name: form.name,
          employee_no: form.employee_no,
          department_id: Number(form.department_id),
          title: form.title,
        };
    try {
      const isNew = editing === "new";
      await api(
        `/${kind}${isNew ? "" : `/${editing?.id}`}`,
        send(isNew ? "POST" : "PATCH", body),
      );
      setEditing(null);
      notify(
        `${isNew ? "已新增" : "已更新"}${isDepartment ? "部门" : "科研人员"}「${form.name.trim()}」`,
        "success",
      );
      reload();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  const update = (key: keyof typeof form, value: string) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  function exportDirectoryCsv() {
    if (isDepartment) {
      downloadCsv(
        "部门统计台账.csv",
        ["部门名称", "部门编号", "办公地点", "项目数", "经费总额（万元）", "经费占比", "备注"],
        departmentRows.map(({ department, projectCount, totalBudget, share }) => [
          department.name,
          department.code,
          department.office || "",
          projectCount,
          totalBudget.toFixed(2),
          `${share.toFixed(1)}%`,
          department.description || "",
        ]),
      );
      notify(`已导出 ${departmentRows.length} 条部门数据`, "info");
    } else {
      downloadCsv(
        "科研人员业绩表.csv",
        ["姓名", "工号", "所属部门", "职称", "主持项目数", "累计经费（万元）"],
        researcherRows.map(({ researcher, projectCount, totalBudget }) => [
          researcher.name,
          researcher.employee_no,
          departmentNames.get(researcher.department_id) || "",
          researcher.title || "",
          projectCount,
          totalBudget.toFixed(2),
        ]),
      );
      notify(`已导出 ${researcherRows.length} 条科研人员数据`, "info");
    }
  }

  return (
    <>
      <div className="page-heading">
        <div className="page-heading-title">
          <h1>{isDepartment ? "部门管理" : "科研人员"}</h1>
          <span className="record-count">{visibleCount} {isDepartment ? "个" : "人"}</span>
        </div>
        <div className="page-heading-actions">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={visibleCount === 0}
            onClick={exportDirectoryCsv}
          >
            <Download size={14} strokeWidth={1.9} /> 导出 CSV
          </Button>
          {admin && (
            <Button size="sm" onClick={() => start("new")}>
              <Plus size={16} strokeWidth={1.9} /> {isDepartment ? "新增部门" : "新增人员"}
            </Button>
          )}
        </div>
      </div>

      {isDepartment ? (
        <div className="departments-workspace">
          <div className="surface directory-bar">
            <div className="search-box directory-bar-search">
              <Search size={15} strokeWidth={1.85} aria-hidden="true" />
              <Input
                type="text"
                aria-label="筛选部门"
                placeholder="筛选部门名称、编号、地点或备注"
                value={queries.departments}
                onChange={(event) => {
                  const value = event.target.value;
                  setQueries((previous) => ({ ...previous, departments: value }));
                  setDeptPage(1);
                }}
              />
              {queries.departments && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQueries((previous) => ({ ...previous, departments: "" }));
                    setDeptPage(1);
                  }}
                >
                  <X size={14} strokeWidth={2} />
                </button>
              )}
            </div>
            <div className="directory-bar-controls">
              <div className="sort-control">
                <ArrowDownUp size={14} aria-hidden="true" strokeWidth={1.85} />
                <Select
                  aria-label="部门排序"
                  value={deptSort}
                  onChange={(e) => {
                    setDeptSort(e.target.value as "budget_desc" | "projects_desc" | "name_asc");
                    setDeptPage(1);
                  }}
                >
                  <option value="budget_desc">经费从高到低</option>
                  <option value="projects_desc">项目数从多到少</option>
                  <option value="name_asc">名称排序</option>
                </Select>
              </div>
              <SegmentedControl
                size="sm"
                mode="filter"
                ariaLabel="切换部门展示视图"
                options={deptViewOptions}
                value={deptView}
                onChange={setDeptView}
              />
            </div>
          </div>

          {visibleCount > 0 ? (
            deptView === "cards" ? (
              <DepartmentCards
                items={pagedDepartments}
                edit={admin ? start : undefined}
                onViewProjects={onViewDepartmentProjects}
              />
            ) : (
              <Card className="directory-surface">
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">部门名称</th>
                        <th scope="col">部门编号</th>
                        <th scope="col">办公地点</th>
                        <th scope="col">项目数</th>
                        <th scope="col" className="table-budget">累计经费（万元）</th>
                        <th scope="col">备注</th>
                        {admin && <th scope="col" className="table-actions">操作</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedDepartments.map(({ department, projectCount, totalBudget }) => (
                        <tr key={department.id}>
                          <td><strong>{department.name}</strong></td>
                          <td className="table-code">{department.code}</td>
                          <td>{detailValue(department.office)}</td>
                          <td>
                            {onViewDepartmentProjects ? (
                              <button
                                type="button"
                                className="metric-drill-btn"
                                onClick={() => onViewDepartmentProjects(String(department.id))}
                              >
                                {projectCount} 项 <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                              </button>
                            ) : (
                              `${projectCount} 项`
                            )}
                          </td>
                          <td className="table-budget">
                            <span className="table-number">{money(totalBudget)}</span>
                          </td>
                          <td className="directory-remark">{detailValue(department.description)}</td>
                          {admin && (
                            <td className="table-actions">
                              <button className="row-edit-button" onClick={() => start(department)}>
                                <Pencil size={13} strokeWidth={1.75} aria-hidden="true" /> 编辑
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )
          ) : (
            <Card className="directory-surface">
              <Empty
                title={hasFilter ? "没有匹配的部门" : "暂无部门"}
                description={
                  hasFilter
                    ? "调整搜索词后重试。"
                    : admin
                    ? "点击右上角按钮添加第一个部门。"
                    : "管理员添加部门资料后将在这里展示。"
                }
              />
            </Card>
          )}

          {departmentRows.length > 12 && (
            <Card className="directory-pagination-card">
              <PaginationBar
                total={departmentRows.length}
                page={safeDeptPage}
                pageSize={deptPageSize}
                pageSizeOptions={[12, 24, 48]}
                onPageChange={setDeptPage}
                onPageSizeChange={(size) => {
                  setDeptPageSize(size);
                  setDeptPage(1);
                }}
              />
            </Card>
          )}
        </div>
      ) : (
        <Card className="directory-surface">
          <div className="ledger-toolbar">
            <div className="ledger-toolbar-row">
              <div className="researcher-title-inline">
                <span className="researcher-title-label">职称</span>
                <SegmentedControl
                  size="sm"
                  mode="filter"
                  ariaLabel="按职称筛选人员"
                  options={researcherTitleOptions}
                  value={researcherTitle}
                  onChange={(value) => {
                    setResearcherTitle(value);
                    setResearcherPage(1);
                  }}
                />
              </div>
              <div className="ledger-toolbar-controls">
                <div className="filters">
                  <Select
                    aria-label="按所属部门筛选人员"
                    value={researcherDepartment}
                    onChange={(event) => {
                      setResearcherDepartment(event.target.value);
                      setResearcherPage(1);
                    }}
                  >
                    <option value="">全部部门</option>
                    {departments.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </Select>
                  <div className="sort-control">
                    <ArrowDownUp size={14} aria-hidden="true" strokeWidth={1.85} />
                    <Select
                      aria-label="人员排序"
                      value={researcherSort}
                      onChange={(e) => {
                        setResearcherSort(e.target.value as "default" | "projects_desc" | "budget_desc");
                        setResearcherPage(1);
                      }}
                    >
                      <option value="default">默认排序</option>
                      <option value="projects_desc">主持项目从多到少</option>
                      <option value="budget_desc">累计经费从高到低</option>
                    </Select>
                  </div>
                </div>
                <div className="search-box ledger-search">
                  <Search size={15} strokeWidth={1.85} aria-hidden="true" />
                  <Input
                    type="text"
                    aria-label="筛选科研人员"
                    placeholder="筛选姓名、工号或部门"
                    value={queries.researchers}
                    onChange={(event) => {
                      const value = event.target.value;
                      setQueries((previous) => ({ ...previous, researchers: value }));
                      setResearcherPage(1);
                    }}
                  />
                  {queries.researchers && (
                    <button
                      type="button"
                      className="search-clear"
                      aria-label="清空搜索"
                      onClick={() => {
                        setQueries((previous) => ({ ...previous, researchers: "" }));
                        setResearcherPage(1);
                      }}
                    >
                      <X size={14} strokeWidth={2} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {visibleCount > 0 ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">姓名</th>
                    <th scope="col">工号</th>
                    <th scope="col">所属部门</th>
                    <th scope="col">职称</th>
                    <th scope="col">主持项目</th>
                    <th scope="col" className="table-budget">累计经费（万元）</th>
                    {admin && <th scope="col" className="table-actions">操作</th>}
                  </tr>
                </thead>
                <tbody>
                  {pagedResearchers.map(({ researcher: item, projectCount, totalBudget }) => (
                    <tr key={item.id}>
                      <td>
                        <span className="leader">
                          <span className="avatar-small">{item.name.slice(0, 1)}</span>
                          <strong>{item.name}</strong>
                        </span>
                      </td>
                      <td className="table-code">{item.employee_no}</td>
                      <td>{detailValue(departmentNames.get(item.department_id))}</td>
                      <td>
                        {item.title?.trim() ? (
                          <span className="researcher-title" data-tone={researcherTitleStyles.get(item.title.trim())}>
                            {item.title}
                          </span>
                        ) : detailValue(item.title)}
                      </td>
                      <td>
                        {projectCount > 0 && onViewLeaderProjects ? (
                          <button
                            type="button"
                            className="metric-drill-btn"
                            onClick={() => onViewLeaderProjects(String(item.id))}
                            aria-label={`查看${item.name}主持的${projectCount}个项目`}
                          >
                            {projectCount} 项 <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="muted">{projectCount} 项</span>
                        )}
                      </td>
                      <td className="table-budget">
                        <span className="table-number">{money(totalBudget)}</span>
                      </td>
                      {admin && (
                        <td className="table-actions">
                          <button className="row-edit-button" onClick={() => start(item)}>
                            <Pencil size={13} strokeWidth={1.75} aria-hidden="true" /> 编辑
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title={hasFilter ? "没有匹配的科研人员" : "暂无人员"}
              description={
                hasFilter
                  ? "调整搜索词或筛选条件后重试。"
                  : admin
                  ? "点击右上角按钮添加第一位科研人员。"
                  : "管理员添加资料后将在这里展示。"
              }
            />
          )}
          <PaginationBar
            total={researcherRows.length}
            page={safeResearcherPage}
            pageSize={researcherPageSize}
            onPageChange={setResearcherPage}
            onPageSizeChange={(size) => {
              setResearcherPageSize(size);
              setResearcherPage(1);
            }}
          />
        </Card>
      )}
      {editing && (
        <Modal
          title={`${editing === "new" ? "新增" : "编辑"}${isDepartment ? "部门" : "科研人员"}`}
          onClose={() => setEditing(null)}
        >
          <form onSubmit={submit}>
            <div className="form-body">
              <div className="form-grid">
                <Field label={`${isDepartment ? "部门名称" : "姓名"} *`}>
                  <Input
                    required
                    value={form.name}
                    onChange={(e) => update("name", e.target.value)}
                  />
                </Field>
                {isDepartment ? (
                  <>
                    <Field label="部门编号 *">
                      <Input
                        required
                        value={form.code}
                        onChange={(e) => update("code", e.target.value)}
                      />
                    </Field>
                    <Field label="办公地点">
                      <Input
                        value={form.office}
                        onChange={(e) => update("office", e.target.value)}
                      />
                    </Field>
                    <Field wide label="备注">
                      <textarea
                        rows={3}
                        value={form.description}
                        onChange={(e) => update("description", e.target.value)}
                      />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label="工号 *">
                      <Input
                        required
                        value={form.employee_no}
                        onChange={(e) => update("employee_no", e.target.value)}
                      />
                    </Field>
                    <Field label="所属部门 *">
                      <Select
                        required
                        value={form.department_id}
                        onChange={(e) =>
                          update("department_id", e.target.value)
                        }
                      >
                        <option value="">请选择部门</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="职称">
                      <Input
                        value={form.title}
                        onChange={(e) => update("title", e.target.value)}
                      />
                    </Field>
                  </>
                )}
              </div>
              {error && <ErrorNotice>{error}</ErrorNotice>}
            </div>
            <div className="modal-actions">
              <Dialog.Close asChild>
                <Button type="button" variant="secondary">取消</Button>
              </Dialog.Close>
              <Button disabled={busy}>{busy ? "保存中…" : "保存"}</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function Workspace({
  screen,
  user,
  logout,
  notify,
}: {
  screen: Screen;
  user: User;
  logout: () => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const navigate = useNavigate();
  const [departments, setDepartments] = useState<Department[]>([]),
    [researchers, setResearchers] = useState<Researcher[]>([]),
    [allProjects, setAllProjects] = useState<Project[]>([]),
    [directoryError, setDirectoryError] = useState("");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null),
    [dashboardError, setDashboardError] = useState(""),
    [dashboardLoading, setDashboardLoading] = useState(true);
  const [projects, setProjects] = useState<Page>(emptyPage),
    [projectLoading, setProjectLoading] = useState(false),
    [projectError, setProjectError] = useState("");
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [department, setDepartment] = useState(""),
    [level, setLevel] = useState(""),
    [audit, setAudit] = useState<AuditFilter>(""),
    [closureFilter, setClosureFilter] = useState<"" | "closed" | "open">(""),
    [leaderId, setLeaderId] = useState(""),
    [sort, setSort] = useState("created_desc"),
    [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState(10),
    [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<Project | null>(null),
    [form, setForm] = useState<"new" | "edit" | "closure" | null>(null),
    [highlightedNo, setHighlightedNo] = useState<string | null>(null),
    [scrolled, setScrolled] = useState(false);
  const admin = user.role === "admin";
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  const openProject = useCallback((project: Project) => {
    setSelected(project);
  }, []);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === search) return;
    const timer = window.setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [query, search]);
  useEffect(() => {
    if (!highlightedNo) return;
    const timer = window.setTimeout(() => setHighlightedNo(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightedNo]);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<Department[]>("/departments", { signal: controller.signal }),
      api<Researcher[]>("/researchers", { signal: controller.signal }),
      fetchAllProjects(controller.signal).catch(() => [] as Project[]),
    ])
      .then(([d, r, all]) => {
        if (!controller.signal.aborted) {
          setDepartments(d);
          setResearchers(r);
          setAllProjects(all);
          setDirectoryError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setDirectoryError(messageOf(e));
      });
    return () => controller.abort();
  }, [version]);
  useEffect(() => {
    let current = true;
    setDashboardLoading(true);
    api<Dashboard>("/dashboard")
      .then((data) => {
        if (current) {
          setDashboard(data);
          setDashboardError("");
        }
      })
      .catch((e) => {
        if (current) setDashboardError(messageOf(e));
      })
      .finally(() => {
        if (current) setDashboardLoading(false);
      });
    return () => {
      current = false;
    };
  }, [version]);
  const useClientProjectView = Boolean(closureFilter || leaderId);
  useEffect(() => {
    if (useClientProjectView) return;
    let current = true;
    setProjectLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
      sort,
    });
    if (search) params.set("q", search);
    if (department) params.set("department_id", department);
    if (level) params.set("level", level);
    if (audit) params.set("audit_status", audit);
    api<Page>(`/projects?${params}`)
      .then((data) => {
        if (current) {
          setProjects(data);
          setProjectError("");
        }
      })
      .catch((e) => {
        if (current) setProjectError(messageOf(e));
      })
      .finally(() => {
        if (current) setProjectLoading(false);
      });
    return () => {
      current = false;
    };
  }, [useClientProjectView, search, department, level, audit, sort, page, pageSize, version]);

  const filteredAllProjects = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    const list = allProjects.filter((p) => {
      if (qLower && !p.name.toLowerCase().includes(qLower) && !p.project_no.toLowerCase().includes(qLower)) {
        return false;
      }
      if (department && String(p.department_id) !== department) return false;
      if (level && p.level !== level) return false;
      if (audit && (p.closure?.audit_status || "pending") !== audit) return false;
      if (closureFilter === "closed" && !isClosedProject(p)) return false;
      if (closureFilter === "open" && isClosedProject(p)) return false;
      if (leaderId && String(p.leader_id) !== leaderId) return false;
      return true;
    });
    if (sort === "project_no_desc") {
      return [...list].sort((a, b) => b.project_no.localeCompare(a.project_no));
    }
    if (sort === "name_asc") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || b.project_no.localeCompare(a.project_no));
    }
    if (sort === "budget_desc") {
      return [...list].sort((a, b) => Number(b.budget) - Number(a.budget) || b.project_no.localeCompare(a.project_no));
    }
    return list;
  }, [allProjects, search, department, level, audit, closureFilter, leaderId, sort]);

  const displayedProjects: Page = useMemo(() => {
    if (!useClientProjectView) return projects;
    const total = filteredAllProjects.length;
    const safePage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    return {
      items: filteredAllProjects.slice((safePage - 1) * pageSize, safePage * pageSize),
      total,
      page: safePage,
      page_size: pageSize,
    };
  }, [useClientProjectView, projects, filteredAllProjects, page, pageSize]);

  function exportProjectsCsv() {
    const source = allProjects.length > 0 ? filteredAllProjects : displayedProjects.items;
    downloadCsv(
      "科研项目台账.csv",
      ["项目编号", "项目名称", "所属部门", "负责人", "项目级别", "项目类型", "经费总额（万元）", "结题状态", "实际结束日期", "审计状态"],
      source.map((p) => [
        p.project_no,
        p.name,
        p.department_name,
        p.leader_name,
        p.level,
        p.project_type,
        Number(p.budget).toFixed(2),
        isClosedProject(p) ? "已结题" : "进行中",
        p.closure?.actual_end_date ? p.closure.actual_end_date.slice(0, 10) : "",
        auditLabel[p.closure?.audit_status || "pending"],
      ]),
    );
    notify(`已导出 ${source.length} 条科研项目台账`, "info");
  }
  function changeScreen(next: Screen) {
    if (next !== screen) navigate(screenPaths[next]);
  }
  function openAllProjects() {
    changeScreen("projects");
    setQuery("");
    setSearch("");
    setDepartment("");
    setLevel("");
    setAudit("");
    setClosureFilter("");
    setLeaderId("");
    setPage(1);
  }
  function openDepartment(departmentId: string) {
    changeScreen("projects");
    setQuery("");
    setSearch("");
    setDepartment(departmentId);
    setLevel("");
    setAudit("");
    setClosureFilter("");
    setLeaderId("");
    setPage(1);
  }
  function openAudit(status: AuditStatus) {
    changeScreen("projects");
    setQuery("");
    setSearch("");
    setDepartment("");
    setLevel("");
    setAudit(status);
    setClosureFilter("");
    setLeaderId("");
    setPage(1);
  }
  function openClosedProjects() {
    changeScreen("projects");
    setQuery("");
    setSearch("");
    setDepartment("");
    setLevel("");
    setAudit("");
    setClosureFilter("closed");
    setLeaderId("");
    setPage(1);
  }
  function openLevel(nextLevel: string) {
    changeScreen("projects");
    setQuery("");
    setSearch("");
    setDepartment("");
    setLevel(nextLevel);
    setAudit("");
    setClosureFilter("");
    setLeaderId("");
    setPage(1);
  }
  function openLeader(nextLeaderId: string) {
    changeScreen("projects");
    setQuery("");
    setSearch("");
    setDepartment("");
    setLevel("");
    setAudit("");
    setClosureFilter("");
    setLeaderId(nextLeaderId);
    setPage(1);
  }
  function saved(project: Project) {
    const mode = form;
    setForm(null);
    setHighlightedNo(project.project_no);
    if (selected || mode === "new") setSelected(project);
    if (mode === "new") {
      notify(`已创建项目「${project.name}」`, "success");
    } else if (mode === "closure") {
      notify("结题与审计信息已保存", "success");
    } else {
      notify(`已更新项目「${project.name}」`, "success");
    }
    refresh();
  }
  const hasActiveLedgerFilter = Boolean(search || department || level || audit || closureFilter || leaderId);
  const navOptions: SegmentedOption<Screen>[] = useMemo(
    () => [
      { value: "overview", label: "科研总览", icon: <LayoutDashboard size={15} strokeWidth={1.85} aria-hidden="true" /> },
      { value: "projects", label: "项目台账", icon: <ClipboardList size={15} strokeWidth={1.85} aria-hidden="true" /> },
      { value: "departments", label: "部门管理", icon: <Building2 size={15} strokeWidth={1.85} aria-hidden="true" /> },
      { value: "researchers", label: "科研人员", icon: <Users size={15} strokeWidth={1.85} aria-hidden="true" /> },
    ],
    [],
  );
  const mobileNavItems: { value: Screen; label: string; icon: typeof LayoutDashboard }[] = [
    { value: "overview", label: "总览", icon: LayoutDashboard },
    { value: "projects", label: "台账", icon: ClipboardList },
    { value: "departments", label: "部门", icon: Building2 },
    { value: "researchers", label: "人员", icon: Users },
  ];
  return (
    <div className="app-shell">
      <div className={`floating-nav-wrap ${scrolled ? "topbar-scrolled" : ""}`}>
        <header className="floating-nav">
          <Link
            to={screenPaths.overview}
            className="nav-brand"
            aria-label="返回科研总览"
          >
            <span className="brand-mark" aria-hidden="true">
              <FlaskConical size={18} strokeWidth={1.9} />
            </span>
            <strong>科研项目管理</strong>
          </Link>
          <nav className="floating-nav-center" aria-label="主导航">
            <SegmentedControl
              mode="nav"
              ariaLabel="切换工作区页面"
              options={navOptions}
              value={screen}
              hrefFor={(value) => screenPaths[value]}
            />
          </nav>
          <div className="floating-nav-actions">
            <ProjectSearch
              departments={departments}
              researchers={researchers}
              onSelectProject={openProject}
              onSelectDepartment={openDepartment}
              onSelectResearcher={(researcher) => openLeader(String(researcher.id))}
            />
            <div className="nav-user">
              <div
                className={`topbar-avatar ${admin ? "" : "topbar-avatar-viewer"}`}
                title={`${user.username}（${admin ? "管理员" : "只读账号"}）`}
                aria-hidden="true"
              >
                {user.username.slice(0, 1).toUpperCase()}
              </div>
              <div className="nav-user-info">
                <strong>{user.username}</strong>
                <small>{admin ? "管理员" : "只读账号"}</small>
              </div>
              <button
                type="button"
                className="icon-button topbar-sign-out"
                onClick={logout}
                aria-label="退出登录"
                title="退出登录"
              >
                <LogOut size={17} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        </header>
      </div>
      <main className="main-content">
        <div className="page-content">
          {directoryError && (
            <ErrorNotice>基础资料加载失败：{directoryError}</ErrorNotice>
          )}
          <div className="screen-stage" key={screen}>
          {screen === "overview" && (
            <Overview
              data={dashboard}
              departments={departments}
              allProjects={allProjects}
              loading={dashboardLoading}
              error={dashboardError}
              openProjects={openAllProjects}
              openProject={openProject}
              onAuditSelect={openAudit}
              onClosedSelect={openClosedProjects}
              onDepartmentSelect={openDepartment}
              onLevelSelect={openLevel}
              onNewProject={admin ? () => setForm("new") : undefined}
              revision={version}
            />
          )}
          {screen === "projects" && (
            <>
              <div className="page-heading">
                <div className="page-heading-title">
                  <h1>项目台账</h1>
                  <span className="record-count">{displayedProjects.total} 项</span>
                </div>
                <div className="page-heading-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={displayedProjects.total === 0}
                    onClick={exportProjectsCsv}
                  >
                    <Download size={14} strokeWidth={1.9} /> 导出 CSV
                  </Button>
                  {admin && (
                    <Button size="sm" onClick={() => setForm("new")}>
                      <Plus size={16} strokeWidth={1.9} /> 新建项目
                    </Button>
                  )}
                </div>
              </div>
              <Card className="ledger">
                <div className="ledger-toolbar">
                  <div className="ledger-toolbar-row">
                    <div className="ledger-status-tabs">
                      <SegmentedControl
                        size="sm"
                        mode="filter"
                        ariaLabel="按审计状态筛选项目"
                        options={auditFilterOptions}
                        value={audit}
                        onChange={(value) => {
                          setAudit(value);
                          setPage(1);
                        }}
                      />
                    </div>
                    <div className="ledger-toolbar-controls">
                      <div className="filters">
                        <Select
                          aria-label="筛选结题状态"
                          value={closureFilter}
                          onChange={(e) => {
                            setClosureFilter(e.target.value as "" | "closed" | "open");
                            setPage(1);
                          }}
                        >
                          <option value="">全部进度</option>
                          <option value="closed">已结题</option>
                          <option value="open">进行中</option>
                        </Select>
                        <Select
                          aria-label="筛选所属部门"
                          value={department}
                          onChange={(e) => {
                            setDepartment(e.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">全部部门</option>
                          {departments.map((x) => (
                            <option value={x.id} key={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </Select>
                        <Select
                          aria-label="筛选项目级别"
                          value={level}
                          onChange={(e) => {
                            setLevel(e.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">全部级别</option>
                          {levels.map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </Select>
                        <div className="sort-control">
                          <ArrowDownUp size={14} aria-hidden="true" strokeWidth={1.85} />
                          <Select
                            aria-label="项目排序"
                            value={sort}
                            onChange={(e) => {
                              setSort(e.target.value);
                              setPage(1);
                            }}
                          >
                            <option value="created_desc">最近创建</option>
                            <option value="project_no_desc">项目编号</option>
                            <option value="name_asc">项目名称</option>
                            <option value="budget_desc">经费从高到低</option>
                          </Select>
                        </div>
                      </div>
                      <form
                        className="search-box ledger-search"
                        onSubmit={(e) => {
                          e.preventDefault();
                          setSearch(query.trim());
                          setPage(1);
                        }}
                      >
                        <Search size={15} strokeWidth={1.85} aria-hidden="true" />
                        <Input
                          aria-label="筛选当前台账（名称或编号）"
                          placeholder="筛选当前台账（名称或编号）"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                        {query && (
                          <button
                            type="button"
                            className="search-clear"
                            aria-label="清空搜索"
                            onClick={() => {
                              setQuery("");
                              setSearch("");
                              setPage(1);
                            }}
                          >
                            <X size={14} strokeWidth={2} />
                          </button>
                        )}
                      </form>
                    </div>
                  </div>
                  {hasActiveLedgerFilter && (
                    <div className="active-filters" aria-label="已选筛选条件">
                      {search && (
                        <button
                          type="button"
                          className="filter-chip"
                          onClick={() => {
                            setQuery("");
                            setSearch("");
                            setPage(1);
                          }}
                        >
                          <span>关键词：{search}</span>
                          <X size={12} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                      {closureFilter && (
                        <button
                          type="button"
                          className="filter-chip"
                          onClick={() => {
                            setClosureFilter("");
                            setPage(1);
                          }}
                        >
                          <span>结题：{closureFilter === "closed" ? "已结题" : "进行中"}</span>
                          <X size={12} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                      {department && (
                        <button
                          type="button"
                          className="filter-chip"
                          onClick={() => {
                            setDepartment("");
                            setPage(1);
                          }}
                        >
                          <span>部门：{departments.find((x) => String(x.id) === department)?.name || department}</span>
                          <X size={12} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                      {leaderId && (
                        <button
                          type="button"
                          className="filter-chip"
                          onClick={() => {
                            setLeaderId("");
                            setPage(1);
                          }}
                        >
                          <span>负责人：{researchers.find((x) => String(x.id) === leaderId)?.name || leaderId}</span>
                          <X size={12} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                      {level && (
                        <button
                          type="button"
                          className="filter-chip"
                          onClick={() => {
                            setLevel("");
                            setPage(1);
                          }}
                        >
                          <span>级别：{level}</span>
                          <X size={12} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                      {audit && (
                        <button
                          type="button"
                          className="filter-chip"
                          onClick={() => {
                            setAudit("");
                            setPage(1);
                          }}
                        >
                          <span>审计：{auditLabel[audit]}</span>
                          <X size={12} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="reset-button"
                        onClick={() => {
                          setQuery("");
                          setSearch("");
                          setDepartment("");
                          setLevel("");
                          setAudit("");
                          setClosureFilter("");
                          setLeaderId("");
                          setPage(1);
                        }}
                      >
                        重置全部
                      </button>
                    </div>
                  )}
                </div>
                {projectError && (
                  <div className="ledger-error">
                    <ErrorNotice>{projectError}</ErrorNotice>
                  </div>
                )}
                {!useClientProjectView && projectLoading ? (
                  <TableSkeleton rows={6} />
                ) : displayedProjects.items.length ? (
                  <ProjectTable
                    projects={displayedProjects.items}
                    open={openProject}
                    highlightedNo={highlightedNo}
                  />
                ) : (
                  <Empty
                    title="没有找到项目"
                    description={
                      hasActiveLedgerFilter
                        ? "试试调整或清空筛选条件。"
                        : "录入项目后，项目台账将显示在这里。"
                    }
                  />
                )}
                <PaginationBar
                  total={displayedProjects.total}
                  page={displayedProjects.page}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
                />
              </Card>
            </>
          )}
          {(screen === "departments" || screen === "researchers") && (
            <Directory
              kind={screen}
              departments={departments}
              researchers={researchers}
              allProjects={allProjects}
              dashboard={dashboard}
              admin={admin}
              reload={refresh}
              notify={notify}
              onViewDepartmentProjects={openDepartment}
              onViewLeaderProjects={openLeader}
            />
          )}
          </div>
        </div>
      </main>
      <nav className="mobile-dock" aria-label="移动端主导航">
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = screen === item.value;
          return (
            <Link
              key={item.value}
              to={screenPaths[item.value]}
              className={`mobile-dock-item ${active ? "mobile-dock-item-active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={19} strokeWidth={active ? 2.1 : 1.75} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      {selected && !form && (
        <Detail
          project={selected}
          admin={admin}
          onClose={() => setSelected(null)}
          onEdit={() => setForm("edit")}
          onClosure={() => setForm("closure")}
        />
      )}
      {(form === "new" || form === "edit") && (
        <ProjectForm
          project={form === "edit" ? selected : null}
          departments={departments}
          researchers={researchers}
          onClose={() => setForm(null)}
          onSaved={saved}
        />
      )}
      {form === "closure" && selected && (
        <ClosureForm
          project={selected}
          onClose={() => setForm(null)}
          onSaved={saved}
        />
      )}
    </div>
  );
}

export default function App() {
  const location = useLocation();
  const screen = matchRoutes(screenRoutes, location)?.[0].route.screen;
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const { toasts, push: notify, dismiss } = useToasts();
  useEffect(() => {
    let current = true;
    api<User>("/auth/me")
      .then((value) => {
        if (current) setUser(value);
      })
      .catch((e) => {
        if (current && !(e instanceof ApiError && e.status === 401))
          setError(messageOf(e));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);
  async function logout() {
    try {
      await api("/auth/logout", send("POST"));
      setUser(null);
      notify("已安全退出登录", "info");
    } catch (e) {
      setError(messageOf(e));
    }
  }
  if (loading)
    return (
      <div className="app-loading">
        <FlaskConical size={24} strokeWidth={1.75} /> 正在进入工作空间…
      </div>
    );
  return (
    <>
      {error && (
        <div className="global-error">
          <ErrorNotice>
            {error}{" "}
            <button onClick={() => setError("")} aria-label="关闭">
              ×
            </button>
          </ErrorNotice>
        </div>
      )}
      {user ? (
        screen ? (
          <Workspace screen={screen} user={user} logout={logout} notify={notify} />
        ) : (
          <Navigate to={screenPaths.overview} replace />
        )
      ) : (
        <Login
          onLogin={(value) => {
            setError("");
            setUser(value);
            notify(`欢迎回来，${value.username}`, "success");
          }}
        />
      )}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
