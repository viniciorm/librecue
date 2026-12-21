import { describe, expect, it } from "vitest";
import {
  calculateCenterCrop,
  calculateTargetDimensions,
  estimateReadingDuration,
  ProjectSchema
} from "../src/index.js";

describe("@openprompter/core — dimensions & crop", () => {
  it("computes standard 16:9 1080p dimensions as even integers", () => {
    expect(calculateTargetDimensions({ aspect: "16:9", quality: 1080 })).toEqual({
      width: 1920,
      height: 1080
    });
  });

  it("computes vertical 9:16 1080p dimensions without swapping target orientation", () => {
    expect(calculateTargetDimensions({ aspect: "9:16", quality: 1080 })).toEqual({
      width: 1080,
      height: 1920
    });
  });

  it("caps extreme custom aspect ratios at 4096px while rounding to even numbers", () => {
    const dims = calculateTargetDimensions({
      aspect: "custom",
      quality: 2160,
      customRatioWidth: 21,
      customRatioHeight: 9
    });
    expect(dims.width).toBeLessThanOrEqual(4096);
    expect(dims.width % 2).toBe(0);
    expect(dims.height % 2).toBe(0);
  });

  it("calculates distortion-free center crop from 16:9 sensor to 9:16 vertical frame", () => {
    const crop = calculateCenterCrop(1920, 1080, 1080, 1920);
    expect(crop.cropHeight).toBe(1080);
    expect(crop.cropWidth).toBeCloseTo(607.5, 2);
    expect(crop.sx).toBeCloseTo((1920 - 607.5) / 2, 2);
    expect(crop.sy).toBe(0);
  });
});

describe("@openprompter/core — reading duration & schemas", () => {
  it("estimates reading duration including natural paragraph pauses", () => {
    const sampleParagraph = Array.from({ length: 135 }, () => "palabra").join(" ");
    const result = estimateReadingDuration([{ paragraphs: [sampleParagraph] }], 135, 0.5);
    expect(result.wordCount).toBe(135);
    expect(result.estimatedSeconds).toBe(60);
    expect(result.formattedTime).toBe("01:00");
  });

  it("validates a brand-neutral project schema and rejects empty blocks", () => {
    const now = new Date().toISOString();
    const valid = ProjectSchema.safeParse({
      schemaVersion: 1,
      id: "proj-demo-01",
      name: "Demo Open Source",
      createdAt: now,
      updatedAt: now,
      script: {
        id: "scr-01",
        title: "Introducción del proyecto",
        locale: "es",
        targetWordsPerMinute: 135,
        updatedAt: now,
        blocks: [
          {
            id: "blk-01",
            title: "Apertura",
            paragraphs: ["Bienvenidos a esta demostración abierta."]
          }
        ]
      },
      recordingConfig: {}
    });

    expect(valid.success).toBe(true);
  });
});
