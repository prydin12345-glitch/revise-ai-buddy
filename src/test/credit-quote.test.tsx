import { HeaderCreditBadge } from "@/components/dashboard/HeaderCreditBadge";
import { MemoryRouter } from "react-router-dom";
import { webcrypto } from "node:crypto";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CreditHistory, CreditQuote } from "@/components/CreditQuote";
import { useCreditActionId } from "@/hooks/useCreditSummary";
import { WorkspaceContext, WorkspaceStore } from "@/hooks/use-workspace-session";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

function owner(ownerId = "alice") {
  return { store: new WorkspaceStore(ownerId), ownerId, ready: true };
}
function summary(balance: number) {
  return {
    data: {
      allowance: 250,
      balance,
      prices: { exam_generation: 13, exam_marking: 7, practice_generation: 3, practice_marking: 2, profile_creation: 5, tutoring: 1 },
      history: ["charged", "refunded", "reserved"].map(status => ({
        created_at: "2026-12-28T09:00:00Z", amount: 7, action: "exam_marking", status,
      })),
    },
    error: null,
  };
}
afterEach(() => {
  cleanup();
  rpc.mockReset();
  vi.unstubAllGlobals();
});

it("uses one server price list for quotes, including negative balances, and refreshes after the action", async () => {
  rpc.mockResolvedValueOnce(summary(2)).mockResolvedValueOnce(summary(-5));
  const session = owner();
  const quote = (busy: boolean) => (
    <WorkspaceContext.Provider value={session}>
      <CreditQuote action="exam_marking" busy={busy} />
      <CreditQuote action="practice_marking" count={3} />
      <CreditQuote action="practice_marking" count={0} />
      <CreditQuote action="exam_generation" />
    </WorkspaceContext.Provider>
  );
  const page = render(quote(false));
  expect(await screen.findByText(/Balance 2 → -5/)).toHaveTextContent("up to 7 test credits");
  expect(screen.getByText(/Balance 2 → -4/)).toHaveTextContent("6 test credits (3 × 2)");
  expect(screen.getByText(/Balance 2 → 2/)).toHaveTextContent("0 test credits");
  expect(screen.getByText(/Balance 2 → -11/)).toHaveTextContent("13 test credits");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("examly_credit_summary");
  page.rerender(quote(true));
  page.rerender(quote(false));
  expect(await screen.findByText(/Balance -5 → -12/)).toBeVisible();
});

it("shows recent reservations, charges and refunds and never shares an account's balance", async () => {
  rpc.mockResolvedValueOnce(summary(-10)).mockResolvedValueOnce({ data: null, error: new Error("offline") })
    .mockResolvedValueOnce(summary(100));
  const page = render(<WorkspaceContext.Provider value={owner()}><CreditHistory /></WorkspaceContext.Provider>);
  expect(await screen.findByText("-10")).toBeVisible();
  expect(screen.getByText(/250 monthly allowance/)).toBeVisible();
  for (const entry of ["reserved", "charged", "refunded (7)"]) expect(screen.getByText(entry)).toBeVisible();
  page.rerender(<WorkspaceContext.Provider value={owner("bob")}><CreditHistory /></WorkspaceContext.Provider>);
  expect(screen.queryByText("-10")).toBeNull();
  expect(await screen.findByRole("alert")).toHaveTextContent("Credit history unavailable");
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(screen.getByText("100")).toBeVisible());
});

it("does not fabricate prices or restrict action when the server reply is incomplete", async () => {
  rpc.mockResolvedValue({ data: { allowance: 250 } });
  render(<WorkspaceContext.Provider value={owner()}><CreditQuote action="profile_creation" /></WorkspaceContext.Provider>);
  expect(await screen.findByText(/You can still continue/)).toBeVisible();
  expect(screen.queryByText(/Balance/)).toBeNull();
});

it("retains an action ID across retries and issues a fresh ID for the next intentional send", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const { result, rerender } = renderHook(useCreditActionId);
  const first = await result.current.start("original");
  expect(await result.current.start("another")).not.toBe(first);
  rerender();
  expect(await result.current.start("original")).toBe(first);
  const reloaded = renderHook(useCreditActionId);
  expect(await reloaded.result.current.start("original")).toBe(first);
  await result.current.complete("original");
  expect(await result.current.start("original")).not.toBe(first);
});

it("shows the server balance after reservations, retries, refunds, route changes and reload", async () => {
  const session = owner();
  let balance = 250;
  let status = "charged";
  rpc.mockImplementation(async () => {
    const response = summary(balance);
    response.data.prices.exam_marking = 5;
    response.data.history = [{ action: "exam_marking", status, amount: 5, created_at: new Date().toISOString() }];
    return response;
  });
  const dashboard = (busy: boolean, route = "home") => (
    <MemoryRouter>
      <WorkspaceContext.Provider value={session}>
        <HeaderCreditBadge key={route} />
        <CreditQuote action="exam_marking" busy={busy} />
      </WorkspaceContext.Provider>
    </MemoryRouter>
  );
  const page = render(dashboard(false));
  const badge = (remaining: number) => screen.findByRole("link", {
    name: new RegExp("^" + remaining + " of 250 test credits"),
  }, { timeout: 3500 });
  expect(await badge(250)).toHaveAttribute("href", "/settings?tab=ai");
  expect(screen.getByText(/Balance 250 → 245/)).toBeVisible();
  status = "reserved";
  balance = 245;
  page.rerender(dashboard(true));
  expect(await badge(245)).toHaveTextContent("/ 250 credits");
  status = "charged";
  const before = rpc.mock.calls.length;
  page.rerender(dashboard(false));
  await waitFor(() => expect(rpc.mock.calls.length).toBeGreaterThan(before));
  // A completed reservation and a replay are still the same five credits.
  page.rerender(dashboard(true));
  page.rerender(dashboard(false));
  expect(await badge(245)).toBeVisible();
  page.rerender(dashboard(true));
  status = "refunded";
  balance = 250;
  page.rerender(dashboard(false));
  expect(await badge(250)).toBeVisible();
  balance = -5;
  page.rerender(dashboard(false, "results"));
  expect(await badge(-5)).toBeVisible();
  page.unmount();
  render(dashboard(false));
  expect(await badge(-5)).toBeVisible();
  expect(rpc.mock.calls.every(([name]) => name === "examly_credit_summary")).toBe(true);
});
