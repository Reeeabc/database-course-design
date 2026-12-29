import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Building2, ClipboardList, FlaskConical, LayoutDashboard, LogOut, ShieldCheck, Users } from "lucide-react";
import { api, ApiError, type Dashboard, type Department, type Page, type Project, type Researcher, type ResearcherWithStats, type User } from "./api";
import { DialogLoading } from "./components/ui/DialogFrame";
import { ErrorNotice, TableSkeleton } from "./components/ui/primitives";
import { SegmentedControl, type SegmentedOption } from "./components/ui/SegmentedControl";
import { type ToastTone } from "./components/ui/Toast";
import ProjectSearch from "./ProjectSearch";
import { useApiResource, type ApiResource } from "./useApiResource";
import { useProjectLedger, type LedgerFilters } from "./useProjectLedger";
import { screenPaths, type Screen } from "./workspaceRoutes";

const Overview = lazy(() => import("./Overview"));
const ProjectLedger = lazy(() => import("./ProjectLedger"));
const Departments = lazy(() => import("./Departments"));
const Researchers = lazy(() => import("./Researchers"));
const ProjectDetail = lazy(() => import("./ProjectDetail"));
const DeleteProjectModal = lazy(() =>
  import("./ProjectDetail").then((module) => ({ default: module.DeleteProjectModal })),
);
const ProjectForm = lazy(() => import("./ProjectForms").then((module) => ({ default: module.ProjectForm })));
const ClosureForm = lazy(() => import("./ProjectForms").then((module) => ({ default: module.ClosureForm })));
const AccountManagement = lazy(() => import("./AccountManagement"));
const AccountModal = lazy(() => import("./AccountModal"));

export default function Workspace({
  screen,
  user,
  onUserUpdate,
  logout,
  notify,
  statistics,
  recentProjects,
  version,
  refresh,
}: {
  screen: Screen;
  user: User;
  onUserUpdate: (user: User) => void;
  logout: () => void;
  notify: (message: string, tone?: ToastTone) => void;
  statistics: ApiResource<Dashboard>;
  recentProjects: ApiResource<Page>;
  version: number;
  refresh: () => void;
}) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Project | null>(null),
    [form, setForm] = useState<"new" | "edit" | "closure" | "delete" | null>(null),
    [highlightedNo, setHighlightedNo] = useState<string | null>(null),
    [scrolled, setScrolled] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [accountOpen, setAccountOpen] = useState(false);
  const admin = user.role === "admin";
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
    if (!highlightedNo) return;
    const timer = window.setTimeout(() => setHighlightedNo(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightedNo]);
  const selectedNo = selected?.project_no ?? null;
  useEffect(() => {
    if (!selectedNo || form !== null || version === 0) return;
    const controller = new AbortController();
    api<Project>(`/projects/${encodeURIComponent(selectedNo)}`, { signal: controller.signal })
      .then((fresh) => {
        if (!controller.signal.aborted) {
          setSelected((current) => (current?.project_no === selectedNo ? fresh : current));
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted && error instanceof ApiError && error.status === 404) {
          setSelected((current) => (current?.project_no === selectedNo ? null : current));
          notify("该项目已被删除", "info");
        }
      });
    return () => controller.abort();
  }, [selectedNo, form, version, notify]);
  const editingProject = form === "new" || form === "edit";
  const needsLookups = editingProject || searchOpen;
  const departmentList = useApiResource<Department[]>(
    (screen !== "overview" && screen !== "accounts") || needsLookups ? "/departments" : null,
    version,
  );
  const researcherOptions = useApiResource<Researcher[]>(
    needsLookups && screen !== "researchers" ? "/researchers" : null,
    version,
  );
  const researcherStats = useApiResource<ResearcherWithStats[]>(
    screen === "researchers" ? "/researchers?include_project_stats=true" : null,
    version,
  );
  const researcherList = screen === "researchers" ? researcherStats : researcherOptions;
  const departments = departmentList.data ?? [];
  const researchers = researcherList.data ?? [];
  const lookupLoading = departmentList.loading || researcherList.loading;
  const lookupError = departmentList.error || researcherList.error;
  function retryLookups() {
    if (departmentList.error) departmentList.retry();
    if (researcherList.error) researcherList.retry();
  }
  const projectLedger = useProjectLedger(screen === "projects", version);

  function openLedger(filters?: Partial<LedgerFilters>) {
    if (screen !== "projects") navigate(screenPaths.projects);
    projectLedger.resetFilters(filters);
  }
  function openDepartment(department: string) {
    openLedger({ department });
  }
  function openLeader(leader: Researcher) {
    openLedger({ leader });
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
  const navOptions: SegmentedOption<Screen>[] = useMemo(
    () => [
      { value: "overview", label: "科研总览", icon: <LayoutDashboard size={15} strokeWidth={1.85} aria-hidden="true" /> },
      { value: "projects", label: "项目台账", icon: <ClipboardList size={15} strokeWidth={1.85} aria-hidden="true" /> },
      { value: "departments", label: "部门管理", icon: <Building2 size={15} strokeWidth={1.85} aria-hidden="true" /> },
      { value: "researchers", label: "科研人员", icon: <Users size={15} strokeWidth={1.85} aria-hidden="true" /> },
      ...(admin ? [{ value: "accounts" as const, label: "账号管理", icon: <ShieldCheck size={15} strokeWidth={1.85} aria-hidden="true" /> }] : []),
    ],
    [admin],
  );
  const mobileNavItems: { value: Screen; label: string; icon: typeof LayoutDashboard }[] = [
    { value: "overview", label: "总览", icon: LayoutDashboard },
    { value: "projects", label: "台账", icon: ClipboardList },
    { value: "departments", label: "部门", icon: Building2 },
    { value: "researchers", label: "人员", icon: Users },
  ];
  if (admin) mobileNavItems.push({ value: "accounts", label: "账号", icon: ShieldCheck });
  return (
    <div className={admin ? "app-shell admin-workspace" : "app-shell"}>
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
              onSelectResearcher={openLeader}
              open={searchOpen}
              onOpenChange={setSearchOpen}
              lookupLoading={lookupLoading}
              lookupError={lookupError}
              retryLookups={retryLookups}
            />
            <div className="nav-user">
              <button
                type="button"
                className="nav-user-trigger"
                onClick={() => setAccountOpen(true)}
                aria-label="打开个人中心与账号设置"
                title={
                  admin
                    ? `${user.username}（系统管理员）· 点击打开账号设置`
                    : `${user.researcher_name || user.username}（科研人员 · ${user.employee_no || user.username}）· 点击打开个人中心`
                }
              >
                <span
                  className={`topbar-avatar ${admin ? "" : "topbar-avatar-researcher"}`}
                  aria-hidden="true"
                >
                  {(user.researcher_name || user.username).slice(0, 1).toUpperCase()}
                </span>
                <span className="nav-user-info">
                  <strong>{user.researcher_name || user.username}</strong>
                  <small>{admin ? "系统管理员" : `科研人员 · ${user.employee_no || user.username}`}</small>
                </span>
              </button>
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
          {screen !== "overview" && (departmentList.error || researcherStats.error || statistics.error) && (
            <ErrorNotice>
              {departmentList.error || researcherStats.error || statistics.error}
              <button
                type="button"
                className="button button-secondary button-sm"
                onClick={() => {
                  retryLookups();
                  if (statistics.error) statistics.retry();
                }}
              >
                重试
              </button>
            </ErrorNotice>
          )}
          <div className="screen-stage" key={screen}>
            <Suspense fallback={<TableSkeleton />}>
              {screen === "overview" && (
                <Overview
                  statistics={statistics}
                  recentProjects={recentProjects}
                  openProjects={() => openLedger()}
                  openProject={openProject}
                  onAuditSelect={(audit) => openLedger({ audit })}
                  onClosedSelect={() => openLedger({ closureFilter: "closed" })}
                  onDepartmentSelect={openDepartment}
                  onLevelSelect={(level) => openLedger({ level })}
                  onNewProject={() => setForm("new")}
                />
              )}
              {screen === "projects" && (
                <ProjectLedger
                  model={projectLedger}
                  user={user}
                  departments={departments}
                  highlightedNo={highlightedNo}
                  openProject={openProject}
                  onNewProject={() => setForm("new")}
                  notify={notify}
                />
              )}
              {screen === "departments" && (
                <Departments
                  departments={departments}
                  dashboard={statistics.data}
                  loading={departmentList.loading || statistics.loading}
                  admin={admin}
                  reload={refresh}
                  notify={notify}
                  onViewDepartmentProjects={openDepartment}
                />
              )}
              {screen === "accounts" && admin && (
                <AccountManagement version={version} notify={notify} />
              )}
              {screen === "researchers" && (
                <Researchers
                  departments={departments}
                  researchers={researcherStats.data ?? []}
                  loading={departmentList.loading || researcherStats.loading}
                  user={user}
                  reload={refresh}
                  notify={notify}
                  onViewLeaderProjects={openLeader}
                />
              )}
            </Suspense>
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
      {(selected || form) && (
        <Suspense fallback={<DialogLoading onClose={() => (form ? setForm(null) : setSelected(null))} />}>
          {selected && !form && (
            <ProjectDetail
              project={selected}
              user={user}
              version={version}
              onClose={() => setSelected(null)}
              onEdit={() => setForm("edit")}
              onClosure={() => setForm("closure")}
              onDelete={admin ? () => setForm("delete") : undefined}
            />
          )}
          {form === "delete" && selected && admin && (
            <DeleteProjectModal
              project={selected}
              onClose={() => setForm(null)}
              onDeleted={(project) => {
                setForm(null);
                setSelected(null);
                notify(`已删除项目「${project.name}」`, "success");
                refresh();
              }}
              onMissing={() => {
                setForm(null);
                setSelected(null);
                notify("该项目已不存在，列表已更新", "info");
                refresh();
              }}
            />
          )}
          {(form === "new" || form === "edit") && (
            <ProjectForm
              project={form === "edit" ? selected : null}
              user={user}
              departments={departments}
              researchers={researchers}
              lookupLoading={lookupLoading}
              lookupError={lookupError}
              retryLookups={retryLookups}
              onClose={() => setForm(null)}
              onSaved={saved}
            />
          )}
          {form === "closure" && selected && (
            <ClosureForm
              project={selected}
              user={user}
              onClose={() => setForm(null)}
              onSaved={saved}
            />
          )}
        </Suspense>
      )}
      {accountOpen && (
        <Suspense fallback={<DialogLoading onClose={() => setAccountOpen(false)} />}>
          <AccountModal
            user={user}
            onClose={() => setAccountOpen(false)}
            onUserSynced={onUserUpdate}
            onProfileSaved={(updated) => {
              onUserUpdate(updated);
              refresh();
            }}
            notify={notify}
          />
        </Suspense>
      )}
    </div>
  );
}
