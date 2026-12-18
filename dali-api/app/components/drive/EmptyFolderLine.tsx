export function EmptyFolderLine() {
  return (
    <>
      <span className="touch:hidden">Files dropped here upload to this folder.</span>
      <span className="hidden touch:inline">Files you add here show up in this folder.</span>
    </>
  );
}
