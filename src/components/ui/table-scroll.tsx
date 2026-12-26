import { cn } from "@/lib/utils"

/** Horizontal scroll for wide tables on a phone, with room after the last column. */
export function TableScroll({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        "min-w-0 max-w-full overflow-x-auto overscroll-x-contain pr-3 pb-1 print:overflow-visible print:pr-0 print:pb-0",
        className,
      )}
    >
      {children}
    </div>
  )
}
