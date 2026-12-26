export const approveAllConfirm = (pending: number) => ({
  title: pending === 1 ? "Accept the application in review?" : `Accept all ${pending} applications in review?`,
  description: "Seats go in the order people applied, and everyone accepted gets an email. When the seats run out, the rest stay in review.",
  confirmLabel: "Accept",
});
