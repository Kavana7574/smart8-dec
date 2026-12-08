/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Navbar } from './components/layout/Navbar';
import { Sidebar } from './components/layout/Sidebar';
import { AuthPage } from './components/auth/AuthPage';

// Student Components
import { StudentDashboard } from './components/student/StudentDashboard';
import { MyLab } from './components/student/MyLab';
import { LabHistory } from './components/student/LabHistory';
import { StudentProfile } from './components/student/StudentProfile';
import { NotificationCentre } from './components/student/NotificationCentre';
import { AttendanceOverview } from './components/student/AttendanceOverview';
import { StudentQuizzes } from './components/student/StudentQuizzes';
import { HelpAndSupport } from './components/student/HelpAndSupport';

// Editor Component
import { OnlineCodeEditor } from './components/editor/OnlineCodeEditor';

// Teacher Components
import { TeacherDashboard } from './components/teacher/TeacherDashboard';
import { MyBatches } from './components/teacher/MyBatches';
import { LabSessionManagement } from './components/teacher/LabSessionManagement';
import { StudentMonitoring } from './components/teacher/StudentMonitoring';
import { QuizManagement } from './components/teacher/QuizManagement';
import { TeacherReports } from './components/teacher/TeacherReports';
import { AcademicIntegrityMonitoring } from './components/teacher/AcademicIntegrityMonitoring';
import { FacultyNotificationCentre } from './components/teacher/FacultyNotificationCentre';
import { ExperimentMarksManagement } from './components/teacher/ExperimentMarksManagement';
import { SchemeCurriculumManagement } from './components/teacher/SchemeCurriculumManagement';

// Admin Components
import { AdminDashboard } from './components/admin/AdminDashboard';
import { StudentManagement } from './components/admin/StudentManagement';
import { TeacherManagement } from './components/admin/TeacherManagement';
import { SemesterBatchManagement } from './components/admin/SemesterBatchManagement';
import { SubjectExperimentManagement } from './components/admin/SubjectExperimentManagement';
import { LabScheduleManagement } from './components/admin/LabScheduleManagement';

// Architecture & Modal
import { DatabaseArchitecture } from './components/architecture/DatabaseArchitecture';
import { SmartLab3DArchitecture } from './components/architecture/SmartLab3DArchitecture';
import { Judge0ConfigModal } from './components/modals/Judge0ConfigModal';
import { UserRole } from './types';

const ALLOWED_TABS: Record<UserRole, string[]> = {
  student: [
    'dashboard',
    'my_lab',
    'editor',
    'lab_history',
    'profile',
    'notifications',
    'attendance',
    'quizzes',
    'support',
    'architecture',
    'lab_3d_system',
  ],
  teacher: [
    'dashboard',
    'my_batches',
    'lab_sessions',
    'scheme_management',
    'student_monitoring',
    'quizzes',
    'marks_evaluation',
    'academic_integrity',
    'faculty_notifications',
    'teacher_reports',
    'profile',
    'architecture',
    'lab_3d_system',
  ],
  admin: [
    'dashboard',
    'admin_students',
    'admin_teachers',
    'admin_semesters',
    'admin_curriculum',
    'admin_schedules',
    'architecture',
    'lab_3d_system',
  ],
};

const MainLayout: React.FC = () => {
  const { currentUser, currentRole, isBootstrapping, activeNavTab, setActiveNavTab } = useApp();
  const [isJudge0ModalOpen, setIsJudge0ModalOpen] = useState(false);

  // Strict route protection guard: prevent cross-role URL/tab manipulation
  useEffect(() => {
    if (currentUser && currentRole) {
      const allowed = ALLOWED_TABS[currentRole] || [];
      if (!allowed.includes(activeNavTab)) {
        setActiveNavTab('dashboard');
      }
    }
  }, [currentUser, currentRole, activeNavTab, setActiveNavTab]);

  if (isBootstrapping) {
    return (
      <div className="min-h-screen bg-[#f4f8ff] flex items-center justify-center p-6">
        <div className="bg-white border border-blue-100 rounded-2xl px-6 py-5 shadow-sm flex items-center gap-3 text-xs text-slate-700 font-medium">
          <div className="w-4 h-4 rounded-full border-2 border-blue-600 border-t-transparent animate-spin" />
          <span>Loading SmartLab workspace &amp; verifying session...</span>
        </div>
      </div>
    );
  }

  // If user is not authenticated, render Login/Auth module
  if (!currentUser) {
    return <AuthPage />;
  }

  const isTabAllowed = ALLOWED_TABS[currentRole]?.includes(activeNavTab);

  // Full-page dedicated Lab Workspace when student launches Start Lab
  if (currentRole === 'student' && activeNavTab === 'editor') {
    return (
      <div className="min-h-screen h-screen bg-[#f4f8ff] text-slate-900 flex flex-col font-sans overflow-hidden">
        <OnlineCodeEditor onOpenJudge0Modal={() => setIsJudge0ModalOpen(true)} />
        <Judge0ConfigModal
          isOpen={isJudge0ModalOpen}
          onClose={() => setIsJudge0ModalOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f4f8ff] text-slate-900 flex flex-col font-sans">
      {/* Top Navigation Bar without Role Switcher */}
      <Navbar onOpenJudge0Modal={() => setIsJudge0ModalOpen(true)} />

      {/* Main Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Role-Based Sidebar */}
        <Sidebar onOpenJudge0Modal={() => setIsJudge0ModalOpen(true)} />

        {/* Content Viewport */}
        <main className="flex-1 overflow-y-auto bg-[#f4f8ff]">
          {/* Fallback to role-specific dashboard if unauthorized tab */}
          {(!isTabAllowed || activeNavTab === 'dashboard') && (
            <>
              {currentRole === 'student' && <StudentDashboard />}
              {currentRole === 'teacher' && <TeacherDashboard />}
              {currentRole === 'admin' && <AdminDashboard />}
            </>
          )}

          {/* Student Routes */}
          {currentRole === 'student' && (
            <>
              {activeNavTab === 'my_lab' && <MyLab />}
              {activeNavTab === 'editor' && (
                <OnlineCodeEditor onOpenJudge0Modal={() => setIsJudge0ModalOpen(true)} />
              )}
              {activeNavTab === 'lab_history' && <LabHistory />}
              {activeNavTab === 'profile' && <StudentProfile />}
              {activeNavTab === 'notifications' && <NotificationCentre />}
              {activeNavTab === 'attendance' && <AttendanceOverview />}
              {activeNavTab === 'quizzes' && <StudentQuizzes />}
              {activeNavTab === 'support' && <HelpAndSupport />}
            </>
          )}

          {/* Teacher Routes */}
          {currentRole === 'teacher' && (
            <>
              {activeNavTab === 'my_batches' && <MyBatches />}
              {activeNavTab === 'lab_sessions' && <LabSessionManagement />}
              {activeNavTab === 'scheme_management' && <SchemeCurriculumManagement />}
              {activeNavTab === 'student_monitoring' && <StudentMonitoring />}
              {activeNavTab === 'quizzes' && <QuizManagement />}
              {activeNavTab === 'marks_evaluation' && <ExperimentMarksManagement />}
              {activeNavTab === 'academic_integrity' && <AcademicIntegrityMonitoring />}
              {activeNavTab === 'faculty_notifications' && <FacultyNotificationCentre />}
              {activeNavTab === 'teacher_reports' && <TeacherReports />}
              {activeNavTab === 'profile' && (
                <div className="p-6 max-w-4xl mx-auto space-y-5">
                  <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                      {currentUser.avatar ? (
                        <img
                          src={currentUser.avatar}
                          alt={currentUser.name}
                          className="w-20 h-20 rounded-2xl object-cover border border-blue-200 shrink-0"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-2xl font-bold text-blue-700 shrink-0">
                          {currentUser.name.charAt(0)}
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <h2 className="text-lg font-bold text-slate-900">{currentUser.name}</h2>
                        <p className="text-xs text-blue-700 font-semibold">
                          {currentUser.designation || 'Faculty'} · {currentUser.department}
                        </p>
                        {currentUser.specialization && (
                          <p className="text-xs text-slate-600">
                            Specialization: {currentUser.specialization}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-3 text-xs font-mono text-slate-700 pt-1">
                          <span>Faculty ID: <strong className="text-blue-600">{currentUser.employeeCode || 'FAC-ISE-01'}</strong></span>
                          <span>Lab Room: <strong className="text-slate-900">{currentUser.labRoom || 'ISE-LAB-01'}</strong></span>
                          <span>Email: <strong className="text-slate-800">{currentUser.email}</strong></span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveNavTab('dashboard')}
                      className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0 self-start sm:self-center"
                    >
                      Manage Batches on Dashboard
                    </button>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">Assigned Teaching Batches</h3>
                      <span className="text-xs font-mono text-slate-500 tabular-nums">
                        {currentUser.assignedBatches?.length || 0} cohort{(currentUser.assignedBatches?.length || 0) === 1 ? '' : 's'}
                      </span>
                    </div>
                    {!currentUser.assignedBatches || currentUser.assignedBatches.length === 0 ? (
                      <p className="text-xs text-slate-500">No laboratory batches assigned yet.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {currentUser.assignedBatches.map((ab) => (
                          <div
                            key={`${ab.semester}-${ab.batch}`}
                            className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1"
                          >
                            <div className="font-bold text-slate-900">
                              Semester {ab.semester} · {ab.batch}
                            </div>
                            <div className="font-mono text-[11px] text-blue-700">
                              Subject ID: {ab.subjectId}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Admin Routes */}
          {currentRole === 'admin' && (
            <>
              {activeNavTab === 'admin_students' && <StudentManagement />}
              {activeNavTab === 'admin_teachers' && <TeacherManagement />}
              {activeNavTab === 'admin_semesters' && <SemesterBatchManagement />}
              {activeNavTab === 'admin_curriculum' && <SubjectExperimentManagement />}
              {activeNavTab === 'admin_schedules' && <LabScheduleManagement />}
            </>
          )}

          {/* Shared Architecture Routes */}
          {activeNavTab === 'architecture' && <DatabaseArchitecture />}
          {activeNavTab === 'lab_3d_system' && <SmartLab3DArchitecture />}
        </main>
      </div>

      {/* Judge0 Configuration Modal */}
      <Judge0ConfigModal
        isOpen={isJudge0ModalOpen}
        onClose={() => setIsJudge0ModalOpen(false)}
      />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <MainLayout />
    </AppProvider>
  );
}
