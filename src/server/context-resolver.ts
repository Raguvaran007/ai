import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { documents, generatedArtifacts, messages } from '../db/schema.ts';
import type { SavedArtifactDTO } from './artifacts.ts';
import {
  type ArtifactFormat,
  detectLanguage,
  detectRequestedArtifactFormat,
  detectRevisionOrConversionIntent,
} from './security.ts';

export interface ResolvedConversationContext {
  conversationId: number;
  topic: string;
  lastUserRequest: string | null;
  lastAssistantResponse: string | null;
  referencedMessageIds: number[];
  recentTranscript: Array<{ id: number; role: 'user' | 'assistant'; content: string }>;
  uploadedDocuments: Array<{ id: number; filename: string; summary: string | null }>;
  uploadedDocumentIds: number[];
  lastArtifact: SavedArtifactDTO | null;
  lastArtifactSpec: Record<string, unknown> | null;
  requestedLanguage: 'en' | 'ta' | 'ta-en';
  requestedFormat: ArtifactFormat | null;
  legacyRequestedExt: 'doc' | 'xls' | 'ppt' | null;
  isFollowUpReference: boolean;
  isRevision: boolean;
  isConversion: boolean;
  isAmbiguous: boolean;
  revisionInstruction: string | null;
  version: number;
}

function rowToArtifactDTO(row: typeof generatedArtifacts.$inferSelect): SavedArtifactDTO {
  return {
    id: row.id,
    kind: row.kind as SavedArtifactDTO['kind'],
    filename: row.filename,
    title: row.title,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    downloadUrl: `/api/artifacts/${row.id}/download`,
    previewUrl: `/api/artifacts/${row.id}/preview`,
    previewText: row.previewText,
    metadata: (row.metadataJson as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Checks whether a user prompt is a short/referential follow-up command
 * (e.g. "Make PDF", "PDF la kudu", "Convert this", "Add more details", "Change design").
 */
export function isReferentialCommand(text: string): boolean {
  const lower = text.trim().toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);

  // Explicit referential pronouns / phrases in English, Tamil & Tanglish
  if (
    /\b(this|that|it|above|previous|last\s+(?:answer|message|response|file|doc|pdf|excel|word|ppt)|same\s+(?:content|thing|data|info|table|explanation)|idha|idhula|idhai|atha|athai|adhu|munnadi|apdiye|அதே|இதை|இத|முந்தைய)\b/i.test(
      lower
    )
  ) {
    return true;
  }

  // Short commands like "Make PDF", "Excel", "PDF la kudu", "Make it downloadable", "Add more details"
  if (words.length <= 7) {
    if (
      /\b(pdf|pdff|docx?|word|wordd|xlsx?|exel|excel|xls|pptx?|powerpoint|powepoint|ppt|csv|txt|md|markdown|html|json|zip|download|downloadable|convert|translate|design|color|colour|font|layout|column|row|details|expand|shorter|summary|summarize|tamil|english|slide|slides)\b/i.test(
        lower
      ) ||
      /(PDF|வேர்டு|எக்செல்|பவர்பாயிண்ட்|ஆவணம்|மாற்று|தமிழில்|சேர்|விவரம்)/i.test(text)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether the prompt itself contains a concrete new topic
 * (e.g. "Make a PDF about climate change" -> NOT just a bare reference).
 */
export function hasExplicitTopic(text: string): boolean {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(
      /\b(please|pls|can|you|could|make|create|generate|build|export|convert|turn|give|send|me|a|an|the|in|into|to|as|for|of|with|this|that|it|same|content|previous|last|answer|response|message|explanation|summary|document|file|downloadable|download|pdf|pdff|docx?|word|wordd|xlsx?|excel|exel|xls|pptx?|powerpoint|powepoint|ppt|csv|txt|text|md|markdown|html|json|zip|la|ah|aah|kudu|kudunga|pannu|panni|venum|idha|idhai|atha|athai|adhu|same|version|more|details|add|remove|change|update|edit|design|color|colour|colors|colours|font|layout|theme|style|column|row|table|section|slide|slides|page|another|extra|tamil|english|tanglish|translate|regenerate|redo|again|now|bro|di|da|sir|mam|okay|ok|like|professional|clean|modern|simple|detailed|short)\b/gi,
      ' '
    )
    .replace(/[.,!?;:"'()[\]{}\-_/\\]+/g, ' ')
    .replace(/[\u0B80-\u0BFF]+/g, (m) => {
      // Strip common Tamil request filler words while keeping real topics
      if (/^(இதை|இத|அதை|தமிழ்|தமிழில்|உருவாக்கு|ஆக்கு|கொடு|கொடுங்க|வேணும்|வேண்டும்|அதே|முந்தைய|பதில்|விவரம்|மாற்று|சேர்)$/.test(m)) {
        return ' ';
      }
      return m;
    })
    .replace(/\s+/g, ' ')
    .trim();

  // If 2+ substantive characters remain (excluding bare numbers/punctuation), there's an explicit topic
  return cleaned.replace(/[^a-zA-Z0-9\u0B80-\u0BFF]/g, '').length >= 4;
}

/**
 * Resolves conversation-scoped context strictly scoped to `userId` and `conversationId`.
 * NEVER leaks messages, documents, or artifacts from other users or unrelated conversations.
 */
export async function resolveConversationContext(params: {
  userId: number;
  conversationId: number;
  userPrompt: string;
  preferredLanguage?: string;
  documentIds?: number[];
}): Promise<ResolvedConversationContext> {
  const { userId, conversationId, userPrompt, preferredLanguage, documentIds } = params;

  const [historyRows, recentArtifacts, attachedDocs] = await Promise.all([
    db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        attachmentMetaJson: messages.attachmentMetaJson,
      })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.createdAt))
      .limit(20),
    db
      .select()
      .from(generatedArtifacts)
      .where(
        and(
          eq(generatedArtifacts.userId, userId),
          eq(generatedArtifacts.conversationId, conversationId)
        )
      )
      .orderBy(desc(generatedArtifacts.createdAt))
      .limit(8),
    documentIds && documentIds.length > 0
      ? db
          .select({ id: documents.id, filename: documents.filename, summary: documents.summary })
          .from(documents)
          .where(and(eq(documents.userId, userId), inArray(documents.id, documentIds)))
      : Promise.resolve([]),
  ]);

  const ordered = historyRows.reverse();
  // Drop current prompt if it was already saved into DB right before calling orchestrator
  const prior =
    ordered.length > 0 &&
    ordered[ordered.length - 1].role === 'user' &&
    ordered[ordered.length - 1].content.trim() === userPrompt.trim()
      ? ordered.slice(0, -1)
      : ordered;

  // Also collect documentIds referenced earlier in THIS conversation's messages
  const convDocIds = new Set<number>(attachedDocs.map((d) => d.id));
  for (const m of prior) {
    const meta = m.attachmentMetaJson as { documentIds?: number[] } | null;
    if (meta && Array.isArray(meta.documentIds)) {
      for (const did of meta.documentIds) {
        if (Number.isInteger(did) && did > 0) convDocIds.add(did);
      }
    }
  }

  let resolvedDocs = attachedDocs;
  if (convDocIds.size > attachedDocs.length) {
    const extraIds = Array.from(convDocIds).filter((id) => !attachedDocs.some((d) => d.id === id));
    if (extraIds.length > 0) {
      const extraDocs = await db
        .select({ id: documents.id, filename: documents.filename, summary: documents.summary })
        .from(documents)
        .where(and(eq(documents.userId, userId), inArray(documents.id, extraIds)));
      resolvedDocs = [...attachedDocs, ...extraDocs];
    }
  }

  const lastUserMsg = [...prior].reverse().find((m) => m.role === 'user') ?? null;
  const lastAssistantMsg = [...prior].reverse().find((m) => m.role === 'assistant') ?? null;
  const lastArtifactRow = recentArtifacts.find((a) => a.kind !== 'image' && a.kind !== 'svg') ?? null;
  const lastArtifact = lastArtifactRow ? rowToArtifactDTO(lastArtifactRow) : null;
  const lastArtifactMeta = (lastArtifactRow?.metadataJson as Record<string, unknown> | null) ?? null;
  const lastArtifactSpec = (lastArtifactMeta?.spec as Record<string, unknown> | null) ?? null;
  const lastVersion = typeof lastArtifactMeta?.version === 'number' ? lastArtifactMeta.version : lastArtifact ? 1 : 0;

  const detectedLang = detectLanguage(userPrompt);
  const asksTamil =
    /\b(tamil|in\s+tamil|tamil\s+pdf|tamil\s+la|tamizh)\b/i.test(userPrompt) ||
    /[\u0B80-\u0BFF]/.test(userPrompt);
  const asksEnglish = /\b(english|in\s+english|english\s+la)\b/i.test(userPrompt);

  let requestedLanguage: 'en' | 'ta' | 'ta-en' = detectedLang;
  if (asksTamil && !asksEnglish) {
    requestedLanguage = 'ta';
  } else if (asksEnglish && !asksTamil) {
    requestedLanguage = 'en';
  } else if (preferredLanguage === 'ta') {
    requestedLanguage = 'ta';
  } else if (preferredLanguage === 'en') {
    requestedLanguage = 'en';
  } else if (lastAssistantMsg && /[\u0B80-\u0BFF]/.test(lastAssistantMsg.content) && !asksEnglish) {
    requestedLanguage = 'ta';
  }

  const { format: explicitFormat, legacyExt } = detectRequestedArtifactFormatWithLegacy(userPrompt);
  const revIntent = detectRevisionOrConversionIntent(userPrompt, Boolean(lastArtifact));

  const isRevision = revIntent.isRevision && Boolean(lastArtifact);
  const isConversion = revIntent.isConversion && Boolean(lastArtifact || lastAssistantMsg);

  // If user says "convert this", "add more details", "change design", "add another column",
  // inherit the previous artifact format when no new format was explicitly named.
  const requestedFormat: ArtifactFormat | null =
    explicitFormat ??
    (revIntent.isRevision && lastArtifact && lastArtifact.kind !== 'image' && lastArtifact.kind !== 'svg'
      ? (lastArtifact.kind as ArtifactFormat)
      : null);

  const explicitTopicPresent = hasExplicitTopic(userPrompt);
  const referential = isReferentialCommand(userPrompt);
  const isFollowUpReference =
    Boolean(requestedFormat || isRevision || isConversion) &&
    (referential || !explicitTopicPresent) &&
    Boolean(lastAssistantMsg || lastArtifact || resolvedDocs.length > 0);

  // Topic derivation: preserve previous artifact title or last substantive user request
  const deriveTopic = (): string => {
    if (explicitTopicPresent && !isRevision && !isConversion) {
      return userPrompt.slice(0, 120);
    }
    if (typeof lastArtifactMeta?.topic === 'string' && lastArtifactMeta.topic.trim()) {
      return lastArtifactMeta.topic.trim();
    }
    if (lastArtifact?.title) {
      return lastArtifact.title;
    }
    if (lastUserMsg?.content) {
      return lastUserMsg.content.replace(/\s+/g, ' ').trim().slice(0, 120);
    }
    if (resolvedDocs[0]?.filename) {
      return resolvedDocs[0].filename;
    }
    return userPrompt.slice(0, 120);
  };

  // Ambiguous short command (e.g., first message in empty chat is literally "Make PDF" with no topic & no files)
  const isAmbiguous =
    Boolean(requestedFormat) &&
    !explicitTopicPresent &&
    !lastAssistantMsg &&
    !lastArtifact &&
    resolvedDocs.length === 0;

  const referencedMessageIds: number[] = [];
  if (isFollowUpReference) {
    if (lastUserMsg) referencedMessageIds.push(lastUserMsg.id);
    if (lastAssistantMsg) referencedMessageIds.push(lastAssistantMsg.id);
  }

  return {
    conversationId,
    topic: deriveTopic(),
    lastUserRequest: lastUserMsg?.content ?? null,
    lastAssistantResponse: lastAssistantMsg?.content ?? null,
    referencedMessageIds,
    recentTranscript: prior.slice(-8).map((m) => ({
      id: m.id,
      role: m.role as 'user' | 'assistant',
      content: m.content,
    })),
    uploadedDocuments: resolvedDocs,
    uploadedDocumentIds: resolvedDocs.map((d) => d.id),
    lastArtifact,
    lastArtifactSpec,
    requestedLanguage,
    requestedFormat,
    legacyRequestedExt: legacyExt,
    isFollowUpReference,
    isRevision,
    isConversion,
    isAmbiguous,
    revisionInstruction: isRevision || isConversion ? userPrompt.trim() : null,
    version: lastVersion,
  };
}

function detectRequestedArtifactFormatWithLegacy(text: string): {
  format: ArtifactFormat | null;
  legacyExt: 'doc' | 'xls' | 'ppt' | null;
} {
  const lower = text.trim().toLowerCase();
  const format = detectRequestedArtifactFormat(text);
  let legacyExt: 'doc' | 'xls' | 'ppt' | null = null;
  if (format === 'docx' && /\b\.?doc\b/.test(lower) && !/\bdocx\b/.test(lower)) {
    legacyExt = 'doc';
  } else if (format === 'xlsx' && /\b\.?xls\b/.test(lower) && !/\bxlsx\b/.test(lower)) {
    legacyExt = 'xls';
  } else if (format === 'pptx' && /\b\.?ppt\b/.test(lower) && !/\bpptx\b/.test(lower)) {
    legacyExt = 'ppt';
  }
  return { format, legacyExt };
}
