import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { BatchName, UserRole } from '../../types';
import { COLLEGE_BRANCHES, COLLEGE_CONFIG } from '../../constants/college';
import {
  Code2,
  Lock,
  Mail,
  User as UserIcon,
  GraduationCap,
  Users,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  UserPlus,
  LogIn,
  Loader2,
  Eye,
  EyeOff,
  Plus,
  X,
} from 'lucide-react';

export const AuthPage: React.FC = () => {
  const { login, registerUser, subjects } = useApp();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [selectedRole, setSelectedRole] = useState<UserRole>('teacher');

  // Sign In Form states
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Register Form states
  const [regRole, setRegRole] = useState<'student' | 'teacher'>('teacher');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regUsn, setRegUsn] = useState('');
  const [regSemester, setRegSemester] = useState<number>(5);
  const [regBatch, setRegBatch] = useState<BatchName>('Batch A');
  const [regDepartment, setRegDepartment] = useState<string>(
    COLLEGE_BRANCHES[0] || 'Information Science & Engineering'
  );
  const [regEmployeeCode, setRegEmployeeCode] = useState('');
  const [draftBranch, setDraftBranch] = useState<string>(
    COLLEGE_BRANCHES[0] || 'Computer Science & Engineering'
  );
  const [draftSem, setDraftSem] = useState<number>(5); // 0 = All Semesters (1-8)
  const [draftBatch, setDraftBatch] = useState<BatchName | 'ALL'>('Batch A');
  const [draftSubjectId, setDraftSubjectId] = useState<string>('');
  const [draftCustomSubjectName, setDraftCustomSubjectName] = useState<string>('');
  const [regAssignedBatches, setRegAssignedBatches] = useState<
    Array<{
      semester: number;
      batch: BatchName;
      subjectId: string;
      department: string;
      subjectName?: string;
    }>
  >([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Errors & feedback
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pendingSignIn, setPendingSignIn] = useState<{
    email: string;
    role: UserRole;
    password?: string;
  } | null>(null);

  const semesterSubjects = useMemo(() => {
    const exact = subjects.filter((s) => {
      const semMatch = draftSem === 0 || s.semesterNumber === draftSem;
      const branchMatch =
        draftBranch === 'All Branches' ||
        s.department.toLowerCase() === draftBranch.toLowerCase();
      return semMatch && branchMatch;
    });
    if (draftSem === 0 && draftBranch === 'All Branches') {
      return exact;
    }
    const sameSemOtherBranch =
      draftSem > 0
        ? subjects.filter(
            (s) =>
              s.semesterNumber === draftSem &&
              (draftBranch === 'All Branches'
                ? false
                : s.department.toLowerCase() !== draftBranch.toLowerCase())
          )
        : [];
    return [...exact, ...sameSemOtherBranch];
  }, [subjects, draftBranch, draftSem]);

  const otherSubjects = useMemo(() => {
    const primaryIds = new Set(semesterSubjects.map((s) => s.id));
    return subjects.filter((s) => !primaryIds.has(s.id));
  }, [subjects, semesterSubjects]);

  useEffect(() => {
    if (draftSubjectId === '__custom__') return;
    const preferred = semesterSubjects[0] || subjects[0];
    if (!preferred) {
      setDraftSubjectId('');
      return;
    }
    const stillInPrimary = semesterSubjects.some((s) => s.id === draftSubjectId);
    if (!stillInPrimary) {
      setDraftSubjectId(preferred.id);
    }
  }, [semesterSubjects, subjects, draftSubjectId]);

  const handleRoleChange = (role: UserRole) => {
    setSelectedRole(role);
    setIdentifier('');
    setPassword('');
    setErrors({});
    setAuthError(null);
  };

  const buildEntriesFromSelection = () => {
    const isCustom = draftSubjectId === '__custom__';
    const customName = draftCustomSubjectName.trim();
    if (isCustom && !customName) {
      return { error: 'Please enter the subject name.', entries: [] };
    }

    const targetSems = draftSem === 0 ? [1, 2, 3, 4, 5, 6, 7, 8] : [draftSem];
    const targetBatches: BatchName[] =
      draftBatch === 'ALL' ? ['Batch A', 'Batch B', 'Batch C'] : [draftBatch];

    const entries: Array<{
      semester: number;
      batch: BatchName;
      subjectId: string;
      department: string;
      subjectName?: string;
    }> = [];

    for (const sem of targetSems) {
      let resolvedSubjId = draftSubjectId;
      if (!isCustom) {
        if (draftSem === 0) {
          const matchForSem =
            subjects.find(
              (s) =>
                s.semesterNumber === sem &&
                (draftBranch === 'All Branches' ||
                  s.department.toLowerCase() === draftBranch.toLowerCase())
            ) ||
            subjects.find((s) => s.semesterNumber === sem) ||
            subjects.find((s) => s.id === draftSubjectId) ||
            subjects[0];
          resolvedSubjId = matchForSem?.id || '';
        } else {
          resolvedSubjId =
            draftSubjectId || semesterSubjects[0]?.id || subjects[0]?.id || '';
        }
      }

      if (!resolvedSubjId && !isCustom) continue;

      for (const b of targetBatches) {
        entries.push({
          semester: sem,
          batch: b,
          subjectId: isCustom ? '__custom__' : resolvedSubjId,
          department: draftBranch,
          ...(isCustom ? { subjectName: customName } : {}),
        });
      }
    }

    return { error: null, entries };
  };

  const handleAddDraftBatch = () => {
    const built = buildEntriesFromSelection();
    if (built.error) {
      setErrors((prev) => ({ ...prev, regSubject: built.error! }));
      return;
    }
    if (built.entries.length === 0) return;

    setRegAssignedBatches((prev) => {
      const next = [...prev];
      for (const entry of built.entries) {
        const exists = next.some(
          (b) =>
            b.department === entry.department &&
            b.semester === entry.semester &&
            b.batch === entry.batch &&
            b.subjectId === entry.subjectId &&
            (b.subjectName || '') === (entry.subjectName || '')
        );
        if (!exists) next.push(entry);
      }
      return next;
    });
    setErrors((prev) => {
      if (!prev.regSubject) return prev;
      const next = { ...prev };
      delete next.regSubject;
      return next;
    });
  };

  const handleRemoveDraftBatch = (index: number) => {
    setRegAssignedBatches((prev) => prev.filter((_, idx) => idx !== index));
  };

  const validateEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};

    if (!identifier.trim()) {
      newErrors.identifier =
        selectedRole === 'teacher'
          ? 'Institutional email or Employee ID is required.'
          : selectedRole === 'student'
          ? 'Your University Seat Number (USN) is required.'
          : 'Administrator email is required.';
    } else if (selectedRole === 'student' && identifier.includes('@')) {
      newErrors.identifier =
        'Individual verification required: enter your USN (e.g. 4GW24IS010), not email.';
    } else if (selectedRole === 'admin' && !validateEmail(identifier)) {
      newErrors.identifier = 'Please provide a valid institutional email address.';
    }

    if (!password) {
      newErrors.password = 'Password is required.';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters.';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      setAuthError(null);
      return;
    }

    setErrors({});
    setIsLoggingIn(true);
    try {
      const result = await login(identifier, selectedRole, password);
      if (!result.success) {
        setAuthError(result.error || 'Authentication failed. Please check your credentials.');
      } else {
        setAuthError(null);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};

    if (!regName.trim() || regName.trim().length < 2) {
      newErrors.regName = 'Full legal name is required.';
    }
    if (!regEmail.trim() || !validateEmail(regEmail)) {
      newErrors.regEmail =
        regRole === 'teacher'
          ? 'Please enter a valid email address.'
          : 'Please enter a valid institutional email.';
    }
    if (!regPassword || regPassword.length < 6) {
      newErrors.regPassword = 'Password must be at least 6 characters.';
    }
    if (regRole === 'student' && !regUsn.trim()) {
      newErrors.regUsn = 'University USN is required (e.g. 4GW24IS015).';
    }

    let finalAssignedBatches:
      | Array<{
          semester: number;
          batch: BatchName;
          subjectId: string;
          department: string;
          subjectName?: string;
        }>
      | undefined;

    if (regRole === 'teacher') {
      if (regAssignedBatches.length > 0) {
        finalAssignedBatches = regAssignedBatches;
      } else {
        const built = buildEntriesFromSelection();
        if (built.error) {
          newErrors.regSubject = built.error;
        } else {
          finalAssignedBatches = built.entries;
        }
      }

      if (!newErrors.regSubject && (!finalAssignedBatches || finalAssignedBatches.length === 0)) {
        newErrors.regSubject = 'Please select the branch, semester, and subject you take.';
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setAuthError(null);
    setSuccessMsg(null);
    setIsSubmitting(true);

    try {
      const result = await registerUser({
        name: regName,
        email: regEmail,
        password: regPassword,
        role: regRole,
        usn: regUsn,
        semester: regSemester,
        batch: regBatch,
        department:
          regRole === 'teacher'
            ? finalAssignedBatches?.[0]?.department || draftBranch
            : regDepartment,
        employeeCode: regRole === 'teacher' ? regEmployeeCode : undefined,
        assignedBatches: finalAssignedBatches,
        autoSignIn: false,
      });

      if (!result.success) {
        setAuthError(result.errorMessage || result.message);
        return;
      }

      const signedIdentifier =
        regRole === 'student'
          ? (result.user?.usn || regUsn.trim().toUpperCase())
          : regEmail.trim().toLowerCase();
      setPendingSignIn({ email: signedIdentifier, role: regRole, password: regPassword });
      setSuccessMsg(result.message || 'Account created and saved to SmartLab database.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f8ff] flex items-center justify-center p-4 sm:p-6 lg:p-10">
      <div className={`w-full ${mode === 'register' ? 'max-w-xl' : 'max-w-lg'}`}>
        {/* Centered Sign-In / Registration / Recovery Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col justify-center">
          {/* Compact Institutional Header */}
          <div className="flex items-center gap-3 pb-5 mb-5 border-b border-slate-100">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
              <Code2 className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-blue-600 font-mono">
                {COLLEGE_CONFIG.shortName} · {COLLEGE_CONFIG.labFacility}
              </div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 truncate">
                SmartLab Faculty &amp; Lab Portal
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                {COLLEGE_CONFIG.name}
              </p>
            </div>
          </div>
          {/* Primary Mode Switcher */}
          {mode !== 'forgot' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrors({});
                  setAuthError(null);
                  setSuccessMsg(null);
                }}
                className={`py-2 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrors({});
                  setAuthError(null);
                  setSuccessMsg(null);
                }}
                className={`py-2 px-4 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Register Account</span>
              </button>
            </div>
          )}

          {authError && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs space-y-2">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
              {pendingSignIn && (
                <button
                  type="button"
                  onClick={() => {
                    void login(pendingSignIn.email, pendingSignIn.role, pendingSignIn.password);
                  }}
                  className="w-full py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                >
                  Open SmartLab Workspace
                </button>
              )}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedRole === 'teacher'
                    ? 'Faculty Portal Login'
                    : selectedRole === 'student'
                    ? 'Student Portal Login'
                    : 'Administrator Login'}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {selectedRole === 'teacher'
                    ? 'Sign in with your faculty email or Employee ID to open your personal teaching workspace.'
                    : selectedRole === 'student'
                    ? 'Sign in strictly using your own University Seat Number (USN) and password.'
                    : 'Sign in with your administrator credentials.'}
                </p>
              </div>

              {/* Role Selection Tabs: Faculty, Student, Admin */}
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-2">
                  Portal Role
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRoleChange('teacher')}
                    className={`py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                      selectedRole === 'teacher'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>Faculty</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRoleChange('student')}
                    className={`py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                      selectedRole === 'student'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>Student</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRoleChange('admin')}
                    className={`py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                      selectedRole === 'admin'
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Admin</span>
                  </button>
                </div>
              </div>

              {/* Email / USN / Faculty ID */}
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  {selectedRole === 'teacher'
                    ? 'Faculty Email or Employee ID'
                    : selectedRole === 'student'
                    ? 'Student University Seat Number (USN)'
                    : 'Administrator Email'}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className={`w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500 focus:bg-white ${
                      selectedRole === 'student' ? 'font-mono uppercase' : ''
                    }`}
                    placeholder={
                      selectedRole === 'teacher'
                        ? 'faculty@gsss.edu.in or TCH-ISE-001'
                        : selectedRole === 'student'
                        ? 'e.g. 4GW24IS010'
                        : 'admin@gsss.edu.in'
                    }
                  />
                </div>
                {errors.identifier && (
                  <p className="text-[11px] text-rose-600 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    {errors.identifier}
                  </p>
                )}
              </div>

              {/* Password */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setErrors({});
                      setAuthError(null);
                      setSuccessMsg(null);
                    }}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Password help?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-9 pr-9 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500 focus:bg-white"
                    placeholder="Enter password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 p-0.5"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-[11px] text-rose-600 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />
                    {errors.password}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                {isLoggingIn ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying Credentials...</span>
                  </>
                ) : (
                  <>
                    <span>
                      {selectedRole === 'teacher'
                        ? 'Sign In to Faculty Dashboard'
                        : selectedRole === 'admin'
                        ? 'Sign In to Admin Console'
                        : 'Sign In to Student Portal'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : mode === 'register' ? (
            /* Registration Form (Faculty or Student) */
            <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Register Account Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRegRole('teacher');
                      setErrors({});
                    }}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      regRole === 'teacher'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>Faculty / Teacher</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRegRole('student');
                      setErrors({});
                    }}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      regRole === 'student'
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>Student</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500"
                      placeholder={
                        regRole === 'student' ? 'e.g. Ananya Sharma' : 'e.g. Prof. Kavitha M'
                      }
                    />
                  </div>
                  {errors.regName && (
                    <p className="text-[11px] text-rose-600 mt-1">{errors.regName}</p>
                  )}
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 block mb-1">
                    {regRole === 'teacher' ? 'Email' : 'Institutional Email'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500"
                      placeholder={regRole === 'teacher' ? 'Enter your email' : 'name@gsss.edu.in'}
                    />
                  </div>
                  {errors.regEmail && (
                    <p className="text-[11px] text-rose-600 mt-1">{errors.regEmail}</p>
                  )}
                </div>
              </div>

              {regRole === 'student' ? (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-xs font-medium text-slate-700 block mb-1">USN</label>
                      <input
                        type="text"
                        value={regUsn}
                        onChange={(e) => setRegUsn(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono text-xs focus:outline-hidden focus:border-blue-500 uppercase"
                        placeholder="4GW24IS015"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-700 block mb-1">Semester</label>
                      <select
                        value={regSemester}
                        onChange={(e) => setRegSemester(Number(e.target.value))}
                        className="w-full px-2 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500 font-mono"
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                          <option key={s} value={s}>
                            Sem {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-700 block mb-1">Batch</label>
                      <select
                        value={regBatch}
                        onChange={(e) => setRegBatch(e.target.value as BatchName)}
                        className="w-full px-2 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500 font-mono"
                      >
                        <option value="Batch A">Batch A</option>
                        <option value="Batch B">Batch B</option>
                        <option value="Batch C">Batch C</option>
                      </select>
                    </div>
                  </div>

                  {errors.regUsn && (
                    <p className="text-[11px] text-rose-600 -mt-1">{errors.regUsn}</p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-700 block mb-1">
                        Department
                      </label>
                      <select
                        value={regDepartment}
                        onChange={(e) => setRegDepartment(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500"
                      >
                        {COLLEGE_BRANCHES.map((branch) => (
                          <option key={branch} value={branch}>
                            {branch}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-medium text-slate-700 block mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500"
                          placeholder="Minimum 6 characters"
                        />
                      </div>
                      {errors.regPassword && (
                        <p className="text-[11px] text-rose-600 mt-1">{errors.regPassword}</p>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-700 block mb-1">
                        Employee ID
                      </label>
                      <input
                        type="text"
                        value={regEmployeeCode}
                        onChange={(e) => setRegEmployeeCode(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono text-xs focus:outline-hidden focus:border-blue-500 uppercase"
                        placeholder="TCH-ISE-104 (optional)"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-medium text-slate-700 block mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-hidden focus:border-blue-500"
                          placeholder="Minimum 6 characters"
                        />
                      </div>
                      {errors.regPassword && (
                        <p className="text-[11px] text-rose-600 mt-1">{errors.regPassword}</p>
                      )}
                    </div>
                  </div>

                  {/* Branch, Semester & Subject Taken Picker */}
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">
                        Select Branch, Semester &amp; Subject Name
                      </span>
                      {regAssignedBatches.length > 0 && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-blue-600 font-semibold">
                            {regAssignedBatches.length} selected
                          </span>
                          <button
                            type="button"
                            onClick={() => setRegAssignedBatches([])}
                            className="text-[11px] text-slate-500 hover:text-rose-600 underline"
                          >
                            Clear all
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-medium text-slate-600 block mb-1">
                          Branch
                        </label>
                        <select
                          value={draftBranch}
                          onChange={(e) => setDraftBranch(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-hidden focus:border-blue-500"
                        >
                          <option value="All Branches">All Branches</option>
                          {COLLEGE_BRANCHES.map((branch) => (
                            <option key={branch} value={branch}>
                              {branch}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-medium text-slate-600 block mb-1">
                            Semester
                          </label>
                          <select
                            value={draftSem}
                            onChange={(e) => setDraftSem(Number(e.target.value))}
                            className="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-800 focus:outline-hidden focus:border-blue-500"
                          >
                            <option value={0}>All Sem (1–8)</option>
                            {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                              <option key={s} value={s}>
                                Sem {s}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="text-[11px] font-medium text-slate-600 block mb-1">
                            Batch
                          </label>
                          <select
                            value={draftBatch}
                            onChange={(e) => setDraftBatch(e.target.value as BatchName | 'ALL')}
                            className="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono text-slate-800 focus:outline-hidden focus:border-blue-500"
                          >
                            <option value="ALL">All Batches</option>
                            <option value="Batch A">Batch A</option>
                            <option value="Batch B">Batch B</option>
                            <option value="Batch C">Batch C</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <label className="text-[11px] font-medium text-slate-600 block mb-1">
                          Subject Name
                        </label>
                        <select
                          value={draftSubjectId}
                          onChange={(e) => setDraftSubjectId(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-hidden focus:border-blue-500"
                        >
                          {semesterSubjects.length > 0 && (
                            <optgroup
                              label={
                                draftSem === 0
                                  ? `${draftBranch} Subjects`
                                  : `Semester ${draftSem} Subjects`
                              }
                            >
                              {semesterSubjects.map((subj) => (
                                <option key={subj.id} value={subj.id}>
                                  {draftSem === 0 ? `Sem ${subj.semesterNumber} · ` : ''}
                                  {subj.code} · {subj.name}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {otherSubjects.length > 0 && (
                            <optgroup label="All Other Lab Subjects">
                              {otherSubjects.map((subj) => (
                                <option key={subj.id} value={subj.id}>
                                  Sem {subj.semesterNumber} · {subj.code} · {subj.name} ({subj.department})
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <option value="__custom__">+ Enter Custom Subject Name...</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddDraftBatch}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>

                    {draftSubjectId === '__custom__' && (
                      <div>
                        <label className="text-[11px] font-medium text-slate-600 block mb-1">
                          Custom Subject Name
                        </label>
                        <input
                          type="text"
                          value={draftCustomSubjectName}
                          onChange={(e) => setDraftCustomSubjectName(e.target.value)}
                          placeholder="e.g. Digital Circuits & Microprocessor Lab"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 focus:outline-hidden focus:border-blue-500"
                        />
                      </div>
                    )}

                    {regAssignedBatches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1 max-h-36 overflow-y-auto">
                        {regAssignedBatches.map((item, idx) => {
                          const subj = subjects.find((s) => s.id === item.subjectId);
                          const subjLabel = item.subjectName
                            ? item.subjectName
                            : subj
                            ? `${subj.code} - ${subj.name}`
                            : item.subjectId;
                          return (
                            <span
                              key={`${item.department}-${item.semester}-${item.batch}-${item.subjectId}-${idx}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] text-slate-800"
                            >
                              <span className="font-medium truncate max-w-[280px]">
                                {item.department} · Sem {item.semester} ({item.batch}) · {subjLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveDraftBatch(idx)}
                                className="text-slate-400 hover:text-rose-600 shrink-0"
                                aria-label="Remove selection"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {errors.regSubject && (
                      <p className="text-[11px] text-rose-600">{errors.regSubject}</p>
                    )}
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving Account...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>
                      {regRole === 'teacher'
                        ? 'Create Faculty Account & Save'
                        : 'Create Student Account & Save'}
                    </span>
                  </>
                )}
              </button>
            </form>
          ) : (
            /* Honest Password Recovery Notice */
            <div className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Department Password Reset</h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  SmartLab authenticates directly against the department SQLite credential store and does not send external email reset tokens.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-slate-700 space-y-2">
                <p className="font-semibold text-slate-900">How to reset a forgotten password:</p>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Students &amp; Faculty:</strong> Contact the Lab Administrator to update or reset your account password from the Admin Console.
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrors({});
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs transition-colors"
              >
                Back to Sign In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
