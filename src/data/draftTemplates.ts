import type {
  ComplaintCategory,
  ComplaintRelation,
  ComplaintUrgency,
  RecommendedAuthority,
} from '../types/case';

export type DraftRecipientType =
  | 'cyber_crime_complaint'
  | 'cyber_social_abuse'
  | 'bank_fraud_dispute'
  | 'police_fir'
  | 'harassment_complaint'
  | 'domestic_violence_complaint'
  | 'lost_stolen_property'
  | 'posh_icc_complaint'
  | 'labor_wage_complaint'
  | 'legal_notice'
  | 'consumer_complaint'
  | 'property_tenancy_notice'
  | 'municipal_rti_complaint'
  | 'other_general_complaint';

export type DraftFormatGroup =
  | 'Cyber & Banking'
  | 'Police & Protection'
  | 'Workplace & Labor'
  | 'Legal, Consumer & Civic';

export interface DraftFormatOption {
  value: DraftRecipientType;
  label: string;
  group: DraftFormatGroup;
  aiFormatLabel: string;
  aiTailoredInstructions: string;
  recipientHeader: string;
  defaultPrayer: string;
}

export const DRAFT_FORMAT_GROUPS: DraftFormatGroup[] = [
  'Cyber & Banking',
  'Police & Protection',
  'Workplace & Labor',
  'Legal, Consumer & Civic',
];

export const DRAFT_FORMAT_OPTIONS: DraftFormatOption[] = [
  {
    value: 'cyber_crime_complaint',
    label: 'Cyber Crime Cell / NCRP (1930) Complaint',
    group: 'Cyber & Banking',
    aiFormatLabel:
      'Cyber Crime Police Station / National Cyber Crime Reporting Portal (NCRP 1930) Formal Complaint',
    aiTailoredInstructions:
      'Address to the Officer-in-Charge, Cyber Crime Police Station / Nodal Cyber Cell. Include dedicated structured lines for Transaction/UTR Reference, Fraudster Phone/UPI/Website/Handle, Amount Lost, and request immediate lien-marking/account freeze under BNSS Section 106, IT Act Sections 66C/66D, and BNS Section 318(4).',
    recipientHeader:
      'To,\nThe Officer-in-Charge,\nCyber Crime Police Station / District Cyber Cell,\n[District, State]',
    defaultPrayer:
      'Kindly register an FIR / Cyber Crime Complaint, trace the suspect digital identifiers (UPI ID, bank accounts, IP logs, phone numbers), issue immediate lien/freeze orders on the fraudulent beneficiary accounts, and initiate steps to recover the defrauded amount.',
  },
  {
    value: 'cyber_social_abuse',
    label: 'Social Media Abuse, Morphed Media & Sextortion Complaint',
    group: 'Cyber & Banking',
    aiFormatLabel:
      'Cyber Crime & Grievance Officer Complaint for Online Harassment, Impersonation, Morphed Content or Extortion',
    aiTailoredInstructions:
      'Address to Cyber Crime Police Station (with copy to Platform Grievance Officer under IT Rules 2021). Cite IT Act Sections 66E, 67/67A, and BNS Sections 78, 308, 351. Request urgent takedown/URL preservation, IP log retention, and offender identification.',
    recipientHeader:
      'To,\nThe Officer-in-Charge, Cyber Crime Police Station,\n& The Grievance Officer (Intermediary Platform),\n[District, State]',
    defaultPrayer:
      'Kindly register a criminal case, direct the intermediary social media/messaging platforms to immediately remove the offending URLs/content and preserve all IP/account logs, and initiate prosecution against the perpetrator.',
  },
  {
    value: 'bank_fraud_dispute',
    label: 'Bank / UPI Unauthorized Transaction & Freeze Dispute',
    group: 'Cyber & Banking',
    aiFormatLabel:
      'Bank Branch Manager / Nodal Grievance Officer & RBI Ombudsman Unauthorized Transaction Dispute Letter',
    aiTailoredInstructions:
      'Address to the Branch Manager and Principal Nodal Officer of the Bank/Payment App (referencing NCRP 1930 ticket if any). Cite RBI Master Circular on Customer Protection (Zero/Limited Liability in Unauthorized Electronic Banking Transactions) and request immediate shadow-block/chargeback and reversal.',
    recipientHeader:
      'To,\nThe Branch Manager & Principal Nodal Officer,\n[Bank / Payment Service Provider Name],\n[Branch & City]',
    defaultPrayer:
      'Kindly freeze/mark lien on the disputed transaction immediately, register this unauthorized debit dispute under RBI Customer Protection guidelines for zero-liability shadow credit/reversal, and issue a written acknowledgment with complaint reference number.',
  },
  {
    value: 'police_fir',
    label: 'Police Station Complaint / FIR Request',
    group: 'Police & Protection',
    aiFormatLabel:
      'Station House Officer (Police) Complaint / FIR Registration Request under BNSS Section 173',
    aiTailoredInstructions:
      'Address to the Station House Officer (SHO) of the local Police Station. Cite BNSS Section 173 for mandatory cognizable offense registration (or Zero FIR where applicable) along with specific BNS provisions.',
    recipientHeader:
      'To,\nThe Station House Officer (SHO),\n[Police Station Name],\n[District, State]',
    defaultPrayer:
      'Kindly register a First Information Report (FIR) under the applicable statutory provisions, provide a free copy of the FIR as mandated under BNSS Section 173, and conduct a prompt investigation.',
  },
  {
    value: 'harassment_complaint',
    label: 'Harassment, Stalking & Protection Complaint',
    group: 'Police & Protection',
    aiFormatLabel:
      'Police Harassment, Stalking & Personal Safety Protection / Restraining Complaint',
    aiTailoredInstructions:
      'Address to the Station House Officer / Women & Safety Help Desk. Emphasize immediate safety threat, date-wise incident pattern, witness/CCTV preservation, and BNS Sections 78 (Stalking) & 351 (Criminal Intimidation).',
    recipientHeader:
      'To,\nThe Station House Officer (SHO) / Women Help Desk,\n[Police Station Name],\n[District, State]',
    defaultPrayer:
      'Kindly take immediate preventive and penal action against the accused, ensure personal safety and protection for the victim/complainant, preserve nearby CCTV/electronic records, and register an FIR accordingly.',
  },
  {
    value: 'domestic_violence_complaint',
    label: 'Domestic Violence & Family Protection Application',
    group: 'Police & Protection',
    aiFormatLabel:
      'Protection Officer / Magistrate / Police Complaint under Protection of Women from Domestic Violence Act (PWDVA 2005) & BNS',
    aiTailoredInstructions:
      'Address to the Protection Officer / Station House Officer / Women Cell. Cite PWDVA 2005 Sections 12, 18 (Protection Order), 19 (Residence Order), 20 (Monetary Relief) and BNS Section 85 where cruelty applies. Keep tone protective, factual, and clear.',
    recipientHeader:
      'To,\nThe Protection Officer (PWDVA) / Officer-in-Charge (Women Cell),\n[District, State]',
    defaultPrayer:
      'Kindly record a Domestic Incident Report (DIR), provide immediate safety and shelter/medical assistance if needed, and initiate protection, residence, and maintenance proceedings under the applicable law.',
  },
  {
    value: 'lost_stolen_property',
    label: 'Theft, Snatching or Stolen Device / Property Report',
    group: 'Police & Protection',
    aiFormatLabel:
      'Police Complaint for Theft, Snatching, or Stolen Mobile/Laptop/Vehicle/Documents (CEIR & Insurance Eligible)',
    aiTailoredInstructions:
      'Address to the Station House Officer. Include structured identifiers for stolen item details (Serial/IMEI number, Vehicle Registration/Chassis No., Value, Document Numbers) and cite BNS Section 303/304 (Theft/Snatching) so the report supports CEIR blocking and insurance claims.',
    recipientHeader:
      'To,\nThe Station House Officer (SHO),\n[Police Station Name],\n[District, State]',
    defaultPrayer:
      'Kindly register an FIR/Lost-Stolen Property Report for the described items, trace/block the device IMEI or asset identifiers, and issue an official stamped copy for CEIR blocking and insurance/replacement formalities.',
  },
  {
    value: 'posh_icc_complaint',
    label: 'Workplace Harassment (POSH / ICC) Grievance',
    group: 'Workplace & Labor',
    aiFormatLabel:
      'Workplace Harassment Complaint to Internal Complaints Committee (ICC) / HR under POSH Act 2013',
    aiTailoredInstructions:
      'Address to the Presiding Officer, Internal Complaints Committee (ICC) & Head of Human Resources. Cite POSH Act 2013 Section 9, request strict confidentiality under Section 16, interim relief/reassignment under Section 12, and non-retaliation.',
    recipientHeader:
      'To,\nThe Presiding Officer, Internal Complaints Committee (ICC),\n& Head of Human Resources,\n[Employer / Organization Name]',
    defaultPrayer:
      'Kindly initiate a formal confidential inquiry under the POSH Act 2013 within the statutory timeline, grant interim protective measures to prevent workplace contact or retaliation, and take appropriate disciplinary action.',
  },
  {
    value: 'labor_wage_complaint',
    label: 'Unpaid Salary, Employment & Labor Grievance',
    group: 'Workplace & Labor',
    aiFormatLabel:
      'Formal Demand & Labour Commissioner Complaint for Withheld Salary, Dues, Notice Pay or Relieving Documents',
    aiTailoredInstructions:
      'Address to the Employer / HR Director with copy to the Assistant Labour Commissioner. Include itemized dues (salary months, gratuity/leave encashment, experience/relieving letter) and cite Payment of Wages Act / Industrial Disputes / Code on Wages.',
    recipientHeader:
      'To,\nThe Managing Director / Head of HR,\n[Company Name]\n(Copy to: The Assistant Labour Commissioner, [District])',
    defaultPrayer:
      'Kindly release all pending salary arrears, statutory dues, and relieving/experience documents within 7 days of receipt, failing which appropriate recovery proceedings shall be initiated before the Labour Authority.',
  },
  {
    value: 'legal_notice',
    label: 'Formal Advocate / Legal Notice',
    group: 'Legal, Consumer & Civic',
    aiFormatLabel: 'Formal Pre-Litigation Advocate / Legal Notice Draft',
    aiTailoredInstructions:
      'Format as a formal pre-litigation Legal Notice stating clear factual chronology, breach of statutory/contractual obligations, specific monetary or corrective demand, and a 15-day compliance ultimatum before civil/criminal proceedings.',
    recipientHeader:
      'LEGAL NOTICE (BY REGISTERED POST / EMAIL)\nTo,\n[Opposite Party Name & Address]',
    defaultPrayer:
      'You are hereby called upon to comply with the aforesaid lawful demands and rectify the breach within 15 days of receipt of this notice, failing which appropriate civil and criminal legal proceedings shall be initiated at your sole risk and cost.',
  },
  {
    value: 'consumer_complaint',
    label: 'Consumer Commission / E-Commerce Grievance',
    group: 'Legal, Consumer & Civic',
    aiFormatLabel:
      'District Consumer Disputes Redressal Commission Formal Complaint under Consumer Protection Act 2019',
    aiTailoredInstructions:
      'Address to the Hon’ble President and Members, District Consumer Disputes Redressal Commission (and Grievance Officer of Seller/Brand). Cite Consumer Protection Act 2019 (deficiency in service / defective goods / unfair trade practice), include Order/Invoice details, refund, interest, and compensation for mental agony.',
    recipientHeader:
      'BEFORE THE HON’BLE DISTRICT CONSUMER DISPUTES REDRESSAL COMMISSION,\n[District, State]',
    defaultPrayer:
      'Kindly direct the Opposite Party to refund the full invoice amount with interest (or replace the defective product), pay fair compensation for harassment and mental agony, and reimburse litigation costs.',
  },
  {
    value: 'property_tenancy_notice',
    label: 'Property, Security Deposit & Tenancy Notice',
    group: 'Legal, Consumer & Civic',
    aiFormatLabel:
      'Formal Property, Rental Security Deposit Refund or Tenancy Dispute Notice / Rent Authority Complaint',
    aiTailoredInstructions:
      'Address to the Landlord / Builder / Opposite Party (or Rent Authority). Reference lease/sale agreement dates, handover/inspection status, withheld security deposit or unlawful interference, and specify a 15-day settlement window.',
    recipientHeader:
      'To,\n[Landlord / Builder / Opposite Party Name],\n[Property Address / Office Address]',
    defaultPrayer:
      'Kindly refund the wrongfully withheld security deposit / rectify the property breach within 15 days along with written settlement details, failing which recovery and statutory proceedings before the Rent Authority / Civil Court shall follow.',
  },
  {
    value: 'municipal_rti_complaint',
    label: 'Civic / Municipal Grievance & RTI Application',
    group: 'Legal, Consumer & Civic',
    aiFormatLabel:
      'Civic / Municipal Commissioner Grievance or Right to Information (RTI Act 2005) Formal Application',
    aiTailoredInstructions:
      'Address to the Municipal Commissioner / Public Information Officer (PIO). Use numbered points specifying the civic grievance or exact official records/inspection timeline sought within the statutory 30-day period.',
    recipientHeader:
      'To,\nThe Municipal Commissioner / Public Information Officer (PIO),\n[Municipal Corporation / Public Authority],\n[District, State]',
    defaultPrayer:
      'Kindly inspect and redress the cited civic grievance / furnish certified information point-wise within the statutory period and provide an official grievance tracking acknowledgment.',
  },
  {
    value: 'other_general_complaint',
    label: 'Other / General Petition & Formal Representation',
    group: 'Legal, Consumer & Civic',
    aiFormatLabel:
      'Formal Citizen Grievance / General Legal Representation to Competent Authority',
    aiTailoredInstructions:
      'Address to the appropriate Competent Authority / Officer-in-Charge / Legal Counsel based on the facts. Clearly state chronology, specific grievance, applicable legal/statutory principles, and exact relief sought.',
    recipientHeader:
      'To,\nThe Competent Authority / Officer-in-Charge,\n[Relevant Department / Police Station / Legal Forum],\n[District, State]',
    defaultPrayer:
      'Kindly take cognizance of the facts stated above, initiate appropriate inquiry/remedial action in accordance with law, and provide written confirmation of the steps taken.',
  },
];

export interface FormDraftPreset {
  id: string;
  group: 'Cyber Crime' | 'Police & Safety' | 'Financial & Work' | 'Property & Consumer' | 'Other';
  label: string;
  description: string;
  category: ComplaintCategory;
  urgency: ComplaintUrgency;
  authority: RecommendedAuthority;
  recipientType: DraftRecipientType;
  defaultTitle: string;
  summaryTemplate: string;
  sections: string;
  evidence: string;
}

export const FORM_DRAFT_PRESETS: FormDraftPreset[] = [
  {
    id: 'cyber_upi_scam',
    group: 'Cyber Crime',
    label: 'UPI / Banking KYC Scam',
    description: 'Fraudulent collect request, OTP/APK scam, or fake customer-care debit',
    category: 'Cyber Fraud',
    urgency: 'Emergency',
    authority: 'both',
    recipientType: 'cyber_crime_complaint',
    defaultTitle: 'Unauthorized UPI / Online Banking Fraud & Lien Freeze Request',
    summaryTemplate:
      'On [Date & Time], an unknown caller/sender impersonating [Bank/App/Officer] induced a fraudulent transfer of Rs. [Amount] from my account via [UPI/NetBanking/Card]. Transaction UTR/Reference No.: [UTR Number], Suspect Phone/UPI ID: [Suspect ID]. Immediate cyber cell freeze on NCRP 1930 is requested.',
    sections:
      'BNS Section 318(4) — Cheating and dishonestly inducing delivery of property\nIT Act Section 66C — Identity theft\nIT Act Section 66D — Cheating by personation using computer resource\nBNSS Section 106 — Power to seize/freeze proceeds of crime',
    evidence:
      'Bank / UPI transaction receipt with 12-digit UTR number\nBank statement highlighting disputed debit\nSuspect phone number, UPI ID, or SMS/WhatsApp screenshots\nNCRP 1930 acknowledgment number (if already reported)',
  },
  {
    id: 'cyber_phishing_hack',
    group: 'Cyber Crime',
    label: 'Account Hack / Phishing / Job Scam',
    description: 'Telegram/task scam, hacked social/email account, or fake investment app',
    category: 'Cyber Fraud',
    urgency: 'High',
    authority: 'both',
    recipientType: 'cyber_crime_complaint',
    defaultTitle: 'Online Phishing, Account Compromise & Digital Extortion/Fraud Complaint',
    summaryTemplate:
      'On [Date], my [Email / Social Media / Trading / Wallet] account was compromised or targeted via a fraudulent link/platform ([URL / App Name]), resulting in [unauthorized access / financial loss of Rs. Amount]. Suspect account handles/URLs: [Details].',
    sections:
      'IT Act Section 43 & 66 — Unauthorized access and computer-related offense\nIT Act Section 66C — Identity theft\nIT Act Section 66D — Cheating by personation using computer resource\nBNS Section 318 — Cheating',
    evidence:
      'URLs, app APK/links, and suspect Telegram/WhatsApp handles\nLogin alert emails or unknown IP/device session screenshots\nPayment screenshots and beneficiary bank/UPI details\nComplete chat history exported with timestamps',
  },
  {
    id: 'cyber_blackmail_morphed',
    group: 'Cyber Crime',
    label: 'Cyberstalking / Morphed Media / Sextortion',
    description: 'Fake profiles, leaked/morphed photos, threats, or online blackmail',
    category: 'Harassment & Abuse',
    urgency: 'Emergency',
    authority: 'both',
    recipientType: 'cyber_social_abuse',
    defaultTitle: 'Cyberstalking, Privacy Violation & Online Extortion Complaint',
    summaryTemplate:
      'Since [Start Date], an unknown/known individual operating [Account Handle / Phone Number] has been threatening, stalking, and circulating or threatening to circulate private/morphed content while demanding [Money / Compliance]. Immediate platform takedown and cyber investigation are requested.',
    sections:
      'BNS Section 78 — Stalking (electronic monitoring)\nIT Act Section 66E — Violation of privacy\nIT Act Section 67 / 67A — Publishing obscene or sexually explicit electronic material\nBNS Section 308 & 351 — Extortion and Criminal Intimidation',
    evidence:
      'Unedited screenshots showing full profile URL, handle & timestamps\nCall logs, voice recordings, or extortion demand messages\nURLs of offending posts for immediate takedown\nPayment trail if any extortion amount was transferred',
  },
  {
    id: 'bank_unauthorized_chargeback',
    group: 'Financial & Work',
    label: 'Bank Unauthorized Debit & Freeze',
    description: 'Formal bank nodal officer & RBI zero-liability dispute letter',
    category: 'Financial & Banking',
    urgency: 'Emergency',
    authority: 'both',
    recipientType: 'bank_fraud_dispute',
    defaultTitle: 'Unauthorized Electronic Banking Transaction Dispute & Chargeback Request',
    summaryTemplate:
      'On [Date & Time], unauthorized transaction(s) totaling Rs. [Amount] (Reference/UTR: [ID]) occurred on my Account No. [Last 4 Digits] without my consent. I am reporting this immediately under RBI Customer Protection guidelines for shadow reversal and beneficiary freeze.',
    sections:
      'RBI Master Circular (DBR.No.Leg.BC.78/09.07.005/2017-18) — Zero/Limited Customer Liability\nBNS Section 318 — Cheating\nIT Act Section 66C & 66D — Electronic identity & personation fraud',
    evidence:
      'SMS/email debit alert timestamps\nBank passbook/statement showing disputed entries\nCard/UPI block acknowledgment reference\nCybercrime 1930 / local police acknowledgment copy',
  },
  {
    id: 'workplace_posh',
    group: 'Financial & Work',
    label: 'Workplace Harassment (POSH / ICC)',
    description: 'Confidential grievance to Internal Complaints Committee & HR',
    category: 'Harassment & Abuse',
    urgency: 'High',
    authority: 'both',
    recipientType: 'posh_icc_complaint',
    defaultTitle: 'Workplace Sexual Harassment & Hostile Conduct Complaint (POSH Act)',
    summaryTemplate:
      'During my employment as [Role] at [Organization], [Respondent Name & Designation] subjected me to repeated unwelcome remarks, messages, or intimidating conduct on [Dates/Locations] despite clear objections. I request confidential ICC inquiry and interim protection.',
    sections:
      'POSH Act 2013 Section 9 — Complaint to Internal Complaints Committee (ICC)\nPOSH Act 2013 Section 12 & 16 — Interim relief and strict confidentiality\nBNS Section 75 — Sexual Harassment\nBNS Section 79 — Word, gesture or act intended to insult modesty',
    evidence:
      'Screenshots of inappropriate messages, chats, or late-night emails\nDate, time, and location log of each workplace incident\nWitness names or colleague statements\nPrior HR or manager escalation emails',
  },
  {
    id: 'report_harassment_stalking',
    group: 'Police & Safety',
    label: 'Report Harassment / Stalking',
    description: 'Urgent online or offline harassment, threats, stalking, or personal abuse',
    category: 'Harassment & Abuse',
    urgency: 'Emergency',
    authority: 'both',
    recipientType: 'harassment_complaint',
    defaultTitle: 'Harassment, Stalking & Immediate Personal Safety Complaint',
    summaryTemplate:
      'Since [Date], [Accused Name / Account Handle / Unknown Person] has been subjecting me to repeated harassment, stalking, and threatening conduct ([Describe online/offline incidents]) at/via [Location / Platform], causing grave fear for my safety and dignity. Immediate protective action and FIR registration are requested.',
    sections:
      'BNS Section 78 — Stalking (physical or electronic monitoring)\nBNS Section 351 — Criminal Intimidation\nBNS Section 79 — Word, gesture or act intended to insult modesty\nIT Act Section 66E / 67 — Privacy violation or obscene electronic transmission (if online)',
    evidence:
      'Screenshots of threatening messages, calls, or abusive profiles with timestamps\nDate-wise log of physical or online stalking incidents\nNearby CCTV camera details or witness contact info\nHelpline (112 / 181 / 1930) call or report reference if any',
  },
  {
    id: 'physical_stalking',
    group: 'Police & Safety',
    label: 'Physical Stalking & Intimidation',
    description: 'Repeated following, verbal threats, or personal safety danger',
    category: 'Harassment & Abuse',
    urgency: 'High',
    authority: 'both',
    recipientType: 'harassment_complaint',
    defaultTitle: 'Stalking, Criminal Intimidation & Personal Safety Protection Complaint',
    summaryTemplate:
      'Since [Date], [Accused Name / Unknown Person] has been repeatedly following me near [Locations], issuing verbal/physical threats, and causing severe fear for my safety. Immediate police intervention and protective action are requested.',
    sections:
      'BNS Section 78 — Stalking\nBNS Section 351 — Criminal Intimidation\nBNS Section 74 — Assault or criminal force',
    evidence:
      'Date-wise log of stalking or following incidents\nNearby CCTV camera locations and timestamps\nThreatening calls, voicemails, or SMS logs\nStatements from neighbors, security guards, or witnesses',
  },
  {
    id: 'domestic_protection',
    group: 'Police & Safety',
    label: 'Domestic Violence & Protection',
    description: 'PWDVA Protection Officer / Women Cell safety & residence relief',
    category: 'Domestic & Family',
    urgency: 'Emergency',
    authority: 'both',
    recipientType: 'domestic_violence_complaint',
    defaultTitle: 'Domestic Violence, Cruelty & Immediate Protection Application',
    summaryTemplate:
      'At the shared household in [Address/City], the respondent(s) [Names & Relationship] subjected the aggrieved person to repeated [physical / verbal / emotional / economic] abuse on [Dates]. Immediate Protection Order, Domestic Incident Report (DIR), and safety assistance are sought.',
    sections:
      'Protection of Women from Domestic Violence Act 2005 — Sections 12, 18, 19 & 20\nBNS Section 85 — Cruelty by husband or relatives\nBNS Section 115 / 351 — Voluntarily causing hurt & intimidation',
    evidence:
      'Medical / MLC injury reports or doctor prescriptions\nPhotos, call recordings, or abusive message screenshots\nWitness accounts from neighbors or family members\nMarriage/address proof and prior helpline/181 logs',
  },
  {
    id: 'stolen_device_theft',
    group: 'Police & Safety',
    label: 'Stolen Mobile / Vehicle / Theft FIR',
    description: 'Police report formatted for CEIR IMEI blocking & insurance claim',
    category: 'Criminal & Theft',
    urgency: 'High',
    authority: 'police',
    recipientType: 'lost_stolen_property',
    defaultTitle: 'Theft / Snatching Complaint for Stolen Device, Vehicle or Valuables',
    summaryTemplate:
      'On [Date & Time] near [Exact Spot/Landmark], my [Mobile Phone / Vehicle / Laptop / Valuables] (Model/Registration: [Details], IMEI/Serial No.: [Number], Approx. Value: Rs. [Amount]) was stolen/snatched by unknown person(s). An FIR copy is urgently needed for CEIR blocking and recovery.',
    sections:
      'BNS Section 303(2) — Theft\nBNS Section 304 — Snatching (if forcibly taken)\nBNSS Section 173 — Registration of FIR',
    evidence:
      'Original purchase invoice showing IMEI / Serial / Chassis number\nLast known GPS location or CCTV camera spot details\nSIM block / telecom operator acknowledgment\nCopy of government ID proof',
  },
  {
    id: 'unpaid_salary_labor',
    group: 'Financial & Work',
    label: 'Unpaid Salary & Relieving Letter',
    description: 'Demand notice to employer & Labour Commissioner complaint',
    category: 'Workplace & Labor',
    urgency: 'Standard',
    authority: 'lawyer',
    recipientType: 'labor_wage_complaint',
    defaultTitle: 'Formal Demand for Withheld Salary, Full & Final Dues & Relieving Letter',
    summaryTemplate:
      'I worked as [Designation] with [Company Name] from [Joining Date] to [Last Working Date] after duly serving my notice period. Despite formal handover, the employer has unlawfully withheld salary for [Months] totaling Rs. [Amount] and my relieving/experience certificate.',
    sections:
      'Payment of Wages Act / Code on Wages — Timely disbursement of earned wages\nIndian Contract Act Section 73 — Breach of employment contract\nIndustrial Disputes / Shops & Establishments Act — Statutory dues & documents',
    evidence:
      'Appointment / offer letter and salary slips\nResignation acceptance and notice period completion emails\nAsset handover confirmation & HR follow-up trail\nBank statement showing missed salary credits',
  },
  {
    id: 'consumer_refund_defective',
    group: 'Property & Consumer',
    label: 'Defective Product / Refund Refusal',
    description: 'Consumer Commission complaint for refund & compensation',
    category: 'Consumer Dispute',
    urgency: 'Standard',
    authority: 'lawyer',
    recipientType: 'consumer_complaint',
    defaultTitle: 'Consumer Complaint for Defective Goods / Deficiency in Service & Refund',
    summaryTemplate:
      'On [Purchase Date], I purchased [Product / Service] from [Seller / Brand / Platform] (Order/Invoice No.: [Number]) for Rs. [Amount]. The item/service failed within [Timeframe] and despite repeated tickets ([Ticket IDs]), the seller refused repair, replacement, or refund.',
    sections:
      'Consumer Protection Act 2019 Section 2(11) — Deficiency in service\nConsumer Protection Act 2019 Section 2(47) — Unfair trade practice\nConsumer Protection Act 2019 Section 35 — District Commission complaint',
    evidence:
      'Tax invoice / order confirmation & payment proof\nAuthorized service center job sheet or defect photos/video\nEmail/chat transcripts showing refund or warranty refusal\nWarranty card or product listing screenshot',
  },
  {
    id: 'property_deposit_notice',
    group: 'Property & Consumer',
    label: 'Rental Security Deposit / Property',
    description: 'Formal 15-day notice for withheld deposit or builder/tenant dispute',
    category: 'Property & Tenancy',
    urgency: 'Standard',
    authority: 'lawyer',
    recipientType: 'property_tenancy_notice',
    defaultTitle: 'Legal Notice for Wrongfully Withheld Rental Security Deposit / Property Breach',
    summaryTemplate:
      'Under the [Rental / Sale] Agreement dated [Date] for [Property Address], I vacated and handed over peaceful possession and keys on [Handover Date] without damage. Despite reminders, the landlord/opposite party has withheld my refundable security deposit of Rs. [Amount].',
    sections:
      'Model Tenancy Act / State Rent Control Act — Mandatory return of security deposit\nIndian Contract Act Sections 73 & 74 — Breach of lease/property terms\nTransfer of Property Act — Rights and liabilities of lessor/lessee',
    evidence:
      'Signed rental/lease agreement copy\nSecurity deposit payment receipts or bank transfer proof\nKey handover confirmation & move-out inspection photos/video\nWhatsApp/email reminders sent to landlord/builder',
  },
  {
    id: 'civic_rti_grievance',
    group: 'Property & Consumer',
    label: 'Civic Grievance / RTI Application',
    description: 'Municipal authority complaint or RTI Act 2005 information request',
    category: 'Civic & Municipal',
    urgency: 'Standard',
    authority: 'both',
    recipientType: 'municipal_rti_complaint',
    defaultTitle: 'Formal Civic Grievance / RTI Application for Public Authority Action',
    summaryTemplate:
      'Residents of [Ward / Locality] are facing a persistent civic issue concerning [Unsafe Road / Water Contamination / Illegal Encroachment / Pending Public Record] since [Date]. Despite local complaints ([Ref No.]), no remedial action or official status has been provided.',
    sections:
      'Right to Information Act 2005 Section 6(1) & 7(1) — Citizen right to public records within 30 days\nMunicipal Corporation Act — Statutory duty for public health, sanitation & infrastructure\nBNS Public Nuisance provisions (where hazardous)',
    evidence:
      'Geotagged photos or video of the civic hazard/location\nPrevious municipal complaint numbers or portal screenshots\nSigned neighborhood/RWA representation (if joint)\nCopy of RTI fee receipt / ID (for RTI requests)',
  },
  {
    id: 'other_custom_complaint',
    group: 'Other',
    label: 'Other / Custom Complaint',
    description: 'Any other dispute, personal grievance, or custom legal issue not listed above',
    category: 'Other',
    urgency: 'Standard',
    authority: 'both',
    recipientType: 'other_general_complaint',
    defaultTitle: 'General Grievance & Formal Complaint Representation',
    summaryTemplate:
      'On [Date], regarding [Specify your custom issue/topic], [Describe clearly what happened, who is involved, any financial or personal harm caused, and the specific action or relief you seek].',
    sections:
      'Applicable BNS / BNSS / Civil / Statutory Provisions (based on factual details)',
    evidence:
      'Relevant receipts, agreements, screenshots, or written notices\nPhotos, call logs, or witness details\nCopy of identity/address proof',
  },
];

export function getDraftFormatOption(recipientType: DraftRecipientType): DraftFormatOption {
  return (
    DRAFT_FORMAT_OPTIONS.find((opt) => opt.value === recipientType) || DRAFT_FORMAT_OPTIONS[3]
  );
}

export function getDefaultRecipientForCategory(
  category: ComplaintCategory | string
): DraftRecipientType {
  switch (category) {
    case 'Cyber Fraud':
      return 'cyber_crime_complaint';
    case 'Financial & Banking':
      return 'bank_fraud_dispute';
    case 'Harassment & Abuse':
      return 'harassment_complaint';
    case 'Domestic & Family':
      return 'domestic_violence_complaint';
    case 'Criminal & Theft':
      return 'lost_stolen_property';
    case 'Workplace & Labor':
      return 'labor_wage_complaint';
    case 'Consumer Dispute':
      return 'consumer_complaint';
    case 'Property & Tenancy':
      return 'property_tenancy_notice';
    case 'Civic & Municipal':
      return 'municipal_rti_complaint';
    case 'Other':
      return 'other_general_complaint';
    default:
      return 'police_fir';
  }
}

export interface DraftOutlineParams {
  recipientType: DraftRecipientType;
  title: string;
  category: string;
  incidentDate: string;
  location: string;
  summary: string;
  legalSections: string[];
  evidenceItems: string[];
  complainantName: string;
  complaintRelation: ComplaintRelation;
  relatedPersonName: string;
  citizenPhone: string;
  citizenAddress: string;
}

export function buildStructuredDraftOutline(params: DraftOutlineParams): string {
  const format = getDraftFormatOption(params.recipientType);
  const today = new Date().toISOString().slice(0, 10);
  const effectiveName = params.complainantName.trim() || '[Complainant Full Name]';
  const effectivePhone = params.citizenPhone.trim() || '[Citizen Phone Number]';
  const effectiveAddress = params.citizenAddress.trim() || '[Citizen Residential Address]';
  const effectiveTitle = params.title.trim() || `${params.category} Formal Complaint`;
  const effectiveDate = params.incidentDate.trim() || '[Incident Date & Time]';
  const effectiveLocation = params.location.trim() || '[Incident Location / Platform]';
  const effectiveSummary =
    params.summary.trim() ||
    '[Provide chronological factual details, involved party names/identifiers, financial loss or harm caused, and immediate context.]';

  const relationLine =
    params.complaintRelation === 'Self'
      ? 'Filing Capacity: Self (Aggrieved Person)'
      : `Filing Capacity: On behalf of ${params.complaintRelation} (${params.relatedPersonName.trim() || '[Affected Person Name]'})`;

  const sectionsBlock =
    params.legalSections.length > 0
      ? params.legalSections.map((s, idx) => `${idx + 1}. ${s}`).join('\n')
      : '1. [Applicable Statutory Sections will be listed here]';

  const evidenceBlock =
    params.evidenceItems.length > 0
      ? params.evidenceItems.map((e, idx) => `${idx + 1}. ${e}`).join('\n')
      : '1. [Attach supporting receipts, screenshots, or documents]';

  return [
    format.recipientHeader,
    '',
    `Date: ${today}`,
    `Subject: Formal Complaint / Representation regarding ${effectiveTitle} (${params.category})`,
    '',
    'Respected Sir / Madam,',
    '',
    `I, ${effectiveName}, residing at ${effectiveAddress} (Contact: ${effectivePhone}; ${relationLine}), respectfully submit this formal complaint for your urgent cognizance and necessary action:`,
    '',
    '1. BRIEF FACTS & INCIDENT DETAILS:',
    `- Date & Time of Incident: ${effectiveDate}`,
    `- Place / Digital Platform: ${effectiveLocation}`,
    `- Summary of Facts: ${effectiveSummary}`,
    '',
    '2. APPLICABLE LEGAL PROVISIONS:',
    sectionsBlock,
    '',
    '3. ENCLOSED / AVAILABLE EVIDENCE:',
    evidenceBlock,
    '',
    '4. PRAYER / ACTION REQUESTED:',
    format.defaultPrayer,
    '',
    'Thanking you,',
    '',
    'Yours faithfully,',
    `Signature: _______________________`,
    `Name: ${effectiveName}`,
    relationLine,
    `Phone: ${effectivePhone}`,
    `Address: ${effectiveAddress}`,
  ].join('\n');
}
