import type { ExamAttempt } from './exam-types';

export type AchievementIcon = 'flag' | 'flame' | 'target' | 'trophy' | 'star' | 'book' | 'zap' | 'medal';

export type Achievement = {
  id: string;
  title: string;
  desc: string;
  icon: AchievementIcon;
  unlocked: boolean;
  /** Progreso hacia el logro (solo los que se miden con un número). */
  progress?: { current: number; goal: number };
};

export type AchievementInput = {
  history: Pick<ExamAttempt, 'score' | 'pass_mark'>[];
  totalAnswered: number;
  currentStreak: number;
  longestStreak: number;
  topics: { accuracy: number; answers: number }[];
};

function counted(id: string, title: string, desc: string, icon: AchievementIcon, current: number, goal: number): Achievement {
  return { id, title, desc, icon, unlocked: current >= goal, progress: { current: Math.min(current, goal), goal } };
}

export function computeAchievements(input: AchievementInput): Achievement[] {
  const { history, totalAnswered } = input;
  const streak = Math.max(input.currentStreak, input.longestStreak);
  const exams = history.length;
  const passed = history.some(h => h.score >= h.pass_mark);
  const perfect = history.some(h => h.score === 100);
  const strong = history.some(h => h.score >= h.pass_mark && h.score - h.pass_mark >= 20);
  const topicMaster = input.topics.some(t => t.answers >= 30 && t.accuracy >= 75);

  return [
    counted('first-exam', 'Primer paso', 'Completa tu primer examen.', 'flag', exams, 1),
    counted('exams-10', 'Constante', 'Completa 10 exámenes.', 'target', exams, 10),
    counted('exams-50', 'Maratoniano', 'Completa 50 exámenes.', 'trophy', exams, 50),
    counted('q-100', 'Cien preguntas', 'Responde 100 preguntas.', 'book', totalAnswered, 100),
    counted('q-500', 'Medio millar', 'Responde 500 preguntas.', 'book', totalAnswered, 500),
    counted('q-1000', 'Mil preguntas', 'Responde 1000 preguntas.', 'star', totalAnswered, 1000),
    counted('q-2500', 'Veterano', 'Responde 2500 preguntas.', 'medal', totalAnswered, 2500),
    counted('streak-3', 'En marcha', 'Estudia 3 días seguidos.', 'flame', streak, 3),
    counted('streak-7', 'Una semana', 'Estudia 7 días seguidos.', 'flame', streak, 7),
    counted('streak-14', 'Quincena', 'Estudia 14 días seguidos.', 'flame', streak, 14),
    counted('streak-30', 'Un mes entero', 'Estudia 30 días seguidos.', 'flame', streak, 30),
    { id: 'first-pass', title: 'Aprobado', desc: 'Supera la nota de corte en un examen.', icon: 'target', unlocked: passed },
    { id: 'strong', title: 'Con holgura', desc: 'Supera la nota de corte por 20 puntos o más.', icon: 'zap', unlocked: strong },
    { id: 'perfect', title: 'Examen perfecto', desc: 'Saca un 100 % en un examen.', icon: 'trophy', unlocked: perfect },
    { id: 'topic-master', title: 'Dominas un tema', desc: 'Acierta ≥75 % en un tema con al menos 30 respuestas.', icon: 'medal', unlocked: topicMaster },
  ];
}
