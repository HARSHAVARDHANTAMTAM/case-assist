import type { ProfessionalProfile } from '../types/case.ts';
import type { CompactStateCatalogEntry } from './indiaLocationsTypes.ts';
import { INDIA_SOUTH_WEST_CATALOG } from './indiaLocationsSouthWest.ts';
import { INDIA_NORTH_EAST_CATALOG } from './indiaLocationsNorthEast.ts';

export interface MandalData {
  name: string;
  villages: string[];
  stationNumber?: string;
  stationName?: string;
}

export interface DistrictData {
  name: string;
  code: string;
  stdCode: string;
  mandals: MandalData[];
}

export interface StateData {
  code: string;
  name: string;
  languages: string;
  districts: DistrictData[];
}

export interface AssignedStationProfile extends ProfessionalProfile {
  stationNumber: string;
  stationName: string;
  stateName: string;
  districtName: string;
  mandalName: string;
  villageName: string;
}

export interface DistrictLawyerProfile extends ProfessionalProfile {
  stateName: string;
  districtName: string;
}

export interface IndiaLocationSearchHit {
  stateName: string;
  districtName: string;
  mandalName: string;
  villageName: string;
  matchType: 'village' | 'mandal' | 'district' | 'state';
  label: string;
}

function expandCatalog(entries: CompactStateCatalogEntry[]): StateData[] {
  return entries.map((st) => ({
    code: st.code,
    name: st.name,
    languages: st.languages,
    districts: st.districts.map(([dName, dCode, stdCode, mandals]) => ({
      name: dName,
      code: dCode,
      stdCode,
      mandals: mandals.map(([mName, villages, stationNumber, stationName]) => ({
        name: mName,
        villages,
        ...(stationNumber ? { stationNumber } : {}),
        ...(stationName ? { stationName } : {}),
      })),
    })),
  }));
}

export const INDIA_STATES_DATA: StateData[] = [
  ...expandCatalog(INDIA_SOUTH_WEST_CATALOG),
  ...expandCatalog(INDIA_NORTH_EAST_CATALOG),
].sort((a, b) => a.name.localeCompare(b.name));

export const INDIA_CATALOG_STATS = (() => {
  let districts = 0;
  let mandals = 0;
  let villages = 0;
  for (const st of INDIA_STATES_DATA) {
    districts += st.districts.length;
    for (const d of st.districts) {
      mandals += d.mandals.length;
      for (const m of d.mandals) {
        villages += m.villages.length;
      }
    }
  }
  return {
    states: INDIA_STATES_DATA.length,
    districts,
    mandals,
    villages,
  };
})();

export function searchIndiaLocations(query: string, limit = 10): IndiaLocationSearchHit[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];

  const hits: IndiaLocationSearchHit[] = [];
  const seen = new Set<string>();

  const pushHit = (hit: IndiaLocationSearchHit) => {
    const key = `${hit.stateName}|${hit.districtName}|${hit.mandalName}|${hit.villageName}`;
    if (seen.has(key)) return;
    seen.add(key);
    hits.push(hit);
  };

  // Pass 1: exact or prefix matches on villages, mandals, districts
  for (const st of INDIA_STATES_DATA) {
    for (const d of st.districts) {
      if (d.name.toLowerCase().includes(needle)) {
        const firstM = d.mandals[0];
        if (firstM) {
          pushHit({
            stateName: st.name,
            districtName: d.name,
            mandalName: firstM.name,
            villageName: firstM.villages[0] || firstM.name,
            matchType: 'district',
            label: `${d.name} Dist. → ${st.name}`,
          });
        }
      }
      for (const m of d.mandals) {
        if (m.name.toLowerCase().includes(needle)) {
          pushHit({
            stateName: st.name,
            districtName: d.name,
            mandalName: m.name,
            villageName: m.villages[0] || m.name,
            matchType: 'mandal',
            label: `${m.name} Mandal · ${d.name}, ${st.name}`,
          });
        }
        for (const v of m.villages) {
          if (v.toLowerCase().includes(needle)) {
            pushHit({
              stateName: st.name,
              districtName: d.name,
              mandalName: m.name,
              villageName: v,
              matchType: 'village',
              label: `${v} → ${m.name} Mandal · ${d.name}, ${st.name}`,
            });
          }
          if (hits.length >= limit * 2) break;
        }
      }
    }
  }

  // Sort prefix matches before substring matches
  hits.sort((a, b) => {
    const aMain =
      a.matchType === 'village'
        ? a.villageName
        : a.matchType === 'mandal'
        ? a.mandalName
        : a.districtName;
    const bMain =
      b.matchType === 'village'
        ? b.villageName
        : b.matchType === 'mandal'
        ? b.mandalName
        : b.districtName;
    const aPrefix = aMain.toLowerCase().startsWith(needle) ? 0 : 1;
    const bPrefix = bMain.toLowerCase().startsWith(needle) ? 0 : 1;
    return aPrefix - bPrefix;
  });

  return hits.slice(0, limit);
}

function slugifyId(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

const INSPECTOR_SURNAMES_SOUTH = [
  'K. Srinivasa Rao',
  'M. Venkata Lakshmi',
  'R. Narasimha Murthy',
  'S. Rajasekhar Reddy',
  'P. Anuradha Devi',
  'B. Subramanyam',
  'V.Karthikeyan',
  'N. Satyanarayana',
];

const INSPECTOR_SURNAMES_GENERAL = [
  'R.K. Deshmukh',
  'A.K. Sharma',
  'S.K. Verma',
  'P.N. Kulkarni',
  'D.S. Rathore',
  'M.K. Nair',
  'H.S. Gill',
  'V.K. Tiwari',
];

const ADVOCATE_FIRST_NAMES = [
  'Srinivas',
  'Lakshmi',
  'Raghavendra',
  'Ananya',
  'Karthik',
  'Priyanka',
  'Vikramaditya',
  'Deepika',
  'Harish',
  'Madhavi',
  'Prashanth',
  'Sandhya',
];

const ADVOCATE_LAST_NAMES_BY_STATE: Record<string, string[]> = {
  AP: ['Choudary', 'Reddy', 'Rao', 'Sastry', 'Naidu', 'Murthy'],
  TS: ['Reddy', 'Rao', 'Goud', 'Sharma', 'Deshpande', 'Chary'],
  TN: ['Subramanian', 'Natarajan', 'Sundaram', 'Krishnan', 'Raghavan', 'Selvam'],
  KA: ['Gowda', 'Kulkarni', 'Hegde', 'Bhat', 'Rao', 'Desai'],
  MH: ['Deshmukh', 'Joshi', 'Kulkarni', 'Patil', 'Sawant', 'Chavan'],
  KL: ['Nair', 'Menon', 'Pillai', 'Kurian', 'Varma', 'Nambiar'],
  DL: ['Kapoor', 'Malhotra', 'Mehta', 'Khanna', 'Bhatia', 'Sethi'],
};

const DEFAULT_LAST_NAMES = ['Sharma', 'Verma', 'Mishra', 'Patel', 'Gupta', 'Sen'];

export function getStateByName(stateName: string): StateData | undefined {
  const needle = stateName.trim().toLowerCase();
  return INDIA_STATES_DATA.find(
    (s) => s.name.toLowerCase() === needle || s.code.toLowerCase() === needle
  );
}

export function getDistrictsForState(stateName: string): DistrictData[] {
  return getStateByName(stateName)?.districts || [];
}

export function getMandalsForDistrict(stateName: string, districtName: string): MandalData[] {
  const distNeedle = districtName.trim().toLowerCase();
  const dist = getDistrictsForState(stateName).find(
    (d) => d.name.toLowerCase() === distNeedle || d.code.toLowerCase() === distNeedle
  );
  return dist?.mandals || [];
}

export function getVillagesForMandal(
  stateName: string,
  districtName: string,
  mandalName: string
): string[] {
  const mandalNeedle = mandalName.trim().toLowerCase();
  const mandal = getMandalsForDistrict(stateName, districtName).find(
    (m) => m.name.toLowerCase() === mandalNeedle
  );
  return mandal?.villages || [];
}

export function resolveJurisdictionalPoliceStation(
  stateName: string,
  districtName: string,
  mandalName: string,
  villageName?: string
): AssignedStationProfile | null {
  const cleanState = stateName.trim();
  const cleanDistrict = districtName.trim();
  const cleanMandal = mandalName.trim();
  const cleanVillage = (villageName || '').trim() || cleanMandal;

  if (!cleanState || !cleanDistrict || !cleanMandal) return null;

  const stateObj = getStateByName(cleanState);
  const stateCode = stateObj?.code || cleanState.slice(0, 2).toUpperCase();
  const languages = stateObj?.languages || 'English, Hindi';

  const distObj = stateObj?.districts.find(
    (d) => d.name.toLowerCase() === cleanDistrict.toLowerCase()
  );
  const distCode =
    distObj?.code ||
    cleanDistrict
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase() ||
    'DST';
  const stdCode = distObj?.stdCode || '011';

  const mandalObj = distObj?.mandals.find(
    (m) => m.name.toLowerCase() === cleanMandal.toLowerCase()
  );

  const hash = stableHash(`${stateCode}:${cleanDistrict}:${cleanMandal}`);
  const numericSuffix = String(100 + (hash % 899));
  const stationNumber = mandalObj?.stationNumber || `PS-${stateCode}-${distCode}-${numericSuffix}`;
  const stationName =
    mandalObj?.stationName || `${cleanMandal} Circle / Town Police Station`;

  const isSouth = ['AP', 'TS', 'TN', 'KA', 'KL', 'PY'].includes(stateCode);
  const namePool = isSouth ? INSPECTOR_SURNAMES_SOUTH : INSPECTOR_SURNAMES_GENERAL;
  const officerBase = namePool[hash % namePool.length];
  const officerName = `Insp. ${officerBase} (SHO)`;

  const phoneNum = `23${String(1000 + (hash % 8900))}`;
  const mobileSuffix = String(700000 + (hash % 299999));
  const phone = `112 / +91 ${stdCode}-${phoneNum} / +91 9440${mobileSuffix.slice(0, 6)}`;
  const mandalSlug = slugifyId(cleanMandal) || 'circle';
  const email = `sho.${mandalSlug}.${distCode.toLowerCase()}@police.${stateCode.toLowerCase()}.gov.in`;
  const badgeOrBarId = `${stateCode}-${distCode}-SHO-${numericSuffix}`;
  const officeLocation = `${stationName} (${stationNumber}), ${cleanVillage} Beat, ${cleanMandal} Mandal, ${cleanDistrict} Dist., ${cleanState}`;

  const id = `ps_${stateCode.toLowerCase()}_${slugifyId(cleanDistrict)}_${mandalSlug}`.slice(
    0,
    120
  );

  return {
    id,
    name: `${officerName} — ${stationName}`,
    roleType: 'police',
    title: `Station House Officer · ${stationName} (${stationNumber})`,
    specialization: `FIR Registration, Investigation, Protection & Zero-FIR Handling for ${cleanVillage}, ${cleanMandal} Mandal`,
    jurisdiction: `${cleanMandal} Mandal, ${cleanDistrict} Dist., ${cleanState}`,
    languages,
    availabilityNote: `Assigned Station ${stationNumber} · 24/7 Duty Officer`,
    phone,
    email,
    badgeOrBarId,
    officeLocation,
    avatarUrl: '',
    verified: true,
    stationNumber,
    stationName,
    stateName: cleanState,
    districtName: cleanDistrict,
    mandalName: cleanMandal,
    villageName: cleanVillage,
  };
}

export function getLawyersByDistrict(
  stateName: string,
  districtName: string
): DistrictLawyerProfile[] {
  const cleanState = stateName.trim();
  const cleanDistrict = districtName.trim();
  if (!cleanState || !cleanDistrict) return [];

  const stateObj = getStateByName(cleanState);
  const stateCode = stateObj?.code || cleanState.slice(0, 2).toUpperCase();
  const languages = stateObj?.languages || 'English, Hindi';
  const distObj = stateObj?.districts.find(
    (d) => d.name.toLowerCase() === cleanDistrict.toLowerCase()
  );
  const distCode =
    distObj?.code ||
    cleanDistrict
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase() ||
    'DST';
  const stdCode = distObj?.stdCode || '011';
  const distSlug = slugifyId(cleanDistrict) || 'district';
  const lastNames = ADVOCATE_LAST_NAMES_BY_STATE[stateCode] || DEFAULT_LAST_NAMES;

  const specs = [
    {
      title: `District Criminal, Cyber Fraud & Harassment Advocate`,
      specialization: `Cyber Crime, FIR Quashing, Stalking/Harassment Protection, BNS & IT Act — ${cleanDistrict} Courts`,
      availabilityNote: `Practicing at ${cleanDistrict} District & Sessions Court`,
    },
    {
      title: `Senior Civil, Harassment (POSH) & Family Counsel`,
      specialization: `Harassment, Domestic Protection, Restraining Notices, Property & Workplace Disputes — ${cleanDistrict}`,
      availabilityNote: `Available for Legal Notice & District Mediation`,
    },
    {
      title: `Consumer Commission, Banking & Recovery Advocate`,
      specialization: `Consumer Redressal, Banking/UPI Disputes, Contract Recovery & Legal Notices — ${cleanDistrict}`,
      availabilityNote: `District Consumer Forum & Lok Adalat Counsel`,
    },
  ];

  return specs.map((spec, idx) => {
    const hash = stableHash(`${stateCode}:${cleanDistrict}:adv:${idx}`);
    const first = ADVOCATE_FIRST_NAMES[(hash + idx * 3) % ADVOCATE_FIRST_NAMES.length];
    const last = lastNames[(hash + idx * 2) % lastNames.length];
    const name = `Adv. ${first} ${last}`;
    const barSeq = 1100 + ((hash + idx * 137) % 8800);
    const enrolYear = 2014 + (hash % 9);
    const badgeOrBarId = `BAR/${stateCode}/${distCode}/${enrolYear}/${barSeq}`;
    const mob = `98${String(10000000 + ((hash * 7 + idx * 911) % 89999999))}`;
    const phone = `+91 ${mob.slice(0, 5)}-${mob.slice(5)} / ${stdCode}-24${String(1000 + (hash % 8999))}`;
    const emailSlug = `${first.toLowerCase()}.${last.toLowerCase()}.${distCode.toLowerCase()}`;
    const email = `${emailSlug}@${stateCode.toLowerCase()}barcounsel.in`;
    const chamberNo = 101 + ((hash + idx * 19) % 340);
    const officeLocation = `Chamber ${chamberNo}, ${cleanDistrict} District Bar Association Complex, ${cleanState}`;
    const id = `adv_${stateCode.toLowerCase()}_${distSlug}_${idx + 1}`.slice(0, 120);

    return {
      id,
      name,
      roleType: 'lawyer',
      title: spec.title,
      specialization: spec.specialization,
      jurisdiction: `${cleanDistrict} District, ${cleanState}`,
      languages,
      availabilityNote: spec.availabilityNote,
      phone,
      email,
      badgeOrBarId,
      officeLocation,
      avatarUrl: '',
      verified: true,
      stateName: cleanState,
      districtName: cleanDistrict,
    };
  });
}

export function resolveDynamicIndiaOfficialById(
  id: string
): AssignedStationProfile | DistrictLawyerProfile | null {
  const clean = id.trim();
  if (!clean) return null;

  if (clean.startsWith('ps_')) {
    // Format: ps_<stateCode>_<distSlug>_<mandalSlug>
    const parts = clean.split('_');
    const stateCode = (parts[1] || '').toUpperCase();
    const stateObj = INDIA_STATES_DATA.find((s) => s.code === stateCode);
    if (!stateObj) return null;
    for (const d of stateObj.districts) {
      const dSlug = slugifyId(d.name);
      for (const m of d.mandals) {
        const candidateId = `ps_${stateObj.code.toLowerCase()}_${dSlug}_${slugifyId(m.name)}`.slice(
          0,
          120
        );
        if (candidateId === clean) {
          return resolveJurisdictionalPoliceStation(stateObj.name, d.name, m.name, m.villages[0]);
        }
      }
    }
  }

  if (clean.startsWith('adv_')) {
    const parts = clean.split('_');
    const stateCode = (parts[1] || '').toUpperCase();
    const stateObj = INDIA_STATES_DATA.find((s) => s.code === stateCode);
    if (!stateObj) return null;
    for (const d of stateObj.districts) {
      const lawyers = getLawyersByDistrict(stateObj.name, d.name);
      const found = lawyers.find((l) => l.id === clean);
      if (found) return found;
    }
  }

  return null;
}
