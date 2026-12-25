import { Drawer } from "~/components/ui/Drawer";
import { FormField } from "~/components/ui/FormField";
import { Toggle } from "~/components/ui/Toggle";
import type { Journey } from "~/journeys/lib/types";

const TIPS = [
  "Click a module to edit its details, pages, slides, lab and quiz.",
  "Drag from a module's right dot onto another module to make it a prerequisite.",
  "Click a connection and press Delete to remove it.",
];

export function JourneySettingsDrawer({
  journey,
  isLive,
  onChange,
  onClose,
}: {
  journey: Journey;
  isLive: boolean;
  onChange: (fn: (j: Journey) => Journey) => void;
  onClose: () => void;
}) {
  return (
    <Drawer open title="Settings" isDirty={false} onClose={onClose}>
      <div className="os-form flex flex-col gap-5 overflow-y-auto px-6 pb-6">
        <FormField label="Name" value={journey.title} onChange={(title) => onChange((j) => ({ ...j, title }))} />
        <FormField
          label="Description"
          multiline
          rows={3}
          value={journey.description}
          placeholder="Who is this journey for, and where does it get them?"
          onChange={(description) => onChange((j) => ({ ...j, description }))}
        />
        <Toggle
          tone="os"
          label="Recommended for new members"
          description="Shown first on the Journeys page until someone starts it."
          checked={Boolean(journey.recommended)}
          onChange={(e) => {
            const recommended = e.currentTarget.checked || undefined;
            onChange((j) => ({ ...j, recommended }));
          }}
        />
        <p className="text-sm text-muted-foreground">
          {isLive ? "These wait with your other edits until you press Publish changes." : "These save to your draft. Nobody else sees them until you publish."}
        </p>
        <section className="border-t border-border pt-5">
          <h3 className="os-field-label">How the map works</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-muted-foreground marker:text-os-muted">
            {TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </section>
      </div>
    </Drawer>
  );
}
