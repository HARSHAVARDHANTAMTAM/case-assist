import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Home,
  Info,
  Loader2,
  LogOut,
  MessageSquare,
  Moon,
  Phone,
  PhoneCall,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Send,
  Shield,
  Sparkles,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  COMPLAINT_CATEGORIES,
  type CaseEvidenceItem,
  type ComplaintCategory,
  type ComplaintRecord,
  type ComplaintStatus,
  type ComplaintUrgency,
  type PortalCaseRecord,
  type PortalSession,
  type UserProfile,
} from '../types/case';
import {
  fetchComplaintDetails,
  fetchComplaintsForRole,
  sendCaseMessage,
  updateCaseByOfficial,
} from '../services/firestoreService';
import { PortalEvidencePanel } from './PortalEvidencePanel';
import { resolveOfficialContactByNameOrId } from '../utils/officialRoster';

interface LawyerDashboardProps {
  session: PortalSession;
  user: User | null;
  profile: UserProfile | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onExitPortal: () => void;
  onSyncComplaintLists: () => Promise<void>;
}

type LawyerFilter = 'all' | 'awaiting' | 'active' | 'resolved' | 'withdrawn';

function mapFirestoreToPortalRecord(c: ComplaintRecord): PortalCaseRecord {
  const updatedIso = c.updatedAt?.seconds
    ? new Date(c.updatedAt.seconds * 1000).toISOString()
    : new Date().toISOString();
  return {
    id: c.id,
    caseNumber: c.caseNumber,
    complainantName: c.complainantName,
    complaintRelation: c.complaintRelation || 'Self',
    relatedPersonName: c.relatedPersonName || '',
    citizenPhone: c.citizenPhone || '',
    citizenAddress: c.citizenAddress || '',
    title: c.title,
    category: c.category,
    jurisdiction: c.jurisdiction,
    state: c.state || '',
    district: c.district || '',
    mandal: c.mandal || '',
    village: c.village || '',
    incidentDate: c.incidentDate,
    location: c.location,
    summary: c.summary,
    formalDraft: c.formalDraft,
    urgency: c.urgency,
    status: c.status,
    recommendedAuthority: c.recommendedAuthority,
    legalSections: c.legalSections || [],
    evidenceChecklist: c.evidenceChecklist || [],
    assignedLawyerId: c.assignedLawyerId || '',
    assignedLawyerName: c.assignedLawyerName || '',
    counselCaseRef: c.counselCaseRef || '',
    assignedPoliceId: c.assignedPoliceId || '',
    assignedPoliceName: c.assignedPoliceName || '',
    assignedStationNumber: c.assignedStationNumber || '',
    policeStationRef: c.policeStationRef || '',
    officialNote: c.officialNote || '',
    resolvedBy: c.resolvedBy || '',
    resolvedAtIso: c.resolvedAtIso || '',
    updatedAtIso: updatedIso,
    messages: [],
    timeline: [],
  };
}

export const LawyerDashboard: React.FC<LawyerDashboardProps> = ({
  session,
  user,
  profile,
  theme = 'dark',
  onToggleTheme,
  onExitPortal,
  onSyncComplaintLists,
}) => {
  const [cases, setCases] = useState<PortalCaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<LawyerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [counselNameInput, setCounselNameInput] = useState('Adv. Meera Nair');
  const [counselBarIdInput, setCounselBarIdInput] = useState('BAR/DL/4829/2018');
  const [counselPhoneInput, setCounselPhoneInput] = useState('+91 11-4089-2210');
  const [counselEmailInput, setCounselEmailInput] = useState('meera.nair@caseassist-chambers.in');
  const [counselChamberInput, setCounselChamberInput] = useState(
    'Chamber 412, High Court Lawyers Block-II, New Delhi'
  );
  const [counselRefInput, setCounselRefInput] = useState('');
  const [resolvedByInput, setResolvedByInput] = useState('');
  const [counselNoteInput, setCounselNoteInput] = useState('');
  const [generatedNotice, setGeneratedNotice] = useState('');
  const [draftingNotice, setDraftingNotice] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);

  // Direct Make Counsel Case modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newClientName, setNewClientName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<ComplaintCategory>('Harassment & Abuse');
  const [newUrgency, setNewUrgency] = useState<ComplaintUrgency>('High');
  const [newLocation, setNewLocation] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newCounselName, setNewCounselName] = useState('Adv. Meera Nair');
  const [newCounselPhone, setNewCounselPhone] = useState('+91 11-4089-2210');
  const [newCounselRef, setNewCounselRef] = useState('');
  const [creatingCase, setCreatingCase] = useState(false);

  const [actionBusy, setActionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [msgInput, setMsgInput] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const getPortalToken = useCallback(async () => session.token, [session.token]);

  const loadLawyerBriefs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const response = await fetch('/api/portal/cases', {
        headers: {
          Authorization: `Bearer ${session.token}`,
        },
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to load legal counsel queue.');
      }
      const portalMap = new Map<string, PortalCaseRecord>();
      for (const rec of (data.cases || []) as PortalCaseRecord[]) {
        portalMap.set(rec.id, rec);
      }

      if (user && profile && (profile.role === 'admin' || profile.role === 'lawyer')) {
        const fsCases = await fetchComplaintsForRole(user.uid, 'lawyer');
        for (const c of fsCases) {
          if (!portalMap.has(c.id)) {
            portalMap.set(c.id, mapFirestoreToPortalRecord(c));
          }
        }
      }

      const merged = Array.from(portalMap.values()).sort((a, b) =>
        b.updatedAtIso.localeCompare(a.updatedAtIso)
      );
      setCases(merged);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load legal briefs.');
    } finally {
      setLoading(false);
    }
  }, [session.token, user, profile]);

  useEffect(() => {
    void loadLawyerBriefs();
  }, [loadLawyerBriefs]);

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      const matchesSearch =
        !searchQuery.trim() ||
        c.caseNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.complainantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.category.toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;

      if (filter === 'awaiting') {
        return c.status === 'Submitted' || c.status === 'AI Triaged';
      }
      if (filter === 'active') {
        return (
          c.status === 'Lawyer Assigned' ||
          c.status === 'Police Review' ||
          c.status === 'FIR / Action Initiated'
        );
      }
      if (filter === 'resolved') {
        return c.status === 'Resolved' || c.status === 'Closed';
      }
      if (filter === 'withdrawn') {
        return c.status === 'Withdrawn';
      }
      return true;
    });
  }, [cases, filter, searchQuery]);

  const activeCase = useMemo(
    () => filteredCases.find((c) => c.id === selectedId) || filteredCases[0] || null,
    [filteredCases, selectedId]
  );

  useEffect(() => {
    if (!activeCase) return;
    const lMeta = resolveOfficialContactByNameOrId(
      activeCase.assignedLawyerId || activeCase.assignedLawyerName,
      'lawyer'
    );
    const defaultAdvocate =
      activeCase.assignedLawyerName &&
      !activeCase.assignedLawyerName.toLowerCase().includes('queue')
        ? activeCase.assignedLawyerName
        : lMeta?.name || 'Adv. Meera Nair';
    setCounselNameInput(defaultAdvocate);
    setCounselBarIdInput(
      activeCase.assignedLawyerBarId || lMeta?.badgeOrBarId || 'BAR/DL/4829/2018'
    );
    setCounselPhoneInput(
      activeCase.assignedLawyerPhone || lMeta?.phone || '+91 11-4089-2210'
    );
    setCounselEmailInput(
      activeCase.assignedLawyerEmail || lMeta?.email || 'meera.nair@caseassist-chambers.in'
    );
    setCounselChamberInput(
      activeCase.assignedLawyerChamber ||
        lMeta?.officeLocation ||
        'Chamber 412, High Court Lawyers Block-II, New Delhi'
    );
    setCounselRefInput(activeCase.counselCaseRef || '');
    setResolvedByInput(activeCase.resolvedBy || defaultAdvocate);
    setCounselNoteInput(activeCase.officialNote || '');
    setGeneratedNotice(activeCase.formalDraft || '');
    setActionFeedback(null);
  }, [activeCase?.id]);

  useEffect(() => {
    if (!activeCase || activeCase.timeline.length > 0) return;
    if (!user || !profile || (profile.role !== 'admin' && profile.role !== 'lawyer')) return;

    let cancelled = false;
    const hydrateFsDetails = async () => {
      try {
        const details = await fetchComplaintDetails(activeCase.id);
        if (cancelled) return;
        setCases((prev) =>
          prev.map((item) =>
            item.id === activeCase.id
              ? {
                  ...item,
                  messages: details.messages.map((m) => ({
                    id: m.id,
                    senderName: m.senderName,
                    senderRole: m.senderRole,
                    body: m.body,
                    createdAtIso: m.createdAt?.seconds
                      ? new Date(m.createdAt.seconds * 1000).toISOString()
                      : '',
                  })),
                  timeline: details.timeline.map((t) => ({
                    id: t.id,
                    actorName: t.actorName,
                    actorRole: t.actorRole,
                    status: t.status,
                    note: t.note,
                    createdAtIso: t.createdAt?.seconds
                      ? new Date(t.createdAt.seconds * 1000).toISOString()
                      : '',
                  })),
                }
              : item
          )
        );
      } catch {
        // ignore if unavailable
      }
    };
    void hydrateFsDetails();
    return () => {
      cancelled = true;
    };
  }, [activeCase?.id, user, profile]);

  const stats = useMemo(() => {
    const total = cases.length;
    const awaiting = cases.filter(
      (c) => c.status === 'Submitted' || c.status === 'AI Triaged'
    ).length;
    const activeRep = cases.filter(
      (c) =>
        c.status === 'Lawyer Assigned' ||
        c.status === 'Police Review' ||
        c.status === 'FIR / Action Initiated'
    ).length;
    const resolved = cases.filter(
      (c) => c.status === 'Resolved' || c.status === 'Closed'
    ).length;
    const withdrawn = cases.filter((c) => c.status === 'Withdrawn').length;
    return { total, awaiting, activeRep, resolved, withdrawn };
  }, [cases]);

  const handleGenerateLegalNotice = async () => {
    if (!activeCase || draftingNotice) return;
    setDraftingNotice(true);
    setErrorMsg(null);
    try {
      const response = await fetch('/api/ai/draft-notice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientType: 'legal_notice',
          complainantName: activeCase.complainantName,
          complaintRelation: activeCase.complaintRelation || 'Self',
          relatedPersonName: activeCase.relatedPersonName || '',
          citizenPhone: activeCase.citizenPhone || '',
          citizenAddress: activeCase.citizenAddress || '',
          title: activeCase.title,
          category: activeCase.category,
          jurisdiction: activeCase.jurisdiction,
          incidentDate: activeCase.incidentDate,
          location: activeCase.location,
          summary: activeCase.summary,
          legalSections: activeCase.legalSections,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to draft legal notice.');
      }
      setGeneratedNotice(data.draft || '');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate legal notice.');
    } finally {
      setDraftingNotice(false);
    }
  };

  const handleCreateCounselCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingCase) return;
    setCreatingCase(true);
    setErrorMsg(null);
    setActionFeedback(null);
    try {
      const response = await fetch('/api/portal/lawyer/create-case', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          clientName: newClientName.trim(),
          title: newTitle.trim(),
          category: newCategory,
          urgency: newUrgency,
          location: newLocation.trim() || 'Counsel Chambers',
          summary: newSummary.trim(),
          assignedLawyerName: newCounselName.trim() || 'Adv. Meera Nair',
          assignedLawyerPhone: newCounselPhone.trim() || '+91 11-4089-2210',
          counselCaseRef: newCounselRef.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.caseRecord) {
        throw new Error(data.error || 'Failed to create counsel case.');
      }
      const created = data.caseRecord as PortalCaseRecord;
      setCases((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setFilter('all');
      setShowCreateModal(false);
      setNewClientName('');
      setNewTitle('');
      setNewLocation('');
      setNewSummary('');
      setNewCounselRef('');
      setActionFeedback(
        `Counsel case ${created.caseNumber} (${created.counselCaseRef}) created and assigned to ${created.assignedLawyerName}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create counsel case.');
    } finally {
      setCreatingCase(false);
    }
  };

  const isWithdrawn = Boolean(activeCase && activeCase.status === 'Withdrawn');
  const isResolved = Boolean(
    activeCase &&
      (activeCase.status === 'Resolved' || activeCase.status === 'Closed' || isWithdrawn)
  );
  const hasPendingWithdrawal = Boolean(
    activeCase &&
      (activeCase.status === 'Withdrawal Requested' ||
        activeCase.withdrawalStatus === 'pending')
  );
  const hasCounselNumber = Boolean(activeCase?.counselCaseRef?.trim());

  const handleLawyerAction = async (
    actionType: 'generate_counsel' | 'review' | 'action_taken' | 'resolve' | 'reopen',
    targetStatus: ComplaintStatus,
    defaultNote: string
  ) => {
    if (!activeCase || actionBusy) return;
    if (isResolved && actionType !== 'reopen') return;
    if (actionType === 'generate_counsel' && hasCounselNumber) return;

    const counselActor = counselNameInput.trim() || 'Adv. Meera Nair';
    const counselBar = counselBarIdInput.trim() || 'BAR/DL/4829/2018';
    const counselPhone = counselPhoneInput.trim() || '+91 11-4089-2210';
    const counselEmail = counselEmailInput.trim() || 'meera.nair@caseassist-chambers.in';
    const counselChamber =
      counselChamberInput.trim() || 'Chamber 412, High Court Lawyers Block-II, New Delhi';
    const generatedRef =
      actionType === 'generate_counsel'
        ? counselRefInput.trim() ||
          `CNSL-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
        : activeCase.counselCaseRef || '';
    const resolvedActor =
      actionType === 'resolve' ? resolvedByInput.trim() || counselActor : '';
    const noteToSave =
      actionType === 'reopen'
        ? 'Case reopened by Legal Counsel for further representation.'
        : counselNoteInput.trim() || defaultNote;

    if (generatedRef) setCounselRefInput(generatedRef);
    setCounselNameInput(counselActor);
    setResolvedByInput(actionType === 'reopen' ? '' : resolvedActor || defaultAdvocateFallback(counselActor));
    setCounselNoteInput(noteToSave);
    setActionBusy(true);
    setActionFeedback(null);
    setErrorMsg(null);

    try {
      const response = await fetch(`/api/portal/cases/${activeCase.id}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          actionType,
          status: targetStatus,
          officialNote: noteToSave,
          assignedLawyerName: counselActor,
          assignedLawyerBarId: counselBar,
          assignedLawyerPhone: counselPhone,
          assignedLawyerEmail: counselEmail,
          assignedLawyerChamber: counselChamber,
          counselCaseRef: generatedRef,
          resolvedBy: resolvedActor,
          formalDraft: generatedNotice.trim(),
        }),
      });
      const data = await response.json();
      if (response.ok && data.caseRecord) {
        setCases((prev) =>
          prev.map((c) => (c.id === activeCase.id ? data.caseRecord : c))
        );
      } else if (!response.ok && response.status !== 404) {
        throw new Error(data.error || 'Failed to update brief.');
      }

      if (user && profile && (profile.role === 'admin' || profile.role === 'lawyer')) {
        await updateCaseByOfficial(
          {
            id: activeCase.id,
            caseNumber: activeCase.caseNumber,
            complainantId: '',
            complainantName: activeCase.complainantName,
            title: activeCase.title,
            category: activeCase.category as ComplaintRecord['category'],
            jurisdiction: activeCase.jurisdiction,
            incidentDate: activeCase.incidentDate,
            location: activeCase.location,
            summary: activeCase.summary,
            formalDraft: generatedNotice.trim() || activeCase.formalDraft,
            urgency: activeCase.urgency as ComplaintRecord['urgency'],
            status: activeCase.status as ComplaintStatus,
            recommendedAuthority: activeCase.recommendedAuthority,
            legalSections: activeCase.legalSections,
            evidenceChecklist: activeCase.evidenceChecklist,
            assignedLawyerId: '',
            assignedLawyerName: counselActor,
            counselCaseRef: generatedRef,
            assignedPoliceId: '',
            assignedPoliceName: activeCase.assignedPoliceName,
            assignedStationNumber: activeCase.assignedStationNumber,
            policeStationRef: activeCase.policeStationRef,
            officialNote: activeCase.officialNote,
            resolvedBy: resolvedActor,
          },
          user,
          profile,
          'lawyer',
          {
            status: targetStatus,
            counselCaseRef: generatedRef,
            resolvedBy: resolvedActor,
            isReopen: actionType === 'reopen',
            officialNote: resolvedActor
              ? `${noteToSave} (Resolved by ${resolvedActor})`
              : noteToSave,
          },
          actionType === 'reopen'
            ? `Case reopened by ${counselActor}. ${noteToSave}`
            : resolvedActor
            ? `${generatedRef ? `[Counsel #: ${generatedRef}] ` : ''}${noteToSave} — Resolved by ${resolvedActor}`
            : `${generatedRef ? `[Counsel #: ${generatedRef}] ` : ''}${noteToSave}`
        );
        await onSyncComplaintLists();
      }

      setActionFeedback(
        actionType === 'reopen'
          ? `Case ${activeCase.caseNumber} reopened by ${counselActor}. Counsel actions are enabled.`
          : resolvedActor
          ? `Matter ${activeCase.caseNumber} (${generatedRef || 'Counsel Brief'}) marked ${targetStatus} — Resolved by ${resolvedActor}.`
          : actionType === 'generate_counsel'
          ? `Counsel Number ${generatedRef} generated on ${activeCase.caseNumber}.`
          : `Brief ${activeCase.caseNumber} updated (${targetStatus}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record counsel action.');
    } finally {
      setActionBusy(false);
    }
  };

  function defaultAdvocateFallback(name: string): string {
    return name || 'Adv. Meera Nair';
  }

  const handleSendClientMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase || !msgInput.trim() || sendingMsg) return;
    setSendingMsg(true);
    setErrorMsg(null);
    const body = msgInput.trim();
    try {
      const response = await fetch(`/api/portal/cases/${activeCase.id}/message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ body }),
      });
      const data = await response.json();
      if (response.ok && data.caseRecord) {
        setCases((prev) =>
          prev.map((c) => (c.id === activeCase.id ? data.caseRecord : c))
        );
      }

      if (user && profile && (profile.role === 'admin' || profile.role === 'lawyer')) {
        await sendCaseMessage(activeCase.id, user, profile, 'lawyer', body);
      }
      setMsgInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send consultation note.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleCopyNotice = async () => {
    if (!generatedNotice) return;
    await navigator.clipboard.writeText(generatedNotice);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Advocate Chamber Header */}
      <div className="bg-indigo-950 dark:bg-slate-900 border border-indigo-900 dark:border-slate-800 rounded-2xl p-6 text-white flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
            <Scale className="w-6 h-6 text-indigo-300" />
          </div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-indigo-300">
              Counsel ID: {session.username} · Authorized Advocate Desk
            </div>
            <h1 className="text-xl font-bold tracking-tight font-display">
              Advocate Legal Counsel & Notice Workbench
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-indigo-900/70 dark:bg-slate-800 hover:bg-indigo-800 dark:hover:bg-slate-700 border border-indigo-700/60 dark:border-slate-700 rounded-lg transition-colors"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-300" />
                  Light
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-200" />
                  Dark
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white rounded-lg shadow-sm transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Make Counsel Case
          </button>
          <button
            type="button"
            onClick={() => void loadLawyerBriefs()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-900/70 dark:bg-slate-800 hover:bg-indigo-800 dark:hover:bg-slate-700 border border-indigo-700/60 dark:border-slate-700 rounded-lg transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Briefs
          </button>
          <button
            type="button"
            onClick={onExitPortal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-red-600/90 hover:bg-red-600 text-white rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Exit Lawyer Portal
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Dispatched Legal Briefs
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white font-mono-tabular">
            {stats.total}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Awaiting Counsel Review
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400 font-mono-tabular">
            {stats.awaiting}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Representation
          </div>
          <div className="mt-1 text-2xl font-bold text-indigo-600 dark:text-indigo-400 font-mono-tabular">
            {stats.activeRep}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Resolved Matters
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono-tabular">
            {stats.resolved}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Withdrawn Cases
          </div>
          <div className="mt-1 text-2xl font-bold text-rose-600 dark:text-rose-400 font-mono-tabular">
            {stats.withdrawn}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300 font-medium">
          {errorMsg}
        </div>
      )}

      {/* How Awaiting Counsel & Case Flow Works Guide */}
      <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs no-print">
        <div className="flex items-start gap-2.5 text-indigo-950 dark:text-indigo-200">
          <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">How Awaiting Counsel Works: </span>
            New citizen complaints routed to Legal Counsel or Both appear in{' '}
            <button
              type="button"
              onClick={() => setFilter('awaiting')}
              className="underline font-semibold hover:text-indigo-700 dark:hover:text-indigo-300"
            >
              Awaiting Counsel ({stats.awaiting})
            </button>{' '}
            with status <strong>Submitted</strong> or <strong>AI Triaged</strong>. Open a brief,
            draft the legal notice &amp; confirm your contact info, then use{' '}
            <strong>Generate Counsel Number</strong>, <strong>Review Brief</strong>, or{' '}
            <strong>Action Taken / Save Notice</strong> to move it into{' '}
            <strong>Active Cases</strong>.
          </div>
        </div>
      </div>

      {/* Main Master-Detail Lawyer Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Brief Queue */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden no-print">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search case #, client, category..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `All Briefs (${stats.total})` },
                  { id: 'awaiting', label: `Awaiting Counsel (${stats.awaiting})` },
                  { id: 'active', label: `Active Cases (${stats.activeRep})` },
                  { id: 'resolved', label: `Resolved (${stats.resolved})` },
                  { id: 'withdrawn', label: `Withdrawn (${stats.withdrawn})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                    filter === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading dispatched legal briefs...
              </div>
            ) : filteredCases.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Briefcase className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  No Dispatched Legal Briefs Yet
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Complaints requiring legal counsel or consumer/civil representation appear here
                  automatically once raised.
                </p>
              </div>
            ) : (
              filteredCases.map((item) => {
                const isSelected = activeCase?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40 ring-1 ring-inset ring-indigo-500/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {item.caseNumber}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">{item.urgency}</span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">
                      {item.title}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Client: {item.complainantName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.category}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`font-semibold ${
                          item.status === 'Withdrawn'
                            ? 'text-slate-600 dark:text-slate-400'
                            : item.status === 'Withdrawal Requested'
                            ? 'text-rose-700 dark:text-rose-400'
                            : item.status === 'Resolved' || item.status === 'Closed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-indigo-700 dark:text-indigo-400'
                        }`}
                      >
                        {item.status}
                        {item.counselCaseRef ? ` · ${item.counselCaseRef}` : ''}
                      </span>
                      {item.resolvedBy && (
                        <span
                          className={`font-medium ${
                            item.status === 'Withdrawn'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {item.status === 'Withdrawn'
                            ? `Closed: ${item.withdrawalReviewedBy || item.resolvedBy}`
                            : `Resolved by ${item.resolvedBy}`}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Legal Counsel Workbench */}
        <div className="lg:col-span-8 space-y-6">
          {!activeCase ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <Scale className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Select a Client Brief to Review & Draft Legal Notice
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Citizen complaints needing legal representation or formal legal notices appear here
                as soon as they are filed.
              </p>
            </div>
          ) : (
            <>
              {/* Brief Facts & Statutes */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {activeCase.caseNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeCase.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeCase.jurisdiction}</span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
                      {activeCase.title}
                    </h2>
                    <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                      <span>Client: {activeCase.complainantName}</span>
                      <span>Incident Date: {activeCase.incidentDate}</span>
                      <span>Location: {activeCase.location}</span>
                    </div>
                  </div>

                  <div className="text-right space-y-1">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">
                      Case Stage
                    </div>
                    <div className="text-sm font-bold text-indigo-700 dark:text-indigo-400">
                      {activeCase.status}
                    </div>
                    {activeCase.counselCaseRef && (
                      <div className="text-xs font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                        Counsel No: {activeCase.counselCaseRef}
                      </div>
                    )}
                    {activeCase.assignedStationNumber && (
                      <div className="text-xs font-mono text-amber-700 dark:text-amber-300">
                        Station No: {activeCase.assignedStationNumber}
                      </div>
                    )}
                    {activeCase.policeStationRef && (
                      <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                        FIR No: {activeCase.policeStationRef}
                      </div>
                    )}
                    {activeCase.resolvedBy && (
                      <div
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          activeCase.status === 'Withdrawn'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        <UserCheck className="w-3 h-3" />
                        {activeCase.status === 'Withdrawn'
                          ? `Withdrawal approved by ${activeCase.withdrawalReviewedBy || activeCase.resolvedBy}`
                          : `Resolved by ${activeCase.resolvedBy}`}
                      </div>
                    )}
                  </div>
                </div>

                {/* Citizen Contact & Filing Relation Strip */}
                {(activeCase.complaintRelation ||
                  activeCase.relatedPersonName ||
                  activeCase.citizenPhone ||
                  activeCase.citizenAddress) && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        Relation to Complaint
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {activeCase.complaintRelation || 'Self'}
                        {activeCase.relatedPersonName
                          ? ` — ${activeCase.relatedPersonName}`
                          : ''}
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        Citizen Phone
                      </div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        {activeCase.citizenPhone || 'Not provided'}
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Home className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        Citizen Address
                      </div>
                      <div className="text-slate-800 dark:text-slate-200">
                        {activeCase.citizenAddress || 'Not provided'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Assigned Advocate & Coordinating Investigation Officer Contact Strip */}
                {(() => {
                  const lMeta = resolveOfficialContactByNameOrId(
                    activeCase.assignedLawyerId || activeCase.assignedLawyerName,
                    'lawyer'
                  );
                  const pMeta = resolveOfficialContactByNameOrId(
                    activeCase.assignedPoliceId || activeCase.assignedPoliceName,
                    'police'
                  );
                  const stationNo =
                    activeCase.assignedStationNumber || pMeta?.stationNumber || '';
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/60 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                          <span className="flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                            Assigned Advocate
                          </span>
                          {activeCase.counselCaseRef && (
                            <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                              {activeCase.counselCaseRef}
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {activeCase.assignedLawyerName || 'Pending Advocate Acceptance'}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-0.5">
                          {(activeCase.assignedLawyerBarId || lMeta?.badgeOrBarId) && (
                            <span className="font-mono">
                              Bar: {activeCase.assignedLawyerBarId || lMeta?.badgeOrBarId}
                            </span>
                          )}
                          {(activeCase.assignedLawyerPhone || lMeta?.phone) && (
                            <span className="inline-flex items-center gap-1 font-mono font-semibold">
                              <PhoneCall className="w-3 h-3 text-indigo-700 dark:text-indigo-400" />
                              {activeCase.assignedLawyerPhone || lMeta?.phone}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                          <span className="flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                            Investigation Officer (Police)
                          </span>
                          {stationNo && (
                            <span className="font-mono text-[11px] text-amber-800 dark:text-amber-300">
                              {stationNo}
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {activeCase.assignedPoliceName || 'No police liaison linked'}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-3 gap-y-0.5">
                          {(activeCase.assignedPoliceBadge || pMeta?.badgeOrBarId) && (
                            <span className="font-mono">
                              ID: {activeCase.assignedPoliceBadge || pMeta?.badgeOrBarId}
                            </span>
                          )}
                          {(activeCase.assignedPolicePhone || pMeta?.phone) && (
                            <span className="inline-flex items-center gap-1 font-mono font-semibold">
                              <PhoneCall className="w-3 h-3 text-amber-700 dark:text-amber-400" />
                              {activeCase.assignedPolicePhone || pMeta?.phone}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Client Fact Summary
                  </h3>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                    {activeCase.summary}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Relevant Legal Provisions
                    </h4>
                    {activeCase.legalSections.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Pending statutory assessment.
                      </p>
                    ) : (
                      <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                        {activeCase.legalSections.map((sec, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="text-indigo-500 font-bold">•</span>
                            <span>{sec}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Evidence Checklist
                    </h4>
                    {activeCase.evidenceChecklist.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No checklist items recorded.
                      </p>
                    ) : (
                      <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                        {activeCase.evidenceChecklist.map((ev, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                              ✓
                            </span>
                            <span>{ev}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              {/* AI Legal Notice & Counsel Action Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Advocate Legal Notice & Case Acceptance
                  </h3>
                  <div className="flex items-center gap-2 no-print">
                    <button
                      type="button"
                      disabled={isResolved || draftingNotice}
                      onClick={() => void handleGenerateLegalNotice()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {draftingNotice ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      Draft Advocate Notice (AI)
                    </button>
                    {generatedNotice && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyNotice()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedNotice ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {hasPendingWithdrawal && (
                  <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 text-xs text-rose-900 dark:text-rose-200 space-y-1 no-print">
                    <div className="font-bold">
                      Citizen Withdrawal Requested — Awaiting Police Verification
                    </div>
                    {activeCase.withdrawalReasonCategory && (
                      <div>
                        Reason: {activeCase.withdrawalReasonCategory}
                        {activeCase.withdrawalReasonText
                          ? ` — ${activeCase.withdrawalReasonText}`
                          : ''}
                      </div>
                    )}
                  </div>
                )}

                {isResolved &&
                  (isWithdrawn ? (
                    <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 no-print">
                      <span className="font-bold">Case Withdrawn &amp; Closed by Police</span>
                      {activeCase.withdrawalReviewedBy
                        ? ` (${activeCase.withdrawalReviewedBy})`
                        : ''}
                      . Withdrawn cases cannot be reopened.
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 flex flex-wrap items-center justify-between gap-3 no-print">
                      <div className="text-xs text-emerald-900 dark:text-emerald-200">
                        <span className="font-bold">Matter Resolved</span>
                        {activeCase.resolvedBy ? ` by ${activeCase.resolvedBy}` : ''}. Counsel
                        Number, Review, Action Taken, and Resolve controls are disabled until
                        reopened.
                      </div>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void handleLawyerAction(
                            'reopen',
                            'Lawyer Assigned',
                            'Case reopened by Legal Counsel for further representation.'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-sm transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {actionBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        Reopen Case
                      </button>
                    </div>
                  ))}

                <textarea
                  rows={7}
                  disabled={isResolved}
                  value={generatedNotice}
                  onChange={(e) => setGeneratedNotice(e.target.value)}
                  placeholder="Click 'Draft Advocate Notice (AI)' to generate a formal statutory legal notice for this matter..."
                  className="w-full p-3.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed disabled:opacity-60"
                />

                <div className="space-y-3 pt-1 no-print">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="lawyer-counsel-name"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Counsel / Advocate Name
                      </label>
                      <input
                        id="lawyer-counsel-name"
                        type="text"
                        disabled={isResolved}
                        value={counselNameInput}
                        onChange={(e) => setCounselNameInput(e.target.value)}
                        placeholder="e.g., Adv. Meera Nair"
                        className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="lawyer-counsel-ref"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Counsel Case / Brief Ref
                      </label>
                      <input
                        id="lawyer-counsel-ref"
                        type="text"
                        disabled={isResolved || hasCounselNumber}
                        value={counselRefInput}
                        onChange={(e) => setCounselRefInput(e.target.value)}
                        placeholder="Auto-generated if blank (CNSL-...)"
                        className="w-full px-3.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="lawyer-resolved-by"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Resolved By (When Closing)
                      </label>
                      <input
                        id="lawyer-resolved-by"
                        type="text"
                        disabled={isResolved}
                        value={resolvedByInput}
                        onChange={(e) => setResolvedByInput(e.target.value)}
                        placeholder="Advocate or Mediation Forum"
                        className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="lawyer-bar-id"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Bar Council ID
                      </label>
                      <input
                        id="lawyer-bar-id"
                        type="text"
                        disabled={isResolved}
                        value={counselBarIdInput}
                        onChange={(e) => setCounselBarIdInput(e.target.value)}
                        placeholder="BAR/DL/4829/2018"
                        className="w-full px-3.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="lawyer-phone"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Advocate Contact Phone
                      </label>
                      <input
                        id="lawyer-phone"
                        type="text"
                        disabled={isResolved}
                        value={counselPhoneInput}
                        onChange={(e) => setCounselPhoneInput(e.target.value)}
                        placeholder="+91 11-4089-2210"
                        className="w-full px-3.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="lawyer-chamber"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Chamber / Court Location
                      </label>
                      <input
                        id="lawyer-chamber"
                        type="text"
                        disabled={isResolved}
                        value={counselChamberInput}
                        onChange={(e) => setCounselChamberInput(e.target.value)}
                        placeholder="Chamber address"
                        className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="lawyer-counsel-note"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Counsel Action Note / Resolution Summary
                    </label>
                    <input
                      id="lawyer-counsel-note"
                      type="text"
                      disabled={isResolved}
                      value={counselNoteInput}
                      onChange={(e) => setCounselNoteInput(e.target.value)}
                      placeholder="e.g., Counsel case registered; issuing legal notice with 15-day compliance window or settlement terms."
                      className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                    />
                  </div>

                  {/* Separated Counsel Buttons: 1. Generate Counsel Number | 2. Review Brief | 3. Action Taken | 4. Resolve */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={isResolved || hasCounselNumber || actionBusy}
                      onClick={() =>
                        void handleLawyerAction(
                          'generate_counsel',
                          'Lawyer Assigned',
                          'Counsel reference number generated and brief registered.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {actionBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Scale className="w-3.5 h-3.5" />
                      )}
                      {hasCounselNumber
                        ? `Counsel # Generated (${activeCase.counselCaseRef})`
                        : 'Generate Counsel Number'}
                    </button>

                    <button
                      type="button"
                      disabled={isResolved || actionBusy}
                      onClick={() =>
                        void handleLawyerAction(
                          'review',
                          activeCase.status === 'Submitted'
                            ? 'AI Triaged'
                            : (activeCase.status as ComplaintStatus),
                          'Advocate completed preliminary brief review and statutory verification.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-200 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-700 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Review Brief
                    </button>

                    <button
                      type="button"
                      disabled={isResolved || actionBusy}
                      onClick={() =>
                        void handleLawyerAction(
                          'action_taken',
                          'Lawyer Assigned',
                          'Legal action taken: formal counsel notice saved and representation initiated.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Action Taken / Save Notice
                    </button>

                    <button
                      type="button"
                      disabled={isResolved || actionBusy}
                      onClick={() =>
                        void handleLawyerAction(
                          'resolve',
                          'Resolved',
                          'Legal dispute settled / counsel representation completed.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Resolved (Record Resolved By)
                    </button>
                  </div>

                  {actionFeedback && (
                    <div className="px-3.5 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 font-medium">
                      {actionFeedback}
                    </div>
                  )}
                </div>
              </div>

              {/* Advocate Evidence Vault (View Citizen & Police Evidence + Upload Legal Notice / Court Filings) */}
              <PortalEvidencePanel
                caseId={activeCase.id}
                initialItems={activeCase.evidenceItems || []}
                canUpload={!isResolved}
                canDeleteAll={!isResolved}
                defaultCategoryLabel="Legal Notice / Court Filing"
                heading="Legal Evidence & Counsel Filings"
                subtitle="Review evidence submitted by the client or police, and upload signed legal notices, Vakalatnama, or court filings."
                getBearerToken={getPortalToken}
                onEvidenceChanged={(next: CaseEvidenceItem[]) => {
                  setCases((prev) =>
                    prev.map((c) =>
                      c.id === activeCase.id ? { ...c, evidenceItems: next } : c
                    )
                  );
                }}
              />

              {/* Client Consultation & Timeline */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 no-print">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      Client Consultation Messages
                    </h3>
                    <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                      {activeCase.messages.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          No messages yet. Send legal consultation guidance or document requests to
                          the citizen.
                        </p>
                      ) : (
                        activeCase.messages.map((m) => (
                          <div
                            key={m.id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {m.senderName}
                              </span>
                              <span className="uppercase font-mono">{m.senderRole}</span>
                            </div>
                            <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                              {m.body}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <form onSubmit={(e) => void handleSendClientMessage(e)} className="flex gap-2">
                    <input
                      type="text"
                      value={msgInput}
                      onChange={(e) => setMsgInput(e.target.value)}
                      placeholder="Send legal counsel note to client..."
                      className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={sendingMsg || !msgInput.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </form>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    Brief Progress Timeline
                  </h3>
                  <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                    {activeCase.timeline.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Timeline initialized upon complaint filing.
                      </p>
                    ) : (
                      activeCase.timeline.map((evt) => (
                        <div
                          key={evt.id}
                          className="border-l-2 border-indigo-200 dark:border-indigo-800 pl-3 space-y-0.5"
                        >
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            {evt.status}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {evt.actorName} ({evt.actorRole})
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300">{evt.note}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create Direct Counsel Case Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-counsel-case-title"
        >
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-indigo-950 dark:bg-slate-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Scale className="w-5 h-5 text-indigo-300" />
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-indigo-300">
                    Advocate Chamber Intake
                  </div>
                  <h2 id="create-counsel-case-title" className="text-base font-bold">
                    Make New Counsel Case
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
                aria-label="Close counsel case modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateCounselCase(e)} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Client Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    placeholder="Client full name"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Lead Counsel Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newCounselName}
                    onChange={(e) => setNewCounselName(e.target.value)}
                    placeholder="Adv. Name"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Advocate Contact Phone
                </label>
                <input
                  type="text"
                  value={newCounselPhone}
                  onChange={(e) => setNewCounselPhone(e.target.value)}
                  placeholder="+91 11-4089-2210"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Counsel Case Title
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Workplace Harassment Notice & Interim Protection"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as ComplaintCategory)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {COMPLAINT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Urgency
                  </label>
                  <select
                    value={newUrgency}
                    onChange={(e) => setNewUrgency(e.target.value as ComplaintUrgency)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="Low">Low</option>
                    <option value="Standard">Standard</option>
                    <option value="High">High</option>
                    <option value="Emergency">Emergency</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Counsel Ref (Optional)
                  </label>
                  <input
                    type="text"
                    value={newCounselRef}
                    onChange={(e) => setNewCounselRef(e.target.value)}
                    placeholder="Auto-generated"
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Jurisdiction / Court / City
                </label>
                <input
                  type="text"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="e.g., High Court / District Consumer Commission, Hyderabad"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Brief Factual Summary & Legal Relief Sought
                </label>
                <textarea
                  rows={4}
                  required
                  value={newSummary}
                  onChange={(e) => setNewSummary(e.target.value)}
                  placeholder="Summarize key facts, opponent details, and legal action requested..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingCase}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-50"
                >
                  {creatingCase ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  Create Counsel Case
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
