import type { Json } from './snapshot.js';

const object = (v: Json): v is Record<string, Json> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
export function mergeConfiguration(
  ...layers: Record<string, Json>[]
): Record<string, Json> {
  const result: Record<string, Json> = Object.create(null) as Record<
    string,
    Json
  >;
  for (const layer of layers)
    for (const [key, value] of Object.entries(layer)) {
      const previous = result[key];
      result[key] =
        previous !== undefined && object(previous) && object(value)
          ? mergeConfiguration(previous, value)
          : structuredClone(value);
    }
  return result;
}
