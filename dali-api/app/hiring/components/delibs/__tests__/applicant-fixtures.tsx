import { useState } from "react";

export const NAMES: Record<string, [string, string]> = {
  da1: ["Ada", "Lovelace"],
  da2: ["Grace", "Hopper"],
  da3: ["Alan", "Turing"],
  da4: ["Edsger", "Dijkstra"],
};

export function fullContext(id: string) {
  const [firstName, lastName] = NAMES[id];
  return {
    domainApplication: { id, answers: {}, domain: { name: "Engineering" }, challengeQuestions: [], interviewPrepNote: null },
    application: { id: `app-${id}`, answers: {}, generalQuestions: [], applicant: { firstName, lastName } },
    reviews: [],
    decisions: [],
    interviews: [],
    criteriaByKey: {},
  };
}

export const loads: string[] = [];

export function useFetcherMock() {
  const [data, setData] = useState<unknown>(undefined);
  return {
    state: "idle" as const,
    data,
    load: (url: string) => {
      loads.push(url);
      setData(fullContext(url.split("/")[4]));
    },
  };
}

export const docEditorEvents = { mounts: [] as string[], unmounts: [] as string[] };
