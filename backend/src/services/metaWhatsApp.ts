// WhatsApp alerts through Meta's official WhatsApp Cloud API: the primary
// WhatsApp channel. Zernio (services/zernio.ts) stays configured as the
// secondary channel and is used when Meta is not set up or a send fails.
//
// Modelled on the Cloud API client of the open-source wacrm project
// (github.com/ArnasDon/wacrm, MIT): one POST to
// graph.facebook.com/{version}/{phoneNumberId}/messages with a bearer token,
// recipients as digits only, and Meta's error envelope kept (code, fbtrace_id)
// so a failure can be diagnosed without ever logging the token.
//
// WhatsApp delivers business-initiated messages only as approved templates, so
// every message here is one. It uses the same template as Zernio (default
// `weather_alert`, two body variables), so a template approved once on the
// WhatsApp Business Account serves both channels.
// See "Part 5: SMS and WhatsApp alerts" in DEPLOYMENT.md.

import { E164_PATTERN, toTemplateParameter } from './zernio';

export const META_API_VERSION = 'v21.0';
export const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`;
export const DEFAULT_META_TEMPLATE_NAME = 'weather_alert';
export const DEFAULT_META_TEMPLATE_LANGUAGE = 'en_US';
const REQUEST_TIMEOUT_MS = 10_000;

export interface MetaWhatsAppConfig {
  phoneNumberId: string;
  accessToken: string;
  templateName: string;
  templateLanguage: string;
}

/**
 * Meta WhatsApp is optional. Returns the settings when usable, otherwise
 * `config` is null; `warnings` explain settings that are present but unusable,
 * so the server starts (with Meta off, Zernio still used) instead of failing.
 */
export function getMetaWhatsAppConfig(
  env: Record<string, string | undefined> = process.env
): { config: MetaWhatsAppConfig | null; warnings: string[] } {
  const phoneNumberId = env.META_WHATSAPP_PHONE_NUMBER_ID?.trim() ?? '';
  const accessToken = env.META_WHATSAPP_ACCESS_TOKEN?.trim() ?? '';
  const templateName = env.META_WHATSAPP_TEMPLATE?.trim() || DEFAULT_META_TEMPLATE_NAME;
  const templateLanguage = env.META_WHATSAPP_TEMPLATE_LANGUAGE?.trim() || DEFAULT_META_TEMPLATE_LANGUAGE;

  if (!phoneNumberId && !accessToken) {
    return { config: null, warnings: [] };
  }

  const fix = 'Set real values in backend/.env, or remove the META_WHATSAPP_* lines to turn Meta WhatsApp off.';
  if (!accessToken || accessToken.startsWith('your-')) {
    return { config: null, warnings: [`Meta WhatsApp disabled: META_WHATSAPP_ACCESS_TOKEN is not set. ${fix}`] };
  }
  if (!/^\d+$/.test(phoneNumberId)) {
    return {
      config: null,
      warnings: [`Meta WhatsApp disabled: META_WHATSAPP_PHONE_NUMBER_ID must be the numeric Phone Number ID from Meta. ${fix}`],
    };
  }
  if (!/^[a-z0-9_]+$/.test(templateName)) {
    return {
      config: null,
      warnings: [`Meta WhatsApp disabled: META_WHATSAPP_TEMPLATE may contain only lowercase letters, digits and underscores. ${fix}`],
    };
  }
  return { config: { phoneNumberId, accessToken, templateName, templateLanguage }, warnings: [] };
}

/** Error from Meta's Cloud API, with Meta's code and fbtrace_id when it sent them. */
export class MetaWhatsAppError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: number,
    readonly fbtraceId?: string
  ) {
    super(message);
    this.name = 'MetaWhatsAppError';
  }
}

/**
 * Sends the configured template to `to` (E.164) with the given body variables
 * and returns Meta's message id (wamid...).
 */
export async function sendMetaWhatsAppTemplate(
  config: MetaWhatsAppConfig,
  to: string,
  templateParams: unknown[],
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  if (!E164_PATTERN.test(to)) {
    throw new MetaWhatsAppError('Recipient number is not in E.164 format');
  }

  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: to.slice(1), // digits with country code, without "+"
    type: 'template',
    template: {
      name: config.templateName,
      language: { code: config.templateLanguage },
      components: [
        {
          type: 'body',
          parameters: templateParams.map((value) => ({ type: 'text', text: toTemplateParameter(value) })),
        },
      ],
    },
  };

  let response: Response;
  try {
    response = await fetchImpl(`${META_API_BASE}/${config.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new MetaWhatsAppError(`Meta WhatsApp unreachable: ${(error as Error).message}`);
  }

  const data: any = await response.json().catch(() => null);
  if (!response.ok) {
    const err = data?.error;
    let message = typeof err?.message === 'string' && err.message ? err.message : `HTTP ${response.status}`;
    if (typeof err?.error_data?.details === 'string') message += ` (${err.error_data.details})`;
    const code = typeof err?.code === 'number' ? err.code : undefined;
    const fbtraceId = typeof err?.fbtrace_id === 'string' ? err.fbtrace_id : undefined;
    const ref = [code !== undefined && `code ${code}`, fbtraceId && `fbtrace_id ${fbtraceId}`]
      .filter(Boolean)
      .join(', ');
    throw new MetaWhatsAppError(`Meta error: ${message}${ref ? ` [${ref}]` : ''}`, response.status, code, fbtraceId);
  }

  const messageId = data?.messages?.[0]?.id;
  if (typeof messageId !== 'string') {
    throw new MetaWhatsAppError('Meta sent an unexpected reply (no message id)');
  }
  return messageId;
}
