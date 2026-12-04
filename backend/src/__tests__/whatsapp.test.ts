import request from 'supertest';
import type { Express } from 'express';
import {
  getWhatsAppConfig,
  sendWhatsAppTemplate,
  toTemplateParameter,
  WhatsAppError,
  MAX_PARAMETER_LENGTH,
  WhatsAppConfig,
} from '../services/whatsapp';
import { generateToken } from '../middleware/auth';
import { resetMessageBudget } from '../utils/messageBudget';

const validEnv = {
  WHATSAPP_ACCESS_TOKEN: 'test-access-token',
  WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
};

const config: WhatsAppConfig = {
  accessToken: 'test-access-token',
  phoneNumberId: '123456789012345',
  templateName: 'weather_alert',
  templateLanguage: 'en_US',
  apiVersion: 'v23.0',
};

/** A fetch stand-in that records the request and answers with `status` and `body`. */
function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: any }[] = [];
  const impl = (async (url: string, init: any) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    };
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('WhatsApp configuration', () => {
  it('leaves WhatsApp off without a warning when nothing is set', () => {
    expect(getWhatsAppConfig({})).toEqual({ config: null, warning: null });
  });

  it('accepts valid settings and fills in the defaults', () => {
    expect(getWhatsAppConfig(validEnv)).toEqual({ config, warning: null });
  });

  it('turns WhatsApp off with a warning for placeholder or invalid settings', () => {
    const result = getWhatsAppConfig({
      WHATSAPP_ACCESS_TOKEN: 'your-system-user-access-token',
      WHATSAPP_PHONE_NUMBER_ID: 'your-phone-number-id',
    });
    expect(result.config).toBeNull();
    expect(result.warning).toContain('WhatsApp disabled');
    expect(result.warning).toContain('WHATSAPP_ACCESS_TOKEN');
    expect(result.warning).toContain('WHATSAPP_PHONE_NUMBER_ID');
  });

  it('rejects an invalid template name or API version', () => {
    expect(getWhatsAppConfig({ ...validEnv, WHATSAPP_TEMPLATE_NAME: 'Weather Alert' }).warning)
      .toContain('WHATSAPP_TEMPLATE_NAME');
    expect(getWhatsAppConfig({ ...validEnv, WHATSAPP_API_VERSION: '23' }).warning)
      .toContain('WHATSAPP_API_VERSION');
  });
});

describe('template parameters', () => {
  it('removes line breaks, tabs and runs of spaces, which WhatsApp rejects', () => {
    expect(toTemplateParameter('Gale\nwarning\tahead     now ')).toBe('Gale warning ahead now');
  });

  it('never sends an empty value', () => {
    expect(toTemplateParameter('  ')).toBe('-');
    expect(toTemplateParameter(undefined)).toBe('-');
  });

  it('clips long values', () => {
    const value = toTemplateParameter('x'.repeat(MAX_PARAMETER_LENGTH + 50));
    expect(value.length).toBe(MAX_PARAMETER_LENGTH);
    expect(value.endsWith('…')).toBe(true);
  });
});

describe('sending a template message', () => {
  it('posts the template to the Cloud API and returns the message id', async () => {
    const { impl, calls } = fakeFetch(200, { messages: [{ id: 'wamid.TEST' }] });

    const id = await sendWhatsAppTemplate(config, '+15551234567', ['CRITICAL storm', 'Seek shelter'], impl);

    expect(id).toBe('wamid.TEST');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://graph.facebook.com/v23.0/123456789012345/messages');
    expect(calls[0].init.headers.Authorization).toBe('Bearer test-access-token');
    expect(JSON.parse(calls[0].init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '15551234567',
      type: 'template',
      template: {
        name: 'weather_alert',
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'CRITICAL storm' },
              { type: 'text', text: 'Seek shelter' },
            ],
          },
        ],
      },
    });
  });

  it("reports Meta's error message", async () => {
    const { impl } = fakeFetch(400, {
      error: { message: 'Template name does not exist in the translation', code: 132001 },
    });

    await expect(sendWhatsAppTemplate(config, '+15551234567', ['a', 'b'], impl)).rejects.toMatchObject({
      name: 'WhatsAppError',
      status: 400,
      code: 132001,
      message: 'WhatsApp API error: Template name does not exist in the translation',
    });
  });

  it('refuses a recipient that is not in E.164 format, without calling the API', async () => {
    const { impl, calls } = fakeFetch(200, {});
    await expect(sendWhatsAppTemplate(config, '5551234567', ['a'], impl)).rejects.toBeInstanceOf(WhatsAppError);
    expect(calls).toHaveLength(0);
  });
});

// Route tests: the User model is mocked so no MongoDB is needed.
const mockFindById = jest.fn();
jest.mock('../models/User', () => ({
  __esModule: true,
  default: { findById: (...args: unknown[]) => mockFindById(...args) },
}));

/** Loads the app with the given WhatsApp settings (read when the routes load). */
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

describe('WhatsApp routes', () => {
  const token = generateToken('whatsapp-user');
  let fetchSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    resetMessageBudget();
    mockFindById.mockReset();
    fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ messages: [{ id: 'wamid.ROUTE' }] }),
    } as Response);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('answers 503 when WhatsApp is not configured', async () => {
    const res = await request(loadApp({})).post('/api/notifications/whatsapp')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(503);
    expect(res.body.error).toContain('not configured');
  });

  it('sends a test message to the saved number', async () => {
    mockFindById.mockResolvedValue({
      phoneNumber: '+15551234567',
      notificationPreferences: { push: true, whatsapp: true, email: false },
    });

    const res = await request(loadApp(validEnv)).post('/api/notifications/whatsapp')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, messageId: 'wamid.ROUTE' });
    expect(JSON.parse(fetchSpy.mock.calls[0][1].body).to).toBe('15551234567');
  });

  it('sends a critical weather alert on WhatsApp, with clean template values', async () => {
    mockFindById.mockResolvedValue({
      phoneNumber: '+15551234567',
      pushTokens: [],
      notificationPreferences: { push: true, whatsapp: true, email: false },
    });

    const res = await request(loadApp(validEnv)).post('/api/notifications/weather-alert')
      .set('Authorization', `Bearer ${token}`)
      .send({
        alert: { type: 'storm', severity: 'critical', message: 'Storm ahead\n50 kn', recommendation: 'Reef now' },
        channels: { push: true, whatsapp: true },
      });

    expect(res.status).toBe(200);
    expect(res.body.results.whatsapp).toEqual({ success: true, messageId: 'wamid.ROUTE' });
    const params = JSON.parse(fetchSpy.mock.calls[0][1].body).template.components[0].parameters;
    expect(params.map((p: { text: string }) => p.text)).toEqual(['CRITICAL storm', 'Storm ahead 50 kn Reef now']);
  });

  it('does not send WhatsApp for a non-critical alert', async () => {
    mockFindById.mockResolvedValue({
      phoneNumber: '+15551234567',
      pushTokens: [],
      notificationPreferences: { push: true, whatsapp: true, email: false },
    });

    const res = await request(loadApp(validEnv)).post('/api/notifications/weather-alert')
      .set('Authorization', `Bearer ${token}`)
      .send({ alert: { type: 'high_wind', severity: 'high', message: 'Wind 30 kn' } });

    expect(res.status).toBe(200);
    expect(res.body.results.whatsapp).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("passes Meta's error back to the app as a 502", async () => {
    mockFindById.mockResolvedValue({
      phoneNumber: '+15551234567',
      notificationPreferences: { push: true, whatsapp: true, email: false },
    });
    fetchSpy.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'Template name does not exist in the translation', code: 132001 } }),
    } as Response);

    const res = await request(loadApp(validEnv)).post('/api/notifications/whatsapp')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(502);
    expect(res.body.error).toContain('Template name does not exist');
  });
});

describe('saving the WhatsApp number on the profile', () => {
  const token = generateToken('profile-user');

  function userDoc(fields: Record<string, unknown> = {}) {
    return {
      _id: 'profile-user',
      email: 'sailor@example.com',
      name: 'Sailor',
      phoneNumber: undefined as string | undefined,
      notificationPreferences: { push: true, whatsapp: false, email: true },
      weatherMonitoringConfig: {},
      save: jest.fn().mockResolvedValue(undefined),
      ...fields,
    };
  }

  beforeEach(() => mockFindById.mockReset());

  it('rejects a number without + and country code', async () => {
    const res = await request(loadApp({})).put('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '555 1234', notificationPreferences: { whatsapp: true } });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('+ and country code');
  });

  it('saves the number and turns WhatsApp on, keeping the other channels', async () => {
    const user = userDoc();
    mockFindById.mockResolvedValue(user);

    const res = await request(loadApp({})).put('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ phoneNumber: '+1 (555) 123-4567', notificationPreferences: { whatsapp: true } });

    expect(res.status).toBe(200);
    expect(user.phoneNumber).toBe('+15551234567');
    expect(user.notificationPreferences).toEqual({ push: true, whatsapp: true, email: true });
    expect(user.save).toHaveBeenCalled();
  });

  it('refuses to turn WhatsApp on without a number', async () => {
    const user = userDoc();
    mockFindById.mockResolvedValue(user);

    const res = await request(loadApp({})).put('/api/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ notificationPreferences: { whatsapp: true } });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Add a WhatsApp number');
    expect(user.save).not.toHaveBeenCalled();
  });
});
