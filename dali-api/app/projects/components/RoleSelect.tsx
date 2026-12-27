import { Select } from "~/components/ui/floating";
import { STAFFING_CONTROL } from "./staffing-controls";

type Role = "mentor" | "mentee";

export function RoleSelect({
  memberName,
  isMentor,
  onChange,
}: {
  memberName: string;
  isMentor: boolean;
  onChange: (isMentor: boolean) => void;
}) {
  const value: Role = isMentor ? "mentor" : "mentee";
  return (
    <Select<Role>
      value={value}
      ariaLabel={`Role for ${memberName}: ${value}`}
      buttonClassName={STAFFING_CONTROL} bare
      options={[
        { value: "mentor", label: "Mentor", description: "Guides a mentee in their domain" },
        { value: "mentee", label: "Mentee", description: "Paired with a mentor at finalize" },
      ]}
      onChange={(next) => {
        if (next !== value) onChange(next === "mentor");
      }}
    />
  );
}
