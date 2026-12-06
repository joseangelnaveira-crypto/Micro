'use server';

import { createClient } from '@/lib/supabase/server';
import type { Question } from '@/lib/exam-types';

// Notas personales por pregunta (tabla question_notes, migración 11). Si la migración no está
// aplicada todavía, las funciones devuelven vacío/false en vez de romper el examen.

export async function getQuestionNote(questionId: string): Promise<string> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return '';
  const { data, error } = await supabase
    .from('question_notes')
    .select('note')
    .eq('user_id', user.id)
    .eq('question_id', questionId)
    .maybeSingle();
  if (error) return '';
  return data?.note ?? '';
}

export async function saveQuestionNote(questionId: string, note: string): Promise<boolean> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const text = note.trim();
  if (!text) {
    const { error } = await supabase.from('question_notes').delete().eq('user_id', user.id).eq('question_id', questionId);
    return !error;
  }
  const { error } = await supabase.from('question_notes').upsert(
    { user_id: user.id, question_id: questionId, note: text.slice(0, 2000), updated_at: new Date().toISOString() },
    { onConflict: 'user_id,question_id' }
  );
  return !error;
}

/** Cuántas preguntas tienen una nota tuya (0 si la migración 11 no está aplicada). */
export async function getNotesCount(): Promise<number> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 0;
  const { count, error } = await supabase
    .from('question_notes')
    .select('question_id', { count: 'exact', head: true })
    .eq('user_id', user.id);
  if (error) return 0;
  return count ?? 0;
}

/** Las preguntas en las que escribiste una nota (las editadas más recientemente primero, hasta 200). */
export async function startNotesReview(): Promise<Question[]> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data: notes, error } = await supabase
    .from('question_notes')
    .select('question_id')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
    .limit(200);
  if (error || !notes || notes.length === 0) return [];
  const ids = notes.map(n => n.question_id);
  const { data: questions } = await supabase.from('questions').select('*').in('id', ids);
  const byId = new Map((questions ?? []).map(q => [q.id, q as Question]));
  return ids.map(id => byId.get(id)!).filter(Boolean);
}

