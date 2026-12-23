import express from 'express';
import { createApiRouter } from '../server/router';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));
app.use(createApiRouter());

export default app;
