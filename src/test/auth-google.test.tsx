import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Auth from "@/pages/Auth";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  getSession: vi.fn(),
  signInWithOAuth: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mocks.rpc,
    auth: {
      getSession: mocks.getSession,
    },
  },
}));

vi.mock("@/integrations/lovable", () => ({
  lovable: {
    auth: {
      signInWithOAuth: mocks.signInWithOAuth,
    },
  },
}));

function renderAuth(entry = "/auth?mode=login") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="/dashboard" element={<div>Dashboard page</div>} />
        <Route path="/onboarding" element={<div>Onboarding page</div>} />
        <Route path="/stats" element={<div>Stats page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Google sign-in", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    sessionStorage.clear();
    mocks.getSession.mockReset().mockResolvedValue({ data: { session: null } });
    mocks.signInWithOAuth.mockReset();
    mocks.rpc.mockReset().mockResolvedValue({data:true,error:null});
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("uses the managed Google provider and a same-origin auth return page", async () => {
    mocks.signInWithOAuth.mockResolvedValue({ redirected: true });
    renderAuth();

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => {
      expect(mocks.signInWithOAuth).toHaveBeenCalledWith("google", {
        redirect_uri: `${window.location.origin}/auth`,
      });
    });
    expect(sessionStorage.getItem("examly-google-redirect")).toBe("/dashboard");
  });

  it("sends a new Google sign-up through onboarding", async () => {
    mocks.signInWithOAuth.mockResolvedValue({ redirected: false });
    renderAuth("/auth?mode=signup");

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByText("Onboarding page")).toBeInTheDocument();
    expect(sessionStorage.getItem("examly-google-redirect")).toBeNull();
  });

  it("restores a safe intended destination after returning from Google", async () => {
    sessionStorage.setItem("examly-google-redirect", "/stats?range=7d");
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } } });
    renderAuth();

    expect(await screen.findByText("Stats page")).toBeInTheDocument();
    expect(sessionStorage.getItem("examly-google-redirect")).toBeNull();
  });

  it("ignores an unsafe stored destination", async () => {
    sessionStorage.setItem("examly-google-redirect", "https://example.com");
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "user-1" } } } });
    renderAuth();

    expect(await screen.findByText("Dashboard page")).toBeInTheDocument();
  });
});

describe('Google role handoff', () => {
  afterEach(()=>{ cleanup(); sessionStorage.clear(); });
  it.each(['student','teacher','tutor'])('ignores a stale %s role after the OAuth redirect', async role=>{
    mocks.getSession.mockResolvedValue({data:{session:null}});
    mocks.rpc.mockReset().mockResolvedValue({data:true,error:null});
    mocks.signInWithOAuth.mockResolvedValue({redirected:true});
    const view=renderAuth('/auth?mode=signup');
    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Continue with Google'}));
    await waitFor(()=>expect(sessionStorage.getItem('examly-google-signup-role')).toBe('student'));
    sessionStorage.setItem('examly-google-signup-role',role);
    view.unmount();
    mocks.getSession.mockResolvedValue({data:{session:{user:{id:'one'}}}});
    renderAuth('/auth');
    await screen.findByText('Onboarding page');
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('finish_google_signup',{p_role:'student'});
    expect(sessionStorage.getItem('examly-google-signup-role')).toBeNull();
  });
});
