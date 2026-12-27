import { FormDialog } from "~/components/ui/FormDialog";
import { FormField } from "~/components/ui/FormField";

/** Saving opens the new member's profile, so the dialog only closes itself when someone leaves it. */
export function NewMemberDialog({ onClose }: { onClose: () => void }) {
  return (
    <FormDialog title="New member" submitLabel="Create" size="large" onClose={onClose}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField name="firstName" label="First name" required autoFocus />
        <FormField name="lastName" label="Last name" required />
        <FormField name="email" label="Email" type="email" required placeholder="name@dali.dartmouth.edu" />
        <FormField name="dartmouthEmail" label="Dartmouth email" optional type="email" placeholder="name@dartmouth.edu" />
        <FormField name="classYear" label="Class year" optional type="number" placeholder="2026" />
        <FormField name="pronouns" label="Pronouns" optional />
        <FormField name="major" label="Majors" optional placeholder="Separate with commas" />
        <FormField name="hometown" label="Hometown" optional />
        <FormField name="linkedinUrl" label="LinkedIn URL" optional />
        <FormField name="personalSite" label="Personal site" optional />
      </div>
    </FormDialog>
  );
}
