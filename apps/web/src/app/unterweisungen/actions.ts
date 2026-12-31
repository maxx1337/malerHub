"use server";
import type { Permission } from "@malerhub/auth";
import type { TenantContext } from "@malerhub/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import type { Result } from "@/lib/result";
import {
  createFromTemplates,
  createTopic,
  deleteTopic,
  discardDraft,
  publishDraft,
  saveDraft,
  setTopicArchived,
  startDraft,
  updateTopic,
} from "@/modules/training/content";
import {
  answerInput,
  assignInput,
  draftInput,
  inquiryInput,
  MODULE_ID,
  type QuizMistake,
  signatureInput,
  talkInput,
  templatesInput,
  topicInput,
} from "@/modules/training/domain";
import {
  answerInquiry,
  askQuestion,
  assign,
  cancelRecord,
  completePackage,
  confirmTalk,
  filePaper,
  signRecord,
  submitQuiz,
  unassign,
  withdrawTalk,
} from "@/modules/training/service";
import { cleanSignature } from "@/modules/training/signature";
import { db } from "@/server/db";
import { triggerTrainingRun } from "@/server/jobs";
import { publishAfterResponse } from "@/server/live";
import { requireModule } from "@/server/modules";
import { permittedContext, requireUser } from "@/server/session";

export type ActionState = Result | null;

const NO_PERMISSION = { ok: false, message: "Dafür haben Sie keine Berechtigung." } as const;
const INVALID = { ok: false, message: "Bitte die Angaben prüfen." } as const;
const done = { ok: true, data: undefined } as const;
const uuid = z.uuid();

/** Erste Meldung der Prüfung, sie ist für die Person am Bildschirm geschrieben. */
const invalid = (error: z.ZodError) => ({ ok: false, message: error.issues[0]?.message ?? "" }) as const;

async function guard(permission: Permission): Promise<TenantContext | null> {
  const ctx = await permittedContext(permission);
  if (ctx) await requireModule(ctx, MODULE_ID);
  return ctx;
}

async function own(): Promise<TenantContext> {
  const { ctx } = await requireUser();
  await requireModule(ctx, MODULE_ID);
  return ctx;
}

function changed(ctx: TenantContext) {
  revalidatePath("/unterweisungen", "layout");
  publishAfterResponse(ctx.tenantId, "training");
}

/** Aktion auf einen Eintrag mit Recht: prüfen, ausführen, Seiten erneuern, Job anstoßen. */
async function onEntry<T>(
  permission: Permission,
  id: string,
  run: (ctx: TenantContext) => Promise<Result<T>>,
): Promise<Result> {
  const ctx = await guard(permission);
  if (!ctx) return NO_PERMISSION;
  if (!uuid.safeParse(id).success) return INVALID;
  const result = await run(ctx);
  if (!result.ok) return result;
  changed(ctx);
  await triggerTrainingRun();
  return done;
}

// --- Themen und Inhalte ---

const topicFrom = (form: FormData) =>
  topicInput.safeParse({
    title: form.get("title"),
    intervalMonths: form.get("intervalMonths"),
    hazardous: form.get("hazardous") === "on",
    talkRequired: form.get("talkRequired") === "on",
    paperRequired: form.get("paperRequired") === "on",
    videoUrl: form.get("videoUrl") ?? "",
  });

export async function createTopicAction(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await guard("training.manage");
  if (!ctx) return NO_PERMISSION;
  const parsed = topicFrom(form);
  if (!parsed.success) return invalid(parsed.error);
  const result = await createTopic(db(), ctx, parsed.data);
  if (!result.ok) return result;
  changed(ctx);
  redirect(`/unterweisungen/themen/${result.data.id}`);
}

export type CountState = Result<{ count: number }> | null;

export async function createFromTemplatesAction(_: CountState, form: FormData): Promise<CountState> {
  const ctx = await guard("training.manage");
  if (!ctx) return NO_PERMISSION;
  const parsed = templatesInput.safeParse(form.getAll("templates"));
  if (!parsed.success) return invalid(parsed.error);
  const result = await createFromTemplates(db(), ctx, parsed.data);
  if (result.ok) changed(ctx);
  return result;
}

export async function updateTopicAction(id: string, _: ActionState, form: FormData): Promise<ActionState> {
  const parsed = topicFrom(form);
  if (!parsed.success) return invalid(parsed.error);
  return onEntry("training.manage", id, (ctx) => updateTopic(db(), ctx, id, parsed.data));
}

export const archiveTopicAction = async (id: string, archived: boolean): Promise<Result> =>
  onEntry("training.manage", id, (ctx) => setTopicArchived(db(), ctx, id, archived === true));

export async function deleteTopicAction(id: string): Promise<Result> {
  const result = await onEntry("training.manage", id, (ctx) => deleteTopic(db(), ctx, id));
  if (result.ok) redirect("/unterweisungen/themen");
  return result;
}

export const startDraftAction = async (id: string): Promise<Result> =>
  onEntry("training.manage", id, (ctx) => startDraft(db(), ctx, id));

export const discardDraftAction = async (id: string): Promise<Result> =>
  onEntry("training.manage", id, (ctx) => discardDraft(db(), ctx, id));

/** Auch bei einem Fehler kann der Entwurf gespeichert sein, dann mit neuem Stand. */
export type SaveDraftState =
  { ok: true; data: { revision: number } } | { ok: false; message: string; revision?: number };

/** Entwurf speichern, auf Wunsch gleich veröffentlichen. */
export async function saveDraftAction(
  id: string,
  revision: number,
  input: unknown,
  publish: boolean,
): Promise<SaveDraftState> {
  const ctx = await guard("training.manage");
  if (!ctx) return NO_PERMISSION;
  const parsed = draftInput.safeParse(input);
  if (!uuid.safeParse(id).success || !Number.isInteger(revision)) return INVALID;
  if (!parsed.success) return invalid(parsed.error);
  const saved = await saveDraft(db(), ctx, id, revision, parsed.data);
  if (!saved.ok) return saved;
  changed(ctx);
  if (!publish) return saved;
  const published = await publishDraft(db(), ctx, id, saved.data.revision);
  // Gespeichert ist der Entwurf trotzdem: neuen Stand mitgeben, sonst gilt er beim nächsten Mal als veraltet.
  if (!published.ok) return { ...published, revision: saved.data.revision };
  await triggerTrainingRun();
  return saved;
}

// --- Zuweisung, Gespräche, Rückfragen, Nachweise ---

export async function assignAction(topicId: string, _: CountState, form: FormData): Promise<CountState> {
  const ctx = await guard("training.manage");
  if (!ctx) return NO_PERMISSION;
  const parsed = assignInput.safeParse({
    topicId,
    userIds: form.getAll("userIds"),
    dueOn: form.get("dueOn"),
    intervalMonths: form.get("intervalMonths"),
  });
  if (!parsed.success) return invalid(parsed.error);
  const result = await assign(db(), ctx, parsed.data);
  if (result.ok) {
    changed(ctx);
    await triggerTrainingRun();
  }
  return result;
}

export const unassignAction = async (id: string): Promise<Result> =>
  onEntry("training.manage", id, (ctx) => unassign(db(), ctx, id));

export const filePaperAction = async (id: string): Promise<Result> =>
  onEntry("training.manage", id, (ctx) => filePaper(db(), ctx, id));

export const cancelRecordAction = async (id: string): Promise<Result> =>
  onEntry("training.manage", id, (ctx) => cancelRecord(db(), ctx, id));

export async function confirmTalkAction(topicId: string, _: CountState, form: FormData): Promise<CountState> {
  const ctx = await guard("training.instruct");
  if (!ctx) return NO_PERMISSION;
  const parsed = talkInput.safeParse({
    topicId,
    userIds: form.getAll("userIds"),
    heldOn: form.get("heldOn"),
  });
  if (!parsed.success) return invalid(parsed.error);
  const result = await confirmTalk(db(), ctx, parsed.data);
  if (result.ok) {
    changed(ctx);
    await triggerTrainingRun();
  }
  return result;
}

export const withdrawTalkAction = async (id: string): Promise<Result> =>
  onEntry("training.instruct", id, (ctx) => withdrawTalk(db(), ctx, id));

export async function answerInquiryAction(id: string, _: ActionState, form: FormData): Promise<ActionState> {
  const parsed = answerInput.safeParse({ id, answer: form.get("answer") ?? "" });
  if (!parsed.success) return invalid(parsed.error);
  if (form.get("art") === "antwort" && !parsed.data.answer) {
    return { ok: false, message: "Bitte eine Antwort schreiben oder „Persönlich geklärt“ wählen." };
  }
  return onEntry("training.instruct", id, (ctx) => answerInquiry(db(), ctx, parsed.data));
}

// --- Lernen (jede Person für sich) ---

const learnInput = z.object({ topicId: z.uuid(), versionId: z.uuid() });
const quizInput = learnInput.extend({
  answers: z.array(z.array(z.number().int().min(0).max(20)).max(20)).max(50),
});

export async function submitQuizAction(input: {
  topicId: string;
  versionId: string;
  answers: number[][];
}): Promise<Result<{ mistakes: QuizMistake[] }>> {
  const ctx = await own();
  const parsed = quizInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const result = await submitQuiz(db(), ctx, parsed.data);
  if (result.ok && result.data.mistakes.length === 0) {
    changed(ctx);
    await triggerTrainingRun();
  }
  return result;
}

export async function completePackageAction(input: { topicId: string; versionId: string }): Promise<Result> {
  const ctx = await own();
  const parsed = learnInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const result = await completePackage(db(), ctx, parsed.data);
  if (result.ok) {
    changed(ctx);
    await triggerTrainingRun();
  }
  return result;
}

export async function signAction(topicId: string, signature: unknown): Promise<Result> {
  const ctx = await own();
  const parsed = signatureInput.safeParse(signature);
  if (!uuid.safeParse(topicId).success || !parsed.success) return INVALID;
  let clean = parsed.data;
  if (clean.kind === "drawn") {
    const png = await cleanSignature(clean.png);
    if (!png) return { ok: false, message: "Die Unterschrift ist nicht zu erkennen. Bitte noch einmal." };
    clean = { kind: "drawn", png };
  }
  const result = await signRecord(db(), ctx, topicId, clean);
  if (result.ok) changed(ctx);
  return result;
}

export async function askQuestionAction(
  topicId: string,
  _: ActionState,
  form: FormData,
): Promise<ActionState> {
  const ctx = await own();
  const parsed = inquiryInput.safeParse({ topicId, body: form.get("body") });
  if (!parsed.success) return invalid(parsed.error);
  const result = await askQuestion(db(), ctx, parsed.data);
  if (result.ok) {
    changed(ctx);
    await triggerTrainingRun();
  }
  return result;
}
