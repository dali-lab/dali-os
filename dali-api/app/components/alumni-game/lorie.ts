export const GUIDE_REWARD = 25;

export function lorieGuideLines(first: string, alumni: boolean): string[] {
  const name = first || "there";
  return [
    alumni
      ? `${name}! Welcome back! Let me show you how things work around here now.`
      : `Hi ${name}! I'm Lorie. Let me show you around the DALI store.`,
    "The DALI store button up top is where you spend coins on hair, clothes, faces and accessories.",
    "Feeling lucky? The lucky draw in the store gives you a random item, sometimes a rare one.",
    "Everything you buy goes in your closet, so you can change your look anytime.",
    "You earn coins by doing things in DALI OS, like accepting a coffee chat, posting a photo or finishing a workshop.",
    "Look for the little coin badge next to a button. It shows how many coins that pays.",
    `Here's ${GUIDE_REWARD} coins to get you started!`,
  ];
}

export function lorieLines(alumni: boolean, timWaiting: boolean): string[] {
  return [
    alumni ? "Welcome back! The lab hasn't been the same without you." : "Hey! Good to see you in the lab.",
    ...(timWaiting ? ["Tim's got a quest for you. Look for the yellow question mark."] : []),
    "Need coins? The Earn coins tab in the DALI store lists every way to get them.",
    "The fridge is fair game. The pizza... you should check.",
    "Try the pods! APPA and MOMO are the best focus spots.",
  ];
}
