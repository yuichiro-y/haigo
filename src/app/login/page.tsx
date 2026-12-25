"use client"

import { AuthForm } from "../_components/auth/AuthForm"
import { AuthHeader } from "../_components/auth/AuthHeader"
import { useSupabaseSession } from "../_hooks/useSupabaseSession"

export default function Page() {
  const { partialNotice } = useSupabaseSession()

  return (
    <>
      <AuthHeader />
      {partialNotice && (
        <p
          role="status"
          className="mx-auto mt-4 w-full max-w-md rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm font-bold text-orange-700"
        >
          この端末ではログアウトしましたが、通信エラーによりログアウト処理の完了を確認できませんでした。
        </p>
      )}
      <AuthForm
        mode="login"
      />
    </>
  )
}
