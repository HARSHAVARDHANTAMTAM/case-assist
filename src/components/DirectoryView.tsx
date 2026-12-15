import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Building2,
  CheckCircle2,
  Database,
  Link2,
  Loader2,
  Lock,
  Mail,
  MapPin,
  PhoneCall,
  Scale,
  Shield,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  CitizenAuthSession,
  ComplaintRecord,
  PortalRole,
  PortalSession,
  ProfessionalProfile,
  UserProfile,
} from '../types/case';
import {
  connectProfessionalToComplaint,
  connectRegisteredCitizenProfessional,
} from '../services/firestoreService';
import {
  INDIA_STATES_DATA,
  getDistrictsForState,
  getLawyersByDistrict,
  getMandalsForDistrict,
  getVillagesForMandal,
  resolveJurisdictionalPoliceStation,
} from '../data/indiaLocations';

interface DirectoryViewProps {
  user: User | null;
  profile: UserProfile | null;
  citizenSession: CitizenAuthSession | null;
  professionals: ProfessionalProfile[];
  myComplaints: ComplaintRecord[];
  portalSession: PortalSession | null;
  onOpenPortal: (role: PortalRole) => void;
  onOpenDatabase: () => void;
  onRefreshDirectory: () => Promise<void>;
  onRefreshComplaints: () => Promise<void>;
  onSignIn: () => void;
  onConnectedToCase: (complaintId: string) => void;
}

const CUSTOM_OPTION = '__custom__';

export const DirectoryView: React.FC<DirectoryViewProps> = ({
  user,
  profile,
  citizenSession,
  myComplaints,
  portalSession,
  onOpenPortal,
  onOpenDatabase,
  onRefreshComplaints,
  onSignIn,
  onConnectedToCase,
}) => {
  const [selectedComplaintId, setSelectedComplaintId] = useState<string>('');
  const [selectedState, setSelectedState] = useState<string>('');
  const [selectedDistrict, setSelectedDistrict] = useState<string>('');
  const [selectedMandal, setSelectedMandal] = useState<string>('');
  const [customMandal, setCustomMandal] = useState<string>('');
  const [selectedVillage, setSelectedVillage] = useState<string>('');
  const [customVillage, setCustomVillage] = useState<string>('');

  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [pendingConfirmProf, setPendingConfirmProf] = useState<
    (ProfessionalProfile & { stationNumber?: string }) | null
  >(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const openComplaints = useMemo(
    () =>
      myComplaints.filter(
        (c) => c.status !== 'Resolved' && c.status !== 'Closed' && c.status !== 'Withdrawn'
      ),
    [myComplaints]
  );
  const activeTargetId = selectedComplaintId || openComplaints[0]?.id || '';
  const activeTargetComplaint = useMemo(
    () => openComplaints.find((c) => c.id === activeTargetId) || null,
    [openComplaints, activeTargetId]
  );

  const hasAssignedPolice = Boolean(
    activeTargetComplaint &&
      (activeTargetComplaint.assignedPoliceId ||
        (activeTargetComplaint.assignedPoliceName &&
          !activeTargetComplaint.assignedPoliceName.toLowerCase().includes('queue') &&
          !activeTargetComplaint.assignedPoliceName.toLowerCase().includes('unassigned')))
  );
  const hasAssignedLawyer = Boolean(
    activeTargetComplaint &&
      (activeTargetComplaint.assignedLawyerId ||
        (activeTargetComplaint.assignedLawyerName &&
          !activeTargetComplaint.assignedLawyerName.toLowerCase().includes('queue') &&
          !activeTargetComplaint.assignedLawyerName.toLowerCase().includes('unassigned')))
  );

  const bothRolesLocked = Boolean(
    activeTargetComplaint && hasAssignedPolice && hasAssignedLawyer
  );

  // Sync selector whenever active complaint changes so stale locations do not carry over
  useEffect(() => {
    setPendingConfirmProf(null);
    if (!activeTargetComplaint) return;
    if (activeTargetComplaint.state) {
      setSelectedState(activeTargetComplaint.state);
      setSelectedDistrict(activeTargetComplaint.district || '');
      if (activeTargetComplaint.mandal) {
        const mandalList = getMandalsForDistrict(
          activeTargetComplaint.state,
          activeTargetComplaint.district || ''
        );
        const matchesMandal = mandalList.some(
          (m) => m.name.toLowerCase() === activeTargetComplaint.mandal?.toLowerCase()
        );
        if (matchesMandal) {
          setSelectedMandal(activeTargetComplaint.mandal);
          setCustomMandal('');
        } else {
          setSelectedMandal(CUSTOM_OPTION);
          setCustomMandal(activeTargetComplaint.mandal);
        }
      } else {
        setSelectedMandal('');
        setCustomMandal('');
      }
      if (activeTargetComplaint.village) {
        const vList = getVillagesForMandal(
          activeTargetComplaint.state,
          activeTargetComplaint.district || '',
          activeTargetComplaint.mandal || ''
        );
        const matchesVillage = vList.some(
          (v) => v.toLowerCase() === activeTargetComplaint.village?.toLowerCase()
        );
        if (matchesVillage) {
          setSelectedVillage(activeTargetComplaint.village);
          setCustomVillage('');
        } else {
          setSelectedVillage(CUSTOM_OPTION);
          setCustomVillage(activeTargetComplaint.village);
        }
      } else {
        setSelectedVillage('');
        setCustomVillage('');
      }
    } else {
      setSelectedState('');
      setSelectedDistrict('');
      setSelectedMandal('');
      setCustomMandal('');
      setSelectedVillage('');
      setCustomVillage('');
    }
  }, [activeTargetComplaint?.id]);

  const districts = useMemo(
    () => (selectedState ? getDistrictsForState(selectedState) : []),
    [selectedState]
  );
  const mandals = useMemo(
    () => (selectedState && selectedDistrict ? getMandalsForDistrict(selectedState, selectedDistrict) : []),
    [selectedState, selectedDistrict]
  );
  const villages = useMemo(
    () =>
      selectedState && selectedDistrict && selectedMandal && selectedMandal !== CUSTOM_OPTION
        ? getVillagesForMandal(selectedState, selectedDistrict, selectedMandal)
        : [],
    [selectedState, selectedDistrict, selectedMandal]
  );

  const effectiveMandal =
    selectedMandal === CUSTOM_OPTION ? customMandal.trim() : selectedMandal.trim();
  const effectiveVillage =
    selectedVillage === CUSTOM_OPTION
      ? customVillage.trim()
      : selectedVillage.trim() || effectiveMandal;

  const assignedStation = useMemo(() => {
    if (!selectedState || !selectedDistrict || !effectiveMandal) return null;
    return resolveJurisdictionalPoliceStation(
      selectedState,
      selectedDistrict,
      effectiveMandal,
      effectiveVillage
    );
  }, [selectedState, selectedDistrict, effectiveMandal, effectiveVillage]);

  const districtLawyers = useMemo(() => {
    if (!selectedState || !selectedDistrict) return [];
    return getLawyersByDistrict(selectedState, selectedDistrict);
  }, [selectedState, selectedDistrict]);

  const handleStateChange = (nextState: string) => {
    setSelectedState(nextState);
    setSelectedDistrict('');
    setSelectedMandal('');
    setCustomMandal('');
    setSelectedVillage('');
    setCustomVillage('');
    setPendingConfirmProf(null);
    setFeedback(null);
  };

  const handleDistrictChange = (nextDistrict: string) => {
    setSelectedDistrict(nextDistrict);
    setSelectedMandal('');
    setCustomMandal('');
    setSelectedVillage('');
    setCustomVillage('');
    setPendingConfirmProf(null);
    setFeedback(null);
  };

  const handleMandalChange = (nextMandal: string) => {
    setSelectedMandal(nextMandal);
    if (nextMandal !== CUSTOM_OPTION) {
      setCustomMandal('');
      const vList = getVillagesForMandal(selectedState, selectedDistrict, nextMandal);
      setSelectedVillage(vList[0] || '');
    } else {
      setSelectedVillage(CUSTOM_OPTION);
    }
    setCustomVillage('');
    setPendingConfirmProf(null);
    setFeedback(null);
  };

  const handleConnect = async (prof: ProfessionalProfile & { stationNumber?: string }) => {
    const isSignedIn = Boolean((user && profile) || citizenSession);
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    const target = openComplaints.find((c) => c.id === activeTargetId);
    if (!target) {
      setFeedback('File an active complaint first before assigning a Police Station or District Advocate.');
      return;
    }
    if (prof.roleType === 'police' && hasAssignedPolice) {
      setFeedback('A Police Station is already assigned to this complaint and cannot be reassigned.');
      return;
    }
    if (prof.roleType === 'lawyer' && hasAssignedLawyer) {
      setFeedback('An Advocate is already assigned to this complaint and cannot be reassigned.');
      return;
    }

    setConnectingId(prof.id);
    setFeedback(null);
    try {
      const locationMeta = {
        state: selectedState,
        district: selectedDistrict,
        mandal: effectiveMandal,
        village: effectiveVillage,
      };
      if (user && profile) {
        await connectProfessionalToComplaint(target, user, profile, prof, locationMeta);
      } else if (citizenSession) {
        await connectRegisteredCitizenProfessional(citizenSession, target.id, {
          professionalId: prof.id,
          roleType: prof.roleType,
          state: selectedState,
          district: selectedDistrict,
          mandal: effectiveMandal,
          village: effectiveVillage,
        });
      }
      await onRefreshComplaints();
      setPendingConfirmProf(null);
      setFeedback(
        prof.roleType === 'police' && prof.stationNumber
          ? `Confirmed, assigned & locked ${prof.name} (Station No: ${prof.stationNumber}) to case ${target.caseNumber}.`
          : `Confirmed, assigned & locked ${prof.name} (${selectedDistrict} District) to case ${target.caseNumber}.`
      );
      onConnectedToCase(target.id);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setConnectingId(null);
    }
  };

  const selectClass =
    'w-full border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            India Police Jurisdiction &amp; District Advocates
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Select your <strong>State, District, Mandal &amp; Village</strong> to locate your
            assigned jurisdictional Police Station (with Station Number) and Advocates practicing in
            that District.
          </p>
        </div>
      </div>

      {/* No active complaint banner for signed-in citizen */}
      {(user || citizenSession) && openComplaints.length === 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
          <Unlock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
          <span>
            You do not have an open complaint yet. File a complaint in <strong>File Case</strong>{' '}
            to enable the one-time <strong>Select &amp; Connect Police Station / Advocate</strong>{' '}
            facility.
          </span>
        </div>
      )}

      {/* Case Selector Strip when user has open complaints */}
      {(user || citizenSession) && openComplaints.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                Citizen One-Time Official Selection &amp; Connection Facility
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Select &amp; connect one Police Station and one District Advocate per complaint
                (enabled once; locks immediately after connection).
              </div>
            </div>
            <select
              value={activeTargetId}
              onChange={(e) => {
                setSelectedComplaintId(e.target.value);
                setPendingConfirmProf(null);
              }}
              className="text-xs font-medium text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 min-w-[280px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {openComplaints.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.caseNumber} — {c.title} ({c.status})
                </option>
              ))}
            </select>
          </div>
          {activeTargetComplaint && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2.5 border-t border-slate-100 dark:border-slate-800">
              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                  hasAssignedPolice
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-amber-50/60 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                }`}
              >
                {hasAssignedPolice ? (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Unlock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                )}
                <span className="truncate font-medium">
                  {hasAssignedPolice
                    ? `Police Locked (1-Time Used): ${activeTargetComplaint.assignedPoliceName}${
                        activeTargetComplaint.assignedStationNumber
                          ? ` (${activeTargetComplaint.assignedStationNumber})`
                          : ''
                      }`
                    : 'Police Station: Enabled (1-Time Select & Connect Available)'}
                </span>
              </div>
              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
                  hasAssignedLawyer
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                    : 'bg-indigo-50/60 dark:bg-indigo-950/25 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200'
                }`}
              >
                {hasAssignedLawyer ? (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Unlock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                )}
                <span className="truncate font-medium">
                  {hasAssignedLawyer
                    ? `Advocate Locked (1-Time Used): ${activeTargetComplaint.assignedLawyerName}`
                    : 'District Advocate: Enabled (1-Time Select & Connect Available)'}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* India Cascading Location Selector: State -> District -> Mandal -> Village */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <MapPin className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            Select India Location (State · District · Mandal · Village)
          </div>
          {bothRolesLocked && activeTargetComplaint ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <Lock className="w-3.5 h-3.5" />
              One-Time Selection Complete &amp; Locked for {activeTargetComplaint.caseNumber}
            </span>
          ) : selectedState && selectedDistrict ? (
            <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
              Showing {selectedDistrict} District, {selectedState}
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          {[
            { label: '1. State / UT', done: Boolean(selectedState) },
            { label: '2. District', done: Boolean(selectedDistrict) },
            { label: '3. Mandal / Taluka', done: Boolean(effectiveMandal) },
            { label: '4. Village / Ward', done: Boolean(effectiveVillage) },
          ].map((s) => (
            <div
              key={s.label}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-medium ${
                s.done
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{s.label}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="dir-state"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              1. State / Union Territory
            </label>
            <select
              id="dir-state"
              value={selectedState}
              onChange={(e) => handleStateChange(e.target.value)}
              disabled={bothRolesLocked}
              className={`${selectClass} disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <option value="">-- Select State / UT --</option>
              {INDIA_STATES_DATA.map((st) => (
                <option key={st.code} value={st.name}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dir-district"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              2. District
            </label>
            <select
              id="dir-district"
              value={selectedDistrict}
              onChange={(e) => handleDistrictChange(e.target.value)}
              disabled={!selectedState || bothRolesLocked}
              className={`${selectClass} disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <option value="">
                {selectedState ? '-- Select District --' : 'Select State first'}
              </option>
              {districts.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="dir-mandal"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              3. Mandal / Taluka
            </label>
            <select
              id="dir-mandal"
              value={selectedMandal}
              onChange={(e) => handleMandalChange(e.target.value)}
              disabled={!selectedDistrict || bothRolesLocked}
              className={`${selectClass} disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <option value="">
                {selectedDistrict ? '-- Select Mandal / Taluka --' : 'Select District first'}
              </option>
              {mandals.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
              {selectedDistrict && (
                <option value={CUSTOM_OPTION}>Other / Enter Mandal...</option>
              )}
            </select>
            {selectedMandal === CUSTOM_OPTION && (
              <input
                type="text"
                disabled={bothRolesLocked}
                value={customMandal}
                onChange={(e) => setCustomMandal(e.target.value)}
                placeholder="Type Mandal / Taluka name..."
                className={`${selectClass} mt-2 disabled:opacity-60`}
              />
            )}
          </div>

          <div>
            <label
              htmlFor="dir-village"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              4. Village / Town / Ward
            </label>
            <select
              id="dir-village"
              value={selectedVillage}
              onChange={(e) => {
                setSelectedVillage(e.target.value);
                if (e.target.value !== CUSTOM_OPTION) setCustomVillage('');
              }}
              disabled={!selectedMandal || bothRolesLocked}
              className={`${selectClass} disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <option value="">
                {selectedMandal ? '-- Select Village / Town --' : 'Select Mandal first'}
              </option>
              {villages.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
              {selectedMandal && (
                <option value={CUSTOM_OPTION}>Other / Enter Village...</option>
              )}
            </select>
            {selectedVillage === CUSTOM_OPTION && (
              <input
                type="text"
                disabled={bothRolesLocked}
                value={customVillage}
                onChange={(e) => setCustomVillage(e.target.value)}
                placeholder="Type Village / Ward name..."
                className={`${selectClass} mt-2 disabled:opacity-60`}
              />
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div className="bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg px-4 py-3 text-xs font-medium text-indigo-900 dark:text-indigo-200">
          {feedback}
        </div>
      )}

      {/* Explicit Review & Confirm Assignment Bar (prevents accidental lock before citizen verifies options) */}
      {pendingConfirmProf && activeTargetComplaint && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-950 dark:text-amber-100">
              <Unlock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
              Confirm Official Assignment for {activeTargetComplaint.caseNumber}
            </div>
            <p className="text-xs text-amber-900 dark:text-amber-200">
              Selected{' '}
              <strong>
                {pendingConfirmProf.name}
                {pendingConfirmProf.stationNumber
                  ? ` (Station No: ${pendingConfirmProf.stationNumber})`
                  : ''}
              </strong>{' '}
              for {effectiveMandal || selectedDistrict}, {selectedState}. Once confirmed, this{' '}
              {pendingConfirmProf.roleType === 'police' ? 'Police Station' : 'Advocate'} slot will be
              assigned and locked.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPendingConfirmProf(null)}
              disabled={connectingId === pendingConfirmProf.id}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <X className="w-3.5 h-3.5" />
              Change Selection
            </button>
            <button
              type="button"
              onClick={() => void handleConnect(pendingConfirmProf)}
              disabled={connectingId === pendingConfirmProf.id}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-50"
            >
              {connectingId === pendingConfirmProf.id ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              Confirm, Assign &amp; Lock
            </button>
          </div>
        </div>
      )}

      {!selectedState || !selectedDistrict ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <Building2 className="w-8 h-8 text-indigo-500 dark:text-indigo-400 mx-auto" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Select your State, District, Mandal &amp; Village above
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto">
            To avoid unrelated listings, Case Assist assigns only the exact Police Station for your
            Mandal/Village (with its Station Number) and verified Advocates practicing in your
            selected District.
          </p>
          {!user && !citizenSession && (
            <button
              type="button"
              onClick={onSignIn}
              className="mt-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-colors"
            >
              Sign In or Register to Assign Cases
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Jurisdictional Police Station Result */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                Jurisdictional Police Station Assignment
              </h2>
              {assignedStation && (
                <span className="font-mono text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-md">
                  Station No: {assignedStation.stationNumber}
                </span>
              )}
            </div>

            {!assignedStation ? (
              <div className="bg-amber-50/60 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/70 rounded-xl p-5 text-xs text-amber-900 dark:text-amber-200">
                Select a <strong>Mandal / Taluka</strong> and <strong>Village / Town</strong> above
                to resolve and assign your exact jurisdictional Police Station and Station Number.
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-xl p-6 flex flex-col gap-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="w-14 h-14 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0">
                      <Shield className="w-7 h-7 text-amber-700 dark:text-amber-400" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-amber-800 dark:text-amber-300">
                          {assignedStation.stationNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Jurisdictional Police Station
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                        {assignedStation.stationName}
                      </h3>
                      <div className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                        {assignedStation.name}
                      </div>
                    </div>
                  </div>

                  {!user && !citizenSession ? (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Sign In to Assign Station
                    </button>
                  ) : hasAssignedPolice ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg opacity-80 cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Connected &amp; Locked (1-Time Used)
                    </button>
                  ) : pendingConfirmProf?.id === assignedStation.id ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleConnect(assignedStation)}
                        disabled={connectingId === assignedStation.id}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-45 whitespace-nowrap shrink-0"
                      >
                        {connectingId === assignedStation.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                        Confirm, Connect &amp; Lock (1-Time)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingConfirmProf(null)}
                        className="px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setFeedback(null);
                        setPendingConfirmProf(assignedStation);
                      }}
                      disabled={connectingId === assignedStation.id || openComplaints.length === 0}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Select &amp; Connect Police (1-Time)
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Assigned Station No.
                    </div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                      {assignedStation.stationNumber}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Officer Badge ID
                    </div>
                    <div className="font-mono font-semibold">{assignedStation.badgeOrBarId}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Duty Contact Phone
                    </div>
                    <div className="flex items-center gap-1 font-mono font-semibold text-slate-900 dark:text-white">
                      <PhoneCall className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>{assignedStation.phone}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Official Email
                    </div>
                    <div className="flex items-center gap-1 truncate">
                      <Mail className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span className="truncate">{assignedStation.email}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>{assignedStation.officeLocation}</span>
                </div>
              </div>
            )}
          </section>

          {/* District-Only Lawyers List */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Scale className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Verified Advocates — {selectedDistrict} District Only ({districtLawyers.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Bar Council Advocates serving {selectedDistrict}, {selectedState}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {districtLawyers.map((lawyer) => (
                <div
                  key={lawyer.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 shrink-0 flex items-center justify-center">
                        <Scale className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{selectedDistrict} District Bar</span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                          {lawyer.name}
                        </h3>
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          {lawyer.title}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-3">
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          Practice:{' '}
                        </span>
                        {lawyer.specialization}
                      </div>
                      <div>
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          Languages:{' '}
                        </span>
                        {lawyer.languages}
                      </div>
                      <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1 text-[11px]">
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            Bar ID:{' '}
                          </span>
                          <span className="font-mono">{lawyer.badgeOrBarId}</span>
                        </div>
                        {lawyer.phone && (
                          <div className="flex items-center gap-1.5">
                            <PhoneCall className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {lawyer.phone}
                            </span>
                          </div>
                        )}
                        {lawyer.email && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Mail className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span className="truncate">{lawyer.email}</span>
                          </div>
                        )}
                        {lawyer.officeLocation && (
                          <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                            <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{lawyer.officeLocation}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                      {lawyer.availabilityNote}
                    </span>
                    {!user && !citizenSession ? (
                      <button
                        type="button"
                        onClick={onSignIn}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shrink-0"
                      >
                        Sign In
                      </button>
                    ) : hasAssignedLawyer ? (
                      <button
                        type="button"
                        disabled
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg opacity-80 cursor-not-allowed whitespace-nowrap shrink-0"
                      >
                        <Lock className="w-3 h-3" />
                        {activeTargetComplaint?.assignedLawyerName === lawyer.name
                          ? 'Connected (1-Time Used)'
                          : 'Advocate Locked'}
                      </button>
                    ) : pendingConfirmProf?.id === lawyer.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleConnect(lawyer)}
                          disabled={connectingId === lawyer.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm whitespace-nowrap shrink-0"
                        >
                          {connectingId === lawyer.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          Confirm &amp; Lock (1-Time)
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingConfirmProf(null)}
                          className="px-2 py-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setFeedback(null);
                          setPendingConfirmProf(lawyer);
                        }}
                        disabled={connectingId === lawyer.id || openComplaints.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Select &amp; Connect (1-Time)
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Discreet Official Desk Access at the bottom of Legal & Police page */}
      <div className="pt-8 mt-6 border-t border-slate-200/70 dark:border-slate-800/70 space-y-2 text-xs text-slate-400 dark:text-slate-500">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>Departmental Desk Sign-In (Police Station Accesses All Citizen Cases)</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenPortal('police')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0"
            >
              <Shield className="w-3 h-3" />
              {portalSession?.role === 'police' ? 'Police Desk (100)' : 'Police Login'}
            </button>
            <button
              type="button"
              onClick={() => onOpenPortal('lawyer')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0"
            >
              <Scale className="w-3 h-3" />
              {portalSession?.role === 'lawyer' ? 'Lawyer Desk (advocate)' : 'Lawyer Login'}
            </button>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onOpenDatabase}
            aria-label="Database Access"
            title="Database Access"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] leading-none text-slate-300 dark:text-slate-700 hover:text-slate-500 dark:hover:text-slate-400 opacity-55 hover:opacity-100 transition-opacity rounded"
          >
            <Database className="w-2.5 h-2.5" />
            <span>db</span>
          </button>
        </div>
      </div>
    </div>
  );
};
