import { Router } from 'express';
import { z } from 'zod';
import { detectLanguageFromText } from '../../i18n/languageDetector.ts';
import {
  getSignLanguageFeasibilityStudy,
  getWorldwideLanguageStats,
  lookupWorldwideLanguage,
  searchWorldwideLanguages,
} from '../languageCatalogService.ts';

export const languageRouter = Router();

// GET /api/languages/stats — Exact verified ISO 639-3 & UI coverage counts
languageRouter.get('/stats', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.json(getWorldwideLanguageStats());
});

// GET /api/languages/sign-study — Sign Language Video/Gesture Feasibility Study
languageRouter.get('/sign-study', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.json(getSignLanguageFeasibilityStudy());
});

// GET /api/languages/search — Search across all 7,867+ ISO 639-3 languages & regional dialects
languageRouter.get('/search', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
  const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
  const validFilters = new Set(['all', 'full', 'regional', 'dialect', 'indigenous', 'historical', 'sign']);
  const filter = (validFilters.has(rawFilter) ? rawFilter : 'all') as
    | 'all'
    | 'full'
    | 'regional'
    | 'dialect'
    | 'indigenous'
    | 'historical'
    | 'sign';
  const rawDir = typeof req.query.dir === 'string' ? req.query.dir : 'all';
  const dir = (rawDir === 'rtl' || rawDir === 'ltr' ? rawDir : 'all') as 'rtl' | 'ltr' | 'all';
  const limit = Number(req.query.limit) || 60;
  const offset = Number(req.query.offset) || 0;

  const result = searchWorldwideLanguages({ q, filter, dir, limit, offset });
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.json(result);
});

// POST /api/languages/detect — Deterministic zero-cost automatic language & dialect detection
languageRouter.post('/detect', (req, res) => {
  const schema = z.object({
    text: z.string().min(1).max(15000),
    fallbackCode: z.string().max(16).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid text input for language detection.' });
  }
  const detected = detectLanguageFromText(parsed.data.text, parsed.data.fallbackCode || 'ar');
  return res.json({ detected });
});

// GET /api/languages/:code — Lookup any single language by BCP-47, ISO 639-1, or ISO 639-3 code
languageRouter.get('/:code', (req, res) => {
  const code = String(req.params.code || '').slice(0, 24);
  const entry = lookupWorldwideLanguage(code);
  if (!entry) {
    return res.status(404).json({ error: 'Language code not found in ISO 639-3 registry.' });
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.json({ language: entry });
});
