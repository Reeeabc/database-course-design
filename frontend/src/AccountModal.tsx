import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, UserRound } from "lucide-react";
import { api, messageOf, send, type User } from "./api";
import { Modal } from "./components/ui/DialogFrame";
import * as Dialog from "./components/ui/dialog";
import { Button, ErrorNotice, Field, Input } from "./components/ui/primitives";
import { SegmentedControl, type SegmentedOption } from "./components/ui/SegmentedControl";
import { type ToastTone } from "./components/ui/Toast";

type AccountTab = "profile" | "password";

const researcherTabOptions: SegmentedOption<AccountTab>[] = [
  { value: "profile", label: "个人资料", icon: <UserRound size={14} strokeWidth={1.9} aria-hidden="true" /> },
  { value: "password", label: "修改密码", icon: <KeyRound size={14} strokeWidth={1.9} aria-hidden="true" /> },
];

export default function AccountModal({
  user,
  onClose,
  onUserSynced,
  onProfileSaved,
  notify,
}: {
  user: User;
  onClose: () => void;
  onUserSynced: (user: User) => void;
  onProfileSaved: (user: User) => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const isResearcher = user.role === "researcher" && user.researcher_id !== null;
  const minPasswordLength = user.role === "admin" ? 12 : 8;
  const [tab, setTab] = useState<AccountTab>(isResearcher ? "profile" : "password");

  const [phone, setPhone] = useState(user.phone ?? "");
  const [email, setEmail] = useState(user.email ?? "");
  const profileDirtyRef = useRef(false);
  const syncedCallbackRef = useRef(onUserSynced);
  syncedCallbackRef.current = onUserSynced;

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<User>("/auth/me")
      .then((fresh) => {
        if (!active) return;
        syncedCallbackRef.current(fresh);
        if (!profileDirtyRef.current) {
          setPhone(fresh.phone ?? "");
          setEmail(fresh.email ?? "");
        }
      })
      .catch(() => {
        /* Retain already loaded user info if background sync fails */
      });
    return () => {
      active = false;
    };
  }, []);

  async function submitProfile(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const updated = await api<User>(
        "/auth/profile",
        send("PATCH", { phone, email }),
      );
      profileDirtyRef.current = false;
      onProfileSaved(updated);
      notify("个人联系方式已更新", "success");
      onClose();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (!currentPassword) {
      setError("请输入当前密码");
      return;
    }
    if (newPassword.length < minPasswordLength) {
      setError(
        user.role === "admin"
          ? `管理员新密码长度需为 ${minPasswordLength} 至 512 位`
          : `新密码长度需为 ${minPasswordLength} 至 512 位`,
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    if (newPassword === currentPassword) {
      setError("新密码不能与当前密码相同");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/auth/change-password", send("POST", {
        current_password: currentPassword,
        new_password: newPassword,
      }));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      notify("登录密码已更新，下次登录请使用新密码", "success");
      onClose();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const displayName = user.researcher_name || user.username;

  return (
    <Modal
      title={isResearcher ? "个人中心" : "账号设置"}
      subtitle={
        isResearcher
          ? "查看只读科研人员档案、自维护联系方式或修改登录密码"
          : "查看系统管理员账号信息并修改登录密码"
      }
      onClose={onClose}
    >
      {isResearcher && (
        <div className="account-tabs">
          <SegmentedControl
            mode="filter"
            ariaLabel="切换个人中心功能页"
            options={researcherTabOptions}
            value={tab}
            onChange={(next) => {
              setTab(next);
              setError("");
            }}
          />
        </div>
      )}

      {isResearcher && tab === "profile" ? (
        <form onSubmit={submitProfile}>
          <div className="form-body">
            <div className="account-identity-card">
              <div className="account-identity-head">
                <span className="topbar-avatar topbar-avatar-researcher" aria-hidden="true">
                  {displayName.slice(0, 1).toUpperCase()}
                </span>
                <div className="account-identity-main">
                  <div className="account-identity-title">
                    <strong>{displayName}</strong>
                    <span className="account-role-pill account-role-researcher">科研人员</span>
                  </div>
                  <small>登录用户名：{user.username}</small>
                </div>
              </div>
              <dl className="account-meta-grid">
                <div>
                  <dt>姓名</dt>
                  <dd>{user.researcher_name || "—"}</dd>
                </div>
                <div>
                  <dt>工号</dt>
                  <dd className="account-mono">{user.employee_no || "—"}</dd>
                </div>
                <div>
                  <dt>所属部门</dt>
                  <dd>{user.department_name || "—"}</dd>
                </div>
                <div>
                  <dt>职称</dt>
                  <dd>{user.title || "暂未设置"}</dd>
                </div>
              </dl>
              <p className="account-meta-hint">
                姓名、工号、所属部门与职称由系统或管理员统一维护，此处仅支持自助修改本人联系方式。
              </p>
            </div>

            <div className="form-section-title section-spaced">联系方式</div>
            <div className="form-grid">
              <Field label="联系电话">
                <Input
                  type="tel"
                  maxLength={30}
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => {
                    profileDirtyRef.current = true;
                    setPhone(e.target.value);
                  }}
                  placeholder="选填，如手机号或办公电话"
                />
              </Field>
              <Field label="电子邮箱">
                <Input
                  type="email"
                  maxLength={254}
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    profileDirtyRef.current = true;
                    setEmail(e.target.value);
                  }}
                  placeholder="name@example.edu.cn"
                />
              </Field>
            </div>
            {error && <ErrorNotice>{error}</ErrorNotice>}
          </div>
          <div className="modal-actions">
            <Dialog.Close asChild>
              <Button type="button" variant="secondary">关闭</Button>
            </Dialog.Close>
            <Button disabled={busy}>{busy ? "保存中…" : "保存联系方式"}</Button>
          </div>
        </form>
      ) : (
        <form onSubmit={submitPassword}>
          <div className="form-body">
            {!isResearcher && (
              <div className="account-identity-card">
                <div className="account-identity-head">
                  <span className="topbar-avatar" aria-hidden="true">
                    {displayName.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="account-identity-main">
                    <div className="account-identity-title">
                      <strong>{user.username}</strong>
                      <span className="account-role-pill">系统管理员</span>
                    </div>
                    <small>在此修改本人的登录密码。科研人员账号和注册邀请码请前往「账号管理」。</small>
                  </div>
                </div>
              </div>
            )}

            <div className={`form-section-title ${!isResearcher ? "section-spaced" : ""}`}>
              修改登录密码
            </div>
            <div className="account-password-fields">
              <Field label="当前密码" required>
                <Input
                  type="password"
                  required
                  maxLength={512}
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="请输入当前登录密码"
                />
              </Field>
              <Field
                label="新密码"
                required
                hint={`${minPasswordLength}–512 位，首尾空格将作为密码的一部分保留`}
              >
                <Input
                  type="password"
                  required
                  minLength={minPasswordLength}
                  maxLength={512}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={`请输入至少 ${minPasswordLength} 位新密码`}
                />
              </Field>
              <Field label="确认新密码" required>
                <Input
                  type="password"
                  required
                  minLength={minPasswordLength}
                  maxLength={512}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="请再次输入新密码"
                />
              </Field>
            </div>
            {error && <ErrorNotice>{error}</ErrorNotice>}
          </div>
          <div className="modal-actions">
            <Dialog.Close asChild>
              <Button type="button" variant="secondary">取消</Button>
            </Dialog.Close>
            <Button disabled={busy}>{busy ? "提交中…" : "更新密码"}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
