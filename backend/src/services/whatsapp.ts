/**
 * WhatsApp messaging through Meta's official WhatsApp Cloud API.
 *
 * Modelled on the Cloud API client of the open-source wacrm project
 * (github.com/ArnasDon/wacrm, MIT): one POST to
 * `graph.facebook.com/{version}/{phoneNumberId}/messages`, a bearer token,
 * phone numbers sent as digits only, and Meta's error envelope kept so a
 * failure can be diagnosed (code, fbtrace_id) without logging the token.
 *
 * Meta's delivery rules decide which kind of message can be sent:
 *  - A **template** (pre-approved in WhatsApp Manager) can be sent at any time.
 *    Weather alerts are business-initiated, so set WHATSAPP_TEMPLATE_NAME in
 *    production. The template must have exactly one body variable, {{1}},
 *    which receives the alert text.
 *  - **Free-form text** is delivered only within 24 hours of the user's last
 *    message to the business number. It is used when no template is set
 *    (handy for testing with Meta's test number).
 */

export const META_API_VERSION = 'v21.0';
const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`;
const REQUEST_TIMEOUT_MS = 10_000;

/** Meta allows 4096 characters of text; a template variable is much shorter. */
export const WHATSAPP_MAX_MESSAGE_LENGTH = 1000;

export interface WhatsAppConfig {
  phoneNumberId: string;
  accessToken: string;
  templateName?: string;
  templateLanguage: string;
}

/**
 * Reads the WhatsApp settings. Returns null (service off) unless both the
 * phone number ID and the access token are set.
 */
export function getWhatsAppConfig(
  env: Record<string, string | undefined> = process.env
): WhatsAppConfig | null {
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const accessToken = env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!phoneNumberId || !accessToken) return null;
  return {
    phoneNumberId,
    accessToken,
    templateName: env.WHATSAPP_TEMPLATE_NAME?.trim() || undefined,
    templateLanguage: env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || 'en_US',
  };
}

export function isWhatsAppConfigured(): boolean {
  return getWhatsAppConfig() !== null;
}

/**
 * Normalises a stored phone number into the digits-only international form
 * the Cloud API expects ("+44 7700 900123" -> "447700900123"). Returns null
 * when the result is not a plausible E.164 number (8 to 15 digits, no leading 0).
 */
export function toWhatsAppNumber(phone: string | undefined | null): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  // A leading 00 is the international prefix in many countries
  const digits = trimmed.replace(/^00/, '').replace(/[\s\-().+]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return digits;
}

/** A failed Cloud API call, with Meta's error details kept for diagnosis. */
export class WhatsAppApiError extends Error {
  readonly httpStatus: number;
  readonly code: number | null;
  readonly fbtraceId: string | null;

  constructor(message: string, httpStatus: number, code: number | null, fbtraceId: string | null) {
    super(message);
    this.name = 'WhatsAppApiError';
    this.httpStatus = httpStatus;
    this.code = code;
    this.fbtraceId = fbtraceId;
  }
}

async function readMetaError(response: Response): Promise<WhatsAppApiError> {
  let message = `WhatsApp API error: ${response.status}`;
  let code: number | null = null;
  let fbtraceId: string | null = null;
  try {
    const data: any = await response.json();
    const err = data?.error;
    if (typeof err?.message === 'string') message = err.message;
    if (typeof err?.error_data?.details === 'string') message += ` (${err.error_data.details})`;
    if (typeof err?.code === 'number') code = err.code;
    if (typeof err?.fbtrace_id === 'string') fbtraceId = err.fbtrace_id;
  } catch {
    // Not JSON: keep the generic message
  }
  return new WhatsAppApiError(message, response.status, code, fbtraceId);
}

export interface SendWhatsAppArgs {
  /** Recipient phone number as stored on the user (any common format). */
  to: string;
  /** Message text; becomes the template's {{1}} variable when a template is set. */
  text: string;
}

export interface SendWhatsAppResult {
  messageId: string;
  kind: 'template' | 'text';
}

/**
 * Sends one WhatsApp message. Throws if the service is not configured, the
 * number is invalid, or Meta rejects the message.
 */
export async function sendWhatsAppMessage(
  args: SendWhatsAppArgs,
  config: WhatsAppConfig | null = getWhatsAppConfig()
): Promise<SendWhatsAppResult> {
  if (!config) throw new Error('WhatsApp service not configured');

  const to = toWhatsAppNumber(args.to);
  if (!to) throw new Error('Invalid phone number for WhatsApp');

  const text = args.text.trim().slice(0, WHATSAPP_MAX_MESSAGE_LENGTH);
  if (!text) throw new Error('WhatsApp message is empty');

  const body = config.templateName
    ? {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'template',
        template: {
          name: config.templateName,
          language: { code: config.templateLanguage },
          components: [
            {
              type: 'body',
              // Meta rejects template variables containing newlines, tabs or 4+ spaces
              parameters: [{ type: 'text', text: text.replace(/\s+/g, ' ') }],
            },
          ],
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { body: text, preview_url: false },
      };

  const response = await fetch(`${META_API_BASE}/${encodeURIComponent(config.phoneNumberId)}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.accessToken}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw await readMetaError(response);
  }

  const data: any = await response.json();
  const messageId = data?.messages?.[0]?.id;
  if (typeof messageId !== 'string') {
    throw new WhatsAppApiError('WhatsApp API returned no message id', response.status, null, null);
  }
  return { messageId, kind: config.templateName ? 'template' : 'text' };
}

/** Error text safe to return to the app and to log (never contains the token). */
export function describeWhatsAppError(error: unknown): string {
  if (error instanceof WhatsAppApiError) {
    const parts = [error.message];
    if (error.code !== null) parts.push(`code ${error.code}`);
    if (error.fbtraceId) parts.push(`fbtrace_id ${error.fbtraceId}`);
    return parts.join(', ');
  }
  if (error instanceof Error && error.name === 'TimeoutError') return 'WhatsApp API timed out';
  return error instanceof Error ? error.message : String(error);
}
