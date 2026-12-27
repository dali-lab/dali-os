import type { LucideIcon } from "lucide-react";
import { Button, type ButtonProps } from "~/components/ui/Button";
import { cn } from "~/lib/cn";

/** A full-width button on a sign-in page. */
export function AuthButton({
  icon: Icon,
  loading = false,
  children,
  className,
  ...rest
}: Omit<ButtonProps, "pending" | "size"> & { icon?: LucideIcon; loading?: boolean }) {
  return (
    <Button pending={loading} className={cn("h-10 w-full", className)} {...rest}>
      {Icon && <Icon aria-hidden />}
      {children}
    </Button>
  );
}
