"use client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/** Browser-Client für Anmeldung und Passkeys (gleiche Herkunft, /api/auth). */
export const authClient = createAuthClient({ plugins: [passkeyClient()] });

/** Browser-Client der Provider-Oberfläche (eigene Instanz unter /api/provider/auth, ADR 0021). */
export const operatorAuthClient = createAuthClient({
  basePath: "/api/provider/auth",
  plugins: [passkeyClient()],
});
