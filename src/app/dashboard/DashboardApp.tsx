'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Question, ExamAttempt, BankMeta, FinishExamPayload } from '@/lib/exam-types';
import { startExam, startReviewExam, startSmartReview, startOfficialExam, startDueReview, getDueCount, finishExam, getHomeSnapshot, getProgressSnapshot, searchQuestions, getCycleProgress, deleteExamAttempt, reportQuestionError, setExamDate as setExamDateAction, startBoostSession, type StudyStats, type StreakInfo, type ActivityRow } from './actions';
import {
  offlineStartExam, offlineStartReviewExam, offlineStartSmartReview, offlineSearchQuestions,
} from '@/lib/offline/exam-engine';
import { isBankReady, downloadBank, queueAttempt, hasPendingSync, drainQueue } from '@/lib/offline/sync';
import DashboardHeader, { type HeaderTarget } from '@/components/DashboardHeader';
import AnimatedNumber from '@/components/AnimatedNumber';
import { scoreAttempt, PENALTY_OPTIONS } from '@/lib/exam-utils';
import { IconBook, IconFlask, IconChart, IconSearch, IconHistory, IconPetri } from '@/components/Icons';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import AppSelect from '@/components/ui/app-select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Sun, Moon, WifiOff, Trash2, Bell, BellOff, Check, X, Flag, Flame, FlaskConical, History as HistoryIcon, BarChart3, Zap, TriangleAlert, Sparkles, ArrowRight, CalendarDays, ChevronRight, Lightbulb, Trophy } from 'lucide-react';
import CommandPalette, { type PaletteAction } from '@/components/CommandPalette';
import Confetti from '@/components/Confetti';
import Toaster, { type ToastItem } from '@/components/Toaster';
import Achievements, { ACHIEVEMENT_ICONS } from '@/components/Achievements';
import PetriProgress from '@/components/PetriProgress';
import { computeAchievements } from '@/lib/achievements';
import { factOfTheDay } from '@/lib/microfacts';
import { withTransition } from '@/lib/view-transition';
import { applyAccent, loadAccent, saveAccent, type AccentId } from '@/lib/accent';
import QuestionText from '@/components/QuestionText';
import QuestionNote from '@/components/QuestionNote';
import ExamReview, { type ReviewItem } from './ExamReview';
import StudyInsights from './StudyInsights';
import ActivityMap, { questionsPerDay, dayKey } from './ActivityMap';
import WeeklySummary from './WeeklySummary';
import { getNotesCount, startNotesReview } from './notes-actions';
import { formatDuration, formatDate, examComposition, StatBlock, CompositionTags, TrendChart, SectionSummary } from './dashboard-parts';

import { enableReminders, disableReminders } from '@/lib/push-client';

type Screen = 'home' | 'exam' | 'results' | 'review';

type Result = {
  question: Question;
  selected: string | null;
  isCorrect: boolean;
};

type SavedProgress = {
  examQuestions: Question[];
  currentIndex: number;
  selected: string | null;
  checked: boolean;
  results: Result[];
  flaggedIds: string[];
  elapsedMs: number;
  passMark: number;
  numQuestions: number;
  sourceFilter: string;
  topicFilter: string;
  clientUuid: string;
  affectsCycle: boolean;
  savedAt: string;
  timeLimitMinutes?: number;
  penalty?: number;
  realMode?: boolean;
  realAnswers?: Record<string, string>;
};

type Modal = {
  message: string;
  type: 'confirm' | 'alert';
  confirmLabel?: string;
  danger?: boolean;
  onConfirm?: () => void;
};

const PROGRESS_KEY = 'academia_exam_progress_v1';
const DARK_MODE_KEY = 'academia_dark_mode';

const RING_LEN = 2 * Math.PI * 52;
const GOAL_OPTIONS = [20, 40, 60, 100, 150];

export default function DashboardApp({
  displayName, isAdmin, initialMeta, userId, initialExamDate,
}: {
  displayName: string;
  isAdmin: boolean;
  initialMeta: BankMeta;
  userId: string;
  initialExamDate: string | null;
}) {
  const [screen, setScreenRaw] = useState<Screen>('home');
  // Cambio de pantalla con fundido suave (View Transitions, si el navegador lo soporta).
  const setScreen = (next: Screen) => withTransition(() => setScreenRaw(next));
  const [meta] = useState<BankMeta>(initialMeta);
  const [history, setHistory] = useState<ExamAttempt[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [studyStats, setStudyStats] = useState<StudyStats | null>(null);
  const [globalCycle, setGlobalCycle] = useState<{ total: number; unseen: number } | null>(null);
  const [filterCycle, setFilterCycle] = useState<{ total: number; unseen: number } | null>(null);

  const [numQuestions, setNumQuestions] = useState(110);
  const [sourceFilter, setSourceFilter] = useState<string>('Todas');
  const [topicFilter, setTopicFilter] = useState<string>('Todos');
  const [passMark, setPassMark] = useState(50);
  const [starting, setStarting] = useState(false);

  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const clientUuidRef = useRef<string>('');
  const affectsCycleRef = useRef<boolean>(true);
  const segmentStartRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [lastAttempt, setLastAttempt] = useState<ExamAttempt | null>(null);

  const [savedProgress, setSavedProgress] = useState<SavedProgress | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Question[]>([]);
  const [searching, setSearching] = useState(false);

  const [isOnline, setIsOnline] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [remindersBusy, setRemindersBusy] = useState(false);

  const [streak, setStreak] = useState<StreakInfo | null>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const explRef = useRef<HTMLDivElement | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  // Al cambiar de pregunta, arriba del todo (si se bajó a leer la explicación).
  useEffect(() => {
    if (screen === 'exam') window.scrollTo({ top: 0 });
  }, [currentIndex, screen]);
  // En móvil: unos segundos para ver la correcta/incorrecta y después aparece la explicación y baja sola a ella.
  const [isNarrow, setIsNarrow] = useState(false);
  const [explFor, setExplFor] = useState<number | null>(null);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px), (pointer: coarse)');
    const update = () => setIsNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (screen !== 'exam' || !checked || realModeRef.current || !isNarrow) return;
    const t = setTimeout(() => {
      setExplFor(currentIndex);
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Dos fotogramas para que la explicación ya esté pintada; baja a ella si no se ve entera.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = explRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight - 76) {
          el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        }
      }));
    }, 2500);
    return () => clearTimeout(t);
  }, [checked, screen, currentIndex, isNarrow]);
  const [activity, setActivity] = useState<ActivityRow[] | null>(null);
  const [dailyGoal, setDailyGoal] = useState(40);
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem('academia_daily_goal'));
      if (GOAL_OPTIONS.includes(v)) setDailyGoal(v);
    } catch { /* sin almacenamiento */ }
  }, []);
  function cycleDailyGoal() {
    const next = GOAL_OPTIONS[(GOAL_OPTIONS.indexOf(dailyGoal) + 1) % GOAL_OPTIONS.length];
    setDailyGoal(next);
    try { localStorage.setItem('academia_daily_goal', String(next)); } catch { /* noop */ }
  }
  const [commandOpen, setCommandOpen] = useState(false);
  const [confettiTrigger, setConfettiTrigger] = useState(0);

  // ---- Avisos, logros y celebraciones ----
  const [officialPickerOpen, setOfficialPickerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);
  const pushToast = (t: Omit<ToastItem, 'id'>) => setToasts(list => [...list.slice(-2), { ...t, id: ++toastId.current }]);
  const dismissToast = useRef((id: number) => setToasts(list => list.filter(t => t.id !== id))).current;

  const [accent, setAccent] = useState<AccentId>('violeta');
  function changeAccent(id: AccentId) {
    withTransition(() => { setAccent(id); applyAccent(id); });
    saveAccent(id);
  }
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => { setHour(new Date().getHours()); setAccent(loadAccent()); applyAccent(loadAccent()); }, []);

  // Meta diaria cumplida: se celebra solo en el momento en que se cruza (no al abrir la app ya cumplida).
  const todayQuestions = useMemo(
    () => (activity ? (questionsPerDay(activity).get(dayKey(new Date())) ?? 0) : null),
    [activity],
  );
  const prevGoalState = useRef<{ today: number | null; goal: number }>({ today: null, goal: dailyGoal });
  useEffect(() => {
    const prev = prevGoalState.current;
    if (todayQuestions !== null && prev.today !== null && prev.goal === dailyGoal && prev.today < dailyGoal && todayQuestions >= dailyGoal) {
      setConfettiTrigger(c => c + 1);
      pushToast({ title: '¡Meta diaria cumplida!', body: `${todayQuestions} preguntas hoy. Buen trabajo.`, icon: <Check className="size-5" strokeWidth={3} aria-hidden="true" /> });
    }
    prevGoalState.current = { today: todayQuestions, goal: dailyGoal };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayQuestions, dailyGoal]);

  // Racha: aviso cuando sube y confeti en los hitos (7, 14, 30 días…).
  const prevStreak = useRef<number | null>(null);
  useEffect(() => {
    if (!streak) return;
    const prev = prevStreak.current;
    if (prev !== null && streak.current > prev) {
      const milestone = [7, 14, 30, 60, 100].includes(streak.current);
      if (milestone) setConfettiTrigger(c => c + 1);
      pushToast({
        title: `Racha de ${streak.current} ${streak.current === 1 ? 'día' : 'días'}`,
        body: milestone ? '¡Un hito! Sigue así.' : 'Mañana, otro examen y sigues sumando.',
        icon: <Flame className="size-5" aria-hidden="true" />,
      });
    }
    prevStreak.current = streak.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streak?.current]);

  // Logros: se calculan con lo ya cargado y se avisa de los nuevos (la primera vez solo se guarda la base).
  const achievements = useMemo(
    () => (studyStats && streak ? computeAchievements({
      history,
      totalAnswered: studyStats.totalAnswered,
      currentStreak: streak.current,
      longestStreak: streak.longest,
      topics: studyStats.topicRows,
    }) : null),
    [history, studyStats, streak],
  );
  useEffect(() => {
    if (!achievements || loadingHistory) return;
    const KEY = 'academia_achievements_seen';
    let seen: string[] | null = null;
    try { const raw = localStorage.getItem(KEY); seen = raw ? JSON.parse(raw) : null; } catch { /* noop */ }
    const unlocked = achievements.filter(a => a.unlocked);
    if (seen) {
      const fresh = unlocked.filter(a => !seen!.includes(a.id));
      if (fresh.length > 0) {
        setConfettiTrigger(c => c + 1);
        fresh.slice(0, 2).forEach(a => {
          const Icon = ACHIEVEMENT_ICONS[a.icon];
          pushToast({ title: `Logro: ${a.title}`, body: a.desc, icon: <Icon className="size-5" aria-hidden={true} /> });
        });
      }
    }
    try { localStorage.setItem(KEY, JSON.stringify(unlocked.map(a => a.id))); } catch { /* noop */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [achievements, loadingHistory]);

  const [examDate, setExamDate] = useState<string | null>(initialExamDate);
  const [editingExamDate, setEditingExamDate] = useState(false);
  const [examDateDraft, setExamDateDraft] = useState(initialExamDate ?? '');
  const [savingExamDate, setSavingExamDate] = useState(false);

  // Modo simulacro: cronómetro real que termina el examen automáticamente al llegar a 0.
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(0); // 0 = sin límite
  const timeLimitRef = useRef<number>(0);
  // Penalización por fallo (acierto que resta cada fallo; 0 = ninguna). Se congela por examen.
  const [penalty, setPenalty] = useState(0);
  const penaltyRef = useRef<number>(0);
  const [dueCount, setDueCount] = useState(0);
  const [notesCount, setNotesCount] = useState(0);
  // Modo examen real: sin corrección inmediata; puedes ir y volver entre preguntas y cambiar respuestas.
  // La corrección y las explicaciones llegan al terminar. El simulacro oficial lo usa siempre.
  const [realMode, setRealMode] = useState(false);
  const realModeRef = useRef(false);
  const [realAnswers, setRealAnswers] = useState<Record<string, string>>({});
  const finishRef = useRef<(override?: Result[]) => Promise<void>>(async () => {});

  const [modal, setModal] = useState<Modal | null>(null);
  function showConfirm(message: string, onConfirm: () => void, opts?: { confirmLabel?: string; danger?: boolean }) {
    setModal({ message, type: 'confirm', onConfirm, confirmLabel: opts?.confirmLabel ?? 'Confirmar', danger: opts?.danger });
  }
  function showAlert(message: string) {
    setModal({ message, type: 'alert' });
  }

  const [reportingQuestionId, setReportingQuestionId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  async function submitReport() {
    if (!reportingQuestionId || !reportReason.trim()) return;
    setReportSubmitting(true);
    try {
      await reportQuestionError(reportingQuestionId, reportReason);
      setReportingQuestionId(null);
      setReportReason('');
      showAlert('Gracias, el administrador revisará esta pregunta.');
    } catch (err) {
      showAlert(err instanceof Error ? err.message : 'No se ha podido enviar el reporte.');
    }
    setReportSubmitting(false);
  }

  async function syncBankIfNeeded() {
    const ready = await isBankReady(meta.total, userId);
    if (!ready) await downloadBank(userId, meta.total);
  }

  async function syncNow() {
    setSyncing(true);
    await drainQueue();
    setPendingSyncCount(await hasPendingSync());
    setSyncing(false);
    refreshAll();
  }

  /** Recarga toda la portada en dos llamadas agrupadas (ver getHomeSnapshot/getProgressSnapshot). */
  async function refreshAll() {
    setLoadingHistory(true);
    try {
      const home = await getHomeSnapshot();
      if (home.cycle) setGlobalCycle(home.cycle);
      setDueCount(home.dueCount);
      setNotesCount(home.notesCount);
      if (home.streak) setStreak(home.streak);
      setRemindersEnabled(home.pushEnabled);
    } catch { /* sin conexión o sesión caducada: se queda lo que hubiera */ }
    if (!isDefaultFilter) refreshFilterCycle();
    await refreshHistory();
  }

  function refreshFilterCycle() {
    getCycleProgress({
      source: sourceFilter === 'Todas' ? null : sourceFilter,
      topic: topicFilter === 'Todos' ? null : topicFilter,
    }).then(setFilterCycle).catch(() => {});
  }

  // Al volver a la portada se actualizan los contadores de repaso y notas (la carga inicial ya los trae).
  const firstHomeRef = useRef(true);
  useEffect(() => {
    if (!isOnline || screen !== 'home') return;
    if (firstHomeRef.current) { firstHomeRef.current = false; return; }
    getDueCount().then(setDueCount).catch(() => {});
    getNotesCount().then(setNotesCount).catch(() => {});
  }, [isOnline, screen]);

  useEffect(() => {
    const online = navigator.onLine;
    setIsOnline(online);
    if (online) {
      // Las Server Actions se ejecutan de una en una: dos llamadas agrupadas (lo visible primero) y
      // después la descarga del banco para el modo sin conexión.
      refreshAll().then(() => syncBankIfNeeded()).catch(() => {});
    } else {
      setLoadingHistory(false);
    }
    hasPendingSync().then(setPendingSyncCount);

    function handleOnline() {
      setIsOnline(true);
      syncBankIfNeeded();
      syncNow();
    }
    function handleOffline() {
      setIsOnline(false);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Ctrl/Cmd+K abre el buscador global
    function handleCmdK(e: KeyboardEvent) {
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setCommandOpen(prev => !prev);
      }
    }
    window.addEventListener('keydown', handleCmdK);

    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (raw) setSavedProgress(JSON.parse(raw));
    } catch { /* noop */ }

    try {
      const dm = localStorage.getItem(DARK_MODE_KEY) === '1';
      setDarkMode(dm);
      document.body.classList.toggle('dark-mode', dm);
    } catch { /* noop */ }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('keydown', handleCmdK);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sin filtros, el ciclo del filtro es el global (ya cargado); solo se consulta si hay filtro.
  const isDefaultFilter = sourceFilter === 'Todas' && topicFilter === 'Todos';
  useEffect(() => {
    if (!isDefaultFilter) refreshFilterCycle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceFilter, topicFilter]);
  const shownFilterCycle = isDefaultFilter ? globalCycle : filterCycle;

  function toggleDarkMode() {
    const next = !darkMode;
    withTransition(() => {
      setDarkMode(next);
      document.body.classList.toggle('dark-mode', next);
    });
    try { localStorage.setItem(DARK_MODE_KEY, next ? '1' : '0'); } catch { /* noop */ }
  }

  async function saveExamDate() {
    setSavingExamDate(true);
    try {
      const value = examDateDraft.trim() || null;
      await setExamDateAction(value);
      setExamDate(value);
      setEditingExamDate(false);
    } catch (err) {
      showAlert(err instanceof Error ? err.message : 'No se ha podido guardar la fecha.');
    }
    setSavingExamDate(false);
  }

  function daysUntilExam(): number | null {
    if (!examDate) return null;
    const target = new Date(examDate + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
  }

  function buildPaletteActions(): PaletteAction[] {
    return [
      { id: 'start-exam', label: 'Empezar examen nuevo', icon: <FlaskConical className="size-4" />, hint: '', onRun: () => handleStartExam() },
      { id: 'boost', label: 'Sesión de refuerzo (20 preguntas)', icon: <Zap className="size-4" />, onRun: () => handleBoost() },
      { id: 'notes', label: 'Repasar mis notas', icon: <Zap className="size-4" />, onRun: () => handleNotesReview() },
      { id: 'smart', label: 'Repaso inteligente', icon: <Zap className="size-4" />, onRun: () => handleSmartReview() },
      { id: 'history', label: 'Ver historial de exámenes', icon: <HistoryIcon className="size-4" />, onRun: () => { const el = document.getElementById('section-history'); el?.scrollIntoView({ behavior: 'smooth' }); (el?.querySelector('details') as HTMLDetailsElement | null)?.setAttribute('open', ''); } },
      { id: 'stats', label: 'Ver estadísticas', icon: <BarChart3 className="size-4" />, onRun: () => { const el = document.getElementById('section-stats'); el?.scrollIntoView({ behavior: 'smooth' }); (el?.querySelector('details') as HTMLDetailsElement | null)?.setAttribute('open', ''); } },
      { id: 'theme', label: darkMode ? 'Modo claro' : 'Modo oscuro', icon: darkMode ? <Sun className="size-4" /> : <Moon className="size-4" />, onRun: () => toggleDarkMode() },
      { id: 'reminders', label: remindersEnabled ? 'Desactivar recordatorios' : 'Activar recordatorios', icon: remindersEnabled ? <Bell className="size-4" /> : <BellOff className="size-4" />, onRun: () => toggleReminders() },
    ];
  }

  async function toggleReminders() {
    setRemindersBusy(true);
    try {
      if (remindersEnabled) {
        await disableReminders();
        setRemindersEnabled(false);
      } else {
        const result = await enableReminders();
        if (result.ok) setRemindersEnabled(true);
        else showAlert(result.reason ?? 'No se han podido activar los recordatorios.');
      }
    } catch {
      showAlert('No se han podido cambiar los recordatorios. Inténtalo de nuevo.');
    }
    setRemindersBusy(false);
  }

  /** Historial, estadísticas y actividad en una sola llamada (consultas en paralelo en el servidor). */
  async function refreshHistory() {
    setLoadingHistory(true);
    try {
      const p = await getProgressSnapshot();
      if (p.history) setHistory(p.history);
      if (p.stats) setStudyStats(p.stats);
      if (p.activity) setActivity(p.activity);
    } catch { /* noop */ }
    setLoadingHistory(false);
  }

  const [, setTick] = useState(0);
  function forceTick() { setTick(t => t + 1); }

  function startTimer() {
    segmentStartRef.current = Date.now();
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      forceTick();
      if (timeLimitRef.current > 0 && currentElapsed() >= timeLimitRef.current * 60 * 1000) {
        // Se acabó el tiempo -- terminamos el examen tal como esté.
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        finishRef.current();
      }
    }, 1000);
  }
  function currentElapsed() {
    const running = segmentStartRef.current ? Date.now() - segmentStartRef.current : 0;
    return elapsedMs + running;
  }
  function stopTimer() {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (segmentStartRef.current) {
      setElapsedMs(prev => prev + (Date.now() - segmentStartRef.current!));
      segmentStartRef.current = null;
    }
  }

  function persistProgress(overrides?: Partial<SavedProgress>) {
    const payload: SavedProgress = {
      examQuestions, currentIndex, selected, checked, results,
      flaggedIds: [...flagged], elapsedMs: currentElapsed(), passMark, numQuestions,
      sourceFilter, topicFilter, clientUuid: clientUuidRef.current,
      affectsCycle: affectsCycleRef.current,
      savedAt: new Date().toISOString(),
      timeLimitMinutes: timeLimitRef.current,
      penalty: penaltyRef.current,
      realMode: realModeRef.current,
      realAnswers,
      ...overrides,
    };
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(payload)); } catch { /* noop */ }
  }
  function clearProgress() {
    try { localStorage.removeItem(PROGRESS_KEY); } catch { /* noop */ }
    setSavedProgress(null);
  }

  function handleStart(questions: Question[], affectsCycle = true, forceReal?: boolean) {
    if (questions.length === 0) return;
    clientUuidRef.current = crypto.randomUUID();
    affectsCycleRef.current = affectsCycle;
    timeLimitRef.current = timeLimitMinutes; // se congela para este examen
    penaltyRef.current = penalty;
    realModeRef.current = forceReal ?? realMode;
    setRealAnswers({});
    setExamQuestions(questions);
    setCurrentIndex(0);
    setSelected(null);
    setChecked(false);
    setResults([]);
    setFlagged(new Set());
    setElapsedMs(0);
    setLastAttempt(null);
    setScreen('exam');
    startTimer();
  }

  function offlineBankBlocked() {
    showAlert('Sin conexión y todavía no hay banco de preguntas descargado. Conéctate una vez para prepararlo y poder usarlo offline.');
  }

  async function handleStartExam() {
    setStarting(true);
    const params = {
      numQuestions,
      source: sourceFilter === 'Todas' ? null : sourceFilter,
      topic: topicFilter === 'Todos' ? null : topicFilter,
    };
    const questions = isOnline ? await startExam(params) : await offlineStartExam(params);
    setStarting(false);
    if (questions.length === 0) {
      if (!isOnline) { offlineBankBlocked(); return; }
      showAlert('No hay preguntas que coincidan con ese filtro de fuente y tema. Prueba a ampliarlo.');
      return;
    }
    handleStart(questions, true);
  }

  async function handleSmartReview() {
    setStarting(true);
    const params = {
      numQuestions,
      source: sourceFilter === 'Todas' ? null : sourceFilter,
      topic: topicFilter === 'Todos' ? null : topicFilter,
    };
    const questions = isOnline ? await startSmartReview(params) : await offlineStartSmartReview(params);
    setStarting(false);
    if (questions.length === 0) {
      if (!isOnline) { offlineBankBlocked(); return; }
      showAlert('Todavía no hay suficiente historial de respuestas (con este filtro) para generar un repaso inteligente. Realiza al menos un examen primero.');
      return;
    }
    handleStart(questions, false);
  }

  /** Sin fuente elegida abre el selector de examen; con `pick` (desde el selector) la fija y empieza. */
  async function handleOfficialExam(pick?: string) {
    const src = pick ?? sourceFilter;
    if (src === 'Todas') { setOfficialPickerOpen(true); return; }
    setOfficialPickerOpen(false);
    if (pick) setSourceFilter(pick);
    if (!isOnline) { showAlert('El simulacro oficial necesita conexión para cargar el examen en su orden original.'); return; }
    setStarting(true);
    const questions = await startOfficialExam(src);
    setStarting(false);
    if (questions.length === 0) { showAlert('Ese lote no tiene preguntas.'); return; }
    handleStart(questions, false, true);
  }

  /** Plan diario: reparte las preguntas aún sin ver entre los días que quedan (dejando ~15 % para repasar). */
  function dailyPlan(): { days: number; newPerDay: number } | null {
    const days = daysUntilExam();
    if (days === null || days <= 0 || !globalCycle || globalCycle.unseen === 0) return null;
    const studyDays = Math.max(1, Math.floor(days * 0.85));
    return { days, newPerDay: Math.max(1, Math.ceil(globalCycle.unseen / studyDays)) };
  }

  async function handleDailyPlan() {
    const plan = dailyPlan();
    if (!plan) return;
    setStarting(true);
    const params = { numQuestions: plan.newPerDay, source: null, topic: null };
    const questions = isOnline ? await startExam(params) : await offlineStartExam(params);
    setStarting(false);
    if (questions.length === 0) { if (!isOnline) offlineBankBlocked(); return; }
    handleStart(questions, true);
  }

  async function handleTopicPractice(topic: string) {
    setStarting(true);
    const params = { numQuestions: 30, source: null, topic };
    const questions = isOnline ? await startSmartReview(params) : await offlineStartSmartReview(params);
    setStarting(false);
    if (questions.length === 0) { if (!isOnline) offlineBankBlocked(); return; }
    handleStart(questions, false);
  }

  async function handleBoost() {
    if (!isOnline) { showAlert('La sesión de refuerzo necesita conexión.'); return; }
    setStarting(true);
    const questions = await startBoostSession(20);
    setStarting(false);
    if (questions.length === 0) { showAlert('Todavía no hay nada que reforzar: haz algún examen y vuelve.'); return; }
    handleStart(questions, false);
  }

  async function handleNotesReview() {
    if (!isOnline) { showAlert('Repasar tus notas necesita conexión.'); return; }
    setStarting(true);
    const questions = await startNotesReview();
    setStarting(false);
    if (questions.length === 0) { showAlert('Todavía no has escrito ninguna nota. Puedes añadirlas al responder una pregunta.'); return; }
    handleStart(questions, false);
  }

  async function handleDueReview() {
    if (!isOnline) { showAlert('El repaso espaciado necesita conexión.'); return; }
    setStarting(true);
    const questions = await startDueReview(numQuestions);
    setStarting(false);
    if (questions.length === 0) { showAlert('No tienes preguntas pendientes de repaso para hoy. Vuelve mañana o haz un examen.'); return; }
    handleStart(questions, false);
  }

  // Revisar un examen ya terminado (desde el historial): tus respuestas, la corrección y las explicaciones.
  const [reviewAttempt, setReviewAttempt] = useState<{ attempt: ExamAttempt; items: ReviewItem[] } | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);

  async function handleReviewAttempt(attempt: ExamAttempt) {
    setLoadingReview(true);
    const questions = isOnline
      ? await startReviewExam(attempt.question_ids)
      : await offlineStartReviewExam(attempt.question_ids);
    setLoadingReview(false);
    if (questions.length === 0) {
      showAlert('No se han podido cargar las preguntas de este examen (puede que alguna se haya borrado del banco).');
      return;
    }
    const byId = new Map(questions.map(q => [q.id, q]));
    const items: ReviewItem[] = attempt.question_ids.flatMap((id, i) => {
      const q = byId.get(id);
      if (!q) return [];
      const selected = attempt.answers[i] ?? null;
      return [{ question: q, selected, isCorrect: selected !== null && selected === q.correct }];
    });
    setReviewAttempt({ attempt, items });
    setScreen('review');
    window.scrollTo({ top: 0 });
  }

  async function handleRepeat(attempt: ExamAttempt) {
    const questions = isOnline
      ? await startReviewExam(attempt.question_ids)
      : await offlineStartReviewExam(attempt.question_ids);
    setPassMark(attempt.pass_mark);
    handleStart(questions, false);
  }

  function handleDeleteAttempt(attempt: ExamAttempt) {
    showConfirm(
      '¿Eliminar este examen del historial? Esta acción no se puede deshacer.',
      async () => {
        await deleteExamAttempt(attempt.id);
        refreshHistory();
      },
      { confirmLabel: 'Eliminar', danger: true }
    );
  }

  function resumeProgress() {
    if (!savedProgress) return;
    clientUuidRef.current = savedProgress.clientUuid;
    affectsCycleRef.current = savedProgress.affectsCycle ?? true;
    timeLimitRef.current = savedProgress.timeLimitMinutes ?? 0;
    penaltyRef.current = savedProgress.penalty ?? 0;
    realModeRef.current = savedProgress.realMode ?? false;
    setRealAnswers(savedProgress.realAnswers ?? {});
    setExamQuestions(savedProgress.examQuestions);
    setCurrentIndex(savedProgress.currentIndex);
    setSelected(savedProgress.selected);
    setChecked(savedProgress.checked);
    setResults(savedProgress.results);
    setFlagged(new Set(savedProgress.flaggedIds));
    setElapsedMs(savedProgress.elapsedMs);
    setPassMark(savedProgress.passMark);
    setScreen('exam');
    startTimer();
  }

  function discardProgress() {
    showConfirm('¿Descartar el examen en curso? Perderás lo que llevas contestado.', () => {
      clearProgress();
    }, { confirmLabel: 'Descartar', danger: true });
  }

  function selectOption(letter: string) {
    if (realModeRef.current) {
      const qid = examQuestions[currentIndex].id;
      const next = { ...realAnswers };
      if (next[qid] === letter) delete next[qid]; else next[qid] = letter; // pulsar otra vez = dejar en blanco
      setRealAnswers(next);
      persistProgress({ realAnswers: next });
      return;
    }
    if (checked) return;
    setSelected(letter);
    setChecked(true);
    const q = examQuestions[currentIndex];
    try { navigator.vibrate?.(letter === q.correct ? 12 : [30, 40, 30]); } catch { /* sin vibración */ }
    const newResults = [...results, { question: q, selected: letter, isCorrect: letter === q.correct }];
    setResults(newResults);
    persistProgress({ selected: letter, checked: true, results: newResults });
  }

  function toggleFlag(id: string) {
    setFlagged(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      persistProgress({ flaggedIds: [...next] });
      return next;
    });
  }

  function goTo(index: number) {
    if (index < 0 || index >= examQuestions.length) return;
    setCurrentIndex(index);
    persistProgress({ currentIndex: index });
  }

  function buildRealResults(): Result[] {
    return examQuestions.map(q => ({
      question: q,
      selected: realAnswers[q.id] ?? null,
      isCorrect: realAnswers[q.id] === q.correct,
    }));
  }

  function finishReal() {
    const unanswered = examQuestions.filter(q => !realAnswers[q.id]).length;
    const run = () => { const res = buildRealResults(); setResults(res); finish(res); };
    if (unanswered > 0) {
      showConfirm(
        `Te quedan ${unanswered} ${unanswered === 1 ? 'pregunta' : 'preguntas'} sin contestar. ¿Terminar el examen igualmente?`,
        run,
        { confirmLabel: 'Terminar' }
      );
    } else run();
  }

  async function nextQuestion() {
    if (currentIndex + 1 >= examQuestions.length) {
      await finish();
    } else {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setSelected(null);
      setChecked(false);
      persistProgress({ currentIndex: nextIdx, selected: null, checked: false });
    }
  }

  // Atajos de teclado durante el examen: A/B/C/D o 1/2/3/4 seleccionan; Enter/→/Espacio
  // pasan a la siguiente cuando ya se ha respondido. No hace nada si el foco está en un
  // input/textarea/select (por ejemplo un diálogo abierto por encima).
  useEffect(() => {
    if (screen !== 'exam') return;
    function handleKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (target && target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const letterMap: Record<string, string> = {
        a: 'A', b: 'B', c: 'C', d: 'D',
        '1': 'A', '2': 'B', '3': 'C', '4': 'D',
      };
      const key = e.key.toLowerCase();
      if (realModeRef.current) {
        if (letterMap[key]) { e.preventDefault(); selectOption(letterMap[key]); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(currentIndex + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(currentIndex - 1); }
        return;
      }
      if (!checked && letterMap[key]) {
        e.preventDefault();
        selectOption(letterMap[key]);
        return;
      }
      if (checked && (e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ')) {
        e.preventDefault();
        nextQuestion();
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, checked, currentIndex, realAnswers]);

  async function finish(override?: Result[]) {
    stopTimer();
    setFinishing(true);
    const finalResults = override ?? (realModeRef.current ? buildRealResults() : results);
    if (override || realModeRef.current) setResults(finalResults);
    const questionIds = examQuestions.map(q => q.id);
    // Una respuesta por pregunta, en su orden; las no contestadas (p. ej. se acabó el tiempo)
    // van en blanco. Antes solo se mandaban las contestadas y las demás contaban como fallo.
    const answers = examQuestions.map(q => finalResults.find(r => r.question.id === q.id)?.selected ?? null);
    const correctByQuestion = examQuestions.map(q => {
      const r = finalResults.find(res => res.question.id === q.id);
      return !!r?.isCorrect;
    });

    const payload: FinishExamPayload = {
      clientUuid: clientUuidRef.current,
      questionIds,
      answers,
      correctByQuestion,
      durationMs: currentElapsed(),
      passMark,
      flaggedIds: [...flagged],
      source: sourceFilter === 'Todas' ? null : sourceFilter,
      topic: topicFilter === 'Todos' ? null : topicFilter,
      affectsCycle: affectsCycleRef.current,
      penalty: penaltyRef.current,
    };

    let attempt: ExamAttempt;
    if (isOnline) {
      attempt = await finishExam(payload);
    } else {
      await queueAttempt(payload);
      setPendingSyncCount(await hasPendingSync());
      attempt = {
        id: payload.clientUuid,
        question_ids: payload.questionIds,
        answers: payload.answers,
        ...scoreAttempt(payload),
        pass_mark: payload.passMark,
        duration_ms: payload.durationMs,
        flagged_ids: payload.flaggedIds,
        source_filter: payload.source,
        topic_filter: payload.topic,
        client_uuid: payload.clientUuid,
        created_at: new Date().toISOString(),
        affects_cycle: payload.affectsCycle,
      };
    }

    clearProgress();
    setLastAttempt(attempt);
    setFinishing(false);
    setScreen('results');
    // Celebración: solo si aprobado y hito reconocible (perfecto o supera por 20+ puntos).
    const passed = attempt.score >= attempt.pass_mark;
    const perfect = attempt.score === 100;
    const strong = passed && attempt.score - attempt.pass_mark >= 20;
    if (perfect || strong) setConfettiTrigger(c => c + 1);
    if (isOnline) refreshAll();
  }

  finishRef.current = finish;

  function requestExit() {
    showConfirm(
      '¿Salir del examen? Lo que llevas contestado queda guardado y podrás continuar más tarde desde el inicio.',
      () => {
        stopTimer();
        persistProgress();
        try {
          const raw = localStorage.getItem(PROGRESS_KEY);
          if (raw) setSavedProgress(JSON.parse(raw));
        } catch { /* noop */ }
        setScreen('home');
      },
      { confirmLabel: 'Salir' }
    );
  }

  function backHome() {
    stopTimer();
    setScreen('home');
  }

  async function reviewFailed() {
    const failedIds = results.filter(r => !r.isCorrect).map(r => r.question.id);
    if (failedIds.length === 0) return;
    const questions = isOnline ? await startReviewExam(failedIds) : await offlineStartReviewExam(failedIds);
    handleStart(questions, false);
  }

  async function reviewFlagged() {
    const ids = [...flagged];
    if (ids.length === 0) return;
    const questions = isOnline ? await startReviewExam(ids) : await offlineStartReviewExam(ids);
    handleStart(questions, false);
  }

  const [searchSource, setSearchSource] = useState<string>('Todas');
  const [searchTopic, setSearchTopic] = useState<string>('Todos');

  async function runSearch(q: string, source = searchSource, topic = searchTopic) {
    setSearchQuery(q);
    if (q.trim().length < 2) { setSearchResults([]); return; }
    setSearching(true);
    const params = {
      query: q,
      source: source === 'Todas' ? null : source,
      topic: topic === 'Todos' ? null : topic,
    };
    const res = isOnline ? await searchQuestions(params) : await offlineSearchQuestions(params);
    setSearching(false);
    setSearchResults(res);
  }

  const modalNode = (
    <Dialog open={!!modal} onOpenChange={(open) => { if (!open) setModal(null); }}>
      <DialogContent showCloseButton={false} className="max-w-[380px]">
        <DialogHeader>
          <DialogTitle className="text-[15px] font-normal leading-relaxed tracking-normal text-foreground">
            {modal?.message}
          </DialogTitle>
        </DialogHeader>
        <DialogFooter>
          {modal?.type === 'confirm' && (
            <Button type="button" variant="ghost" size="auto" onClick={() => setModal(null)}>Cancelar</Button>
          )}
          <Button
            type="button"
            size="auto"
            variant={modal?.type === 'confirm' && modal.danger ? 'destructive' : 'default'}
            onClick={() => { const cb = modal?.onConfirm; setModal(null); cb?.(); }}
          >
            {modal?.type === 'confirm' ? modal.confirmLabel : 'Aceptar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  const container = 'anim-fade mx-auto max-w-[880px] px-3.5 pt-4 pb-10 md:px-5 md:pt-7 md:pb-12';
  const homeContainer = 'anim-fade mx-auto max-w-[1040px] px-3.5 pt-5 pb-28 md:px-5 md:pt-8 md:pb-16';

  function goToSection(target: HeaderTarget) {
    if (target === 'home') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const el = document.getElementById(target === 'stats' ? 'section-stats' : 'section-history');
    if (!el) return;
    (el.querySelector('details') as HTMLDetailsElement | null)?.setAttribute('open', '');
    // pequeño margen para que la cabecera sticky no tape el título
    const y = el.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo({ top: y, behavior: 'smooth' });
  }

  if (screen === 'exam') {
    const q = examQuestions[currentIndex];
    const total = examQuestions.length;
    const real = realModeRef.current;
    const answeredCount = real ? Object.keys(realAnswers).length : results.length;
    const scoreSoFar = results.filter(r => r.isCorrect).length;
    const pct = Math.round(((real ? answeredCount : currentIndex) / total) * 100);
    const mineNow = real ? realAnswers[q.id] ?? null : null;
    const isFlagged = flagged.has(q.id);
    const showExpl = checked && (!isNarrow || real || explFor === currentIndex);
    const options: [string, string][] = [
      ['A', q.option_a], ['B', q.option_b], ['C', q.option_c], ['D', q.option_d],
    ];
    const composition = examComposition(examQuestions);

    return (
      <div className={container}>
        {modalNode}
        <Dialog open={!!reportingQuestionId} onOpenChange={(open) => { if (!open) setReportingQuestionId(null); }}>
          <DialogContent className="max-w-[420px]">
            <DialogHeader>
              <DialogTitle>Reportar error en esta pregunta</DialogTitle>
            </DialogHeader>
            <Textarea
              rows={4}
              autoFocus
              placeholder="¿Qué está mal? (respuesta incorrecta, errata, explicación confusa...)"
              value={reportReason}
              onChange={e => setReportReason(e.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="ghost" size="auto" onClick={() => setReportingQuestionId(null)}>Cancelar</Button>
              <Button type="button" size="auto" disabled={reportSubmitting || !reportReason.trim()} onClick={submitReport}>
                {reportSubmitting ? 'Enviando…' : 'Enviar'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <div
          className="sticky top-2 z-30 mb-3 rounded-2xl border border-border bg-card/85 px-4 py-2.5 shadow-[var(--shadow-paper)] backdrop-blur-xl"
          style={{ top: 'max(0.5rem, env(safe-area-inset-top))' }}
        >
            <div className="mb-2 flex justify-between font-mono text-xs font-semibold text-muted-foreground">
              <span>PREGUNTA {currentIndex + 1} / {total}</span>
              {timeLimitRef.current > 0 ? (() => {
                const remainingMs = Math.max(0, timeLimitRef.current * 60 * 1000 - currentElapsed());
                const soon = remainingMs <= 60 * 1000;
                return (
                  <span className={cn(soon && 'text-destructive')}>
                    ⏱ {formatDuration(remainingMs)}
                  </span>
                );
              })() : (
                <span>{formatDuration(currentElapsed())}</span>
              )}
              <span>{real ? `CONTESTADAS ${answeredCount}` : `ACIERTOS ${scoreSoFar}`}</span>
            </div>
            <div className="h-[7px] overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#7A55FF] via-[#A04DEB] to-[#FF7AD9] transition-all duration-500 ease-out"
                style={{ width: `${pct}%` }}
              />
            </div>
        </div>
        <Card
          className="anim-fade max-sm:border-0 max-sm:bg-transparent max-sm:py-0 max-sm:shadow-none"
          onTouchStart={e => { const t = e.touches[0]; touchRef.current = { x: t.clientX, y: t.clientY }; }}
          onTouchEnd={e => {
            const start = touchRef.current; touchRef.current = null;
            if (!start) return;
            const tag = (e.target as HTMLElement).tagName;
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - start.x, dy = t.clientY - start.y;
            if (Math.abs(dx) < 70 || Math.abs(dy) > 60) return;
            if (dx < 0) { // deslizar a la izquierda: siguiente
              if (real) goTo(currentIndex + 1);
              else if (checked && !finishing) nextQuestion();
            } else if (real) goTo(currentIndex - 1);
          }}
        >
          <CardContent className="max-sm:px-0">
            {timeLimitRef.current > 0 && (() => {
              const expected = Math.floor((total * currentElapsed()) / (timeLimitRef.current * 60 * 1000));
              const diff = answeredCount - expected;
              return (
                <p className={cn('mb-3 text-[12.5px]', diff < -2 ? 'text-warning' : 'text-muted-foreground')}>
                  Ritmo: {diff >= 0 ? `vas ${diff} ${diff === 1 ? 'pregunta' : 'preguntas'} por delante` : `vas ${-diff} ${-diff === 1 ? 'pregunta' : 'preguntas'} por detrás`}
                  {' '}(deberías llevar {expected} contestadas).
                </p>
              );
            })()}
            {real && (
              <div className="mb-3.5 flex flex-wrap gap-1" role="group" aria-label="Ir a una pregunta">
                {examQuestions.map((qq, i) => (
                  <button
                    key={qq.id + i}
                    type="button"
                    onClick={() => goTo(i)}
                    aria-label={`Pregunta ${i + 1}${realAnswers[qq.id] ? ', contestada' : ', sin contestar'}${flagged.has(qq.id) ? ', marcada' : ''}`}
                    aria-current={i === currentIndex ? 'true' : undefined}
                    className={cn(
                      'flex size-7 items-center justify-center rounded-lg border font-mono text-[11px] font-semibold transition-colors',
                      realAnswers[qq.id] ? 'border-secondary/40 bg-secondary/15 text-secondary' : 'border-border bg-background text-muted-foreground',
                      flagged.has(qq.id) && 'ring-2 ring-warning',
                      i === currentIndex && 'border-primary bg-primary text-primary-foreground'
                    )}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            )}
            <div className={cn('mb-3.5 flex flex-wrap gap-1.5', (real || total > 40) && 'hidden', 'max-sm:hidden')}>
              {examQuestions.map((qq, i) => {
                const r = results.find(res => res.question.id === qq.id);
                const qFlagged = flagged.has(qq.id);
                return (
                  <span
                    key={qq.id + i}
                    className={cn(
                      'size-2 rounded-full bg-muted transition-colors',
                      r && (r.isCorrect ? 'bg-success' : 'bg-destructive'),
                      !r && i === currentIndex && 'anim-dot bg-secondary',
                      qFlagged && 'ring-2 ring-warning'
                    )}
                  />
                );
              })}
            </div>
            <div key={currentIndex} className="anim-slide">
            <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 max-sm:mb-2">
              {composition.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setSourcesOpen(o => !o)}
                  aria-expanded={sourcesOpen}
                  title="De dónde salen las preguntas de este examen"
                  className="inline-flex min-w-0 max-w-[62%] items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-left text-[12px] font-semibold text-accent-foreground outline-none transition-colors hover:bg-secondary/15 focus-visible:ring-[3px] focus-visible:ring-ring/40"
                >
                  <span className="truncate">{q.source} · {q.topic}</span>
                  <ChevronRight className={cn('size-3.5 flex-none transition-transform', sourcesOpen && 'rotate-90')} aria-hidden="true" />
                </button>
              ) : (
                <Badge variant="secondary" className="max-w-full whitespace-normal">{q.source} · {q.topic}</Badge>
              )}
              <div className="ml-auto flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground"
                  onClick={() => { setReportingQuestionId(q.id); setReportReason(''); }}
                >
                  <TriangleAlert className="size-4 sm:hidden" aria-hidden="true" />
                  <span className="sm:hidden">Error</span>
                  <span className="hidden sm:inline">Reportar error</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => toggleFlag(q.id)}
                  className={isFlagged ? 'border-warning bg-warning/15 text-[#8a5a00] hover:bg-warning/20' : undefined}
                >
                  <Flag className={cn('size-3.5', isFlagged && 'fill-current')} />
                  {isFlagged ? 'Marcada' : 'Marcar'}
                </Button>
              </div>
            </div>
            {sourcesOpen && composition.length > 1 && (
              <div className="anim-fade mb-3 rounded-xl border border-border/60 bg-card/70 p-2.5">
                <p className="mb-1.5 text-[11.5px] font-semibold text-muted-foreground">De dónde salen las preguntas de este examen</p>
                <CompositionTags composition={composition} />
              </div>
            )}
            {q.image_url && (
              <img
                src={q.image_url}
                alt=""
                className="mb-4 max-h-[280px] w-full rounded-2xl border border-border object-contain bg-background"
              />
            )}
            <QuestionText text={q.question} className="mb-5 text-[17px] font-bold leading-snug tracking-tight max-sm:mb-3.5 sm:text-xl sm:leading-relaxed" caseClassName="mb-4" />

            <div className="flex flex-col gap-2">
              {options.map(([letter, text], optIndex) => {
                let stateClass = '';
                if (real && mineNow === letter) stateClass = 'border-secondary bg-[color-mix(in_srgb,var(--secondary)_10%,var(--card))]';
                if (checked) {
                  if (letter === q.correct) stateClass = 'anim-glow-ok border-success bg-[color-mix(in_srgb,var(--success)_10%,var(--card))]';
                  else if (letter === selected) stateClass = 'anim-shake border-destructive bg-[color-mix(in_srgb,var(--destructive)_10%,var(--card))]';
                } else {
                  stateClass = cn(stateClass, 'anim-fade-up');
                }
                return (
                  <button
                    key={letter}
                    type="button"
                    data-slot="option"
                    disabled={checked}
                    style={!checked ? { animationDelay: `${60 + optIndex * 55}ms` } : undefined}
                    onClick={() => selectOption(letter)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl border border-input bg-card px-4 py-3.5 text-left text-[15px] font-medium leading-snug text-foreground transition-all outline-none max-sm:gap-2.5 max-sm:px-3.5 max-sm:py-3 max-sm:text-[14.5px]',
                      'hover:border-secondary hover:-translate-y-px hover:shadow-md disabled:cursor-default disabled:hover:translate-y-0 disabled:hover:shadow-none',
                      'focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:border-secondary',
                      stateClass
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-7 flex-none items-center justify-center rounded-full bg-background font-mono text-xs font-extrabold text-muted-foreground transition-colors',
                        checked && letter === q.correct && 'bg-success text-success-foreground',
                        checked && letter === selected && letter !== q.correct && 'bg-destructive text-destructive-foreground'
                      )}
                      aria-label={
                        checked && letter === q.correct
                          ? `${letter} — respuesta correcta`
                          : checked && letter === selected && letter !== q.correct
                            ? `${letter} — respuesta incorrecta`
                            : letter
                      }
                    >
                      {checked && letter === q.correct ? (
                        <Check className="anim-icon-pop size-4" strokeWidth={3} />
                      ) : checked && letter === selected && letter !== q.correct ? (
                        <X className="anim-icon-pop size-4" strokeWidth={3} />
                      ) : (
                        letter
                      )}
                    </span>
                    <span>{text}</span>
                  </button>
                );
              })}
            </div>

            </div>

            {showExpl && (
              <div
                ref={explRef}
                className={cn(
                  'anim-pop mt-3 scroll-mt-[84px] rounded-2xl border p-4 text-[14.5px] leading-relaxed',
                  selected === q.correct ? 'border-success bg-[color-mix(in_srgb,var(--success)_10%,var(--card))] text-success' : 'border-destructive bg-[color-mix(in_srgb,var(--destructive)_10%,var(--card))] text-destructive'
                )}
              >
                <span className="mb-1.5 block text-[12.5px] font-extrabold uppercase tracking-wide">
                  {selected === q.correct ? 'Respuesta correcta' : `Respuesta incorrecta · la correcta es ${q.correct}`}
                </span>
                <span className="text-foreground">{q.explanation || 'Sin explicación disponible para esta pregunta.'}</span>
                {(q.source_page || q.source_url) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 pt-2.5 text-[12.5px] text-muted-foreground">
                    {q.source_page && <span>Murray, Microbiología Médica 9.ª ed. · pág. {q.source_page}</span>}
                    {q.source_url && (
                      <a href={q.source_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-secondary hover:underline">
                        Leer más ↗
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
            {showExpl && <QuestionNote questionId={q.id} disabled={!isOnline} />}
            </div>

            <p className="mt-4 hidden text-center text-[11.5px] text-muted-foreground md:block">
              Atajos: A/B/C/D o 1-4 para responder · Enter para siguiente
            </p>
            <div className="sticky bottom-2 z-10 -mx-2 mt-4 flex items-center justify-between gap-2.5 rounded-2xl bg-card/90 px-2 py-2 backdrop-blur supports-[backdrop-filter]:bg-card/75">
              <div className="flex items-center gap-1">
                <Button type="button" variant="ghost" size="sm" onClick={requestExit} className="text-muted-foreground">
                  Salir
                </Button>
                {real && currentIndex + 1 < total && (
                  <Button type="button" variant="ghost" size="sm" disabled={finishing} onClick={finishReal} className="text-muted-foreground">
                    Terminar
                  </Button>
                )}
              </div>
              {real ? (
                <div className="flex flex-1 items-center justify-end gap-2">
                  <Button type="button" variant="outline" size="auto" disabled={currentIndex === 0} onClick={() => goTo(currentIndex - 1)}>
                    ← Anterior
                  </Button>
                  {currentIndex + 1 < total ? (
                    <Button type="button" size="auto" onClick={() => goTo(currentIndex + 1)}>Siguiente →</Button>
                  ) : (
                    <Button type="button" size="auto" disabled={finishing} onClick={finishReal}>
                      {finishing ? 'Guardando…' : 'Terminar examen'}
                    </Button>
                  )}
                </div>
              ) : checked && (
                <Button type="button" size="auto" className="flex-1 sm:flex-none" disabled={finishing} onClick={nextQuestion}>
                  {finishing ? 'Guardando…' : currentIndex + 1 >= total ? 'Ver resultados' : 'Siguiente pregunta →'}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (screen === 'review' && reviewAttempt) {
    const a = reviewAttempt.attempt;
    const passed = a.score >= a.pass_mark;
    return (
      <div className={container}>
        {modalNode}
        <Card className="anim-fade-up mb-4">
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-[19px] italic">Revisión de examen</h2>
              <p className="font-mono text-[12px] text-muted-foreground">
                {formatDate(a.created_at)} · {formatDuration(a.duration_ms)}
              </p>
              <p className={cn('text-[14px] font-bold', passed ? 'text-success' : 'text-destructive')}>
                {a.correct}/{a.total} · {a.score}% {passed ? '· Apto' : '· No apto'}
              </p>
            </div>
            <Button type="button" variant="ghost" size="auto" onClick={() => { setReviewAttempt(null); setScreen('home'); }}>
              ← Volver al inicio
            </Button>
          </CardContent>
        </Card>
        <ExamReview items={reviewAttempt.items} flaggedIds={new Set(a.flagged_ids ?? [])} canTakeNotes={isOnline} />
      </div>
    );
  }

  if (screen === 'results' && lastAttempt) {
    const passed = lastAttempt.score >= lastAttempt.pass_mark;
    const failed = results.filter(r => !r.isCorrect);
    const composition = examComposition(examQuestions);

    // Mensaje personalizado basado en el histórico (hitos reales, no genéricos).
    const prevScores = history.map(h => h.score);
    const prevBest = prevScores.length ? Math.max(...prevScores) : null;
    const prevAvg = prevScores.length ? prevScores.reduce((s, v) => s + v, 0) / prevScores.length : null;
    let celebration: string | null = null;
    if (passed) {
      if (lastAttempt.score === 100) celebration = '¡Examen perfecto! Enhorabuena.';
      else if (prevBest !== null && lastAttempt.score > prevBest) celebration = `Nueva mejor nota — superas tu récord anterior (${prevBest}%).`;
      else if (prevAvg !== null && lastAttempt.score - prevAvg >= 15) celebration = 'Muy por encima de tu media. Vas afianzando.';
      else celebration = passed ? 'Aprobado. Buen ritmo.' : null;
    } else {
      celebration = 'Aún no es tu día — anota las falladas y vuelve pronto.';
    }

    return (
      <div className={container}>
        <Confetti trigger={confettiTrigger} />
        <Toaster toasts={toasts} onDismiss={dismissToast} />
        {modalNode}
        <Card className="anim-pop mb-4 text-center">
          <CardContent>
            <h2 className="font-display mb-1.5 text-[19px] italic">Resultados del examen</h2>
            <div className="relative mx-auto my-3 size-[160px]">
              <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={`Nota ${lastAttempt.score}%`}>
                <circle cx="60" cy="60" r="52" fill="none" stroke="var(--border)" strokeWidth="9" />
                <circle
                  cx="60" cy="60" r="52" fill="none" strokeWidth="9" strokeLinecap="round"
                  stroke={passed ? 'var(--success)' : 'var(--destructive)'}
                  className="anim-ring"
                  strokeDasharray={RING_LEN}
                  strokeDashoffset={RING_LEN * (1 - Math.min(100, Math.max(0, lastAttempt.score)) / 100)}
                  style={{ ['--ring-len' as string]: RING_LEN }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center font-mono">
                <b className="text-[32px] leading-none tracking-tight tabular-nums"><AnimatedNumber value={lastAttempt.score} duration={1100} />%</b>
                <span className={cn('anim-pop mt-[6px] text-[10.5px] font-extrabold uppercase tracking-[1.5px]', passed ? 'text-success' : 'text-destructive')} style={{ animationDelay: '900ms' }}>
                  {passed ? 'Apto' : 'No apto'}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap justify-center gap-6">
              <StatBlock value={lastAttempt.correct} label="correctas" />
              <StatBlock value={lastAttempt.incorrect} label="incorrectas" />
              <StatBlock value={lastAttempt.total} label="total" />
              <StatBlock value={formatDuration(lastAttempt.duration_ms)} label="tiempo" />
            </div>
            {composition.length > 1 && <CompositionTags composition={composition} className="mt-3.5 justify-center" />}
            {celebration && (
              <p className={cn(
                'font-display mt-4 text-[18px] italic leading-snug',
                passed ? 'text-success' : 'text-muted-foreground'
              )}>
                {celebration}
              </p>
            )}
            <p className="mt-2 text-[13.5px] text-muted-foreground">Nota de corte: {lastAttempt.pass_mark}%{penaltyRef.current > 0 ? ` · cada fallo restó ${penaltyRef.current === 1 / 3 ? '1/3' : penaltyRef.current === 0.25 ? '1/4' : penaltyRef.current === 0.5 ? '1/2' : '1'} de acierto` : ''}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <Button type="button" variant="ghost" size="auto" onClick={backHome}>Volver al inicio</Button>
              {flagged.size > 0 && (
                <Button type="button" variant="secondary" size="auto" onClick={reviewFlagged} className="gap-1.5">
                  <Flag className="size-3.5 fill-current" />
                  Repasar marcadas ({flagged.size})
                </Button>
              )}
              {failed.length > 0 && (
                <Button type="button" variant="secondary" size="auto" onClick={reviewFailed}>
                  Repasar falladas ({failed.length})
                </Button>
              )}
              <Button type="button" size="auto" onClick={handleStartExam}>Nuevo examen aleatorio</Button>
            </div>
          </CardContent>
        </Card>

        <ExamReview
          items={examQuestions.map(q => results.find(r => r.question.id === q.id) ?? { question: q, selected: null, isCorrect: false })}
          flaggedIds={flagged}
          canTakeNotes={isOnline}
        />
      </div>
    );
  }

  const smartAvailable = studyStats ? studyStats.totalAnswered > 0 : false;

  // Sugerencia "qué toca hoy": una sola recomendación clara en función del estado.
  // Priorizamos (en este orden): examen en curso > repaso inteligente si hay fallos >
  // completar racha > repasar preguntas marcadas > empezar un examen normal.
  function todaySuggestion(): { title: string; subtitle: string; cta: string; onRun: () => void } | null {
    if (savedProgress) {
      return {
        title: 'Tienes un examen a medias',
        subtitle: `Vas por la pregunta ${savedProgress.currentIndex + 1} de ${savedProgress.examQuestions.length}. Retómalo donde lo dejaste.`,
        cta: 'Continuar',
        onRun: resumeProgress,
      };
    }
    if (streak && !streak.todayDone && streak.current > 0) {
      return {
        title: `Mantén tu racha de ${streak.current} ${streak.current === 1 ? 'día' : 'días'}`,
        subtitle: 'Haz un examen hoy para no perderla. Puede ser corto.',
        cta: 'Empezar',
        onRun: handleStartExam,
      };
    }
    const plan = dailyPlan();
    if (plan) {
      return {
        title: `Plan de hoy: ${plan.newPerDay} preguntas nuevas${dueCount > 0 ? ` y ${dueCount} de repaso` : ''}`,
        subtitle: `Faltan ${plan.days} días para tu convocatoria: a este ritmo llegas con todo visto.`,
        cta: 'Empezar plan',
        onRun: handleDailyPlan,
      };
    }
    if (dueCount > 0) {
      return {
        title: `${dueCount} ${dueCount === 1 ? 'pregunta toca' : 'preguntas tocan'} repasarse hoy`,
        subtitle: 'La repetición espaciada las trae justo cuando estás a punto de olvidarlas.',
        cta: 'Repasar',
        onRun: handleDueReview,
      };
    }
    if (smartAvailable) {
      return {
        title: 'Repaso de lo que más te falla',
        subtitle: 'Prioriza preguntas con peor ratio de aciertos — rinde más que uno aleatorio.',
        cta: 'Repasar',
        onRun: handleSmartReview,
      };
    }
    if (flagged.size > 0) {
      return {
        title: `Preguntas marcadas (${flagged.size})`,
        subtitle: 'Lo que has dejado para repasar más tarde.',
        cta: 'Repasar marcadas',
        onRun: reviewFlagged,
      };
    }
    return {
      title: 'Empieza por un examen de prueba',
      subtitle: `Hay ${meta.total.toLocaleString('es-ES')} preguntas en el banco. Un examen te sitúa.`,
      cta: 'Empezar',
      onRun: handleStartExam,
    };
  }

  return (
    <>
      <DashboardHeader
        isAdmin={isAdmin}
        streak={streak}
        darkMode={darkMode}
        onToggleDark={toggleDarkMode}
        accent={accent}
        onAccentChange={changeAccent}
        remindersEnabled={remindersEnabled}
        remindersBusy={remindersBusy}
        onToggleReminders={toggleReminders}
        onOpenSearch={() => setCommandOpen(true)}
        onNavigate={goToSection}
      />
      <div className={homeContainer}>
      {modalNode}
      <Confetti trigger={confettiTrigger} />
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        actions={buildPaletteActions()}
        onSearch={async (q) => searchQuestions({ query: q, source: null, topic: null })}
      />

      {!isOnline && (
        <Card className="mb-4 border-warning/60 bg-warning/5">
          <CardContent className="flex flex-wrap items-center gap-2.5">
            <Badge variant="warning" className="gap-1.5"><WifiOff className="size-3.5" /> Sin conexión</Badge>
            <p className="text-[13.5px] text-muted-foreground">
              Puedes seguir haciendo exámenes con el banco descargado; los resultados se sincronizarán al recuperar la conexión.
            </p>
          </CardContent>
        </Card>
      )}

      {isOnline && pendingSyncCount > 0 && (
        <Card className="mb-4 border-secondary/60 bg-secondary/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="secondary">{pendingSyncCount} examen{pendingSyncCount === 1 ? '' : 'es'} sin sincronizar</Badge>
              <p className="text-[13.5px] text-muted-foreground">Se guardaron sin conexión.</p>
            </div>
            <Button type="button" variant="secondary" size="auto" disabled={syncing} onClick={syncNow}>
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </Button>
          </CardContent>
        </Card>
      )}

      {savedProgress ? (
        <Card className="mb-4 border-warning/60 bg-warning/5">
          <CardHeader>
            <CardTitle>Examen en curso</CardTitle>
            <CardDescription>
              Te quedaste en la pregunta {savedProgress.currentIndex + 1} de {savedProgress.examQuestions.length}
              {' '}(guardado {formatDate(savedProgress.savedAt)}).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2.5">
            <Button type="button" size="auto" onClick={resumeProgress}>Continuar examen</Button>
            <Button type="button" variant="ghost" size="auto" onClick={discardProgress}>Descartar</Button>
          </CardContent>
        </Card>
      ) : (() => {
        const sug = todaySuggestion();
        if (!sug) return null;
        const cyclePct = globalCycle && globalCycle.total > 0
          ? Math.round(((globalCycle.total - globalCycle.unseen) / globalCycle.total) * 100)
          : null;
        const HERO_RING = 2 * Math.PI * 52;
        const todayCount = activity ? (questionsPerDay(activity).get(dayKey(new Date())) ?? 0) : null;
        const goalDone = todayCount !== null && todayCount >= dailyGoal;
        const ringPct = todayCount !== null ? Math.min(100, Math.round((todayCount / dailyGoal) * 100)) : (cyclePct ?? 0);
        return (
          <section className="hero-card anim-fade-up relative mb-4 overflow-hidden rounded-[1.75rem] p-6 text-white md:p-9" style={{ animationDelay: '40ms' }}>
            <span className="hero-orb anim-float" style={{ top: -70, right: -50, width: 260, height: 260, background: '#FF7AD9' }} />
            <span className="hero-orb anim-float" style={{ bottom: -90, left: '38%', width: 230, height: 230, background: '#3DD6FF', animationDelay: '-5s' }} />
            <span className="hero-orb anim-float" style={{ top: 30, left: -60, width: 180, height: 180, background: '#FFB347', animationDelay: '-2s', opacity: 0.35 }} />
            <div className="relative flex flex-col gap-7 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0 max-w-2xl">
                <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11.5px] font-bold uppercase tracking-[1.2px] backdrop-blur">
                  <Sparkles className="size-3.5" aria-hidden="true" /> Para hoy
                </p>
                {hour !== null && (
                  <p className="anim-fade mb-1.5 text-[14px] font-semibold text-white/85">
                    {hour < 6 ? 'Buenas noches' : hour < 13 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches'}
                    {streak && streak.current >= 2 ? ` · ${streak.current} días seguidos 🔥` : ''}
                  </p>
                )}
                <h1 className="text-balance text-[27px] font-extrabold leading-[1.12] md:text-[36px]">{sug.title}</h1>
                <p className="mt-2.5 text-[14.5px] leading-relaxed text-white/80">{sug.subtitle}</p>
                <button
                  type="button"
                  onClick={sug.onRun}
                  disabled={starting}
                  className="hero-cta group mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-white px-7 text-[15px] font-extrabold text-[color:var(--cta-ink)] shadow-[0_10px_30px_-8px_rgba(0,0,0,0.45)] outline-none transition-all hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-8px_rgba(0,0,0,0.5)] focus-visible:ring-[3px] focus-visible:ring-white/70 active:scale-[0.97] disabled:opacity-60"
                >
                  {starting ? 'Un momento…' : sug.cta}
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </button>
              </div>
              {(todayCount !== null || cyclePct !== null) && (
                <div className="flex flex-none items-center gap-4 md:flex-col md:gap-2">
                  <div className={cn('relative size-[116px] md:size-[140px]', goalDone && 'anim-goal')}>
                    <svg viewBox="0 0 120 120" className="size-full -rotate-90" role="img" aria-label={todayCount !== null ? `Hoy ${todayCount} de ${dailyGoal} preguntas` : `Ciclo completado al ${cyclePct}%`}>
                      <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="9" />
                      <circle
                        key={todayCount !== null ? 'goal' : 'cycle'}
                        cx="60" cy="60" r="52" fill="none" stroke={goalDone ? '#FFE08A' : '#fff'} strokeWidth="9" strokeLinecap="round"
                        className="anim-ring"
                        strokeDasharray={HERO_RING}
                        strokeDashoffset={HERO_RING * (1 - ringPct / 100)}
                        style={{ ['--ring-len' as string]: HERO_RING }}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center font-mono font-extrabold tabular-nums">
                      {todayCount !== null ? (
                        goalDone ? (
                          <>
                            <Check className="anim-icon-pop size-7 text-[#FFE08A] md:size-8" strokeWidth={3} aria-hidden="true" />
                            <span className="text-[13px] md:text-[14px]">{todayCount}/{dailyGoal}</span>
                          </>
                        ) : (
                          <>
                            <span className="text-[28px] leading-none md:text-[32px]"><AnimatedNumber value={todayCount} duration={1100} /></span>
                            <span className="text-[11px] font-semibold text-white/70">de {dailyGoal}</span>
                          </>
                        )
                      ) : (
                        <span className="text-[28px] md:text-[32px]"><AnimatedNumber value={cyclePct ?? 0} duration={1100} />%</span>
                      )}
                    </div>
                  </div>
                  {todayCount !== null ? (
                    <div className="flex flex-col items-start gap-1 md:items-center">
                      <p className="text-[12px] font-semibold uppercase tracking-[1.2px] text-white/80">
                        {goalDone ? '¡Meta cumplida!' : 'Objetivo de hoy'}
                      </p>
                      <button
                        type="button"
                        onClick={cycleDailyGoal}
                        className="rounded-full bg-white/15 px-3 py-1 text-[11.5px] font-bold outline-none backdrop-blur transition-colors hover:bg-white/25 focus-visible:ring-[3px] focus-visible:ring-white/60"
                        title="Cambiar el objetivo diario de preguntas"
                      >
                        Meta: {dailyGoal} preguntas ✎
                      </button>
                    </div>
                  ) : (
                    <p className="text-[12px] font-semibold uppercase tracking-[1.2px] text-white/75">Banco visto<br className="hidden md:block" /> en este ciclo</p>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* Dato del día */}
      <aside className="anim-fade-up mb-4 flex items-start gap-3 rounded-2xl border border-border bg-card/80 p-4 backdrop-blur" style={{ animationDelay: '70ms' }}>
        <span className="flex size-9 flex-none items-center justify-center rounded-xl bg-warning/20 text-[#9a5b00] dark:text-warning"><Lightbulb className="size-[18px]" aria-hidden="true" /></span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[1.2px] text-muted-foreground">Dato del día</p>
          <p className="mt-0.5 text-[13.5px] leading-relaxed">{factOfTheDay()}</p>
        </div>
      </aside>

      {/* Bento: banco, ciclo y convocatoria */}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        <Card className="tile anim-fade-up gap-4 py-5" style={{ animationDelay: '90ms' }}>
          <CardContent className="flex h-full flex-col gap-3">
            <span className="tile-icon bg-gradient-to-br from-[var(--btn-a)] to-[var(--btn-b)]"><IconBook /></span>
            <div>
              <b className="block font-mono text-[30px] font-extrabold leading-none tracking-tight tabular-nums md:text-[34px]"><AnimatedNumber value={meta.total} /></b>
              <span className="mt-1 block text-[13px] font-semibold text-muted-foreground">preguntas en el banco</span>
            </div>
            {meta.sources.length > 0 && (
              <details className="group mt-auto">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-[12px] font-semibold uppercase tracking-[1px] text-muted-foreground marker:content-none">
                  Lotes <span className="font-mono normal-case tracking-normal text-foreground">{meta.sources.length}</span>
                  <span className="text-[11px] normal-case tracking-normal group-open:hidden">· mostrar</span>
                  <span className="hidden text-[11px] normal-case tracking-normal group-open:inline">· ocultar</span>
                </summary>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {meta.sources.map(s => (
                    <span key={s.name} className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11.5px] text-muted-foreground">
                      {s.name} <b className="font-mono text-foreground">{s.count}</b>
                    </span>
                  ))}
                </div>
              </details>
            )}
          </CardContent>
        </Card>

        <Card className="tile anim-fade-up gap-4 py-5" style={{ animationDelay: '140ms' }}>
          <CardContent className="flex h-full flex-col gap-3">
            <span className="tile-icon bg-gradient-to-br from-[#22C58B] to-[#12794F]"><Zap className="size-5" aria-hidden="true" /></span>
            {globalCycle && globalCycle.total > 0 && (
              <PetriProgress
                pct={Math.round(((globalCycle.total - globalCycle.unseen) / globalCycle.total) * 100)}
                className="absolute right-3 top-3 size-[72px] md:size-20"
                showLabel={false}
              />
            )}
            <div>
              <b className="block font-mono text-[34px] font-extrabold leading-none tracking-tight tabular-nums">
                {globalCycle ? <AnimatedNumber value={globalCycle.unseen} /> : <span className="skeleton inline-block h-[34px] w-20 align-top" aria-label="Cargando" />}
              </b>
              <span className="mt-1 block text-[13px] font-semibold text-muted-foreground">pendientes de ver en el ciclo</span>
            </div>
            {globalCycle && globalCycle.total > 0 && (() => {
              const pct = Math.round(((globalCycle.total - globalCycle.unseen) / globalCycle.total) * 100);
              return (
                <div className="mt-auto">
                  <div className="mb-1.5 flex justify-between text-[11.5px] font-semibold text-muted-foreground">
                    <span>Ciclo completado</span>
                    <span className="font-mono">{pct}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="anim-bar h-full rounded-full bg-gradient-to-r from-success to-warning transition-[width] duration-1000 ease-out"
                      style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })()}
          </CardContent>
        </Card>

        <Card className="tile anim-fade-up col-span-2 gap-4 py-5 md:col-span-1" style={{ animationDelay: '190ms' }}>
          <CardContent className="flex h-full flex-col gap-3">
            {editingExamDate ? (
              <>
                <span className="tile-icon bg-gradient-to-br from-[#FFB347] to-[#F0802B]"><CalendarDays className="size-5" aria-hidden="true" /></span>
                <Label htmlFor="exam-date" className="text-[13px] text-muted-foreground">Fecha de tu convocatoria</Label>
                <Input id="exam-date" type="date" value={examDateDraft} onChange={e => setExamDateDraft(e.target.value)} />
                <div className="mt-auto flex flex-wrap items-center gap-1.5">
                  <Button type="button" size="sm" disabled={savingExamDate} onClick={saveExamDate}>
                    {savingExamDate ? 'Guardando…' : 'Guardar'}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => { setEditingExamDate(false); setExamDateDraft(examDate ?? ''); }}>
                    Cancelar
                  </Button>
                  {examDate && (
                    <Button type="button" variant="ghost" size="sm" disabled={savingExamDate}
                      onClick={() => { setExamDateDraft(''); saveExamDate(); }}>
                      Quitar
                    </Button>
                  )}
                </div>
              </>
            ) : examDate ? (
              (() => {
                const days = daysUntilExam();
                if (days === null) return null;
                const tone =
                  days < 0 ? 'text-muted-foreground' :
                  days <= 14 ? 'text-destructive' :
                  days <= 60 ? 'text-foreground' : 'text-secondary';
                const label =
                  days < 0 ? `días desde la convocatoria` :
                  days === 0 ? 'Hoy es tu convocatoria' :
                  days === 1 ? 'día para tu convocatoria' :
                  'días para tu convocatoria';
                const plan = dailyPlan();
                return (
                  <>
                    <span className="tile-icon bg-gradient-to-br from-[#FFB347] to-[#F0802B]"><CalendarDays className="size-5" aria-hidden="true" /></span>
                    <div>
                      {days === 0 ? (
                        <b className={cn('block text-[28px] font-extrabold leading-tight tracking-tight', tone)}>{label}</b>
                      ) : (
                        <>
                          <b className={cn('block font-mono text-[34px] font-extrabold leading-none tracking-tight tabular-nums', tone)}>
                            <AnimatedNumber value={Math.abs(days)} />
                          </b>
                          <span className="mt-1 block text-[13px] font-semibold text-muted-foreground">{label}</span>
                        </>
                      )}
                      <span className="mt-0.5 block text-[12px] text-muted-foreground">
                        {new Date(examDate + 'T00:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}
                      </span>
                    </div>
                    <div className="mt-auto flex flex-wrap items-center gap-2">
                      {plan && (
                        <Button type="button" size="sm" disabled={starting} onClick={handleDailyPlan}>
                          Plan de hoy · {plan.newPerDay}{dueCount > 0 ? `+${dueCount}` : ''}
                        </Button>
                      )}
                      <Button type="button" variant="ghost" size="sm" onClick={() => setEditingExamDate(true)}>
                        Cambiar fecha
                      </Button>
                    </div>
                  </>
                );
              })()
            ) : (
              <>
                <span className="tile-icon bg-gradient-to-br from-[#FFB347] to-[#F0802B]"><CalendarDays className="size-5" aria-hidden="true" /></span>
                <div>
                  <b className="block text-[19px] font-extrabold leading-tight tracking-tight">¿Cuándo es tu convocatoria?</b>
                  <span className="mt-1 block text-[13px] text-muted-foreground">Añádela y verás cuánto queda y tu plan diario.</span>
                </div>
                <Button type="button" variant="outline" size="sm" className="mt-auto self-start" onClick={() => setEditingExamDate(true)}>
                  Añadir fecha
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Generar examen: a todo el ancho, formulario en rejilla */}
      <Card className="card-lift anim-fade-up mb-4 border-secondary/40 bg-gradient-to-br from-card via-card to-secondary/[0.04]" style={{ animationDelay: '180ms' }}>
        <CardHeader>
          <div className="flex items-center gap-3">
            <span className="flex size-10 flex-none items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
              <IconFlask />
            </span>
            <CardTitle>Generar examen</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {meta.sources.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <Label>Fuente</Label>
                <AppSelect
                  label="Fuente"
                  value={sourceFilter}
                  onValueChange={setSourceFilter}
                  options={[{ value: 'Todas', label: `Todas las fuentes (${meta.total})` }, ...meta.sources.map(s => ({ value: s.name, label: `${s.name} (${s.count})` }))]}
                />
              </div>
            )}
            {meta.topics.length > 1 && (
              <div className="flex flex-col gap-1.5">
                <Label>Tema</Label>
                <AppSelect
                  label="Tema"
                  value={topicFilter}
                  onValueChange={setTopicFilter}
                  options={[{ value: 'Todos', label: 'Todos los temas' }, ...meta.topics.map(t => ({ value: t.name, label: `${t.name} (${t.count})` }))]}
                />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Label>Número de preguntas</Label>
              <Input
                type="number"
                min={1}
                value={numQuestions}
                onChange={e => setNumQuestions(Math.max(1, parseInt(e.target.value) || 1))}
              />
            </div>
          </div>

          <details className="group mt-4 rounded-2xl border border-border bg-background/50 px-4 py-3">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] font-semibold marker:content-none">
              <span>Ajustes del examen</span>
              <span className="text-[12px] font-normal text-muted-foreground group-open:hidden">
                {realMode ? 'Corrección al final · ' : ''}Corte {passMark}% · {timeLimitMinutes > 0 ? `${timeLimitMinutes} min` : 'sin límite'} · {PENALTY_OPTIONS.find(o => o.value === penalty)?.label.toLowerCase() ?? 'sin penalización'}
              </span>
            </summary>
            <div className="mt-3 grid gap-x-4 gap-y-4 sm:grid-cols-3">
            <label className="flex cursor-pointer items-start gap-2.5 text-[13px] sm:col-span-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--secondary)]"
                checked={realMode}
                onChange={e => setRealMode(e.target.checked)}
              />
              <span>
                <b>Corrección al final</b> (como un examen real): puedes saltar preguntas, volver atrás y cambiar respuestas; la
                corrección y las explicaciones llegan al terminar.
              </span>
            </label>
            <div className="flex flex-col gap-1.5">
              <Label>Nota de corte (%)</Label>
              <Input
                type="number"
                min={0}
                max={100}
                value={passMark}
                onChange={e => setPassMark(Math.max(0, Math.min(100, parseInt(e.target.value) || 0)))}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Tiempo límite (min · 0 = sin límite)</Label>
              <Input
                type="number"
                min={0}
                max={600}
                value={timeLimitMinutes}
                onChange={e => setTimeLimitMinutes(Math.max(0, Math.min(600, parseInt(e.target.value) || 0)))}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Penalización por fallo</Label>
              <AppSelect
                label="Penalización por fallo"
                value={String(penalty)}
                onValueChange={v => setPenalty(Number(v))}
                options={PENALTY_OPTIONS.map(o => ({ value: String(o.value), label: o.label }))}
              />
            </div>
            </div>
          </details>

          {meta.total === 0 ? (
            <p className="mt-4 text-[13.5px] leading-relaxed text-muted-foreground">
              Todavía no hay preguntas en el banco. {isAdmin ? (
                <a href="/admin/questions" className="font-bold text-secondary hover:underline">Impórtalas desde el panel de administrador</a>
              ) : 'Pídele al administrador que las suba.'}
            </p>
          ) : shownFilterCycle && (
            <p className="mt-4 text-[13.5px] leading-relaxed text-muted-foreground">
              Se generará un examen con {Math.min(numQuestions, shownFilterCycle.total)} de las {shownFilterCycle.total} preguntas disponibles
              {sourceFilter !== 'Todas' || topicFilter !== 'Todos' ? ' con este filtro' : ''} ({shownFilterCycle.unseen} pendientes todavía en el ciclo).
            </p>
          )}

          <div className="mt-5">
            <Button type="button" size="lg" className="w-full" disabled={starting || meta.total === 0} onClick={handleStartExam}>
              {starting ? 'Generando…' : 'Empezar examen'}
            </Button>
          </div>
          {/* Otros modos: fichas con icono y una línea que explica cada uno */}
          <div className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Otros modos</div>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {([
              { key: 'boost', icon: <Zap className="size-[18px]" />, title: 'Refuerzo', desc: '20 preguntas: repasos de hoy y lo que más fallas', onClick: handleBoost, disabled: !smartAvailable, accent: true },
              { key: 'smart', icon: <Sparkles className="size-[18px]" />, title: 'Repaso inteligente', desc: 'Prioriza las preguntas que más fallas', onClick: handleSmartReview, disabled: !smartAvailable },
              { key: 'official', icon: <Trophy className="size-[18px]" />, title: 'Simulacro oficial', desc: sourceFilter === 'Todas' ? 'Un examen real entero, en su orden' : sourceFilter, onClick: () => handleOfficialExam(), disabled: false },
              { key: 'due', icon: <CalendarDays className="size-[18px]" />, title: 'Repaso espaciado', desc: dueCount > 0 ? `${dueCount} ${dueCount === 1 ? 'pregunta toca' : 'preguntas tocan'} hoy` : 'Nada pendiente hoy', onClick: handleDueReview, disabled: dueCount === 0 },
              ...(notesCount > 0 ? [{ key: 'notes', icon: <Lightbulb className="size-[18px]" />, title: `Mis notas (${notesCount})`, desc: 'Solo preguntas con nota personal', onClick: handleNotesReview, disabled: false }] : []),
            ] as { key: string; icon: React.ReactNode; title: string; desc: string; onClick: () => void; disabled: boolean; accent?: boolean }[]).map(m => (
              <button
                key={m.key}
                type="button"
                onClick={m.onClick}
                disabled={starting || m.disabled}
                className={cn(
                  'group/mode flex min-h-[92px] flex-col items-start gap-1.5 rounded-2xl border p-3 text-left outline-none transition-all duration-200',
                  'focus-visible:ring-[3px] focus-visible:ring-ring/40 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50',
                  'hover:-translate-y-0.5 hover:shadow-[var(--shadow-paper-hover)] disabled:hover:translate-y-0 disabled:hover:shadow-none',
                  m.accent ? 'border-secondary/50 bg-secondary/[0.06]' : 'border-border bg-card'
                )}
              >
                <span className={cn('flex size-8 items-center justify-center rounded-lg transition-transform duration-200 group-hover/mode:scale-110', m.accent ? 'bg-secondary text-secondary-foreground' : 'bg-secondary/10 text-secondary')}>
                  {m.icon}
                </span>
                <span className="text-[13.5px] font-bold leading-tight">{m.title}</span>
                <span className="line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">{m.desc}</span>
              </button>
            ))}
          </div>
          {!smartAvailable && (
            <p className="mt-2.5 text-[12.5px] text-muted-foreground">El refuerzo y el repaso inteligente se activan al responder tus primeras preguntas.</p>
          )}

          {/* Selector del examen para el simulacro oficial */}
          <Dialog open={officialPickerOpen} onOpenChange={setOfficialPickerOpen}>
            <DialogContent className="max-w-[440px]">
              <DialogHeader>
                <DialogTitle>¿Qué examen quieres simular?</DialogTitle>
              </DialogHeader>
              <p className="text-[13px] text-muted-foreground">
                Se carga entero y en su orden original, con la nota de corte, el tiempo y la penalización de «Ajustes del examen».
              </p>
              <div className="-mx-1 flex max-h-[55dvh] flex-col gap-1 overflow-y-auto px-1">
                {meta.sources.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).map(s => (
                  <button
                    key={s.name}
                    type="button"
                    disabled={starting}
                    onClick={() => handleOfficialExam(s.name)}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border px-3.5 py-3 text-left text-[14px] font-semibold outline-none transition-colors hover:border-secondary/60 hover:bg-secondary/[0.05] focus-visible:ring-[3px] focus-visible:ring-ring/40"
                  >
                    <span className="min-w-0">{s.name}</span>
                    <span className="flex-none text-[12px] font-medium tabular-nums text-muted-foreground">{s.count} preg.</span>
                  </button>
                ))}
              </div>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>

      {studyStats && studyStats.totalAnswered > 0 && (
        <Card id="section-stats" className="anim-fade-up mb-4" style={{ animationDelay: "240ms" }}>
          <CardContent>
            <details className="group">
              <SectionSummary icon={<IconChart />} title="Estadísticas de estudio" subtitle={`${history.length} ${history.length === 1 ? 'examen' : 'exámenes'} · ${studyStats.overallAccuracy ?? '–'}% de acierto · ${studyStats.totalAnswered} respondidas`} />
              {(() => {
                const totalExams = history.length;
                const avgScore = totalExams ? Math.round(history.reduce((s, h) => s + h.score, 0) / totalExams) : null;
                const bestScore = totalExams ? Math.max(...history.map(h => h.score)) : null;
                const passCount = history.filter(h => h.score >= h.pass_mark).length;
                return (
                  <>
                    <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 [&>div]:rounded-2xl [&>div]:border [&>div]:border-border [&>div]:bg-gradient-to-br [&>div]:from-secondary/[0.07] [&>div]:to-transparent [&>div]:p-3.5">
                      <StatBlock value={totalExams} label="exámenes realizados" />
                      <StatBlock value={`${avgScore ?? '–'}%`} label="nota media" />
                      <StatBlock value={`${bestScore ?? '–'}%`} label="mejor nota" />
                      <StatBlock value={`${studyStats.overallAccuracy ?? '–'}%`} label="acierto global" />
                      {streak && (
                        <StatBlock
                          className="col-span-2 sm:col-span-1"
                          value={
                            <span className="flex items-center gap-1.5">
                              <Flame className={cn('size-4', streak.todayDone ? 'fill-warning text-warning' : 'text-warning/60')} />
                              {streak.current}
                            </span>
                          }
                          label={streak.current === 1 ? 'día de racha' : 'días de racha'}
                        />
                      )}
                    </div>
                    {activity && <WeeklySummary rows={activity} />}
                    {activity && <ActivityMap rows={activity} goal={dailyGoal} />}
                    {achievements && <Achievements items={achievements} />}
                    <p className="mb-5 text-[13.5px] leading-relaxed text-muted-foreground">
                      {passCount} de {totalExams} exámenes por encima de la nota de corte · {studyStats.totalAnswered} preguntas respondidas en total.
                      {streak && streak.longest > streak.current && streak.longest > 2 && (
                        <> · Tu mejor racha fueron {streak.longest} días.</>
                      )}
                    </p>
                  </>
                );
              })()}
              <TrendChart history={history} />
              <StudyInsights stats={studyStats} busy={starting} onPractice={handleTopicPractice} />
            </details>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-4">
        <Card>
          <CardContent>
            <details className="group">
              <SectionSummary icon={<IconSearch />} title="Buscar en el banco" subtitle={`Cualquier término en las ${meta.total} preguntas · Ctrl+K`} />
              {meta.sources.length > 1 && (
                <div className="mb-3.5 flex flex-col gap-1.5">
                  <Label>Fuente</Label>
                  <AppSelect
                    label="Fuente de la búsqueda"
                    value={searchSource}
                    onValueChange={v => { setSearchSource(v); runSearch(searchQuery, v, searchTopic); }}
                    options={[{ value: 'Todas', label: 'Todas las fuentes' }, ...meta.sources.map(s => ({ value: s.name, label: s.name }))]}
                  />
                </div>
              )}
              {meta.topics.length > 1 && (
                <div className="mb-3.5 flex flex-col gap-1.5">
                  <Label>Tema</Label>
                  <AppSelect
                    label="Tema de la búsqueda"
                    value={searchTopic}
                    onValueChange={v => { setSearchTopic(v); runSearch(searchQuery, searchSource, v); }}
                    options={[{ value: 'Todos', label: 'Todos los temas' }, ...meta.topics.map(t => ({ value: t.name, label: t.name }))]}
                  />
                </div>
              )}
              <Input
                type="text"
                placeholder="Buscar por texto de pregunta, opción o explicación..."
                value={searchQuery}
                onChange={e => runSearch(e.target.value)}
              />
              {searchQuery.trim().length >= 2 && (
                <div className="mt-2.5 max-h-[380px] overflow-y-auto border-t border-border/60 pt-2.5">
                  {searching ? (
                    <p className="text-[13.5px] text-muted-foreground">Buscando…</p>
                  ) : searchResults.length === 0 ? (
                    <p className="text-[13.5px] text-muted-foreground">Sin resultados para &quot;{searchQuery}&quot;.</p>
                  ) : (
                    <>
                      <p className="mb-2 text-[13.5px] text-muted-foreground">{searchResults.length} resultado{searchResults.length === 1 ? '' : 's'}</p>
                      {searchResults.map(item => {
                        const key = `option_${item.correct.toLowerCase()}` as 'option_a' | 'option_b' | 'option_c' | 'option_d';
                        return (
                          <div key={item.id} className="border-b border-border/60 py-2.5 text-[13.5px] last:border-b-0">
                            <div className="mb-[3px] whitespace-pre-line text-foreground">{item.question}</div>
                            <div className="text-[11px] text-muted-foreground">✅ {item.correct}) {item[key]} · {item.source} · {item.topic}</div>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}
            </details>
          </CardContent>
        </Card>

        <Card id="section-history" className="anim-fade-up" style={{ animationDelay: "320ms" }}>
          <CardContent>
            <details className="group">
              <SectionSummary icon={<IconHistory />} title="Historial de exámenes" subtitle={loadingHistory ? 'Cargando…' : history.length === 0 ? 'Todavía no has terminado ningún examen' : `${history.length} ${history.length === 1 ? 'examen' : 'exámenes'} · el último, ${formatDate(history[0].created_at)}`} />
              {loadingHistory ? (
                <p className="text-[13.5px] text-muted-foreground">Cargando…</p>
              ) : history.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border p-6 text-center">
                  <p className="mb-1 text-[14px] font-semibold">Todavía no hay exámenes en tu historial</p>
                  <p className="text-[13px] text-muted-foreground">
                    Cuando termines uno aparecerá aquí, con la opción de repetirlo tal cual y de ver cómo evoluciona tu nota.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {history.map(h => {
                    const passed = h.score >= h.pass_mark;
                    const perQuestionSec = h.total > 0 ? Math.round(h.duration_ms / h.total / 1000) : 0;
                    return (
                      <div
                        key={h.id}
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-input px-3.5 py-[11px] transition-colors hover:shadow-sm"
                      >
                        <div className="flex flex-col gap-[3px]">
                          <span className="font-mono text-[11.5px] text-muted-foreground">
                            {formatDate(h.created_at)} · {formatDuration(h.duration_ms)}
                            {perQuestionSec > 0 && <> · ~{perQuestionSec}s/preg.</>}
                          </span>
                          <span className={cn('text-[13.5px] font-bold', passed ? 'text-success' : 'text-destructive')}>
                            {h.correct}/{h.total} · {h.score}% {passed ? '· Apto' : '· No apto'}
                          </span>
                          {(h.source_filter || h.topic_filter) && (
                            <Badge variant="secondary" className="mt-1 w-fit">
                              {[h.source_filter, h.topic_filter].filter(Boolean).join(' · ')}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button type="button" variant="outline" size="auto" disabled={loadingReview} onClick={() => handleReviewAttempt(h)}>
                            Revisar
                          </Button>
                          <Button type="button" variant="secondary" size="auto" onClick={() => handleRepeat(h)}>
                            ↻ Repetir
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            title="Eliminar examen"
                            onClick={() => handleDeleteAttempt(h)}
                            className="text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </details>
          </CardContent>
        </Card>
      </div>
    </div>
    </>
  );
}
