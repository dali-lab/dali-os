import { Button } from "~/components/ui/Button";
import { useRef, useState } from "react";
import { LogIn } from "lucide-react";
import { fullName } from "~/lib/display";
import { useDialog } from "~/components/ui/dialog";

// A native form, not a fetcher: /admin/impersonate swaps the session cookie,
// so the whole shell has to reload as the other person.
export function ImpersonateButton({
  user,
  disabled,
}: {
  user: { id: string; firstName: string; lastName: string; email: string | null };
  disabled?: boolean;
}) {
  const dialog = useDialog();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const name = fullName(user) || user.email || "this user";

  async function handleClick() {
    if (submitting) return;
    const ok = await dialog.confirm({
      title: `Log in as ${name}?`,
      description:
        "You'll browse DALI OS as this user until you stop. Every action is recorded against your own admin account, and a banner stays up the whole time.",
      tone: "default",
      confirmLabel: "Log in as user",
    });
    if (!ok) return;
    setSubmitting(true);
    formRef.current?.submit();
  }

  return (
    <form ref={formRef} method="post" action="/admin/impersonate" className="inline">
      <input type="hidden" name="userId" value={user.id} />
      <Button
        variant="secondary"
        pending={submitting}
        disabledReason={disabled && "You can't impersonate yourself."}
        onClick={() => void handleClick()}
      >
        <LogIn className="size-icon-sm" aria-hidden />
        Log in as
      </Button>
    </form>
  );
}
