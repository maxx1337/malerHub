"use client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/** Browser-Client für Anmeldung und Passkeys (gleiche Herkunft, /api/auth). */
export const authClient = createAuthClient({ plugins: [passkeyClient()] });
