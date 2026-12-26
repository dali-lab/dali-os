import type { EventCategory, Rsvp } from '../types/calendar';

export const CATEGORY_META: Record<EventCategory, { label: string; color: 'active' | 'queued' | 'waiting' | 'blue' }> = {
  dali: { label: 'DALI', color: 'active' },
  interview: { label: 'Interview', color: 'queued' },
  class: { label: 'Class', color: 'waiting' },
  personal: { label: 'Personal', color: 'blue' },
};

export const RSVP_LABEL: Record<Rsvp, string> = {
  accepted: 'Going',
  tentative: 'Maybe',
  declined: 'Declined',
  needs_action: 'RSVP needed'
};
