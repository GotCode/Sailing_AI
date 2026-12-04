// WhatsApp notifications through Meta's WhatsApp Cloud API (graph.facebook.com).
//
// Weather alerts are business-initiated: WhatsApp only delivers those outside the
// 24-hour customer service window when they use a pre-approved message template.
// So every message here is a template message. The template (default name
// `weather_alert`) must be created and approved in WhatsApp Manager first, with a
// body that has two variables, e.g.:
//   "Weather alert ({{1}}): {{2}}"
// See "WhatsApp notifications" in DEPLOYMENT.md.

export interface WhatsAppConfig {
  accessToken: string;
  phoneNumberId: string;
  templateName: string;
  templateLanguage: string;
  apiVersion: string;
}

export const DEFAULT_TEMPLATE_NAME = 'weather_alert';
export const DEFAULT_TEMPLATE_LANGUAGE = 'en_US';
export const DEFAULT_API_VERSION = 'v23.0';
/** Longest value sent for one template variable. */
export const MAX_PARAMETER_LENGTH = 900;
const REQUEST_TIMEOUT_MS = 10_000;

/** E.164 phone number: "+", country code, number; 8 to 15 digits in all. */
export const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

/**
 * WhatsApp is optional. Returns its settings only when they look usable;
 * otherwise `config` is null and WhatsApp stays off. `warning` explains why when
 * some settings are present but unusable, so the server starts instead of failing.
 */
export function getWhatsAppConfig(
  env: Record<string, string | undefined> = process.env
): { config: WhatsAppConfig | null; warning: string | null } {
  const accessToken = env.WHATSAPP_ACCESS_TOKEN?.trim() ?? '';
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? '';

  if (!accessToken && !phoneNumberId) {
    return { config: null, warning: null };
  }

  const templateName = env.WHATSAPP_TEMPLATE_NAME?.trim() || DEFAULT_TEMPLATE_NAME;
  const templateLanguage = env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || DEFAULT_TEMPLATE_LANGUAGE;
  const apiVersion = env.WHATSAPP_API_VERSION?.trim() || DEFAULT_API_VERSION;

  const problems: string[] = [];
  if (!accessToken || accessToken.startsWith('your-')) {
    problems.push('WHATSAPP_ACCESS_TOKEN is not set');
  }
  if (!/^\d+$/.test(phoneNumberId)) {
    problems.push('WHATSAPP_PHONE_NUMBER_ID must be the numeric Phone number ID from WhatsApp Manager');
  }
  if (!/^[a-z0-9_]+$/.test(templateName)) {
    problems.push('WHATSAPP_TEMPLATE_NAME may contain only lowercase letters, digits and underscores');
  }
  if (!/^v\d+\.\d+$/.test(apiVersion)) {
    problems.push('WHATSAPP_API_VERSION must look like v23.0');
  }

  if (problems.length > 0) {
    return {
      config: null,
      warning:
        `WhatsApp disabled: ${problems.join('; ')}. ` +
        'Set real values in backend/.env, or remove the WHATSAPP_* lines to turn WhatsApp off.',
    };
  }
  return {
    config: { accessToken, phoneNumberId, templateName, templateLanguage, apiVersion },
    warning: null,
  };
}

/**
 * Makes a value acceptable as a template variable: WhatsApp rejects variables
 * with line breaks, tabs or more than 4 consecutive spaces, and empty values.
 */
export function toTemplateParameter(value: unknown): string {
  const text = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  const clipped = text.length > MAX_PARAMETER_LENGTH
    ? `${text.slice(0, MAX_PARAMETER_LENGTH - 1).trimEnd()}…`
    : text;
  return clipped || '-';
}

/** Error from the WhatsApp API, with Meta's own message when it sent one. */
export class WhatsAppError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: number) {
    super(message);
    this.name = 'WhatsAppError';
  }
}

/**
 * Sends the configured template to `to` (E.164) with the given body variables
 * and returns the WhatsApp message id.
 */
export async function sendWhatsAppTemplate(
  config: WhatsAppConfig,
  to: string,
  bodyParameters: unknown[],
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  if (!E164_PATTERN.test(to)) {
    throw new WhatsAppError('Recipient number is not in E.164 format');
  }

  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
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
          parameters: bodyParameters.map((value) => ({
            type: 'text',
            text: toTemplateParameter(value),
          })),
        },
      ],
    },
  };

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new WhatsAppError(`WhatsApp API unreachable: ${(error as Error).message}`);
  }

  const data: any = await response.json().catch(() => null);
  if (!response.ok) {
    const apiError = data?.error;
    const details = apiError?.error_data?.details;
    const message = [apiError?.message, details].filter(Boolean).join(': ') ||
      `HTTP ${response.status}`;
    throw new WhatsAppError(`WhatsApp API error: ${message}`, response.status, apiError?.code);
  }

  const messageId = data?.messages?.[0]?.id;
  if (typeof messageId !== 'string') {
    throw new WhatsAppError('WhatsApp API sent an unexpected reply (no message id)');
  }
  return messageId;
}
