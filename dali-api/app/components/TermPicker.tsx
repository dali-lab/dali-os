import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { cycleChoices, termChoices, type CycleOption, type TermOption } from "~/lib/terms.shared";
import { Select, type SelectOption } from "~/components/ui/floating";

type PickerProps = {
  /** The value the loader used, so the trigger matches the data on screen. */
  selected: string;
  /** Takes the choice instead of writing it to the URL. */
  onChange?: (value: string) => void;
  /** The param it writes, and params that belong to the old choice. */
  param?: string;
  clearOnChange?: string[];
  /** For a switcher, so Back doesn't step through every one you passed. */
  replace?: boolean;
  /** Layout only. */
  buttonClassName?: string;
};

function Picker({
  options,
  ariaLabel,
  placeholder,
  selected,
  onChange,
  param,
  clearOnChange = [],
  replace = false,
  buttonClassName = "w-full sm:w-auto sm:min-w-[104px]",
}: PickerProps & { options: SelectOption[]; ariaLabel: string; placeholder: string; param: string }) {
  const [, setSearchParams] = useQueuedSearchParams();

  function apply(value: string) {
    if (onChange) return onChange(value);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set(param, value);
        for (const key of clearOnChange) next.delete(key);
        return next;
      },
      { replace },
    );
  }

  return (
    <Select
      value={selected}
      options={options}
      ariaLabel={ariaLabel}
      placeholder={placeholder}
      size="sm"
      buttonClassName={buttonClassName}
      onChange={apply}
    />
  );
}

/** The term a page is about, first in its toolbar row. Writes `?term=<id>`. */
export function TermPicker({
  terms,
  includeAll = true,
  includeUpcoming = false,
  fullNames = false,
  formatLabel,
  param = "term",
  ...rest
}: PickerProps & {
  terms: TermOption[];
  includeAll?: boolean;
  includeUpcoming?: boolean;
  /** "Spring 2026" in place of "26S", for people outside the lab. */
  fullNames?: boolean;
  /** Words the trigger, like "Active in 26F". The open list keeps plain terms. */
  formatLabel?: (label: string) => string;
}) {
  const options = termChoices(terms, { includeAll, includeUpcoming, fullNames }).map((o) =>
    formatLabel ? { ...o, label: formatLabel(o.label) } : o,
  );
  return <Picker {...rest} param={param} options={options} ariaLabel="Term" placeholder="Pick a term" />;
}

/** The hiring cycle a page is about, first in its toolbar row. Writes `?cycle=<id>`. */
export function CyclePicker({
  cycles,
  fullNames = false,
  param = "cycle",
  ...rest
}: PickerProps & {
  cycles: CycleOption[];
  /** "Fall 2026" in place of "26F", for people outside the lab. */
  fullNames?: boolean;
}) {
  const options = fullNames ? cycles.map((c) => ({ value: c.id, label: c.name })) : cycleChoices(cycles);
  return (
    <Picker {...rest} param={param} options={options} ariaLabel="Hiring cycle" placeholder="Pick a cycle" />
  );
}
