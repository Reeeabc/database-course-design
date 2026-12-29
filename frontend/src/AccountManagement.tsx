import { useState, type FormEvent } from "react";
import { KeyRound, Search, Ticket, UserCheck, UserX, X } from "lucide-react";
import { api, ApiError, messageOf, send } from "./api";
import { useApiResource } from "./useApiResource";
import { Modal } from "./components/ui/DialogFrame";
import { PaginationBar } from "./components/ui/PaginationBar";
import { SegmentedControl } from "./components/ui/SegmentedControl";
import { Button, Card, Empty, ErrorNotice, Field, Input, TableSkeleton } from "./components/ui/primitives";
import type { ToastTone } from "./components/ui/Toast";
import "./account-management.css";

type Account = {
  researcher_id: number;
  name: string;
  employee_no: string;
  department_name: string;
  account_id: number | null;
  username: string | null;
  is_active: boolean | null;
};
type Directory = {
  items: Account[];
  invite_required: boolean;
  invite_updated_at: string | null;
};
type Action =
  | { kind: "invite" }
  | { kind: "reset"; account: Account }
  | { kind: "status"; account: Account; nextActive: boolean };

const filters = ["全部", "已启用", "已停用", "未开通"] as const;
const options = filters.map((value) => ({ value, label: value }));
const statusOf = (item: Account) => item.account_id === null ? "未开通" : item.is_active ? "已启用" : "已停用";
const statusClass = (item: Account) => item.account_id === null ? "status-none" : item.is_active ? "status-pass" : "status-fail";

export default function AccountManagement({ version, notify }: {
  version: number;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const { data, error, retry } = useApiResource<Directory>("/auth/admin/accounts", version);
  const [action, setAction] = useState<Action | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<typeof filters[number]>("全部");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const keyword = query.trim().toLowerCase();
  const rows = (data?.items ?? []).filter((item) =>
    (filter === "全部" || statusOf(item) === filter) &&
    [item.name, item.username, item.employee_no, item.department_name].some((v) => v?.toLowerCase().includes(keyword)),
  );
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const inviteLabel = data?.invite_required ? "修改邀请码" : "设置邀请码";

  return (
    <>
      <div className="page-heading">
        <div className="page-heading-title"><h1>账号管理</h1></div>
        {data && <div className="page-heading-actions">
          <span className="invite-state">{data.invite_required ? "注册需邀请码" : "当前开放注册"}</span>
          <Button size="sm" onClick={() => setAction({ kind: "invite" })}><Ticket size={16} aria-hidden="true" />{inviteLabel}</Button>
        </div>}
      </div>
      {error ? <ErrorNotice>{error} <Button size="sm" variant="secondary" onClick={retry}>重试</Button></ErrorNotice>
        : !data ? <TableSkeleton /> : (
        <Card className="directory-surface account-directory">
          <div className="ledger-toolbar">
            <div className="ledger-toolbar-row">
              <SegmentedControl mode="filter" size="sm" ariaLabel="按账号状态筛选" options={options}
                value={filter} onChange={(v) => { setFilter(v); setPage(1); }} />
              <div className="search-box ledger-search">
                <Search size={15} aria-hidden="true" />
                <Input aria-label="搜索科研人员账号" placeholder="搜索姓名、用户名、工号或部门"
                  value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
                {query && <button type="button" className="search-clear" aria-label="清空搜索"
                  onClick={() => { setQuery(""); setPage(1); }}><X size={14} aria-hidden="true" /></button>}
              </div>
            </div>
          </div>
          {rows.length === 0 ? <Empty title="未找到科研人员" description="请检查搜索内容或调整账号状态筛选。" /> : (
            <>
              <div className="table-scroll" tabIndex={0} role="region" aria-label="科研人员账号列表">
                <table aria-label="科研人员账号">
                  <thead><tr>
                    <th scope="col">姓名</th><th scope="col">登录用户名</th><th scope="col">工号</th>
                    <th scope="col">所属部门</th><th scope="col">账号状态</th><th scope="col" className="table-actions">操作</th>
                  </tr></thead>
                  <tbody>
                    {rows.slice((current - 1) * size, current * size).map((item) => (
                      <tr key={item.researcher_id}>
                        <td><span className="leader"><span className="avatar-small" aria-hidden="true">{item.name[0]}</span>
                          <strong>{item.name}</strong></span></td>
                        <td className="account-login">{item.username ?? "—"}</td>
                        <td className="table-code">{item.employee_no}</td>
                        <td>{item.department_name}</td>
                        <td><span className={`status ${statusClass(item)}`}>
                          <span className="status-dot" aria-hidden="true" />{statusOf(item)}</span></td>
                        <td className={`table-actions${item.account_id === null ? " account-actions-empty" : ""}`}>
                          {item.account_id === null ? (
                            <span className="empty-value" title="尚未开通登录账号">—</span>
                          ) : item.is_active ? (
                            <div className="account-row-actions">
                              <Button size="sm" variant="secondary" className="account-action-reset"
                                aria-label={`重置密码：${item.name}`}
                                onClick={() => setAction({ kind: "reset", account: item })}>
                                <KeyRound size={14} aria-hidden="true" />重置密码
                              </Button>
                              <Button size="sm" variant="secondary" className="account-action-disable"
                                aria-label={`停用账号：${item.name}`}
                                onClick={() => setAction({ kind: "status", account: item, nextActive: false })}>
                                <UserX size={14} aria-hidden="true" />停用
                              </Button>
                            </div>
                          ) : (
                            <div className="account-row-actions">
                              <Button size="sm" variant="secondary" className="account-action-enable"
                                aria-label={`启用账号：${item.name}`}
                                onClick={() => setAction({ kind: "status", account: item, nextActive: true })}>
                                <UserCheck size={14} aria-hidden="true" />启用
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar total={rows.length} page={current} pageSize={size} onPageChange={setPage}
                onPageSizeChange={(v) => { setSize(v); setPage(1); }} />
            </>
          )}
        </Card>
      )}
      {action && (action.kind === "status" ? (
        <AccountStatusModal account={action.account} nextActive={action.nextActive}
          close={() => setAction(null)} onStale={retry} saved={() => {
            const { account, nextActive } = action;
            setAction(null);
            retry();
            notify(
              nextActive ? `${account.name}的账号已重新启用` : `${account.name}的账号已停用，原会话已失效`,
              "success",
            );
          }} />
      ) : (
        <CredentialForm action={action} inviteLabel={inviteLabel} updated={data?.invite_updated_at}
          close={() => setAction(null)} onStale={retry} saved={() => {
            setAction(null);
            if (action.kind === "invite") retry();
            notify(
              action.kind === "invite"
                ? "新邀请码已生效"
                : `${action.account.name}的密码已重置，请使用新密码重新登录`,
              "success",
            );
          }} />
      ))}
    </>
  );
}

function AccountStatusModal({ account, nextActive, close, onStale, saved }: {
  account: Account;
  nextActive: boolean;
  close: () => void;
  onStale: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const current_password = String(values.get("admin"));
    setError("");
    setBusy(true);
    try {
      await api(
        `/auth/admin/accounts/${account.account_id}/status`,
        send("PATCH", {
          current_password,
          researcher_id: account.researcher_id,
          is_active: nextActive,
        }),
      );
      saved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) onStale();
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={nextActive ? "启用账号" : "停用账号"}
      onClose={close}
      subtitle={
        nextActive
          ? "重新启用后该科研人员可使用原账号和密码登录，停用前的旧会话不会恢复。"
          : "停用后该科研人员将无法登录，已登录的旧会话将立即失效。"
      }
    >
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="account-password-fields">
            <div className="account-identity-card">
              <div className="account-identity-head">
                <span className="topbar-avatar" aria-hidden="true">{account.name[0]}</span>
                <div className="account-identity-main">
                  <div className="account-identity-title">
                    <strong>{account.name}（{account.username}）</strong>
                    <span className={`status ${statusClass(account)}`}>
                      <span className="status-dot" aria-hidden="true" />{statusOf(account)}
                    </span>
                  </div>
                  <small>{account.employee_no} · {account.department_name}</small>
                </div>
              </div>
            </div>
            <p className={`account-status-notice ${nextActive ? "account-status-notice-enable" : "account-status-notice-disable"}`}>
              {nextActive
                ? "启用仅恢复该账号的登录权限，保留原密码、人员绑定及全部项目数据。"
                : "停用将保留原账号、密码、人员绑定与项目数据，后续可随时重新启用。"}
            </p>
            <Field label="管理员当前密码" required>
              <Input name="admin" type="password" autoComplete="current-password" maxLength={512} autoFocus required />
            </Field>
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <div className="modal-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>取消</Button>
          <Button className={nextActive ? "" : "button-danger"} disabled={busy}>
            {busy ? "保存中…" : nextActive ? "确认启用" : "确认停用"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CredentialForm({ action, inviteLabel, updated, close, onStale, saved }: {
  action: Extract<Action, { kind: "invite" | "reset" }>;
  inviteLabel: string;
  updated?: string | null;
  close: () => void;
  onStale: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const invite = action.kind === "invite";
  const label = invite ? "新邀请码" : "新密码";
  const max = invite ? 128 : 512;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const current_password = String(values.get("admin"));
    const read = (key: string) => {
      const value = String(values.get(key));
      return invite ? value.trim() : value;
    };
    const secret = read("secret");
    if (Array.from(secret).length < 8) return setError(`${label}至少需要 8 个字符`);
    if (secret !== read("confirm")) return setError(`两次输入的${label}不一致`);
    setError("");
    setBusy(true);
    try {
      if (invite) {
        await api("/auth/admin/registration-invite", send("PUT", { current_password, invite_code: secret }));
      } else {
        await api(`/auth/admin/accounts/${action.account.account_id}/reset-password`,
          send("POST", { current_password, new_password: secret, researcher_id: action.account.researcher_id }));
      }
      saved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) onStale();
      setError(messageOf(e));
      setBusy(false);
    }
  }
  return (
    <Modal title={invite ? inviteLabel : "重置密码"} onClose={close}
      subtitle={invite ? "保存后注册必须使用新邀请码。请提前保存新码，系统不提供明文查询。"
        : "保存后原密码失效，科研人员需要重新登录。"}>
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="account-password-fields">
            {!invite && <div className="account-identity-card">
              <div className="account-identity-head">
                <span className="topbar-avatar" aria-hidden="true">{action.account.name[0]}</span>
                <div className="account-identity-main">
                  <strong>{action.account.name}（{action.account.username}）</strong>
                  <small>{action.account.employee_no} · {action.account.department_name}</small>
                </div>
              </div>
            </div>}
            {invite && updated && <small className="invite-updated">上次修改于 {new Date(updated).toLocaleString("zh-CN")}</small>}
            <Field label="管理员当前密码" required>
              <Input name="admin" type="password" autoComplete="current-password" maxLength={512} autoFocus required />
            </Field>
            <Field label={label} required hint={invite ? "8–128 个字符，自动去除首尾空白" : "8–512 个字符，保留首尾空格"}>
              <Input name="secret" type="password" autoComplete="new-password" maxLength={max} required />
            </Field>
            <Field label={`确认${label}`} required>
              <Input name="confirm" type="password" autoComplete="new-password" maxLength={max} required />
            </Field>
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <div className="modal-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>取消</Button>
          <Button disabled={busy}>{busy ? "保存中…" : invite ? "保存邀请码" : "确认重置"}</Button>
        </div>
      </form>
    </Modal>
  );
}
