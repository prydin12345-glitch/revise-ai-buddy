import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AccountBar } from "@/components/account/AccountBar";
import { PasswordField } from "@/components/account/PasswordField";
import "@/styles/account.css";
import { supabase } from "@/integrations/supabase/client";
import { getSafeRedirectFromParams, getSafeRedirectPath } from "@/lib/safe-redirect";
import { lovable } from "@/integrations/lovable";
import { useToast } from "@/hooks/use-toast";
import { toast as sonnerToast } from "sonner";

const GOOGLE_REDIRECT_KEY = "examly-google-redirect";

const GOOGLE_ROLE_KEY = "examly-google-signup-role";
function clearGoogleIntent() {
  sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
  sessionStorage.removeItem(GOOGLE_ROLE_KEY);
}

// This is a preference only. The server consumes a one-use registration
// created by auth.users INSERT and cannot change an existing role.
async function finishGoogleSignup() {
  const role = sessionStorage.getItem(GOOGLE_ROLE_KEY);
  const {error} = await supabase.rpc("finish_google_signup", {
    p_role: role === "teacher" || role === "tutor" ? role : "student",
  });
  if (error) throw error;
  clearGoogleIntent();
}

const GoogleLogo = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    aria-hidden="true"
    style={{ width: 18, height: 18 }}
    className="shrink-0"
  >
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
  </svg>
);

const Auth = () => {
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState<"login" | "signup">(searchParams.get("mode") === "login" ? "login" : "signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [selectedRole, setSelectedRole] = useState<"student" | "teacher" | "tutor">("student");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showEmailConfirmation, setShowEmailConfirmation] = useState(false);
  const [confirmedEmail, setConfirmedEmail] = useState("");

  // Forgot password state
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);

  // Resend verification cooldown
  const [resendLoading, setResendLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const navigate = useNavigate();
  const { toast } = useToast();

  const roleOptions = [
    { value: "student", label: "Student", description: "Create exams, practise and see your progress." },
    { value: "teacher", label: "Teacher", description: "Create exams, set them for a class and see results." },
    { value: "tutor", label: "Tutor", description: "Create exams for the students you teach privately." },
  ] as const;

  // Where to return after authenticating (e.g. an OAuth consent request)
  const nextPath = getSafeRedirectFromParams(searchParams, "next", "");

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!active || !session) return;
      const storedPath = sessionStorage.getItem(GOOGLE_REDIRECT_KEY);
      const destination = nextPath || getSafeRedirectPath(storedPath || "", "/dashboard");
      if (storedPath || session.user.app_metadata?.provider === "google") await finishGoogleSignup();
      if (active) navigate(destination, { replace: true });
    }).catch(() => {
      if (active) sonnerToast.error("We couldn’t finish signing you in. Reload to try again.");
    });
    return () => { active = false; };
  }, [navigate, nextPath]);

  const handleForgotPassword = async () => {
    if (!forgotEmail.trim()) {
      sonnerToast.error("Please enter your email address");
      return;
    }
    setForgotLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(
        forgotEmail.trim().toLowerCase(),
        { redirectTo: `${window.location.origin}/reset-password` }
      );
      if (error) {
        sonnerToast.error(error.message);
        return;
      }
      setForgotSent(true);
    } catch {
      sonnerToast.error("Something went wrong. Please try again.");
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0 || !confirmedEmail) return;
    setResendLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: confirmedEmail,
        options: { emailRedirectTo: `${window.location.origin}/` },
      });
      if (error) {
        sonnerToast.error(error.message);
      } else {
        sonnerToast.success("Verification email resent");
        setResendCooldown(60);
        const interval = setInterval(() => {
          setResendCooldown(prev => {
            if (prev <= 1) { clearInterval(interval); return 0; }
            return prev - 1;
          });
        }, 1000);
      }
    } finally {
      setResendLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (googleLoading) return;

    const destination = nextPath || (mode === "signup" ? "/onboarding" : "/dashboard");
    sessionStorage.setItem(GOOGLE_REDIRECT_KEY, destination);
    sessionStorage.setItem(GOOGLE_ROLE_KEY, mode === "signup" ? selectedRole : "student");
    setGoogleLoading(true);
    let authenticated = false;

    try {
      const result = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: `${window.location.origin}/auth`,
      });

      if (result.error) {
        clearGoogleIntent();
        toast({
          title: "Google sign-in failed",
          description: result.error instanceof Error ? result.error.message : "Please try again.",
          variant: "destructive",
        });
        return;
      }

      if (result.redirected) return;

      authenticated = true;
      await finishGoogleSignup();
      navigate(destination, { replace: true });
    } catch (error) {
      if (!authenticated) clearGoogleIntent();
      toast({
        title: "Google sign-in failed",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        if (password.length < 8) {
          setPasswordError("Your password needs at least 8 characters.");
          setLoading(false);
          return;
        }
        setPasswordError("");

        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${nextPath || "/"}`,
            data: { first_name: firstName, last_name: lastName || null, signup_role: selectedRole },
          },
        });
        if (error) throw error;
        if (data.user && data.session) {
          toast({ title: "Account created!", description: "Welcome! Let's set up your profile." });
          if (nextPath) navigate(nextPath, { replace: true });
          else navigate("/onboarding");
        } else {
          setConfirmedEmail(email);
          setShowEmailConfirmation(true);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast({ title: "Welcome back!", description: "Successfully logged in." });
        if (nextPath) navigate(nextPath, { replace: true });
        else navigate("/dashboard");
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "An error occurred", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => { setMode(mode === "login" ? "signup" : "login"); setPasswordError(""); };
  const toLogin = () => {
    setShowForgotPassword(false); setForgotSent(false); setForgotEmail("");
    setShowEmailConfirmation(false); setMode("login"); setPasswordError("");
  };
  const elsewhere = showForgotPassword || showEmailConfirmation;

  const emailField = (value: string, onChange: (value: string) => void, onEnter?: () => void) => (
    <div>
      <label className="join-label" htmlFor="email">Email</label>
      <input id="email" name="email" className="join-input" type="email" autoComplete="email" required value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={onEnter && (event => { if (event.key === "Enter") onEnter(); })} />
    </div>
  );

  return (
    <div className="join-page">
      <AccountBar home>
        <button type="button" className="join-bar-link" onClick={elsewhere ? toLogin : switchMode}>
          {elsewhere || mode === "signup" ? "Log in" : "Create account"}
        </button>
      </AccountBar>
      <main className="join-main join-narrow">
        {showForgotPassword ? (
          forgotSent ? (
            <>
              <h1>Check your email</h1>
              <p className="join-lead">We have sent a link to <b>{forgotEmail}</b>. Open it to choose a new password. It works for 1 hour.</p>
              <p className="join-lead">Nothing there? Look in your spam folder, or send it again.</p>
              <button type="button" className="join-button join-wide" disabled={forgotLoading} onClick={() => { setForgotSent(false); handleForgotPassword(); }}>Send it again</button>
              <button type="button" className="join-button join-quiet join-wide" onClick={toLogin}>Back to log in</button>
            </>
          ) : (
            <>
              <h1>Reset your password</h1>
              <p className="join-lead">Enter your email and we will send you a link to choose a new one.</p>
              {emailField(forgotEmail, setForgotEmail, handleForgotPassword)}
              <button type="button" className="join-button join-main-button join-wide" onClick={handleForgotPassword} disabled={forgotLoading}>
                {forgotLoading ? "Sending…" : "Send the link"}
              </button>
              <button type="button" className="join-button join-quiet join-wide" onClick={toLogin}>Back to log in</button>
            </>
          )
        ) : showEmailConfirmation ? (
          <>
            <h1>Check your email</h1>
            <p className="join-lead">We have sent a link to <b>{confirmedEmail}</b>. Open it to finish setting up your account. It works for 24 hours.</p>
            <p className="join-lead">Nothing there? Look in your spam folder, or send it again.</p>
            <button type="button" className="join-button join-wide" onClick={handleResendVerification} disabled={resendCooldown > 0 || resendLoading}>
              {resendCooldown > 0 ? `Send it again in ${resendCooldown}s` : resendLoading ? "Sending…" : "Send it again"}
            </button>
            <button type="button" className="join-button join-quiet join-wide" onClick={() => setShowEmailConfirmation(false)}>Use a different email</button>
          </>
        ) : (
          <>
            <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
            <p className="join-lead">{mode === "login" ? "Log in to carry on where you stopped." : "Free to join, with credits to make your first exams."}</p>

            {mode === "signup" && (
              <fieldset className="join-roles">
                <legend className="join-label">I am a</legend>
                <div>
                  {roleOptions.map(option => (
                    <label key={option.value} data-on={selectedRole === option.value}>
                      <input type="radio" name="role" value={option.value} checked={selectedRole === option.value} onChange={() => setSelectedRole(option.value)} />
                      {option.label}
                    </label>
                  ))}
                </div>
                <p className="join-note">{roleOptions.find(option => option.value === selectedRole)?.description}</p>
              </fieldset>
            )}

            <button type="button" className="join-button join-google join-wide" onClick={handleGoogleSignIn} disabled={loading || googleLoading}>
              <GoogleLogo />
              {googleLoading ? "Connecting to Google…" : "Continue with Google"}
            </button>
            <p className="join-or">or use your email</p>

            <form onSubmit={handleAuth} className="join-form">
              {mode === "signup" && (
                <div className="join-pair">
                  <div>
                    <label className="join-label" htmlFor="firstName">First name</label>
                    <input id="firstName" className="join-input" autoComplete="given-name" value={firstName} onChange={e => setFirstName(e.target.value)} required />
                  </div>
                  <div>
                    <label className="join-label" htmlFor="lastName">Last name</label>
                    <input id="lastName" className="join-input" autoComplete="family-name" value={lastName} onChange={e => setLastName(e.target.value)} required />
                  </div>
                </div>
              )}
              {emailField(email, setEmail)}
              {mode === "signup" ? (
                <PasswordField key="new" value={password} autoComplete="new-password" hint="At least 8 characters." error={passwordError}
                  onChange={value => { setPassword(value); setPasswordError(""); }} />
              ) : (
                <div>
                  <PasswordField key="current" value={password} autoComplete="current-password" minLength={6} onChange={setPassword} />
                  <button type="button" className="join-link" onClick={() => { setShowForgotPassword(true); setForgotEmail(email); }}>Forgot your password?</button>
                </div>
              )}
              <button type="submit" className="join-button join-main-button join-wide" disabled={loading}>
                {loading ? "Please wait…" : mode === "signup" ? "Create account" : "Log in"}
              </button>
            </form>

            {mode === "signup" ? (
              <p className="join-note">
                By creating an account you agree to our <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and{" "}
                <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>. You can export your data or delete your account at any time in Settings.
              </p>
            ) : (
              <p className="join-swap">New to Examly? <button type="button" className="join-link" onClick={switchMode}>Create an account</button></p>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default Auth;
