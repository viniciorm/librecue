import type { ScriptBlock } from "./schemas.js";

export interface DurationEstimate {
  wordCount: number;
  characterCount: number;
  paragraphCount: number;
  wordsPerMinute: number;
  estimatedSeconds: number;
  formattedTime: string;
}

export interface ProjectDurationBreakdown {
  total: DurationEstimate;
  blocks: Array<{
    blockId: string;
    title: string;
    estimate: DurationEstimate;
  }>;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function formatSecondsToClock(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function estimateReadingDuration(
  blocks: Pick<ScriptBlock, "paragraphs">[],
  wordsPerMinute = 135,
  pausePerParagraphSeconds = 0.6
): DurationEstimate {
  if (wordsPerMinute <= 0) {
    throw new RangeError("wordsPerMinute must be greater than zero.");
  }

  let wordCount = 0;
  let characterCount = 0;
  let paragraphCount = 0;

  for (const block of blocks) {
    for (const paragraph of block.paragraphs) {
      const clean = paragraph.trim();
      if (!clean) continue;
      paragraphCount += 1;
      characterCount += clean.length;
      wordCount += countWords(clean);
    }
  }

  const speakingSeconds = (wordCount / wordsPerMinute) * 60;
  const pauseSeconds = paragraphCount > 1 ? (paragraphCount - 1) * pausePerParagraphSeconds : 0;
  const estimatedSeconds = wordCount === 0 ? 0 : Math.ceil(speakingSeconds + pauseSeconds);

  return {
    wordCount,
    characterCount,
    paragraphCount,
    wordsPerMinute,
    estimatedSeconds,
    formattedTime: formatSecondsToClock(estimatedSeconds)
  };
}

export function estimateProjectDuration(
  blocks: Pick<ScriptBlock, "id" | "title" | "paragraphs">[],
  wordsPerMinute = 135,
  pausePerParagraphSeconds = 0.6
): ProjectDurationBreakdown {
  const perBlock = blocks.map((block) => ({
    blockId: block.id,
    title: block.title,
    estimate: estimateReadingDuration([block], wordsPerMinute, pausePerParagraphSeconds)
  }));

  return {
    total: estimateReadingDuration(blocks, wordsPerMinute, pausePerParagraphSeconds),
    blocks: perBlock
  };
}
