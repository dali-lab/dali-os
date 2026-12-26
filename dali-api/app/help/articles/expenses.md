---
title: Expenses
summary: File a receipt for a staff card or a personal card, file without a receipt, and see how approvals, card statements and exports work.
audience: [member]
paths: [/expenses, /core/expenses]
keywords: [expense, receipt, reimbursement, staff card, personal card, chart string, approval, statement, export]
questions: ["How do I file a receipt?","What do I do if I have no receipt?","What happens after I submit an expense?"]
---

Expenses is where spending on DALI's behalf is filed and tracked. It replaces the old reimbursement steps: there is no need to message anyone first or pick a chart string. Open it from [Paperwork](/paperwork) under **Lab** in the sidebar, or press ⌘K and search for **New expense**. Reviewing, cards and exports are in **Core** under **Expense review**.

## File a receipt

1. Open [Expenses](/expenses) and drop your receipts on the drop zone, or select **Choose files**. Photos, PDFs and screenshots all work. iPhone photos in HEIC format are converted for you.
2. Several files dropped together become one expense. A card slip plus its invoices is one expense.
3. Wait a moment while the receipts are read. The merchant, date, amount and a draft purpose fill in. Fields that look uncertain are outlined, so check those first.
4. Check **Purpose** and **Category**. When a category is suggested, the reason shows under it, for example "PO says Technigala".
5. For a team meal, add the people under **Who was there**. To count an expense toward a project in the budget, pick it under **Project**. The project is optional.
6. Choose **Paid with** (see below), then select **Submit**.

To read small print on a receipt, select the image to open it larger. Pinch, scroll or use the zoom buttons to zoom in, drag to move around, and double-click to switch between fit and 2x. With several receipts, the arrows step through them. The open button shows the original file in a new tab.

If anything is missing, the page lists what to fix before it can go. Warnings under **Checks**, such as a card slip with no itemized receipt, do not block submitting.

## Staff card or personal card

**Paid with** lists the staff cards you may use, by nickname and last four digits, plus **Personal card**. You may use a card you own, a card Core added you to, or a card Core added one of your groups to. If a card you need is missing, ask Core to add you.

- **Staff card**: the money is already spent, so the card's owner or any staff member reviews it instead of approving it. They check the receipt and category, then select **Mark reviewed**. Once reviewed, it is matched against the card's statement.
- **Personal card**: you paid out of pocket. Any staff member approves it. After approval it shows as owed to you until you are paid back. Select **Got paid** when that happens, or staff mark it paid.

Nobody can review or approve their own expense. A card owner who files on their own card needs another staff member to review it.

## No receipt

If a receipt is lost, select **No receipt?** on the drop zone. Enter the merchant, date, amount and purpose, and say why there is no receipt. It goes through approval like any other expense and shows a **No receipt** badge everywhere. When a card holder is asked for a receipt for a statement charge, the same form opens with the charge filled in.

## After you submit

Your expenses show their status: **Draft**, **In review**, **Needs changes**, **Approved** and **Paid**. Staff card expenses show **Reviewed** in place of Approved, then **Matched** once the charge appears on the statement.

- Select **Withdraw** on a submitted expense to edit it again.
- An expense that needs changes comes back with a note, on **Paperwork** and as a notification. Open it, fix what the note asks, and select **Resubmit**. To add a missing receipt, select **Add receipt** next to the receipts, or drop the file on it. It goes back to the person who returned it.
- You can delete a draft or an expense that needs changes, and its receipts are deleted with it. Submitted, approved and paid expenses can't be deleted.
- If a draft, or an expense that needs changes, sits untouched for a week, you get a reminder to finish it or delete it.

## Expense review

Expense review is in **Core** in the sidebar. The count next to it is how many expenses are waiting on you. **Approvals** is for staff and card owners, and **All expenses** and **Cards** are for everyone in Core. Your own expenses always open on Expenses, not here.

In **Approvals**, pick an expense in the queue, review the receipts, and select **Approve** (or **Mark reviewed** for a staff card) or **Return with note**. A note is required to return one and can be several lines. Before deciding, you can change the category and purpose. After you return one it stays open so you can check the note, and **Next expense** moves to the next one in the queue.

When the filer resubmits, you get a notification, the expense shows **Resubmitted** in the queue, and your earlier note shows above its details.

The filer is told when a personal card expense is approved, and when a staff card expense is reviewed. The staff card notice is in-app only until they turn on email in notification settings. An approved staff card expense is matched to its statement charge right away if the charge is already imported.

Expenses that have waited three days for a decision remind everyone who can review them, then again every seven days until someone decides.

## Cards and statements

The **Cards** tab in Expense review is for Core. Core adds, edits and archives cards and manages categories. Under **Who can file on it**, Core picks groups, people or both. Only current lab members and staff can be picked, and groups are limited to active lab groups, so alumni and education offering groups are not offered. When people join or leave a group, who can file on the card changes with it. Archiving a card with expenses waiting on review asks you to confirm, and those expenses then go to staff.

To match charges, export the card's transactions from the bank as a CSV and select **Upload statement**. Choose which columns hold the date, merchant and amount each time. Turn on **Amounts are negative for charges** if the bank lists charges as negative numbers.

On the 5th of each month, the owner of each active card gets a reminder to upload that month's statement.

Upload the statement every week if you like. A charge with the same date, merchant and amount as one already imported is skipped, so overlapping periods are safe, and two identical charges on one day both come in. If the file has a status column, choose it under **Status column, if there is one**. Rows marked Pending are left out and come in with a later upload once they post. After an upload, the summary says how many charges were new, how many were already there and how many pending ones were left out.

Made a mistake? Select **Undo upload** under the upload. It removes the charges from the most recent upload only. Expenses they matched go back to **Not on the statement yet**.

Charges with no expense show **Needs a receipt**. Select **Ask for receipt** on one, pick who had the card and select **Send**. That person gets a notification with a link to file it. If you are not sure who, choose **Not sure who, ask all holders**. You can also match a charge to a reviewed expense by hand.

**Not on the statement yet** lists reviewed expenses on the card with no matching charge. Most show up on the next statement. Pick a charge in **Match to charge** to match one by hand.

An expense you filed can match its charge before it is reviewed. The charge then shows **Waiting on you** if you can review it, or **In review** if not. If the expense is withdrawn, returned or deleted, the charge goes back to **Needs a receipt**.

## Export

Everyone in Core sees **All expenses** in Expense review. Pick a term, search by merchant, purpose or person, and use **Filter** for card, category, date range and no receipt. The row below counts the expenses in each status. Select one to see only those. Use **Export CSV** for a spreadsheet, or **Receipts PDF** for a summary page and the receipt images for each expense. Exports follow the filters you have set.
