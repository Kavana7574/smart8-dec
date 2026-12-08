import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type {
  AcademicIntegrityAlert,
  AcademicScheme,
  ActivityLog,
  AuthorizedAbsenceCategory,
  AuthorizedAbsenceRequest,
  BatchName,
  ClipboardEventRecord,
  CompilationActivityLog,
  ConductionCriteriaConfig,
  ConductionRubric5,
  DeductionPolicyConfig,
  Experiment,
  ExperimentAttendanceStatus,
  ExperimentEvaluationRecord,
  FacultyNotificationItem,
  LabAttendanceSheet,
  LabSession,
  MakeupApprovalOption,
  MakeupLabRequest,
  PasteActivityLog,
  Quiz,
  QuizAttempt,
  RubricComponentBreakdown,
  ScheduleSlot,
  SchemeMarksDistribution,
  StudentExecutionLog,
  StudentLabSession,
  StudentNotificationItem,
  Subject,
  Submission,
  SupportedLanguage,
  User,
  UserRole,
} from './src/types/index.ts';
import {
  activateAcademicScheme,
  createAuthSession,
  db,
  deleteAuthSession,
  deleteExperimentRecord,
  deleteScheduleSlot,
  deleteStudentNotificationById,
  deleteUserRecord,
  findAuthSessionUser,
  getAcademicSchemeById,
  getAcademicSchemes,
  getActiveAcademicScheme,
  getActivityLogs,
  getAllUsersSanitized,
  getAuthorizedAbsenceRequests,
  getBatches,
  getClipboardEvents,
  getCompilationActivityLogs,
  getConductionCriteriaSetting,
  getDefaultMakeupPenaltySetting,
  getExperimentById,
  getExperimentEvaluationById,
  getExperimentEvaluations,
  getExperiments,
  getFacultyNotifications,
  getIntegrityAlerts,
  getLabAttendanceSheetById,
  getLabAttendanceSheets,
  getLabSessionById,
  getLabSessions,
  getMakeupRequests,
  getPasteActivityLogs,
  getQuizAttempts,
  getQuizById,
  getQuizzes,
  getSchedules,
  getSemesters,
  getStudentExecutionLogs,
  getStudentLabSessions,
  getStudentNotifications,
  getSubjects,
  getSubmissions,
  getUserByEmailStored,
  getUserByEmployeeCodeStored,
  getUserByIdStored,
  getUserByUsnStored,
  hashPassword,
  insertActivityLog,
  insertClipboardEvent,
  insertCompilationActivityLog,
  insertExperimentRecord,
  insertPasteActivityLog,
  insertQuizAttempt,
  insertScheduleSlot,
  insertSemesterAndBatches,
  insertStudentExecutionLog,
  insertSubjectRecord,
  insertSubmission,
  insertUser,
  sanitizeUser,
  seedInitialData,
  setConductionCriteriaSetting,
  setDefaultMakeupPenaltySetting,
  updateUserRecord,
  upsertAcademicScheme,
  upsertAuthorizedAbsenceRequest,
  upsertExperimentEvaluationRecord,
  upsertExperimentRecord,
  upsertFacultyNotification,
  upsertIntegrityAlert,
  upsertLabAttendanceSheet,
  upsertLabSession,
  upsertMakeupRequest,
  upsertQuiz,
  upsertStudentLabSession,
  upsertStudentNotification,
  upsertSubjectRecord,
  verifyPassword,
} from './server/db.ts';
import {
  ABSENT_LOCK_DENIAL_MESSAGE,
  DEFAULT_DEDUCTION_POLICY,
  DEFAULT_MARKS_DISTRIBUTION,
  DEFAULT_RUBRIC_5,
  appendAuditEntry,
  applyAuthorizedPermissionDecision,
  applyMakeupCompletionEvaluation,
  analyzePastedCodeServer,
  calculatePasteDeductionWithPolicy,
  calculateQuizMarksOutOf10,
  calculateVivaMarksOutOf10,
  canFacultyEditAttendanceSheet,
  createBaseEvaluationRecord,
  createLockedAttendanceSheet,
  evaluateLabSubmissionServer,
  findStudentAbsentBlock,
  makeEvaluationId,
  recalculateEvaluationRecord,
  roundTo2,
  updateLockedAttendanceSheet,
} from './server/evalMath.ts';
import { evaluateConductionSubmissionServer } from './server/conductionEvaluator.ts';
import {
  executeCodeOnServer,
  runAllTestCasesOnServer,
  testJudge0Connection,
  type ServerJudge0Config,
} from './server/executor.ts';

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE_NAME = 'smartlab_sid';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface AuthedRequest extends Request {
  user?: User;
  sessionToken?: string;
}

function signToken(rawToken: string): string {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
  return `${rawToken}.${sig}`;
}

function verifySignedToken(signed: string): string | null {
  const dotIdx = signed.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const rawToken = signed.slice(0, dotIdx);
  const sig = signed.slice(dotIdx + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return rawToken;
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (fwdProto.split(',').some((p) => p.trim() === 'https')) return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  if (origin.startsWith('https://')) return true;
  const referer = String(req.headers.referer || '').toLowerCase();
  if (referer.startsWith('https://')) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (host.includes('.run.app')) return true;
  return false;
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const signed = signToken(rawToken);
  const isHttps = isHttpsRequest(req);
  const attrs = isHttps
    ? `${SESSION_COOKIE_NAME}=${encodeURIComponent(signed)}; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=604800`
    : `${SESSION_COOKIE_NAME}=${encodeURIComponent(signed)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`;
  res.setHeader('Set-Cookie', attrs);
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  const attrs = isHttps
    ? `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=None; Secure; Partitioned; Max-Age=0`
    : `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  res.setHeader('Set-Cookie', attrs);
}

function attachUser(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const cookieVal = cookies[SESSION_COOKIE_NAME];
  const authHeader = String(req.headers.authorization || '');
  const bearerVal = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  for (const candidate of [cookieVal, bearerVal]) {
    if (!candidate) continue;
    const rawToken = verifySignedToken(candidate);
    if (rawToken) {
      const user = findAuthSessionUser(rawToken);
      if (user) {
        req.user = user;
        req.sessionToken = rawToken;
        break;
      }
    }
  }
  next();
}

function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return next();
  }
  const requestedWith = req.get('X-Requested-With');
  if (requestedWith === 'SmartLab-Client') {
    return next();
  }
  const origin = req.get('Origin');
  const host = req.get('X-Forwarded-Host') || req.get('Host');
  if (origin && host) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host === host) {
        return next();
      }
    } catch {
      // reject invalid origin below
    }
  }
  res.status(403).json({ error: 'CSRF validation failed: missing X-Requested-With or matching Origin.' });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied: ${roles.join(' or ')} role required.`,
      });
      return;
    }
    next();
  };
}

function addSystemActivity(
  user: Pick<User, 'id' | 'name' | 'role' | 'usn'>,
  action: string,
  details: string,
  severity: ActivityLog['severity'] = 'info'
): ActivityLog {
  const entry: ActivityLog = {
    id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    usn: user.usn,
    action,
    details,
    timestamp: new Date().toISOString(),
    severity,
  };
  insertActivityLog(entry);
  return entry;
}

function isWithinLabTimeSlot(session: LabSession, nowMs: number = Date.now()): {
  within: boolean;
  label: string;
} {
  const label = `${session.startDate} ${session.startTime || '09:00'}-${session.endTime || '11:00'}`;
  if (session.startedAt) {
    const startMs = new Date(session.startedAt).getTime();
    const durationMs = Math.max(15, Number(session.durationMinutes || 120)) * 60_000;
    if (Number.isFinite(startMs)) {
      return { within: nowMs <= startMs + durationMs + 60_000, label };
    }
  }
  if (session.startDate && session.endTime) {
    const endDt = new Date(`${session.startDate}T${session.endTime}:00`);
    if (!Number.isNaN(endDt.getTime())) {
      return { within: nowMs <= endDt.getTime() + 60_000, label };
    }
  }
  return { within: true, label };
}

function isWithinQuizTimeWindow(quiz: Quiz, nowMs: number = Date.now()): {
  allowed: boolean;
  reason?: string;
} {
  if (!quiz.startDate && !quiz.startTime && !quiz.endTime) {
    return { allowed: true };
  }
  const todayStr = new Date(nowMs).toISOString().split('T')[0];
  const dateStr = quiz.startDate || todayStr;
  if (quiz.startDate && quiz.startTime) {
    const startDt = new Date(`${dateStr}T${quiz.startTime}:00`);
    if (!Number.isNaN(startDt.getTime()) && nowMs < startDt.getTime()) {
      return {
        allowed: false,
        reason: `This quiz is scheduled for ${dateStr} starting at ${quiz.startTime}.`,
      };
    }
  }
  if (quiz.endTime) {
    const endDt = new Date(`${dateStr}T${quiz.endTime}:00`);
    if (!Number.isNaN(endDt.getTime()) && nowMs > endDt.getTime() + 60_000) {
      return {
        allowed: false,
        reason: `The scheduled time slot (${dateStr} ${quiz.startTime || ''}–${quiz.endTime}) for this quiz has closed.`,
      };
    }
  }
  return { allowed: true };
}

function resolveCohortActivityType(
  semesterNumber: number,
  batch: BatchName,
  experimentId: string,
  labSessionId?: string
): 'viva' | 'quiz' {
  const sessions = getLabSessions();
  if (labSessionId) {
    const exact = sessions.find((s) => s.id === labSessionId);
    if (exact?.evaluationActivityType) return exact.evaluationActivityType;
  }
  const candidates = sessions
    .filter(
      (s) =>
        !s.isMakeup &&
        s.semesterNumber === semesterNumber &&
        s.batch === batch &&
        s.experimentId === experimentId
    )
    .sort((a, b) => {
      if (a.status === 'ongoing' && b.status !== 'ongoing') return -1;
      if (b.status === 'ongoing' && a.status !== 'ongoing') return 1;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  return candidates[0]?.evaluationActivityType === 'viva' ? 'viva' : 'quiz';
}

function resolveExperimentSchemePolicy(exp?: Experiment | null): {
  scheme: AcademicScheme;
  marksDistribution: SchemeMarksDistribution;
  rubric5: ConductionRubric5;
  deductionPolicy: DeductionPolicyConfig;
} {
  const scheme =
    (exp?.schemeId ? getAcademicSchemeById(exp.schemeId) : null) || getActiveAcademicScheme();
  const baseDist = scheme.marksDistribution || DEFAULT_MARKS_DISTRIBUTION;
  const totalMarks = exp?.maxMarks && exp.maxMarks > 0 ? exp.maxMarks : baseDist.totalMarks;
  const marksDistribution: SchemeMarksDistribution =
    totalMarks !== baseDist.totalMarks && baseDist.totalMarks > 0
      ? {
          totalMarks,
          conductionMax: roundTo2((baseDist.conductionMax / baseDist.totalMarks) * totalMarks),
          recordMax: roundTo2((baseDist.recordMax / baseDist.totalMarks) * totalMarks),
          vivaQuizMax: roundTo2(
            totalMarks -
              roundTo2((baseDist.conductionMax / baseDist.totalMarks) * totalMarks) -
              roundTo2((baseDist.recordMax / baseDist.totalMarks) * totalMarks)
          ),
        }
      : { ...baseDist };

  return {
    scheme,
    marksDistribution,
    rubric5: exp?.rubric5 || scheme.conductionRubric5 || DEFAULT_RUBRIC_5,
    deductionPolicy: exp?.deductionPolicy || scheme.deductionPolicy || DEFAULT_DEDUCTION_POLICY,
  };
}

function ensureEvaluationRecord(
  student: User,
  experiment: Experiment,
  labSessionId?: string,
  originalLabDate?: string
): ExperimentEvaluationRecord {
  const id = makeEvaluationId(student.id, experiment.id);
  const existing = getExperimentEvaluationById(id);
  if (existing) return recalculateEvaluationRecord(existing);

  const sem = student.semester || student.currentSemester || 5;
  const batch: BatchName = student.batch || 'Batch A';
  const selectedActivityType = resolveCohortActivityType(sem, batch, experiment.id, labSessionId);
  const resolved = resolveExperimentSchemePolicy(experiment);

  const created = createBaseEvaluationRecord({
    student,
    experiment,
    labSessionId,
    originalLabDate,
    configuredMakeupPenalty: getDefaultMakeupPenaltySetting(),
    selectedActivityType,
    schemeId: resolved.scheme.id,
    schemeName: resolved.scheme.name,
    appliedMarksDistribution: resolved.marksDistribution,
    appliedRubric5: resolved.rubric5,
    appliedDeductionPolicy: resolved.deductionPolicy,
  });
  upsertExperimentEvaluationRecord(created);
  return created;
}

function isStudentAuthorizedForMakeupSession(
  student: Pick<User, 'id' | 'semester' | 'currentSemester' | 'batch'>,
  session: LabSession
): boolean {
  if (!session.isMakeup) return false;
  if (session.allowedStudentIds && session.allowedStudentIds.length > 0) {
    return session.allowedStudentIds.includes(student.id);
  }
  const sem = student.semester || student.currentSemester || 5;
  const batch = student.batch || 'Batch A';
  return session.semesterNumber === sem && session.batch === batch;
}

function createOrUpdateScheduledMakeupSession(params: {
  student: User;
  experiment: Experiment;
  faculty: User;
  scheduledDate?: string;
  deadlineDate?: string;
  instructions?: string;
  evaluationActivityType?: 'viva' | 'quiz';
  approvalOption?: MakeupApprovalOption;
  approvedPenalty?: 0 | 1 | 2;
  facultyRemarks?: string;
}): { makeupSession: LabSession; updatedMakeupRequest?: MakeupLabRequest } {
  const { student, experiment, faculty } = params;
  const nowIso = new Date().toISOString();
  const today = nowIso.split('T')[0];
  const effectiveDate = params.scheduledDate || today;
  const sem = student.semester || student.currentSemester || 5;
  const batch: BatchName = student.batch || 'Batch A';
  const subject = getSubjects().find(
    (s) => s.id === experiment.subjectId || s.code === experiment.subjectCode
  );
  const existing = getLabSessions().find(
    (s) =>
      s.isMakeup &&
      s.experimentId === experiment.id &&
      s.allowedStudentIds?.includes(student.id) &&
      s.status !== 'completed'
  );
  const activityMode: 'viva' | 'quiz' =
    params.evaluationActivityType ||
    existing?.evaluationActivityType ||
    resolveCohortActivityType(sem, batch, experiment.id);

  const defaultInstructions = params.deadlineDate
    ? `Scheduled make-up lab for ${student.name} (${student.usn || student.id}). Complete by ${params.deadlineDate}.`
    : `Scheduled make-up lab session for ${student.name} (${student.usn || student.id}).`;

  const makeupSession: LabSession = existing
    ? {
        ...existing,
        title: `Make-up Lab: ${experiment.title}`,
        subjectId: subject?.id || experiment.subjectId || existing.subjectId,
        subjectName: subject?.name || existing.subjectName || experiment.subjectCode,
        subjectCode: experiment.subjectCode,
        semesterNumber: sem,
        batch,
        experimentName: experiment.title,
        programmingLanguage: experiment.programmingLanguage,
        teacherId: faculty.id,
        teacherName: faculty.name,
        startDate: effectiveDate,
        startedAt: existing.startedAt || nowIso,
        instructions: params.instructions?.trim() || existing.instructions || defaultInstructions,
        evaluationActivityType: activityMode,
        status: 'ongoing',
        endedAt: undefined,
        isMakeup: true,
        allowedStudentIds: [student.id],
      }
    : {
        id: `ls-makeup-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        title: `Make-up Lab: ${experiment.title}`,
        subjectId: subject?.id || experiment.subjectId || 'sub-is504',
        subjectName: subject?.name || experiment.subjectCode,
        subjectCode: experiment.subjectCode,
        semesterNumber: sem,
        batch,
        experimentId: experiment.id,
        experimentName: experiment.title,
        programmingLanguage: experiment.programmingLanguage,
        teacherId: faculty.id,
        teacherName: faculty.name,
        startDate: effectiveDate,
        startTime: '14:00',
        endTime: '16:00',
        durationMinutes: 120,
        startedAt: nowIso,
        instructions: params.instructions?.trim() || defaultInstructions,
        isCopyPasteRestricted: true,
        evaluationActivityType: activityMode,
        status: 'ongoing',
        createdAt: nowIso,
        isMakeup: true,
        allowedStudentIds: [student.id],
      };

  upsertLabSession(makeupSession);

  let updatedMakeupRequest: MakeupLabRequest | undefined;
  const matchingReq = getMakeupRequests().find(
    (m) =>
      m.studentId === student.id &&
      m.experimentId === experiment.id &&
      (m.status === 'Pending' || m.status === 'Approved')
  );
  if (matchingReq) {
    const nextMakeupRequest: MakeupLabRequest = {
      ...matchingReq,
      status: 'Approved',
      reviewedBy: faculty.name,
      reviewedAt: nowIso,
      facultyRemarks:
        params.facultyRemarks ||
        matchingReq.facultyRemarks ||
        `Make-up lab scheduled for ${effectiveDate}. Coding workspace unlocked.`,
      makeupLabSessionId: makeupSession.id,
      scheduledMakeupDate: effectiveDate,
      completionDeadline: params.deadlineDate || matchingReq.completionDeadline || effectiveDate,
      approvalOption: params.approvalOption || matchingReq.approvalOption,
      approvedPenalty:
        params.approvedPenalty !== undefined
          ? params.approvedPenalty
          : matchingReq.approvedPenalty,
    };
    upsertMakeupRequest(nextMakeupRequest);
    updatedMakeupRequest = nextMakeupRequest;
  }

  return { makeupSession, updatedMakeupRequest };
}

function checkStudentExecutionGate(
  student: User,
  targetLabSessionId?: string | null,
  requestedExperimentId?: string
): {
  allowed: boolean;
  reason?: string;
  activeBatchSession: LabSession | null;
  isMakeupAccess?: boolean;
  isAbsentBlocked?: boolean;
  absentDetails?: LabAttendanceSheet;
} {
  const labSessions = getLabSessions();
  const attendanceSheets = getLabAttendanceSheets();
  const sem = student.semester || student.currentSemester || 5;
  const batch = student.batch || 'Batch A';

  let activeBatchSession: LabSession | null = null;
  let isMakeupAccess = false;

  if (targetLabSessionId) {
    const specific = labSessions.find((s) => s.id === targetLabSessionId);
    if (!specific) {
      return {
        allowed: false,
        reason: 'Target laboratory session was not found.',
        activeBatchSession: null,
      };
    }

    if (specific.isMakeup) {
      if (!isStudentAuthorizedForMakeupSession(student, specific)) {
        return {
          allowed: false,
          reason: 'Access denied: this make-up laboratory session is not assigned to your USN or batch.',
          activeBatchSession: null,
        };
      }
      if (specific.status !== 'ongoing') {
        return {
          allowed: false,
          reason: `Make-up laboratory session is currently ${specific.status} (scheduled for ${specific.startDate}). Wait for faculty to unlock or start it.`,
          activeBatchSession: null,
        };
      }
      activeBatchSession = specific;
      isMakeupAccess = true;
    } else {
      if (specific.semesterNumber !== sem || specific.batch !== batch) {
        return {
          allowed: false,
          reason: 'Access denied: this lab session belongs to another semester or batch.',
          activeBatchSession: null,
        };
      }
      if (
        specific.allowedStudentIds &&
        specific.allowedStudentIds.length > 0 &&
        !specific.allowedStudentIds.includes(student.id)
      ) {
        return {
          allowed: false,
          reason: 'Access denied: this laboratory program is assigned to specific selected students.',
          activeBatchSession: null,
        };
      }
      const regularAbsent = findStudentAbsentBlock({
        student,
        labSession: specific,
        experimentId: requestedExperimentId || specific.experimentId,
        attendanceSheets,
      });
      if (regularAbsent.blocked) {
        return {
          allowed: false,
          reason: regularAbsent.reason || ABSENT_LOCK_DENIAL_MESSAGE,
          activeBatchSession: specific,
          isAbsentBlocked: true,
          absentDetails: regularAbsent.sheet,
        };
      }
      if (specific.status !== 'ongoing') {
        return {
          allowed: false,
          reason: `Laboratory session "${specific.title}" is not currently active.`,
          activeBatchSession: null,
        };
      }
      activeBatchSession = specific;
    }
  } else {
    activeBatchSession =
      labSessions.find(
        (s) =>
          s.status === 'ongoing' &&
          !s.isMakeup &&
          s.semesterNumber === sem &&
          s.batch === batch &&
          (!s.allowedStudentIds ||
            s.allowedStudentIds.length === 0 ||
            s.allowedStudentIds.includes(student.id)) &&
          (!requestedExperimentId || s.experimentId === requestedExperimentId)
      ) || null;

    if (activeBatchSession) {
      const regularAbsent = findStudentAbsentBlock({
        student,
        labSession: activeBatchSession,
        experimentId: requestedExperimentId || activeBatchSession.experimentId,
        attendanceSheets,
      });
      if (regularAbsent.blocked) {
        const makeup = labSessions.find(
          (s) =>
            s.status === 'ongoing' &&
            isStudentAuthorizedForMakeupSession(student, s) &&
            (!requestedExperimentId
              ? s.experimentId === activeBatchSession!.experimentId
              : s.experimentId === requestedExperimentId)
        );
        if (makeup) {
          activeBatchSession = makeup;
          isMakeupAccess = true;
        } else {
          return {
            allowed: false,
            reason: regularAbsent.reason || ABSENT_LOCK_DENIAL_MESSAGE,
            activeBatchSession,
            isAbsentBlocked: true,
            absentDetails: regularAbsent.sheet,
          };
        }
      }
    } else {
      const makeup = labSessions.find(
        (s) =>
          s.status === 'ongoing' &&
          isStudentAuthorizedForMakeupSession(student, s) &&
          (!requestedExperimentId || s.experimentId === requestedExperimentId)
      );
      if (makeup) {
        activeBatchSession = makeup;
        isMakeupAccess = true;
      } else {
        const absentCheck = findStudentAbsentBlock({
          student,
          labSession: null,
          experimentId: requestedExperimentId,
          attendanceSheets,
        });
        if (absentCheck.blocked) {
          return {
            allowed: false,
            reason: absentCheck.reason || ABSENT_LOCK_DENIAL_MESSAGE,
            activeBatchSession: null,
            isAbsentBlocked: true,
            absentDetails: absentCheck.sheet,
          };
        }
      }
    }
  }

  if (!activeBatchSession) {
    return {
      allowed: false,
      reason: `No active laboratory session is currently running for Semester ${sem} (${batch}). Wait for your faculty in-charge to start the session.`,
      activeBatchSession: null,
    };
  }

  return {
    allowed: true,
    activeBatchSession,
    isMakeupAccess,
  };
}

function recordAbsentBlockedAttempt(params: {
  user: User;
  sheet?: LabAttendanceSheet;
  labSessionId?: string;
  experimentId?: string;
  language?: SupportedLanguage;
  codeLength?: number;
  reason?: string;
}) {
  const { user, sheet, labSessionId, experimentId, language, codeLength, reason } = params;
  const blockedLog: StudentExecutionLog = {
    id: `exlog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    studentId: user.id,
    studentName: user.name,
    usn: user.usn || '',
    semesterNumber: user.semester || sheet?.semesterNumber || 5,
    batch: user.batch || sheet?.batch || 'Batch A',
    labSessionId: sheet?.labSessionId || labSessionId || '',
    experimentId: sheet?.experimentId || experimentId || '',
    experimentNumber: sheet?.experimentNumber || 1,
    experimentTitle: sheet?.experimentTitle || 'Locked Lab Session',
    actionType: 'blocked_absent',
    language: language || 'python',
    timestamp: new Date().toISOString(),
    success: false,
    details: reason || ABSENT_LOCK_DENIAL_MESSAGE,
    codeLength,
    verdict: 'Blocked (Marked Absent)',
  };
  insertStudentExecutionLog(blockedLog);
  addSystemActivity(
    user,
    'Access Denied (Marked Absent)',
    reason || ABSENT_LOCK_DENIAL_MESSAGE,
    'warning'
  );
}

function getOrCreateStudentLabSession(student: User, labSession: LabSession): StudentLabSession {
  const all = getStudentLabSessions();
  const existing = all.find(
    (s) => s.studentId === student.id && s.labSessionId === labSession.id
  );
  if (existing) return existing;

  const exp = getExperimentById(labSession.experimentId);
  const nowIso = new Date().toISOString();
  const durationMinutes = labSession.durationMinutes || 120;
  const created: StudentLabSession = {
    id: `sls-${labSession.id}-${student.id}`,
    studentId: student.id,
    studentName: student.name,
    usn: student.usn || '',
    semesterNumber: student.semester || labSession.semesterNumber,
    batch: student.batch || labSession.batch,
    labSessionId: labSession.id,
    experimentName: labSession.experimentName,
    subjectName: labSession.subjectName,
    programmingLanguage: labSession.programmingLanguage,
    sessionStartTime: nowIso,
    loginTime: new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    totalDurationSeconds: 0,
    activeTimeSeconds: 0,
    idleTimeSeconds: 0,
    compilationAttempts: 0,
    successfulCompilations: 0,
    failedCompilations: 0,
    programExecutions: 0,
    executionErrors: 0,
    clipboardViolationCount: 0,
    lastInteractionTime: nowIso,
    status: 'active',
    activityStatus: 'Viewing',
    sessionDurationMinutes: durationMinutes,
    remainingSeconds: durationMinutes * 60,
    testCasesPassed: 0,
    totalTestCases: exp?.testCases.length || 3,
    submissionCount: 0,
    assignmentStatus: 'In Progress',
    currentCode: exp?.starterCode || '# Write your code here\n',
    isSimulated: false,
  };
  upsertStudentLabSession(created);
  return created;
}

function buildBootstrapPayload(user: User) {
  const allUsers = getAllUsersSanitized();
  const academicSchemes = getAcademicSchemes();
  const activeScheme = getActiveAcademicScheme();
  const semesters = getSemesters();
  const batches = getBatches();
  const subjects = getSubjects();
  const experiments = getExperiments();
  const labSessions = getLabSessions();
  const schedules = getSchedules();
  const defaultMakeupPenalty = getDefaultMakeupPenaltySetting();
  const conductionCriteria = getConductionCriteriaSetting();

  if (user.role === 'student') {
    const myStudentSessions = getStudentLabSessions().filter((s) => s.studentId === user.id);
    const mySubmissions = getSubmissions().filter((s) => s.studentId === user.id);
    const myAttempts = getQuizAttempts().filter((a) => a.studentId === user.id);
    const attemptedQuizIds = new Set(myAttempts.map((a) => a.quizId));

    const quizzes = getQuizzes().map((q) => {
      if (attemptedQuizIds.has(q.id)) return q;
      return {
        ...q,
        questions: q.questions.map(({ correctOptionIndex: _c, explanation: _e, ...rest }) => ({
          ...rest,
          correctOptionIndex: -1,
        })),
      };
    });

    const myEvaluations = getExperimentEvaluations().filter((e) => e.studentId === user.id);
    const myPermissions = getAuthorizedAbsenceRequests().filter((r) => r.studentId === user.id);
    const myMakeupRequests = getMakeupRequests().filter((r) => r.studentId === user.id);
    const myPasteLogs = getPasteActivityLogs().filter((l) => l.studentId === user.id);
    const myCompLogs = getCompilationActivityLogs().filter((l) => l.studentId === user.id);
    const myExecLogs = getStudentExecutionLogs().filter((l) => l.studentId === user.id);
    const myAlerts = getIntegrityAlerts().filter((a) => a.studentId === user.id);
    const myClipboard = getClipboardEvents().filter((c) => c.studentId === user.id);
    const myLogs = getActivityLogs().filter((l) => l.userId === user.id);
    const myNotifs = getStudentNotifications().filter(
      (n) => !n.studentId || n.studentId === user.id
    );

    const sem = user.semester || user.currentSemester || 5;
    const batch = user.batch || 'Batch A';
    const allAttendanceSheets = getLabAttendanceSheets();
    const myAttendanceSheets = allAttendanceSheets
      .filter((s) => s.semesterNumber === sem && s.batch === batch)
      .map((s) => ({
        ...s,
        entries: s.entries.filter((e) => e.studentId === user.id),
      }));

    // Strict backend content lock: redact lab question, starter code, test cases & regular saved code
    // whenever a student is marked ABSENT in a locked attendance sheet and has no ongoing approved make-up lab.
    const ongoingMakeupExpIds = new Set(
      labSessions
        .filter(
          (ls) =>
            ls.isMakeup &&
            ls.status === 'ongoing' &&
            isStudentAuthorizedForMakeupSession(user, ls)
        )
        .map((ls) => ls.experimentId)
    );
    const lockedAbsentRegularSessionIds = new Set<string>();
    const lockedAbsentExpIds = new Set<string>();
    for (const ls of labSessions) {
      if (ls.isMakeup) continue;
      if (ls.semesterNumber !== sem || ls.batch !== batch) continue;
      const absBlock = findStudentAbsentBlock({
        student: user,
        labSession: ls,
        experimentId: ls.experimentId,
        attendanceSheets: allAttendanceSheets,
      });
      if (absBlock.blocked) {
        lockedAbsentRegularSessionIds.add(ls.id);
        if (!ongoingMakeupExpIds.has(ls.experimentId)) {
          lockedAbsentExpIds.add(ls.experimentId);
        }
      }
    }

    const sanitizedExperiments = experiments.map((exp) =>
      lockedAbsentExpIds.has(exp.id)
        ? {
            ...exp,
            description: ABSENT_LOCK_DENIAL_MESSAGE,
            problemStatement: ABSENT_LOCK_DENIAL_MESSAGE,
            inputFormat: 'Locked (Marked Absent)',
            outputFormat: 'Locked (Marked Absent)',
            constraints: [],
            starterCode: '',
            testCases: [],
          }
        : exp
    );

    const sanitizedLabSessions = labSessions.map((ls) =>
      lockedAbsentRegularSessionIds.has(ls.id)
        ? {
            ...ls,
            instructions: ABSENT_LOCK_DENIAL_MESSAGE,
          }
        : ls
    );

    const sanitizedStudentSessions = myStudentSessions.map((sls) =>
      lockedAbsentRegularSessionIds.has(sls.labSessionId)
        ? {
            ...sls,
            currentCode: '',
          }
        : sls
    );

    const scopedUsers = allUsers.map((u) =>
      u.id === user.id || u.role !== 'student'
        ? u
        : { ...u, email: '' }
    );

    return {
      user,
      users: scopedUsers,
      academicSchemes,
      activeScheme,
      semesters,
      batches,
      subjects,
      experiments: sanitizedExperiments,
      labSessions: sanitizedLabSessions,
      studentLabSessions: sanitizedStudentSessions,
      clipboardEvents: myClipboard,
      activityLogs: myLogs,
      submissions: mySubmissions,
      integrityAlerts: myAlerts,
      studentNotifications: myNotifs,
      facultyNotifications: [],
      quizzes,
      quizAttempts: myAttempts,
      makeupRequests: myMakeupRequests,
      experimentEvaluations: myEvaluations,
      authorizedAbsenceRequests: myPermissions,
      pasteActivityLogs: myPasteLogs,
      compilationActivityLogs: myCompLogs,
      defaultMakeupPenalty,
      conductionCriteria,
      labAttendanceSheets: myAttendanceSheets,
      studentExecutionLogs: myExecLogs,
      schedules,
    };
  }

  return {
    user,
    users: allUsers,
    academicSchemes,
    activeScheme,
    semesters,
    batches,
    subjects,
    experiments,
    labSessions,
    studentLabSessions: getStudentLabSessions(),
    clipboardEvents: getClipboardEvents(),
    activityLogs: getActivityLogs(),
    submissions: getSubmissions(),
    integrityAlerts: getIntegrityAlerts(),
    studentNotifications: getStudentNotifications(),
    facultyNotifications: getFacultyNotifications(),
    quizzes: getQuizzes(),
    quizAttempts: getQuizAttempts(),
    makeupRequests: getMakeupRequests(),
    experimentEvaluations: getExperimentEvaluations(),
    authorizedAbsenceRequests: getAuthorizedAbsenceRequests(),
    pasteActivityLogs: getPasteActivityLogs(),
    compilationActivityLogs: getCompilationActivityLogs(),
    defaultMakeupPenalty,
    conductionCriteria,
    labAttendanceSheets: getLabAttendanceSheets(),
    studentExecutionLogs: getStudentExecutionLogs(),
    schedules,
  };
}

async function createAppServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', attachUser);
  app.use('/api', csrfGuard);

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'smartlab-server' });
  });

  // --- Auth Directory & Session Routes ---
  app.get('/api/auth/directory', (_req, res) => {
    const allUsers = getAllUsersSanitized();
    const teachers = allUsers
      .filter((u) => u.role === 'teacher')
      .map((t) => ({
        id: t.id,
        name: t.name,
        email: t.email,
        role: t.role,
        avatar: t.avatar,
        employeeCode: t.employeeCode,
        designation: t.designation,
        department: t.department,
        labRoom: t.labRoom,
        specialization: t.specialization,
        assignedBatches: t.assignedBatches || [],
        createdAt: t.createdAt,
      }));
    const students = allUsers
      .filter((u) => u.role === 'student')
      .map((s) => ({
        id: s.id,
        name: s.name,
        usn: s.usn,
        role: s.role,
        semester: s.semester || s.currentSemester || 5,
        batch: s.batch || 'Batch A',
        department: s.department,
        createdAt: s.createdAt,
      }));
    res.json({
      teachers,
      students,
      subjects: getSubjects(),
      semesters: getSemesters(),
    });
  });

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    res.json({ user: req.user || null });
  });

  app.post('/api/auth/login', (req, res) => {
    const { identifier, role, password } = req.body as {
      identifier?: string;
      role?: UserRole;
      password?: string;
    };

    const cleanId = (identifier || '').trim();
    const rawPw = password || '';
    if (!cleanId || !rawPw || !role) {
      res.status(400).json({ error: 'Identifier, role, and password are required.' });
      return;
    }

    if (role === 'student') {
      if (cleanId.includes('@')) {
        res.status(400).json({
          error: 'Students must sign in strictly using their University Seat Number (USN) and password.',
        });
        return;
      }
      const student = getUserByUsnStored(cleanId.toUpperCase());
      if (!student || student.role !== 'student') {
        res.status(401).json({
          error: 'No student account found for this USN. Please check your USN or register.',
        });
        return;
      }
      if (!verifyPassword(rawPw, student.passwordHash)) {
        res.status(401).json({ error: 'Incorrect password for this USN.' });
        return;
      }
      const token = crypto.randomBytes(32).toString('hex');
      createAuthSession(student.id, token);
      setSessionCookie(req, res, token);
      const safeUser = sanitizeUser(student);
      addSystemActivity(
        safeUser,
        'Student Login',
        `Authenticated session started via USN ${safeUser.usn}`,
        'success'
      );
      res.json({
        user: safeUser,
        sessionToken: signToken(token),
        bootstrap: buildBootstrapPayload(safeUser),
      });
      return;
    }

    if (role === 'teacher' || role === 'admin') {
      const account =
        role === 'teacher' && !cleanId.includes('@')
          ? getUserByEmployeeCodeStored(cleanId.toUpperCase())
          : getUserByEmailStored(cleanId);
      if (!account || account.role !== role) {
        res.status(401).json({
          error: `No ${role === 'teacher' ? 'faculty' : 'administrator'} account found matching that ${
            role === 'teacher' && !cleanId.includes('@') ? 'Employee ID' : 'email'
          }.`,
        });
        return;
      }
      if (!verifyPassword(rawPw, account.passwordHash)) {
        res.status(401).json({ error: 'Incorrect password.' });
        return;
      }
      const token = crypto.randomBytes(32).toString('hex');
      createAuthSession(account.id, token);
      setSessionCookie(req, res, token);
      const safeUser = sanitizeUser(account);
      addSystemActivity(
        safeUser,
        role === 'teacher' ? 'Faculty Sign-In' : 'Admin Sign-In',
        `Authenticated ${role} session started for ${safeUser.email}`,
        'info'
      );
      res.json({
        user: safeUser,
        sessionToken: signToken(token),
        bootstrap: buildBootstrapPayload(safeUser),
      });
      return;
    }

    res.status(400).json({ error: 'Invalid role selected.' });
  });

  app.post('/api/auth/register', (req, res) => {
    const body = req.body as {
      name?: string;
      email?: string;
      password?: string;
      role?: string;
      usn?: string;
      semester?: number;
      batch?: BatchName;
      department?: string;
      employeeCode?: string;
      designation?: string;
      labRoom?: string;
      assignedBatches?: Array<{
        semester: number;
        batch: BatchName;
        subjectId: string;
        department?: string;
        subjectName?: string;
      }>;
      autoSignIn?: boolean;
    };

    if (body.role !== 'student' && body.role !== 'teacher') {
      res.status(403).json({
        error: 'Self-registration is permitted only for Student and Faculty accounts.',
      });
      return;
    }

    const name = (body.name || '').trim();
    const email = (body.email || '').trim().toLowerCase();
    const password = body.password || '';
    const department = (body.department || 'Information Science & Engineering').trim();

    if (!name || !email || password.length < 6) {
      res.status(400).json({
        error: 'Full name, valid email, and password (minimum 6 characters) are required.',
      });
      return;
    }

    if (getUserByEmailStored(email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    if (body.role === 'student') {
      const usn = (body.usn || '').trim().toUpperCase();
      if (!usn || !/^[0-9][A-Z]{2}[0-9]{2}[A-Z]{2,3}[0-9]{3}$/.test(usn)) {
        res.status(400).json({ error: 'Valid VTU USN format is required (e.g. 4GW24IS010).' });
        return;
      }
      if (getUserByUsnStored(usn)) {
        res.status(409).json({ error: `USN ${usn} is already registered.` });
        return;
      }
      const sem = Number(body.semester) || 5;
      const batch: BatchName = body.batch || 'Batch A';
      const newUser: User = {
        id: `usr-student-${Date.now()}`,
        name,
        studentName: name,
        email,
        role: 'student',
        usn,
        admissionYear: 2024,
        currentSemester: sem,
        semester: sem,
        academicYear: '2026-2027',
        batch,
        department,
        createdAt: new Date().toISOString().split('T')[0],
      };
      const saved = insertUser(newUser, hashPassword(password));
      addSystemActivity(saved, 'Student Registered', `Enrolled ${saved.name} (${saved.usn})`, 'success');
      let signedSessionToken: string | undefined;
      if (body.autoSignIn !== false) {
        const token = crypto.randomBytes(32).toString('hex');
        createAuthSession(saved.id, token);
        setSessionCookie(req, res, token);
        signedSessionToken = signToken(token);
      }
      res.status(201).json({
        success: true,
        user: saved,
        sessionToken: signedSessionToken,
        message: `Registered student ${saved.name} (${saved.usn}).`,
      });
      return;
    }

    const empCode = (body.employeeCode || `TCH-ISE-${Math.floor(100 + Math.random() * 899)}`).trim().toUpperCase();
    const existingSubjects = getSubjects();
    const resolvedAssignedBatches: Array<{
      semester: number;
      batch: BatchName;
      subjectId: string;
      department?: string;
    }> = [];

    if (Array.isArray(body.assignedBatches)) {
      for (const item of body.assignedBatches) {
        let subjId = item.subjectId;
        const customName = (item.subjectName || '').trim();
        const deptName = (item.department && item.department !== 'All Branches'
          ? item.department
          : department || 'Computer Science & Engineering').trim();

        if ((!subjId || subjId === '__custom__' || subjId.startsWith('custom-')) && customName) {
          const foundExisting = existingSubjects.find(
            (s) =>
              s.name.toLowerCase() === customName.toLowerCase() &&
              s.semesterNumber === item.semester &&
              s.department.toLowerCase() === deptName.toLowerCase()
          );
          if (foundExisting) {
            subjId = foundExisting.id;
          } else {
            const deptPrefix =
              deptName
                .replace(/[^A-Za-z ]/g, '')
                .split(/\s+/)
                .filter(Boolean)
                .map((w) => w[0])
                .join('')
                .slice(0, 3)
                .toUpperCase() || 'LAB';
            const newSubj: Subject = {
              id: `sub-custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              schemeId: 'schm-2025',
              code: `${deptPrefix}${item.semester}0${Math.floor(1 + Math.random() * 8)}`,
              name: customName,
              semesterNumber: item.semester,
              department: deptName,
              credits: 2,
              primaryLanguage: 'python',
            };
            upsertSubjectRecord(newSubj);
            existingSubjects.push(newSubj);
            subjId = newSubj.id;
          }
        }
        resolvedAssignedBatches.push({
          semester: item.semester,
          batch: item.batch,
          subjectId: subjId || existingSubjects[0]?.id || 'sub-is504',
          department: item.department || deptName,
        });
      }
    }

    const newTeacher: User = {
      id: `usr-teacher-${Date.now()}`,
      name,
      email,
      role: 'teacher',
      employeeCode: empCode,
      designation: (body.designation || 'Assistant Professor').trim(),
      labRoom: (body.labRoom || 'ISE-LAB-01').trim(),
      department,
      assignedBatches: resolvedAssignedBatches,
      createdAt: new Date().toISOString().split('T')[0],
    };
    const saved = insertUser(newTeacher, hashPassword(password));
    addSystemActivity(saved, 'Faculty Registered', `Added faculty ${saved.name} (${empCode})`, 'success');
    let signedSessionToken: string | undefined;
    if (body.autoSignIn !== false) {
      const token = crypto.randomBytes(32).toString('hex');
      createAuthSession(saved.id, token);
      setSessionCookie(req, res, token);
      signedSessionToken = signToken(token);
    }
    res.status(201).json({
      success: true,
      user: saved,
      sessionToken: signedSessionToken,
      message: `Registered faculty ${saved.name} (${empCode}).`,
    });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res) => {
    if (req.sessionToken) {
      deleteAuthSession(req.sessionToken);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // --- Bootstrap State ---
  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
    res.json(buildBootstrapPayload(req.user!));
  });

  // --- Judge0 Connection Test ---
  app.post('/api/execute/test-judge0', requireAuth, async (req, res) => {
    try {
      const { baseUrl, apiKey } = req.body as { baseUrl?: string; apiKey?: string };
      const result = await testJudge0Connection({ baseUrl, apiKey, useJudge0: true });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to validate Judge0 URL.',
      });
    }
  });

  // --- Real Code Execution ---
  app.post('/api/execute', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { sourceCode, language, stdin, expectedOutput, labSessionId, experimentId, judge0Config } =
      req.body as {
        sourceCode?: string;
        language?: SupportedLanguage;
        stdin?: string;
        expectedOutput?: string;
        labSessionId?: string;
        experimentId?: string;
        judge0Config?: ServerJudge0Config;
      };

    if (!language || !['c', 'python', 'java'].includes(language)) {
      res.status(400).json({ error: 'Unsupported language. Choose c, python, or java.' });
      return;
    }

    let activeSession: LabSession | null = null;
    let studentSession: StudentLabSession | null = null;
    let targetExpId = experimentId;

    if (user.role === 'student') {
      const gate = checkStudentExecutionGate(user, labSessionId, experimentId);
      if (!gate.allowed) {
        if (gate.isAbsentBlocked && gate.absentDetails) {
          const blockedLog: StudentExecutionLog = {
            id: `exlog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            studentId: user.id,
            studentName: user.name,
            usn: user.usn || '',
            semesterNumber: user.semester || gate.absentDetails.semesterNumber,
            batch: user.batch || gate.absentDetails.batch,
            labSessionId: gate.absentDetails.labSessionId,
            experimentId: gate.absentDetails.experimentId,
            experimentNumber: gate.absentDetails.experimentNumber,
            experimentTitle: gate.absentDetails.experimentTitle,
            actionType: 'blocked_absent',
            language,
            timestamp: new Date().toISOString(),
            success: false,
            details: gate.reason || 'Blocked due to locked Absent attendance record.',
            codeLength: (sourceCode || '').length,
            verdict: 'Blocked (Marked Absent)',
          };
          insertStudentExecutionLog(blockedLog);
          addSystemActivity(
            user,
            'Execution Blocked (Marked Absent)',
            gate.reason || 'Absent student attempted code execution.',
            'warning'
          );
        }
        res.status(403).json({
          error: gate.reason || 'Execution is not allowed outside an active batch lab session.',
          isAbsentBlocked: Boolean(gate.isAbsentBlocked),
        });
        return;
      }
      activeSession = gate.activeBatchSession;
      if (activeSession) {
        targetExpId = targetExpId || activeSession.experimentId;
        studentSession = getOrCreateStudentLabSession(user, activeSession);
      }
    }

    try {
      const execRes = await executeCodeOnServer({
        sourceCode: sourceCode || '',
        language,
        stdin: stdin || '',
        expectedOutput,
        judge0Config,
      });

      if (execRes.httpStatus === 422 || execRes.httpStatus === 400) {
        res.status(execRes.httpStatus).json({
          error: execRes.stderr || execRes.status.description,
          execution: execRes,
        });
        return;
      }

      const isCompileError = execRes.status.id === 6;
      const isRuntimeOrWrongError = execRes.status.id !== 3 && execRes.status.id !== 4;
      const success = !isCompileError && !isRuntimeOrWrongError;
      const nowIso = new Date().toISOString();

      let updatedStudentSession: StudentLabSession | null = null;
      let updatedEval: ExperimentEvaluationRecord | null = null;
      let compLog: CompilationActivityLog | null = null;
      let execLog: StudentExecutionLog | null = null;

      if (user.role === 'student' && activeSession && studentSession) {
        updatedStudentSession = {
          ...studentSession,
          compilationAttempts: studentSession.compilationAttempts + 1,
          successfulCompilations: studentSession.successfulCompilations + (isCompileError ? 0 : 1),
          failedCompilations: studentSession.failedCompilations + (isCompileError ? 1 : 0),
          programExecutions: studentSession.programExecutions + 1,
          executionErrors: studentSession.executionErrors + (success ? 0 : 1),
          activityStatus: isCompileError ? 'Compiling' : 'Typing',
          lastInteractionTime: nowIso,
          currentCode: sourceCode || studentSession.currentCode,
        };
        upsertStudentLabSession(updatedStudentSession);

        const exp = targetExpId ? getExperimentById(targetExpId) : null;
        if (exp) {
          const baseEval = ensureEvaluationRecord(user, exp, activeSession.id, activeSession.startDate);
          const resolvedScheme = resolveExperimentSchemePolicy(exp);
          const isWaived =
            baseEval.appliedDeductionPolicy?.policySummary === 'Deductions waived by faculty review.';
          const nextAttempts = baseEval.compilationAttempts + 1;
          updatedEval = recalculateEvaluationRecord({
            ...baseEval,
            appliedDeductionPolicy: isWaived
              ? baseEval.appliedDeductionPolicy
              : resolvedScheme.deductionPolicy,
            compilationAttempts: nextAttempts,
            lastUpdatedAt: nowIso,
          });
          upsertExperimentEvaluationRecord(updatedEval);

          compLog = {
            id: `clog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            studentId: user.id,
            experimentId: exp.id,
            labSessionId: activeSession.id,
            timestamp: nowIso,
            language,
            actionType: 'run',
            success,
            errorSummary: execRes.stderr || execRes.compile_output || undefined,
          };
          insertCompilationActivityLog(compLog);

          execLog = {
            id: `exlog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            studentId: user.id,
            studentName: user.name,
            usn: user.usn || '',
            semesterNumber: user.semester || activeSession.semesterNumber,
            batch: user.batch || activeSession.batch,
            labSessionId: activeSession.id,
            experimentId: exp.id,
            experimentNumber: exp.experimentNumber,
            experimentTitle: exp.title,
            actionType: isCompileError ? 'compilation' : 'execution',
            language,
            timestamp: nowIso,
            success,
            details: success
              ? `Compiled & executed ${language.toUpperCase()} (${execRes.status.description})`
              : `${execRes.status.description}: ${(execRes.stderr || execRes.compile_output || '').slice(0, 120)}`,
            codeLength: (sourceCode || '').length,
            verdict: execRes.status.description,
          };
          insertStudentExecutionLog(execLog);
        }
      }

      res.json({
        execution: execRes,
        studentLabSession: updatedStudentSession,
        experimentEvaluation: updatedEval,
        compilationLog: compLog,
        executionLog: execLog,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Code execution failed.',
      });
    }
  });

  // --- Real Test Case Grading & Lab Program Submission ---
  app.post('/api/submit', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role !== 'student') {
      res.status(403).json({ error: 'Only students can submit practical lab evaluations.' });
      return;
    }

    const { code, language, labSessionId, experimentId, judge0Config } = req.body as {
      code?: string;
      language?: SupportedLanguage;
      labSessionId?: string;
      experimentId?: string;
      judge0Config?: ServerJudge0Config;
    };

    if (!code || !language || !['c', 'python', 'java'].includes(language)) {
      res.status(400).json({ error: 'Source code and valid language are required.' });
      return;
    }

    const gate = checkStudentExecutionGate(user, labSessionId, experimentId);
    if (!gate.allowed || !gate.activeBatchSession) {
      if (gate.isAbsentBlocked && gate.absentDetails) {
        const blockedLog: StudentExecutionLog = {
          id: `exlog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          studentId: user.id,
          studentName: user.name,
          usn: user.usn || '',
          semesterNumber: user.semester || gate.absentDetails.semesterNumber,
          batch: user.batch || gate.absentDetails.batch,
          labSessionId: gate.absentDetails.labSessionId,
          experimentId: gate.absentDetails.experimentId,
          experimentNumber: gate.absentDetails.experimentNumber,
          experimentTitle: gate.absentDetails.experimentTitle,
          actionType: 'blocked_absent',
          language,
          timestamp: new Date().toISOString(),
          success: false,
          details: gate.reason || 'Submission blocked due to locked Absent status.',
          codeLength: code.length,
          verdict: 'Blocked (Marked Absent)',
        };
        insertStudentExecutionLog(blockedLog);
      }
      res.status(403).json({
        error: gate.reason || 'Submission is blocked because no active lab session is open.',
        isAbsentBlocked: Boolean(gate.isAbsentBlocked),
      });
      return;
    }

    const activeSession = gate.activeBatchSession;
    const exp = getExperimentById(experimentId || activeSession.experimentId);
    if (!exp) {
      res.status(404).json({ error: 'Target experiment not found.' });
      return;
    }

    const suite = await runAllTestCasesOnServer({
      sourceCode: code,
      language,
      testCases: exp.testCases,
      judge0Config,
    });

    if (suite.runtimeUnavailableStatus) {
      res.status(suite.runtimeUnavailableStatus).json({
        error: suite.errorMessage || 'Selected runtime is unavailable.',
      });
      return;
    }

    const passedCount = suite.results.filter((r) => r.passed).length;
    const totalCount = Math.max(1, suite.results.length);
    const allPassed = passedCount === totalCount && !suite.hasCompilationError;

    const baseEval = ensureEvaluationRecord(user, exp, activeSession.id, activeSession.startDate);
    const resolvedScheme = resolveExperimentSchemePolicy(exp);
    const conductionCriteria = getConductionCriteriaSetting();
    const highSimilarityAlert = getIntegrityAlerts().some(
      (a) =>
        a.studentId === user.id &&
        a.labSessionId === activeSession.id &&
        a.similarityScore >= 80 &&
        a.status !== 'Dismissed False Positive'
    );

    const executionCount = baseEval.compilationAttempts + 1;
    const slotCheck = isWithinLabTimeSlot(activeSession, Date.now());

    const conductionReport = evaluateConductionSubmissionServer({
      code,
      language,
      experiment: exp,
      suiteResults: suite.results,
      hasCompilationError: suite.hasCompilationError,
      criteria: conductionCriteria,
      rubric5: baseEval.appliedRubric5 || resolvedScheme.rubric5,
      conductionMax:
        baseEval.appliedMarksDistribution?.conductionMax ||
        resolvedScheme.marksDistribution.conductionMax,
      pasteAttempts: baseEval.pasteAttempts,
      highSimilarityDetected: highSimilarityAlert,
      executionCount,
      withinTimeSlot: slotCheck.within,
      timeSlotLabel: slotCheck.label,
    });
    const executionMarks = conductionReport.totalConductionMarks;
    const condMax =
      baseEval.appliedMarksDistribution?.conductionMax ||
      resolvedScheme.marksDistribution.conductionMax ||
      10;
    const totalMax =
      baseEval.appliedMarksDistribution?.totalMarks ||
      resolvedScheme.marksDistribution.totalMarks ||
      30;

    const verdictStatus: Submission['status'] = suite.hasCompilationError
      ? 'Compilation Error'
      : allPassed &&
        conductionReport.logicalCorrectnessStatus === 'Correct' &&
        conductionReport.codeCompletenessStatus === 'Complete'
      ? 'Accepted'
      : 'Wrong Answer';

    const scoreTotal = Math.round((executionMarks / condMax) * totalMax);
    const avgTime =
      suite.results.length > 0
        ? Math.round(
            (suite.results.reduce((s, r) => s + r.executionTime, 0) / suite.results.length) * 1000
          ) / 1000
        : 0.02;
    const maxMemory =
      suite.results.length > 0 ? Math.max(...suite.results.map((r) => r.memoryKb)) : 8192;

    const nowIso = new Date().toISOString();
    const studentSession = getOrCreateStudentLabSession(user, activeSession);

    const evaluationSummary =
      conductionReport.deductionReasons.length > 0
        ? `${passedCount}/${totalCount} tests passed (${verdictStatus}) · Conduction: ${executionMarks}/${condMax} · ${conductionReport.deductionReasons[0]}`
        : `${passedCount}/${totalCount} test cases passed (${verdictStatus}) · Complete & Verified (${executionMarks}/${condMax})`;

    const newSub: Submission = {
      id: `sub-${Date.now()}`,
      schemeId: baseEval.schemeId || resolvedScheme.scheme.id,
      schemeName: baseEval.schemeName || resolvedScheme.scheme.name,
      studentLabSessionId: studentSession.id,
      labSessionId: activeSession.id,
      studentId: user.id,
      studentName: user.name,
      usn: user.usn || '',
      semesterNumber: user.semester || activeSession.semesterNumber,
      batch: user.batch || activeSession.batch,
      experimentName: exp.title,
      programmingLanguage: language,
      code,
      status: verdictStatus,
      score: scoreTotal,
      maxScore: totalMax,
      executionTime: avgTime,
      memoryKb: maxMemory,
      submittedAt: nowIso,
      feedback: evaluationSummary,
      testCaseResults: suite.results,
      conductionReport,
      conductionDeductionReasons: conductionReport.deductionReasons,
    };
    insertSubmission(newSub);

    const aiEval = evaluateLabSubmissionServer({
      code,
      language,
      experimentTitle: exp.title,
      testCasesPassed: passedCount,
      totalTestCases: totalCount,
      activeTimeSeconds: studentSession.activeTimeSeconds,
      compilationAttempts: studentSession.compilationAttempts + 1,
      successfulCompilations:
        studentSession.successfulCompilations + (suite.hasCompilationError ? 0 : 1),
      clipboardViolations: studentSession.clipboardViolationCount,
      isSubmitted: true,
      submissionTimeRemainingMinutes: Math.floor(studentSession.remainingSeconds / 60),
    });

    const updatedStudentSession: StudentLabSession = {
      ...studentSession,
      currentCode: code,
      compilationAttempts: studentSession.compilationAttempts + 1,
      successfulCompilations:
        studentSession.successfulCompilations + (suite.hasCompilationError ? 0 : 1),
      failedCompilations: studentSession.failedCompilations + (suite.hasCompilationError ? 1 : 0),
      programExecutions: studentSession.programExecutions + 1,
      testCasesPassed: passedCount,
      totalTestCases: totalCount,
      submissionCount: studentSession.submissionCount + 1,
      assignmentStatus: 'Completed',
      status: 'completed',
      activityStatus: 'Submitted',
      score: scoreTotal,
      feedback: newSub.feedback,
      aiEvaluation: aiEval,
      lastInteractionTime: nowIso,
    };
    upsertStudentLabSession(updatedStudentSession);

    const isWaived =
      baseEval.appliedDeductionPolicy?.policySummary === 'Deductions waived by faculty review.';
    const effectivePolicy = isWaived
      ? baseEval.appliedDeductionPolicy
      : resolvedScheme.deductionPolicy;

    let updatedEval: ExperimentEvaluationRecord;
    if (
      activeSession.isMakeup ||
      baseEval.attendanceStatus === 'Make-up Lab Pending' ||
      baseEval.attendanceStatus === 'Authorized Academic Absence' ||
      baseEval.makeupStatus === 'Approved'
    ) {
      const completed = applyMakeupCompletionEvaluation(
        {
          ...baseEval,
          appliedDeductionPolicy: effectivePolicy,
          compilationAttempts: baseEval.compilationAttempts + 1,
          executionMarks,
          lastSubmittedCode: code,
          lastSubmissionId: newSub.id,
          conductionReport,
          rubricBreakdown5: conductionReport.rubricBreakdown5,
        },
        {
          completedDate: nowIso.split('T')[0],
          executionMarks,
          actorName: activeSession.teacherName || 'Faculty System',
          remarks: `Make-up lab submitted in ${activeSession.title} (${passedCount}/${totalCount} tests, Conduction ${executionMarks}/${condMax})`,
        }
      );
      updatedEval = completed;

      const matchingMakeup = getMakeupRequests().find(
        (m) =>
          m.studentId === user.id &&
          m.experimentId === exp.id &&
          (m.status === 'Approved' || m.status === 'Pending')
      );
      if (matchingMakeup) {
        upsertMakeupRequest({
          ...matchingMakeup,
          status: 'Completed',
          reviewedAt: nowIso,
        });
      }
    } else {
      const nextWithComp: ExperimentEvaluationRecord = {
        ...baseEval,
        appliedDeductionPolicy: effectivePolicy,
        compilationAttempts: baseEval.compilationAttempts + 1,
        executionMarks,
        lastSubmittedCode: code,
        lastSubmissionId: newSub.id,
        conductionReport,
        rubricBreakdown5: conductionReport.rubricBreakdown5,
        lastUpdatedAt: nowIso,
        auditTrail: appendAuditEntry(
          baseEval,
          user.name,
          'student',
          'Intelligent Conduction Evaluation',
          String(baseEval.executionMarks),
          String(executionMarks),
          `Compile: ${conductionReport.compilationStatus} | Logic: ${conductionReport.logicalCorrectnessStatus} | Completeness: ${conductionReport.codeCompletenessStatus} | Tests: ${passedCount}/${totalCount} (${executionMarks}/${condMax})`
        ),
      };
      updatedEval = recalculateEvaluationRecord(nextWithComp);
    }
    upsertExperimentEvaluationRecord(updatedEval);

    const compLog: CompilationActivityLog = {
      id: `clog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      studentId: user.id,
      experimentId: exp.id,
      labSessionId: activeSession.id,
      timestamp: nowIso,
      language,
      actionType: 'submit',
      success: verdictStatus === 'Accepted',
      errorSummary: suite.hasCompilationError ? 'Compilation Error on test suite' : undefined,
    };
    insertCompilationActivityLog(compLog);

    const execLog: StudentExecutionLog = {
      id: `exlog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      studentId: user.id,
      studentName: user.name,
      usn: user.usn || '',
      semesterNumber: user.semester || activeSession.semesterNumber,
      batch: user.batch || activeSession.batch,
      labSessionId: activeSession.id,
      experimentId: exp.id,
      experimentNumber: exp.experimentNumber,
      experimentTitle: exp.title,
      actionType: 'submission',
      language,
      timestamp: nowIso,
      success: verdictStatus === 'Accepted',
      details: evaluationSummary,
      codeLength: code.length,
      verdict: verdictStatus,
    };
    insertStudentExecutionLog(execLog);

    const facultyNotif: FacultyNotificationItem = {
      id: `fnot-${Date.now()}`,
      title: `Program Submitted: ${user.name}`,
      description: `${user.name} (${user.usn}) submitted ${exp.title} — ${passedCount}/${totalCount} tests passed · Conduction ${executionMarks}/${condMax} (${conductionReport.logicalCorrectnessStatus}).`,
      category: 'submission',
      timestamp: 'Just now',
      isRead: false,
      priority: 'normal',
      studentName: user.name,
      usn: user.usn,
      assignmentName: exp.title,
      teacherId: activeSession.teacherId,
      semesterNumber: activeSession.semesterNumber,
      batch: activeSession.batch,
    };
    upsertFacultyNotification(facultyNotif);

    addSystemActivity(
      user,
      'Submitted Lab Program',
      `Submitted ${exp.title} in ${language.toUpperCase()} — ${verdictStatus} (Conduction ${executionMarks}/${condMax})`,
      verdictStatus === 'Accepted' ? 'success' : 'warning'
    );

    res.json({
      submission: newSub,
      testCaseResults: suite.results,
      conductionReport,
      studentLabSession: updatedStudentSession,
      experimentEvaluation: updatedEval,
      facultyNotification: facultyNotif,
      compilationLog: compLog,
      executionLog: execLog,
    });
  });

  // --- Lab Session Lifecycle for Student Editor ---
  app.post('/api/lab/start', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { labSessionId } = req.body as { labSessionId?: string };
    if (!labSessionId) {
      res.status(400).json({ error: 'labSessionId is required.' });
      return;
    }
    const ls = getLabSessionById(labSessionId);
    if (!ls) {
      res.status(404).json({ error: 'Lab session not found.' });
      return;
    }
    if (user.role === 'student') {
      const gate = checkStudentExecutionGate(user, labSessionId, ls.experimentId);
      if (!gate.allowed) {
        if (gate.isAbsentBlocked) {
          recordAbsentBlockedAttempt({
            user,
            sheet: gate.absentDetails,
            labSessionId: ls.id,
            experimentId: ls.experimentId,
            language: ls.programmingLanguage,
            reason: gate.reason,
          });
        }
        res.status(403).json({
          error: gate.reason || 'Access denied for this session.',
          isAbsentBlocked: Boolean(gate.isAbsentBlocked),
        });
        return;
      }
      const sls = getOrCreateStudentLabSession(user, ls);
      const exp = getExperimentById(ls.experimentId);
      const evaluation = exp ? ensureEvaluationRecord(user, exp, ls.id, ls.startDate) : null;
      addSystemActivity(user, 'Entered Lab Workspace', `Opened ${ls.title}`, 'info');
      res.json({ studentLabSession: sls, experimentEvaluation: evaluation });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/lab/interaction', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role !== 'student') {
      res.json({ ok: true });
      return;
    }
    const {
      labSessionId,
      currentCode,
      activityStatus,
      deltaActiveSeconds,
      deltaIdleSeconds,
      remainingSeconds,
      recordCodeModification,
    } = req.body as {
      labSessionId?: string;
      currentCode?: string;
      activityStatus?: StudentLabSession['activityStatus'];
      deltaActiveSeconds?: number;
      deltaIdleSeconds?: number;
      remainingSeconds?: number;
      recordCodeModification?: boolean;
    };
    if (!labSessionId) {
      res.status(400).json({ error: 'labSessionId is required.' });
      return;
    }
    const ls = getLabSessionById(labSessionId);
    if (!ls) {
      res.status(404).json({ error: 'Lab session not found.' });
      return;
    }

    const gate = checkStudentExecutionGate(user, labSessionId, ls.experimentId);
    if (!gate.allowed) {
      if (gate.isAbsentBlocked) {
        recordAbsentBlockedAttempt({
          user,
          sheet: gate.absentDetails,
          labSessionId: ls.id,
          experimentId: ls.experimentId,
          language: ls.programmingLanguage,
          codeLength: typeof currentCode === 'string' ? currentCode.length : undefined,
          reason: gate.reason,
        });
      }
      res.status(403).json({
        error: gate.reason || 'Lab interaction denied for locked or absent session.',
        isAbsentBlocked: Boolean(gate.isAbsentBlocked),
      });
      return;
    }

    const existing = getOrCreateStudentLabSession(user, ls);
    const activeAdd = Math.max(0, Math.min(300, Math.floor(deltaActiveSeconds || 0)));
    const idleAdd = Math.max(0, Math.min(300, Math.floor(deltaIdleSeconds || 0)));
    const updated: StudentLabSession = {
      ...existing,
      currentCode: typeof currentCode === 'string' ? currentCode : existing.currentCode,
      activityStatus: activityStatus || existing.activityStatus,
      activeTimeSeconds: existing.activeTimeSeconds + activeAdd,
      idleTimeSeconds: existing.idleTimeSeconds + idleAdd,
      totalDurationSeconds: existing.totalDurationSeconds + activeAdd + idleAdd,
      remainingSeconds:
        typeof remainingSeconds === 'number'
          ? Math.max(0, Math.floor(remainingSeconds))
          : existing.remainingSeconds,
      lastInteractionTime: new Date().toISOString(),
    };
    upsertStudentLabSession(updated);

    if (recordCodeModification) {
      const exp = getExperimentById(ls.experimentId);
      if (exp) {
        insertStudentExecutionLog({
          id: `exlog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          studentId: user.id,
          studentName: user.name,
          usn: user.usn || '',
          semesterNumber: user.semester || ls.semesterNumber,
          batch: user.batch || ls.batch,
          labSessionId: ls.id,
          experimentId: exp.id,
          experimentNumber: exp.experimentNumber,
          experimentTitle: exp.title,
          actionType: 'code_modified',
          language: ls.programmingLanguage,
          timestamp: new Date().toISOString(),
          success: true,
          details: 'Source code edited in verified student terminal',
          codeLength: updated.currentCode.length,
        });
      }
    }

    res.json({ studentLabSession: updated });
  });

  app.post('/api/lab/paste', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (user.role !== 'student') {
      res.status(403).json({ error: 'Paste tracking applies to student terminals.' });
      return;
    }

    const {
      pastedText,
      linesCount,
      charsCount,
      sourceType,
      labSessionId,
      experimentId,
      action,
    } = req.body as {
      pastedText?: string;
      linesCount?: number;
      charsCount?: number;
      sourceType?: 'external' | 'internal';
      labSessionId?: string;
      experimentId?: string;
      action?: 'copy' | 'paste' | 'cut';
    };

    const gate = checkStudentExecutionGate(user, labSessionId, experimentId);
    if (!gate.allowed || !gate.activeBatchSession) {
      if (gate.isAbsentBlocked) {
        recordAbsentBlockedAttempt({
          user,
          sheet: gate.absentDetails,
          labSessionId,
          experimentId,
          codeLength: (pastedText || '').length,
          reason: gate.reason,
        });
      }
      res.status(403).json({
        error: gate.reason || 'No active lab session found.',
        isAbsentBlocked: Boolean(gate.isAbsentBlocked),
      });
      return;
    }

    const ls = gate.activeBatchSession;

    const exp = getExperimentById(experimentId || ls.experimentId);
    const nowIso = new Date().toISOString();
    const safeLines = Math.max(1, Math.floor(linesCount || (pastedText || '').split('\n').length));
    const safeChars = Math.max(0, Math.floor(charsCount || (pastedText || '').length));
    const pasteSource = sourceType || 'external';
    const actionType = action || 'paste';

    const clipRecord: ClipboardEventRecord = {
      id: `clip-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      studentId: user.id,
      studentName: user.name,
      usn: user.usn || '',
      labSessionId: ls.id,
      experimentName: exp?.title || ls.experimentName,
      action: actionType,
      blocked: Boolean(ls.isCopyPasteRestricted),
      timestamp: nowIso,
      details: `${pasteSource.toUpperCase()} ${actionType} (${safeLines} lines / ${safeChars} chars)`,
    };
    insertClipboardEvent(clipRecord);

    const sls = getOrCreateStudentLabSession(user, ls);
    const updatedSls: StudentLabSession = {
      ...sls,
      clipboardViolationCount: sls.clipboardViolationCount + 1,
      lastInteractionTime: nowIso,
    };
    upsertStudentLabSession(updatedSls);

    let updatedEval: ExperimentEvaluationRecord | null = null;
    let pasteLog: PasteActivityLog | null = null;
    if (exp) {
      const baseEval = ensureEvaluationRecord(user, exp, ls.id, ls.startDate);
      const countedForPenalty = pasteSource === 'external';
      const nextAttempts = countedForPenalty ? baseEval.pasteAttempts + 1 : baseEval.pasteAttempts;
      updatedEval = recalculateEvaluationRecord({
        ...baseEval,
        pasteAttempts: nextAttempts,
        lastUpdatedAt: nowIso,
      });
      upsertExperimentEvaluationRecord(updatedEval);

      pasteLog = {
        id: `plog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        studentId: user.id,
        experimentId: exp.id,
        labSessionId: ls.id,
        timestamp: nowIso,
        sourceType: pasteSource,
        lineCount: safeLines,
        charCount: safeChars,
        snippetPreview: (pastedText || '').slice(0, 140),
        countedForPenalty,
      };
      insertPasteActivityLog(pasteLog);
    }

    const resolvedPolicy = updatedEval?.appliedDeductionPolicy || resolveExperimentSchemePolicy(exp).deductionPolicy;
    const attemptCount = updatedEval?.pasteAttempts ?? updatedSls.clipboardViolationCount;
    const deductionApplied =
      updatedEval?.pasteDeduction ?? calculatePasteDeductionWithPolicy(attemptCount, resolvedPolicy);
    const freeLimit = resolvedPolicy.freePasteAttempts ?? 3;
    const warningText =
      attemptCount <= freeLimit
        ? `Warning ${attemptCount}/${freeLimit}: Copy-paste is blocked in the editor. Exceeding ${freeLimit} attempts deducts ${resolvedPolicy.pastePenaltyPerExtra} marks/attempt (capped at -${resolvedPolicy.maxPasteDeduction} marks).`
        : `Copy-paste violation #${attemptCount}: Total capped paste deduction is -${deductionApplied} marks (max cap -${resolvedPolicy.maxPasteDeduction}; faculty review available).`;

    const analysis = analyzePastedCodeServer(
      pastedText || '',
      user.id,
      getStudentLabSessions().filter((s) => s.labSessionId === ls.id),
      getSubmissions()
    );

    let alert: AcademicIntegrityAlert | null = null;
    let studentNotif: StudentNotificationItem | null = null;
    let facultyNotif: FacultyNotificationItem | null = null;

    if (analysis.isSuspicious || ls.isCopyPasteRestricted) {
      alert = {
        id: `int-${Date.now()}`,
        studentId: user.id,
        studentName: user.name,
        usn: user.usn || '',
        semesterNumber: user.semester || ls.semesterNumber,
        batch: user.batch || ls.batch,
        labSessionId: ls.id,
        assignmentName: exp?.title || ls.experimentName,
        pastedCode: pastedText || `[Blocked ${actionType.toUpperCase()} attempt inside Monaco Editor]`,
        linesPasted: safeLines,
        charactersPasted: safeChars,
        timestamp: nowIso,
        similarityScore: analysis.similarityScore,
        riskLevel: analysis.riskLevel,
        matchedStudentName: analysis.matchedStudentName,
        matchedStudentUsn: analysis.matchedStudentUsn,
        matchedCode: analysis.matchedCode,
        matchedSourceDescription: analysis.matchedSourceDescription,
        structuralMetrics: analysis.structuralMetrics,
        status: 'Pending Review',
        teacherId: ls.teacherId,
      };
      upsertIntegrityAlert(alert);

      studentNotif = {
        id: `snot-int-${Date.now()}`,
        studentId: user.id,
        title: attemptCount <= 3 ? `Copy-Paste Warning (${attemptCount}/3)` : 'Copy-Paste Mark Deduction (-0.5)',
        description: warningText,
        category: 'integrity',
        subCategory: 'copy_paste_warning',
        timestamp: 'Just now',
        isRead: false,
        priority: attemptCount > 3 ? 'urgent' : 'important',
        assignmentName: exp?.title || ls.experimentName,
        copyPasteDetails: `${actionType.toUpperCase()} attempt #${attemptCount} · Deduction: -${deductionApplied}`,
        warningStatus: 'Active Warning',
        integrityAlertId: alert.id,
      };
      upsertStudentNotification(studentNotif);

      facultyNotif = {
        id: `fnot-int-${Date.now()}`,
        title: `Integrity Alert: ${user.name} (${user.usn})`,
        description: `${actionType.toUpperCase()} attempt #${attemptCount} (${safeLines} lines, ${analysis.similarityScore}% structural overlap, -${deductionApplied} coding marks).`,
        category: 'integrity',
        timestamp: 'Just now',
        isRead: false,
        priority: analysis.riskLevel === 'High' || attemptCount > 3 ? 'urgent' : 'important',
        studentName: user.name,
        usn: user.usn,
        assignmentName: exp?.title || ls.experimentName,
        riskLevel: analysis.riskLevel,
        similarityScore: analysis.similarityScore,
        integrityAlertId: alert.id,
        teacherId: ls.teacherId,
        semesterNumber: ls.semesterNumber,
        batch: ls.batch,
      };
      upsertFacultyNotification(facultyNotif);
    }

    res.json({
      analysis,
      attemptCount,
      deductionApplied,
      warningText,
      clipboardEvent: clipRecord,
      studentLabSession: updatedSls,
      experimentEvaluation: updatedEval,
      pasteLog,
      alert,
      studentNotification: studentNotif,
      facultyNotification: facultyNotif,
    });
  });

  // --- Integrity Review (Faculty / Admin Only) ---
  app.post('/api/integrity/:alertId/review', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { alertId } = req.params;
    const { decision, remarks } = req.body as { decision?: string; remarks?: string };
    const existing = getIntegrityAlerts().find((a) => a.id === alertId);
    if (!existing) {
      res.status(404).json({ error: 'Integrity alert not found.' });
      return;
    }
    const updated: AcademicIntegrityAlert = {
      ...existing,
      status: 'Reviewed',
      facultyDecision: decision || 'Reviewed by Faculty',
      facultyRemarks: remarks || '',
      reviewedBy: req.user!.name,
      reviewedAt: new Date().toISOString(),
    };
    upsertIntegrityAlert(updated);
    addSystemActivity(req.user!, 'Integrity Alert Reviewed', `${existing.usn}: ${decision}`, 'info');
    res.json({ alert: updated });
  });

  app.post('/api/integrity/:alertId/dismiss', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { alertId } = req.params;
    const { reason } = req.body as { reason?: string };
    const existing = getIntegrityAlerts().find((a) => a.id === alertId);
    if (!existing) {
      res.status(404).json({ error: 'Integrity alert not found.' });
      return;
    }
    const updated: AcademicIntegrityAlert = {
      ...existing,
      status: 'Dismissed False Positive',
      facultyRemarks: reason || 'Dismissed as false positive',
      reviewedBy: req.user!.name,
      reviewedAt: new Date().toISOString(),
    };
    upsertIntegrityAlert(updated);
    addSystemActivity(req.user!, 'Integrity Alert Dismissed', `${existing.usn}: ${reason}`, 'info');
    res.json({ alert: updated });
  });

  // --- Quizzes & Viva Assessments ---
  app.post('/api/quizzes', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const payload = req.body as Omit<Quiz, 'id' | 'createdAt' | 'createdBy'>;
    if (!payload.title || !Array.isArray(payload.questions) || payload.questions.length === 0) {
      res.status(400).json({ error: 'Assessment title and at least one question are required.' });
      return;
    }
    const id = `${payload.assessmentType === 'viva' ? 'viva' : 'quiz'}-${Date.now()}`;
    const totalMarks = payload.questions.reduce((s, q) => s + Number(q.marks || 1), 0);
    const quiz: Quiz = {
      ...payload,
      id,
      assessmentType: payload.assessmentType === 'viva' ? 'viva' : 'quiz',
      department: payload.department || req.user!.department,
      accessLink: (payload.accessLink || '').trim() || `/?tab=quizzes&quizId=${id}`,
      totalMarks: totalMarks || payload.totalMarks || 10,
      createdBy: req.user!.name,
      createdById: req.user!.id,
      createdAt: new Date().toISOString(),
    };
    upsertQuiz(quiz);
    addSystemActivity(
      req.user!,
      quiz.assessmentType === 'viva' ? 'Created Viva Assessment' : 'Created Quiz',
      `${quiz.title} (${quiz.subjectCode} · ${quiz.batch})`,
      'success'
    );
    res.status(201).json({ quiz });
  });

  app.patch('/api/quizzes/:id/status', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const quiz = getQuizById(req.params.id);
    if (!quiz) {
      res.status(404).json({ error: 'Quiz/Viva not found.' });
      return;
    }
    const { status } = req.body as { status?: Quiz['status'] };
    if (!status || !['active', 'draft', 'closed'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const updated: Quiz = { ...quiz, status };
    upsertQuiz(updated);
    res.json({ quiz: updated });
  });

  app.post('/api/quizzes/:id/attempt', requireRole('student'), (req: AuthedRequest, res) => {
    const user = req.user!;
    const quiz = getQuizById(req.params.id);
    if (!quiz) {
      res.status(404).json({ error: 'Assessment not found.' });
      return;
    }
    if (quiz.status !== 'active') {
      res.status(400).json({ error: 'This assessment is currently closed or in draft.' });
      return;
    }

    const sem = user.semester || user.currentSemester || quiz.semesterNumber || 5;
    const batch: BatchName = user.batch || 'Batch A';
    if (quiz.semesterNumber && quiz.semesterNumber !== sem) {
      res.status(403).json({ error: `This assessment is assigned to Semester ${quiz.semesterNumber}.` });
      return;
    }
    if (quiz.batch !== 'All Batches' && quiz.batch !== batch) {
      res.status(403).json({ error: `This assessment is assigned to ${quiz.batch} only.` });
      return;
    }
    if (
      quiz.department &&
      quiz.department !== 'All Branches' &&
      user.department &&
      quiz.department !== user.department
    ) {
      res.status(403).json({ error: `This assessment is assigned to ${quiz.department}.` });
      return;
    }

    const windowCheck = isWithinQuizTimeWindow(quiz, Date.now());
    if (!windowCheck.allowed) {
      res.status(403).json({ error: windowCheck.reason || 'Quiz time slot is not active.' });
      return;
    }

    const assessmentKind: 'viva' | 'quiz' = quiz.assessmentType === 'viva' ? 'viva' : 'quiz';
    if (quiz.experimentId) {
      const hasOngoingMakeup = getLabSessions().some(
        (s) =>
          s.isMakeup &&
          s.status === 'ongoing' &&
          s.experimentId === quiz.experimentId &&
          isStudentAuthorizedForMakeupSession(user, s)
      );
      if (!hasOngoingMakeup) {
        const absentCheck = findStudentAbsentBlock({
          student: user,
          labSession: null,
          experimentId: quiz.experimentId,
          attendanceSheets: getLabAttendanceSheets(),
        });
        if (absentCheck.blocked) {
          recordAbsentBlockedAttempt({
            user,
            sheet: absentCheck.sheet,
            experimentId: quiz.experimentId,
            reason: absentCheck.reason,
          });
          res.status(403).json({
            error: absentCheck.reason || ABSENT_LOCK_DENIAL_MESSAGE,
            isAbsentBlocked: true,
          });
          return;
        }
      }
    }

    const already = getQuizAttempts().find((a) => a.quizId === quiz.id && a.studentId === user.id);
    if (already) {
      res.status(409).json({ error: 'You have already submitted this assessment.', attempt: already });
      return;
    }

    const { answers, timeTakenMinutes } = req.body as {
      answers?: Record<string, number>;
      timeTakenMinutes?: number;
    };
    const safeAnswers = answers || {};

    let rawScore = 0;
    for (const q of quiz.questions) {
      if (safeAnswers[q.id] === q.correctOptionIndex) {
        rawScore += Number(q.marks || 1);
      }
    }

    const attempt: QuizAttempt = {
      id: `qa-${Date.now()}`,
      quizId: quiz.id,
      studentId: user.id,
      studentName: user.name,
      usn: user.usn || '',
      semesterNumber: user.semester || quiz.semesterNumber,
      batch: user.batch || 'Batch A',
      answers: safeAnswers,
      score: rawScore,
      totalMarks: quiz.totalMarks,
      submittedAt: new Date().toISOString(),
      timeTakenMinutes: Math.max(1, Math.round(timeTakenMinutes || 1)),
    };
    insertQuizAttempt(attempt);

    let updatedEval: ExperimentEvaluationRecord | null = null;
    if (quiz.experimentId) {
      const exp = getExperimentById(quiz.experimentId);
      if (exp) {
        const baseEval = ensureEvaluationRecord(user, exp);
        const maxVQ = baseEval.appliedMarksDistribution?.vivaQuizMax || 10;
        if (assessmentKind === 'viva') {
          const vivaMarks = calculateVivaMarksOutOf10(rawScore, quiz.totalMarks, maxVQ);
          updatedEval = recalculateEvaluationRecord({
            ...baseEval,
            selectedActivityType: 'viva',
            vivaMarks,
            lastUpdatedAt: attempt.submittedAt,
            auditTrail: appendAuditEntry(
              baseEval,
              user.name,
              'student',
              'Viva Marks (Auto-Evaluated)',
              String(baseEval.vivaMarks),
              String(vivaMarks),
              `Completed viva "${quiz.title}" (${rawScore}/${quiz.totalMarks} -> ${vivaMarks}/${maxVQ})`
            ),
          });
        } else {
          const quizMarks = calculateQuizMarksOutOf10(rawScore, quiz.totalMarks, maxVQ);
          updatedEval = recalculateEvaluationRecord({
            ...baseEval,
            selectedActivityType: 'quiz',
            quizMarks,
            lastUpdatedAt: attempt.submittedAt,
            auditTrail: appendAuditEntry(
              baseEval,
              user.name,
              'student',
              'Quiz Marks (Auto-Uploaded)',
              String(baseEval.quizMarks),
              String(quizMarks),
              `Completed quiz "${quiz.title}" (${rawScore}/${quiz.totalMarks} -> ${quizMarks}/${maxVQ})`
            ),
          });
        }
        upsertExperimentEvaluationRecord(updatedEval);
      }
    }

    addSystemActivity(
      user,
      assessmentKind === 'viva' ? 'Completed Viva Assessment' : 'Completed Quiz',
      `${quiz.title}: ${rawScore}/${quiz.totalMarks}`,
      'success'
    );

    res.status(201).json({
      attempt,
      experimentEvaluation: updatedEval,
      quizWithAnswers: quiz,
    });
  });

  // --- Evaluation Settings & Marks Ledger ---
  app.put('/api/settings/makeup-penalty', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { penalty } = req.body as { penalty?: number };
    const saved = setDefaultMakeupPenaltySetting(Number(penalty ?? 2));
    addSystemActivity(req.user!, 'Updated Default Make-up Penalty', `Set default penalty to -${saved} marks`, 'info');
    res.json({ defaultMakeupPenalty: saved });
  });

  app.put('/api/settings/conduction-criteria', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<ConductionCriteriaConfig>;
    try {
      const saved = setConductionCriteriaSetting({
        executionAndCompilation: Number(body.executionAndCompilation),
        programCorrectness: Number(body.programCorrectness),
        testCaseResults: Number(body.testCaseResults),
      });
      addSystemActivity(
        req.user!,
        'Updated Conduction Criteria',
        `Execution=${saved.executionAndCompilation}, Correctness=${saved.programCorrectness}, Tests=${saved.testCaseResults} (Total 10)`,
        'info'
      );
      res.json({ conductionCriteria: saved });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Conduction criteria weights must equal 10 marks.',
      });
    }
  });

  app.post('/api/evaluations/initialize-cohort', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { semesterNumber, batch, experimentId, defaultAttendance } = req.body as {
      semesterNumber?: number;
      batch?: BatchName;
      experimentId?: string;
      defaultAttendance?: ExperimentAttendanceStatus;
    };
    const exp = experimentId ? getExperimentById(experimentId) : null;
    if (!exp) {
      res.status(404).json({ error: 'Experiment not found.' });
      return;
    }
    const students = getAllUsersSanitized().filter(
      (u) =>
        u.role === 'student' &&
        (u.semester || u.currentSemester || 5) === Number(semesterNumber) &&
        (u.batch || 'Batch A') === batch
    );
    const defaultPenalty = getDefaultMakeupPenaltySetting();
    const created: ExperimentEvaluationRecord[] = [];
    const defaultMode = resolveCohortActivityType(Number(semesterNumber), batch || 'Batch A', exp.id);
    for (const s of students) {
      const id = makeEvaluationId(s.id, exp.id);
      if (!getExperimentEvaluationById(id)) {
        const rec = createBaseEvaluationRecord({
          student: s,
          experiment: exp,
          attendanceStatus: defaultAttendance || 'Present',
          configuredMakeupPenalty: defaultPenalty,
          selectedActivityType: defaultMode,
        });
        upsertExperimentEvaluationRecord(rec);
        created.push(rec);
      }
    }
    res.json({ created, evaluations: getExperimentEvaluations() });
  });

  app.post('/api/evaluations/activity-type', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { semesterNumber, batch, experimentId, activityType, sessionId } = req.body as {
      semesterNumber?: number;
      batch?: BatchName;
      experimentId?: string;
      activityType?: 'viva' | 'quiz';
      sessionId?: string;
    };
    if (activityType !== 'viva' && activityType !== 'quiz') {
      res.status(400).json({ error: 'activityType must be "viva" or "quiz".' });
      return;
    }

    const sem = Number(semesterNumber || 5);
    const targetBatch: BatchName = batch || 'Batch A';
    const exp = experimentId ? getExperimentById(experimentId) : null;
    if (!exp) {
      res.status(404).json({ error: 'Experiment not found.' });
      return;
    }

    const updatedSessions: LabSession[] = [];
    for (const ls of getLabSessions()) {
      const matchesTarget =
        (sessionId && ls.id === sessionId) ||
        (!ls.isMakeup &&
          ls.semesterNumber === sem &&
          ls.batch === targetBatch &&
          ls.experimentId === exp.id);
      if (matchesTarget) {
        const nextLs: LabSession = { ...ls, evaluationActivityType: activityType };
        upsertLabSession(nextLs);
        updatedSessions.push(nextLs);
      }
    }

    const students = getAllUsersSanitized().filter(
      (u) =>
        u.role === 'student' &&
        (u.semester || u.currentSemester || 5) === sem &&
        (u.batch || 'Batch A') === targetBatch
    );
    const nowIso = new Date().toISOString();
    const updatedEvaluations: ExperimentEvaluationRecord[] = [];

    for (const st of students) {
      const current = ensureEvaluationRecord(st, exp);
      const nextRec = recalculateEvaluationRecord({
        ...current,
        selectedActivityType: activityType,
        lastUpdatedAt: nowIso,
        auditTrail: appendAuditEntry(
          current,
          req.user!.name,
          req.user!.role,
          'Viva/Quiz Activity Selection',
          current.selectedActivityType || 'quiz',
          activityType,
          `Faculty selected "Conduct ${activityType === 'viva' ? 'Viva' : 'Quiz'} – 10 Marks"`
        ),
      });
      upsertExperimentEvaluationRecord(nextRec);
      updatedEvaluations.push(nextRec);
    }

    addSystemActivity(
      req.user!,
      'Updated Viva/Quiz Mode',
      `Sem ${sem} ${targetBatch} Exp #${exp.experimentNumber}: Conduct ${activityType === 'viva' ? 'Viva' : 'Quiz'} (10 Marks)`,
      'info'
    );

    res.json({
      success: true,
      activityType,
      sessions: updatedSessions,
      evaluations: updatedEvaluations,
    });
  });

  app.post('/api/evaluations/:studentId/:experimentId/record-submit', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { studentId, experimentId } = req.params;
    const { submitted, labRecordMarks, remarks } = req.body as {
      submitted?: boolean;
      labRecordMarks?: number;
      remarks?: string;
    };
    const studentStored = getUserByIdStored(studentId);
    const exp = getExperimentById(experimentId);
    if (!studentStored || !exp) {
      res.status(404).json({ error: 'Student or experiment not found.' });
      return;
    }

    const current = ensureEvaluationRecord(sanitizeUser(studentStored), exp);
    const nextSubmitted = typeof submitted === 'boolean' ? submitted : true;
    const nowIso = new Date().toISOString();

    const nextRec = recalculateEvaluationRecord({
      ...current,
      recordSubmitted: nextSubmitted,
      recordSubmittedAt: nextSubmitted ? current.recordSubmittedAt || nowIso : undefined,
      recordVerifiedBy: nextSubmitted ? req.user!.name : undefined,
      labRecordMarks:
        labRecordMarks !== undefined ? Number(labRecordMarks) : current.labRecordMarks,
      facultyRemarks: remarks !== undefined ? remarks : current.facultyRemarks,
      lastUpdatedAt: nowIso,
      auditTrail: appendAuditEntry(
        current,
        req.user!.name,
        req.user!.role,
        'Physical Record Verification',
        current.recordSubmitted ? 'Submitted' : 'Not Submitted',
        nextSubmitted ? 'Submitted' : 'Not Submitted',
        remarks ||
          (nextSubmitted
            ? `Physical record verified & marked as Submitted by ${req.user!.name}`
            : `Physical record submission reverted to Not Submitted by ${req.user!.name}`)
      ),
    });

    upsertExperimentEvaluationRecord(nextRec);
    addSystemActivity(
      req.user!,
      nextSubmitted ? 'Marked Lab Record Submitted' : 'Reverted Lab Record Status',
      `${studentStored.usn} Exp #${exp.experimentNumber}: ${nextSubmitted ? 'Submitted' : 'Not Submitted'} (${nextRec.labRecordMarks}/10)`,
      'success'
    );

    res.json({ success: true, evaluation: nextRec });
  });

  app.put('/api/evaluations/:studentId/:experimentId', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { studentId, experimentId } = req.params;
    const { patch, auditReason } = req.body as {
      patch?: Partial<ExperimentEvaluationRecord>;
      auditReason?: string;
    };
    const studentStored = getUserByIdStored(studentId);
    const exp = getExperimentById(experimentId);
    if (!studentStored || !exp) {
      res.status(404).json({ error: 'Student or experiment not found.' });
      return;
    }
    const current = ensureEvaluationRecord(sanitizeUser(studentStored), exp);
    const nowIso = new Date().toISOString();
    const nextSubmitted =
      patch?.recordSubmitted !== undefined ? Boolean(patch.recordSubmitted) : current.recordSubmitted;
    const merged: ExperimentEvaluationRecord = {
      ...current,
      ...(patch || {}),
      recordSubmitted: nextSubmitted,
      recordSubmittedAt: nextSubmitted
        ? patch?.recordSubmittedAt || current.recordSubmittedAt || nowIso
        : undefined,
      recordVerifiedBy: nextSubmitted
        ? patch?.recordVerifiedBy || current.recordVerifiedBy || req.user!.name
        : undefined,
      id: current.id,
      studentId: current.studentId,
      experimentId: current.experimentId,
      lastUpdatedAt: nowIso,
    };
    const prevSummary = `${current.attendanceStatus} | Raw ${current.rawMarks} | Final ${current.finalMarks ?? 'Pending'}`;
    const nextRec = recalculateEvaluationRecord(merged);
    const nextSummary = `${nextRec.attendanceStatus} | Raw ${nextRec.rawMarks} | Final ${nextRec.finalMarks ?? 'Pending'}`;
    nextRec.auditTrail = appendAuditEntry(
      current,
      req.user!.name,
      req.user!.role,
      'Faculty Evaluation Update',
      prevSummary,
      nextSummary,
      auditReason || 'Updated component marks / attendance status'
    );
    upsertExperimentEvaluationRecord(nextRec);
    addSystemActivity(
      req.user!,
      'Updated Experiment Evaluation',
      `${studentStored.usn} Exp #${exp.experimentNumber}: ${nextSummary}`,
      'info'
    );
    res.json({ evaluation: nextRec });
  });

  // --- Faculty Conduction Breakdown Review & Override ---
  app.post('/api/evaluations/:studentId/:experimentId/review', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { studentId, experimentId } = req.params;
    const {
      executionMarks,
      rubricBreakdown5,
      waiveDeductions,
      facultyOverrideReason,
      facultyRemarks,
    } = req.body as {
      executionMarks?: number;
      rubricBreakdown5?: RubricComponentBreakdown;
      waiveDeductions?: boolean;
      facultyOverrideReason?: string;
      facultyRemarks?: string;
    };

    const reasonText = (facultyOverrideReason || '').trim();
    if (!reasonText) {
      res.status(400).json({ error: 'Faculty review/override reason is mandatory.' });
      return;
    }

    const studentStored = getUserByIdStored(studentId);
    const exp = getExperimentById(experimentId);
    if (!studentStored || !exp) {
      res.status(404).json({ error: 'Student or experiment not found.' });
      return;
    }

    const current = ensureEvaluationRecord(sanitizeUser(studentStored), exp);
    const nowIso = new Date().toISOString();
    const maxCond = current.appliedMarksDistribution?.conductionMax || 10;

    let nextExecution = current.executionMarks;
    let nextRubric = current.rubricBreakdown5 || current.conductionReport?.rubricBreakdown5;
    if (rubricBreakdown5) {
      nextRubric = rubricBreakdown5;
      const sum5 = roundTo2(
        (rubricBreakdown5.compilationAndExecution?.awarded || 0) +
          (rubricBreakdown5.testCaseVerification?.awarded || 0) +
          (rubricBreakdown5.logicalImplementation?.awarded || 0) +
          (rubricBreakdown5.programCompleteness?.awarded || 0) +
          (rubricBreakdown5.independentOriginality?.awarded || 0)
      );
      nextExecution = Math.min(maxCond, Math.max(0, sum5));
    } else if (typeof executionMarks === 'number') {
      nextExecution = Math.min(maxCond, Math.max(0, roundTo2(executionMarks)));
    }

    const nextPolicy = waiveDeductions
      ? {
          ...(current.appliedDeductionPolicy || DEFAULT_DEDUCTION_POLICY),
          restrictCopyPaste: false,
          penalizeCompilationRetries: false,
          policySummary: 'Deductions waived by faculty review.',
        }
      : current.appliedDeductionPolicy;

    const updatedReport = current.conductionReport
      ? {
          ...current.conductionReport,
          rubricBreakdown5: nextRubric,
          totalConductionMarks: nextExecution,
        }
      : undefined;

    const updated = recalculateEvaluationRecord({
      ...current,
      executionMarks: nextExecution,
      rubricBreakdown5: nextRubric,
      conductionReport: updatedReport,
      appliedDeductionPolicy: nextPolicy,
      facultyOverrideReason: reasonText,
      facultyRemarks: facultyRemarks !== undefined ? facultyRemarks : current.facultyRemarks,
      facultyReviewedBy: req.user!.name,
      facultyReviewedAt: nowIso,
      conductionApproved: true,
      lastUpdatedAt: nowIso,
      auditTrail: appendAuditEntry(
        current,
        req.user!.name,
        req.user!.role,
        waiveDeductions ? 'Faculty Approved & Waived Deductions' : 'Faculty Reviewed Conduction',
        `${current.executionMarks}/${maxCond} (Final ${current.finalMarks ?? 'Pending'})`,
        `${nextExecution}/${maxCond}`,
        reasonText
      ),
    });

    upsertExperimentEvaluationRecord(updated);
    addSystemActivity(
      req.user!,
      'Reviewed Conduction Breakdown',
      `${studentStored.usn} Exp #${exp.experimentNumber}: ${nextExecution}/${maxCond} (${reasonText})`,
      'success'
    );
    res.json({ evaluation: updated });
  });

  app.post('/api/evaluations/schedule-makeup', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { studentId, experimentId, scheduledDate, deadlineDate, penaltyAmount, remarks } =
      req.body as {
        studentId?: string;
        experimentId?: string;
        scheduledDate?: string;
        deadlineDate?: string;
        penaltyAmount?: number;
        remarks?: string;
      };
    if (!studentId || !experimentId || !scheduledDate || !deadlineDate) {
      res.status(400).json({ error: 'Student, experiment, scheduled date, and deadline are required.' });
      return;
    }
    const studentStored = getUserByIdStored(studentId);
    const exp = getExperimentById(experimentId);
    if (!studentStored || !exp) {
      res.status(404).json({ error: 'Student or experiment not found.' });
      return;
    }
    const studentUser = sanitizeUser(studentStored);
    const base = ensureEvaluationRecord(studentUser, exp);
    const isAuthorized =
      base.permissionStatus === 'Approved Authorized Absence' ||
      base.attendanceStatus === 'Authorized Academic Absence';
    const rawPenalty =
      penaltyAmount !== undefined
        ? Number(penaltyAmount)
        : isAuthorized
        ? 0
        : base.configuredMakeupPenalty;
    const resolvedPenalty: 0 | 1 | 2 | undefined =
      rawPenalty === 0 ? 0 : rawPenalty === 1 ? 1 : rawPenalty === 2 ? 2 : undefined;
    const resolvedApprovalOpt: MakeupApprovalOption | undefined =
      resolvedPenalty === 0
        ? 'authorized_no_penalty'
        : resolvedPenalty === 1
        ? 'penalty_1'
        : resolvedPenalty === 2
        ? 'penalty_2'
        : base.makeupApprovalOption;

    const { makeupSession, updatedMakeupRequest } = createOrUpdateScheduledMakeupSession({
      student: studentUser,
      experiment: exp,
      faculty: req.user!,
      scheduledDate,
      deadlineDate,
      instructions:
        remarks?.trim() ||
        `Make-up lab scheduled for ${scheduledDate} (Deadline: ${deadlineDate}).`,
      evaluationActivityType: base.selectedActivityType || 'quiz',
      approvalOption: resolvedApprovalOpt,
      approvedPenalty: resolvedPenalty,
      facultyRemarks: remarks,
    });

    const updated = recalculateEvaluationRecord({
      ...base,
      attendanceStatus: isAuthorized ? 'Authorized Academic Absence' : 'Make-up Lab Pending',
      makeupStatus: 'Approved',
      makeupScheduledDate: scheduledDate,
      makeupDeadline: deadlineDate,
      makeupRequestId: updatedMakeupRequest?.id || base.makeupRequestId,
      makeupApprovalOption: resolvedApprovalOpt,
      configuredMakeupPenalty: resolvedPenalty ?? base.configuredMakeupPenalty,
      facultyRemarks: remarks || base.facultyRemarks,
      lastUpdatedAt: new Date().toISOString(),
      auditTrail: appendAuditEntry(
        base,
        req.user!.name,
        req.user!.role,
        'Make-up Lab Scheduled & Unlocked',
        `${base.attendanceStatus} (${base.makeupStatus})`,
        `Scheduled ${scheduledDate} (Deadline: ${deadlineDate})`,
        remarks || 'Faculty scheduled and unlocked make-up lab session'
      ),
    });
    upsertExperimentEvaluationRecord(updated);

    const studentNotif: StudentNotificationItem = {
      id: `snot-mksched-${Date.now()}`,
      studentId: studentUser.id,
      title: 'Make-up Lab Scheduled & Unlocked',
      description: `Make-up lab for Exp #${exp.experimentNumber}: "${exp.title}" is scheduled for ${scheduledDate} (Deadline: ${deadlineDate}). Open Dashboard or My Lab to start.`,
      category: 'lab',
      timestamp: 'Just now',
      isRead: false,
      priority: 'urgent',
      assignmentName: exp.title,
    };
    upsertStudentNotification(studentNotif);

    addSystemActivity(
      req.user!,
      'Scheduled Make-up Lab',
      `Unlocked make-up for ${studentUser.usn || studentUser.name} Exp #${exp.experimentNumber} (${scheduledDate}, due ${deadlineDate})`,
      'success'
    );

    res.json({
      evaluation: updated,
      labSession: makeupSession,
      makeupRequest: updatedMakeupRequest,
      studentNotification: studentNotif,
    });
  });

  app.post('/api/evaluations/complete-makeup', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const {
      studentId,
      experimentId,
      completedDate,
      labRecordMarks,
      vivaMarks,
      quizMarks,
      executionMarks,
      deadlineMissedPenalty,
      makeupApprovalOption,
      configuredMakeupPenalty,
      remarks,
    } = req.body as {
      studentId?: string;
      experimentId?: string;
      completedDate?: string;
      labRecordMarks?: number;
      vivaMarks?: number;
      quizMarks?: number;
      executionMarks?: number;
      deadlineMissedPenalty?: number;
      makeupApprovalOption?: MakeupApprovalOption;
      configuredMakeupPenalty?: number;
      remarks?: string;
    };
    if (!studentId || !experimentId || !completedDate) {
      res.status(400).json({ error: 'Student, experiment, and completedDate are required.' });
      return;
    }
    const studentStored = getUserByIdStored(studentId);
    const exp = getExperimentById(experimentId);
    if (!studentStored || !exp) {
      res.status(404).json({ error: 'Student or experiment not found.' });
      return;
    }
    const base = ensureEvaluationRecord(sanitizeUser(studentStored), exp);
    const enrichedBase: ExperimentEvaluationRecord = {
      ...base,
      makeupApprovalOption: makeupApprovalOption || base.makeupApprovalOption,
      configuredMakeupPenalty:
        makeupApprovalOption === 'authorized_no_penalty'
          ? 0
          : makeupApprovalOption === 'penalty_1'
          ? 1
          : makeupApprovalOption === 'penalty_2'
          ? 2
          : configuredMakeupPenalty !== undefined
          ? Number(configuredMakeupPenalty)
          : base.configuredMakeupPenalty,
    };
    const completed = applyMakeupCompletionEvaluation(enrichedBase, {
      completedDate,
      labRecordMarks,
      vivaMarks,
      quizMarks,
      executionMarks,
      deadlineMissedPenalty,
      actorName: req.user!.name,
      remarks,
    });
    upsertExperimentEvaluationRecord(completed);
    res.json({ evaluation: completed });
  });

  // --- Authorized Absence Permissions ---
  app.post('/api/permissions', requireRole('student'), (req: AuthedRequest, res) => {
    const user = req.user!;
    const {
      experimentId,
      dateOfAbsence,
      category,
      reason,
      eventName,
      eventDescription,
      attachmentName,
      attachmentType,
      attachmentDataUrl,
      remarks,
    } = req.body as {
      experimentId?: string;
      dateOfAbsence?: string;
      category?: AuthorizedAbsenceCategory;
      reason?: string;
      eventName?: string;
      eventDescription?: string;
      attachmentName?: string;
      attachmentType?: string;
      attachmentDataUrl?: string;
      remarks?: string;
    };

    const exp = experimentId ? getExperimentById(experimentId) : null;
    if (!exp || !dateOfAbsence || !category || !reason || !eventName) {
      res.status(400).json({ error: 'Experiment, absence date, category, event name, and reason are required.' });
      return;
    }

    const reqId = `perm-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const request: AuthorizedAbsenceRequest = {
      id: reqId,
      studentId: user.id,
      studentName: user.name,
      usn: user.usn || '',
      semesterNumber: user.semester || 5,
      batch: user.batch || 'Batch A',
      experimentId: exp.id,
      experimentNumber: exp.experimentNumber,
      experimentTitle: exp.title,
      subjectCode: exp.subjectCode,
      dateOfAbsence,
      category,
      reason: reason.trim(),
      eventName: eventName.trim(),
      eventDescription: (eventDescription || '').trim(),
      attachmentName,
      attachmentType,
      attachmentDataUrl,
      remarks,
      status: 'Pending Approval',
      requestedAt: nowIso,
    };
    upsertAuthorizedAbsenceRequest(request);

    const baseEval = ensureEvaluationRecord(user, exp, undefined, dateOfAbsence);
    const updatedEval = recalculateEvaluationRecord({
      ...baseEval,
      originalLabDate: dateOfAbsence,
      attendanceStatus: 'Authorized Academic Absence',
      absenceCategory: category,
      permissionRequestId: request.id,
      permissionStatus: 'Pending Approval',
      lastUpdatedAt: nowIso,
      auditTrail: appendAuditEntry(
        baseEval,
        user.name,
        'student',
        'Permission Request Submitted',
        baseEval.permissionStatus,
        'Pending Approval',
        `${category}: ${eventName}`
      ),
    });
    upsertExperimentEvaluationRecord(updatedEval);

    const facultyNotif: FacultyNotificationItem = {
      id: `fnot-perm-${Date.now()}`,
      title: `Authorized Absence Request: ${user.name}`,
      description: `${user.name} (${user.usn}) requested authorized absence for Exp #${exp.experimentNumber} (${category}: ${eventName}).`,
      category: 'announcement',
      timestamp: 'Just now',
      isRead: false,
      priority: 'important',
      studentName: user.name,
      usn: user.usn,
      assignmentName: exp.title,
      semesterNumber: user.semester || 5,
      batch: user.batch || 'Batch A',
    };
    upsertFacultyNotification(facultyNotif);

    addSystemActivity(
      user,
      'Authorized Absence Requested',
      `${category}: ${eventName} for Exp #${exp.experimentNumber}`,
      'info'
    );

    res.status(201).json({
      success: true,
      message: 'Authorized absence permission request submitted to faculty.',
      request,
      experimentEvaluation: updatedEval,
      facultyNotification: facultyNotif,
    });
  });

  app.post('/api/permissions/:id/review', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const reqObj = getAuthorizedAbsenceRequests().find((r) => r.id === req.params.id);
    if (!reqObj) {
      res.status(404).json({ error: 'Permission request not found.' });
      return;
    }
    const { decision, facultyRemarks, deadlineDate, scheduledMakeupDate } = req.body as {
      decision?: 'Approved Authorized Absence' | 'Rejected';
      facultyRemarks?: string;
      deadlineDate?: string;
      scheduledMakeupDate?: string;
    };
    if (decision !== 'Approved Authorized Absence' && decision !== 'Rejected') {
      res.status(400).json({ error: 'Invalid decision.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const today = nowIso.split('T')[0];
    const effectiveScheduledDate =
      decision === 'Approved Authorized Absence'
        ? scheduledMakeupDate || today
        : scheduledMakeupDate;

    const updatedReq: AuthorizedAbsenceRequest = {
      ...reqObj,
      status: decision,
      facultyRemarks: facultyRemarks || '',
      reviewedBy: req.user!.name,
      reviewedAt: nowIso,
      approvedDeadline: deadlineDate,
      makeupScheduledDate: effectiveScheduledDate,
    };
    upsertAuthorizedAbsenceRequest(updatedReq);

    const studentStored = getUserByIdStored(reqObj.studentId);
    const exp = getExperimentById(reqObj.experimentId);
    let updatedEval: ExperimentEvaluationRecord | null = null;
    let unlockedMakeupSession: LabSession | undefined;
    let updatedMakeupRequest: MakeupLabRequest | undefined;

    if (studentStored && exp) {
      const studentUser = sanitizeUser(studentStored);
      const baseEval = ensureEvaluationRecord(studentUser, exp, undefined, reqObj.dateOfAbsence);
      updatedEval = applyAuthorizedPermissionDecision(
        baseEval,
        updatedReq,
        decision,
        req.user!.name,
        facultyRemarks || '',
        deadlineDate,
        effectiveScheduledDate
      );

      if (decision === 'Approved Authorized Absence') {
        const resMakeup = createOrUpdateScheduledMakeupSession({
          student: studentUser,
          experiment: exp,
          faculty: req.user!,
          scheduledDate: effectiveScheduledDate,
          deadlineDate: deadlineDate || effectiveScheduledDate,
          instructions:
            facultyRemarks ||
            `Authorized Absence Make-up (${reqObj.eventName}). Complete by ${deadlineDate || effectiveScheduledDate} for 0 penalty.`,
          evaluationActivityType: updatedEval.selectedActivityType || 'quiz',
          approvalOption: 'authorized_no_penalty',
          approvedPenalty: 0,
          facultyRemarks,
        });
        unlockedMakeupSession = resMakeup.makeupSession;
        updatedMakeupRequest = resMakeup.updatedMakeupRequest;
        updatedEval = recalculateEvaluationRecord({
          ...updatedEval,
          makeupStatus: 'Approved',
          makeupApprovalOption: 'authorized_no_penalty',
          configuredMakeupPenalty: 0,
          makeupRequestId: updatedMakeupRequest?.id || updatedEval.makeupRequestId,
        });
      }

      upsertExperimentEvaluationRecord(updatedEval);
    }

    const studentNotif: StudentNotificationItem = {
      id: `snot-perm-${Date.now()}`,
      studentId: reqObj.studentId,
      title:
        decision === 'Approved Authorized Absence'
          ? 'Authorized Absence Approved & Make-up Unlocked'
          : 'Authorized Absence Request Rejected',
      description:
        decision === 'Approved Authorized Absence'
          ? `Approved for "${reqObj.eventName}" (Exp #${reqObj.experimentNumber}). Make-up lab is unlocked — complete by ${deadlineDate || effectiveScheduledDate || 'assigned date'} for 0 absence penalty.`
          : `Request for "${reqObj.eventName}" was rejected. Remarks: ${facultyRemarks || 'Contact faculty.'}`,
      category: 'lab',
      timestamp: 'Just now',
      isRead: false,
      priority: 'important',
      assignmentName: reqObj.experimentTitle,
    };
    upsertStudentNotification(studentNotif);

    addSystemActivity(
      req.user!,
      'Reviewed Permission Request',
      `${reqObj.usn} Exp #${reqObj.experimentNumber}: ${decision}`,
      decision === 'Approved Authorized Absence' ? 'success' : 'warning'
    );

    res.json({
      request: updatedReq,
      experimentEvaluation: updatedEval,
      labSession: unlockedMakeupSession,
      makeupRequest: updatedMakeupRequest,
      studentNotification: studentNotif,
    });
  });

  // --- Make-up Lab Requests ---
  app.post('/api/makeup', requireRole('student'), (req: AuthedRequest, res) => {
    const user = req.user!;
    const { experimentId, missedLabDate, reason, preferredSlot } = req.body as {
      experimentId?: string;
      missedLabDate?: string;
      reason?: string;
      preferredSlot?: string;
    };
    const exp = experimentId ? getExperimentById(experimentId) : null;
    if (!exp || !missedLabDate || !reason) {
      res.status(400).json({ error: 'Experiment, missed date, and reason are required.' });
      return;
    }
    const subjects = getSubjects();
    const subject = subjects.find((s) => s.id === exp.subjectId || s.code === exp.subjectCode);
    const nowIso = new Date().toISOString();
    const mkReq: MakeupLabRequest = {
      id: `mk-${Date.now()}`,
      studentId: user.id,
      studentName: user.name,
      usn: user.usn || '',
      semesterNumber: user.semester || 5,
      batch: user.batch || 'Batch A',
      experimentId: exp.id,
      experimentName: exp.title,
      subjectCode: exp.subjectCode,
      subjectName: subject?.name || exp.subjectCode,
      programmingLanguage: exp.programmingLanguage,
      missedLabDate,
      reason: reason.trim(),
      preferredSlot: (preferredSlot || 'Next Lab Makeup Slot').trim(),
      status: 'Pending',
      requestedAt: nowIso,
    };
    upsertMakeupRequest(mkReq);

    const baseEval = ensureEvaluationRecord(user, exp, undefined, missedLabDate);
    const isAuth =
      baseEval.permissionStatus === 'Approved Authorized Absence' ||
      baseEval.attendanceStatus === 'Authorized Academic Absence';
    const updatedEval = recalculateEvaluationRecord({
      ...baseEval,
      originalLabDate: missedLabDate,
      attendanceStatus: isAuth ? 'Authorized Academic Absence' : 'Make-up Lab Pending',
      absenceCategory: isAuth ? baseEval.absenceCategory : 'Regular Absence',
      makeupRequestId: mkReq.id,
      makeupStatus: 'Pending',
      lastUpdatedAt: nowIso,
      auditTrail: appendAuditEntry(
        baseEval,
        user.name,
        'student',
        'Make-up Lab Requested',
        baseEval.makeupStatus,
        'Pending',
        reason.trim()
      ),
    });
    upsertExperimentEvaluationRecord(updatedEval);

    const facultyNotif: FacultyNotificationItem = {
      id: `fnot-mk-${Date.now()}`,
      title: `Make-up Lab Request: ${user.name}`,
      description: `${user.name} (${user.usn}) requested a make-up session for ${exp.title} (Missed: ${missedLabDate}).`,
      category: 'session',
      timestamp: 'Just now',
      isRead: false,
      priority: 'important',
      studentName: user.name,
      usn: user.usn,
      assignmentName: exp.title,
      semesterNumber: user.semester || 5,
      batch: user.batch || 'Batch A',
    };
    upsertFacultyNotification(facultyNotif);

    res.status(201).json({
      success: true,
      message: 'Make-up lab request sent to faculty. Status set to Pending.',
      makeupRequest: mkReq,
      experimentEvaluation: updatedEval,
      facultyNotification: facultyNotif,
    });
  });

  app.post('/api/makeup/:id/approve', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const mkReq = getMakeupRequests().find((r) => r.id === req.params.id);
    if (!mkReq) {
      res.status(404).json({ error: 'Make-up request not found.' });
      return;
    }
    const {
      facultyRemarks,
      scheduledMakeupDate,
      completionDeadline,
      penaltyAmount,
      approvalOption,
    } = req.body as {
      facultyRemarks?: string;
      scheduledMakeupDate?: string;
      completionDeadline?: string;
      penaltyAmount?: number;
      approvalOption?: MakeupApprovalOption;
    };

    const resolvedOption: MakeupApprovalOption =
      approvalOption === 'authorized_no_penalty' ||
      approvalOption === 'penalty_1' ||
      approvalOption === 'penalty_2'
        ? approvalOption
        : Number(penaltyAmount) === 0
        ? 'authorized_no_penalty'
        : Number(penaltyAmount) === 1
        ? 'penalty_1'
        : 'penalty_2';

    const resolvedPenalty: 0 | 1 | 2 =
      resolvedOption === 'authorized_no_penalty'
        ? 0
        : resolvedOption === 'penalty_1'
        ? 1
        : 2;

    const exp = getExperimentById(mkReq.experimentId);
    const subject = getSubjects().find(
      (s) => s.code === mkReq.subjectCode || (exp && s.id === exp.subjectId)
    );
    const nowIso = new Date().toISOString();
    const today = nowIso.split('T')[0];

    const studentStoredForMk = getUserByIdStored(mkReq.studentId);
    const existingMakeup = getLabSessions().find(
      (s) =>
        s.isMakeup &&
        s.experimentId === mkReq.experimentId &&
        s.allowedStudentIds?.includes(mkReq.studentId) &&
        s.status !== 'completed'
    );
    const activityModeForMk: 'viva' | 'quiz' =
      existingMakeup?.evaluationActivityType ||
      resolveCohortActivityType(mkReq.semesterNumber, mkReq.batch, mkReq.experimentId);

    // Create or unlock ongoing makeup LabSession specifically for this student
    const makeupSession: LabSession = existingMakeup
      ? {
          ...existingMakeup,
          title: `Make-up Lab: ${mkReq.experimentName}`,
          teacherId: req.user!.id,
          teacherName: req.user!.name,
          startDate: scheduledMakeupDate || today,
          startedAt: existingMakeup.startedAt || nowIso,
          instructions:
            facultyRemarks ||
            `Approved make-up lab session for ${mkReq.studentName} (${mkReq.usn}).`,
          evaluationActivityType: activityModeForMk,
          status: 'ongoing',
          endedAt: undefined,
          isMakeup: true,
          allowedStudentIds: [mkReq.studentId],
        }
      : {
          id: `ls-makeup-${Date.now()}`,
          title: `Make-up Lab: ${mkReq.experimentName}`,
          subjectId: subject?.id || exp?.subjectId || 'sub-is504',
          subjectName: mkReq.subjectName,
          subjectCode: mkReq.subjectCode,
          semesterNumber: mkReq.semesterNumber,
          batch: mkReq.batch,
          experimentId: mkReq.experimentId,
          experimentName: mkReq.experimentName,
          programmingLanguage: mkReq.programmingLanguage,
          teacherId: req.user!.id,
          teacherName: req.user!.name,
          startDate: scheduledMakeupDate || today,
          startTime: '14:00',
          endTime: '16:00',
          durationMinutes: 120,
          startedAt: nowIso,
          instructions:
            facultyRemarks ||
            `Approved make-up lab session for ${mkReq.studentName} (${mkReq.usn}).`,
          isCopyPasteRestricted: true,
          evaluationActivityType: activityModeForMk,
          status: 'ongoing',
          createdAt: nowIso,
          isMakeup: true,
          allowedStudentIds: [mkReq.studentId],
        };
    upsertLabSession(makeupSession);
    void studentStoredForMk;

    const penaltyLabel =
      resolvedPenalty === 0
        ? 'Option A: Authorized Request (0 Mark Penalty)'
        : resolvedPenalty === 1
        ? 'Option B: Approved Make-up (-1 Mark Deduction)'
        : 'Option B: Approved Make-up (-2 Marks Deduction)';

    const updatedReq: MakeupLabRequest = {
      ...mkReq,
      status: 'Approved',
      reviewedBy: req.user!.name,
      reviewedAt: nowIso,
      facultyRemarks: facultyRemarks || `Make-up lab access approved (${penaltyLabel}).`,
      makeupLabSessionId: makeupSession.id,
      scheduledMakeupDate: scheduledMakeupDate || today,
      completionDeadline: completionDeadline || scheduledMakeupDate || today,
      approvalOption: resolvedOption,
      approvedPenalty: resolvedPenalty,
    };
    upsertMakeupRequest(updatedReq);

    let updatedEval: ExperimentEvaluationRecord | null = null;
    const studentStored = getUserByIdStored(mkReq.studentId);
    if (studentStored && exp) {
      const baseEval = ensureEvaluationRecord(sanitizeUser(studentStored), exp, undefined, mkReq.missedLabDate);
      const isAuth =
        baseEval.permissionStatus === 'Approved Authorized Absence' ||
        baseEval.attendanceStatus === 'Authorized Academic Absence';
      const preservedOrig: ExperimentAttendanceStatus =
        baseEval.originalAttendanceStatus &&
        baseEval.originalAttendanceStatus !== 'Make-up Lab Completed' &&
        baseEval.originalAttendanceStatus !== 'Make-up Lab Pending'
          ? baseEval.originalAttendanceStatus
          : isAuth
          ? 'Authorized Academic Absence'
          : 'Regular Absent';

      updatedEval = recalculateEvaluationRecord({
        ...baseEval,
        originalLabDate: mkReq.missedLabDate || baseEval.originalLabDate,
        originalAttendanceStatus: preservedOrig,
        attendanceStatus: isAuth ? 'Authorized Academic Absence' : 'Make-up Lab Pending',
        makeupRequestId: updatedReq.id,
        makeupStatus: 'Approved',
        makeupApprovalOption: resolvedOption,
        makeupScheduledDate: updatedReq.scheduledMakeupDate,
        makeupDeadline: updatedReq.completionDeadline,
        configuredMakeupPenalty: resolvedPenalty,
        facultyRemarks: updatedReq.facultyRemarks,
        lastUpdatedAt: nowIso,
        auditTrail: appendAuditEntry(
          baseEval,
          req.user!.name,
          req.user!.role,
          'Make-up Approved & Unlocked',
          baseEval.makeupStatus,
          `Approved (${penaltyLabel})`,
          updatedReq.facultyRemarks || 'Make-up session unlocked (original absence record preserved)'
        ),
      });
      upsertExperimentEvaluationRecord(updatedEval);
    }

    const studentNotif: StudentNotificationItem = {
      id: `snot-mk-${Date.now()}`,
      studentId: mkReq.studentId,
      title: 'Make-up Lab Access Unlocked',
      description: `Faculty approved make-up lab for "${mkReq.experimentName}" (${penaltyLabel}). Open Coding Workspace to execute and submit.`,
      category: 'lab',
      timestamp: 'Just now',
      isRead: false,
      priority: 'urgent',
      assignmentName: mkReq.experimentName,
    };
    upsertStudentNotification(studentNotif);

    addSystemActivity(
      req.user!,
      'Approved Make-up Request',
      `Unlocked make-up session for ${mkReq.usn} (${mkReq.experimentName}) · ${penaltyLabel}`,
      'success'
    );

    res.json({
      makeupRequest: updatedReq,
      labSession: makeupSession,
      experimentEvaluation: updatedEval,
      studentNotification: studentNotif,
    });
  });

  app.post('/api/makeup/:id/reject', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const mkReq = getMakeupRequests().find((r) => r.id === req.params.id);
    if (!mkReq) {
      res.status(404).json({ error: 'Make-up request not found.' });
      return;
    }
    const { facultyRemarks } = req.body as { facultyRemarks?: string };
    const nowIso = new Date().toISOString();
    const updatedReq: MakeupLabRequest = {
      ...mkReq,
      status: 'Rejected',
      reviewedBy: req.user!.name,
      reviewedAt: nowIso,
      facultyRemarks: facultyRemarks || 'Make-up request declined.',
    };
    upsertMakeupRequest(updatedReq);

    let updatedEval: ExperimentEvaluationRecord | null = null;
    const studentStored = getUserByIdStored(mkReq.studentId);
    const exp = getExperimentById(mkReq.experimentId);
    if (studentStored && exp) {
      const baseEval = ensureEvaluationRecord(sanitizeUser(studentStored), exp);
      updatedEval = recalculateEvaluationRecord({
        ...baseEval,
        attendanceStatus: 'Regular Absent',
        absenceCategory: 'Regular Absence',
        makeupStatus: 'Rejected',
        facultyRemarks: updatedReq.facultyRemarks,
        lastUpdatedAt: nowIso,
        auditTrail: appendAuditEntry(
          baseEval,
          req.user!.name,
          req.user!.role,
          'Make-up Request Rejected',
          baseEval.makeupStatus,
          'Rejected',
          updatedReq.facultyRemarks || 'Rejected'
        ),
      });
      upsertExperimentEvaluationRecord(updatedEval);
    }

    res.json({ makeupRequest: updatedReq, experimentEvaluation: updatedEval });
  });

  // --- Faculty-Controlled Attendance Management ---
  app.post('/api/attendance/submit', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const faculty = req.user!;
    const { date, labSessionId, semesterNumber, batch, experimentId, entries } = req.body as {
      date?: string;
      labSessionId?: string;
      semesterNumber?: number;
      batch?: BatchName;
      experimentId?: string;
      entries?: Array<{ studentId: string; studentName: string; usn: string; status: 'Present' | 'Absent' }>;
    };

    const labSession = labSessionId ? getLabSessionById(labSessionId) : null;
    const exp = experimentId ? getExperimentById(experimentId) : null;
    if (!date || !labSession || !exp || !batch || !Array.isArray(entries) || entries.length === 0) {
      res.status(400).json({ error: 'Date, labSessionId, batch, experimentId, and student entries are required.' });
      return;
    }

    const sheet = createLockedAttendanceSheet({
      date,
      labSession,
      semesterNumber: Number(semesterNumber || labSession.semesterNumber),
      batch,
      experiment: exp,
      faculty,
      entries,
    });

    const existing = getLabAttendanceSheetById(sheet.id);
    if (existing?.isLocked) {
      res.status(409).json({
        error: `Attendance for ${date} (${batch}, Exp #${exp.experimentNumber}) is already submitted and locked. Use Edit Attendance.`,
        sheet: existing,
      });
      return;
    }

    upsertLabAttendanceSheet(sheet);

    // Sync attendance status onto ExperimentEvaluationRecord & StudentLabSession
    const syncedEvaluations: ExperimentEvaluationRecord[] = [];
    for (const entry of sheet.entries) {
      const stStored = getUserByIdStored(entry.studentId);
      if (!stStored) continue;
      const baseEval = ensureEvaluationRecord(sanitizeUser(stStored), exp, labSession.id, date);
      const isAuthApproved = baseEval.permissionStatus === 'Approved Authorized Absence';
      const nextAtt: ExperimentAttendanceStatus =
        entry.status === 'Present'
          ? 'Present'
          : isAuthApproved
          ? 'Authorized Academic Absence'
          : 'Regular Absent';

      const updatedEval = recalculateEvaluationRecord({
        ...baseEval,
        originalLabDate: date,
        originalAttendanceStatus: nextAtt,
        attendanceStatus: nextAtt,
        executionMarks:
          entry.status === 'Absent' && baseEval.attendanceStatus !== 'Make-up Lab Completed'
            ? 0
            : baseEval.executionMarks,
        absenceCategory:
          entry.status === 'Absent' && !isAuthApproved ? 'Regular Absence' : baseEval.absenceCategory,
        lastUpdatedAt: sheet.submittedAt,
        auditTrail: appendAuditEntry(
          baseEval,
          faculty.name,
          faculty.role,
          'Faculty Attendance Submitted',
          baseEval.attendanceStatus,
          nextAtt,
          `Locked attendance for ${date} (${labSession.title})`
        ),
      });
      upsertExperimentEvaluationRecord(updatedEval);
      syncedEvaluations.push(updatedEval);

      // Update live monitoring status if StudentLabSession exists
      const sls = getStudentLabSessions().find(
        (s) => s.studentId === entry.studentId && s.labSessionId === labSession.id
      );
      if (sls) {
        upsertStudentLabSession({
          ...sls,
          activityStatus: entry.status === 'Absent' ? 'Absent' : sls.activityStatus === 'Absent' ? 'Viewing' : sls.activityStatus,
        });
      }
    }

    addSystemActivity(
      faculty,
      'Attendance Submitted & Locked',
      `${sheet.date} · Sem ${sheet.semesterNumber} ${sheet.batch} Exp #${sheet.experimentNumber} (${entries.filter((e) => e.status === 'Present').length}/${entries.length} Present)`,
      'success'
    );

    res.status(201).json({
      success: true,
      message: `Attendance locked for ${sheet.date} (${sheet.batch}, Exp #${sheet.experimentNumber}).`,
      sheet,
      evaluations: syncedEvaluations,
    });
  });

  app.put('/api/attendance/:sheetId', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const faculty = req.user!;
    const existing = getLabAttendanceSheetById(req.params.sheetId);
    if (!existing) {
      res.status(404).json({ error: 'Attendance sheet not found.' });
      return;
    }

    if (faculty.role !== 'admin') {
      const check = canFacultyEditAttendanceSheet(faculty, existing);
      if (!check.allowed) {
        res.status(403).json({ error: check.reason || 'Not authorized to edit this attendance sheet.' });
        return;
      }
    }

    const { entries, reason } = req.body as {
      entries?: Array<{ studentId: string; studentName: string; usn: string; status: 'Present' | 'Absent' }>;
      reason?: string;
    };
    if (!Array.isArray(entries) || entries.length === 0) {
      res.status(400).json({ error: 'Updated student entries are required.' });
      return;
    }

    const updatedSheet = updateLockedAttendanceSheet({
      existing,
      faculty,
      updatedEntries: entries,
      reason: reason || 'Faculty verified and updated locked attendance',
    });
    upsertLabAttendanceSheet(updatedSheet);

    const exp = getExperimentById(updatedSheet.experimentId);
    const syncedEvaluations: ExperimentEvaluationRecord[] = [];
    if (exp) {
      for (const entry of updatedSheet.entries) {
        const stStored = getUserByIdStored(entry.studentId);
        if (!stStored) continue;
        const baseEval = ensureEvaluationRecord(
          sanitizeUser(stStored),
          exp,
          updatedSheet.labSessionId,
          updatedSheet.date
        );
        const isAuthApproved = baseEval.permissionStatus === 'Approved Authorized Absence';
        const nextAtt: ExperimentAttendanceStatus =
          entry.status === 'Present'
            ? 'Present'
            : isAuthApproved
            ? 'Authorized Academic Absence'
            : 'Regular Absent';
        const updatedEval = recalculateEvaluationRecord({
          ...baseEval,
          originalAttendanceStatus: nextAtt,
          attendanceStatus: nextAtt,
          executionMarks:
            entry.status === 'Absent' && baseEval.attendanceStatus !== 'Make-up Lab Completed'
              ? 0
              : baseEval.executionMarks,
          absenceCategory: entry.status === 'Present' ? 'None' : isAuthApproved ? baseEval.absenceCategory : 'Regular Absence',
          lastUpdatedAt: updatedSheet.lastModifiedAt,
          auditTrail: appendAuditEntry(
            baseEval,
            faculty.name,
            faculty.role,
            'Faculty Attendance Edited',
            baseEval.attendanceStatus,
            nextAtt,
            reason || 'Edited locked attendance sheet'
          ),
        });
        upsertExperimentEvaluationRecord(updatedEval);
        syncedEvaluations.push(updatedEval);

        const sls = getStudentLabSessions().find(
          (s) => s.studentId === entry.studentId && s.labSessionId === updatedSheet.labSessionId
        );
        if (sls) {
          upsertStudentLabSession({
            ...sls,
            activityStatus:
              entry.status === 'Absent'
                ? 'Absent'
                : sls.activityStatus === 'Absent'
                ? 'Viewing'
                : sls.activityStatus,
          });
        }
      }
    }

    addSystemActivity(
      faculty,
      'Locked Attendance Modified',
      `Updated ${updatedSheet.date} Sem ${updatedSheet.semesterNumber} ${updatedSheet.batch}: ${reason || 'Verified'}`,
      'info'
    );

    res.json({
      success: true,
      message: 'Locked attendance updated and audit trail saved.',
      sheet: updatedSheet,
      evaluations: syncedEvaluations,
    });
  });

  // --- Lab Session Management (Teacher / Admin) ---
  app.post('/api/sessions', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<LabSession>;
    const subject = getSubjects().find((s) => s.id === body.subjectId);
    const exp = body.experimentId ? getExperimentById(body.experimentId) : null;
    const nowIso = new Date().toISOString();

    const activityMode: 'viva' | 'quiz' =
      body.evaluationActivityType === 'viva' ? 'viva' : 'quiz';
    const isMakeup = Boolean(body.isMakeup);
    const cleanAllowedIds =
      Array.isArray(body.allowedStudentIds) && body.allowedStudentIds.length > 0
        ? Array.from(new Set(body.allowedStudentIds.filter(Boolean)))
        : undefined;
    const requestedStatus: LabSession['status'] =
      body.status === 'ongoing' ? 'ongoing' : 'scheduled';

    const newLs: LabSession = {
      id: `${isMakeup ? 'ls-makeup' : 'ls'}-${Date.now()}`,
      title:
        body.title ||
        `${isMakeup ? 'Make-up Lab: ' : `${subject?.code || 'LAB'}: `}${exp?.title || 'Practical Session'}`,
      subjectId: body.subjectId || subject?.id || 'sub-is504',
      subjectName: body.subjectName || subject?.name || 'Laboratory Course',
      subjectCode: body.subjectCode || subject?.code || 'IS504',
      semesterNumber: Number(body.semesterNumber || 5),
      department: body.department || subject?.department || req.user!.department,
      batch: body.batch || 'Batch A',
      experimentId: body.experimentId || exp?.id || 'exp-01',
      experimentName: body.experimentName || exp?.title || 'Practical Experiment',
      programmingLanguage: body.programmingLanguage || exp?.programmingLanguage || 'python',
      teacherId: req.user!.id,
      teacherName: req.user!.name,
      startDate: body.startDate || nowIso.split('T')[0],
      startTime: body.startTime || (isMakeup ? '14:00' : '09:00'),
      endTime: body.endTime || (isMakeup ? '16:00' : '11:00'),
      durationMinutes: Number(body.durationMinutes || 120),
      startedAt: requestedStatus === 'ongoing' ? nowIso : undefined,
      instructions: body.instructions || 'Follow standard SmartLab coding integrity guidelines.',
      isCopyPasteRestricted: body.isCopyPasteRestricted ?? true,
      evaluationActivityType: activityMode,
      status: requestedStatus,
      createdAt: nowIso,
      isMakeup,
      allowedStudentIds: cleanAllowedIds,
    };
    upsertLabSession(newLs);

    const syncResult =
      isMakeup && exp
        ? syncMakeupSessionToStudents(newLs, req.user!, exp)
        : { updatedEvaluations: [], updatedRequests: [], notifications: [] };

    addSystemActivity(
      req.user!,
      isMakeup ? 'Scheduled Make-up Lab Session' : 'Scheduled Lab Session',
      `${newLs.title} (${newLs.batch})`,
      'success'
    );
    res.status(201).json({
      session: newLs,
      evaluations: syncResult.updatedEvaluations,
      makeupRequests: syncResult.updatedRequests,
      studentNotifications: syncResult.notifications,
    });
  });

  function syncMakeupSessionToStudents(
    ls: LabSession,
    actor: User,
    expParam?: Experiment | null
  ): {
    updatedEvaluations: ExperimentEvaluationRecord[];
    updatedRequests: MakeupLabRequest[];
    notifications: StudentNotificationItem[];
  } {
    const exp = expParam ?? (ls.experimentId ? getExperimentById(ls.experimentId) : null);
    const updatedEvaluations: ExperimentEvaluationRecord[] = [];
    const updatedRequests: MakeupLabRequest[] = [];
    const notifications: StudentNotificationItem[] = [];
    if (!ls.isMakeup || !exp) {
      return { updatedEvaluations, updatedRequests, notifications };
    }

    const nowIso = new Date().toISOString();
    const cleanAllowedIds =
      Array.isArray(ls.allowedStudentIds) && ls.allowedStudentIds.length > 0
        ? ls.allowedStudentIds
        : undefined;
    const targetStudents = getAllUsersSanitized().filter((u) => {
      if (u.role !== 'student') return false;
      if (cleanAllowedIds) return cleanAllowedIds.includes(u.id);
      return (
        (u.semester || u.currentSemester || 5) === ls.semesterNumber &&
        (u.batch || 'Batch A') === ls.batch
      );
    });

    for (const st of targetStudents) {
      const base = ensureEvaluationRecord(st, exp, ls.id, ls.startDate);
      const shouldUpdateEval =
        Boolean(cleanAllowedIds) ||
        base.attendanceStatus === 'Regular Absent' ||
        base.attendanceStatus === 'Make-up Lab Pending' ||
        base.attendanceStatus === 'Authorized Academic Absence';
      if (shouldUpdateEval && base.attendanceStatus !== 'Make-up Lab Completed') {
        const isAuth =
          base.permissionStatus === 'Approved Authorized Absence' ||
          base.attendanceStatus === 'Authorized Academic Absence';
        const reqMatch = getMakeupRequests().find(
          (m) =>
            m.studentId === st.id &&
            m.experimentId === exp.id &&
            (m.status === 'Pending' || m.status === 'Approved')
        );
        if (reqMatch) {
          const nextReq: MakeupLabRequest = {
            ...reqMatch,
            status: 'Approved',
            reviewedBy: actor.name,
            reviewedAt: nowIso,
            makeupLabSessionId: ls.id,
            scheduledMakeupDate: ls.startDate,
            completionDeadline: reqMatch.completionDeadline || ls.startDate,
          };
          upsertMakeupRequest(nextReq);
          updatedRequests.push(nextReq);
        }

        const nextEval = recalculateEvaluationRecord({
          ...base,
          attendanceStatus: isAuth ? 'Authorized Academic Absence' : 'Make-up Lab Pending',
          makeupStatus: 'Approved',
          makeupScheduledDate: ls.startDate,
          makeupRequestId: reqMatch?.id || base.makeupRequestId,
          lastUpdatedAt: nowIso,
          auditTrail: appendAuditEntry(
            base,
            actor.name,
            actor.role,
            ls.status === 'ongoing' ? 'Make-up Lab Session Unlocked' : 'Make-up Lab Session Scheduled',
            `${base.attendanceStatus} (${base.makeupStatus})`,
            `Make-up ${ls.status} (${ls.startDate})`,
            `${ls.status === 'ongoing' ? 'Unlocked' : 'Scheduled'} in ${ls.title}`
          ),
        });
        upsertExperimentEvaluationRecord(nextEval);
        updatedEvaluations.push(nextEval);

        const notif: StudentNotificationItem = {
          id: `snot-mkses-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          studentId: st.id,
          title:
            ls.status === 'ongoing'
              ? 'Make-up Lab Session Unlocked'
              : 'Make-up Lab Session Scheduled',
          description: `Make-up lab for "${exp.title}" is ${ls.status} for ${ls.startDate} (${ls.startTime}–${ls.endTime}).`,
          category: 'lab',
          timestamp: 'Just now',
          isRead: false,
          priority: 'important',
          assignmentName: exp.title,
        };
        upsertStudentNotification(notif);
        notifications.push(notif);
      }
    }

    return { updatedEvaluations, updatedRequests, notifications };
  }

  app.post('/api/sessions/start-batch', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const {
      semesterNumber,
      department,
      batch,
      durationMinutes,
      subjectId,
      experimentId,
      programmingLanguage,
      title,
      isCopyPasteRestricted,
      evaluationActivityType,
    } = req.body as {
      semesterNumber?: number;
      department?: string;
      batch?: BatchName;
      durationMinutes?: number;
      subjectId?: string;
      experimentId?: string;
      programmingLanguage?: SupportedLanguage;
      title?: string;
      isCopyPasteRestricted?: boolean;
      evaluationActivityType?: 'viva' | 'quiz';
    };

    const sem = Number(semesterNumber || 5);
    const targetBatch = batch || 'Batch A';
    const activityMode: 'viva' | 'quiz' =
      evaluationActivityType === 'viva' ? 'viva' : 'quiz';

    // End any existing ongoing session for this semester+batch if another starts
    const allSessions = getLabSessions();
    for (const ls of allSessions) {
      if (ls.status === 'ongoing' && !ls.isMakeup && ls.semesterNumber === sem && ls.batch === targetBatch) {
        upsertLabSession({ ...ls, status: 'completed', endedAt: new Date().toISOString() });
      }
    }

    const exp = experimentId
      ? getExperimentById(experimentId)
      : getExperiments()[0] || null;
    const sub =
      getSubjects().find((s) => s.id === subjectId || s.code === exp?.subjectCode) ||
      getSubjects()[0];
    const nowIso = new Date().toISOString();
    const resolvedDept = department && department !== 'All Branches' ? department : sub?.department || req.user!.department;

    const newSession: LabSession = {
      id: `ls-live-${Date.now()}`,
      title: title || `${sub?.code || 'LAB'}: ${exp?.title || 'Live Practical Session'}`,
      subjectId: sub?.id || 'sub-is504',
      subjectName: sub?.name || 'Laboratory',
      subjectCode: sub?.code || 'IS504',
      semesterNumber: sem,
      department: resolvedDept,
      batch: targetBatch,
      experimentId: exp?.id || 'exp-01',
      experimentName: exp?.title || 'Practical Lab',
      programmingLanguage: programmingLanguage || exp?.programmingLanguage || 'python',
      teacherId: req.user!.id,
      teacherName: req.user!.name,
      startDate: nowIso.split('T')[0],
      startTime: new Date().toTimeString().slice(0, 5),
      endTime: new Date(Date.now() + (durationMinutes || 120) * 60000).toTimeString().slice(0, 5),
      durationMinutes: Number(durationMinutes || 120),
      startedAt: nowIso,
      instructions: 'Live batch laboratory session started by faculty.',
      isCopyPasteRestricted: isCopyPasteRestricted ?? true,
      evaluationActivityType: activityMode,
      status: 'ongoing',
      createdAt: nowIso,
    };
    upsertLabSession(newSession);

    // Initialize StudentLabSession rows for enrolled students in this semester + batch (+ branch if filtered)
    const batchStudents = getAllUsersSanitized().filter(
      (u) =>
        u.role === 'student' &&
        (u.semester || 5) === sem &&
        (u.batch || 'Batch A') === targetBatch &&
        (!department || department === 'All Branches' || !u.department || u.department === department)
    );
    const createdMonitoring: StudentLabSession[] = [];
    for (const s of batchStudents) {
      const sls: StudentLabSession = {
        id: `sls-${newSession.id}-${s.id}`,
        studentId: s.id,
        studentName: s.name,
        usn: s.usn || '',
        semesterNumber: sem,
        batch: targetBatch,
        labSessionId: newSession.id,
        experimentName: newSession.experimentName,
        subjectName: newSession.subjectName,
        programmingLanguage: newSession.programmingLanguage,
        sessionStartTime: nowIso,
        loginTime: 'Not Logged In',
        totalDurationSeconds: 0,
        activeTimeSeconds: 0,
        idleTimeSeconds: 0,
        compilationAttempts: 0,
        successfulCompilations: 0,
        failedCompilations: 0,
        programExecutions: 0,
        executionErrors: 0,
        clipboardViolationCount: 0,
        lastInteractionTime: nowIso,
        status: 'idle',
        activityStatus: 'Absent',
        sessionDurationMinutes: newSession.durationMinutes || 120,
        remainingSeconds: (newSession.durationMinutes || 120) * 60,
        testCasesPassed: 0,
        totalTestCases: exp?.testCases.length || 3,
        submissionCount: 0,
        assignmentStatus: 'Not Started',
        currentCode: exp?.starterCode || '',
        isSimulated: false,
      };
      upsertStudentLabSession(sls);
      createdMonitoring.push(sls);

      if (exp) {
        const curEval = ensureEvaluationRecord(s, exp, newSession.id, newSession.startDate);
        if (curEval.selectedActivityType !== activityMode) {
          upsertExperimentEvaluationRecord(
            recalculateEvaluationRecord({
              ...curEval,
              selectedActivityType: activityMode,
              lastUpdatedAt: nowIso,
            })
          );
        }
      }
    }

    addSystemActivity(
      req.user!,
      'Started Batch Lab Session',
      `Live: ${newSession.title} (Sem ${sem} ${targetBatch} · ${activityMode === 'viva' ? 'Viva' : 'Quiz'} /10)`,
      'success'
    );

    res.status(201).json({
      success: true,
      message: `Started live lab session for Sem ${sem} ${targetBatch} (${activityMode === 'viva' ? 'Conduct Viva – 10 Marks' : 'Conduct Quiz – 10 Marks'}).`,
      session: newSession,
      studentLabSessions: createdMonitoring,
    });
  });

  app.post('/api/sessions/:id/end', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const ls = getLabSessionById(req.params.id);
    if (!ls) {
      res.status(404).json({ error: 'Lab session not found.' });
      return;
    }
    const updated: LabSession = {
      ...ls,
      status: 'completed',
      endedAt: new Date().toISOString(),
    };
    upsertLabSession(updated);
    addSystemActivity(req.user!, 'Ended Lab Session', updated.title, 'info');
    res.json({ session: updated });
  });

  app.patch('/api/sessions/:id/status', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const ls = getLabSessionById(req.params.id);
    if (!ls) {
      res.status(404).json({ error: 'Lab session not found.' });
      return;
    }
    const { status } = req.body as { status?: LabSession['status'] };
    if (!status || !['scheduled', 'ongoing', 'completed'].includes(status)) {
      res.status(400).json({ error: 'Invalid session status.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const updated: LabSession = {
      ...ls,
      status,
      startedAt: status === 'ongoing' ? ls.startedAt || nowIso : ls.startedAt,
      endedAt: status === 'completed' ? nowIso : undefined,
    };
    upsertLabSession(updated);
    const syncResult =
      updated.isMakeup && status === 'ongoing'
        ? syncMakeupSessionToStudents(updated, req.user!)
        : { updatedEvaluations: [], updatedRequests: [], notifications: [] };
    if (updated.isMakeup) {
      addSystemActivity(
        req.user!,
        status === 'ongoing' ? 'Unlocked Make-up Lab Session' : 'Updated Make-up Lab Session',
        `${updated.title} (${status})`,
        status === 'ongoing' ? 'success' : 'info'
      );
    }
    res.json({
      success: true,
      session: updated,
      evaluations: syncResult.updatedEvaluations,
      makeupRequests: syncResult.updatedRequests,
      studentNotifications: syncResult.notifications,
    });
  });

  app.patch('/api/sessions/:id/activity-type', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const ls = getLabSessionById(req.params.id);
    if (!ls) {
      res.status(404).json({ error: 'Lab session not found.' });
      return;
    }
    const { evaluationActivityType, activityType } = req.body as {
      evaluationActivityType?: 'viva' | 'quiz';
      activityType?: 'viva' | 'quiz';
    };
    const nextType = evaluationActivityType || activityType;
    if (nextType !== 'viva' && nextType !== 'quiz') {
      res.status(400).json({ error: 'evaluationActivityType must be "viva" or "quiz".' });
      return;
    }
    const updated: LabSession = {
      ...ls,
      evaluationActivityType: nextType,
    };
    upsertLabSession(updated);

    const exp = getExperimentById(ls.experimentId);
    const updatedEvaluations: ExperimentEvaluationRecord[] = [];
    if (exp) {
      const students = getAllUsersSanitized().filter(
        (u) =>
          u.role === 'student' &&
          (u.semester || u.currentSemester || 5) === ls.semesterNumber &&
          (u.batch || 'Batch A') === ls.batch
      );
      const nowIso = new Date().toISOString();
      for (const st of students) {
        const cur = ensureEvaluationRecord(st, exp, ls.id, ls.startDate);
        const nextRec = recalculateEvaluationRecord({
          ...cur,
          selectedActivityType: nextType,
          lastUpdatedAt: nowIso,
          auditTrail: appendAuditEntry(
            cur,
            req.user!.name,
            req.user!.role,
            'Session Viva/Quiz Selection',
            cur.selectedActivityType || 'quiz',
            nextType,
            `Faculty selected "Conduct ${nextType === 'viva' ? 'Viva' : 'Quiz'} – 10 Marks" on ${ls.title}`
          ),
        });
        upsertExperimentEvaluationRecord(nextRec);
        updatedEvaluations.push(nextRec);
      }
    }

    addSystemActivity(
      req.user!,
      'Updated Session Activity Type',
      `${ls.title}: Conduct ${nextType === 'viva' ? 'Viva' : 'Quiz'} (10 Marks)`,
      'info'
    );

    res.json({ success: true, session: updated, evaluations: updatedEvaluations });
  });

  app.patch('/api/sessions/:id', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const ls = getLabSessionById(req.params.id);
    if (!ls) {
      res.status(404).json({ error: 'Lab session not found.' });
      return;
    }
    const { isCopyPasteRestricted, evaluationActivityType } = req.body as {
      isCopyPasteRestricted?: boolean;
      evaluationActivityType?: 'viva' | 'quiz';
    };
    const updated: LabSession = {
      ...ls,
      isCopyPasteRestricted:
        typeof isCopyPasteRestricted === 'boolean'
          ? isCopyPasteRestricted
          : ls.isCopyPasteRestricted,
      evaluationActivityType:
        evaluationActivityType === 'viva' || evaluationActivityType === 'quiz'
          ? evaluationActivityType
          : ls.evaluationActivityType,
    };
    upsertLabSession(updated);
    res.json({ session: updated });
  });

  // --- Monitoring Grading & AI Evaluation ---
  app.post('/api/monitoring/:sessionId/grade', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const sls = getStudentLabSessions().find((s) => s.id === req.params.sessionId);
    if (!sls) {
      res.status(404).json({ error: 'Student lab session not found.' });
      return;
    }
    const { score, feedback } = req.body as { score?: number; feedback?: string };
    const updated: StudentLabSession = {
      ...sls,
      score: Number(score ?? sls.score ?? 0),
      feedback: feedback || '',
    };
    upsertStudentLabSession(updated);
    res.json({ studentLabSession: updated });
  });

  app.post('/api/monitoring/:sessionId/approve', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const sls = getStudentLabSessions().find((s) => s.id === req.params.sessionId);
    if (!sls) {
      res.status(404).json({ error: 'Student lab session not found.' });
      return;
    }
    const { approvedScore, feedback } = req.body as { approvedScore?: number; feedback?: string };
    const nowIso = new Date().toISOString();
    const score30 = Math.min(30, Math.max(0, Number(approvedScore ?? sls.score ?? 27)));
    const updated: StudentLabSession = {
      ...sls,
      score: score30,
      facultyApprovedScore: score30,
      facultyFeedback: feedback || 'Approved by faculty.',
      isFacultyApproved: true,
      facultyApprovedAt: nowIso,
    };
    upsertStudentLabSession(updated);

    // Also sync Lab Conduction & Coding Evaluation Marks (/10) onto ExperimentEvaluationRecord if linked
    const ls = getLabSessionById(sls.labSessionId);
    let updatedEval: ExperimentEvaluationRecord | null = null;
    if (ls) {
      const exp = getExperimentById(ls.experimentId);
      const st = getUserByIdStored(sls.studentId);
      if (exp && st) {
        const base = ensureEvaluationRecord(sanitizeUser(st), exp, ls.id, ls.startDate);
        const maxCond = base.appliedMarksDistribution?.conductionMax || 10;
        const execCond = Math.min(maxCond, Math.max(0, Math.round(((score30 / 30) * maxCond) * 100) / 100));
        updatedEval = recalculateEvaluationRecord({
          ...base,
          executionMarks: execCond,
          facultyRemarks: updated.facultyFeedback,
          lastUpdatedAt: nowIso,
          auditTrail: appendAuditEntry(
            base,
            req.user!.name,
            req.user!.role,
            'Faculty Approved Marks',
            String(base.executionMarks),
            String(execCond),
            `Approved ${score30}/30 -> ${execCond}/${maxCond} coding & conduction marks`
          ),
        });
        upsertExperimentEvaluationRecord(updatedEval);
      }
    }

    res.json({ studentLabSession: updated, experimentEvaluation: updatedEval });
  });

  app.post('/api/monitoring/:sessionId/ai-evaluate', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const sls = getStudentLabSessions().find((s) => s.id === req.params.sessionId);
    if (!sls) {
      res.status(404).json({ error: 'Student lab session not found.' });
      return;
    }
    const aiEval = evaluateLabSubmissionServer({
      code: sls.currentCode,
      language: sls.programmingLanguage,
      experimentTitle: sls.experimentName,
      testCasesPassed: sls.testCasesPassed,
      totalTestCases: sls.totalTestCases,
      activeTimeSeconds: sls.activeTimeSeconds,
      compilationAttempts: sls.compilationAttempts,
      successfulCompilations: sls.successfulCompilations,
      clipboardViolations: sls.clipboardViolationCount,
      isSubmitted: sls.assignmentStatus === 'Completed',
      submissionTimeRemainingMinutes: Math.floor(sls.remainingSeconds / 60),
    });
    const updated: StudentLabSession = {
      ...sls,
      aiEvaluation: aiEval,
      score: aiEval.totalSuggestedScore,
    };
    upsertStudentLabSession(updated);
    res.json({ studentLabSession: updated });
  });

  // --- Teacher Batch Assignment Update ---
  app.put('/api/teacher/batches', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { teacherId, assignedBatches, labRoom } = req.body as {
      teacherId?: string;
      assignedBatches?: Array<{ semester: number; batch: BatchName; subjectId: string }>;
      labRoom?: string;
    };
    const targetId = teacherId || req.user!.id;
    if (req.user!.role !== 'admin' && req.user!.id !== targetId) {
      res.status(403).json({ error: 'Faculty members can only modify their own batch assignments.' });
      return;
    }
    const stored = getUserByIdStored(targetId);
    if (!stored || stored.role !== 'teacher') {
      res.status(404).json({ error: 'Faculty account not found.' });
      return;
    }
    const cleanTarget = sanitizeUser(stored);
    const updated = updateUserRecord(targetId, {
      ...cleanTarget,
      assignedBatches: Array.isArray(assignedBatches) ? assignedBatches : cleanTarget.assignedBatches,
      labRoom: labRoom !== undefined ? labRoom : cleanTarget.labRoom,
    });
    res.json({ user: updated });
  });

  // --- Notifications ---
  app.patch('/api/notifications/student/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const notif = getStudentNotifications().find((n) => n.id === req.params.id);
    if (notif) {
      upsertStudentNotification({ ...notif, isRead: true });
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/student/read-all', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    for (const n of getStudentNotifications()) {
      if (!n.studentId || n.studentId === user.id) {
        upsertStudentNotification({ ...n, isRead: true });
      }
    }
    res.json({ ok: true });
  });

  app.delete('/api/notifications/student/:id', requireAuth, (req, res) => {
    deleteStudentNotificationById(req.params.id);
    res.json({ ok: true });
  });

  app.delete('/api/notifications/student', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    for (const n of getStudentNotifications()) {
      if (n.studentId === user.id || !n.studentId) {
        deleteStudentNotificationById(n.id);
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/student/:id/acknowledge', requireAuth, (req, res) => {
    const notif = getStudentNotifications().find((n) => n.id === req.params.id);
    if (notif) {
      upsertStudentNotification({ ...notif, isRead: true, warningStatus: 'Acknowledged' });
    }
    res.json({ ok: true });
  });

  app.patch('/api/notifications/faculty/:id/read', requireRole('teacher', 'admin'), (req, res) => {
    const notif = getFacultyNotifications().find((n) => n.id === req.params.id);
    if (notif) {
      upsertFacultyNotification({ ...notif, isRead: true });
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/faculty/read-all', requireRole('teacher', 'admin'), (_req, res) => {
    for (const n of getFacultyNotifications()) {
      upsertFacultyNotification({ ...n, isRead: true });
    }
    res.json({ ok: true });
  });

  app.delete('/api/notifications/faculty', requireRole('teacher', 'admin'), (_req, res) => {
    db.prepare('DELETE FROM faculty_notifications').run();
    res.json({ ok: true });
  });

  // --- Admin Management Routes (Admin Only) ---
  app.post('/api/admin/students', requireRole('admin'), (req: AuthedRequest, res) => {
    const data = req.body as Partial<User> & { password?: string };
    const name = (data.name || '').trim();
    const email = (data.email || '').trim().toLowerCase();
    const usn = (data.usn || '').trim().toUpperCase();
    const password = data.password || 'smartlab2026';

    if (!name || !email || !usn) {
      res.status(400).json({ error: 'Student name, email, and USN are required.' });
      return;
    }
    if (getUserByEmailStored(email) || getUserByUsnStored(usn)) {
      res.status(409).json({ error: 'A student with this email or USN already exists.' });
      return;
    }
    const newStudent: User = {
      id: `usr-student-${Date.now()}`,
      name,
      studentName: name,
      email,
      role: 'student',
      usn,
      admissionYear: Number(data.admissionYear || 2024),
      currentSemester: Number(data.semester || data.currentSemester || 5),
      semester: Number(data.semester || data.currentSemester || 5),
      academicYear: data.academicYear || '2026-2027',
      batch: data.batch || 'Batch A',
      department: data.department || 'Information Science & Engineering',
      createdAt: new Date().toISOString().split('T')[0],
    };
    const saved = insertUser(newStudent, hashPassword(password));
    addSystemActivity(req.user!, 'Admin Added Student', `${saved.name} (${saved.usn})`, 'success');
    res.status(201).json({ success: true, user: saved, message: `Added student ${saved.name}.` });
  });

  app.put('/api/admin/students/:id', requireRole('admin'), (req: AuthedRequest, res) => {
    const stored = getUserByIdStored(req.params.id);
    if (!stored || stored.role !== 'student') {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    const data = req.body as Partial<User> & { password?: string };
    const clean = sanitizeUser(stored);
    const merged: User = {
      ...clean,
      ...data,
      id: clean.id,
      role: 'student',
      studentName: data.name || clean.name,
      usn: data.usn ? data.usn.toUpperCase() : clean.usn,
      semester: data.semester ?? data.currentSemester ?? clean.semester,
      currentSemester: data.currentSemester ?? data.semester ?? clean.currentSemester,
    };
    const pwHash = data.password && data.password.trim().length >= 6 ? hashPassword(data.password) : undefined;
    const saved = updateUserRecord(clean.id, merged, pwHash);
    res.json({ user: saved });
  });

  app.delete('/api/admin/students/:id', requireRole('admin'), (req: AuthedRequest, res) => {
    deleteUserRecord(req.params.id);
    addSystemActivity(req.user!, 'Admin Deleted Student', req.params.id, 'warning');
    res.json({ ok: true });
  });

  app.post('/api/admin/teachers', requireRole('admin'), (req: AuthedRequest, res) => {
    const data = req.body as Partial<User> & { password?: string };
    const name = (data.name || '').trim();
    const email = (data.email || '').trim().toLowerCase();
    const password = data.password || 'smartlab2026';

    if (!name || !email) {
      res.status(400).json({ error: 'Faculty name and email are required.' });
      return;
    }
    if (getUserByEmailStored(email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const newTeacher: User = {
      id: `usr-teacher-${Date.now()}`,
      name,
      email,
      role: 'teacher',
      employeeCode: (data.employeeCode || `TCH-${Math.floor(100 + Math.random() * 899)}`).toUpperCase(),
      designation: data.designation || 'Assistant Professor',
      department: data.department || 'Information Science & Engineering',
      labRoom: data.labRoom || 'ISE-LAB-01',
      specialization: data.specialization || 'Computer Systems',
      assignedBatches: data.assignedBatches || [],
      createdAt: new Date().toISOString().split('T')[0],
    };
    const saved = insertUser(newTeacher, hashPassword(password));
    addSystemActivity(req.user!, 'Admin Added Faculty', `${saved.name} (${saved.employeeCode})`, 'success');
    res.status(201).json({ success: true, user: saved, message: `Added faculty ${saved.name}.` });
  });

  app.put('/api/admin/teachers/:id', requireRole('admin'), (req: AuthedRequest, res) => {
    const stored = getUserByIdStored(req.params.id);
    if (!stored || stored.role !== 'teacher') {
      res.status(404).json({ error: 'Faculty account not found.' });
      return;
    }
    const data = req.body as Partial<User> & { password?: string };
    const clean = sanitizeUser(stored);
    const merged: User = {
      ...clean,
      ...data,
      id: clean.id,
      role: 'teacher',
    };
    const pwHash = data.password && data.password.trim().length >= 6 ? hashPassword(data.password) : undefined;
    const saved = updateUserRecord(clean.id, merged, pwHash);
    res.json({ user: saved });
  });

  app.delete('/api/admin/teachers/:id', requireRole('admin'), (req: AuthedRequest, res) => {
    deleteUserRecord(req.params.id);
    addSystemActivity(req.user!, 'Admin Deleted Faculty', req.params.id, 'warning');
    res.json({ ok: true });
  });

  app.post('/api/admin/subjects', requireRole('admin'), (req: AuthedRequest, res) => {
    const data = req.body as Partial<Subject>;
    if (!data.code || !data.name) {
      res.status(400).json({ error: 'Subject code and name are required.' });
      return;
    }
    const subject: Subject = {
      id: `sub-${Date.now()}`,
      code: data.code.toUpperCase(),
      name: data.name.trim(),
      semesterNumber: Number(data.semesterNumber || 5),
      department: data.department || 'Information Science & Engineering',
      credits: Number(data.credits || 2),
      primaryLanguage: data.primaryLanguage || 'python',
    };
    insertSubjectRecord(subject);
    res.status(201).json({ subject });
  });

  app.post('/api/admin/experiments', requireRole('admin'), (req: AuthedRequest, res) => {
    const data = req.body as Partial<Experiment>;
    if (!data.title || !data.subjectId) {
      res.status(400).json({ error: 'Experiment title and subjectId are required.' });
      return;
    }
    const sub = getSubjects().find((s) => s.id === data.subjectId);
    const exp: Experiment = {
      id: `exp-${Date.now()}`,
      subjectId: data.subjectId,
      subjectCode: data.subjectCode || sub?.code || 'IS504',
      experimentNumber: Number(data.experimentNumber || getExperiments().length + 1),
      title: data.title.trim(),
      description: data.description || '',
      problemStatement: data.problemStatement || data.description || '',
      inputFormat: data.inputFormat || 'Standard Input',
      outputFormat: data.outputFormat || 'Standard Output',
      constraints: data.constraints || [],
      programmingLanguage: data.programmingLanguage || sub?.primaryLanguage || 'python',
      testCases: Array.isArray(data.testCases) ? data.testCases : [],
      starterCode: data.starterCode || '# Starter Code\n',
      maxMarks: Number(data.maxMarks || 30),
    };
    insertExperimentRecord(exp);
    res.status(201).json({ experiment: exp });
  });

  app.post('/api/admin/semesters', requireRole('admin'), (req: AuthedRequest, res) => {
    const { semesterNumber, academicYear } = req.body as {
      semesterNumber?: number;
      academicYear?: string;
    };
    const num = Number(semesterNumber);
    if (!num || num < 1 || num > 8) {
      res.status(400).json({ error: 'Semester number must be between 1 and 8.' });
      return;
    }
    if (getSemesters().some((s) => s.number === num)) {
      res.status(409).json({ error: `Semester ${num} is already configured.` });
      return;
    }
    const result = insertSemesterAndBatches(num, academicYear || '2026-2027');
    res.status(201).json(result);
  });

  app.post('/api/admin/schedules', requireRole('admin'), (req: AuthedRequest, res) => {
    const data = req.body as Partial<ScheduleSlot>;
    if (!data.day || !data.timeSlot || !data.subjectCode || !data.teacherName || !data.room) {
      res.status(400).json({ error: 'All timetable slot fields are required.' });
      return;
    }
    const slot: ScheduleSlot = {
      id: `sch-${Date.now()}`,
      day: data.day,
      timeSlot: data.timeSlot,
      semesterNumber: Number(data.semesterNumber || 5),
      batch: data.batch || 'Batch A',
      subjectCode: data.subjectCode,
      teacherName: data.teacherName,
      room: data.room,
    };
    insertScheduleSlot(slot);
    res.status(201).json({ schedule: slot });
  });

  app.delete('/api/admin/schedules/:id', requireRole('admin'), (req, res) => {
    deleteScheduleSlot(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/system/reset', requireRole('admin'), (req: AuthedRequest, res) => {
    const adminId = req.user!.id;
    seedInitialData(true);
    // Keep the caller's admin session active after reset
    const newToken = crypto.randomBytes(32).toString('hex');
    createAuthSession(adminId, newToken);
    setSessionCookie(req, res, newToken);
    const adminStored = getUserByIdStored(adminId);
    const safeAdmin = adminStored ? sanitizeUser(adminStored) : req.user!;
    res.json({
      ...buildBootstrapPayload(safeAdmin),
      sessionToken: signToken(newToken),
    });
  });

  // --- Dynamic Academic Scheme Management (Preserves All Historical Records) ---
  app.get('/api/schemes', requireAuth, (_req, res) => {
    res.json({
      schemes: getAcademicSchemes(),
      activeScheme: getActiveAcademicScheme(),
    });
  });

  app.post('/api/schemes', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const body = req.body as Partial<AcademicScheme> & { activateImmediately?: boolean };
    const name = (body.name || '').trim();
    const year = Number(body.year || new Date().getFullYear());
    if (!name || !Number.isFinite(year)) {
      res.status(400).json({ error: 'Scheme name and valid year are required.' });
      return;
    }
    const dist = body.marksDistribution || { ...DEFAULT_MARKS_DISTRIBUTION };
    const r5 = body.conductionRubric5 || { ...DEFAULT_RUBRIC_5 };
    const distSum = roundTo2((dist.conductionMax || 0) + (dist.recordMax || 0) + (dist.vivaQuizMax || 0));
    if (Math.abs(distSum - (dist.totalMarks || 0)) > 0.05 || (dist.totalMarks || 0) <= 0) {
      res.status(400).json({
        error: `Marks components (${dist.conductionMax} + ${dist.recordMax} + ${dist.vivaQuizMax} = ${distSum}) must equal Total Marks (${dist.totalMarks}).`,
      });
      return;
    }
    const r5Sum = roundTo2(
      (r5.compilationAndExecution || 0) +
        (r5.testCaseVerification || 0) +
        (r5.logicalImplementation || 0) +
        (r5.programCompleteness || 0) +
        (r5.independentOriginality || 0)
    );
    if (Math.abs(r5Sum - dist.conductionMax) > 0.05) {
      res.status(400).json({
        error: `5-component conduction rubric sum (${r5Sum}) must match Conduction Max (${dist.conductionMax}).`,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const scheme: AcademicScheme = {
      id: body.id || `schm-${year}-${Date.now()}`,
      name,
      year,
      description: (body.description || `${name} CIE Lab Assessment Scheme`).trim(),
      isActive: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      marksDistribution: dist,
      conductionRubric5: r5,
      deductionPolicy: {
        ...DEFAULT_DEDUCTION_POLICY,
        ...(body.deductionPolicy || {}),
      },
    };
    upsertAcademicScheme(scheme);
    const finalScheme = body.activateImmediately ? activateAcademicScheme(scheme.id) || scheme : scheme;
    addSystemActivity(req.user!, 'Created Academic Scheme', `${finalScheme.name} (${finalScheme.year})`, 'success');
    res.status(201).json({
      scheme: finalScheme,
      schemes: getAcademicSchemes(),
      activeScheme: getActiveAcademicScheme(),
    });
  });

  app.put('/api/schemes/:id', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const existing = getAcademicSchemeById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Academic scheme not found.' });
      return;
    }
    const body = req.body as Partial<AcademicScheme>;
    const dist = body.marksDistribution || existing.marksDistribution;
    const r5 = body.conductionRubric5 || existing.conductionRubric5;
    const distSum = roundTo2((dist.conductionMax || 0) + (dist.recordMax || 0) + (dist.vivaQuizMax || 0));
    if (Math.abs(distSum - (dist.totalMarks || 0)) > 0.05 || (dist.totalMarks || 0) <= 0) {
      res.status(400).json({
        error: `Marks components (${distSum}) must equal Total Marks (${dist.totalMarks}).`,
      });
      return;
    }
    const r5Sum = roundTo2(
      (r5.compilationAndExecution || 0) +
        (r5.testCaseVerification || 0) +
        (r5.logicalImplementation || 0) +
        (r5.programCompleteness || 0) +
        (r5.independentOriginality || 0)
    );
    if (Math.abs(r5Sum - dist.conductionMax) > 0.05) {
      res.status(400).json({
        error: `5-component conduction rubric sum (${r5Sum}) must match Conduction Max (${dist.conductionMax}).`,
      });
      return;
    }

    const updated: AcademicScheme = {
      ...existing,
      name: (body.name ?? existing.name).trim(),
      year: Number(body.year ?? existing.year),
      description: (body.description ?? existing.description).trim(),
      marksDistribution: dist,
      conductionRubric5: r5,
      deductionPolicy: {
        ...existing.deductionPolicy,
        ...(body.deductionPolicy || {}),
      },
      updatedAt: new Date().toISOString(),
    };
    upsertAcademicScheme(updated);
    addSystemActivity(req.user!, 'Updated Academic Scheme', updated.name, 'info');
    res.json({
      scheme: updated,
      schemes: getAcademicSchemes(),
      activeScheme: getActiveAcademicScheme(),
    });
  });

  app.post('/api/schemes/:id/activate', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const activated = activateAcademicScheme(req.params.id);
    if (!activated) {
      res.status(404).json({ error: 'Academic scheme not found.' });
      return;
    }
    // Historical ExperimentEvaluationRecords & Submissions remain strictly untouched!
    addSystemActivity(req.user!, 'Activated Academic Scheme', `${activated.name} (historical records preserved)`, 'success');
    res.json({
      scheme: activated,
      schemes: getAcademicSchemes(),
      activeScheme: activated,
    });
  });

  // --- Faculty Subject, Lab Program & Assignment Management ---
  app.post('/api/faculty/subjects', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const data = req.body as Partial<Subject>;
    if (!data.code?.trim() || !data.name?.trim()) {
      res.status(400).json({ error: 'Subject code and name are required.' });
      return;
    }
    const subject: Subject = {
      id: `sub-${Date.now()}`,
      schemeId: data.schemeId || getActiveAcademicScheme().id,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      semesterNumber: Number(data.semesterNumber || 5),
      department: (data.department || 'Information Science & Engineering').trim(),
      credits: Number(data.credits || 2),
      primaryLanguage: data.primaryLanguage || 'python',
    };
    upsertSubjectRecord(subject);
    addSystemActivity(req.user!, 'Created Subject', `${subject.code} — ${subject.name} (Sem ${subject.semesterNumber})`, 'success');
    res.status(201).json({ subject, subjects: getSubjects() });
  });

  app.put('/api/faculty/subjects/:id', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const existing = getSubjects().find((s) => s.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const data = req.body as Partial<Subject>;
    const updated = upsertSubjectRecord({
      ...existing,
      schemeId: data.schemeId ?? existing.schemeId,
      code: data.code ? data.code.trim().toUpperCase() : existing.code,
      name: data.name ? data.name.trim() : existing.name,
      semesterNumber: data.semesterNumber ? Number(data.semesterNumber) : existing.semesterNumber,
      department: data.department ? data.department.trim() : existing.department,
      credits: data.credits !== undefined ? Number(data.credits) : existing.credits,
      primaryLanguage: data.primaryLanguage || existing.primaryLanguage,
    });
    res.json({ subject: updated, subjects: getSubjects() });
  });

  app.post('/api/faculty/experiments', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const data = req.body as Partial<Experiment>;
    if (!data.title?.trim() || !data.subjectId) {
      res.status(400).json({ error: 'Program title and subjectId are required.' });
      return;
    }
    const sub = getSubjects().find((s) => s.id === data.subjectId);
    const schemeId = data.schemeId || sub?.schemeId || getActiveAcademicScheme().id;
    const scheme = getAcademicSchemeById(schemeId) || getActiveAcademicScheme();
    const existingInSubject = getExperiments().filter((e) => e.subjectId === data.subjectId);

    const exp: Experiment = {
      id: `exp-${Date.now()}`,
      schemeId,
      subjectId: data.subjectId,
      subjectCode: data.subjectCode || sub?.code || 'IS504',
      experimentNumber: Number(data.experimentNumber || existingInSubject.length + 1),
      title: data.title.trim(),
      description: (data.description || '').trim(),
      problemStatement: (data.problemStatement || data.description || '').trim(),
      inputFormat: (data.inputFormat || 'Standard Input').trim(),
      outputFormat: (data.outputFormat || 'Standard Output').trim(),
      constraints: Array.isArray(data.constraints) ? data.constraints : [],
      programmingLanguage: data.programmingLanguage || sub?.primaryLanguage || 'python',
      testCases: Array.isArray(data.testCases) && data.testCases.length > 0
        ? data.testCases
        : [{ id: `tc-${Date.now()}-1`, input: '', expectedOutput: '', isHidden: false }],
      starterCode: data.starterCode || '# Write your program here\n',
      maxMarks: Number(data.maxMarks || scheme.marksDistribution.totalMarks || 30),
      rubric5: data.rubric5,
      deductionPolicy: data.deductionPolicy,
      requirements: data.requirements || { requiresInputRead: true },
    };
    upsertExperimentRecord(exp);
    addSystemActivity(req.user!, 'Created Lab Program', `${exp.subjectCode} Exp #${exp.experimentNumber}: ${exp.title}`, 'success');
    res.status(201).json({ experiment: exp, experiments: getExperiments() });
  });

  app.put('/api/faculty/experiments/:id', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const existing = getExperimentById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Lab program not found.' });
      return;
    }
    const data = req.body as Partial<Experiment>;
    const updated: Experiment = {
      ...existing,
      ...data,
      id: existing.id,
      title: (data.title ?? existing.title).trim(),
      testCases: Array.isArray(data.testCases) ? data.testCases : existing.testCases,
    };
    upsertExperimentRecord(updated);
    addSystemActivity(req.user!, 'Updated Lab Program', `${updated.subjectCode} Exp #${updated.experimentNumber}: ${updated.title}`, 'info');
    res.json({ experiment: updated, experiments: getExperiments() });
  });

  app.delete('/api/faculty/experiments/:id', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const existing = getExperimentById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Lab program not found.' });
      return;
    }
    deleteExperimentRecord(existing.id);
    addSystemActivity(req.user!, 'Deleted Lab Program', `${existing.subjectCode} Exp #${existing.experimentNumber}: ${existing.title}`, 'warning');
    res.json({ ok: true, experiments: getExperiments() });
  });

  app.post('/api/faculty/assign-program', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const {
      experimentId,
      semesterNumber,
      department,
      batch,
      assignScope,
      allowedStudentIds,
      evaluationActivityType,
      isCopyPasteRestricted,
      startDate,
      startTime,
      endTime,
      durationMinutes,
      instructions,
      launchImmediately,
    } = req.body as {
      experimentId?: string;
      semesterNumber?: number;
      department?: string;
      batch?: BatchName;
      assignScope?: 'cohort' | 'individual';
      allowedStudentIds?: string[];
      evaluationActivityType?: 'viva' | 'quiz';
      isCopyPasteRestricted?: boolean;
      startDate?: string;
      startTime?: string;
      endTime?: string;
      durationMinutes?: number;
      instructions?: string;
      launchImmediately?: boolean;
    };

    const exp = experimentId ? getExperimentById(experimentId) : null;
    if (!exp) {
      res.status(404).json({ error: 'Target lab program was not found.' });
      return;
    }
    const sub = getSubjects().find((s) => s.id === exp.subjectId);
    const sem = Number(semesterNumber || sub?.semesterNumber || 5);
    const targetBatch: BatchName = batch || 'Batch A';
    const targetDept = department && department !== 'All Branches' ? department : sub?.department || req.user!.department;

    if (assignScope === 'individual' && (!Array.isArray(allowedStudentIds) || allowedStudentIds.length === 0)) {
      res.status(400).json({ error: 'Select at least one student for individual assignment.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const today = startDate || nowIso.split('T')[0];
    const resolvedScheme = resolveExperimentSchemePolicy(exp);

    const newSession: LabSession = {
      id: `ls-assign-${Date.now()}`,
      schemeId: resolvedScheme.scheme.id,
      title: `Exp ${exp.experimentNumber}: ${exp.title}`,
      subjectId: exp.subjectId,
      subjectName: sub?.name || exp.subjectCode,
      subjectCode: exp.subjectCode,
      semesterNumber: sem,
      department: targetDept,
      batch: targetBatch,
      experimentId: exp.id,
      experimentName: exp.title,
      programmingLanguage: exp.programmingLanguage,
      teacherId: req.user!.id,
      teacherName: req.user!.name,
      startDate: today,
      startTime: startTime || '09:00',
      endTime: endTime || '12:00',
      instructions:
        instructions ||
        `Assigned under ${resolvedScheme.scheme.name}. Execute within 7 attempts during your lab slot for full 10 Conduction marks.`,
      isCopyPasteRestricted:
        typeof isCopyPasteRestricted === 'boolean'
          ? isCopyPasteRestricted
          : resolvedScheme.deductionPolicy.restrictCopyPaste,
      evaluationActivityType: evaluationActivityType === 'viva' ? 'viva' : 'quiz',
      status: launchImmediately ? 'ongoing' : 'scheduled',
      durationMinutes: Number(durationMinutes || 120),
      startedAt: launchImmediately ? nowIso : undefined,
      createdAt: nowIso,
      isMakeup: false,
      allowedStudentIds: assignScope === 'individual' ? allowedStudentIds : undefined,
    };

    upsertLabSession(newSession);

    const targetStudents = getAllUsersSanitized().filter((u) => {
      if (u.role !== 'student') return false;
      if (assignScope === 'individual') {
        return Boolean(allowedStudentIds?.includes(u.id));
      }
      const matchesSem = (u.semester || u.currentSemester || 5) === sem;
      const matchesBatch = (u.batch || 'Batch A') === targetBatch;
      const matchesDept = !department || department === 'All Branches' || !u.department || u.department === department;
      return matchesSem && matchesBatch && matchesDept;
    });

    const createdEvals: ExperimentEvaluationRecord[] = [];
    for (const st of targetStudents) {
      const ev = ensureEvaluationRecord(st, exp, newSession.id, today);
      createdEvals.push(ev);
      upsertStudentNotification({
        id: `snot-assign-${Date.now()}-${st.id.slice(-4)}`,
        studentId: st.id,
        title: `Lab Work Assigned: ${exp.title}`,
        description: `${req.user!.name} assigned ${exp.subjectCode} Exp #${exp.experimentNumber} (${today} ${newSession.startTime}–${newSession.endTime})${assignScope === 'individual' ? ' directly to your USN' : ` to Sem ${sem} · ${targetDept} · ${targetBatch}`}.`,
        category: 'assignment',
        subCategory: 'new_assignment',
        timestamp: 'Just now',
        isRead: false,
        priority: 'important',
        assignmentName: exp.title,
      });
    }

    addSystemActivity(
      req.user!,
      'Assigned Lab Work',
      `${exp.subjectCode} Exp #${exp.experimentNumber} -> ${assignScope === 'individual' ? `${targetStudents.length} selected student(s)` : `Sem ${sem} · ${targetDept} · ${targetBatch}`}`,
      'success'
    );

    res.status(201).json({
      session: newSession,
      assignedCount: targetStudents.length,
      evaluations: createdEvals,
    });
  });

  app.post('/api/reports/send-email', requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const { recipientEmail, subject, summaryText } = req.body as {
      recipientEmail?: string;
      subject?: string;
      summaryText?: string;
    };
    const to = (recipientEmail || req.user!.email || '').trim();
    if (!to || !to.includes('@')) {
      res.status(400).json({ error: 'Valid recipient email address is required.' });
      return;
    }
    addSystemActivity(
      req.user!,
      'Prepared Email Student Report',
      `Report "${subject || 'SmartLab Student Report'}" prepared for ${to} (${(summaryText || '').length} chars)`,
      'info'
    );
    // Outbound SMTP is not configured in preview sandbox; return structured mailto handoff so client opens user's mail client cleanly
    res.json({
      sent: false,
      fallbackMailto: true,
      recipientEmail: to,
      message: `Report prepared for ${to}. Opening your email client with the formatted report.`,
    });
  });

  // --- Vite / Static Frontend Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartLab server listening on http://0.0.0.0:${PORT}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start SmartLab server:', err);
  process.exit(1);
});
