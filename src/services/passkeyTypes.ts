// WebAuthn response JSON shapes exchanged between the device and the backend.
export interface PasskeyAttestation {
  id: string;
  rawId: string;
  type: 'public-key';
  clientExtensionResults: Record<string, unknown>;
  authenticatorAttachment?: string;
  response: {
    clientDataJSON: string;
    attestationObject: string;
    transports?: string[];
  };
}

export interface PasskeyAssertion {
  id: string;
  rawId: string;
  type: 'public-key';
  clientExtensionResults: Record<string, unknown>;
  authenticatorAttachment?: string;
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
    userHandle?: string;
  };
}

export interface PasskeySummary {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PasskeyClient {
  isPasskeySupported(): Promise<boolean>;
  createPasskey(options: Record<string, unknown>): Promise<PasskeyAttestation>;
  getPasskey(options: Record<string, unknown>): Promise<PasskeyAssertion>;
}
