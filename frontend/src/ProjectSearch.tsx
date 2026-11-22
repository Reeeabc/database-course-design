import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { ChevronRight, FolderKanban, Search, X } from "lucide-react";
import { api, type Page, type Project } from "./api";
import * as Dialog from "./components/ui/dialog";
import { Status } from "./components/ui/primitives";

type SearchResponse = { query: string; items: Project[]; error?: string };

export default function ProjectSearch({ onSelect }: { onSelect: (project: Project) => void }) {
  const [open, setOpen] = useState(false);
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
      setOpen(true);
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="project-search-trigger" aria-label="全局搜索项目" aria-keyshortcuts="Control+K Meta+K">
          <Search size={17} strokeWidth={1.75} aria-hidden="true" />
          <span>搜索项目</span>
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
          <Dialog.Title className="sr-only">搜索科研项目</Dialog.Title>
          <Dialog.Description className="sr-only">按项目名称或编号检索，选择结果即可打开详情。</Dialog.Description>
          <SearchPanel input={input} onSelect={(project) => {
            selecting.current = true;
            setOpen(false);
            onSelect(project);
          }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SearchPanel({ input, onSelect }: {
  input: RefObject<HTMLInputElement | null>;
  onSelect: (project: Project) => void;
}) {
  const listId = useId();
  const [keyword, setKeyword] = useState("");
  const [active, setActive] = useState(0);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const query = keyword.trim();
  const result = response?.query === query ? response : null;
  const projects = result?.items ?? [];
  const activeId = projects[active] ? `${listId}-${projects[active].project_no}` : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({
        page: "1",
        page_size: query ? "8" : "5",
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
    }, query ? 160 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !projects.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActive((previous) => (previous + direction + projects.length) % projects.length);
    }
    if (event.key === "Enter" && projects[active]) {
      event.preventDefault();
      onSelect(projects[active]);
    }
  }

  return (
    <>
      <div className="project-search-input">
        <Search size={21} strokeWidth={1.75} aria-hidden="true" />
        <input
          ref={input}
          aria-label="项目名称或编号"
          role="combobox"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={projects.length > 0}
          aria-activedescendant={activeId}
          spellCheck={false}
          autoComplete="off"
          placeholder="输入项目名称或编号"
          value={keyword}
          onChange={(event) => {
            setActive(0);
            setKeyword(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        <Dialog.Close asChild>
          <button type="button" className="icon-button" aria-label="关闭搜索">
            <X size={17} strokeWidth={1.75} />
          </button>
        </Dialog.Close>
      </div>
      <div className="project-search-results" aria-busy={!result}>
        {projects.length > 0 && <p className="project-search-group">{query ? "搜索结果" : "最近录入"}</p>}
        <div id={listId} role="listbox" aria-label="项目搜索结果">
          {projects.map((project, index) => (
            <button
              key={project.project_no}
              id={`${listId}-${project.project_no}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              className="project-search-result"
              onMouseMove={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelect(project)}
            >
              <span className="project-search-result-icon"><FolderKanban size={18} strokeWidth={1.75} aria-hidden="true" /></span>
              <span className="project-search-result-main">
                <strong>{project.name}</strong>
                <small><span>{project.project_no}</span>{project.department_name && <span>{project.department_name}</span>}</small>
              </span>
              <Status status={project.closure?.audit_status ?? "pending"} />
              <ChevronRight className="project-search-result-chevron" size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>
        {projects.length === 0 && (
          <div className="project-search-message" role="status">
            {!result ? "正在搜索…" : (result.error ?? (query ? "没有匹配的项目" : "暂无项目"))}
          </div>
        )}
      </div>
      <div className="project-search-footer" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> 移动</span>
        <span><kbd>↵</kbd> 打开详情</span>
        <span><kbd>Esc</kbd> 关闭</span>
      </div>
    </>
  );
}
