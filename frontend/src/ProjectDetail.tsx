import { useEffect, useState } from "react";
import { ExternalLink, Pencil } from "lucide-react";
import {
  api,
  auditStatusOf,
  canEditProjectInfo,
  canManageClosure,
  isOwnProject,
  messageOf,
  money,
  type History,
  type Project,
  type User,
} from "./api";
import { DialogFrame } from "./components/ui/DialogFrame";
import { Badge, ErrorNotice, Status, detailValue } from "./components/ui/primitives";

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

export default function ProjectDetail({
  project,
  user,
  version = 0,
  onClose,
  onEdit,
  onClosure,
}: {
  project: Project;
  user: User;
  version?: number;
  onClose: () => void;
  onEdit: () => void;
  onClosure: () => void;
}) {
  const isAdmin = user.role === "admin";
  const ownProject = isOwnProject(user, project);
  const canEdit = canEditProjectInfo(user, project);
  const canClosure = canManageClosure(user, project);
  const currentAudit = auditStatusOf(project);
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
  }, [project.project_no, project.closure?.audit_status, version]);
  const closure = project.closure;
  const closureActionLabel = isAdmin
    ? currentAudit === "pending"
      ? "审计审核"
      : closure
        ? "编辑"
        : "填写"
    : currentAudit === "fail"
      ? "重新提交结题"
      : currentAudit === "pending"
        ? "编辑结题申请"
        : "提交结题";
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
              <Status status={currentAudit} emptyAsDash />
            </div>
          </div>
        </div>
      }
    >
      <div className="drawer-scroll">
        <div className="detail-section">
          <div className="detail-section-head">
            <h4>基本信息</h4>
            {canEdit ? (
              <button onClick={onEdit}>
                <Pencil size={14} strokeWidth={1.75} /> 编辑
              </button>
            ) : ownProject && (currentAudit === "pending" || currentAudit === "pass") ? (
              <span className="detail-lock-note">
                {currentAudit === "pass" ? "已通过审计，信息已锁定" : "待审计中，基本信息已锁定"}
              </span>
            ) : null}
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
            {canClosure ? (
              <button onClick={onClosure}>
                <Pencil size={14} strokeWidth={1.75} /> {closureActionLabel}
              </button>
            ) : ownProject && currentAudit === "pass" ? (
              <span className="detail-lock-note">已通过经费审计</span>
            ) : null}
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
