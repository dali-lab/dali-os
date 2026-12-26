// Google OAuth verification loads this page signed out and checks that it covers every scope the app requests.

import type { Route } from "./+types/privacy";
import { useOsShellRoot } from "~/lib/os-shell";

export const meta: Route.MetaFunction = () => [
  { title: "Privacy policy · DALI OS" },
];

const LAST_UPDATED = "December 26, 2026";

export default function PrivacyPolicy() {
  useOsShellRoot(true);
  return (
    <main className="os-shell min-h-screen bg-background mx-auto max-w-reading px-6 py-12 text-foreground">
      <h1 className="font-heading text-3xl font-bold">Privacy policy</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Last updated: {LAST_UPDATED}
      </p>

      <Section title="Who this applies to">
        <p>
          DALI OS is operated by the <a href="https://dali.dartmouth.edu" className="text-os-accent-ink underline">DALI Lab</a> at Dartmouth College. This policy covers the data it holds about members, alumni, applicants, students, partners, and guests, across the website, apps, and Chrome extensions.
        </p>
      </Section>

      <Section title="What we collect">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Account profile</strong>: your name, email addresses, NetID, photo, Dartmouth affiliation, and details you or the Lab add, such as phone number, birthday, ethnicity, dietary restrictions, location, work history, and resume.
          </li>
          <li>
            <strong>Lab records</strong>: roles, projects, meetings, attendance, courses, applications and their reviews, signed agreements, partner contacts, and bookings.
          </li>
          <li>
            <strong>Hours and money</strong>: logged hours, payroll records, expenses, receipts, and lab card statements.
          </li>
          <li>
            <strong>Content you create</strong>: documents, tasks, comments, forms, messages, photos, and files.
          </li>
          <li>
            <strong>Meeting recordings</strong>: audio, transcripts, and notes, when someone records a meeting.
          </li>
          <li>
            <strong>Usage and security data</strong>: pages visited, errors, sign-ins, and important actions, some with IP address and browser.
          </li>
          <li>
            <strong>Google account data</strong>: if you link a Google account (see the next sections).
          </li>
        </ul>
      </Section>

      <Section title="Google account data (Calendar)">
        <p>
          Linking a Google account is optional. For Calendar, the application requests the scope <Code>https://www.googleapis.com/auth/calendar</Code> and uses it to:
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            List your calendars and read your events, including titles, descriptions, locations, and guests, to show and search them in the app.
          </li>
          <li>
            Find times you are free. People scheduling with you see your availability, not your event details.
          </li>
          <li>
            Create events, and change, delete, or respond to events when you ask, including ones the app did not create.
          </li>
          <li>
            Keep DALI meetings in sync. Details of a linked event are saved and shown to the people invited.
          </li>
        </ul>
      </Section>

      <Section title="Google account data (Gmail)">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Shared sending accounts</strong>: send lab email with <Code>https://www.googleapis.com/auth/gmail.send</Code>. They can also host calendar invites, and the hiring account can be read with <Code>https://www.googleapis.com/auth/gmail.readonly</Code>.
          </li>
          <li>
            <strong>The Email tab</strong>: lets members connect project, shared, and in some cases their own DALI inbox with <Code>https://www.googleapis.com/auth/gmail.modify</Code>, to read, search, label, archive, and send mail. Only you can see your personal inbox in the app.
          </li>
        </ul>
        <p>
          Mail stays in Gmail. For the shared hiring and partner inboxes, we save each message’s sender, subject, and date to link it to an applicant or partner.
        </p>
      </Section>

      <Section title="How we store and use Google data">
        <p>
          OAuth tokens are encrypted with AES-256-GCM before being saved, and the key is kept outside the database. Disconnecting an account deletes its token.
        </p>
        <p>
          Our use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" className="text-os-accent-ink underline">Google API Services User Data Policy</a>, including the Limited Use requirements.
        </p>
      </Section>

      <Section title="AI features">
        <p>
          When you use an AI feature, the content it needs is sent to Anthropic or Dartmouth Chat. This can include documents, email threads, calendar results, meeting transcripts, resumes, and receipts. Meeting notes can be written automatically once a transcript is ready.
        </p>
        <p>
          AI assistants you connect yourself can access what you allow, and their provider’s terms apply.
        </p>
      </Section>

      <Section title="Meeting recordings">
        <p>
          Recordings are transcribed on Modal. Audio is deleted about a day after transcription and transcripts after about a year. Notes and transcript text added to a document stay there. Anyone who can open the meeting’s note can open its transcript.
        </p>
      </Section>

      <Section title="How we use this data">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            To sign you in and decide what you can see and do.
          </li>
          <li>
            To run Lab hiring, staffing, projects, education, scheduling, payroll, partnerships, and community features.
          </li>
          <li>
            To send email, in-app, and Slack notifications.
          </li>
          <li>
            To keep the app secure, fix problems, and see which parts are used.
          </li>
        </ul>
        <p>
          We do <strong>not</strong> use your data for advertising, training machine-learning models, or sale to third parties.
        </p>
      </Section>

      <Section title="EMS room booking extension" id="ems-extension">
        <p>
          The DALI OS EMS Room Booking extension for Chrome lets DALI Core book
          Dartmouth EMS rooms for course sessions. It only runs on Dartmouth's
          EMS site and only talks to EMS and DALI OS.
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>From DALI OS</strong> it reads your courses and sessions,
            and your name, email and phone, to fill in the EMS reservation
            form.
          </li>
          <li>
            <strong>To EMS</strong> it sends room searches and, when you click
            Create reservation, the reservation with the contact details you
            reviewed.
          </li>
          <li>
            <strong>To DALI OS</strong> it saves the EMS reservation number,
            room and approval status for each booked session.
          </li>
          <li>
            <strong>In your browser</strong> it keeps your server choice, the
            dry run setting, a phone number you type once, and a booking it
            couldn&apos;t save yet. It never stores your passwords or sign-in
            details; it uses your existing EMS and DALI OS sign-ins.
          </li>
          <li>
            It sends nothing anywhere else, and the data isn&apos;t sold or
            used for anything besides booking rooms.
          </li>
        </ul>
      </Section>

      <Section title="JobX timesheet extension" id="jobx-extension">
        <p>
          The DALI OS JobX Timesheet extension for Chrome reads your roles and hours from DALI OS and your existing JobX entries, and saves the entries you review to JobX. It keeps your last role and fill result in your browser, never stores passwords, and sends nothing anywhere else.
        </p>
      </Section>

      <Section title="Who we share data with">
        <p>
          The application relies on these services, each handling only the data needed for its function:
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Neon, Fly.io, AWS S3, and a hosted Redis service</strong>: database, hosting, file storage, and live updates.
          </li>
          <li>
            <strong>Google</strong>: Calendar, Gmail, Workspace accounts, Wallet passes, and fonts.
          </li>
          <li>
            <strong>Anthropic and Dartmouth Chat</strong>: AI features.
          </li>
          <li>
            <strong>Modal</strong>: transcription and gallery photo search.
          </li>
          <li>
            <strong>Slack and GitHub</strong>: messages, channels, code access, tasks, and bug reports.
          </li>
          <li>
            <strong>Zoom, Apple, and Expo</strong>: interview links, Wallet passes, and mobile app updates.
          </li>
          <li>
            <strong>OpenStreetMap and OpenFreeMap</strong>: location lookup and maps.
          </li>
          <li>
            <strong>Dartmouth</strong>: directory, course, and ledger lookups.
          </li>
        </ul>
        <p>
          The public DALI website can show staffed members’ name, photo, class year, majors, roles, terms, and LinkedIn link. Email us to ask for a change. Anything shared by public link can be opened by anyone with the link. Webhooks that members set up send events to the address they choose.
        </p>
      </Section>

      <Section title="How to revoke access">
        <p>
          Disconnect Google Calendar and connected apps under <a href="/settings/connections" className="text-os-accent-ink underline">Settings → Connections</a>, and inboxes from the Email tab. You can also revoke access from <a href="https://myaccount.google.com/permissions" className="text-os-accent-ink underline">your Google account</a>. Connections are not removed automatically when you leave the Lab.
        </p>
      </Section>

      <Section title="Data retention">
        <p>
          Read notifications and sent message records are deleted after about six months. Recordings are deleted as described above, and Google tokens when you disconnect. Other data, including profiles, applications, content, and usage and security logs, has no fixed end date and is kept until it is deleted.
        </p>
      </Section>

      <Section title="How to request deletion">
        <p>
          To request deletion of your data, email <a href="mailto:staff@dali.dartmouth.edu" className="text-os-accent-ink underline">staff@dali.dartmouth.edu</a>. We will remove identifying account information within 30 days, subject to records the Lab is required to retain for academic or administrative reasons.
        </p>
      </Section>

      <Section title="Changes to this policy">
        <p>
          When this policy changes in a material way, we will update the "Last
          updated" date at the top and, where appropriate, notify active users
          in-app. Earlier versions are available in the application's source
          repository.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions about this policy or how DALI OS handles your data:{" "}
          <a
            href="mailto:staff@dali.dartmouth.edu"
            className="text-os-accent-ink underline"
          >
            staff@dali.dartmouth.edu
          </a>
          .
        </p>
      </Section>
    </main>
  );
}

function Code({ children }: { children: string }) {
  return <code className="rounded bg-muted px-1.5 py-0.5 text-xs break-all">{children}</code>;
}

function Section({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-8">
      <h2 className="text-xl font-semibold mb-2">{title}</h2>
      <div className="text-sm leading-relaxed text-foreground/90 space-y-2">
        {children}
      </div>
    </section>
  );
}
