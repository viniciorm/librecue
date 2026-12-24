import { McpServer, type ToolErrorResult } from "@modelcontextprotocol/server";
import {
  AspectRatioPresetSchema,
  addScriptBlock,
  BUILTIN_TEMPLATES,
  type CaptureMode,
  CaptureModeSchema,
  ConcreteLayoutModeSchema,
  calculateTargetDimensions,
  createEmptyProject,
  DEFAULT_LAYOUT_PROFILES,
  estimateProjectDuration,
  estimateReadingDuration,
  exportProjectToJson,
  exportProjectToMarkdown,
  FloatingCameraShapeSchema,
  FloatingCameraSizePresetSchema,
  FrameRatePresetSchema,
  generateId,
  getDefaultProfileForMode,
  HorizontalAlignSchema,
  LayoutModeSchema,
  LayoutProfileSchema,
  MediaStreamDiagnosticsSchema,
  PreviewPositionSchema,
  type Project,
  ProjectSchema,
  QualityTierSchema,
  RecordingConfigSchema,
  RecordingModeSchema,
  reorderScriptBlocksByIds,
  ScriptBlockSchema,
  ScriptDocumentSchema,
  SessionStateEnum,
  SupportedLocaleSchema,
  splitTextToParagraphs,
  TeleprompterPreferencesSchema,
  touchProject,
  updateRecordingConfig,
  updateScriptBlock,
  updateTeleprompterPreferences
} from "@openprompter/core";
import { z } from "zod";
import type { BrowserWorkspaceView, OpenPrompterBackend } from "./bridge.js";
import { assertSafeIdentifier, StoreError, summarizeProject } from "./store.js";

const SafeIdParam = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/)
  .describe("Alphanumeric identifier (1-64 chars, letters, digits, '-' or '_').");

const DurationEstimateOutputSchema = z.object({
  wordCount: z.number().int().nonnegative(),
  characterCount: z.number().int().nonnegative(),
  paragraphCount: z.number().int().nonnegative(),
  wordsPerMinute: z.number().positive(),
  estimatedSeconds: z.number().int().nonnegative(),
  formattedTime: z.string()
});

const DurationBreakdownOutputSchema = z.object({
  total: DurationEstimateOutputSchema,
  blocks: z.array(
    z.object({
      blockId: z.string(),
      title: z.string(),
      estimate: DurationEstimateOutputSchema
    })
  )
});

const ProjectSummaryOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  locale: SupportedLocaleSchema,
  updatedAt: z.string(),
  createdAt: z.string(),
  blockCount: z.number().int().nonnegative(),
  wordCount: z.number().int().nonnegative(),
  estimatedSeconds: z.number().int().nonnegative(),
  formattedDuration: z.string(),
  layoutMode: LayoutModeSchema,
  captureMode: CaptureModeSchema,
  aspect: AspectRatioPresetSchema
});

function toToolError(err: unknown): ToolErrorResult {
  let text: string;
  if (err instanceof StoreError) {
    text = `[${err.code}] ${err.message}`;
  } else if (err instanceof Error) {
    text = err.message;
  } else {
    text = String(err);
  }
  return {
    isError: true,
    content: [{ type: "text", text }]
  };
}

function okStructured<T extends object>(payload: T) {
  return {
    structuredContent: payload,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2)
      }
    ]
  };
}

function normalizeParagraphsInput(paragraphs?: string[], text?: string): string[] {
  if (paragraphs && paragraphs.length > 0) {
    return paragraphs.map((p) => p.trim()).filter(Boolean);
  }
  if (text && text.trim().length > 0) {
    return splitTextToParagraphs(text);
  }
  return [];
}

async function assertSafeForMcpProjectMutation(
  backend: OpenPrompterBackend,
  projectId: string,
  options: { mutatesRenderedTextOrCapture: boolean }
): Promise<void> {
  const liveStatus = await backend.getRecordingStatus(projectId);
  const isTargetProjectActive = liveStatus.activeProjectId === projectId;

  // 1. Bloqueo absoluto de modificación del texto leído o parámetros de captura durante cuenta regresiva o grabación activa
  if (
    options.mutatesRenderedTextOrCapture &&
    isTargetProjectActive &&
    (liveStatus.state === "recording" || liveStatus.state === "countdown")
  ) {
    throw new StoreError(
      "CONFLICT",
      `Cannot modify the spoken script or capture settings while project "${projectId}" is in active recording/countdown (state="${liveStatus.state}"). Text on screen is protected during recording and requires explicit user confirmation.`
    );
  }

  // 2. Protección contra sobrescrituras silenciosas cuando el usuario tiene cambios locales sin sincronizar o un conflicto pendiente en el navegador
  if (isTargetProjectActive && liveStatus.hasUnsyncedLocalEdits) {
    throw new StoreError(
      "CONFLICT",
      `User currently has unsynchronized or conflicting edits open in the browser for project "${projectId}". Ask the user to finish or resolve their browser edit before mutating via MCP.`
    );
  }
}

/**
 * Construye una instancia oficial `McpServer` (`@modelcontextprotocol/server` v2.6)
 * conectada al backend real (`BridgeCoordinator` + `CanonicalProjectStore` + WebSocket `127.0.0.1`).
 */
export function createOpenPrompterMcpServer(backend: OpenPrompterBackend): McpServer {
  const server = new McpServer(
    {
      name: "librecue",
      version: "0.2.2"
    },
    {
      capabilities: {
        tools: {}
      },
      instructions:
        "LibreCue (formerly OpenPrompter) local-first teleprompter & recording studio MCP server. Use these tools to create projects (`openprompter.project.v1` compatible), author natural spoken block scripts, estimate spoken durations (excluding titles and stage notes), configure adaptive reading layouts (Auto, Standard, Notebook, Mobile, Desktop, Physical teleprompter), and pre-configure recording settings. Camera, microphone, and recording start ALWAYS require a direct physical click by the human user in the browser UI."
    }
  );

  // ---------------------------------------------------------------------------
  // 1. create_project
  // ---------------------------------------------------------------------------
  server.registerTool(
    "create_project",
    {
      title: "Create OpenPrompter Project",
      description:
        "Creates a new persistent OpenPrompter project in the local canonical store (`openprompter.project.v1`), optionally seeded from a built-in template and initial layout/recording presets. Side effects: writes `<projectId>.json` atomically and pushes to connected browser tabs.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      inputSchema: z.object({
        name: z.string().trim().min(1).max(160).describe("Human-readable project name."),
        description: z.string().max(1000).optional().describe("Optional project summary."),
        locale: SupportedLocaleSchema.optional().describe("Script language ('es' or 'en')."),
        templateId: z
          .string()
          .max(64)
          .optional()
          .describe(
            "Optional template ID (e.g. 'pitch-2min-es', 'software-demo-es', 'pitch-2min-en', 'software-demo-en')."
          ),
        targetWordsPerMinute: z
          .number()
          .int()
          .min(60)
          .max(300)
          .optional()
          .describe("Target speaking rate in words per minute (default 135)."),
        layoutMode: LayoutModeSchema.optional().describe(
          "Initial reading layout ('auto', 'standard', 'notebook', 'mobile', 'desktop', 'hardware')."
        )
      }),
      outputSchema: z.object({
        project: ProjectSchema,
        summary: ProjectSummaryOutputSchema
      })
    },
    async (args) => {
      try {
        const locale = args.locale ?? "es";
        let project: Project;

        if (args.templateId) {
          const tpl = BUILTIN_TEMPLATES.find((item) => item.id === args.templateId);
          if (!tpl) {
            const validIds = BUILTIN_TEMPLATES.map((t) => t.id).join(", ");
            throw new StoreError(
              "VALIDATION_FAILED",
              `Unknown templateId "${args.templateId}". Available templates: ${validIds}`
            );
          }
          const built = tpl.build();
          project = {
            ...built,
            name: args.name.trim(),
            ...(args.description ? { description: args.description.trim() } : {}),
            script: {
              ...built.script,
              title: args.name.trim(),
              locale: args.locale ?? built.script.locale,
              ...(args.targetWordsPerMinute
                ? { targetWordsPerMinute: args.targetWordsPerMinute }
                : {})
            }
          };
        } else {
          project = createEmptyProject({
            name: args.name,
            locale,
            ...(args.description ? { description: args.description } : {})
          });
          if (args.targetWordsPerMinute) {
            project = {
              ...project,
              script: {
                ...project.script,
                targetWordsPerMinute: args.targetWordsPerMinute
              }
            };
          }
        }

        if (args.layoutMode) {
          const concreteCheck = ConcreteLayoutModeSchema.safeParse(args.layoutMode);
          if (concreteCheck.success) {
            const preset = getDefaultProfileForMode(concreteCheck.data);
            project = updateTeleprompterPreferences(project, {
              layoutMode: args.layoutMode,
              horizontalAlign: preset.horizontalAlign,
              horizontalOffsetPercent: preset.horizontalOffsetPercent,
              verticalOffsetPx: preset.verticalOffsetPx,
              guideTopPercent: preset.guideTopPercent,
              readingWidthPercent: preset.readingWidthPercent,
              fontSizePx: preset.fontSizePx,
              lineHeight: preset.lineHeight,
              scrollSpeedPxPerSec: preset.scrollSpeedPxPerSec,
              compactReadingMode: preset.compactReadingMode,
              mirrorHorizontal: preset.mirrorHorizontal,
              mirrorVertical: preset.mirrorVertical,
              showReadingGuide: preset.showReadingGuide,
              showPreview: preset.showPreview,
              previewPosition: preset.previewPosition,
              recordingControlsCollapsed: preset.controlsCollapsed,
              preferFullscreen: preset.preferFullscreen,
              showBlockTitles: preset.showBlockTitles,
              showBlockNotes: preset.showBlockNotes
            });
          } else {
            project = updateTeleprompterPreferences(project, { layoutMode: args.layoutMode });
          }
        }

        const saved = await backend.createProject(project);
        return okStructured({
          project: saved,
          summary: summarizeProject(saved)
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 2. list_projects
  // ---------------------------------------------------------------------------
  server.registerTool(
    "list_projects",
    {
      title: "List OpenPrompter Projects",
      description:
        "Lists projects stored in the canonical local store sorted by most recently updated, including block count, spoken word count, estimated duration, layout mode, and capture settings. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).optional().describe("Max items to return (1-100)."),
        cursor: z.string().max(64).optional().describe("Pagination cursor from previous response.")
      }),
      outputSchema: z.object({
        projects: z.array(ProjectSummaryOutputSchema),
        totalCount: z.number().int().nonnegative(),
        nextCursor: z.string().nullable()
      })
    },
    async (args) => {
      try {
        const result = await backend.listProjects({
          ...(args.limit !== undefined ? { limit: args.limit } : {}),
          ...(args.cursor ? { cursor: args.cursor } : {})
        });
        return okStructured({
          projects: result.projects,
          totalCount: result.totalCount,
          nextCursor: result.nextCursor
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 3. get_project
  // ---------------------------------------------------------------------------
  server.registerTool(
    "get_project",
    {
      title: "Get OpenPrompter Project",
      description:
        "Retrieves a complete project (`script`, `teleprompter`, `recordingConfig`) and spoken duration breakdown by `projectId`. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam
      }),
      outputSchema: z.object({
        project: ProjectSchema,
        duration: DurationBreakdownOutputSchema
      })
    },
    async ({ projectId }) => {
      try {
        const project = await backend.getProject(projectId);
        const duration = estimateProjectDuration(
          project.script.blocks,
          project.script.targetWordsPerMinute
        );
        return okStructured({ project, duration });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 4. create_script
  // ---------------------------------------------------------------------------
  const BlockInputSchema = z.object({
    id: SafeIdParam.optional().describe("Optional block ID; generated automatically if omitted."),
    title: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .describe("Block title visible in the Script Editor (not counted in spoken duration)."),
    paragraphs: z
      .array(z.string().max(15000))
      .max(500)
      .optional()
      .describe("Spoken paragraphs read aloud on the teleprompter."),
    text: z
      .string()
      .max(100000)
      .optional()
      .describe("Alternative plain text split into paragraphs by line breaks."),
    notes: z
      .string()
      .max(3000)
      .optional()
      .describe(
        "Optional stage/camera cue notes (hidden by default during recording; not counted in duration)."
      ),
    suggestedMode: RecordingModeSchema.optional()
  });

  server.registerTool(
    "create_script",
    {
      title: "Create or Replace Project Script",
      description:
        "Initializes or replaces the structured block script of an existing project, returning the updated script and spoken duration breakdown. Side effects: updates `<projectId>.json` and syncs connected browser tabs.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        title: z.string().trim().min(1).max(200).optional().describe("Script title."),
        locale: SupportedLocaleSchema.optional().describe("Script language ('es' or 'en')."),
        targetWordsPerMinute: z
          .number()
          .int()
          .min(60)
          .max(300)
          .optional()
          .describe("Target speaking rate in words per minute."),
        blocks: z
          .array(BlockInputSchema)
          .min(1)
          .max(200)
          .describe("Ordered list of script blocks."),
        expectedUpdatedAt: z
          .string()
          .optional()
          .describe("Optional optimistic concurrency timestamp from a prior read.")
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        script: ScriptDocumentSchema,
        duration: DurationBreakdownOutputSchema
      })
    },
    async (args) => {
      try {
        await assertSafeForMcpProjectMutation(backend, args.projectId, {
          mutatesRenderedTextOrCapture: true
        });
        const updated = await backend.mutateProject(
          args.projectId,
          (current) => {
            const nextBlocks = args.blocks.map((b) => ({
              id: b.id ?? generateId("blk"),
              title: b.title.trim(),
              paragraphs: normalizeParagraphsInput(b.paragraphs, b.text),
              ...(b.notes?.trim() ? { notes: b.notes.trim() } : {}),
              ...(b.suggestedMode ? { suggestedMode: b.suggestedMode } : {})
            }));
            const nextTitle = args.title?.trim() || current.name;
            return touchProject(current, {
              name: args.title?.trim() ? nextTitle.slice(0, 160) : current.name,
              script: {
                ...current.script,
                title: nextTitle,
                locale: args.locale ?? current.script.locale,
                targetWordsPerMinute:
                  args.targetWordsPerMinute ?? current.script.targetWordsPerMinute,
                blocks: nextBlocks
              }
            });
          },
          args.expectedUpdatedAt ? { expectedUpdatedAt: args.expectedUpdatedAt } : undefined
        );

        const duration = estimateProjectDuration(
          updated.script.blocks,
          updated.script.targetWordsPerMinute
        );
        return okStructured({
          projectId: updated.id,
          updatedAt: updated.updatedAt,
          script: updated.script,
          duration
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 5. get_script
  // ---------------------------------------------------------------------------
  server.registerTool(
    "get_script",
    {
      title: "Get Project Script and Spoken Duration",
      description:
        "Retrieves a project's `ScriptDocument` along with per-block and total spoken duration estimates. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        script: ScriptDocumentSchema,
        duration: DurationBreakdownOutputSchema
      })
    },
    async ({ projectId }) => {
      try {
        const project = await backend.getProject(projectId);
        const duration = estimateProjectDuration(
          project.script.blocks,
          project.script.targetWordsPerMinute
        );
        return okStructured({
          projectId: project.id,
          updatedAt: project.updatedAt,
          script: project.script,
          duration
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 6. update_script
  // ---------------------------------------------------------------------------
  server.registerTool(
    "update_script",
    {
      title: "Update Project Script or Individual Block",
      description:
        "Updates project/script metadata (`name`, `description`, `locale`, `targetWordsPerMinute`), patches a single block (`blockUpdate`), or replaces `blocks`. Supports `expectedUpdatedAt` conflict detection. Side effects: persists atomically and syncs browser UI.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        name: z.string().trim().min(1).max(160).optional().describe("New project/script title."),
        description: z.string().max(1000).optional().describe("Updated project description."),
        locale: SupportedLocaleSchema.optional(),
        targetWordsPerMinute: z.number().int().min(60).max(300).optional(),
        blockUpdate: z
          .object({
            blockId: SafeIdParam,
            title: z.string().trim().min(1).max(160).optional(),
            paragraphs: z.array(z.string().max(15000)).max(500).optional(),
            text: z.string().max(100000).optional(),
            notes: z.string().max(3000).optional(),
            suggestedMode: RecordingModeSchema.optional()
          })
          .optional()
          .describe("Targeted update for a single existing block by ID."),
        blocks: z
          .array(BlockInputSchema)
          .min(1)
          .max(200)
          .optional()
          .describe("Optional complete replacement list of blocks."),
        expectedUpdatedAt: z.string().optional()
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        script: ScriptDocumentSchema,
        duration: DurationBreakdownOutputSchema
      })
    },
    async (args) => {
      try {
        await assertSafeForMcpProjectMutation(backend, args.projectId, {
          mutatesRenderedTextOrCapture: true
        });
        const updated = await backend.mutateProject(
          args.projectId,
          (current) => {
            let next = current;

            if (args.blockUpdate) {
              const targetExists = next.script.blocks.some(
                (b) => b.id === args.blockUpdate?.blockId
              );
              if (!targetExists) {
                throw new StoreError(
                  "NOT_FOUND",
                  `Block "${args.blockUpdate.blockId}" does not exist in project "${args.projectId}".`
                );
              }
              const paragraphs =
                args.blockUpdate.paragraphs !== undefined || args.blockUpdate.text !== undefined
                  ? normalizeParagraphsInput(args.blockUpdate.paragraphs, args.blockUpdate.text)
                  : undefined;

              next = updateScriptBlock(next, args.blockUpdate.blockId, {
                ...(args.blockUpdate.title !== undefined ? { title: args.blockUpdate.title } : {}),
                ...(paragraphs !== undefined ? { paragraphs } : {}),
                ...(args.blockUpdate.notes !== undefined ? { notes: args.blockUpdate.notes } : {}),
                ...(args.blockUpdate.suggestedMode !== undefined
                  ? { suggestedMode: args.blockUpdate.suggestedMode }
                  : {})
              });
            }

            const replacedBlocks = args.blocks
              ? args.blocks.map((b) => ({
                  id: b.id ?? generateId("blk"),
                  title: b.title.trim(),
                  paragraphs: normalizeParagraphsInput(b.paragraphs, b.text),
                  ...(b.notes?.trim() ? { notes: b.notes.trim() } : {}),
                  ...(b.suggestedMode ? { suggestedMode: b.suggestedMode } : {})
                }))
              : next.script.blocks;

            const nextName = args.name?.trim() || next.name;
            return touchProject(next, {
              name: nextName,
              ...(args.description !== undefined
                ? args.description.trim()
                  ? { description: args.description.trim() }
                  : {}
                : {}),
              script: {
                ...next.script,
                title: args.name?.trim() || next.script.title,
                locale: args.locale ?? next.script.locale,
                targetWordsPerMinute: args.targetWordsPerMinute ?? next.script.targetWordsPerMinute,
                blocks: replacedBlocks
              }
            });
          },
          args.expectedUpdatedAt ? { expectedUpdatedAt: args.expectedUpdatedAt } : undefined
        );

        const duration = estimateProjectDuration(
          updated.script.blocks,
          updated.script.targetWordsPerMinute
        );
        return okStructured({
          projectId: updated.id,
          updatedAt: updated.updatedAt,
          script: updated.script,
          duration
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 7. add_script_block
  // ---------------------------------------------------------------------------
  server.registerTool(
    "add_script_block",
    {
      title: "Add Script Block",
      description:
        "Appends or inserts a new block into a project's script at `index` or after `insertAfterBlockId`. Side effects: persists atomically and updates connected browser tabs.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        title: z.string().trim().min(1).max(160).optional().describe("Custom block name."),
        paragraphs: z.array(z.string().max(15000)).max(500).optional(),
        text: z.string().max(100000).optional(),
        notes: z.string().max(3000).optional(),
        suggestedMode: RecordingModeSchema.optional(),
        insertAfterBlockId: SafeIdParam.optional(),
        index: z
          .number()
          .int()
          .min(0)
          .max(200)
          .optional()
          .describe("Zero-based insertion index (0 inserts at start)."),
        expectedUpdatedAt: z.string().optional()
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        createdBlock: ScriptBlockSchema,
        blockOrderIds: z.array(z.string()),
        duration: DurationBreakdownOutputSchema
      })
    },
    async (args) => {
      try {
        await assertSafeForMcpProjectMutation(backend, args.projectId, {
          mutatesRenderedTextOrCapture: true
        });
        let createdBlockOut: z.infer<typeof ScriptBlockSchema> | null = null;
        const updated = await backend.mutateProject(
          args.projectId,
          (current) => {
            const paragraphs = normalizeParagraphsInput(args.paragraphs, args.text);
            const res = addScriptBlock(current, {
              ...(args.title ? { title: args.title } : {}),
              paragraphs,
              ...(args.notes ? { notes: args.notes } : {}),
              ...(args.suggestedMode ? { suggestedMode: args.suggestedMode } : {}),
              ...(args.insertAfterBlockId ? { insertAfterBlockId: args.insertAfterBlockId } : {})
            });
            createdBlockOut = res.createdBlock;

            if (args.index !== undefined && !args.insertAfterBlockId) {
              const withoutCreated = res.project.script.blocks.filter(
                (b) => b.id !== res.createdBlock.id
              );
              const clampedIdx = Math.max(0, Math.min(withoutCreated.length, args.index));
              withoutCreated.splice(clampedIdx, 0, res.createdBlock);
              return touchProject(res.project, {
                script: {
                  ...res.project.script,
                  blocks: withoutCreated
                }
              });
            }
            return res.project;
          },
          args.expectedUpdatedAt ? { expectedUpdatedAt: args.expectedUpdatedAt } : undefined
        );

        const created = createdBlockOut ??
          updated.script.blocks[updated.script.blocks.length - 1] ?? {
            id: "blk-fallback",
            title: "1. Bloque",
            paragraphs: []
          };

        const duration = estimateProjectDuration(
          updated.script.blocks,
          updated.script.targetWordsPerMinute
        );
        return okStructured({
          projectId: updated.id,
          updatedAt: updated.updatedAt,
          createdBlock: created,
          blockOrderIds: updated.script.blocks.map((b) => b.id),
          duration
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 8. reorder_script_blocks
  // ---------------------------------------------------------------------------
  server.registerTool(
    "reorder_script_blocks",
    {
      title: "Reorder Script Blocks",
      description:
        "Reorders the blocks of a project's script using an exact permutation of existing `blockIds`. Side effects: persists atomically and updates connected browser tabs.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        blockIds: z
          .array(SafeIdParam)
          .min(1)
          .max(200)
          .describe("Complete ordered list of existing block IDs."),
        expectedUpdatedAt: z.string().optional()
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        blockOrder: z.array(
          z.object({
            id: z.string(),
            title: z.string()
          })
        )
      })
    },
    async (args) => {
      try {
        await assertSafeForMcpProjectMutation(backend, args.projectId, {
          mutatesRenderedTextOrCapture: true
        });
        const updated = await backend.mutateProject(
          args.projectId,
          (current) => reorderScriptBlocksByIds(current, args.blockIds),
          args.expectedUpdatedAt ? { expectedUpdatedAt: args.expectedUpdatedAt } : undefined
        );
        return okStructured({
          projectId: updated.id,
          updatedAt: updated.updatedAt,
          blockOrder: updated.script.blocks.map((b) => ({ id: b.id, title: b.title }))
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 9. estimate_duration
  // ---------------------------------------------------------------------------
  server.registerTool(
    "estimate_duration",
    {
      title: "Estimate Spoken Reading Duration",
      description:
        "Calculates spoken word count and estimated reading time (`MM:SS`) for an existing `projectId`, raw `text`, or `blocks` at a target `wordsPerMinute`. Block titles and stage notes are NEVER counted as spoken words. Pure read-only calculation.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam.optional().describe("Existing project ID to estimate."),
        text: z.string().max(200000).optional().describe("Ad-hoc spoken text to estimate."),
        blocks: z
          .array(
            z.object({
              id: z.string().optional(),
              title: z.string().optional(),
              paragraphs: z.array(z.string())
            })
          )
          .optional()
          .describe("Ad-hoc list of blocks to estimate."),
        wordsPerMinute: z
          .number()
          .int()
          .min(60)
          .max(300)
          .optional()
          .describe("Speaking pace in words per minute (defaults to project WPM or 135).")
      }),
      outputSchema: z.object({
        total: DurationEstimateOutputSchema,
        blocks: z.array(
          z.object({
            blockId: z.string(),
            title: z.string(),
            estimate: DurationEstimateOutputSchema
          })
        )
      })
    },
    async (args) => {
      try {
        if (args.projectId) {
          const proj = await backend.getProject(args.projectId);
          const wpm = args.wordsPerMinute ?? proj.script.targetWordsPerMinute;
          const breakdown = estimateProjectDuration(proj.script.blocks, wpm);
          return okStructured(breakdown);
        }
        const wpm = args.wordsPerMinute ?? 135;
        if (args.blocks && args.blocks.length > 0) {
          const normalized = args.blocks.map((b, i) => ({
            id: b.id ?? `block-${i + 1}`,
            title: b.title ?? `Block ${i + 1}`,
            paragraphs: b.paragraphs
          }));
          return okStructured(estimateProjectDuration(normalized, wpm));
        }
        if (args.text !== undefined) {
          const paragraphs = splitTextToParagraphs(args.text);
          const single = estimateReadingDuration([{ paragraphs }], wpm);
          return okStructured({
            total: single,
            blocks: [
              {
                blockId: "adhoc-1",
                title: "Ad-hoc Text",
                estimate: single
              }
            ]
          });
        }
        throw new StoreError(
          "VALIDATION_FAILED",
          "Provide `projectId`, `blocks`, or `text` to estimate spoken duration."
        );
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 10. list_layout_profiles
  // ---------------------------------------------------------------------------
  server.registerTool(
    "list_layout_profiles",
    {
      title: "List Adaptive Reading Layout Profiles",
      description:
        "Lists all six OpenPrompter reading layout modes ('auto', 'standard', 'notebook', 'mobile', 'desktop', 'hardware') and their default ergonomic profiles. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({}),
      outputSchema: z.object({
        modes: z.array(
          z.object({
            mode: LayoutModeSchema,
            summary: z.string(),
            defaultProfile: LayoutProfileSchema.nullable()
          })
        )
      })
    },
    async () => {
      return okStructured({
        modes: [
          {
            mode: "auto" as const,
            summary:
              "Non-invasively selects 'notebook', 'mobile', or 'desktop' based on viewport dimensions and pointer type.",
            defaultProfile: null
          },
          {
            mode: "standard" as const,
            summary:
              "Classic top status strip with 132x76 top-left preview and reading zone below.",
            defaultProfile: DEFAULT_LAYOUT_PROFILES.standard
          },
          {
            mode: "notebook" as const,
            summary:
              "Places spoken text flush (<20px, default 10px) under top-center laptop camera with narrow centered column and non-overlapping side controls.",
            defaultProfile: DEFAULT_LAYOUT_PROFILES.notebook
          },
          {
            mode: "mobile" as const,
            summary:
              "Portrait bottom touch dock (>=44px) and landscape side rail respecting safe-area insets, independent of recording aspect ratio.",
            defaultProfile: DEFAULT_LAYOUT_PROFILES.mobile
          },
          {
            mode: "desktop" as const,
            summary:
              "Freely adjustable horizontal/vertical reading position and movable 4-corner camera preview for external monitors/webcams.",
            defaultProfile: DEFAULT_LAYOUT_PROFILES.desktop
          },
          {
            mode: "hardware" as const,
            summary:
              "Pure #000000 high-contrast mirror display with hideable chrome for beam-splitter glass teleprompters (zero camera/mic permissions needed).",
            defaultProfile: DEFAULT_LAYOUT_PROFILES.hardware
          }
        ]
      });
    }
  );

  // ---------------------------------------------------------------------------
  // 11. configure_teleprompter
  // ---------------------------------------------------------------------------
  server.registerTool(
    "configure_teleprompter",
    {
      title: "Configure Teleprompter Layout and Continuous Reading Options",
      description:
        "Configures the reading layout mode ('auto', 'standard', 'notebook', 'mobile', 'desktop', 'hardware'), typography, eye-line guide, mirror settings, compact reading, and UX-003 visibility of block titles (`showBlockTitles`) and stage notes (`showBlockNotes`). Safe to apply before or during reading without interrupting recording.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        layoutMode: LayoutModeSchema.optional().describe(
          "Adaptive reading layout ('auto', 'standard', 'notebook', 'mobile', 'desktop', 'hardware')."
        ),
        applyModePresetDefaults: z
          .boolean()
          .optional()
          .describe(
            "When switching to a concrete layoutMode, apply its factory defaults first before applying explicit overrides (default true)."
          ),
        scrollSpeedPxPerSec: z.number().min(4).max(160).optional(),
        fontSizePx: z.number().int().min(18).max(84).optional(),
        lineHeight: z.number().min(1.2).max(2.4).optional(),
        readingWidthPercent: z.number().int().min(28).max(100).optional(),
        horizontalAlign: HorizontalAlignSchema.optional(),
        horizontalOffsetPercent: z.number().min(-35).max(35).optional(),
        verticalOffsetPx: z.number().int().min(0).max(240).optional(),
        guideTopPercent: z.number().int().min(0).max(70).optional(),
        compactReadingMode: z.boolean().optional(),
        mirrorHorizontal: z.boolean().optional(),
        mirrorVertical: z.boolean().optional(),
        showReadingGuide: z.boolean().optional(),
        showPreview: z.boolean().optional(),
        previewPosition: PreviewPositionSchema.optional(),
        preferFullscreen: z.boolean().optional(),
        showBlockTitles: z
          .boolean()
          .optional()
          .describe(
            "Show or hide block titles during reading (default false for uninterrupted speech)."
          ),
        showBlockNotes: z
          .boolean()
          .optional()
          .describe(
            "Show or hide stage notes during reading (default false for uninterrupted speech)."
          ),
        continuousBlocks: z.boolean().optional(),
        expectedUpdatedAt: z.string().optional()
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        teleprompter: TeleprompterPreferencesSchema
      })
    },
    async (args) => {
      try {
        const altersRenderedTextElements =
          args.showBlockTitles !== undefined ||
          args.showBlockNotes !== undefined ||
          args.continuousBlocks !== undefined;
        await assertSafeForMcpProjectMutation(backend, args.projectId, {
          mutatesRenderedTextOrCapture: altersRenderedTextElements
        });
        const updated = await backend.mutateProject(
          args.projectId,
          (current) => {
            let next = current;
            const applyPreset = args.applyModePresetDefaults ?? true;
            if (args.layoutMode && applyPreset) {
              const concrete = ConcreteLayoutModeSchema.safeParse(args.layoutMode);
              if (concrete.success) {
                const preset = getDefaultProfileForMode(concrete.data);
                next = updateTeleprompterPreferences(next, {
                  layoutMode: args.layoutMode,
                  horizontalAlign: preset.horizontalAlign,
                  horizontalOffsetPercent: preset.horizontalOffsetPercent,
                  verticalOffsetPx: preset.verticalOffsetPx,
                  guideTopPercent: preset.guideTopPercent,
                  readingWidthPercent: preset.readingWidthPercent,
                  fontSizePx: preset.fontSizePx,
                  lineHeight: preset.lineHeight,
                  scrollSpeedPxPerSec: preset.scrollSpeedPxPerSec,
                  compactReadingMode: preset.compactReadingMode,
                  mirrorHorizontal: preset.mirrorHorizontal,
                  mirrorVertical: preset.mirrorVertical,
                  showReadingGuide: preset.showReadingGuide,
                  showPreview: preset.showPreview,
                  previewPosition: preset.previewPosition,
                  recordingControlsCollapsed: preset.controlsCollapsed,
                  preferFullscreen: preset.preferFullscreen,
                  showBlockTitles: preset.showBlockTitles,
                  showBlockNotes: preset.showBlockNotes
                });
              }
            }

            return updateTeleprompterPreferences(next, {
              ...(args.layoutMode !== undefined ? { layoutMode: args.layoutMode } : {}),
              ...(args.scrollSpeedPxPerSec !== undefined
                ? { scrollSpeedPxPerSec: args.scrollSpeedPxPerSec }
                : {}),
              ...(args.fontSizePx !== undefined ? { fontSizePx: args.fontSizePx } : {}),
              ...(args.lineHeight !== undefined ? { lineHeight: args.lineHeight } : {}),
              ...(args.readingWidthPercent !== undefined
                ? { readingWidthPercent: args.readingWidthPercent }
                : {}),
              ...(args.horizontalAlign !== undefined
                ? { horizontalAlign: args.horizontalAlign }
                : {}),
              ...(args.horizontalOffsetPercent !== undefined
                ? { horizontalOffsetPercent: args.horizontalOffsetPercent }
                : {}),
              ...(args.verticalOffsetPx !== undefined
                ? { verticalOffsetPx: args.verticalOffsetPx }
                : {}),
              ...(args.guideTopPercent !== undefined
                ? { guideTopPercent: args.guideTopPercent }
                : {}),
              ...(args.compactReadingMode !== undefined
                ? { compactReadingMode: args.compactReadingMode }
                : {}),
              ...(args.mirrorHorizontal !== undefined
                ? { mirrorHorizontal: args.mirrorHorizontal }
                : {}),
              ...(args.mirrorVertical !== undefined ? { mirrorVertical: args.mirrorVertical } : {}),
              ...(args.showReadingGuide !== undefined
                ? { showReadingGuide: args.showReadingGuide }
                : {}),
              ...(args.showPreview !== undefined ? { showPreview: args.showPreview } : {}),
              ...(args.previewPosition !== undefined
                ? { previewPosition: args.previewPosition }
                : {}),
              ...(args.preferFullscreen !== undefined
                ? { preferFullscreen: args.preferFullscreen }
                : {}),
              ...(args.showBlockTitles !== undefined
                ? { showBlockTitles: args.showBlockTitles }
                : {}),
              ...(args.showBlockNotes !== undefined ? { showBlockNotes: args.showBlockNotes } : {}),
              ...(args.continuousBlocks !== undefined
                ? { continuousBlocks: args.continuousBlocks }
                : {})
            });
          },
          args.expectedUpdatedAt ? { expectedUpdatedAt: args.expectedUpdatedAt } : undefined
        );

        return okStructured({
          projectId: updated.id,
          updatedAt: updated.updatedAt,
          teleprompter: updated.teleprompter
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 12. get_teleprompter_config
  // ---------------------------------------------------------------------------
  server.registerTool(
    "get_teleprompter_config",
    {
      title: "Get Teleprompter Layout & Reading Configuration",
      description:
        "Returns the current reading layout and teleprompter settings of a project. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        teleprompter: TeleprompterPreferencesSchema
      })
    },
    async ({ projectId }) => {
      try {
        const proj = await backend.getProject(projectId);
        return okStructured({
          projectId: proj.id,
          updatedAt: proj.updatedAt,
          teleprompter: proj.teleprompter
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 13. configure_recording
  // ---------------------------------------------------------------------------
  server.registerTool(
    "configure_recording",
    {
      title: "Configure Suggested Recording Settings",
      description:
        "Pre-configures capture mode ('video', 'audio', 'silent', 'screen_cam', 'screen_mic', 'screen_only', or 'prompter_only' for read-only rehearsal), optional system audio ('captureSystemAudio'), aspect ratio ('16:9', '9:16', '4:3', '3:4', '1:1', '21:9', 'custom'), requested resolution (480..2160), FPS (24/30/60), countdown, and optional reading speed/font size. NEVER activates screen, camera, or microphone; blocked while an active recording is in progress.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        mode: RecordingModeSchema.optional().describe(
          "'video' (camera+mic), 'audio' (mic only), 'silent' (camera without audio), 'screen_cam' (screen+camera+mic), 'screen_mic' (screen+mic), 'screen_only' (screen without mic), or 'prompter_only' (read-only mode without media hardware)."
        ),
        captureSystemAudio: z
          .boolean()
          .optional()
          .describe("Request system/tab audio in screen capture modes when supported by browser."),
        aspect: AspectRatioPresetSchema.optional(),
        customRatioWidth: z.number().int().min(1).max(100).optional(),
        customRatioHeight: z.number().int().min(1).max(100).optional(),
        quality: QualityTierSchema.optional().describe(
          "Requested base resolution (480, 720, 1080, 1440, 2160)."
        ),
        fps: FrameRatePresetSchema.optional().describe("Requested frame rate (24, 30, or 60)."),
        mirrorPreview: z
          .boolean()
          .optional()
          .describe("Mirror camera visually in local preview without flipping shared screen."),
        mirrorRecordedVideo: z
          .boolean()
          .optional()
          .describe("Mirror camera in the recorded output file (independent of local preview)."),
        floatingCameraVisible: z
          .boolean()
          .optional()
          .describe("Show or hide floating camera overlay in 'screen_cam' mode."),
        floatingCameraShape: FloatingCameraShapeSchema.optional().describe(
          "Floating camera shape: 'circle' (default) or 'rounded_rect'."
        ),
        floatingCameraCorner: PreviewPositionSchema.optional().describe(
          "Floating camera corner: 'bottom-right' (default), 'bottom-left', 'top-right', or 'top-left'."
        ),
        floatingCameraSize: FloatingCameraSizePresetSchema.optional().describe(
          "Floating camera size preset: 'small' (15%), 'medium' (22%, default), 'large' (32%), or 'custom'."
        ),
        floatingCameraCustomScalePct: z
          .number()
          .int()
          .min(10)
          .max(48)
          .optional()
          .describe("Custom floating camera size percentage (10..48) when size='custom'."),
        floatingCameraMarginPct: z
          .number()
          .min(1)
          .max(12)
          .optional()
          .describe("Floating camera margin from screen edges in percent (1..12, default 3)."),
        autoScrollOnRecord: z.boolean().optional(),
        countdownSeconds: z.number().int().min(0).max(10).optional(),
        scrollSpeedPxPerSec: z.number().min(4).max(160).optional(),
        fontSizePx: z.number().int().min(18).max(84).optional(),
        expectedUpdatedAt: z.string().optional()
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        recommendedView: z.enum(["studio", "prompter"]),
        recordingConfig: RecordingConfigSchema,
        targetDimensions: z.object({
          width: z.number().int().nonnegative(),
          height: z.number().int().nonnegative()
        }),
        requiresUserAuthorizationInUi: z.literal(true)
      })
    },
    async (args) => {
      try {
        await assertSafeForMcpProjectMutation(backend, args.projectId, {
          mutatesRenderedTextOrCapture: true
        });

        const isPrompterOnly = args.mode === "prompter_only";
        const captureMode: CaptureMode | undefined =
          args.mode && args.mode !== "prompter_only" ? args.mode : undefined;

        const updated = await backend.mutateProject(
          args.projectId,
          (current) => {
            let next = updateRecordingConfig(current, {
              ...(captureMode !== undefined ? { mode: captureMode } : {}),
              ...(args.captureSystemAudio !== undefined
                ? { captureSystemAudio: args.captureSystemAudio }
                : {}),
              ...(args.aspect !== undefined ? { aspect: args.aspect } : {}),
              ...(args.customRatioWidth !== undefined
                ? { customRatioWidth: args.customRatioWidth }
                : {}),
              ...(args.customRatioHeight !== undefined
                ? { customRatioHeight: args.customRatioHeight }
                : {}),
              ...(args.quality !== undefined ? { quality: args.quality } : {}),
              ...(args.fps !== undefined ? { fps: args.fps } : {}),
              ...(args.mirrorPreview !== undefined ? { mirrorPreview: args.mirrorPreview } : {}),
              ...(args.mirrorRecordedVideo !== undefined
                ? { mirrorRecordedVideo: args.mirrorRecordedVideo }
                : {}),
              ...(args.floatingCameraVisible !== undefined
                ? { floatingCameraVisible: args.floatingCameraVisible }
                : {}),
              ...(args.floatingCameraShape !== undefined
                ? { floatingCameraShape: args.floatingCameraShape }
                : {}),
              ...(args.floatingCameraCorner !== undefined
                ? { floatingCameraCorner: args.floatingCameraCorner }
                : {}),
              ...(args.floatingCameraSize !== undefined
                ? { floatingCameraSize: args.floatingCameraSize }
                : {}),
              ...(args.floatingCameraCustomScalePct !== undefined
                ? { floatingCameraCustomScalePct: args.floatingCameraCustomScalePct }
                : {}),
              ...(args.floatingCameraMarginPct !== undefined
                ? { floatingCameraMarginPct: args.floatingCameraMarginPct }
                : {}),
              ...(args.autoScrollOnRecord !== undefined
                ? { autoScrollOnRecord: args.autoScrollOnRecord }
                : {}),
              ...(args.countdownSeconds !== undefined
                ? { countdownSeconds: args.countdownSeconds }
                : {}),
              ...(args.scrollSpeedPxPerSec !== undefined
                ? { scrollSpeedPxPerSec: args.scrollSpeedPxPerSec }
                : {}),
              ...(args.fontSizePx !== undefined ? { fontSizePx: args.fontSizePx } : {})
            });

            if (args.scrollSpeedPxPerSec !== undefined || args.fontSizePx !== undefined) {
              next = updateTeleprompterPreferences(next, {
                ...(args.scrollSpeedPxPerSec !== undefined
                  ? { scrollSpeedPxPerSec: args.scrollSpeedPxPerSec }
                  : {}),
                ...(args.fontSizePx !== undefined ? { fontSizePx: args.fontSizePx } : {})
              });
            }
            return next;
          },
          args.expectedUpdatedAt ? { expectedUpdatedAt: args.expectedUpdatedAt } : undefined
        );

        const dims =
          updated.recordingConfig.mode === "audio"
            ? { width: 0, height: 0 }
            : calculateTargetDimensions({
                aspect: updated.recordingConfig.aspect,
                quality: updated.recordingConfig.quality,
                customRatioWidth: updated.recordingConfig.customRatioWidth,
                customRatioHeight: updated.recordingConfig.customRatioHeight
              });

        return okStructured({
          projectId: updated.id,
          updatedAt: updated.updatedAt,
          recommendedView: isPrompterOnly ? ("prompter" as const) : ("studio" as const),
          recordingConfig: updated.recordingConfig,
          targetDimensions: dims,
          requiresUserAuthorizationInUi: true as const
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 14. get_recording_config
  // ---------------------------------------------------------------------------
  server.registerTool(
    "get_recording_config",
    {
      title: "Get Project Recording Configuration",
      description:
        "Returns the current `recordingConfig` of a project and its calculated target pixel dimensions. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam
      }),
      outputSchema: z.object({
        projectId: z.string(),
        updatedAt: z.string(),
        recordingConfig: RecordingConfigSchema,
        targetDimensions: z.object({
          width: z.number().int().nonnegative(),
          height: z.number().int().nonnegative()
        })
      })
    },
    async ({ projectId }) => {
      try {
        const proj = await backend.getProject(projectId);
        const dims =
          proj.recordingConfig.mode === "audio"
            ? { width: 0, height: 0 }
            : calculateTargetDimensions({
                aspect: proj.recordingConfig.aspect,
                quality: proj.recordingConfig.quality,
                customRatioWidth: proj.recordingConfig.customRatioWidth,
                customRatioHeight: proj.recordingConfig.customRatioHeight
              });
        return okStructured({
          projectId: proj.id,
          updatedAt: proj.updatedAt,
          recordingConfig: proj.recordingConfig,
          targetDimensions: dims
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 15. open_teleprompter
  // ---------------------------------------------------------------------------
  server.registerTool(
    "open_teleprompter",
    {
      title: "Open Project in OpenPrompter Browser UI",
      description:
        "Opens or focuses the specified project in the local OpenPrompter Web UI (`http://127.0.0.1:<port>`) in 'studio' (recording setup), 'prompter' (read-only teleprompter), or 'editor' view. Privacy boundary: this tool NEVER activates the camera, microphone, or recording — the user reviews the prepared settings and physically clicks Enable/Record in the browser.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        blockId: SafeIdParam.optional().describe("Optional initial block ID to select."),
        view: z
          .enum(["studio", "prompter", "editor"])
          .optional()
          .describe(
            "Target UI workspace view: 'studio' (recording setup ready for user camera authorization, default) or 'prompter' (teleprompter-only reading) or 'editor'."
          ),
        openBrowser: z
          .boolean()
          .optional()
          .describe(
            "Launch the OS default browser if no tab is currently connected (default true)."
          )
      }),
      outputSchema: z.object({
        projectId: z.string(),
        view: z.enum(["studio", "prompter", "editor"]),
        localUrl: z.string(),
        browserLaunched: z.boolean(),
        deliveredToConnectedTabs: z.number().int().nonnegative(),
        connectedBrowserClients: z.number().int().nonnegative(),
        requiresUserGestureForMedia: z.literal(true)
      })
    },
    async (args) => {
      try {
        const safeProjId = assertSafeIdentifier(args.projectId, "projectId");
        const view: BrowserWorkspaceView = args.view ?? "studio";
        const result = await backend.requestBrowserOpen({
          projectId: safeProjId,
          ...(args.blockId ? { blockId: assertSafeIdentifier(args.blockId, "blockId") } : {}),
          view,
          openSystemBrowser: args.openBrowser ?? true
        });
        return okStructured({
          projectId: safeProjId,
          view,
          localUrl: result.url,
          browserLaunched: result.browserLaunched,
          deliveredToConnectedTabs: result.deliveredToConnectedTabs,
          connectedBrowserClients: result.connectedBrowserClients,
          requiresUserGestureForMedia: true as const
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 16. get_recording_status
  // ---------------------------------------------------------------------------
  server.registerTool(
    "get_recording_status",
    {
      title: "Get Live Browser & Recording Session Status",
      description:
        "Returns the real-time connection state of the browser bridge and current recording status (`idle`, `devices_ready`, `countdown`, `recording`, `review`), including honest sensor diagnostics (`requested` vs `actualSensor` vs `output`) when devices have been activated by the user. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam.optional()
      }),
      outputSchema: z.object({
        state: SessionStateEnum,
        activeProjectId: z.string().nullable(),
        activeBlockId: z.string().nullable(),
        elapsedSeconds: z.number().nonnegative(),
        bridgeConnected: z.boolean(),
        connectedBrowserClients: z.number().int().nonnegative(),
        bridgeRole: z.enum(["leader", "proxy"]),
        bridgePort: z.number().int().nonnegative(),
        hasUnsyncedLocalEdits: z.boolean().optional(),
        diagnostics: MediaStreamDiagnosticsSchema.nullable()
      })
    },
    async (args) => {
      try {
        const status = await backend.getRecordingStatus(args.projectId);
        return okStructured(status);
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // 17. export_project
  // ---------------------------------------------------------------------------
  server.registerTool(
    "export_project",
    {
      title: "Export Project as JSON or Structured Markdown",
      description:
        "Serializes a stored project into `openprompter.project.v1` JSON or structured Markdown with YAML frontmatter so the user can share it or import it offline into standalone `openprompter.html`. Does not write arbitrary filesystem paths. Read-only.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: z.object({
        projectId: SafeIdParam,
        format: z
          .enum(["json", "markdown"])
          .optional()
          .describe("Export format: 'json' (default, openprompter.project.v1) or 'markdown'.")
      }),
      outputSchema: z.object({
        projectId: z.string(),
        format: z.enum(["json", "markdown"]),
        suggestedFilename: z.string(),
        content: z.string()
      })
    },
    async (args) => {
      try {
        const project = await backend.getProject(args.projectId);
        const fmt = args.format ?? "json";
        const content =
          fmt === "markdown" ? exportProjectToMarkdown(project) : exportProjectToJson(project);
        const suggestedFilename =
          fmt === "markdown" ? `${project.id}.md` : `${project.id}.openprompter.json`;
        return okStructured({
          projectId: project.id,
          format: fmt,
          suggestedFilename,
          content
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  return server;
}
