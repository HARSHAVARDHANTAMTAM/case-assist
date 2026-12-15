import React, { useState, useEffect, useMemo } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Copy,
  FilePlus2,
  FileText,
  Home,
  Laptop,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Paperclip,
  Phone,
  PhoneCall,
  Printer,
  RefreshCw,
  Scale,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_RELATIONS,
  FIELD_LIMITS,
  type CitizenAuthSession,
  type ComplaintCategory,
  type ComplaintRelation,
  type ComplaintUrgency,
  type ExtractedCaseData,
  type ProfessionalProfile,
  type RecommendedAuthority,
  type UserProfile,
} from '../types/case';
import {
  createComplaint,
  createRegisteredCitizenComplaint,
} from '../services/firestoreService';
import {
  ALLOWED_EVIDENCE_ACCEPT,
  EVIDENCE_CATEGORY_OPTIONS,
  formatEvidenceBytes,
  uploadCaseEvidenceFile,
  validateEvidenceFile,
} from './PortalEvidencePanel';
import { parseJsonResponseSafe } from '../utils/safeFetchJson';
import {
  INDIA_CATALOG_STATS,
  INDIA_STATES_DATA,
  getDistrictsForState,
  getLawyersByDistrict,
  getMandalsForDistrict,
  getVillagesForMandal,
  resolveJurisdictionalPoliceStation,
  searchIndiaLocations,
  type IndiaLocationSearchHit,
} from '../data/indiaLocations';
import {
  DRAFT_FORMAT_GROUPS,
  DRAFT_FORMAT_OPTIONS,
  FORM_DRAFT_PRESETS,
  buildStructuredDraftOutline,
  getDefaultRecipientForCategory,
  type DraftRecipientType,
  type FormDraftPreset,
} from '../data/draftTemplates';

interface FileComplaintViewProps {
  user: User | null;
  profile: UserProfile | null;
  citizenSession: CitizenAuthSession | null;
  jurisdiction: string;
  prefill: ExtractedCaseData | null;
  professionals: ProfessionalProfile[];
  onSignIn: () => void;
  onComplaintCreated: (complaintId: string) => void;
}

const PRESET_FILTER_TABS: Array<
  'All' | 'Cyber Crime' | 'Police & Safety' | 'Financial & Work' | 'Property & Consumer' | 'Other'
> = ['All', 'Cyber Crime', 'Police & Safety', 'Financial & Work', 'Property & Consumer', 'Other'];

const CUSTOM_OPTION = '__custom__';

export const FileComplaintView: React.FC<FileComplaintViewProps> = ({
  user,
  profile,
  citizenSession,
  jurisdiction,
  prefill,
  onSignIn,
  onComplaintCreated,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ComplaintCategory>('Cyber Fraud');
  const [caseJurisdiction, setCaseJurisdiction] = useState(jurisdiction);
  const [incidentDate, setIncidentDate] = useState('');
  const [locationDetail, setLocationDetail] = useState('');
  const [urgency, setUrgency] = useState<ComplaintUrgency>('Standard');
  const [authority, setAuthority] = useState<RecommendedAuthority>('both');
  const [summary, setSummary] = useState('');
  const [legalSectionsText, setLegalSectionsText] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [formalDraft, setFormalDraft] = useState('');
  const [recipientType, setRecipientType] = useState<DraftRecipientType>('cyber_crime_complaint');
  const [recipientManuallyChosen, setRecipientManuallyChosen] = useState(false);
  const [presetFilter, setPresetFilter] = useState<
    'All' | 'Cyber Crime' | 'Police & Safety' | 'Financial & Work' | 'Property & Consumer' | 'Other'
  >('All');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [otherCategoryDetail, setOtherCategoryDetail] = useState('');

  // Citizen & Relation Details
  const [complaintRelation, setComplaintRelation] = useState<ComplaintRelation>('Self');
  const [relatedPersonName, setRelatedPersonName] = useState('');
  const [citizenPhone, setCitizenPhone] = useState('');
  const [citizenAddress, setCitizenAddress] = useState('');

  // India Location Hierarchy (State -> District -> Mandal -> Village)
  const [locationQuery, setLocationQuery] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [customDistrict, setCustomDistrict] = useState('');
  const [selectedMandal, setSelectedMandal] = useState('');
  const [customMandal, setCustomMandal] = useState('');
  const [selectedVillage, setSelectedVillage] = useState('');
  const [customVillage, setCustomVillage] = useState('');
  const [selectedLawyerId, setSelectedLawyerId] = useState('');

  // Explicit Citizen Confirmation (never auto-lock before citizen selects & confirms)
  const [confirmPoliceOnSubmit, setConfirmPoliceOnSubmit] = useState(false);
  const [confirmLawyerOnSubmit, setConfirmLawyerOnSubmit] = useState(false);

  const [draftLoading, setDraftLoading] = useState(false);
  const [draftStatus, setDraftStatus] = useState<{ kind: 'error' | 'success'; text: string } | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [queuedEvidence, setQueuedEvidence] = useState<
    { id: string; file: File; categoryLabel: string }[]
  >([]);
  const [pendingEvidenceTag, setPendingEvidenceTag] = useState<string>(
    EVIDENCE_CATEGORY_OPTIONS[0]
  );

  const districts = useMemo(
    () => (selectedState ? getDistrictsForState(selectedState) : []),
    [selectedState]
  );
  const effectiveDistrict =
    selectedDistrict === CUSTOM_OPTION ? customDistrict.trim() : selectedDistrict.trim();

  const mandals = useMemo(
    () =>
      selectedState && selectedDistrict && selectedDistrict !== CUSTOM_OPTION
        ? getMandalsForDistrict(selectedState, selectedDistrict)
        : [],
    [selectedState, selectedDistrict]
  );
  const villages = useMemo(
    () =>
      selectedState &&
      selectedDistrict &&
      selectedDistrict !== CUSTOM_OPTION &&
      selectedMandal &&
      selectedMandal !== CUSTOM_OPTION
        ? getVillagesForMandal(selectedState, selectedDistrict, selectedMandal)
        : [],
    [selectedState, selectedDistrict, selectedMandal]
  );

  const locationSearchResults = useMemo(
    () => searchIndiaLocations(locationQuery, 12),
    [locationQuery]
  );

  const effectiveMandal =
    selectedMandal === CUSTOM_OPTION ? customMandal.trim() : selectedMandal.trim();
  const effectiveVillage =
    selectedVillage === CUSTOM_OPTION
      ? customVillage.trim()
      : selectedVillage.trim() || effectiveMandal;

  const assignedStation = useMemo(() => {
    if (authority === 'lawyer') return null;
    if (!selectedState || !effectiveDistrict || !effectiveMandal) return null;
    return resolveJurisdictionalPoliceStation(
      selectedState,
      effectiveDistrict,
      effectiveMandal,
      effectiveVillage
    );
  }, [authority, selectedState, effectiveDistrict, effectiveMandal, effectiveVillage]);

  const districtLawyers = useMemo(() => {
    if (!selectedState || !effectiveDistrict) return [];
    return getLawyersByDistrict(selectedState, effectiveDistrict);
  }, [selectedState, effectiveDistrict]);

  const recommendedLawyerId = useMemo(() => {
    if (districtLawyers.length === 0) return '';
    const isCyberOrCriminal =
      category === 'Cyber Fraud' ||
      category === 'Criminal & Theft' ||
      category === 'Domestic & Family' ||
      category === 'Harassment & Abuse';
    return isCyberOrCriminal
      ? districtLawyers[0].id
      : districtLawyers[districtLawyers.length - 1].id;
  }, [category, districtLawyers]);

  const selectedLawyerObj = useMemo(
    () =>
      (authority === 'lawyer' || authority === 'both') && selectedLawyerId
        ? districtLawyers.find((l) => l.id === selectedLawyerId) || null
        : null,
    [authority, districtLawyers, selectedLawyerId]
  );

  useEffect(() => {
    if (!assignedStation) {
      setConfirmPoliceOnSubmit(false);
    }
  }, [assignedStation?.id]);

  useEffect(() => {
    if (!selectedLawyerObj) {
      setConfirmLawyerOnSubmit(false);
    }
  }, [selectedLawyerObj?.id]);

  const composedLocation = useMemo(() => {
    const parts = [effectiveVillage, effectiveMandal, effectiveDistrict, selectedState].filter(
      Boolean
    );
    const hierarchy = parts.join(', ');
    if (hierarchy && locationDetail.trim()) {
      return `${locationDetail.trim()} (${hierarchy})`;
    }
    return hierarchy || locationDetail.trim();
  }, [effectiveVillage, effectiveMandal, effectiveDistrict, selectedState, locationDetail]);

  useEffect(() => {
    if (prefill) {
      setTitle(prefill.title.slice(0, FIELD_LIMITS.title));
      setCategory(prefill.category);
      setCaseJurisdiction(jurisdiction.slice(0, FIELD_LIMITS.jurisdiction));
      setIncidentDate(prefill.incidentDate.slice(0, FIELD_LIMITS.incidentDate));
      setLocationDetail(prefill.location.slice(0, FIELD_LIMITS.location));
      setUrgency(prefill.urgency);
      setAuthority(prefill.recommendedAuthority);
      setSummary(prefill.summary.slice(0, FIELD_LIMITS.summary));
      setLegalSectionsText(
        prefill.legalSections.map((s) => `${s.code} — ${s.title}`).join('\n')
      );
      setEvidenceText(prefill.evidenceChecklist.join('\n'));
      setFormalDraft(prefill.formalDraft.slice(0, FIELD_LIMITS.formalDraft));
      setRecipientType(getDefaultRecipientForCategory(prefill.category));
      setRecipientManuallyChosen(false);
    }
  }, [prefill, jurisdiction]);

  const handleStateChange = (nextState: string) => {
    setSelectedState(nextState);
    setSelectedDistrict('');
    setCustomDistrict('');
    setSelectedMandal('');
    setCustomMandal('');
    setSelectedVillage('');
    setCustomVillage('');
    setSelectedLawyerId('');
    setConfirmPoliceOnSubmit(false);
    setConfirmLawyerOnSubmit(false);
  };

  const handleDistrictChange = (nextDistrict: string) => {
    setSelectedDistrict(nextDistrict);
    if (nextDistrict === CUSTOM_OPTION) {
      setSelectedMandal(CUSTOM_OPTION);
      setSelectedVillage(CUSTOM_OPTION);
    } else {
      setCustomDistrict('');
      setSelectedMandal('');
      setSelectedVillage('');
    }
    setCustomMandal('');
    setCustomVillage('');
    setSelectedLawyerId('');
    setConfirmPoliceOnSubmit(false);
    setConfirmLawyerOnSubmit(false);
  };

  const handleMandalChange = (nextMandal: string) => {
    setSelectedMandal(nextMandal);
    if (nextMandal !== CUSTOM_OPTION && selectedDistrict !== CUSTOM_OPTION) {
      setCustomMandal('');
      const vList = getVillagesForMandal(selectedState, selectedDistrict, nextMandal);
      setSelectedVillage(vList[0] || '');
    } else {
      setSelectedVillage(CUSTOM_OPTION);
    }
    setCustomVillage('');
    setConfirmPoliceOnSubmit(false);
  };

  const handleApplyLocationHit = (hit: IndiaLocationSearchHit) => {
    setSelectedState(hit.stateName);
    setSelectedDistrict(hit.districtName);
    setCustomDistrict('');
    setCustomMandal('');
    setCustomVillage('');
    setSelectedLawyerId('');
    setConfirmPoliceOnSubmit(false);
    setConfirmLawyerOnSubmit(false);

    if (hit.matchType === 'district') {
      setSelectedMandal('');
      setSelectedVillage('');
    } else if (hit.matchType === 'mandal') {
      setSelectedMandal(hit.mandalName);
      const vList = getVillagesForMandal(hit.stateName, hit.districtName, hit.mandalName);
      setSelectedVillage(vList[0] || '');
    } else {
      setSelectedMandal(hit.mandalName);
      setSelectedVillage(hit.villageName);
    }
    setLocationQuery('');
  };

  const visiblePresets = useMemo(() => {
    if (presetFilter === 'All') return FORM_DRAFT_PRESETS;
    return FORM_DRAFT_PRESETS.filter((p) => p.group === presetFilter);
  }, [presetFilter]);

  const activePresetTitleRef = useMemo(
    () => FORM_DRAFT_PRESETS.find((p) => p.id === activePresetId) || null,
    [activePresetId]
  );

  const buildOutlineFromCurrentForm = (
    overrideRecipient?: DraftRecipientType,
    overrideTitle?: string,
    overrideCategory?: ComplaintCategory,
    overrideSummary?: string,
    overrideSectionsText?: string,
    overrideEvidenceText?: string
  ) =>
    buildStructuredDraftOutline({
      recipientType: overrideRecipient ?? recipientType,
      title: overrideTitle ?? title,
      category: overrideCategory ?? category,
      incidentDate,
      location: composedLocation,
      summary: overrideSummary ?? summary,
      legalSections: (overrideSectionsText ?? legalSectionsText)
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      evidenceItems: (overrideEvidenceText ?? evidenceText)
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      complainantName: profile?.displayName || citizenSession?.displayName || '',
      complaintRelation,
      relatedPersonName,
      citizenPhone,
      citizenAddress,
    }).slice(0, FIELD_LIMITS.formalDraft);

  const applyFormPreset = (preset: FormDraftPreset) => {
    const hadPresetTitle = Boolean(
      activePresetTitleRef && title.trim() === activePresetTitleRef.defaultTitle.trim()
    );
    const hadPresetSummary = Boolean(
      activePresetTitleRef && summary.trim() === activePresetTitleRef.summaryTemplate.trim()
    );
    const hadPresetSections = Boolean(
      activePresetTitleRef && legalSectionsText.trim() === activePresetTitleRef.sections.trim()
    );
    const hadPresetEvidence = Boolean(
      activePresetTitleRef && evidenceText.trim() === activePresetTitleRef.evidence.trim()
    );

    const nextTitle = !title.trim() || hadPresetTitle ? preset.defaultTitle : title;
    const nextSummary = !summary.trim() || hadPresetSummary ? preset.summaryTemplate : summary;
    const nextSections =
      !legalSectionsText.trim() || hadPresetSections ? preset.sections : legalSectionsText;
    const nextEvidence =
      !evidenceText.trim() || hadPresetEvidence ? preset.evidence : evidenceText;

    setActivePresetId(preset.id);
    setCategory(preset.category);
    setUrgency(preset.urgency);
    setAuthority(preset.authority);
    setRecipientType(preset.recipientType);
    setRecipientManuallyChosen(false);
    setTitle(nextTitle.slice(0, FIELD_LIMITS.title));
    setSummary(nextSummary.slice(0, FIELD_LIMITS.summary));
    setLegalSectionsText(nextSections);
    setEvidenceText(nextEvidence);

    if (!formalDraft.trim() || Boolean(activePresetId)) {
      setFormalDraft(
        buildOutlineFromCurrentForm(
          preset.recipientType,
          nextTitle,
          preset.category,
          nextSummary,
          nextSections,
          nextEvidence
        )
      );
    }

    setDraftStatus({
      kind: 'success',
      text: `Loaded "${preset.label}" form & draft outline. Replace bracketed placeholders [ ] or click "Draft with AI" to polish.`,
    });
  };

  const handleInsertOutline = () => {
    const nextOutline = buildOutlineFromCurrentForm();
    setFormalDraft(nextOutline);
    setDraftStatus({
      kind: 'success',
      text: `Inserted structured "${DRAFT_FORMAT_OPTIONS.find((o) => o.value === recipientType)?.label || 'Formal Complaint'}" outline with your entered details.`,
    });
  };

  const handleRegenerateDraft = async () => {
    const hasTitle = title.trim().length > 0;
    const hasSummary = summary.trim().length > 0;
    const hasExistingDraft = formalDraft.trim().length > 0;

    if (!hasTitle && !hasSummary && !hasExistingDraft) {
      const msg =
        'Enter a complaint title, factual summary, or rough notes in the box below so AI can generate your formal draft.';
      setDraftStatus({ kind: 'error', text: msg });
      setErrorMsg(msg);
      return;
    }

    setErrorMsg(null);
    setDraftStatus(null);
    setDraftLoading(true);
    try {
      const legalSections = legalSectionsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const response = await fetch('/api/ai/draft-notice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientType,
          title: title.trim() || `${category} Formal Complaint`,
          category,
          jurisdiction: caseJurisdiction,
          incidentDate: incidentDate.trim() || 'To be confirmed',
          location: composedLocation || 'To be confirmed',
          summary: summary.trim() || formalDraft.trim() || title.trim(),
          existingDraft: formalDraft.trim(),
          legalSections,
          complainantName: profile?.displayName || citizenSession?.displayName || '',
          complaintRelation,
          relatedPersonName: relatedPersonName.trim(),
          citizenPhone: citizenPhone.trim(),
          citizenAddress: citizenAddress.trim(),
        }),
      });
      const payload = await parseJsonResponseSafe<{ draft?: string; error?: string }>(
        response,
        'Failed to generate formal complaint draft.'
      );
      const generated = String(payload.draft || '').trim().slice(0, FIELD_LIMITS.formalDraft);
      if (!generated) {
        throw new Error('AI returned an empty draft. Please try again.');
      }
      setFormalDraft(generated);
      setDraftStatus({
        kind: 'success',
        text: 'Formal filing draft generated. Review and edit any bracketed placeholders before submitting.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate formal draft.';
      setDraftStatus({ kind: 'error', text: msg });
      setErrorMsg(msg);
    } finally {
      setDraftLoading(false);
    }
  };

  const handleAddQueuedEvidence = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const nextItems: { id: string; file: File; categoryLabel: string }[] = [];
    for (const file of Array.from(fileList)) {
      const err = validateEvidenceFile(file);
      if (err) {
        setErrorMsg(err);
        return;
      }
      nextItems.push({
        id: `${file.name}_${file.size}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        categoryLabel: pendingEvidenceTag,
      });
    }
    setQueuedEvidence((prev) => [...prev, ...nextItems]);
  };

  const handleCopyDraft = async () => {
    if (!formalDraft) return;
    await navigator.clipboard.writeText(formalDraft);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isSignedIn = Boolean((user && profile) || citizenSession);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    const phoneDigits = citizenPhone.trim().replace(/\D/g, '');
    if (phoneDigits.length < 7) {
      setErrorMsg('Please enter a valid Citizen Phone Number (at least 7 digits).');
      return;
    }
    if (citizenAddress.trim().length < 5) {
      setErrorMsg('Please enter the Citizen Residential Address (at least 5 characters).');
      return;
    }
    if (complaintRelation !== 'Self' && relatedPersonName.trim().length < 2) {
      setErrorMsg(
        `Please enter the full name of the ${complaintRelation.toLowerCase()} on whose behalf you are raising this complaint.`
      );
      return;
    }
    if (!selectedState || !effectiveDistrict || !effectiveMandal) {
      setErrorMsg(
        'Please select State, District, and Mandal/Village for the incident jurisdiction.'
      );
      return;
    }
    if (title.trim().length < 3 || summary.trim().length < 10) {
      setErrorMsg(
        'Please provide a clear title (at least 3 characters) and detailed summary (at least 10 characters).'
      );
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const legalSections = legalSectionsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, FIELD_LIMITS.legalSectionsMax);

      const evidenceChecklist = evidenceText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, FIELD_LIMITS.evidenceChecklistMax);

      // Lock & assign ONLY if the citizen selected valid options AND explicitly confirmed assignment
      const confirmedPolice =
        confirmPoliceOnSubmit &&
        (authority === 'police' || authority === 'both') &&
        assignedStation
          ? assignedStation
          : null;

      const confirmedLawyer =
        confirmLawyerOnSubmit &&
        (authority === 'lawyer' || authority === 'both') &&
        selectedLawyerObj
          ? selectedLawyerObj
          : null;

      const resolvedRelatedName =
        relatedPersonName.trim() ||
        (complaintRelation === 'Self'
          ? (profile?.displayName || citizenSession?.displayName || '').trim()
          : '');

      const payload = {
        title: title.trim(),
        category,
        complaintRelation,
        relatedPersonName: resolvedRelatedName.slice(0, FIELD_LIMITS.relatedPersonName),
        citizenPhone: citizenPhone.trim().slice(0, FIELD_LIMITS.citizenPhone),
        citizenAddress: citizenAddress.trim().slice(0, FIELD_LIMITS.citizenAddress),
        jurisdiction: caseJurisdiction.trim() || jurisdiction,
        state: selectedState,
        district: effectiveDistrict,
        mandal: effectiveMandal,
        village: effectiveVillage,
        incidentDate: incidentDate.trim() || 'To be confirmed',
        location: (composedLocation || 'To be confirmed').slice(0, FIELD_LIMITS.location),
        summary: summary.trim(),
        formalDraft: formalDraft.trim(),
        urgency,
        recommendedAuthority: authority,
        legalSections,
        evidenceChecklist,
        aiTriaged: Boolean(prefill || legalSections.length > 0),
        assignedPoliceId: confirmedPolice?.id || '',
        assignedPoliceName: confirmedPolice?.name || '',
        assignedPoliceBadge: confirmedPolice?.badgeOrBarId || '',
        assignedPolicePhone: confirmedPolice?.phone || '',
        assignedPoliceEmail: confirmedPolice?.email || '',
        assignedPoliceStation: confirmedPolice?.officeLocation || '',
        assignedStationNumber: confirmedPolice?.stationNumber || '',
        assignedLawyerId: confirmedLawyer?.id || '',
        assignedLawyerName: confirmedLawyer?.name || '',
        assignedLawyerBarId: confirmedLawyer?.badgeOrBarId || '',
        assignedLawyerPhone: confirmedLawyer?.phone || '',
        assignedLawyerEmail: confirmedLawyer?.email || '',
        assignedLawyerChamber: confirmedLawyer?.officeLocation || '',
      };

      const complaintId =
        user && profile
          ? await createComplaint(user, profile, payload)
          : await createRegisteredCitizenComplaint(citizenSession!, payload);

      if (queuedEvidence.length > 0) {
        const bearerToken = user
          ? await user.getIdToken().catch(() => '')
          : citizenSession?.token || '';
        if (bearerToken) {
          for (const item of queuedEvidence) {
            await uploadCaseEvidenceFile(
              complaintId,
              item.file,
              bearerToken,
              item.categoryLabel
            ).catch(() => {
              // Allow complaint navigation even if individual attachment fails
            });
          }
        }
        setQueuedEvidence([]);
      }

      onComplaintCreated(complaintId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500';

  const step1Complete =
    citizenPhone.trim().replace(/\D/g, '').length >= 7 &&
    citizenAddress.trim().length >= 5 &&
    (complaintRelation === 'Self' || relatedPersonName.trim().length >= 2);
  const step2Complete =
    Boolean(selectedState && selectedDistrict && effectiveMandal) &&
    title.trim().length >= 3 &&
    summary.trim().length >= 10;
  const step3Complete = formalDraft.trim().length >= 20;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Raise &amp; Dispatch Complaint
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Provide citizen contact &amp; relation details, choose your India jurisdiction, and
            optionally confirm &amp; lock Police or District Advocate assignment.
          </p>
        </div>
        {!isSignedIn && (
          <button
            type="button"
            onClick={onSignIn}
            className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            Sign In or Register to Submit
          </button>
        )}
      </div>

      {/* Live 3-Step Filing Progress Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          {
            step: '01',
            title: 'Citizen & Relation',
            subtitle: 'Relation, Phone & Address',
            done: step1Complete,
          },
          {
            step: '02',
            title: 'Jurisdiction & Facts',
            subtitle: 'Location, Authorities & Summary',
            done: step2Complete,
          },
          {
            step: '03',
            title: 'Formal Draft & Dispatch',
            subtitle: 'Review & Submit Dossier',
            done: step3Complete,
          },
        ].map((item) => (
          <div
            key={item.step}
            className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-colors ${
              item.done
                ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/70'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono-tabular font-bold shrink-0 ${
                item.done
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {item.done ? <Check className="w-4 h-4" /> : item.step}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {item.title}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {item.subtitle}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Quick Form & Draft Templates Bar (Cyber Crime, Banking, Police, Workplace, Consumer, Property) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Quick Form &amp; Draft Templates ({visiblePresets.length})
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pick a complaint template to auto-fill statutory sections, evidence checklist, and a
              structured filing draft.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
            {PRESET_FILTER_TABS.map((tab) => {
              const active = presetFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPresetFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-950 text-indigo-700 dark:text-indigo-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {visiblePresets.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyFormPreset(preset)}
                className={`text-left p-3 rounded-lg border transition-colors flex flex-col justify-between gap-1.5 ${
                  isSelected
                    ? 'bg-indigo-50/80 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-500'
                    : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-600 hover:bg-indigo-50/30 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                    {preset.group}
                  </span>
                  {preset.urgency === 'Emergency' && (
                    <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-400">
                      Urgent
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                  {preset.label}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                  {preset.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Cyber Fraud Rapid Freeze Helpline Banner */}
      {category === 'Cyber Fraud' && (
        <div className="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-950 dark:text-amber-200">
            <Laptop className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Golden Hour Cyber Fraud Action:</strong> Report financial/UPI fraud immediately
              to freeze beneficiary accounts before generating or dispatching your Police/Advocate
              dossier.
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-white/80 dark:bg-slate-900/80 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-1.5">
            <PhoneCall className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
            <span>National Cyber Helpline: 1930 · cybercrime.gov.in</span>
          </div>
        </div>
      )}

      {/* Dedicated Harassment Support & Safety Toolkit */}
      {category === 'Harassment & Abuse' && (
        <div className="bg-rose-50/80 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/80 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-900 dark:text-rose-200">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              Harassment, Stalking &amp; Safety Support Active
            </div>
            <p className="text-xs text-rose-800/90 dark:text-rose-300/90 max-w-2xl">
              Use the Cyberstalking, POSH / ICC, or Physical Stalking templates above to load
              statutory protections and preserve digital/CCTV evidence.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-rose-900 dark:text-rose-200 bg-white/80 dark:bg-slate-900/80 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2">
            <PhoneCall className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            <span>Emergency: 112 · Women Helpline: 181 · Cybercrime: 1930</span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg p-3.5 flex items-center gap-2.5 text-sm text-red-800 dark:text-red-200">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Citizen Contact + Case Fields & India Jurisdiction Picker */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 01: Citizen Contact & Relation */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                01. Citizen Contact &amp; Relation to Complaint
              </h2>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Included in Official Case Dossier
              </span>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Who are you raising this complaint for? *
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {COMPLAINT_RELATIONS.map((rel) => {
                  const active = complaintRelation === rel;
                  return (
                    <button
                      key={rel}
                      type="button"
                      onClick={() => {
                        setComplaintRelation(rel);
                        if (rel === 'Self' && !relatedPersonName.trim()) {
                          const selfName =
                            profile?.displayName || citizenSession?.displayName || '';
                          if (selfName) setRelatedPersonName(selfName);
                        }
                      }}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors flex items-center gap-1.5 ${
                        active
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 dark:border-indigo-500 text-indigo-700 dark:text-indigo-200'
                          : 'bg-slate-50/70 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {rel === 'Self' ? (
                        <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Users className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">{rel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {complaintRelation === 'Self'
                    ? 'Complainant / Affected Person Name'
                    : `${complaintRelation} Full Name *`}
                </label>
                <input
                  type="text"
                  required={complaintRelation !== 'Self'}
                  maxLength={FIELD_LIMITS.relatedPersonName}
                  value={relatedPersonName}
                  onChange={(e) => setRelatedPersonName(e.target.value)}
                  placeholder={
                    complaintRelation === 'Self'
                      ? profile?.displayName || citizenSession?.displayName || 'Your full name'
                      : `Enter ${complaintRelation.toLowerCase()} full name`
                  }
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Citizen Phone Number *
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    maxLength={FIELD_LIMITS.citizenPhone}
                    value={citizenPhone}
                    onChange={(e) => setCitizenPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className={`${inputClass} pl-9 font-mono-tabular`}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Citizen Residential Address *
              </label>
              <div className="relative">
                <Home className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
                <textarea
                  rows={2}
                  required
                  maxLength={FIELD_LIMITS.citizenAddress}
                  value={citizenAddress}
                  onChange={(e) => setCitizenAddress(e.target.value)}
                  placeholder="House/Flat No., Street/Colony, Mandal/Town, District, PIN Code"
                  className={`${inputClass} pl-9`}
                />
              </div>
            </div>
          </div>

          {/* Card 02: Case Particulars & India Jurisdiction */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-100 dark:border-slate-800">
              02. Case Particulars &amp; India Jurisdiction Dispatch
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Complaint Title
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.title}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Unauthorized UPI transfer via fraudulent bank call"
                  className={inputClass}
                />
              </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => {
                    const nextCategory = e.target.value as ComplaintCategory;
                    setCategory(nextCategory);
                    if (!recipientManuallyChosen) {
                      setRecipientType(getDefaultRecipientForCategory(nextCategory));
                    }
                  }}
                  className={inputClass}
                >
                  {COMPLAINT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Incident Date
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.incidentDate}
                  value={incidentDate}
                  onChange={(e) => setIncidentDate(e.target.value)}
                  placeholder="e.g. 2026-12-04"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Urgency
                </label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value as ComplaintUrgency)}
                  className={inputClass}
                >
                  <option value="Low">Low</option>
                  <option value="Standard">Standard</option>
                  <option value="High">High</option>
                  <option value="Emergency">Emergency</option>
                </select>
              </div>
            </div>

            {category === 'Other' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Specify Other Complaint Type / Topic (Optional)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={otherCategoryDetail}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOtherCategoryDetail(val);
                    if (
                      !title.trim() ||
                      title.trim() === 'General Grievance & Formal Complaint Representation'
                    ) {
                      if (val.trim()) {
                        setTitle(val.slice(0, FIELD_LIMITS.title));
                      }
                    }
                  }}
                  placeholder="e.g. Noise nuisance, education fee refund, medical negligence, insurance claim..."
                  className={inputClass}
                />
              </div>
            )}

            {/* India Cascading Location: State -> District -> Mandal -> Village */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    Incident Location in India (Preview Police Station &amp; District Advocates)
                  </span>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    All {INDIA_CATALOG_STATS.states} States/UTs · {INDIA_CATALOG_STATS.districts}{' '}
                    Districts · {INDIA_CATALOG_STATS.mandals} Mandals/Talukas ·{' '}
                    {INDIA_CATALOG_STATS.villages}+ Villages/Towns
                  </p>
                </div>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Unlocked until confirmed
                </span>
              </div>

              {/* Instant All-India Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={locationQuery}
                  onChange={(e) => setLocationQuery(e.target.value)}
                  placeholder="Quick search any State, District, Mandal/Taluka, or Village across India..."
                  className={`${inputClass} pl-9 pr-8 bg-white dark:bg-slate-900`}
                />
                {locationQuery && (
                  <button
                    type="button"
                    onClick={() => setLocationQuery('')}
                    aria-label="Clear location search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {locationQuery.trim().length >= 2 && (
                <div className="rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-white dark:bg-slate-900 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                  {locationSearchResults.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
                      No exact match in catalog for "{locationQuery.trim()}". Select your State
                      and choose "Other / Enter..." below to type any local village or mandal.
                    </div>
                  ) : (
                    locationSearchResults.map((hit, idx) => (
                      <button
                        key={`${hit.stateName}-${hit.districtName}-${hit.mandalName}-${hit.villageName}-${idx}`}
                        type="button"
                        onClick={() => handleApplyLocationHit(hit)}
                        className="w-full px-3 py-2 text-left hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {hit.matchType === 'village'
                              ? hit.villageName
                              : hit.matchType === 'mandal'
                              ? hit.mandalName
                              : hit.matchType === 'district'
                              ? hit.districtName
                              : hit.stateName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {hit.label}
                          </div>
                        </div>
                        <span className="shrink-0 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {hit.matchType}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    State / UT * ({INDIA_STATES_DATA.length})
                  </label>
                  <select
                    required
                    value={selectedState}
                    onChange={(e) => handleStateChange(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">-- Select State / UT --</option>
                    {INDIA_STATES_DATA.map((st) => (
                      <option key={st.code} value={st.name}>
                        {st.name} ({st.districts.length} districts)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    District *{selectedState ? ` (${districts.length})` : ''}
                  </label>
                  <select
                    required
                    value={selectedDistrict}
                    onChange={(e) => handleDistrictChange(e.target.value)}
                    disabled={!selectedState}
                    className={inputClass}
                  >
                    <option value="">
                      {selectedState ? '-- Select District --' : 'Select State first'}
                    </option>
                    {districts.map((d) => (
                      <option key={d.name} value={d.name}>
                        {d.name} ({d.mandals.length} mandals)
                      </option>
                    ))}
                    {selectedState && (
                      <option value={CUSTOM_OPTION}>Other / Enter District...</option>
                    )}
                  </select>
                  {selectedDistrict === CUSTOM_OPTION && (
                    <input
                      type="text"
                      required
                      value={customDistrict}
                      onChange={(e) => setCustomDistrict(e.target.value)}
                      placeholder="Enter District name"
                      className={`${inputClass} mt-1.5`}
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Mandal / Taluka *
                    {selectedDistrict && selectedDistrict !== CUSTOM_OPTION
                      ? ` (${mandals.length})`
                      : ''}
                  </label>
                  <select
                    required
                    value={selectedMandal}
                    onChange={(e) => handleMandalChange(e.target.value)}
                    disabled={!selectedDistrict}
                    className={inputClass}
                  >
                    <option value="">
                      {selectedDistrict ? '-- Select Mandal / Taluka --' : 'Select District first'}
                    </option>
                    {mandals.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} ({m.villages.length} villages)
                      </option>
                    ))}
                    {selectedDistrict && (
                      <option value={CUSTOM_OPTION}>Other / Enter Mandal...</option>
                    )}
                  </select>
                  {selectedMandal === CUSTOM_OPTION && (
                    <input
                      type="text"
                      required
                      value={customMandal}
                      onChange={(e) => setCustomMandal(e.target.value)}
                      placeholder="Enter Mandal / Taluka"
                      className={`${inputClass} mt-1.5`}
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Village / Town / Ward
                    {villages.length > 0 ? ` (${villages.length})` : ''}
                  </label>
                  <select
                    value={selectedVillage}
                    onChange={(e) => {
                      setSelectedVillage(e.target.value);
                      if (e.target.value !== CUSTOM_OPTION) setCustomVillage('');
                    }}
                    disabled={!selectedMandal}
                    className={inputClass}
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
                      value={customVillage}
                      onChange={(e) => setCustomVillage(e.target.value)}
                      placeholder="Enter Village / Ward name"
                      className={`${inputClass} mt-1.5`}
                    />
                  )}
                </div>
              </div>

              {/* Interactive All-Mandals quick choices when District is picked */}
              {mandals.length > 0 && (
                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Mandals / Talukas in {effectiveDistrict} ({mandals.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleMandalChange(CUSTOM_OPTION)}
                      className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      + Custom Mandal
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                    {mandals.map((m) => {
                      const active = selectedMandal === m.name;
                      return (
                        <button
                          key={m.name}
                          type="button"
                          onClick={() => handleMandalChange(m.name)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600 dark:bg-indigo-500 dark:border-indigo-500'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500'
                          }`}
                        >
                          {m.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Interactive All-Villages quick choices related to the selected Mandal */}
              {villages.length > 0 && selectedMandal !== CUSTOM_OPTION && (
                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Villages / Towns in {effectiveMandal} ({villages.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVillage(CUSTOM_OPTION);
                      }}
                      className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      + Custom Village
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                    {villages.map((v) => {
                      const active = selectedVillage === v;
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            setSelectedVillage(v);
                            setCustomVillage('');
                          }}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:border-emerald-500'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-500'
                          }`}
                        >
                          {v}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Landmark / Platform (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={locationDetail}
                    onChange={(e) => setLocationDetail(e.target.value)}
                    placeholder="Street landmark or app/portal name"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Statutory Jurisdiction
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.jurisdiction}
                    value={caseJurisdiction}
                    onChange={(e) => setCaseJurisdiction(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Dispatch Incident To
              </label>
              <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg gap-1">
                {(
                  [
                    { id: 'police', label: 'Police Official' },
                    { id: 'lawyer', label: 'District Advocate' },
                    { id: 'both', label: 'Both Police & Advocate' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAuthority(opt.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      authority === opt.id
                        ? 'bg-white dark:bg-slate-950 text-indigo-700 dark:text-indigo-300 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Jurisdictional Police Station + District-Only Lawyer Explicit Assignment Preview */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(authority === 'police' || authority === 'both') && (
                  <div
                    className={`p-3.5 rounded-xl border space-y-2.5 transition-colors ${
                      confirmPoliceOnSubmit && assignedStation
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-700'
                        : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <Shield className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                        Police Station
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide ${
                          confirmPoliceOnSubmit && assignedStation
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {confirmPoliceOnSubmit && assignedStation ? (
                          <>
                            <Lock className="w-3 h-3" />
                            Confirmed · {assignedStation.stationNumber}
                          </>
                        ) : (
                          <>
                            <Unlock className="w-3 h-3" />
                            {assignedStation ? 'Unlocked Preview' : 'Select Mandal'}
                          </>
                        )}
                      </span>
                    </div>

                    {assignedStation ? (
                      <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-1.5">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {assignedStation.stationName}
                        </div>
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {assignedStation.name}
                        </div>
                        <div className="font-mono text-amber-800 dark:text-amber-300 font-semibold">
                          Station No: {assignedStation.stationNumber} · ID: {assignedStation.badgeOrBarId}
                        </div>
                        {assignedStation.phone && (
                          <div className="flex items-center gap-1.5">
                            <PhoneCall className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                            <span className="font-mono font-semibold">{assignedStation.phone}</span>
                          </div>
                        )}
                        {assignedStation.email && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Mail className="w-3 h-3 text-amber-700 dark:text-amber-400 shrink-0" />
                            <span className="truncate">{assignedStation.email}</span>
                          </div>
                        )}
                        {assignedStation.officeLocation && (
                          <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                            <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{assignedStation.officeLocation}</span>
                          </div>
                        )}

                        <div className="pt-2 border-t border-amber-200/70 dark:border-amber-800/50">
                          <button
                            type="button"
                            onClick={() => setConfirmPoliceOnSubmit((v) => !v)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                              confirmPoliceOnSubmit
                                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                : 'bg-white dark:bg-slate-950 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-950/60'
                            }`}
                          >
                            {confirmPoliceOnSubmit ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Confirmed: Connect &amp; Lock Once on Submit
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                Confirm Police Station (1-Time Lock)
                              </>
                            )}
                          </button>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 text-center">
                            {confirmPoliceOnSubmit
                              ? 'Will connect & lock once on submit. Click again to keep unlocked.'
                              : 'Leave unconfirmed to keep Police unlocked for 1-time connection later.'}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Choose State, District &amp; Mandal above to preview your jurisdictional
                        Police Station, then confirm to lock assignment.
                      </div>
                    )}
                  </div>
                )}

                {(authority === 'lawyer' || authority === 'both') && (
                  <div
                    className={`p-3.5 rounded-xl border space-y-2.5 transition-colors ${
                      confirmLawyerOnSubmit && selectedLawyerObj
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-700'
                        : 'bg-indigo-50/60 dark:bg-indigo-950/25 border-indigo-200 dark:border-indigo-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <Scale className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                        District Advocate ({selectedDistrict || 'Select District'})
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide ${
                          confirmLawyerOnSubmit && selectedLawyerObj
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-indigo-700 dark:text-indigo-300'
                        }`}
                      >
                        {confirmLawyerOnSubmit && selectedLawyerObj ? (
                          <>
                            <Lock className="w-3 h-3" />
                            Confirmed
                          </>
                        ) : (
                          <>
                            <Unlock className="w-3 h-3" />
                            Unlocked
                          </>
                        )}
                      </span>
                    </div>
                    {districtLawyers.length > 0 ? (
                      <select
                        value={selectedLawyerId}
                        onChange={(e) => {
                          setSelectedLawyerId(e.target.value);
                          setConfirmLawyerOnSubmit(false);
                        }}
                        className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">-- Choose District Advocate (or assign later) --</option>
                        {districtLawyers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.id === recommendedLawyerId ? '[Recommended] ' : ''}
                            {p.name} — {p.title}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Select State &amp; District above to view verified Advocates practicing in
                        that District.
                      </div>
                    )}
                    {selectedLawyerObj ? (
                      <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-1.5 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/50">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {selectedLawyerObj.title} · Bar ID: {selectedLawyerObj.badgeOrBarId}
                        </div>
                        {selectedLawyerObj.phone && (
                          <div className="flex items-center gap-1.5">
                            <PhoneCall className="w-3 h-3 text-indigo-700 dark:text-indigo-400 shrink-0" />
                            <span className="font-mono font-semibold">
                              {selectedLawyerObj.phone}
                            </span>
                          </div>
                        )}
                        {selectedLawyerObj.email && (
                          <div className="flex items-center gap-1.5 truncate">
                            <Mail className="w-3 h-3 text-indigo-700 dark:text-indigo-400 shrink-0" />
                            <span className="truncate">{selectedLawyerObj.email}</span>
                          </div>
                        )}
                        {selectedLawyerObj.officeLocation && (
                          <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400">
                            <MapPin className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{selectedLawyerObj.officeLocation}</span>
                          </div>
                        )}

                        <div className="pt-2 border-t border-indigo-200/70 dark:border-indigo-800/50">
                          <button
                            type="button"
                            onClick={() => setConfirmLawyerOnSubmit((v) => !v)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                              confirmLawyerOnSubmit
                                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                : 'bg-white dark:bg-slate-950 border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 hover:bg-indigo-100/70 dark:hover:bg-indigo-950/60'
                            }`}
                          >
                            {confirmLawyerOnSubmit ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Confirmed: Connect &amp; Lock Once on Submit
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                Confirm Advocate (1-Time Lock)
                              </>
                            )}
                          </button>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 text-center">
                            {confirmLawyerOnSubmit
                              ? 'Will connect & lock once on submit. Click again to keep unlocked.'
                              : 'Leave unconfirmed to keep Advocate unlocked for 1-time connection later.'}
                          </div>
                        </div>
                      </div>
                    ) : (
                      districtLawyers.length > 0 && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Pick an Advocate from the dropdown and confirm, or leave unassigned to
                          choose later in Track Cases.
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Chronological Factual Summary
              </label>
              <textarea
                rows={5}
                required
                maxLength={FIELD_LIMITS.summary}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="State clearly what happened, financial/personal impact, and names or identifiers of involved parties..."
                className={`${inputClass} leading-relaxed`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Applicable Legal Sections (one per line)
                </label>
                <textarea
                  rows={4}
                  value={legalSectionsText}
                  onChange={(e) => setLegalSectionsText(e.target.value)}
                  placeholder="BNS Section 318 — Cheating&#10;IT Act Section 66D — Impersonation"
                  className="w-full font-mono-tabular text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Evidence Checklist (one per line)
                </label>
                <textarea
                  rows={4}
                  value={evidenceText}
                  onChange={(e) => setEvidenceText(e.target.value)}
                  placeholder="Bank statement / UTR ID&#10;Screenshots of messages&#10;Invoice or agreement copy"
                  className="w-full text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {/* Attach Supporting Evidence Files Before Dispatch */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Paperclip className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    Upload Supporting Evidence ({queuedEvidence.length} attached)
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Attach screenshots, UTR receipts, or PDFs so assigned Police &amp; District
                    Advocates can inspect them immediately.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={pendingEvidenceTag}
                    onChange={(e) => setPendingEvidenceTag(e.target.value)}
                    className="text-xs border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
                  >
                    {EVIDENCE_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    Select Files
                    <input
                      type="file"
                      multiple
                      accept={ALLOWED_EVIDENCE_ACCEPT}
                      onChange={(e) => {
                        handleAddQueuedEvidence(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {queuedEvidence.length > 0 && (
                <ul className="space-y-1.5">
                  {queuedEvidence.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {item.file.name}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 ml-2">
                          · {item.categoryLabel} · {formatEvidenceBytes(item.file.size)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setQueuedEvidence((prev) => prev.filter((q) => q.id !== item.id))
                        }
                        className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        aria-label={`Remove ${item.file.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          </div>
        </div>

        {/* Right: Formal Document Generator & Submit */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 lg:sticky lg:top-20">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              03. Formal Filing Draft
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyDraft}
                disabled={!formalDraft}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                disabled={!formalDraft}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <label
                htmlFor="draft-recipient-select"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
              >
                Draft Document Type &amp; Target Authority
              </label>
              <select
                id="draft-recipient-select"
                value={recipientType}
                onChange={(e) => {
                  setRecipientType(e.target.value as DraftRecipientType);
                  setRecipientManuallyChosen(true);
                }}
                className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {DRAFT_FORMAT_GROUPS.map((group) => (
                  <optgroup key={group} label={group}>
                    {DRAFT_FORMAT_OPTIONS.filter((opt) => opt.group === group).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleInsertOutline}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                Insert Outline
              </button>
              <button
                type="button"
                onClick={() => void handleRegenerateDraft()}
                disabled={draftLoading}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/70 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {draftLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                {draftLoading ? 'Drafting...' : 'Draft with AI'}
              </button>
            </div>
          </div>

          {draftStatus && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                draftStatus.kind === 'error'
                  ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              {draftStatus.text}
            </div>
          )}

          <textarea
            rows={14}
            maxLength={FIELD_LIMITS.formalDraft}
            value={formalDraft}
            onChange={(e) => setFormalDraft(e.target.value)}
            placeholder="Describe the incident on the left or type rough notes here, then click 'Draft with AI' to generate or polish your formal addressed complaint..."
            className="w-full font-mono-tabular text-xs leading-relaxed border border-slate-200 dark:border-slate-700 rounded-lg p-3.5 text-slate-800 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {isSignedIn
                ? `Filing as ${profile?.displayName || citizenSession?.displayName || user?.email}`
                : 'Sign in required to save'}
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FilePlus2 className="w-4 h-4" />
              )}
              Raise &amp; Dispatch Case
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
