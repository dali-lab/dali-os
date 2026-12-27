export const OPEN_PROJECT = { archived: false, earlierOnly: false, pastReader: false };
export const OPEN_OFFERING = { archived: false, pastReader: false, instructor: false };

/** Module mock for `~/lib/space-access.server` where every space is open. Plain functions, so `vi.resetAllMocks()` leaves them alone. */
export function openSpaceMock() {
  return {
    projectSpaceState: async () => OPEN_PROJECT,
    offeringSpaceState: async () => OPEN_OFFERING,
    isReadOnlySpace: async () => false,
  };
}
