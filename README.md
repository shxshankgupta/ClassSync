# ClassSync — Real-Time Collaborative Classroom & Interactive Whiteboard

ClassSync is an open-source, zero-budget, high-performance virtual classroom platform built with **Next.js 16**, **Supabase**, **Yjs CRDTs**, **Fabric.js**, **LiveKit Cloud WebRTC SFU**, **Cloudflare R2**, and **Google Gemini AI**.

---

## 🌟 Features Overview

### 1. Collaborative Whiteboard (Phase 1 & 2)
* **Real-time Vector Drawing**: Smooth freehand pen strokes powered by `perfect-freehand`, geometric shapes (rectangles, ellipses, lines), text editing, and object erasing.
* **CRDT State Synchronization**: Real-time collaborative canvas powered by a custom Node.js WebSocket relay (`ws-relay/`) implementing binary Yjs sync & awareness protocols.
* **Per-Client Undo/Redo**: Scoped `Y.UndoManager` ensuring users only undo their own actions without affecting peer edits.
* **Remote Cursor Awareness**: Live name tag cursor indicators with cursor coordinates broadcasted over WebSockets.
* **Snapshot Persistence**: Periodic and on-disconnect state persistence to Supabase `board_snapshots`.

### 2. Interactive Slides & PDF Presentations (Phase 3)
* **HiDPI PDF Rendering**: In-browser client-side rendering via `pdfjs-dist` ($2\times$ scale) set directly as canvas background.
* **Synchronized Slide Navigation**: Presenter controls page transitions while participants follow automatically.
* **Slide Thumbnails Drawer**: Horizontal carousel with lazy-loaded low-resolution slide previews.
* **Laser Pointer**: Glowing red animated pointer dot with halo ripple effect broadcasted over Yjs awareness.
* **Per-Slide Annotations**: Isolated annotation persistence for each slide page.

### 3. Real-Time Audio/Video & Communication (Phase 4)
* **LiveKit Cloud SFU**: Multi-party WebRTC audio and video streaming with active speaker detection and visual glowing indicators.
* **Media Control Dock**: Toggles for microphone, camera, hand raising, and in-room chat drawer.
* **In-Room Chat**: Ephemeral messaging over Supabase Realtime broadcast channels (`room:code:chat`) with zero database storage overhead.
* **Hand Raising Queue**: Synchronized hand raising queue in the participants sidebar with host moderation actions.

### 4. Breakout Rooms (Phase 5)
* **Sub-Room Creation & Splitting**: Automated random distribution or manual split of participants into 2–5 breakout rooms.
* **Context Isolation**: Independent Yjs whiteboard contexts (`${code}-b-${id}`) and isolated LiveKit audio/video channels.
* **Host Hopping**: Host and co-hosts can seamlessly switch between breakout rooms or return to the main room.
* **Global Broadcasts & Auto-Recall**: Host can broadcast floating notification banners to all rooms and recall all participants when the countdown timer expires.

### 5. Session Recording & Cloudflare R2 Upload (Phase 6)
* **Composite Canvas + Audio Recorder**: In-browser recording combining 30 FPS whiteboard frames with mixed microphone and peer audio.
* **Direct R2 S3 Upload**: Presigned PUT URLs for direct browser-to-Cloudflare R2 video storage without server proxying.
* **Interactive Playback Page (`/session/[id]`)**: HTML5 video player with timestamped interactive transcript. Clicking any transcript line seeks the video to that exact second.

### 6. AI Summaries & Smart Quiz Generator (Phase 7)
* **Gemini AI Summary**: Executive summary, key concepts, action item checklists, and terminology glossaries generated via `gemini-1.5-flash`.
* **Interactive Knowledge Quiz**: 4-choice interactive quiz player with instant feedback, explanations, and score tracking.
* **Study Guide Export**: One-click download of formatted Markdown study notes.

---

## 🛠️ Architecture & Tech Stack

```
                               ┌────────────────────────┐
                               │   Next.js 16 Frontend  │
                               │ (App Router + Tailwind)│
                               └───────────┬────────────┘
                                           │
            ┌──────────────────────────────┼──────────────────────────────┐
            │                              │                              │
            ▼                              ▼                              ▼
┌──────────────────────┐       ┌──────────────────────┐       ┌──────────────────────┐
│  Custom Yjs Relay    │       │     Supabase DB      │       │  LiveKit Cloud SFU   │
│  (Node.js ws-relay)  │       │ (Postgres + RLS + RT)│       │  (WebRTC A/V Audio)  │
└──────────────────────┘       └──────────────────────┘       └──────────────────────┘
            │                              │                              │
            ▼                              ▼                              ▼
┌──────────────────────┐       ┌──────────────────────┐       ┌──────────────────────┐
│   board_snapshots    │       │    Cloudflare R2     │       │   Google Gemini AI   │
│ (Yjs Binary State)   │       │  (S3 Session Videos) │       │ (Summary & Quizzes)  │
└──────────────────────┘       └──────────────────────┘       └──────────────────────┘
```

---

## 🚀 Getting Started

### 1. Prerequisites
* **Node.js**: v20+ recommended
* **Supabase Project**: Free tier at [supabase.com](https://supabase.com)
* **LiveKit Cloud Account**: Free tier at [cloud.livekit.io](https://cloud.livekit.io) (optional for local simulated mode)
* **Cloudflare R2 Bucket**: Free tier at [dash.cloudflare.com](https://dash.cloudflare.com) (optional for local fallback)
* **Google Gemini API Key**: Free tier at [aistudio.google.com](https://aistudio.google.com) (optional for structured fallback)

### 2. Database Setup
1. In your Supabase Dashboard, open the **SQL Editor**.
2. Paste and run the entire [`supabase/schema.sql`](supabase/schema.sql) file.
3. In **Storage**, create a public bucket named `presentations`.

### 3. Environment Variables
Copy `.env.example` in `frontend/` to `frontend/.env.local`:
```bash
cp frontend/.env.example frontend/.env.local
```
Fill in your credentials:
```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here
NEXT_PUBLIC_WS_RELAY_URL=ws://localhost:4000
WS_JWT_SECRET=dev-secret-change-in-prod-min-32-chars

# LiveKit (Phase 4)
NEXT_PUBLIC_LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-livekit-api-key
LIVEKIT_API_SECRET=your-livekit-api-secret

# Cloudflare R2 (Phase 6)
R2_ACCOUNT_ID=your-cloudflare-account-id
R2_ACCESS_KEY_ID=your-r2-access-key-id
R2_SECRET_ACCESS_KEY=your-r2-secret-access-key
R2_BUCKET_NAME=classsync-recordings
R2_PUBLIC_DOMAIN=https://pub-your-id.r2.dev

# Google Gemini AI (Phase 7)
GEMINI_API_KEY=your-gemini-api-key
```

### 4. Running Locally

#### Terminal 1 — Custom WebSocket Relay
```bash
cd ws-relay
npm install
npm start
# Listening on ws://localhost:4000
```

#### Terminal 2 — Next.js Frontend
```bash
cd frontend
npm install
npm run dev
# Running on http://localhost:3000
```

---

## 📦 Production Deployment (Zero-Budget Tier)

1. **Database & Auth**: Hosted on **Supabase Free Tier** (500MB DB, 50k MAU, Realtime channels included).
2. **WebSocket Relay Server (`ws-relay/`)**: Hosted on **Render.com Free Web Service** via [`render.yaml`](render.yaml).
3. **Next.js Frontend (`frontend/`)**: Hosted on **Vercel / Cloudflare Pages Free Tier**.
4. **Media Storage**: **Cloudflare R2** (10GB free storage, 0 egress fees).
5. **WebRTC SFU**: **LiveKit Cloud Free Tier** (50GB bandwidth/month).
6. **AI Engine**: **Google Gemini API Free Tier** (15 RPM free).

## 👤 Author

**Shashank**
- LinkedIn: [https://linkedin.com/in/shxshankgupta]
- GitHub: [@shashank](https://github.com/shxshankgupta)

