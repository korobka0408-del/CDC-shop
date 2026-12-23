import type { Request, Response } from 'express';
import app from '../server';

export default function handler(req: Request, res: Response) {
  try {
    return app(req, res);
  } catch (err) {
    console.error('[CDC Vercel API handler error]', err);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: 'Тимчасова помилка сервера API.',
      });
    }
  }
}
