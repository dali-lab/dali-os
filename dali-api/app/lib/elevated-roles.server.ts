import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<true>();

export const elevatedRolesWithheld = (): boolean => storage.getStore() === true;

export const runWithoutElevatedRoles = <T>(fn: () => T): T => storage.run(true, fn);

// Every exported helper that confers Core, Admin, Staff, domain lead, instructor, lab mentor or
// hiring reviewer authority. Each reads false (or empty) inside runWithoutElevatedRoles.
export const ELEVATED_ROLE_HELPERS = {
  "~/lib/roles": [
    "isAdminViaEnv",
    "isCore",
    "isAdmin",
    "isStaff",
    "isInstructor",
    "canViewForms",
    "canViewStaffing",
    "canManageStaffing",
    "isDomainLead",
    "isLeadOfDomain",
    "leadDomainIds",
    "isCycleAdmin",
    "isDomainLeadForCycle",
    "isLabMentor",
    "hasCycleAccess",
  ],
  "~/hiring/lib/cycle-access.server": ["canManageCycle", "seesAllCycleDomains"],
  "~/hiring/lib/my-work.server": ["hasHiringAccess"],
  "~/admin/lib/role-grants.server": ["canGrantRoles"],
  "~/lib/offering-manager.server": ["isOfferingManager", "isOfferingInstructor"],
  "~/projects/lib/education-board.server": ["isCurrentTermInstructor"],
  "~/resources/lib/resources.server": ["ledDomainIds"],
} as const;

// Membership and ownership checks in ~/lib/roles that a member-only caller keeps.
export const MEMBER_LEVEL_ROLE_HELPERS = ["isLabMember", "isCurrentMember", "isProjectMember", "isCoreCycle"] as const;
