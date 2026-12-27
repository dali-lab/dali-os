---
title: API keys and webhooks
summary: Let a script or bot use DALI OS with an API key, get a call at your URL when something happens with a webhook, and set up service accounts that keep working when people graduate.
paths: [/settings/developer, /settings/developer/webhooks/:id, /admin/accounts/service-accounts, /admin/accounts/service-accounts/:id]
keywords: [api, key, token, webhook, bot, script, integration, automation, developer, service account, curl, signature]
questions: ["How do I create an API key?","How do I get a call at my URL when something happens?","What is a service account and when should I use one?"]
---

API keys and webhooks let your own code work with DALI OS. A key lets a script or bot do what Ask DALI does for you. A webhook makes DALI OS call your server when something happens, so you don't have to keep asking. Both live under **API keys & webhooks** in [Settings](/settings/developer), which members and alumni can open.

## Create a key

1. Open [API keys & webhooks](/settings/developer) in Settings and choose **New key**.
2. Give it a name you will recognize, like "Standup bot". The name shows in your list and in the activity log.
3. Choose **Read** or **Read and write**. Read can look things up and can't change anything. Read and write can also create and change things, like moving a task or booking a room. Pick Read unless the script needs to change something.
4. Choose when it expires: 30 days, 90 days, or the end of the current term. Personal keys can't last longer. You get a notification a week before a key expires.
5. Choose **Create key** and copy the key from the next screen.

The key is shown once. If you lose it, revoke it and create another. Treat it like a password: keep it in a secret store or an environment variable, never in code you share.

A key acts as you and can only reach what you can. It never reaches Core or Admin tools, and it never reaches mail, signatures, expenses or personal notes, even if you can use those yourself. A key also works as an ordinary lab member: it does not carry what you can do as Core, a domain lead, an instructor, a mentor or a hiring reviewer, and it does not see things shared with the Core, Hiring or Mentors groups. You can have up to 10 active keys.

To stop a key, open the **⋯** menu next to it and choose **Revoke**. Anything using it stops working right away. Keys also stop working on their own when they expire, or when the person who made them is no longer a member or alum.

## Call the API

Send the key in an `Authorization` header. This lists your tasks:

```
DALI=https://os.dali.dartmouth.edu
curl -X POST $DALI/api/v1/tools/list_my_tasks \
  -H "Authorization: Bearer $DALI_KEY" \
  -H "Content-Type: application/json" -d '{}'
```

- `GET /api/v1/tools` lists the tools your key can call, with what each one takes.
- `POST /api/v1/tools/<name>` runs a tool. The body is the tool's input as JSON, and an empty body means `{}`. The answer is `{ "result": ... }`.
- `GET /api/v1/events` reads recent events, for scripts that would rather ask than be called.

Errors come back as `{ "error": { "code": "...", "message": "..." } }` with a real status: 400 for bad input, 401 for a missing or bad key, 403 for a missing permission, 404 for an unknown tool, 409 for a conflict, 429 when you go over 120 calls a minute. Keys are for servers, not browsers, so cross-origin browser calls are refused.

The tools are the same ones Claude and other MCP clients use, and the list from `GET /api/v1/tools` says what each one takes.

## Add a webhook

A webhook is a URL on your server. DALI OS sends it a small JSON message each time one of the events you chose happens.

1. Choose **New webhook** on [API keys & webhooks](/settings/developer).
2. Enter a name and the URL. The URL must start with `https`.
3. Pick the events you want, grouped by area. You only hear about things you can see, and that is checked again for every event.
4. Choose **Add webhook** and copy the signing secret from the next screen.

You can open a webhook any time to change its URL or events, turn it off, send a test event, or delete it. **Reveal** shows the signing secret again and the reveal is recorded in the activity log. **Rotate** makes a new secret and stops the old one signing right away, so update your server first. You can have up to 10 webhooks.

Each message is a JSON body with the event type, when it happened, who did it, the thing it happened to, and a few details. It has ids and codes, not names or titles. To get details, call the API with a key, which keeps every read behind the same access checks.

### Check the signature

Every delivery carries these headers:

- `DALI-Event`: the event type.
- `DALI-Delivery`: a unique id for this delivery. Use it to ignore repeats.
- `DALI-Signature`: `t=<unix time>,v1=<signature>`.

To check that a message really came from DALI OS, compute an HMAC with SHA-256 over the text `<t>.<body>` (the time, a dot, then the raw request body exactly as received), using your signing secret as the key. Write it as hex and compare it with `v1`. Reject the message if they differ, or if `t` is more than a few minutes old. Always compare with a constant-time function, and read the raw body before parsing it, because re-encoding the JSON changes the bytes.

### What happens when your server fails

Reply with any 2xx status within 10 seconds to say you got it. Anything else counts as a failure, including a redirect. DALI OS tries again 1 minute, 5 minutes, 30 minutes, 2 hours and 8 hours later, then gives up on that delivery. The job runs once a minute, so a retry can land up to a minute late. Because of retries, your server may see the same delivery twice, so use `DALI-Delivery` to skip repeats.

After 20 failures in a row the webhook turns itself off and you get a notification. Fix your server, then open the webhook and choose **Turn on**. **Recent deliveries** on the webhook's page shows the last 30 days, with **Retry** for any that failed.

## Service accounts

Only Admins can manage service accounts, under Admin, Accounts, [Service accounts](/admin/accounts/service-accounts). A service account is for something that should keep working when people graduate, like the kiosk or the website. It acts on its own, not as a member, and it shows in the activity log under its own name. It can't sign in to the site and never has Admin access.

Choose **New service account**, then set:

- **Can act as**: member read only, one project, or public site. A member read only account reads what a member can see. A project account can also change one project's tasks, comments and files, but only with a key that has write access. A public site account only reads the public projects, team and blog posts for the website.
- **Responsible member**: the person who gets the expiry reminders and failed-delivery emails. If they leave the lab, the account turns itself off and Admins are told.

Open an account to create its keys and webhooks, which work the same way as your own, except that a service account key can also last 1 year or never expire. Keys that never expire are the default for public site accounts; the others default to the end of the term. You can edit the account, turn it off, or turn it back on. Changing an account's policy revokes keys that no longer fit it. A turned-off account's keys stop working.
