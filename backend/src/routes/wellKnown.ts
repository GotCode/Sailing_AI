/**
 * Domain-association files that let the native iOS / Android apps use passkeys for the
 * Relying Party domain. They must be served over HTTPS from https://<WEBAUTHN_RP_ID>/.well-known/
 * (the bundled nginx proxies /.well-known/ to the API).
 */
import express from 'express';
import { getWebAuthnConfig } from '../config/webauthn';

const router = express.Router();

// iOS: Associated Domains (webcredentials) - https://developer.apple.com/documentation/xcode/supporting-associated-domains
router.get('/apple-app-site-association', (_req, res) => {
  const cfg = getWebAuthnConfig();
  if (!cfg.appleTeamId) return res.status(404).json({ error: 'Not configured' });
  res.json({
    webcredentials: { apps: [`${cfg.appleTeamId}.${cfg.iosBundleId}`] },
  });
});

// Android: Digital Asset Links - get_login_creds lets Credential Manager use this domain's passkeys
router.get('/assetlinks.json', (_req, res) => {
  const cfg = getWebAuthnConfig();
  if (cfg.androidCertFingerprints.length === 0) return res.status(404).json({ error: 'Not configured' });
  res.json([
    {
      relation: ['delegate_permission/common.get_login_creds', 'delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: cfg.androidPackage,
        sha256_cert_fingerprints: cfg.androidCertFingerprints,
      },
    },
  ]);
});

export default router;
