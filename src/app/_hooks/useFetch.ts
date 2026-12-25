import useSWR, { useSWRConfig } from "swr";
import { useCallback, useMemo } from "react";
import { useSupabaseSession } from "./useSupabaseSession";

type UseFetchOptions = {
  // 互換用。キーは常に [endpoint, userId] のため指定しても挙動は変わらない
  userScoped?: boolean;
};

export const useFetch = <T>(
  endpoint: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _options: UseFetchOptions = {},
) => {
  // 未ログイン時のリダイレクトは SessionProvider に集約
  const { token, userId, isLoading: isSessionLoading } = useSupabaseSession();
  const { mutate: mutateCache } = useSWRConfig();

  const fetcher = useCallback(async (): Promise<T> => {
    // ログイン前は送らない
    if (!token) {
      throw new Error("ログインが必要です");
    }

    const res = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!res.ok) {
      throw new Error("取得失敗");
    }

    const data: T = await res.json();
    return data;
  }, [endpoint, token]);

  const key = useMemo(
    () => (token && userId ? ([endpoint, userId] as const) : null),
    [token, userId, endpoint],
  );

  const {
    data,
    error,
    isLoading: isFetchLoading,
    mutate,
  } = useSWR<T>(key, fetcher);

  // 最新の情報を取得してキャッシュに反映する。
  // 取得を始めた時点の具体的なキーに固定し、遅れて届いた古い応答は破棄される。
  const refetch = useCallback(async (): Promise<T> => {
    if (key === null) {
      throw new Error("ログインが必要です");
    }

    const request = fetcher();

    await mutateCache<T>(key, request, {
      revalidate: false,
      throwOnError: true,
    });

    return request;
  }, [fetcher, key, mutateCache]);

  return {
    data,
    error,
    isLoading: isSessionLoading || !token || isFetchLoading,
    mutate,
    refetch,
    userId,
  };
};
