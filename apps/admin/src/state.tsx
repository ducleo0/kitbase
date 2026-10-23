import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Api } from './api.ts';

interface Shop {
  api: Api;
  /** Tăng mỗi khi dữ liệu đổi, để các trang tải lại. */
  version: number;
  bump(): void;
}

export const ShopContext = createContext<Shop | null>(null);

export function useShop(): Shop {
  const s = useContext(ShopContext);
  if (!s) throw new Error('Thiếu ShopContext');
  return s;
}

/** Tải dữ liệu, tải lại khi version đổi và theo chu kỳ (để thấy GHN cập nhật). */
export function useData<T>(load: (api: Api) => Promise<T>, deps: unknown[] = [], pollMs = 0) {
  const { api, version } = useShop();
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | undefined>();
  const reload = useCallback(() => {
    load(api).then(
      (d) => {
        setData(d);
        setError(undefined);
      },
      (e: Error) => setError(e.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, ...deps]);
  useEffect(() => {
    reload();
    if (!pollMs) return;
    const t = setInterval(reload, pollMs);
    return () => clearInterval(t);
  }, [reload, version, pollMs]);
  return { data, error, reload };
}
