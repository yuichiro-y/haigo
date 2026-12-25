import { useContext } from "react";
import { SessionContext } from "@/app/_components/auth/SessionProvider";

export const useSupabaseSession = () => {
  const context = useContext(SessionContext);

  if (context === null) {
    throw new Error("SessionProvider の内側で使用してください");
  }

  return context;
};
