import { HeaderCreditBadge } from "./HeaderCreditBadge";
import { useState, useEffect, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Brain, FileText, Target, FolderOpen, MessageSquare, Settings, LogOut, User, Menu, Search, Sparkles, Calendar, Users, MessageCircle, Link2, Sun, Moon, Plus, ChevronDown, ListChecks, GraduationCap, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { NotificationDropdown } from "./NotificationDropdown";
import { ResponsiveActionSheet } from "@/components/ui/responsive-action-sheet";
import { useWorkspaceScroll } from "@/hooks/use-workspace-scroll";
import { useKeyboardViewport } from "@/hooks/use-keyboard-viewport";
import MobileBottomNav from "./mobile/MobileBottomNav";
import MobileSpeedDial from "./mobile/MobileSpeedDial";
import "@/styles/laptop-dashboard.css";
import { useUserRole } from "@/hooks/useUserRole";
import { prefetchRoute, prefetchCommonRoutes } from "@/lib/prefetch-routes";
import { JoinClassModal } from "@/components/tutor/JoinClassModal";
import { useTheme } from "@/hooks/useTheme";
import { AiTutorChat } from "@/components/ai-tutor/AiTutorChat";
import { workspaceSidebarItems, isSidebarDestinationActive, sidebarDestinationPath } from "@/lib/workspace-sidebar-navigation";
import { useRetainedState } from "@/hooks/use-workspace-session";
import "@/styles/practice-library.css";
import { cn } from "@/lib/utils";

interface DashboardLayoutProps {
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = 'sidebar-collapsed';

export const DashboardLayout = ({ children }: DashboardLayoutProps) => {
  useWorkspaceScroll();
  useKeyboardViewport();
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    // Sideways iPads start with the slim menu, so the page keeps its width.
    return stored === null ? window.innerWidth < 1280 : stored === 'true';
  });
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { primaryRole } = useUserRole();
  const isStudentWorkspace = primaryRole !== "tutor" && primaryRole !== "teacher";
  const [joinClassModalOpen, setJoinClassModalOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [aiUnread, setAiUnread] = useState(0);
  const { theme, toggleTheme } = useTheme();
  const isSettingsRoute = location.pathname.startsWith("/settings");

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  // Prefetch common routes during browser idle time after mount
  useEffect(() => {
    return prefetchCommonRoutes();
  }, []);

  const navItems = workspaceSidebarItems(primaryRole === 'tutor');
  const [lastPaths] = useRetainedState<Record<string, string>>('navigation:last-paths:v2', {});
  const navPath = (path: string) => sidebarDestinationPath(path, lastPaths.practice);

  const handleLogout = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      toast({
        title: "Error",
        description: "Failed to log out",
        variant: "destructive",
      });
    } else {
      toast({
        title: "Logged out",
        description: "See you next time!",
      });
      navigate("/");
    }
  };

  const renderNavItem = (item: typeof navItems[0]) => {
    const isActive = isSidebarDestinationActive(location.pathname, item.path);
    return (
      <Button
        key={item.path}
        variant="ghost"
        className={`w-full transition-all duration-200 rounded-lg ${
          sidebarCollapsed ? "justify-center px-2" : "justify-start px-3"
        } ${
          isActive
            ? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold"
            : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 hover:text-foreground"
        }`}
        style={{
          borderLeft: isActive ? '2px solid hsl(var(--primary))' : '2px solid transparent',
        }}
        onClick={() => {
          navigate(navPath(item.path));
          setSidebarOpen(false);
        }}
        onMouseEnter={() => prefetchRoute(navPath(item.path))}
        onFocus={() => prefetchRoute(navPath(item.path))}
        onPointerDown={() => prefetchRoute(navPath(item.path))}
        aria-current={isActive ? "page" : undefined}
        title={sidebarCollapsed ? item.label : undefined}
      >
        <item.icon className={`w-5 h-5 ${sidebarCollapsed ? "" : "mr-3"} flex-shrink-0`} />
        {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
      </Button>
    );
  };

  return (
    <div className={cn('examly-workspace min-h-screen flex w-full bg-background', location.pathname === '/dashboard' && primaryRole !== 'tutor' && primaryRole !== 'teacher' && 'examly-home-route', ['/my-exams', '/quizzes'].includes(location.pathname) && 'examly-library-route', location.pathname === '/my-classes' && 'examly-classes-route', location.pathname === '/stats' && 'examly-stats-route')} data-workspace={isStudentWorkspace ? 'student' : 'staff'} data-menu={sidebarCollapsed ? 'closed' : 'open'}>
      {/* Desktop sidebar; tablet widths use the same five primary controls */}
      <aside
        className={`examly-workspace-sidebar hidden xl:block fixed left-0 top-0 h-screen bg-sidebar-background border-r border-sidebar-border z-50 transition-all duration-300 ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Desktop account identity + collapse */}
          <div className="h-16 border-b border-sidebar-border flex items-center px-3 gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex-shrink-0"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            >
              <Menu className="w-5 h-5 text-foreground" />
            </Button>
            {!sidebarCollapsed && (
              <div className="flex items-center">
                <span className="text-lg font-bold text-foreground">Exam</span>
                <span className="text-lg font-bold text-primary">ly</span>
              </div>
            )}
          </div>

          {/* Navigation */}
          <nav className="flex-1 p-3 overflow-y-auto">
            {/* Section label */}
            {!sidebarCollapsed && !isStudentWorkspace && (
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-3 mb-2">
                Main
              </p>
            )}
            <div className="space-y-1">
              {navItems.filter(item => item.section === "main").map(renderNavItem)}
            </div>

            {isStudentWorkspace ? <div className="h-1" /> : <Separator className="my-3 bg-border" />}

            {!sidebarCollapsed && !isStudentWorkspace && (
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-3 mb-2">
                Learning
              </p>
            )}
            <div className="space-y-1">
              {navItems.filter(item => item.section === "learning").map(renderNavItem)}
            </div>
          </nav>

          {/* Bottom section */}
          <div className="p-3 border-t border-border space-y-1">
            {/* Settings */}
            <Button
              variant="ghost"
              className={`w-full transition-all duration-200 hover:bg-black/5 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground ${
                sidebarCollapsed ? "justify-center px-0" : "justify-start"
              }`}
              onClick={() => navigate("/settings")}
              onMouseEnter={() => prefetchRoute('/settings')}
              title={sidebarCollapsed ? "Settings" : undefined}
            >
              <Settings className={`w-5 h-5 ${sidebarCollapsed ? "" : "mr-3"} flex-shrink-0`} />
              {!sidebarCollapsed && <span>Settings</span>}
            </Button>

            {/* Theme Toggle */}
            <Button
              variant="ghost"
              className={`w-full transition-all duration-200 hover:bg-black/5 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground ${
                sidebarCollapsed ? "justify-center px-0" : "justify-start"
              }`}
              onClick={toggleTheme}
              title={sidebarCollapsed ? (theme === 'light' ? 'Dark mode' : 'Light mode') : undefined}
            >
              <div className="relative w-5 h-5 flex-shrink-0">
                <Sun className={`w-5 h-5 absolute inset-0 transition-all duration-300 ${theme === 'light' ? 'opacity-100 rotate-0' : 'opacity-0 rotate-90'}`} />
                <Moon className={`w-5 h-5 absolute inset-0 transition-all duration-300 ${theme === 'dark' ? 'opacity-100 rotate-0' : 'opacity-0 -rotate-90'}`} />
              </div>
              {!sidebarCollapsed && (
                <span className="ml-3">{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
              )}
            </Button>

            {/* Logout */}
            <Button
              variant="ghost"
              className={`w-full transition-all duration-200 hover:bg-red-500/10 text-red-500 dark:text-red-400 hover:text-red-600 dark:hover:text-red-300 ${
                sidebarCollapsed ? "justify-center px-0" : "justify-start"
              }`}
              onClick={handleLogout}
              title={sidebarCollapsed ? "Log Out" : undefined}
            >
              <LogOut className={`w-5 h-5 ${sidebarCollapsed ? "" : "mr-3"} flex-shrink-0`} />
              {!sidebarCollapsed && <span>Log Out</span>}
            </Button>

            {/* Legal footer links */}
            {!sidebarCollapsed && (
              <div className="pt-3 mt-1 border-t border-border/60 flex flex-wrap items-center gap-x-3 gap-y-1 px-3">
                <button
                  onClick={() => navigate("/privacy")}
                  className="text-[11px] text-muted-foreground hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
                >
                  Privacy
                </button>
                <button
                  onClick={() => navigate("/terms")}
                  className="text-[11px] text-muted-foreground hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
                >
                  Terms
                </button>
                <span className="text-[11px] text-muted-foreground/50 ml-auto">
                  © {new Date().getFullYear()} Examly
                </span>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className={`examly-workspace-body flex-1 min-w-0 overflow-x-clip transition-all duration-300 ${sidebarCollapsed ? "xl:ml-16" : "xl:ml-64"}`}>
        {/* Top bar */}
        <header className={`sticky top-0 z-30 h-14 lg:h-16 border-b transition-all duration-200 ${
          scrolled
            ? 'bg-card border-border'
            : 'bg-card border-border shadow-none'
        }`}>
          <div className="h-full flex items-center justify-between gap-1 px-2 sm:gap-4 sm:px-4 lg:px-6">
            {/* Left: navigation menu + logo */}
            <div className="flex items-center gap-1 sm:gap-3 flex-1">
              <ResponsiveActionSheet open={menuOpen} onOpenChange={setMenuOpen} title="Workspace menu" description="Your other Examly tools and account controls."
                trigger={<Button variant="ghost" size="icon" className="examly-workspace-menu xl:hidden shrink-0" aria-label="Open workspace menu"><Menu className="h-5 w-5" /></Button>}>
                <div className="grid gap-1">
                  {navItems.map(item => <Button key={item.path} variant="ghost" className="justify-start min-h-11" aria-current={isSidebarDestinationActive(location.pathname, item.path) ? "page" : undefined} onClick={() => { setMenuOpen(false); navigate(navPath(item.path)); }}><item.icon className="h-5 w-5 mr-3" />{item.label}</Button>)}
                  <Separator className="my-2" />
                  <Button variant="ghost" className="justify-start" onClick={() => { setMenuOpen(false); navigate("/settings"); }}><User className="h-5 w-5 mr-3" />Profile & settings</Button>
                  <Button variant="ghost" className="justify-start" onClick={toggleTheme}>{theme === "light" ? <Moon className="h-5 w-5 mr-3" /> : <Sun className="h-5 w-5 mr-3" />}{theme === "light" ? "Dark mode" : "Light mode"}</Button>
                  <Button variant="ghost" className="justify-start text-destructive" onClick={handleLogout}><LogOut className="h-5 w-5 mr-3" />Log out</Button>
                </div>
              </ResponsiveActionSheet>
              <div className="examly-topbar-name flex items-center">
                <span className="text-xl font-bold text-foreground">Exam</span>
                <span className="text-xl font-bold text-primary">ly</span>
              </div>
            </div>

            {/* Right: Join Class + Upgrade + Notifications + Profile */}
            <div className="flex items-center gap-1 sm:gap-3">
              {primaryRole !== 'tutor' && (
                <>
                  {!isStudentWorkspace && <Button
                    variant="outline"
                    size="sm"
                    className="hidden sm:flex items-center gap-1.5 border-border/50 text-foreground hover:bg-muted/50 h-9"
                    onClick={() => setJoinClassModalOpen(true)}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Join Class</span>
                  </Button>}
                  <JoinClassModal
                    open={joinClassModalOpen}
                    onOpenChange={setJoinClassModalOpen}
                    onSuccess={() => {
                      setJoinClassModalOpen(false);
                      window.location.reload();
                    }}
                  />
                </>
              )}

              {!isStudentWorkspace && <Button
                variant="default"
                size="sm"
                className="hidden sm:flex items-center gap-1.5 border border-border bg-card text-foreground hover:bg-muted shadow-none transition-colors h-10"
                onClick={() => navigate("/pricing")}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Upgrade</span>
              </Button>}

              {isStudentWorkspace && <HeaderCreditBadge key={location.key} />}
              {/* One create menu for students. Phones and upright iPads use Create in the bottom bar. */}
              {primaryRole !== 'tutor' && (isStudentWorkspace ? (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" className="examly-create-menu h-11 w-11 shrink-0 bg-primary text-primary-foreground shadow-none" aria-label="Create"><Plus className="h-6 w-6" aria-hidden="true" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 p-2">
                    {[{ name: "Create exam", note: "A full paper with a timer", icon: FileText, run: () => navigate("/upload") },
                      { name: "Create quiz", note: "Short practice on one topic", icon: ListChecks, run: () => navigate("/create-practice-questions") },
                      { name: "Join a class", note: "Use the code from your teacher", icon: Users, run: () => setJoinClassModalOpen(true) }].map(item => (
                      <DropdownMenuItem key={item.name} onSelect={item.run} className="min-h-14 cursor-pointer gap-3 text-base">
                        <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                        <span className="leading-snug"><b className="block font-semibold">{item.name}</b><small className="text-sm text-muted-foreground">{item.note}</small></span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" className="examly-desktop-create hidden xl:flex items-center gap-1.5 h-9 bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm">
                      <Plus className="w-3.5 h-3.5" /> Create
                      <ChevronDown className="w-3 h-3 opacity-80" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 bg-card border-border/50">
                    <DropdownMenuItem onClick={() => navigate("/upload")} className="cursor-pointer gap-2">
                      <FileText className="w-4 h-4 text-primary" />
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold">Mock Exam</span>
                        <span className="text-xs text-muted-foreground">Full timed paper</span>
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate("/create-practice-questions")} className="cursor-pointer gap-2">
                      <ListChecks className="w-4 h-4 text-success" />
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold">Practice Quiz</span>
                        <span className="text-xs text-muted-foreground">Quick drill or quiz</span>
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setJoinClassModalOpen(true)} className="cursor-pointer gap-2">
                      <Users className="w-4 h-4 text-[#a78bfa]" />
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold">Join Class</span>
                        <span className="text-xs text-muted-foreground">Enter an invite code</span>
                      </div>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {!isStudentWorkspace && <HeaderCreditBadge key={location.key} />}
              <NotificationDropdown />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors px-1 gap-2 h-9">
                    <Avatar className="w-8 h-8 border border-border">
                      <AvatarFallback className="bg-secondary text-foreground text-xs">
                        <User className="w-3.5 h-3.5" />
                      </AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 bg-card border-border/50">
                  <DropdownMenuItem onClick={() => navigate("/settings")} className="cursor-pointer">
                    <Settings className="w-4 h-4 mr-2" />
                    Settings
                  </DropdownMenuItem>
                  {isStudentWorkspace && <DropdownMenuItem onClick={() => navigate("/pricing")} className="cursor-pointer">
                    <Sparkles className="w-4 h-4 mr-2" />
                    Plans
                  </DropdownMenuItem>}
                  <DropdownMenuItem onClick={handleLogout} className="text-destructive cursor-pointer">
                    <LogOut className="w-4 h-4 mr-2" />
                    Log Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {/* Page content — always reserve room for the mobile bottom tab bar */}
        <main className="examly-workspace-main mx-auto w-full max-w-[1440px] p-4 md:px-6 md:py-8 xl:px-8 xl:pb-8 overflow-x-clip">{children}</main>
      </div>

      <MobileBottomNav tutor={primaryRole === 'tutor'} onCreate={() => setCreateOpen(true)} />
      <ResponsiveActionSheet open={createOpen} onOpenChange={setCreateOpen} title="Create" description="Choose an existing Examly activity." returnFocus={() => document.querySelector<HTMLButtonElement>('[data-workspace-create]')?.focus()}
        trigger={<button type="button" className="hidden" tabIndex={-1} aria-hidden="true" />}>
        <div className="grid gap-2">
          <Button variant="outline" className="justify-start" onClick={() => { setCreateOpen(false); navigate(primaryRole === 'tutor' ? '/tutor/exams/create' : '/upload'); }}><FileText className="h-5 w-5 mr-3" />Create mock exam</Button>
          <Button variant="outline" className="justify-start" onClick={() => { setCreateOpen(false); navigate('/create-practice-questions'); }}><ListChecks className="h-5 w-5 mr-3" />Create practice quiz</Button>
          {primaryRole === 'tutor' ? <Button variant="outline" className="justify-start" onClick={() => { setCreateOpen(false); navigate('/tutor/exams/create-manual'); }}><FileText className="h-5 w-5 mr-3" />Create manual exam</Button> : <Button variant="outline" className="justify-start" onClick={() => { setCreateOpen(false); setJoinClassModalOpen(true); }}><Users className="h-5 w-5 mr-3" />Join class</Button>}
          <Button variant="outline" className="justify-start" onClick={() => { setCreateOpen(false); setAiChatOpen(true); }}><MessageCircle className="h-5 w-5 mr-3" />Ask AI tutor</Button>
        </div>
      </ResponsiveActionSheet>
      {/* Student laptop has one direct AI control; create actions live in the top bar. */}
      {primaryRole !== 'tutor' && !isSettingsRoute && <div className="examly-desktop-quick-actions hidden xl:block">
        {isStudentWorkspace ? <Button className="laptop-ask-ai fixed bottom-6 right-6 z-[45] h-11 gap-2 rounded-full px-4 shadow-sm" onClick={() => setAiChatOpen(true)} aria-expanded={aiChatOpen}>
          <MessageCircle className="h-4 w-4" aria-hidden="true" />Ask AI
          {aiUnread > 0 && <span className="rounded-full bg-primary-foreground px-1.5 text-xs text-primary" aria-label={`${aiUnread} unread messages`}>{aiUnread > 9 ? "9+" : aiUnread}</span>}
        </Button> : <MobileSpeedDial onCreateExam={() => navigate('/upload')} onCreateQuiz={() => navigate('/create-practice-questions')} onAskAI={() => setAiChatOpen(true)} aiUnreadCount={aiUnread} />}
      </div>}

      {/* AI Tutor Chat — appears on every authenticated page */}
      <AiTutorChat
        open={aiChatOpen}
        onOpenChange={setAiChatOpen}
        onUnreadChange={setAiUnread}
      />
    </div>
  );
};
