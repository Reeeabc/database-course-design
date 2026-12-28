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
  const samePath = response?.path === path ? response : null;
  const settled = samePath !== null && samePath.revision === revision;

  useEffect(() => {
    if (!path || settled) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResponse({ path, revision, data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResponse((previous) => ({
            path,
            revision,
            data: previous?.path === path ? previous.data : null,
            error: messageOf(error),
          }));
        }
      });
    return () => controller.abort();
  }, [path, revision, settled]);

  return {
    data: samePath?.data ?? null,
    error: samePath?.error ?? "",
    loading: path !== null && samePath === null,
    retry: () => setResponse(null),
  };
}
