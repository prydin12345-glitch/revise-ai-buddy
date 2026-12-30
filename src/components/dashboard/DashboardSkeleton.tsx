import { Skeleton } from "@/components/ui/skeleton";
import "@/styles/student-home.css";

/** Same shape as the finished page, so nothing jumps when the data arrives. */
export const DashboardSkeleton = () => (
  <div className="student-home sh-loading" role="status" aria-label="Loading your dashboard">
    <Skeleton className="sh-loading-banner rounded-none" />
    <div className="sh-loading-cards">
      <Skeleton className="h-[260px]" />
      <Skeleton className="h-[260px]" />
      <Skeleton className="h-[260px]" />
    </div>
    <div className="sh-loading-lists">
      <Skeleton className="h-[320px]" />
      <Skeleton className="h-[320px]" />
    </div>
  </div>
);
