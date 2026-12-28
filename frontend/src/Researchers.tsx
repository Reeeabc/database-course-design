import { lazy, Suspense, useMemo, useState } from "react";
import { money, researcherTitles as validResearcherTitles, type Department, type Researcher, type ResearcherWithStats, type User } from "./api";
import { DirectoryHeading } from "./components/ui/DirectoryHeading";
import { DialogLoading } from "./components/ui/DialogFrame";
import { PaginationBar } from "./components/ui/PaginationBar";
import { Card, Empty, Input, Select, TableSkeleton, detailValue } from "./components/ui/primitives";
import { SegmentedControl, type SegmentedOption } from "./components/ui/SegmentedControl";
import { type ToastTone } from "./components/ui/Toast";
import { downloadCsv } from "./utils/exportCsv";
import { ArrowDownUp, ArrowUpRight, Mail, Pencil, Phone, Search, X } from "lucide-react";

const DirectoryEditor = lazy(() => import("./DirectoryEditor"));

const researcherTitleFilterList = ["全部", ...validResearcherTitles] as const;
type ResearcherTitleFilter = (typeof researcherTitleFilterList)[number];
const researcherTitleOptions: SegmentedOption<ResearcherTitleFilter>[] = researcherTitleFilterList.map(
  (title) => ({ value: title, label: title }),
);
const researcherTitleStyles = new Map([
  ["教授", "professor"],
  ["研究员", "professor"],
  ["副教授", "associate"],
  ["副研究员", "associate"],
  ["讲师", "lecturer"],
  ["助教", "lecturer"],
]);

export default function Researchers({
  departments, researchers, onViewLeaderProjects, loading, user, reload, notify,
}: {
  departments: Department[];
  researchers: ResearcherWithStats[];
  onViewLeaderProjects: (researcher: Researcher) => void;
  loading: boolean;
  user: User;
  reload: () => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const admin = user.role === "admin";
  const [keyword, setKeyword] = useState("");
  const query = keyword.trim().toLowerCase();
  const matches = (...fields: (string | null | undefined)[]) =>
    !query || fields.some((field) => field?.toLowerCase().includes(query));
  const [researcherDepartment, setResearcherDepartment] = useState("");
  const [researcherTitle, setResearcherTitle] = useState<ResearcherTitleFilter>("全部");
  const [researcherSort, setResearcherSort] = useState<"default" | "projects_desc" | "budget_desc">("default");
  const [researcherPage, setResearcherPage] = useState(1);
  const [researcherPageSize, setResearcherPageSize] = useState(10);

  const departmentNames = useMemo(
    () => new Map(departments.map((item) => [item.id, item.name])),
    [departments],
  );

  const researcherRows = useMemo(() => {
    const filtered = researchers
      .filter(
        (item) =>
          (!researcherDepartment || String(item.department_id) === researcherDepartment) &&
          (researcherTitle === "全部" || item.title?.trim() === researcherTitle) &&
          matches(item.name, item.employee_no, item.title, item.email, item.phone, departmentNames.get(item.department_id)),
      )
      .map((researcher) => ({
        researcher,
        projectCount: researcher.project_count,
        totalBudget: Number(researcher.total_budget),
      }));
    if (researcherSort === "projects_desc") {
      return [...filtered].sort((a, b) => b.projectCount - a.projectCount || b.totalBudget - a.totalBudget);
    }
    if (researcherSort === "budget_desc") {
      return [...filtered].sort((a, b) => b.totalBudget - a.totalBudget || b.projectCount - a.projectCount);
    }
    return filtered;
  }, [researchers, researcherDepartment, researcherTitle, query, departmentNames, researcherSort]);

  const safeResearcherPage = Math.min(
    researcherPage,
    Math.max(1, Math.ceil(researcherRows.length / researcherPageSize)),
  );
  const pagedResearchers = researcherRows.slice(
    (safeResearcherPage - 1) * researcherPageSize,
    safeResearcherPage * researcherPageSize,
  );
  const visibleCount = researcherRows.length;
  const hasFilter = query || researcherDepartment || researcherTitle !== "全部";
  const [editing, setEditing] = useState<Researcher | null>(null);

  function exportDirectoryCsv() {
    downloadCsv(
      "科研人员业绩表.csv",
      ["姓名", "工号", "所属部门", "职称", "联系电话", "电子邮箱", "入职日期", "主持项目数", "累计经费（万元）"],
      researcherRows.map(({ researcher, projectCount, totalBudget }) => [
        researcher.name,
        researcher.employee_no,
        departmentNames.get(researcher.department_id) || "",
        researcher.title || "",
        researcher.phone || "",
        researcher.email || "",
        researcher.joined_at ? researcher.joined_at.slice(0, 10) : "",
        projectCount,
        totalBudget.toFixed(2),
      ]),
    );
    notify(`已导出 ${researcherRows.length} 条科研人员数据`, "info");
  }

  return (
    <>
      <DirectoryHeading
        title="科研人员"
        count={visibleCount}
        unit="人"
        onExport={exportDirectoryCsv}
      />
      {loading ? (
        <TableSkeleton rows={5} />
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
                    placeholder="筛选姓名、工号、部门或联系方式"
                    value={keyword}
                    onChange={(event) => {
                      const value = event.target.value;
                      setKeyword(value);
                      setResearcherPage(1);
                    }}
                  />
                  {keyword && (
                    <button
                      type="button"
                      className="search-clear"
                      aria-label="清空搜索"
                      onClick={() => {
                        setKeyword("");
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
                    <th scope="col">联系方式</th>
                    <th scope="col">入职日期</th>
                    <th scope="col">主持项目</th>
                    <th scope="col" className="table-budget">累计经费（万元）</th>
                    {admin && <th scope="col" className="table-actions">操作</th>}
                  </tr>
                </thead>
                <tbody>
                  {pagedResearchers.map(({ researcher: item, projectCount, totalBudget }) => {
                    const phone = item.phone?.trim() || "";
                    const email = item.email?.trim() || "";
                    const joinedDate = item.joined_at ? item.joined_at.slice(0, 10).replaceAll("-", ".") : null;
                    return (
                    <tr key={item.id}>
                      <td>
                        <span className="leader">
                          <span className="avatar-small">{item.name.slice(0, 1)}</span>
                          <strong>
                            {item.name}
                            {user.researcher_id === item.id && (
                              <span className="my-project-tag">本人</span>
                            )}
                          </strong>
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
                        {phone || email ? (
                          <div className="researcher-contact">
                            {phone && (
                              <span className="researcher-contact-phone">
                                <Phone size={12} strokeWidth={1.85} aria-hidden="true" />
                                <span>{phone}</span>
                              </span>
                            )}
                            {email && (
                              <span className="researcher-contact-email" title={email}>
                                <Mail size={12} strokeWidth={1.85} aria-hidden="true" />
                                <span>{email}</span>
                              </span>
                            )}
                          </div>
                        ) : (
                          detailValue(null)
                        )}
                      </td>
                      <td className="table-date">{detailValue(joinedDate)}</td>
                      <td>
                        {projectCount > 0 && onViewLeaderProjects ? (
                          <button
                            type="button"
                            className="metric-drill-btn"
                            onClick={() => onViewLeaderProjects(item)}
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
                          <button className="row-edit-button" onClick={() => setEditing(item)}>
                            <Pencil size={13} strokeWidth={1.75} aria-hidden="true" /> 编辑
                          </button>
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title={hasFilter ? "没有匹配的科研人员" : "暂无人员"}
              description={
                hasFilter
                  ? "调整搜索词或筛选条件后重试。"
                  : "科研人员通过未登录页面注册后将在这里展示。"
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
        <Suspense fallback={<DialogLoading onClose={() => setEditing(null)} />}>
          <DirectoryEditor
            kind="researchers"
            editing={editing}
            departments={departments}
            onClose={() => setEditing(null)}
            reload={reload}
            notify={notify}
          />
        </Suspense>
      )}
    </>
  );
}
