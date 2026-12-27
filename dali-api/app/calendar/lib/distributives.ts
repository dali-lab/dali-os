const DIST_NAMES: Record<string, string> = {
  ART: "Arts",
  LIT: "Literature",
  TMV: "Systems and traditions of thought, meaning and value",
  INT: "International or comparative studies",
  SOC: "Social analysis",
  QDS: "Quantitative and deductive sciences",
  SCI: "Natural sciences",
  SLA: "Natural sciences with a lab",
  TAS: "Technology or applied science",
  TLA: "Technology or applied science with a lab",
};

const INT_PAIRS: Record<string, string> = {
  ISO: "SOC",
  ITM: "TMV",
  ILI: "LIT",
  IAR: "ART",
  ISC: "SCI",
  ITL: "TLA",
  IQD: "QDS",
};

const CULTURE_NAMES: Record<string, string> = {
  W: "Western cultures",
  NW: "Non-Western cultures",
  CI: "Culture and identity",
};

export function normalizeDistributive(code: string): string | null {
  const c = code.trim().toUpperCase();
  if (!c || c.startsWith("W")) return null;
  const bare = c.startsWith("V") ? c.slice(1) : c;
  if (DIST_NAMES[bare]) return bare;
  if (INT_PAIRS[bare]) return `INT or ${INT_PAIRS[bare]}`;
  return c;
}

export function normalizeCulture(code: string): string | null {
  const c = code.trim().toUpperCase();
  if (!c) return null;
  const bare = c.startsWith("V") ? c.slice(1) : c;
  return CULTURE_NAMES[bare] ? bare : c;
}

export function requirementName(code: string): string | null {
  if (DIST_NAMES[code]) return DIST_NAMES[code];
  if (CULTURE_NAMES[code]) return `World culture: ${CULTURE_NAMES[code]}`;
  const pair = /^INT or ([A-Z]{3})$/.exec(code);
  if (pair && DIST_NAMES[pair[1]]) return `Counts as international or comparative studies, or ${DIST_NAMES[pair[1]].toLowerCase()}`;
  return null;
}
