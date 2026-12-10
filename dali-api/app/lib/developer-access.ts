export const DEVELOPER_ACCESS = { allow: (roles: { isLabMember: boolean }) => roles.isLabMember };
export const DEVELOPER_DOCS_ACCESS = { allow: (roles: { isCurrentMember: boolean }) => roles.isCurrentMember };
