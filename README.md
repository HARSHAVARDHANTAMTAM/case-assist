# Case Assist

**Smart Legal Assistance & Complaint Management Platform**

Case Assist is a full-stack legal intake, statutory analysis, and complaint management application built with React, TypeScript, Tailwind CSS, Express, Google Gemini AI, and Firebase. It guides citizens from initial incident description and applicable legal section identification through formal complaint filing, evidence attachment, liaison coordination with police and advocates, and end-to-end case resolution tracking.

---

## Key Features

### Citizen Workspace
- **AI Legal Intake & Statutory Mapping**: Conversational incident intake powered by Google Gemini (`@google/genai`) that extracts structured case metadata, identifies applicable Indian legal provisions (BNS, BNSS, IT Act, Consumer Protection Act, etc.), assesses urgency, and generates an evidence checklist.
- **Guided Complaint Filing**: Quick-start complaint presets across categories including Cybercrime, Harassment / Stalking, Fraud & Scams, Domestic / Family, Workplace, Property, Consumer, Traffic, and Other, complete with State, District, Mandal/Taluk, and Village location pickers across India.
- **AI Draft & Legal Notice Generation**: Server-side AI drafting for formal complaints, police representations, and legal notices.
- **Case Tracker & Lifecycle Management**: Track active cases (`Submitted`, `Under Review`, `FIR / Station Action`, `Counsel Engaged`, `Resolved`, `Closed`, `Withdrawn`), exchange messages, inspect evidence attachments, and submit formal withdrawal requests with review workflows.
- **Verified Directory**: Browse verified advocates and police liaison desks filtered by jurisdiction, specialization, and location.
- **Dark-First UI with Theme Persistence**: Launches in dark mode by default with an instant Light/Dark toggle persisted to `localStorage`.

### Role-Based Portals & Administration
- **Police Liaison Portal**: Dedicated officer dashboard for reviewing incoming complaints, updating station/FIR references, managing evidence, reviewing citizen withdrawal requests, and tracking separate Resolved vs. Withdrawn case queues.
- **Lawyer Counsel Portal**: Dedicated advocate dashboard for accepting engagements, managing counsel case numbers, reviewing evidence, collaborating via case messages, and tracking resolved and withdrawn matters separately.
- **Database Administration Console**: Protected administrative view for inspecting registered users, case inventories, withdrawal/portal request workflows, and operational analytics.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion
- **Backend**: Node.js (native TypeScript execution), Express 4
- **AI Engine**: `@google/genai` (server-side proxy routes under `/api/ai/*`)
- **Database & Auth**: Firebase Firestore, Firebase Authentication, Firebase Storage (`firebase` v13)

---

## Project Structure

```text
├── index.html                  # App entry HTML, metadata, and dark-first theme bootstrap
├── server.ts                   # Express server, API routes, portal auth, and AI endpoints
├── vite.config.ts              # Vite build & chunking configuration
├── firebase-blueprint.json     # Firestore data schema blueprint
├── firestore.rules             # Firestore security rules
├── storage.rules               # Firebase Storage security rules
├── .env.example                # Environment variable template
└── src/
    ├── App.tsx                 # Main application shell, routing tabs, auth, and theme state
    ├── firebase.ts             # Firebase client SDK initialization
    ├── components/
    │   ├── AIIntakeWorkspace.tsx
    │   ├── FileComplaintView.tsx
    │   ├── CaseTrackerView.tsx
    │   ├── DirectoryView.tsx
    │   ├── PoliceDashboard.tsx
    │   ├── LawyerDashboard.tsx
    │   ├── DatabaseConsoleView.tsx
    │   ├── CaseAttachments.tsx
    │   ├── PortalEvidencePanel.tsx
    │   ├── AuthModal.tsx
    │   ├── PortalLoginModal.tsx
    │   ├── DatabaseLoginModal.tsx
    │   └── ErrorBoundary.tsx
    ├── data/                   # Draft templates and India administrative location catalogs
    ├── services/
    │   └── firestoreService.ts # Firestore queries, directory seeding, and case sync
    └── types/                  # Shared TypeScript interfaces and enums
```

---

## Getting Started

### Prerequisites

- **Node.js** `v22+` (required for running `server.ts` directly in production)
- **npm** (or Bun)
- A **Google Gemini API key**
- A configured **Firebase project** (`firebase-applet-config.json`)

### 1. Clone & Install Dependencies

```bash
git clone <your-repository-url>
cd <repository-folder>
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Google Gemini API key used by server-side `/api/ai/*` routes |
| `APP_URL` | Recommended | Public base URL where the app is hosted |
| `POLICE_PORTAL_PASSWORD` | Optional | Server-side password for the Police Liaison portal (`100`) |
| `LAWYER_PORTAL_PASSWORD` | Optional | Server-side password for the Lawyer Counsel portal (`advocate`) |
| `DATABASE_ADMIN_PASSWORD` | Optional | Server-side password for the Database Administration console |
| `PORTAL_SESSION_SECRET` | Optional | Secret used to sign portal and database admin session tokens |

> **Note**: When portal passwords are left blank during local development, you can set them through the first-run portal setup dialog in the UI. Never commit `.env` or real secrets to version control.

### 3. Run Locally

```bash
npm run dev
```

The Express server with mounted Vite middleware runs on `http://localhost:3000`.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Express + Vite development server on port `3000` |
| `npm run build` | Builds the production frontend bundle into `dist/` |
| `npm run start` | Serves the built frontend and API routes via `node server.ts` |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npx eslint .` | Runs ESLint across application code and Firestore rules |
| `npm run clean` | Removes `dist` and `server.js` build artifacts |

---

## Production Build & Deployment

1. Build the static client assets:
   ```bash
   npm run build
   ```
2. Start the production Node server:
   ```bash
   NODE_ENV=production npm start
   ```
   The server binds to `process.env.PORT` (defaulting to `3000`), serves API routes under `/api/*`, and serves the built SPA from `dist/`.

---

## Security Notes

- **API Key Isolation**: `GEMINI_API_KEY` is used strictly on the backend in `server.ts` and is never exposed to the client bundle.
- **Role-Based Access Control**: Firestore access is governed by `firestore.rules` and `storage.rules`.
- **Separate Portal Credentials**: Police, Lawyer, and Database Admin views use dedicated server-verified authentication tokens held only in React memory.

---

## Disclaimer

Case Assist provides structured AI-assisted legal information and complaint drafting support for informational and administrative coordination purposes. It does not constitute formal legal advice or establish an attorney-client relationship.
