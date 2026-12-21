import type { DataSerializer, SsrPayload } from '../shared/types';

export interface ReadSsrDataOptions {
  id?: string;
  serializer?: DataSerializer;
  remove?: boolean;
  document?: Document;
}

/**
 * Read and validate the serialized SSR payload embedded in
 * `<script id="__CONTROL_SSR_DATA__" type="application/json">`.
 * Returns `null` when missing, unparseable, or invalid.
 */
export function readSsrData<TData = unknown>(options: ReadSsrDataOptions = {}): SsrPayload<TData> | null {
  const doc = options.document ?? document;
  const el = doc.getElementById(options.id ?? '__CONTROL_SSR_DATA__');
  if (!el) return null;

  const raw = el.textContent;
  if (options.remove) el.remove();
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = options.serializer ? options.serializer.parse(raw) : JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if ((record.v !== undefined && record.v !== 1) || typeof record.path !== 'string') {
    return null;
  }

  return parsed as SsrPayload<TData>;
}
