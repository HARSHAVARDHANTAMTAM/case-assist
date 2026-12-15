import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  INDIA_STATES_DATA,
  getLawyersByDistrict,
  resolveDynamicIndiaOfficialById,
  resolveJurisdictionalPoliceStation,
} from './src/data/indiaLocations.ts';
import {
  getDraftFormatOption,
  type DraftRecipientType,
} from './src/data/draftTemplates.ts';

dotenv.config({ quiet: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL_NAME = 'gemini-4-hydrogen';

const VALID_CATEGORIES = [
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

const VALID_WITHDRAWAL_REASONS = [
  'Wrong information given',
  'Problem solved',
  'Wrong case filed',
  'Mutual settlement reached',
  'Duplicate complaint submitted',
  'Other',
] as const;

const SESSION_SIGNING_SECRET =
  process.env.PORTAL_SESSION_SECRET && process.env.PORTAL_SESSION_SECRET.trim().length > 0
    ? process.env.PORTAL_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

type PortalRole = 'police' | 'lawyer';

const PORTAL_USERNAMES: Record<PortalRole, string> = {
  police: '100',
  lawyer: 'advocate',
};

interface ScryptCredential {
  salt: string;
  hashHex: string;
}

// Runtime claimed scrypt hashes (used only when process.env password is unset)
const claimedPortalCredentials: Partial<Record<PortalRole, ScryptCredential>> = {};

function hashPassword(password: string): ScryptCredential {
  const salt = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hashHex };
}

function verifyScryptPassword(password: string, cred: ScryptCredential): boolean {
  const derived = crypto.scryptSync(password, cred.salt, 64);
  const stored = Buffer.from(cred.hashHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function getEnvPassword(role: PortalRole): string {
  const raw =
    role === 'police'
      ? process.env.POLICE_PORTAL_PASSWORD
      : process.env.LAWYER_PORTAL_PASSWORD;
  return typeof raw === 'string' ? raw.trim() : '';
}

function isPortalConfigured(role: PortalRole): boolean {
  return getEnvPassword(role).length > 0 || Boolean(claimedPortalCredentials[role]);
}

function verifyPortalPassword(role: PortalRole, candidate: string): boolean {
  const envPass = getEnvPassword(role);
  if (envPass.length > 0) {
    const candidateBuf = Buffer.from(candidate, 'utf8');
    const envBuf = Buffer.from(envPass, 'utf8');
    if (candidateBuf.length !== envBuf.length) return false;
    return crypto.timingSafeEqual(candidateBuf, envBuf);
  }
  const claimed = claimedPortalCredentials[role];
  if (!claimed) return false;
  return verifyScryptPassword(candidate, claimed);
}

interface PortalSessionPayload {
  role: PortalRole;
  username: string;
  exp: number;
}

function signPortalToken(role: PortalRole, username: string): string {
  const payload: PortalSessionPayload = {
    role,
    username,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyPortalToken(token: string): PortalSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as PortalSessionPayload;
    if (
      (parsed.role !== 'police' && parsed.role !== 'lawyer') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface AuthenticatedPortalRequest extends Request {
  portalSession?: PortalSessionPayload;
}

function requirePortalAuth(
  req: AuthenticatedPortalRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Portal authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const session = verifyPortalToken(token);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired portal session.' });
    return;
  }
  req.portalSession = session;
  next();
}

interface PortalMessage {
  id: string;
  senderName: string;
  senderRole: string;
  body: string;
  createdAtIso: string;
}

interface PortalTimelineItem {
  id: string;
  actorName: string;
  actorRole: string;
  status: string;
  note: string;
  createdAtIso: string;
}

interface ServerEvidenceItem {
  id: string;
  caseId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedByName: string;
  uploadedByRole: 'citizen' | 'lawyer' | 'police' | 'admin';
  uploadedByUid?: string;
  categoryLabel?: string;
  storedFileName: string;
  createdAtIso: string;
}

interface PortalCaseRecord {
  id: string;
  caseNumber: string;
  complainantId?: string;
  complainantName: string;
  complaintRelation?: 'Self' | 'Family Member' | 'Friend' | 'Other';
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
  recommendedAuthority: 'lawyer' | 'police' | 'both';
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
  withdrawalStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  withdrawalReasonCategory?: string;
  withdrawalReasonText?: string;
  withdrawalRequestedAtIso?: string;
  withdrawalReviewedBy?: string;
  withdrawalReviewNote?: string;
  withdrawalReviewedAtIso?: string;
  createdAtIso?: string;
  updatedAtIso: string;
  evidenceItems?: ServerEvidenceItem[];
  messages: PortalMessage[];
  timeline: PortalTimelineItem[];
}

interface RegisteredCitizenAccount {
  uid: string;
  email: string;
  displayName: string;
  jurisdiction: string;
  credential: ScryptCredential;
  createdAtIso: string;
  lastActiveIso?: string;
}

interface SyncedGoogleUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'citizen' | 'lawyer' | 'police' | 'admin';
  jurisdiction: string;
  barOrBadgeId: string;
  createdAtIso: string;
  lastActiveIso: string;
}

const ADMIN_EMAIL_LOWER = 'harshavardhan281205@gmail.com';
const DATABASE_USERNAME = 'dbadmin';
let claimedDatabaseCredential: ScryptCredential | null = null;

function getEnvDatabasePassword(): string {
  const raw = process.env.DATABASE_ADMIN_PASSWORD;
  return typeof raw === 'string' ? raw.trim() : '';
}

function isDatabasePortalConfigured(): boolean {
  return getEnvDatabasePassword().length > 0 || Boolean(claimedDatabaseCredential);
}

function verifyDatabasePassword(candidate: string): boolean {
  const envPass = getEnvDatabasePassword();
  if (envPass.length > 0) {
    const candidateBuf = Buffer.from(candidate, 'utf8');
    const envBuf = Buffer.from(envPass, 'utf8');
    if (candidateBuf.length !== envBuf.length) return false;
    return crypto.timingSafeEqual(candidateBuf, envBuf);
  }
  if (!claimedDatabaseCredential) return false;
  return verifyScryptPassword(candidate, claimedDatabaseCredential);
}

interface DatabaseSessionPayload {
  kind: 'database_admin';
  username: string;
  exp: number;
}

function signDatabaseToken(username: string): string {
  const payload: DatabaseSessionPayload = {
    kind: 'database_admin',
    username,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyDatabaseToken(token: string): DatabaseSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as DatabaseSessionPayload;
    if (
      parsed.kind !== 'database_admin' ||
      parsed.username !== DATABASE_USERNAME ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface CitizenSessionPayload {
  kind: 'citizen';
  uid: string;
  email: string;
  displayName: string;
  jurisdiction: string;
  exp: number;
}

interface AuthenticatedCitizenRequest extends Request {
  citizenSession?: CitizenSessionPayload;
}

function signCitizenToken(user: RegisteredCitizenAccount): string {
  const payload: CitizenSessionPayload = {
    kind: 'citizen',
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    jurisdiction: user.jurisdiction,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyCitizenToken(token: string): CitizenSessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as CitizenSessionPayload;
    if (
      parsed.kind !== 'citizen' ||
      !parsed.uid ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function requireCitizenAuth(
  req: AuthenticatedCitizenRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Citizen authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const session = verifyCitizenToken(token);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired citizen session. Please sign in again.' });
    return;
  }
  req.citizenSession = session;
  next();
}

const VERIFIED_DIRECTORY_ROSTER = [
  {
    id: 'prof_adv_meera_nair',
    name: 'Adv. Meera Nair',
    roleType: 'lawyer',
    title: 'High Court Advocate — Cyber & Criminal Law',
    specialization: 'Cyber Fraud, UPI/Banking Scams, Digital Evidence, BNS & IT Act',
    jurisdiction: 'Delhi NCR / Pan-India Digital',
    languages: 'English, Hindi, Malayalam',
    availabilityNote: 'Accepting urgent consultation briefs',
    badgeOrBarId: 'BAR/DL/4829/2018',
    phone: '+91 11-4089-2210',
    email: 'meera.nair@caseassist-chambers.in',
    officeLocation: 'Chamber 412, High Court Lawyers Block-II, New Delhi',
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
    badgeOrBarId: 'BAR/MH/6194/2016',
    phone: '+91 22-4890-3345',
    email: 'arjun.deshmukh@caseassist-chambers.in',
    officeLocation: 'Suite 208, Fort Legal Chambers, Mumbai',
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
    badgeOrBarId: 'IPS-TN-2014-884',
    phone: '112 / +91 11-2349-0100',
    email: 'io.raghavan@police-grievance.gov.in',
    officeLocation: 'Central Grievance & Zero-FIR Cell, Police HQ Desk',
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
    badgeOrBarId: 'NCCRP-1930-UNIT',
    phone: '1930 / +91 11-2089-1930',
    email: 'cybercell.1930@police-grievance.gov.in',
    officeLocation: 'National Cyber Fraud Freeze & Financial Desk (1930)',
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
    badgeOrBarId: 'SPU-181-CELL',
    phone: '181 / 112 / +91 11-2337-9181',
    email: 'protection.desk@police-grievance.gov.in',
    officeLocation: 'District Special Protection & Anti-Stalking Unit',
    avatarUrl: '',
    verified: true,
  },
] as const;

function resolveRosterContact(nameOrId: string | undefined, roleType: 'lawyer' | 'police') {
  const raw = (nameOrId || '').trim();
  const needle = raw.toLowerCase();
  if (raw) {
    const dynamicMatch = resolveDynamicIndiaOfficialById(raw);
    if (dynamicMatch && dynamicMatch.roleType === roleType) {
      return {
        id: dynamicMatch.id,
        name: dynamicMatch.name,
        roleType: dynamicMatch.roleType,
        title: dynamicMatch.title,
        specialization: dynamicMatch.specialization,
        jurisdiction: dynamicMatch.jurisdiction,
        languages: dynamicMatch.languages,
        availabilityNote: dynamicMatch.availabilityNote,
        badgeOrBarId: dynamicMatch.badgeOrBarId || '',
        phone: dynamicMatch.phone || '',
        email: dynamicMatch.email || '',
        officeLocation: dynamicMatch.officeLocation || dynamicMatch.jurisdiction,
        stationNumber: 'stationNumber' in dynamicMatch ? dynamicMatch.stationNumber : undefined,
        avatarUrl: dynamicMatch.avatarUrl || '',
        verified: true,
      };
    }

    const exact = VERIFIED_DIRECTORY_ROSTER.find(
      (p) => p.roleType === roleType && (p.id.toLowerCase() === needle || p.name.toLowerCase() === needle)
    );
    if (exact) return { ...exact, stationNumber: undefined };
    const partial = VERIFIED_DIRECTORY_ROSTER.find(
      (p) => p.roleType === roleType && needle.includes(p.name.toLowerCase())
    );
    if (partial) return { ...partial, stationNumber: undefined };
  }
  if (roleType === 'police' && (needle.includes('100') || needle.includes('police command desk'))) {
    const found = VERIFIED_DIRECTORY_ROSTER.find((p) => p.id === 'prof_insp_ks_raghavan');
    return found ? { ...found, stationNumber: 'PS-HQ-100' } : null;
  }
  if (roleType === 'lawyer' && needle.includes('advocate legal counsel')) {
    const found = VERIFIED_DIRECTORY_ROSTER.find((p) => p.id === 'prof_adv_meera_nair');
    return found ? { ...found, stationNumber: undefined } : null;
  }
  return null;
}

const DATA_DIR = path.resolve(__dirname, '.data');
const STORE_FILE_PATH = path.resolve(DATA_DIR, 'case_assist_store.json');
const EVIDENCE_DIR = path.resolve(DATA_DIR, 'evidence');

const EVIDENCE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

let firebaseProjectConfig = {
  projectId: 'rugged-octagon-fk4jk',
  firestoreDatabaseId: 'ai-studio-6e854c75-bd7e-4dc8-bc3f-c01d0c44d934',
};
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    if (cfg.projectId) firebaseProjectConfig.projectId = cfg.projectId;
    if (cfg.firestoreDatabaseId) firebaseProjectConfig.firestoreDatabaseId = cfg.firestoreDatabaseId;
  }
} catch {
  // Keep defaults
}

let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedFirebaseCerts.expiresAt && Object.keys(cachedFirebaseCerts.certs).length > 0) {
    return cachedFirebaseCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedFirebaseCerts = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

async function verifyFirebaseIdToken(
  token: string
): Promise<{ uid: string; name?: string; email?: string; emailVerified?: boolean } | null> {
  const segments = token.split('.');
  if (segments.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(segments[0], 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      name?: string;
      email?: string;
      email_verified?: boolean;
    };

    const projectId = firebaseProjectConfig.projectId;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      header.alg !== 'RS256' ||
      !header.kid ||
      payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      !payload.sub ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec
    ) {
      return null;
    }

    const certs = await getFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${segments[0]}.${segments[1]}`);
    const sigBuf = Buffer.from(segments[2], 'base64url');
    if (!verifier.verify(certPem, sigBuf)) {
      return null;
    }

    return {
      uid: payload.sub,
      name: payload.name || payload.email || 'Citizen User',
      email: payload.email || '',
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

async function verifyFirestoreComplaintAccess(caseId: string, idToken: string): Promise<boolean> {
  try {
    const safeId = caseId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId || safeId !== caseId) return false;
    const url = `https://firestore.googleapis.com/v1/projects/${firebaseProjectConfig.projectId}/databases/${firebaseProjectConfig.firestoreDatabaseId}/documents/complaints/${safeId}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return resp.ok;
  } catch {
    return false;
  }
}

function sanitizeEvidenceFileName(rawName: string, fallbackExt: string): string {
  const base = path.basename(rawName || '').replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  const clamped = base.slice(0, 120);
  if (clamped && clamped.length >= 2) return clamped;
  return `evidence_${Date.now()}.${fallbackExt}`;
}

function stripEvidenceStorageFields(item: ServerEvidenceItem) {
  return {
    id: item.id,
    caseId: item.caseId,
    fileName: item.fileName,
    contentType: item.contentType,
    sizeBytes: item.sizeBytes,
    uploadedByName: item.uploadedByName,
    uploadedByRole: item.uploadedByRole,
    uploadedByUid: item.uploadedByUid,
    categoryLabel: item.categoryLabel || '',
    createdAtIso: item.createdAtIso,
  };
}

function serializeCaseForClient(rec: PortalCaseRecord) {
  return {
    ...rec,
    evidenceItems: (rec.evidenceItems || []).map(stripEvidenceStorageFields),
  };
}

// Active session dispatch mirror & user databases (salted scrypt hashes only)
const citizenUsersStore = new Map<string, RegisteredCitizenAccount>();
const syncedGoogleUsersStore = new Map<string, SyncedGoogleUserRecord>();
const portalCaseStore = new Map<string, PortalCaseRecord>();

function loadPersistentStore(): void {
  try {
    if (!STORE_FILE_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(STORE_FILE_PATH)) return;
    const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as {
      citizens?: RegisteredCitizenAccount[];
      googleUsers?: SyncedGoogleUserRecord[];
      cases?: PortalCaseRecord[];
      portalCredentials?: Partial<Record<PortalRole, ScryptCredential>>;
      databaseCredential?: ScryptCredential | null;
    };
    if (Array.isArray(parsed.citizens)) {
      for (const acct of parsed.citizens) {
        if (acct?.email && acct?.credential?.salt && acct?.credential?.hashHex) {
          citizenUsersStore.set(acct.email.toLowerCase(), acct);
        }
      }
    }
    if (Array.isArray(parsed.googleUsers)) {
      for (const gUser of parsed.googleUsers) {
        if (gUser?.uid && gUser?.displayName) {
          syncedGoogleUsersStore.set(gUser.uid, gUser);
        }
      }
    }
    if (Array.isArray(parsed.cases)) {
      for (const c of parsed.cases) {
        if (c?.id && c?.caseNumber) {
          portalCaseStore.set(c.id, c);
        }
      }
    }
    if (parsed.portalCredentials) {
      if (parsed.portalCredentials.police?.salt && parsed.portalCredentials.police?.hashHex) {
        claimedPortalCredentials.police = parsed.portalCredentials.police;
      }
      if (parsed.portalCredentials.lawyer?.salt && parsed.portalCredentials.lawyer?.hashHex) {
        claimedPortalCredentials.lawyer = parsed.portalCredentials.lawyer;
      }
    }
    if (parsed.databaseCredential?.salt && parsed.databaseCredential?.hashHex) {
      claimedDatabaseCredential = parsed.databaseCredential;
    }
  } catch {
    // Start fresh if store file unreadable
  }
}

function savePersistentStore(): void {
  try {
    if (!STORE_FILE_PATH.startsWith(DATA_DIR + path.sep)) return;
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const payload = JSON.stringify({
      citizens: Array.from(citizenUsersStore.values()),
      googleUsers: Array.from(syncedGoogleUsersStore.values()),
      cases: Array.from(portalCaseStore.values()),
      portalCredentials: claimedPortalCredentials,
      databaseCredential: claimedDatabaseCredential,
    });
    fs.writeFileSync(STORE_FILE_PATH, payload, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal in read-only environments; in-memory state stays active
  }
}

loadPersistentStore();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientGeminiError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('500') ||
    lower.includes('internal') ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  );
}

function parseGeminiErrorDetails(error: unknown): {
  code?: number;
  status: string;
  message: string;
  isDailyQuota: boolean;
  retryDelayMs: number;
} {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  let parsedCode: number | undefined;
  let parsedStatus = '';
  let parsedMsg = raw;
  let retryDelayMs = 0;

  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const obj = JSON.parse(jsonMatch[0]) as {
        error?: {
          code?: number;
          message?: string;
          status?: string;
          details?: Array<{ retryDelay?: string; violations?: Array<{ quotaId?: string }> }>;
        };
        code?: number;
        message?: string;
        status?: string;
        details?: Array<{ retryDelay?: string; violations?: Array<{ quotaId?: string }> }>;
      };
      const inner = obj.error || obj;
      if (typeof inner.code === 'number') parsedCode = inner.code;
      if (typeof inner.status === 'string') parsedStatus = inner.status;
      if (typeof inner.message === 'string') parsedMsg = inner.message;
      const details = Array.isArray(inner.details) ? inner.details : [];
      for (const detail of details) {
        if (typeof detail?.retryDelay === 'string') {
          const secMatch = detail.retryDelay.match(/^(\d+(?:\.\d+)?)s$/i);
          if (secMatch) {
            retryDelayMs = Math.max(retryDelayMs, Math.ceil(Number(secMatch[1]) * 1000));
          }
        }
      }
    }
  } catch {
    // Keep raw string
  }

  const combined = `${parsedStatus} ${parsedMsg}`.toLowerCase();
  const isDailyQuota =
    combined.includes('perday') ||
    combined.includes('per day') ||
    combined.includes('free_tier_requests') ||
    combined.includes('exceeded your current quota') ||
    retryDelayMs > 120_000;

  return {
    code: parsedCode,
    status: parsedStatus,
    message: parsedMsg,
    isDailyQuota,
    retryDelayMs,
  };
}

function formatGeminiError(error: unknown): {
  statusCode: number;
  message: string;
  retryAfterSeconds: number;
  isDailyQuota: boolean;
} {
  const {
    code: parsedCode,
    status: parsedStatus,
    message: parsedMsg,
    isDailyQuota,
    retryDelayMs,
  } = parseGeminiErrorDetails(error);

  const combined = `${parsedStatus} ${parsedMsg}`.toLowerCase();
  const retryAfterSeconds = isDailyQuota
    ? 0
    : Math.min(Math.max(Math.ceil((retryDelayMs || 3000) / 1000), 2), 15);

  if (parsedCode === 503 || combined.includes('unavailable') || combined.includes('high demand')) {
    return {
      statusCode: 503,
      message:
        'The AI legal analysis service is temporarily busy due to high demand. Please click Retry or send your message again in a few seconds.',
      retryAfterSeconds,
      isDailyQuota: false,
    };
  }
  if (parsedCode === 429 || combined.includes('resource_exhausted') || combined.includes('quota')) {
    if (isDailyQuota) {
      return {
        statusCode: 429,
        message:
          'Gemini Free Tier daily quota has been reached for this API key. Please try again later or add a billing-enabled API key in Settings > Secrets to increase your quota.',
        retryAfterSeconds: 0,
        isDailyQuota: true,
      };
    }
    return {
      statusCode: 429,
      message:
        'AI request rate limit reached temporarily. Please wait a few seconds and try again.',
      retryAfterSeconds,
      isDailyQuota: false,
    };
  }
  if (
    parsedCode === 400 ||
    parsedCode === 401 ||
    parsedCode === 403 ||
    combined.includes('api_key_invalid') ||
    combined.includes('permission_denied') ||
    combined.includes('gemini_api_key')
  ) {
    return {
      statusCode: 500,
      message:
        'Gemini API key configuration issue. Please check GEMINI_API_KEY in Settings > Secrets.',
      retryAfterSeconds: 0,
      isDailyQuota: false,
    };
  }
  return {
    statusCode: 502,
    message: parsedMsg || 'AI service encountered a temporary error. Please try again.',
    retryAfterSeconds: 3,
    isDailyQuota: false,
  };
}

function buildFastModelConfig(
  model: string,
  baseConfig?: Parameters<GoogleGenAI['models']['generateContent']>[0]['config'],
  abortSignal?: AbortSignal
): Parameters<GoogleGenAI['models']['generateContent']>[0]['config'] {
  const thinkingLevel =
    model === 'gemini-3.5-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
  return {
    ...(baseConfig ?? {}),
    ...(abortSignal ? { abortSignal } : {}),
    thinkingConfig: {
      thinkingLevel,
    },
  };
}

function extractPartialJsonStringField(buffer: string, fieldName: string): string | null {
  const keyPattern = new RegExp(`"${fieldName}"\\s*:\\s*"`);
  const match = keyPattern.exec(buffer);
  if (!match) return null;

  let i = match.index + match[0].length;
  let out = '';

  while (i < buffer.length) {
    const ch = buffer[i];
    if (ch === '"') {
      return out;
    }
    if (ch === '\\') {
      if (i + 1 >= buffer.length) {
        return out;
      }
      const next = buffer[i + 1];
      if (next === '"' || next === '\\' || next === '/') {
        out += next;
        i += 2;
      } else if (next === 'n') {
        out += '\n';
        i += 2;
      } else if (next === 'r') {
        out += '\r';
        i += 2;
      } else if (next === 't') {
        out += '\t';
        i += 2;
      } else if (next === 'b') {
        out += '\b';
        i += 2;
      } else if (next === 'f') {
        out += '\f';
        i += 2;
      } else if (next === 'u') {
        if (i + 5 >= buffer.length) {
          return out;
        }
        const hex = buffer.slice(i + 2, i + 6);
        const code = Number.parseInt(hex, 16);
        if (!Number.isNaN(code)) {
          out += String.fromCharCode(code);
        }
        i += 6;
      } else {
        out += next;
        i += 2;
      }
      continue;
    }
    out += ch;
    i += 1;
  }

  return out;
}

function parseModelJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) return {};
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(withoutFences || '{}') as Record<string, unknown>;
}

const modelCooldownUntil = new Map<string, number>();

const AI_CACHE_TTL_MS = 5 * 60_000;
const aiResponseCache = new Map<string, { expiresAt: number; data: unknown }>();

function getCachedAiResponse<T>(cacheKey: string): T | null {
  const entry = aiResponseCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    aiResponseCache.delete(cacheKey);
    return null;
  }
  return entry.data as T;
}

function setCachedAiResponse(cacheKey: string, data: unknown) {
  if (aiResponseCache.size >= 100) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(cacheKey, {
    expiresAt: Date.now() + AI_CACHE_TTL_MS,
    data,
  });
}

function makeAiCacheKey(prefix: string, payload: unknown): string {
  return `${prefix}:${crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex')}`;
}

// Serialize and space upstream Gemini calls to avoid burst 429 rate-limit errors on Free Tier
let geminiQueueChain: Promise<void> = Promise.resolve();
let lastGeminiCallAt = 0;
const MIN_GEMINI_SPACING_MS = 1100;

function enqueueGeminiCall<T>(task: () => Promise<T>): Promise<T> {
  const run = async () => {
    const elapsed = Date.now() - lastGeminiCallAt;
    if (elapsed < MIN_GEMINI_SPACING_MS) {
      await sleep(MIN_GEMINI_SPACING_MS - elapsed);
    }
    lastGeminiCallAt = Date.now();
    return task();
  };

  const resultPromise = geminiQueueChain.then(run, run);
  geminiQueueChain = resultPromise.then(
    () => undefined,
    () => undefined
  );
  return resultPromise;
}

function recordModelCooldown(model: string, error: unknown) {
  const details = parseGeminiErrorDetails(error);
  const now = Date.now();
  if (details.isDailyQuota) {
    // Respect daily quota reset window (clamped between 30 minutes and 12 hours)
    const cooldownMs = Math.min(
      Math.max(details.retryDelayMs || 30 * 60_000, 30 * 60_000),
      12 * 60 * 60_000
    );
    modelCooldownUntil.set(model, now + cooldownMs);
  } else if (details.code === 503) {
    // Briefly prefer the alternate model for 20s if this model is under high load
    modelCooldownUntil.set(model, now + 20_000);
  }
}

function getOrderedModelsToTry(): string[] {
  const now = Date.now();
  const primaryBlocked = (modelCooldownUntil.get(MODEL_NAME) ?? 0) > now;
  const fallbackBlocked = (modelCooldownUntil.get(FALLBACK_MODEL_NAME) ?? 0) > now;

  if (primaryBlocked && !fallbackBlocked) {
    return [FALLBACK_MODEL_NAME, MODEL_NAME];
  }
  if (!primaryBlocked && fallbackBlocked) {
    return [MODEL_NAME, FALLBACK_MODEL_NAME];
  }
  if (primaryBlocked && fallbackBlocked) {
    const primaryWait = modelCooldownUntil.get(MODEL_NAME) ?? 0;
    const fallbackWait = modelCooldownUntil.get(FALLBACK_MODEL_NAME) ?? 0;
    return fallbackWait < primaryWait
      ? [FALLBACK_MODEL_NAME, MODEL_NAME]
      : [MODEL_NAME, FALLBACK_MODEL_NAME];
  }
  return [MODEL_NAME, FALLBACK_MODEL_NAME];
}

function computeTransientWaitMs(details: ReturnType<typeof parseGeminiErrorDetails>, attempt: number): number {
  if (details.retryDelayMs > 0 && details.retryDelayMs <= 10_000) {
    return details.retryDelayMs + 250;
  }
  const baseMs = Math.min(1200 * Math.pow(2, attempt), 4800);
  const jitterMs = Math.floor(Math.random() * 350);
  return baseMs + jitterMs;
}

const PER_ATTEMPT_TIMEOUT_MS = 12_000;

async function runWithTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task(controller.signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
) {
  const modelsToTry = getOrderedModelsToTry();
  let lastError: unknown;

  for (const model of modelsToTry) {
    const maxAttempts = model === MODEL_NAME ? 2 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const result = await enqueueGeminiCall(() =>
          runWithTimeout(
            (signal) =>
              ai.models.generateContent({
                ...params,
                model,
                config: buildFastModelConfig(model, params.config, signal),
              }),
            PER_ATTEMPT_TIMEOUT_MS,
            `Gemini ${model}`
          )
        );
        modelCooldownUntil.delete(model);
        return result;
      } catch (err) {
        lastError = err;
        const details = parseGeminiErrorDetails(err);
        if (details.code === 404) {
          break;
        }
        if (!isTransientGeminiError(err)) {
          throw err;
        }
        if (details.isDailyQuota) {
          recordModelCooldown(model, err);
          break;
        }
        if (attempt + 1 < maxAttempts) {
          await sleep(computeTransientWaitMs(details, attempt));
        } else if (details.code === 503) {
          recordModelCooldown(model, err);
        }
      }
    }
  }

  throw lastError;
}

async function generateContentStreamWithRetry(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContentStream']>[0], 'model'>
) {
  const modelsToTry = getOrderedModelsToTry();
  let lastError: unknown;

  for (const model of modelsToTry) {
    const maxAttempts = model === MODEL_NAME ? 2 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const stream = await enqueueGeminiCall(() =>
          runWithTimeout(
            (signal) =>
              ai.models.generateContentStream({
                ...params,
                model,
                config: buildFastModelConfig(model, params.config, signal),
              }),
            PER_ATTEMPT_TIMEOUT_MS,
            `Gemini stream ${model}`
          )
        );
        modelCooldownUntil.delete(model);
        return stream;
      } catch (err) {
        lastError = err;
        const details = parseGeminiErrorDetails(err);
        if (details.code === 404) {
          break;
        }
        if (!isTransientGeminiError(err)) {
          throw err;
        }
        if (details.isDailyQuota) {
          recordModelCooldown(model, err);
          break;
        }
        if (attempt + 1 < maxAttempts) {
          await sleep(computeTransientWaitMs(details, attempt));
        } else if (details.code === 503) {
          recordModelCooldown(model, err);
        }
      }
    }
  }

  throw lastError;
}

interface ChatInputMessage {
  role: 'user' | 'assistant';
  text: string;
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'case-assist-api' });
  });

  // Citizen Email/Password Registration & Sign-In (scrypt hashed, HMAC Bearer session)
  app.post('/api/auth/register', (req: Request, res: Response) => {
    const displayName = sanitizeString(req.body?.displayName, 100);
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const jurisdiction =
      sanitizeString(req.body?.jurisdiction, 80) ||
      'India (BNS / BNSS / IT Act / Consumer Protection)';

    if (displayName.length < 2) {
      res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }
    if (citizenUsersStore.has(email)) {
      res.status(409).json({
        error: 'An account with this email is already registered. Please switch to Sign In.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const uid = `cit_${crypto.randomBytes(8).toString('hex')}`;
    const account: RegisteredCitizenAccount = {
      uid,
      email,
      displayName,
      jurisdiction,
      credential: hashPassword(password),
      createdAtIso: nowIso,
      lastActiveIso: nowIso,
    };
    citizenUsersStore.set(email, account);
    savePersistentStore();

    const token = signCitizenToken(account);
    res.status(201).json({
      token,
      user: {
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        jurisdiction: account.jurisdiction,
      },
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Please enter your registered email and password.' });
      return;
    }

    const account = citizenUsersStore.get(email);
    if (!account || !verifyScryptPassword(password, account.credential)) {
      res.status(401).json({
        error: 'Invalid email or password. Check your registered credentials and try again.',
      });
      return;
    }

    account.lastActiveIso = new Date().toISOString();
    citizenUsersStore.set(email, account);
    savePersistentStore();

    const token = signCitizenToken(account);
    res.json({
      token,
      user: {
        uid: account.uid,
        email: account.email,
        displayName: account.displayName,
        jurisdiction: account.jurisdiction,
      },
    });
  });

  // Sync verified Firebase Auth user profile into server database index
  app.post('/api/auth/sync-profile', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Firebase authentication required.' });
      return;
    }
    const idToken = authHeader.slice(7).trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      res.status(401).json({ error: 'Invalid Firebase token.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const existing = syncedGoogleUsersStore.get(verified.uid);
    const isAdminEmail =
      Boolean(verified.emailVerified) &&
      (verified.email || '').toLowerCase() === ADMIN_EMAIL_LOWER;

    const requestedDisplayName = sanitizeString(req.body?.displayName, 100);
    const requestedJurisdiction = sanitizeString(req.body?.jurisdiction, 100);
    const requestedBarOrBadge = sanitizeString(req.body?.barOrBadgeId, 64);

    const record: SyncedGoogleUserRecord = {
      uid: verified.uid,
      email: verified.email || existing?.email || '',
      displayName:
        requestedDisplayName || verified.name || existing?.displayName || 'Citizen User',
      role: isAdminEmail ? 'admin' : existing?.role || 'citizen',
      jurisdiction:
        requestedJurisdiction ||
        existing?.jurisdiction ||
        'India (BNS / BNSS / IT Act)',
      barOrBadgeId: requestedBarOrBadge || existing?.barOrBadgeId || '',
      createdAtIso: existing?.createdAtIso || nowIso,
      lastActiveIso: nowIso,
    };

    syncedGoogleUsersStore.set(verified.uid, record);
    savePersistentStore();
    res.json({ ok: true, user: record });
  });

  // India State -> District -> Mandal -> Village Directory (District-scoped Advocates & Jurisdictional Police Station)
  app.get('/api/directory', (req: Request, res: Response) => {
    const state = sanitizeString(req.query.state, 80);
    const district = sanitizeString(req.query.district, 80);
    const mandal = sanitizeString(req.query.mandal, 80);
    const village = sanitizeString(req.query.village, 100);

    const assignedStation =
      state && district && mandal
        ? resolveJurisdictionalPoliceStation(state, district, mandal, village)
        : null;
    const lawyers = state && district ? getLawyersByDistrict(state, district) : [];
    const professionals = [...(assignedStation ? [assignedStation] : []), ...lawyers];

    res.json({
      states: INDIA_STATES_DATA.map((s) => ({
        code: s.code,
        name: s.name,
        languages: s.languages,
        districts: s.districts,
      })),
      assignedStation,
      lawyers,
      professionals,
    });
  });

  // Registered Citizen Complaints CRUD (strictly scoped to authenticated complainantId)
  app.post(
    '/api/citizen/complaints',
    requireCitizenAuth,
    (req: AuthenticatedCitizenRequest, res: Response) => {
      const citizen = req.citizenSession!;
      const title = sanitizeString(req.body?.title, 180);
      const summary = sanitizeString(req.body?.summary, 4000);
      const category = VALID_CATEGORIES.includes(req.body?.category)
        ? String(req.body.category)
        : 'Cyber Fraud';

      if (title.length < 3 || summary.length < 10) {
        res.status(400).json({
          error: 'Please provide a valid complaint title and detailed summary.',
        });
        return;
      }

      const id = `case_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const caseNumber = `CA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const nowIso = new Date().toISOString();
      const authority =
        req.body?.recommendedAuthority === 'police' ||
        req.body?.recommendedAuthority === 'lawyer' ||
        req.body?.recommendedAuthority === 'both'
          ? req.body.recommendedAuthority
          : 'both';
      const status = req.body?.aiTriaged ? 'AI Triaged' : 'Submitted';

      const state = sanitizeString(req.body?.state, 80);
      const district = sanitizeString(req.body?.district, 80);
      const mandal = sanitizeString(req.body?.mandal, 80);
      const village = sanitizeString(req.body?.village, 100);

      const dynStation =
        state && district && mandal
          ? resolveJurisdictionalPoliceStation(state, district, mandal, village)
          : null;
      const districtLawyers = state && district ? getLawyersByDistrict(state, district) : [];

      const rawPoliceId = sanitizeString(req.body?.assignedPoliceId, 128);
      const rawPoliceName = sanitizeString(req.body?.assignedPoliceName, 100);
      const policeProvided = Boolean(rawPoliceId || rawPoliceName);
      const assignedPoliceId = policeProvided ? rawPoliceId || dynStation?.id || '' : '';
      const assignedPoliceName = policeProvided ? rawPoliceName || dynStation?.name || '' : '';
      const assignedStationNumber = policeProvided
        ? sanitizeString(req.body?.assignedStationNumber, 64) || dynStation?.stationNumber || ''
        : '';

      const rawLawyerId = sanitizeString(req.body?.assignedLawyerId, 128);
      const rawLawyerName = sanitizeString(req.body?.assignedLawyerName, 100);
      const matchedDistLawyer =
        rawLawyerId || rawLawyerName
          ? districtLawyers.find((l) => l.id === rawLawyerId || l.name === rawLawyerName) || null
          : null;
      const assignedLawyerId = rawLawyerId || matchedDistLawyer?.id || '';
      const assignedLawyerName = rawLawyerName || matchedDistLawyer?.name || '';

      const policeMeta = policeProvided
        ? dynStation && (!rawPoliceId || rawPoliceId === dynStation.id)
          ? dynStation
          : resolveRosterContact(assignedPoliceId || assignedPoliceName, 'police')
        : null;
      const lawyerMeta =
        assignedLawyerId || assignedLawyerName
          ? matchedDistLawyer || resolveRosterContact(assignedLawyerId || assignedLawyerName, 'lawyer')
          : null;

      const rawRelation = sanitizeString(req.body?.complaintRelation, 40);
      const complaintRelation: 'Self' | 'Family Member' | 'Friend' | 'Other' =
        rawRelation === 'Family Member' || rawRelation === 'Friend' || rawRelation === 'Other'
          ? rawRelation
          : 'Self';
      const relatedPersonName = sanitizeString(req.body?.relatedPersonName, 100);
      const citizenPhone = sanitizeString(req.body?.citizenPhone, 32);
      const citizenAddress = sanitizeString(req.body?.citizenAddress, 300);

      const dispatchTargets: string[] = [];
      if (assignedPoliceName) {
        dispatchTargets.push(
          `Police: ${assignedPoliceName}${assignedStationNumber ? ` [${assignedStationNumber}]` : ''}`
        );
      }
      if (assignedLawyerName) dispatchTargets.push(`Counsel: ${assignedLawyerName}`);
      const initialNote =
        dispatchTargets.length > 0
          ? `Complaint raised and dispatched to ${dispatchTargets.join(' & ')}.`
          : 'Complaint submitted (Police & Advocate slots unlocked until citizen confirms assignment).';

      const locationFromHierarchy = [village, mandal, district, state].filter(Boolean).join(', ');

      const record: PortalCaseRecord = {
        id,
        caseNumber,
        complainantId: citizen.uid,
        complainantName: citizen.displayName,
        complaintRelation,
        relatedPersonName,
        citizenPhone,
        citizenAddress,
        title,
        category,
        jurisdiction: sanitizeString(req.body?.jurisdiction, 80) || citizen.jurisdiction,
        state,
        district,
        mandal,
        village,
        incidentDate: sanitizeString(req.body?.incidentDate, 32) || 'To be confirmed',
        location:
          sanitizeString(req.body?.location, 160) || locationFromHierarchy || 'To be confirmed',
        summary,
        formalDraft: sanitizeString(req.body?.formalDraft, 8000),
        urgency: ['Low', 'Standard', 'High', 'Emergency'].includes(req.body?.urgency)
          ? String(req.body.urgency)
          : 'Standard',
        status,
        recommendedAuthority: authority,
        legalSections: Array.isArray(req.body?.legalSections)
          ? req.body.legalSections.slice(0, 10).map((s: unknown) => sanitizeString(s, 300)).filter(Boolean)
          : [],
        evidenceChecklist: Array.isArray(req.body?.evidenceChecklist)
          ? req.body.evidenceChecklist.slice(0, 12).map((s: unknown) => sanitizeString(s, 300)).filter(Boolean)
          : [],
        assignedLawyerId,
        assignedLawyerName,
        assignedLawyerBarId:
          assignedLawyerId || assignedLawyerName
            ? sanitizeString(req.body?.assignedLawyerBarId, 64) || lawyerMeta?.badgeOrBarId || ''
            : '',
        assignedLawyerPhone:
          assignedLawyerId || assignedLawyerName
            ? sanitizeString(req.body?.assignedLawyerPhone, 48) || lawyerMeta?.phone || ''
            : '',
        assignedLawyerEmail:
          assignedLawyerId || assignedLawyerName
            ? sanitizeString(req.body?.assignedLawyerEmail, 120) || lawyerMeta?.email || ''
            : '',
        assignedLawyerChamber:
          assignedLawyerId || assignedLawyerName
            ? sanitizeString(req.body?.assignedLawyerChamber, 160) || lawyerMeta?.officeLocation || ''
            : '',
        assignedPoliceId,
        assignedPoliceName,
        assignedPoliceBadge: policeProvided
          ? sanitizeString(req.body?.assignedPoliceBadge, 64) || policeMeta?.badgeOrBarId || ''
          : '',
        assignedPolicePhone: policeProvided
          ? sanitizeString(req.body?.assignedPolicePhone, 48) || policeMeta?.phone || ''
          : '',
        assignedPoliceEmail: policeProvided
          ? sanitizeString(req.body?.assignedPoliceEmail, 120) || policeMeta?.email || ''
          : '',
        assignedPoliceStation: policeProvided
          ? sanitizeString(req.body?.assignedPoliceStation, 160) || policeMeta?.officeLocation || ''
          : '',
        assignedStationNumber: policeProvided
          ? assignedStationNumber ||
            (policeMeta && 'stationNumber' in policeMeta ? policeMeta.stationNumber : '') ||
            ''
          : '',
        policeStationRef: '',
        officialNote: '',
        withdrawalStatus: 'none',
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        evidenceItems: [],
        messages: [],
        timeline: [
          {
            id: `evt_${Date.now()}`,
            actorName: citizen.displayName,
            actorRole: 'citizen',
            status,
            note: initialNote,
            createdAtIso: nowIso,
          },
        ],
      };

      portalCaseStore.set(id, record);
      savePersistentStore();
      res.status(201).json({ complaint: serializeCaseForClient(record) });
    }
  );

  app.get(
    '/api/citizen/complaints',
    requireCitizenAuth,
    (req: AuthenticatedCitizenRequest, res: Response) => {
      const uid = req.citizenSession!.uid;
      const items = Array.from(portalCaseStore.values())
        .filter((c) => c.complainantId === uid)
        .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
        .map(serializeCaseForClient);
      res.json({ complaints: items });
    }
  );

  app.get(
    '/api/citizen/complaints/:id',
    requireCitizenAuth,
    (req: AuthenticatedCitizenRequest, res: Response) => {
      const uid = req.citizenSession!.uid;
      const id = sanitizeString(req.params.id, 128);
      const record = portalCaseStore.get(id);
      if (!record || record.complainantId !== uid) {
        res.status(404).json({ error: 'Complaint not found.' });
        return;
      }
      res.json({ complaint: serializeCaseForClient(record) });
    }
  );

  app.post(
    '/api/citizen/complaints/:id/message',
    requireCitizenAuth,
    (req: AuthenticatedCitizenRequest, res: Response) => {
      const citizen = req.citizenSession!;
      const id = sanitizeString(req.params.id, 128);
      const record = portalCaseStore.get(id);
      if (!record || record.complainantId !== citizen.uid) {
        res.status(404).json({ error: 'Complaint not found.' });
        return;
      }
      const body = sanitizeString(req.body?.body, 2500);
      if (!body) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const msg: PortalMessage = {
        id: `msg_${Date.now()}`,
        senderName: citizen.displayName,
        senderRole: 'citizen',
        body,
        createdAtIso: nowIso,
      };
      record.messages.push(msg);
      record.updatedAtIso = nowIso;
      portalCaseStore.set(id, record);
      savePersistentStore();
      res.json({ message: msg, complaint: serializeCaseForClient(record) });
    }
  );

  app.post(
    '/api/citizen/complaints/:id/withdraw',
    requireCitizenAuth,
    (req: AuthenticatedCitizenRequest, res: Response) => {
      const citizen = req.citizenSession!;
      const id = sanitizeString(req.params.id, 128);
      const record = portalCaseStore.get(id);
      if (!record || record.complainantId !== citizen.uid) {
        res.status(404).json({ error: 'Complaint not found.' });
        return;
      }

      if (
        record.status === 'Resolved' ||
        record.status === 'Closed' ||
        record.status === 'Withdrawn'
      ) {
        res.status(409).json({
          error: 'This case is already closed or withdrawn and cannot be modified.',
        });
        return;
      }

      if (record.status === 'Withdrawal Requested' || record.withdrawalStatus === 'pending') {
        res.status(409).json({
          error: 'A case withdrawal request is already pending police verification.',
        });
        return;
      }

      const reasonCategory = sanitizeString(req.body?.reasonCategory, 80);
      const reasonText = sanitizeString(req.body?.reasonText, 500);

      if (
        !VALID_WITHDRAWAL_REASONS.includes(
          reasonCategory as (typeof VALID_WITHDRAWAL_REASONS)[number]
        )
      ) {
        res.status(400).json({ error: 'Please select a valid withdrawal reason.' });
        return;
      }

      if (reasonCategory === 'Other' && reasonText.length < 5) {
        res.status(400).json({
          error: 'Please write your reason in the text box (minimum 5 characters) when selecting Other.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      record.status = 'Withdrawal Requested';
      record.withdrawalStatus = 'pending';
      record.withdrawalReasonCategory = reasonCategory;
      record.withdrawalReasonText = reasonText;
      record.withdrawalRequestedAtIso = nowIso;
      record.withdrawalReviewedBy = '';
      record.withdrawalReviewNote = '';
      record.withdrawalReviewedAtIso = '';
      record.updatedAtIso = nowIso;

      const reasonDetail = reasonText
        ? `${reasonCategory} — ${reasonText}`
        : reasonCategory;
      record.timeline.push({
        id: `evt_${Date.now()}`,
        actorName: citizen.displayName,
        actorRole: 'citizen',
        status: 'Withdrawal Requested',
        note: `Citizen requested case withdrawal (${reasonDetail}). Awaiting Police verification and approval.`,
        createdAtIso: nowIso,
      });

      portalCaseStore.set(id, record);
      savePersistentStore();
      res.json({ complaint: serializeCaseForClient(record) });
    }
  );

  app.post(
    '/api/citizen/complaints/:id/connect',
    requireCitizenAuth,
    (req: AuthenticatedCitizenRequest, res: Response) => {
      const citizen = req.citizenSession!;
      const id = sanitizeString(req.params.id, 128);
      const record = portalCaseStore.get(id);
      if (!record || record.complainantId !== citizen.uid) {
        res.status(404).json({ error: 'Complaint not found.' });
        return;
      }

      const state = sanitizeString(req.body?.state, 80);
      const district = sanitizeString(req.body?.district, 80);
      const mandal = sanitizeString(req.body?.mandal, 80);
      const village = sanitizeString(req.body?.village, 100);
      const profId = sanitizeString(req.body?.professionalId, 128);
      const roleTypeReq = req.body?.roleType === 'police' ? 'police' : req.body?.roleType === 'lawyer' ? 'lawyer' : null;

      let resolvedProf: {
        id: string;
        name: string;
        roleType: 'lawyer' | 'police';
        title: string;
        badgeOrBarId?: string;
        phone?: string;
        email?: string;
        officeLocation?: string;
        stationNumber?: string;
      } | null = null;

      if (roleTypeReq === 'police' && state && district && mandal) {
        const station = resolveJurisdictionalPoliceStation(state, district, mandal, village);
        if (station) {
          resolvedProf = station;
        }
      }

      if (!resolvedProf && profId) {
        const dyn = resolveDynamicIndiaOfficialById(profId);
        if (dyn) {
          resolvedProf = dyn;
        } else if (roleTypeReq === 'lawyer' && state && district) {
          resolvedProf =
            getLawyersByDistrict(state, district).find((l) => l.id === profId) || null;
        }
      }

      if (!resolvedProf && profId) {
        resolvedProf = VERIFIED_DIRECTORY_ROSTER.find((p) => p.id === profId) || null;
      }

      if (record.status === 'Resolved' || record.status === 'Closed') {
        res.status(409).json({
          error: 'This case is resolved. Assignments cannot be modified while closed.',
        });
        return;
      }

      if (!resolvedProf) {
        res.status(400).json({ error: 'Selected jurisdiction station or district advocate not found.' });
        return;
      }

      const alreadyHasPolice = Boolean(
        record.assignedPoliceId ||
          (record.assignedPoliceName &&
            !record.assignedPoliceName.toLowerCase().includes('queue') &&
            !record.assignedPoliceName.toLowerCase().includes('unassigned'))
      );
      const alreadyHasLawyer = Boolean(
        record.assignedLawyerId ||
          (record.assignedLawyerName &&
            !record.assignedLawyerName.toLowerCase().includes('queue') &&
            !record.assignedLawyerName.toLowerCase().includes('unassigned'))
      );
      if (resolvedProf.roleType === 'police' && alreadyHasPolice) {
        res.status(409).json({
          error:
            'Police Station can only be selected and connected once per complaint and is now locked.',
        });
        return;
      }
      if (resolvedProf.roleType === 'lawyer' && alreadyHasLawyer) {
        res.status(409).json({
          error:
            'District Advocate can only be selected and connected once per complaint and is now locked.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      if (state) record.state = state;
      if (district) record.district = district;
      if (mandal) record.mandal = mandal;
      if (village) record.village = village;
      if (state && district) {
        const hierarchyLoc = [village, mandal, district, state].filter(Boolean).join(', ');
        if (hierarchyLoc && (!record.location || record.location === 'To be confirmed')) {
          record.location = hierarchyLoc;
        }
      }

      if (resolvedProf.roleType === 'lawyer') {
        record.assignedLawyerId = resolvedProf.id;
        record.assignedLawyerName = resolvedProf.name;
        record.assignedLawyerBarId = resolvedProf.badgeOrBarId;
        record.assignedLawyerPhone = resolvedProf.phone;
        record.assignedLawyerEmail = resolvedProf.email;
        record.assignedLawyerChamber = resolvedProf.officeLocation;
        if (record.recommendedAuthority === 'police' || record.assignedPoliceId) {
          record.recommendedAuthority = 'both';
        }
      } else {
        record.assignedPoliceId = resolvedProf.id;
        record.assignedPoliceName = resolvedProf.name;
        record.assignedPoliceBadge = resolvedProf.badgeOrBarId;
        record.assignedPolicePhone = resolvedProf.phone;
        record.assignedPoliceEmail = resolvedProf.email;
        record.assignedPoliceStation = resolvedProf.officeLocation;
        if (resolvedProf.stationNumber) {
          record.assignedStationNumber = resolvedProf.stationNumber;
        }
        if (record.recommendedAuthority === 'lawyer' || record.assignedLawyerId) {
          record.recommendedAuthority = 'both';
        }
      }
      record.updatedAtIso = nowIso;
      record.timeline.push({
        id: `evt_${Date.now()}`,
        actorName: citizen.displayName,
        actorRole: 'citizen',
        status: record.status,
        note: `Assigned ${resolvedProf.name}${
          resolvedProf.stationNumber ? ` [Station ${resolvedProf.stationNumber}]` : ''
        } (${resolvedProf.title}).`,
        createdAtIso: nowIso,
      });
      portalCaseStore.set(id, record);
      savePersistentStore();
      res.json({ complaint: serializeCaseForClient(record) });
    }
  );

  // Portal status (reports whether Police/Lawyer passwords are configured)
  app.get('/api/portal/status', (_req: Request, res: Response) => {
    res.json({
      policeConfigured: isPortalConfigured('police'),
      lawyerConfigured: isPortalConfigured('lawyer'),
      usernames: PORTAL_USERNAMES,
    });
  });

  // First-run portal password claim (only allowed when env var is unset and not yet claimed)
  app.post('/api/portal/setup', (req: Request, res: Response) => {
    const role = req.body?.role === 'police' ? 'police' : req.body?.role === 'lawyer' ? 'lawyer' : null;
    const username = sanitizeString(req.body?.username, 64);
    const password = sanitizeString(req.body?.password, 128);

    if (!role) {
      res.status(400).json({ error: 'Invalid portal role.' });
      return;
    }
    if (username !== PORTAL_USERNAMES[role]) {
      res.status(400).json({
        error: `Username for ${role} portal must be "${PORTAL_USERNAMES[role]}".`,
      });
      return;
    }
    if (isPortalConfigured(role)) {
      res.status(409).json({
        error: 'Portal access password is already configured. Please sign in instead.',
      });
      return;
    }
    if (password.length < 4) {
      res.status(400).json({ error: 'Password must be at least 4 characters long.' });
      return;
    }

    claimedPortalCredentials[role] = hashPassword(password);
    savePersistentStore();
    const token = signPortalToken(role, username);
    res.json({
      token,
      role,
      username,
      displayName: role === 'police' ? 'Police Command Desk (100)' : 'Advocate Legal Counsel',
    });
  });

  // Portal credential login (Police username '100', Lawyer username 'advocate')
  app.post('/api/portal/login', (req: Request, res: Response) => {
    const role = req.body?.role === 'police' ? 'police' : req.body?.role === 'lawyer' ? 'lawyer' : null;
    const username = sanitizeString(req.body?.username, 64);
    const password = sanitizeString(req.body?.password, 128);

    if (!role) {
      res.status(400).json({ error: 'Invalid portal role.' });
      return;
    }
    if (!isPortalConfigured(role)) {
      res.status(409).json({ error: 'Portal password has not been claimed yet.' });
      return;
    }
    if (username !== PORTAL_USERNAMES[role] || !verifyPortalPassword(role, password)) {
      res.status(401).json({ error: 'Invalid username or password for this portal.' });
      return;
    }

    const token = signPortalToken(role, username);
    res.json({
      token,
      role,
      username,
      displayName: role === 'police' ? 'Police Command Desk (100)' : 'Advocate Legal Counsel',
    });
  });

  // Hidden Database Access Portal & User/Case Database Endpoints
  async function requireDatabaseAdminAuth(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Database administrator authentication required.' });
      return;
    }
    const token = authHeader.slice(7).trim();

    const dbSession = verifyDatabaseToken(token);
    if (dbSession) {
      next();
      return;
    }

    const firebaseUser = await verifyFirebaseIdToken(token);
    if (
      firebaseUser &&
      firebaseUser.emailVerified &&
      (firebaseUser.email || '').toLowerCase() === ADMIN_EMAIL_LOWER
    ) {
      next();
      return;
    }

    res.status(403).json({
      error: 'Database access restricted to verified Database Administrator credentials.',
    });
  }

  app.get('/api/database/status', (_req: Request, res: Response) => {
    res.json({
      configured: isDatabasePortalConfigured(),
      username: DATABASE_USERNAME,
    });
  });

  app.post('/api/database/setup', (req: Request, res: Response) => {
    const username = sanitizeString(req.body?.username, 64);
    const password = sanitizeString(req.body?.password, 128);

    if (username !== DATABASE_USERNAME) {
      res.status(400).json({
        error: `Username for Database Access must be "${DATABASE_USERNAME}".`,
      });
      return;
    }
    if (isDatabasePortalConfigured()) {
      res.status(409).json({
        error: 'Database administrator password is already configured. Please sign in instead.',
      });
      return;
    }
    if (password.length < 4) {
      res.status(400).json({ error: 'Password must be at least 4 characters long.' });
      return;
    }

    claimedDatabaseCredential = hashPassword(password);
    savePersistentStore();
    const token = signDatabaseToken(username);
    res.json({
      token,
      username,
      displayName: 'Database Administrator',
      authMethod: 'portal',
    });
  });

  app.post('/api/database/login', (req: Request, res: Response) => {
    const username = sanitizeString(req.body?.username, 64);
    const password = sanitizeString(req.body?.password, 128);

    if (!isDatabasePortalConfigured()) {
      res.status(409).json({ error: 'Database password has not been claimed yet.' });
      return;
    }
    if (username !== DATABASE_USERNAME || !verifyDatabasePassword(password)) {
      res.status(401).json({ error: 'Invalid database administrator credentials.' });
      return;
    }

    const token = signDatabaseToken(username);
    res.json({
      token,
      username,
      displayName: 'Database Administrator',
      authMethod: 'portal',
    });
  });

  app.get(
    '/api/database/overview',
    (req: Request, res: Response, next: NextFunction) => {
      void requireDatabaseAdminAuth(req, res, next);
    },
    (_req: Request, res: Response) => {
      const casesList = Array.from(portalCaseStore.values())
        .map(serializeCaseForClient)
        .sort((a, b) => (b.updatedAtIso || '').localeCompare(a.updatedAtIso || ''));

      const caseCountByUid = new Map<string, number>();
      for (const c of portalCaseStore.values()) {
        if (c.complainantId) {
          caseCountByUid.set(c.complainantId, (caseCountByUid.get(c.complainantId) || 0) + 1);
        }
      }

      const registeredUsers = Array.from(citizenUsersStore.values()).map((u) => ({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        role: 'citizen' as const,
        jurisdiction: u.jurisdiction,
        barOrBadgeId: '',
        authProvider: 'email' as const,
        source: 'server_db' as const,
        casesCount: caseCountByUid.get(u.uid) || 0,
        createdAtIso: u.createdAtIso,
        lastActiveIso: u.lastActiveIso || u.createdAtIso,
      }));

      const googleUsers = Array.from(syncedGoogleUsersStore.values()).map((u) => ({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        role: u.role,
        jurisdiction: u.jurisdiction,
        barOrBadgeId: u.barOrBadgeId || '',
        authProvider: 'google' as const,
        source: 'synced' as const,
        casesCount: caseCountByUid.get(u.uid) || 0,
        createdAtIso: u.createdAtIso,
        lastActiveIso: u.lastActiveIso || u.createdAtIso,
      }));

      const users = [...googleUsers, ...registeredUsers].sort((a, b) =>
        (b.lastActiveIso || '').localeCompare(a.lastActiveIso || '')
      );

      const resolvedCases = casesList.filter(
        (c) => c.status === 'Resolved' || c.status === 'Closed'
      ).length;
      const withdrawnCases = casesList.filter(
        (c) => c.status === 'Withdrawn'
      ).length;
      const totalEvidenceFiles = casesList.reduce(
        (sum, c) => sum + (c.evidenceItems?.length || 0),
        0
      );

      res.json({
        users,
        cases: casesList,
        stats: {
          totalUsers: users.length,
          registeredUsers: registeredUsers.length,
          googleUsers: googleUsers.length,
          totalCases: casesList.length,
          openCases: casesList.length - resolvedCases - withdrawnCases,
          resolvedCases,
          withdrawnCases,
          totalEvidenceFiles,
        },
      });
    }
  );

  app.patch(
    '/api/database/users/:uid',
    (req: Request, res: Response, next: NextFunction) => {
      void requireDatabaseAdminAuth(req, res, next);
    },
    (req: Request, res: Response) => {
      const uid = sanitizeString(req.params.uid, 128);
      const displayName = sanitizeString(req.body?.displayName, 100);
      const jurisdiction = sanitizeString(req.body?.jurisdiction, 100);

      for (const [emailKey, acct] of citizenUsersStore.entries()) {
        if (acct.uid === uid) {
          if (displayName) acct.displayName = displayName;
          if (jurisdiction) acct.jurisdiction = jurisdiction;
          acct.lastActiveIso = new Date().toISOString();
          citizenUsersStore.set(emailKey, acct);
          savePersistentStore();
          res.json({ ok: true, uid });
          return;
        }
      }

      const gUser = syncedGoogleUsersStore.get(uid);
      if (gUser) {
        if (displayName) gUser.displayName = displayName;
        if (jurisdiction) gUser.jurisdiction = jurisdiction;
        gUser.lastActiveIso = new Date().toISOString();
        syncedGoogleUsersStore.set(uid, gUser);
        savePersistentStore();
        res.json({ ok: true, uid });
        return;
      }

      res.status(404).json({ error: 'User record not found in server database.' });
    }
  );

  app.delete(
    '/api/database/users/:uid',
    (req: Request, res: Response, next: NextFunction) => {
      void requireDatabaseAdminAuth(req, res, next);
    },
    (req: Request, res: Response) => {
      const uid = sanitizeString(req.params.uid, 128);

      for (const [emailKey, acct] of citizenUsersStore.entries()) {
        if (acct.uid === uid) {
          citizenUsersStore.delete(emailKey);
          savePersistentStore();
          res.json({ ok: true, deletedUid: uid });
          return;
        }
      }

      const gUser = syncedGoogleUsersStore.get(uid);
      if (gUser) {
        if ((gUser.email || '').toLowerCase() === ADMIN_EMAIL_LOWER) {
          res.status(400).json({ error: 'Cannot delete the primary administrator account.' });
          return;
        }
        syncedGoogleUsersStore.delete(uid);
        savePersistentStore();
        res.json({ ok: true, deletedUid: uid });
        return;
      }

      res.status(404).json({ error: 'User record not found in server database.' });
    }
  );

  // Sync newly raised complaint into portal dispatch mirror (called when citizen files a case)
  app.post('/api/portal/dispatch', async (req: Request, res: Response) => {
    const id = sanitizeString(req.body?.id, 128);
    const caseNumber = sanitizeString(req.body?.caseNumber, 32);
    const title = sanitizeString(req.body?.title, 180);
    const summary = sanitizeString(req.body?.summary, 4000);
    if (!id || !caseNumber || !title || !summary) {
      res.status(400).json({ error: 'Missing required complaint dispatch fields.' });
      return;
    }

    let verifiedUid = '';
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const cit = verifyCitizenToken(token);
      if (cit) {
        verifiedUid = cit.uid;
      } else {
        const fb = await verifyFirebaseIdToken(token);
        if (fb) verifiedUid = fb.uid;
      }
    }

    const authority =
      req.body?.recommendedAuthority === 'police' ||
      req.body?.recommendedAuthority === 'lawyer' ||
      req.body?.recommendedAuthority === 'both'
        ? req.body.recommendedAuthority
        : 'both';

    const existing = portalCaseStore.get(id);
    if (existing) {
      let authorizedOwner = Boolean(verifiedUid && existing.complainantId === verifiedUid);
      if (!authorizedOwner && verifiedUid && authHeader.startsWith('Bearer ')) {
        const hasAccess = await verifyFirestoreComplaintAccess(id, authHeader.slice(7).trim());
        if (hasAccess) {
          existing.complainantId = verifiedUid;
          authorizedOwner = true;
        }
      }
      if (authorizedOwner && req.body?.syncAssignments) {
        const nextState = sanitizeString(req.body?.state, 80);
        const nextDistrict = sanitizeString(req.body?.district, 80);
        const nextMandal = sanitizeString(req.body?.mandal, 80);
        const nextVillage = sanitizeString(req.body?.village, 100);
        if (nextState) existing.state = nextState;
        if (nextDistrict) existing.district = nextDistrict;
        if (nextMandal) existing.mandal = nextMandal;
        if (nextVillage) existing.village = nextVillage;
        if (req.body?.location) {
          existing.location = sanitizeString(req.body.location, 160) || existing.location;
        }
        if (req.body?.recommendedAuthority) {
          existing.recommendedAuthority = authority;
        }
        const hasExistingLawyer = Boolean(
          existing.assignedLawyerId ||
            (existing.assignedLawyerName &&
              !existing.assignedLawyerName.toLowerCase().includes('queue') &&
              !existing.assignedLawyerName.toLowerCase().includes('unassigned'))
        );
        const hasExistingPolice = Boolean(
          existing.assignedPoliceId ||
            (existing.assignedPoliceName &&
              !existing.assignedPoliceName.toLowerCase().includes('queue') &&
              !existing.assignedPoliceName.toLowerCase().includes('unassigned'))
        );

        if (!hasExistingLawyer) {
          if (req.body?.assignedLawyerId !== undefined) {
            existing.assignedLawyerId = sanitizeString(req.body.assignedLawyerId, 128);
          }
          if (req.body?.assignedLawyerName) {
            existing.assignedLawyerName = sanitizeString(req.body.assignedLawyerName, 100);
          }
          if (req.body?.assignedLawyerBarId) {
            existing.assignedLawyerBarId = sanitizeString(req.body.assignedLawyerBarId, 64);
          }
          if (req.body?.assignedLawyerPhone) {
            existing.assignedLawyerPhone = sanitizeString(req.body.assignedLawyerPhone, 48);
          }
          if (req.body?.assignedLawyerEmail) {
            existing.assignedLawyerEmail = sanitizeString(req.body.assignedLawyerEmail, 120);
          }
          if (req.body?.assignedLawyerChamber) {
            existing.assignedLawyerChamber = sanitizeString(req.body.assignedLawyerChamber, 160);
          }
        }
        if (!hasExistingPolice) {
          if (req.body?.assignedPoliceId !== undefined) {
            existing.assignedPoliceId = sanitizeString(req.body.assignedPoliceId, 128);
          }
          if (req.body?.assignedPoliceName) {
            existing.assignedPoliceName = sanitizeString(req.body.assignedPoliceName, 100);
          }
          if (req.body?.assignedPoliceBadge) {
            existing.assignedPoliceBadge = sanitizeString(req.body.assignedPoliceBadge, 64);
          }
          if (req.body?.assignedPolicePhone) {
            existing.assignedPolicePhone = sanitizeString(req.body.assignedPolicePhone, 48);
          }
          if (req.body?.assignedPoliceEmail) {
            existing.assignedPoliceEmail = sanitizeString(req.body.assignedPoliceEmail, 120);
          }
          if (req.body?.assignedPoliceStation) {
            existing.assignedPoliceStation = sanitizeString(req.body.assignedPoliceStation, 160);
          }
          if (req.body?.assignedStationNumber) {
            existing.assignedStationNumber = sanitizeString(req.body.assignedStationNumber, 64);
          }
        }
        const relPatch = sanitizeString(req.body?.complaintRelation, 40);
        if (
          relPatch === 'Self' ||
          relPatch === 'Family Member' ||
          relPatch === 'Friend' ||
          relPatch === 'Other'
        ) {
          existing.complaintRelation = relPatch;
        }
        if (req.body?.relatedPersonName !== undefined) {
          existing.relatedPersonName = sanitizeString(req.body.relatedPersonName, 100);
        }
        if (req.body?.citizenPhone !== undefined) {
          existing.citizenPhone = sanitizeString(req.body.citizenPhone, 32);
        }
        if (req.body?.citizenAddress !== undefined) {
          existing.citizenAddress = sanitizeString(req.body.citizenAddress, 300);
        }
        existing.updatedAtIso = new Date().toISOString();
      }
      if (authorizedOwner && req.body?.syncWithdrawal) {
        const isTerminal =
          existing.status === 'Resolved' ||
          existing.status === 'Closed' ||
          existing.status === 'Withdrawn';
        const reasonCategory = sanitizeString(req.body?.withdrawalReasonCategory, 80);
        const reasonText = sanitizeString(req.body?.withdrawalReasonText, 500);
        if (
          !isTerminal &&
          VALID_WITHDRAWAL_REASONS.includes(
            reasonCategory as (typeof VALID_WITHDRAWAL_REASONS)[number]
          ) &&
          (reasonCategory !== 'Other' || reasonText.length >= 5)
        ) {
          const nowIso = new Date().toISOString();
          existing.status = 'Withdrawal Requested';
          existing.withdrawalStatus = 'pending';
          existing.withdrawalReasonCategory = reasonCategory;
          existing.withdrawalReasonText = reasonText;
          existing.withdrawalRequestedAtIso =
            sanitizeString(req.body?.withdrawalRequestedAtIso, 64) || nowIso;
          existing.withdrawalReviewedBy = '';
          existing.withdrawalReviewNote = '';
          existing.withdrawalReviewedAtIso = '';
          existing.updatedAtIso = nowIso;
          const reasonDetail = reasonText
            ? `${reasonCategory} — ${reasonText}`
            : reasonCategory;
          existing.timeline.push({
            id: `evt_${Date.now()}`,
            actorName:
              sanitizeString(req.body?.complainantName, 100) ||
              existing.complainantName ||
              'Citizen',
            actorRole: 'citizen',
            status: 'Withdrawal Requested',
            note: `Citizen requested case withdrawal (${reasonDetail}). Awaiting Police verification and approval.`,
            createdAtIso: nowIso,
          });
        }
      }
      portalCaseStore.set(id, existing);
      savePersistentStore();
      res.json({ ok: true, id, existing: true });
      return;
    }

    const state = sanitizeString(req.body?.state, 80);
    const district = sanitizeString(req.body?.district, 80);
    const mandal = sanitizeString(req.body?.mandal, 80);
    const village = sanitizeString(req.body?.village, 100);
    const dynStation =
      state && district && mandal
        ? resolveJurisdictionalPoliceStation(state, district, mandal, village)
        : null;

    const assignedLawyerId = sanitizeString(req.body?.assignedLawyerId, 128);
    const assignedLawyerName = sanitizeString(req.body?.assignedLawyerName, 100);
    const assignedPoliceId = sanitizeString(req.body?.assignedPoliceId, 128);
    const assignedPoliceName = sanitizeString(req.body?.assignedPoliceName, 100);
    const lawyerProvided = Boolean(assignedLawyerId || assignedLawyerName);
    const policeProvided = Boolean(assignedPoliceId || assignedPoliceName);
    const lawyerMeta = lawyerProvided
      ? resolveRosterContact(assignedLawyerId || assignedLawyerName, 'lawyer')
      : null;
    const policeMeta = policeProvided
      ? dynStation && assignedPoliceId === dynStation.id
        ? dynStation
        : resolveRosterContact(assignedPoliceId || assignedPoliceName, 'police')
      : null;

    const rawRel = sanitizeString(req.body?.complaintRelation, 40);
    const complaintRelation: 'Self' | 'Family Member' | 'Friend' | 'Other' =
      rawRel === 'Family Member' || rawRel === 'Friend' || rawRel === 'Other' ? rawRel : 'Self';

    const nowIso = new Date().toISOString();
    const record: PortalCaseRecord = {
      id,
      caseNumber,
      complainantId: verifiedUid || undefined,
      complainantName: sanitizeString(req.body?.complainantName, 100) || 'Citizen',
      complaintRelation,
      relatedPersonName: sanitizeString(req.body?.relatedPersonName, 100),
      citizenPhone: sanitizeString(req.body?.citizenPhone, 32),
      citizenAddress: sanitizeString(req.body?.citizenAddress, 300),
      title,
      category: sanitizeString(req.body?.category, 80) || 'Cyber Fraud',
      jurisdiction: sanitizeString(req.body?.jurisdiction, 80) || 'India',
      state,
      district,
      mandal,
      village,
      incidentDate: sanitizeString(req.body?.incidentDate, 32) || 'To be confirmed',
      location: sanitizeString(req.body?.location, 160) || 'To be confirmed',
      summary,
      formalDraft: sanitizeString(req.body?.formalDraft, 8000),
      urgency: sanitizeString(req.body?.urgency, 24) || 'Standard',
      status: sanitizeString(req.body?.status, 40) || 'AI Triaged',
      recommendedAuthority: authority,
      legalSections: Array.isArray(req.body?.legalSections)
        ? req.body.legalSections.slice(0, 10).map((s: unknown) => sanitizeString(s, 300)).filter(Boolean)
        : [],
      evidenceChecklist: Array.isArray(req.body?.evidenceChecklist)
        ? req.body.evidenceChecklist.slice(0, 12).map((s: unknown) => sanitizeString(s, 300)).filter(Boolean)
        : [],
      assignedLawyerId,
      assignedLawyerName,
      assignedLawyerBarId: lawyerProvided
        ? sanitizeString(req.body?.assignedLawyerBarId, 64) || lawyerMeta?.badgeOrBarId || ''
        : '',
      assignedLawyerPhone: lawyerProvided
        ? sanitizeString(req.body?.assignedLawyerPhone, 48) || lawyerMeta?.phone || ''
        : '',
      assignedLawyerEmail: lawyerProvided
        ? sanitizeString(req.body?.assignedLawyerEmail, 120) || lawyerMeta?.email || ''
        : '',
      assignedLawyerChamber: lawyerProvided
        ? sanitizeString(req.body?.assignedLawyerChamber, 160) || lawyerMeta?.officeLocation || ''
        : '',
      counselCaseRef: sanitizeString(req.body?.counselCaseRef, 80),
      assignedPoliceId,
      assignedPoliceName,
      assignedPoliceBadge: policeProvided
        ? sanitizeString(req.body?.assignedPoliceBadge, 64) || policeMeta?.badgeOrBarId || ''
        : '',
      assignedPolicePhone: policeProvided
        ? sanitizeString(req.body?.assignedPolicePhone, 48) || policeMeta?.phone || ''
        : '',
      assignedPoliceEmail: policeProvided
        ? sanitizeString(req.body?.assignedPoliceEmail, 120) || policeMeta?.email || ''
        : '',
      assignedPoliceStation: policeProvided
        ? sanitizeString(req.body?.assignedPoliceStation, 160) || policeMeta?.officeLocation || ''
        : '',
      assignedStationNumber: policeProvided
        ? sanitizeString(req.body?.assignedStationNumber, 64) ||
          (policeMeta && 'stationNumber' in policeMeta ? policeMeta.stationNumber : '') ||
          ''
        : '',
      policeStationRef: sanitizeString(req.body?.policeStationRef, 120),
      officialNote: sanitizeString(req.body?.officialNote, 2000),
      withdrawalStatus:
        req.body?.withdrawalStatus === 'pending' ||
        req.body?.withdrawalStatus === 'approved' ||
        req.body?.withdrawalStatus === 'rejected'
          ? req.body.withdrawalStatus
          : 'none',
      withdrawalReasonCategory: sanitizeString(req.body?.withdrawalReasonCategory, 80),
      withdrawalReasonText: sanitizeString(req.body?.withdrawalReasonText, 500),
      withdrawalRequestedAtIso: sanitizeString(req.body?.withdrawalRequestedAtIso, 64),
      withdrawalReviewedBy: sanitizeString(req.body?.withdrawalReviewedBy, 100),
      withdrawalReviewNote: sanitizeString(req.body?.withdrawalReviewNote, 500),
      withdrawalReviewedAtIso: sanitizeString(req.body?.withdrawalReviewedAtIso, 64),
      updatedAtIso: nowIso,
      evidenceItems: [],
      messages: [],
      timeline: [
        {
          id: `evt_${Date.now()}`,
          actorName: sanitizeString(req.body?.complainantName, 100) || 'Citizen',
          actorRole: 'citizen',
          status: sanitizeString(req.body?.status, 40) || 'AI Triaged',
          note: 'Incident raised and dispatched to authority portal queue.',
          createdAtIso: nowIso,
        },
      ],
    };

    portalCaseStore.set(id, record);
    savePersistentStore();
    res.json({ ok: true, id });
  });

  // Minimal non-PII status/action sync for citizen's already-owned case IDs
  app.post('/api/portal/case-updates', (req: Request, res: Response) => {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = rawIds
      .slice(0, 50)
      .map((item: unknown) => sanitizeString(item, 128))
      .filter((id: string) => id.startsWith('case_'));

    const updates: Record<
      string,
      {
        status: string;
        state: string;
        district: string;
        mandal: string;
        village: string;
        assignedStationNumber: string;
        policeStationRef: string;
        counselCaseRef: string;
        officialNote: string;
        assignedLawyerName: string;
        assignedLawyerBarId: string;
        assignedLawyerPhone: string;
        assignedLawyerEmail: string;
        assignedLawyerChamber: string;
        assignedPoliceName: string;
        assignedPoliceBadge: string;
        assignedPolicePhone: string;
        assignedPoliceEmail: string;
        assignedPoliceStation: string;
        resolvedBy: string;
        resolvedAtIso: string;
        withdrawalStatus: string;
        withdrawalReasonCategory: string;
        withdrawalReasonText: string;
        withdrawalRequestedAtIso: string;
        withdrawalReviewedBy: string;
        withdrawalReviewNote: string;
        withdrawalReviewedAtIso: string;
        formalDraft: string;
        complaintRelation: string;
        relatedPersonName: string;
        citizenPhone: string;
        citizenAddress: string;
        evidenceItems: ReturnType<typeof stripEvidenceStorageFields>[];
        messages: PortalMessage[];
        timeline: PortalTimelineItem[];
      }
    > = {};

    for (const id of ids) {
      const rec = portalCaseStore.get(id);
      if (rec) {
        const lMeta =
          rec.assignedLawyerId || rec.assignedLawyerName
            ? resolveRosterContact(rec.assignedLawyerId || rec.assignedLawyerName, 'lawyer')
            : null;
        const pMeta =
          rec.assignedPoliceId || rec.assignedPoliceName
            ? resolveRosterContact(rec.assignedPoliceId || rec.assignedPoliceName, 'police')
            : null;
        updates[id] = {
          status: rec.status,
          state: rec.state || '',
          district: rec.district || '',
          mandal: rec.mandal || '',
          village: rec.village || '',
          assignedStationNumber:
            rec.assignedStationNumber ||
            (pMeta && 'stationNumber' in pMeta ? pMeta.stationNumber : '') ||
            '',
          policeStationRef: rec.policeStationRef,
          counselCaseRef: rec.counselCaseRef || '',
          officialNote: rec.officialNote,
          assignedLawyerName: rec.assignedLawyerName,
          assignedLawyerBarId: rec.assignedLawyerBarId || lMeta?.badgeOrBarId || '',
          assignedLawyerPhone: rec.assignedLawyerPhone || lMeta?.phone || '',
          assignedLawyerEmail: rec.assignedLawyerEmail || lMeta?.email || '',
          assignedLawyerChamber: rec.assignedLawyerChamber || lMeta?.officeLocation || '',
          assignedPoliceName: rec.assignedPoliceName,
          assignedPoliceBadge: rec.assignedPoliceBadge || pMeta?.badgeOrBarId || '',
          assignedPolicePhone: rec.assignedPolicePhone || pMeta?.phone || '',
          assignedPoliceEmail: rec.assignedPoliceEmail || pMeta?.email || '',
          assignedPoliceStation: rec.assignedPoliceStation || pMeta?.officeLocation || '',
          resolvedBy: rec.resolvedBy || '',
          resolvedAtIso: rec.resolvedAtIso || '',
          withdrawalStatus: rec.withdrawalStatus || 'none',
          withdrawalReasonCategory: rec.withdrawalReasonCategory || '',
          withdrawalReasonText: rec.withdrawalReasonText || '',
          withdrawalRequestedAtIso: rec.withdrawalRequestedAtIso || '',
          withdrawalReviewedBy: rec.withdrawalReviewedBy || '',
          withdrawalReviewNote: rec.withdrawalReviewNote || '',
          withdrawalReviewedAtIso: rec.withdrawalReviewedAtIso || '',
          formalDraft: rec.formalDraft || '',
          complaintRelation: rec.complaintRelation || 'Self',
          relatedPersonName: rec.relatedPersonName || '',
          citizenPhone: rec.citizenPhone || '',
          citizenAddress: rec.citizenAddress || '',
          evidenceItems: (rec.evidenceItems || []).map(stripEvidenceStorageFields),
          messages: rec.messages,
          timeline: rec.timeline,
        };
      }
    }

    res.json({ updates });
  });

  // List cases: Police Station accesses ALL citizen cases; Lawyer accesses legal/both cases
  app.get(
    '/api/portal/cases',
    requirePortalAuth,
    (req: AuthenticatedPortalRequest, res: Response) => {
      const role = req.portalSession!.role;
      const items = Array.from(portalCaseStore.values())
        .filter((c) => {
          if (role === 'police') return true;
          return c.recommendedAuthority === 'both' || c.recommendedAuthority === 'lawyer';
        })
        .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
        .map(serializeCaseForClient);
      res.json({ cases: items });
    }
  );

  // Create a direct Counsel Case from Lawyer Dashboard
  app.post(
    '/api/portal/lawyer/create-case',
    requirePortalAuth,
    (req: AuthenticatedPortalRequest, res: Response) => {
      if (req.portalSession!.role !== 'lawyer') {
        res.status(403).json({ error: 'Only the Lawyer portal can create counsel cases.' });
        return;
      }

      const clientName = sanitizeString(req.body?.clientName, 100);
      const title = sanitizeString(req.body?.title, 180);
      const summary = sanitizeString(req.body?.summary, 4000);
      if (clientName.length < 2 || title.length < 3 || summary.length < 10) {
        res.status(400).json({
          error: 'Please enter client name, case title, and at least 10 characters of case summary.',
        });
        return;
      }

      const category = VALID_CATEGORIES.includes(req.body?.category)
        ? String(req.body.category)
        : 'Harassment & Abuse';
      const counselName =
        sanitizeString(req.body?.assignedLawyerName, 100) || 'Adv. Meera Nair';
      const lawyerMeta = resolveRosterContact(counselName, 'lawyer');
      const counselCaseRef =
        sanitizeString(req.body?.counselCaseRef, 80) ||
        `CNSL-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const nowIso = new Date().toISOString();
      const id = `case_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const caseNumber = `CA-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

      const record: PortalCaseRecord = {
        id,
        caseNumber,
        complainantName: clientName,
        title,
        category,
        jurisdiction:
          sanitizeString(req.body?.jurisdiction, 80) ||
          'India (BNS / BNSS / IT Act / Consumer Protection)',
        incidentDate: sanitizeString(req.body?.incidentDate, 32) || nowIso.slice(0, 10),
        location: sanitizeString(req.body?.location, 160) || 'Counsel Chambers',
        summary,
        formalDraft: sanitizeString(req.body?.formalDraft, 8000),
        urgency: ['Low', 'Standard', 'High', 'Emergency'].includes(req.body?.urgency)
          ? String(req.body.urgency)
          : 'Standard',
        status: 'Lawyer Assigned',
        recommendedAuthority: 'lawyer',
        legalSections: Array.isArray(req.body?.legalSections)
          ? req.body.legalSections
              .slice(0, 10)
              .map((s: unknown) => sanitizeString(s, 300))
              .filter(Boolean)
          : [],
        evidenceChecklist: [],
        assignedLawyerName: counselName,
        assignedLawyerBarId:
          sanitizeString(req.body?.assignedLawyerBarId, 64) || lawyerMeta?.badgeOrBarId || '',
        assignedLawyerPhone:
          sanitizeString(req.body?.assignedLawyerPhone, 48) || lawyerMeta?.phone || '',
        assignedLawyerEmail:
          sanitizeString(req.body?.assignedLawyerEmail, 120) || lawyerMeta?.email || '',
        assignedLawyerChamber:
          sanitizeString(req.body?.assignedLawyerChamber, 160) || lawyerMeta?.officeLocation || '',
        counselCaseRef,
        assignedPoliceName: '',
        policeStationRef: '',
        officialNote:
          sanitizeString(req.body?.officialNote, 2000) ||
          `Counsel case opened (${counselCaseRef}) by ${counselName}.`,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        evidenceItems: [],
        messages: [],
        timeline: [
          {
            id: `evt_${Date.now()}`,
            actorName: counselName,
            actorRole: 'lawyer',
            status: 'Lawyer Assigned',
            note: `Counsel case created [${counselCaseRef}] by ${counselName}.`,
            createdAtIso: nowIso,
          },
        ],
      };

      portalCaseStore.set(id, record);
      savePersistentStore();
      res.status(201).json({ caseRecord: serializeCaseForClient(record) });
    }
  );

  // Official action update from Police or Lawyer portal
  app.post(
    '/api/portal/cases/:id/action',
    requirePortalAuth,
    (req: AuthenticatedPortalRequest, res: Response) => {
      const role = req.portalSession!.role;
      const id = sanitizeString(req.params.id, 128);
      const record = portalCaseStore.get(id);
      if (!record) {
        res.status(404).json({ error: 'Case not found in portal dispatch queue.' });
        return;
      }

      const actionType = sanitizeString(req.body?.actionType, 32);
      const status = sanitizeString(req.body?.status, 40);
      const officialNote = sanitizeString(req.body?.officialNote, 2000);
      const policeStationRef = sanitizeString(req.body?.policeStationRef, 120);
      const assignedStationNumberInput = sanitizeString(req.body?.assignedStationNumber, 64);
      const counselCaseRef = sanitizeString(req.body?.counselCaseRef, 80);
      const assignedLawyerName = sanitizeString(req.body?.assignedLawyerName, 100);
      const assignedLawyerBarId = sanitizeString(req.body?.assignedLawyerBarId, 64);
      const assignedLawyerPhone = sanitizeString(req.body?.assignedLawyerPhone, 48);
      const assignedLawyerEmail = sanitizeString(req.body?.assignedLawyerEmail, 120);
      const assignedLawyerChamber = sanitizeString(req.body?.assignedLawyerChamber, 160);
      const assignedPoliceName = sanitizeString(req.body?.assignedPoliceName, 100);
      const assignedPoliceBadge = sanitizeString(req.body?.assignedPoliceBadge, 64);
      const assignedPolicePhone = sanitizeString(req.body?.assignedPolicePhone, 48);
      const assignedPoliceEmail = sanitizeString(req.body?.assignedPoliceEmail, 120);
      const assignedPoliceStation = sanitizeString(req.body?.assignedPoliceStation, 160);
      const resolvedByInput = sanitizeString(req.body?.resolvedBy, 100);
      const formalDraftInput = sanitizeString(req.body?.formalDraft, 8000);
      const nowIso = new Date().toISOString();

      const isCurrentlyResolved =
        record.status === 'Resolved' ||
        record.status === 'Closed' ||
        record.status === 'Withdrawn';
      if (isCurrentlyResolved && actionType !== 'reopen') {
        res.status(409).json({
          error:
            record.status === 'Withdrawn'
              ? 'This case has been verified and withdrawn. No further actions can be recorded.'
              : 'This case is resolved. Reopen the case first before recording new actions.',
        });
        return;
      }
      if (!isCurrentlyResolved && actionType === 'reopen') {
        res.status(409).json({
          error: 'Only resolved or closed cases can be reopened.',
        });
        return;
      }
      if (actionType === 'reopen' && record.status === 'Withdrawn') {
        res.status(409).json({
          error: 'Withdrawn cases are permanently closed after police verification and cannot be reopened.',
        });
        return;
      }

      if (actionType === 'approve_withdrawal' || actionType === 'reject_withdrawal') {
        if (role !== 'police') {
          res.status(403).json({
            error: 'Only Police officials can verify and approve or reject citizen case withdrawal requests.',
          });
          return;
        }
        if (record.status !== 'Withdrawal Requested' && record.withdrawalStatus !== 'pending') {
          res.status(409).json({
            error: 'No pending withdrawal request found for this case.',
          });
          return;
        }

        const dynStation =
          record.state && record.district && record.mandal
            ? resolveJurisdictionalPoliceStation(
                record.state,
                record.district,
                record.mandal,
                record.village
              )
            : null;
        const policeActor =
          assignedPoliceName ||
          record.assignedPoliceName ||
          dynStation?.name ||
          'Insp. K.S. Raghavan, IPS';
        const pMeta =
          dynStation && (!assignedPoliceName || assignedPoliceName === dynStation.name)
            ? dynStation
            : resolveRosterContact(record.assignedPoliceId || policeActor, 'police');

        record.assignedPoliceName = policeActor;
        record.assignedPoliceBadge =
          assignedPoliceBadge ||
          record.assignedPoliceBadge ||
          pMeta?.badgeOrBarId ||
          'IPS-TN-2014-884';
        record.assignedPolicePhone =
          assignedPolicePhone ||
          record.assignedPolicePhone ||
          pMeta?.phone ||
          '112 / +91 11-2349-0100';
        record.assignedPoliceEmail =
          assignedPoliceEmail ||
          record.assignedPoliceEmail ||
          pMeta?.email ||
          'io.raghavan@police-grievance.gov.in';
        record.assignedPoliceStation =
          assignedPoliceStation ||
          record.assignedPoliceStation ||
          pMeta?.officeLocation ||
          'Central Grievance & Zero-FIR Cell';
        record.assignedStationNumber =
          assignedStationNumberInput ||
          record.assignedStationNumber ||
          dynStation?.stationNumber ||
          (pMeta && 'stationNumber' in pMeta ? pMeta.stationNumber : '') ||
          `PS-IND-${Math.floor(100 + Math.random() * 899)}`;

        const reviewRemark =
          officialNote ||
          (actionType === 'approve_withdrawal'
            ? 'Citizen withdrawal reason verified and approved by Police Station.'
            : 'Withdrawal request declined after police verification; investigation continues.');

        record.withdrawalReviewedBy = policeActor;
        record.withdrawalReviewNote = sanitizeString(reviewRemark, 500);
        record.withdrawalReviewedAtIso = nowIso;
        record.officialNote = reviewRemark;
        record.updatedAtIso = nowIso;

        if (actionType === 'approve_withdrawal') {
          record.status = 'Withdrawn';
          record.withdrawalStatus = 'approved';
          record.resolvedBy = `Withdrawn (${policeActor})`;
          record.resolvedAtIso = nowIso;
        } else {
          record.status = record.policeStationRef ? 'FIR / Action Initiated' : 'Police Review';
          record.withdrawalStatus = 'rejected';
        }

        const reasonSummary = record.withdrawalReasonCategory
          ? ` [Reason: ${record.withdrawalReasonCategory}]`
          : '';
        record.timeline.push({
          id: `evt_${Date.now()}`,
          actorName: policeActor,
          actorRole: 'police',
          status: record.status,
          note:
            actionType === 'approve_withdrawal'
              ? `Police verified and approved case withdrawal${reasonSummary}. ${record.withdrawalReviewNote}`
              : `Police rejected withdrawal request${reasonSummary}; case kept active. ${record.withdrawalReviewNote}`,
          createdAtIso: nowIso,
        });

        portalCaseStore.set(id, record);
        savePersistentStore();
        res.json({ caseRecord: serializeCaseForClient(record) });
        return;
      }

      if (actionType === 'reopen') {
        if (role === 'police') {
          record.status = record.policeStationRef ? 'FIR / Action Initiated' : 'Police Review';
          record.officialNote =
            officialNote || 'Case reopened by Police Station for further investigation.';
        } else {
          record.status = 'Lawyer Assigned';
          record.officialNote =
            officialNote || 'Case reopened by Legal Counsel for further representation.';
        }
        record.resolvedBy = '';
        record.resolvedAtIso = '';
        record.updatedAtIso = nowIso;
        const reopenActor =
          role === 'police'
            ? record.assignedPoliceName || 'Police Command Desk (100)'
            : record.assignedLawyerName || 'Advocate Legal Counsel';
        record.timeline.push({
          id: `evt_${Date.now()}`,
          actorName: reopenActor,
          actorRole: role,
          status: record.status,
          note: `Case reopened by ${reopenActor}. ${record.officialNote}`,
          createdAtIso: nowIso,
        });
        portalCaseStore.set(id, record);
        savePersistentStore();
        res.json({ caseRecord: serializeCaseForClient(record) });
        return;
      }

      if (role === 'police' && actionType === 'generate_fir' && record.policeStationRef) {
        res.status(409).json({
          error: `FIR Number (${record.policeStationRef}) is already generated for this case.`,
        });
        return;
      }
      if (role === 'lawyer' && actionType === 'generate_counsel' && record.counselCaseRef) {
        res.status(409).json({
          error: `Counsel Number (${record.counselCaseRef}) is already generated for this case.`,
        });
        return;
      }

      if (status) record.status = status;
      if (officialNote) record.officialNote = officialNote;
      if (formalDraftInput) record.formalDraft = formalDraftInput;
      if (role === 'police') {
        const dynStation =
          record.state && record.district && record.mandal
            ? resolveJurisdictionalPoliceStation(
                record.state,
                record.district,
                record.mandal,
                record.village
              )
            : null;
        const policeActor =
          assignedPoliceName ||
          record.assignedPoliceName ||
          dynStation?.name ||
          'Insp. K.S. Raghavan, IPS';
        const pMeta =
          dynStation && (!assignedPoliceName || assignedPoliceName === dynStation.name)
            ? dynStation
            : resolveRosterContact(record.assignedPoliceId || policeActor, 'police');

        record.assignedPoliceName = policeActor;
        record.assignedPoliceBadge =
          assignedPoliceBadge || record.assignedPoliceBadge || pMeta?.badgeOrBarId || 'IPS-TN-2014-884';
        record.assignedPolicePhone =
          assignedPolicePhone || record.assignedPolicePhone || pMeta?.phone || '112 / +91 11-2349-0100';
        record.assignedPoliceEmail =
          assignedPoliceEmail || record.assignedPoliceEmail || pMeta?.email || 'io.raghavan@police-grievance.gov.in';
        record.assignedPoliceStation =
          assignedPoliceStation ||
          record.assignedPoliceStation ||
          pMeta?.officeLocation ||
          'Central Grievance & Zero-FIR Cell';

        const resolvedStationNo =
          assignedStationNumberInput ||
          record.assignedStationNumber ||
          dynStation?.stationNumber ||
          (pMeta && 'stationNumber' in pMeta ? pMeta.stationNumber : '') ||
          `PS-IND-${Math.floor(100 + Math.random() * 899)}`;
        record.assignedStationNumber = resolvedStationNo;

        if (!record.policeStationRef) {
          if (actionType === 'generate_fir') {
            record.policeStationRef =
              policeStationRef ||
              `FIR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
            if (!status) record.status = 'FIR / Action Initiated';
          } else if (!actionType && policeStationRef) {
            record.policeStationRef = policeStationRef;
          } else if (!actionType && status === 'FIR / Action Initiated') {
            record.policeStationRef = `FIR-${new Date().getFullYear()}-${Math.floor(
              1000 + Math.random() * 9000
            )}`;
          }
        }

        if (record.status === 'Resolved' || record.status === 'Closed' || actionType === 'resolve') {
          record.status = status === 'Closed' ? 'Closed' : 'Resolved';
          record.resolvedBy = resolvedByInput || policeActor;
          record.resolvedAtIso = nowIso;
        }
      }
      if (role === 'lawyer') {
        const counselActor =
          assignedLawyerName || record.assignedLawyerName || 'Adv. Meera Nair';
        const lMeta = resolveRosterContact(record.assignedLawyerId || counselActor, 'lawyer');
        record.assignedLawyerName = counselActor;
        record.assignedLawyerBarId =
          assignedLawyerBarId || record.assignedLawyerBarId || lMeta?.badgeOrBarId || 'BAR/DL/4829/2018';
        record.assignedLawyerPhone =
          assignedLawyerPhone || record.assignedLawyerPhone || lMeta?.phone || '+91 11-4089-2210';
        record.assignedLawyerEmail =
          assignedLawyerEmail || record.assignedLawyerEmail || lMeta?.email || 'meera.nair@caseassist-chambers.in';
        record.assignedLawyerChamber =
          assignedLawyerChamber ||
          record.assignedLawyerChamber ||
          lMeta?.officeLocation ||
          'Chamber 412, High Court Lawyers Block-II';

        if (!record.counselCaseRef) {
          if (actionType === 'generate_counsel') {
            record.counselCaseRef =
              counselCaseRef ||
              `CNSL-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
            if (!status) record.status = 'Lawyer Assigned';
          } else if (!actionType && counselCaseRef) {
            record.counselCaseRef = counselCaseRef;
          } else if (!actionType && (status === 'Lawyer Assigned' || status === 'Resolved')) {
            record.counselCaseRef = `CNSL-${new Date().getFullYear()}-${Math.floor(
              1000 + Math.random() * 9000
            )}`;
          }
        }
        if (record.status === 'Resolved' || record.status === 'Closed' || actionType === 'resolve') {
          record.status = status === 'Closed' ? 'Closed' : 'Resolved';
          record.resolvedBy = resolvedByInput || counselActor;
          record.resolvedAtIso = nowIso;
        }
      }

      record.updatedAtIso = nowIso;
      const actorDisplay =
        role === 'police'
          ? record.assignedPoliceName || 'Police Command Desk (100)'
          : record.assignedLawyerName || 'Advocate Legal Counsel';
      const refParts: string[] = [];
      if (role === 'police') {
        if (record.assignedStationNumber) refParts.push(`Station: ${record.assignedStationNumber}`);
        if (record.policeStationRef) refParts.push(`FIR: ${record.policeStationRef}`);
      } else if (record.counselCaseRef) {
        refParts.push(`Counsel #: ${record.counselCaseRef}`);
      }
      const refTag = refParts.join(' · ');
      const resolvedSuffix =
        (record.status === 'Resolved' || record.status === 'Closed') && record.resolvedBy
          ? ` (Resolved by ${record.resolvedBy})`
          : '';

      record.timeline.push({
        id: `evt_${Date.now()}`,
        actorName: actorDisplay,
        actorRole: role,
        status: record.status,
        note: `${refTag ? `[${refTag}] ` : ''}${
          officialNote || `Status updated to ${record.status}`
        }${resolvedSuffix}`,
        createdAtIso: nowIso,
      });

      portalCaseStore.set(id, record);
      savePersistentStore();
      res.json({ caseRecord: serializeCaseForClient(record) });
    }
  );

  // Portal message from Police or Lawyer
  app.post(
    '/api/portal/cases/:id/message',
    requirePortalAuth,
    (req: AuthenticatedPortalRequest, res: Response) => {
      const role = req.portalSession!.role;
      const id = sanitizeString(req.params.id, 128);
      const record = portalCaseStore.get(id);
      if (!record) {
        res.status(404).json({ error: 'Case not found in portal dispatch queue.' });
        return;
      }
      const body = sanitizeString(req.body?.body, 2500);
      if (!body) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const msg: PortalMessage = {
        id: `msg_${Date.now()}`,
        senderName:
          role === 'police'
            ? record.assignedPoliceName || 'Police Command Desk (100)'
            : record.assignedLawyerName || 'Advocate Legal Counsel',
        senderRole: role,
        body,
        createdAtIso: nowIso,
      };
      record.messages.push(msg);
      record.updatedAtIso = nowIso;
      portalCaseStore.set(id, record);
      savePersistentStore();
      res.json({ message: msg, caseRecord: serializeCaseForClient(record) });
    }
  );

  // Unified Case Evidence helper (allows Portal Officials, Registered Citizens, or Firebase-verified Owners)
  async function authenticateCaseEvidenceActor(
    req: Request,
    record: PortalCaseRecord
  ): Promise<{ uid: string; name: string; role: 'citizen' | 'lawyer' | 'police' } | null> {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();

    const portalSession = verifyPortalToken(token);
    if (portalSession) {
      return {
        uid: `portal_${portalSession.role}_${portalSession.username}`,
        name:
          portalSession.role === 'police'
            ? record.assignedPoliceName || 'Investigation Officer / Desk (100)'
            : record.assignedLawyerName || 'Advocate Legal Counsel',
        role: portalSession.role,
      };
    }

    const citizenSession = verifyCitizenToken(token);
    if (citizenSession) {
      if (record.complainantId !== citizenSession.uid) return null;
      return {
        uid: citizenSession.uid,
        name: citizenSession.displayName,
        role: 'citizen',
      };
    }

    const fbUser = await verifyFirebaseIdToken(token);
    if (fbUser) {
      if (record.complainantId && record.complainantId === fbUser.uid) {
        return {
          uid: fbUser.uid,
          name: fbUser.name || record.complainantName || 'Citizen',
          role: 'citizen',
        };
      }
      const hasFirestoreAccess = await verifyFirestoreComplaintAccess(record.id, token);
      if (hasFirestoreAccess) {
        if (!record.complainantId) {
          record.complainantId = fbUser.uid;
          portalCaseStore.set(record.id, record);
          savePersistentStore();
        }
        return {
          uid: fbUser.uid,
          name: fbUser.name || record.complainantName || 'Citizen',
          role: 'citizen',
        };
      }
    }

    return null;
  }

  app.get('/api/cases/:id/evidence', async (req: Request, res: Response) => {
    const id = sanitizeString(req.params.id, 128);
    const record = portalCaseStore.get(id);
    if (!record) {
      res.status(404).json({ error: 'Case not found.' });
      return;
    }
    const actor = await authenticateCaseEvidenceActor(req, record);
    if (!actor) {
      res.status(401).json({ error: 'Authorized sign-in required to view case evidence.' });
      return;
    }
    res.json({
      evidenceItems: (record.evidenceItems || []).map(stripEvidenceStorageFields),
    });
  });

  app.post(
    '/api/cases/:id/evidence',
    express.json({ limit: '16mb' }),
    async (req: Request, res: Response) => {
      const id = sanitizeString(req.params.id, 128);
      const record = portalCaseStore.get(id);
      if (!record) {
        res.status(404).json({ error: 'Case not found in dispatch store.' });
        return;
      }
      const actor = await authenticateCaseEvidenceActor(req, record);
      if (!actor) {
        res.status(401).json({ error: 'Authorized sign-in required to upload evidence.' });
        return;
      }
      if (
        record.status === 'Resolved' ||
        record.status === 'Closed' ||
        record.status === 'Withdrawn'
      ) {
        res.status(409).json({
          error: 'Evidence uploads are locked once a case is resolved, closed, or withdrawn.',
        });
        return;
      }

      const contentType = sanitizeString(req.body?.contentType, 120).toLowerCase();
      const safeExt = EVIDENCE_MIME_TO_EXT[contentType];
      if (!safeExt) {
        res.status(400).json({
          error: 'Unsupported file type. Allowed: JPG, PNG, WEBP, PDF, TXT, DOC, DOCX.',
        });
        return;
      }

      const rawBase64 = typeof req.body?.base64Data === 'string' ? req.body.base64Data.trim() : '';
      const base64Payload = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
      if (!base64Payload) {
        res.status(400).json({ error: 'No file data provided.' });
        return;
      }

      let fileBuf: Buffer;
      try {
        fileBuf = Buffer.from(base64Payload, 'base64');
      } catch {
        res.status(400).json({ error: 'Invalid encoded file payload.' });
        return;
      }

      if (fileBuf.length === 0 || fileBuf.length > MAX_EVIDENCE_BYTES) {
        res.status(400).json({ error: 'Evidence file must be between 1 byte and 10 MB.' });
        return;
      }

      const fileName = sanitizeEvidenceFileName(String(req.body?.fileName || ''), safeExt);
      const categoryLabel = sanitizeString(req.body?.categoryLabel, 80);
      const attId = `ev_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
      const storedFileName = `${attId}.${safeExt}`;
      const resolvedPath = path.resolve(EVIDENCE_DIR, storedFileName);

      if (!resolvedPath.startsWith(EVIDENCE_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid evidence path.' });
        return;
      }

      try {
        if (!fs.existsSync(EVIDENCE_DIR)) {
          fs.mkdirSync(EVIDENCE_DIR, { recursive: true, mode: 0o700 });
        }
        fs.writeFileSync(resolvedPath, fileBuf, { mode: 0o600 });
      } catch {
        res.status(500).json({ error: 'Failed to store evidence file securely.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const newItem: ServerEvidenceItem = {
        id: attId,
        caseId: id,
        fileName,
        contentType,
        sizeBytes: fileBuf.length,
        uploadedByName: actor.name,
        uploadedByRole: actor.role,
        uploadedByUid: actor.uid,
        categoryLabel,
        storedFileName,
        createdAtIso: nowIso,
      };

      record.evidenceItems = [newItem, ...(record.evidenceItems || [])];
      record.updatedAtIso = nowIso;
      record.timeline.push({
        id: `evt_${Date.now()}`,
        actorName: actor.name,
        actorRole: actor.role,
        status: record.status,
        note: `Uploaded evidence file: ${fileName}${categoryLabel ? ` (${categoryLabel})` : ''}`,
        createdAtIso: nowIso,
      });

      portalCaseStore.set(id, record);
      savePersistentStore();

      res.status(201).json({
        evidenceItem: stripEvidenceStorageFields(newItem),
        caseRecord: serializeCaseForClient(record),
      });
    }
  );

  app.get('/api/cases/:id/evidence/:attId/file', async (req: Request, res: Response) => {
    const id = sanitizeString(req.params.id, 128);
    const attId = sanitizeString(req.params.attId, 128);
    const record = portalCaseStore.get(id);
    if (!record) {
      res.status(404).json({ error: 'Case not found.' });
      return;
    }
    const actor = await authenticateCaseEvidenceActor(req, record);
    if (!actor) {
      res.status(401).json({ error: 'Authorized sign-in required to access evidence.' });
      return;
    }
    const item = (record.evidenceItems || []).find((ev) => ev.id === attId);
    if (!item) {
      res.status(404).json({ error: 'Evidence file not found.' });
      return;
    }

    const safeStored = path.basename(item.storedFileName);
    const resolvedPath = path.resolve(EVIDENCE_DIR, safeStored);
    if (!resolvedPath.startsWith(EVIDENCE_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Evidence file unavailable on storage.' });
      return;
    }

    const isInline =
      item.contentType.startsWith('image/') ||
      item.contentType === 'application/pdf' ||
      item.contentType === 'text/plain';
    const safeDispositionName = item.fileName.replace(/["\r\n]/g, '_');

    res.setHeader('Content-Type', item.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${isInline ? 'inline' : 'attachment'}; filename="${safeDispositionName}"`
    );
    res.sendFile(resolvedPath);
  });

  app.delete('/api/cases/:id/evidence/:attId', async (req: Request, res: Response) => {
    const id = sanitizeString(req.params.id, 128);
    const attId = sanitizeString(req.params.attId, 128);
    const record = portalCaseStore.get(id);
    if (!record) {
      res.status(404).json({ error: 'Case not found.' });
      return;
    }
    const actor = await authenticateCaseEvidenceActor(req, record);
    if (!actor) {
      res.status(401).json({ error: 'Authorized sign-in required.' });
      return;
    }
    if (
      record.status === 'Resolved' ||
      record.status === 'Closed' ||
      record.status === 'Withdrawn'
    ) {
      res.status(409).json({
        error: 'Evidence cannot be deleted once a case is resolved, closed, or withdrawn.',
      });
      return;
    }
    const idx = (record.evidenceItems || []).findIndex((ev) => ev.id === attId);
    if (idx === -1) {
      res.status(404).json({ error: 'Evidence item not found.' });
      return;
    }
    const item = record.evidenceItems![idx];
    const isPortalOfficial = actor.role === 'police' || actor.role === 'lawyer';
    if (!isPortalOfficial && item.uploadedByUid && item.uploadedByUid !== actor.uid) {
      res.status(403).json({ error: 'Only the uploader or assigned official can remove this evidence.' });
      return;
    }

    const safeStored = path.basename(item.storedFileName);
    const resolvedPath = path.resolve(EVIDENCE_DIR, safeStored);
    if (resolvedPath.startsWith(EVIDENCE_DIR + path.sep) && fs.existsSync(resolvedPath)) {
      try {
        fs.unlinkSync(resolvedPath);
      } catch {
        // Ignore cleanup failure
      }
    }

    record.evidenceItems!.splice(idx, 1);
    record.updatedAtIso = new Date().toISOString();
    portalCaseStore.set(id, record);
    savePersistentStore();
    res.json({ ok: true, caseRecord: serializeCaseForClient(record) });
  });

  app.post('/api/ai/analyze-chat', async (req: Request, res: Response) => {
    const wantsStream =
      req.query.stream === '1' ||
      (typeof req.headers.accept === 'string' &&
        req.headers.accept.includes('text/event-stream'));

    try {
      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      const jurisdiction =
        sanitizeString(req.body?.jurisdiction, 80) ||
        'India (BNS / BNSS / IT Act / Consumer Protection)';

      const messages: ChatInputMessage[] = rawMessages
        .slice(-16)
        .map((m: { role?: unknown; text?: unknown }) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          text: sanitizeString(m.text, 4000),
        }))
        .filter((m: ChatInputMessage) => m.text.length > 0);

      if (messages.length === 0) {
        res.status(400).json({ error: 'Please describe your issue to begin legal analysis.' });
        return;
      }

      const ai = getGeminiClient();

      const conversationTranscript = messages
        .map((m) => `${m.role === 'user' ? 'Citizen' : 'Case Assist AI'}: ${m.text}`)
        .join('\n\n');

      const systemInstruction = `You are Case Assist, a fast, empathetic, structured legal triage assistant helping citizens understand how to file complaints, applicable statutory sections, key evidence, and whether to contact police, a lawyer, or both.

Jurisdiction Context: ${jurisdiction}.
- India: cite accurate modern statutes (BNS 2023 / BNSS 2023, IT Act 2000 Sec 66E/67 for cyber harassment, POSH Act 2013, BNS Sec 74-79 & 351, Consumer Protection Act 2019, NI Act Sec 138, DV Act 2005).
- US / UK: cite accurate statutes for that jurisdiction (anti-harassment, stalking, restraining orders, consumer/labor laws).
- Include one brief natural sentence in assistantReply noting this is informational guidance, not retained legal counsel.
- Never invent case numbers or phone numbers beyond official national helplines (India: 112, 1930 Cyber Fraud, 181 Women; US: 911/FTC; UK: 999/101).
- Set isEmergency=true with immediate steps if physical danger, stalking, threats, domestic abuse, or active time-critical fraud is present.
- Keep responses crisp, direct, and easy to read (assistantReply ~110-170 words; top 2-4 legalSections; 3-5 evidenceChecklist items; 3-4 actionPlan steps; concise formalDraft ready for editing).
- Choose category strictly from: ${VALID_CATEGORIES.join(', ')}.`;

      const requestConfig = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            assistantReply: {
              type: Type.STRING,
              description:
                'Clear, concise, empathetic legal guidance explaining applicable sections, immediate steps, and any clarifying question.',
            },
            isEmergency: {
              type: Type.BOOLEAN,
              description:
                'True if immediate physical harm, domestic abuse, or active time-critical cyber fraud is described.',
            },
            emergencyNote: {
              type: Type.STRING,
              description:
                'Urgent helpline and immediate preservation instructions if isEmergency is true, otherwise empty string.',
            },
            extractedCase: {
              type: Type.OBJECT,
              properties: {
                readyToFile: { type: Type.BOOLEAN },
                title: { type: Type.STRING, description: 'Concise 5-12 word complaint title.' },
                category: {
                  type: Type.STRING,
                  enum: VALID_CATEGORIES,
                },
                urgency: {
                  type: Type.STRING,
                  enum: ['Low', 'Standard', 'High', 'Emergency'],
                },
                recommendedAuthority: {
                  type: Type.STRING,
                  enum: ['lawyer', 'police', 'both'],
                },
                incidentDate: {
                  type: Type.STRING,
                  description: 'Incident date or timeframe mentioned, or "To be confirmed".',
                },
                location: {
                  type: Type.STRING,
                  description:
                    'City, district, online platform, or location mentioned, or "To be confirmed".',
                },
                summary: {
                  type: Type.STRING,
                  description:
                    'Clean, objective chronological summary of facts suitable for official filing.',
                },
                legalSections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      code: {
                        type: Type.STRING,
                        description: 'e.g. BNS Section 318(4) / IT Act Section 66D',
                      },
                      title: { type: Type.STRING, description: 'Short statute heading' },
                      relevance: {
                        type: Type.STRING,
                        description: '1 sentence explanation of why this applies',
                      },
                    },
                    required: ['code', 'title', 'relevance'],
                  },
                },
                evidenceChecklist: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    'Concrete items the citizen should gather (e.g., UTR transaction ID, screenshots, invoice).',
                },
                actionPlan: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Ordered next steps for filing and escalation.',
                },
                formalDraft: {
                  type: Type.STRING,
                  description:
                    'Concise formal addressed complaint draft summarizing facts, dates, and requested relief.',
                },
              },
              required: [
                'readyToFile',
                'title',
                'category',
                'urgency',
                'recommendedAuthority',
                'incidentDate',
                'location',
                'summary',
                'legalSections',
                'evidenceChecklist',
                'actionPlan',
                'formalDraft',
              ],
            },
          },
          required: ['assistantReply', 'isEmergency', 'emergencyNote', 'extractedCase'],
        },
      };

      const contents = `Analyze this citizen intake conversation and return structured JSON:\n\n${conversationTranscript}`;
      const analyzeCacheKey = makeAiCacheKey('analyze-chat', {
        jurisdiction,
        messages,
      });
      const cachedAnalysis = getCachedAiResponse<Record<string, unknown>>(analyzeCacheKey);
      if (cachedAnalysis) {
        if (wantsStream) {
          res.status(200);
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
          if (typeof cachedAnalysis.assistantReply === 'string') {
            res.write(
              `event: reply\ndata: ${JSON.stringify({ assistantReply: cachedAnalysis.assistantReply })}\n\n`
            );
          }
          res.write(`event: complete\ndata: ${JSON.stringify(cachedAnalysis)}\n\n`);
          res.end();
          return;
        }
        res.json(cachedAnalysis);
        return;
      }

      if (wantsStream) {
        const streamResult = await generateContentStreamWithRetry(ai, {
          contents,
          config: requestConfig,
        });

        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        let fullJsonBuffer = '';
        let lastEmittedReply = '';

        try {
          const iterator = streamResult[Symbol.asyncIterator]();
          while (true) {
            let chunkTimer: ReturnType<typeof setTimeout> | undefined;
            const nextStep = await Promise.race([
              iterator.next(),
              new Promise<never>((_resolve, reject) => {
                chunkTimer = setTimeout(
                  () => reject(new Error('Gemini stream chunk timed out after 12s')),
                  PER_ATTEMPT_TIMEOUT_MS
                );
              }),
            ]).finally(() => {
              if (chunkTimer) clearTimeout(chunkTimer);
            });
            if (nextStep.done) break;
            const chunkText = nextStep.value?.text ?? '';
            if (!chunkText) continue;
            fullJsonBuffer += chunkText;
            const partialReply = extractPartialJsonStringField(
              fullJsonBuffer,
              'assistantReply'
            );
            if (partialReply && partialReply.length > lastEmittedReply.length) {
              lastEmittedReply = partialReply;
              res.write(
                `event: reply\ndata: ${JSON.stringify({ assistantReply: partialReply })}\n\n`
              );
            }
          }

          const parsed = parseModelJsonObject(fullJsonBuffer);
          setCachedAiResponse(analyzeCacheKey, parsed);
          res.write(`event: complete\ndata: ${JSON.stringify(parsed)}\n\n`);
          res.end();
        } catch (streamErr) {
          const streamFormatted = formatGeminiError(streamErr);
          const canAttemptSingleFallback =
            !streamFormatted.isDailyQuota && streamFormatted.statusCode !== 500;
          if (canAttemptSingleFallback) {
            try {
              const ordered = getOrderedModelsToTry();
              const recoveryModel =
                streamFormatted.statusCode === 503
                  ? ordered[1] || ordered[0] || MODEL_NAME
                  : ordered[0] || MODEL_NAME;
              const fallbackResponse = await enqueueGeminiCall(() =>
                runWithTimeout(
                  (signal) =>
                    ai.models.generateContent({
                      contents,
                      model: recoveryModel,
                      config: buildFastModelConfig(recoveryModel, requestConfig, signal),
                    }),
                  PER_ATTEMPT_TIMEOUT_MS,
                  `Gemini ${recoveryModel}`
                )
              );
              const fallbackParsed = parseModelJsonObject(fallbackResponse.text ?? '{}');
              setCachedAiResponse(analyzeCacheKey, fallbackParsed);
              res.write(`event: complete\ndata: ${JSON.stringify(fallbackParsed)}\n\n`);
              res.end();
              return;
            } catch (fallbackErr) {
              streamErr = fallbackErr;
            }
          }
          const formatted = formatGeminiError(streamErr);
          if (formatted.statusCode === 429 || formatted.statusCode === 503) {
            console.warn(`Upstream AI limit (${formatted.statusCode}) streaming /api/ai/analyze-chat: ${formatted.message}`);
          } else {
            console.error('Error streaming /api/ai/analyze-chat:', streamErr);
          }
          res.write(
            `event: error\ndata: ${JSON.stringify({ error: formatted.message, retryAfterSeconds: formatted.retryAfterSeconds, isDailyQuota: formatted.isDailyQuota })}\n\n`
          );
          res.end();
        }
        return;
      }

      const response = await generateContentWithRetry(ai, {
        contents,
        config: requestConfig,
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = parseModelJsonObject(rawText);
      setCachedAiResponse(analyzeCacheKey, parsed);
      res.json(parsed);
    } catch (error) {
      const formatted = formatGeminiError(error);
      if (formatted.statusCode === 429 || formatted.statusCode === 503) {
        console.warn(`Upstream AI limit (${formatted.statusCode}) in /api/ai/analyze-chat: ${formatted.message}`);
      } else {
        console.error('Error in /api/ai/analyze-chat:', error);
      }
      if (res.headersSent) {
        res.write(
          `event: error\ndata: ${JSON.stringify({ error: formatted.message, retryAfterSeconds: formatted.retryAfterSeconds, isDailyQuota: formatted.isDailyQuota })}\n\n`
        );
        res.end();
      } else {
        res.status(formatted.statusCode).json({
          error: formatted.message,
          retryAfterSeconds: formatted.retryAfterSeconds,
          isDailyQuota: formatted.isDailyQuota,
        });
      }
    }
  });

  app.post('/api/ai/draft-notice', async (req: Request, res: Response) => {
    try {
      const recipientType = sanitizeString(req.body?.recipientType, 40) || 'police_fir';
      const rawTitle = sanitizeString(req.body?.title, 180);
      const category = sanitizeString(req.body?.category, 80) || 'General Grievance';
      const jurisdiction =
        sanitizeString(req.body?.jurisdiction, 80) ||
        'India (BNS / BNSS / IT Act / Consumer Protection)';
      const incidentDate = sanitizeString(req.body?.incidentDate, 40) || 'To be confirmed';
      const location = sanitizeString(req.body?.location, 160) || 'To be confirmed';
      const rawSummary = sanitizeString(req.body?.summary, 4000);
      const existingDraft = sanitizeString(req.body?.existingDraft, 8000);
      const complainantName = sanitizeString(req.body?.complainantName, 100);
      const complaintRelation = sanitizeString(req.body?.complaintRelation, 40) || 'Self';
      const relatedPersonName = sanitizeString(req.body?.relatedPersonName, 100);
      const citizenPhone = sanitizeString(req.body?.citizenPhone, 32);
      const citizenAddress = sanitizeString(req.body?.citizenAddress, 300);
      const legalSections = Array.isArray(req.body?.legalSections)
        ? req.body.legalSections
            .slice(0, 10)
            .map((s: unknown) => sanitizeString(s, 300))
            .filter(Boolean)
        : [];

      const effectiveSummary = rawSummary || existingDraft || rawTitle;
      const effectiveTitle = rawTitle || `${category} Formal Complaint`;

      if (!effectiveSummary || effectiveSummary.length < 4) {
        res.status(400).json({
          error:
            'Please provide a case title, factual summary, or rough notes so AI can draft your complaint.',
        });
        return;
      }

      const draftCacheKey = makeAiCacheKey('draft-notice', {
        recipientType,
        effectiveTitle,
        category,
        jurisdiction,
        incidentDate,
        location,
        effectiveSummary,
        existingDraft,
        legalSections,
        complainantName,
        complaintRelation,
        relatedPersonName,
        citizenPhone,
        citizenAddress,
      });
      const cachedDraft = getCachedAiResponse<{ draft: string }>(draftCacheKey);
      if (cachedDraft) {
        res.json(cachedDraft);
        return;
      }

      const ai = getGeminiClient();
      const formatSpec = getDraftFormatOption(recipientType as DraftRecipientType);
      const formatLabel = formatSpec.aiFormatLabel;

      const existingDraftSection =
        existingDraft && rawSummary
          ? `\nExisting Citizen Draft / Notes to Structure & Polish:\n${existingDraft}\n`
          : '';

      const citizenDetailLines = [
        complainantName ? `Complainant Name: ${complainantName}` : '',
        `Filing Relation: ${complaintRelation}${relatedPersonName ? ` (Affected / Related Person: ${relatedPersonName})` : ''}`,
        citizenPhone ? `Citizen Phone: ${citizenPhone}` : '',
        citizenAddress ? `Citizen Address: ${citizenAddress}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await generateContentWithRetry(ai, {
        contents: `Generate a clean, authoritative, ready-to-print ${formatLabel} based on these case facts:
Title: ${effectiveTitle}
Category: ${category}
Jurisdiction: ${jurisdiction}
Incident Date: ${incidentDate}
Location / Platform: ${location}
${citizenDetailLines ? `${citizenDetailLines}\n` : ''}Relevant Legal Sections: ${legalSections.join('; ') || 'Identify and include the appropriate statutory provisions for this category & jurisdiction'}
Facts Summary: ${effectiveSummary}${existingDraftSection}

Format requirements:
- ${formatSpec.aiTailoredInstructions}
- Add proper recipient header ("To, ...") based on the selected format, Date, Subject line, numbered factual paragraphs, applicable legal provisions, clear prayer/action requested, and signature block.
- Fill in the provided Complainant Name, Filing Relation / Related Person Name, Phone, and Address directly; only use bracketed placeholders like [Complainant Full Name] if a field was not provided.
- Output crisp plain text only (no markdown bold asterisks ** or # headings).`,
        config: {
          systemInstruction:
            'You are a meticulous legal drafting assistant. Produce formal, clear, respectful, and legally structured complaint letters without markdown clutter.',
        },
      });

      const draftPayload = { draft: (response.text ?? '').trim() };
      if (draftPayload.draft) {
        setCachedAiResponse(draftCacheKey, draftPayload);
      }
      res.json(draftPayload);
    } catch (error) {
      const formatted = formatGeminiError(error);
      if (formatted.statusCode === 429 || formatted.statusCode === 503) {
        console.warn(`Upstream AI limit (${formatted.statusCode}) in /api/ai/draft-notice: ${formatted.message}`);
      } else {
        console.error('Error in /api/ai/draft-notice:', error);
      }
      res.status(formatted.statusCode).json({
        error: formatted.message,
        retryAfterSeconds: formatted.retryAfterSeconds,
        isDailyQuota: formatted.isDailyQuota,
      });
    }
  });

  app.post('/api/ai/next-steps', async (req: Request, res: Response) => {
    try {
      const status = sanitizeString(req.body?.status, 60);
      const category = sanitizeString(req.body?.category, 80);
      const jurisdiction = sanitizeString(req.body?.jurisdiction, 80);
      const summary = sanitizeString(req.body?.summary, 2000);
      const officialNote = sanitizeString(req.body?.officialNote, 1000);

      if (!status || !summary) {
        res.status(400).json({ error: 'Case status and summary are required.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await generateContentWithRetry(ai, {
        contents: `Current Status: ${status}
Category: ${category}
Jurisdiction: ${jurisdiction}
Case Summary: ${summary}
Latest Official Note: ${officialNote || 'None yet'}

Provide concise, practical next-step guidance for the complainant.`,
        config: {
          systemInstruction:
            'Provide 3-4 actionable, plain-language next steps based strictly on the current complaint stage. Be concise and reassuring.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              stageOverview: { type: Type.STRING },
              steps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              expectedTimelineNote: { type: Type.STRING },
            },
            required: ['stageOverview', 'steps', 'expectedTimelineNote'],
          },
        },
      });

      const parsed = parseModelJsonObject(response.text ?? '{}');
      res.json(parsed);
    } catch (error) {
      const formatted = formatGeminiError(error);
      if (formatted.statusCode === 429 || formatted.statusCode === 503) {
        console.warn(`Upstream AI limit (${formatted.statusCode}) in /api/ai/next-steps: ${formatted.message}`);
      } else {
        console.error('Error in /api/ai/next-steps:', error);
      }
      res.status(formatted.statusCode).json({
        error: formatted.message,
        retryAfterSeconds: formatted.retryAfterSeconds,
        isDailyQuota: formatted.isDailyQuota,
      });
    }
  });

  // Never let unmatched /api/* requests or API errors fall through to HTML SPA fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api')) {
      const errObj = err as {
        status?: number;
        statusCode?: number;
        type?: string;
        message?: string;
      };
      const status =
        typeof errObj?.statusCode === 'number'
          ? errObj.statusCode
          : typeof errObj?.status === 'number'
          ? errObj.status
          : 500;
      const message =
        errObj?.type === 'entity.parse.failed'
          ? 'Invalid JSON request payload.'
          : errObj?.type === 'entity.too.large'
          ? 'Request payload exceeds the 1MB size limit.'
          : errObj?.message || 'Internal API error.';
      res.status(status).json({ error: message });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Case Assist server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Case Assist server:', err);
  process.exit(1);
});
