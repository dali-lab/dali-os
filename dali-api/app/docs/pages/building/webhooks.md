---
title: "Webhooks"
description: "Receive signed events at your own URL, and verify, retry and test them."
questions: ["How do I verify a webhook signature?","How are failed webhook deliveries retried?","How do I send a test event?"]
---

A webhook is a URL on your server. DALI OS sends it a signed JSON message each time an event you chose happens.

Create one in Settings, under **API keys & webhooks**, or for a service account in Admin under Accounts. Enter a name, an `https` URL and the events to receive. The signing secret (it starts with `whsec_`) is shown once. **Reveal** shows it again and is recorded in the activity log. **Rotate** makes a new secret and stops the old one signing immediately, so update your server first.

Each owner can have up to 10 webhooks. The URL must start with `https`, must not include a username or password, and must resolve to a public address.

## What gets delivered

A webhook receives an event only when its owner could see that event in the app, checked for every event. A webhook owned by a member who is later off-boarded is turned off. See [Events](/building/events) for visibility.

The message body is the event, with no names, titles or content:

```json
{
  "id": "cmiq8f2k30001abcd",
  "type": "task.status.changed",
  "occurredAt": "2026-12-04T15:02:11.000Z",
  "actor": { "kind": "member", "id": "cmhz1a9p40000abcd" },
  "entity": { "type": "Task", "id": "cmhz2b8q50000abcd" },
  "data": { "from": "review", "to": "done", "projectId": "cmhz3c7r60000abcd" },
  "position": "18342",
  "version": 1
}
```

Fields are explained in [Events](/building/events#shape-of-an-event), and every type is listed in the [events reference](/reference/events). To get details, call the [HTTP API](/building/http-api) with a key.

## Headers

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `User-Agent` | `DALI-OS-Webhooks/1` |
| `DALI-Event` | The event type. |
| `DALI-Delivery` | A unique id for this delivery. Use it to ignore repeats. |
| `DALI-Signature` | `t=<unix seconds>,v1=<hex signature>` |

## Verify the signature

`v1` is the hex HMAC-SHA256, keyed with your signing secret, of the text `<t>.<body>`: the timestamp from the header, a dot, then the raw request body exactly as received.

1. Read the raw body before parsing it. Re-encoding the JSON changes the bytes.
2. Split `DALI-Signature` into `t` and `v1`.
3. Compute the HMAC and compare it with `v1` using a constant-time function.
4. Reject the message if `t` is more than a few minutes from your clock.

**Node**

```js
import crypto from "node:crypto";
import express from "express";

const SECRET = process.env.DALI_WEBHOOK_SECRET;
const TOLERANCE_SECONDS = 5 * 60;

function verify(rawBody, header) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const { t, v1 } = parts;
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_SECONDS) return false;
  const expected = crypto.createHmac("sha256", SECRET).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const app = express();
app.post("/hooks/dali", express.raw({ type: "application/json" }), (req, res) => {
  const raw = req.body.toString("utf8");
  if (!verify(raw, req.get("DALI-Signature") ?? "")) return res.sendStatus(401);
  const event = JSON.parse(raw);
  // Skip a delivery you already handled: req.get("DALI-Delivery")
  console.log(event.type, event.entity.id);
  res.sendStatus(204);
});
app.listen(3000);
```

**Python**

```python
import hashlib
import hmac
import os
import time

from flask import Flask, request

SECRET = os.environ["DALI_WEBHOOK_SECRET"].encode()
TOLERANCE_SECONDS = 5 * 60

app = Flask(__name__)


def verify(raw_body: bytes, header: str) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    t, v1 = parts.get("t"), parts.get("v1")
    if not t or not v1:
        return False
    if abs(time.time() - int(t)) > TOLERANCE_SECONDS:
        return False
    signed = t.encode() + b"." + raw_body
    expected = hmac.new(SECRET, signed, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1)


@app.post("/hooks/dali")
def hook():
    raw = request.get_data()
    if not verify(raw, request.headers.get("DALI-Signature", "")):
        return "", 401
    event = request.get_json()
    # Skip a delivery you already handled: request.headers["DALI-Delivery"]
    print(event["type"], event["entity"]["id"])
    return "", 204
```

## Respond, retries and turning off

Reply with any `2xx` status within 10 seconds. Anything else is a failure, including a timeout, a connection error and a redirect (`3xx`). DALI OS does not follow redirects.

A failed delivery is retried on this schedule, after the previous attempt:

| Attempt | Waits |
| --- | --- |
| 2 | 1 minute |
| 3 | 5 minutes |
| 4 | 30 minutes |
| 5 | 2 hours |
| 6 | 8 hours |

After the sixth attempt fails, the delivery is marked as given up. The delivery job runs once a minute, so a retry can land up to a minute late.

- **Repeats happen.** A delivery can arrive more than once, so use the `DALI-Delivery` id to skip ones you have handled. Each event is queued at most once for each webhook.
- **Order is not guaranteed.** Use `position` to order events.
- **Twenty failures in a row turn the webhook off.** The owner is notified. A `2xx` response resets the count. Fix your server, then open the webhook and choose **Turn on**.
- **Delivery history** is kept for 30 days by default, an operator setting. **Recent deliveries** on the webhook's page shows status, response code and duration, and **Retry** queues a failed delivery again.

## Test events

Open a webhook and choose **Send test event**. DALI OS sends an event of type `webhook.test` to that webhook only, signed like any other:

```json
{
  "id": "cmiq8f2k30001abcd",
  "type": "webhook.test",
  "occurredAt": "2026-12-04T15:02:11.000Z",
  "actor": { "kind": "member", "id": "cmhz1a9p40000abcd" },
  "entity": { "type": "Webhook", "id": "..." },
  "data": {},
  "position": "18343",
  "version": 1
}
```

## Network rules

- Only `https` URLs are accepted.
- DALI OS connects only to a public address. It resolves the host, rejects loopback, private, link-local, carrier-grade NAT, multicast and cloud metadata ranges, and connects to the address it checked, so a host that later resolves to a private address is refused.
- Allow DALI OS to reach your server from the internet. Deliveries come from DALI OS servers, and the addresses can change.

## Local development

A server run with `WEBHOOKS_ALLOW_LOCAL=1` also accepts `http://localhost` URLs. Unset, they are refused. Production does not set it. To receive deliveries on your laptop from production or staging, expose it through a tunnel that gives you an `https` URL.
