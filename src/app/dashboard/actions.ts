'use server';

import { createClient } from '@/lib/supabase/server';
import { fetchAllIds } from '@/lib/fetch-all';
import type { Question, ExamAttempt, BankMeta, FinishExamPayload } from '@/lib/exam-types';
import { shuffle, scoreAttempt, applyAttemptToStats, nextSrsState } from '@/lib/exam-utils';
import { getNotesCount } from './notes-actions';
import { hasPushSubscription } from './push-actions';

export async function getBankMeta(): Promise<BankMeta> {
  const supabase = await createClient();

  // Se usa una función de Postgres que agrupa dentro de la base de datos, así que
  // solo vuelven unas pocas filas de resumen (no las miles de preguntas una por
  // una) -- evita el límite de 1000 filas por consulta de Supabase.
  const { data: rows, error } = await supabase.rpc('question_bank_breakdown');
  if (error) throw new Error(error.message);

  const sourceCounts = new Map<string, number>();
  const topicCounts = new Map<string, number>();
  let total = 0;
  (rows ?? []).forEach((r: { source: string; topic: string; cnt: number }) => {
    sourceCounts.set(r.source, (sourceCounts.get(r.source) ?? 0) + Number(r.cnt));
    topicCounts.set(r.topic, (topicCounts.get(r.topic) ?? 0) + Number(r.cnt));
    total += Number(r.cnt);
  });

  return {
    total,
    sources: [...sourceCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    topics: [...topicCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  };
}

/**
 * Cuántas preguntas del banco (o de un filtro de fuente/tema concreto) ya se
 * han usado en algún examen normal (gastan ciclo) y cuántas quedan pendientes.
 */
export async function getCycleProgress(params?: {
  source?: string | null;
  topic?: string | null;
}): Promise<{ total: number; unseen: number }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  // Camino rápido (sin filtros): dos conteos en la base de datos en vez de paginar todos los IDs.
  if (!params?.source && !params?.topic) {
    const [{ count: total, error: e1 }, { count: seen, error: e2 }] = await Promise.all([
      supabase.from('questions').select('id', { count: 'exact', head: true }),
      supabase.from('question_stats').select('question_id', { count: 'exact', head: true })
        .eq('user_id', user.id).not('last_seen_at', 'is', null),
    ]);
    if (!e1 && !e2 && total !== null && seen !== null) {
      return { total, unseen: Math.max(total - seen, 0) };
    }
  }

  const poolIds = await fetchAllIds(supabase, 'questions', {
    source: params?.source, topic: params?.topic,
  });
  if (poolIds.length === 0) return { total: 0, unseen: 0 };

  const seenIds = await fetchAllIds(supabase, 'question_stats', {
    userId: user.id, onlySeen: true,
  });
  const seenSet = new Set(seenIds);
  const seenCount = poolIds.filter(id => seenSet.has(id)).length;

  return { total: poolIds.length, unseen: Math.max(poolIds.length - seenCount, 0) };
}

/**
 * Genera un examen priorizando preguntas nunca vistas o vistas hace más tiempo
 * (equivalente al "ciclo de no repetición" de la versión offline, pero sin
 * necesidad de reiniciar nada a mano: al ordenar por última vez vista, las
 * preguntas ya usadas hace mucho vuelven a aparecer solas cuando se agotan
 * las nuevas).
 */
export async function startExam(params: {
  numQuestions: number;
  source?: string | null;
  topic?: string | null;
}): Promise<Question[]> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const poolIds = await fetchAllIds(supabase, 'questions', {
    source: params.source, topic: params.topic,
  });
  if (poolIds.length === 0) return [];

  // Últimas veces vistas del usuario para TODO el pool (no solo 1000).
  const lastSeen = new Map<string, string | null>();
  const PAGE = 1000;
  for (let from = 0; from < poolIds.length; from += PAGE) {
    const chunk = poolIds.slice(from, from + PAGE);
    const { data: statsRows } = await supabase
      .from('question_stats')
      .select('question_id, last_seen_at')
      .eq('user_id', user.id)
      .in('question_id', chunk);
    (statsRows ?? []).forEach(r => lastSeen.set(r.question_id, r.last_seen_at));
  }

  // Aleatoriza primero, y luego ordena de forma estable por última vez vista:
  // así los empates (todas las nunca vistas) quedan en orden aleatorio,
  // y las ya vistas hace más tiempo van apareciendo antes que las recientes.
  const ordered = shuffle(poolIds).sort((a, b) => {
    const ta = lastSeen.get(a) ? new Date(lastSeen.get(a)!).getTime() : -Infinity;
    const tb = lastSeen.get(b) ? new Date(lastSeen.get(b)!).getTime() : -Infinity;
    return ta - tb;
  });

  const chosenIds = ordered.slice(0, Math.min(params.numQuestions, ordered.length));

  const { data: questions } = await supabase
    .from('questions')
    .select('*')
    .in('id', chosenIds);

  // Reordena el resultado según el orden ya decidido (in() no garantiza orden).
  const byId = new Map((questions ?? []).map(q => [q.id, q as Question]));
  return chosenIds.map(id => byId.get(id)!).filter(Boolean);
}

export async function startReviewExam(questionIds: string[]): Promise<Question[]> {
  const supabase = await createClient();
  const { data: questions } = await supabase.from('questions').select('*').in('id', questionIds);
  const byId = new Map((questions ?? []).map(q => [q.id, q as Question]));
  return questionIds.map(id => byId.get(id)!).filter(Boolean);
}

/** Tope de preguntas por examen que acepta el servidor (el simulacro más largo ronda las 150). */
const MAX_EXAM_QUESTIONS = 400;
const ANSWER_LETTERS = new Set(['A', 'B', 'C', 'D']);

/**
 * Valida y normaliza lo que manda el navegador: tamaños acotados, respuestas A-D o en blanco
 * (si faltan respuestas al final, p. ej. se acabó el tiempo, cuentan como en blanco).
 */
function normalizePayload(p: FinishExamPayload): FinishExamPayload {
  const bad = () => { throw new Error('Examen no válido'); };
  if (!p || !Array.isArray(p.questionIds) || p.questionIds.length === 0 || p.questionIds.length > MAX_EXAM_QUESTIONS) bad();
  if (!p.questionIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 64)) bad();
  if (typeof p.clientUuid !== 'string' || p.clientUuid.length === 0 || p.clientUuid.length > 64) bad();
  const rawAnswers = Array.isArray(p.answers) ? p.answers : [];
  if (rawAnswers.length > p.questionIds.length) bad();
  const answers = p.questionIds.map((_, i) => {
    const a = rawAnswers[i];
    return typeof a === 'string' && ANSWER_LETTERS.has(a) ? a : null;
  });
  const flagged = Array.isArray(p.flaggedIds) ? p.flaggedIds.filter(id => typeof id === 'string' && id.length <= 64).slice(0, MAX_EXAM_QUESTIONS) : [];
  const clip = (s: unknown) => (typeof s === 'string' ? s.slice(0, 200) : null);
  return {
    ...p,
    answers,
    correctByQuestion: p.questionIds.map((_, i) => !!p.correctByQuestion?.[i]),
    flaggedIds: flagged,
    durationMs: Math.max(0, Math.min(Number(p.durationMs) || 0, 24 * 60 * 60 * 1000)),
    passMark: Math.max(0, Math.min(Number(p.passMark) || 0, 100)),
    penalty: Math.max(0, Math.min(Number(p.penalty) || 0, 1)),
    source: clip(p.source),
    topic: clip(p.topic),
    affectsCycle: !!p.affectsCycle,
  };
}

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function finishExam(rawPayload: FinishExamPayload): Promise<ExamAttempt> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const payload = normalizePayload(rawPayload);
  const uniqueIds = [...new Set(payload.questionIds)];

  // Los aciertos se recalculan aquí contra el banco (no se fía de lo que diga el navegador).
  // Si una pregunta ya no existe en el banco, se usa el valor que mandó el cliente.
  const correctLetter = new Map<string, string>();
  for (const ids of chunks(uniqueIds, 100)) {
    const { data } = await supabase.from('questions').select('id, correct').in('id', ids);
    for (const q of data ?? []) correctLetter.set(q.id, q.correct);
  }
  payload.correctByQuestion = payload.questionIds.map((id, i) => {
    const letter = correctLetter.get(id);
    return letter ? payload.answers[i] === letter : payload.correctByQuestion[i];
  });

  const { total, correct, incorrect, blank, score } = scoreAttempt(payload);

  const { data: attempt, error } = await supabase
    .from('exam_attempts')
    .insert({
      user_id: user.id,
      question_ids: payload.questionIds,
      answers: payload.answers,
      total, correct, incorrect, blank, score,
      pass_mark: payload.passMark,
      duration_ms: payload.durationMs,
      flagged_ids: payload.flaggedIds,
      source_filter: payload.source,
      topic_filter: payload.topic,
      client_uuid: payload.clientUuid,
      affects_cycle: payload.affectsCycle,
    })
    .select()
    .single();

  if (error) {
    // Violación de unicidad en client_uuid (código Postgres estable 23505): este intento
    // ya se guardó en un envío anterior (p. ej. se cortó la conexión justo tras recibir la
    // respuesta). Se codifica en el propio mensaje porque las Server Actions de Next solo
    // garantizan que .message sobrevive al cruzar al cliente, no propiedades como .code.
    if (error.code === '23505') throw new Error('DUPLICATE_CLIENT_UUID');
    throw new Error(error.message);
  }

  // Actualiza estadísticas por pregunta. El contador de aciertos (para el repaso
  // inteligente y las estadísticas de acierto) se actualiza siempre, en cualquier
  // tipo de examen. La marca de "última vez vista" que rige el ciclo de
  // no-repetición SOLO se actualiza cuando el examen se termina de verdad
  // (aparece en el historial) y era un examen normal generado desde cero --
  // ni un examen abandonado a medias ni un repaso de falladas/marcadas/repaso
  // inteligente/repetición cuentan para el ciclo.
  // La repetición espaciada (interval_days/ease/due_at) vive en columnas de la migración 10.
  // Si todavía no está aplicada en Supabase se omite sin romper el examen.
  // Todo en bloque: una lectura de las estadísticas existentes y una escritura (antes eran
  // dos consultas por pregunta, una detrás de otra).
  type StatRow = { question_id: string; seen: number; correct: number; last_seen_at: string | null; interval_days?: number | null; ease?: number | null };
  const existingById = new Map<string, StatRow>();
  for (const ids of chunks(uniqueIds, 100)) {
    const { data } = await supabase.from('question_stats').select('*').eq('user_id', user.id).in('question_id', ids);
    for (const row of (data ?? []) as StatRow[]) existingById.set(row.question_id, row);
  }

  // Si una pregunta saliera repetida en el mismo examen, se encadenan sus actualizaciones.
  const next = new Map<string, StatRow & { due_at?: string | null }>();
  payload.questionIds.forEach((qId, i) => {
    const prev = next.get(qId) ?? existingById.get(qId) ?? null;
    const wasCorrect = payload.correctByQuestion[i];
    next.set(qId, {
      question_id: qId,
      ...applyAttemptToStats(prev, wasCorrect, payload.affectsCycle),
      ...nextSrsState(prev, wasCorrect),
    });
  });
  const rows = [...next.values()].map(r => ({ user_id: user.id, ...r }));

  const { error: srsError } = await supabase.from('question_stats').upsert(rows, { onConflict: 'user_id,question_id' });
  if (srsError) {
    // Sin la migración 10 (columnas de repetición espaciada) se guardan solo las básicas.
    const basic = rows.map(({ user_id, question_id, seen, correct, last_seen_at }) => ({ user_id, question_id, seen, correct, last_seen_at }));
    const { error } = await supabase.from('question_stats').upsert(basic, { onConflict: 'user_id,question_id' });
    if (error) throw new Error(error.message);
  }

  return attempt as ExamAttempt;
}

/**
 * Borrar un examen deshace exactamente lo que finishExam() sumó al completarlo:
 * descuenta seen/correct de question_stats, y si el intento contaba para el ciclo
 * (affects_cycle), recalcula last_seen_at a partir de los demás intentos del usuario
 * que también afecten al ciclo y toquen esa pregunta (o la deja sin ver si no queda
 * ninguno). La corrección de cada respuesta se recalcula contra la pregunta actual del
 * banco -- si el admin ha editado la respuesta correcta desde entonces, el descuento de
 * "correct" puede no coincidir exactamente con lo que se sumó en su momento.
 */
export async function deleteExamAttempt(id: string): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const { data: attempt, error: fetchError } = await supabase
    .from('exam_attempts')
    .select('question_ids, answers, affects_cycle')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!attempt) return;

  const questionIds: string[] = attempt.question_ids ?? [];
  const answers: (string | null)[] = attempt.answers ?? [];
  const uniqueIds = [...new Set(questionIds)];

  if (uniqueIds.length > 0) {
    const { data: questionRows } = await supabase
      .from('questions')
      .select('id, correct')
      .in('id', uniqueIds);
    const correctByQuestion = new Map((questionRows ?? []).map(q => [q.id, q.correct]));

    const { data: statsRows } = await supabase
      .from('question_stats')
      .select('question_id, seen, correct, last_seen_at')
      .eq('user_id', user.id)
      .in('question_id', uniqueIds);
    const statsByQuestion = new Map((statsRows ?? []).map(s => [s.question_id, s]));

    // Nº de veces que cada pregunta aparece en este intento (y cuántas fueron correctas),
    // para descontar seen/correct exactamente lo que se sumó al completarlo.
    const deltaSeen = new Map<string, number>();
    const deltaCorrect = new Map<string, number>();
    for (let i = 0; i < questionIds.length; i++) {
      const qId = questionIds[i];
      deltaSeen.set(qId, (deltaSeen.get(qId) ?? 0) + 1);
      if (answers[i] && answers[i] === correctByQuestion.get(qId)) {
        deltaCorrect.set(qId, (deltaCorrect.get(qId) ?? 0) + 1);
      }
    }

    const othersByQuestion = new Map<string, string[]>();
    if (attempt.affects_cycle) {
      const uniqueIdSet = new Set(uniqueIds);
      const { data: others } = await supabase
        .from('exam_attempts')
        .select('question_ids, created_at')
        .eq('user_id', user.id)
        .eq('affects_cycle', true)
        .neq('id', id)
        .overlaps('question_ids', uniqueIds);
      for (const o of others ?? []) {
        for (const qId of o.question_ids as string[]) {
          if (!uniqueIdSet.has(qId)) continue;
          const list = othersByQuestion.get(qId) ?? [];
          list.push(o.created_at);
          othersByQuestion.set(qId, list);
        }
      }
    }

    const updates = uniqueIds.map(qId => {
      const existing = statsByQuestion.get(qId);
      const seen = Math.max(0, (existing?.seen ?? 0) - (deltaSeen.get(qId) ?? 0));
      const correct = Math.max(0, (existing?.correct ?? 0) - (deltaCorrect.get(qId) ?? 0));
      let last_seen_at = existing?.last_seen_at ?? null;
      if (attempt.affects_cycle) {
        const others = othersByQuestion.get(qId) ?? [];
        last_seen_at = others.length ? others.reduce((max, d) => (d > max ? d : max)) : null;
      }
      return { user_id: user.id, question_id: qId, seen, correct, last_seen_at };
    });

    const { error: upsertError } = await supabase
      .from('question_stats')
      .upsert(updates, { onConflict: 'user_id,question_id' });
    if (upsertError) throw new Error(upsertError.message);
  }

  const { error: deleteError } = await supabase
    .from('exam_attempts')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);
  if (deleteError) throw new Error(deleteError.message);
}

export async function getHistory(limit = 50): Promise<ExamAttempt[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('exam_attempts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []) as ExamAttempt[];
}

export type TopicMastery = {
  topic: string;
  /** % de aciertos sobre todas las respuestas en este tema. */
  accuracy: number;
  /** Respuestas dadas en total (con repeticiones). */
  answers: number;
  /** Preguntas distintas del tema que ya has visto. */
  seenQuestions: number;
  /** Preguntas del tema en el banco. */
  totalQuestions: number;
};

export type Coverage = {
  seenQuestions: number;
  totalQuestions: number;
  /** Preguntas nuevas por día en los últimos 14 días (media). */
  newPerDay: number;
  daysLeft: number | null;
  /** Preguntas distintas vistas el día de la convocatoria si mantienes el ritmo. */
  projected: number | null;
};

export type StudyStats = {
  overallAccuracy: number | null;
  totalAnswered: number;
  topicRows: TopicMastery[];
  coverage: Coverage | null;
};

export async function getStudyStats(): Promise<StudyStats> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const statRows: { question_id: string; seen: number; correct: number }[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data } = await supabase
      .from('question_stats')
      .select('question_id, seen, correct')
      .eq('user_id', user.id)
      .range(from, from + PAGE - 1);
    if (!data || data.length === 0) break;
    statRows.push(...data);
    if (data.length < PAGE) break;
  }

  const totalAnswered = statRows.reduce((s, r) => s + r.seen, 0);
  const totalCorrect = statRows.reduce((s, r) => s + r.correct, 0);
  const overallAccuracy = totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : null;

  if (statRows.length === 0) return { overallAccuracy, totalAnswered, topicRows: [], coverage: null };

  const qIds = statRows.map(r => r.question_id);
  const topicById = new Map<string, string>();
  for (let i = 0; i < qIds.length; i += PAGE) {
    const chunk = qIds.slice(i, i + PAGE);
    const { data: qRows } = await supabase.from('questions').select('id, topic').in('id', chunk);
    (qRows ?? []).forEach(q => topicById.set(q.id, q.topic));
  }

  // Preguntas del banco por tema (la función agrupa en la BD: sin el límite de 1000 filas).
  const totalByTopic = new Map<string, number>();
  const { data: breakdown } = await supabase.rpc('question_bank_breakdown');
  (breakdown ?? []).forEach((r: { topic: string; cnt: number }) => {
    totalByTopic.set(r.topic, (totalByTopic.get(r.topic) ?? 0) + Number(r.cnt));
  });
  const totalQuestions = [...totalByTopic.values()].reduce((s, n) => s + n, 0);

  const byTopic = new Map<string, { answers: number; correct: number; distinct: number }>();
  statRows.forEach(r => {
    const topic = topicById.get(r.question_id) ?? 'General / otros';
    const entry = byTopic.get(topic) ?? { answers: 0, correct: 0, distinct: 0 };
    entry.answers += r.seen;
    entry.correct += r.correct;
    if (r.seen > 0) entry.distinct += 1;
    byTopic.set(topic, entry);
  });

  const topicRows: TopicMastery[] = [...byTopic.entries()]
    .filter(([, v]) => v.answers > 0)
    .map(([topic, v]) => ({
      topic,
      accuracy: Math.round((v.correct / v.answers) * 100),
      answers: v.answers,
      seenQuestions: v.distinct,
      totalQuestions: totalByTopic.get(topic) ?? v.distinct,
    }))
    .sort((a, b) => a.accuracy - b.accuracy);

  // Ritmo: preguntas vistas por primera vez en los últimos 14 días, según los exámenes terminados.
  const seenQuestions = statRows.filter(r => r.seen > 0).length;
  const { data: profile } = await supabase.from('profiles').select('exam_date').eq('id', user.id).maybeSingle();
  const attempts: { question_ids: string[]; created_at: string }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data } = await supabase
      .from('exam_attempts')
      .select('question_ids, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (!data || data.length === 0) break;
    attempts.push(...(data as { question_ids: string[]; created_at: string }[]));
    if (data.length < PAGE) break;
  }
  const firstSeen = new Map<string, number>();
  attempts.forEach(a => {
    const when = new Date(a.created_at).getTime();
    (a.question_ids as string[]).forEach(id => { if (!firstSeen.has(id)) firstSeen.set(id, when); });
  });
  const windowMs = 14 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const newInWindow = [...firstSeen.values()].filter(ts => now - ts <= windowMs).length;
  const newPerDay = Math.round((newInWindow / 14) * 10) / 10;

  let daysLeft: number | null = null;
  let projected: number | null = null;
  if (profile?.exam_date) {
    const target = new Date(profile.exam_date + 'T00:00:00');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    daysLeft = Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
    if (daysLeft > 0) projected = Math.min(totalQuestions, Math.round(seenQuestions + newPerDay * daysLeft));
  }

  return {
    overallAccuracy, totalAnswered, topicRows,
    coverage: { seenQuestions, totalQuestions, newPerDay, daysLeft, projected },
  };
}

/**
 * Repaso inteligente: prioriza las preguntas con peor ratio de aciertos
 * (de entre las que el usuario ya ha visto al menos una vez).
 */
export async function startSmartReview(params: {
  numQuestions: number;
  source?: string | null;
  topic?: string | null;
}): Promise<Question[]> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const statRows: { question_id: string; seen: number; correct: number }[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data } = await supabase
      .from('question_stats')
      .select('question_id, seen, correct')
      .eq('user_id', user.id)
      .gt('seen', 0)
      .range(from, from + PAGE - 1);
    if (!data || data.length === 0) break;
    statRows.push(...data);
    if (data.length < PAGE) break;
  }

  if (statRows.length === 0) return [];

  const candidateIds = new Set<string>();
  for (let i = 0; i < statRows.length; i += PAGE) {
    const chunk = statRows.slice(i, i + PAGE).map(r => r.question_id);
    let qQuery = supabase.from('questions').select('id').in('id', chunk);
    if (params.source) qQuery = qQuery.eq('source', params.source);
    if (params.topic) qQuery = qQuery.eq('topic', params.topic);
    const { data: candidateRows } = await qQuery;
    (candidateRows ?? []).forEach(r => candidateIds.add(r.id));
  }

  const weak = statRows
    .filter(r => candidateIds.has(r.question_id))
    .map(r => ({ id: r.question_id, weakness: 1 - r.correct / r.seen }))
    .sort((a, b) => b.weakness - a.weakness);

  if (weak.length === 0) return [];

  // Entre las peores, un poco de aleatoriedad para no repasar siempre en el mismo orden exacto.
  const poolSize = Math.min(weak.length, Math.max(params.numQuestions * 3, params.numQuestions));
  const pool = shuffle(weak.slice(0, poolSize));
  const chosenIds = pool.slice(0, Math.min(params.numQuestions, pool.length)).map(w => w.id);

  const { data: questions } = await supabase.from('questions').select('*').in('id', chosenIds);
  const byId = new Map((questions ?? []).map(q => [q.id, q as Question]));
  return chosenIds.map(id => byId.get(id)!).filter(Boolean);
}

export async function searchQuestions(params: {
  query: string;
  source?: string | null;
  topic?: string | null;
}): Promise<Question[]> {
  if (params.query.trim().length < 2) return [];
  const supabase = await createClient();
  // El texto va entre comillas dobles (escapando \ y ") para que comas, paréntesis o puntos
  // no rompan ni alteren el filtro de PostgREST.
  const q = params.query.trim().slice(0, 100).replace(/[\\"]/g, m => '\\' + m);
  const pat = `"%${q}%"`;
  const fields = ['question', 'option_a', 'option_b', 'option_c', 'option_d', 'explanation'];
  let query = supabase
    .from('questions')
    .select('*')
    .or(fields.map(f => `${f}.ilike.${pat}`).join(','))
    .limit(30);
  if (params.source) query = query.eq('source', params.source);
  if (params.topic) query = query.eq('topic', params.topic);
  const { data } = await query;
  return (data ?? []) as Question[];
}

export type StreakInfo = {
  current: number;      // días consecutivos actuales
  longest: number;      // mejor racha histórica
  todayDone: boolean;   // ¿hoy ya hay un examen completado?
  frozenAvailable: boolean; // ¿puede "perdonar" un día ya? (true si current >= 3 y no se gastó en 14d)
};

/**
 * Calcula la racha de días consecutivos con al menos un exam_attempt. Permite 1 día de
 * "perdón" (streak freeze) una vez cada 14 días si la racha es >=3, inspirado en Duolingo.
 * Pensado para ser llamado desde el dashboard; no toca la base de datos.
 */
export async function getStreak(): Promise<StreakInfo> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const { data } = await supabase
    .from('exam_attempts')
    .select('created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(500);
  if (!data || data.length === 0) {
    return { current: 0, longest: 0, todayDone: false, frozenAvailable: false };
  }

  // Convertimos cada timestamp a su "día local" en formato YYYY-MM-DD, deduplicamos.
  const days = new Set<string>();
  for (const row of data) {
    const d = new Date(row.created_at);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    days.add(key);
  }
  const sortedDesc = [...days].sort().reverse();

  const todayKey = (() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();
  const yesterdayKey = (() => {
    const d = new Date(); d.setDate(d.getDate() - 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();
  const todayDone = days.has(todayKey);

  // Racha actual: ancla hoy si está, si no, ayer (racha mantenida pero sin estudiar hoy).
  let anchor = todayDone ? todayKey : (days.has(yesterdayKey) ? yesterdayKey : null);
  let current = 0;
  if (anchor) {
    const anchorDate = new Date(anchor);
    for (let i = 0; i < 365; i++) {
      const d = new Date(anchorDate); d.setDate(anchorDate.getDate() - i);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      if (days.has(key)) current++;
      else break;
    }
  }

  // Mejor racha histórica: recorremos el conjunto de días en orden descendente agrupando
  // en secuencias consecutivas.
  let longest = 0;
  let prev: string | null = null;
  let run = 0;
  const sortedAsc = [...days].sort();
  for (const day of sortedAsc) {
    if (prev) {
      const pd = new Date(prev); pd.setDate(pd.getDate() + 1);
      const expected = pd.getFullYear() + '-' + String(pd.getMonth() + 1).padStart(2, '0') + '-' + String(pd.getDate()).padStart(2, '0');
      run = day === expected ? run + 1 : 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prev = day;
  }

  // "Comodín" conceptual: solo lo decimos informativamente; no persistimos un contador
  // (haría falta otra tabla). Lo mostramos siempre que la racha actual sea >=3.
  const frozenAvailable = current >= 3;

  return { current, longest, todayDone, frozenAvailable };
}

export async function setExamDate(date: string | null): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Fecha no válida');

  // Función de la migración 12: cambia SOLO exam_date de tu perfil (el UPDATE directo de
  // profiles está reservado al admin por RLS y para un usuario normal no hacía nada).
  const { error: rpcError } = await supabase.rpc('set_exam_date', { p_date: date });
  if (!rpcError) return;

  // Sin la migración 12: UPDATE directo (solo funciona para el admin). Se comprueba que haya
  // cambiado una fila para no fingir que se guardó.
  const { data, error } = await supabase
    .from('profiles')
    .update({ exam_date: date })
    .eq('id', user.id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error('No se pudo guardar la fecha (falta aplicar la migración 12 en Supabase).');
}

export async function reportQuestionError(questionId: string, reason: string): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const trimmed = String(reason ?? '').trim().slice(0, 2000);
  if (!trimmed) throw new Error('Escribe qué está mal en la pregunta.');

  const { error } = await supabase.from('question_reports').insert({
    question_id: questionId,
    user_id: user.id,
    reason: trimmed,
  });
  if (error) throw new Error(error.message);
}


/**
 * Simulacro oficial: todas las preguntas de UNA fuente (un examen real), en su orden original
 * (columna `position`, migración 10; si no está rellena cae a created_at/id).
 * No gasta el ciclo de no-repetición (se trata como un repaso).
 */
export async function startOfficialExam(source: string): Promise<Question[]> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const all: Question[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from('questions').select('*').eq('source', source);
    const withPosition = await supabase.from('questions').select('position').limit(1);
    query = withPosition.error
      ? query.order('created_at', { ascending: true }).order('id', { ascending: true })
      : query.order('position', { ascending: true, nullsFirst: false }).order('id', { ascending: true });
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    all.push(...((data ?? []) as Question[]));
    if (!data || data.length < PAGE) break;
  }
  return all;
}

/** Preguntas "para hoy" según la repetición espaciada (due_at vencido). */
export async function getDueCount(): Promise<number> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 0;
  const { count, error } = await supabase
    .from('question_stats')
    .select('question_id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .lte('due_at', new Date().toISOString());
  if (error) return 0; // migración 10 sin aplicar
  return count ?? 0;
}

export async function startDueReview(numQuestions: number): Promise<Question[]> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  const { data: due, error } = await supabase
    .from('question_stats')
    .select('question_id')
    .eq('user_id', user.id)
    .lte('due_at', new Date().toISOString())
    .order('due_at', { ascending: true })
    .limit(numQuestions);
  if (error || !due || due.length === 0) return [];
  return startReviewExam(due.map(r => r.question_id));
}

export type ActivityRow = { created_at: string; total: number; correct?: number; score?: number };

/** Exámenes completados en los últimos `days` días (para el mapa de actividad y el objetivo diario). */
export async function getActivity(days = 140): Promise<ActivityRow[]> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const since = new Date(Date.now() - (days + 1) * 24 * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from('exam_attempts')
    .select('created_at, total, correct, score')
    .eq('user_id', user.id)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(3000);
  return (data ?? []) as ActivityRow[];
}

/**
 * Sesión de refuerzo: mezcla lo que toca repasar hoy (repetición espaciada) con las preguntas
 * que más fallas, en una sola tanda corta. No gasta el ciclo de no-repetición.
 */
export async function startBoostSession(numQuestions = 20): Promise<Question[]> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const chosen: string[] = [];
  const taken = new Set<string>();
  const add = (ids: string[], max: number) => {
    for (const id of ids) {
      if (chosen.length >= max) break;
      if (!taken.has(id)) { taken.add(id); chosen.push(id); }
    }
  };

  // 1) Lo que toca repasar hoy (hasta la mitad de la sesión). Si la migración 10 no está, se omite.
  const { data: due, error } = await supabase
    .from('question_stats')
    .select('question_id')
    .eq('user_id', user.id)
    .lte('due_at', new Date().toISOString())
    .order('due_at', { ascending: true })
    .limit(Math.ceil(numQuestions / 2));
  if (!error && due) add(due.map(r => r.question_id), Math.ceil(numQuestions / 2));

  // 2) Las más falladas, hasta completar la sesión.
  const statRows: { question_id: string; seen: number; correct: number }[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data } = await supabase
      .from('question_stats')
      .select('question_id, seen, correct')
      .eq('user_id', user.id)
      .gt('seen', 0)
      .range(from, from + PAGE - 1);
    if (!data || data.length === 0) break;
    statRows.push(...data);
    if (data.length < PAGE) break;
  }
  const weak = statRows
    .filter(r => r.correct < r.seen && !taken.has(r.question_id))
    .map(r => ({ id: r.question_id, weakness: 1 - r.correct / r.seen }))
    .sort((a, b) => b.weakness - a.weakness);
  const pool = shuffle(weak.slice(0, Math.max(numQuestions * 3, numQuestions)));
  add(pool.map(w => w.id), numQuestions);

  if (chosen.length === 0) return [];
  const { data: questions } = await supabase.from('questions').select('*').in('id', chosen);
  const byId = new Map((questions ?? []).map(q => [q.id, q as Question]));
  return shuffle(chosen.map(id => byId.get(id)!).filter(Boolean));
}

// ---------------------------------------------------------------------------------------------
// Carga agrupada de la portada. Las Server Actions de una página se ejecutan de una en una, así
// que 8 llamadas sueltas iban en fila. Estas dos lanzan sus consultas en paralelo en el servidor:
// primero lo ligero y visible (ciclo, repasos, racha…) y después lo pesado (historial, estadísticas).
// Cada parte tiene su valor por defecto: si una falla, el resto llega igual.
// ---------------------------------------------------------------------------------------------

export type HomeSnapshot = {
  cycle: { total: number; unseen: number } | null;
  dueCount: number;
  notesCount: number;
  streak: StreakInfo | null;
  pushEnabled: boolean;
};

export async function getHomeSnapshot(): Promise<HomeSnapshot> {
  const [cycle, dueCount, notesCount, streak, pushEnabled] = await Promise.all([
    getCycleProgress().catch(() => null),
    getDueCount().catch(() => 0),
    getNotesCount().catch(() => 0),
    getStreak().catch(() => null),
    hasPushSubscription().catch(() => false),
  ]);
  return { cycle, dueCount, notesCount, streak, pushEnabled };
}

export type ProgressSnapshot = {
  history: ExamAttempt[] | null;
  stats: StudyStats | null;
  activity: ActivityRow[] | null;
};

export async function getProgressSnapshot(): Promise<ProgressSnapshot> {
  const [history, stats, activity] = await Promise.all([
    getHistory().catch(() => null),
    getStudyStats().catch(() => null),
    getActivity().catch(() => null),
  ]);
  return { history, stats, activity };
}
