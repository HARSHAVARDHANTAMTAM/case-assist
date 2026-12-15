import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  FileX2,
  Home,
  Link2,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  PhoneCall,
  RotateCcw,
  Search,
  Send,
  Shield,
  Sparkles,
  Scale,
  Unlock,
  Users,
} from 'lucide-react';
import {
  COMPLAINT_STATUSES,
  FIELD_LIMITS,
  WITHDRAWAL_REASONS,
  type CaseAttachment,
  type CaseEvidenceItem,
  type CaseMessage,
  type CitizenAuthSession,
  type ComplaintRecord,
  type ComplaintStatus,
  type ProfessionalProfile,
  type TimelineEvent,
  type UserProfile,
  type UserRole,
  type WithdrawalReasonCategory,
} from '../types/case';
import {
  connectProfessionalToComplaint,
  connectRegisteredCitizenProfessional,
  fetchComplaintDetails,
  fetchRegisteredCitizenComplaintDetails,
  requestComplaintWithdrawal,
  requestRegisteredCitizenWithdrawal,
  reviewWithdrawalByPolice,
  sendCaseMessage,
  sendRegisteredCitizenMessage,
  updateCaseByOfficial,
} from '../services/firestoreService';
import { CaseAttachments } from './CaseAttachments';
import { PortalEvidencePanel } from './PortalEvidencePanel';
import { resolveOfficialContactByNameOrId } from '../utils/officialRoster';
import { parseJsonResponseSafe } from '../utils/safeFetchJson';
import {
  INDIA_STATES_DATA,
  getDistrictsForState,
  getLawyersByDistrict,
  getMandalsForDistrict,
  getVillagesForMandal,
  resolveJurisdictionalPoliceStation,
} from '../data/indiaLocations';

interface CaseTrackerViewProps {
  user: User | null;
  profile: UserProfile | null;
  citizenSession: CitizenAuthSession | null;
  activePerspective: UserRole;
  complaints: ComplaintRecord[];
  professionals: ProfessionalProfile[];
  selectedComplaintId: string | null;
  loadingComplaints: boolean;
  onSelectComplaint: (id: string) => void;
  onRefreshComplaints: () => Promise<void>;
  onSignIn: () => void;
  onGoToIntake: () => void;
}

function formatTimestamp(ts?: { seconds: number; nanoseconds: number } | null): string {
  if (!ts || typeof ts.seconds !== 'number') return 'Just now';
  return new Date(ts.seconds * 1000).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getStatusColorClass(status: ComplaintStatus): string {
  if (status === 'Resolved' || status === 'Closed') {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (status === 'Withdrawn') {
    return 'text-slate-600 dark:text-slate-400';
  }
  if (status === 'Withdrawal Requested') {
    return 'text-rose-700 dark:text-rose-400';
  }
  if (status === 'FIR / Action Initiated' || status === 'Police Review') {
    return 'text-amber-700 dark:text-amber-400';
  }
  return 'text-indigo-700 dark:text-indigo-400';
}

export const CaseTrackerView: React.FC<CaseTrackerViewProps> = ({
  user,
  profile,
  citizenSession,
  activePerspective,
  complaints,
  professionals,
  selectedComplaintId,
  loadingComplaints,
  onSelectComplaint,
  onRefreshComplaints,
  onSignIn,
  onGoToIntake,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved' | 'withdrawn'>('all');

  const [messages, setMessages] = useState<CaseMessage[]>([]);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [attachments, setAttachments] = useState<CaseAttachment[]>([]);
  const [portalEvidence, setPortalEvidence] = useState<CaseEvidenceItem[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [msgInput, setMsgInput] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Official update form state
  const [nextStatus, setNextStatus] = useState<ComplaintStatus>('Police Review');
  const [policeRef, setPoliceRef] = useState('');
  const [officialNote, setOfficialNote] = useState('');
  const [updatingCase, setUpdatingCase] = useState(false);

  // AI Next-step advisor
  const [aiAdvice, setAiAdvice] = useState<{
    stageOverview: string;
    steps: string[];
    expectedTimelineNote: string;
  } | null>(null);
  const [adviceLoading, setAdviceLoading] = useState(false);
  const [assignState, setAssignState] = useState('');
  const [assignDistrict, setAssignDistrict] = useState('');
  const [assignMandal, setAssignMandal] = useState('');
  const [customAssignMandal, setCustomAssignMandal] = useState('');
  const [assignVillage, setAssignVillage] = useState('');
  const [customAssignVillage, setCustomAssignVillage] = useState('');
  const [selectedLawyerIdForConnect, setSelectedLawyerIdForConnect] = useState('');
  const [pendingConfirmRole, setPendingConfirmRole] = useState<'police' | 'lawyer' | null>(null);
  const [connectingProf, setConnectingProf] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Citizen case withdrawal & police verification state
  const [showWithdrawPanel, setShowWithdrawPanel] = useState(false);
  const [withdrawReasonCategory, setWithdrawReasonCategory] =
    useState<WithdrawalReasonCategory>('Wrong information given');
  const [withdrawReasonText, setWithdrawReasonText] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [policeWithdrawRemark, setPoliceWithdrawRemark] = useState('');
  const [reviewingWithdraw, setReviewingWithdraw] = useState(false);

  const filtered = complaints.filter((c) => {
    const matchesSearch =
      !searchTerm.trim() ||
      c.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.caseNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.category.toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchesSearch) return false;
    if (statusFilter === 'resolved') {
      return c.status === 'Resolved' || c.status === 'Closed';
    }
    if (statusFilter === 'withdrawn') {
      return c.status === 'Withdrawn';
    }
    if (statusFilter === 'open') {
      return c.status !== 'Resolved' && c.status !== 'Closed' && c.status !== 'Withdrawn';
    }
    return true;
  });

  const activeCase =
    filtered.find((c) => c.id === selectedComplaintId) || filtered[0] || null;

  const getEvidenceBearerToken = useCallback(async () => {
    if (user) {
      return await user.getIdToken().catch(() => null);
    }
    return citizenSession?.token || null;
  }, [user, citizenSession]);

  const refreshActiveDetails = async (complaintId: string) => {
    const res = await fetchComplaintDetails(complaintId);
    setMessages(res.messages);
    setTimeline(res.timeline);
    setAttachments(res.attachments);
  };

  useEffect(() => {
    if (!activeCase) {
      setMessages([]);
      setTimeline([]);
      setAttachments([]);
      return;
    }
    setNextStatus(activeCase.status);
    setPoliceRef(activeCase.policeStationRef || '');
    setOfficialNote(activeCase.officialNote || '');
    const st = activeCase.state || '';
    const dist = activeCase.district || '';
    const mandalRaw = activeCase.mandal || '';
    const villageRaw = activeCase.village || '';
    setAssignState(st);
    setAssignDistrict(dist);
    if (st && dist && mandalRaw) {
      const mList = getMandalsForDistrict(st, dist);
      const matchesMandal = mList.some(
        (m) => m.name.toLowerCase() === mandalRaw.toLowerCase()
      );
      if (matchesMandal) {
        setAssignMandal(mandalRaw);
        setCustomAssignMandal('');
      } else {
        setAssignMandal('__custom__');
        setCustomAssignMandal(mandalRaw);
      }
    } else {
      setAssignMandal('');
      setCustomAssignMandal('');
    }
    if (st && dist && mandalRaw && villageRaw) {
      const vList = getVillagesForMandal(st, dist, mandalRaw);
      const matchesVillage = vList.some(
        (v) => v.toLowerCase() === villageRaw.toLowerCase()
      );
      if (matchesVillage) {
        setAssignVillage(villageRaw);
        setCustomAssignVillage('');
      } else {
        setAssignVillage('__custom__');
        setCustomAssignVillage(villageRaw);
      }
    } else {
      setAssignVillage('');
      setCustomAssignVillage('');
    }
    setSelectedLawyerIdForConnect('');
    setPendingConfirmRole(null);
    setAiAdvice(null);
    setActionMsg(null);
    setShowWithdrawPanel(false);
    setWithdrawReasonCategory('Wrong information given');
    setWithdrawReasonText('');
    setPoliceWithdrawRemark('');

    let cancelled = false;
    const loadDetails = async () => {
      setDetailsLoading(true);
      try {
        if (!user && citizenSession) {
          const res = await fetchRegisteredCitizenComplaintDetails(
            citizenSession,
            activeCase.id
          );
          if (!cancelled) {
            setMessages(res.messages);
            setTimeline(res.timeline);
            setAttachments(res.attachments);
            setPortalEvidence([]);
          }
          return;
        }

        const res = await fetchComplaintDetails(activeCase.id);
        let mergedMessages = res.messages;
        let mergedTimeline = res.timeline;
        let syncedEvidence: CaseEvidenceItem[] = [];

        try {
          const portalRes = await fetch('/api/portal/case-updates', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: [activeCase.id] }),
          });
          if (portalRes.ok) {
            const portalData = await portalRes.json();
            const patch = portalData?.updates?.[activeCase.id];
            if (patch) {
              if (Array.isArray(patch.evidenceItems)) {
                syncedEvidence = patch.evidenceItems as CaseEvidenceItem[];
              }
              const portalMsgs: CaseMessage[] = (patch.messages || [])
                .filter(
                  (pm: { body: string }) =>
                    !mergedMessages.some((fm) => fm.body === pm.body)
                )
                .map((pm: { id: string; senderName: string; senderRole: string; body: string; createdAtIso: string }) => ({
                  id: pm.id,
                  complaintId: activeCase.id,
                  senderId: 'portal',
                  senderName: pm.senderName,
                  senderRole: (pm.senderRole === 'police' || pm.senderRole === 'lawyer'
                    ? pm.senderRole
                    : 'citizen') as UserRole,
                  body: pm.body,
                  createdAt: pm.createdAtIso
                    ? { seconds: Math.floor(new Date(pm.createdAtIso).getTime() / 1000), nanoseconds: 0 }
                    : null,
                }));

              const portalEvents: TimelineEvent[] = (patch.timeline || [])
                .filter(
                  (pt: { note: string; actorRole: string }) =>
                    pt.actorRole !== 'citizen' &&
                    !mergedTimeline.some((ft) => ft.note === pt.note)
                )
                .map((pt: { id: string; actorName: string; actorRole: string; status: string; note: string; createdAtIso: string }) => ({
                  id: pt.id,
                  complaintId: activeCase.id,
                  actorId: 'portal',
                  actorName: pt.actorName,
                  actorRole: (pt.actorRole === 'police' || pt.actorRole === 'lawyer'
                    ? pt.actorRole
                    : 'citizen') as UserRole,
                  status: pt.status as ComplaintStatus,
                  note: pt.note,
                  createdAt: pt.createdAtIso
                    ? { seconds: Math.floor(new Date(pt.createdAtIso).getTime() / 1000), nanoseconds: 0 }
                    : null,
                }));

              mergedMessages = [...mergedMessages, ...portalMsgs];
              mergedTimeline = [...mergedTimeline, ...portalEvents];
            }
          }
        } catch {
          // ignore portal sync error
        }

        if (!cancelled) {
          setMessages(mergedMessages);
          setTimeline(mergedTimeline);
          setAttachments(res.attachments);
          setPortalEvidence(syncedEvidence);
        }
      } finally {
        if (!cancelled) setDetailsLoading(false);
      }
    };
    void loadDetails();

    return () => {
      cancelled = true;
    };
  }, [activeCase?.id, user, citizenSession]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase || !msgInput.trim() || sendingMsg) return;
    if ((!user || !profile) && !citizenSession) return;

    setSendingMsg(true);
    try {
      if (user && profile) {
        const senderRole: UserRole =
          profile.role === 'admin' ? activePerspective : profile.role;
        await sendCaseMessage(activeCase.id, user, profile, senderRole, msgInput.trim());
        setMsgInput('');
        const res = await fetchComplaintDetails(activeCase.id);
        setMessages(res.messages);
      } else if (citizenSession) {
        await sendRegisteredCitizenMessage(citizenSession, activeCase.id, msgInput.trim());
        setMsgInput('');
        const res = await fetchRegisteredCitizenComplaintDetails(citizenSession, activeCase.id);
        setMessages(res.messages);
      }
    } finally {
      setSendingMsg(false);
    }
  };

  const handleOfficialUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile || !activeCase) return;
    const actingRole = profile.role === 'admin' ? activePerspective : profile.role;
    if (actingRole === 'citizen') return;

    setUpdatingCase(true);
    setActionMsg(null);
    try {
      await updateCaseByOfficial(
        activeCase,
        user,
        profile,
        actingRole,
        {
          status: nextStatus,
          officialNote,
          policeStationRef: policeRef,
        },
        `Status updated to "${nextStatus}" by ${profile.displayName} (${actingRole}).`
      );
      await onRefreshComplaints();
      const res = await fetchComplaintDetails(activeCase.id);
      setTimeline(res.timeline);
      setActionMsg(`Case ${activeCase.caseNumber} updated to ${nextStatus}.`);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to update case.');
    } finally {
      setUpdatingCase(false);
    }
  };

  const handleQuickOfficialAction = async (
    targetStatus: ComplaintStatus,
    defaultNote: string,
    autoGenerateFir?: boolean,
    isReopen?: boolean
  ) => {
    if (!user || !profile || !activeCase) return;
    const actingRole = profile.role === 'admin' ? activePerspective : profile.role;
    if (actingRole === 'citizen') return;

    const existingFir = activeCase.policeStationRef?.trim() || '';
    const generatedRef =
      autoGenerateFir && !existingFir
        ? policeRef.trim() ||
          `FIR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
        : existingFir;

    const noteToSave = isReopen
      ? 'Case reopened for further official action.'
      : officialNote.trim() || defaultNote;
    setNextStatus(targetStatus);
    if (generatedRef) setPoliceRef(generatedRef);
    setOfficialNote(noteToSave);

    setUpdatingCase(true);
    setActionMsg(null);
    try {
      await updateCaseByOfficial(
        activeCase,
        user,
        profile,
        actingRole,
        {
          status: targetStatus,
          officialNote: noteToSave,
          policeStationRef: generatedRef,
          resolvedBy: targetStatus === 'Resolved' ? profile.displayName : '',
          isReopen,
        },
        isReopen
          ? `Case reopened by ${profile.displayName}. ${noteToSave}`
          : `${generatedRef ? `[${generatedRef}] ` : ''}${noteToSave}`
      );
      await onRefreshComplaints();
      const res = await fetchComplaintDetails(activeCase.id);
      setTimeline(res.timeline);
      setActionMsg(
        isReopen
          ? `Case ${activeCase.caseNumber} reopened to ${targetStatus}.`
          : `Case ${activeCase.caseNumber} moved to ${targetStatus}${
              generatedRef ? ` (Ref: ${generatedRef})` : ''
            }.`
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to record action.');
    } finally {
      setUpdatingCase(false);
    }
  };

  const hasAssignedPolice = Boolean(
    activeCase &&
      (activeCase.assignedPoliceId ||
        (activeCase.assignedPoliceName &&
          !activeCase.assignedPoliceName.toLowerCase().includes('queue') &&
          !activeCase.assignedPoliceName.toLowerCase().includes('unassigned')))
  );
  const hasAssignedLawyer = Boolean(
    activeCase &&
      (activeCase.assignedLawyerId ||
        (activeCase.assignedLawyerName &&
          !activeCase.assignedLawyerName.toLowerCase().includes('queue') &&
          !activeCase.assignedLawyerName.toLowerCase().includes('unassigned')))
  );

  const effectiveAssignMandal =
    assignMandal === '__custom__' ? customAssignMandal.trim() : assignMandal.trim();
  const effectiveAssignVillage =
    assignVillage === '__custom__'
      ? customAssignVillage.trim()
      : assignVillage.trim() || effectiveAssignMandal;

  const resolvedAssignStation = React.useMemo(() => {
    if (!assignState || !assignDistrict || !effectiveAssignMandal) return null;
    return resolveJurisdictionalPoliceStation(
      assignState,
      assignDistrict,
      effectiveAssignMandal,
      effectiveAssignVillage
    );
  }, [assignState, assignDistrict, effectiveAssignMandal, effectiveAssignVillage]);

  const districtAssignLawyers = React.useMemo(() => {
    if (!assignState || !assignDistrict) return [];
    return getLawyersByDistrict(assignState, assignDistrict);
  }, [assignState, assignDistrict]);

  const selectedAssignLawyer =
    districtAssignLawyers.find((l) => l.id === selectedLawyerIdForConnect) || null;

  const handleConnectRole = async (
    prof: ProfessionalProfile & { stationNumber?: string }
  ) => {
    if (!activeCase || connectingProf) return;
    if (prof.roleType === 'police' && hasAssignedPolice) {
      setActionMsg(
        'Police Station can only be selected and connected once per complaint and is now locked.'
      );
      return;
    }
    if (prof.roleType === 'lawyer' && hasAssignedLawyer) {
      setActionMsg(
        'District Advocate can only be selected and connected once per complaint and is now locked.'
      );
      return;
    }

    setConnectingProf(true);
    setActionMsg(null);
    try {
      const locMeta = {
        state: assignState,
        district: assignDistrict,
        mandal: effectiveAssignMandal,
        village: effectiveAssignVillage || effectiveAssignMandal,
      };
      if (user && profile) {
        await connectProfessionalToComplaint(activeCase, user, profile, prof, locMeta);
        await onRefreshComplaints();
        const res = await fetchComplaintDetails(activeCase.id);
        setTimeline(res.timeline);
      } else if (citizenSession) {
        await connectRegisteredCitizenProfessional(citizenSession, activeCase.id, {
          professionalId: prof.id,
          roleType: prof.roleType,
          state: assignState,
          district: assignDistrict,
          mandal: effectiveAssignMandal,
          village: effectiveAssignVillage || effectiveAssignMandal,
        });
        await onRefreshComplaints();
        const res = await fetchRegisteredCitizenComplaintDetails(citizenSession, activeCase.id);
        setTimeline(res.timeline);
      }
      if (prof.roleType === 'lawyer') {
        setSelectedLawyerIdForConnect('');
      }
      setPendingConfirmRole(null);
      setActionMsg(
        prof.stationNumber
          ? `Confirmed, connected & locked ${prof.name} (Station No: ${prof.stationNumber}) to case ${activeCase.caseNumber}.`
          : `Confirmed, connected & locked ${prof.name} (${assignDistrict} District) to case ${activeCase.caseNumber}.`
      );
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Unable to connect official.');
    } finally {
      setConnectingProf(false);
    }
  };

  const handleFetchNextSteps = async () => {
    if (!activeCase || adviceLoading) return;
    setAdviceLoading(true);
    try {
      const response = await fetch('/api/ai/next-steps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: activeCase.status,
          category: activeCase.category,
          jurisdiction: activeCase.jurisdiction,
          summary: activeCase.summary,
          officialNote: activeCase.officialNote,
        }),
      });
      const payload = await parseJsonResponseSafe<{
        stageOverview: string;
        steps: string[];
        expectedTimelineNote: string;
      }>(response, 'Unable to load AI next-step guidance right now.');
      setAiAdvice(payload);
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : 'Unable to load AI next-step guidance right now.'
      );
    } finally {
      setAdviceLoading(false);
    }
  };

  const handleSubmitWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCase || submittingWithdraw) return;

    const cleanReasonText = withdrawReasonText.trim();
    if (withdrawReasonCategory === 'Other' && cleanReasonText.length < 5) {
      setActionMsg(
        'Please write your withdrawal reason in the text box (minimum 5 characters) when selecting Other.'
      );
      return;
    }

    setSubmittingWithdraw(true);
    setActionMsg(null);
    try {
      if (user && profile) {
        await requestComplaintWithdrawal(activeCase, user, profile, {
          reasonCategory: withdrawReasonCategory,
          reasonText: cleanReasonText,
        });
        await onRefreshComplaints();
        const res = await fetchComplaintDetails(activeCase.id);
        setTimeline(res.timeline);
      } else if (citizenSession) {
        await requestRegisteredCitizenWithdrawal(citizenSession, activeCase.id, {
          reasonCategory: withdrawReasonCategory,
          reasonText: cleanReasonText,
        });
        await onRefreshComplaints();
        const res = await fetchRegisteredCitizenComplaintDetails(citizenSession, activeCase.id);
        setTimeline(res.timeline);
      }
      setShowWithdrawPanel(false);
      setWithdrawReasonText('');
      setActionMsg(
        `Withdrawal request submitted for ${activeCase.caseNumber} (${withdrawReasonCategory}). Awaiting Police verification and approval.`
      );
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : 'Unable to submit case withdrawal request.'
      );
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  const handleOfficialWithdrawalReview = async (decision: 'approved' | 'rejected') => {
    if (!user || !profile || !activeCase || reviewingWithdraw) return;
    setReviewingWithdraw(true);
    setActionMsg(null);
    try {
      await reviewWithdrawalByPolice(
        activeCase,
        user,
        profile,
        decision,
        policeWithdrawRemark.trim()
      );
      await onRefreshComplaints();
      const res = await fetchComplaintDetails(activeCase.id);
      setTimeline(res.timeline);
      setPoliceWithdrawRemark('');
      setActionMsg(
        decision === 'approved'
          ? `Case ${activeCase.caseNumber} withdrawal verified and approved. Status is now Withdrawn.`
          : `Withdrawal request for ${activeCase.caseNumber} rejected; case remains active for investigation.`
      );
    } catch (err) {
      setActionMsg(
        err instanceof Error ? err.message : 'Unable to complete withdrawal verification.'
      );
    } finally {
      setReviewingWithdraw(false);
    }
  };

  if (!user && !citizenSession) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-4">
        <FileText className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" />
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
          Sign in to access your Case Docket
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          Track complaint status transitions, view police or lawyer updates, and exchange
          case messages securely.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors"
        >
          Sign In or Register
        </button>
      </div>
    );
  }

  const effectiveRole =
    profile?.role === 'admin' ? activePerspective : profile?.role || 'citizen';
  const isOfficialActing =
    effectiveRole === 'lawyer' || effectiveRole === 'police' || effectiveRole === 'admin';
  const isWithdrawn = activeCase?.status === 'Withdrawn';
  const isTerminal =
    activeCase?.status === 'Resolved' ||
    activeCase?.status === 'Closed' ||
    isWithdrawn;
  const isCaseOwner = Boolean(
    activeCase &&
      (activeCase.complainantId === user?.uid ||
        activeCase.complainantId === 'registered' ||
        profile?.role === 'admin')
  );
  const hasPendingWithdrawal = Boolean(
    activeCase &&
      (activeCase.status === 'Withdrawal Requested' ||
        activeCase.withdrawalStatus === 'pending')
  );

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {effectiveRole === 'lawyer'
              ? 'Legal Counsel Queue'
              : effectiveRole === 'police'
              ? 'Police Liaison Queue'
              : effectiveRole === 'admin'
              ? 'All Platform Cases'
              : 'My Filed Complaints'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Live case status, statutory record, timeline audit, and direct multi-party messaging.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search case ID or title..."
              className="pl-9 pr-3.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg w-56 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="inline-flex flex-wrap p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'open', label: 'Active' },
                { id: 'resolved', label: 'Resolved' },
                { id: 'withdrawn', label: 'Withdrawn' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-950 text-indigo-700 dark:text-indigo-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Queue Metrics Strip */}
      {complaints.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Cases</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
              {complaints.length}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">New / Pending Action</div>
            <div className="text-xl font-bold text-indigo-700 dark:text-indigo-400 tabular-nums mt-0.5">
              {complaints.filter((c) => c.status === 'Submitted' || c.status === 'AI Triaged').length}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">FIR / Active Action</div>
            <div className="text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
              {
                complaints.filter((c) =>
                  ['Lawyer Assigned', 'Police Review', 'FIR / Action Initiated'].includes(c.status)
                ).length
              }
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Resolved</div>
            <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
              {
                complaints.filter(
                  (c) => c.status === 'Resolved' || c.status === 'Closed'
                ).length
              }
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">Withdrawn</div>
            <div className="text-xl font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-0.5">
              {complaints.filter((c) => c.status === 'Withdrawn').length}
            </div>
            {complaints.some(
              (c) => c.status === 'Withdrawal Requested' || c.withdrawalStatus === 'pending'
            ) && (
              <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 mt-0.5">
                {
                  complaints.filter(
                    (c) => c.status === 'Withdrawal Requested' || c.withdrawalStatus === 'pending'
                  ).length
                }{' '}
                pending approval
              </div>
            )}
          </div>
        </div>
      )}

      {loadingComplaints ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 flex items-center justify-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
          Loading case docket...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-3">
          <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            No complaints found in this queue
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            Start an AI Legal Intake conversation to extract applicable statutory sections and file
            your first trackable complaint.
          </p>
          <button
            type="button"
            onClick={onGoToIntake}
            className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors"
          >
            Start AI Legal Intake
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Case Docket List */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400">
              <span>Case Docket ({filtered.length})</span>
              <span>Updated</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
              {filtered.map((item) => {
                const isSelected = activeCase?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectComplaint(item.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                        {item.caseNumber}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                        {formatTimestamp(item.updatedAt)}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 line-clamp-1">
                      {item.title}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${getStatusColorClass(item.status)}`}>
                        {item.status}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Active Case Inspector */}
          {activeCase && (
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                        {activeCase.caseNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{activeCase.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Urgency: {activeCase.urgency}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${getStatusColorClass(activeCase.status)}`}>
                        {activeCase.status}
                      </span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">
                      {activeCase.title}
                    </h2>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Filed by {activeCase.complainantName} · Incident: {activeCase.incidentDate} ·{' '}
                      {activeCase.location}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleFetchNextSteps()}
                    disabled={adviceLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/70 transition-colors whitespace-nowrap shrink-0"
                  >
                    {adviceLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    AI Next Steps
                  </button>
                </div>

                {/* Citizen Contact & Filing Relation Details */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-indigo-50/40 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-800/60 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Users className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      Relation &amp; Affected Person
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {activeCase.complaintRelation || 'Self'}
                      {activeCase.relatedPersonName ? ` · ${activeCase.relatedPersonName}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      Citizen Phone
                    </div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                      {activeCase.citizenPhone || 'Not provided'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Home className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      Citizen Address
                    </div>
                    <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5 line-clamp-2">
                      {activeCase.citizenAddress || 'Not provided'}
                    </div>
                  </div>
                </div>

                {/* Official Jurisdiction & Reference Numbers Strip (Station Number, FIR Number, Counsel Number) */}
                {(activeCase.state ||
                  activeCase.assignedStationNumber ||
                  activeCase.policeStationRef ||
                  activeCase.counselCaseRef) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        India Jurisdiction
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {[
                          activeCase.village,
                          activeCase.mandal,
                          activeCase.district,
                          activeCase.state,
                        ]
                          .filter(Boolean)
                          .join(', ') || activeCase.location}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Assigned Station Number
                      </div>
                      <div className="font-mono font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                        {activeCase.assignedStationNumber || 'Unlocked / Pending'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        FIR / GD Number
                      </div>
                      <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        {activeCase.policeStationRef || 'Awaiting FIR Filing'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Counsel Number
                      </div>
                      <div className="font-mono font-bold text-indigo-700 dark:text-indigo-300 mt-0.5">
                        {activeCase.counselCaseRef || 'Awaiting Counsel Case'}
                      </div>
                    </div>
                  </div>
                )}

                {actionMsg && (
                  <div className="bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg px-3.5 py-2.5 text-xs font-medium text-indigo-900 dark:text-indigo-200">
                    {actionMsg}
                  </div>
                )}

                {aiAdvice && (
                  <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Stage Guidance: {aiAdvice.stageOverview}
                    </div>
                    <ul className="list-disc list-inside text-xs text-slate-700 dark:text-slate-300 space-y-1">
                      {aiAdvice.steps.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                    <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                      {aiAdvice.expectedTimelineNote}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Case Summary
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {activeCase.summary}
                  </p>
                </div>

                {activeCase.legalSections.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Applicable Statutory Sections
                    </div>
                    <ul className="space-y-1 text-xs font-mono-tabular text-slate-700 dark:text-slate-300">
                      {activeCase.legalSections.map((sec, idx) => (
                        <li key={idx}>{sec}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Connected Authorities & Full Contact Information */}
                {(() => {
                  const policeMeta = resolveOfficialContactByNameOrId(
                    activeCase.assignedPoliceId || activeCase.assignedPoliceName,
                    'police',
                    professionals
                  );
                  const lawyerMeta = resolveOfficialContactByNameOrId(
                    activeCase.assignedLawyerId || activeCase.assignedLawyerName,
                    'lawyer',
                    professionals
                  );
                  const ioPhone = activeCase.assignedPolicePhone || policeMeta?.phone || '';
                  const ioEmail = activeCase.assignedPoliceEmail || policeMeta?.email || '';
                  const ioBadge = activeCase.assignedPoliceBadge || policeMeta?.badgeOrBarId || '';
                  const ioStation =
                    activeCase.assignedPoliceStation || policeMeta?.officeLocation || '';

                  const advPhone = activeCase.assignedLawyerPhone || lawyerMeta?.phone || '';
                  const advEmail = activeCase.assignedLawyerEmail || lawyerMeta?.email || '';
                  const advBar = activeCase.assignedLawyerBarId || lawyerMeta?.badgeOrBarId || '';
                  const advChamber =
                    activeCase.assignedLawyerChamber || lawyerMeta?.officeLocation || '';

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                      <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-800/70 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                            <Shield className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                            Investigation Officer (Police)
                          </div>
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                            {hasAssignedPolice ? (
                              <>
                                <Lock className="w-3 h-3" />
                                Locked
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3 h-3" />
                                Unlocked
                              </>
                            )}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {activeCase.assignedPoliceName || 'Awaiting station officer assignment'}
                        </div>
                        <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                          {(activeCase.assignedStationNumber || policeMeta?.stationNumber) && (
                            <div>
                              <span className="font-semibold">Assigned Station No: </span>
                              <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                                {activeCase.assignedStationNumber || policeMeta?.stationNumber}
                              </span>
                            </div>
                          )}
                          {ioBadge && (
                            <div>
                              <span className="font-semibold">Badge / Unit ID: </span>
                              <span className="font-mono">{ioBadge}</span>
                            </div>
                          )}
                          {activeCase.policeStationRef && (
                            <div>
                              <span className="font-semibold">FIR / GD Ref: </span>
                              <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                                {activeCase.policeStationRef}
                              </span>
                            </div>
                          )}
                          {ioPhone && (
                            <div className="flex items-center gap-1.5">
                              <PhoneCall className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                              <span className="font-mono font-semibold">{ioPhone}</span>
                            </div>
                          )}
                          {ioEmail && (
                            <div className="flex items-center gap-1.5 truncate">
                              <Mail className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                              <span className="truncate">{ioEmail}</span>
                            </div>
                          )}
                          {ioStation && (
                            <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                              <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                              <span>{ioStation}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="p-4 bg-indigo-50/60 dark:bg-indigo-950/25 rounded-xl border border-indigo-200 dark:border-indigo-800/70 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                            <Scale className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                            Assigned Advocate (Counsel)
                          </div>
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                            {hasAssignedLawyer ? (
                              <>
                                <Lock className="w-3 h-3" />
                                Locked
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3 h-3" />
                                Unlocked
                              </>
                            )}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {activeCase.assignedLawyerName || 'Not yet connected to advocate'}
                        </div>
                        <div className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                          {advBar && (
                            <div>
                              <span className="font-semibold">Bar Council ID: </span>
                              <span className="font-mono">{advBar}</span>
                            </div>
                          )}
                          {activeCase.counselCaseRef && (
                            <div>
                              <span className="font-semibold">Counsel Number: </span>
                              <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                                {activeCase.counselCaseRef}
                              </span>
                            </div>
                          )}
                          {advPhone && (
                            <div className="flex items-center gap-1.5">
                              <PhoneCall className="w-3 h-3 text-indigo-700 dark:text-indigo-400 shrink-0" />
                              <span className="font-mono font-semibold">{advPhone}</span>
                            </div>
                          )}
                          {advEmail && (
                            <div className="flex items-center gap-1.5 truncate">
                              <Mail className="w-3 h-3 text-indigo-700 dark:text-indigo-400 shrink-0" />
                              <span className="truncate">{advEmail}</span>
                            </div>
                          )}
                          {advChamber && (
                            <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                              <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                              <span>{advChamber}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Citizen One-Time Select & Connect Police Station & Advocate Facility */}
                {!isTerminal &&
                  (activeCase.complainantId === user?.uid ||
                    activeCase.complainantId === 'registered' ||
                    profile?.role === 'admin') && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Citizen One-Time Select &amp; Connect Facility (Police Station &amp;
                            Advocate)
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Each option is enabled once for your case and permanently locks after you
                            confirm &amp; connect.
                          </div>
                        </div>
                        {hasAssignedPolice && hasAssignedLawyer && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <Lock className="w-3.5 h-3.5" />
                            Both Connected &amp; Locked
                          </span>
                        )}
                      </div>

                      {!(hasAssignedPolice && hasAssignedLawyer) && (
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <select
                            value={assignState}
                            onChange={(e) => {
                              setAssignState(e.target.value);
                              setAssignDistrict('');
                              setAssignMandal('');
                              setCustomAssignMandal('');
                              setAssignVillage('');
                              setCustomAssignVillage('');
                              setSelectedLawyerIdForConnect('');
                              setPendingConfirmRole(null);
                            }}
                            className="text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                          >
                            <option value="">State / UT</option>
                            {INDIA_STATES_DATA.map((st) => (
                              <option key={st.code} value={st.name}>
                                {st.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={assignDistrict}
                            disabled={!assignState}
                            onChange={(e) => {
                              setAssignDistrict(e.target.value);
                              setAssignMandal('');
                              setCustomAssignMandal('');
                              setAssignVillage('');
                              setCustomAssignVillage('');
                              setSelectedLawyerIdForConnect('');
                              setPendingConfirmRole(null);
                            }}
                            className="text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-55"
                          >
                            <option value="">District</option>
                            {getDistrictsForState(assignState).map((d) => (
                              <option key={d.name} value={d.name}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                          <div>
                            <select
                              value={assignMandal}
                              disabled={!assignDistrict}
                              onChange={(e) => {
                                const nextM = e.target.value;
                                setAssignMandal(nextM);
                                if (nextM !== '__custom__') {
                                  setCustomAssignMandal('');
                                  const vList = getVillagesForMandal(assignState, assignDistrict, nextM);
                                  setAssignVillage(vList[0] || '');
                                } else {
                                  setAssignVillage('__custom__');
                                }
                                setCustomAssignVillage('');
                                setPendingConfirmRole(null);
                              }}
                              className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-55"
                            >
                              <option value="">Mandal</option>
                              {getMandalsForDistrict(assignState, assignDistrict).map((m) => (
                                <option key={m.name} value={m.name}>
                                  {m.name}
                                </option>
                              ))}
                              {assignDistrict && (
                                <option value="__custom__">Other Mandal...</option>
                              )}
                            </select>
                            {assignMandal === '__custom__' && (
                              <input
                                type="text"
                                value={customAssignMandal}
                                onChange={(e) => setCustomAssignMandal(e.target.value)}
                                placeholder="Mandal name..."
                                className="w-full mt-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                              />
                            )}
                          </div>
                          <div>
                            <select
                              value={assignVillage}
                              disabled={!assignMandal}
                              onChange={(e) => {
                                setAssignVillage(e.target.value);
                                if (e.target.value !== '__custom__') setCustomAssignVillage('');
                                setPendingConfirmRole(null);
                              }}
                              className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-55"
                            >
                              <option value="">Village</option>
                              {assignMandal !== '__custom__' &&
                                getVillagesForMandal(assignState, assignDistrict, assignMandal).map(
                                  (v) => (
                                    <option key={v} value={v}>
                                      {v}
                                    </option>
                                  )
                                )}
                              {assignMandal && (
                                <option value="__custom__">Other Village...</option>
                              )}
                            </select>
                            {assignVillage === '__custom__' && (
                              <input
                                type="text"
                                value={customAssignVillage}
                                onChange={(e) => setCustomAssignVillage(e.target.value)}
                                placeholder="Village name..."
                                className="w-full mt-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                              />
                            )}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Option 1: Police Station (One-Time Select & Connect) */}
                        <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                            <span className="flex items-center gap-1.5">
                              <Shield className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              Police Station
                            </span>
                            <span
                              className={`text-[10px] uppercase tracking-wide font-semibold ${
                                hasAssignedPolice
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : 'text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {hasAssignedPolice ? 'Locked (1-Time Used)' : '1-Time Enabled'}
                            </span>
                          </div>

                          {hasAssignedPolice ? (
                            <>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                {activeCase.assignedPoliceName}
                                {activeCase.assignedStationNumber
                                  ? ` (${activeCase.assignedStationNumber})`
                                  : ''}
                              </div>
                              <button
                                type="button"
                                disabled
                                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg opacity-80 cursor-not-allowed"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                Connected &amp; Locked (1-Time Used)
                              </button>
                            </>
                          ) : resolvedAssignStation ? (
                            <>
                              <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {resolvedAssignStation.stationName}
                                </div>
                                <div className="font-mono text-amber-700 dark:text-amber-300">
                                  Station No: {resolvedAssignStation.stationNumber} ·{' '}
                                  {resolvedAssignStation.name}
                                </div>
                              </div>
                              {pendingConfirmRole === 'police' ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={connectingProf}
                                    onClick={() => void handleConnectRole(resolvedAssignStation)}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-50"
                                  >
                                    <Lock className="w-3.5 h-3.5" />
                                    {connectingProf ? 'Connecting...' : 'Confirm & Lock (1-Time)'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={connectingProf}
                                    onClick={() => setPendingConfirmRole(null)}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={connectingProf}
                                  onClick={() => setPendingConfirmRole('police')}
                                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  Select &amp; Connect Police (1-Time)
                                </button>
                              )}
                            </>
                          ) : (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Choose State, District &amp; Mandal above to enable Police Station
                              connection.
                            </div>
                          )}
                        </div>

                        {/* Option 2: District Advocate (One-Time Select & Connect) */}
                        <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                            <span className="flex items-center gap-1.5">
                              <Scale className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              District Advocate
                            </span>
                            <span
                              className={`text-[10px] uppercase tracking-wide font-semibold ${
                                hasAssignedLawyer
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : 'text-indigo-700 dark:text-indigo-300'
                              }`}
                            >
                              {hasAssignedLawyer ? 'Locked (1-Time Used)' : '1-Time Enabled'}
                            </span>
                          </div>

                          {hasAssignedLawyer ? (
                            <>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                {activeCase.assignedLawyerName}
                              </div>
                              <button
                                type="button"
                                disabled
                                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg opacity-80 cursor-not-allowed"
                              >
                                <Lock className="w-3.5 h-3.5" />
                                Connected &amp; Locked (1-Time Used)
                              </button>
                            </>
                          ) : districtAssignLawyers.length > 0 ? (
                            <>
                              <select
                                value={selectedLawyerIdForConnect}
                                onChange={(e) => {
                                  setSelectedLawyerIdForConnect(e.target.value);
                                  if (pendingConfirmRole === 'lawyer') {
                                    setPendingConfirmRole(null);
                                  }
                                }}
                                className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                <option value="">-- Choose {assignDistrict} Advocate --</option>
                                {districtAssignLawyers.map((l) => (
                                  <option key={l.id} value={l.id}>
                                    {l.name} — {l.title}
                                  </option>
                                ))}
                              </select>
                              {selectedAssignLawyer && (
                                <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                                  Bar: {selectedAssignLawyer.badgeOrBarId} ·{' '}
                                  {selectedAssignLawyer.phone}
                                </div>
                              )}
                              {pendingConfirmRole === 'lawyer' && selectedAssignLawyer ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={connectingProf}
                                    onClick={() => void handleConnectRole(selectedAssignLawyer)}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-50"
                                  >
                                    <Lock className="w-3.5 h-3.5" />
                                    {connectingProf ? 'Connecting...' : 'Confirm & Lock (1-Time)'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={connectingProf}
                                    onClick={() => setPendingConfirmRole(null)}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={!selectedAssignLawyer || connectingProf}
                                  onClick={() => setPendingConfirmRole('lawyer')}
                                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-45 transition-colors"
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  Select &amp; Connect Advocate (1-Time)
                                </button>
                              )}
                            </>
                          ) : (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Choose State &amp; District above to enable District Advocate
                              selection.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                {/* Citizen Case Withdrawal Request & Status Panel */}
                {isCaseOwner && (
                  <div className="space-y-3">
                    {isWithdrawn ? (
                      <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                            <FileX2 className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                            Case Withdrawn &amp; Closed (Police Verified)
                          </span>
                          {activeCase.withdrawalReviewedBy && (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Approved by {activeCase.withdrawalReviewedBy}
                            </span>
                          )}
                        </div>
                        {activeCase.withdrawalReasonCategory && (
                          <div className="text-slate-700 dark:text-slate-300">
                            <span className="font-semibold">Withdrawal Reason: </span>
                            {activeCase.withdrawalReasonCategory}
                            {activeCase.withdrawalReasonText
                              ? ` — ${activeCase.withdrawalReasonText}`
                              : ''}
                          </div>
                        )}
                        {activeCase.withdrawalReviewNote && (
                          <div className="text-slate-600 dark:text-slate-400">
                            <span className="font-semibold">Police Verification Note: </span>
                            {activeCase.withdrawalReviewNote}
                          </div>
                        )}
                      </div>
                    ) : hasPendingWithdrawal ? (
                      <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold text-rose-900 dark:text-rose-200">
                            <Clock className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                            Withdrawal Requested — Awaiting Police Verification
                          </span>
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                            Pending Police Approval
                          </span>
                        </div>
                        <div className="text-rose-900 dark:text-rose-200">
                          <span className="font-semibold">Reason Selected: </span>
                          {activeCase.withdrawalReasonCategory || 'Submitted'}
                          {activeCase.withdrawalReasonText
                            ? ` — ${activeCase.withdrawalReasonText}`
                            : ''}
                        </div>
                        <p className="text-[11px] text-rose-800/90 dark:text-rose-300/90">
                          Your request has been sent to the Police Station. Once verified and
                          approved by the officer, your case will be marked Withdrawn.
                        </p>
                      </div>
                    ) : !isTerminal ? (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-3">
                        {activeCase.withdrawalStatus === 'rejected' &&
                          activeCase.withdrawalReviewNote && (
                            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
                              <div className="font-semibold flex items-center gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                                Previous Withdrawal Request Declined by{' '}
                                {activeCase.withdrawalReviewedBy || 'Police'}
                              </div>
                              <div>{activeCase.withdrawalReviewNote}</div>
                            </div>
                          )}

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              Need to Withdraw This Complaint?
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Choose your reason (or write your own under Other). Police will verify
                              and approve the withdrawal.
                            </div>
                          </div>
                          {!showWithdrawPanel && (
                            <button
                              type="button"
                              onClick={() => setShowWithdrawPanel(true)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              <FileX2 className="w-3.5 h-3.5" />
                              Withdraw Case
                            </button>
                          )}
                        </div>

                        {showWithdrawPanel && (
                          <form
                            onSubmit={(e) => void handleSubmitWithdrawal(e)}
                            className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700"
                          >
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                              Select Reason for Case Withdrawal
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {WITHDRAWAL_REASONS.map((reason) => {
                                const selected = withdrawReasonCategory === reason.value;
                                return (
                                  <button
                                    key={reason.value}
                                    type="button"
                                    onClick={() => {
                                      setWithdrawReasonCategory(reason.value);
                                      if (reason.value !== 'Other') {
                                        setWithdrawReasonText('');
                                      }
                                    }}
                                    className={`text-left px-3 py-2.5 rounded-lg border text-xs transition-colors flex items-start justify-between gap-2 ${
                                      selected
                                        ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-900 dark:text-rose-100 ring-1 ring-rose-500/30'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <div>
                                      <div className="font-semibold">{reason.label}</div>
                                      <div className="text-[11px] opacity-80 mt-0.5 leading-snug">
                                        {reason.description}
                                      </div>
                                    </div>
                                    <span
                                      className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 mt-0.5 ${
                                        selected
                                          ? 'bg-rose-600 border-rose-600 text-white'
                                          : 'border-slate-300 dark:border-slate-600'
                                      }`}
                                    >
                                      {selected && <CheckCircle2 className="w-3 h-3" />}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>

                            {withdrawReasonCategory === 'Other' && (
                              <div className="space-y-1.5">
                                <label
                                  htmlFor="withdraw-reason-textbox"
                                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                                >
                                  Write Your Withdrawal Reason (Required)
                                </label>
                                <textarea
                                  id="withdraw-reason-textbox"
                                  rows={3}
                                  required
                                  maxLength={FIELD_LIMITS.withdrawalReasonText}
                                  value={withdrawReasonText}
                                  onChange={(e) => setWithdrawReasonText(e.target.value)}
                                  placeholder="Please write your reason for withdrawing this complaint (minimum 5 characters)..."
                                  className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-rose-500"
                                />
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={submittingWithdraw}
                                onClick={() => {
                                  setShowWithdrawPanel(false);
                                  setWithdrawReasonText('');
                                }}
                                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={submittingWithdraw}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                              >
                                {submittingWithdraw ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <FileX2 className="w-3.5 h-3.5" />
                                )}
                                Submit Withdrawal for Police Approval
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    ) : null}
                  </div>
                )}

                {/* Latest Official Action Note visible to Citizen & Officials */}
                {(activeCase.officialNote ||
                  activeCase.policeStationRef ||
                  activeCase.counselCaseRef ||
                  activeCase.resolvedBy) && (
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <span>Official Case Action & Notes</span>
                      <div className="flex flex-wrap items-center gap-3">
                        {activeCase.counselCaseRef && (
                          <span className="font-mono-tabular text-indigo-700 dark:text-indigo-400">
                            Counsel Ref: {activeCase.counselCaseRef}
                          </span>
                        )}
                        {activeCase.policeStationRef && (
                          <span className="font-mono-tabular text-amber-700 dark:text-amber-400">
                            FIR / GD Ref: {activeCase.policeStationRef}
                          </span>
                        )}
                      </div>
                    </div>
                    {activeCase.officialNote && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {activeCase.officialNote}
                      </p>
                    )}
                    {activeCase.resolvedBy && (
                      <div
                        className={`text-xs font-semibold pt-0.5 ${
                          activeCase.status === 'Withdrawn'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {activeCase.status === 'Withdrawn'
                          ? `Withdrawal approved: ${activeCase.withdrawalReviewedBy || activeCase.resolvedBy}`
                          : `Resolved by: ${activeCase.resolvedBy}`}
                      </div>
                    )}
                  </div>
                )}

                {/* Official Action Controls (Verified Lawyer / Police / Admin) */}
                {isOfficialActing && isTerminal && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                    {isWithdrawn ? (
                      <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200">
                        <span className="font-bold">Case Withdrawn &amp; Closed</span>
                        {activeCase.withdrawalReviewedBy
                          ? ` — Verified by ${activeCase.withdrawalReviewedBy}`
                          : ''}
                        . Withdrawn cases cannot be reopened.
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-emerald-900 dark:text-emerald-200">
                          <span className="font-bold">Case Resolved</span>
                          {activeCase.resolvedBy ? ` by ${activeCase.resolvedBy}` : ''}. Other
                          action and resolve controls are disabled until reopened.
                        </div>
                        <button
                          type="button"
                          disabled={updatingCase}
                          onClick={() =>
                            void handleQuickOfficialAction(
                              effectiveRole === 'lawyer'
                                ? 'Lawyer Assigned'
                                : activeCase.policeStationRef
                                ? 'FIR / Action Initiated'
                                : 'Police Review',
                              'Case reopened for further action.',
                              false,
                              true
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-sm disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reopen Case
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {isOfficialActing &&
                  (effectiveRole === 'police' || effectiveRole === 'admin') &&
                  hasPendingWithdrawal && (
                    <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                          <Shield className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                          Police Verification: Citizen Withdrawal Request
                        </div>
                        <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                          Pending Verification
                        </span>
                      </div>
                      <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                        <div>
                          <span className="font-semibold">Citizen Reason: </span>
                          {activeCase.withdrawalReasonCategory || 'Submitted'}
                        </div>
                        {activeCase.withdrawalReasonText && (
                          <div>
                            <span className="font-semibold">Details: </span>
                            {activeCase.withdrawalReasonText}
                          </div>
                        )}
                      </div>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.withdrawalReviewNote}
                        value={policeWithdrawRemark}
                        onChange={(e) => setPoliceWithdrawRemark(e.target.value)}
                        placeholder="Enter police verification remarks (e.g., Complainant verified over phone/in-person)..."
                        className="w-full text-xs border border-amber-300 dark:border-amber-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={reviewingWithdraw}
                          onClick={() => void handleOfficialWithdrawalReview('approved')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-50"
                        >
                          {reviewingWithdraw && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Verify &amp; Approve Withdrawal
                        </button>
                        <button
                          type="button"
                          disabled={reviewingWithdraw}
                          onClick={() => void handleOfficialWithdrawalReview('rejected')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-200 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg disabled:opacity-50"
                        >
                          Reject &amp; Keep Case Active
                        </button>
                      </div>
                    </div>
                  )}

                {isOfficialActing && !isTerminal && (
                  <form
                    onSubmit={handleOfficialUpdate}
                    className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Official Action Workbench ({effectiveRole})
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(effectiveRole === 'police' || effectiveRole === 'admin') && (
                          <>
                            <button
                              type="button"
                              disabled={updatingCase || Boolean(activeCase.policeStationRef)}
                              onClick={() =>
                                void handleQuickOfficialAction(
                                  'FIR / Action Initiated',
                                  'FIR / General Diary entry registered.',
                                  true
                                )
                              }
                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-md disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              {activeCase.policeStationRef
                                ? `FIR Generated (${activeCase.policeStationRef})`
                                : 'Generate FIR Number'}
                            </button>
                            <button
                              type="button"
                              disabled={updatingCase}
                              onClick={() =>
                                void handleQuickOfficialAction(
                                  'Police Review',
                                  'Incident received by Police Liaison Desk and assigned for preliminary verification.'
                                )
                              }
                              className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45"
                            >
                              Take Up for Review
                            </button>
                            <button
                              type="button"
                              disabled={updatingCase}
                              onClick={() =>
                                void handleQuickOfficialAction(
                                  'FIR / Action Initiated',
                                  'Police investigation action recorded.'
                                )
                              }
                              className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45"
                            >
                              Action Taken
                            </button>
                          </>
                        )}
                        {(effectiveRole === 'lawyer' || effectiveRole === 'admin') && (
                          <button
                            type="button"
                            disabled={updatingCase}
                            onClick={() =>
                              void handleQuickOfficialAction(
                                'Lawyer Assigned',
                                'Advocate accepted the brief and initiated legal notice / representation.'
                              )
                            }
                            className="px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-md hover:bg-indigo-100 dark:hover:bg-indigo-900/70 disabled:opacity-45"
                          >
                            Action Taken / File Notice
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value as ComplaintStatus)}
                        className="text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        {COMPLAINT_STATUSES.filter((s) =>
                          effectiveRole === 'lawyer'
                            ? ['AI Triaged', 'Lawyer Assigned', 'Resolved'].includes(s)
                            : effectiveRole === 'police'
                            ? ['Police Review', 'FIR / Action Initiated', 'Resolved'].includes(s)
                            : true
                        ).map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      {(effectiveRole === 'police' || effectiveRole === 'admin') && (
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.policeStationRef}
                          value={policeRef}
                          onChange={(e) => setPoliceRef(e.target.value)}
                          placeholder="Station GD / FIR Reference No."
                          className="text-xs font-mono-tabular border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      )}
                    </div>
                    <textarea
                      rows={2}
                      maxLength={FIELD_LIMITS.officialNote}
                      value={officialNote}
                      onChange={(e) => setOfficialNote(e.target.value)}
                      placeholder="Official guidance, station action, or next hearing note..."
                      className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={updatingCase}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                      >
                        {updatingCase && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Record Official Update
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Unified Case Evidence Vault (works for Google Citizens, Registered Citizens & Police/Lawyer uploads) */}
              {(user || citizenSession) && (
                <PortalEvidencePanel
                  caseId={activeCase.id}
                  initialItems={portalEvidence}
                  canUpload={
                    !isTerminal &&
                    (activeCase.complainantId === user?.uid ||
                      activeCase.complainantId === 'registered' ||
                      profile?.role === 'admin')
                  }
                  currentActorUid={user?.uid || citizenSession?.uid}
                  defaultCategoryLabel="Incident Screenshot / Photo"
                  getBearerToken={getEvidenceBearerToken}
                  onEvidenceChanged={(next) => setPortalEvidence(next)}
                />
              )}

              {/* Legacy Cloud Storage Attachments (if present for Google accounts) */}
              {user && profile && attachments.length > 0 && (
                <CaseAttachments
                  complaint={activeCase}
                  user={user}
                  profile={profile}
                  effectiveRole={effectiveRole}
                  attachments={attachments}
                  loading={detailsLoading}
                  onAttachmentsChanged={() => refreshActiveDetails(activeCase.id)}
                />
              )}

              {/* Timeline & Case Messages */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Timeline */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    Case Progress Timeline
                  </div>
                  {detailsLoading ? (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Loading timeline...
                    </div>
                  ) : timeline.length === 0 ? (
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      No timeline entries yet.
                    </div>
                  ) : (
                    <ol className="space-y-3">
                      {timeline.map((evt) => (
                        <li
                          key={evt.id}
                          className="text-xs space-y-0.5 pb-2.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                              {evt.status}
                            </span>
                            <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                              {formatTimestamp(evt.createdAt)}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300">{evt.note}</p>
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">
                            {evt.actorName} ({evt.actorRole})
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                {/* Case Messages */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <MessageSquare className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      Case Consultation Thread
                    </div>
                    <div className="space-y-2.5 max-h-[260px] overflow-y-auto">
                      {messages.length === 0 ? (
                        <div className="text-xs text-slate-500 dark:text-slate-400 py-4">
                          No messages yet. Share updates or questions with your assigned
                          counsel or police liaison.
                        </div>
                      ) : (
                        messages.map((m) => (
                          <div
                            key={m.id}
                            className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {m.senderName} · {m.senderRole}
                              </span>
                              <span className="tabular-nums">
                                {formatTimestamp(m.createdAt)}
                              </span>
                            </div>
                            <p className="text-slate-700 dark:text-slate-200 whitespace-pre-line">
                              {m.body}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <form
                    onSubmit={handleSendMessage}
                    className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
                  >
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.messageBody}
                      value={msgInput}
                      onChange={(e) => setMsgInput(e.target.value)}
                      placeholder="Write a case message..."
                      className="flex-1 text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="submit"
                      disabled={sendingMsg || !msgInput.trim()}
                      className="p-2 text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg disabled:opacity-45 transition-colors"
                      aria-label="Send message"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
