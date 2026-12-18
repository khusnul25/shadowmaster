import mongoose from 'mongoose';

let connectionPromise;

async function connectDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI belum diatur di Vercel Environment Variables.');
  if (mongoose.connection.readyState === 1) return;
  if (!connectionPromise) {
    connectionPromise = mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  }
  try {
    await connectionPromise;
  } catch (error) {
    connectionPromise = undefined;
    throw error;
  }
}

const scoreSchema = new mongoose.Schema({
  playerName: { type: String, required: true, maxlength: 18, trim: true },
  distance: { type: Number, required: true, min: 0 },
  kills: { type: Number, required: true, min: 0 },
  score: { type: Number, required: true, min: 0 },
  timestamp: { type: Date, default: Date.now }
}, { versionKey: false });

const Score = mongoose.models.LeaderboardScore || mongoose.model('LeaderboardScore', scoreSchema);

function allowedOrigins() {
  return (process.env.FRONTEND_ORIGIN || '')
    .split(',').map(value => value.trim()).filter(Boolean);
}

function setCors(req, res) {
  const origin = req.headers.origin;
  const allowed = allowedOrigins();
  if (origin && (allowed.includes(origin) || allowed.includes('*'))) {
    res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
}

export default async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    await connectDatabase();

    if (req.method === 'GET') {
      const leaderboard = await Score.find({})
        .sort({ score: -1, kills: -1, distance: -1, timestamp: 1 })
        .limit(10)
        .select('playerName distance kills score timestamp')
        .lean();
      return res.status(200).json({ leaderboard });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const playerName = String(body.playerName || body.name || 'Ronin').trim().slice(0, 18) || 'Ronin';
    const distance = Number(body.distance);
    const kills = Number(body.kills);
    if (!Number.isSafeInteger(distance) || distance < 0 || !Number.isSafeInteger(kills) || kills < 0) {
      return res.status(400).json({ ok: false, error: 'Data skor tidak valid' });
    }

    // Skor dihitung ulang di server: jarak + 25 poin per kill.
    const score = distance + kills * 25;
    const parsedDate = body.timestamp ? new Date(body.timestamp) : new Date();
    const timestamp = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const entry = await Score.create({ playerName, distance, kills, score, timestamp });
    return res.status(201).json({ ok: true, entry: {
      playerName: entry.playerName,
      distance: entry.distance,
      kills: entry.kills,
      score: entry.score,
      timestamp: entry.timestamp
    } });
  } catch (error) {
    console.error('Shadow March API error:', error.message);
    return res.status(500).json({ ok: false, error: 'Database gagal diakses. Periksa MONGODB_URI dan Network Access MongoDB Atlas.' });
  }
}
