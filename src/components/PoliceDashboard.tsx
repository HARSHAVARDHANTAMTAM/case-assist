import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  FileCheck2,
  FileX2,
  Home,
  Loader2,
  LogOut,
  MessageSquare,
  Moon,
  Phone,
  PhoneCall,
  Printer,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Send,
  Shield,
  ShieldAlert,
  Sun,
  Users,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  type CaseEvidenceItem,
  type ComplaintRecord,
  type ComplaintStatus,
  type PortalCaseRecord,
  type PortalSession,
  type UserProfile,
} from '../types/case';
import {
  fetchComplaintDetails,
  fetchComplaintsForRole,
  reviewWithdrawalByPolice,
  sendCaseMessage,
  updateCaseByOfficial,
} from '../services/firestoreService';
import { PortalEvidencePanel } from './PortalEvidencePanel';
import { resolveOfficialContactByNameOrId } from '../utils/officialRoster';
import { resolveJurisdictionalPoliceStation } from '../data/indiaLocations';

interface PoliceDashboardProps {
  session: PortalSession;
  user: User | null;
  profile: UserProfile | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onExitPortal: () => void;
  onSyncComplaintLists: () => Promise<void>;
}

type PoliceFilter =
  | 'all'
  | 'urgent'
  | 'awaiting'
  | 'fir_active'
  | 'withdraw_requests'
  | 'resolved'
  | 'withdrawn';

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
    withdrawalStatus: c.withdrawalStatus || 'none',
    withdrawalReasonCategory: c.withdrawalReasonCategory || '',
    withdrawalReasonText: c.withdrawalReasonText || '',
    withdrawalRequestedAtIso: c.withdrawalRequestedAtIso || '',
    withdrawalReviewedBy: c.withdrawalReviewedBy || '',
    withdrawalReviewNote: c.withdrawalReviewNote || '',
    withdrawalReviewedAtIso: c.withdrawalReviewedAtIso || '',
    updatedAtIso: updatedIso,
    messages: [],
    timeline: [],
  };
}

export const PoliceDashboard: React.FC<PoliceDashboardProps> = ({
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
  const [filter, setFilter] = useState<PoliceFilter>('all');
  const [stationFilter, setStationFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [firRefInput, setFirRefInput] = useState('');
  const [stationNumberInput, setStationNumberInput] = useState('');
  const [ioNameInput, setIoNameInput] = useState('Insp. K.S. Raghavan, IPS');
  const [ioBadgeInput, setIoBadgeInput] = useState('IPS-TN-2014-884');
  const [ioPhoneInput, setIoPhoneInput] = useState('112 / +91 11-2349-0100');
  const [ioStationInput, setIoStationInput] = useState(
    'Central Grievance & Zero-FIR Cell, Police HQ Desk'
  );
  const [officialNoteInput, setOfficialNoteInput] = useState('');
  const [withdrawReviewNoteInput, setWithdrawReviewNoteInput] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [msgInput, setMsgInput] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [copiedDraft, setCopiedDraft] = useState(false);

  const getPortalToken = useCallback(async () => session.token, [session.token]);

  const loadPoliceQueue = useCallback(async () => {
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
        throw new Error(data.error || 'Failed to load police dispatch queue.');
      }
      const portalMap = new Map<string, PortalCaseRecord>();
      for (const rec of (data.cases || []) as PortalCaseRecord[]) {
        portalMap.set(rec.id, rec);
      }

      if (user && profile && (profile.role === 'admin' || profile.role === 'police')) {
        const fsCases = await fetchComplaintsForRole(user.uid, 'police');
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load cases.');
    } finally {
      setLoading(false);
    }
  }, [session.token, user, profile]);

  useEffect(() => {
    void loadPoliceQueue();
  }, [loadPoliceQueue]);

  const stationOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cases) {
      if (c.assignedStationNumber) {
        const label = c.district
          ? `${c.assignedStationNumber} (${c.mandal || c.district}, ${c.state || ''})`
          : c.assignedStationNumber;
        map.set(c.assignedStationNumber, label);
      }
    }
    return Array.from(map.entries());
  }, [cases]);

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (stationFilter !== 'all' && c.assignedStationNumber !== stationFilter) {
        return false;
      }

      const matchesSearch =
        !searchQuery.trim() ||
        c.caseNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.complainantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.district || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.mandal || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.assignedStationNumber || '').toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;

      if (filter === 'urgent') {
        return c.urgency === 'Emergency' || c.urgency === 'High';
      }
      if (filter === 'awaiting') {
        return (
          c.status === 'Submitted' ||
          c.status === 'AI Triaged' ||
          c.status === 'Lawyer Assigned'
        );
      }
      if (filter === 'fir_active') {
        return c.status === 'Police Review' || c.status === 'FIR / Action Initiated';
      }
      if (filter === 'withdraw_requests') {
        return c.status === 'Withdrawal Requested' || c.withdrawalStatus === 'pending';
      }
      if (filter === 'resolved') {
        return c.status === 'Resolved' || c.status === 'Closed';
      }
      if (filter === 'withdrawn') {
        return c.status === 'Withdrawn';
      }
      return true;
    });
  }, [cases, filter, stationFilter, searchQuery]);

  const activeCase = useMemo(
    () => filteredCases.find((c) => c.id === selectedId) || filteredCases[0] || null,
    [filteredCases, selectedId]
  );

  useEffect(() => {
    if (!activeCase) return;
    const dynStation =
      activeCase.state && activeCase.district && activeCase.mandal
        ? resolveJurisdictionalPoliceStation(
            activeCase.state,
            activeCase.district,
            activeCase.mandal,
            activeCase.village
          )
        : null;
    const pMeta =
      dynStation ||
      resolveOfficialContactByNameOrId(
        activeCase.assignedPoliceId || activeCase.assignedPoliceName,
        'police'
      );
    const defaultOfficer =
      activeCase.assignedPoliceName &&
      !activeCase.assignedPoliceName.toLowerCase().includes('queue')
        ? activeCase.assignedPoliceName
        : pMeta?.name || 'Insp. K.S. Raghavan, IPS';
    setFirRefInput(activeCase.policeStationRef || '');
    setStationNumberInput(
      activeCase.assignedStationNumber || pMeta?.stationNumber || 'PS-HQ-100'
    );
    setIoNameInput(defaultOfficer);
    setIoBadgeInput(
      activeCase.assignedPoliceBadge || pMeta?.badgeOrBarId || 'IPS-TN-2014-884'
    );
    setIoPhoneInput(
      activeCase.assignedPolicePhone || pMeta?.phone || '112 / +91 11-2349-0100'
    );
    setIoStationInput(
      activeCase.assignedPoliceStation ||
        pMeta?.officeLocation ||
        'Central Grievance & Zero-FIR Cell, Police HQ Desk'
    );
    setOfficialNoteInput(activeCase.officialNote || '');
    setWithdrawReviewNoteInput('');
    setActionFeedback(null);
  }, [activeCase?.id]);

  // If official Firestore access is available and portal record had no timeline loaded yet, hydrate details
  useEffect(() => {
    if (!activeCase || activeCase.timeline.length > 0) return;
    if (!user || !profile || (profile.role !== 'admin' && profile.role !== 'police')) return;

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
        // ignore if Firestore details unavailable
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
    const firCount = cases.filter((c) => c.status === 'FIR / Action Initiated').length;
    const withdrawPending = cases.filter(
      (c) => c.status === 'Withdrawal Requested' || c.withdrawalStatus === 'pending'
    ).length;
    const resolved = cases.filter(
      (c) => c.status === 'Resolved' || c.status === 'Closed'
    ).length;
    const withdrawn = cases.filter((c) => c.status === 'Withdrawn').length;
    return { total, awaiting, firCount, withdrawPending, resolved, withdrawn };
  }, [cases]);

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
  const hasFirNumber = Boolean(activeCase?.policeStationRef?.trim());

  const handlePoliceAction = async (
    actionType: 'generate_fir' | 'review' | 'action_taken' | 'resolve' | 'reopen',
    targetStatus: ComplaintStatus,
    defaultNote: string
  ) => {
    if (!activeCase || actionBusy) return;
    if (isResolved && actionType !== 'reopen') return;
    if (actionType === 'generate_fir' && hasFirNumber) return;

    const generatedRef =
      actionType === 'generate_fir'
        ? firRefInput.trim() ||
          `FIR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
        : activeCase.policeStationRef || '';
    const resolvedStationNo =
      stationNumberInput.trim() ||
      activeCase.assignedStationNumber ||
      `PS-IND-${Math.floor(100 + Math.random() * 899)}`;
    const noteToSave =
      actionType === 'reopen'
        ? 'Case reopened by Police Station for further investigation.'
        : officialNoteInput.trim() || defaultNote;

    const ioActor = ioNameInput.trim() || 'Insp. K.S. Raghavan, IPS';
    const ioBadge = ioBadgeInput.trim() || 'IPS-TN-2014-884';
    const ioPhone = ioPhoneInput.trim() || '112 / +91 11-2349-0100';
    const ioStation =
      ioStationInput.trim() || 'Central Grievance & Zero-FIR Cell, Police HQ Desk';

    if (generatedRef) setFirRefInput(generatedRef);
    setStationNumberInput(resolvedStationNo);
    setIoNameInput(ioActor);
    setOfficialNoteInput(noteToSave);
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
          policeStationRef: generatedRef,
          assignedStationNumber: resolvedStationNo,
          officialNote: noteToSave,
          assignedPoliceName: ioActor,
          assignedPoliceBadge: ioBadge,
          assignedPolicePhone: ioPhone,
          assignedPoliceStation: ioStation,
          resolvedBy: actionType === 'resolve' ? ioActor : '',
        }),
      });
      const data = await response.json();
      if (response.ok && data.caseRecord) {
        setCases((prev) =>
          prev.map((c) => (c.id === activeCase.id ? data.caseRecord : c))
        );
      } else if (!response.ok && response.status !== 404) {
        throw new Error(data.error || 'Failed to update case status.');
      }

      if (user && profile && (profile.role === 'admin' || profile.role === 'police')) {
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
            formalDraft: activeCase.formalDraft,
            urgency: activeCase.urgency as ComplaintRecord['urgency'],
            status: activeCase.status as ComplaintStatus,
            recommendedAuthority: activeCase.recommendedAuthority,
            legalSections: activeCase.legalSections,
            evidenceChecklist: activeCase.evidenceChecklist,
            assignedLawyerId: '',
            assignedLawyerName: activeCase.assignedLawyerName,
            assignedPoliceId: '',
            assignedPoliceName: activeCase.assignedPoliceName,
            assignedStationNumber: resolvedStationNo,
            policeStationRef: activeCase.policeStationRef,
            officialNote: activeCase.officialNote,
          },
          user,
          profile,
          'police',
          {
            status: targetStatus,
            officialNote: noteToSave,
            policeStationRef: generatedRef,
            assignedStationNumber: resolvedStationNo,
            resolvedBy: actionType === 'resolve' ? ioActor : '',
            isReopen: actionType === 'reopen',
          },
          actionType === 'reopen'
            ? `Case reopened by ${ioActor}. ${noteToSave}`
            : `[Station: ${resolvedStationNo}${generatedRef ? ` · FIR: ${generatedRef}` : ''}] ${noteToSave}`
        );
        await onSyncComplaintLists();
      }

      setActionFeedback(
        actionType === 'reopen'
          ? `Case ${activeCase.caseNumber} reopened (${targetStatus}). Investigation actions are enabled.`
          : `Action recorded on ${activeCase.caseNumber}: ${targetStatus} · Assigned Station No: ${resolvedStationNo}${
              generatedRef ? ` · FIR No: ${generatedRef}` : ''
            }`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record police action.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePoliceWithdrawalReview = async (decision: 'approved' | 'rejected') => {
    if (!activeCase || actionBusy || !hasPendingWithdrawal) return;

    const ioActor = ioNameInput.trim() || 'Insp. K.S. Raghavan, IPS';
    const ioBadge = ioBadgeInput.trim() || 'IPS-TN-2014-884';
    const ioPhone = ioPhoneInput.trim() || '112 / +91 11-2349-0100';
    const ioStation =
      ioStationInput.trim() || 'Central Grievance & Zero-FIR Cell, Police HQ Desk';
    const resolvedStationNo =
      stationNumberInput.trim() ||
      activeCase.assignedStationNumber ||
      `PS-IND-${Math.floor(100 + Math.random() * 899)}`;
    const reviewRemark =
      withdrawReviewNoteInput.trim() ||
      (decision === 'approved'
        ? 'Citizen withdrawal reason verified and approved by Police Station.'
        : 'Withdrawal request declined after police verification; case kept active.');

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
          actionType: decision === 'approved' ? 'approve_withdrawal' : 'reject_withdrawal',
          officialNote: reviewRemark,
          assignedStationNumber: resolvedStationNo,
          assignedPoliceName: ioActor,
          assignedPoliceBadge: ioBadge,
          assignedPolicePhone: ioPhone,
          assignedPoliceStation: ioStation,
        }),
      });
      const data = await response.json();
      if (response.ok && data.caseRecord) {
        setCases((prev) =>
          prev.map((c) => (c.id === activeCase.id ? data.caseRecord : c))
        );
      } else if (!response.ok && response.status !== 404) {
        throw new Error(data.error || 'Failed to record withdrawal verification.');
      }

      if (user && profile && (profile.role === 'admin' || profile.role === 'police')) {
        await reviewWithdrawalByPolice(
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
            formalDraft: activeCase.formalDraft,
            urgency: activeCase.urgency as ComplaintRecord['urgency'],
            status: activeCase.status as ComplaintStatus,
            recommendedAuthority: activeCase.recommendedAuthority,
            legalSections: activeCase.legalSections,
            evidenceChecklist: activeCase.evidenceChecklist,
            assignedLawyerId: '',
            assignedLawyerName: activeCase.assignedLawyerName,
            assignedPoliceId: '',
            assignedPoliceName: activeCase.assignedPoliceName,
            assignedStationNumber: resolvedStationNo,
            policeStationRef: activeCase.policeStationRef,
            officialNote: activeCase.officialNote,
            withdrawalReasonCategory: activeCase.withdrawalReasonCategory,
            withdrawalReasonText: activeCase.withdrawalReasonText,
          },
          user,
          profile,
          decision,
          reviewRemark
        );
        await onSyncComplaintLists();
      }

      setWithdrawReviewNoteInput('');
      setActionFeedback(
        decision === 'approved'
          ? `Withdrawal verified & approved for ${activeCase.caseNumber}. Case is now Withdrawn.`
          : `Withdrawal declined for ${activeCase.caseNumber}; investigation remains active.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to process withdrawal verification.'
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendCitizenMessage = async (e: React.FormEvent) => {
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

      if (user && profile && (profile.role === 'admin' || profile.role === 'police')) {
        await sendCaseMessage(activeCase.id, user, profile, 'police', body);
      }
      setMsgInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send update.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleCopyDraft = async () => {
    if (!activeCase?.formalDraft) return;
    await navigator.clipboard.writeText(activeCase.formalDraft);
    setCopiedDraft(true);
    setTimeout(() => setCopiedDraft(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Police Command Header Bar */}
      <div className="bg-slate-900 dark:bg-slate-900 border border-slate-800 rounded-2xl p-6 text-white flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-indigo-600/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
            <Shield className="w-6 h-6 text-indigo-300" />
          </div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-indigo-300">
              Station ID: {session.username} · All Stations Access All Citizen Cases
            </div>
            <h1 className="text-xl font-bold tracking-tight font-display">
              Police Incident &amp; FIR Action Dashboard
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-300" />
                  Light
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-300" />
                  Dark
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadPoliceQueue()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Queue
          </button>
          <button
            type="button"
            onClick={onExitPortal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-red-600/90 hover:bg-red-600 text-white rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Exit Police Portal
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 no-print">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Dispatched Incidents
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white font-mono-tabular">
            {stats.total}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Awaiting FIR / Review
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400 font-mono-tabular">
            {stats.awaiting}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            FIRs Registered
          </div>
          <div className="mt-1 text-2xl font-bold text-indigo-600 dark:text-indigo-400 font-mono-tabular">
            {stats.firCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Resolved Cases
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
          {stats.withdrawPending > 0 && (
            <div className="mt-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              {stats.withdrawPending} pending verification
            </div>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300 font-medium">
          {errorMsg}
        </div>
      )}

      {/* Main Master-Detail Police Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Queue */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden no-print">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search case #, station #, district, citizen..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {stationOptions.length > 0 && (
              <select
                value={stationFilter}
                onChange={(e) => setStationFilter(e.target.value)}
                aria-label="Filter by Assigned Police Station"
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">All Stations — All Citizen Cases ({cases.length})</option>
                {stationOptions.map(([stNo, label]) => (
                  <option key={stNo} value={stNo}>
                    Station: {label}
                  </option>
                ))}
              </select>
            )}

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'urgent', label: 'Emergency / High' },
                  { id: 'awaiting', label: 'Needs Action' },
                  { id: 'fir_active', label: 'FIR Active' },
                  {
                    id: 'withdraw_requests',
                    label: `Withdraw Requests${stats.withdrawPending ? ` (${stats.withdrawPending})` : ''}`,
                  },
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
                      : tab.id === 'withdraw_requests' && stats.withdrawPending > 0
                      ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/50'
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
                Loading all citizen complaints...
              </div>
            ) : filteredCases.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Shield className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  No Dispatched Incidents Yet
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  All citizen complaints raised across India appear here automatically for every
                  police station to inspect and register FIRs.
                </p>
              </div>
            ) : (
              filteredCases.map((item) => {
                const isSelected = activeCase?.id === item.id;
                const isUrgent = item.urgency === 'Emergency' || item.urgency === 'High';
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
                      <span
                        className={`font-semibold ${
                          isUrgent
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.urgency}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">
                      {item.title}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{item.complainantName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.district ? `${item.district}, ${item.state}` : item.category}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]">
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
                      </span>
                      <div className="flex items-center gap-1.5 font-mono">
                        {item.assignedStationNumber && (
                          <span className="text-amber-700 dark:text-amber-400 font-semibold">
                            {item.assignedStationNumber}
                          </span>
                        )}
                        {item.policeStationRef && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            · {item.policeStationRef}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Inspector & FIR Action Panel */}
        <div className="lg:col-span-8 space-y-6">
          {!activeCase ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <ShieldAlert className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Select an Incident to Review & Register FIR
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Incoming citizen complaints routed to Police Command appear in the dispatch queue on
                the left. Raise a complaint in Citizen View to test instant dispatch.
              </p>
            </div>
          ) : (
            <>
              {/* Incident Brief Card */}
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
                      <span
                        className={
                          activeCase.urgency === 'Emergency' || activeCase.urgency === 'High'
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : ''
                        }
                      >
                        Urgency: {activeCase.urgency}
                      </span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
                      {activeCase.title}
                    </h2>
                    <div className="text-xs text-slate-600 dark:text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                      <span>Complainant: {activeCase.complainantName}</span>
                      <span>Date: {activeCase.incidentDate}</span>
                      <span>Location: {activeCase.location}</span>
                    </div>
                  </div>

                  <div className="text-right space-y-0.5">
                    <div className="text-[11px] uppercase tracking-wider text-slate-400">
                      Current Status
                    </div>
                    <div className="text-sm font-bold text-indigo-700 dark:text-indigo-400">
                      {activeCase.status}
                    </div>
                    {activeCase.assignedStationNumber && (
                      <div className="text-xs font-mono font-semibold text-amber-700 dark:text-amber-400">
                        Station No: {activeCase.assignedStationNumber}
                      </div>
                    )}
                    {activeCase.policeStationRef && (
                      <div className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        FIR No: {activeCase.policeStationRef}
                      </div>
                    )}
                    {activeCase.counselCaseRef && (
                      <div className="text-xs font-mono text-indigo-600 dark:text-indigo-300">
                        Counsel No: {activeCase.counselCaseRef}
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

                {/* Assigned Officials & Contact Strip */}
                {(() => {
                  const pMeta = resolveOfficialContactByNameOrId(
                    activeCase.assignedPoliceId || activeCase.assignedPoliceName,
                    'police'
                  );
                  const lMeta = resolveOfficialContactByNameOrId(
                    activeCase.assignedLawyerId || activeCase.assignedLawyerName,
                    'lawyer'
                  );
                  const stationNo =
                    activeCase.assignedStationNumber || pMeta?.stationNumber || '';
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                          <span className="flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                            Assigned Police Station &amp; IO
                          </span>
                          {stationNo && (
                            <span className="font-mono text-[11px] text-amber-800 dark:text-amber-300">
                              {stationNo}
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {activeCase.assignedPoliceName || 'Pending Officer Assignment'}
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
                      <div className="p-3 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/60 space-y-1">
                        <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
                          <span className="flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                            Coordinating Advocate
                          </span>
                          {activeCase.counselCaseRef && (
                            <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                              {activeCase.counselCaseRef}
                            </span>
                          )}
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {activeCase.assignedLawyerName || 'No advocate linked'}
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
                    </div>
                  );
                })()}

                {activeCase.urgency === 'Emergency' && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 flex items-center gap-2.5 text-xs text-red-800 dark:text-red-200">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
                    <span>
                      Priority Emergency Flag: Immediate officer verification and protective / 1930
                      financial freeze coordination recommended.
                    </span>
                  </div>
                )}

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Incident Statement
                  </h3>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                    {activeCase.summary}
                  </p>
                </div>

                {activeCase.legalSections.length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                      Applicable Statutory Sections (AI Triaged)
                    </h3>
                    <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                      {activeCase.legalSections.map((sec, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="text-indigo-500 font-bold">•</span>
                          <span>{sec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeCase.formalDraft && (
                  <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Citizen Formal Complaint Letter
                      </h3>
                      <div className="flex items-center gap-2 no-print">
                        <button
                          type="button"
                          onClick={() => void handleCopyDraft()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-md"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedDraft ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-md"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Print
                        </button>
                      </div>
                    </div>
                    <pre className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-sans leading-relaxed max-h-56 overflow-y-auto">
                      {activeCase.formalDraft}
                    </pre>
                  </div>
                )}
              </div>

              {/* Police FIR & Officer Action Controls */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 no-print">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    Police FIR Generation, Review &amp; Action Controls
                  </h3>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Desk: {session.username}
                  </span>
                </div>

                {hasPendingWithdrawal && (
                  <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-rose-950 dark:text-rose-200 flex items-center gap-1.5">
                        <FileX2 className="w-4 h-4 text-rose-700 dark:text-rose-400" />
                        Citizen Case Withdrawal Request — Police Verification Required
                      </div>
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                        Pending Approval
                      </span>
                    </div>

                    <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 text-xs space-y-1">
                      <div>
                        <span className="font-semibold text-slate-600 dark:text-slate-400">
                          Selected Reason:{' '}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {activeCase.withdrawalReasonCategory || 'Not specified'}
                        </span>
                      </div>
                      {activeCase.withdrawalReasonText && (
                        <div className="text-slate-700 dark:text-slate-300">
                          <span className="font-semibold text-slate-600 dark:text-slate-400">
                            Citizen Explanation:{' '}
                          </span>
                          {activeCase.withdrawalReasonText}
                        </div>
                      )}
                      {activeCase.withdrawalRequestedAtIso && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Requested on:{' '}
                          {new Date(activeCase.withdrawalRequestedAtIso).toLocaleString()}
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="police-withdraw-verify-note"
                        className="block text-xs font-semibold text-rose-950 dark:text-rose-200 mb-1.5"
                      >
                        Police Verification Remarks (Phone / In-Person Verification Note)
                      </label>
                      <input
                        id="police-withdraw-verify-note"
                        type="text"
                        maxLength={FIELD_LIMITS.withdrawalReviewNote}
                        disabled={actionBusy}
                        value={withdrawReviewNoteInput}
                        onChange={(e) => setWithdrawReviewNoteInput(e.target.value)}
                        placeholder="e.g., Called complainant to confirm identity & voluntary withdrawal; approved."
                        className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handlePoliceWithdrawalReview('approved')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition-colors disabled:opacity-50"
                      >
                        {actionBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        Verify &amp; Approve Withdrawal
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handlePoliceWithdrawalReview('rejected')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-700 dark:text-rose-200 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors disabled:opacity-50"
                      >
                        Reject Withdrawal &amp; Keep Active
                      </button>
                    </div>
                  </div>
                )}

                {isResolved &&
                  (isWithdrawn ? (
                    <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 space-y-1 text-xs text-slate-800 dark:text-slate-200">
                      <div className="font-bold flex items-center gap-1.5">
                        <FileX2 className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                        Case Verified &amp; Withdrawn
                        {activeCase.withdrawalReviewedBy
                          ? ` (${activeCase.withdrawalReviewedBy})`
                          : ''}
                      </div>
                      {activeCase.withdrawalReasonCategory && (
                        <div>
                          <span className="font-semibold">Reason: </span>
                          {activeCase.withdrawalReasonCategory}
                          {activeCase.withdrawalReasonText
                            ? ` — ${activeCase.withdrawalReasonText}`
                            : ''}
                        </div>
                      )}
                      {activeCase.withdrawalReviewNote && (
                        <div className="text-slate-600 dark:text-slate-400">
                          <span className="font-semibold">Verification Note: </span>
                          {activeCase.withdrawalReviewNote}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-emerald-900 dark:text-emerald-200">
                        <span className="font-bold">Case Resolved</span>
                        {activeCase.resolvedBy ? ` by ${activeCase.resolvedBy}` : ''}. FIR, Review,
                        Action Taken, and Resolve buttons are disabled until reopened.
                      </div>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void handlePoliceAction(
                            'reopen',
                            hasFirNumber ? 'FIR / Action Initiated' : 'Police Review',
                            'Case reopened by Police Station for further investigation.'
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

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="police-io-name"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Investigation Officer (IO) Name
                    </label>
                    <input
                      id="police-io-name"
                      type="text"
                      disabled={isResolved}
                      value={ioNameInput}
                      onChange={(e) => setIoNameInput(e.target.value)}
                      placeholder="e.g., Insp. K.S. Raghavan, IPS"
                      className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="police-io-badge"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        IO Badge / Unit ID
                      </label>
                      <input
                        id="police-io-badge"
                        type="text"
                        disabled={isResolved}
                        value={ioBadgeInput}
                        onChange={(e) => setIoBadgeInput(e.target.value)}
                        placeholder="IPS-TN-2014-884"
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="police-io-phone"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        IO Contact Phone
                      </label>
                      <input
                        id="police-io-phone"
                        type="text"
                        disabled={isResolved}
                        value={ioPhoneInput}
                        onChange={(e) => setIoPhoneInput(e.target.value)}
                        placeholder="+91 11-2349-0100"
                        className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="police-station-number"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Assigned Station Number
                    </label>
                    <input
                      id="police-station-number"
                      type="text"
                      disabled={isResolved}
                      value={stationNumberInput}
                      onChange={(e) => setStationNumberInput(e.target.value)}
                      placeholder="e.g., PS-AP-GNT-101"
                      className="w-full px-3.5 py-2 text-xs font-mono font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-amber-700 dark:text-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="police-fir-ref"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      FIR / General Diary (GD) Number
                    </label>
                    <input
                      id="police-fir-ref"
                      type="text"
                      disabled={isResolved || hasFirNumber}
                      value={firRefInput}
                      onChange={(e) => setFirRefInput(e.target.value)}
                      placeholder="Auto-generates FIR-2026-XXXX"
                      className="w-full px-3.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="police-io-station"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Station / Police Unit Address
                    </label>
                    <input
                      id="police-io-station"
                      type="text"
                      disabled={isResolved}
                      value={ioStationInput}
                      onChange={(e) => setIoStationInput(e.target.value)}
                      placeholder="Station / Cyber Cell location"
                      className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="police-station-note"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Official Investigation / Station Remarks
                  </label>
                  <input
                    id="police-station-note"
                    type="text"
                    disabled={isResolved}
                    value={officialNoteInput}
                    onChange={(e) => setOfficialNoteInput(e.target.value)}
                    placeholder="e.g., FIR registered under BNS 318(4); bank lien requested."
                    className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
                  />
                </div>

                {/* Separated Action Buttons: 1. Generate FIR Number | 2. Review | 3. Action Taken | 4. Resolve */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={isResolved || hasFirNumber || actionBusy}
                    onClick={() =>
                      void handlePoliceAction(
                        'generate_fir',
                        'FIR / Action Initiated',
                        'FIR number generated and registered by Police Station.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {actionBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileCheck2 className="w-3.5 h-3.5" />
                    )}
                    {hasFirNumber
                      ? `FIR Generated (${activeCase.policeStationRef})`
                      : 'Generate FIR Number'}
                  </button>

                  <button
                    type="button"
                    disabled={isResolved || actionBusy}
                    onClick={() =>
                      void handlePoliceAction(
                        'review',
                        'Police Review',
                        'Incident taken up for preliminary station inquiry and verification.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-200 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-700 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Take Up for Review
                  </button>

                  <button
                    type="button"
                    disabled={isResolved || actionBusy}
                    onClick={() =>
                      void handlePoliceAction(
                        'action_taken',
                        'FIR / Action Initiated',
                        'Police investigation action initiated and field inquiry recorded.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    Action Taken
                  </button>

                  <button
                    type="button"
                    disabled={isResolved || actionBusy}
                    onClick={() =>
                      void handlePoliceAction(
                        'resolve',
                        'Resolved',
                        'Police inquiry and closure report completed.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark Case Resolved
                  </button>
                </div>

                {actionFeedback && (
                  <div className="px-3.5 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-200 font-medium">
                    {actionFeedback}
                  </div>
                )}
              </div>

              {/* Police Evidence Vault (View Citizen Evidence + Upload FIR / Seizure Records) */}
              <PortalEvidencePanel
                caseId={activeCase.id}
                initialItems={activeCase.evidenceItems || []}
                canUpload={!isResolved}
                canDeleteAll={!isResolved}
                defaultCategoryLabel="FIR / Police Investigation Record"
                heading="Investigation Evidence & Police Uploads"
                subtitle="Inspect evidence submitted by the citizen and upload FIR copies, seizure memos, or scene photos."
                getBearerToken={getPortalToken}
                onEvidenceChanged={(next: CaseEvidenceItem[]) => {
                  setCases((prev) =>
                    prev.map((c) =>
                      c.id === activeCase.id ? { ...c, evidenceItems: next } : c
                    )
                  );
                }}
              />

              {/* Citizen Messages & Case Audit Timeline */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 no-print">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      Citizen Notice & Updates
                    </h3>
                    <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                      {activeCase.messages.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          No messages sent yet. Notify the complainant of station reporting steps
                          or officer contact details.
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

                  <form onSubmit={(e) => void handleSendCitizenMessage(e)} className="flex gap-2">
                    <input
                      type="text"
                      value={msgInput}
                      onChange={(e) => setMsgInput(e.target.value)}
                      placeholder="Send update to citizen..."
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
                    Action Timeline
                  </h3>
                  <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                    {activeCase.timeline.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Timeline initialized upon dispatch.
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
    </div>
  );
};
