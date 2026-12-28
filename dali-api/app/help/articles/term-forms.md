---
title: Term forms
summary: For Core and Admins, how to open, close and remind members about the intent to work, level up and project bids forms, and what the Needs Core lists mean.
audience: [core, admin]
paths: [/core/term-forms, /core/term-forms/:slot, /core/agreements, /core/settings]
keywords: [term forms, form settings, change form, lock the app, undo opening, close date, intent to work, project bids, level up, open form, close form, reopen, remind, missing, needs core, dismiss, intent vs bids, other bid forms, engineering bids, agreements, core settings]
questions: ["How do I open a term form for members?","How do I lock the app until members fill a term form?","How do I remind members to fill a form?"]
---

Term forms is where Core runs the three forms members fill out each term: **Intent to work**, **Level up** and **Project bids**. Each form has its own term, so you can see which ones are open, who has responded and who is missing. Links to the old Intent to Work, Project Bids and Level Up pages open here. Only Core can see them.

## The overview

Open [Term forms](/core/term-forms). The page starts on **Latest forms**, the round each form is on now. Pick a term first in the row to see how all three went that term. Under it, **Needs Core** lists what is waiting on you:

- Level up requests that are neither promoted nor dismissed.
- A form closing within 3 days with members missing.
- A closed form with members missing. You can add a response for them or reopen the form.

When nothing is waiting, it says so. Below it, the three forms run in order: intent to work during the term, level up at the end of the term, and project bids in the break before the next one. Each row shows its term, whether it is open, and how many have responded. Only the form due first has a blue button.

The sidebar badge on **Term forms** counts everything under Needs Core, across every term. **Agreements** has its own badge and a Needs Core section at the top of [Agreements](/core/agreements).

## Open a form for a term

1. On the overview, choose **Open for** the next season, or open the form's page and choose it in the page bar.
2. Optionally set **Open on** to schedule it, and a close date and time. Times are Eastern. Leave the close date empty to keep the form open until Core closes it.
3. Turn on **Remind missing members the day before** if you want an automatic reminder before it closes.
4. Choose **Open**.

Opening copies the current form's questions and columns for the new term, so last term's responses stay as they were. The term picker on its page lists the next term as **Not open**, then every earlier term with how many people responded. Looking at a term never opens it. Use **Change form** to start from a different form.

If last term's form is still open, opening the next term stops it collecting. The dialog tells you.

New responses always go to the newest term that has a form. Once a newer term has one, an earlier term is closed: you can still read its responses and match its columns, but you can't change its form, open it or lock the app with it. A term that never opened the form can't open it once the term is over or a newer term has the form, and its page says it never opened.

A form that is still open once its term has started shows **Still open** with a **Close** button. It stays on that term until you close it.

## Responses and missing members

On a form's page, **Responded** shows the table, with search, domain and column filters, and **Export**. **Add response** is at the right end of the tab row. For intent to work and project bids, **Missing** lists the active members who aren't staff and haven't responded. Level up has no Missing tab, because nobody is expected to submit.

For a closed term, the totals come from who was expected when it closed. Terms closed before this page existed show how many responded, with no total.

## Compare project bids with intent to work

For project bids, **Missing** also includes anyone who said yes or unsure on intent to work for that term, even if they aren't on the active member list. Once anyone has answered intent to work for the term, the list starts filtered to **Said yes**, the people who said they'll work this term and haven't bid. Use **Filter** to pick **Unsure** or **No intent response**, or remove the filter to see everyone and what each person answered.

Below the list, a line names anyone who bid without saying yes, so you can check with them.

If some projects collect bids on a separate form, such as an engineering bid form, choose **Other bid forms** in the page bar menu and pick it. Responses to those forms count as a bid for the term, so those people aren't listed as missing. You can't pick a form that's already a term form.

## Close, reopen and remind

- **Close** stops new responses. Core can still add a response.
- **Reopen** publishes it again with a new close date or none.
- **Remind** (on the Missing tab) sends your message to everyone missing. On project bids it goes only to the group you're viewing, such as Said yes. You can send one reminder every 24 hours. It arrives as a notification, and by email or Slack for people who get those.

## Form settings

On a form's page, the gear at the right end of the tab row opens **Settings**, which holds the form's settings for that term. It is also in the ⋯ menu.

- **Form** changes which form the term collects with. Responses already in keep the old form's questions. Members who haven't responded get the new form.
- **Close date** moves or clears the close date while the form is open, without closing it.
- **Lock the app** sends a group of members straight to the form until they send it: everyone active this term, returning members, new members or mentors. Staff are never locked. The page shows **Required for** next to the status while a lock is on.
- **Undo opening** takes the term back to not open. It only works while nobody has responded. After that, use **Close**.

## Level up

Each request shows a **Level Up** button to promote the member, and a **Dismiss** button. Dismissing takes the request out of Needs Core and keeps it in the list as Dismissed. The member isn't told. Requests without a mapped target show **Map columns** until the form's columns are set up on the form page.

## Core settings

[Core settings](/core/settings) sets Core's Slack channel and the folders where new meeting notes, agreements and templates are saved. It also links to Roles & domains and Email templates.
