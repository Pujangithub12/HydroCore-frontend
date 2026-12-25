import { useCallback, useEffect, useState } from "react";
import { records } from "./api";
import type { CollectionMap, CollectionName } from "./types";

/** Loads a collection (optionally filtered) and exposes create/update/remove that keep it in sync. */
export function useCollection<C extends CollectionName>(name: C, filter?: Record<string, string> | null) {
  type Row = CollectionMap[C];
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const key = filter === null ? null : JSON.stringify(filter ?? {});

  const reload = useCallback(async () => {
    if (key === null) return;
    try {
      const data = await records.list(name, JSON.parse(key));
      setRows(data);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [name, key]);

  useEffect(() => {
    let cancelled = false;
    if (key === null) return;
    records
      .list(name, JSON.parse(key))
      .then((data) => {
        if (!cancelled) {
          setRows(data);
          setError("");
        }
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Failed to load"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [name, key]);

  const create = async (data: Partial<Row>) => {
    const row = await records.create(name, data);
    setRows((r) => [...r, row]);
    return row;
  };
  const update = async (id: string, data: Partial<Row>) => {
    const row = await records.update(name, id, data);
    setRows((r) => r.map((x) => (x.id === id ? row : x)));
    return row;
  };
  const remove = async (id: string) => {
    await records.remove(name, id);
    setRows((r) => r.filter((x) => x.id !== id));
  };

  return { rows, loading, error, reload, create, update, remove };
}
