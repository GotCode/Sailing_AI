import request from 'supertest';
import type { Express } from 'express';
import {
  alertContent,
  getZernioConfig,
  sendSms,
  sendWhatsAppTemplate,
  toTemplateParameter,
  ZernioConfig,
  ZernioError,
  MAX_PARAMETER_LENGTH,
  MAX_SMS_LENGTH,
} from '../services/zernio';
import { generateToken } from '../middleware/auth';
import { resetMessageBudget, MESSAGE_LIMIT_PER_HOUR } from '../utils/messageBudget';

const smsEnv = { ZERNIO_API_KEY: 'test-api-key', ZERNIO_SMS_FROM: '+15550001111' };
const bothEnv = { ...smsEnv, ZERNIO_WHATSAPP_ACCOUNT_ID: 'acc_123' };

const config: ZernioConfig = {
  apiKey: 'test-api-key',
  baseUrl: 'https://zernio.com/api',
  sms: { from: '+15550001111' },
  whatsapp: { accountId: 'acc_123', templateName: 'weather_alert', templateLanguage: 'en_US' },
};

/** A fetch stand-in that records the request and answers with `status` and `body`. */
function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: any }[] = [];
  const impl = (async (url: string, init: any) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('Zernio configuration', () => {
  it('leaves messaging off without a warning when nothing is set', () => {
    expect(getZernioConfig({})).toEqual({ config: null, warnings: [] });
  });

  it('enables SMS only, or both channels, with defaults filled in', () => {
    expect(getZernioConfig(smsEnv)).toEqual({ config: { ...config, whatsapp: null }, warnings: [] });
    expect(getZernioConfig(bothEnv)).toEqual({ config, warnings: [] });
  });

  it('turns everything off with a warning without an API key, or with the placeholder', () => {
    for (const apiKey of ['', 'your-zernio-api-key']) {
      const result = getZernioConfig({ ...bothEnv, ZERNIO_API_KEY: apiKey });
      expect(result.config).toBeNull();
      expect(result.warnings[0]).toContain('ZERNIO_API_KEY');
    }
  });

  it('turns only SMS off for a sending number that is not E.164', () => {
    const result = getZernioConfig({ ...bothEnv, ZERNIO_SMS_FROM: '555-0001' });
    expect(result.config?.sms).toBeNull();
    expect(result.config?.whatsapp).not.toBeNull();
    expect(result.warnings[0]).toContain('ZERNIO_SMS_FROM');
  });

  it('turns WhatsApp off for the placeholder account ID or a bad template name', () => {
    expect(getZernioConfig({ ...bothEnv, ZERNIO_WHATSAPP_ACCOUNT_ID: 'your-zernio-whatsapp-account-id' }).warnings[0])
      .toContain('ZERNIO_WHATSAPP_ACCOUNT_ID');
    expect(getZernioConfig({ ...bothEnv, ZERNIO_WHATSAPP_TEMPLATE: 'Weather Alert' }).warnings[0])
      .toContain('ZERNIO_WHATSAPP_TEMPLATE');
  });

  it('warns when an API key is set but no channel is', () => {
    const result = getZernioConfig({ ZERNIO_API_KEY: 'test-api-key' });
    expect(result.config).toBeNull();
    expect(result.warnings[0]).toContain('ZERNIO_SMS_FROM');
  });
});

describe('message content', () => {
  it('builds one-line SMS text and two template variables', () => {
    expect(alertContent('storm', 'Storm ahead\n50 kn', 'Reef  now')).toEqual({
      smsText: 'Lagoon 440 weather alert (CRITICAL storm): Storm ahead 50 kn Reef now',
      templateParams: ['CRITICAL storm', 'Storm ahead 50 kn Reef now'],
    });
  });

  it('makes template variables acceptable to WhatsApp', () => {
    expect(toTemplateParameter('a\tb     c\n')).toBe('a b c');
    expect(toTemplateParameter('  ')).toBe('-');
    expect(toTemplateParameter('x'.repeat(MAX_PARAMETER_LENGTH + 5))).toHaveLength(MAX_PARAMETER_LENGTH);
  });
});

describe('sending through Zernio', () => {
  it('sends an SMS from the configured number and returns its id', async () => {
    const { impl, calls } = fakeFetch(200, { id: 'msg_1', conversationId: 'conv_1', status: 'sent' });

    expect(await sendSms(config, '+15551234567', 'Hello', impl)).toBe('msg_1');
    expect(calls[0].url).toBe('https://zernio.com/api/v1/sms/messages');
    expect(calls[0].init.headers.Authorization).toBe('Bearer test-api-key');
    expect(JSON.parse(calls[0].init.body)).toEqual({ from: '+15550001111', to: '+15551234567', text: 'Hello' });
  });

  it('keeps SMS text short', async () => {
    const { impl, calls } = fakeFetch(200, { id: 'msg_1' });
    await sendSms(config, '+15551234567', 'x'.repeat(2000), impl);
    expect(JSON.parse(calls[0].init.body).text).toHaveLength(MAX_SMS_LENGTH);
  });

  it('sends the WhatsApp template as a new conversation and returns the message id', async () => {
    const { impl, calls } = fakeFetch(200, { success: true, data: { messageId: 'wamid.1', conversationId: 'c1' } });

    expect(await sendWhatsAppTemplate(config, '+15551234567', ['CRITICAL storm', 'Reef now'], impl)).toBe('wamid.1');
    expect(calls[0].url).toBe('https://zernio.com/api/v1/inbox/conversations');
    expect(JSON.parse(calls[0].init.body)).toEqual({
      accountId: 'acc_123',
      participantId: '15551234567',
      templateName: 'weather_alert',
      templateLanguage: 'en_US',
      templateParams: ['CRITICAL storm', 'Reef now'],
    });
  });

  it("reports Zernio's error message and code", async () => {
    const { impl } = fakeFetch(409, { error: 'Recipient has opted out (STOP)', type: 'invalid_request_error', code: 'OPTED_OUT' });

    await expect(sendSms(config, '+15551234567', 'Hello', impl)).rejects.toMatchObject({
      name: 'ZernioError',
      status: 409,
      code: 'OPTED_OUT',
      message: 'Zernio error: Recipient has opted out (STOP)',
    });
  });

  it('refuses a recipient that is not E.164, or an unconfigured channel, without calling Zernio', async () => {
    const { impl, calls } = fakeFetch(200, {});
    await expect(sendSms(config, '5551234567', 'Hello', impl)).rejects.toBeInstanceOf(ZernioError);
    await expect(sendWhatsAppTemplate({ ...config, whatsapp: null }, '+15551234567', [], impl))
      .rejects.toThrow('WhatsApp is not configured');
    expect(calls).toHaveLength(0);
  });
});

// Route tests: the User model is mocked so no MongoDB is needed.
const mockFindById = jest.fn();
jest.mock('../models/User', () => ({
  __esModule: true,
  default: { findById: (...args: unknown[]) => mockFindById(...args) },
}));

/** Loads the app with the given Zernio settings (read when the routes load). */
function loadApp(env: Record<string, string>): Express {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  let app!: Express;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    app = require('../server').default;
  });
  process.env = saved;
  return app;
}

function okReply(url: string) {
  const body = url.endsWith('/v1/sms/messages')
    ? { id: 'msg_route', status: 'sent' }
    : { success: true, data: { messageId: 'wamid.route' } };
  return { ok: true, status: 200, json: async () => body } as Response;
}

const user = (prefs: { sms: boolean; whatsapp: boolean }) => ({
  phoneNumber: '+15551234567',
  pushTokens: [],
  notificationPreferences: { push: true, email: false, ...prefs },
});

describe('SMS and WhatsApp routes', () => {
  const token = generateToken('messaging-user');
  let fetchSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    resetMessageBudget();
    mockFindById.mockReset();
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url) => okReply(String(url)));
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('answers 503 for a channel that is not configured', async () => {
    const app = loadApp(smsEnv);
    const res = await request(app).post('/api/notifications/whatsapp').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('WhatsApp is not configured on the server');
  });

  it('sends a test SMS and a test WhatsApp message to the saved number', async () => {
    mockFindById.mockResolvedValue(user({ sms: true, whatsapp: true }));
    const app = loadApp(bothEnv);

    const sms = await request(app).post('/api/notifications/sms').set('Authorization', `Bearer ${token}`);
    const wa = await request(app).post('/api/notifications/whatsapp').set('Authorization', `Bearer ${token}`);

    expect(sms.body).toEqual({ success: true, messageId: 'msg_route', provider: 'zernio' });
    expect(wa.body).toEqual({ success: true, messageId: 'wamid.route', provider: 'zernio' });
    expect(fetchSpy.mock.calls.map((c) => String(c[0]))).toEqual([
      'https://zernio.com/api/v1/sms/messages',
      'https://zernio.com/api/v1/inbox/conversations',
    ]);
  });

  it('refuses a test on a channel the user turned off', async () => {
    mockFindById.mockResolvedValue(user({ sms: false, whatsapp: true }));
    const res = await request(loadApp(bothEnv)).post('/api/notifications/sms').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('SMS alerts are turned off for this account');
  });

  it('sends a critical alert on every channel the user turned on', async () => {
    mockFindById.mockResolvedValue(user({ sms: true, whatsapp: true }));

    const res = await request(loadApp(bothEnv)).post('/api/notifications/weather-alert')
      .set('Authorization', `Bearer ${token}`)
      .send({ alert: { type: 'storm', severity: 'critical', message: 'Storm ahead', recommendation: 'Reef now' } });

    expect(res.status).toBe(200);
    expect(res.body.results.sms).toEqual({ success: true, messageId: 'msg_route', provider: 'zernio' });
    expect(res.body.results.whatsapp).toEqual({ success: true, messageId: 'wamid.route', provider: 'zernio' });
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body).text)
      .toBe('Lagoon 440 weather alert (CRITICAL storm): Storm ahead Reef now');
  });

  it('sends only on the channels the user chose', async () => {
    mockFindById.mockResolvedValue(user({ sms: false, whatsapp: true }));

    const res = await request(loadApp(bothEnv)).post('/api/notifications/weather-alert')
      .set('Authorization', `Bearer ${token}`)
      .send({ alert: { type: 'storm', severity: 'critical', message: 'Storm ahead' } });

    expect(res.body.results.sms).toBeNull();
    expect(res.body.results.whatsapp.success).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does not message for a non-critical alert', async () => {
    mockFindById.mockResolvedValue(user({ sms: true, whatsapp: true }));

    const res = await request(loadApp(bothEnv)).post('/api/notifications/weather-alert')
      .set('Authorization', `Bearer ${token}`)
      .send({ alert: { type: 'high_wind', severity: 'high', message: 'Wind 30 kn' } });

    expect(res.body.results).toEqual({ push: null, sms: null, whatsapp: null, email: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('stops at the hourly message limit', async () => {
    mockFindById.mockResolvedValue(user({ sms: true, whatsapp: false }));
    const app = loadApp(bothEnv);

    for (let i = 0; i < MESSAGE_LIMIT_PER_HOUR; i++) {
      expect((await request(app).post('/api/notifications/sms').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    }
    const blocked = await request(app).post('/api/notifications/sms').set('Authorization', `Bearer ${token}`);
    expect(blocked.status).toBe(429);
  });

  it("passes Zernio's error back to the app as a 502", async () => {
    mockFindById.mockResolvedValue(user({ sms: true, whatsapp: false }));
    fetchSpy.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: 'US sender number is not registered', code: 'SMS_REGISTRATION_REQUIRED' }),
    } as Response);

    const res = await request(loadApp(bothEnv)).post('/api/notifications/sms').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(502);
    expect(res.body.error).toBe('Could not send the SMS message. Zernio error: US sender number is not registered');
  });
});

describe('saving the phone number and channels on the profile', () => {
  const token = generateToken('profile-user');

  function userDoc(fields: Record<string, unknown> = {}) {
    return {
      _id: 'profile-user',
      email: 'sailor@example.com',
      name: 'Sailor',
      phoneNumber: undefined as string | undefined,
      notificationPreferences: { push: true, sms: false, whatsapp: false, email: true },
      weatherMonitoringConfig: {},
      save: jest.fn().mockResolvedValue(undefined),
      ...fields,
    };
  }

  beforeEach(() => mockFindById.mockReset());

  it('rejects a number without + and country code', async () => {
    const res = await request(loadApp({})).put('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '555 1234', notificationPreferences: { sms: true } });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('+ and country code');
  });

  it('saves the number and the chosen channels, keeping the others', async () => {
    const doc = userDoc();
    mockFindById.mockResolvedValue(doc);

    const res = await request(loadApp({})).put('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '+1 (555) 123-4567', notificationPreferences: { sms: true, whatsapp: true } });

    expect(res.status).toBe(200);
    expect(doc.phoneNumber).toBe('+15551234567');
    expect(doc.notificationPreferences).toEqual({ push: true, sms: true, whatsapp: true, email: true });
    expect(doc.save).toHaveBeenCalled();
  });

  it('refuses to turn SMS or WhatsApp on without a number', async () => {
    const doc = userDoc();
    mockFindById.mockResolvedValue(doc);

    const res = await request(loadApp({})).put('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ notificationPreferences: { sms: true } });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Add a phone number to turn on SMS or WhatsApp alerts.');
    expect(doc.save).not.toHaveBeenCalled();
  });
});
