import { describe, expect, it } from "vitest";
import type { Question } from "~/types";
import { blindAnswers, HIDDEN_ANSWER, identityMask, isIdentifyingQuestion, linkAnswer, maskProse, proseLinks } from "~/hiring/lib/blind-answers";

const q = (type: Question["type"], label: string, data: Partial<Question["data"]> = {}): Question =>
  ({ key: label, required: false, type, data: { label, ...data } }) as Question;

const mask = identityMask({
  firstName: "Will",
  lastName: "O'Dell",
  netId: "f00abc1",
  githubUsername: "willod",
  phoneNumber: "+1 603 555 0199",
});

describe("isIdentifyingQuestion", () => {
  it.each([
    ["text", "First and Last Name"],
    ["text", "Name"],
    ["text", "What’s your name?"],
    ["text", "Dartmouth Net ID"],
    ["text", "NetID"],
    ["text", "Pronouns"],
    ["email", "Where can we reach you?"],
    ["text", "Email address"],
    ["select", "Graduation Year"],
    ["select", "Class year"],
    ["text", "Phone number"],
    ["file", "Upload a headshot"],
    ["text", "LinkedIn"],
    ["textarea", "LinkedIn"],
    ["textarea", "Phone"],
    ["text", "Cell"],
    ["text", "Mobile number"],
    ["text", "Birthday (YYYY-MM-DD)"],
    ["text", "What’s your birthday?"],
    ["text", "Link to your LinkedIn profile"],
    ["text", "Your email so we can reach you"],
    ["text", "Email / phone"],
    ["text", "Emergency contact phone"],
    ["text", "Preferred first name"],
    ["file", "Upload a photo of yourself holding your student ID"],
  ] as const)("hides a %s question asking %s", (type, label) => {
    expect(isIdentifyingQuestion(q(type, label))).toBe(true);
  });

  it.each([
    ["textarea", "Why do you want to join DALI?"],
    ["text", "Name a product you love"],
    ["text", "Project name"],
    ["textarea", "Write an email to a partner who missed a deadline"],
    ["select", "How many classes are you taking?"],
    ["github_url", "GitHub repository"],
    ["file", "Resume"],
    ["textarea", "Tell us about a mobile app you use every day. What would you change?"],
    ["file", "Upload your mobile app prototype"],
    ["figma_url", "Link to your mobile screens in Figma"],
    ["text", "Which mobile framework have you used?"],
    ["text", "What is your project name and what does it do?"],
    ["text", "Design a birthday card for a friend"],
    ["text", "Critique the LinkedIn home page"],
    ["file", "Upload the email template you designed"],
    ["textarea", "Describe a cell in biology"],
  ] as const)("keeps a %s question asking %s", (type, label) => {
    expect(isIdentifyingQuestion(q(type, label))).toBe(false);
  });

  it("hides a question filled in from the applicant's own name or email whatever its label", () => {
    expect(isIdentifyingQuestion(q("text", "Tell us", { prefill: "me.name" }))).toBe(true);
    expect(isIdentifyingQuestion(q("text", "Tell us", { prefill: "me.email" }))).toBe(true);
  });
});

describe("identityMask", () => {
  it("masks names, NetID, handle, phone and any email without moving the rest of the text", () => {
    const text = "I'm Will O'Dell (F00ABC1, willod). Call 603-555-0199 or me@home.example, says WILL.";
    const masked = mask(text);
    expect(masked).toHaveLength(text.length);
    expect(masked).not.toMatch(/will|o'dell|f00abc1|555|home/i);
    expect(masked).toMatch(/^I'm •+ .*Call •+ or •+, says ••••\.$/);
  });

  it("leaves ordinary words that match a first name", () => {
    expect(mask("I will be willing. Goodwill matters.")).toBe("I will be willing. Goodwill matters.");
  });

  it.each([
    "My work is at https://zorawhitfield.com and more.",
    "Find me: linkedin.com/in/zora-whitfield, or ask.",
    "See www.zw.design/about. Thanks",
    "(zorawhitfield.com)",
    "Site: zora.example/work",
    "I post as Zora_Whitfield and zorawhitfield",
  ])("hides a link or joined-up name inside a sentence: %s", (text) => {
    const masked = identityMask({ firstName: "Zora", lastName: "Whitfield" })(text);
    expect(masked).toHaveLength(text.length);
    expect(masked).not.toMatch(/zora|whitfield|linkedin|zw\./i);
  });

  it("keeps the words around a hidden link where they were", () => {
    expect(mask("See https://willod.dev/Will, for Will")).toBe("See Link•••••••••••••••••••, for ••••");
  });

  it("does not take product names, file names or a missing space for a link", () => {
    const text = "I used Node.js, ASP.NET and Socket.io in main.py.Then I love design.Me too, and/or v1.2/3.";
    expect(mask(text)).toBe(text);
  });

  it("masks a name in lower case, unless it is also an ordinary word", () => {
    const zora = identityMask({ firstName: "Zora", lastName: "Young" });
    expect(zora("zora to my friends, a young designer named Zora Young")).toBe(
      "•••• to my friends, a young designer named ••••••••••",
    );
    expect(mask("my name is will and i will write. call me will")).toBe("my name is •••• and i will write. call me ••••");
  });

  const person = (firstName: string, lastName: string) => ({ firstName, lastName });

  it.each([
    [person("José", "García"), "I'm Jose Garcia", /jos|garc/i],
    [person("José", "García"), "jose garcia, or josegarcia", /jos|garc/i],
    [person("José", "García"), "I'm José García.".normalize("NFD"), /jos|garc|\u0301/i],
    [person("Jose", "Garcia"), "I'm José García", /jos|garc/i],
    [person("Søren", "Weiß"), "Soren Weiss", /ren|wei/i],
    [person("Sean", "O'Brien"), "Hi, I’m Sean O’Brien", /sean|brien/i],
    [person("Sean", "O'Brien"), "Mr. O’Brien said. OBrien’s team", /brien/i],
    [person("Sean", "O’Brien"), "Sean O'Brien", /sean|brien/i],
  ])("hides a name typed with other accents or apostrophes: %j in %s", (user, text, name) => {
    const masked = identityMask(user)(text);
    expect(masked).toHaveLength(text.length);
    expect(masked).not.toMatch(name);
  });

  it("puts the dots on the name when accents sit before it", () => {
    const text = "Café crème, ﬁne: José García, voilà".normalize("NFD");
    expect(identityMask(person("Jose", "Garcia"))(text)).toBe(
      "Café crème, ﬁne: ".normalize("NFD") + "•".repeat("José García".normalize("NFD").length) + ", voilà".normalize("NFD"),
    );
  });

  it.each([
    [person("Amy", "Chen"), "Follow @amychen, AmyChen, chenamy99 or Amy_Chen_Resume.pdf", /amy|chen/i],
    [person("Jane", "Doe"), "JaneDoe's portfolio, JaneDoePortfolio", /jane|doe/i],
    [person("Anna-Maria", "Smith-Jones"), "Anna Smith. I'm Anna. Anna Maria Smith Jones, Ms. Jones, annasmith", /anna|maria|smith|jones/i],
    [person("小明", "王"), "我是王小明。王小明", /王|小明/],
    [person("William (Will)", "Doe"), "I'm Will Doe, or call me will. WillDoe", /will|doe/i],
    [person("Al", "So"), "I post as AlSo", /also/i],
    [{ ...person("Jane", "Doe"), nameOnFile: "Doe, Janet “JJ” Q." }, "JJ here, Janet Q. Doe", /jj|janet|doe/i],
  ])("hides a joined, hyphenated or short name: %j in %s", (user, text, name) => {
    const masked = identityMask(user)(text);
    expect(masked).toHaveLength(text.length);
    expect(masked).not.toMatch(name);
  });

  it.each([
    [person("Al", "So"), "I also like it, and so on"],
    [person("Can", "Fan"), "I can design. I can't code. I'm a big fan."],
    [person("Can", "Fan"), "Can't stop."],
    [person("Don", "Son"), "I don't know. My son."],
    [person("Don", "Son"), "Don’t."],
    [person("Dev", "Patel"), "I like dev tools and web dev."],
    [person("An", "Nguyen"), "I am an engineer and I'm an artist"],
  ])("leaves ordinary words alone for %j: %s", (user, text) => {
    expect(identityMask(user)(text)).toBe(text);
  });

  it("does not join a name across the end of a sentence", () => {
    expect(identityMask(person("Can", "Fan"))("I'm a big fan. Can we?")).toBe("I'm a big fan. ••• we?");
  });

  it.each([
    [person("Can", "Fan"), "Can Fan", "•••••••"],
    [person("Can", "Fan"), "can fan", "•••••••"],
    [person("Dev", "Patel"), "Dev Patel, my name is dev", "•••••••••, my name is •••"],
    [person("will", "Doe"), "Will did well and I will too", "•••• did well and I will too"],
    [person("WILL", "DOE"), "Will did well and I will too", "•••• did well and I will too"],
    [person("Don", "Son"), "Don's work", "•••'s work"],
  ])("still hides a name that is also a word: %j in %s", (user, text, expected) => {
    expect(identityMask(user)(text)).toBe(expected);
  });

  it("does nothing but hide emails when we know nothing about the applicant", () => {
    expect(identityMask({})("Ada, a@b.example")).toBe("Ada, •••••••••••");
  });
});

describe("very long answers", () => {
  const n = 200_000;
  it.each([
    ["letters", "a".repeat(n)],
    ["spaces", " ".repeat(n)],
    ["dotted letters", "a.".repeat(n / 2)],
    ["dashed letters", "a-".repeat(n / 2)],
    ["at signs", "a@".repeat(n / 2)],
    ["accents", "é\u0301".repeat(n / 2)],
    ["a link with a long tail", `https://a${"!".repeat(n)}b`],
    ["a name with a long gap", `Jane${" ".repeat(n)}`],
    ["a repeated name", "Jane ".repeat(n / 5)],
    ["an introduction with a long gap", `my name is${" ".repeat(n)}`],
    ["digits", "6".repeat(n)],
    ["digits and brackets", "6 (".repeat(n / 3)],
  ])("handles %s in time that grows with the length", (_label, text) => {
    const doe = identityMask({ firstName: "Jane", lastName: "Doe", nameOnFile: "Jane Q. Doe", phoneNumber: "6666666666" });
    const started = performance.now();
    const masked = doe(`${text} me@home.example`);
    proseLinks("textarea", text);
    linkAnswer("text", text);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(masked).toHaveLength(text.length + 16);
    expect(masked).not.toContain("home");
  }, 90_000);
});

describe("maskProse", () => {
  it("masks prose at any depth and leaves ids, names of staff, dates and numbers alone", () => {
    const at = new Date("2026-10-01T00:00:00Z");
    expect(
      maskProse({ id: "Will", reviewer: { firstName: "Will" }, at, score: 3, blocks: [{ text: "Will did well" }] }, mask),
    ).toEqual({ id: "Will", reviewer: { firstName: "Will" }, at, score: 3, blocks: [{ text: "•••• did well" }] });
  });
});

describe("linkAnswer", () => {
  it("accepts an answer that is just a link and only ever returns http addresses", () => {
    expect(linkAnswer("text", " willod.dev/work ")).toBe("https://willod.dev/work");
    expect(linkAnswer("github_url", "https://github.com/willod")).toBe("https://github.com/willod");
    expect(linkAnswer("text", "javascript:alert(1)")).toBeNull();
    expect(linkAnswer("textarea", "I used Node.js")).toBeNull();
    expect(linkAnswer("text", "Node.js")).toBeNull();
    expect(linkAnswer("select", "https://willod.dev")).toBeNull();
  });
});

describe("blindAnswers", () => {
  const run = (questions: Question[], answers: unknown) =>
    blindAnswers(questions, answers, { mask, href: ({ questionKey, index, name }) => `/a/${questionKey}/${index}/${name}` });

  it("says an identifying answer is hidden, and leaves a blank one blank", () => {
    const out = run([q("email", "Email"), q("text", "Pronouns")], { Email: "w@x.example" });
    expect(out.answers).toEqual({ Email: HIDDEN_ANSWER });
    expect(out.questions.map((x) => x.type)).toEqual(["text", "text"]);
  });

  it("gives each upload a neutral name", () => {
    const answers = { Work: JSON.stringify(["uploads/x/Will_Resume.PDF", "uploads/x/ODell.png"]) };
    expect(JSON.parse(run([q("file", "Work")], answers).answers.Work)).toEqual([
      "/a/Work/0/File-1.pdf",
      "/a/Work/1/File-2.png",
    ]);
  });

  it("drops answers to questions the form no longer has or never showed the applicant", () => {
    const hidden = q("text", "Follow up", {
      showIf: { match: "all", conditions: [{ questionKey: "Pick", op: "is", values: ["Yes"] }] },
    });
    const out = run([q("select", "Pick"), hidden], { Pick: "No", "Follow up": "Will", gone: "Will O'Dell" });
    expect(out.answers).toEqual({ Pick: "No" });
    expect(out.questions.map((x) => x.key)).toEqual(["Pick"]);
  });

  it("lists the links a written answer held after it, on our own addresses", () => {
    const why = q("textarea", "Why?");
    const text = "See https://willod.dev/a and willod.dev.";
    const out = run([why, q("text", "Next")], { "Why?": text, Next: "x" });
    expect(out.questions.map((x) => [x.key, x.type])).toEqual([["Why?", "textarea"], ["Why?~links", "file"], ["Next", "text"]]);
    expect(JSON.parse(out.answers["Why?~links"])).toEqual(["/a/Why?/0/Link-1", "/a/Why?/1/Link-2"]);
    expect(JSON.stringify(out)).not.toContain("willod");
    expect(proseLinks("textarea", text)).toEqual(["https://willod.dev/a", "https://willod.dev"]);
  });

  it("copes with an application that has no answers", () => {
    expect(run([q("text", "Why?")], null).answers).toEqual({});
  });
});
