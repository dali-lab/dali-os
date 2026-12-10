import { Row } from "../parts";

function SearchArt() {
  return (
    <div data-empty-state-art="search" className="relative flex h-14 w-24 flex-col gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi p-2" aria-hidden>
      <Row className="opacity-60" />
      <Row className="opacity-40" />
      <div className="absolute -bottom-3 -right-3 h-6 w-6 rounded-full border-2 border-os-accent" />
      <div className="absolute -bottom-4 -right-4 h-2 w-0.5 -rotate-45 rounded-full bg-os-accent" />
    </div>
  );
}

export const dataArt = {
  search: SearchArt,
};
