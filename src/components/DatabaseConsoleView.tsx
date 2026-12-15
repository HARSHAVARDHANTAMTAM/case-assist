import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Database,
  FileText,
  FolderKanban,
  Loader2,
  LogOut,
  Moon,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../firebase';
import {
  deleteDatabaseUserRecord,
  fetchAllUsersFromFirestore,
  fetchDatabaseOverview,
  fetchRoleRequests,
  reviewRoleRequest,
  updateDatabaseUserRecord,
  updateFirestoreUserRole,
} from '../services/firestoreService';
import type {
  DatabaseOverviewResponse,
  DatabaseSession,
  DatabaseUserRecord,
  PortalCaseRecord,
  RoleRequest,
  UserRole,
} from '../types/case';

interface DatabaseConsoleViewProps {
  session: DatabaseSession;
  user: User | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onExitDatabase: () => void;
}

type ConsoleTab = 'users' | 'cases' | 'requests';

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function timestampToIso(ts?: unknown): string {
  if (!ts || typeof ts !== 'object') return '';
  const maybeSeconds = (ts as { seconds?: number }).seconds;
  if (typeof maybeSeconds === 'number') {
    return new Date(maybeSeconds * 1000).toISOString();
  }
  return '';
}

export const DatabaseConsoleView: React.FC<DatabaseConsoleViewProps> = ({
  session,
  user,
  theme = 'dark',
  onToggleTheme,
  onExitDatabase,
}) => {
  const [activeTab, setActiveTab] = useState<ConsoleTab>('users');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [overview, setOverview] = useState<DatabaseOverviewResponse | null>(null);
  const [firestoreUsers, setFirestoreUsers] = useState<DatabaseUserRecord[]>([]);
  const [roleRequests, setRoleRequests] = useState<RoleRequest[]>([]);

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [providerFilter, setProviderFilter] = useState<'all' | 'google' | 'email'>('all');
  const [caseSearch, setCaseSearch] = useState('');
  const [caseStatusFilter, setCaseStatusFilter] = useState<
    'all' | 'open' | 'resolved' | 'withdrawn'
  >('all');

  // Inline user editing / deleting
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editJurisdiction, setEditJurisdiction] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('citizen');
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [reviewingReqId, setReviewingReqId] = useState<string | null>(null);

  const isFirebaseAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const authToken =
        session.authMethod === 'firebase' && user
          ? await user.getIdToken()
          : session.token;

      const serverOverview = (await fetchDatabaseOverview(
        authToken
      )) as DatabaseOverviewResponse;
      setOverview(serverOverview);

      if (isFirebaseAdmin && user) {
        const [fsUsersRaw, reqs] = await Promise.all([
          fetchAllUsersFromFirestore().catch(() => []),
          fetchRoleRequests(user.uid, true).catch(() => []),
        ]);
        const mappedFs: DatabaseUserRecord[] = fsUsersRaw.map((u) => ({
          uid: u.uid,
          email: u.email || '',
          displayName: u.displayName,
          role: u.role,
          jurisdiction: u.jurisdiction,
          barOrBadgeId: u.barOrBadgeId,
          authProvider: u.authProvider || 'google',
          source: 'firestore',
          casesCount: serverOverview.cases.filter(
            (c) => c.complainantName === u.displayName
          ).length,
          createdAtIso: timestampToIso(u.createdAt),
          lastActiveIso: timestampToIso(u.updatedAt),
        }));
        setFirestoreUsers(mappedFs);
        setRoleRequests(reqs);
      } else {
        setFirestoreUsers([]);
        setRoleRequests([]);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load database records.'
      );
    } finally {
      setLoading(false);
    }
  }, [isFirebaseAdmin, session.authMethod, session.token, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const mergedUsers = useMemo(() => {
    const byUid = new Map<string, DatabaseUserRecord>();
    for (const u of overview?.users || []) {
      byUid.set(u.uid, u);
    }
    for (const fu of firestoreUsers) {
      const existing = byUid.get(fu.uid);
      if (existing) {
        byUid.set(fu.uid, {
          ...existing,
          role: fu.role || existing.role,
          email: existing.email || fu.email,
          barOrBadgeId: fu.barOrBadgeId || existing.barOrBadgeId,
          source: 'firestore',
          casesCount: Math.max(existing.casesCount, fu.casesCount),
          createdAtIso: existing.createdAtIso || fu.createdAtIso,
          lastActiveIso: existing.lastActiveIso || fu.lastActiveIso,
        });
      } else {
        byUid.set(fu.uid, fu);
      }
    }
    return Array.from(byUid.values()).sort((a, b) =>
      (b.lastActiveIso || b.createdAtIso || '').localeCompare(
        a.lastActiveIso || a.createdAtIso || ''
      )
    );
  }, [overview?.users, firestoreUsers]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return mergedUsers.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (providerFilter !== 'all' && u.authProvider !== providerFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        u.jurisdiction.toLowerCase().includes(q)
      );
    });
  }, [mergedUsers, userSearch, roleFilter, providerFilter]);

  const caseCategoryCounts = useMemo(() => {
    const cases: PortalCaseRecord[] = overview?.cases || [];
    const resolved = cases.filter(
      (c) => c.status === 'Resolved' || c.status === 'Closed'
    ).length;
    const withdrawn = cases.filter((c) => c.status === 'Withdrawn').length;
    const open = cases.length - resolved - withdrawn;
    return { total: cases.length, open, resolved, withdrawn };
  }, [overview?.cases]);

  const filteredCases = useMemo(() => {
    const cases: PortalCaseRecord[] = overview?.cases || [];
    const q = caseSearch.trim().toLowerCase();
    return cases.filter((c) => {
      if (caseStatusFilter === 'resolved') {
        if (c.status !== 'Resolved' && c.status !== 'Closed') return false;
      } else if (caseStatusFilter === 'withdrawn') {
        if (c.status !== 'Withdrawn') return false;
      } else if (caseStatusFilter === 'open') {
        if (c.status === 'Resolved' || c.status === 'Closed' || c.status === 'Withdrawn') {
          return false;
        }
      }
      if (!q) return true;
      return (
        c.caseNumber.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.complainantName.toLowerCase().includes(q) ||
        (c.relatedPersonName || '').toLowerCase().includes(q) ||
        (c.complaintRelation || '').toLowerCase().includes(q) ||
        (c.citizenPhone || '').toLowerCase().includes(q) ||
        (c.citizenAddress || '').toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.status.toLowerCase().includes(q) ||
        (c.district || '').toLowerCase().includes(q) ||
        (c.assignedStationNumber || '').toLowerCase().includes(q)
      );
    });
  }, [overview?.cases, caseSearch, caseStatusFilter]);

  const handleStartEdit = (u: DatabaseUserRecord) => {
    setEditingUid(u.uid);
    setEditName(u.displayName);
    setEditJurisdiction(u.jurisdiction);
    setEditRole(u.role);
    setConfirmDeleteUid(null);
    setNoticeMsg(null);
  };

  const handleSaveUser = async (target: DatabaseUserRecord) => {
    if (!editName.trim()) return;
    setSavingUid(target.uid);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const authToken =
        session.authMethod === 'firebase' && user
          ? await user.getIdToken()
          : session.token;

      if (target.source === 'server_db' || target.source === 'synced') {
        await updateDatabaseUserRecord(authToken, target.uid, {
          displayName: editName.trim(),
          jurisdiction: editJurisdiction.trim(),
        });
      }

      if (isFirebaseAdmin && target.source === 'firestore') {
        await updateFirestoreUserRole(target.uid, {
          role: editRole,
          jurisdiction: editJurisdiction.trim(),
        });
        await updateDatabaseUserRecord(authToken, target.uid, {
          displayName: editName.trim(),
          jurisdiction: editJurisdiction.trim(),
        }).catch(() => undefined);
      }

      setEditingUid(null);
      setNoticeMsg(`Updated database record for ${editName.trim()}.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save user changes.');
    } finally {
      setSavingUid(null);
    }
  };

  const handleDeleteUser = async (uid: string) => {
    setSavingUid(uid);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const authToken =
        session.authMethod === 'firebase' && user
          ? await user.getIdToken()
          : session.token;
      await deleteDatabaseUserRecord(authToken, uid);
      setConfirmDeleteUid(null);
      setNoticeMsg('Removed user account from server database.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete user record.');
    } finally {
      setSavingUid(null);
    }
  };

  const handleReviewRoleReq = async (
    reqItem: RoleRequest,
    decision: 'approved' | 'rejected'
  ) => {
    setReviewingReqId(reqItem.id);
    setErrorMsg(null);
    try {
      await reviewRoleRequest(reqItem, decision);
      setNoticeMsg(`Role request for ${reqItem.displayName} ${decision}.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to review role request.');
    } finally {
      setReviewingReqId(null);
    }
  };

  const computedTotalUsers = Math.max(mergedUsers.length, overview?.stats.totalUsers || 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white font-display">
                System Database Console
              </h1>
              <span className="text-[11px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded-md">
                {session.authMethod === 'firebase' ? 'Firebase Admin' : session.username}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Direct view of registered citizen accounts, Google users, and active complaint records.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  Light
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-600" />
                  Dark
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onExitDatabase}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Exit Database
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Total Users in DB
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {computedTotalUsers}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <FolderKanban className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            Total Cases
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {overview?.stats.totalCases ?? 0}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <FolderKanban className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Active Cases
          </div>
          <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">
            {overview?.stats.openCases ?? caseCategoryCounts.open}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Resolved Cases
          </div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {overview?.stats.resolvedCases ?? caseCategoryCounts.resolved}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <X className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            Withdrawn Cases
          </div>
          <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">
            {overview?.stats.withdrawnCases ?? caseCategoryCounts.withdrawn}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            Evidence Files
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {overview?.stats.totalEvidenceFiles ?? 0}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl px-4 py-3 text-xs font-medium text-red-800 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {noticeMsg}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
            activeTab === 'users'
              ? 'bg-indigo-600 text-white'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          Users Database ({mergedUsers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cases')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
            activeTab === 'cases'
              ? 'bg-indigo-600 text-white'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          Complaints Table ({overview?.cases.length ?? 0})
        </button>
        {isFirebaseAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('requests')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === 'requests'
                ? 'bg-indigo-600 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Role Requests ({roleRequests.length})
          </button>
        )}
      </div>

      {/* Users Table */}
      {activeTab === 'users' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search users by name, email, UID, or jurisdiction..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                className="text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-100"
              >
                <option value="all">All Roles</option>
                <option value="citizen">Citizen</option>
                <option value="lawyer">Lawyer</option>
                <option value="police">Police</option>
                <option value="admin">Admin</option>
              </select>
              <select
                value={providerFilter}
                onChange={(e) =>
                  setProviderFilter(e.target.value as 'all' | 'google' | 'email')
                }
                className="text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-100"
              >
                <option value="all">All Sign-In Types</option>
                <option value="google">Google Auth</option>
                <option value="email">Email / Password</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              Loading user database...
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching user records found in database.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                    <th className="py-3 px-4">User / UID</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Role &amp; Auth</th>
                    <th className="py-3 px-4">Jurisdiction</th>
                    <th className="py-3 px-4">Cases</th>
                    <th className="py-3 px-4">Last Active</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUsers.map((u) => {
                    const isEditing = editingUid === u.uid;
                    const isConfirmingDel = confirmDeleteUid === u.uid;
                    const isPrimaryAdmin =
                      u.email.toLowerCase() === ADMIN_EMAIL.toLowerCase();

                    return (
                      <tr
                        key={u.uid}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-3 px-4 align-top">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-indigo-400 rounded-md"
                            />
                          ) : (
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {u.displayName}
                            </div>
                          )}
                          <div className="font-mono text-[10px] text-slate-400 mt-0.5">
                            {u.uid}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top text-slate-700 dark:text-slate-300">
                          {u.email || <span className="text-slate-400">—</span>}
                        </td>

                        <td className="py-3 px-4 align-top">
                          {isEditing && isFirebaseAdmin && u.source === 'firestore' ? (
                            <select
                              value={editRole}
                              onChange={(e) => setEditRole(e.target.value as UserRole)}
                              className="px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-indigo-400 rounded-md"
                            >
                              <option value="citizen">citizen</option>
                              <option value="lawyer">lawyer</option>
                              <option value="police">police</option>
                              <option value="admin">admin</option>
                            </select>
                          ) : (
                            <div className="capitalize font-semibold text-slate-800 dark:text-slate-200">
                              {u.role}
                            </div>
                          )}
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {u.authProvider === 'google' ? 'Google Auth' : 'Email / Password'} ·{' '}
                            {u.source}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top text-slate-600 dark:text-slate-300">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editJurisdiction}
                              onChange={(e) => setEditJurisdiction(e.target.value)}
                              className="w-full px-2 py-1 text-xs bg-white dark:bg-slate-900 border border-indigo-400 rounded-md"
                            />
                          ) : (
                            u.jurisdiction || '—'
                          )}
                        </td>

                        <td className="py-3 px-4 align-top font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {u.casesCount}
                        </td>

                        <td className="py-3 px-4 align-top text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatShortDate(u.lastActiveIso || u.createdAtIso)}
                        </td>

                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={savingUid === u.uid}
                                onClick={() => void handleSaveUser(u)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md"
                              >
                                <Check className="w-3 h-3" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUid(null)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-md"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : isConfirmingDel ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={savingUid === u.uid}
                                onClick={() => void handleDeleteUser(u.uid)}
                                className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUid(null)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-md"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleStartEdit(u)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                              {!isPrimaryAdmin && u.source !== 'firestore' && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUid(u.uid)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-slate-200 dark:border-slate-700 rounded-md"
                                  title="Delete user record"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Cases Table */}
      {activeTab === 'cases' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={caseSearch}
                onChange={(e) => setCaseSearch(e.target.value)}
                placeholder="Search case number, title, complainant, station, or district..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="inline-flex flex-wrap p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg gap-1">
              {(
                [
                  { id: 'all', label: `All (${caseCategoryCounts.total})` },
                  { id: 'open', label: `Active (${caseCategoryCounts.open})` },
                  { id: 'resolved', label: `Resolved (${caseCategoryCounts.resolved})` },
                  { id: 'withdrawn', label: `Withdrawn (${caseCategoryCounts.withdrawn})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCaseStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    caseStatusFilter === tab.id
                      ? 'bg-white dark:bg-slate-950 text-indigo-700 dark:text-indigo-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredCases.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No case records match your search.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                    <th className="py-3 px-4">Case No. &amp; Title</th>
                    <th className="py-3 px-4">Complainant</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Location / Station</th>
                    <th className="py-3 px-4">FIR / Counsel Refs</th>
                    <th className="py-3 px-4">Evidence</th>
                    <th className="py-3 px-4">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredCases.map((c) => (
                    <tr
                      key={c.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                          {c.caseNumber}
                        </div>
                        <div className="font-semibold text-slate-900 dark:text-white mt-0.5 max-w-xs">
                          {c.title}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">{c.category}</div>
                      </td>
                      <td className="py-3 px-4 align-top text-slate-700 dark:text-slate-300 space-y-0.5 max-w-[220px]">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {c.complainantName}
                        </div>
                        {(c.complaintRelation || c.relatedPersonName) && (
                          <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
                            {c.complaintRelation || 'Self'}
                            {c.relatedPersonName ? `: ${c.relatedPersonName}` : ''}
                          </div>
                        )}
                        {c.citizenPhone && (
                          <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400">
                            {c.citizenPhone}
                          </div>
                        )}
                        {c.citizenAddress && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2">
                            {c.citizenAddress}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <span
                          className={`font-semibold ${
                            c.status === 'Withdrawn'
                              ? 'text-rose-700 dark:text-rose-400'
                              : c.status === 'Resolved' || c.status === 'Closed'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {c.status}
                        </span>
                        {c.resolvedBy && (
                          <div
                            className={`text-[10px] mt-0.5 ${
                              c.status === 'Withdrawn'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {c.status === 'Withdrawn'
                              ? `Approved by ${c.withdrawalReviewedBy || c.resolvedBy}`
                              : `By ${c.resolvedBy}`}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top text-slate-600 dark:text-slate-300">
                        <div>
                          {[c.district, c.state].filter(Boolean).join(', ') || c.location}
                        </div>
                        {c.assignedStationNumber && (
                          <div className="font-mono text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">
                            Station: {c.assignedStationNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top font-mono text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5">
                        <div>FIR: {c.policeStationRef || '—'}</div>
                        <div>Counsel: {c.counselCaseRef || '—'}</div>
                      </td>
                      <td className="py-3 px-4 align-top font-mono">
                        {c.evidenceItems?.length ?? 0}
                      </td>
                      <td className="py-3 px-4 align-top text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatShortDate(c.updatedAtIso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Role Requests Tab (Firebase Admin only) */}
      {activeTab === 'requests' && isFirebaseAdmin && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          {roleRequests.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No verification requests in Firestore.
            </div>
          ) : (
            roleRequests.map((reqItem) => (
              <div
                key={reqItem.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {reqItem.displayName}{' '}
                    <span className="text-xs font-mono text-indigo-600 dark:text-indigo-400">
                      ({reqItem.requestedRole})
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    Credential: <span className="font-mono">{reqItem.credentialNumber}</span> ·{' '}
                    {reqItem.organization} · {reqItem.jurisdiction}
                  </div>
                  <div className="text-[11px] text-slate-400">Status: {reqItem.status}</div>
                </div>
                {reqItem.status === 'pending' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={reviewingReqId === reqItem.id}
                      onClick={() => void handleReviewRoleReq(reqItem, 'approved')}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={reviewingReqId === reqItem.id}
                      onClick={() => void handleReviewRoleReq(reqItem, 'rejected')}
                      className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
