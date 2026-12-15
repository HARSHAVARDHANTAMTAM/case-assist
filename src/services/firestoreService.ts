import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import type { User } from 'firebase/auth';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType, storage } from '../firebase';
import {
  ATTACHMENT_LIMITS,
  FIELD_LIMITS,
  WITHDRAWAL_REASONS,
  type CaseAttachment,
  type CaseMessage,
  type CitizenAuthSession,
  type ComplaintCategory,
  type ComplaintRecord,
  type ComplaintRelation,
  type ComplaintStatus,
  type ComplaintUrgency,
  type PortalCaseRecord,
  type ProfessionalProfile,
  type RecommendedAuthority,
  type RoleRequest,
  type TimelineEvent,
  type UserProfile,
  type UserRole,
  type WithdrawalReasonCategory,
  type WithdrawalStatus,
} from '../types/case';
import { enrichProfessionalWithContacts } from '../utils/officialRoster';

function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function clampList(items: string[], maxItems: number, maxLen: number): string[] {
  return items
    .map((item) => clampString(String(item), maxLen))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

function generateId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  const timePart = Date.now().toString(36);
  return `${prefix}_${timePart}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

async function syncFirebaseProfileToServer(
  user: User,
  profile: { displayName: string; jurisdiction: string; barOrBadgeId: string }
): Promise<void> {
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/auth/sync-profile', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(profile),
    });
  } catch {
    // Non-blocking mirror sync
  }
}

export async function ensureUserProfile(
  user: User,
  preferredProfile?: { displayName?: string; jurisdiction?: string }
): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existingProfile = snap.data() as UserProfile;
      void syncFirebaseProfileToServer(user, {
        displayName: existingProfile.displayName || user.displayName || 'Citizen User',
        jurisdiction: existingProfile.jurisdiction || 'India (BNS / BNSS / IT Act)',
        barOrBadgeId: existingProfile.barOrBadgeId || '',
      });
      return existingProfile;
    }

    const isBootstrappedAdmin =
      user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

    const fallbackName =
      preferredProfile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'Citizen User';

    const profile: UserProfile = {
      uid: user.uid,
      displayName: clampString(fallbackName, FIELD_LIMITS.displayName),
      role: isBootstrappedAdmin ? 'admin' : 'citizen',
      jurisdiction: clampString(
        preferredProfile?.jurisdiction || 'India (BNS / BNSS / IT Act)',
        FIELD_LIMITS.jurisdiction
      ),
      barOrBadgeId: '',
      ...(user.email ? { email: clampString(user.email, 160) } : {}),
      authProvider: 'google',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, profile);
    void syncFirebaseProfileToServer(user, {
      displayName: profile.displayName,
      jurisdiction: profile.jurisdiction,
      barOrBadgeId: profile.barOrBadgeId,
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchProfessionals(): Promise<ProfessionalProfile[]> {
  const path = 'professionals';
  try {
    const q = query(collection(db, path), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      enrichProfessionalWithContacts(d.data() as ProfessionalProfile)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function seedVerifiedDirectory(): Promise<void> {
  const path = 'professionals';
  const entries: Omit<ProfessionalProfile, 'createdAt' | 'updatedAt'>[] = [
    {
      id: 'prof_adv_meera_nair',
      name: 'Adv. Meera Nair',
      roleType: 'lawyer',
      title: 'High Court Advocate — Cyber & Criminal Law',
      specialization: 'Cyber Fraud, UPI/Banking Scams, Digital Evidence, BNS & IT Act',
      jurisdiction: 'Delhi NCR / Pan-India Digital',
      languages: 'English, Hindi, Malayalam',
      availabilityNote: 'Accepting urgent consultation briefs',
      avatarUrl: '/src/assets/images/advocate_meera_nair_1796579461631.jpg',
      verified: true,
    },
    {
      id: 'prof_adv_arjun_deshmukh',
      name: 'Adv. Arjun Deshmukh',
      roleType: 'lawyer',
      title: 'Senior Counsel — Consumer, Property & Labor',
      specialization: 'Consumer Disputes, Tenancy Eviction, Employment Dues & Contracts',
      jurisdiction: 'Mumbai / Maharashtra',
      languages: 'English, Hindi, Marathi',
      availabilityNote: 'Available for legal notice drafting',
      avatarUrl: '/src/assets/images/advocate_arjun_deshmukh_1796579462840.jpg',
      verified: true,
    },
    {
      id: 'prof_insp_ks_raghavan',
      name: 'Insp. K.S. Raghavan, IPS',
      roleType: 'police',
      title: 'Senior Police Liaison & Citizen Grievance Desk',
      specialization: 'FIR Registration Guidance, Zero FIR Routing & Criminal Intake',
      jurisdiction: 'Central Grievance & Station Liaison',
      languages: 'English, Hindi, Tamil',
      availabilityNote: '24/7 Triage & Station Coordination',
      avatarUrl: '/src/assets/images/officer_vikram_rathore_1796579462861.jpg',
      verified: true,
    },
    {
      id: 'prof_cyber_liaison_cell',
      name: 'Cyber Crime Liaison Desk',
      roleType: 'police',
      title: 'Financial Cyber Fraud & Account Freeze Unit',
      specialization: '1930 Golden-Hour Bank Freeze, Phishing & Identity Theft Reporting',
      jurisdiction: 'National Cyber Reporting Portal Liaison',
      languages: 'English, Hindi',
      availabilityNote: 'Priority Escalation for Active Fraud',
      avatarUrl: '',
      verified: true,
    },
    {
      id: 'prof_safety_harassment_desk',
      name: 'Special Protection & Harassment Desk',
      roleType: 'police',
      title: 'Anti-Stalking, Women Safety & Harassment Liaison Unit',
      specialization: 'Stalking, Criminal Intimidation, Cyber Harassment & Immediate Protection',
      jurisdiction: 'District Special Cell / 181 & 112 Helpline Liaison',
      languages: 'English, Hindi',
      availabilityNote: '24/7 Priority Safety Response',
      avatarUrl: '',
      verified: true,
    },
  ];

  try {
    const batch = writeBatch(db);
    for (const entry of entries) {
      const ref = doc(db, 'professionals', entry.id);
      batch.set(ref, {
        ...entry,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createProfessionalEntry(
  input: Omit<ProfessionalProfile, 'id' | 'verified' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateId('prof');
  const path = `professionals/${id}`;
  try {
    await setDoc(doc(db, 'professionals', id), {
      id,
      name: clampString(input.name, 100),
      roleType: input.roleType,
      title: clampString(input.title, 120),
      specialization: clampString(input.specialization, 160),
      jurisdiction: clampString(input.jurisdiction, 120),
      languages: clampString(input.languages, 120),
      availabilityNote: clampString(input.availabilityNote, 120),
      avatarUrl: clampString(input.avatarUrl, 300),
      verified: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface CreateComplaintInput {
  title: string;
  category: ComplaintCategory;
  complaintRelation?: ComplaintRelation;
  relatedPersonName?: string;
  citizenPhone?: string;
  citizenAddress?: string;
  jurisdiction: string;
  state?: string;
  district?: string;
  mandal?: string;
  village?: string;
  incidentDate: string;
  location: string;
  summary: string;
  formalDraft: string;
  urgency: ComplaintUrgency;
  recommendedAuthority: RecommendedAuthority;
  legalSections: string[];
  evidenceChecklist: string[];
  aiTriaged: boolean;
  assignedLawyerId?: string;
  assignedLawyerName?: string;
  assignedLawyerBarId?: string;
  assignedLawyerPhone?: string;
  assignedLawyerEmail?: string;
  assignedLawyerChamber?: string;
  assignedPoliceId?: string;
  assignedPoliceName?: string;
  assignedPoliceBadge?: string;
  assignedPolicePhone?: string;
  assignedPoliceEmail?: string;
  assignedPoliceStation?: string;
  assignedStationNumber?: string;
}

export async function createComplaint(
  user: User,
  profile: UserProfile,
  input: CreateComplaintInput
): Promise<string> {
  const complaintId = generateId('case');
  const eventId = generateId('evt');
  const caseNumber = `CA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const initialStatus: ComplaintStatus = input.aiTriaged ? 'AI Triaged' : 'Submitted';
  const path = `complaints/${complaintId}`;

  const lawyerId = clampString(input.assignedLawyerId || '', 128);
  const lawyerName = clampString(input.assignedLawyerName || '', 100);
  const policeId = clampString(input.assignedPoliceId || '', 128);
  const policeName = clampString(input.assignedPoliceName || '', 100);
  const stateVal = clampString(input.state || '', 80);
  const districtVal = clampString(input.district || '', 80);
  const mandalVal = clampString(input.mandal || '', 80);
  const villageVal = clampString(input.village || '', 100);
  const stationNoVal = clampString(input.assignedStationNumber || '', 64);
  const relationVal: ComplaintRelation =
    input.complaintRelation &&
    ['Self', 'Family Member', 'Friend', 'Other'].includes(input.complaintRelation)
      ? input.complaintRelation
      : 'Self';
  const relatedPersonVal = clampString(
    input.relatedPersonName || '',
    FIELD_LIMITS.relatedPersonName
  );
  const phoneVal = clampString(input.citizenPhone || '', FIELD_LIMITS.citizenPhone);
  const addressVal = clampString(input.citizenAddress || '', FIELD_LIMITS.citizenAddress);

  const dispatchTargets: string[] = [];
  if (policeName) {
    dispatchTargets.push(
      `Police: ${policeName}${stationNoVal ? ` [${stationNoVal}]` : ''}`
    );
  }
  if (lawyerName) dispatchTargets.push(`Counsel: ${lawyerName}`);

  const timelineNote =
    dispatchTargets.length > 0
      ? `Complaint raised and dispatched to ${dispatchTargets.join(' & ')}.`
      : input.aiTriaged
      ? 'Complaint filed with AI statutory analysis and evidence checklist.'
      : 'Complaint submitted for review.';

  try {
    const batch = writeBatch(db);
    const complaintRef = doc(db, 'complaints', complaintId);
    const timelineRef = doc(db, 'complaints', complaintId, 'timeline', eventId);

    batch.set(complaintRef, {
      caseNumber,
      complainantId: user.uid,
      complainantName: clampString(profile.displayName || user.displayName || 'Citizen', FIELD_LIMITS.displayName),
      complaintRelation: relationVal,
      relatedPersonName: relatedPersonVal,
      citizenPhone: phoneVal,
      citizenAddress: addressVal,
      title: clampString(input.title, FIELD_LIMITS.title),
      category: input.category,
      jurisdiction: clampString(input.jurisdiction, FIELD_LIMITS.jurisdiction),
      state: stateVal,
      district: districtVal,
      mandal: mandalVal,
      village: villageVal,
      incidentDate: clampString(input.incidentDate || 'To be confirmed', FIELD_LIMITS.incidentDate),
      location: clampString(input.location || 'To be confirmed', FIELD_LIMITS.location),
      summary: clampString(input.summary, FIELD_LIMITS.summary),
      formalDraft: clampString(input.formalDraft, FIELD_LIMITS.formalDraft),
      urgency: input.urgency,
      status: initialStatus,
      recommendedAuthority: input.recommendedAuthority,
      legalSections: clampList(input.legalSections, FIELD_LIMITS.legalSectionsMax, FIELD_LIMITS.listItemMaxLen),
      evidenceChecklist: clampList(input.evidenceChecklist, FIELD_LIMITS.evidenceChecklistMax, FIELD_LIMITS.listItemMaxLen),
      assignedLawyerId: lawyerId,
      assignedLawyerName: lawyerName,
      assignedPoliceId: policeId,
      assignedPoliceName: policeName,
      assignedStationNumber: stationNoVal,
      policeStationRef: '',
      officialNote: '',
      withdrawalStatus: 'none',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(timelineRef, {
      complaintId,
      actorId: user.uid,
      actorName: clampString(profile.displayName || 'Citizen', FIELD_LIMITS.displayName),
      actorRole: 'citizen',
      status: initialStatus,
      note: clampString(timelineNote, FIELD_LIMITS.timelineNote),
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    // Sync into active Police ('100') / Lawyer ('advocate') portal queues so evidence uploads work immediately
    let idToken = '';
    try {
      idToken = await user.getIdToken();
    } catch {
      idToken = '';
    }
    await dispatchComplaintToPortal(
      {
        id: complaintId,
        caseNumber,
        complainantName: clampString(
          profile.displayName || user.displayName || 'Citizen',
          FIELD_LIMITS.displayName
        ),
        complaintRelation: relationVal,
        relatedPersonName: relatedPersonVal,
        citizenPhone: phoneVal,
        citizenAddress: addressVal,
        title: clampString(input.title, FIELD_LIMITS.title),
        category: input.category,
        jurisdiction: clampString(input.jurisdiction, FIELD_LIMITS.jurisdiction),
        state: stateVal,
        district: districtVal,
        mandal: mandalVal,
        village: villageVal,
        incidentDate: clampString(input.incidentDate || 'To be confirmed', FIELD_LIMITS.incidentDate),
        location: clampString(input.location || 'To be confirmed', FIELD_LIMITS.location),
        summary: clampString(input.summary, FIELD_LIMITS.summary),
        formalDraft: clampString(input.formalDraft, FIELD_LIMITS.formalDraft),
        urgency: input.urgency,
        status: initialStatus,
        recommendedAuthority: input.recommendedAuthority,
        legalSections: clampList(
          input.legalSections,
          FIELD_LIMITS.legalSectionsMax,
          FIELD_LIMITS.listItemMaxLen
        ),
        evidenceChecklist: clampList(
          input.evidenceChecklist,
          FIELD_LIMITS.evidenceChecklistMax,
          FIELD_LIMITS.listItemMaxLen
        ),
        assignedLawyerId: lawyerId,
        assignedLawyerName: lawyerName,
        assignedLawyerBarId: input.assignedLawyerBarId,
        assignedLawyerPhone: input.assignedLawyerPhone,
        assignedLawyerEmail: input.assignedLawyerEmail,
        assignedLawyerChamber: input.assignedLawyerChamber,
        assignedPoliceId: policeId,
        assignedPoliceName: policeName,
        assignedPoliceBadge: input.assignedPoliceBadge,
        assignedPolicePhone: input.assignedPolicePhone,
        assignedPoliceEmail: input.assignedPoliceEmail,
        assignedPoliceStation: input.assignedPoliceStation,
        assignedStationNumber: stationNoVal,
        policeStationRef: '',
        officialNote: '',
      },
      idToken
    );

    return complaintId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function dispatchComplaintToPortal(
  payload: {
    id: string;
    caseNumber: string;
    complainantName: string;
    complaintRelation?: ComplaintRelation;
    relatedPersonName?: string;
    citizenPhone?: string;
    citizenAddress?: string;
    title: string;
    category: string;
    jurisdiction: string;
    state?: string;
    district?: string;
    mandal?: string;
    village?: string;
    incidentDate: string;
    location: string;
    summary: string;
    formalDraft: string;
    urgency: string;
    status: string;
    recommendedAuthority: RecommendedAuthority;
    legalSections: string[];
    evidenceChecklist: string[];
    assignedLawyerId?: string;
    assignedLawyerName: string;
    assignedLawyerBarId?: string;
    assignedLawyerPhone?: string;
    assignedLawyerEmail?: string;
    assignedLawyerChamber?: string;
    assignedPoliceId?: string;
    assignedPoliceName: string;
    assignedPoliceBadge?: string;
    assignedPolicePhone?: string;
    assignedPoliceEmail?: string;
    assignedPoliceStation?: string;
    assignedStationNumber?: string;
    policeStationRef: string;
    officialNote: string;
    syncAssignments?: boolean;
    syncWithdrawal?: boolean;
    withdrawalStatus?: WithdrawalStatus;
    withdrawalReasonCategory?: string;
    withdrawalReasonText?: string;
    withdrawalRequestedAtIso?: string;
    withdrawalReviewedBy?: string;
    withdrawalReviewNote?: string;
    withdrawalReviewedAtIso?: string;
  },
  idToken?: string
): Promise<void> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    await fetch('/api/portal/dispatch', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    // Best-effort mirror sync; Firestore remains primary source of truth
  }
}

export async function syncComplaintsToPortalQueue(
  items: ComplaintRecord[],
  idToken?: string
): Promise<void> {
  if (items.length === 0) return;
  await Promise.all(
    items.map((item) =>
      dispatchComplaintToPortal(
        {
          id: item.id,
          caseNumber: item.caseNumber,
          complainantName: item.complainantName,
          complaintRelation: item.complaintRelation,
          relatedPersonName: item.relatedPersonName,
          citizenPhone: item.citizenPhone,
          citizenAddress: item.citizenAddress,
          title: item.title,
          category: item.category,
          jurisdiction: item.jurisdiction,
          state: item.state,
          district: item.district,
          mandal: item.mandal,
          village: item.village,
          incidentDate: item.incidentDate,
          location: item.location,
          summary: item.summary,
          formalDraft: item.formalDraft,
          urgency: item.urgency,
          status: item.status,
          recommendedAuthority: item.recommendedAuthority,
          legalSections: item.legalSections,
          evidenceChecklist: item.evidenceChecklist,
          assignedLawyerId: item.assignedLawyerId,
          assignedLawyerName: item.assignedLawyerName,
          assignedLawyerBarId: item.assignedLawyerBarId,
          assignedLawyerPhone: item.assignedLawyerPhone,
          assignedLawyerEmail: item.assignedLawyerEmail,
          assignedLawyerChamber: item.assignedLawyerChamber,
          assignedPoliceId: item.assignedPoliceId,
          assignedPoliceName: item.assignedPoliceName,
          assignedPoliceBadge: item.assignedPoliceBadge,
          assignedPolicePhone: item.assignedPolicePhone,
          assignedPoliceEmail: item.assignedPoliceEmail,
          assignedPoliceStation: item.assignedPoliceStation,
          assignedStationNumber: item.assignedStationNumber,
          policeStationRef: item.policeStationRef,
          officialNote: item.officialNote,
          withdrawalStatus: item.withdrawalStatus,
          withdrawalReasonCategory: item.withdrawalReasonCategory,
          withdrawalReasonText: item.withdrawalReasonText,
          withdrawalRequestedAtIso: item.withdrawalRequestedAtIso,
          withdrawalReviewedBy: item.withdrawalReviewedBy,
          withdrawalReviewNote: item.withdrawalReviewNote,
          withdrawalReviewedAtIso: item.withdrawalReviewedAtIso,
        },
        idToken
      )
    )
  );
}

export async function fetchComplaintsForRole(
  uid: string,
  role: UserRole
): Promise<ComplaintRecord[]> {
  const path = 'complaints';
  try {
    let q;
    if (role === 'admin' || role === 'police') {
      q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(50));
    } else if (role === 'lawyer') {
      q = query(
        collection(db, path),
        where('recommendedAuthority', 'in', ['lawyer', 'both']),
        limit(50)
      );
    } else {
      q = query(
        collection(db, path),
        where('complainantId', '==', uid),
        limit(50)
      );
    }

    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ComplaintRecord, 'id'>),
    }));

    return items.sort((a, b) => {
      const aTime = a.updatedAt?.seconds ?? 0;
      const bTime = b.updatedAt?.seconds ?? 0;
      return bTime - aTime;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchComplaintDetails(complaintId: string): Promise<{
  messages: CaseMessage[];
  timeline: TimelineEvent[];
  attachments: CaseAttachment[];
}> {
  const msgPath = `complaints/${complaintId}/messages`;
  const timelinePath = `complaints/${complaintId}/timeline`;
  const attachmentPath = `complaints/${complaintId}/attachments`;
  try {
    const [msgSnap, tlSnap, attSnap] = await Promise.all([
      getDocs(query(collection(db, msgPath), orderBy('createdAt', 'asc'), limit(100))),
      getDocs(query(collection(db, timelinePath), orderBy('createdAt', 'asc'), limit(50))),
      getDocs(query(collection(db, attachmentPath), orderBy('createdAt', 'desc'), limit(50))),
    ]);

    return {
      messages: msgSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CaseMessage, 'id'>),
      })),
      timeline: tlSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TimelineEvent, 'id'>),
      })),
      attachments: attSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CaseAttachment, 'id'>),
      })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, msgPath);
  }
}

export async function connectProfessionalToComplaint(
  complaint: ComplaintRecord,
  user: User,
  profile: UserProfile,
  professional: ProfessionalProfile & { stationNumber?: string },
  locationMeta?: { state?: string; district?: string; mandal?: string; village?: string }
): Promise<void> {
  const alreadyHasPolice = Boolean(
    complaint.assignedPoliceId ||
      (complaint.assignedPoliceName &&
        !complaint.assignedPoliceName.toLowerCase().includes('queue') &&
        !complaint.assignedPoliceName.toLowerCase().includes('unassigned'))
  );
  const alreadyHasLawyer = Boolean(
    complaint.assignedLawyerId ||
      (complaint.assignedLawyerName &&
        !complaint.assignedLawyerName.toLowerCase().includes('queue') &&
        !complaint.assignedLawyerName.toLowerCase().includes('unassigned'))
  );
  if (professional.roleType === 'police' && alreadyHasPolice) {
    throw new Error(
      'Police Station can only be selected and connected once per complaint and is now locked.'
    );
  }
  if (professional.roleType === 'lawyer' && alreadyHasLawyer) {
    throw new Error(
      'District Advocate can only be selected and connected once per complaint and is now locked.'
    );
  }

  const path = `complaints/${complaint.id}`;
  const eventId = generateId('evt');
  try {
    const batch = writeBatch(db);
    const complaintRef = doc(db, 'complaints', complaint.id);
    const timelineRef = doc(db, 'complaints', complaint.id, 'timeline', eventId);

    const nextAuthority: RecommendedAuthority =
      (professional.roleType === 'lawyer' &&
        (complaint.recommendedAuthority === 'police' || Boolean(complaint.assignedPoliceId))) ||
      (professional.roleType === 'police' &&
        (complaint.recommendedAuthority === 'lawyer' || Boolean(complaint.assignedLawyerId)))
        ? 'both'
        : complaint.recommendedAuthority;

    const locationUpdate: Record<string, unknown> = {};
    if (locationMeta?.state) locationUpdate.state = clampString(locationMeta.state, 80);
    if (locationMeta?.district) locationUpdate.district = clampString(locationMeta.district, 80);
    if (locationMeta?.mandal) locationUpdate.mandal = clampString(locationMeta.mandal, 80);
    if (locationMeta?.village) locationUpdate.village = clampString(locationMeta.village, 100);

    const stationNumber = professional.stationNumber
      ? clampString(professional.stationNumber, 64)
      : '';

    if (professional.roleType === 'lawyer') {
      batch.update(complaintRef, {
        ...locationUpdate,
        assignedLawyerId: clampString(professional.id, 128),
        assignedLawyerName: clampString(professional.name, 100),
        recommendedAuthority: nextAuthority,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(complaintRef, {
        ...locationUpdate,
        assignedPoliceId: clampString(professional.id, 128),
        assignedPoliceName: clampString(professional.name, 100),
        ...(stationNumber ? { assignedStationNumber: stationNumber } : {}),
        recommendedAuthority: nextAuthority,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(timelineRef, {
      complaintId: complaint.id,
      actorId: user.uid,
      actorName: clampString(profile.displayName, 100),
      actorRole: profile.role === 'admin' ? 'admin' : 'citizen',
      status: complaint.status,
      note: clampString(
        `Assigned ${professional.name}${stationNumber ? ` [Station ${stationNumber}]` : ''} (${professional.title}).`,
        FIELD_LIMITS.timelineNote
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    const idToken = await user.getIdToken().catch(() => '');
    await dispatchComplaintToPortal(
      {
        id: complaint.id,
        caseNumber: complaint.caseNumber,
        complainantName: complaint.complainantName,
        complaintRelation: complaint.complaintRelation,
        relatedPersonName: complaint.relatedPersonName,
        citizenPhone: complaint.citizenPhone,
        citizenAddress: complaint.citizenAddress,
        title: complaint.title,
        category: complaint.category,
        jurisdiction: complaint.jurisdiction,
        state: locationMeta?.state || complaint.state,
        district: locationMeta?.district || complaint.district,
        mandal: locationMeta?.mandal || complaint.mandal,
        village: locationMeta?.village || complaint.village,
        incidentDate: complaint.incidentDate,
        location: complaint.location,
        summary: complaint.summary,
        formalDraft: complaint.formalDraft,
        urgency: complaint.urgency,
        status: complaint.status,
        recommendedAuthority: nextAuthority,
        legalSections: complaint.legalSections,
        evidenceChecklist: complaint.evidenceChecklist,
        assignedLawyerId:
          professional.roleType === 'lawyer' ? professional.id : complaint.assignedLawyerId,
        assignedLawyerName:
          professional.roleType === 'lawyer' ? professional.name : complaint.assignedLawyerName,
        assignedLawyerBarId:
          professional.roleType === 'lawyer' ? professional.badgeOrBarId : complaint.assignedLawyerBarId,
        assignedLawyerPhone:
          professional.roleType === 'lawyer' ? professional.phone : complaint.assignedLawyerPhone,
        assignedLawyerEmail:
          professional.roleType === 'lawyer' ? professional.email : complaint.assignedLawyerEmail,
        assignedLawyerChamber:
          professional.roleType === 'lawyer'
            ? professional.officeLocation
            : complaint.assignedLawyerChamber,
        assignedPoliceId:
          professional.roleType === 'police' ? professional.id : complaint.assignedPoliceId,
        assignedPoliceName:
          professional.roleType === 'police' ? professional.name : complaint.assignedPoliceName,
        assignedPoliceBadge:
          professional.roleType === 'police' ? professional.badgeOrBarId : complaint.assignedPoliceBadge,
        assignedPolicePhone:
          professional.roleType === 'police' ? professional.phone : complaint.assignedPolicePhone,
        assignedPoliceEmail:
          professional.roleType === 'police' ? professional.email : complaint.assignedPoliceEmail,
        assignedPoliceStation:
          professional.roleType === 'police'
            ? professional.officeLocation
            : complaint.assignedPoliceStation,
        assignedStationNumber:
          professional.roleType === 'police'
            ? stationNumber || complaint.assignedStationNumber
            : complaint.assignedStationNumber,
        policeStationRef: complaint.policeStationRef,
        officialNote: complaint.officialNote,
        syncAssignments: true,
      },
      idToken || undefined
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCaseByOfficial(
  complaint: ComplaintRecord,
  user: User,
  profile: UserProfile,
  actorRole: UserRole,
  updates: {
    status: ComplaintStatus;
    officialNote: string;
    policeStationRef?: string;
    assignedStationNumber?: string;
    counselCaseRef?: string;
    resolvedBy?: string;
    isReopen?: boolean;
  },
  timelineNote: string
): Promise<void> {
  const path = `complaints/${complaint.id}`;
  const eventId = generateId('evt');
  try {
    const batch = writeBatch(db);
    const complaintRef = doc(db, 'complaints', complaint.id);
    const timelineRef = doc(db, 'complaints', complaint.id, 'timeline', eventId);

    const payload: Record<string, unknown> = {
      status: updates.status,
      officialNote: clampString(updates.officialNote, FIELD_LIMITS.officialNote),
      updatedAt: serverTimestamp(),
    };

    if (updates.isReopen) {
      payload.resolvedBy = '';
    } else if (actorRole === 'lawyer') {
      payload.assignedLawyerId = user.uid;
      payload.assignedLawyerName = clampString(profile.displayName, 100);
      if (typeof updates.counselCaseRef === 'string') {
        payload.counselCaseRef = clampString(updates.counselCaseRef, 80);
      }
      if (typeof updates.resolvedBy === 'string') {
        payload.resolvedBy = clampString(updates.resolvedBy, 100);
      }
    } else if (actorRole === 'police') {
      payload.assignedPoliceId = user.uid;
      payload.assignedPoliceName = clampString(profile.displayName, 100);
      if (typeof updates.policeStationRef === 'string') {
        payload.policeStationRef = clampString(updates.policeStationRef, FIELD_LIMITS.policeStationRef);
      }
      if (typeof updates.assignedStationNumber === 'string' && updates.assignedStationNumber.trim()) {
        payload.assignedStationNumber = clampString(updates.assignedStationNumber, 64);
      }
      if (typeof updates.resolvedBy === 'string') {
        payload.resolvedBy = clampString(updates.resolvedBy, 100);
      }
    } else if (actorRole === 'admin') {
      if (typeof updates.policeStationRef === 'string') {
        payload.policeStationRef = clampString(updates.policeStationRef, FIELD_LIMITS.policeStationRef);
      }
      if (typeof updates.assignedStationNumber === 'string' && updates.assignedStationNumber.trim()) {
        payload.assignedStationNumber = clampString(updates.assignedStationNumber, 64);
      }
    }

    batch.update(complaintRef, payload);

    batch.set(timelineRef, {
      complaintId: complaint.id,
      actorId: user.uid,
      actorName: clampString(profile.displayName, 100),
      actorRole,
      status: updates.status,
      note: clampString(timelineNote, FIELD_LIMITS.timelineNote),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function requestComplaintWithdrawal(
  complaint: ComplaintRecord,
  user: User,
  profile: UserProfile,
  input: {
    reasonCategory: WithdrawalReasonCategory;
    reasonText: string;
  }
): Promise<void> {
  if (!WITHDRAWAL_REASONS.some((r) => r.value === input.reasonCategory)) {
    throw new Error('Please choose a valid withdrawal reason.');
  }
  const cleanText = clampString(input.reasonText || '', FIELD_LIMITS.withdrawalReasonText);
  if (input.reasonCategory === 'Other' && cleanText.length < 5) {
    throw new Error('Please write your withdrawal reason (at least 5 characters) when selecting Other.');
  }
  if (
    complaint.status === 'Resolved' ||
    complaint.status === 'Closed' ||
    complaint.status === 'Withdrawn'
  ) {
    throw new Error('This case is already closed or withdrawn.');
  }
  if (complaint.status === 'Withdrawal Requested' || complaint.withdrawalStatus === 'pending') {
    throw new Error('A withdrawal request is already awaiting police verification.');
  }

  const path = `complaints/${complaint.id}`;
  const eventId = generateId('evt');
  const requestedAtIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);
    const complaintRef = doc(db, 'complaints', complaint.id);
    const timelineRef = doc(db, 'complaints', complaint.id, 'timeline', eventId);

    batch.update(complaintRef, {
      status: 'Withdrawal Requested',
      withdrawalStatus: 'pending',
      withdrawalReasonCategory: input.reasonCategory,
      withdrawalReasonText: cleanText,
      withdrawalRequestedAtIso: requestedAtIso,
      withdrawalReviewedBy: '',
      withdrawalReviewNote: '',
      withdrawalReviewedAtIso: '',
      updatedAt: serverTimestamp(),
    });

    const reasonDetail = cleanText
      ? `${input.reasonCategory} — ${cleanText}`
      : input.reasonCategory;
    batch.set(timelineRef, {
      complaintId: complaint.id,
      actorId: user.uid,
      actorName: clampString(profile.displayName || user.displayName || 'Citizen', FIELD_LIMITS.displayName),
      actorRole: 'citizen',
      status: 'Withdrawal Requested',
      note: clampString(
        `Citizen requested case withdrawal (${reasonDetail}). Awaiting Police verification and approval.`,
        FIELD_LIMITS.timelineNote
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    const idToken = await user.getIdToken().catch(() => '');
    await dispatchComplaintToPortal(
      {
        id: complaint.id,
        caseNumber: complaint.caseNumber,
        complainantName: complaint.complainantName,
        complaintRelation: complaint.complaintRelation,
        relatedPersonName: complaint.relatedPersonName,
        citizenPhone: complaint.citizenPhone,
        citizenAddress: complaint.citizenAddress,
        title: complaint.title,
        category: complaint.category,
        jurisdiction: complaint.jurisdiction,
        state: complaint.state,
        district: complaint.district,
        mandal: complaint.mandal,
        village: complaint.village,
        incidentDate: complaint.incidentDate,
        location: complaint.location,
        summary: complaint.summary,
        formalDraft: complaint.formalDraft,
        urgency: complaint.urgency,
        status: 'Withdrawal Requested',
        recommendedAuthority: complaint.recommendedAuthority,
        legalSections: complaint.legalSections,
        evidenceChecklist: complaint.evidenceChecklist,
        assignedLawyerId: complaint.assignedLawyerId,
        assignedLawyerName: complaint.assignedLawyerName,
        assignedPoliceId: complaint.assignedPoliceId,
        assignedPoliceName: complaint.assignedPoliceName,
        assignedStationNumber: complaint.assignedStationNumber,
        policeStationRef: complaint.policeStationRef,
        officialNote: complaint.officialNote,
        syncWithdrawal: true,
        withdrawalStatus: 'pending',
        withdrawalReasonCategory: input.reasonCategory,
        withdrawalReasonText: cleanText,
        withdrawalRequestedAtIso: requestedAtIso,
      },
      idToken || undefined
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reviewWithdrawalByPolice(
  complaint: ComplaintRecord,
  user: User,
  profile: UserProfile,
  decision: 'approved' | 'rejected',
  reviewNote: string
): Promise<void> {
  const path = `complaints/${complaint.id}`;
  const eventId = generateId('evt');
  const reviewedAtIso = new Date().toISOString();
  const policeActor = clampString(profile.displayName || user.displayName || 'Police Officer', FIELD_LIMITS.displayName);
  const cleanRemark = clampString(
    reviewNote ||
      (decision === 'approved'
        ? 'Citizen withdrawal reason verified and approved by Police Station.'
        : 'Withdrawal request declined after police verification; case kept active.'),
    FIELD_LIMITS.withdrawalReviewNote
  );
  const nextStatus: ComplaintStatus =
    decision === 'approved'
      ? 'Withdrawn'
      : complaint.policeStationRef
      ? 'FIR / Action Initiated'
      : 'Police Review';

  try {
    const batch = writeBatch(db);
    const complaintRef = doc(db, 'complaints', complaint.id);
    const timelineRef = doc(db, 'complaints', complaint.id, 'timeline', eventId);

    const payload: Record<string, unknown> = {
      status: nextStatus,
      withdrawalStatus: decision,
      withdrawalReviewedBy: policeActor,
      withdrawalReviewNote: cleanRemark,
      withdrawalReviewedAtIso: reviewedAtIso,
      officialNote: clampString(cleanRemark, FIELD_LIMITS.officialNote),
      assignedPoliceId: user.uid,
      assignedPoliceName: policeActor,
      updatedAt: serverTimestamp(),
    };
    if (decision === 'approved') {
      payload.resolvedBy = clampString(`Withdrawn (${policeActor})`, 100);
    }

    batch.update(complaintRef, payload);

    const reasonTag = complaint.withdrawalReasonCategory
      ? ` [Reason: ${complaint.withdrawalReasonCategory}]`
      : '';
    batch.set(timelineRef, {
      complaintId: complaint.id,
      actorId: user.uid,
      actorName: policeActor,
      actorRole: 'police',
      status: nextStatus,
      note: clampString(
        decision === 'approved'
          ? `Police verified and approved case withdrawal${reasonTag}. ${cleanRemark}`
          : `Police rejected withdrawal request${reasonTag}; case kept active. ${cleanRemark}`,
        FIELD_LIMITS.timelineNote
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendCaseMessage(
  complaintId: string,
  user: User,
  profile: UserProfile,
  senderRole: UserRole,
  body: string
): Promise<void> {
  const messageId = generateId('msg');
  const path = `complaints/${complaintId}/messages/${messageId}`;
  try {
    await setDoc(doc(db, 'complaints', complaintId, 'messages', messageId), {
      complaintId,
      senderId: user.uid,
      senderName: clampString(profile.displayName, 100),
      senderRole,
      body: clampString(body, FIELD_LIMITS.messageBody),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function submitRoleRequest(
  user: User,
  profile: UserProfile,
  input: {
    requestedRole: 'lawyer' | 'police';
    credentialNumber: string;
    organization: string;
    jurisdiction: string;
  }
): Promise<void> {
  const requestId = user.uid;
  const path = `role_requests/${requestId}`;
  try {
    await setDoc(doc(db, 'role_requests', requestId), {
      uid: user.uid,
      displayName: clampString(profile.displayName, FIELD_LIMITS.displayName),
      requestedRole: input.requestedRole,
      credentialNumber: clampString(input.credentialNumber, FIELD_LIMITS.credentialNumber),
      organization: clampString(input.organization, FIELD_LIMITS.organization),
      jurisdiction: clampString(input.jurisdiction, FIELD_LIMITS.jurisdiction),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchRoleRequests(uid: string, isAdminUser: boolean): Promise<RoleRequest[]> {
  const path = 'role_requests';
  try {
    const q = isAdminUser
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('uid', '==', uid), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RoleRequest, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function reviewRoleRequest(
  reqItem: RoleRequest,
  decision: 'approved' | 'rejected'
): Promise<void> {
  const path = `role_requests/${reqItem.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'role_requests', reqItem.id), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
    if (decision === 'approved') {
      batch.update(doc(db, 'users', reqItem.uid), {
        role: reqItem.requestedRole,
        barOrBadgeId: clampString(reqItem.credentialNumber, FIELD_LIMITS.barOrBadgeId),
        jurisdiction: clampString(reqItem.jurisdiction, FIELD_LIMITS.jurisdiction),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
  return cleaned || 'evidence_file';
}

export async function uploadComplaintAttachment(
  complaint: ComplaintRecord,
  user: User,
  profile: UserProfile,
  uploaderRole: UserRole,
  file: File,
  onProgress?: (percent: number) => void
): Promise<CaseAttachment> {
  if (
    !ATTACHMENT_LIMITS.allowedContentTypes.includes(
      file.type as (typeof ATTACHMENT_LIMITS.allowedContentTypes)[number]
    )
  ) {
    throw new Error(
      'Unsupported file type. Upload JPG, PNG, WebP, PDF, TXT, DOC, or DOCX files only.'
    );
  }
  if (file.size <= 0 || file.size > ATTACHMENT_LIMITS.maxSizeBytes) {
    throw new Error('File size must be between 1 byte and 10 MB.');
  }

  const safeName = sanitizeFileName(file.name);
  const objectPath = `complaints/${complaint.id}/${user.uid}/${Date.now()}_${safeName}`.slice(
    0,
    ATTACHMENT_LIMITS.storagePathMax
  );
  const fileRef = storageRef(storage, objectPath);

  const downloadUrl = await new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, file, {
      contentType: file.type,
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          onProgress(pct);
        }
      },
      (storageErr) => {
        reject(storageErr);
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });

  if (!downloadUrl.startsWith('https://')) {
    throw new Error('Unexpected attachment download URL scheme.');
  }

  const attachmentId = generateId('att');
  const eventId = generateId('evt');
  const attachmentPath = `complaints/${complaint.id}/attachments/${attachmentId}`;

  try {
    const batch = writeBatch(db);
    const attachmentDocRef = doc(db, 'complaints', complaint.id, 'attachments', attachmentId);
    const timelineDocRef = doc(db, 'complaints', complaint.id, 'timeline', eventId);

    const record = {
      complaintId: complaint.id,
      fileName: clampString(file.name, ATTACHMENT_LIMITS.fileNameMax),
      contentType: file.type,
      sizeBytes: Math.round(file.size),
      url: clampString(downloadUrl, ATTACHMENT_LIMITS.urlMax),
      storagePath: objectPath,
      uploadedBy: user.uid,
      uploadedByName: clampString(profile.displayName || user.displayName || 'User', FIELD_LIMITS.displayName),
      uploadedByRole: uploaderRole,
      createdAt: serverTimestamp(),
    };

    batch.set(attachmentDocRef, record);
    batch.set(timelineDocRef, {
      complaintId: complaint.id,
      actorId: user.uid,
      actorName: clampString(profile.displayName || 'User', FIELD_LIMITS.displayName),
      actorRole: uploaderRole,
      status: complaint.status,
      note: clampString(`Uploaded attachment: ${record.fileName}`, FIELD_LIMITS.timelineNote),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return {
      id: attachmentId,
      ...record,
      createdAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, attachmentPath);
  }
}

export async function deleteComplaintAttachment(
  complaintId: string,
  attachment: CaseAttachment
): Promise<void> {
  const path = `complaints/${complaintId}/attachments/${attachment.id}`;
  try {
    if (attachment.storagePath) {
      try {
        await deleteObject(storageRef(storage, attachment.storagePath));
      } catch (storageErr: unknown) {
        const code = (storageErr as { code?: string })?.code;
        if (code !== 'storage/object-not-found') {
          throw storageErr;
        }
      }
    }
    await deleteDoc(doc(db, 'complaints', complaintId, 'attachments', attachment.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mapPortalRecordToComplaint(r: PortalCaseRecord): ComplaintRecord {
  const sec = r.updatedAtIso ? Math.floor(new Date(r.updatedAtIso).getTime() / 1000) : Math.floor(Date.now() / 1000);
  return {
    id: r.id,
    caseNumber: r.caseNumber,
    complainantId: 'registered',
    complainantName: r.complainantName,
    complaintRelation: (['Self', 'Family Member', 'Friend', 'Other'].includes(
      r.complaintRelation || ''
    )
      ? r.complaintRelation
      : 'Self') as ComplaintRelation,
    relatedPersonName: r.relatedPersonName || '',
    citizenPhone: r.citizenPhone || '',
    citizenAddress: r.citizenAddress || '',
    title: r.title,
    category: r.category as ComplaintCategory,
    jurisdiction: r.jurisdiction,
    state: r.state || '',
    district: r.district || '',
    mandal: r.mandal || '',
    village: r.village || '',
    incidentDate: r.incidentDate,
    location: r.location,
    summary: r.summary,
    formalDraft: r.formalDraft,
    urgency: r.urgency as ComplaintUrgency,
    status: r.status as ComplaintStatus,
    recommendedAuthority: r.recommendedAuthority,
    legalSections: r.legalSections || [],
    evidenceChecklist: r.evidenceChecklist || [],
    assignedLawyerId: r.assignedLawyerId || '',
    assignedLawyerName: r.assignedLawyerName || '',
    assignedLawyerBarId: r.assignedLawyerBarId || '',
    assignedLawyerPhone: r.assignedLawyerPhone || '',
    assignedLawyerEmail: r.assignedLawyerEmail || '',
    assignedLawyerChamber: r.assignedLawyerChamber || '',
    counselCaseRef: r.counselCaseRef || '',
    assignedPoliceId: r.assignedPoliceId || '',
    assignedPoliceName: r.assignedPoliceName || '',
    assignedPoliceBadge: r.assignedPoliceBadge || '',
    assignedPolicePhone: r.assignedPolicePhone || '',
    assignedPoliceEmail: r.assignedPoliceEmail || '',
    assignedPoliceStation: r.assignedPoliceStation || '',
    assignedStationNumber: r.assignedStationNumber || '',
    policeStationRef: r.policeStationRef || '',
    officialNote: r.officialNote || '',
    resolvedBy: r.resolvedBy || '',
    resolvedAtIso: r.resolvedAtIso || '',
    withdrawalStatus: (r.withdrawalStatus || 'none') as WithdrawalStatus,
    withdrawalReasonCategory: r.withdrawalReasonCategory || '',
    withdrawalReasonText: r.withdrawalReasonText || '',
    withdrawalRequestedAtIso: r.withdrawalRequestedAtIso || '',
    withdrawalReviewedBy: r.withdrawalReviewedBy || '',
    withdrawalReviewNote: r.withdrawalReviewNote || '',
    withdrawalReviewedAtIso: r.withdrawalReviewedAtIso || '',
    createdAt: { seconds: sec, nanoseconds: 0 },
    updatedAt: { seconds: sec, nanoseconds: 0 },
  };
}

export async function fetchPublicDirectory(): Promise<ProfessionalProfile[]> {
  try {
    const res = await fetch('/api/directory');
    if (!res.ok) return [];
    const data = await res.json();
    return ((data.professionals || []) as ProfessionalProfile[]).map(
      enrichProfessionalWithContacts
    );
  } catch {
    return [];
  }
}

export async function createRegisteredCitizenComplaint(
  session: CitizenAuthSession,
  input: CreateComplaintInput
): Promise<string> {
  const res = await fetch('/api/citizen/complaints', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to file complaint.');
  }
  return data.complaint.id as string;
}

export async function fetchRegisteredCitizenComplaints(
  session: CitizenAuthSession
): Promise<ComplaintRecord[]> {
  const res = await fetch('/api/citizen/complaints', {
    headers: { Authorization: `Bearer ${session.token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to fetch your complaints.');
  }
  return ((data.complaints || []) as PortalCaseRecord[]).map(mapPortalRecordToComplaint);
}

export async function fetchRegisteredCitizenComplaintDetails(
  session: CitizenAuthSession,
  complaintId: string
): Promise<{
  messages: CaseMessage[];
  timeline: TimelineEvent[];
  attachments: CaseAttachment[];
}> {
  const res = await fetch(`/api/citizen/complaints/${complaintId}`, {
    headers: { Authorization: `Bearer ${session.token}` },
  });
  const data = await res.json();
  if (!res.ok || !data.complaint) {
    return { messages: [], timeline: [], attachments: [] };
  }
  const rec = data.complaint as PortalCaseRecord;
  return {
    messages: (rec.messages || []).map((m) => ({
      id: m.id,
      complaintId,
      senderId: session.uid,
      senderName: m.senderName,
      senderRole: (['citizen', 'lawyer', 'police', 'admin'].includes(m.senderRole)
        ? m.senderRole
        : 'citizen') as UserRole,
      body: m.body,
      createdAt: m.createdAtIso
        ? { seconds: Math.floor(new Date(m.createdAtIso).getTime() / 1000), nanoseconds: 0 }
        : null,
    })),
    timeline: (rec.timeline || []).map((t) => ({
      id: t.id,
      complaintId,
      actorId: session.uid,
      actorName: t.actorName,
      actorRole: (['citizen', 'lawyer', 'police', 'admin'].includes(t.actorRole)
        ? t.actorRole
        : 'citizen') as UserRole,
      status: t.status as ComplaintStatus,
      note: t.note,
      createdAt: t.createdAtIso
        ? { seconds: Math.floor(new Date(t.createdAtIso).getTime() / 1000), nanoseconds: 0 }
        : null,
    })),
    attachments: [],
  };
}

export async function sendRegisteredCitizenMessage(
  session: CitizenAuthSession,
  complaintId: string,
  body: string
): Promise<void> {
  const res = await fetch(`/api/citizen/complaints/${complaintId}/message`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({ body }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to send message.');
  }
}

export async function connectRegisteredCitizenProfessional(
  session: CitizenAuthSession,
  complaintId: string,
  payload:
    | string
    | {
        professionalId?: string;
        roleType?: 'lawyer' | 'police';
        state?: string;
        district?: string;
        mandal?: string;
        village?: string;
      }
): Promise<void> {
  const body = typeof payload === 'string' ? { professionalId: payload } : payload;
  const res = await fetch(`/api/citizen/complaints/${complaintId}/connect`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to connect professional.');
  }
}

export async function requestRegisteredCitizenWithdrawal(
  session: CitizenAuthSession,
  complaintId: string,
  input: {
    reasonCategory: WithdrawalReasonCategory;
    reasonText: string;
  }
): Promise<PortalCaseRecord> {
  const res = await fetch(`/api/citizen/complaints/${complaintId}/withdraw`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to submit case withdrawal request.');
  }
  return data.complaint as PortalCaseRecord;
}

export async function fetchAllUsersFromFirestore(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateFirestoreUserRole(
  uid: string,
  updates: { role: UserRole; jurisdiction?: string; barOrBadgeId?: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    await setDoc(
      ref,
      {
        role: updates.role,
        ...(updates.jurisdiction !== undefined
          ? { jurisdiction: clampString(updates.jurisdiction, FIELD_LIMITS.jurisdiction) }
          : {}),
        ...(updates.barOrBadgeId !== undefined
          ? { barOrBadgeId: clampString(updates.barOrBadgeId, FIELD_LIMITS.barOrBadgeId) }
          : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchDatabaseOverview(token: string) {
  const res = await fetch('/api/database/overview', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load database overview.');
  }
  return data;
}

export async function updateDatabaseUserRecord(
  token: string,
  uid: string,
  updates: { displayName?: string; jurisdiction?: string }
): Promise<void> {
  const res = await fetch(`/api/database/users/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(updates),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to update user record.');
  }
}

export async function deleteDatabaseUserRecord(token: string, uid: string): Promise<void> {
  const res = await fetch(`/api/database/users/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to remove user record.');
  }
}

