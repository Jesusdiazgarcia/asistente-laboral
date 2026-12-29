import { getAppSetting, getDb, setAppSetting } from '../db';
import { buildCandidateContext } from '../candidate';
import { computePreferenceBoost, getPreferences } from '../preferences';
import { opportunity } from '../opportunities';
import { safeJsonParse, sha256 } from '../utils/text';
import { generateTailoredCv, resolveGeneratedCv } from './generator';
import type { CompatibilityDetails, JobRecord } from '../types';

type Draft = { id: number; title: string; company: string | null; score: number; downloadUrl: string };
let running: Promise<Draft[]> | undefined;

export function prepareShortlist() {
  running ??= prepare().finally(() => { running = undefined; });
  return running;
}

async function prepare(): Promise<Draft[]> {
  const ctx = await buildCandidateContext();
  if (!ctx.cvText) return [];
  const prefs = await getPreferences();
  const rows: JobRecord[] = await getDb().all(
    `SELECT * FROM job_offers WHERE status IN ('Pendiente','Guardada','PorPostular')
     AND COALESCE(is_duplicate,0) = 0 AND compatibility_score >= 85 AND length(trim(summary)) >= 100
     AND compatibility_profile_hash = ? AND compatibility_cv_hash = ?
     AND COALESCE(availability_status,'') NOT IN ('Vencida','Posiblemente vencida')
     AND (expires_at IS NULL OR datetime(expires_at) > datetime('now'))
     AND datetime(COALESCE(published_at,created_at)) BETWEEN datetime('now','-30 days') AND datetime('now')
     ORDER BY id DESC`, [ctx.profileHash,ctx.cvHash]);
  const now = Date.now();
  const top = rows.flatMap(job => {
    const details = safeJsonParse<CompatibilityDetails | null>(job.compatibility_details, null);
    if (!details?.review || details.review.warnings.length || details.review.checks.length) return [];
    return [{job, rank: opportunity(job, details, computePreferenceBoost(job, prefs).boost, now).priority}];
  }).sort((x,y) => y.rank-x.rank).slice(0,3);
  const drafts: Draft[] = [];
  for (const {job} of top) {
    const key = 'cv-draft-' + job.id;
    const hash = sha256(JSON.stringify([ctx.profile, ctx.cvHash, job.title, job.company, job.summary, job.technologies]));
    const cached = safeJsonParse<{hash:string; fileName:string} | null>(await getAppSetting(key), null);
    let file = cached?.hash === hash && resolveGeneratedCv(cached.fileName) ? cached.fileName : null;
    if (!file) {
      file = (await generateTailoredCv(job, ctx.profile)).fileName;
      await setAppSetting(key, JSON.stringify({hash, fileName:file}));
    }
    drafts.push({id:job.id, title:job.title, company:job.company, score:job.compatibility_score!,
      downloadUrl:'/api/cv/generated/' + encodeURIComponent(file)});
  }
  return drafts;
}
