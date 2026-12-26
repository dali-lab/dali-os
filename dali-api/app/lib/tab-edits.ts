type TabForm = { tab: () => string | null; dirty: () => boolean };

const forms = new Set<TabForm>();

/** A form on a desktop tab's page. It stays listed while its tab is in the background. */
export function addTabForm(form: TabForm): () => void {
  forms.add(form);
  return () => void forms.delete(form);
}

export function tabHasEdits(id: string): boolean {
  return [...forms].some((f) => f.tab() === id && f.dirty());
}

/** Drops the forms of tabs that have closed: a page that closes in the background never says so itself. */
export function forgetClosedTabs(isOpen: (id: string) => boolean) {
  for (const f of forms) {
    const id = f.tab();
    if (id !== null && !isOpen(id)) forms.delete(f);
  }
}
