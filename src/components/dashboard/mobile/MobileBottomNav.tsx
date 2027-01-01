import { useLaunch } from "@/launch";
import { prefetchRoute } from "@/lib/prefetch-routes";
import { useLocation, useNavigate } from 'react-router-dom';
import MobileTabBar from './MobileTabBar';
import { activeWorkspaceTab, workspaceDestinations, scrollWorkspaceToTop, isWorkspaceListRoute } from '@/lib/workspace-navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { User } from 'lucide-react';
import { ResponsiveActionSheet } from '@/components/ui/responsive-action-sheet';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { workspaceSidebarItems, isSidebarDestinationActive } from '@/lib/workspace-sidebar-navigation';
import { useRetainedState } from '@/hooks/use-workspace-session';
import { useWorkspaceNavigationPending } from '@/hooks/use-workspace-navigation-pending';

export default function MobileBottomNav({ tutor = false, onCreate, children }: { children?: ReactNode; tutor?: boolean; onCreate: () => void }) {
  const { pathname, search, hash } = useLocation();
  const navigationPending = useWorkspaceNavigationPending();
  const [lastPaths, setLastPaths] = useRetainedState<Record<string, string>>('navigation:last-paths:v2', {});
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const access = useLaunch();
  const direct = workspaceDestinations(tutor);
  const extra = workspaceSidebarItems(tutor).filter(item => (access.classes || item.path !== "/my-classes") && !direct.some(tab => tab.path === item.path));
  const go = (path: string) => { setOpen(false); navigate(path); };
  useEffect(() => {
    const key = activeWorkspaceTab(pathname, tutor);
    if (!key || !isWorkspaceListRoute(pathname, tutor)) return;
    const path = pathname + search + hash;
    setLastPaths(previous => previous[key] === path ? previous : { ...previous, [key]: path });
  }, [pathname, search, hash, tutor, setLastPaths]);
  return <>
    <MobileTabBar moreOpen={open} tutor={tutor} active={activeWorkspaceTab(pathname, tutor)} onNavigate={key => {
      if (key === 'create') { onCreate(); return; }
      if (key === 'more') { setOpen(true); return; }
      const tab = direct.find(item => item.key === key);
      if (!tab?.path) return;
      if (!navigationPending && activeWorkspaceTab(pathname, tutor) === key && isWorkspaceListRoute(pathname, tutor)) scrollWorkspaceToTop();
      else { const path = lastPaths[key] || tab.path; prefetchRoute(path); navigate(path); }
    }} />
    <ResponsiveActionSheet open={open} onOpenChange={setOpen} title="More" description="Your other Examly tools and account controls."
      returnFocus={() => document.querySelector<HTMLButtonElement>('[data-workspace-more]')?.focus()}
      trigger={<button type="button" className="hidden" tabIndex={-1} aria-hidden="true" />}>
      <div className="grid gap-1">
        {extra.map(item => (
          <Button key={item.path} variant="ghost" className="justify-start min-h-11"
            aria-current={isSidebarDestinationActive(pathname, item.path) ? "page" : undefined}
            onClick={() => go(item.path)}>
            <item.icon className="h-5 w-5 mr-3" />{item.label}
          </Button>
        ))}
        <Separator className="my-2" />
        <Button variant="ghost" className="justify-start min-h-11" onClick={() => go(lastPaths.more || lastPaths.profile || '/settings')}>
          <User className="h-5 w-5 mr-3" />Profile &amp; settings
        </Button>
        {children}
      </div>
    </ResponsiveActionSheet>
  </>;
}
