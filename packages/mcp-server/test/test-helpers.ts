import { EXCHANGE_FORMAT_ID } from "@openprompter/core";

export function EXCHANGED_FORMAT_CHECK(rawJson: string): boolean {
  const parsed = JSON.parse(rawJson) as { format?: string; schemaVersion?: number };
  return parsed.format === EXCHANGE_FORMAT_ID && parsed.schemaVersion === 1;
}
