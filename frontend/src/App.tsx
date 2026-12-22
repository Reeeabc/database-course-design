import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { matchRoutes, Navigate, useLocation } from "react-router";
import { CircleHelp, FlaskConical, X } from "lucide-react";
import { api, ApiError, messageOf, send, type Dashboard, type Page, type User } from "./api";
import { Button, ErrorNotice, Field, Input } from "./components/ui/primitives";
import { ToastViewport, useToasts, type ToastTone } from "./components/ui/Toast";
import { useApiResource } from "./useApiResource";
import { screenPaths, screenRoutes, type Screen } from "./workspaceRoutes";

const Workspace = lazy(() => import("./Workspace"));

function AppLoading() {
  return (
    <div className="app-loading" role="status">
      <FlaskConical size={24} strokeWidth={1.75} /> 正在进入工作空间…
    </div>
  );
}

function SignedInWorkspace({ screen, user, logout, notify }: {
  screen: Screen;
  user: User;
  logout: () => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const [version, setVersion] = useState(0);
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
        logout={logout}
        notify={notify}
        statistics={statistics}
        recentProjects={recentProjects}
        version={version}
        refresh={() => setVersion((previous) => previous + 1)}
      />
    </Suspense>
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
        screen ? (
          <SignedInWorkspace screen={screen} user={user} logout={logout} notify={notify} />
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
