export type UserRole = 'citizen' | 'lawyer' | 'police' | 'admin';

export type ComplaintCategory =
  | 'Cyber Fraud'
  | 'Consumer Dispute'
  | 'Property & Tenancy'
  | 'Workplace & Labor'
  | 'Domestic & Family'
  | 'Harassment & Abuse'
  | 'Financial & Banking'
  | 'Criminal & Theft'
  | 'Civic & Municipal'
  | 'Other';

export type ComplaintUrgency = 'Low' | 'Standard' | 'High' | 'Emergency';

export type ComplaintStatus =
  | 'Submitted'
  | 'AI Triaged'
  | 'Lawyer Assigned'
  | 'Police Review'
  | 'FIR / Action Initiated'
  | 'Withdrawal Requested'
  | 'Resolved'
  | 'Closed'
  | 'Withdrawn';

export type RecommendedAuthority = 'lawyer' | 'police' | 'both';

export type ComplaintRelation = 'Self' | 'Family Member' | 'Friend' | 'Other';

export const COMPLAINT_RELATIONS: ComplaintRelation[] = [
  'Self',
  'Family Member',
  'Friend',
  'Other',
];

export const COMPLAINT_CATEGORIES: ComplaintCategory[] = [
  'Cyber Fraud',
  'Consumer Dispute',
  'Property & Tenancy',
  'Workplace & Labor',
  'Domestic & Family',
  'Harassment & Abuse',
  'Financial & Banking',
  'Criminal & Theft',
  'Civic & Municipal',
  'Other',
];

export const COMPLAINT_STATUSES: ComplaintStatus[] = [
  'Submitted',
  'AI Triaged',
  'Lawyer Assigned',
  'Police Review',
  'FIR / Action Initiated',
  'Withdrawal Requested',
  'Resolved',
  'Closed',
  'Withdrawn',
];

export type WithdrawalStatus = 'none' | 'pending' | 'approved' | 'rejected';

export type WithdrawalReasonCategory =
  | 'Wrong information given'
  | 'Problem solved'
  | 'Wrong case filed'
  | 'Mutual settlement reached'
  | 'Duplicate complaint submitted'
  | 'Other';

export const WITHDRAWAL_REASONS: ReadonlyArray<{
  value: WithdrawalReasonCategory;
  label: string;
  description: string;
}> = [
  {
    value: 'Wrong information given',
    label: 'Wrong information given',
    description: 'Facts, dates, or transaction details were entered incorrectly.',
  },
  {
    value: 'Problem solved',
    label: 'Problem solved',
    description: 'The issue has been resolved directly or refund/relief was received.',
  },
  {
    value: 'Wrong case filed',
    label: 'Wrong case filed',
    description: 'The complaint was filed under the wrong category, person, or portal.',
  },
  {
    value: 'Mutual settlement reached',
    label: 'Mutual settlement reached',
    description: 'Both parties mutually agreed to settle outside formal proceedings.',
  },
  {
    value: 'Duplicate complaint submitted',
    label: 'Duplicate complaint submitted',
    description: 'Another active case number already covers this exact incident.',
  },
  {
    value: 'Other',
    label: 'Other',
    description: 'Specify another valid reason in the text box below.',
  },
];

export const FIELD_LIMITS = {
  displayName: 100,
  jurisdiction: 80,
  barOrBadgeId: 64,
  title: 180,
  incidentDate: 32,
  location: 160,
  summary: 4000,
  formalDraft: 8000,
  legalSectionsMax: 10,
  evidenceChecklistMax: 12,
  listItemMaxLen: 300,
  policeStationRef: 120,
  officialNote: 2000,
  messageBody: 2500,
  timelineNote: 500,
  credentialNumber: 80,
  organization: 140,
  relatedPersonName: 100,
  citizenPhone: 32,
  citizenAddress: 300,
  withdrawalReasonCategory: 80,
  withdrawalReasonText: 500,
  withdrawalReviewNote: 500,
} as const;

export interface LegalSectionItem {
  code: string;
  title: string;
  relevance: string;
}

export interface ExtractedCaseData {
  readyToFile: boolean;
  title: string;
  category: ComplaintCategory;
  urgency: ComplaintUrgency;
  recommendedAuthority: RecommendedAuthority;
  incidentDate: string;
  location: string;
  summary: string;
  legalSections: LegalSectionItem[];
  evidenceChecklist: string[];
  actionPlan: string[];
  formalDraft: string;
}

export interface AIAnalyzeResponse {
  assistantReply: string;
  isEmergency: boolean;
  emergencyNote: string;
  extractedCase: ExtractedCaseData;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isEmergency?: boolean;
  emergencyNote?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  jurisdiction: string;
  barOrBadgeId: string;
  email?: string;
  authProvider?: 'google' | 'email';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProfessionalProfile {
  id: string;
  name: string;
  roleType: 'lawyer' | 'police';
  title: string;
  specialization: string;
  jurisdiction: string;
  languages: string;
  availabilityNote: string;
  phone?: string;
  email?: string;
  badgeOrBarId?: string;
  officeLocation?: string;
  avatarUrl: string;
  verified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ComplaintRecord {
  id: string;
  caseNumber: string;
  complainantId: string;
  complainantName: string;
  complaintRelation?: ComplaintRelation;
  relatedPersonName?: string;
  citizenPhone?: string;
  citizenAddress?: string;
  title: string;
  category: ComplaintCategory;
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
  status: ComplaintStatus;
  recommendedAuthority: RecommendedAuthority;
  legalSections: string[];
  evidenceChecklist: string[];
  assignedLawyerId: string;
  assignedLawyerName: string;
  assignedLawyerBarId?: string;
  assignedLawyerPhone?: string;
  assignedLawyerEmail?: string;
  assignedLawyerChamber?: string;
  counselCaseRef?: string;
  assignedPoliceId: string;
  assignedPoliceName: string;
  assignedPoliceBadge?: string;
  assignedPolicePhone?: string;
  assignedPoliceEmail?: string;
  assignedPoliceStation?: string;
  assignedStationNumber?: string;
  policeStationRef: string;
  officialNote: string;
  resolvedBy?: string;
  resolvedAtIso?: string;
  withdrawalStatus?: WithdrawalStatus;
  withdrawalReasonCategory?: string;
  withdrawalReasonText?: string;
  withdrawalRequestedAtIso?: string;
  withdrawalReviewedBy?: string;
  withdrawalReviewNote?: string;
  withdrawalReviewedAtIso?: string;
  createdAt?: { seconds: number; nanoseconds: number } | null;
  updatedAt?: { seconds: number; nanoseconds: number } | null;
}

export interface CaseMessage {
  id: string;
  complaintId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  body: string;
  createdAt?: { seconds: number; nanoseconds: number } | null;
}

export interface TimelineEvent {
  id: string;
  complaintId: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  status: ComplaintStatus;
  note: string;
  createdAt?: { seconds: number; nanoseconds: number } | null;
}

export interface RoleRequest {
  id: string;
  uid: string;
  displayName: string;
  requestedRole: 'lawyer' | 'police';
  credentialNumber: string;
  organization: string;
  jurisdiction: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: { seconds: number; nanoseconds: number } | null;
  updatedAt?: { seconds: number; nanoseconds: number } | null;
}

export const ATTACHMENT_LIMITS = {
  maxSizeBytes: 10 * 1024 * 1024,
  fileNameMax: 160,
  urlMax: 1000,
  storagePathMax: 300,
  allowedContentTypes: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ] as const,
} as const;

export interface CaseAttachment {
  id: string;
  complaintId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  url: string;
  storagePath: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedByRole: UserRole;
  createdAt?: { seconds: number; nanoseconds: number } | null;
}

export type PortalRole = 'police' | 'lawyer';

export interface PortalSession {
  token: string;
  role: PortalRole;
  username: string;
  displayName: string;
}

export interface PortalStatus {
  policeConfigured: boolean;
  lawyerConfigured: boolean;
  usernames: Record<PortalRole, string>;
}

export interface PortalCaseMessage {
  id: string;
  senderName: string;
  senderRole: string;
  body: string;
  createdAtIso: string;
}

export interface PortalTimelineEntry {
  id: string;
  actorName: string;
  actorRole: string;
  status: string;
  note: string;
  createdAtIso: string;
}

export interface CaseEvidenceItem {
  id: string;
  caseId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedByName: string;
  uploadedByRole: UserRole;
  uploadedByUid?: string;
  categoryLabel?: string;
  createdAtIso: string;
}

export interface PortalCaseRecord {
  id: string;
  caseNumber: string;
  complainantName: string;
  complaintRelation?: ComplaintRelation | string;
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
  counselCaseRef?: string;
  assignedPoliceId?: string;
  assignedPoliceName: string;
  assignedPoliceBadge?: string;
  assignedPolicePhone?: string;
  assignedPoliceEmail?: string;
  assignedPoliceStation?: string;
  assignedStationNumber?: string;
  policeStationRef: string;
  officialNote: string;
  resolvedBy?: string;
  resolvedAtIso?: string;
  withdrawalStatus?: WithdrawalStatus;
  withdrawalReasonCategory?: string;
  withdrawalReasonText?: string;
  withdrawalRequestedAtIso?: string;
  withdrawalReviewedBy?: string;
  withdrawalReviewNote?: string;
  withdrawalReviewedAtIso?: string;
  updatedAtIso: string;
  evidenceItems?: CaseEvidenceItem[];
  messages: PortalCaseMessage[];
  timeline: PortalTimelineEntry[];
}

export interface CitizenAuthSession {
  token: string;
  uid: string;
  email: string;
  displayName: string;
  jurisdiction: string;
}

export interface DatabaseSession {
  token: string;
  username: string;
  displayName: string;
  authMethod: 'portal' | 'firebase';
}

export interface DatabaseUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  jurisdiction: string;
  barOrBadgeId?: string;
  authProvider: 'google' | 'email';
  source: 'firestore' | 'server_db' | 'synced';
  casesCount: number;
  createdAtIso: string;
  lastActiveIso: string;
}

export interface DatabaseOverviewResponse {
  users: DatabaseUserRecord[];
  cases: PortalCaseRecord[];
  stats: {
    totalUsers: number;
    registeredUsers: number;
    googleUsers: number;
    totalCases: number;
    openCases: number;
    resolvedCases: number;
    withdrawnCases: number;
    totalEvidenceFiles: number;
  };
}
