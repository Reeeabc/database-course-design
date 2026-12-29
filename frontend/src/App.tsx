import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import { matchRoutes, Navigate, useLocation } from "react-router";
import { Check, CheckCircle2, CircleHelp, Copy, FlaskConical, UserPlus, LogIn } from "lucide-react";
import {
  api,
  ApiError,
  messageOf,
  researcherTitles,
  send,
  type Dashboard,
  type Page,
  type PublicDepartment,
  type ResearcherTitle,
  type User,
} from "./api";
import { Button, ErrorNotice, Field, Input, Select } from "./components/ui/primitives";
import { SegmentedControl, type SegmentedOption } from "./components/ui/SegmentedControl";
import { ToastViewport, useToasts, type ToastTone } from "./components/ui/Toast";
import { useApiResource } from "./useApiResource";
import { useRealtimeSync } from "./useRealtimeSync";
import { screenPaths, screenRoutes, type Screen } from "./workspaceRoutes";

const Workspace = lazy(() => import("./Workspace"));

type AuthMode = "login" | "register";
const authModeOptions: SegmentedOption<AuthMode>[] = [
  { value: "login", label: "账号登录", icon: <LogIn size={14} strokeWidth={1.9} aria-hidden="true" /> },
  { value: "register", label: "科研人员注册", icon: <UserPlus size={14} strokeWidth={1.9} aria-hidden="true" /> },
];

function AppLoading() {
  return (
    <div className="app-loading" role="status">
      <FlaskConical size={24} strokeWidth={1.75} /> 正在进入工作空间…
    </div>
  );
}

function SignedInWorkspace({ screen, user, onUserUpdate, logout, notify }: {
  screen: Screen;
  user: User;
  onUserUpdate: (user: User) => void;
  logout: () => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => {
    setVersion((previous) => previous + 1);
  }, []);
  useRealtimeSync(refresh);
  const statistics = useApiResource<Dashboard>(
    screen === "overview" || screen === "departments" ? "/dashboard" : null,
    version,
  );
  const recentProjects = useApiResource<Page>(
    screen === "overview" ? "/projects?sort=pending_first&page_size=5" : null,
    version,
  );
  useEffect(() => {
    if (screen !== "overview") return;
    // Start these downloads while the dashboard request and the workspace module load.
    void import("./Overview").catch(() => {});
    void import("./Chart").catch(() => {});
  }, [screen]);

  return (
    <Suspense fallback={<AppLoading />}>
      <Workspace
        screen={screen}
        user={user}
        onUserUpdate={onUserUpdate}
        logout={logout}
        notify={notify}
        statistics={statistics}
        recentProjects={recentProjects}
        version={version}
        refresh={refresh}
      />
    </Suspense>
  );
}

function AuthGate({ onLogin, notify }: {
  onLogin: (user: User, isNewRegistration?: boolean) => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);

  const [departments, setDepartments] = useState<PublicDepartment[]>([]);
  const [inviteRequired, setInviteRequired] = useState(false);
  const [registrationLoading, setRegistrationLoading] = useState(true);
  const [registrationError, setRegistrationError] = useState("");
  const [reg, setReg] = useState({
    username: "",
    password: "",
    confirmPassword: "",
    invite_code: "",
    name: "",
    department_id: "",
    title: "讲师" as ResearcherTitle,
    email: "",
    phone: "",
  });
  const [registeredUser, setRegisteredUser] = useState<User | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (mode !== "register") return;
    let current = true;
    setRegistrationLoading(true);
    setRegistrationError("");
    Promise.all([
      api<PublicDepartment[]>("/auth/departments"),
      api<{ invite_required: boolean }>("/auth/registration-config"),
    ])
      .then(([list, config]) => {
        if (!current) return;
        setDepartments(list);
        setInviteRequired(config.invite_required);
      })
      .catch((e) => {
        if (current) setRegistrationError(messageOf(e));
      })
      .finally(() => {
        if (current) setRegistrationLoading(false);
      });
    return () => {
      current = false;
    };
  }, [mode]);

  const selectedDept = departments.find((item) => String(item.id) === reg.department_id);
  const previewYear = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
  }).format(new Date());
  const employeeNoPreview = selectedDept
    ? `${selectedDept.code.trim().toUpperCase().slice(0, 12)}${previewYear}xxx`
    : "选择所属部门后自动生成";

  async function submitLogin(event: FormEvent) {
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

  async function submitRegister(event: FormEvent) {
    event.preventDefault();
    if (registrationLoading || registrationError) return;
    if (reg.password.length < 8) {
      setError("密码长度至少为 8 位");
      return;
    }
    if (reg.password !== reg.confirmPassword) {
      setError("两次输入的密码不一致");
      return;
    }
    if (!reg.department_id) {
      setError("请选择所属部门");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await api<User>(
        "/auth/register",
        send("POST", {
          ...(inviteRequired ? { invite_code: reg.invite_code } : {}),
          username: reg.username,
          password: reg.password,
          name: reg.name,
          department_id: Number(reg.department_id),
          title: reg.title,
          email: reg.email,
          phone: reg.phone,
        }),
      );
      setRegisteredUser(created);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403 && e.message.includes("邀请码")) {
        setInviteRequired(true);
      }
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function copyEmployeeNo(employeeNo: string) {
    try {
      await navigator.clipboard.writeText(employeeNo);
      setCopied(true);
      notify(`已复制工号 ${employeeNo}`, "info");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      notify("复制失败，请手动记录工号", "error");
    }
  }

  if (registeredUser) {
    return (
      <main className="login-page">
        <section className="login-form-panel" aria-labelledby="register-success-title">
          <div className="login-card register-success">
            <div className="register-success-icon" aria-hidden="true">
              <CheckCircle2 size={28} strokeWidth={1.9} />
            </div>
            <h1 id="register-success-title">注册成功</h1>
            <p className="register-success-desc">
              系统已为您建立科研人员档案并按所属部门自动分配工号，请妥善保存。
            </p>
            <div className="register-receipt">
              <div className="register-receipt-highlight">
                <span>系统分配工号</span>
                <div className="register-receipt-code-row">
                  <strong>{registeredUser.employee_no}</strong>
                  {registeredUser.employee_no && (
                    <button
                      type="button"
                      className="button button-secondary button-sm"
                      onClick={() => copyEmployeeNo(registeredUser.employee_no!)}
                    >
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                      {copied ? "已复制" : "复制"}
                    </button>
                  )}
                </div>
              </div>
              <dl className="register-receipt-grid">
                <div>
                  <dt>科研人员姓名</dt>
                  <dd>{registeredUser.researcher_name}</dd>
                </div>
                <div>
                  <dt>登录用户名</dt>
                  <dd>{registeredUser.username}</dd>
                </div>
                <div>
                  <dt>所属部门</dt>
                  <dd>{registeredUser.department_name}</dd>
                </div>
                <div>
                  <dt>系统角色</dt>
                  <dd>科研人员（项目负责人）</dd>
                </div>
              </dl>
            </div>
            <Button
              type="button"
              className="login-submit"
              onClick={() => onLogin(registeredUser, true)}
            >
              立即进入工作台
            </Button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <section
        className={`login-form-panel ${mode === "register" ? "login-form-panel-wide" : ""}`}
        aria-labelledby="login-title"
      >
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
          <div className="login-mode-switch">
            <SegmentedControl
              mode="filter"
              ariaLabel="切换登录或注册"
              options={authModeOptions}
              value={mode}
              onChange={(next) => {
                if (next === mode) return;
                if (next === "register") setRegistrationLoading(true);
                else setReg((prev) => ({ ...prev, invite_code: "" }));
                setMode(next);
                setError("");
              }}
            />
          </div>
          {mode === "login" ? (
            <form className="login-form" onSubmit={submitLogin}>
              <Field label="用户名" required>
                <Input
                  autoFocus
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="请输入用户名"
                  required
                />
              </Field>
              <Field label="密码" required>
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
          ) : (
            <form className="login-form" onSubmit={submitRegister}>
              <div className="register-grid">
                <Field label="姓名" required>
                  <Input
                    autoFocus
                    required
                    maxLength={30}
                    value={reg.name}
                    onChange={(e) => setReg((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="请输入真实姓名"
                  />
                </Field>
                <Field label="职称" required>
                  <Select
                    required
                    value={reg.title}
                    onChange={(e) =>
                      setReg((prev) => ({ ...prev, title: e.target.value as ResearcherTitle }))
                    }
                  >
                    {researcherTitles.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="所属部门" required>
                  <Select
                    required
                    value={reg.department_id}
                    onChange={(e) => setReg((prev) => ({ ...prev, department_id: e.target.value }))}
                    disabled={registrationLoading}
                  >
                    <option value="">{registrationLoading ? "正在加载部门…" : "请选择所属部门"}</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}（{dept.code}）
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="工号（系统自动分配）">
                  <div className="employee-no-preview" aria-live="polite">
                    {employeeNoPreview}
                  </div>
                </Field>
                <Field label="登录用户名" required wide={!inviteRequired}
                  hint={inviteRequired ? "3–50 位，支持字母、数字及 _ - ." : "3–50 位，支持字母、数字、下划线、短横线和点号"}>
                  <Input
                    required
                    minLength={3}
                    maxLength={50}
                    autoComplete="username"
                    value={reg.username}
                    onChange={(e) => setReg((prev) => ({ ...prev, username: e.target.value }))}
                    placeholder="如：zhangsan"
                  />
                </Field>
                {inviteRequired && (
                  <Field label="注册邀请码" required>
                    <Input
                      type="password"
                      required
                      maxLength={128}
                      autoComplete="off"
                      placeholder="请输入管理员提供的邀请码"
                      value={reg.invite_code}
                      onChange={(e) => setReg((prev) => ({ ...prev, invite_code: e.target.value }))}
                    />
                  </Field>
                )}
                <Field label="登录密码" required hint="至少 8 位">
                  <Input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={reg.password}
                    onChange={(e) => setReg((prev) => ({ ...prev, password: e.target.value }))}
                    placeholder="请输入密码"
                  />
                </Field>
                <Field label="确认密码" required>
                  <Input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={reg.confirmPassword}
                    onChange={(e) => setReg((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                    placeholder="请再次输入密码"
                  />
                </Field>
                <Field label="电子邮箱（选填）">
                  <Input
                    type="email"
                    maxLength={254}
                    value={reg.email}
                    onChange={(e) => setReg((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder="name@example.edu.cn"
                  />
                </Field>
                <Field label="联系电话（选填）">
                  <Input
                    maxLength={30}
                    value={reg.phone}
                    onChange={(e) => setReg((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="选填"
                  />
                </Field>
              </div>
              {registrationError && (
                <ErrorNotice>
                  注册信息加载失败，请切换到登录后重试。{registrationError}
                </ErrorNotice>
              )}
              {error && <ErrorNotice>{error}</ErrorNotice>}
              <Button disabled={busy || registrationLoading || Boolean(registrationError)} className="login-submit">
                {busy ? "正在提交注册…" : "注册并生成工号"}
              </Button>
            </form>
          )}
          <div className="login-form-foot">
            <CircleHelp size={14} strokeWidth={1.75} aria-hidden="true" />
            {mode === "login"
              ? "科研人员可切换上方自助注册；系统管理员账号由系统统一发放"
              : "仅支持科研人员自助注册，工号按所选部门自动生成且终身唯一"}
          </div>
        </div>
      </section>
    </main>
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
      if (e instanceof ApiError && e.status === 401) setUser(null);
      else setError(messageOf(e));
    }
  }
  if (loading) return <AppLoading />;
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
        screen && (screen !== "accounts" || user.role === "admin") ? (
          <SignedInWorkspace
            screen={screen}
            user={user}
            onUserUpdate={setUser}
            logout={logout}
            notify={notify}
          />
        ) : (
          <Navigate to={screenPaths.overview} replace />
        )
      ) : (
        <AuthGate
          notify={notify}
          onLogin={(value, isNewRegistration) => {
            setError("");
            setUser(value);
            const displayName = value.researcher_name || value.username;
            notify(
              isNewRegistration
                ? `欢迎加入，${displayName}（工号 ${value.employee_no}）`
                : `欢迎回来，${displayName}`,
              "success",
            );
          }}
        />
      )}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
