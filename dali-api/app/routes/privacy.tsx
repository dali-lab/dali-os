// Google OAuth verification loads this page signed out and checks that it covers every scope the app requests.

import type { Route } from "./+types/privacy";
import { useOsShellRoot } from "~/lib/os-shell";

export const meta: Route.MetaFunction = () => [
  { title: "Privacy Policy · DALI OS" },
];

const LAST_UPDATED = "December 26, 2026";

export default function PrivacyPolicy() {
  useOsShellRoot(true);
  return (
    <main className="os-shell min-h-screen bg-os-bg mx-auto max-w-3xl px-6 py-12 text-foreground">
      <h1 className="font-heading text-3xl font-bold">Privacy Policy</h1>
      <p className="mt-1 text-sm text-os-grey">
        Last updated: {LAST_UPDATED}
      </p>

      <Section title="Who this applies to">
        <p>
          DALI OS is operated by the <a href="https://dali.dartmouth.edu" className="text-accent-coral underline">DALI Lab</a> at Dartmouth College. This policy covers everyone whose data it holds: lab members and alumni, applicants, students in DALI courses, partners, and people who book a meeting with a member. It covers the website, the desktop and mobile apps, and the Chrome extensions.
        </p>
      </Section>

      <Section title="What we collect">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Account and profile</strong>: your name, email addresses, photo and NetID, and what you or the Lab add to your profile. That can include pronouns, class year, majors, phone number, birthday, ethnicity, dietary restrictions, hometown, current location, work history, resume and links such as LinkedIn and GitHub.
          </li>
          <li>
            <strong>Dartmouth records</strong>: your affiliation and student or alum status from Dartmouth’s directory, used to keep your membership status current.
          </li>
          <li>
            <strong>Lab records</strong>: your roles, projects, mentorship, meetings, attendance, courses and signed agreements. A signature records the name you typed, the time, your IP address and your browser.
          </li>
          <li>
            <strong>Applications</strong>: your answers and files, and the reviews, interview notes and decisions about them.
          </li>
          <li>
            <strong>Hours and money</strong>: logged hours, payroll records including pay rate and earnings, expenses, receipts, and lab card statements. For each lab card we record its last four digits. Uploaded statements and receipts are kept as provided.
          </li>
          <li>
            <strong>Content you create</strong>: documents, tasks, comments, forms, messages, photos and files.
          </li>
          <li>
            <strong>Meeting recordings</strong>: audio, transcripts and AI notes, when someone records a meeting.
          </li>
          <li>
            <strong>Partners and guests</strong>: contact details, messages and meeting history for partners. If you book a meeting, your name, email, note, time zone and IP address.
          </li>
          <li>
            <strong>Usage and security data</strong>: pages you visit and time spent on them, errors your browser hits, sign-in sessions, and a log of important actions. Session and action records include IP address and browser.
          </li>
        </ul>
      </Section>

      <Section title="Google Calendar">
        <p>
          Linking a Google account is optional. If you link one for Calendar, DALI OS requests <Code>https://www.googleapis.com/auth/calendar</Code> and uses it to:
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            List your calendars so you can choose which to show and where to create events.
          </li>
          <li>
            Read your events, including titles, descriptions, locations, organizers, guests and meeting links, to show and search them in your DALI OS calendar.
          </li>
          <li>
            Work out when you are free. Other members and people using your booking links see when you are available, not your event details.
          </li>
          <li>
            Create events, and change, delete or respond to events when you ask it to. This includes events that were not created in DALI OS.
          </li>
          <li>
            Keep DALI meetings in step with Google. For an event that is linked to a DALI meeting, we save its details, and the people invited to the meeting can see them.
          </li>
        </ul>
        <p>
          Other events are read from Google when needed. We don’t save them unless you use one for something in DALI OS, such as logging hours or booking a room.
        </p>
      </Section>

      <Section title="Gmail">
        <p>
          DALI OS uses Gmail in two ways.
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Lab sending accounts</strong>: shared DALI accounts for hiring, education, partners and notifications send email with <Code>https://www.googleapis.com/auth/gmail.send</Code>. They can also host calendar invites. The hiring account can also be read with <Code>https://www.googleapis.com/auth/gmail.readonly</Code>.
          </li>
          <li>
            <strong>The Email tab</strong>: members can connect project and shared lab inboxes, and some members can choose to connect their own DALI mailbox. This uses <Code>https://www.googleapis.com/auth/gmail.modify</Code> to show and search mail, change labels, archive, and send mail when you ask. Only you can see a personal mailbox in DALI OS, and you must agree to a separate notice before connecting it.
          </li>
        </ul>
        <p>
          Mail stays in Gmail. For the shared hiring and partner inboxes, we save each message’s sender, subject, date and thread so it can be linked to the applicant or partner it concerns. We also save drafts, attachments to drafts, and comments made in DALI OS.
        </p>
      </Section>

      <Section title="How we handle Google data">
        <p>
          Google sign-in tokens are encrypted with AES-256-GCM before they are saved. The key is kept separately from the database.
        </p>
        <p>
          DALI OS’s use and transfer of information received from Google APIs follows the <a href="https://developers.google.com/terms/api-services-user-data-policy" className="text-accent-coral underline">Google API Services User Data Policy</a>, including the Limited Use requirements. We use Google data only for the features described here. It is sent to an AI provider or a connected app only as described below.
        </p>
      </Section>

      <Section title="AI features">
        <p>
          Some features send content to an AI provider, either Anthropic or Dartmouth Chat, to produce a result:
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Writing help</strong>: the text you are working on and your instructions. In Email, this includes the thread you are replying to.
          </li>
          <li>
            <strong>Ask DALI</strong>: your question and the documents, meetings, transcripts, tasks, people and calendar results it looks up. It can only look up what you can already open.
          </li>
          <li>
            <strong>Meeting notes</strong>: the transcript, typed notes, and names and terms that help correct misheard words. When the person who recorded has the note open, this can start as soon as the transcript is ready.
          </li>
          <li>
            <strong>Reading files</strong>: a resume you import work history from, and receipts you add to an expense.
          </li>
          <li>
            <strong>Pixel lab chat</strong>: what you type to Tim and the profile details he is asking about.
          </li>
        </ul>
        <p>
          DALI Lab does not use your data to train AI models. AI results can be wrong, so check them before relying on them.
        </p>
        <p>
          You can also connect your own AI assistant or use an API key. A connected app can see and do what you allow, within your own access. What it does with that data is covered by its provider’s terms, not this policy.
        </p>
      </Section>

      <Section title="Meeting recordings">
        <p>
          Members can record meetings. The app tells the person recording to let everyone know, and to get an applicant’s permission before recording an interview. A recording can include the microphone and the call’s audio.
        </p>
        <p>
          Audio is stored on AWS and transcribed on Modal, which also separates the speakers. We delete the audio about a day after transcription finishes. Transcripts are deleted after about a year. Notes and transcript text added to a document stay with that document. Anyone who can open the note can open its transcript.
        </p>
      </Section>

      <Section title="How we use this data">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            To sign you in, keep accounts secure, and decide what you can see and do.
          </li>
          <li>
            To run the Lab: hiring, staffing, projects, courses, mentorship, scheduling, payroll and expenses, partner work and community features.
          </li>
          <li>
            To send email, in-app and Slack notifications.
          </li>
          <li>
            To fix problems and understand which parts of the app are used.
          </li>
        </ul>
        <p>
          We do <strong>not</strong> sell your data or use it for advertising.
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
          The DALI OS JobX Timesheet extension for Chrome copies your logged hours into Dartmouth’s JobX timesheet. It only runs on the JobX site and only talks to JobX and DALI OS.
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            It reads your paid roles and logged hours from DALI OS, and the entries already on your JobX timesheet.
          </li>
          <li>
            It saves the entries you review into JobX. It never submits your timesheet.
          </li>
          <li>
            In your browser it keeps the role you last picked and the result of the last fill. It uses your existing sign-ins and never stores passwords.
          </li>
        </ul>
      </Section>

      <Section title="What others can see">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Inside the Lab</strong>: members can see profiles, projects and shared content. Hiring, payroll, expense and other restricted records are limited by role.
          </li>
          <li>
            <strong>On the DALI website</strong>: if you have been staffed on a project, on Core or on staff, the public site can show your name, photo, class year, majors, roles, terms in the Lab and LinkedIn link. Stories published publicly show their author.
          </li>
          <li>
            <strong>By link</strong>: documents, files and booking pages shared by link can be opened by anyone who has it.
          </li>
        </ul>
        <p>
          To ask for a change to what the public site shows about you, email <a href="mailto:staff@dali.dartmouth.edu" className="text-accent-coral underline">staff@dali.dartmouth.edu</a>.
        </p>
      </Section>

      <Section title="Services we use">
        <p>
          These services handle data so DALI OS can work. Some are only used with certain features:
        </p>
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            <strong>Neon</strong>: database hosting.
          </li>
          <li>
            <strong>Fly.io</strong>: application hosting.
          </li>
          <li>
            <strong>A hosted Redis service</strong>: passes live updates between our servers.
          </li>
          <li>
            <strong>AWS S3</strong>: file storage, including uploads, photos, resumes, receipts and meeting audio.
          </li>
          <li>
            <strong>Google</strong>: Calendar, Gmail, DALI Workspace accounts and groups, Google Wallet passes, and web fonts.
          </li>
          <li>
            <strong>Anthropic and Dartmouth Chat</strong>: AI features.
          </li>
          <li>
            <strong>Modal</strong>: meeting transcription and gallery photo search.
          </li>
          <li>
            <strong>Slack</strong>: direct messages, channel posts and project channel membership. A bug report made by mentioning DALI OS in Slack copies that thread to GitHub.
          </li>
          <li>
            <strong>GitHub</strong>: code access for project teams, linked tasks and bug reports.
          </li>
          <li>
            <strong>Zoom</strong>: interview meeting links.
          </li>
          <li>
            <strong>Apple</strong>: Apple Wallet passes and their updates.
          </li>
          <li>
            <strong>OpenStreetMap and OpenFreeMap</strong>: looking up a typed location and drawing the community map.
          </li>
          <li>
            <strong>Expo</strong>: mobile app builds and updates.
          </li>
          <li>
            <strong>Dartmouth</strong>: directory, course and ledger lookups.
          </li>
        </ul>
        <p>
          Members can also set up webhooks that send DALI OS events they can access to an address they choose. We may disclose data when the law or Dartmouth policy requires it.
        </p>
      </Section>

      <Section title="Disconnecting Google and other apps">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            Calendar: remove the account under <a href="/settings/connections" className="text-accent-coral underline">Settings, Connections</a>.
          </li>
          <li>
            Email: disconnect the inbox from the list of inboxes in Email.
          </li>
          <li>
            AI assistants and other connected apps: revoke them under <a href="/settings/connections" className="text-accent-coral underline">Settings, Connections</a>.
          </li>
        </ul>
        <p>
          Disconnecting a Google account deletes its saved token from DALI OS. You can also revoke access from <a href="https://myaccount.google.com/permissions" className="text-accent-coral underline">your Google account</a>, which stops the token from working. Google connections are not removed automatically when you leave the Lab, so disconnect them if you no longer want them.
        </p>
      </Section>

      <Section title="How long we keep data">
        <ul className="list-disc pl-6 space-y-1.5 mt-2">
          <li>
            Meeting audio: about a day after transcription. Transcripts: about a year.
          </li>
          <li>
            Read notifications and sent message records: about six months. The body of a sent message is removed from our sending queue after about a day.
          </li>
          <li>
            Google tokens: until you disconnect.
          </li>
          <li>
            Profiles, lab records, applications, content, bookings, usage data and security logs: no fixed end date. We keep them until they are deleted by hand or on request.
          </li>
        </ul>
        <p>
          Items you delete may stay in a trash folder until they are permanently removed.
        </p>
      </Section>

      <Section title="Your choices and deletion">
        <p>
          You can edit most of your profile and your notification choices in DALI OS. To ask for a copy of your data, a correction or deletion, email <a href="mailto:staff@dali.dartmouth.edu" className="text-accent-coral underline">staff@dali.dartmouth.edu</a>. Deletion is done by hand. We aim to remove identifying account information within 30 days, except for records the Lab or Dartmouth must keep, such as payroll, signed agreements and academic records.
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
