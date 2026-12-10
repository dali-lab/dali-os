import { useMemo, useState } from "react";
import { Combobox, type SelectOption } from "~/components/ui/floating";
import { OS_SELECT_TRIGGER_CLASS } from "~/components/ui/floating/styles";

export function timeZoneOptions(saved?: string | null): SelectOption[] {
  let zones: string[] = [];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = [];
  }
  if (!zones.length) zones = ["America/New_York"];
  if (saved && !zones.includes(saved)) zones = [saved, ...zones];
  return [
    { value: "", label: "Not set" },
    ...zones.map((tz) => ({ value: tz, label: tz.replace(/_/g, " ") })),
  ];
}

export function TimeZoneField({
  name = "timeZone",
  defaultValue,
  className,
}: {
  name?: string;
  defaultValue: string | null;
  className?: string;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  const options = useMemo(() => timeZoneOptions(defaultValue), [defaultValue]);
  return (
    <>
      <input type="hidden" name={name} value={value} />
      <Combobox
        value={value}
        options={options}
        onChange={setValue}
        ariaLabel="Time zone"
        placeholder="Choose a time zone"
        displayValue={value ? undefined : ""}
        className={className ?? OS_SELECT_TRIGGER_CLASS}
      />
    </>
  );
}
