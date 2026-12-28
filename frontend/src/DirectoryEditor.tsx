import { useState, type FormEvent } from "react";
import { api, messageOf, researcherTitles, send, type Department, type Researcher } from "./api";
import { DatePicker } from "./components/ui/DatePicker";
import { Modal } from "./components/ui/DialogFrame";
import * as Dialog from "./components/ui/dialog";
import { Button, ErrorNotice, Field, Input, Select } from "./components/ui/primitives";
import { type ToastTone } from "./components/ui/Toast";

export default function DirectoryEditor({
  kind, editing, departments, onClose, reload, notify,
}: {
  kind: "departments" | "researchers";
  editing: Department | Researcher | "new";
  departments: Department[];
  onClose: () => void;
  reload: () => void;
  notify: (message: string, tone?: ToastTone) => void;
}) {
  const isDepartment = kind === "departments";
  const [form, setForm] = useState(() => {
    const department = editing !== "new" && "code" in editing ? editing : null;
    const researcher = editing !== "new" && "employee_no" in editing ? editing : null;
    return {
      name: editing === "new" ? "" : editing.name,
      code: department?.code ?? "",
      office: department?.office ?? "",
      description: department?.description ?? "",
      employee_no: researcher?.employee_no ?? "",
      department_id: researcher ? String(researcher.department_id) : "",
      title: researcher?.title ?? "",
      phone: researcher?.phone ?? "",
      email: researcher?.email ?? "",
      joined_at: researcher?.joined_at ? researcher.joined_at.slice(0, 10) : "",
    };
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = isDepartment
      ? {
          name: form.name,
          code: form.code,
          office: form.office,
          description: form.description,
        }
      : {
          name: form.name,
          department_id: Number(form.department_id),
          title: form.title,
          phone: form.phone,
          email: form.email,
          joined_at: form.joined_at || null,
        };
    try {
      const isNew = editing === "new";
      await api(
        `/${kind}${isNew ? "" : `/${editing.id}`}`,
        send(isNew ? "POST" : "PATCH", body),
      );
      onClose();
      notify(
        `${isNew ? "已新增" : "已更新"}${isDepartment ? "部门" : "科研人员"}「${form.name.trim()}」`,
        "success",
      );
      reload();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  const update = (key: keyof typeof form, value: string) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  return (
    <Modal
      title={`${editing === "new" ? "新增" : "编辑"}${isDepartment ? "部门" : "科研人员"}`}
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div className="form-body">
          <div className="form-grid">
            <Field label={isDepartment ? "部门名称" : "姓名"} required>
              <Input
                required
                maxLength={isDepartment ? 60 : 30}
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
              />
            </Field>
            {isDepartment ? (
              <>
                <Field label="部门编号" required>
                  <Input
                    required
                    maxLength={20}
                    value={form.code}
                    onChange={(e) => update("code", e.target.value)}
                  />
                </Field>
                <Field label="办公地点">
                  <Input
                    maxLength={100}
                    value={form.office}
                    onChange={(e) => update("office", e.target.value)}
                  />
                </Field>
                <Field wide label="备注">
                  <textarea
                    rows={3}
                    maxLength={300}
                    value={form.description}
                    onChange={(e) => update("description", e.target.value)}
                  />
                </Field>
              </>
            ) : (
              <>
                <Field label="工号" hint="按注册部门自动生成，调换部门时保持不变">
                  <div className="field-readonly">{form.employee_no}</div>
                </Field>
                <Field label="所属部门" required>
                  <Select
                    required
                    value={form.department_id}
                    onChange={(e) =>
                      update("department_id", e.target.value)
                    }
                  >
                    <option value="">请选择部门</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="职称">
                  <Select
                    value={form.title}
                    onChange={(e) => update("title", e.target.value)}
                  >
                    <option value="">暂未设置</option>
                    {researcherTitles.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="联系电话">
                  <Input
                    maxLength={30}
                    value={form.phone}
                    onChange={(e) => update("phone", e.target.value)}
                    placeholder="选填"
                  />
                </Field>
                <Field label="入职日期">
                  <DatePicker
                    ariaLabel="入职日期"
                    placeholder="选择入职日期"
                    value={form.joined_at}
                    onChange={(val) => update("joined_at", val)}
                  />
                </Field>
                <Field label="电子邮箱" wide>
                  <Input
                    type="email"
                    maxLength={254}
                    value={form.email}
                    onChange={(e) => update("email", e.target.value)}
                    placeholder="name@example.edu.cn"
                  />
                </Field>
              </>
            )}
          </div>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </div>
        <div className="modal-actions">
          <Dialog.Close asChild>
            <Button type="button" variant="secondary">取消</Button>
          </Dialog.Close>
          <Button disabled={busy}>{busy ? "保存中…" : "保存"}</Button>
        </div>
      </form>
    </Modal>
  );
}
