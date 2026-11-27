# Remix BHUMI 3D — Smart Soil, Seed & Agricultural 3D Simulation Platform

India's Smart Soil, Seed & Agricultural 3D Simulation Platform — integrating Indian soil profiles, traditional crop varieties, climate compatibility, interactive 3D land simulation, and sustainable EVS analytics powered by Gemini.

---

## 🚀 Features

- **Interactive 3D Land Simulation**: Visualize farm plots, soil layers, and crop growth dynamics in Realtime 3D (Three.js).
- **Soil & Seed Intelligence**: Comprehensive profiles for Indian soil types (Alluvial, Black/Regur, Red/Yellow, Laterite, Desert/Arid, Mountain/Forest) and native seed varieties.
- **Crop Health & Pest Diagnosis**: AI-driven crop vision analysis using Gemini models for instant disease detection and remedy advice.
- **Multilingual Support**: Supports English, Hindi (हिन्दी), and Marathi (मराठी) tailored for Indian farmers.
- **Environmental & Climate Analytics**: Predictive weather insights, moisture planning, and sustainable resource management.

---

## 🛠️ Run Locally

### Prerequisites
- Node.js (v20+ recommended)
- A Gemini API Key from [Google AI Studio](https://aistudio.google.com/)

### Steps
1. **Clone the repository**:
   ```bash
   git clone https://github.com/<your-username>/<your-repo-name>.git
   cd <your-repo-name>
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**:
   Copy `.env.example` to `.env` or `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
   Add your Gemini API key:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   ```

4. **Start Development Server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 🌐 Deploy on Render

This repository includes a `render.yaml` blueprint configuration ready for one-click deployment.

### Option A: Using Render Blueprints (Recommended)
1. Push this repository to GitHub.
2. Sign in to [Render Dashboard](https://dashboard.render.com/).
3. Click **New +** > **Blueprint**.
4. Select your GitHub repository.
5. Render will detect `render.yaml`. When prompted, provide your `GEMINI_API_KEY`.
6. Click **Apply** to deploy automatically!

### Option B: Manual Web Service Setup
1. On Render, click **New +** > **Web Service**.
2. Connect your GitHub repository.
3. Configure settings:
   - **Environment**: `Node`
   - **Build Command**: `npm install --legacy-peer-deps && npm run build`
   - **Start Command**: `npm start`
4. In the **Environment Variables** section, add:
   - `NODE_ENV`: `production`
   - `GEMINI_API_KEY`: *(Your Google AI Studio Gemini API key)*
5. Click **Create Web Service**.
