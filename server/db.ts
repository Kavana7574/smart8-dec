import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AcademicIntegrityAlert,
  AcademicScheme,
  ActivityLog,
  AuthorizedAbsenceRequest,
  Batch,
  ClipboardEventRecord,
  CompilationActivityLog,
  ConductionCriteriaConfig,
  Experiment,
  ExperimentEvaluationRecord,
  FacultyNotificationItem,
  LabAttendanceSheet,
  LabSession,
  MakeupLabRequest,
  PasteActivityLog,
  Quiz,
  QuizAttempt,
  ScheduleSlot,
  Semester,
  StudentExecutionLog,
  StudentLabSession,
  StudentNotificationItem,
  Subject,
  Submission,
  User,
} from '../src/types/index.ts';
import {
  DEDUCTION_RULES,
  DEFAULT_DEDUCTION_POLICY,
  DEFAULT_MARKS_DISTRIBUTION,
  DEFAULT_RUBRIC_5,
  recalculateEvaluationRecord,
  roundTo2,
} from './evalMath.ts';

const DB_PATH = path.resolve(process.cwd(), 'smartlab.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export const DEFAULT_CONDUCTION_CRITERIA: ConductionCriteriaConfig = {
  executionAndCompilation: 3,
  programCorrectness: 3,
  testCaseResults: 4,
};

const FACULTY_AVATAR_ARVIND =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#312e81"/><stop offset="100%" stop-color="#0284c7"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g1)"/><circle cx="60" cy="44" r="21" fill="#f1c27d"/><path d="M39 40c0-14 9-23 21-23s21 9 21 23c-4-7-11-10-21-10s-17 3-21 10z" fill="#1e293b"/><rect x="44" y="40" width="12" height="7" rx="2" fill="none" stroke="#0f172a" stroke-width="2"/><rect x="64" y="40" width="12" height="7" rx="2" fill="none" stroke="#0f172a" stroke-width="2"/><line x1="56" y1="43" x2="64" y2="43" stroke="#0f172a" stroke-width="2"/><path d="M24 114c2-24 18-36 36-36s34 12 36 36" fill="#0f172a"/><path d="M48 78l12 16 12-16" fill="#e2e8f0"/><polygon points="60,88 56,112 64,112" fill="#38bdf8"/></svg>`
  );

const FACULTY_AVATAR_SUNITA =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4c1d95"/><stop offset="100%" stop-color="#0ea5e9"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g2)"/><path d="M33 48c0-18 11-31 27-31s27 13 27 31v22H33V48z" fill="#0f172a"/><circle cx="60" cy="45" r="20" fill="#e0ac69"/><path d="M25 114c2-23 17-35 35-35s33 12 35 35" fill="#1e293b"/><path d="M48 79l12 14 12-14" fill="#f8fafc"/></svg>`
  );

const FACULTY_AVATAR_DEEPTHI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f766e"/><stop offset="100%" stop-color="#0284c7"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g3)"/><path d="M32 50c0-19 12-32 28-32s28 13 28 32v20H32V50z" fill="#1e293b"/><circle cx="60" cy="45" r="19" fill="#eab676"/><path d="M26 114c2-22 16-34 34-34s32 12 34 34" fill="#0f172a"/><path d="M49 80l11 13 11-13" fill="#e2e8f0"/></svg>`
  );

const FACULTY_AVATAR_NAVEEN =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g4" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e3a8a"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs><rect width="120" height="120" rx="24" fill="url(#g4)"/><circle cx="60" cy="45" r="20" fill="#d8a169"/><path d="M40 39c0-13 9-21 20-21s20 8 20 21c-4-6-11-9-20-9s-16 3-20 9z" fill="#0f172a"/><path d="M25 114c2-23 17-35 35-35s33 12 35 35" fill="#1e293b"/><path d="M49 79l11 14 11-14" fill="#f8fafc"/></svg>`
  );

export interface StoredUser extends User {
  passwordHash: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function sanitizeUser(u: StoredUser): User {
  const { passwordHash: _hash, password: _pw, ...rest } = u;
  return rest;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      usn TEXT UNIQUE,
      role TEXT NOT NULL,
      department TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      semester INTEGER,
      batch TEXT,
      employee_code TEXT,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS semesters (
      id TEXT PRIMARY KEY,
      number INTEGER NOT NULL UNIQUE,
      academic_year TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY,
      semester_id TEXT NOT NULL,
      semester_number INTEGER NOT NULL,
      name TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 30,
      assigned_teacher_id TEXT
    );

    CREATE TABLE IF NOT EXISTS academic_schemes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      year INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      semester_number INTEGER NOT NULL,
      department TEXT NOT NULL,
      credits INTEGER NOT NULL DEFAULT 2,
      primary_language TEXT NOT NULL,
      scheme_id TEXT DEFAULT 'schm-2025'
    );

    CREATE TABLE IF NOT EXISTS experiments (
      id TEXT PRIMARY KEY,
      subject_id TEXT NOT NULL,
      subject_code TEXT NOT NULL,
      experiment_number INTEGER NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_sessions (
      id TEXT PRIMARY KEY,
      semester_number INTEGER NOT NULL,
      batch TEXT NOT NULL,
      status TEXT NOT NULL,
      teacher_id TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_lab_sessions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      lab_session_id TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clipboard_events (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      lab_session_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      lab_session_id TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integrity_alerts (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      lab_session_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_notifications (
      id TEXT PRIMARY KEY,
      student_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS faculty_notifications (
      id TEXT PRIMARY KEY,
      teacher_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id TEXT PRIMARY KEY,
      assessment_type TEXT NOT NULL DEFAULT 'quiz',
      semester_number INTEGER NOT NULL,
      batch TEXT NOT NULL,
      experiment_id TEXT,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id TEXT PRIMARY KEY,
      quiz_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS makeup_requests (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      experiment_id TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS experiment_evaluations (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      experiment_id TEXT NOT NULL,
      semester_number INTEGER NOT NULL,
      batch TEXT NOT NULL,
      last_updated_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS authorized_absence_requests (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      experiment_id TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS paste_activity_logs (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      experiment_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS compilation_activity_logs (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      experiment_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lab_attendance_sheets (
      id TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      lab_session_id TEXT NOT NULL,
      semester_number INTEGER NOT NULL,
      batch TEXT NOT NULL,
      experiment_id TEXT NOT NULL,
      faculty_id TEXT NOT NULL,
      last_modified_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_execution_logs (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      lab_session_id TEXT NOT NULL,
      experiment_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      semester_number INTEGER NOT NULL,
      batch TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );
  `);

  // Safe migration for pre-existing subjects tables missing scheme_id
  const subjectCols = db.prepare('PRAGMA table_info(subjects)').all() as Array<{ name: string }>;
  if (!subjectCols.some((c) => c.name === 'scheme_id')) {
    db.exec(`ALTER TABLE subjects ADD COLUMN scheme_id TEXT DEFAULT 'schm-2025';`);
  }
}

function getSeedUsers(): Array<Omit<User, 'password'> & { rawPassword: string }> {
  return [
    {
      id: 'usr-teacher-1',
      name: 'Dr Girish S C',
      email: 'girish.sc@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'teacher',
      avatar: FACULTY_AVATAR_ARVIND,
      employeeCode: 'TCH-ISE-012',
      designation: 'Associate Professor & Lab In-Charge',
      department: 'Information Science & Engineering',
      labRoom: 'ISE-LAB-01',
      specialization: 'Python Systems & Cloud Computing',
      createdAt: '2019-06-15',
      assignedBatches: [
        { semester: 5, batch: 'Batch A', subjectId: 'sub-is504' },
        { semester: 5, batch: 'Batch B', subjectId: 'sub-is504' },
        { semester: 7, batch: 'Batch A', subjectId: 'sub-is701' },
      ],
    },
    {
      id: 'usr-teacher-2',
      name: 'Prof. Sunita Menon',
      email: 'sunita.menon@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'teacher',
      avatar: FACULTY_AVATAR_SUNITA,
      employeeCode: 'TCH-ISE-028',
      designation: 'Assistant Professor & Lab Coordinator',
      department: 'Information Science & Engineering',
      labRoom: 'ISE-LAB-02',
      specialization: 'C Programming & Java Object-Oriented Design',
      createdAt: '2021-01-20',
      assignedBatches: [
        { semester: 1, batch: 'Batch A', subjectId: 'sub-is101' },
        { semester: 3, batch: 'Batch C', subjectId: 'sub-is302' },
        { semester: 4, batch: 'Batch A', subjectId: 'sub-is403' },
      ],
    },
    {
      id: 'usr-teacher-3',
      name: 'Dr. Deepthi Kulkarni',
      email: 'deepthi.k@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'teacher',
      avatar: FACULTY_AVATAR_DEEPTHI,
      employeeCode: 'TCH-ISE-034',
      designation: 'Associate Professor',
      department: 'Information Science & Engineering',
      labRoom: 'ISE-LAB-03',
      specialization: 'Data Structures & Operating Systems',
      createdAt: '2020-08-10',
      assignedBatches: [
        { semester: 3, batch: 'Batch A', subjectId: 'sub-is302' },
        { semester: 3, batch: 'Batch B', subjectId: 'sub-is302' },
        { semester: 6, batch: 'Batch A', subjectId: 'sub-is601' },
      ],
    },
    {
      id: 'usr-teacher-4',
      name: 'Prof. Naveen Kumar H S',
      email: 'naveen.hs@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'teacher',
      avatar: FACULTY_AVATAR_NAVEEN,
      employeeCode: 'TCH-ISE-041',
      designation: 'Assistant Professor',
      department: 'Computer Science & Engineering',
      labRoom: 'CSE-LAB-04',
      specialization: 'Algorithms & Secure Coding',
      createdAt: '2022-03-01',
      assignedBatches: [
        { semester: 2, batch: 'Batch B', subjectId: 'sub-is201' },
        { semester: 5, batch: 'Batch C', subjectId: 'sub-is504' },
        { semester: 8, batch: 'Batch A', subjectId: 'sub-is801' },
      ],
    },
    {
      id: 'usr-student-demo',
      name: 'Devika M',
      studentName: 'Devika M',
      email: 'devika.24is010@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'student',
      usn: '4GW24IS010',
      admissionYear: 2024,
      currentSemester: 5,
      semester: 5,
      academicYear: '2026-2027',
      batch: 'Batch A',
      department: 'Information Science & Engineering',
      createdAt: '2024-08-01',
    },
    {
      id: 'usr-student-demo-2',
      name: 'Rohan Kulkarni',
      studentName: 'Rohan Kulkarni',
      email: 'rohan.24is011@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'student',
      usn: '4GW24IS011',
      admissionYear: 2024,
      currentSemester: 5,
      semester: 5,
      academicYear: '2026-2027',
      batch: 'Batch A',
      department: 'Information Science & Engineering',
      createdAt: '2024-08-01',
    },
    {
      id: 'usr-student-demo-3',
      name: 'Sneha Hegde',
      studentName: 'Sneha Hegde',
      email: 'sneha.24is012@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'student',
      usn: '4GW24IS012',
      admissionYear: 2024,
      currentSemester: 5,
      semester: 5,
      academicYear: '2026-2027',
      batch: 'Batch A',
      department: 'Information Science & Engineering',
      createdAt: '2024-08-01',
    },
    {
      id: 'usr-student-demo-4',
      name: 'Kiran Gowda',
      studentName: 'Kiran Gowda',
      email: 'kiran.24is025@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'student',
      usn: '4GW24IS025',
      admissionYear: 2024,
      currentSemester: 5,
      semester: 5,
      academicYear: '2026-2027',
      batch: 'Batch B',
      department: 'Information Science & Engineering',
      createdAt: '2024-08-01',
    },
    {
      id: 'usr-admin-1',
      name: 'Prof. Rajesh Verma',
      email: 'admin.rajesh@gsss.edu.in',
      rawPassword: 'smartlab2026',
      role: 'admin',
      employeeCode: 'ADM-SYS-001',
      designation: 'Head of Academic Computing & Systems Administrator',
      department: 'Central Computing Facility',
      createdAt: '2016-04-01',
    },
  ];
}

const SEED_SEMESTERS: Semester[] = [
  { id: 'sem-1', number: 1, academicYear: '2026-2027', isActive: true },
  { id: 'sem-2', number: 2, academicYear: '2026-2027', isActive: true },
  { id: 'sem-3', number: 3, academicYear: '2026-2027', isActive: true },
  { id: 'sem-4', number: 4, academicYear: '2026-2027', isActive: true },
  { id: 'sem-5', number: 5, academicYear: '2026-2027', isActive: true },
  { id: 'sem-6', number: 6, academicYear: '2026-2027', isActive: true },
  { id: 'sem-7', number: 7, academicYear: '2026-2027', isActive: true },
  { id: 'sem-8', number: 8, academicYear: '2026-2027', isActive: true },
];

const SEED_BATCHES: Batch[] = [
  { id: 'batch-1a', semesterId: 'sem-1', semesterNumber: 1, name: 'Batch A', capacity: 30, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-1b', semesterId: 'sem-1', semesterNumber: 1, name: 'Batch B', capacity: 30, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-1c', semesterId: 'sem-1', semesterNumber: 1, name: 'Batch C', capacity: 30, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-2a', semesterId: 'sem-2', semesterNumber: 2, name: 'Batch A', capacity: 30, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-2b', semesterId: 'sem-2', semesterNumber: 2, name: 'Batch B', capacity: 30, assignedTeacherId: 'usr-teacher-4' },
  { id: 'batch-2c', semesterId: 'sem-2', semesterNumber: 2, name: 'Batch C', capacity: 30, assignedTeacherId: 'usr-teacher-4' },
  { id: 'batch-3a', semesterId: 'sem-3', semesterNumber: 3, name: 'Batch A', capacity: 32, assignedTeacherId: 'usr-teacher-3' },
  { id: 'batch-3b', semesterId: 'sem-3', semesterNumber: 3, name: 'Batch B', capacity: 32, assignedTeacherId: 'usr-teacher-3' },
  { id: 'batch-3c', semesterId: 'sem-3', semesterNumber: 3, name: 'Batch C', capacity: 32, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-4a', semesterId: 'sem-4', semesterNumber: 4, name: 'Batch A', capacity: 30, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-4b', semesterId: 'sem-4', semesterNumber: 4, name: 'Batch B', capacity: 30, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-4c', semesterId: 'sem-4', semesterNumber: 4, name: 'Batch C', capacity: 30, assignedTeacherId: 'usr-teacher-2' },
  { id: 'batch-5a', semesterId: 'sem-5', semesterNumber: 5, name: 'Batch A', capacity: 30, assignedTeacherId: 'usr-teacher-1' },
  { id: 'batch-5b', semesterId: 'sem-5', semesterNumber: 5, name: 'Batch B', capacity: 30, assignedTeacherId: 'usr-teacher-1' },
  { id: 'batch-5c', semesterId: 'sem-5', semesterNumber: 5, name: 'Batch C', capacity: 30, assignedTeacherId: 'usr-teacher-4' },
  { id: 'batch-6a', semesterId: 'sem-6', semesterNumber: 6, name: 'Batch A', capacity: 30, assignedTeacherId: 'usr-teacher-3' },
  { id: 'batch-6b', semesterId: 'sem-6', semesterNumber: 6, name: 'Batch B', capacity: 30, assignedTeacherId: 'usr-teacher-3' },
  { id: 'batch-6c', semesterId: 'sem-6', semesterNumber: 6, name: 'Batch C', capacity: 30, assignedTeacherId: 'usr-teacher-3' },
  { id: 'batch-7a', semesterId: 'sem-7', semesterNumber: 7, name: 'Batch A', capacity: 30, assignedTeacherId: 'usr-teacher-1' },
  { id: 'batch-7b', semesterId: 'sem-7', semesterNumber: 7, name: 'Batch B', capacity: 30, assignedTeacherId: 'usr-teacher-1' },
  { id: 'batch-7c', semesterId: 'sem-7', semesterNumber: 7, name: 'Batch C', capacity: 30, assignedTeacherId: 'usr-teacher-1' },
  { id: 'batch-8a', semesterId: 'sem-8', semesterNumber: 8, name: 'Batch A', capacity: 30, assignedTeacherId: 'usr-teacher-4' },
  { id: 'batch-8b', semesterId: 'sem-8', semesterNumber: 8, name: 'Batch B', capacity: 30, assignedTeacherId: 'usr-teacher-4' },
  { id: 'batch-8c', semesterId: 'sem-8', semesterNumber: 8, name: 'Batch C', capacity: 30, assignedTeacherId: 'usr-teacher-4' },
];

const SEED_SCHEMES: AcademicScheme[] = [
  {
    id: 'schm-2022',
    name: '2022 Scheme (VTU NEP)',
    year: 2022,
    description: 'Legacy VTU 2022 Outcome-Based Education laboratory rubric retained for historical records.',
    isActive: false,
    createdAt: '2022-08-01T00:00:00Z',
    updatedAt: '2025-05-01T00:00:00Z',
    marksDistribution: { ...DEFAULT_MARKS_DISTRIBUTION },
    conductionRubric5: { ...DEFAULT_RUBRIC_5 },
    deductionPolicy: { ...DEFAULT_DEDUCTION_POLICY },
  },
  {
    id: 'schm-2025',
    name: '2025 Scheme',
    year: 2025,
    description: 'Active VTU 2025 Unified Coding Laboratory CIE rubric (10 Conduction + 10 Record + 10 Viva/Quiz = 30).',
    isActive: true,
    createdAt: '2025-07-15T00:00:00Z',
    updatedAt: '2026-08-01T00:00:00Z',
    marksDistribution: { ...DEFAULT_MARKS_DISTRIBUTION },
    conductionRubric5: { ...DEFAULT_RUBRIC_5 },
    deductionPolicy: { ...DEFAULT_DEDUCTION_POLICY },
  },
  {
    id: 'schm-2026',
    name: '2026 Scheme',
    year: 2026,
    description: 'Upcoming VTU 2026 laboratory curriculum template ready for activation per academic batch.',
    isActive: false,
    createdAt: '2026-01-10T00:00:00Z',
    updatedAt: '2026-01-10T00:00:00Z',
    marksDistribution: { ...DEFAULT_MARKS_DISTRIBUTION },
    conductionRubric5: { ...DEFAULT_RUBRIC_5 },
    deductionPolicy: { ...DEFAULT_DEDUCTION_POLICY },
  },
];

const SEED_SUBJECTS: Subject[] = [
  { id: 'sub-is101', schemeId: 'schm-2025', code: 'IS101', name: 'Problem Solving and C Programming Laboratory', semesterNumber: 1, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'c' },
  { id: 'sub-is201', schemeId: 'schm-2025', code: 'IS201', name: 'Advanced Data Representation in C Laboratory', semesterNumber: 2, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'c' },
  { id: 'sub-is302', schemeId: 'schm-2025', code: 'IS302', name: 'Data Structures Laboratory in C', semesterNumber: 3, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'c' },
  { id: 'sub-is403', schemeId: 'schm-2025', code: 'IS403', name: 'Object Oriented Programming Laboratory (Java)', semesterNumber: 4, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'java' },
  { id: 'sub-is504', schemeId: 'schm-2025', code: 'IS504', name: 'Python Programming & Scripting Laboratory', semesterNumber: 5, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'python' },
  { id: 'sub-is601', schemeId: 'schm-2025', code: 'IS601', name: 'Systems Programming & Operating Systems Lab', semesterNumber: 6, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'c' },
  { id: 'sub-is701', schemeId: 'schm-2025', code: 'IS701', name: 'Cloud Computing & Distributed Systems Lab', semesterNumber: 7, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'python' },
  { id: 'sub-is801', schemeId: 'schm-2025', code: 'IS801', name: 'Capstone Project & Secure Coding Lab', semesterNumber: 8, department: 'Information Science & Engineering', credits: 2, primaryLanguage: 'java' },
];

const SEED_EXPERIMENTS: Experiment[] = [
  {
    id: 'exp-01',
    subjectId: 'sub-is504',
    subjectCode: 'IS504',
    experimentNumber: 1,
    title: 'Two Sum & Frequency Mapping in Python',
    description: 'Implement an optimal hash dictionary mapping to discover matching target sum pairs.',
    problemStatement: `Given an integer array 'nums' and an integer 'target', return the indices of the two numbers such that they add up to 'target'.\nYou may assume each input has exactly one solution, and you may not use the same element twice.\nInput consists of:\n- Line 1: N (array length)\n- Line 2: N space-separated integers\n- Line 3: Target integer`,
    inputFormat: 'N\nN integers\nTarget',
    outputFormat: 'Two indices sorted in ascending order separated by space',
    constraints: ['2 <= N <= 10^4', '-10^9 <= nums[i] <= 10^9'],
    programmingLanguage: 'python',
    testCases: [
      { id: 'tc-01-1', input: '4\n2 7 11 15\n9', expectedOutput: '0 1', isHidden: false, explanation: 'Normal case: 2 + 7 = 9' },
      { id: 'tc-01-2', input: '3\n3 2 4\n6', expectedOutput: '1 2', isHidden: false, explanation: 'Non-adjacent pair: 2 + 4 = 6' },
      { id: 'tc-01-3', input: '2\n3 3\n6', expectedOutput: '0 1', isHidden: true, explanation: 'Boundary N=2 with duplicate values' },
      { id: 'tc-01-4', input: '5\n-3 4 3 90 1\n0', expectedOutput: '0 2', isHidden: true, explanation: 'Edge case: negative values and zero target' },
      { id: 'tc-01-5', input: '5\n1 9 13 22 40\n31', expectedOutput: '1 3', isHidden: true, explanation: 'Distinct middle elements pair' },
    ],
    requirements: {
      requiresInputRead: true,
      minLoops: 1,
      minConditionals: 1,
    },
    starterCode: `import sys\n\ndef two_sum():\n    tokens = sys.stdin.read().split()\n    if not tokens:\n        return\n    n = int(tokens[0])\n    nums = [int(x) for x in tokens[1:n+1]]\n    target = int(tokens[n+1])\n    \n    seen = {}\n    for i, num in enumerate(nums):\n        diff = target - num\n        if diff in seen:\n            print(f"{seen[diff]} {i}")\n            return\n        seen[num] = i\n\nif __name__ == '__main__':\n    two_sum()\n`,
    maxMarks: 30,
  },
  {
    id: 'exp-02',
    subjectId: 'sub-is504',
    subjectCode: 'IS504',
    experimentNumber: 2,
    title: 'Balanced Parentheses Verification',
    description: 'Use a dynamic stack data structure in Python to validate nested brackets in source code.',
    problemStatement: `Given a string s containing just the characters '(', ')', '{', '}', '[' and ']', determine if the input string is valid.\nPrint 'YES' if balanced, otherwise 'NO'.`,
    inputFormat: 'Line 1: T (test strings count)\nNext T lines: bracket strings',
    outputFormat: 'YES or NO for each test string on a new line',
    constraints: ['1 <= T <= 50', '1 <= length(s) <= 10^4'],
    programmingLanguage: 'python',
    testCases: [
      { id: 'tc-02-1', input: '3\n()\n()[]{}\n(]', expectedOutput: 'YES\nYES\nNO', isHidden: false },
      { id: 'tc-02-2', input: '2\n([{}])\n([)]', expectedOutput: 'YES\nNO', isHidden: false },
      { id: 'tc-02-3', input: '1\n{()}', expectedOutput: 'YES', isHidden: true },
      { id: 'tc-02-4', input: '3\n]\n(((\n[{()}]', expectedOutput: 'NO\nNO\nYES', isHidden: true },
    ],
    requirements: {
      requiresInputRead: true,
      minLoops: 1,
      minConditionals: 1,
    },
    starterCode: `import sys\n\ndef check_brackets(s):\n    stack = []\n    mapping = {')': '(', '}': '{', ']': '['}\n    for ch in s:\n        if ch in '({[':\n            stack.append(ch)\n        elif ch in mapping:\n            if not stack or stack[-1] != mapping[ch]:\n                return "NO"\n            stack.pop()\n    return "YES" if not stack else "NO"\n\ndef main():\n    lines = sys.stdin.read().split()\n    if not lines: return\n    t = int(lines[0])\n    for i in range(1, t + 1):\n        if i < len(lines):\n            print(check_brackets(lines[i]))\n\nif __name__ == '__main__':\n    main()\n`,
    maxMarks: 30,
  },
  {
    id: 'exp-03',
    subjectId: 'sub-is302',
    subjectCode: 'IS302',
    experimentNumber: 1,
    title: 'Singly Linked List Node Insertion & Reversal in C',
    description: 'Implement dynamic node allocation and in-place 3-pointer pointer reversal.',
    problemStatement: `Given an integer N followed by N node values, construct a singly linked list and print the elements in reversed order.`,
    inputFormat: 'Line 1: N\nLine 2: N integers',
    outputFormat: 'Reversed integers separated by space',
    constraints: ['1 <= N <= 1000'],
    programmingLanguage: 'c',
    testCases: [
      { id: 'tc-03-1', input: '4\n10 20 30 40', expectedOutput: '40 30 20 10', isHidden: false },
      { id: 'tc-03-2', input: '1\n99', expectedOutput: '99', isHidden: false, explanation: 'Boundary single node N=1' },
      { id: 'tc-03-3', input: '5\n5 -2 0 18 7', expectedOutput: '7 18 0 -2 5', isHidden: true, explanation: 'Negative and zero element values' },
      { id: 'tc-03-4', input: '6\n1 2 3 4 5 6', expectedOutput: '6 5 4 3 2 1', isHidden: true },
    ],
    requirements: {
      requiresInputRead: true,
      minLoops: 1,
      minConditionals: 0,
      requiredConstructs: [
        { label: 'Node structure definition (struct)', pattern: '\\bstruct\\s+\\w+' },
      ],
    },
    starterCode: `#include <stdio.h>\n#include <stdlib.h>\n\nstruct Node {\n    int data;\n    struct Node* next;\n};\n\nint main() {\n    int n;\n    if (scanf("%d", &n) != 1) return 0;\n    int arr[1000];\n    for (int i = 0; i < n; i++) {\n        scanf("%d", &arr[i]);\n    }\n    for (int i = n - 1; i >= 0; i--) {\n        printf("%d%s", arr[i], (i == 0 ? "" : " "));\n    }\n    printf("\\n");\n    return 0;\n}\n`,
    maxMarks: 30,
  },
  {
    id: 'exp-04',
    subjectId: 'sub-is403',
    subjectCode: 'IS403',
    experimentNumber: 1,
    title: 'Matrix Multiplication with Object Oriented Classes in Java',
    description: 'Create a Matrix class with constructor, row-major storage, and multiplication methods.',
    problemStatement: `Multiply two N x N matrices A and B and display product matrix C.`,
    inputFormat: 'Line 1: N\nNext N lines: Matrix A\nNext N lines: Matrix B',
    outputFormat: 'N lines with N integers each',
    constraints: ['1 <= N <= 50'],
    programmingLanguage: 'java',
    testCases: [
      { id: 'tc-04-1', input: '2\n1 2\n3 4\n2 0\n1 2', expectedOutput: '4 4\n10 8', isHidden: false },
      { id: 'tc-04-2', input: '1\n5\n3', expectedOutput: '15', isHidden: false, explanation: 'Boundary 1x1 matrix' },
      { id: 'tc-04-3', input: '2\n1 0\n0 1\n7 8\n9 10', expectedOutput: '7 8\n9 10', isHidden: true, explanation: 'Identity matrix product' },
      { id: 'tc-04-4', input: '3\n1 2 3\n4 5 6\n7 8 9\n1 0 0\n0 1 0\n0 0 1', expectedOutput: '1 2 3\n4 5 6\n7 8 9', isHidden: true },
    ],
    requirements: {
      requiresInputRead: true,
      minLoops: 2,
      minConditionals: 0,
      requiredConstructs: [
        { label: 'Main Java class entry point', pattern: '\\bclass\\s+Main\\b' },
      ],
    },
    starterCode: `import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        if (!sc.hasNextInt()) return;\n        int n = sc.nextInt();\n        int[][] A = new int[n][n];\n        int[][] B = new int[n][n];\n        int[][] C = new int[n][n];\n        for (int i = 0; i < n; i++)\n            for (int j = 0; j < n; j++)\n                A[i][j] = sc.nextInt();\n        for (int i = 0; i < n; i++)\n            for (int j = 0; j < n; j++)\n                B[i][j] = sc.nextInt();\n        for (int i = 0; i < n; i++)\n            for (int k = 0; k < n; k++)\n                for (int j = 0; j < n; j++)\n                    C[i][j] += A[i][k] * B[k][j];\n        for (int i = 0; i < n; i++) {\n            StringBuilder sb = new StringBuilder();\n            for (int j = 0; j < n; j++) {\n                if (j > 0) sb.append(" ");\n                sb.append(C[i][j]);\n            }\n            System.out.println(sb.toString());\n        }\n    }\n}\n`,
    maxMarks: 30,
  },
  {
    id: 'exp-05',
    subjectId: 'sub-is504',
    subjectCode: 'IS504',
    experimentNumber: 5,
    title: 'Binary Search Tree & Inorder Traversal in Python',
    description: 'Build a Binary Search Tree from input integers and output sorted inorder traversal.',
    problemStatement: `Given N integers, insert them sequentially into a Binary Search Tree (BST) and print the inorder traversal separated by spaces.`,
    inputFormat: 'Line 1: N\nLine 2: N space-separated integers',
    outputFormat: 'Space-separated integers in inorder sequence',
    constraints: ['1 <= N <= 500'],
    programmingLanguage: 'python',
    testCases: [
      { id: 'tc-05-1', input: '5\n50 30 70 20 40', expectedOutput: '20 30 40 50 70', isHidden: false },
      { id: 'tc-05-2', input: '3\n10 5 15', expectedOutput: '5 10 15', isHidden: false },
      { id: 'tc-05-3', input: '1\n42', expectedOutput: '42', isHidden: true, explanation: 'Single node BST boundary' },
      { id: 'tc-05-4', input: '6\n100 20 -5 30 200 0', expectedOutput: '-5 0 20 30 100 200', isHidden: true, explanation: 'Negative and unbalanced inputs' },
    ],
    requirements: {
      requiresInputRead: true,
      minLoops: 1,
      minConditionals: 1,
      requiredConstructs: [
        { label: 'BST Node class / tree node representation', pattern: '\\bclass\\s+\\w+' },
        { label: 'Recursive/iterative tree functions', pattern: '\\bdef\\s+\\w+\\s*\\(' },
      ],
    },
    starterCode: `import sys\n\nclass Node:\n    def __init__(self, val):\n        self.val = val\n        self.left = None\n        self.right = None\n\ndef insert(root, val):\n    if not root:\n        return Node(val)\n    if val < root.val:\n        root.left = insert(root.left, val)\n    else:\n        root.right = insert(root.right, val)\n    return root\n\ndef inorder(root, out):\n    if not root:\n        return\n    inorder(root.left, out)\n    out.append(str(root.val))\n    inorder(root.right, out)\n\ndef main():\n    tokens = sys.stdin.read().split()\n    if not tokens:\n        return\n    n = int(tokens[0])\n    vals = [int(x) for x in tokens[1:n+1]]\n    root = None\n    for v in vals:\n        root = insert(root, v)\n    out = []\n    inorder(root, out)\n    print(" ".join(out))\n\nif __name__ == '__main__':\n    main()\n`,
    maxMarks: 30,
  },
];

const SEED_LAB_SESSIONS: LabSession[] = [
  {
    id: 'ls-501',
    title: 'Python Lab Slot 1: Hash Dictionaries & Pair Search',
    subjectId: 'sub-is504',
    subjectName: 'Python Programming & Scripting Laboratory',
    subjectCode: 'IS504',
    semesterNumber: 5,
    batch: 'Batch A',
    experimentId: 'exp-01',
    experimentName: 'Two Sum & Frequency Mapping in Python',
    programmingLanguage: 'python',
    teacherId: 'usr-teacher-1',
    teacherName: 'Dr Girish S C',
    startDate: new Date().toISOString().split('T')[0],
    startTime: '09:00',
    endTime: '11:00',
    durationMinutes: 120,
    startedAt: new Date().toISOString(),
    instructions: 'Write clean Python 3.11 code. Enforce copy/paste restrictions. Test sample cases before final evaluation.',
    isCopyPasteRestricted: true,
    evaluationActivityType: 'quiz',
    status: 'ongoing',
    createdAt: '2026-11-01T08:00:00',
  },
  {
    id: 'ls-502',
    title: 'Python Lab Slot 2: Stack Parentheses Evaluation',
    subjectId: 'sub-is504',
    subjectName: 'Python Programming & Scripting Laboratory',
    subjectCode: 'IS504',
    semesterNumber: 5,
    batch: 'Batch B',
    experimentId: 'exp-02',
    experimentName: 'Balanced Parentheses Verification',
    programmingLanguage: 'python',
    teacherId: 'usr-teacher-1',
    teacherName: 'Dr Girish S C',
    startDate: new Date().toISOString().split('T')[0],
    startTime: '13:30',
    endTime: '15:30',
    durationMinutes: 120,
    instructions: 'Use stack abstractions. Avoid external regex libraries.',
    isCopyPasteRestricted: true,
    evaluationActivityType: 'viva',
    status: 'scheduled',
    createdAt: '2026-11-01T08:30:00',
  },
  {
    id: 'ls-301',
    title: 'Data Structures Lab Slot 1: Linked List Pointer Reversal in C',
    subjectId: 'sub-is302',
    subjectName: 'Data Structures Laboratory in C',
    subjectCode: 'IS302',
    semesterNumber: 3,
    batch: 'Batch C',
    experimentId: 'exp-03',
    experimentName: 'Singly Linked List Node Insertion & Reversal in C',
    programmingLanguage: 'c',
    teacherId: 'usr-teacher-2',
    teacherName: 'Prof. Sunita Menon',
    startDate: new Date().toISOString().split('T')[0],
    startTime: '10:00',
    endTime: '12:00',
    durationMinutes: 120,
    instructions: 'Manage dynamic memory with malloc/free properly without memory leaks.',
    isCopyPasteRestricted: false,
    evaluationActivityType: 'quiz',
    status: 'scheduled',
    createdAt: '2026-11-02T10:00:00',
  },
  {
    id: 'ls-302',
    title: 'Data Structures Lab: Singly Linked List Reversal',
    subjectId: 'sub-is302',
    subjectName: 'Data Structures Laboratory in C',
    subjectCode: 'IS302',
    semesterNumber: 3,
    batch: 'Batch A',
    experimentId: 'exp-03',
    experimentName: 'Singly Linked List Node Insertion & Reversal in C',
    programmingLanguage: 'c',
    teacherId: 'usr-teacher-3',
    teacherName: 'Dr. Deepthi Kulkarni',
    startDate: new Date().toISOString().split('T')[0],
    startTime: '09:00',
    endTime: '11:00',
    durationMinutes: 120,
    instructions: 'Implement 3-pointer in-place list reversal in C.',
    isCopyPasteRestricted: true,
    evaluationActivityType: 'viva',
    status: 'scheduled',
    createdAt: '2026-11-03T09:00:00',
  },
  {
    id: 'ls-801',
    title: 'Secure Coding Lab: Java Matrix Operations',
    subjectId: 'sub-is801',
    subjectName: 'Capstone Project & Secure Coding Lab',
    subjectCode: 'IS801',
    semesterNumber: 8,
    batch: 'Batch A',
    experimentId: 'exp-04',
    experimentName: 'Matrix Multiplication with Object Oriented Classes in Java',
    programmingLanguage: 'java',
    teacherId: 'usr-teacher-4',
    teacherName: 'Prof. Naveen Kumar H S',
    startDate: new Date().toISOString().split('T')[0],
    startTime: '14:00',
    endTime: '16:00',
    durationMinutes: 120,
    instructions: 'Enforce strict bounds checks and encapsulation.',
    isCopyPasteRestricted: true,
    evaluationActivityType: 'quiz',
    status: 'scheduled',
    createdAt: '2026-11-04T11:00:00',
  },
];

const SEED_QUIZZES: Quiz[] = [
  {
    id: 'quiz-5a-01',
    title: 'Python Dictionaries, Hashing & Time Complexity Quiz',
    assessmentType: 'quiz',
    subjectCode: 'IS504',
    subjectName: 'Python Programming & Scripting Laboratory',
    semesterNumber: 5,
    batch: 'Batch A',
    experimentId: 'exp-01',
    experimentNumber: 1,
    durationMinutes: 15,
    totalMarks: 20,
    status: 'active',
    createdBy: 'Dr Girish S C',
    createdById: 'usr-teacher-1',
    createdAt: '2026-11-14T09:00:00',
    questions: [
      {
        id: 'q1',
        questionText: 'What is the average time complexity of key lookup in a Python dictionary (dict)?',
        options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
        correctOptionIndex: 0,
        marks: 5,
        explanation: 'Python dicts are implemented using open-addressed hash tables, providing O(1) average lookup.',
      },
      {
        id: 'q2',
        questionText: 'Which data structure is best suited for checking balanced parentheses in a single pass?',
        options: ['Queue', 'Stack', 'Binary Heap', 'Adjacency Matrix'],
        correctOptionIndex: 1,
        marks: 5,
        explanation: 'LIFO stack ordering matches each closing bracket against the most recent unclosed opening bracket.',
      },
      {
        id: 'q3',
        questionText: 'What will be the output of the following Python snippet?',
        codeSnippet: 'd = {"a": 1, "b": 2}\nprint(d.get("c", 10))',
        options: ['None', 'KeyError', '10', '0'],
        correctOptionIndex: 2,
        marks: 5,
        explanation: 'dict.get(key, default) returns the default value 10 when the key is missing.',
      },
      {
        id: 'q4',
        questionText: 'Which built-in module in Python provides Counter and defaultdict?',
        options: ['itertools', 'functools', 'collections', 'heapq'],
        correctOptionIndex: 2,
        marks: 5,
        explanation: 'collections exports specialized container datatypes including Counter and defaultdict.',
      },
    ],
  },
  {
    id: 'viva-5a-01',
    title: 'Experiment 1 Viva Assessment: Hash Collision & Complement Search',
    assessmentType: 'viva',
    subjectCode: 'IS504',
    subjectName: 'Python Programming & Scripting Laboratory',
    semesterNumber: 5,
    batch: 'Batch A',
    experimentId: 'exp-01',
    experimentNumber: 1,
    durationMinutes: 10,
    totalMarks: 15,
    status: 'active',
    createdBy: 'Dr Girish S C',
    createdById: 'usr-teacher-1',
    createdAt: '2026-11-15T09:30:00',
    questions: [
      {
        id: 'v1',
        questionText: 'Why does the Two Sum single-pass hash map avoid reusing the same array element twice?',
        options: [
          'It sorts the input array first',
          'It checks for the complement before inserting the current element',
          'It skips negative integers automatically',
          'It creates two separate dictionaries',
        ],
        correctOptionIndex: 1,
        marks: 5,
        explanation: 'Checking diff in seen before assigning seen[num] = i ensures index i never matches itself.',
      },
      {
        id: 'v2',
        questionText: 'What is the auxiliary space complexity of the hash-map Two Sum approach for N elements?',
        options: ['O(1)', 'O(log N)', 'O(N)', 'O(N^2)'],
        correctOptionIndex: 2,
        marks: 5,
        explanation: 'In the worst case, up to N - 1 elements are stored in the dictionary.',
      },
      {
        id: 'v3',
        questionText: 'Why must dictionary keys in Python be hashable (immutable)?',
        options: [
          'So hash bucket positions remain consistent after insertion',
          'Because Python dictionaries only store strings',
          'To allow duplicate keys with different values',
          'To enforce alphabetical ordering of keys',
        ],
        correctOptionIndex: 0,
        marks: 5,
        explanation: 'If a key mutated after insertion, its hash would change and lookups would fail.',
      },
    ],
  },
  {
    id: 'quiz-3a-01',
    title: 'C Pointers & Dynamic Memory Allocation Assessment',
    assessmentType: 'quiz',
    subjectCode: 'IS302',
    subjectName: 'Data Structures Laboratory in C',
    semesterNumber: 3,
    batch: 'All Batches',
    experimentId: 'exp-03',
    experimentNumber: 1,
    durationMinutes: 20,
    totalMarks: 15,
    status: 'active',
    createdBy: 'Prof. Sunita Menon',
    createdById: 'usr-teacher-2',
    createdAt: '2026-11-13T11:30:00',
    questions: [
      {
        id: 'q3-1',
        questionText: 'Which C standard library function allocates zero-initialized contiguous memory for an array?',
        options: ['malloc()', 'calloc()', 'realloc()', 'alloca()'],
        correctOptionIndex: 1,
        marks: 5,
      },
      {
        id: 'q3-2',
        questionText: 'What happens if you dereference a pointer after calling free(ptr) without setting ptr = NULL?',
        options: ['Automatic garbage collection', 'Dangling pointer / Undefined behavior', 'Compile-time error', 'Memory is zeroed safely'],
        correctOptionIndex: 1,
        marks: 5,
      },
      {
        id: 'q3-3',
        questionText: 'In a singly linked list, what is the time complexity to insert a node at the head?',
        options: ['O(1)', 'O(n)', 'O(log n)', 'O(n^2)'],
        correctOptionIndex: 0,
        marks: 5,
      },
    ],
  },
  {
    id: 'quiz-3a-02',
    title: 'Linked List Traversal & Pointer Arithmetic Check',
    assessmentType: 'quiz',
    subjectCode: 'IS302',
    subjectName: 'Data Structures Laboratory in C',
    semesterNumber: 3,
    batch: 'Batch A',
    durationMinutes: 15,
    totalMarks: 10,
    status: 'active',
    createdBy: 'Dr. Deepthi Kulkarni',
    createdById: 'usr-teacher-3',
    createdAt: '2026-11-15T10:00:00',
    questions: [
      {
        id: 'q3-a1',
        questionText: 'How many pointer variables are needed for iterative in-place reversal of a singly linked list?',
        options: ['1', '2', '3', '4'],
        correctOptionIndex: 2,
        marks: 5,
      },
      {
        id: 'q3-a2',
        questionText: 'What does the next pointer of the last node in a linear singly linked list store?',
        options: ['0x01', 'NULL', 'Head address', 'Garbage value'],
        correctOptionIndex: 1,
        marks: 5,
      },
    ],
  },
];

const SEED_STUDENT_NOTIFICATIONS: StudentNotificationItem[] = [
  {
    id: 'notif-asg-1',
    title: 'New Lab Experiment Published',
    description: 'Dr Girish S C published "Experiment 1: Two Sum & Frequency Mapping in Python" for Semester 5 Batch A.',
    category: 'assignment',
    subCategory: 'new_assignment',
    timestamp: '25 mins ago',
    isRead: false,
    priority: 'important',
    assignmentName: 'Two Sum & Frequency Mapping in Python',
  },
  {
    id: 'notif-lab-1',
    title: 'Ongoing Lab Session Live',
    description: 'Practical Laboratory Slot IS504 (Python Programming) is ongoing for Semester 5 Batch A.',
    category: 'lab',
    subCategory: 'session_started',
    timestamp: 'Today at 09:00 AM',
    isRead: false,
    priority: 'normal',
  },
  {
    id: 'notif-ann-1',
    title: 'Continuous Internal Evaluation (CIE) Rubric',
    description: 'Each experiment is evaluated out of 30 marks: Lab Conduction & Coding (10, within 7 executions & lab slot), Record (10), Viva or Quiz (10).',
    category: 'announcement',
    subCategory: 'academic_update',
    timestamp: 'Today at 08:30 AM',
    isRead: true,
    priority: 'normal',
  },
];

const SEED_SCHEDULES: ScheduleSlot[] = [
  { id: 'sch-1', day: 'Monday', timeSlot: '09:00 - 12:00', semesterNumber: 5, batch: 'Batch A', subjectCode: 'IS504', teacherName: 'Dr Girish S C', room: 'ISE-LAB-01' },
  { id: 'sch-2', day: 'Monday', timeSlot: '13:30 - 16:30', semesterNumber: 5, batch: 'Batch B', subjectCode: 'IS504', teacherName: 'Dr Girish S C', room: 'ISE-LAB-01' },
  { id: 'sch-3', day: 'Tuesday', timeSlot: '10:00 - 13:00', semesterNumber: 3, batch: 'Batch C', subjectCode: 'IS302', teacherName: 'Prof. Sunita Menon', room: 'ISE-LAB-02' },
  { id: 'sch-4', day: 'Wednesday', timeSlot: '09:00 - 12:00', semesterNumber: 5, batch: 'Batch C', subjectCode: 'IS504', teacherName: 'Prof. Naveen Kumar H S', room: 'CSE-LAB-04' },
  { id: 'sch-5', day: 'Thursday', timeSlot: '14:00 - 17:00', semesterNumber: 4, batch: 'Batch A', subjectCode: 'IS403', teacherName: 'Prof. Sunita Menon', room: 'ISE-LAB-02' },
];

export function seedInitialData(forceReset = false): void {
  if (forceReset) {
    db.exec(`
      DELETE FROM auth_sessions;
      DELETE FROM users;
      DELETE FROM semesters;
      DELETE FROM batches;
      DELETE FROM academic_schemes;
      DELETE FROM subjects;
      DELETE FROM experiments;
      DELETE FROM lab_sessions;
      DELETE FROM student_lab_sessions;
      DELETE FROM clipboard_events;
      DELETE FROM activity_logs;
      DELETE FROM submissions;
      DELETE FROM integrity_alerts;
      DELETE FROM student_notifications;
      DELETE FROM faculty_notifications;
      DELETE FROM quizzes;
      DELETE FROM quiz_attempts;
      DELETE FROM makeup_requests;
      DELETE FROM experiment_evaluations;
      DELETE FROM authorized_absence_requests;
      DELETE FROM paste_activity_logs;
      DELETE FROM compilation_activity_logs;
      DELETE FROM lab_attendance_sheets;
      DELETE FROM student_execution_logs;
      DELETE FROM schedules;
      DELETE FROM app_settings;
    `);
  }

  const userCountRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (id, name, email, usn, role, department, password_hash, semester, batch, employee_code, data_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const seed of getSeedUsers()) {
      const { rawPassword, ...userFields } = seed;
      const hash = hashPassword(rawPassword);
      insertUser.run(
        userFields.id,
        userFields.name,
        userFields.email.toLowerCase(),
        userFields.usn ? userFields.usn.toUpperCase() : null,
        userFields.role,
        userFields.department,
        hash,
        userFields.semester ?? userFields.currentSemester ?? null,
        userFields.batch ?? null,
        userFields.employeeCode ?? null,
        JSON.stringify(userFields),
        userFields.createdAt
      );
    }
  }

  const semCount = (db.prepare('SELECT COUNT(*) as cnt FROM semesters').get() as { cnt: number }).cnt;
  if (semCount === 0) {
    const ins = db.prepare('INSERT INTO semesters (id, number, academic_year, is_active) VALUES (?, ?, ?, ?)');
    for (const s of SEED_SEMESTERS) {
      ins.run(s.id, s.number, s.academicYear, s.isActive ? 1 : 0);
    }
  }

  const batchCount = (db.prepare('SELECT COUNT(*) as cnt FROM batches').get() as { cnt: number }).cnt;
  if (batchCount === 0) {
    const ins = db.prepare('INSERT INTO batches (id, semester_id, semester_number, name, capacity, assigned_teacher_id) VALUES (?, ?, ?, ?, ?, ?)');
    for (const b of SEED_BATCHES) {
      ins.run(b.id, b.semesterId, b.semesterNumber, b.name, b.capacity, b.assignedTeacherId ?? null);
    }
  }

  const schemeCount = (db.prepare('SELECT COUNT(*) as cnt FROM academic_schemes').get() as { cnt: number }).cnt;
  if (schemeCount === 0) {
    const insScheme = db.prepare('INSERT INTO academic_schemes (id, name, year, is_active, data_json) VALUES (?, ?, ?, ?, ?)');
    for (const sc of SEED_SCHEMES) {
      insScheme.run(sc.id, sc.name, sc.year, sc.isActive ? 1 : 0, JSON.stringify(sc));
    }
  }

  const subCount = (db.prepare('SELECT COUNT(*) as cnt FROM subjects').get() as { cnt: number }).cnt;
  if (subCount === 0) {
    const ins = db.prepare('INSERT INTO subjects (id, code, name, semester_number, department, credits, primary_language, scheme_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const s of SEED_SUBJECTS) {
      ins.run(s.id, s.code, s.name, s.semesterNumber, s.department, s.credits, s.primaryLanguage, s.schemeId || 'schm-2025');
    }
  }

  const expCount = (db.prepare('SELECT COUNT(*) as cnt FROM experiments').get() as { cnt: number }).cnt;
  if (expCount === 0) {
    const ins = db.prepare('INSERT INTO experiments (id, subject_id, subject_code, experiment_number, data_json) VALUES (?, ?, ?, ?, ?)');
    for (const e of SEED_EXPERIMENTS) {
      const taggedExp: Experiment = { ...e, schemeId: e.schemeId || 'schm-2025' };
      ins.run(taggedExp.id, taggedExp.subjectId, taggedExp.subjectCode, taggedExp.experimentNumber, JSON.stringify(taggedExp));
    }
  }

  const lsCount = (db.prepare('SELECT COUNT(*) as cnt FROM lab_sessions').get() as { cnt: number }).cnt;
  if (lsCount === 0) {
    const ins = db.prepare('INSERT INTO lab_sessions (id, semester_number, batch, status, teacher_id, data_json) VALUES (?, ?, ?, ?, ?, ?)');
    for (const ls of SEED_LAB_SESSIONS) {
      ins.run(ls.id, ls.semesterNumber, ls.batch, ls.status, ls.teacherId, JSON.stringify(ls));
    }
  }

  const quizCount = (db.prepare('SELECT COUNT(*) as cnt FROM quizzes').get() as { cnt: number }).cnt;
  if (quizCount === 0) {
    const ins = db.prepare('INSERT INTO quizzes (id, assessment_type, semester_number, batch, experiment_id, status, data_json) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const q of SEED_QUIZZES) {
      ins.run(
        q.id,
        q.assessmentType || 'quiz',
        q.semesterNumber,
        q.batch,
        q.experimentId ?? null,
        q.status,
        JSON.stringify(q)
      );
    }
  }

  const notifCount = (db.prepare('SELECT COUNT(*) as cnt FROM student_notifications').get() as { cnt: number }).cnt;
  if (notifCount === 0) {
    const ins = db.prepare('INSERT INTO student_notifications (id, student_id, is_read, data_json) VALUES (?, ?, ?, ?)');
    for (const n of SEED_STUDENT_NOTIFICATIONS) {
      ins.run(n.id, n.studentId ?? null, n.isRead ? 1 : 0, JSON.stringify(n));
    }
  }

  const schCount = (db.prepare('SELECT COUNT(*) as cnt FROM schedules').get() as { cnt: number }).cnt;
  if (schCount === 0) {
    const ins = db.prepare('INSERT INTO schedules (id, day, semester_number, batch, data_json) VALUES (?, ?, ?, ?, ?)');
    for (const sc of SEED_SCHEDULES) {
      ins.run(sc.id, sc.day, sc.semesterNumber, sc.batch, JSON.stringify(sc));
    }
  }

  const penaltySetting = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('defaultMakeupPenalty');
  if (!penaltySetting) {
    db.prepare('INSERT INTO app_settings (key, value_json) VALUES (?, ?)').run(
      'defaultMakeupPenalty',
      JSON.stringify(DEDUCTION_RULES.DEFAULT_MAKEUP_PENALTY)
    );
  }

  const scaleSetting = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('marksScaleVersion') as { value_json: string } | undefined;
  const currentScale = scaleSetting ? JSON.parse(scaleSetting.value_json) : null;

  if (currentScale !== '30' && currentScale !== '30_v2_18_7_5') {
    const expRows = db.prepare('SELECT id, data_json FROM experiments').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updExp = db.prepare('UPDATE experiments SET data_json = ? WHERE id = ?');
    for (const r of expRows) {
      const exp = JSON.parse(r.data_json) as Experiment;
      if (exp.maxMarks === 50 || exp.maxMarks === 15) {
        exp.maxMarks = 30;
        updExp.run(JSON.stringify(exp), r.id);
      }
    }

    const evalRows = db.prepare('SELECT id, data_json FROM experiment_evaluations').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updEval = db.prepare('UPDATE experiment_evaluations SET data_json = ? WHERE id = ?');
    for (const r of evalRows) {
      const ev = JSON.parse(r.data_json) as ExperimentEvaluationRecord;
      const scaled = recalculateEvaluationRecord({
        ...ev,
        labRecordMarks: roundTo2((ev.labRecordMarks || 0) * 2),
        vivaMarks: roundTo2((ev.vivaMarks || 0) * 2),
        quizMarks: roundTo2((ev.quizMarks || 0) * 2),
        executionMarks: roundTo2((ev.executionMarks || 0) * 2),
      });
      updEval.run(JSON.stringify(scaled), r.id);
    }

    const subRows = db.prepare('SELECT id, data_json FROM submissions').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updSub = db.prepare('UPDATE submissions SET data_json = ? WHERE id = ?');
    for (const r of subRows) {
      const sub = JSON.parse(r.data_json) as Submission;
      if (sub.maxScore === 50) {
        sub.score = Math.round(((sub.score || 0) / 50) * 30);
        sub.maxScore = 30;
        updSub.run(JSON.stringify(sub), r.id);
      }
    }

    const slsRows = db.prepare('SELECT id, data_json FROM student_lab_sessions').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updSls = db.prepare('UPDATE student_lab_sessions SET data_json = ? WHERE id = ?');
    for (const r of slsRows) {
      const sls = JSON.parse(r.data_json) as StudentLabSession;
      let changed = false;
      if (typeof sls.score === 'number' && sls.score > 30) {
        sls.score = Math.round((sls.score / 50) * 30);
        changed = true;
      }
      if (typeof sls.facultyApprovedScore === 'number' && sls.facultyApprovedScore > 30) {
        sls.facultyApprovedScore = Math.round((sls.facultyApprovedScore / 50) * 30);
        changed = true;
      }
      if (sls.aiEvaluation && sls.aiEvaluation.totalSuggestedScore > 30) {
        sls.aiEvaluation = {
          ...sls.aiEvaluation,
          activeParticipation: {
            ...sls.aiEvaluation.activeParticipation,
            marksAwarded: Math.min(6, Math.round((sls.aiEvaluation.activeParticipation.marksAwarded / 10) * 6)),
            maxMarks: 6,
          },
          problemUnderstanding: {
            ...sls.aiEvaluation.problemUnderstanding,
            marksAwarded: Math.min(6, Math.round((sls.aiEvaluation.problemUnderstanding.marksAwarded / 10) * 6)),
            maxMarks: 6,
          },
          codeImplementation: {
            ...sls.aiEvaluation.codeImplementation,
            marksAwarded: Math.min(9, Math.round((sls.aiEvaluation.codeImplementation.marksAwarded / 15) * 9)),
            maxMarks: 9,
          },
          testCaseResults: {
            ...sls.aiEvaluation.testCaseResults,
            marksAwarded: Math.min(6, Math.round((sls.aiEvaluation.testCaseResults.marksAwarded / 10) * 6)),
            maxMarks: 6,
          },
          assignmentCompletion: {
            ...sls.aiEvaluation.assignmentCompletion,
            marksAwarded: Math.min(3, Math.round((sls.aiEvaluation.assignmentCompletion.marksAwarded / 5) * 3)),
            maxMarks: 3,
          },
          totalSuggestedScore: Math.round((sls.aiEvaluation.totalSuggestedScore / 50) * 30),
        };
        changed = true;
      }
      if (changed) {
        updSls.run(JSON.stringify(sls), r.id);
      }
    }
  }

  if (currentScale !== '30_v2_18_7_5') {
    const annRow = db
      .prepare('SELECT id, data_json FROM student_notifications WHERE id = ?')
      .get('notif-ann-1') as { id: string; data_json: string } | undefined;
    if (annRow) {
      const n = JSON.parse(annRow.data_json) as StudentNotificationItem;
      n.description =
        'Each experiment is evaluated out of 30 marks: Lab Conduction & Coding (18), Record (7), Viva or Quiz (5).';
      db.prepare('UPDATE student_notifications SET data_json = ? WHERE id = ?').run(
        JSON.stringify(n),
        'notif-ann-1'
      );
    }

    const lsRows = db.prepare('SELECT id, data_json FROM lab_sessions').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updLs = db.prepare('UPDATE lab_sessions SET data_json = ? WHERE id = ?');
    const sessionActivityMap = new Map<string, 'viva' | 'quiz'>();
    for (const r of lsRows) {
      const ls = JSON.parse(r.data_json) as LabSession;
      if (!ls.evaluationActivityType) {
        ls.evaluationActivityType = ls.id === 'ls-502' || ls.id === 'ls-302' ? 'viva' : 'quiz';
        updLs.run(JSON.stringify(ls), r.id);
      }
      sessionActivityMap.set(
        `${ls.semesterNumber}::${ls.batch}::${ls.experimentId}`,
        ls.evaluationActivityType
      );
    }

    const evalRows = db.prepare('SELECT id, data_json FROM experiment_evaluations').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updEval = db.prepare('UPDATE experiment_evaluations SET data_json = ? WHERE id = ?');
    for (const r of evalRows) {
      const ev = JSON.parse(r.data_json) as ExperimentEvaluationRecord;
      const fallbackType =
        sessionActivityMap.get(`${ev.semesterNumber}::${ev.batch}::${ev.experimentId}`) || 'quiz';
      const normalized = recalculateEvaluationRecord({
        ...ev,
        selectedActivityType: ev.selectedActivityType || fallbackType,
        recordSubmitted: Boolean(ev.recordSubmitted),
      });
      updEval.run(JSON.stringify(normalized), r.id);
    }

    db.prepare(`
      INSERT INTO app_settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run('marksScaleVersion', JSON.stringify('30_v2_18_7_5'));
  }

  const evalSuiteSetting = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('conductionEvalVersion') as { value_json: string } | undefined;
  const currentEvalVer = evalSuiteSetting ? JSON.parse(evalSuiteSetting.value_json) : null;
  if (currentEvalVer !== 'intelligent_v2') {
    const updExp = db.prepare('UPDATE experiments SET data_json = ? WHERE id = ?');
    for (const seedExp of SEED_EXPERIMENTS) {
      const existingExpRow = db
        .prepare('SELECT id, data_json FROM experiments WHERE id = ?')
        .get(seedExp.id) as { id: string; data_json: string } | undefined;
      if (existingExpRow) {
        const parsed = JSON.parse(existingExpRow.data_json) as Experiment;
        const upgraded: Experiment = {
          ...parsed,
          testCases: seedExp.testCases,
          requirements: seedExp.requirements,
        };
        updExp.run(JSON.stringify(upgraded), seedExp.id);
      }
    }
    db.prepare(`
      INSERT INTO app_settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run('conductionEvalVersion', JSON.stringify('intelligent_v2'));
  }

  // Idempotent scheme tag migration for existing subjects & experiments (never touches past evaluations)
  const schemeVerRow = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('schemeBootstrapVersion') as { value_json: string } | undefined;
  const schemeVer = schemeVerRow ? JSON.parse(schemeVerRow.value_json) : null;
  if (schemeVer !== 'scheme_v1') {
    db.prepare(`UPDATE subjects SET scheme_id = 'schm-2025' WHERE scheme_id IS NULL OR scheme_id = ''`).run();
    const expRows = db.prepare('SELECT id, data_json FROM experiments').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updExp = db.prepare('UPDATE experiments SET data_json = ? WHERE id = ?');
    for (const r of expRows) {
      const exp = JSON.parse(r.data_json) as Experiment;
      if (!exp.schemeId) {
        exp.schemeId = 'schm-2025';
        updExp.run(JSON.stringify(exp), r.id);
      }
    }
    db.prepare(`
      INSERT INTO app_settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run('schemeBootstrapVersion', JSON.stringify('scheme_v1'));
  }

  // Idempotent migration to enforce 0.5 mark deduction per compile beyond 6 attempts on existing schemes/records
  const policyVerRow = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('deductionPolicyVersion') as { value_json: string } | undefined;
  const policyVer = policyVerRow ? JSON.parse(policyVerRow.value_json) : null;
  if (policyVer !== 'compile_penalty_0_5_v1') {
    const schemeRows = db.prepare('SELECT id, data_json FROM academic_schemes').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updScheme = db.prepare('UPDATE academic_schemes SET data_json = ? WHERE id = ?');
    for (const r of schemeRows) {
      const sch = JSON.parse(r.data_json) as AcademicScheme;
      if (
        !sch.deductionPolicy?.penalizeCompilationRetries ||
        Number(sch.deductionPolicy?.compilationPenaltyPerExtra || 0) === 0
      ) {
        sch.deductionPolicy = {
          ...DEFAULT_DEDUCTION_POLICY,
          ...(sch.deductionPolicy || {}),
          countCompilationAttempts: true,
          penalizeCompilationRetries: true,
          freeCompilationAttempts: 6,
          compilationPenaltyPerExtra: 0.5,
          maxCompilationDeduction: 0,
          policySummary: DEFAULT_DEDUCTION_POLICY.policySummary,
        };
        updScheme.run(JSON.stringify(sch), r.id);
      }
    }

    const expRows = db.prepare('SELECT id, data_json FROM experiments').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updExp = db.prepare('UPDATE experiments SET data_json = ? WHERE id = ?');
    for (const r of expRows) {
      const exp = JSON.parse(r.data_json) as Experiment;
      if (
        exp.deductionPolicy &&
        (!exp.deductionPolicy.penalizeCompilationRetries ||
          Number(exp.deductionPolicy.compilationPenaltyPerExtra || 0) === 0)
      ) {
        exp.deductionPolicy = {
          ...DEFAULT_DEDUCTION_POLICY,
          ...exp.deductionPolicy,
          countCompilationAttempts: true,
          penalizeCompilationRetries: true,
          freeCompilationAttempts: 6,
          compilationPenaltyPerExtra: 0.5,
          maxCompilationDeduction: 0,
          policySummary: DEFAULT_DEDUCTION_POLICY.policySummary,
        };
        updExp.run(JSON.stringify(exp), r.id);
      }
    }

    const evalRows = db.prepare('SELECT id, data_json FROM experiment_evaluations').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updEval = db.prepare('UPDATE experiment_evaluations SET data_json = ? WHERE id = ?');
    for (const r of evalRows) {
      const ev = JSON.parse(r.data_json) as ExperimentEvaluationRecord;
      const isWaived = ev.appliedDeductionPolicy?.policySummary === 'Deductions waived by faculty review.';
      if (
        !isWaived &&
        (!ev.appliedDeductionPolicy?.penalizeCompilationRetries ||
          Number(ev.appliedDeductionPolicy?.compilationPenaltyPerExtra || 0) === 0)
      ) {
        const updated = recalculateEvaluationRecord({
          ...ev,
          appliedDeductionPolicy: {
            ...DEFAULT_DEDUCTION_POLICY,
            ...(ev.appliedDeductionPolicy || {}),
            countCompilationAttempts: true,
            penalizeCompilationRetries: true,
            freeCompilationAttempts: 6,
            compilationPenaltyPerExtra: 0.5,
            maxCompilationDeduction: 0,
            policySummary: DEFAULT_DEDUCTION_POLICY.policySummary,
          },
        });
        updEval.run(JSON.stringify(updated), r.id);
      }
    }

    db.prepare(`
      INSERT INTO app_settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run('deductionPolicyVersion', JSON.stringify('compile_penalty_0_5_v1'));
  }

  // Idempotent migration to 10 (Conduction) + 10 (Record) + 10 (Viva/Quiz) = 30 marks & 7 free execution attempts
  const v3Setting = db
    .prepare('SELECT value_json FROM app_settings WHERE key = ?')
    .get('marksScaleVersion') as { value_json: string } | undefined;
  const v3Val = v3Setting ? JSON.parse(v3Setting.value_json) : null;
  if (v3Val !== '30_v3_10_10_10') {
    const schemeRows = db.prepare('SELECT id, data_json FROM academic_schemes').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updScheme = db.prepare('UPDATE academic_schemes SET data_json = ? WHERE id = ?');
    for (const r of schemeRows) {
      const sch = JSON.parse(r.data_json) as AcademicScheme;
      const nextSch: AcademicScheme = {
        ...sch,
        description:
          sch.id === 'schm-2025'
            ? 'Active VTU 2025 Unified Coding Laboratory CIE rubric (10 Conduction + 10 Record + 10 Viva/Quiz = 30).'
            : sch.description,
        marksDistribution: { ...DEFAULT_MARKS_DISTRIBUTION },
        conductionRubric5: { ...DEFAULT_RUBRIC_5 },
        deductionPolicy: {
          ...DEFAULT_DEDUCTION_POLICY,
          ...(sch.deductionPolicy || {}),
          freeCompilationAttempts: 7,
          policySummary: DEFAULT_DEDUCTION_POLICY.policySummary,
        },
        updatedAt: new Date().toISOString(),
      };
      updScheme.run(JSON.stringify(nextSch), r.id);
    }

    const expRows = db.prepare('SELECT id, data_json FROM experiments').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updExp = db.prepare('UPDATE experiments SET data_json = ? WHERE id = ?');
    for (const r of expRows) {
      const exp = JSON.parse(r.data_json) as Experiment;
      const nextExp: Experiment = {
        ...exp,
        rubric5: { ...DEFAULT_RUBRIC_5 },
        deductionPolicy: {
          ...DEFAULT_DEDUCTION_POLICY,
          ...(exp.deductionPolicy || {}),
          freeCompilationAttempts: 7,
          policySummary: DEFAULT_DEDUCTION_POLICY.policySummary,
        },
      };
      updExp.run(JSON.stringify(nextExp), r.id);
    }

    const evalRows = db.prepare('SELECT id, data_json FROM experiment_evaluations').all() as Array<{
      id: string;
      data_json: string;
    }>;
    const updEval = db.prepare('UPDATE experiment_evaluations SET data_json = ? WHERE id = ?');
    for (const r of evalRows) {
      const ev = JSON.parse(r.data_json) as ExperimentEvaluationRecord;
      const prevDist = ev.appliedMarksDistribution;
      const wasOld18Scale = !prevDist || prevDist.conductionMax === 18;
      const scaledExecution = wasOld18Scale
        ? Math.min(10, roundTo2(((ev.executionMarks || 0) / 18) * 10))
        : Math.min(10, ev.executionMarks || 0);
      const scaledRecord = wasOld18Scale
        ? Math.min(10, roundTo2(((ev.labRecordMarks || 0) / 7) * 10))
        : Math.min(10, ev.labRecordMarks || 0);
      const scaledViva = wasOld18Scale
        ? Math.min(10, roundTo2(((ev.vivaMarks || 0) / 5) * 10))
        : Math.min(10, ev.vivaMarks || 0);
      const scaledQuiz = wasOld18Scale
        ? Math.min(10, roundTo2(((ev.quizMarks || 0) / 5) * 10))
        : Math.min(10, ev.quizMarks || 0);

      const normalized = recalculateEvaluationRecord({
        ...ev,
        appliedMarksDistribution: { ...DEFAULT_MARKS_DISTRIBUTION },
        appliedRubric5: { ...DEFAULT_RUBRIC_5 },
        appliedDeductionPolicy: {
          ...DEFAULT_DEDUCTION_POLICY,
          ...(ev.appliedDeductionPolicy || {}),
          freeCompilationAttempts: 7,
          policySummary: DEFAULT_DEDUCTION_POLICY.policySummary,
        },
        executionMarks: scaledExecution,
        labRecordMarks: scaledRecord,
        vivaMarks: scaledViva,
        quizMarks: scaledQuiz,
      });
      updEval.run(JSON.stringify(normalized), r.id);
    }

    db.prepare(`
      INSERT INTO app_settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run('conductionCriteria', JSON.stringify(DEFAULT_CONDUCTION_CRITERIA));

    const annRow = db
      .prepare('SELECT id, data_json FROM student_notifications WHERE id = ?')
      .get('notif-ann-1') as { id: string; data_json: string } | undefined;
    if (annRow) {
      const n = JSON.parse(annRow.data_json) as StudentNotificationItem;
      n.description =
        'Each experiment is evaluated out of 30 marks: Lab Conduction & Coding (10, within 7 executions & lab slot), Record (10), Viva or Quiz (10).';
      db.prepare('UPDATE student_notifications SET data_json = ? WHERE id = ?').run(
        JSON.stringify(n),
        'notif-ann-1'
      );
    }

    db.prepare(`
      INSERT INTO app_settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
    `).run('marksScaleVersion', JSON.stringify('30_v3_10_10_10'));
  }

  // Idempotent multi-branch subjects across Semesters 1-8
  const branchCatalog: Subject[] = [
    // Computer Science & Engineering
    { id: 'sub-cs101', schemeId: 'schm-2025', code: 'CS101', name: 'C Programming & Problem Solving Lab', semesterNumber: 1, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-cs201', schemeId: 'schm-2025', code: 'CS201', name: 'Scientific Computing & C Programming Lab', semesterNumber: 2, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-cs302', schemeId: 'schm-2025', code: 'CS302', name: 'Data Structures & Applications Lab', semesterNumber: 3, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-cs403', schemeId: 'schm-2025', code: 'CS403', name: 'Design & Analysis of Algorithms Lab', semesterNumber: 4, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'java' },
    { id: 'sub-cs504', schemeId: 'schm-2025', code: 'CS504', name: 'Database Management & Python Lab', semesterNumber: 5, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-cs601', schemeId: 'schm-2025', code: 'CS601', name: 'System Software & Operating Systems Lab', semesterNumber: 6, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-cs701', schemeId: 'schm-2025', code: 'CS701', name: 'Parallel & Cloud Computing Lab', semesterNumber: 7, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-cs801', schemeId: 'schm-2025', code: 'CS801', name: 'Full-Stack Capstone Coding Lab', semesterNumber: 8, department: 'Computer Science & Engineering', credits: 2, primaryLanguage: 'java' },

    // Artificial Intelligence & Machine Learning (AIML)
    { id: 'sub-ai101', schemeId: 'schm-2025', code: 'AL101', name: 'Foundations of C Programming Lab', semesterNumber: 1, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ai201', schemeId: 'schm-2025', code: 'AL201', name: 'Python Programming Foundations Lab', semesterNumber: 2, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ai302', schemeId: 'schm-2025', code: 'AL302', name: 'Data Structures for AI Lab', semesterNumber: 3, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ai403', schemeId: 'schm-2025', code: 'AL403', name: 'Artificial Intelligence & Java Lab', semesterNumber: 4, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'java' },
    { id: 'sub-ai504', schemeId: 'schm-2025', code: 'AL504', name: 'Machine Learning Algorithms Lab (Python)', semesterNumber: 5, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ai601', schemeId: 'schm-2025', code: 'AL601', name: 'Deep Learning & Neural Networks Lab', semesterNumber: 6, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ai701', schemeId: 'schm-2025', code: 'AL701', name: 'Natural Language Processing Lab', semesterNumber: 7, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ai801', schemeId: 'schm-2025', code: 'AL801', name: 'AIML Capstone Project Lab', semesterNumber: 8, department: 'Artificial Intelligence & Machine Learning (AIML)', credits: 2, primaryLanguage: 'python' },

    // Artificial Intelligence & Data Science (AIDS)
    { id: 'sub-ad101', schemeId: 'schm-2025', code: 'AD101', name: 'Problem Solving with C Lab', semesterNumber: 1, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ad201', schemeId: 'schm-2025', code: 'AD201', name: 'Introduction to Python & Data Lab', semesterNumber: 2, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ad302', schemeId: 'schm-2025', code: 'AD302', name: 'Data Structures & Algorithms Lab', semesterNumber: 3, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ad403', schemeId: 'schm-2025', code: 'AD403', name: 'Statistical Computing & Java Lab', semesterNumber: 4, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'java' },
    { id: 'sub-ad504', schemeId: 'schm-2025', code: 'AD504', name: 'Data Science & Predictive Analytics Lab', semesterNumber: 5, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ad601', schemeId: 'schm-2025', code: 'AD601', name: 'Big Data & Data Mining Lab', semesterNumber: 6, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ad701', schemeId: 'schm-2025', code: 'AD701', name: 'Applied Deep Learning & Visualization Lab', semesterNumber: 7, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ad801', schemeId: 'schm-2025', code: 'AD801', name: 'AIDS Major Project & Deployment Lab', semesterNumber: 8, department: 'Artificial Intelligence & Data Science (AIDS)', credits: 2, primaryLanguage: 'python' },

    // Electrical & Electronics Engineering
    { id: 'sub-ee101', schemeId: 'schm-2025', code: 'EE101', name: 'C Programming for Engineers Lab', semesterNumber: 1, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ee201', schemeId: 'schm-2025', code: 'EE201', name: 'Python & Numerical Methods Lab', semesterNumber: 2, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ee302', schemeId: 'schm-2025', code: 'EE302', name: 'Analog & Digital Circuit Simulation Lab', semesterNumber: 3, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ee403', schemeId: 'schm-2025', code: 'EE403', name: 'Microcontrollers & Embedded C Lab', semesterNumber: 4, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ee504', schemeId: 'schm-2025', code: 'EE504', name: 'Power Systems & Control Computing Lab', semesterNumber: 5, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ee601', schemeId: 'schm-2025', code: 'EE601', name: 'Digital Signal Processing & Automation Lab', semesterNumber: 6, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ee701', schemeId: 'schm-2025', code: 'EE701', name: 'Smart Grid & IoT Telemetry Lab', semesterNumber: 7, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ee801', schemeId: 'schm-2025', code: 'EE801', name: 'EEE Capstone Simulation Lab', semesterNumber: 8, department: 'Electrical & Electronics Engineering', credits: 2, primaryLanguage: 'python' },

    // Mechanical Engineering
    { id: 'sub-me101', schemeId: 'schm-2025', code: 'ME101', name: 'Engineering Computation in C Lab', semesterNumber: 1, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-me201', schemeId: 'schm-2025', code: 'ME201', name: 'Python Scripting for Engineering Design Lab', semesterNumber: 2, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-me302', schemeId: 'schm-2025', code: 'ME302', name: 'Applied Mechanics & Numerical Solver Lab', semesterNumber: 3, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-me403', schemeId: 'schm-2025', code: 'ME403', name: 'Thermodynamics & Heat Transfer Simulation Lab', semesterNumber: 4, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-me504', schemeId: 'schm-2025', code: 'ME504', name: 'Finite Element & CAD Computation Lab', semesterNumber: 5, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-me601', schemeId: 'schm-2025', code: 'ME601', name: 'Mechatronics & Robotics Control Lab', semesterNumber: 6, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-me701', schemeId: 'schm-2025', code: 'ME701', name: 'CNC Automation & Industrial IoT Lab', semesterNumber: 7, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-me801', schemeId: 'schm-2025', code: 'ME801', name: 'Mechanical Systems Capstone Lab', semesterNumber: 8, department: 'Mechanical Engineering', credits: 2, primaryLanguage: 'python' },

    // Electronics & Communication Engineering
    { id: 'sub-ec101', schemeId: 'schm-2025', code: 'EC101', name: 'C Programming & Logic Lab', semesterNumber: 1, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ec201', schemeId: 'schm-2025', code: 'EC201', name: 'Python & Signal Foundations Lab', semesterNumber: 2, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ec302', schemeId: 'schm-2025', code: 'EC302', name: 'Digital System Design & C Lab', semesterNumber: 3, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ec403', schemeId: 'schm-2025', code: 'EC403', name: 'ARM Embedded Systems Lab', semesterNumber: 4, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ec504', schemeId: 'schm-2025', code: 'EC504', name: 'Digital Signal Processing Lab', semesterNumber: 5, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ec601', schemeId: 'schm-2025', code: 'EC601', name: 'VLSI & Embedded Linux Lab', semesterNumber: 6, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-ec701', schemeId: 'schm-2025', code: 'EC701', name: 'Computer Networks & Wireless Lab', semesterNumber: 7, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-ec801', schemeId: 'schm-2025', code: 'EC801', name: 'ECE Capstone Project Lab', semesterNumber: 8, department: 'Electronics & Communication Engineering', credits: 2, primaryLanguage: 'python' },

    // Computer Science & Design
    { id: 'sub-cd101', schemeId: 'schm-2025', code: 'CD101', name: 'Structured C Programming Lab', semesterNumber: 1, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-cd201', schemeId: 'schm-2025', code: 'CD201', name: 'Interactive Python & Graphics Lab', semesterNumber: 2, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-cd302', schemeId: 'schm-2025', code: 'CD302', name: 'Data Structures & UX Algorithms Lab', semesterNumber: 3, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'c' },
    { id: 'sub-cd403', schemeId: 'schm-2025', code: 'CD403', name: 'Object Oriented UI Engineering Lab', semesterNumber: 4, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'java' },
    { id: 'sub-cd504', schemeId: 'schm-2025', code: 'CD504', name: 'Web Design & Scripting Lab', semesterNumber: 5, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-cd601', schemeId: 'schm-2025', code: 'CD601', name: 'Human-Computer Interaction & Systems Lab', semesterNumber: 6, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'java' },
    { id: 'sub-cd701', schemeId: 'schm-2025', code: 'CD701', name: 'AR/VR & Visual Computing Lab', semesterNumber: 7, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'python' },
    { id: 'sub-cd801', schemeId: 'schm-2025', code: 'CD801', name: 'Design & Computing Capstone Lab', semesterNumber: 8, department: 'Computer Science & Design', credits: 2, primaryLanguage: 'python' },
  ];

  const insertBranchSubj = db.prepare(
    'INSERT OR IGNORE INTO subjects (id, code, name, semester_number, department, credits, primary_language, scheme_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const s of branchCatalog) {
    insertBranchSubj.run(
      s.id,
      s.code,
      s.name,
      s.semesterNumber,
      s.department,
      s.credits,
      s.primaryLanguage,
      s.schemeId || 'schm-2025'
    );
  }
}

initSchema();
seedInitialData(false);

// --- Query Helpers ---
function mapUserRow(row: Record<string, unknown> | undefined): StoredUser | null {
  if (!row) return null;
  const parsed = JSON.parse(String(row.data_json)) as User;
  return {
    ...parsed,
    passwordHash: String(row.password_hash),
  };
}

export function getAllUsersStored(): StoredUser[] {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => mapUserRow(r)!);
}

export function getAllUsersSanitized(): User[] {
  return getAllUsersStored().map(sanitizeUser);
}

export function getUserByIdStored(id: string): StoredUser | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return mapUserRow(row);
}

export function getUserByEmailStored(email: string): StoredUser | null {
  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
    .get(email.trim()) as Record<string, unknown> | undefined;
  return mapUserRow(row);
}

export function getUserByUsnStored(usn: string): StoredUser | null {
  const row = db
    .prepare('SELECT * FROM users WHERE UPPER(usn) = UPPER(?)')
    .get(usn.trim()) as Record<string, unknown> | undefined;
  return mapUserRow(row);
}

export function getUserByEmployeeCodeStored(code: string): StoredUser | null {
  const row = db
    .prepare('SELECT * FROM users WHERE UPPER(employee_code) = UPPER(?)')
    .get(code.trim()) as Record<string, unknown> | undefined;
  return mapUserRow(row);
}

export function insertUser(user: User, passwordHash: string): User {
  const clean = { ...user };
  delete clean.password;
  db.prepare(`
    INSERT INTO users (id, name, email, usn, role, department, password_hash, semester, batch, employee_code, data_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    clean.id,
    clean.name,
    clean.email.toLowerCase(),
    clean.usn ? clean.usn.toUpperCase() : null,
    clean.role,
    clean.department,
    passwordHash,
    clean.semester ?? clean.currentSemester ?? null,
    clean.batch ?? null,
    clean.employeeCode ?? null,
    JSON.stringify(clean),
    clean.createdAt
  );
  return clean;
}

export function updateUserRecord(id: string, user: User, newPasswordHash?: string): User {
  const clean = { ...user };
  delete clean.password;
  if (newPasswordHash) {
    db.prepare(`
      UPDATE users SET name = ?, email = ?, usn = ?, role = ?, department = ?, password_hash = ?, semester = ?, batch = ?, employee_code = ?, data_json = ?
      WHERE id = ?
    `).run(
      clean.name,
      clean.email.toLowerCase(),
      clean.usn ? clean.usn.toUpperCase() : null,
      clean.role,
      clean.department,
      newPasswordHash,
      clean.semester ?? clean.currentSemester ?? null,
      clean.batch ?? null,
      clean.employeeCode ?? null,
      JSON.stringify(clean),
      id
    );
  } else {
    db.prepare(`
      UPDATE users SET name = ?, email = ?, usn = ?, role = ?, department = ?, semester = ?, batch = ?, employee_code = ?, data_json = ?
      WHERE id = ?
    `).run(
      clean.name,
      clean.email.toLowerCase(),
      clean.usn ? clean.usn.toUpperCase() : null,
      clean.role,
      clean.department,
      clean.semester ?? clean.currentSemester ?? null,
      clean.batch ?? null,
      clean.employeeCode ?? null,
      JSON.stringify(clean),
      id
    );
  }
  return clean;
}

export function deleteUserRecord(id: string): void {
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

// --- Sessions ---
export function createAuthSession(userId: string, rawToken: string, ttlDays = 7): void {
  const now = new Date();
  const expires = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  db.prepare(`
    INSERT INTO auth_sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(hashToken(rawToken), userId, expires.toISOString(), now.toISOString());
}

export function findAuthSessionUser(rawToken: string): User | null {
  const row = db
    .prepare('SELECT user_id, expires_at FROM auth_sessions WHERE token_hash = ?')
    .get(hashToken(rawToken)) as { user_id: string; expires_at: string } | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hashToken(rawToken));
    return null;
  }
  const u = getUserByIdStored(row.user_id);
  return u ? sanitizeUser(u) : null;
}

export function deleteAuthSession(rawToken: string): void {
  db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

// --- Generic JSON Collection Helpers ---
function readJsonTable<T>(table: string, orderBy = ''): T[] {
  const rows = db
    .prepare(`SELECT data_json FROM ${table} ${orderBy}`)
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as T);
}

export function getSemesters(): Semester[] {
  const rows = db
    .prepare('SELECT id, number, academic_year, is_active FROM semesters ORDER BY number ASC')
    .all() as Array<{ id: string; number: number; academic_year: string; is_active: number }>;
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    academicYear: r.academic_year,
    isActive: r.is_active === 1,
  }));
}

export function getBatches(): Batch[] {
  const rows = db
    .prepare('SELECT id, semester_id, semester_number, name, capacity, assigned_teacher_id FROM batches ORDER BY semester_number ASC, name ASC')
    .all() as Array<{
      id: string;
      semester_id: string;
      semester_number: number;
      name: Batch['name'];
      capacity: number;
      assigned_teacher_id: string | null;
    }>;
  return rows.map((r) => ({
    id: r.id,
    semesterId: r.semester_id,
    semesterNumber: r.semester_number,
    name: r.name,
    capacity: r.capacity,
    assignedTeacherId: r.assigned_teacher_id || undefined,
  }));
}

export function getAcademicSchemes(): AcademicScheme[] {
  return readJsonTable<AcademicScheme>('academic_schemes', 'ORDER BY year DESC, name ASC');
}

export function getAcademicSchemeById(id: string): AcademicScheme | null {
  const row = db.prepare('SELECT data_json FROM academic_schemes WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as AcademicScheme) : null;
}

export function getActiveAcademicScheme(): AcademicScheme {
  const row = db.prepare('SELECT data_json FROM academic_schemes WHERE is_active = 1 LIMIT 1').get() as
    | { data_json: string }
    | undefined;
  if (row) return JSON.parse(row.data_json) as AcademicScheme;
  const all = getAcademicSchemes();
  return (
    all[0] || {
      id: 'schm-2025',
      name: '2025 Scheme',
      year: 2025,
      description: 'Default VTU 2025 Scheme',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      marksDistribution: { ...DEFAULT_MARKS_DISTRIBUTION },
      conductionRubric5: { ...DEFAULT_RUBRIC_5 },
      deductionPolicy: { ...DEFAULT_DEDUCTION_POLICY },
    }
  );
}

export function upsertAcademicScheme(scheme: AcademicScheme): AcademicScheme {
  db.prepare(`
    INSERT INTO academic_schemes (id, name, year, is_active, data_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      year = excluded.year,
      is_active = excluded.is_active,
      data_json = excluded.data_json
  `).run(scheme.id, scheme.name, scheme.year, scheme.isActive ? 1 : 0, JSON.stringify(scheme));
  return scheme;
}

export function activateAcademicScheme(id: string): AcademicScheme | null {
  const target = getAcademicSchemeById(id);
  if (!target) return null;
  const nowIso = new Date().toISOString();
  const all = getAcademicSchemes();
  const upd = db.prepare('UPDATE academic_schemes SET is_active = ?, data_json = ? WHERE id = ?');
  for (const sc of all) {
    const next: AcademicScheme = {
      ...sc,
      isActive: sc.id === id,
      updatedAt: sc.id === id ? nowIso : sc.updatedAt,
    };
    upd.run(next.isActive ? 1 : 0, JSON.stringify(next), next.id);
  }
  return getAcademicSchemeById(id);
}

export function getSubjects(): Subject[] {
  const rows = db
    .prepare('SELECT id, code, name, semester_number, department, credits, primary_language, scheme_id FROM subjects ORDER BY semester_number ASC, code ASC')
    .all() as Array<{
      id: string;
      code: string;
      name: string;
      semester_number: number;
      department: string;
      credits: number;
      primary_language: Subject['primaryLanguage'];
      scheme_id: string | null;
    }>;
  return rows.map((r) => ({
    id: r.id,
    schemeId: r.scheme_id || 'schm-2025',
    code: r.code,
    name: r.name,
    semesterNumber: r.semester_number,
    department: r.department,
    credits: r.credits,
    primaryLanguage: r.primary_language,
  }));
}

export function getExperiments(): Experiment[] {
  return readJsonTable<Experiment>('experiments', 'ORDER BY subject_code ASC, experiment_number ASC');
}

export function getExperimentById(id: string): Experiment | null {
  const row = db.prepare('SELECT data_json FROM experiments WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as Experiment) : null;
}

export function getLabSessions(): LabSession[] {
  return readJsonTable<LabSession>('lab_sessions', 'ORDER BY semester_number ASC, batch ASC');
}

export function getLabSessionById(id: string): LabSession | null {
  const row = db.prepare('SELECT data_json FROM lab_sessions WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as LabSession) : null;
}

export function upsertLabSession(ls: LabSession): void {
  db.prepare(`
    INSERT INTO lab_sessions (id, semester_number, batch, status, teacher_id, data_json)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      semester_number = excluded.semester_number,
      batch = excluded.batch,
      status = excluded.status,
      teacher_id = excluded.teacher_id,
      data_json = excluded.data_json
  `).run(ls.id, ls.semesterNumber, ls.batch, ls.status, ls.teacherId, JSON.stringify(ls));
}

export function getStudentLabSessions(): StudentLabSession[] {
  return readJsonTable<StudentLabSession>('student_lab_sessions');
}

export function upsertStudentLabSession(sls: StudentLabSession): void {
  db.prepare(`
    INSERT INTO student_lab_sessions (id, student_id, lab_session_id, data_json)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json
  `).run(sls.id, sls.studentId, sls.labSessionId, JSON.stringify(sls));
}

export function getClipboardEvents(): ClipboardEventRecord[] {
  return readJsonTable<ClipboardEventRecord>('clipboard_events', 'ORDER BY timestamp DESC');
}

export function insertClipboardEvent(evt: ClipboardEventRecord): void {
  db.prepare(`
    INSERT INTO clipboard_events (id, student_id, lab_session_id, timestamp, data_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(evt.id, evt.studentId, evt.labSessionId, evt.timestamp, JSON.stringify(evt));
}

export function getActivityLogs(): ActivityLog[] {
  return readJsonTable<ActivityLog>('activity_logs', 'ORDER BY timestamp DESC LIMIT 150');
}

export function insertActivityLog(log: ActivityLog): void {
  db.prepare(`
    INSERT INTO activity_logs (id, user_id, timestamp, data_json)
    VALUES (?, ?, ?, ?)
  `).run(log.id, log.userId, log.timestamp, JSON.stringify(log));
}

export function getSubmissions(): Submission[] {
  return readJsonTable<Submission>('submissions', 'ORDER BY submitted_at DESC');
}

export function insertSubmission(sub: Submission): void {
  db.prepare(`
    INSERT INTO submissions (id, student_id, lab_session_id, submitted_at, data_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(sub.id, sub.studentId, sub.labSessionId, sub.submittedAt, JSON.stringify(sub));
}

export function getIntegrityAlerts(): AcademicIntegrityAlert[] {
  return readJsonTable<AcademicIntegrityAlert>('integrity_alerts', 'ORDER BY timestamp DESC');
}

export function upsertIntegrityAlert(alert: AcademicIntegrityAlert): void {
  db.prepare(`
    INSERT INTO integrity_alerts (id, student_id, lab_session_id, timestamp, data_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json
  `).run(alert.id, alert.studentId, alert.labSessionId, alert.timestamp, JSON.stringify(alert));
}

export function getStudentNotifications(): StudentNotificationItem[] {
  return readJsonTable<StudentNotificationItem>('student_notifications');
}

export function upsertStudentNotification(n: StudentNotificationItem): void {
  db.prepare(`
    INSERT INTO student_notifications (id, student_id, is_read, data_json)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET is_read = excluded.is_read, data_json = excluded.data_json
  `).run(n.id, n.studentId ?? null, n.isRead ? 1 : 0, JSON.stringify(n));
}

export function deleteStudentNotificationById(id: string): void {
  db.prepare('DELETE FROM student_notifications WHERE id = ?').run(id);
}

export function getFacultyNotifications(): FacultyNotificationItem[] {
  return readJsonTable<FacultyNotificationItem>('faculty_notifications');
}

export function upsertFacultyNotification(n: FacultyNotificationItem): void {
  db.prepare(`
    INSERT INTO faculty_notifications (id, teacher_id, is_read, data_json)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET is_read = excluded.is_read, data_json = excluded.data_json
  `).run(n.id, n.teacherId ?? null, n.isRead ? 1 : 0, JSON.stringify(n));
}

export function getQuizzes(): Quiz[] {
  return readJsonTable<Quiz>('quizzes');
}

export function getQuizById(id: string): Quiz | null {
  const row = db.prepare('SELECT data_json FROM quizzes WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as Quiz) : null;
}

export function upsertQuiz(q: Quiz): void {
  db.prepare(`
    INSERT INTO quizzes (id, assessment_type, semester_number, batch, experiment_id, status, data_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      assessment_type = excluded.assessment_type,
      status = excluded.status,
      data_json = excluded.data_json
  `).run(
    q.id,
    q.assessmentType || 'quiz',
    q.semesterNumber,
    q.batch,
    q.experimentId ?? null,
    q.status,
    JSON.stringify(q)
  );
}

export function getQuizAttempts(): QuizAttempt[] {
  return readJsonTable<QuizAttempt>('quiz_attempts', 'ORDER BY submitted_at DESC');
}

export function insertQuizAttempt(qa: QuizAttempt): void {
  db.prepare(`
    INSERT INTO quiz_attempts (id, quiz_id, student_id, submitted_at, data_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(qa.id, qa.quizId, qa.studentId, qa.submittedAt, JSON.stringify(qa));
}

export function getMakeupRequests(): MakeupLabRequest[] {
  return readJsonTable<MakeupLabRequest>('makeup_requests', 'ORDER BY requested_at DESC');
}

export function upsertMakeupRequest(req: MakeupLabRequest): void {
  db.prepare(`
    INSERT INTO makeup_requests (id, student_id, experiment_id, status, requested_at, data_json)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = excluded.status, data_json = excluded.data_json
  `).run(req.id, req.studentId, req.experimentId, req.status, req.requestedAt, JSON.stringify(req));
}

export function getExperimentEvaluations(): ExperimentEvaluationRecord[] {
  return readJsonTable<ExperimentEvaluationRecord>('experiment_evaluations', 'ORDER BY last_updated_at DESC');
}

export function getExperimentEvaluationById(id: string): ExperimentEvaluationRecord | null {
  const row = db.prepare('SELECT data_json FROM experiment_evaluations WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as ExperimentEvaluationRecord) : null;
}

export function upsertExperimentEvaluationRecord(ev: ExperimentEvaluationRecord): void {
  db.prepare(`
    INSERT INTO experiment_evaluations (id, student_id, experiment_id, semester_number, batch, last_updated_at, data_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      last_updated_at = excluded.last_updated_at,
      data_json = excluded.data_json
  `).run(
    ev.id,
    ev.studentId,
    ev.experimentId,
    ev.semesterNumber,
    ev.batch,
    ev.lastUpdatedAt,
    JSON.stringify(ev)
  );
}

export function getAuthorizedAbsenceRequests(): AuthorizedAbsenceRequest[] {
  return readJsonTable<AuthorizedAbsenceRequest>('authorized_absence_requests', 'ORDER BY requested_at DESC');
}

export function upsertAuthorizedAbsenceRequest(req: AuthorizedAbsenceRequest): void {
  db.prepare(`
    INSERT INTO authorized_absence_requests (id, student_id, experiment_id, status, requested_at, data_json)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = excluded.status, data_json = excluded.data_json
  `).run(req.id, req.studentId, req.experimentId, req.status, req.requestedAt, JSON.stringify(req));
}

export function getPasteActivityLogs(): PasteActivityLog[] {
  return readJsonTable<PasteActivityLog>('paste_activity_logs', 'ORDER BY timestamp DESC LIMIT 200');
}

export function insertPasteActivityLog(log: PasteActivityLog): void {
  db.prepare(`
    INSERT INTO paste_activity_logs (id, student_id, experiment_id, timestamp, data_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(log.id, log.studentId, log.experimentId, log.timestamp, JSON.stringify(log));
}

export function getCompilationActivityLogs(): CompilationActivityLog[] {
  return readJsonTable<CompilationActivityLog>('compilation_activity_logs', 'ORDER BY timestamp DESC LIMIT 300');
}

export function insertCompilationActivityLog(log: CompilationActivityLog): void {
  db.prepare(`
    INSERT INTO compilation_activity_logs (id, student_id, experiment_id, timestamp, data_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(log.id, log.studentId, log.experimentId, log.timestamp, JSON.stringify(log));
}

export function getLabAttendanceSheets(): LabAttendanceSheet[] {
  return readJsonTable<LabAttendanceSheet>('lab_attendance_sheets', 'ORDER BY last_modified_at DESC');
}

export function getLabAttendanceSheetById(id: string): LabAttendanceSheet | null {
  const row = db.prepare('SELECT data_json FROM lab_attendance_sheets WHERE id = ?').get(id) as
    | { data_json: string }
    | undefined;
  return row ? (JSON.parse(row.data_json) as LabAttendanceSheet) : null;
}

export function upsertLabAttendanceSheet(sheet: LabAttendanceSheet): void {
  db.prepare(`
    INSERT INTO lab_attendance_sheets (id, date, lab_session_id, semester_number, batch, experiment_id, faculty_id, last_modified_at, data_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      last_modified_at = excluded.last_modified_at,
      data_json = excluded.data_json
  `).run(
    sheet.id,
    sheet.date,
    sheet.labSessionId,
    sheet.semesterNumber,
    sheet.batch,
    sheet.experimentId,
    sheet.facultyId,
    sheet.lastModifiedAt,
    JSON.stringify(sheet)
  );
}

export function getStudentExecutionLogs(): StudentExecutionLog[] {
  return readJsonTable<StudentExecutionLog>('student_execution_logs', 'ORDER BY timestamp DESC LIMIT 400');
}

export function insertStudentExecutionLog(log: StudentExecutionLog): void {
  db.prepare(`
    INSERT INTO student_execution_logs (id, student_id, lab_session_id, experiment_id, timestamp, data_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(log.id, log.studentId, log.labSessionId, log.experimentId, log.timestamp, JSON.stringify(log));
}

export function getSchedules(): ScheduleSlot[] {
  return readJsonTable<ScheduleSlot>('schedules', 'ORDER BY semester_number ASC, batch ASC');
}

export function insertScheduleSlot(slot: ScheduleSlot): void {
  db.prepare(`
    INSERT INTO schedules (id, day, semester_number, batch, data_json)
    VALUES (?, ?, ?, ?, ?)
  `).run(slot.id, slot.day, slot.semesterNumber, slot.batch, JSON.stringify(slot));
}

export function deleteScheduleSlot(id: string): void {
  db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
}

export function getDefaultMakeupPenaltySetting(): number {
  const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('defaultMakeupPenalty') as
    | { value_json: string }
    | undefined;
  if (!row) return DEDUCTION_RULES.DEFAULT_MAKEUP_PENALTY;
  const val = Number(JSON.parse(row.value_json));
  return Number.isFinite(val) ? val : DEDUCTION_RULES.DEFAULT_MAKEUP_PENALTY;
}

export function setDefaultMakeupPenaltySetting(val: number): number {
  const clamped = Math.max(0, Math.min(30, Math.round(val * 100) / 100));
  db.prepare(`
    INSERT INTO app_settings (key, value_json) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
  `).run('defaultMakeupPenalty', JSON.stringify(clamped));
  return clamped;
}

export function getConductionCriteriaSetting(): ConductionCriteriaConfig {
  const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get('conductionCriteria') as
    | { value_json: string }
    | undefined;
  if (!row) return { ...DEFAULT_CONDUCTION_CRITERIA };
  try {
    const parsed = JSON.parse(row.value_json) as Partial<ConductionCriteriaConfig>;
    const a = roundTo2(Number(parsed.executionAndCompilation ?? DEFAULT_CONDUCTION_CRITERIA.executionAndCompilation));
    const b = roundTo2(Number(parsed.programCorrectness ?? DEFAULT_CONDUCTION_CRITERIA.programCorrectness));
    const c = roundTo2(Number(parsed.testCaseResults ?? DEFAULT_CONDUCTION_CRITERIA.testCaseResults));
    if (a >= 0 && b >= 0 && c >= 0 && Math.abs(a + b + c - 10) < 0.01) {
      return { executionAndCompilation: a, programCorrectness: b, testCaseResults: c };
    }
  } catch {
    // fallback below
  }
  return { ...DEFAULT_CONDUCTION_CRITERIA };
}

export function setConductionCriteriaSetting(criteria: ConductionCriteriaConfig): ConductionCriteriaConfig {
  const normalized: ConductionCriteriaConfig = {
    executionAndCompilation: roundTo2(Number(criteria.executionAndCompilation)),
    programCorrectness: roundTo2(Number(criteria.programCorrectness)),
    testCaseResults: roundTo2(Number(criteria.testCaseResults)),
  };
  if (
    !Number.isFinite(normalized.executionAndCompilation) ||
    !Number.isFinite(normalized.programCorrectness) ||
    !Number.isFinite(normalized.testCaseResults) ||
    normalized.executionAndCompilation < 0 ||
    normalized.programCorrectness < 0 ||
    normalized.testCaseResults < 0
  ) {
    throw new Error('All conduction criterion weights must be non-negative numbers.');
  }
  const total = roundTo2(
    normalized.executionAndCompilation +
      normalized.programCorrectness +
      normalized.testCaseResults
  );
  if (total !== 10) {
    throw new Error(`Conduction criteria weights must sum to strictly 10 marks (got ${total}).`);
  }
  db.prepare(`
    INSERT INTO app_settings (key, value_json) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
  `).run('conductionCriteria', JSON.stringify(normalized));
  return normalized;
}

export function insertSemesterAndBatches(semNumber: number, academicYear: string): {
  semester: Semester;
  batches: Batch[];
} {
  const semesterId = `sem-${semNumber}-${Date.now()}`;
  const semester: Semester = {
    id: semesterId,
    number: semNumber,
    academicYear: academicYear || '2026-2027',
    isActive: true,
  };
  db.prepare('INSERT INTO semesters (id, number, academic_year, is_active) VALUES (?, ?, ?, 1)').run(
    semester.id,
    semester.number,
    semester.academicYear
  );
  const batchNames: Array<Batch['name']> = ['Batch A', 'Batch B', 'Batch C'];
  const createdBatches: Batch[] = [];
  const insBatch = db.prepare(
    'INSERT INTO batches (id, semester_id, semester_number, name, capacity, assigned_teacher_id) VALUES (?, ?, ?, ?, ?, ?)'
  );
  batchNames.forEach((bName, idx) => {
    const b: Batch = {
      id: `batch-${semNumber}-${idx}-${Date.now()}`,
      semesterId,
      semesterNumber: semNumber,
      name: bName,
      capacity: 30,
    };
    insBatch.run(b.id, b.semesterId, b.semesterNumber, b.name, b.capacity, null);
    createdBatches.push(b);
  });
  return { semester, batches: createdBatches };
}

export function insertSubjectRecord(s: Subject): void {
  db.prepare(
    'INSERT INTO subjects (id, code, name, semester_number, department, credits, primary_language, scheme_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(s.id, s.code, s.name, s.semesterNumber, s.department, s.credits, s.primaryLanguage, s.schemeId || 'schm-2025');
}

export function upsertSubjectRecord(s: Subject): Subject {
  db.prepare(`
    INSERT INTO subjects (id, code, name, semester_number, department, credits, primary_language, scheme_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      code = excluded.code,
      name = excluded.name,
      semester_number = excluded.semester_number,
      department = excluded.department,
      credits = excluded.credits,
      primary_language = excluded.primary_language,
      scheme_id = excluded.scheme_id
  `).run(s.id, s.code, s.name, s.semesterNumber, s.department, s.credits, s.primaryLanguage, s.schemeId || 'schm-2025');
  return { ...s, schemeId: s.schemeId || 'schm-2025' };
}

export function insertExperimentRecord(exp: Experiment): void {
  db.prepare(
    'INSERT INTO experiments (id, subject_id, subject_code, experiment_number, data_json) VALUES (?, ?, ?, ?, ?)'
  ).run(exp.id, exp.subjectId, exp.subjectCode, exp.experimentNumber, JSON.stringify(exp));
}

export function upsertExperimentRecord(exp: Experiment): Experiment {
  db.prepare(`
    INSERT INTO experiments (id, subject_id, subject_code, experiment_number, data_json)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      subject_id = excluded.subject_id,
      subject_code = excluded.subject_code,
      experiment_number = excluded.experiment_number,
      data_json = excluded.data_json
  `).run(exp.id, exp.subjectId, exp.subjectCode, exp.experimentNumber, JSON.stringify(exp));
  return exp;
}

export function deleteExperimentRecord(id: string): void {
  db.prepare('DELETE FROM experiments WHERE id = ?').run(id);
}

