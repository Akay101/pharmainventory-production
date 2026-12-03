import { useCallback, useEffect, useRef, useState } from "react";
import { apiError } from "../api";

/** Load something for a page: { data, error, loading, reload, setData }. Only the latest request counts. */
export function useApi(fetcher, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const run = useRef(0);
  const reload = useCallback(async () => {
    const id = ++run.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const { data } = await fetcher();
      if (id === run.current) setState({ data, error: null, loading: false });
      return data;
    } catch (err) {
      if (id === run.current) setState((s) => ({ ...s, error: apiError(err, "Couldn't load this page"), loading: false }));
      return null;
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    reload();
    return () => {
      run.current += 1;
    };
  }, [reload]);
  const setData = useCallback((fn) => setState((s) => ({ ...s, data: typeof fn === "function" ? fn(s.data) : fn })), []);
  return { ...state, reload, setData };
}
