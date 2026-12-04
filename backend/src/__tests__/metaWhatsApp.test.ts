import request from 'supertest';
import type { Express } from 'express';
import {
  getMetaWhatsAppConfig,
  sendMetaWhatsAppTemplate,
  MetaWhatsAppConfig,
  MetaWhatsAppError,
} from '../services/metaWhatsApp';
import { generateToken } from '../middleware/auth';
import { resetMessageBudget } from '../utils/messageBudget';

const config: MetaWhatsAppConfig = {
  phoneNumberId: '1234567890',
  accessToken: 'secret-meta-token',
  templateName: 'weather_alert',
  templateLanguage: 'en_US',
};

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: any }[] = [];
  const impl = (async (url: string, init: any) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('Meta WhatsApp configuration', () => {
  it('is off without a warning when nothing is set', () => {
    expect(getMetaWhatsAppConfig({})).toEqual({ config: null, warnings: [] });
  });

  it('is on with both settings, defaults filled in', () => {
    expect(
      getMetaWhatsAppConfig({ META_WHATSAPP_PHONE_NUMBER_ID: '123', META_WHATSAPP_ACCESS_TOKEN: 't' })
    ).toEqual({
      config: { phoneNumberId: '123', accessToken: 't', templateName: 'weather_alert', templateLanguage: 'en_US' },
      warnings: [],
    });
  });

  it('turns off with a warning for a missing or placeholder token, a bad ID or template name', () => {
    const cases = [
      { META_WHATSAPP_PHONE_NUMBER_ID: '123' },
      { META_WHATSAPP_PHONE_NUMBER_ID: '123', META_WHATSAPP_ACCESS_TOKEN: 'your-meta-token' },
      { META_WHATSAPP_PHONE_NUMBER_ID: 'abc', META_WHATSAPP_ACCESS_TOKEN: 't' },
      { META_WHATSAPP_PHONE_NUMBER_ID: '123', META_WHATSAPP_ACCESS_TOKEN: 't', META_WHATSAPP_TEMPLATE: 'Bad Name' },
    ];
    for (const env of cases) {
      const result = getMetaWhatsAppConfig(env);
      expect(result.config).toBeNull();
      expect(result.warnings[0]).toMatch(/^Meta WhatsApp disabled: /);
    }
  });
});

describe('sending through Meta', () => {
  it('sends the template to the Cloud API and returns the message id', async () => {
    const { impl, calls } = fakeFetch(200, { messages: [{ id: 'wamid.meta' }] });

    const id = await sendMetaWhatsAppTemplate(config, '+447700900123', ['CRITICAL storm', 'Storm\nahead'], impl);

    expect(id).toBe('wamid.meta');
    expect(calls[0].url).toBe('https://graph.facebook.com/v21.0/1234567890/messages');
    expect(calls[0].init.headers.Authorization).toBe('Bearer secret-meta-token');
    expect(JSON.parse(calls[0].init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '447700900123',
      type: 'template',
      template: {
        name: 'weather_alert',
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'CRITICAL storm' },
              { type: 'text', text: 'Storm ahead' },
            ],
          },
        ],
      },
    });
  });

  it("reports Meta's error, code and fbtrace_id, never the token", async () => {
    const { impl } = fakeFetch(400, {
      error: { message: 'Template name does not exist', code: 132001, fbtrace_id: 'trace-1' },
    });

    const error = await sendMetaWhatsAppTemplate(config, '+447700900123', ['a', 'b'], impl).catch((e) => e);

    expect(error).toBeInstanceOf(MetaWhatsAppError);
    expect(error.message).toBe('Meta error: Template name does not exist [code 132001, fbtrace_id trace-1]');
    expect(error.message).not.toContain('secret-meta-token');
  });

  it('refuses a recipient that is not E.164 without calling Meta', async () => {
    const { impl, calls } = fakeFetch(200, {});
    await expect(sendMetaWhatsAppTemplate(config, '07700900123', ['a', 'b'], impl)).rejects.toThrow(/E\.164/);
    expect(calls).toHaveLength(0);
  });
});

// Route tests: the User model is mocked so no MongoDB is needed.
const mockFindById = jest.fn();
jest.mock('../models/User', () => ({
  __esModule: true,
  default: { findById: (...args: unknown[]) => mockFindById(...args) },
}));

/** Loads the app with the given settings (read when the routes load). */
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

const metaEnv = { META_WHATSAPP_PHONE_NUMBER_ID: '1234567890', META_WHATSAPP_ACCESS_TOKEN: 'secret-meta-token' };
const zernioEnv = { ZERNIO_API_KEY: 'test-api-key', ZERNIO_WHATSAPP_ACCOUNT_ID: 'acc_123' };

const META_URL = 'https://graph.facebook.com/v21.0/1234567890/messages';
const ZERNIO_URL = 'https://zernio.com/api/v1/inbox/conversations';

const reply = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

describe('WhatsApp provider order: Meta first, Zernio as backup', () => {
  const token = generateToken('meta-user');
  let fetchSpy: jest.SpyInstance;
  const quiet = [jest.spyOn(console, 'error'), jest.spyOn(console, 'warn')];

  beforeAll(() => quiet.forEach((spy) => spy.mockImplementation(() => undefined)));
  afterAll(() => quiet.forEach((spy) => spy.mockRestore()));

  beforeEach(() => {
    resetMessageBudget();
    mockFindById.mockReset();
    mockFindById.mockResolvedValue({
      phoneNumber: '+15551234567',
      pushTokens: [],
      notificationPreferences: { push: true, sms: false, whatsapp: true, email: false },
    });
  });

  afterEach(() => fetchSpy.mockRestore());

  const mockProviders = (metaOk: boolean, zernioOk: boolean) => {
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (url) =>
      String(url) === META_URL
        ? metaOk
          ? reply(200, { messages: [{ id: 'wamid.meta' }] })
          : reply(500, { error: { message: 'Service unavailable', code: 2 } })
        : zernioOk
          ? reply(200, { success: true, data: { messageId: 'wamid.zernio' } })
          : reply(500, { error: 'Zernio down' })
    );
  };
  const calledUrls = () => fetchSpy.mock.calls.map((c) => String(c[0]));
  const testWhatsApp = (app: Express) =>
    request(app).post('/api/notifications/whatsapp').set('Authorization', `Bearer ${token}`);

  it('uses Meta when it is configured and works, without calling Zernio', async () => {
    mockProviders(true, true);
    const res = await testWhatsApp(loadApp({ ...metaEnv, ...zernioEnv }));
    expect(res.body).toEqual({ success: true, messageId: 'wamid.meta', provider: 'meta' });
    expect(calledUrls()).toEqual([META_URL]);
  });

  it('falls back to Zernio when the Meta send fails', async () => {
    mockProviders(false, true);
    const res = await testWhatsApp(loadApp({ ...metaEnv, ...zernioEnv }));
    expect(res.body).toEqual({ success: true, messageId: 'wamid.zernio', provider: 'zernio' });
    expect(calledUrls()).toEqual([META_URL, ZERNIO_URL]);
  });

  it('uses Zernio alone when Meta is not configured', async () => {
    mockProviders(true, true);
    const res = await testWhatsApp(loadApp(zernioEnv));
    expect(res.body.provider).toBe('zernio');
    expect(calledUrls()).toEqual([ZERNIO_URL]);
  });

  it('works with Meta alone, and reports its error as a 502 when it fails', async () => {
    mockProviders(false, true);
    const res = await testWhatsApp(loadApp(metaEnv));
    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/Meta error: Service unavailable/);
    expect(calledUrls()).toEqual([META_URL]);
  });

  it('reports both errors when Meta and Zernio both fail', async () => {
    mockProviders(false, false);
    const res = await testWhatsApp(loadApp({ ...metaEnv, ...zernioEnv }));
    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/Meta error: Service unavailable.*Backup \(Zernio\) also failed: Zernio error: Zernio down/);
  });

  it('counts a Meta failure plus Zernio fallback as one message, and says which provider sent an alert', async () => {
    mockProviders(false, true);
    const app = loadApp({ ...metaEnv, ...zernioEnv });

    const res = await request(app).post('/api/notifications/weather-alert')
      .set('Authorization', `Bearer ${token}`)
      .send({ alert: { type: 'storm', severity: 'critical', message: 'Storm ahead' } });

    expect(res.body.results.whatsapp).toEqual({ success: true, messageId: 'wamid.zernio', provider: 'zernio' });
    // 4 more fit in the 5-per-hour budget, so the fallback used only one
    for (let i = 0; i < 4; i++) expect((await testWhatsApp(app)).status).toBe(200);
    expect((await testWhatsApp(app)).status).toBe(429);
  });
});
