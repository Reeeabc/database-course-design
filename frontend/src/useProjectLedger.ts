import { useEffect, useState } from "react";
import { type AuditStatus, type Page, type Researcher } from "./api";
import { useApiResource } from "./useApiResource";

export type AuditFilter = "" | AuditStatus;
export type LedgerFilters = {
  audit: AuditFilter;
  closureFilter: "" | "closed" | "open";
  department: string;
  level: string;
  leader: Researcher | null;
};

const emptyFilters: LedgerFilters = {
  audit: "",
  closureFilter: "",
  department: "",
  level: "",
  leader: null,
};
const emptyPage: Page = { items: [], total: 0, page: 1, page_size: 10 };

export function useProjectLedger(active: boolean, version: number) {
  const [filters, setFilters] = useState(emptyFilters);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("created_desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const { audit, closureFilter, department, level, leader } = filters;

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed === search) return;
    const timer = window.setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  const requestFilters = new URLSearchParams({ sort });
  if (search) requestFilters.set("q", search);
  if (department) requestFilters.set("department_id", department);
  if (level) requestFilters.set("level", level);
  if (audit) requestFilters.set("audit_status", audit);
  if (closureFilter) requestFilters.set("closure_status", closureFilter);
  if (leader) requestFilters.set("leader_id", String(leader.id));
  const pageParams = new URLSearchParams(requestFilters);
  pageParams.set("page", String(page));
  pageParams.set("page_size", String(pageSize));
  const ledger = useApiResource<Page>(active ? `/projects?${pageParams}` : null, version);
  const displayedProjects = ledger.data ?? emptyPage;
  const lastPage = Math.max(1, Math.ceil(displayedProjects.total / pageSize));
  useEffect(() => {
    if (ledger.data && page > lastPage) setPage(lastPage);
  }, [ledger.data, page, lastPage]);

  function applySearch(value: string) {
    setQuery(value);
    setSearch(value.trim());
    setPage(1);
  }
  function updateFilters(next: Partial<LedgerFilters>) {
    setFilters((previous) => ({ ...previous, ...next }));
    setPage(1);
  }
  function resetFilters(next: Partial<LedgerFilters> = {}) {
    applySearch("");
    setFilters({ ...emptyFilters, ...next });
  }
  function changeSort(value: string) {
    setSort(value);
    setPage(1);
  }
  function changePageSize(value: number) {
    setPageSize(value);
    setPage(1);
  }

  return {
    filters, requestFilters, query, search, sort, pageSize, ledger, displayedProjects,
    setQuery, applySearch, updateFilters, resetFilters, changeSort, setPage, changePageSize,
  };
}
