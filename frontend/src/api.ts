export type UserRole = "admin" | "researcher";
export type User = {
  username: string;
  role: UserRole;
  researcher_id: number | null;
  researcher_name: string | null;
  employee_no: string | null;
  department_id: number | null;
  department_name: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
};
export type PublicDepartment = {
  id: number;
  code: string;
  name: string;
};
export type Department = {
  id: number;
  code: string;
  name: string;
  office: string | null;
  description: string | null;
};
export type Researcher = {
  id: number;
  employee_no: string;
  name: string;
  department_id: number;
  title: string | null;
  email?: string | null;
  phone?: string | null;
  joined_at?: string | null;
};
export type ResearcherWithStats = Researcher & { project_count: number; total_budget: string };
export const researcherTitles = ["教授", "副教授", "讲师", "助教", "研究员", "副研究员"] as const;
export type ResearcherTitle = (typeof researcherTitles)[number];
export const projectLevels = ["国家级", "省部级", "市级", "校级"];
export type AuditStatus = "none" | "pending" | "pass" | "fail";
export type Closure = {
  actual_end_date: string | null;
  completion_summary: string | null;
  audit_status: AuditStatus;
  report_url: string | null;
  grade: string | null;
  evaluation: string | null;
};
export type Project = {
  project_no: string;
  name: string;
  department_id: number;
  department_name: string;
  leader_id: number;
  leader_name: string;
  start_date: string | null;
  end_date: string | null;
  main_member_count: number | null;
  commissioning_org: string | null;
  project_type: string;
  level: string;
  discipline: string | null;
  contract_url: string | null;
  budget: string;
  closure: Closure | null;
};
export type Page = {
  items: Project[];
  total: number;
  page: number;
  page_size: number;
};
export type Dashboard = {
  project_count: number;
  total_budget: string;
  closed_count: number;
  pending_audit_count: number;
  audit_counts: Record<AuditStatus, number>;
  level_counts: Record<string, number>;
  departments: { id: number; name: string; project_count: number; total_budget: string }[];
};
export type History = {
  id: number;
  old_status: AuditStatus | null;
  new_status: AuditStatus;
  changed_at: string;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    let message = response.status === 429 ? "请求过于频繁，请稍后重试" : `请求失败（${response.status}）`;
    try {
      const data = await response.json();
      if (typeof data.detail === "string") message = data.detail;
      else if (Array.isArray(data.detail)) {
        const names: Record<string, string> = {
          username: "用户名",
          password: "密码",
          invite_code: "注册邀请码",
          current_password: "当前密码",
          new_password: "新密码",
          is_active: "账号状态",
          name: "名称",
          title: "职称",
          email: "电子邮箱",
          phone: "联系电话",
          joined_at: "入职日期",
          start_date: "开始日期",
          end_date: "结束日期",
          actual_end_date: "实际结束日期",
          main_member_count: "主要承担人数",
          budget: "经费总额",
          contract_url: "合同链接",
          report_url: "结题报告链接",
          department_id: "所属部门",
          leader_id: "负责人",
          employee_no: "工号",
          code: "部门编号",
          audit_status: "经费审计状态",
        };
        const fields = [
          ...new Set(
            data.detail
              .map(
                (item: { loc?: (string | number)[] }) =>
                  names[String(item.loc?.at(-1))],
              )
              .filter(Boolean),
          ),
        ];
        const customMessages = data.detail
          .map((item: { msg?: string }) =>
            typeof item.msg === "string" && item.msg.startsWith("Value error, ")
              ? item.msg.slice("Value error, ".length)
              : "",
          )
          .filter((text: string) => /[\u4e00-\u9fff]/.test(text));
        message = customMessages.length
          ? customMessages[0]
          : fields.length
            ? `请检查${fields.join("、")}是否符合要求`
            : "提交的数据不符合要求，请检查填写内容";
      }
    } catch {
      /* use status */
    }
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  const content = await response.text();
  return content ? (JSON.parse(content) as T) : (undefined as T);
}
export const send = (method: string, data?: unknown): RequestInit => ({
  method,
  ...(data === undefined ? {} : { body: JSON.stringify(data) }),
});
export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "请求失败，请稍后重试";
export const money = (value: string | number | null | undefined) =>
  new Intl.NumberFormat("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
export const auditLabel: Record<AuditStatus, string> = {
  none: "未申请",
  pending: "待审计",
  pass: "已通过",
  fail: "未通过",
};

export const auditStatusOf = (project: Project): AuditStatus =>
  project.closure?.audit_status ?? "none";

export const isClosedProject = (project: Project) =>
  Boolean(project.closure?.actual_end_date) &&
  project.closure?.audit_status === "pass";

export const isOwnProject = (user: User, project: Project) =>
  user.role === "researcher" &&
  user.researcher_id !== null &&
  project.leader_id === user.researcher_id;

export const canEditProjectInfo = (user: User, project: Project) => {
  if (user.role === "admin") return true;
  if (!isOwnProject(user, project)) return false;
  const status = auditStatusOf(project);
  return status !== "pending" && status !== "pass";
};

export const canManageClosure = (user: User, project: Project) => {
  if (user.role === "admin") return true;
  if (!isOwnProject(user, project)) return false;
  return auditStatusOf(project) !== "pass";
};

export async function fetchAllProjects(filters: URLSearchParams): Promise<Project[]> {
  const params = new URLSearchParams(filters);
  const pageSize = 100;
  params.set("page_size", String(pageSize));
  params.set("page", "1");
  const first = await api<Page>(`/projects?${params}`);
  const items = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / pageSize); page++) {
    params.set("page", String(page));
    const next = await api<Page>(`/projects?${params}`);
    items.push(...next.items);
  }
  return items;
}
