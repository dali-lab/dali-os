import { calendarArt } from "./calendar";
import { dataArt } from "./data";
import { documentsArt } from "./documents";
import { messagesArt } from "./messages";
import { moneyArt } from "./money";
import { peopleArt } from "./people";
import { workArt } from "./work";

export const EMPTY_STATE_ART = {
  ...workArt,
  ...dataArt,
  ...peopleArt,
  ...documentsArt,
  ...calendarArt,
  ...messagesArt,
  ...moneyArt,
};

export type EmptyStateArt = keyof typeof EMPTY_STATE_ART;
