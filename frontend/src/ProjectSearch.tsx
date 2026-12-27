import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { Building2, ChevronRight, FolderKanban, Search, UserRound, X } from "lucide-react";
import { api, auditStatusOf, type Department, type Page, type Project, type Researcher } from "./api";
import * as Dialog from "./components/ui/dialog";
import { Status } from "./components/ui/primitives";

type SearchResponse = { query: string; items: Project[]; error?: string };

type CommandItem =
  | { kind: "project"; key: string; project: Project }
  | { kind: "department"; key: string; department: Department }
  | { kind: "researcher"; key: string; researcher: Researcher; departmentName: string };

export default function ProjectSearch({
  departments,
  researchers,
  onSelectProject,
  onSelectDepartment,
  onSelectResearcher,
  open,
  onOpenChange,
  lookupLoading,
  lookupError,
  retryLookups,
}: {
  departments: Department[];
  researchers: Researcher[];
  onSelectProject: (project: Project) => void;
  onSelectDepartment: (departmentId: string) => void;
  onSelectResearcher: (researcher: Researcher) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lookupLoading: boolean;
  lookupError: string;
  retryLookups: () => void;
}) {
  const selecting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const shortcut = /Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘K" : "Ctrl K";

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      if (open) {
        event.preventDefault();
        input.current?.focus();
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      onOpenChange(true);
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [open, onOpenChange]);

  function execute(item: CommandItem) {
    selecting.current = item.kind === "project";
    onOpenChange(false);
    if (item.kind === "project") {
      onSelectProject(item.project);
    } else if (item.kind === "department") {
      onSelectDepartment(String(item.department.id));
    } else {
      onSelectResearcher(item.researcher);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="project-search-trigger"
          aria-label="全局搜索项目、人员或部门"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>全局搜索 项目 / 人员 / 部门</span>
          <kbd>{shortcut}</kbd>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" data-handoff={selecting.current || undefined} />
        <Dialog.Content
          className="modal project-search-dialog"
          data-handoff={selecting.current || undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            if (selecting.current) event.preventDefault();
            selecting.current = false;
          }}
        >
          <Dialog.Title className="sr-only">全局命令搜索</Dialog.Title>
          <Dialog.Description className="sr-only">搜索科研项目、部门或科研人员，选择结果即可直达详情或关联台账。</Dialog.Description>
          <SearchPanel
            input={input}
            departments={departments}
            researchers={researchers}
            lookupLoading={lookupLoading}
            lookupError={lookupError}
            retryLookups={retryLookups}
            onExecute={execute}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SearchPanel({
  input,
  departments,
  researchers,
  onExecute,
  lookupLoading,
  lookupError,
  retryLookups,
}: {
  input: RefObject<HTMLInputElement | null>;
  departments: Department[];
  researchers: Researcher[];
  onExecute: (item: CommandItem) => void;
  lookupLoading: boolean;
  lookupError: string;
  retryLookups: () => void;
}) {
  const listId = useId();
  const [keyword, setKeyword] = useState("");
  const [active, setActive] = useState(0);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const query = keyword.trim();
  const lower = query.toLowerCase();
  const result = response?.query === query ? response : null;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({
        page: "1",
        page_size: query ? "6" : "5",
        sort: "created_desc",
      });
      if (query) params.set("q", query);
      try {
        const page = await api<Page>(`/projects?${params}`, { signal: controller.signal });
        if (!controller.signal.aborted) setResponse({ query, items: page.items });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResponse({ query, items: [], error: error instanceof Error ? error.message : "搜索失败，请重试。" });
        }
      }
    }, query ? 150 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const departmentNames = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments],
  );

  const matchedProjects: CommandItem[] = useMemo(
    () => (result?.items ?? []).map((project) => ({ kind: "project", key: `p-${project.project_no}`, project })),
    [result],
  );

  const matchedDepartments: CommandItem[] = useMemo(() => {
    if (!lower) return [];
    return departments
      .filter((d) =>
        [d.name, d.code, d.office, d.description].some((field) => field?.toLowerCase().includes(lower)),
      )
      .slice(0, 4)
      .map((department) => ({ kind: "department", key: `d-${department.id}`, department }));
  }, [departments, lower]);

  const matchedResearchers: CommandItem[] = useMemo(() => {
    if (!lower) return [];
    return researchers
      .filter((r) =>
        [r.name, r.employee_no, r.title, departmentNames.get(r.department_id)].some((field) =>
          field?.toLowerCase().includes(lower),
        ),
      )
      .slice(0, 4)
      .map((researcher) => ({
        kind: "researcher",
        key: `r-${researcher.id}`,
        researcher,
        departmentName: departmentNames.get(researcher.department_id) || "",
      }));
  }, [researchers, lower, departmentNames]);

  const allItems = useMemo(
    () => [...matchedProjects, ...matchedDepartments, ...matchedResearchers],
    [matchedProjects, matchedDepartments, matchedResearchers],
  );

  const safeActive = allItems.length ? Math.min(active, allItems.length - 1) : 0;
  const activeId = allItems[safeActive] ? `${listId}-${allItems[safeActive].key}` : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !allItems.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActive((previous) => (previous + direction + allItems.length) % allItems.length);
    }
    if (event.key === "Enter" && allItems[safeActive]) {
      event.preventDefault();
      onExecute(allItems[safeActive]);
    }
  }

  let runningIndex = 0;

  return (
    <>
      <div className="project-search-input">
        <Search size={19} strokeWidth={1.85} aria-hidden="true" />
        <input
          ref={input}
          aria-label="全局搜索项目、人员或部门"
          role="combobox"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={allItems.length > 0}
          aria-activedescendant={activeId}
          spellCheck={false}
          autoComplete="off"
          placeholder="搜索项目名称 / 编号、部门或科研人员…"
          value={keyword}
          onChange={(event) => {
            setActive(0);
            setKeyword(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        <Dialog.Close asChild>
          <button type="button" className="icon-button" aria-label="关闭搜索">
            <X size={17} strokeWidth={1.8} />
          </button>
        </Dialog.Close>
      </div>
      <div className="project-search-results" aria-busy={!result || Boolean(query && lookupLoading)}>
        <div id={listId} role="listbox" aria-label="全局搜索结果">
          {matchedProjects.length > 0 && (
            <>
              <p className="project-search-group">{query ? "科研项目" : "最近录入项目"}</p>
              {matchedProjects.map((item) => {
                if (item.kind !== "project") return null;
                const index = runningIndex++;
                const { project } = item;
                return (
                  <button
                    key={item.key}
                    id={`${listId}-${item.key}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === safeActive}
                    className="project-search-result"
                    onMouseMove={() => setActive(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onExecute(item)}
                  >
                    <span className="project-search-result-icon">
                      <FolderKanban size={17} strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <span className="project-search-result-main">
                      <strong>{project.name}</strong>
                      <small>
                        <span>{project.project_no}</span>
                        {project.department_name && <span>{project.department_name}</span>}
                        {project.leader_name && <span>{project.leader_name}</span>}
                      </small>
                    </span>
                    <Status status={auditStatusOf(project)} emptyAsDash />
                    <ChevronRight className="project-search-result-chevron" size={15} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                );
              })}
            </>
          )}

          {matchedDepartments.length > 0 && (
            <>
              <p className="project-search-group">所属部门</p>
              {matchedDepartments.map((item) => {
                if (item.kind !== "department") return null;
                const index = runningIndex++;
                const { department } = item;
                return (
                  <button
                    key={item.key}
                    id={`${listId}-${item.key}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === safeActive}
                    className="project-search-result"
                    onMouseMove={() => setActive(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onExecute(item)}
                  >
                    <span className="project-search-result-icon project-search-icon-dept">
                      <Building2 size={17} strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <span className="project-search-result-main">
                      <strong>{department.name}</strong>
                      <small>
                        <span>{department.code}</span>
                        {department.office && <span>{department.office}</span>}
                      </small>
                    </span>
                    <span className="command-action-tag">查看部门项目</span>
                    <ChevronRight className="project-search-result-chevron" size={15} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                );
              })}
            </>
          )}

          {matchedResearchers.length > 0 && (
            <>
              <p className="project-search-group">科研人员</p>
              {matchedResearchers.map((item) => {
                if (item.kind !== "researcher") return null;
                const index = runningIndex++;
                const { researcher, departmentName } = item;
                return (
                  <button
                    key={item.key}
                    id={`${listId}-${item.key}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === safeActive}
                    className="project-search-result"
                    onMouseMove={() => setActive(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onExecute(item)}
                  >
                    <span className="project-search-result-icon project-search-icon-person">
                      <UserRound size={17} strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <span className="project-search-result-main">
                      <strong>{researcher.name}</strong>
                      <small>
                        <span>{researcher.employee_no}</span>
                        {departmentName && <span>{departmentName}</span>}
                        {researcher.title && <span>{researcher.title}</span>}
                      </small>
                    </span>
                    <span className="command-action-tag">查看主持项目</span>
                    <ChevronRight className="project-search-result-chevron" size={15} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                );
              })}
            </>
          )}
        </div>
        {allItems.length === 0 && (
          <div className="project-search-message" role="status">
            {!result || (query && lookupLoading)
              ? "正在检索…"
              : (result.error ?? (query ? (lookupError ? "未找到匹配的项目" : "未找到匹配的项目、部门或人员") : "暂无项目"))}
          </div>
        )}
        {query && lookupError && (
          <div className="project-search-message" role="status">
            部门或人员加载失败：{lookupError}
            <button type="button" className="button button-secondary button-sm" onClick={retryLookups}>重试</button>
          </div>
        )}
      </div>
      <div className="project-search-footer" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> 移动</span>
        <span><kbd>↵</kbd> 直达结果</span>
        <span><kbd>Esc</kbd> 关闭</span>
      </div>
    </>
  );
}
