import type { ScriptBlock } from "./schemas.js";

export interface DurationEstimate {
  wordCount: number;
  characterCount: number;
  wordsPerMinute: number;
  estimatedSeconds: number;
  formattedTime: string;
}

/**
 * Estima el tiempo de lectura natural de un texto o conjunto de bloques de guion.
 * Velocidad oral estándar de referencia en teleprompter: 130-145 palabras por minuto.
 */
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
  const estimatedSeconds = Math.ceil(speakingSeconds + pauseSeconds);

  return {
    wordCount,
    characterCount,
    wordsPerMinute,
    estimatedSeconds,
    formattedTime: formatSecondsToClock(estimatedSeconds)
  };
}
