import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordFieldProps {
  value: string;
  onChange(value: string): void;
  autoComplete: "new-password" | "current-password";
  hint?: string;
  error?: string;
  minLength?: number;
}

/** A password box with a button to show or hide what was typed. */
export function PasswordField({ value, onChange, autoComplete, hint, error, minLength }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label className="join-label" htmlFor="password">Password</label>
      <div className="join-password">
        <input id="password" name="password" className="join-input" type={shown ? "text" : "password"} value={value} required
          minLength={minLength} autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-invalid={!!error} aria-describedby={hint || error ? "password-note" : undefined}
          onChange={event => onChange(event.target.value)} />
        <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}>
          {shown ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
        </button>
      </div>
      {(hint || error) && <p id="password-note" className="join-note" data-error={!!error} role={error ? "alert" : undefined}>{error || hint}</p>}
    </div>
  );
}
