import { randomUUID } from 'node:crypto';
import { AppError } from '../server/core.js';
import { createApp } from '../server/app.js';

export const createDispatcher = createApp;
export function createHandler(options = {}) {
  let dispatch;
  return async function handler(req, res) {
    const requestId = randomUUID();
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Request-Id', requestId); res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false, error: { code: 'METHOD', message: 'POST 요청을 사용해 주세요.', requestId } }); }
    try {
      dispatch ||= createApp(options);
      if (!/^application\/json(?:;|$)/i.test(String(req.headers?.['content-type'] || ''))) throw new AppError('CONTENT_TYPE', 'JSON 요청을 사용해 주세요.', 415);
      if (Number(req.headers?.['content-length'] || 0) > 100000) throw new AppError('VALIDATION', '요청 내용이 너무 깁니다.', 413);
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { throw new AppError('VALIDATION', '요청 형식이 올바르지 않습니다.'); } }
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string' || JSON.stringify(body).length > 100000) throw new AppError('VALIDATION', '요청 형식을 확인해 주세요.');
      const result = await dispatch(body, req, res); return res.status(200).json({ ok: true, ...result });
    } catch (error) {
      const known = error instanceof AppError || (typeof error?.code === 'string' && typeof error?.message === 'string' && !(error instanceof TypeError) && !(error instanceof RangeError) && error.code !== 'ERR_INVALID_ARG_TYPE' && /^[A-Z_]+$/.test(error.code));
      const code = known ? error.code : 'SERVER';
      if (!known) console.error(JSON.stringify({ requestId, code, message: String(error?.message || '').slice(0, 200) }));
      return res.status(known ? (error.status || 400) : 503).json({ ok: false, error: { code, message: known ? error.message : '사이트 서버가 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.', requestId } });
    }
  };
}
export default createHandler();
