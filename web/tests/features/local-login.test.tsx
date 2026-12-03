import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useContext } from "react";
import { StudioAuthGate } from "@app/StudioAuthGate";
import { SessionContext } from "@app/StudioSession";

const accountApi = vi.hoisted(() => ({
  requestCurrentSession: vi.fn(),
  loginLocally: vi.fn(),
  logout: vi.fn(),
}));

vi.mock("@features/accounts/api", async () => ({
  ...(await vi.importActual<typeof import("@features/accounts/api")>(
    "@features/accounts/api",
  )),
  ...accountApi,
}));

const me = {
  user: {
    id: "owner",
    username: "owner",
    display_name: "本机所有者",
    email: null,
    avatar_url: null,
    platform_role: "admin",
    is_platform_admin: true,
    revision: 0,
  },
  permission_keys: ["content.read"],
  must_change_password: false,
  storage_upgrade_required: false,
  session_expires_at: "2026-12-10T00:00:00Z",
};

function signedOut(local = true) {
  return {
    error: { code: "studio_auth_required" },
    response: new Response(null, {
      status: 401,
      headers: local ? { "X-Fpl-Local-Login": "allowed" } : {},
    }),
  };
}

function Content() {
  const session = useContext(SessionContext);
  return (
    <>
      <div>已进入 {session?.me.user.username}</div>
      <button onClick={() => void session?.logout()}>退出</button>
    </>
  );
}

function renderGate() {
  return render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <StudioAuthGate>
          <Content />
        </StudioAuthGate>
      </QueryClientProvider>
    </StrictMode>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  accountApi.requestCurrentSession.mockImplementation(async () => {
    window.dispatchEvent(new Event("future-props:auth-required"));
    return signedOut();
  });
  accountApi.loginLocally.mockResolvedValue(me);
});

test("automatically enters the local owner on first opening, once under StrictMode", async () => {
  renderGate();
  expect(await screen.findByText("已进入 owner")).toBeInTheDocument();
  expect(accountApi.loginLocally).toHaveBeenCalledTimes(1);
});

test("keeps an existing manually selected account", async () => {
  accountApi.requestCurrentSession.mockResolvedValue({
    data: { ...me, user: { ...me.user, id: "reader", username: "reader" } },
    response: new Response(null, {
      headers: { "X-Fpl-Local-Login": "allowed" },
    }),
  });
  renderGate();
  expect(await screen.findByText("已进入 reader")).toBeInTheDocument();
  expect(accountApi.loginLocally).not.toHaveBeenCalled();
});

test("shows password login without local permission from the server", async () => {
  accountApi.requestCurrentSession.mockResolvedValue(signedOut(false));
  renderGate();
  expect(await screen.findByRole("button", { name: "登录" })).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "本地进入" }),
  ).not.toBeInTheDocument();
  expect(accountApi.loginLocally).not.toHaveBeenCalled();
});

test("failed automatic entry shows a retry and keeps password login available", async () => {
  accountApi.loginLocally.mockRejectedValueOnce(
    new Error("本地进入暂时不可用"),
  );
  renderGate();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "本地进入暂时不可用",
  );
  expect(screen.getByLabelText("用户名")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "本地进入" }));
  expect(await screen.findByText("已进入 owner")).toBeInTheDocument();
  expect(accountApi.loginLocally).toHaveBeenCalledTimes(2);
});

test("explicit logout and session expiry stay on login instead of entering again", async () => {
  renderGate();
  await screen.findByText("已进入 owner");
  await userEvent.click(screen.getByRole("button", { name: "退出" }));
  await screen.findByRole("button", { name: "本地进入" });
  expect(accountApi.loginLocally).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "本地进入" }));
  await screen.findByText("已进入 owner");
  act(() => window.dispatchEvent(new Event("future-props:auth-required")));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "本地进入" })).toBeEnabled(),
  );
  expect(accountApi.loginLocally).toHaveBeenCalledTimes(2);
});
