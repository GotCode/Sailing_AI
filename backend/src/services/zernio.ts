// SMS and WhatsApp notifications through Zernio (zernio.com), one API for both.
//
// - SMS: POST /v1/sms/messages { from, to, text } from one of your Zernio
//   SMS-enabled numbers. US numbers need an approved carrier registration.
// - WhatsApp: POST /v1/inbox/conversations with an approved message template.
//   WhatsApp only delivers business-initiated messages (outside the 24-hour
//   customer service window) as approved templates, so every WhatsApp message
//   here is one. The template (default name `weather_alert`) needs a body with
//   two variables, e.g. "Weather alert ({{1}}): {{2}}".
//
// Request and response shapes follow Zernio's OpenAPI spec (@zernio/node SDK).
// See "Part 5: SMS and WhatsApp alerts (Zernio)" in DEPLOYMENT.md.

export type MessagingChannel = 'sms' | 'whatsapp';

export interface ZernioConfig {
  apiKey: string;
  baseUrl: string;
  /** Set when SMS is configured: the Zernio SMS number to send from (E.164). */
  sms: { from: string } | null;
  /** Set when WhatsApp is configured. */
  whatsapp: { accountId: string; templateName: string; templateLanguage: string } | null;
}

export const DEFAULT_BASE_URL = 'https://zernio.com/api';
export const DEFAULT_TEMPLATE_NAME = 'weather_alert';
export const DEFAULT_TEMPLATE_LANGUAGE = 'en_US';
/** Longest SMS text sent: 4 segments, to keep alerts short and cheap (Zernio allows 1530). */
export const MAX_SMS_LENGTH = 612;
/** Longest value sent for one WhatsApp template variable. */
export const MAX_PARAMETER_LENGTH = 900;
const REQUEST_TIMEOUT_MS = 10_000;

/** E.164 phone number: "+", country code, number; 8 to 15 digits in all. */
export const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

/**
 * Messaging is optional. Returns the Zernio settings when at least one channel
 * is usable, otherwise `config` is null. `warnings` explain settings that are
 * present but unusable, so the server starts (with that channel off) instead of
 * failing.
 */
export function getZernioConfig(
  env: Record<string, string | undefined> = process.env
): { config: ZernioConfig | null; warnings: string[] } {
  const apiKey = env.ZERNIO_API_KEY?.trim() ?? '';
  const smsFrom = env.ZERNIO_SMS_FROM?.replace(/[\s()-]/g, '') ?? '';
  const accountId = env.ZERNIO_WHATSAPP_ACCOUNT_ID?.trim() ?? '';
  const templateName = env.ZERNIO_WHATSAPP_TEMPLATE?.trim() || DEFAULT_TEMPLATE_NAME;
  const templateLanguage = env.ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE?.trim() || DEFAULT_TEMPLATE_LANGUAGE;
  const baseUrl = (env.ZERNIO_API_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');

  if (!apiKey && !smsFrom && !accountId) {
    return { config: null, warnings: [] };
  }

  const warnings: string[] = [];
  const fix = 'Set real values in backend/.env, or remove the ZERNIO_* lines to turn messaging off.';

  if (!apiKey || apiKey.startsWith('your-')) {
    warnings.push(`SMS and WhatsApp disabled: ZERNIO_API_KEY is not set. ${fix}`);
    return { config: null, warnings };
  }
  if (!/^https:\/\//.test(baseUrl)) {
    warnings.push(`SMS and WhatsApp disabled: ZERNIO_API_URL must start with https://. ${fix}`);
    return { config: null, warnings };
  }

  let sms: ZernioConfig['sms'] = null;
  if (smsFrom) {
    if (E164_PATTERN.test(smsFrom)) {
      sms = { from: smsFrom };
    } else {
      warnings.push(`SMS disabled: ZERNIO_SMS_FROM must be your Zernio SMS number in E.164 format, e.g. +15551234567. ${fix}`);
    }
  }

  let whatsapp: ZernioConfig['whatsapp'] = null;
  if (accountId) {
    if (accountId.startsWith('your-')) {
      warnings.push(`WhatsApp disabled: ZERNIO_WHATSAPP_ACCOUNT_ID is not set. ${fix}`);
    } else if (!/^[a-z0-9_]+$/.test(templateName)) {
      warnings.push(`WhatsApp disabled: ZERNIO_WHATSAPP_TEMPLATE may contain only lowercase letters, digits and underscores. ${fix}`);
    } else {
      whatsapp = { accountId, templateName, templateLanguage };
    }
  }

  if (!sms && !whatsapp) {
    if (warnings.length === 0) {
      warnings.push(`SMS and WhatsApp disabled: set ZERNIO_SMS_FROM and/or ZERNIO_WHATSAPP_ACCOUNT_ID. ${fix}`);
    }
    return { config: null, warnings };
  }
  return { config: { apiKey, baseUrl, sms, whatsapp }, warnings };
}

/** Collapses line breaks, tabs and runs of spaces into single spaces and trims. */
function singleLine(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Makes a value acceptable as a WhatsApp template variable: WhatsApp rejects
 * variables with line breaks, tabs or more than 4 consecutive spaces, and
 * empty values.
 */
export function toTemplateParameter(value: unknown): string {
  return clip(singleLine(value), MAX_PARAMETER_LENGTH) || '-';
}

/** Error from the Zernio API, with Zernio's own message and code when it sent them. */
export class ZernioError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) {
    super(message);
    this.name = 'ZernioError';
  }
}

async function post(
  config: ZernioConfig,
  path: string,
  body: unknown,
  fetchImpl: typeof fetch
): Promise<any> {
  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new ZernioError(`Zernio unreachable: ${(error as Error).message}`);
  }

  const data: any = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.error === 'string' && data.error ? data.error : `HTTP ${response.status}`;
    throw new ZernioError(`Zernio error: ${message}`, response.status, data?.code);
  }
  return data;
}

function checkRecipient(to: string) {
  if (!E164_PATTERN.test(to)) {
    throw new ZernioError('Recipient number is not in E.164 format');
  }
}

/** Sends an SMS to `to` (E.164) and returns Zernio's message id. */
export async function sendSms(
  config: ZernioConfig,
  to: string,
  text: string,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  if (!config.sms) {
    throw new ZernioError('SMS is not configured');
  }
  checkRecipient(to);
  const data = await post(
    config,
    '/v1/sms/messages',
    { from: config.sms.from, to, text: clip(String(text).trim(), MAX_SMS_LENGTH) },
    fetchImpl
  );
  if (typeof data?.id !== 'string') {
    throw new ZernioError('Zernio sent an unexpected reply (no message id)');
  }
  return data.id;
}

/**
 * Sends the configured WhatsApp template to `to` (E.164) with the given body
 * variables and returns the message id.
 */
export async function sendWhatsAppTemplate(
  config: ZernioConfig,
  to: string,
  templateParams: unknown[],
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  if (!config.whatsapp) {
    throw new ZernioError('WhatsApp is not configured');
  }
  checkRecipient(to);
  const data = await post(
    config,
    '/v1/inbox/conversations',
    {
      accountId: config.whatsapp.accountId,
      participantId: to.slice(1), // digits with country code, without "+"
      templateName: config.whatsapp.templateName,
      templateLanguage: config.whatsapp.templateLanguage,
      templateParams: templateParams.map(toTemplateParameter),
    },
    fetchImpl
  );
  const messageId = data?.data?.messageId;
  if (typeof messageId !== 'string') {
    throw new ZernioError('Zernio sent an unexpected reply (no message id)');
  }
  return messageId;
}

/** Alert text for SMS (plain text) and WhatsApp (the two template variables). */
export function alertContent(alertType: string, message: string, recommendation?: string) {
  const heading = `CRITICAL ${singleLine(alertType)}`;
  const details = [message, recommendation].map(singleLine).filter(Boolean).join(' ');
  return {
    smsText: `Lagoon 440 weather alert (${heading}): ${details}`,
    templateParams: [heading, details],
  };
}
