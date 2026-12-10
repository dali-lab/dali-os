function PairsArt() {
  return (
    <div
      data-empty-state-art="pairs"
      className="flex h-14 w-28 items-center gap-1.5 rounded-lg border-2 border-dashed border-os-container-hi px-2.5"
      aria-hidden
    >
      <div className="h-5 w-5 shrink-0 rounded-full bg-os-container-hi" />
      <div className="flex-1 border-t-2 border-dashed border-os-accent" />
      <div className="h-5 w-5 shrink-0 rounded-full bg-os-container-hi" />
    </div>
  );
}

export const peopleArt = {
  pairs: PairsArt,
};
