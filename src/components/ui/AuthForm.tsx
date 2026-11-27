"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, FormMessage, TextInput } from "@/components/ui/Form";
import type { FormState } from "@/app/auth/actions";

export type AuthField = { name: string; label: string; type?: string; placeholder?: string; hint?: string; autoComplete?: string; required?: boolean; defaultValue?: string };

/** One reusable client form for every server action (login, register, reset, workspace…). */
export function AuthForm({ action, fields, submit, hidden }: {
  action: (s: FormState, fd: FormData) => Promise<FormState>;
  fields: AuthField[]; submit: string; hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-5">
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.map((f) => (
        <Field key={f.name} label={f.label} hint={f.hint}>
          <TextInput name={f.name} type={f.type ?? "text"} placeholder={f.placeholder} autoComplete={f.autoComplete}
                     required={f.required ?? true} defaultValue={f.defaultValue} />
        </Field>
      ))}
      {state?.error && <FormMessage kind="error">{state.error}</FormMessage>}
      {state?.success && <FormMessage kind="success">{state.success}</FormMessage>}
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Please wait…" : submit}</Button>
    </form>
  );
}
