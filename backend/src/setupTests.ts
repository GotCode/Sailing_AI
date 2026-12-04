import dotenv from 'dotenv';

dotenv.config({ path: '.env.test' });

// Defence in depth: never let tests reach real SMS/WhatsApp providers (Zernio, Meta)
for (const name of ['ZERNIO_API_KEY', 'ZERNIO_SMS_FROM', 'ZERNIO_WHATSAPP_ACCOUNT_ID', 'ZERNIO_WHATSAPP_TEMPLATE', 'META_WHATSAPP_PHONE_NUMBER_ID', 'META_WHATSAPP_ACCESS_TOKEN', 'META_WHATSAPP_TEMPLATE']) {
  delete process.env[name];
}
delete process.env.SMTP_URL;
delete process.env.SMTP_HOST;
