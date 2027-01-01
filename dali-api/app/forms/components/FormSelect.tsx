import type { ComponentProps } from "react";
import { SEARCH_THRESHOLD, Select } from "~/components/ui/floating";
import { formPickerOptions, type BindableForm } from "~/forms/lib/form-picker";

type SelectProps = ComponentProps<typeof Select<string>>;

/** The one picker for choosing a form a feature will use. */
export function FormSelect({
  forms,
  placeholder = "Choose a form",
  ...props
}: { forms: BindableForm[] } & Pick<
  SelectProps,
  "ariaLabel" | "name" | "value" | "defaultValue" | "onChange" | "placeholder"
>) {
  return (
    <Select
      {...props}
      placeholder={placeholder}
      options={formPickerOptions(forms)}
      emptyLabel="No forms yet"
      buttonClassName="w-full"
      searchable={forms.length > SEARCH_THRESHOLD}
      searchPlaceholder="Search forms"
      noMatchesLabel="No forms match"
    />
  );
}
