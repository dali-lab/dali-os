import type { Route } from "./+types/terms";
import { useOsShellRoot } from "~/lib/os-shell";

export const meta: Route.MetaFunction = () => [
  { title: "Terms of Service · DALI OS" },
];

const LAST_UPDATED = "December 26, 2026";

export default function TermsOfService() {
  useOsShellRoot(true);
  return (
    <main className="os-shell min-h-screen bg-os-bg mx-auto max-w-3xl px-6 py-12 text-foreground">
      <h1 className="font-heading text-3xl font-bold">Terms of Service</h1>
      <p className="mt-1 text-sm text-os-grey">
        Last updated: {LAST_UPDATED}
      </p>

      <Section title="About DALI OS">
        <p>
          DALI OS is operated by the{" "}
          <a
            href="https://dali.dartmouth.edu"
            className="text-accent-coral underline"
          >
            DALI Lab
          </a>{" "}
          at Dartmouth College for hiring, staffing, scheduling, courses,
          collaboration and community. It is provided to Lab members, alumni,
          applicants, students in DALI courses and partners. Some pages, such
          as booking links and shared documents, are open to anyone with the
          link. These terms cover the website, the desktop and mobile apps, and
          the Chrome extensions.
        </p>
      </Section>

      <Section title="Who may use it">
        <p>
          The Lab decides who gets an account and what it can do. By signing in
          or using a public page you agree to these terms. Use only your own
          account, and don&apos;t share your sign-in, API keys or connected-app
          access with anyone else.
        </p>
      </Section>

      <Section title="Acceptable use">
        <ul className="list-disc pl-6 space-y-1.5">
          <li>
            Use DALI OS for Lab work, courses, applications, partnerships and
            community activities, within the access your role gives you.
          </li>
          <li>
            Do not attempt to access data or features outside the scope of
            your permissions, circumvent access controls, or interfere with
            the service.
          </li>
          <li>
            Do not upload content that violates Dartmouth's Acceptable Use
            Policy, the law, or another person's rights.
          </li>
          <li>
            Do not use the application to send unsolicited messages or
            otherwise misuse its email or calendar integrations.
          </li>
        </ul>
      </Section>

      <Section title="Your content">
        <p>
          You retain ownership of content you author through DALI OS. By
          using the application you grant the DALI Lab the right to store,
          display, and process that content as needed to operate the
          application and conduct Lab work.
        </p>
      </Section>

      <Section title="Recording meetings">
        <p>
          Before you record a meeting, tell everyone in it. Get an applicant’s permission before recording an interview, and follow any consent law that applies. Don’t record meetings where protected information, such as patient or student records, will be discussed.
        </p>
      </Section>

      <Section title="AI features, connected apps and API keys">
        <p>
          AI results can be wrong or incomplete. Check them before you rely on them or share them. Don’t use AI features with information you aren’t allowed to share with an AI provider.
        </p>
        <p>
          If you connect an AI assistant, create an API key or set up a webhook, you are responsible for what it does with your access and for where it sends data. Keep keys secret and revoke any you no longer use.
        </p>
      </Section>

      <Section title="Privacy">
        <p>
          Use of DALI OS is also governed by our{" "}
          <a href="/privacy" className="text-accent-coral underline">
            Privacy Policy
          </a>
          , which describes what data the application collects and how it is
          handled, including the data accessed when you link a Google
          account.
        </p>
      </Section>

      <Section title="Third-party services">
        <p>
          DALI OS relies on third-party services such as Google, Slack, GitHub,
          Zoom, Anthropic and AWS. The{" "}
          <a href="/privacy" className="text-accent-coral underline">
            Privacy Policy
          </a>{" "}
          lists them. Your use of those services through DALI OS may also be
          subject to their terms. Linking a Google account is optional, and you
          can disconnect it at any time.
        </p>
      </Section>

      <Section title="Service availability and changes">
        <p>
          DALI OS is provided on an as-available basis. The Lab may modify,
          suspend, or discontinue features at any time, and may change these
          terms by updating this page and the "Last updated" date above.
          Continued use after a change constitutes acceptance of the updated
          terms.
        </p>
      </Section>

      <Section title="No warranty">
        <p>
          The application is provided "as is," without warranty of any kind,
          express or implied. To the maximum extent permitted by law, the
          DALI Lab and Dartmouth College disclaim all warranties, including
          warranties of merchantability, fitness for a particular purpose,
          and non-infringement.
        </p>
      </Section>

      <Section title="Limitation of liability">
        <p>
          To the maximum extent permitted by law, the DALI Lab, Dartmouth
          College, and their staff are not liable for any indirect,
          incidental, special, or consequential damages arising from your use
          of, or inability to use, DALI OS.
        </p>
      </Section>

      <Section title="Termination">
        <p>
          Access may be revoked at the Lab's discretion, including when you
          are no longer affiliated with the Lab. You may stop using the
          application at any time. Provisions intended to survive termination,
          including those concerning ownership, no warranty and limitation of
          liability, will continue to apply.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions about these terms:{" "}
          <a
            href="mailto:staff@dali.dartmouth.edu"
            className="text-accent-coral underline"
          >
            staff@dali.dartmouth.edu
          </a>
          .
        </p>
      </Section>
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold mb-2">{title}</h2>
      <div className="text-sm leading-relaxed text-foreground/90 space-y-2">
        {children}
      </div>
    </section>
  );
}
