export type CompactMandalTuple = [
  name: string,
  villages: string[],
  stationNumber?: string,
  stationName?: string,
];

export type CompactDistrictTuple = [
  name: string,
  code: string,
  stdCode: string,
  mandals: CompactMandalTuple[],
];

export interface CompactStateCatalogEntry {
  code: string;
  name: string;
  languages: string;
  districts: CompactDistrictTuple[];
}
