import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { COLLEGE_BRANCHES, COLLEGE_CONFIG } from '../../constants/college';
import {
  Download,
  Search,
  Printer,
  Award,
  Mail,
  X,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { isCohortAssignedToTeacher } from '../../utils/facultyScope';
import { getDisplayFinalMarks } from '../../services/marksEvaluationService';

export const TeacherReports: React.FC = () => {
  const {
    studentLabSessions,
    experimentEvaluations,
    users,
    subjects,
    currentUser,
    setActiveNavTab,
    sendReportEmail,
  } = useApp();

  const hasAssignedBatches = (currentUser?.assignedBatches?.length || 0) > 0;
  const [scopeMode, setScopeMode] = useState<'assigned' | 'all'>(
    hasAssignedBatches ? 'assigned' : 'all'
  );
  const [selectedSemester, setSelectedSemester] = useState<string>('all');
  const [selectedBranch, setSelectedBranch] = useState<string>('all');
  const [selectedBatch, setSelectedBatch] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [reportView, setReportView] = useState<'evaluations' | 'sessions'>('evaluations');

  // Mail modal state
  const [isMailModalOpen, setIsMailModalOpen] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState<string>(currentUser?.email || '');
  const [mailSubject, setMailSubject] = useState<string>('');
  const [mailNotes, setMailNotes] = useState<string>('');
  const [isSendingMail, setIsSendingMail] = useState(false);
  const [mailResult, setMailResult] = useState<{
    message: string;
    mailtoHref?: string;
    summaryText?: string;
  } | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const branchOptions = useMemo(() => {
    const set = new Set<string>(COLLEGE_BRANCHES);
    if (currentUser?.department) set.add(currentUser.department);
    currentUser?.assignedBatches?.forEach((b) => {
      if (b.department) set.add(b.department);
    });
    users.forEach((u) => {
      if (u.department) set.add(u.department);
    });
    return Array.from(set);
  }, [currentUser, users]);

  const studentDeptById = useMemo(() => {
    const map = new Map<string, string>();
    users.forEach((u) => {
      if (u.department) map.set(u.id, u.department);
    });
    return map;
  }, [users]);

  const filteredSessions = useMemo(() => {
    return studentLabSessions.filter((s) => {
      if (scopeMode === 'assigned' && hasAssignedBatches) {
        if (!isCohortAssignedToTeacher(currentUser, s.semesterNumber, s.batch)) {
          return false;
        }
      }
      const studentBranch = studentDeptById.get(s.studentId) || COLLEGE_CONFIG.department;
      const matchesSem = selectedSemester === 'all' || s.semesterNumber === Number(selectedSemester);
      const matchesBranch =
        selectedBranch === 'all' || studentBranch.toLowerCase() === selectedBranch.toLowerCase();
      const matchesBatch = selectedBatch === 'all' || s.batch === selectedBatch;
      const matchesSubject = selectedSubject === 'all' || s.subjectName.includes(selectedSubject);
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        s.studentName.toLowerCase().includes(q) ||
        s.usn.toLowerCase().includes(q) ||
        s.experimentName.toLowerCase().includes(q);

      return matchesSem && matchesBranch && matchesBatch && matchesSubject && matchesSearch;
    });
  }, [
    studentLabSessions,
    scopeMode,
    hasAssignedBatches,
    currentUser,
    studentDeptById,
    selectedSemester,
    selectedBranch,
    selectedBatch,
    selectedSubject,
    searchQuery,
  ]);

  const filteredEvaluations = useMemo(() => {
    return experimentEvaluations.filter((ev) => {
      if (scopeMode === 'assigned' && hasAssignedBatches) {
        if (!isCohortAssignedToTeacher(currentUser, ev.semesterNumber, ev.batch)) {
          return false;
        }
      }
      const studentBranch = studentDeptById.get(ev.studentId) || COLLEGE_CONFIG.department;
      const matchesSem =
        selectedSemester === 'all' || ev.semesterNumber === Number(selectedSemester);
      const matchesBranch =
        selectedBranch === 'all' || studentBranch.toLowerCase() === selectedBranch.toLowerCase();
      const matchesBatch = selectedBatch === 'all' || ev.batch === selectedBatch;
      const matchesSubject =
        selectedSubject === 'all' ||
        ev.subjectCode === selectedSubject ||
        ev.experimentTitle.toLowerCase().includes(selectedSubject.toLowerCase());
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        ev.studentName.toLowerCase().includes(q) ||
        ev.usn.toLowerCase().includes(q) ||
        ev.experimentTitle.toLowerCase().includes(q);

      return matchesSem && matchesBranch && matchesBatch && matchesSubject && matchesSearch;
    });
  }, [
    experimentEvaluations,
    scopeMode,
    hasAssignedBatches,
    currentUser,
    studentDeptById,
    selectedSemester,
    selectedBranch,
    selectedBatch,
    selectedSubject,
    searchQuery,
  ]);

  const buildCsvPayload = () => {
    const institutionMeta =
      [
        `# Institution: ${COLLEGE_CONFIG.name}`,
        `# Campus: ${COLLEGE_CONFIG.address}`,
        `# Branch Filter: ${selectedBranch === 'all' ? 'All Branches' : selectedBranch}`,
        `# Semester Filter: ${selectedSemester === 'all' ? 'All Semesters' : `Semester ${selectedSemester}`}`,
        `# Batch Filter: ${selectedBatch === 'all' ? 'All Batches' : selectedBatch}`,
        `# Laboratory: ${currentUser?.labRoom || COLLEGE_CONFIG.labFacility}`,
        `# Generated By: ${currentUser?.name || 'Faculty In-Charge'} (${currentUser?.employeeCode || 'GSSSIETW-FAC'})`,
        `# Generation Date: ${new Date().toLocaleString()}`,
        `# System: SmartLab Unified Laboratory Assessment System (10+10+10 = 30)`,
        '# -------------------------------------------------------------',
      ].join('\n') + '\n';

    if (reportView === 'evaluations') {
      const headers =
        'USN,StudentName,Branch,Semester,Batch,Experiment,Conduction_10,Record_10,Viva_Quiz_10,Mode,Executions,Compilations,Final_Marks_30,Attendance,Status\n';
      const rows = filteredEvaluations
        .map((ev) => {
          const branch = studentDeptById.get(ev.studentId) || COLLEGE_CONFIG.department;
          const mode = ev.selectedActivityType === 'viva' ? 'Viva' : 'Quiz';
          const vqScore = ev.selectedActivityType === 'viva' ? ev.vivaMarks : ev.quizMarks;
          const condScore =
            typeof ev.netCodingMarks === 'number' ? ev.netCodingMarks : ev.executionMarks;
          const execCount = ev.conductionReport?.executionCount ?? ev.compilationAttempts;
          return `"${ev.usn}","${ev.studentName}","${branch}",${ev.semesterNumber},"${ev.batch}","Exp #${ev.experimentNumber}: ${ev.experimentTitle}",${condScore},${ev.labRecordMarks},${vqScore},"${mode}",${execCount},${ev.compilationAttempts},${getDisplayFinalMarks(ev)},"${ev.attendanceStatus}","${ev.resultStatus}"`;
        })
        .join('\n');
      return institutionMeta + headers + rows;
    }

    const headers =
      'USN,StudentName,Branch,Semester,Batch,Subject,Experiment,Language,ActiveTime_Sec,IdleTime_Sec,Compilations,Executions,Score,Status\n';
    const rows = filteredSessions
      .map((s) => {
        const branch = studentDeptById.get(s.studentId) || COLLEGE_CONFIG.department;
        return `"${s.usn}","${s.studentName}","${branch}",${s.semesterNumber},"${s.batch}","${s.subjectName}","${s.experimentName}","${s.programmingLanguage}",${s.activeTimeSeconds},${s.idleTimeSeconds},${s.compilationAttempts},${s.programExecutions},${s.score ?? 0},"${s.status}"`;
      })
      .join('\n');

    return institutionMeta + headers + rows;
  };

  const exportCSV = () => {
    const csvContent = buildCsvPayload();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const semTag = selectedSemester === 'all' ? 'AllSem' : `Sem${selectedSemester}`;
    const branchTag =
      selectedBranch === 'all'
        ? 'AllBranches'
        : selectedBranch.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 20);
    a.download = `SmartLab_Report_${semTag}_${branchTag}_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  const openMailModal = () => {
    const semLabel = selectedSemester === 'all' ? 'All Semesters' : `Semester ${selectedSemester}`;
    const branchLabel = selectedBranch === 'all' ? 'All Branches' : selectedBranch;
    setRecipientEmail((prev) => prev || currentUser?.email || '');
    setMailSubject(`SmartLab Student Assessment Report — ${semLabel} · ${branchLabel}`);
    setMailNotes(
      `Generated by ${currentUser?.name || 'Faculty'} (${COLLEGE_CONFIG.shortName}). Records: ${
        reportView === 'evaluations' ? filteredEvaluations.length : filteredSessions.length
      }.`
    );
    setMailResult(null);
    setIsMailModalOpen(true);
  };

  const buildPlainTextSummary = () => {
    const semLabel = selectedSemester === 'all' ? 'All Semesters' : `Semester ${selectedSemester}`;
    const branchLabel = selectedBranch === 'all' ? 'All Branches' : selectedBranch;
    const header = [
      `${COLLEGE_CONFIG.name}`,
      `Student Laboratory Report — ${semLabel} · ${branchLabel} · ${
        selectedBatch === 'all' ? 'All Batches' : selectedBatch
      }`,
      `Marks Distribution: Conduction (/10) + Record (/10) + Viva/Quiz (/10) = 30`,
      mailNotes ? `Notes: ${mailNotes}` : '',
      '',
    ]
      .filter(Boolean)
      .join('\n');

    if (reportView === 'evaluations') {
      const lines = filteredEvaluations.slice(0, 40).map((ev) => {
        const vq = ev.selectedActivityType === 'viva' ? ev.vivaMarks : ev.quizMarks;
        const cond = typeof ev.netCodingMarks === 'number' ? ev.netCodingMarks : ev.executionMarks;
        return `${ev.usn} | ${ev.studentName} | Exp #${ev.experimentNumber} | Cond:${cond}/10 | Rec:${ev.labRecordMarks}/10 | ${
          ev.selectedActivityType === 'viva' ? 'Viva' : 'Quiz'
        }:${vq}/10 | Final:${getDisplayFinalMarks(ev)}`;
      });
      return `${header}\n${lines.join('\n') || 'No evaluation records found.'}`;
    }

    const lines = filteredSessions.slice(0, 40).map(
      (s) =>
        `${s.usn} | ${s.studentName} | Sem ${s.semesterNumber} ${s.batch} | ${s.experimentName} | Execs:${s.programExecutions} | Score:${s.score ?? 'Pending'}`
    );
    return `${header}\n${lines.join('\n') || 'No session records found.'}`;
  };

  const handleSendReportEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientEmail.trim() || isSendingMail) return;
    setIsSendingMail(true);
    try {
      const summaryText = buildPlainTextSummary();
      const res = await sendReportEmail({
        recipientEmail: recipientEmail.trim(),
        subject: mailSubject.trim() || 'SmartLab Student Report',
        bodyText: summaryText,
        semesterLabel: selectedSemester === 'all' ? 'All Semesters' : `Semester ${selectedSemester}`,
        branchLabel: selectedBranch === 'all' ? 'All Branches' : selectedBranch,
        recordCount:
          reportView === 'evaluations' ? filteredEvaluations.length : filteredSessions.length,
      });

      // Also download CSV locally so faculty has the exact attachment ready
      exportCSV();

      const mailtoHref = `mailto:${encodeURIComponent(
        recipientEmail.trim()
      )}?subject=${encodeURIComponent(mailSubject.trim() || 'SmartLab Student Report')}&body=${encodeURIComponent(
        summaryText.slice(0, 1800)
      )}`;

      setMailResult({
        message: res.ok && !res.fallbackMailto
          ? `Report emailed directly to ${res.recipientEmail || recipientEmail.trim()}.`
          : `Report logged & CSV downloaded for ${res.recipientEmail || recipientEmail.trim()}. Click "Open Mail Client" below to send via your email app with the downloaded CSV.`,
        mailtoHref,
        summaryText,
      });
    } finally {
      setIsSendingMail(false);
    }
  };

  const activeCount =
    reportView === 'evaluations' ? filteredEvaluations.length : filteredSessions.length;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Academic Laboratory Assessment Reports
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {currentUser?.name} · {currentUser?.employeeCode || 'FAC'} ·{' '}
            {currentUser?.labRoom || 'ISE-LAB-01'} · Filter by Semester &amp; Branch, download CSV, or send to faculty mail
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-white border border-slate-200 p-1">
            <button
              type="button"
              onClick={() => setScopeMode('assigned')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                scopeMode === 'assigned'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              My Cohorts
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('all')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                scopeMode === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Department
            </button>
          </div>

          <button
            onClick={handlePrint}
            className="py-1.5 px-3 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors flex items-center gap-1.5 border border-slate-200"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print View</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveNavTab('marks_evaluation')}
            className="py-1.5 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors flex items-center gap-1.5 border border-emerald-200"
          >
            <Award className="w-3.5 h-3.5" />
            <span>30-Mark &amp; Absence Reports</span>
          </button>

          <button
            type="button"
            onClick={openMailModal}
            className="py-1.5 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-colors flex items-center gap-1.5"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Send to Mail</span>
          </button>

          <button
            onClick={exportCSV}
            className="py-1.5 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 bg-white border border-slate-200 rounded-xl p-3">
        <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
          <button
            type="button"
            onClick={() => setReportView('evaluations')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
              reportView === 'evaluations'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            30-Mark Evaluation ({filteredEvaluations.length})
          </button>
          <button
            type="button"
            onClick={() => setReportView('sessions')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
              reportView === 'sessions'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Execution Sessions ({filteredSessions.length})
          </button>
        </div>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by student, USN, or experiment..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs focus:outline-hidden focus:border-blue-500"
          />
        </div>

        <select
          value={selectedSemester}
          onChange={(e) => setSelectedSemester(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-mono focus:outline-hidden focus:border-blue-500"
        >
          <option value="all">All Semesters</option>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
            <option key={sem} value={String(sem)}>
              Semester {sem}
            </option>
          ))}
        </select>

        <select
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-mono focus:outline-hidden focus:border-blue-500 max-w-[200px]"
        >
          <option value="all">All Branches</option>
          {branchOptions.map((branch) => (
            <option key={branch} value={branch}>
              {branch}
            </option>
          ))}
        </select>

        <select
          value={selectedBatch}
          onChange={(e) => setSelectedBatch(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-mono focus:outline-hidden focus:border-blue-500"
        >
          <option value="all">All Batches</option>
          <option value="Batch A">Batch A</option>
          <option value="Batch B">Batch B</option>
          <option value="Batch C">Batch C</option>
        </select>

        <select
          value={selectedSubject}
          onChange={(e) => setSelectedSubject(e.target.value)}
          className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-mono focus:outline-hidden focus:border-blue-500"
        >
          <option value="all">All Subjects</option>
          {subjects.map((sub) => (
            <option key={sub.id} value={sub.name}>
              {sub.code}: {sub.name.slice(0, 25)}...
            </option>
          ))}
        </select>
      </div>

      {/* Official Institutional Letterhead */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-blue-600">
              {COLLEGE_CONFIG.shortName} · Official Assessment Record
            </div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              {COLLEGE_CONFIG.name}
            </h2>
            <p className="text-xs text-slate-700">
              {selectedBranch === 'all' ? COLLEGE_CONFIG.department : selectedBranch} ·{' '}
              {selectedSemester === 'all' ? 'All Semesters' : `Semester ${selectedSemester}`} ·{' '}
              {currentUser?.labRoom || COLLEGE_CONFIG.labFacility}
            </p>
          </div>
          <div className="text-left sm:text-right text-[11px] font-mono text-slate-600 shrink-0 space-y-0.5">
            <div className="text-slate-700 font-semibold">
              {COLLEGE_CONFIG.city}, Karnataka - {COLLEGE_CONFIG.pincode}
            </div>
            <div className="text-slate-500 text-[10px]">
              Faculty: {currentUser?.name} ({currentUser?.employeeCode || 'FAC'})
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600 pt-1 font-mono">
          <span>
            Continuous Evaluation Report (Conduction /10 + Record /10 + Viva/Quiz /10 = 30)
          </span>
          <span className="tabular-nums">
            Filtered Records: <strong className="text-emerald-700">{activeCount}</strong>
          </span>
        </div>
      </div>

      {/* Reports Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          {reportView === 'evaluations' ? (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[10px] font-mono">
                  <th className="py-3 px-4">USN</th>
                  <th className="py-3 px-4">Student Name</th>
                  <th className="py-3 px-4">Sem · Branch · Batch</th>
                  <th className="py-3 px-4">Experiment</th>
                  <th className="py-3 px-4 text-right">Conduction /10</th>
                  <th className="py-3 px-4 text-right">Record /10</th>
                  <th className="py-3 px-4 text-right">Viva / Quiz /10</th>
                  <th className="py-3 px-4 text-right">Final /30</th>
                  <th className="py-3 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {filteredEvaluations.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 px-4 text-center font-sans text-xs text-slate-500">
                      No evaluation records found for this Semester and Branch selection yet.
                    </td>
                  </tr>
                ) : (
                  filteredEvaluations.map((ev) => {
                    const branch = studentDeptById.get(ev.studentId) || COLLEGE_CONFIG.department;
                    const cond =
                      typeof ev.netCodingMarks === 'number' ? ev.netCodingMarks : ev.executionMarks;
                    const mode = ev.selectedActivityType === 'viva' ? 'Viva' : 'Quiz';
                    const vq = ev.selectedActivityType === 'viva' ? ev.vivaMarks : ev.quizMarks;
                    return (
                      <tr key={ev.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-bold text-blue-600">{ev.usn}</td>
                        <td className="py-3 px-4 font-sans font-semibold text-slate-800">
                          {ev.studentName}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          Sem {ev.semesterNumber} · {branch} · {ev.batch}
                        </td>
                        <td className="py-3 px-4 font-sans text-slate-700 max-w-[200px] truncate">
                          Exp #{ev.experimentNumber}: {ev.experimentTitle}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-800 tabular-nums">
                          {cond} / 10
                        </td>
                        <td className="py-3 px-4 text-right text-slate-800 tabular-nums">
                          {ev.labRecordMarks} / 10
                        </td>
                        <td className="py-3 px-4 text-right text-slate-800 tabular-nums">
                          {vq} / 10{' '}
                          <span className="text-[10px] text-slate-500">({mode})</span>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {getDisplayFinalMarks(ev)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                              ev.resultStatus === 'Evaluated'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : ev.resultStatus === 'Pending'
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {ev.resultStatus}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[10px] font-mono">
                  <th className="py-3 px-4">USN</th>
                  <th className="py-3 px-4">Student Name</th>
                  <th className="py-3 px-4">Sem · Branch · Batch</th>
                  <th className="py-3 px-4">Experiment Title</th>
                  <th className="py-3 px-4 text-right">Active Focus</th>
                  <th className="py-3 px-4 text-right">Compilations</th>
                  <th className="py-3 px-4 text-right">Executions</th>
                  <th className="py-3 px-4 text-right">Marks (/30)</th>
                  <th className="py-3 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 px-4 text-center font-sans text-xs text-slate-500">
                      No student lab records found for this scope and filter yet. Records populate as students execute and submit lab sessions.
                    </td>
                  </tr>
                ) : (
                  filteredSessions.map((s) => {
                    const branch = studentDeptById.get(s.studentId) || COLLEGE_CONFIG.department;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-bold text-blue-600">{s.usn}</td>
                        <td className="py-3 px-4 font-sans font-semibold text-slate-800">
                          {s.studentName}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          Sem {s.semesterNumber} · {branch} · {s.batch}
                        </td>
                        <td className="py-3 px-4 font-sans text-slate-700 max-w-[200px] truncate">
                          {s.experimentName}
                        </td>
                        <td className="py-3 px-4 text-right text-emerald-700 font-semibold tabular-nums">
                          {Math.floor(s.activeTimeSeconds / 60)}m {s.activeTimeSeconds % 60}s
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700 tabular-nums">
                          {s.compilationAttempts}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-700 tabular-nums">
                          {s.programExecutions}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {s.score !== undefined ? `${s.score} / 30` : 'Pending'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                              s.status === 'completed'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-blue-50 text-blue-700 border border-blue-200'
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Send Report to Mail Modal */}
      {isMailModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">Send Student Report to Mail</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsMailModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendReportEmail} className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-blue-900 font-mono text-[11px]">
                Scope: {selectedSemester === 'all' ? 'All Semesters' : `Semester ${selectedSemester}`} ·{' '}
                {selectedBranch === 'all' ? 'All Branches' : selectedBranch} ·{' '}
                {selectedBatch === 'all' ? 'All Batches' : selectedBatch} ({activeCount} records)
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Faculty Recipient Email
                </label>
                <input
                  type="email"
                  required
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="faculty@gsss.edu.in"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Email Subject</label>
                <input
                  type="text"
                  required
                  value={mailSubject}
                  onChange={(e) => setMailSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Notes (Included in Report Summary)
                </label>
                <textarea
                  rows={2}
                  value={mailNotes}
                  onChange={(e) => setMailNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 focus:outline-hidden focus:border-blue-500"
                />
              </div>

              {mailResult && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-emerald-900">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span className="text-[11px]">{mailResult.message}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {mailResult.mailtoHref && (
                      <a
                        href={mailResult.mailtoHref}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Mail Client</span>
                      </a>
                    )}
                    {mailResult.summaryText && (
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(mailResult.summaryText || '');
                          setCopiedSummary(true);
                          setTimeout(() => setCopiedSummary(false), 2000);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        {copiedSummary ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied Summary</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Summary</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsMailModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 font-semibold"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={isSendingMail}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{isSendingMail ? 'Preparing...' : 'Prepare & Download for Mail'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
