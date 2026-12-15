import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
  type User,
} from 'firebase/auth';
import { Loader2, LogOut, MailCheck, Moon, Scale, Sun, UserPlus } from 'lucide-react';
import { ADMIN_EMAIL, auth } from './firebase';
import {
  ensureUserProfile,
  fetchComplaintsForRole,
  fetchProfessionals,
  fetchPublicDirectory,
  fetchRegisteredCitizenComplaints,
  seedVerifiedDirectory,
  syncComplaintsToPortalQueue,
} from './services/firestoreService';
import type {
  ChatMessageItem,
  CitizenAuthSession,
  ComplaintRecord,
  ComplaintStatus,
  DatabaseSession,
  ExtractedCaseData,
  PortalRole,
  PortalSession,
  PortalStatus,
  ProfessionalProfile,
  UserProfile,
  UserRole,
} from './types/case';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AIIntakeWorkspace } from './components/AIIntakeWorkspace';

const FileComplaintView = lazy(() =>
  import('./components/FileComplaintView').then((m) => ({ default: m.FileComplaintView }))
);
const CaseTrackerView = lazy(() =>
  import('./components/CaseTrackerView').then((m) => ({ default: m.CaseTrackerView }))
);
const DirectoryView = lazy(() =>
  import('./components/DirectoryView').then((m) => ({ default: m.DirectoryView }))
);
const PortalLoginModal = lazy(() =>
  import('./components/PortalLoginModal').then((m) => ({ default: m.PortalLoginModal }))
);
const PoliceDashboard = lazy(() =>
  import('./components/PoliceDashboard').then((m) => ({ default: m.PoliceDashboard }))
);
const LawyerDashboard = lazy(() =>
  import('./components/LawyerDashboard').then((m) => ({ default: m.LawyerDashboard }))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const DatabaseLoginModal = lazy(() =>
  import('./components/DatabaseLoginModal').then((m) => ({ default: m.DatabaseLoginModal }))
);
const DatabaseConsoleView = lazy(() =>
  import('./components/DatabaseConsoleView').then((m) => ({ default: m.DatabaseConsoleView }))
);

type ActiveTab = 'intake' | 'file' | 'tracker' | 'directory';
type ThemeMode = 'light' | 'dark';

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined' && !document.documentElement.classList.contains('dark')) {
    return 'light';
  }
  return 'dark';
}

async function overlayPortalCaseUpdates(items: ComplaintRecord[]): Promise<ComplaintRecord[]> {
  if (items.length === 0) return items;
  try {
    const res = await fetch('/api/portal/case-updates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: items.map((i) => i.id) }),
    });
    if (!res.ok) return items;
    const data = await res.json();
    const updates = data?.updates || {};
    return items.map((item) => {
      const patch = updates[item.id];
      if (!patch) return item;
      return {
        ...item,
        status: (patch.status || item.status) as ComplaintStatus,
        state: patch.state || item.state,
        district: patch.district || item.district,
        mandal: patch.mandal || item.mandal,
        village: patch.village || item.village,
        assignedStationNumber: patch.assignedStationNumber || item.assignedStationNumber,
        policeStationRef: patch.policeStationRef || item.policeStationRef,
        counselCaseRef: patch.counselCaseRef || item.counselCaseRef,
        officialNote: patch.officialNote || item.officialNote,
        assignedLawyerName: patch.assignedLawyerName || item.assignedLawyerName,
        assignedLawyerBarId: patch.assignedLawyerBarId || item.assignedLawyerBarId,
        assignedLawyerPhone: patch.assignedLawyerPhone || item.assignedLawyerPhone,
        assignedLawyerEmail: patch.assignedLawyerEmail || item.assignedLawyerEmail,
        assignedLawyerChamber: patch.assignedLawyerChamber || item.assignedLawyerChamber,
        assignedPoliceName: patch.assignedPoliceName || item.assignedPoliceName,
        assignedPoliceBadge: patch.assignedPoliceBadge || item.assignedPoliceBadge,
        assignedPolicePhone: patch.assignedPolicePhone || item.assignedPolicePhone,
        assignedPoliceEmail: patch.assignedPoliceEmail || item.assignedPoliceEmail,
        assignedPoliceStation: patch.assignedPoliceStation || item.assignedPoliceStation,
        resolvedBy:
          patch.resolvedBy !== undefined ? patch.resolvedBy : item.resolvedBy,
        resolvedAtIso:
          patch.resolvedAtIso !== undefined ? patch.resolvedAtIso : item.resolvedAtIso,
        formalDraft: patch.formalDraft || item.formalDraft,
        complaintRelation: patch.complaintRelation || item.complaintRelation,
        relatedPersonName:
          patch.relatedPersonName !== undefined
            ? patch.relatedPersonName
            : item.relatedPersonName,
        citizenPhone:
          patch.citizenPhone !== undefined ? patch.citizenPhone : item.citizenPhone,
        citizenAddress:
          patch.citizenAddress !== undefined ? patch.citizenAddress : item.citizenAddress,
        withdrawalStatus:
          patch.withdrawalStatus !== undefined ? patch.withdrawalStatus : item.withdrawalStatus,
        withdrawalReasonCategory:
          patch.withdrawalReasonCategory !== undefined
            ? patch.withdrawalReasonCategory
            : item.withdrawalReasonCategory,
        withdrawalReasonText:
          patch.withdrawalReasonText !== undefined
            ? patch.withdrawalReasonText
            : item.withdrawalReasonText,
        withdrawalRequestedAtIso:
          patch.withdrawalRequestedAtIso !== undefined
            ? patch.withdrawalRequestedAtIso
            : item.withdrawalRequestedAtIso,
        withdrawalReviewedBy:
          patch.withdrawalReviewedBy !== undefined
            ? patch.withdrawalReviewedBy
            : item.withdrawalReviewedBy,
        withdrawalReviewNote:
          patch.withdrawalReviewNote !== undefined
            ? patch.withdrawalReviewNote
            : item.withdrawalReviewNote,
        withdrawalReviewedAtIso:
          patch.withdrawalReviewedAtIso !== undefined
            ? patch.withdrawalReviewedAtIso
            : item.withdrawalReviewedAtIso,
      };
    });
  } catch {
    return items;
  }
}

function CaseAssistApp() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('intake');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [user, setUser] = useState<User | null>(null);
  const [citizenSession, setCitizenSession] = useState<CitizenAuthSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activePerspective, setActivePerspective] = useState<UserRole>('citizen');

  // Shared AI Intake State
  const [jurisdiction, setJurisdiction] = useState(
    'India (BNS / BNSS / IT Act / Consumer Protection)'
  );
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [extractedCase, setExtractedCase] = useState<ExtractedCaseData | null>(null);

  // Firestore Collections State
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [loadingComplaints, setLoadingComplaints] = useState(false);
  const [selectedComplaintId, setSelectedComplaintId] = useState<string | null>(null);
  const [professionals, setProfessionals] = useState<ProfessionalProfile[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'register' | null>(null);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  // Separate Police ('100') & Lawyer ('advocate') Portal State (token kept strictly in React memory)
  const [portalSession, setPortalSession] = useState<PortalSession | null>(null);
  const [portalViewActive, setPortalViewActive] = useState(false);
  const [portalLoginTarget, setPortalLoginTarget] = useState<PortalRole | null>(null);
  const [portalStatus, setPortalStatus] = useState<PortalStatus>({
    policeConfigured: false,
    lawyerConfigured: false,
    usernames: { police: '100', lawyer: 'advocate' },
  });

  // Hidden Database Administration State (token kept strictly in React memory)
  const [databaseSession, setDatabaseSession] = useState<DatabaseSession | null>(null);
  const [databaseViewActive, setDatabaseViewActive] = useState(false);
  const [databaseLoginOpen, setDatabaseLoginOpen] = useState(false);
  const [databaseConfigured, setDatabaseConfigured] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('case-assist-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    const loadPortalStatus = async () => {
      try {
        const [portalRes, dbRes] = await Promise.all([
          fetch('/api/portal/status'),
          fetch('/api/database/status'),
        ]);
        if (portalRes.ok) {
          const data = (await portalRes.json()) as PortalStatus;
          if (!cancelled) {
            setPortalStatus(data);
          }
        }
        if (dbRes.ok) {
          const dbData = (await dbRes.json()) as { configured?: boolean };
          if (!cancelled) {
            setDatabaseConfigured(Boolean(dbData.configured));
          }
        }
      } catch {
        // ignore transient errors
      }
    };
    void loadPortalStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadComplaints = useCallback(async (uid: string, role: UserRole) => {
    setLoadingComplaints(true);
    try {
      const items = await fetchComplaintsForRole(uid, role);
      const token = await auth.currentUser?.getIdToken().catch(() => '');
      void syncComplaintsToPortalQueue(items, token || undefined);
      const synced = await overlayPortalCaseUpdates(items);
      setComplaints(synced);
    } finally {
      setLoadingComplaints(false);
    }
  }, []);

  const loadRegisteredCitizenComplaints = useCallback(async (session: CitizenAuthSession) => {
    setLoadingComplaints(true);
    try {
      const items = await fetchRegisteredCitizenComplaints(session);
      setComplaints(items);
    } finally {
      setLoadingComplaints(false);
    }
  }, []);

  const loadDirectory = useCallback(async () => {
    if (user) {
      const list = await fetchProfessionals();
      if (list.length > 0) {
        setProfessionals(list);
        return;
      }
    }
    const fallbackList = await fetchPublicDirectory();
    setProfessionals(fallbackList);
  }, [user]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setCitizenSession(null);
        try {
          const userProf = await ensureUserProfile(firebaseUser);
          setProfile(userProf);
          setActivePerspective(userProf.role);
          const [complaintsRes, dirRes] = await Promise.all([
            fetchComplaintsForRole(firebaseUser.uid, userProf.role),
            fetchProfessionals(),
          ]);
          const idToken = await firebaseUser.getIdToken().catch(() => '');
          void syncComplaintsToPortalQueue(complaintsRes, idToken || undefined);
          const synced = await overlayPortalCaseUpdates(complaintsRes);
          setComplaints(synced);

          if (
            dirRes.length === 0 &&
            userProf.role === 'admin' &&
            !localStorage.getItem('case_assist_dir_seeded_v1')
          ) {
            localStorage.setItem('case_assist_dir_seeded_v1', '1');
            await seedVerifiedDirectory();
            const seeded = await fetchProfessionals();
            setProfessionals(seeded.length > 0 ? seeded : await fetchPublicDirectory());
          } else if (dirRes.length > 0) {
            setProfessionals(dirRes);
          } else {
            setProfessionals(await fetchPublicDirectory());
          }
        } catch (err) {
          console.error('Failed loading user workspace:', err);
        }
      } else {
        setProfile(null);
        setActivePerspective('citizen');
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (authReady && user && profile) {
      const targetRole = profile.role === 'admin' ? activePerspective : profile.role;
      void loadComplaints(user.uid, targetRole);
    } else if (authReady && !user) {
      void fetchPublicDirectory().then(setProfessionals);
      if (citizenSession) {
        void loadRegisteredCitizenComplaints(citizenSession);
      } else {
        setComplaints([]);
      }
    }
  }, [
    authReady,
    user,
    profile,
    activePerspective,
    citizenSession,
    loadComplaints,
    loadRegisteredCitizenComplaints,
  ]);

  const refreshActiveComplaints = useCallback(async () => {
    if (user && profile) {
      const targetRole = profile.role === 'admin' ? activePerspective : profile.role;
      await loadComplaints(user.uid, targetRole);
    } else if (citizenSession) {
      await loadRegisteredCitizenComplaints(citizenSession);
    }
  }, [
    user,
    profile,
    activePerspective,
    citizenSession,
    loadComplaints,
    loadRegisteredCitizenComplaints,
  ]);

  const handleOpenSignIn = (mode: 'signin' | 'register' = 'signin') => {
    setAuthError(null);
    setAuthModalMode(mode);
  };

  const handleSendVerification = async () => {
    if (!user || user.emailVerified) return;
    setVerificationNotice(null);
    try {
      await sendEmailVerification(user);
      setVerificationNotice('Verification email sent. Check your inbox.');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to send verification email right now.'
      );
    }
  };

  const handleSignOut = async () => {
    setVerificationNotice(null);
    setCitizenSession(null);
    setComplaints([]);
    if (user) {
      await signOut(auth);
    }
  };

  const handleProceedToFile = (data: ExtractedCaseData) => {
    setExtractedCase(data);
    setPortalViewActive(false);
    setActiveTab('file');
  };

  const handleComplaintCreated = async (complaintId: string) => {
    await refreshActiveComplaints();
    setSelectedComplaintId(complaintId);
    setPortalViewActive(false);
    setActiveTab('tracker');
  };

  const handleOpenPortal = (role: PortalRole) => {
    setDatabaseViewActive(false);
    if (portalSession && portalSession.role === role) {
      setPortalViewActive(true);
      return;
    }
    setPortalLoginTarget(role);
  };

  const handlePortalLoginSuccess = (session: PortalSession, nowConfigured: boolean) => {
    setPortalSession(session);
    setPortalViewActive(true);
    setDatabaseViewActive(false);
    setPortalLoginTarget(null);
    if (nowConfigured) {
      setPortalStatus((prev) => ({
        ...prev,
        policeConfigured: session.role === 'police' ? true : prev.policeConfigured,
        lawyerConfigured: session.role === 'lawyer' ? true : prev.lawyerConfigured,
      }));
    }
  };

  const handleExitPortal = async () => {
    setPortalSession(null);
    setPortalViewActive(false);
    await refreshActiveComplaints();
  };

  const handleOpenDatabase = async () => {
    if (databaseSession) {
      setPortalViewActive(false);
      setDatabaseViewActive(true);
      return;
    }
    if (
      user &&
      user.emailVerified &&
      user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    ) {
      try {
        const idToken = await user.getIdToken();
        setDatabaseSession({
          token: idToken,
          username: user.email || 'admin',
          displayName: user.displayName || 'Firebase Administrator',
          authMethod: 'firebase',
        });
        setPortalViewActive(false);
        setDatabaseViewActive(true);
        return;
      } catch {
        // Fall through to modal
      }
    }
    setDatabaseLoginOpen(true);
  };

  const handleDatabaseLoginSuccess = (session: DatabaseSession, nowConfigured: boolean) => {
    setDatabaseSession(session);
    setDatabaseViewActive(true);
    setPortalViewActive(false);
    setDatabaseLoginOpen(false);
    if (nowConfigured) {
      setDatabaseConfigured(true);
    }
  };

  const handleExitDatabase = () => {
    setDatabaseSession(null);
    setDatabaseViewActive(false);
  };

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'intake', label: 'AI Intake' },
    { id: 'file', label: 'File Case' },
    { id: 'tracker', label: 'Track Cases' },
    { id: 'directory', label: 'Legal & Police' },
  ];

  const handleCitizenNavClick = (tabId: ActiveTab) => {
    setPortalViewActive(false);
    setDatabaseViewActive(false);
    setActiveTab(tabId);
  };

  const isStandalonePortal = Boolean(
    (databaseViewActive && databaseSession) || (portalViewActive && portalSession)
  );
  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors duration-150">
      {/* Citizen Header & Toolbar (hidden when Police, Lawyer, or Database Portal is open) */}
      {!isStandalonePortal && (
        <>
          {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
          <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-30 no-print">
            <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand icon + wordmark */}
          <button
            type="button"
            onClick={() => handleCitizenNavClick('intake')}
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 font-display"
          >
            <img
              src="/src/assets/images/case_assist_shield_scales_1797352141606.jpg"
              alt="Case Assist app icon"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover shrink-0 shadow-sm"
            />
            <span>Case Assist</span>
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            {navItems.map((item) => {
              const isSelected = !portalViewActive && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleCitizenNavClick(item.id)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    isSelected
                      ? 'text-indigo-700 dark:text-indigo-400 border-indigo-600 dark:border-indigo-400 font-semibold'
                      : 'border-transparent hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            {user || citizenSession ? (
              <button
                type="button"
                onClick={() => handleCitizenNavClick('file')}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
              >
                New Complaint
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenSignIn('signin')}
                className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Mobile navigation strip */}
        <div className="md:hidden border-t border-slate-100 dark:border-slate-800 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium text-slate-600 dark:text-slate-400">
          {navItems.map((item) => {
            const isSelected = !portalViewActive && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleCitizenNavClick(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 ${
                  isSelected
                    ? 'text-indigo-700 dark:text-indigo-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Workspace Toolbar: Account Info & Light/Dark Theme Switch */}
      <div className="bg-white dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 no-print">
        <div className="max-w-[1440px] mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs">
          {authError ? (
            <div className="text-red-700 dark:text-red-400 font-medium">{authError}</div>
          ) : user ? (
            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {profile?.displayName || user.displayName || user.email}
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">Citizen Account</span>
              {!user.emailVerified && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => void handleSendVerification()}
                    className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 hover:underline font-medium"
                  >
                    <MailCheck className="w-3.5 h-3.5" />
                    Verify Email
                  </button>
                </>
              )}
              {verificationNotice && (
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  · {verificationNotice}
                </span>
              )}
            </div>
          ) : citizenSession ? (
            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {citizenSession.displayName}
              </span>
              <span aria-hidden="true">·</span>
              <span>Registered Account</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500 dark:text-slate-400">{citizenSession.email}</span>
            </div>
          ) : (
            <div className="text-slate-500 dark:text-slate-400">
              Legal Intake & Complaint Assistance Platform
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {!user && !citizenSession && (
              <button
                type="button"
                onClick={() => handleOpenSignIn('register')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 transition-colors whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Register
              </button>
            )}
            {/* Segmented Light / Dark Theme Control */}
            <div
              role="group"
              aria-label="Theme appearance"
              className="inline-flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={theme === 'light'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  theme === 'light'
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Light
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={theme === 'dark'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  theme === 'dark'
                    ? 'bg-slate-950 text-indigo-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark
              </button>
            </div>

            {(user || citizenSession) && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
        </>
      )}

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-8">
        <Suspense
          fallback={
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 flex items-center justify-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
              Loading workspace...
            </div>
          }
        >
          {databaseViewActive && databaseSession ? (
            <DatabaseConsoleView
              session={databaseSession}
              user={user}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onExitDatabase={handleExitDatabase}
            />
          ) : portalViewActive && portalSession?.role === 'police' ? (
            <PoliceDashboard
              session={portalSession}
              user={user}
              profile={profile}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onExitPortal={() => void handleExitPortal()}
              onSyncComplaintLists={refreshActiveComplaints}
            />
          ) : portalViewActive && portalSession?.role === 'lawyer' ? (
            <LawyerDashboard
              session={portalSession}
              user={user}
              profile={profile}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onExitPortal={() => void handleExitPortal()}
              onSyncComplaintLists={refreshActiveComplaints}
            />
          ) : (
            <>
              {activeTab === 'intake' && (
                <AIIntakeWorkspace
                  jurisdiction={jurisdiction}
                  onJurisdictionChange={setJurisdiction}
                  messages={chatMessages}
                  onMessagesChange={setChatMessages}
                  extractedCase={extractedCase}
                  onExtractedCaseChange={setExtractedCase}
                  onProceedToFile={handleProceedToFile}
                />
              )}

              {activeTab === 'file' && (
                <FileComplaintView
                  user={user}
                  citizenSession={citizenSession}
                  profile={profile}
                  jurisdiction={jurisdiction}
                  prefill={extractedCase}
                  professionals={professionals}
                  onSignIn={() => handleOpenSignIn('signin')}
                  onComplaintCreated={(id) => void handleComplaintCreated(id)}
                />
              )}

              {activeTab === 'tracker' && (
                <CaseTrackerView
                  user={user}
                  citizenSession={citizenSession}
                  profile={profile}
                  activePerspective={activePerspective}
                  complaints={complaints}
                  professionals={professionals}
                  selectedComplaintId={selectedComplaintId}
                  loadingComplaints={loadingComplaints}
                  onSelectComplaint={setSelectedComplaintId}
                  onRefreshComplaints={refreshActiveComplaints}
                  onSignIn={() => handleOpenSignIn('signin')}
                  onGoToIntake={() => handleCitizenNavClick('intake')}
                />
              )}

              {activeTab === 'directory' && (
                <DirectoryView
                  user={user}
                  citizenSession={citizenSession}
                  profile={profile}
                  professionals={professionals}
                  myComplaints={complaints}
                  portalSession={portalSession}
                  onOpenPortal={handleOpenPortal}
                  onOpenDatabase={() => void handleOpenDatabase()}
                  onRefreshDirectory={loadDirectory}
                  onRefreshComplaints={refreshActiveComplaints}
                  onSignIn={() => handleOpenSignIn('signin')}
                  onConnectedToCase={(complaintId) => {
                    setSelectedComplaintId(complaintId);
                    setPortalViewActive(false);
                    setActiveTab('tracker');
                  }}
                />
              )}
            </>
          )}
        </Suspense>
      </main>

      {/* Citizen Sign In & Registration Modal */}
      <Suspense fallback={null}>
        {authModalMode && (
          <AuthModal
            initialMode={authModalMode}
            defaultJurisdiction={jurisdiction}
            onClose={() => setAuthModalMode(null)}
            onGoogleSuccess={() => {
              setCitizenSession(null);
              setAuthModalMode(null);
            }}
            onCitizenAuthSuccess={(session) => {
              setCitizenSession(session);
              setAuthModalMode(null);
            }}
          />
        )}

        {/* Portal Login Modal */}
        {portalLoginTarget && (
          <PortalLoginModal
            role={portalLoginTarget}
            configured={
              portalLoginTarget === 'police'
                ? portalStatus.policeConfigured
                : portalStatus.lawyerConfigured
            }
            onSuccess={handlePortalLoginSuccess}
            onClose={() => setPortalLoginTarget(null)}
          />
        )}

        {/* Hidden Database Access Modal */}
        {databaseLoginOpen && (
          <DatabaseLoginModal
            configured={databaseConfigured}
            onSuccess={handleDatabaseLoginSuccess}
            onClose={() => setDatabaseLoginOpen(false)}
          />
        )}
      </Suspense>

      {/* Quiet Citizen Footer (hidden when standalone Police, Lawyer, or Database portal is active) */}
      {!isStandalonePortal && (
        <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 py-5 px-6 no-print">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <Scale className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              <span>Case Assist — Smart Legal Assistance & Complaint Management</span>
            </div>
            <div>
              AI guidance is informational only and does not replace qualified legal representation.
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CaseAssistApp />
    </ErrorBoundary>
  );
}
