import { useCallback, useEffect, useState } from "react";

/** Minimal async loader with reload. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); try { setData(await fn()); } finally { setLoading(false); } }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return { data, loading, reload: load };
}

import { supabase } from "./supabase";

/** Calls `onChange` whenever a row in `table` changes (Supabase Realtime; RLS limits what this user receives). */
export function useRealtime(table: string, filter: string | undefined, onChange: () => void, key: string) {
  useEffect(() => {
    const ch = supabase.channel(`rt-${table}-${key}`)
      .on("postgres_changes", { event: "*", schema: "public", table, ...(filter ? { filter } : {}) }, () => onChange())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [table, filter, key]); // eslint-disable-line react-hooks/exhaustive-deps
}
