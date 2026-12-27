import { useState, type FormEvent } from "react";
import { api, auditStatusOf, messageOf, projectLevels, send, type AuditStatus, type Department, type Project, type Researcher, type User } from "./api";
import { DatePicker } from "./components/ui/DatePicker";
import { Modal } from "./components/ui/DialogFrame";
import * as Dialog from "./components/ui/dialog";
import { Button, ErrorNotice, Field, Input, Select } from "./components/ui/primitives";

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
  audit_status: "none",
  report_url: "",
  grade: "",
  evaluation: "",
};

const inputDate = (value: string | null | undefined) =>
  value ? value.slice(0, 10) : "";

export function ProjectForm({
  project,
  user,
  departments,
  researchers,
  lookupLoading,
  lookupError,
  retryLookups,
  onClose,
  onSaved,
}: {
  project: Project | null;
  user: User;
  departments: Department[];
  researchers: Researcher[];
  lookupLoading: boolean;
  lookupError: string;
  retryLookups: () => void;
  onClose: () => void;
  onSaved: (project: Project) => void;
}) {
  const isAdmin = user.role === "admin";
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
      : {
          ...emptyProject,
          department_id: !isAdmin && user.department_id ? String(user.department_id) : "",
          leader_id: !isAdmin && user.researcher_id ? String(user.researcher_id) : "",
        },
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const update = (key: keyof ProjectDraft, value: string) =>
    setDraft((previous) => ({ ...previous, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lookupLoading || lookupError) return;
    if (draft.end_date && draft.start_date && draft.end_date < draft.start_date) {
      setError("计划结束日期不能早于项目开始日期");
      return;
    }
    const existingActualEndDate = inputDate(project?.closure?.actual_end_date);
    if (existingActualEndDate && draft.start_date && draft.start_date > existingActualEndDate) {
      setError(`项目开始日期不能晚于实际结束日期（${existingActualEndDate}）`);
      return;
    }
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
            <Field label="项目名称" wide required>
              <Input
                required
                maxLength={60}
                value={draft.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder="请输入项目名称"
              />
            </Field>
            <Field label="所属部门" required>
              <Select
                required
                value={draft.department_id}
                onChange={(e) => update("department_id", e.target.value)}
              >
                <option value="">{lookupLoading ? "正在加载部门…" : "请选择部门"}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="项目负责人" required>
              {isAdmin ? (
                <Select
                  required
                  value={draft.leader_id}
                  onChange={(e) => update("leader_id", e.target.value)}
                >
                  <option value="">{lookupLoading ? "正在加载人员…" : "请选择负责人"}</option>
                  {researchers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}（{r.employee_no} ·{" "}
                      {departments.find((d) => d.id === r.department_id)?.name ||
                        "未设置部门"}
                      ）
                    </option>
                  ))}
                </Select>
              ) : (
                <div className="field-readonly">
                  {user.researcher_name || user.username}
                  {user.employee_no ? `（${user.employee_no}）` : ""}
                </div>
              )}
            </Field>
            <Field label="项目类型" required>
              <Select
                value={draft.project_type}
                onChange={(e) => update("project_type", e.target.value)}
              >
                <option>纵向</option>
                <option>横向</option>
              </Select>
            </Field>
            <Field label="项目级别" required>
              <Select
                value={draft.level}
                onChange={(e) => update("level", e.target.value)}
              >
                {projectLevels.map((x) => (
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
            <Field label="主要承担人数" required>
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
            <Field label="项目开始日期" required>
              <DatePicker
                required
                ariaLabel="项目开始日期"
                placeholder="选择开始日期"
                value={draft.start_date}
                max={inputDate(project?.closure?.actual_end_date) || undefined}
                onChange={(val) => update("start_date", val)}
              />
            </Field>
            <Field label="计划结束日期">
              <DatePicker
                ariaLabel="计划结束日期"
                placeholder="选择计划结束日期"
                value={draft.end_date}
                min={draft.start_date || undefined}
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
            <Field label="经费总额（万元）" required>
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
          {lookupError && (
            <ErrorNotice>
              {lookupError}
              <button type="button" className="button button-secondary button-sm" onClick={retryLookups}>重试</button>
            </ErrorNotice>
          )}
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <div className="modal-actions">
          <Dialog.Close asChild>
            <Button type="button" variant="secondary">取消</Button>
          </Dialog.Close>
          <Button disabled={busy || lookupLoading || Boolean(lookupError)}>{busy ? "保存中…" : "保存项目"}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function ClosureForm({
  project,
  user,
  onClose,
  onSaved,
}: {
  project: Project;
  user: User;
  onClose: () => void;
  onSaved: (project: Project) => void;
}) {
  const isAdmin = user.role === "admin";
  const currentStatus = auditStatusOf(project);
  const [draft, setDraft] = useState<ClosureDraft>(() =>
    project.closure
      ? {
          actual_end_date: inputDate(project.closure.actual_end_date),
          completion_summary: project.closure.completion_summary || "",
          audit_status:
            !isAdmin && currentStatus === "fail" ? "pending" : currentStatus,
          report_url: project.closure.report_url || "",
          grade: project.closure.grade || "",
          evaluation: project.closure.evaluation || "",
        }
      : emptyClosure,
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const update = (key: keyof ClosureDraft, value: string) =>
    setDraft((previous) => {
      const next = { ...previous, [key]: value };
      if (key === "audit_status" && value === "fail") {
        next.actual_end_date = "";
        next.grade = "";
      } else if (key === "actual_end_date" && !value) {
        next.grade = "";
      }
      return next;
    });
  const auditFailed = draft.audit_status === "fail";
  const gradeDisabled = !isAdmin || auditFailed || !draft.actual_end_date;

  const statusOptions: { value: AuditStatus; label: string }[] = isAdmin
    ? currentStatus === "none"
      ? [
          { value: "none", label: "未申请（空）" },
          { value: "pending", label: "待审计" },
        ]
      : currentStatus === "pending"
        ? [
            { value: "pending", label: "待审计" },
            { value: "pass", label: "已通过" },
            { value: "fail", label: "未通过" },
          ]
        : currentStatus === "pass"
          ? [
              { value: "pass", label: "已通过" },
              { value: "fail", label: "未通过" },
            ]
          : [
              { value: "fail", label: "未通过" },
              { value: "pending", label: "待审计" },
            ]
    : currentStatus === "fail"
      ? [{ value: "pending", label: "待审计（重新提交结题申请）" }]
      : [
          { value: "none", label: "未申请（进行中）" },
          { value: "pending", label: "待审计（提交结题申请）" },
        ];

  async function submit(event: FormEvent) {
    event.preventDefault();
    const startDate = inputDate(project.start_date);
    if (draft.actual_end_date && startDate && draft.actual_end_date < startDate) {
      setError(`实际结束日期不能早于项目开始日期（${startDate}）`);
      return;
    }
    if (draft.audit_status === "pass" && !draft.actual_end_date) {
      setError("经费审计通过时必须填写实际结束日期");
      return;
    }
    if (draft.audit_status === "fail" && (draft.actual_end_date || draft.grade)) {
      setError("经费审计未通过时，实际结束日期与结题评价必须为空");
      return;
    }
    if (!draft.actual_end_date && draft.grade) {
      setError("未填写实际结束日期时不能评定结题评价");
      return;
    }
    if (
      !draft.actual_end_date &&
      draft.audit_status === "none" &&
      !draft.grade &&
      !draft.completion_summary.trim() &&
      !draft.evaluation.trim() &&
      !draft.report_url.trim()
    ) {
      setError("请至少填写一项结题或审计信息");
      return;
    }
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
    <Modal
      title={isAdmin ? "结题与审计审核" : "提交结题申请"}
      subtitle={project.name}
      onClose={onClose}
      wide
    >
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="form-grid">
            {!isAdmin && currentStatus === "fail" && (
              <div className="closure-banner closure-banner-fail">
                <strong>上次经费审计未通过：</strong>
                {project.closure?.evaluation?.trim() || "请完善结题材料后重新提交待审计。"}
              </div>
            )}
            {isAdmin && currentStatus === "none" && (
              <div className="closure-banner closure-banner-info">
                该项目当前尚未申请经费审计，须先提交为「待审计」后方可审核为「已通过」或「未通过」。
              </div>
            )}
            {isAdmin && currentStatus === "fail" && (
              <div className="closure-banner closure-banner-info">
                该项目上次审计未通过，需等待负责人（或管理员）重新提交为「待审计」后方可审核通过。
              </div>
            )}
            <Field label="经费审计">
              <Select
                value={draft.audit_status}
                onChange={(e) => update("audit_status", e.target.value)}
              >
                {statusOptions.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="实际结束日期" required={draft.audit_status === "pass"}>
              <DatePicker
                required={draft.audit_status === "pass"}
                disabled={auditFailed}
                ariaLabel="实际结束日期"
                placeholder={auditFailed ? "审计未通过时清空" : "选择实际结束日期"}
                value={draft.actual_end_date}
                min={inputDate(project.start_date) || undefined}
                onChange={(val) => update("actual_end_date", val)}
              />
            </Field>
            <Field label="结题评价" hint={!isAdmin ? "由管理员审核时评定" : undefined}>
              <Select
                disabled={gradeDisabled}
                value={draft.grade}
                onChange={(e) => update("grade", e.target.value)}
              >
                <option value="">
                  {!isAdmin
                    ? "由管理员审核评定"
                    : gradeDisabled
                      ? "结题后再评定"
                      : "暂未评价"}
                </option>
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
            {auditFailed && (
              <p className="form-hint">
                审计未通过时将清空实际结束日期与结题评价，任务完成情况与报告链接会保留，可在下方评价内容中说明打回原因。
              </p>
            )}
            <Field label="任务完成情况" wide>
              <textarea
                rows={3}
                value={draft.completion_summary}
                onChange={(e) => update("completion_summary", e.target.value)}
                placeholder="记录项目任务完成情况"
              />
            </Field>
            <Field label="评价内容" wide hint={!isAdmin ? "由管理员审核时填写" : undefined}>
              <textarea
                rows={3}
                disabled={!isAdmin}
                value={draft.evaluation}
                onChange={(e) => update("evaluation", e.target.value)}
                placeholder={isAdmin ? "填写项目结题评价或审核意见" : "暂由管理员审核后填写"}
              />
            </Field>
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <div className="modal-actions">
          <Dialog.Close asChild>
            <Button type="button" variant="secondary">取消</Button>
          </Dialog.Close>
          <Button disabled={busy}>
            {busy
              ? "保存中…"
              : !isAdmin && draft.audit_status === "pending"
                ? "提交待审计"
                : "保存结题信息"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
