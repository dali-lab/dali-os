import { Link } from "react-router";
import { buttonClasses } from "~/components/ui/Button";
import { BlockTile } from "~/components/alumni-onboarding/Wall";
import { tileById, type OnboardingStep } from "~/alumni/lib/alumni-onboarding";

export type AlumniProfileState = { step: OnboardingStep | null };

const FILLED = ["t4", "t5", "t8"];

export function alumniProfileCopy(step: AlumniProfileState["step"]): { heading: string; line: string } {
  switch (step) {
    case null:
      return {
        heading: "Two ways to finish your profile",
        line: "Your alumni profile starts from what DALI already has on record.",
      };
    case "email":
      return { heading: "Your email is next", line: "Step 1 of 3 follows it." };
    case "lab":
      return {
        heading: "Your quest with Tim is saved so far",
        line: "The lab opens on the questions still to answer.",
      };
    default:
      return {
        heading: `Step ${{ details: 1, about: 2, openTo: 3 }[step]} of 3 is next`,
        line: "The screens before it are saved.",
      };
  }
}

export function AlumniProfileCard({ profile }: { profile: AlumniProfileState }) {
  const { heading, line } = alumniProfileCopy(profile.step);
  return (
    <section
      aria-label="Alumni profile"
      className="mt-4 flex items-center gap-4 rounded-xl bg-card py-3.5 pl-3.5 pr-5"
    >
      <div className="grid shrink-0 grid-cols-3 gap-1" aria-hidden>
        {FILLED.map((id) => (
          <div key={id} className="size-[30px]">
            <BlockTile tile={tileById(id)} />
          </div>
        ))}
        {FILLED.map((id) => (
          <div key={`empty-${id}`} data-empty className="size-[30px] p-[3px]">
            <div className="h-full w-full rounded-sm border-[1.5px] border-dashed border-os-container-hi" />
          </div>
        ))}
      </div>
      <div className="flex min-w-0 grow flex-col gap-0.5">
        <div className="text-sm font-bold text-os-muted">Alumni profile</div>
        <div className="text-base font-bold text-foreground">{heading}</div>
        <div className="text-sm text-muted-foreground">{line}</div>
      </div>
      <Link to="/alumni/onboarding" className={buttonClasses("primary", "md", "shrink-0")}>
        Continue
      </Link>
    </section>
  );
}
