import cors from 'cors';
import express from 'express';

import { errorHandler } from './errors.js';
import { authRouter } from './routes/auth.js';
import { classesRouter } from './routes/classes.js';
import { assessmentsRouter } from './routes/assessments.js';
import { materialsRouter } from './routes/materials.js';
import { notesRouter } from './routes/notes.js';
import { flashcardsRouter } from './routes/flashcards.js';
import {
  schedulesRouter,
  classSchedulesRouter,
} from './routes/schedules.js';

export const app = express();

// Pengembangan: semua origin diizinkan. Persempit saat deployment.
app.use(cors());
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authRouter);
app.use('/api/schedules', schedulesRouter);
app.use('/api/classes', classSchedulesRouter);
app.use('/api/classes', materialsRouter);
app.use('/api/classes', assessmentsRouter);
app.use('/api/notes', notesRouter);
app.use('/api/flashcards', flashcardsRouter);
app.use('/api/classes', classesRouter);

app.use((req, res) =>
  res.status(404).json({ code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.' }),
);
app.use(errorHandler);
