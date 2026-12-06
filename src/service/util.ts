/** 公共工具：时间（UTC）、ID、数值处理。 */

export const nowIso = (): string => new Date().toISOString();

/** 单调性较好的随机 ID（时间前缀 + 随机后缀），与 ULID 同思路。 */
export const newId = (): string => {
  const time = Date.now().toString(36).toUpperCase().padStart(10, '0');
  const rand = cryptoRandomHex(10);
  return `${time}${rand}`;
};

const cryptoRandomHex = (bytes: number): string => {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase().slice(0, bytes * 2);
};

export const clampProgress = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
};

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

export const truncate = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;

export const taskKeyOf = (n: number): string => `WB-${String(n).padStart(4, '0')}`;

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message: string): HttpError => new HttpError(400, 'BAD_REQUEST', message);
export const notFound = (message = '未找到'): HttpError => new HttpError(404, 'NOT_FOUND', message);
export const conflict = (message: string): HttpError => new HttpError(409, 'VERSION_CONFLICT', message);
export const forbidden = (message: string): HttpError => new HttpError(403, 'FORBIDDEN', message);
