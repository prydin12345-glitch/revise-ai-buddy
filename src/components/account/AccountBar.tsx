/** Top bar for logging in, creating an account and setting up. */
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { House } from "lucide-react";

interface AccountBarProps {
  children?: ReactNode;
  /** Shows the way back to the home page. Hidden while setting up. */
  home?: boolean;
  step?: { now: number; total: number };
}

export function AccountBar({ children, home, step }: AccountBarProps) {
  const navigate = useNavigate();
  return (
    <header className="join-bar">
      <div className="join-bar-row">
        {home
          ? <button type="button" className="join-logo" onClick={() => navigate("/")}>Examly</button>
          : <span className="join-logo">Examly</span>}
        <div className="join-bar-end">
          {step && <span className="join-bar-step">Step {step.now} of {step.total}</span>}
          {children}
          {home && (
            <button type="button" className="join-home" aria-label="Back to the home page" title="Home" onClick={() => navigate("/")}>
              <House aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className="join-progress"><span style={{ width: step ? `${(step.now / step.total) * 100}%` : 0 }} /></div>
    </header>
  );
}
