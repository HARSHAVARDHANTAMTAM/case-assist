import type { ProfessionalProfile } from '../types/case';
import { resolveDynamicIndiaOfficialById } from '../data/indiaLocations';

export interface OfficialContactMeta {
  id: string;
  name: string;
  roleType: 'lawyer' | 'police';
  badgeOrBarId: string;
  phone: string;
  email: string;
  officeLocation: string;
  stationNumber?: string;
}

export const OFFICIAL_CONTACTS_FALLBACK: OfficialContactMeta[] = [
  {
    id: 'prof_adv_meera_nair',
    name: 'Adv. Meera Nair',
    roleType: 'lawyer',
    badgeOrBarId: 'BAR/DL/4829/2018',
    phone: '+91 11-4089-2210',
    email: 'meera.nair@caseassist-chambers.in',
    officeLocation: 'Chamber 412, High Court Lawyers Block-II, New Delhi',
  },
  {
    id: 'prof_adv_arjun_deshmukh',
    name: 'Adv. Arjun Deshmukh',
    roleType: 'lawyer',
    badgeOrBarId: 'BAR/MH/6194/2016',
    phone: '+91 22-4890-3345',
    email: 'arjun.deshmukh@caseassist-chambers.in',
    officeLocation: 'Suite 208, Fort Legal Chambers, Mumbai',
  },
  {
    id: 'prof_insp_ks_raghavan',
    name: 'Insp. K.S. Raghavan, IPS',
    roleType: 'police',
    badgeOrBarId: 'IPS-TN-2014-884',
    phone: '112 / +91 11-2349-0100',
    email: 'io.raghavan@police-grievance.gov.in',
    officeLocation: 'Central Grievance & Zero-FIR Cell, Police HQ Desk',
    stationNumber: 'PS-HQ-100',
  },
  {
    id: 'prof_cyber_liaison_cell',
    name: 'Cyber Crime Liaison Desk',
    roleType: 'police',
    badgeOrBarId: 'NCCRP-1930-UNIT',
    phone: '1930 / +91 11-2089-1930',
    email: 'cybercell.1930@police-grievance.gov.in',
    officeLocation: 'National Cyber Fraud Freeze & Financial Desk (1930)',
    stationNumber: 'PS-CYBER-1930',
  },
  {
    id: 'prof_safety_harassment_desk',
    name: 'Special Protection & Harassment Desk',
    roleType: 'police',
    badgeOrBarId: 'SPU-181-CELL',
    phone: '181 / 112 / +91 11-2337-9181',
    email: 'protection.desk@police-grievance.gov.in',
    officeLocation: 'District Special Protection & Anti-Stalking Unit',
    stationNumber: 'PS-SPU-181',
  },
];

export function enrichProfessionalWithContacts(
  prof: ProfessionalProfile
): ProfessionalProfile {
  const match =
    OFFICIAL_CONTACTS_FALLBACK.find((m) => m.id === prof.id) ||
    OFFICIAL_CONTACTS_FALLBACK.find(
      (m) => m.name.toLowerCase() === prof.name.toLowerCase()
    );
  if (!match) return prof;
  return {
    ...prof,
    phone: prof.phone || match.phone,
    email: prof.email || match.email,
    badgeOrBarId: prof.badgeOrBarId || match.badgeOrBarId,
    officeLocation: prof.officeLocation || match.officeLocation,
  };
}

export function resolveOfficialContactByNameOrId(
  nameOrId: string | undefined,
  roleType: 'lawyer' | 'police',
  professionals: ProfessionalProfile[] = []
): OfficialContactMeta | null {
  const raw = (nameOrId || '').trim();
  const needle = raw.toLowerCase();
  if (raw) {
    const dyn = resolveDynamicIndiaOfficialById(raw);
    if (dyn && dyn.roleType === roleType) {
      return {
        id: dyn.id,
        name: dyn.name,
        roleType,
        badgeOrBarId: dyn.badgeOrBarId || '',
        phone: dyn.phone || '',
        email: dyn.email || '',
        officeLocation: dyn.officeLocation || dyn.jurisdiction,
        stationNumber: 'stationNumber' in dyn ? dyn.stationNumber : undefined,
      };
    }

    const fromProfs = professionals.find(
      (p) =>
        p.roleType === roleType &&
        (p.id.toLowerCase() === needle || p.name.toLowerCase() === needle)
    );
    if (fromProfs) {
      const enriched = enrichProfessionalWithContacts(fromProfs);
      if (enriched.phone || enriched.email || enriched.badgeOrBarId) {
        return {
          id: enriched.id,
          name: enriched.name,
          roleType,
          badgeOrBarId: enriched.badgeOrBarId || '',
          phone: enriched.phone || '',
          email: enriched.email || '',
          officeLocation: enriched.officeLocation || enriched.jurisdiction,
        };
      }
    }

    const fromFallback = OFFICIAL_CONTACTS_FALLBACK.find(
      (m) =>
        m.roleType === roleType &&
        (m.id.toLowerCase() === needle ||
          m.name.toLowerCase() === needle ||
          needle.includes(m.name.toLowerCase()))
    );
    if (fromFallback) return fromFallback;
  }

  if (needle.includes('police command desk') || needle.includes('100')) {
    return OFFICIAL_CONTACTS_FALLBACK[2];
  }
  if (needle.includes('advocate legal counsel')) {
    return OFFICIAL_CONTACTS_FALLBACK[0];
  }
  return null;
}
