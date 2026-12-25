import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect } from './fixtures';

const MEMBER = 'jordan.taylor@dali.dartmouth.edu';
const ADMIN = 'admin@dali.dartmouth.edu';

type Received = { event: string; signature: string; body: string };

function startReceiver(): Promise<{ server: Server; url: string; received: Received[] }> {
  const received: Received[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({
        event: String(req.headers['dali-event'] ?? ''),
        signature: String(req.headers['dali-signature'] ?? ''),
        body,
      });
      res.writeHead(200).end('ok');
    });
  });
  return new Promise((resolve) =>
    server.listen(0, () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://localhost:${port}/hook`, received });
    }),
  );
}

function signatureMatches(secret: string, header: string, body: string): boolean {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  return createHmac('sha256', secret).update(`${parts.t}.${body}`).digest('hex') === parts.v1;
}

test.describe('API keys', () => {
  test('a member creates a key, calls /api/v1 with it, and revokes it', async ({ page, loginAs, request }) => {
    await loginAs({ daliEmail: MEMBER });
    await page.goto('/settings/developer');
    await expect(page.getByRole('heading', { name: 'API keys' })).toBeVisible();
    await expect(page.getByText('API keys & webhooks', { exact: true })).toHaveCount(2);

    await page.getByRole('button', { name: 'New key' }).click();
    const create = page.getByRole('dialog');
    await create.getByLabel('Name').fill('E2E standup bot');
    await create.getByRole('button', { name: 'Create key' }).click();

    const copy = page.getByRole('dialog');
    await expect(copy.getByText('Copy your key')).toBeVisible();
    const key = (await copy.innerText()).match(/dali_pat_[A-Za-z0-9_-]+/)?.[0];
    expect(key).toBeTruthy();
    await copy.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByText('E2E standup bot')).toBeVisible();
    await expect(page.getByText(key!)).toHaveCount(0);

    const auth = { Authorization: `Bearer ${key}` };
    const tools = await request.get('/api/v1/tools', { headers: auth });
    expect(tools.status()).toBe(200);
    const names = ((await tools.json()).tools as { name: string }[]).map((t) => t.name);
    expect(names).toContain('list_my_tasks');
    expect(names).not.toContain('search_mail');

    const call = await request.post('/api/v1/tools/list_my_tasks', { headers: auth });
    expect(call.status()).toBe(200);
    expect(await call.json()).toHaveProperty('result');

    const mcp = await request.post('/mcp', {
      headers: { ...auth, 'Content-Type': 'application/json' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(mcp.status()).toBe(401);

    await page.getByRole('button', { name: 'Actions for E2E standup bot' }).click();
    await page.getByRole('menuitem', { name: 'Revoke' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(page.getByText('E2E standup bot')).toHaveCount(0);
    expect((await request.get('/api/v1/tools', { headers: auth })).status()).toBe(401);
  });
});

test.describe('Webhooks', () => {
  test('a member adds a webhook and receives a signed test event', async ({ page, loginAs }) => {
    test.setTimeout(180_000);
    const receiver = await startReceiver();
    try {
      await loginAs({ daliEmail: MEMBER });
      await page.goto('/settings/developer');
      await page.getByRole('button', { name: 'New webhook' }).click();
      const add = page.getByRole('dialog');
      await add.getByLabel('Name').fill('E2E receiver');
      await add.getByLabel(/URL/).fill(receiver.url);
      await add.getByText('Projects and tasks').click();
      await add.getByText('Task status changed').click();
      await add.getByRole('button', { name: 'Add webhook' }).click();

      const secretDialog = page.getByRole('dialog');
      await expect(secretDialog.getByText('Copy your signing secret')).toBeVisible();
      const secret = (await secretDialog.innerText()).match(/whsec_[A-Za-z0-9_-]+/)?.[0];
      expect(secret).toBeTruthy();
      await secretDialog.getByRole('button', { name: 'Done' }).click();

      await page.getByRole('link', { name: /E2E receiver/ }).click();
      await expect(page.getByRole('heading', { name: /E2E receiver/ })).toBeVisible();
      await page.getByRole('button', { name: 'Send test event' }).click();

      await expect.poll(() => receiver.received.length, { timeout: 150_000, intervals: [2_000] }).toBeGreaterThan(0);
      const [delivery] = receiver.received;
      expect(delivery.event).toBe('webhook.test');
      expect(signatureMatches(secret!, delivery.signature, delivery.body)).toBe(true);
      expect(JSON.parse(delivery.body)).toMatchObject({ type: 'webhook.test', version: 1 });
    } finally {
      receiver.server.close();
    }
  });
});

test.describe('Service accounts', () => {
  test('an admin creates a public site account whose key reads only the public API', async ({
    page,
    loginAs,
    request,
  }) => {
    await loginAs({ daliEmail: ADMIN });
    await page.goto('/admin/accounts/service-accounts');
    await page.getByRole('button', { name: 'New service account' }).first().click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Name').fill('E2E website');
    await form.getByLabel('What it does').fill('Reads the public projection');
    await form.getByText('Public site', { exact: true }).click();
    await form.getByLabel('Responsible member').click();
    await page.getByRole('option').first().click();
    await form.getByRole('button', { name: 'Create service account' }).click();
    await expect(page).toHaveURL(/\/admin\/accounts\/service-accounts\/[^/]+$/);

    await page.getByRole('button', { name: 'New key' }).click();
    const create = page.getByRole('dialog');
    await create.getByLabel('Name').fill('E2E website key');
    await create.getByRole('button', { name: 'Create key' }).click();
    await expect(page.getByRole('dialog').getByText('Copy your key')).toBeVisible();
    const key = (await page.getByRole('dialog').innerText()).match(/dali_sak_[A-Za-z0-9_-]+/)?.[0];
    expect(key).toBeTruthy();

    const auth = { Authorization: `Bearer ${key}` };
    expect((await request.get('/api/v1/public/projects', { headers: auth })).status()).toBe(200);
    expect((await request.get('/api/v1/tools', { headers: auth })).status()).toBe(401);
    expect((await request.get('/api/public/projects')).status()).toBe(404);
  });

  test('a member without Admin is sent away from the service accounts page', async ({ page, loginAs }) => {
    await loginAs({ daliEmail: MEMBER });
    await page.goto('/admin/accounts/service-accounts');
    await expect(page).not.toHaveURL(/service-accounts/);
  });
});
