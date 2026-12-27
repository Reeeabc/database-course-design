import { useMemo, useState } from "react";
import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { ArrowDownUp, ChevronRight, Download, Plus, Search, UserCheck, X } from "lucide-react";
import {
  auditLabel,
  auditStatusOf,
  fetchAllProjects,
  isClosedProject,
  isOwnProject,
  messageOf,
  money,
  projectLevels,
  type Department,
  type Project,
  type User,
} from "./api";
import { PaginationBar } from "./components/ui/PaginationBar";
import { Badge, Button, Card, Empty, ErrorNotice, Input, Select, Status, TableSkeleton, detailValue } from "./components/ui/primitives";
import { SegmentedControl, type SegmentedOption } from "./components/ui/SegmentedControl";
import { type ToastTone } from "./components/ui/Toast";
import { type AuditFilter, type useProjectLedger } from "./useProjectLedger";
import { downloadCsv } from "./utils/exportCsv";

const auditFilterOptions: SegmentedOption<AuditFilter>[] = [
  { value: "", label: "全部" },
  { value: "none", label: "未申请", dotColor: "#94A3B8" },
  { value: "pending", label: "待审计", dotColor: "#F59E0B" },
  { value: "pass", label: "已通过", dotColor: "#10B981" },
  { value: "fail", label: "未通过", dotColor: "#F43F5E" },
];

const col = createColumnHelper<Project>();
function ProjectTable({
  projects,
  user,
  open,
  highlightedNo,
}: {
  projects: Project[];
  user: User;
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
            <strong>
              {info.getValue()}
              {isOwnProject(user, info.row.original) && (
                <span className="my-project-tag">我负责</span>
              )}
            </strong>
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
          <Status status={auditStatusOf(info.row.original)} emptyAsDash />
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
    [open, user],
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
              <strong>
                {project.name}
                {isOwnProject(user, project) && (
                  <span className="my-project-tag">我负责</span>
                )}
              </strong>
              <ChevronRight size={17} aria-hidden="true" strokeWidth={1.75} />
            </span>
            <span className="project-mobile-number">{project.project_no}</span>
            <span className="project-mobile-meta">
              <span>{project.department_name}</span>
              <span>{money(project.budget)} 万元</span>
              <span className={`closure-badge ${isClosedProject(project) ? "closure-badge-closed" : "closure-badge-open"}`}>
                {isClosedProject(project) ? "已结题" : "进行中"}
              </span>
              <Status status={auditStatusOf(project)} emptyAsDash />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

export default function ProjectLedger({
  model,
  user,
  departments,
  highlightedNo,
  openProject,
  onNewProject,
  notify,
}: {
  model: ReturnType<typeof useProjectLedger>;
  user: User;
  departments: Department[];
  highlightedNo: string | null;
  openProject: (project: Project) => void;
  onNewProject?: () => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const {
    query, search, sort, pageSize, ledger, displayedProjects, filters,
    setQuery, applySearch, updateFilters, resetFilters, changeSort, setPage, changePageSize,
  } = model;
  const { audit, department, level, closureFilter, leader } = filters;
  const hasActiveLedgerFilter = Boolean(search || department || level || audit || closureFilter || leader);
  const [exporting, setExporting] = useState(false);
  const viewingMine =
    user.role === "researcher" &&
    user.researcher_id !== null &&
    leader?.id === user.researcher_id;

  function toggleMine() {
    if (user.role !== "researcher" || user.researcher_id === null) return;
    if (viewingMine) {
      updateFilters({ leader: null });
    } else {
      updateFilters({
        leader: {
          id: user.researcher_id,
          employee_no: user.employee_no || "",
          name: user.researcher_name || user.username,
          department_id: user.department_id || 0,
          title: null,
        },
      });
    }
  }

  async function exportProjectsCsv() {
    setExporting(true);
    try {
      const source = await fetchAllProjects(model.requestFilters);
      downloadCsv(
        "科研项目台账.csv",
        ["项目编号", "项目名称", "所属部门", "负责人", "项目级别", "项目类型", "经费总额（万元）", "结题状态", "实际结束日期", "审计状态"],
        source.map((p) => {
          const st = auditStatusOf(p);
          return [
            p.project_no,
            p.name,
            p.department_name,
            p.leader_name,
            p.level,
            p.project_type,
            Number(p.budget).toFixed(2),
            isClosedProject(p) ? "已结题" : "进行中",
            p.closure?.actual_end_date ? p.closure.actual_end_date.slice(0, 10) : "",
            st === "none" ? "" : auditLabel[st],
          ];
        }),
      );
      notify(`已导出 ${source.length} 条科研项目台账`, "info");
    } catch (error) {
      notify(`导出失败：${messageOf(error)}`, "error");
    } finally {
      setExporting(false);
    }
  }

  return (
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
            disabled={displayedProjects.total === 0 || exporting}
            onClick={exportProjectsCsv}
          >
            <Download size={14} strokeWidth={1.9} /> {exporting ? "导出中…" : "导出 CSV"}
          </Button>
          {onNewProject && (
            <Button size="sm" onClick={onNewProject}>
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
                  updateFilters({ audit: value });
                }}
              />
            </div>
            <div className="ledger-toolbar-controls">
              <div className="filters">
                {user.role === "researcher" && user.researcher_id !== null && (
                  <button
                    type="button"
                    className={`mine-toggle ${viewingMine ? "mine-toggle-active" : ""}`}
                    onClick={toggleMine}
                    aria-pressed={viewingMine}
                  >
                    <UserCheck size={14} strokeWidth={1.9} aria-hidden="true" />
                    仅看我的项目
                  </button>
                )}
                <Select
                  aria-label="筛选结题状态"
                  value={closureFilter}
                  onChange={(e) => {
                    updateFilters({ closureFilter: e.target.value as "" | "closed" | "open" });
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
                    updateFilters({ department: e.target.value });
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
                    updateFilters({ level: e.target.value });
                  }}
                >
                  <option value="">全部级别</option>
                  {projectLevels.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </Select>
                <div className="sort-control">
                  <ArrowDownUp size={14} aria-hidden="true" strokeWidth={1.85} />
                  <Select
                    aria-label="项目排序"
                    value={sort}
                    onChange={(e) => {
                      changeSort(e.target.value);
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
                  applySearch(query);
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
                      applySearch("");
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
                    applySearch("");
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
                    updateFilters({ closureFilter: "" });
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
                    updateFilters({ department: "" });
                  }}
                >
                  <span>部门：{departments.find((x) => String(x.id) === department)?.name || department}</span>
                  <X size={12} strokeWidth={2.2} aria-hidden="true" />
                </button>
              )}
              {leader && (
                <button
                  type="button"
                  className="filter-chip"
                  onClick={() => {
                    updateFilters({ leader: null });
                  }}
                >
                  <span>负责人：{leader.name}</span>
                  <X size={12} strokeWidth={2.2} aria-hidden="true" />
                </button>
              )}
              {level && (
                <button
                  type="button"
                  className="filter-chip"
                  onClick={() => {
                    updateFilters({ level: "" });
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
                    updateFilters({ audit: "" });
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
                  resetFilters();
                }}
              >
                重置全部
              </button>
            </div>
          )}
        </div>
        {ledger.error ? (
          <div className="ledger-error">
            <ErrorNotice>
              {ledger.error}
              <button type="button" className="button button-secondary button-sm" onClick={ledger.retry}>重试</button>
            </ErrorNotice>
          </div>
        ) : ledger.loading ? (
          <TableSkeleton rows={6} />
        ) : displayedProjects.items.length ? (
          <ProjectTable
            projects={displayedProjects.items}
            user={user}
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
          onPageSizeChange={changePageSize}
        />
      </Card>
    </>
  );
}
