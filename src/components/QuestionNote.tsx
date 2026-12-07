'use client';

import { useEffect, useRef, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { getQuestionNote, saveQuestionNote } from '@/app/dashboard/notes-actions';
import { Textarea } from '@/components/ui/textarea';

/**
 * Nota personal de una pregunta (p. ej. «por qué fallé»). Se guarda al salir del campo.
 * Si la pregunta no tiene nota, se muestra solo el enlace «Añadir nota» (no ocupa sitio en el examen).
 */
export default function QuestionNote({ questionId, disabled }: { questionId: string; disabled?: boolean }) {
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState('');
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'ok' | 'error'>('idle');
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;
    setNote(''); setSaved(''); setStatus('idle'); setOpen(false);
    if (disabled) return;
    getQuestionNote(questionId).then(n => {
      if (cancelled) return;
      setNote(n); setSaved(n);
      if (n) setOpen(true);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [questionId, disabled]);

  async function save() {
    if (note.trim() === saved.trim()) {
      if (!note.trim()) setOpen(false);
      return;
    }
    setStatus('saving');
    const ok = await saveQuestionNote(questionId, note).catch(() => false);
    if (ok) {
      setSaved(note); setStatus('ok');
      if (!note.trim()) setOpen(false);
    } else setStatus('error');
  }

  if (disabled) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => { setOpen(true); requestAnimationFrame(() => areaRef.current?.focus()); }}
        className="mt-3 inline-flex items-center gap-1.5 rounded-full px-1 py-1 text-[12.5px] font-semibold text-secondary outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40"
      >
        <NotebookPen className="size-3.5" aria-hidden="true" /> Añadir nota
      </button>
    );
  }

  return (
    <div className="anim-expand mt-3">
      <label htmlFor={`note-${questionId}`} className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
        <NotebookPen className="size-3.5" aria-hidden="true" />
        Mi nota {status === 'saving' && '· guardando…'}{status === 'ok' && '· guardada'}{status === 'error' && '· no se pudo guardar'}
      </label>
      <Textarea
        ref={areaRef}
        id={`note-${questionId}`}
        className="min-h-16"
        placeholder="Apunta por qué fallaste o un truco para recordarlo…"
        value={note}
        maxLength={2000}
        onChange={e => setNote(e.target.value)}
        onBlur={save}
      />
    </div>
  );
}
