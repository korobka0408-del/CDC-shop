import { authenticateAdminAsync, getAdminSettingsResponse } from '../../server/store';
import { readJsonBody, sendJson, type VercelRequest, type VercelResponse } from '../_http';

/**
 * Lightweight standalone Vercel Serverless Function for administrator authentication.
 * Verifies credentials strictly on the server (syncing hashed credentials from Google Sheet when configured).
 * Uses zero Express, zero Vite, and zero filesystem writes.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { success: false, error: 'Метод не підтримується.' });
    return;
  }

  try {
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      sendJson(res, bodyResult.status, { success: false, error: bodyResult.error });
      return;
    }

    const login = typeof bodyResult.data.login === 'string' ? bodyResult.data.login : '';
    const password = typeof bodyResult.data.password === 'string' ? bodyResult.data.password : '';
    const result = await authenticateAdminAsync(login, password);

    if (!result.ok) {
      sendJson(res, 401, { success: false, error: result.error });
      return;
    }

    sendJson(res, 200, {
      success: true,
      token: result.token,
      admin: result.admin,
      settings: getAdminSettingsResponse(result.admin.id),
    });
  } catch (err) {
    console.error('[CDC api/admin/login error]', err);
    sendJson(res, 500, { success: false, error: 'Тимчасова помилка авторизації. Спробуйте ще раз.' });
  }
}
