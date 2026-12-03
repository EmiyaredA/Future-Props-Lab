import { type ComponentType, type ReactNode } from "react";
import {
  useAccountId,
  useAccountPermission,
} from "@platform/auth/AccountAccess";
import { HomeHeroPet } from "./HomeHeroPet";
import type { WorkshopHomeProps } from "./WorkshopHomeFrame";

export function WorkshopLanding({
  home: Home,
  utilities,
  children,
}: {
  home: ComponentType<WorkshopHomeProps>;
  utilities?: ReactNode;
  children: ReactNode;
}) {
  const id = useAccountId();
  const writable = useAccountPermission("content.write");
  if (new URLSearchParams(location.search).get("view") === "library")
    return children;
  if (!id) return null;
  return (
    <>
      {utilities}
      <Home
        account={{
          id,
          permissions: writable
            ? ["content.read", "content.write"]
            : ["content.read"],
        }}
        mascot={<HomeHeroPet />}
      />
    </>
  );
}
