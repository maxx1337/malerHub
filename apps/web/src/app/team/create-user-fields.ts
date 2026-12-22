/** Gemeinsam für Formular (Browser) und Server Action: gleiche Texte an gleichen Feldern. */
export const ADD_PERSON_SECTION_ID = "person-hinzufuegen";
export const ADD_PERSON_NAME_ID = "person-name";

export const CREATE_USER_ERRORS = {
  displayName: "Bitte einen Namen mit mindestens 2 Zeichen eingeben.",
  roleKey: "Bitte eine Rolle auswählen.",
  email: "Bitte eine gültige E-Mail-Adresse eingeben oder das Feld leer lassen.",
} as const;

export type CreateUserField = keyof typeof CREATE_USER_ERRORS;
export type CreateUserFieldErrors = Partial<Record<CreateUserField, string>>;
