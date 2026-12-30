import { Skeleton } from "../ui/skeleton";

export function LibrarySkeletonGrid() {
  return (
    <div
      data-testid="library-skeleton-grid"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className="flex flex-col overflow-hidden rounded-[20px] border border-fill-divider bg-fill-primary"
        >
          <Skeleton className="aspect-[4/3] w-full rounded-none" />
          <div className="flex items-center gap-3 p-3.5">
            <Skeleton className="size-8 shrink-0 rounded-10" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
