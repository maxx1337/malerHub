"use client";
import { ChevronDown } from "lucide-react";
import { type FormEvent, startTransition, useActionState, useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { type CreateUserState, createUserAction } from "./actions";
import {
  ADD_PERSON_NAME_ID,
  CREATE_USER_ERRORS,
  type CreateUserField,
  type CreateUserFieldErrors,
} from "./create-user-fields";
import { safeAction } from "./safe-action";

// `scroll-mb`: Feld samt Fehlertext bleibt über Bottom-Navigation und Bildschirmtastatur sichtbar.
const control =
  "min-h-12 w-full scroll-mt-24 scroll-mb-32 rounded-lg border border-line-strong bg-surface px-3.5 text-base focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-accent aria-invalid:border-danger";

const FIELD_ORDER: CreateUserField[] = ["displayName", "roleKey", "email"];

function FieldError({ id, children }: { id: string; children: string | undefined }) {
  if (!children) return null;
  return (
    <p id={id} className="text-base font-semibold text-danger">
      {children}
    </p>
  );
}

/** Gleiche Regeln wie auf dem Server, nur früher am Feld. */
function check(form: HTMLFormElement): CreateUserFieldErrors {
  const data = new FormData(form);
  const errors: CreateUserFieldErrors = {};
  if (String(data.get("displayName") ?? "").trim().length < 2)
    errors.displayName = CREATE_USER_ERRORS.displayName;
  if (!data.get("roleKey")) errors.roleKey = CREATE_USER_ERRORS.roleKey;
  const email = form.elements.namedItem("email");
  if (email instanceof HTMLInputElement && !email.validity.valid) errors.email = CREATE_USER_ERRORS.email;
  return errors;
}

function focusFirst(form: HTMLFormElement | null, errors: CreateUserFieldErrors) {
  const name = FIELD_ORDER.find((field) => errors[field]);
  const element = name && form?.elements.namedItem(name);
  if (element instanceof HTMLElement) element.focus();
}

export function CreateUserForm({ roles }: { roles: { key: string; label: string }[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<CreateUserFieldErrors>({});
  const [state, action, pending] = useActionState<CreateUserState | null, FormData>(
    (prev, data) => safeAction(() => createUserAction(prev, data)),
    null,
  );

  // Antwort des Servers: gespeichert leert das Formular, ein Fehler lässt die Eingaben stehen.
  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      form.current?.reset();
      setErrors({});
      return;
    }
    const found = state.fields ?? {};
    setErrors(found);
    focusFirst(form.current, found);
  }, [state]);

  // Selbst absenden statt über `action`: React leert Formulare mit `action` auch nach einem Fehler.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const found = check(e.currentTarget);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirst(e.currentTarget, found);
      return;
    }
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };

  const clear = (field: CreateUserField) =>
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  const hasFieldError = Object.values(errors).some(Boolean);

  return (
    <form
      ref={form}
      action={action}
      onSubmit={submit}
      noValidate
      className="grid grid-cols-1 items-start gap-4 @tablet:grid-cols-2 @desktop:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)_minmax(0,1.65fr)] @desktop:gap-x-5"
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ADD_PERSON_NAME_ID} className="text-base font-semibold">
          Name
        </label>
        <input
          id={ADD_PERSON_NAME_ID}
          name="displayName"
          required
          minLength={2}
          maxLength={100}
          autoComplete="off"
          className={control}
          aria-invalid={errors.displayName ? true : undefined}
          aria-describedby={errors.displayName ? "person-name-fehler" : undefined}
          onChange={() => clear("displayName")}
        />
        <FieldError id="person-name-fehler">{errors.displayName}</FieldError>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="person-rolle" className="text-base font-semibold">
          Rolle
        </label>
        <div className="relative">
          <select
            id="person-rolle"
            name="roleKey"
            defaultValue="worker"
            className={cn(control, "appearance-none pr-11")}
            aria-invalid={errors.roleKey ? true : undefined}
            aria-describedby={errors.roleKey ? "person-rolle-fehler" : undefined}
            onChange={() => clear("roleKey")}
          >
            {roles.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2 text-muted"
          />
        </div>
        <FieldError id="person-rolle-fehler">{errors.roleKey}</FieldError>
      </div>
      <div className="flex flex-col gap-1.5 @tablet:col-span-2 @desktop:col-span-1">
        <label htmlFor="person-email" className="text-base font-semibold">
          E-Mail (freiwillig)
        </label>
        <input
          id="person-email"
          name="email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          className={control}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? "person-email-fehler person-email-hilfe" : "person-email-hilfe"}
          onChange={() => clear("email")}
        />
        <FieldError id="person-email-fehler">{errors.email}</FieldError>
        <p id="person-email-hilfe" className="text-base leading-snug text-muted">
          Nur nötig für die spätere Microsoft-Anmeldung im Büro.
        </p>
      </div>
      {state && !state.ok && !state.fields && !hasFieldError && !pending && (
        <div className="col-span-full text-base">
          <Notice tone="error">{state.message}</Notice>
        </div>
      )}
      {state?.ok && !hasFieldError && !pending && (
        <div className="col-span-full text-base">
          <Notice tone="success">Gespeichert. Jetzt können Sie einen Einladungslink erstellen.</Notice>
        </div>
      )}
      <Button
        type="submit"
        size="compact"
        busy={pending}
        className="col-span-full min-h-14 @tablet:min-h-12 @tablet:w-auto @tablet:justify-self-end"
      >
        {pending ? "Wird gespeichert …" : "Hinzufügen"}
      </Button>
    </form>
  );
}
