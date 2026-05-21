import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import apiRouter from './routes/routes';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Enable CORS for frontend cross-origin requests
app.use(cors());

// Enable JSON and URL-encoded body parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve Static Assets from public folder (Sandbox Dashboard UI)
const publicPath = path.join(__dirname, 'public');
app.use(express.static(publicPath));

// API Routes
app.use('/api', apiRouter);

// Fallback HTML route for SPA routing if needed
app.get('*', (req, res) => {
  res.sendFile(path.join(publicPath, 'index.html'));
});

// Boot the server
app.listen(PORT, () => {
  console.log(`
  ==============================================================
    🚀 WATI AI-ASSISTED AUTOMATION BUILDER BOOTED SUCCESS
  ==============================================================
    📡 Backend API running at : http://localhost:${PORT}/api
    🖥️  Interactive Dashboard    : http://localhost:${PORT}
    
    Environment               : ${process.env.NODE_ENV || 'development'}
    API Key Status            : ${
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here'
        ? '✅ ACTIVE (Gemini LLM Connected)'
        : '⚠️  LOCAL FALLBACK ACTIVE (Mock Compiler Mode)'
    }
  ==============================================================
  `);
});
