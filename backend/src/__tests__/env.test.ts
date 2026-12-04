import { findConfigProblems, getTwilioConfig, EXAMPLE_JWT_SECRET } from '../config/env';

describe('startup configuration check', () => {
  it('accepts a configuration with JWT_SECRET set', () => {
    expect(findConfigProblems({ JWT_SECRET: 'a-real-secret' })).toEqual([]);
  });

  it('reports a missing JWT_SECRET', () => {
    const problems = findConfigProblems({});
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('JWT_SECRET is not set');
  });

  it('reports a blank JWT_SECRET', () => {
    expect(findConfigProblems({ JWT_SECRET: '   ' })[0]).toContain('JWT_SECRET is not set');
  });

  it('rejects the .env.example secret in production only', () => {
    expect(findConfigProblems({ NODE_ENV: 'production', JWT_SECRET: EXAMPLE_JWT_SECRET })[0])
      .toContain('example value');
    expect(findConfigProblems({ NODE_ENV: 'development', JWT_SECRET: EXAMPLE_JWT_SECRET }))
      .toEqual([]);
  });
});

describe('Twilio (SMS) configuration', () => {
  const valid = {
    TWILIO_ACCOUNT_SID: 'AC-test-account-sid',
    TWILIO_AUTH_TOKEN: 'real-token',
    TWILIO_PHONE_NUMBER: '+15551234567',
  };

  it('leaves SMS off without a warning when nothing is set', () => {
    expect(getTwilioConfig({})).toEqual({ config: null, warning: null });
  });

  it('accepts valid settings', () => {
    expect(getTwilioConfig(valid)).toEqual({
      config: { accountSid: valid.TWILIO_ACCOUNT_SID, authToken: 'real-token', phoneNumber: '+15551234567' },
      warning: null,
    });
  });

  it('turns SMS off with a warning for the .env.example placeholders', () => {
    const result = getTwilioConfig({
      TWILIO_ACCOUNT_SID: 'your-twilio-account-sid',
      TWILIO_AUTH_TOKEN: 'your-twilio-auth-token',
      TWILIO_PHONE_NUMBER: '+1234567890',
    });
    expect(result.config).toBeNull();
    expect(result.warning).toContain('SMS disabled');
    expect(result.warning).toContain('TWILIO_ACCOUNT_SID');
    expect(result.warning).toContain('TWILIO_AUTH_TOKEN');
  });

  it('rejects a phone number that is not E.164', () => {
    const result = getTwilioConfig({ ...valid, TWILIO_PHONE_NUMBER: '555-1234' });
    expect(result.config).toBeNull();
    expect(result.warning).toContain('E.164');
  });
});
