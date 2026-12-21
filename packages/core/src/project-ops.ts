import type {
  CaptureMode,
  Project,
  RecordingConfig,
  RecordingMode,
  ScriptBlock,
  SupportedLocale,
  TeleprompterPreferences
} from "./schemas.js";

export function generateId(prefix: string): string {
  const g = globalThis as {
    crypto?: { randomUUID?: () => string };
  };
  const rand =
    typeof g.crypto?.randomUUID === "function"
      ? g.crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${rand}`;
}

export function splitTextToParagraphs(rawText: string): string[] {
  return rawText
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function paragraphsToEditableText(paragraphs: string[]): string {
  return paragraphs.join("\n\n");
}

export function createEmptyProject(params?: {
  name?: string;
  locale?: SupportedLocale;
  description?: string;
}): Project {
  const locale = params?.locale ?? "es";
  const now = new Date().toISOString();
  const defaultProjectName = locale === "en" ? "Untitled Project" : "Proyecto sin título";
  const defaultBlockTitle = locale === "en" ? "1. Opening" : "1. Apertura";

  return {
    schemaVersion: 1,
    id: generateId("proj"),
    name: params?.name?.trim() || defaultProjectName,
    ...(params?.description ? { description: params.description.trim() } : {}),
    createdAt: now,
    updatedAt: now,
    script: {
      id: generateId("scr"),
      title: params?.name?.trim() || defaultProjectName,
      locale,
      targetWordsPerMinute: 135,
      updatedAt: now,
      blocks: [
        {
          id: generateId("blk"),
          title: defaultBlockTitle,
          paragraphs: []
        }
      ]
    },
    teleprompter: {
      layoutMode: "auto",
      horizontalAlign: "center",
      horizontalOffsetPercent: 0,
      verticalOffsetPx: 12,
      scrollSpeedPxPerSec: 28,
      fontSizePx: 34,
      lineHeight: 1.65,
      readingWidthPercent: 74,
      compactReadingMode: false,
      guideTopPercent: 10,
      recordingControlsCollapsed: true,
      mirrorHorizontal: false,
      mirrorVertical: false,
      showReadingGuide: true,
      showPreview: true,
      previewPosition: "top-left",
      preferFullscreen: false,
      hideFloatingChrome: false,
      showBlockTitles: false,
      showBlockNotes: false,
      continuousBlocks: true
    },
    recordingConfig: {
      mode: "video",
      aspect: "16:9",
      customRatioWidth: 16,
      customRatioHeight: 9,
      quality: 1080,
      fps: 30,
      mirrorPreview: true,
      mirrorRecordedVideo: false,
      autoScrollOnRecord: true,
      countdownSeconds: 3,
      scrollSpeedPxPerSec: 28,
      fontSizePx: 34,
      captureSystemAudio: false,
      floatingCameraVisible: true,
      floatingCameraShape: "circle",
      floatingCameraCorner: "bottom-right",
      floatingCameraSize: "medium",
      floatingCameraCustomScalePct: 22,
      floatingCameraMarginPct: 3
    }
  };
}

export function nextMonotonicTimestamp(previousIso?: string): string {
  const prevMs = previousIso ? Date.parse(previousIso) : Number.NaN;
  const candidateMs = Date.now();
  const nextMs = Number.isFinite(prevMs) ? Math.max(candidateMs, prevMs + 1) : candidateMs;
  return new Date(nextMs).toISOString();
}

export function touchProject(project: Project, patch: Partial<Project> = {}): Project {
  const now = nextMonotonicTimestamp(project.updatedAt);
  return {
    ...project,
    ...patch,
    updatedAt: now,
    script: {
      ...(patch.script ?? project.script),
      updatedAt: now
    }
  };
}

export function addScriptBlock(
  project: Project,
  input?: {
    title?: string;
    paragraphs?: string[];
    notes?: string;
    suggestedMode?: RecordingMode;
    insertAfterBlockId?: string;
  }
): { project: Project; createdBlock: ScriptBlock } {
  const nextNumber = project.script.blocks.length + 1;
  const fallbackTitle =
    project.script.locale === "en" ? `${nextNumber}. Block` : `${nextNumber}. Bloque`;

  const createdBlock: ScriptBlock = {
    id: generateId("blk"),
    title: input?.title?.trim() || fallbackTitle,
    paragraphs: input?.paragraphs ?? [],
    ...(input?.notes ? { notes: input.notes } : {}),
    ...(input?.suggestedMode ? { suggestedMode: input.suggestedMode } : {})
  };

  const blocks = [...project.script.blocks];
  if (input?.insertAfterBlockId) {
    const idx = blocks.findIndex((b) => b.id === input.insertAfterBlockId);
    if (idx >= 0) {
      blocks.splice(idx + 1, 0, createdBlock);
    } else {
      blocks.push(createdBlock);
    }
  } else {
    blocks.push(createdBlock);
  }

  return {
    createdBlock,
    project: touchProject(project, {
      script: {
        ...project.script,
        blocks
      }
    })
  };
}

export function updateScriptBlock(
  project: Project,
  blockId: string,
  patch: {
    title?: string;
    paragraphs?: string[];
    notes?: string;
    suggestedMode?: RecordingMode | undefined;
  }
): Project {
  const blocks = project.script.blocks.map((block) => {
    if (block.id !== blockId) return block;
    const updated: ScriptBlock = {
      ...block,
      ...(patch.title !== undefined && patch.title.trim().length > 0
        ? { title: patch.title.trim() }
        : {}),
      ...(patch.paragraphs !== undefined ? { paragraphs: patch.paragraphs } : {})
    };
    if (patch.notes !== undefined) {
      const trimmedNotes = patch.notes.trim();
      if (trimmedNotes) {
        updated.notes = trimmedNotes;
      } else {
        delete updated.notes;
      }
    }
    if ("suggestedMode" in patch) {
      if (patch.suggestedMode) {
        updated.suggestedMode = patch.suggestedMode;
      } else {
        delete updated.suggestedMode;
      }
    }
    return updated;
  });

  return touchProject(project, {
    script: {
      ...project.script,
      blocks
    }
  });
}

export function duplicateScriptBlock(
  project: Project,
  blockId: string
): { project: Project; duplicatedBlock: ScriptBlock | null } {
  const idx = project.script.blocks.findIndex((b) => b.id === blockId);
  const source = idx >= 0 ? project.script.blocks[idx] : undefined;
  if (!source) {
    return { project, duplicatedBlock: null };
  }

  const suffix = project.script.locale === "en" ? "(copy)" : "(copia)";
  const duplicatedBlock: ScriptBlock = {
    ...source,
    id: generateId("blk"),
    title: `${source.title} ${suffix}`.slice(0, 160),
    paragraphs: [...source.paragraphs]
  };

  const blocks = [...project.script.blocks];
  blocks.splice(idx + 1, 0, duplicatedBlock);

  return {
    duplicatedBlock,
    project: touchProject(project, {
      script: {
        ...project.script,
        blocks
      }
    })
  };
}

export function removeScriptBlock(project: Project, blockId: string): Project {
  const remaining = project.script.blocks.filter((b) => b.id !== blockId);
  if (remaining.length === 0) {
    const emptyTitle = project.script.locale === "en" ? "1. Block" : "1. Bloque";
    remaining.push({
      id: generateId("blk"),
      title: emptyTitle,
      paragraphs: []
    });
  }

  return touchProject(project, {
    script: {
      ...project.script,
      blocks: remaining
    }
  });
}

export function moveScriptBlock(
  project: Project,
  blockId: string,
  direction: "up" | "down"
): Project {
  const blocks = [...project.script.blocks];
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) return project;

  const targetIdx = direction === "up" ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= blocks.length) return project;

  const current = blocks[idx];
  const neighbor = blocks[targetIdx];
  if (!current || !neighbor) return project;

  blocks[idx] = neighbor;
  blocks[targetIdx] = current;

  return touchProject(project, {
    script: {
      ...project.script,
      blocks
    }
  });
}

export function reorderScriptBlocksByIds(project: Project, orderedIds: string[]): Project {
  if (orderedIds.length !== project.script.blocks.length) {
    throw new Error("Ordered block IDs count does not match existing blocks count.");
  }
  const byId = new Map(project.script.blocks.map((b) => [b.id, b]));
  const reordered: ScriptBlock[] = [];
  for (const id of orderedIds) {
    const found = byId.get(id);
    if (!found) {
      throw new Error(`Unknown block ID during reorder: ${id}`);
    }
    reordered.push(found);
    byId.delete(id);
  }

  return touchProject(project, {
    script: {
      ...project.script,
      blocks: reordered
    }
  });
}

export function updateTeleprompterPreferences(
  project: Project,
  patch: Partial<TeleprompterPreferences>
): Project {
  const teleprompter: TeleprompterPreferences = {
    ...project.teleprompter,
    ...patch
  };
  const recordingConfig: RecordingConfig = {
    ...project.recordingConfig,
    ...(patch.scrollSpeedPxPerSec !== undefined
      ? { scrollSpeedPxPerSec: patch.scrollSpeedPxPerSec }
      : {}),
    ...(patch.fontSizePx !== undefined ? { fontSizePx: patch.fontSizePx } : {})
  };
  return touchProject(project, { teleprompter, recordingConfig });
}

export function updateRecordingConfig(project: Project, patch: Partial<RecordingConfig>): Project {
  const recordingConfig: RecordingConfig = {
    ...project.recordingConfig,
    ...patch
  };
  return touchProject(project, { recordingConfig });
}

export function slugifyFilenamePart(input: string, fallback = "item"): string {
  const normalized = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return normalized || fallback;
}

export function buildRecordingFilename(params: {
  projectName: string;
  blockTitle?: string;
  mode: CaptureMode;
  aspectLabel?: string;
  mimeType: string;
  date?: Date;
}): string {
  const date = params.date ?? new Date();
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  const stamp = `${yyyy}${mm}${dd}-${hh}${min}${ss}`;

  const projSlug = slugifyFilenamePart(params.projectName, "project");
  const blockSlug = params.blockTitle
    ? slugifyFilenamePart(params.blockTitle, "block")
    : "full-script";

  const isMp4 = params.mimeType.toLowerCase().includes("mp4");
  const ext = isMp4 ? (params.mode === "audio" ? "m4a" : "mp4") : "webm";

  const aspectPart =
    params.mode !== "audio" && params.aspectLabel
      ? `-${slugifyFilenamePart(params.aspectLabel.replace(":", "x"), "16x9")}`
      : "";

  return `${projSlug}-${blockSlug}-${params.mode}${aspectPart}-${stamp}.${ext}`;
}
