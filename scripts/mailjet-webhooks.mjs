// Registers, or updates, the portal's Mailjet Event API callbacks: bounce, blocked, spam
// and unsub reports go to the mailjetEvents Cloud Function. Run it through
// `make mailjet-webhooks`, which loads docs/credentials/mailjet.env. Prints no secrets.

const { MAILJET_API_KEY, MAILJET_SECRET_KEY, MAILJET_WEBHOOK_TOKEN, MAILJET_WEBHOOK_URL } = process.env;
if (!MAILJET_API_KEY || !MAILJET_SECRET_KEY || !MAILJET_WEBHOOK_TOKEN) {
  console.error('Set MAILJET_API_KEY, MAILJET_SECRET_KEY and MAILJET_WEBHOOK_TOKEN in docs/credentials/mailjet.env');
  process.exit(1);
}

const EVENT_TYPES = ['bounce', 'blocked', 'spam', 'unsub'];

// The token travels as Basic auth credentials, which keeps it out of request logs.
const callback = new URL(MAILJET_WEBHOOK_URL ?? 'https://us-central1-sao-irineu.cloudfunctions.net/mailjetEvents');
callback.username = 'mailjet';
callback.password = MAILJET_WEBHOOK_TOKEN;

const authorization = `Basic ${Buffer.from(`${MAILJET_API_KEY}:${MAILJET_SECRET_KEY}`).toString('base64')}`;

async function api(method, path, body) {
  const response = await fetch(`https://api.mailjet.com${path}`, {
    method,
    headers: { Authorization: authorization, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${method} ${path}: HTTP ${response.status} ${payload?.ErrorMessage ?? ''}`.trim());
  }
  return payload;
}

const existing = (await api('GET', '/v3/REST/eventcallbackurl?Limit=100')).Data ?? [];
for (const type of EVENT_TYPES) {
  const current = existing.find(entry => entry.EventType === type && !entry.IsBackup);
  // Version 2 groups several reports into one request.
  const body = { EventType: type, Url: callback.toString(), Version: 2, Status: 'alive', IsBackup: false };
  if (current) {
    await api('PUT', `/v3/REST/eventcallbackurl/${current.ID}`, body);
  } else {
    await api('POST', '/v3/REST/eventcallbackurl', body);
  }
  console.log(`${type}: ${current ? 'updated' : 'registered'} → ${callback.origin}${callback.pathname}`);
}
