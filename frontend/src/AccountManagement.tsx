import { useState, type FormEvent } from "react";
import { KeyRound, Search, Ticket, X } from "lucide-react";
import { api, messageOf, send } from "./api";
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
type Action = Account | "invite";
const filters = ["全部", "已启用", "已停用", "未开通"] as const;
const options = filters.map((value) => ({ value, label: value }));
const statusOf = (item: Account) => item.account_id === null ? "未开通" : item.is_active ? "已启用" : "已停用";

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
          <Button size="sm" onClick={() => setAction("invite")}><Ticket size={16} />{inviteLabel}</Button>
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
                  onClick={() => { setQuery(""); setPage(1); }}><X size={14} /></button>}
              </div>
            </div>
          </div>
          {rows.length === 0 ? <Empty title="未找到科研人员" description="请检查搜索内容或调整账号状态筛选。" /> : (
            <>
              <div className="table-scroll">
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
                        <td><span className={`status ${item.is_active ? "status-pass" : "status-none"}`}>
                          <span className="status-dot" />{statusOf(item)}</span></td>
                        <td className="table-actions">{item.is_active && (
                          <Button size="sm" variant="secondary" aria-label={`重置${item.name}的密码`} onClick={() => setAction(item)}>
                            <KeyRound size={14} />重置密码
                          </Button>
                        )}</td>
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
      {action && <CredentialForm action={action} inviteLabel={inviteLabel} updated={data?.invite_updated_at}
        close={() => setAction(null)} saved={() => {
          setAction(null);
          if (action === "invite") retry();
          notify(action === "invite" ? "新邀请码已生效" : `${action.name}的密码已重置，请使用新密码重新登录`, "success");
        }} />}
    </>
  );
}

function CredentialForm({ action, inviteLabel, updated, close, saved }: {
  action: Action;
  inviteLabel: string;
  updated?: string | null;
  close: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const invite = action === "invite";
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
        await api(`/auth/admin/accounts/${action.account_id}/reset-password`,
          send("POST", { current_password, new_password: secret, researcher_id: action.researcher_id }));
      }
      saved();
    } catch (e) {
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
                <span className="topbar-avatar" aria-hidden="true">{action.name[0]}</span>
                <div className="account-identity-main">
                  <strong>{action.name}（{action.username}）</strong>
                  <small>{action.employee_no} · {action.department_name}</small>
                </div>
              </div>
            </div>}
            {invite && updated && <small className="invite-updated">上次修改于 {new Date(updated).toLocaleString("zh-CN")}</small>}
            <Field label="管理员当前密码" required>
              <Input name="admin" type="password" autoComplete="current-password" maxLength={512} required />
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
