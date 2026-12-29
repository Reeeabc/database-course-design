import { lazy, Suspense, useMemo, useState } from "react";
import { api, ApiError, messageOf, money, send, type Department, type Dashboard } from "./api";
import { DirectoryHeading } from "./components/ui/DirectoryHeading";
import { DialogLoading, Modal } from "./components/ui/DialogFrame";
import { PaginationBar } from "./components/ui/PaginationBar";
import { Button, Card, Empty, ErrorNotice, Input, Select, TableSkeleton, detailValue } from "./components/ui/primitives";
import { SegmentedControl, type SegmentedOption } from "./components/ui/SegmentedControl";
import { type ToastTone } from "./components/ui/Toast";
import { downloadCsv } from "./utils/exportCsv";
import { ArrowDownUp, ArrowUpRight, LayoutGrid, List, Pencil, Search, Trash2, X } from "lucide-react";
import { DepartmentCards, type DepartmentRow } from "./WorkspaceInsights";

const DirectoryEditor = lazy(() => import("./DirectoryEditor"));

type DeptViewMode = "cards" | "table";
const deptViewOptions: SegmentedOption<DeptViewMode>[] = [
  { value: "cards", label: "卡片", icon: <LayoutGrid size={14} strokeWidth={1.85} aria-hidden="true" /> },
  { value: "table", label: "列表", icon: <List size={14} strokeWidth={1.85} aria-hidden="true" /> },
];

export default function Departments({
  departments, dashboard, onViewDepartmentProjects, loading, admin, reload, notify,
}: {
  departments: Department[];
  dashboard: Dashboard | null;
  onViewDepartmentProjects: (departmentId: string) => void;
  loading: boolean;
  admin: boolean;
  reload: () => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const [keyword, setKeyword] = useState("");
  const query = keyword.trim().toLowerCase();
  const matches = (...fields: (string | null | undefined)[]) =>
    !query || fields.some((field) => field?.toLowerCase().includes(query));
  const [deptSort, setDeptSort] = useState<"budget_desc" | "projects_desc" | "name_asc">("budget_desc");
  const [deptView, setDeptView] = useState<DeptViewMode>("cards");
  const [deptPage, setDeptPage] = useState(1);
  const [deptPageSize, setDeptPageSize] = useState(12);

  const departmentRows: DepartmentRow[] = useMemo(() => {
    const stats = new Map(dashboard?.departments.map((d) => [d.id, d]));
    const totalBudget = Number(dashboard?.total_budget ?? 0);
    const list = departments
      .filter((item) => matches(item.name, item.code, item.office, item.description))
      .map((department) => {
        const stat = stats.get(department.id);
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

  const safeDeptPage = Math.min(deptPage, Math.max(1, Math.ceil(departmentRows.length / deptPageSize)));
  const pagedDepartments = departmentRows.slice(
    (safeDeptPage - 1) * deptPageSize,
    safeDeptPage * deptPageSize,
  );
  const visibleCount = departmentRows.length;
  const hasFilter = Boolean(query);
  const [editing, setEditing] = useState<Department | "new" | null>(null);
  const [deleting, setDeleting] = useState<DepartmentRow | null>(null);

  function exportDirectoryCsv() {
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
  }

  return (
    <>
      <DirectoryHeading
        title="部门管理"
        count={visibleCount}
        unit="个"
        newLabel="新增部门"
        onNew={admin ? () => setEditing("new") : undefined}
        onExport={exportDirectoryCsv}
      />
      {loading ? (
        <TableSkeleton rows={5} />
      ) : (
        <div className="departments-workspace">
          <div className="surface directory-bar">
            <div className="search-box directory-bar-search">
              <Search size={15} strokeWidth={1.85} aria-hidden="true" />
              <Input
                type="text"
                aria-label="筛选部门"
                placeholder="筛选部门名称、编号、地点或备注"
                value={keyword}
                onChange={(event) => {
                  const value = event.target.value;
                  setKeyword(value);
                  setDeptPage(1);
                }}
              />
              {keyword && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="清空搜索"
                  onClick={() => {
                    setKeyword("");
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
                edit={admin ? setEditing : undefined}
                onDelete={admin ? setDeleting : undefined}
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
                      {pagedDepartments.map((row) => {
                        const { department, projectCount, totalBudget } = row;
                        return (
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
                              <div className="row-actions-group">
                                <button
                                  type="button"
                                  className="row-edit-button"
                                  onClick={() => setEditing(department)}
                                  aria-label={`编辑${department.name}`}
                                >
                                  <Pencil size={13} strokeWidth={1.75} aria-hidden="true" /> 编辑
                                </button>
                                <button
                                  type="button"
                                  className="row-delete-button"
                                  onClick={() => setDeleting(row)}
                                  aria-label={`删除${department.name}`}
                                >
                                  <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" /> 删除
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                        );
                      })}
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
      )}
      {editing && (
        <Suspense fallback={<DialogLoading onClose={() => setEditing(null)} />}>
          <DirectoryEditor
            kind="departments"
            editing={editing}
            departments={departments}
            onClose={() => setEditing(null)}
            reload={reload}
            notify={notify}
          />
        </Suspense>
      )}
      {deleting && admin && (
        <DeleteDepartmentModal
          row={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(department) => {
            setDeleting(null);
            notify(`已删除部门「${department.name}」`, "success");
            reload();
          }}
          onMissing={() => {
            setDeleting(null);
            notify("该部门已不存在，列表已更新", "info");
            reload();
          }}
        />
      )}
    </>
  );
}

function DeleteDepartmentModal({
  row,
  onClose,
  onDeleted,
  onMissing,
}: {
  row: DepartmentRow;
  onClose: () => void;
  onDeleted: (department: Department) => void;
  onMissing: () => void;
}) {
  const { department, projectCount } = row;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirmDelete() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/departments/${department.id}`, send("DELETE"));
      onDeleted(department);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        onMissing();
        return;
      }
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title="删除部门"
      subtitle="仅允许删除无关联科研项目、科研人员及工号流水记录的部门。"
      onClose={onClose}
    >
      <div className="form-body">
        <div className="confirm-delete-body">
          <div className="confirm-delete-card">
            <strong>{department.name}</strong>
            <div className="confirm-delete-meta">
              <span>编号：{department.code}</span>
              <span>办公地点：{department.office || "未填写"}</span>
              <span>关联项目：{projectCount} 项</span>
            </div>
          </div>
          <p className="confirm-delete-notice">
            {projectCount > 0
              ? `当前统计该部门仍关联 ${projectCount} 个科研项目，需先处理关联记录后方可删除。`
              : "确认删除后该部门记录将永久清除且无法恢复；若仍存在科研人员或历史工号流水记录，系统将阻止删除。"}
          </p>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
      </div>
      <div className="modal-actions">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
          取消
        </Button>
        <Button type="button" variant="danger" disabled={busy} onClick={confirmDelete}>
          {busy ? "删除中…" : "确认删除"}
        </Button>
      </div>
    </Modal>
  );
}
