import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type VerifiedAuthenticationResponse,
  type VerifiedRegistrationResponse,
} from "@simplewebauthn/server";
import type { PasskeyDto } from "@muse/shared";
import { AppError } from "../errors.js";
import { parseTransports, type PasskeyRow } from "./passkey-challenges.js";

const PASSKEY_RP_NAME = "Muse Local";
const PASSKEY_USER_ID = "muse-local-owner-1";

export function createRegistrationChallengeOptions(
  rpID: string,
  existing: readonly PasskeyDto[],
) {
  return generateRegistrationOptions({
    rpName: PASSKEY_RP_NAME,
    rpID,
    userName: "owner",
    userDisplayName: "Owner",
    userID: new TextEncoder().encode(PASSKEY_USER_ID),
    attestationType: "none",
    excludeCredentials: existing.map((passkey) => ({
      id: passkey.id,
      transports: passkey.transports,
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification: "preferred",
    },
  });
}

export async function verifyPasskeyRegistrationPayload(input: {
  response: RegistrationResponseJSON;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRPID: string;
}): Promise<
  NonNullable<
    Extract<VerifiedRegistrationResponse, { verified: true }>["registrationInfo"]
  >
> {
  let verification: VerifiedRegistrationResponse;
  try {
    verification = await verifyRegistrationResponse({
      response: input.response,
      expectedChallenge: input.expectedChallenge,
      expectedOrigin: input.expectedOrigin,
      expectedRPID: input.expectedRPID,
      requireUserPresence: true,
      requireUserVerification: false,
    });
  } catch (error) {
    throw new AppError(
      400,
      "PASSKEY_VERIFICATION_FAILED",
      error instanceof Error
        ? `Passkey registration could not be verified: ${error.message}`
        : "Passkey registration could not be verified",
    );
  }
  if (!verification.verified || !verification.registrationInfo) {
    throw new AppError(
      400,
      "PASSKEY_VERIFICATION_FAILED",
      "Passkey registration could not be verified",
    );
  }
  return verification.registrationInfo;
}

export function createAuthenticationChallengeOptions(
  rpID: string,
  existing: readonly PasskeyDto[],
) {
  return generateAuthenticationOptions({
    rpID,
    allowCredentials: existing.map((passkey) => ({
      id: passkey.id,
      transports: passkey.transports,
    })),
    userVerification: "preferred",
  });
}

export async function verifyPasskeyAuthenticationPayload(input: {
  response: AuthenticationResponseJSON;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRPID: string;
  row: PasskeyRow;
}): Promise<VerifiedAuthenticationResponse["authenticationInfo"]> {
  let verification: VerifiedAuthenticationResponse;
  try {
    verification = await verifyAuthenticationResponse({
      response: input.response,
      expectedChallenge: input.expectedChallenge,
      expectedOrigin: input.expectedOrigin,
      expectedRPID: input.expectedRPID,
      credential: {
        id: input.row.id,
        publicKey: new Uint8Array(Buffer.from(input.row.publicKey, "base64url")),
        counter: input.row.counter,
        transports: parseTransports(input.row.transports),
      },
      requireUserVerification: false,
    });
  } catch (error) {
    throw new AppError(
      401,
      "PASSKEY_AUTH_FAILED",
      error instanceof Error
        ? `Passkey login could not be verified: ${error.message}`
        : "Passkey login could not be verified",
    );
  }
  if (!verification.verified) {
    throw new AppError(
      401,
      "PASSKEY_AUTH_FAILED",
      "Passkey login could not be verified",
    );
  }
  return verification.authenticationInfo;
}
