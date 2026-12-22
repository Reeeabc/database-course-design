import { useEffect, useState } from "react";
import { api, messageOf } from "./api";

type Response<T> = { path: string; revision: number; data: T | null; error: string };
export type ApiResource<T> = {
  data: T | null;
  error: string;
  loading: boolean;
  retry: () => void;
};

export function useApiResource<T>(path: string | null, revision: number): ApiResource<T> {
  const [response, setResponse] = useState<Response<T> | null>(null);
  const current = response?.path === path && response.revision === revision ? response : null;
  const settled = current !== null;

  useEffect(() => {
    if (!path || settled) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResponse({ path, revision, data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResponse({ path, revision, data: null, error: messageOf(error) });
        }
      });
    return () => controller.abort();
  }, [path, revision, settled]);

  return {
    data: current?.data ?? null,
    error: current?.error ?? "",
    loading: path !== null && !settled,
    retry: () => setResponse(null),
  };
}
