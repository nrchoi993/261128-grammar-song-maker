// Shared storage for classes and learner records.
// Production: Upstash Redis REST API (Vercel Marketplace → Upstash for Redis sets KV_REST_API_URL / KV_REST_API_TOKEN).
// Local development and tests: an in-process memory store with the same command subset.
import { AppError } from './core.js';

export function storeConfig(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '';
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function createRedisStore({ url, token, fetchFn = fetch }) {
  async function exec(commands) {
    if (!commands.length) return [];
    let response;
    try {
      response = await fetchFn(`${url}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands.map(command => command.map(String))),
        signal: AbortSignal.timeout(8000),
      });
    } catch { throw new AppError('STORE_NETWORK', '수업 저장소에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', 503); }
    if (response.status === 401 || response.status === 403) throw new AppError('STORE_AUTH', '수업 저장소 인증 정보를 확인해 주세요. (KV_REST_API_TOKEN)', 503);
    if (!response.ok) throw new AppError('STORE_UNAVAILABLE', '수업 저장소가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.', 503);
    const body = await response.json();
    if (!Array.isArray(body)) throw new AppError('STORE_UNAVAILABLE', '수업 저장소 응답을 읽지 못했습니다.', 503);
    return body.map(item => { if (item?.error) throw new AppError('STORE_COMMAND', '수업 저장소 명령을 처리하지 못했습니다.', 503); return item?.result ?? null; });
  }
  return { kind: 'redis', exec };
}

/** Minimal Redis emulation (strings, hashes, lists, expiry) shared by tests and local dev. */
export function createMemoryStore({ now = () => Date.now() } = {}) {
  const data = new Map();
  const expiry = new Map();
  const live = key => { const at = expiry.get(key); if (at && at <= now()) { data.delete(key); expiry.delete(key); } return data.get(key); };
  const hash = key => { let value = live(key); if (!(value instanceof Map)) { value = new Map(); data.set(key, value); } return value; };
  const list = key => { let value = live(key); if (!Array.isArray(value)) { value = []; data.set(key, value); } return value; };
  const run = ([name, ...args]) => {
    const command = String(name).toUpperCase();
    const [key] = args;
    switch (command) {
      case 'GET': { const value = live(key); return typeof value === 'string' ? value : null; }
      case 'MGET': return args.map(item => { const value = live(item); return typeof value === 'string' ? value : null; });
      case 'SET': {
        const options = args.slice(2).map(String);
        if (options.some(option => option.toUpperCase() === 'NX') && live(key) !== undefined) return null;
        data.set(key, String(args[1])); expiry.delete(key);
        const ex = options.findIndex(option => option.toUpperCase() === 'EX');
        if (ex >= 0) expiry.set(key, now() + Number(options[ex + 1]) * 1000);
        return 'OK';
      }
      case 'DEL': { let count = 0; for (const item of args) { if (live(item) !== undefined) count++; data.delete(item); expiry.delete(item); } return count; }
      case 'EXISTS': return args.filter(item => live(item) !== undefined).length;
      case 'HSET': { const map = hash(key); let added = 0; for (let i = 1; i < args.length; i += 2) { if (!map.has(String(args[i]))) added++; map.set(String(args[i]), String(args[i + 1])); } return added; }
      case 'HSETNX': { const map = hash(key); if (map.has(String(args[1]))) return 0; map.set(String(args[1]), String(args[2])); return 1; }
      case 'HGET': { const value = live(key); return value instanceof Map ? value.get(String(args[1])) ?? null : null; }
      case 'HMGET': { const value = live(key); return args.slice(1).map(field => value instanceof Map ? value.get(String(field)) ?? null : null); }
      case 'HGETALL': { const value = live(key); return value instanceof Map ? [...value.entries()].flat() : []; }
      case 'HDEL': { const value = live(key); if (!(value instanceof Map)) return 0; let count = 0; for (const field of args.slice(1)) if (value.delete(String(field))) count++; return count; }
      case 'HLEN': { const value = live(key); return value instanceof Map ? value.size : 0; }
      case 'LPUSH': { const value = list(key); value.unshift(...args.slice(1).map(String).reverse()); return value.length; }
      case 'LTRIM': { const value = list(key); const start = Number(args[1]), stop = Number(args[2]); data.set(key, value.slice(start, stop < 0 ? value.length + stop + 1 : stop + 1)); return 'OK'; }
      case 'LRANGE': { const value = live(key); if (!Array.isArray(value)) return []; const start = Number(args[1]), stop = Number(args[2]); return value.slice(start, stop < 0 ? value.length + stop + 1 : stop + 1); }
      case 'EXPIRE': { if (live(key) === undefined) return 0; expiry.set(key, now() + Number(args[1]) * 1000); return 1; }
      case 'INCR': { const value = Number(live(key) || 0) + 1; data.set(key, String(value)); return value; }
      default: throw new Error(`Unsupported command ${command}`);
    }
  };
  return { kind: 'memory', exec: async commands => commands.map(run), data };
}

let shared;
/** One store per process. Without Redis settings the memory store keeps data only while the process lives. */
export function storeFromEnv(env = process.env) {
  if (shared) return shared;
  const config = storeConfig(env);
  shared = config ? createRedisStore(config) : createMemoryStore();
  return shared;
}

/** Small typed helpers over exec(). */
export function db(store) {
  const one = async command => (await store.exec([command]))[0];
  const parse = value => { if (value === null || value === undefined) return null; try { return JSON.parse(value); } catch { return null; } };
  const pairs = flat => { const out = {}; if (Array.isArray(flat)) for (let i = 0; i < flat.length; i += 2) out[flat[i]] = parse(flat[i + 1]); else if (flat && typeof flat === 'object') for (const [k, v] of Object.entries(flat)) out[k] = parse(v); return out; };
  return {
    exec: commands => store.exec(commands),
    one,
    parse,
    pairs,
    getJSON: async key => parse(await one(['GET', key])),
    setJSON: (key, value) => one(['SET', key, JSON.stringify(value)]),
    hgetJSON: async (key, field) => parse(await one(['HGET', key, field])),
    hgetallJSON: async key => pairs(await one(['HGETALL', key])),
  };
}
