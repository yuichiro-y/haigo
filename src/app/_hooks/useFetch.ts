import useSWR, { useSWRConfig } from "swr";
import { useCallback, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useSupabaseSession } from "./useSupabaseSession";

type UseFetchOptions = {
  // true にすると、SWRのキーにログイン中のユーザーIDを含めて本人ごとにキャッシュを分ける
  userScoped?: boolean;
};

export const useFetch = <T>(
  endpoint: string,
  { userScoped = false }: UseFetchOptions = {},
) => {
  const { session, token, isLoading: isSessionLoading } = useSupabaseSession();
  const router = useRouter();
  const { mutate: mutateCache } = useSWRConfig();
  const userId = session?.user.id ?? null;

  // 認証確認後に未ログインなら、空白画面にせずログイン画面へ戻す。
  useEffect(() => {
    if (!isSessionLoading && !token) {
      router.replace("/login");
    }
  }, [isSessionLoading, token, router]);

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

  const key = useMemo(() => {
    if (!token) {
      return null;
    }

    if (!userScoped) {
      return endpoint;
    }

    return userId === null ? null : ([endpoint, userId] as const);
  }, [token, userScoped, userId, endpoint]);

  const {
    data,
    error,
    isLoading: isFetchLoading,
    mutate,
  } = useSWR<T>(key, fetcher);

  // 最新の情報を取得してキャッシュに反映する。
  // 失敗した場合は例外を投げるだけで、画面全体のエラー状態（error）にはしない。
  // 取得を始めた時点の具体的なキーに固定し、SWRのmutateに取得結果を渡すことで、
  // 後から始まった保存結果などの新しい更新があれば、遅れて届いた古い応答は破棄される。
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
