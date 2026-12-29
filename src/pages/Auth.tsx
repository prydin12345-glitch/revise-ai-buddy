import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { GraduationCap, Users, BookOpen, Mail, ChevronLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getSafeRedirectFromParams, getSafeRedirectPath } from "@/lib/safe-redirect";
import { lovable } from "@/integrations/lovable";
import { useToast } from "@/hooks/use-toast";
import { toast as sonnerToast } from "sonner";
import { motion } from "framer-motion";

const GOOGLE_REDIRECT_KEY = "examly-google-redirect";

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
  const [confirmPassword, setConfirmPassword] = useState("");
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
    { value: "student", label: "Student", icon: GraduationCap, description: "I'm here to learn and revise" },
    { value: "teacher", label: "Teacher", icon: BookOpen, description: "I want to create and assign exams" },
    { value: "tutor", label: "Tutor", icon: Users, description: "I tutor students privately" },
  ] as const;

  // Where to return after authenticating (e.g. an OAuth consent request)
  const nextPath = getSafeRedirectFromParams(searchParams, "next", "");

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        const storedPath = sessionStorage.getItem(GOOGLE_REDIRECT_KEY);
        const destination = nextPath || getSafeRedirectPath(storedPath || "", "/dashboard");
        sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
        navigate(destination, { replace: true });
      }
    });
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
    setGoogleLoading(true);

    try {
      const result = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: `${window.location.origin}/auth`,
      });

      if (result.error) {
        sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
        toast({
          title: "Google sign-in failed",
          description: result.error instanceof Error ? result.error.message : "Please try again.",
          variant: "destructive",
        });
        return;
      }

      if (result.redirected) return;

      sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
      navigate(destination, { replace: true });
    } catch (error) {
      sessionStorage.removeItem(GOOGLE_REDIRECT_KEY);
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
        if (password !== confirmPassword) {
          setPasswordError("Passwords do not match");
          setLoading(false);
          return;
        }
        if (password.length < 8) {
          setPasswordError("Password must be at least 8 characters");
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

  const inputClass = "w-full bg-card border-input focus:border-primary transition-colors";

  return (
    <div className="examly-auth min-h-screen flex bg-background text-foreground relative">
      {/* ── Left panel (desktop only) ── */}
      <div className="hidden md:flex flex-col justify-center w-1/2 max-w-2xl px-10 lg:px-16 py-12 border-r border-border bg-secondary/40 relative z-10">
        <motion.div initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6 }}>
          <button onClick={() => navigate("/")} className="text-2xl font-bold tracking-tight mb-12 block hover:opacity-80 transition-opacity bg-transparent border-none cursor-pointer text-foreground font-[inherit]">
            Examly
          </button>
          <h2 className="text-3xl font-bold mb-4 leading-tight">
            A space for focused revision
          </h2>
          <p className="text-muted-foreground leading-relaxed mb-12 max-w-md">
            Practise exam-style questions, show your working and review your feedback in one place.
          </p>

          <div className="space-y-4">
            {[
              { value: "Mock papers", label: "Practice shaped around your subject and qualification" },
              { value: "Question feedback", label: "Review your marks and understand your next steps" },
              { value: "Your progress", label: "Keep your papers, profiles and study activity together" },
            ].map((item, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.5, delay: 0.3 + i * 0.1 }}
                className="border-t border-border pt-4"
              >
                <div>
                  <div className="text-sm font-semibold">{item.value}</div>
                  <div className="text-xs text-muted-foreground">{item.label}</div>
                </div>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* ── Right panel (form) ── */}
      <div className="flex-1 min-w-0 flex items-center justify-center p-5 sm:p-8 lg:p-12 relative z-10">
        {showForgotPassword ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md"
          >
            <div className="rounded-lg border border-border bg-card p-6 md:p-8">
              {!forgotSent ? (
                <>
                  <button
                    onClick={() => { setShowForgotPassword(false); setForgotEmail(""); }}
                    className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0 mb-4 font-[inherit]"
                  >
                    <ChevronLeft size={16} />
                    Back to login
                  </button>
                  <h2 className="text-xl font-bold mb-2">Reset your password</h2>
                  <p className="text-sm text-muted-foreground mb-6">
                    Enter the email address you used to sign up and we'll send you a link to reset your password.
                  </p>

                  <div className="space-y-2 mb-5">
                    <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Email address
                    </Label>
                    <Input
                      type="email"
                      value={forgotEmail}
                      onChange={e => setForgotEmail(e.target.value)}
                      onKeyDown={e => e.key === "Enter" && handleForgotPassword()}
                      placeholder="your@email.com"
                      autoFocus
                      className={inputClass}
                    />
                  </div>

                  <Button className="w-full" onClick={handleForgotPassword} disabled={forgotLoading}>
                    {forgotLoading ? "Sending..." : "Send reset link"}
                  </Button>
                </>
              ) : (
                <div className="text-center">
                  <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-5">
                    <Mail size={24} className="text-primary" strokeWidth={1.8} />
                  </div>
                  <h2 className="text-xl font-bold mb-2">Check your email</h2>
                  <p className="text-sm text-muted-foreground mb-1">
                    We sent a password reset link to
                  </p>
                  <div className="text-sm font-semibold text-primary mb-5">
                    {forgotEmail}
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed mb-6">
                    The link expires in 1 hour. If you do not see the email check your spam folder.
                  </p>
                  <button
                    onClick={() => { setForgotSent(false); handleForgotPassword(); }}
                    className="text-sm text-primary hover:underline bg-transparent border-none cursor-pointer p-0 mb-4 font-[inherit]"
                  >
                    Resend email
                  </button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => { setShowForgotPassword(false); setForgotSent(false); setForgotEmail(""); }}
                  >
                    Back to login
                  </Button>
                </div>
              )}
            </div>
          </motion.div>
        ) : showEmailConfirmation ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md"
          >
            <div className="rounded-lg border border-border bg-card p-8 text-center">
              <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-5">
                <Mail size={24} className="text-primary" strokeWidth={1.8} />
              </div>
              <h2 className="text-xl font-bold mb-2">Check your email</h2>
              <p className="text-sm text-muted-foreground mb-2">
                We've sent a confirmation link to:
              </p>
              <div className="text-sm font-semibold text-primary mb-5">
                {confirmedEmail}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed mb-7">
                Click the link in the email to verify your account and get started. The link will expire in 24 hours.
              </p>
              <Button
                variant="outline"
                className="w-full mb-3"
                onClick={handleResendVerification}
                disabled={resendCooldown > 0 || resendLoading}
              >
                {resendCooldown > 0
                  ? `Resend in ${resendCooldown}s`
                  : resendLoading
                  ? "Sending..."
                  : "Resend confirmation email"}
              </Button>
              <button
                onClick={() => { setShowEmailConfirmation(false); setMode("login"); }}
                className="text-xs text-muted-foreground hover:text-muted-foreground transition-colors bg-transparent border-none cursor-pointer font-[inherit]"
              >
                Back to sign in
              </button>
            </div>
            <div className="text-center mt-4">
              <span className="text-xs text-muted-foreground">Wrong email? </span>
              <button
                onClick={() => setShowEmailConfirmation(false)}
                className="text-xs text-primary hover:underline bg-transparent border-none cursor-pointer font-[inherit]"
              >
                Go back
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="w-full max-w-md"
          >
            {/* Mobile logo */}
            <div className="md:hidden text-center mb-8">
              <button onClick={() => navigate("/")} className="text-2xl font-bold tracking-tight bg-transparent border-none cursor-pointer text-foreground font-[inherit]">Examly</button>
            </div>

            <div className="text-center mb-8">
              <h1 className="text-2xl font-bold mb-1">
                {mode === "login" ? "Welcome back" : "Create your account"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {mode === "login" ? "Sign in to continue your revision" : "Start practising smarter today"}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-card p-6 md:p-8">
              <Button
                type="button"
                variant="outline"
                onClick={handleGoogleSignIn}
                disabled={loading || googleLoading}
                className="w-full gap-2.5 border-[#747775] bg-white px-3 text-sm font-medium text-[#1F1F1F] hover:bg-[#F7F8F8] hover:text-[#1F1F1F] dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3] dark:hover:bg-[#1F1F20] dark:hover:text-[#E3E3E3]"
              >
                <GoogleLogo />
                {googleLoading ? "Connecting to Google..." : "Continue with Google"}
              </Button>

              <div className="relative my-5" aria-hidden="true">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">Or continue with email</span>
                </div>
              </div>

              <form onSubmit={handleAuth} className="space-y-5">
                {mode === "signup" && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="firstName" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                          First Name
                        </Label>
                        <Input id="firstName" type="text" placeholder="John" value={firstName} onChange={e => setFirstName(e.target.value)} required className={inputClass} />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="lastName" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                          Last Name
                        </Label>
                        <Input id="lastName" type="text" placeholder="Doe" value={lastName} onChange={e => setLastName(e.target.value)} required className={inputClass} />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">I am a...</Label>
                      <RadioGroup value={selectedRole} onValueChange={(v: any) => setSelectedRole(v)}>
                        {roleOptions.map(option => {
                          const Icon = option.icon;
                          return (
                            <div key={option.value} className="flex items-center space-x-3 border border-border/50 rounded-lg p-3 hover:border-primary/30 cursor-pointer transition-colors">
                              <RadioGroupItem value={option.value} id={option.value} />
                              <Label htmlFor={option.value} className="flex items-center gap-3 cursor-pointer flex-1">
                                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                                  <Icon className="w-4 h-4 text-primary" />
                                </div>
                                <div className="flex-1">
                                  <div className="text-sm font-medium">{option.label}</div>
                                  <div className="text-xs text-muted-foreground">{option.description}</div>
                                </div>
                              </Label>
                            </div>
                          );
                        })}
                      </RadioGroup>
                    </div>
                  </>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Email</Label>
                  <Input id="email" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required className={inputClass} />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Password</Label>
                    {mode === "login" && (
                      <button
                        type="button"
                        onClick={() => { setShowForgotPassword(true); setForgotEmail(email); }}
                        className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors bg-transparent border-none cursor-pointer p-0 font-[inherit]"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <Input id="password" type="password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} className={inputClass} />
                </div>

                {mode === "signup" && (
                  <div className="space-y-2">
                    <Label htmlFor="confirmPassword" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Confirm Password</Label>
                    <Input
                      id="confirmPassword"
                      type="password"
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={e => {
                        setConfirmPassword(e.target.value);
                        if (e.target.value !== password) {
                          setPasswordError("Passwords do not match");
                        } else {
                          setPasswordError("");
                        }
                      }}
                      required
                      className={`${inputClass} ${passwordError ? "border-destructive" : ""}`}
                    />
                    {passwordError && (
                      <p className="text-xs text-destructive mt-1">{passwordError}</p>
                    )}
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Please wait..." : mode === "signup" ? "Create Account" : "Sign In"}
                </Button>

                {mode === "signup" && (
                  <p className="text-[11px] leading-relaxed text-muted-foreground text-center">
                    By creating an account you agree to our{" "}
                    <a href="/terms" target="_blank" className="text-muted-foreground hover:text-foreground underline underline-offset-2">
                      Terms of Service
                    </a>{" "}
                    and{" "}
                    <a href="/privacy" target="_blank" className="text-muted-foreground hover:text-foreground underline underline-offset-2">
                      Privacy Policy
                    </a>
                    . You can export your data or delete your account at any time from Settings.
                  </p>
                )}
              </form>
            </div>

            <p className="text-center text-sm text-muted-foreground mt-6">
              {mode === "login" ? "Don't have an account? " : "Already have an account? "}
              <button onClick={() => { setMode(mode === "login" ? "signup" : "login"); setPasswordError(""); setConfirmPassword(""); }} className="text-primary font-semibold hover:underline bg-transparent border-none cursor-pointer font-[inherit]">
                {mode === "login" ? "Sign up free" : "Sign in"}
              </button>
            </p>

            <div className="text-center mt-4">
              <button onClick={() => navigate("/")} className="text-xs text-muted-foreground/50 hover:text-muted-foreground transition-colors bg-transparent border-none cursor-pointer font-[inherit]">
                ← Back to home
              </button>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
};

export default Auth;
