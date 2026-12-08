import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { BatchName, Quiz, QuizQuestion } from '../../types';
import { COLLEGE_BRANCHES, COLLEGE_CONFIG } from '../../constants/college';
import {
  ClipboardList,
  Plus,
  CheckCircle2,
  Users,
  Trash2,
  Eye,
  Lock,
  PlayCircle,
  FileEdit,
  Award,
  X,
  Link2,
  Copy,
  Check,
  Calendar,
  Clock,
} from 'lucide-react';
import { isQuizForTeacher } from '../../utils/facultyScope';

export const QuizManagement: React.FC = () => {
  const { currentUser, users, quizzes, quizAttempts, subjects, experiments, createQuiz, toggleQuizStatus } = useApp();

  const assignedBatches = useMemo(
    () => currentUser?.assignedBatches || [],
    [currentUser?.assignedBatches]
  );

  const branchOptions = useMemo(() => {
    const set = new Set<string>(['All Branches', ...COLLEGE_BRANCHES]);
    if (currentUser?.department) set.add(currentUser.department);
    assignedBatches.forEach((b) => {
      if (b.department) set.add(b.department);
    });
    users.forEach((u) => {
      if (u.department) set.add(u.department);
    });
    return Array.from(set);
  }, [currentUser?.department, assignedBatches, users]);

  const [scopeMode, setScopeMode] = useState<'mine' | 'all'>('mine');
  const [typeFilter, setTypeFilter] = useState<'all' | 'quiz' | 'viva'>('all');
  const [filterSemester, setFilterSemester] = useState<number | 'all'>('all');
  const [filterBranch, setFilterBranch] = useState<string>('all');
  const [filterBatch, setFilterBatch] = useState<string>('all');
  const [selectedQuizForResults, setSelectedQuizForResults] = useState<Quiz | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedQuizId, setCopiedQuizId] = useState<string | null>(null);

  // Create Quiz / Viva Form State
  const [title, setTitle] = useState('');
  const [assessmentType, setAssessmentType] = useState<'quiz' | 'viva'>('quiz');
  const [semesterNumber, setSemesterNumber] = useState<number>(assignedBatches[0]?.semester || 5);
  const [department, setDepartment] = useState<string>(
    assignedBatches[0]?.department || currentUser?.department || COLLEGE_BRANCHES[0]
  );
  const [batch, setBatch] = useState<BatchName | 'All Batches'>(assignedBatches[0]?.batch || 'Batch A');
  const [subjectId, setSubjectId] = useState<string>(
    assignedBatches[0]?.subjectId || subjects[0]?.id || 'sub-is504'
  );
  const [experimentId, setExperimentId] = useState<string>(experiments[0]?.id || 'exp-01');
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [startTime, setStartTime] = useState<string>('09:00');
  const [endTime, setEndTime] = useState<string>('11:00');
  const [accessLink, setAccessLink] = useState<string>('');
  const [durationMinutes, setDurationMinutes] = useState<number>(15);
  const [publishImmediately, setPublishImmediately] = useState<boolean>(true);
  const [questions, setQuestions] = useState<QuizQuestion[]>([
    {
      id: `q-${Date.now()}`,
      questionText: '',
      codeSnippet: '',
      options: ['', '', '', ''],
      correctOptionIndex: 0,
      marks: 1,
      explanation: '',
    },
  ]);

  useEffect(() => {
    if (assignedBatches[0]) {
      setSemesterNumber(assignedBatches[0].semester);
      setBatch(assignedBatches[0].batch);
      setSubjectId(assignedBatches[0].subjectId);
      if (assignedBatches[0].department) {
        setDepartment(assignedBatches[0].department);
      }
    }
  }, [currentUser?.id]);

  const myQuizzesCount = quizzes.filter((q) => isQuizForTeacher(q, currentUser)).length;

  const filteredQuizzes = quizzes.filter((q) => {
    if (scopeMode === 'mine' && !isQuizForTeacher(q, currentUser)) return false;
    const resolvedType = q.assessmentType === 'viva' ? 'viva' : 'quiz';
    if (typeFilter !== 'all' && resolvedType !== typeFilter) return false;
    const semOk = filterSemester === 'all' || q.semesterNumber === filterSemester;
    const branchOk =
      filterBranch === 'all' ||
      !q.department ||
      q.department === 'All Branches' ||
      q.department.toLowerCase() === filterBranch.toLowerCase();
    const batchOk = filterBatch === 'all' || q.batch === filterBatch;
    return semOk && branchOk && batchOk;
  });

  const handleAddQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        id: `q-${Date.now()}-${prev.length + 1}`,
        questionText: '',
        codeSnippet: '',
        options: ['', '', '', ''],
        correctOptionIndex: 0,
        marks: 1,
        explanation: '',
      },
    ]);
  };

  const handleSetupTenQuestions = () => {
    setQuestions((prev) => {
      const normalized = prev.map((q) => ({ ...q, marks: 1 }));
      if (normalized.length >= 10) return normalized;
      const extraCount = 10 - normalized.length;
      const extras: QuizQuestion[] = Array.from({ length: extraCount }, (_, idx) => ({
        id: `q-${Date.now()}-${normalized.length + idx + 1}`,
        questionText: '',
        codeSnippet: '',
        options: ['', '', '', ''],
        correctOptionIndex: 0,
        marks: 1,
        explanation: '',
      }));
      return [...normalized, ...extras];
    });
  };

  const handleSetOneMarkEach = () => {
    setQuestions((prev) => prev.map((q) => ({ ...q, marks: 1 })));
  };

  const resolveQuizLink = (quiz: Quiz) => {
    if (quiz.accessLink && quiz.accessLink.startsWith('http')) {
      return quiz.accessLink;
    }
    const relative = quiz.accessLink || `/?tab=quizzes&quizId=${quiz.id}`;
    return `${window.location.origin}${relative.startsWith('/') ? relative : `/${relative}`}`;
  };

  const handleCopyLink = async (quiz: Quiz) => {
    const link = resolveQuizLink(quiz);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedQuizId(quiz.id);
      setTimeout(() => {
        setCopiedQuizId((prev) => (prev === quiz.id ? null : prev));
      }, 2200);
    } catch {
      // Fallback ignored if clipboard permissions are restricted
    }
  };

  const handleRemoveQuestion = (qId: string) => {
    if (questions.length <= 1) return;
    setQuestions((prev) => prev.filter((q) => q.id !== qId));
  };

  const handleQuestionChange = (qId: string, field: keyof QuizQuestion, value: unknown) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === qId ? { ...q, [field]: value } : q))
    );
  };

  const handleOptionChange = (qId: string, optIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const nextOpts = [...q.options];
        nextOpts[optIdx] = val;
        return { ...q, options: nextOpts };
      })
    );
  };

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    const validQuestions = questions.filter(
      (q) => q.questionText.trim().length > 0 && q.options.every((o) => o.trim().length > 0)
    );
    if (!title.trim() || validQuestions.length === 0 || isSubmitting) return;

    const chosenSubj =
      subjects.find((s) => s.id === subjectId) ||
      subjects.find((s) => s.semesterNumber === semesterNumber) ||
      subjects[0];

    const totalMarks = validQuestions.reduce((acc, q) => acc + (q.marks || 1), 0);
    const chosenExp = experiments.find((ex) => ex.id === experimentId);

    setIsSubmitting(true);
    try {
      await createQuiz({
        title: title.trim(),
        assessmentType,
        subjectCode: chosenSubj?.code || `IS${semesterNumber}04`,
        subjectName: chosenSubj?.name || 'Information Science Laboratory',
        department,
        semesterNumber,
        batch,
        experimentId: chosenExp?.id,
        experimentNumber: chosenExp?.experimentNumber,
        startDate: startDate || undefined,
        startTime: startTime || undefined,
        endTime: endTime || undefined,
        accessLink: accessLink.trim() || undefined,
        durationMinutes,
        totalMarks,
        status: publishImmediately ? 'active' : 'draft',
        questions: validQuestions.map((q) => ({
          ...q,
          codeSnippet: q.codeSnippet?.trim() ? q.codeSnippet : undefined,
          explanation: q.explanation?.trim() ? q.explanation : undefined,
        })),
      });

      setTitle('');
      setAccessLink('');
      setQuestions([
        {
          id: `q-${Date.now()}`,
          questionText: '',
          codeSnippet: '',
          options: ['', '', '', ''],
          correctOptionIndex: 0,
          marks: 1,
          explanation: '',
        },
      ]);
      setIsCreateOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeResultsAttempts = selectedQuizForResults
    ? quizAttempts.filter((a) => a.quizId === selectedQuizForResults.id)
    : [];

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-blue-600" />
            <span>Quiz &amp; Viva Assessment Management</span>
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {currentUser?.name} · {COLLEGE_CONFIG.name} · Assign batch quizzes or viva with scheduled time slots and student access links (10 Marks · 10 Questions × 1 Mark)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg bg-white border border-slate-200 p-1">
            <button
              type="button"
              onClick={() => setScopeMode('mine')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                scopeMode === 'mine'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              My Quizzes ({myQuizzesCount})
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                scopeMode === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Department Quizzes ({quizzes.length})
            </button>
          </div>

          <button
            onClick={() => setIsCreateOpen(true)}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Quiz</span>
          </button>
        </div>
      </div>

      {/* Type, Semester & Batch Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg bg-slate-50 border border-slate-200 p-1 gap-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'quiz', label: 'Quizzes (/10)' },
                { id: 'viva', label: 'Viva (/10)' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  typeFilter === t.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-mono text-slate-600">Semester:</span>
            <div className="flex flex-wrap rounded-lg bg-slate-50 border border-slate-200 p-1 gap-0.5">
              <button
                type="button"
                onClick={() => setFilterSemester('all')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  filterSemester === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All
              </button>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                <button
                  key={sem}
                  type="button"
                  onClick={() => setFilterSemester(sem)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                    filterSemester === sem
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sem {sem}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono text-slate-600">Branch:</span>
          <select
            value={filterBranch}
            onChange={(e) => setFilterBranch(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold focus:outline-hidden focus:border-blue-500 max-w-[180px]"
          >
            <option value="all">All Branches</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>

          <span className="text-xs font-mono text-slate-600">Batch:</span>
          <select
            value={filterBatch}
            onChange={(e) => setFilterBatch(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold focus:outline-hidden focus:border-blue-500"
          >
            <option value="all">All Filters</option>
            <option value="All Batches">All Batches</option>
            <option value="Batch A">Batch A</option>
            <option value="Batch B">Batch B</option>
            <option value="Batch C">Batch C</option>
          </select>
        </div>
      </div>

      {/* Quiz Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredQuizzes.length === 0 ? (
          <div className="col-span-full bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
            No quizzes match the selected scope or filter. Click &ldquo;Create New Quiz&rdquo; to publish one for your batch.
          </div>
        ) : (
          filteredQuizzes.map((quiz) => {
            const attempts = quizAttempts.filter((a) => a.quizId === quiz.id);
            const avgScore =
              attempts.length > 0
                ? Math.round(
                    attempts.reduce((sum, a) => sum + (a.score / a.totalMarks) * 100, 0) /
                      attempts.length
                  )
                : 0;
            const isAuthor =
              quiz.createdById === currentUser?.id || quiz.createdBy === currentUser?.name;

            return (
              <div
                key={quiz.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-blue-700 truncate">
                      Sem {quiz.semesterNumber} · {quiz.department || 'All Branches'} · {quiz.batch}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase ${
                          quiz.assessmentType === 'viva'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}
                      >
                        {quiz.assessmentType === 'viva' ? 'VIVA (/10)' : 'QUIZ (/10)'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase ${
                          quiz.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : quiz.status === 'closed'
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {quiz.status}
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] font-mono text-slate-500 block">
                      {quiz.subjectCode} · {isAuthor ? 'Created by you' : `By ${quiz.createdBy}`}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 leading-snug mt-0.5">{quiz.title}</h3>
                    <p className="text-[11px] text-slate-600 mt-0.5">{quiz.subjectName}</p>
                  </div>

                  {(quiz.startDate || quiz.startTime || quiz.endTime) && (
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-slate-700 bg-amber-50/70 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {quiz.startDate && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-amber-700" />
                          {quiz.startDate}
                        </span>
                      )}
                      {(quiz.startTime || quiz.endTime) && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-700" />
                          {quiz.startTime || '00:00'} – {quiz.endTime || '23:59'}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="p-2 rounded-lg bg-blue-50/60 border border-blue-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Link2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="text-[10px] font-mono text-blue-800 truncate" title={resolveQuizLink(quiz)}>
                        {resolveQuizLink(quiz)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyLink(quiz)}
                      className="px-2 py-1 rounded bg-white border border-blue-200 hover:bg-blue-100 text-blue-700 text-[10px] font-semibold flex items-center gap-1 shrink-0"
                    >
                      {copiedQuizId === quiz.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-center font-mono">
                    <div>
                      <span className="text-[10px] text-slate-500 block">Questions</span>
                      <span className="text-xs font-bold text-slate-900 tabular-nums">{quiz.questions.length}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Duration</span>
                      <span className="text-xs font-bold text-blue-600 tabular-nums">{quiz.durationMinutes}m</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Marks</span>
                      <span className="text-xs font-bold text-emerald-600 tabular-nums">{quiz.totalMarks}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums">
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-blue-600" />
                      {attempts.length} Attempt{attempts.length === 1 ? '' : 's'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Award className="w-3.5 h-3.5 text-amber-600" />
                      Avg: {attempts.length > 0 ? `${avgScore}%` : 'N/A'}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    onClick={() => setSelectedQuizForResults(quiz)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5 text-blue-600" />
                    <span>View Attempts ({attempts.length})</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {quiz.status !== 'active' && (
                      <button
                        type="button"
                        onClick={() => void toggleQuizStatus(quiz.id, 'active')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Activate</span>
                      </button>
                    )}
                    {quiz.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => void toggleQuizStatus(quiz.id, 'closed')}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Close</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Quiz Attempts Modal */}
      {selectedQuizForResults && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{selectedQuizForResults.title}</h2>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Semester {selectedQuizForResults.semesterNumber} · {selectedQuizForResults.batch} · Total Marks: {selectedQuizForResults.totalMarks}
                </p>
              </div>
              <button
                onClick={() => setSelectedQuizForResults(null)}
                className="text-slate-600 hover:text-slate-900 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto">
              {activeResultsAttempts.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-600">
                  No student has submitted this quiz yet.
                </div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-mono uppercase text-slate-600">
                      <th className="py-2.5 px-3">Student Name</th>
                      <th className="py-2.5 px-3">USN</th>
                      <th className="py-2.5 px-3">Batch</th>
                      <th className="py-2.5 px-3 text-right">Score</th>
                      <th className="py-2.5 px-3 text-right">Time Taken</th>
                      <th className="py-2.5 px-3 text-right">Submitted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                    {activeResultsAttempts.map((att) => (
                      <tr key={att.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-sans font-semibold text-slate-900">{att.studentName}</td>
                        <td className="py-2.5 px-3 text-blue-600 font-bold">{att.usn}</td>
                        <td className="py-2.5 px-3 text-slate-700">{att.batch}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-700 tabular-nums">
                          {att.score} / {att.totalMarks}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">{att.timeTakenMinutes} min</td>
                        <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">
                          {new Date(att.submittedAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Quiz Modal */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileEdit className="w-4 h-4 text-blue-600" />
                <span>Create Batch-Wise Programming Quiz</span>
              </h2>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="text-slate-600 hover:text-slate-900 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateQuiz} className="p-6 space-y-5 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Assessment Type &amp; Internal Mapping
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAssessmentType('quiz')}
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                        assessmentType === 'quiz'
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Quiz (Auto /10 Marks)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssessmentType('viva')}
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                        assessmentType === 'viva'
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Viva (Auto /10 Marks)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      assessmentType === 'viva'
                        ? 'e.g. Exp #1 Viva: Complexity & Recurrence'
                        : 'e.g. Lab Quiz 2: Recursion & Backtracking'
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Semester</label>
                  <select
                    value={semesterNumber}
                    onChange={(e) => setSemesterNumber(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                      <option key={s} value={s}>Semester {s}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Target Branch / Department</label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  >
                    <option value="All Branches">All Branches</option>
                    {branchOptions.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Target Batch</label>
                  <select
                    value={batch}
                    onChange={(e) => setBatch(e.target.value as BatchName | 'All Batches')}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  >
                    <option value="All Batches">All Batches (A, B &amp; C)</option>
                    <option value="Batch A">Batch A</option>
                    <option value="Batch B">Batch B</option>
                    <option value="Batch C">Batch C</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Subject</label>
                  <select
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  >
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.code} — {sub.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    {assessmentType === 'viva'
                      ? 'Linked Lab Experiment (Auto /10 Viva Marks)'
                      : 'Linked Lab Experiment (Auto /10 Quiz Marks)'}
                  </label>
                  <select
                    value={experimentId}
                    onChange={(e) => setExperimentId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  >
                    {experiments.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        Exp #{ex.experimentNumber} ({ex.subjectCode}) — {ex.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Scheduled Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Start Time</label>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">End Time</label>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Duration (Minutes)</label>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Math.max(5, Number(e.target.value)))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">
                    Student Access Link (Optional Custom URL — Auto-generated SmartLab direct link if left blank)
                  </label>
                  <input
                    type="text"
                    value={accessLink}
                    onChange={(e) => setAccessLink(e.target.value)}
                    placeholder="Leave blank to auto-generate SmartLab direct batch link, or paste https://..."
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-mono text-[11px] focus:outline-hidden focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Questions Builder */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 text-xs uppercase tracking-wider font-mono">
                    Questions ({questions.length}) · Total {questions.reduce((acc, q) => acc + (q.marks || 1), 0)} Marks (Scaled /10)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSetupTenQuestions}
                      className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold"
                    >
                      Setup 10 Questions (10 Marks)
                    </button>
                    <button
                      type="button"
                      onClick={handleSetOneMarkEach}
                      className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold"
                    >
                      1 Mark Each
                    </button>
                    <button
                      type="button"
                      onClick={handleAddQuestion}
                      className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Question</span>
                    </button>
                  </div>
                </div>

                {questions.map((q, qIdx) => (
                  <div key={q.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono font-bold text-blue-600">
                        Question {qIdx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] text-slate-600">Marks:</label>
                        <input
                          type="number"
                          min={1}
                          max={25}
                          value={q.marks}
                          onChange={(e) => handleQuestionChange(q.id, 'marks', Math.max(1, Number(e.target.value)))}
                          className="w-14 px-2 py-1 rounded bg-white border border-slate-200 text-slate-800 text-xs text-center"
                        />
                        {questions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveQuestion(q.id)}
                            className="p-1 text-rose-600 hover:text-rose-700"
                            title="Remove question"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      required
                      value={q.questionText}
                      onChange={(e) => handleQuestionChange(q.id, 'questionText', e.target.value)}
                      placeholder="Enter question statement..."
                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                    />

                    <textarea
                      rows={2}
                      value={q.codeSnippet || ''}
                      onChange={(e) => handleQuestionChange(q.id, 'codeSnippet', e.target.value)}
                      placeholder="Optional code snippet (leave blank if none)..."
                      className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-blue-700 font-mono text-[11px] focus:outline-hidden focus:border-blue-500"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, oIdx) => (
                        <div key={oIdx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-${q.id}`}
                            checked={q.correctOptionIndex === oIdx}
                            onChange={() => handleQuestionChange(q.id, 'correctOptionIndex', oIdx)}
                            className="accent-emerald-500"
                            title="Mark as correct option"
                          />
                          <input
                            type="text"
                            required
                            value={opt}
                            onChange={(e) => handleOptionChange(q.id, oIdx, e.target.value)}
                            placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-800 text-xs focus:outline-hidden focus:border-blue-500"
                          />
                        </div>
                      ))}
                    </div>

                    <input
                      type="text"
                      value={q.explanation || ''}
                      onChange={(e) => handleQuestionChange(q.id, 'explanation', e.target.value)}
                      placeholder="Optional answer explanation shown after submission..."
                      className="w-full px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px]"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div>
                  <span className="font-bold text-slate-800 block">Publish Quiz Immediately</span>
                  <span className="text-[11px] text-slate-600">
                    Students in Semester {semesterNumber} ({batch}) will receive a notification and can attempt immediately.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={publishImmediately}
                  onChange={(e) => setPublishImmediately(e.target.checked)}
                  className="w-4 h-4 accent-blue-600"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? 'Saving...'
                      : publishImmediately
                      ? `Publish ${assessmentType === 'viva' ? 'Viva' : 'Quiz'}`
                      : 'Save as Draft'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
