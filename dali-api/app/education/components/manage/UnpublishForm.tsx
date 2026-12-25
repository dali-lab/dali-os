import { Form } from "react-router";
import { Button } from "~/components/ui/Button";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { unpublishConfirm } from "~/education/lib/studio-model";
import type { OfferingType } from "~/education/lib/offering-type";

export function UnpublishForm({ type }: { type: OfferingType }) {
  const confirmSubmit = useConfirmSubmit();
  return (
    <Form method="post" onSubmit={confirmSubmit(unpublishConfirm(type))}>
      <input type="hidden" name="intent" value="set-status" />
      <input type="hidden" name="status" value="Draft" />
      <Button type="submit" variant="secondary">
        Unpublish
      </Button>
    </Form>
  );
}
