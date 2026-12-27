import { PageTitle } from "~/components/PageTitle";
import { Link } from "react-router";
import { MaterialPageBody } from "~/education/components/MaterialPageBody";
import { buttonClasses } from "~/components/ui/Button";
import type { OfferingSurface } from "~/education/lib/offering-surface";

type OfferingPageViewProps = {
  surface: OfferingSurface;
  page: { id: string; title: string; studentEditable: boolean; content: Parameters<typeof MaterialPageBody>[0]["content"] };
  collabToken: Parameters<typeof MaterialPageBody>[0]["collabToken"];
  userName: string;
  isManager: boolean;
};

export function OfferingPageView({
  surface,
  page,
  collabToken,
  userName,
  isManager,
}: OfferingPageViewProps) {
  const body = (
    <MaterialPageBody
      key={page.id}
      pageId={page.id}
      studentEditable={page.studentEditable}
      content={page.content}
      collabToken={collabToken}
      userName={userName}
    />
  );

  if (surface.kind === "portal") {
    return (
      <div className="w-full px-4 sm:px-6 py-8 flex flex-col gap-4">
        <header>
          <PageTitle>{page.title}</PageTitle>
        </header>
        {body}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 max-w-reading">
      <header className="flex items-start justify-between gap-4">
        <div>
          <PageTitle>{page.title}</PageTitle>
        </div>
        {isManager && (
          <Link to={`/documents/${page.id}`} className={buttonClasses("secondary")}>
            Open in editor
          </Link>
        )}
      </header>
      {body}
    </div>
  );
}
