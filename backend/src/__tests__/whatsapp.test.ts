import request from 'supertest';
import app from '../server';
import { generateToken } from '../middleware/auth';
import {
  getWhatsAppConfig,
  sendWhatsAppMessage,
  toWhatsAppNumber,
  describeWhatsAppError,
  WhatsAppApiError,
  WhatsAppConfig,
} from '../services/whatsapp';
import {
  tryConsumeWhatsApp,
  tryConsumeSms,
  resetWhatsAppBudget,
  resetSmsBudget,
  WHATSAPP_LIMIT_PER_HOUR,
} from '../utils/smsBudget';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const config: WhatsAppConfig = {
  phoneNumberId: '1234567890',
  accessToken: 'secret-token',
  templateLanguage: 'en_US',
};

function mockFetch(status: number, body: unknown) {
  const fn = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

describe('toWhatsAppNumber', () => {
  it('turns common formats into digits-only international numbers', () => {
    expect(toWhatsAppNumber('+44 7700 900123')).toBe('447700900123');
    expect(toWhatsAppNumber('0044 (7700) 900-123')).toBe('447700900123');
    expect(toWhatsAppNumber('+1-415-555-0100')).toBe('14155550100');
  });

  it('rejects numbers that are not plausible E.164', () => {
    expect(toWhatsAppNumber(undefined)).toBeNull();
    expect(toWhatsAppNumber('')).toBeNull();
    expect(toWhatsAppNumber('07700 900123')).toBeNull(); // national format
    expect(toWhatsAppNumber('+12345')).toBeNull(); // too short
    expect(toWhatsAppNumber('+1234567890123456')).toBeNull(); // too long
    expect(toWhatsAppNumber('+44 abc 900123')).toBeNull();
  });
});

describe('getWhatsAppConfig', () => {
  it('is off unless both phone number ID and token are set', () => {
    expect(getWhatsAppConfig({})).toBeNull();
    expect(getWhatsAppConfig({ WHATSAPP_PHONE_NUMBER_ID: '1' })).toBeNull();
    expect(getWhatsAppConfig({ WHATSAPP_ACCESS_TOKEN: 't' })).toBeNull();
    expect(
      getWhatsAppConfig({ WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_ACCESS_TOKEN: 't' })
    ).toEqual({ phoneNumberId: '1', accessToken: 't', templateName: undefined, templateLanguage: 'en_US' });
  });
});

describe('sendWhatsAppMessage', () => {
  it('sends free-form text when no template is configured', async () => {
    const fetchMock = mockFetch(200, { messages: [{ id: 'wamid.1' }] });

    const result = await sendWhatsAppMessage({ to: '+44 7700 900123', text: 'Gale warning' }, config);

    expect(result).toEqual({ messageId: 'wamid.1', kind: 'text' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://graph.facebook.com/v21.0/1234567890/messages');
    expect(init.headers.Authorization).toBe('Bearer secret-token');
    expect(JSON.parse(init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '447700900123',
      type: 'text',
      text: { body: 'Gale warning', preview_url: false },
    });
  });

  it('sends the approved template with the text as {{1}} when configured', async () => {
    const fetchMock = mockFetch(200, { messages: [{ id: 'wamid.2' }] });

    const result = await sendWhatsAppMessage(
      { to: '+14155550100', text: 'Storm ahead.\nReef now' },
      { ...config, templateName: 'weather_alert', templateLanguage: 'en_GB' }
    );

    expect(result.kind).toBe('template');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.type).toBe('template');
    expect(body.template).toEqual({
      name: 'weather_alert',
      language: { code: 'en_GB' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: 'Storm ahead. Reef now' }] }],
    });
  });

  it("keeps Meta's error details, without the access token", async () => {
    mockFetch(400, {
      error: {
        message: 'Recipient phone number not in allowed list',
        code: 131030,
        fbtrace_id: 'trace-abc',
      },
    });

    const error = await sendWhatsAppMessage({ to: '+14155550100', text: 'hi' }, config).catch((e) => e);

    expect(error).toBeInstanceOf(WhatsAppApiError);
    const text = describeWhatsAppError(error);
    expect(text).toBe('Recipient phone number not in allowed list, code 131030, fbtrace_id trace-abc');
    expect(text).not.toContain('secret-token');
  });

  it('refuses to call Meta without config, with a bad number or an empty message', async () => {
    const fetchMock = mockFetch(200, {});
    await expect(sendWhatsAppMessage({ to: '+14155550100', text: 'hi' }, null)).rejects.toThrow(
      /not configured/
    );
    await expect(sendWhatsAppMessage({ to: '12', text: 'hi' }, config)).rejects.toThrow(/Invalid phone/);
    await expect(sendWhatsAppMessage({ to: '+14155550100', text: '  ' }, config)).rejects.toThrow(/empty/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('WhatsApp budget', () => {
  beforeEach(() => {
    resetWhatsAppBudget();
    resetSmsBudget();
  });

  it('is limited per user per hour, separately from SMS', () => {
    const now = Date.now();
    for (let i = 0; i < WHATSAPP_LIMIT_PER_HOUR; i++) {
      expect(tryConsumeWhatsApp('u1', now + i)).toBe(true);
    }
    expect(tryConsumeWhatsApp('u1', now + 100)).toBe(false);
    expect(tryConsumeWhatsApp('u2', now)).toBe(true);
    expect(tryConsumeSms('u1', now)).toBe(true);
    expect(tryConsumeWhatsApp('u1', now + 60 * 60 * 1000)).toBe(true);
  });
});

// These requests are answered before any database access, so no MongoDB is needed.
describe('POST /api/notifications/whatsapp', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env.WHATSAPP_PHONE_NUMBER_ID = saved.WHATSAPP_PHONE_NUMBER_ID;
    process.env.WHATSAPP_ACCESS_TOKEN = saved.WHATSAPP_ACCESS_TOKEN;
  });

  const post = (body: unknown, token?: string) => {
    const req = request(app).post('/api/notifications/whatsapp').send(body as object);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  it('requires authentication', async () => {
    const res = await post({ message: 'hi' });
    expect(res.status).toBe(401);
  });

  it('rejects a missing or too long message', async () => {
    const token = generateToken('wa-validation-user');
    expect((await post({}, token)).status).toBe(400);
    expect((await post({ message: 'x'.repeat(1001) }, token)).status).toBe(400);
  });

  it('answers 503 when WhatsApp is not configured', async () => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    const res = await post({ message: 'hi' }, generateToken('wa-config-user'));
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/not configured/);
  });
});
