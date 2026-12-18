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
  nameKey: { type: String, required: true, unique: true, lowercase: true, trim: true },
  distance: { type: Number, required: true, min: 0 },
  kills: { type: Number, required: true, min: 0 },
  score: { type: Number, required: true, min: 0 },
  timestamp: { type: Date, default: Date.now }
}, { versionKey: false });

const Score = mongoose.models.LeaderboardScore || mongoose.model('LeaderboardScore', scoreSchema);

let indexEnsured = false;
async function ensureUniqueNameIndex() {
  if (indexEnsured) return;
  try {
    // Bersihkan duplikat lama (case-insensitive) sebelum membuat unique index
    const dupes = await Score.aggregate([
      {
        $project: {
          _id: 1,
          nameKey: { $toLower: { $trim: { input: '$playerName' } } },
          score: 1,
          kills: 1,
          distance: 1,
          timestamp: 1
        }
      },
      { $sort: { score: -1, kills: -1, distance: -1, timestamp: 1 } },
      {
        $group: {
          _id: '$nameKey',
          keepId: { $first: '$_id' },
          ids: { $push: '$_id' }
        }
      }
    ]);

    for (const g of dupes) {
      if (!g._id) continue;
      const removeIds = g.ids.filter((id) => String(id) !== String(g.keepId));
      if (removeIds.length > 0) {
        await Score.deleteMany({ _id: { $in: removeIds } });
      }
      await Score.updateOne(
        { _id: g.keepId },
        { $set: { nameKey: g._id } }
      );
    }

    await Score.collection.createIndex({ nameKey: 1 }, { unique: true });
    indexEnsured = true;
  } catch (err) {
    console.warn('Index sync warning:', err.message);
  }
}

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

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return req.body;
}

export default async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    await connectDatabase();
    await ensureUniqueNameIndex();

    if (req.method === 'GET') {
      const leaderboard = await Score.find({})
        .sort({ score: -1, kills: -1, distance: -1, timestamp: 1 })
        .limit(10)
        .select('playerName distance kills score timestamp -_id')
        .lean();
      return res.status(200).json({ leaderboard });
    }

    const body = parseBody(req);
    if (!body) {
      return res.status(400).json({ ok: false, error: 'Format JSON tidak valid' });
    }

    const playerName = String(body.playerName || body.name || '').trim().slice(0, 18);
    const previousName = String(body.previousName || '').trim().slice(0, 18);
    const distance = Number(body.distance);
    const kills = Number(body.kills);

    if (!playerName) {
      return res.status(400).json({ ok: false, error: 'Nama pemain wajib diisi' });
    }
    if (!Number.isSafeInteger(distance) || distance < 0 || !Number.isSafeInteger(kills) || kills < 0) {
      return res.status(400).json({ ok: false, error: 'Data skor tidak valid' });
    }

    const nameKey = playerName.toLowerCase();
    const prevKey = previousName.toLowerCase();
    const score = distance + kills * 25;
    const parsedDate = body.timestamp ? new Date(body.timestamp) : new Date();
    const timestamp = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

    // Jika pemain mengganti nama, lepas record nama lama miliknya agar bisa dipakai user lain
    if (prevKey && prevKey !== nameKey) {
      await Score.deleteOne({ nameKey: prevKey });
    }

    const existing = await Score.findOne({ nameKey }).lean();

    // Upsert: hanya update nilai jika skor baru lebih tinggi dari rekor sebelumnya
    const entry = await Score.findOneAndUpdate(
      { nameKey },
      [
        {
          $set: {
            playerName,
            nameKey,
            distance: { $cond: [{ $gt: [score, { $ifNull: ['$score', -1] }] }, distance, '$distance'] },
            kills: { $cond: [{ $gt: [score, { $ifNull: ['$score', -1] }] }, kills, '$kills'] },
            score: { $max: [score, { $ifNull: ['$score', -1] }] },
            timestamp: { $cond: [{ $gt: [score, { $ifNull: ['$score', -1] }] }, timestamp, '$timestamp'] }
          }
        }
      ],
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const isNewRecord = !existing || score > existing.score;

    return res.status(existing ? 200 : 201).json({
      ok: true,
      isNewRecord,
      entry: {
        playerName: entry.playerName,
        distance: entry.distance,
        kills: entry.kills,
        score: entry.score,
        timestamp: entry.timestamp
      }
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ ok: false, error: 'Nama sudah digunakan.' });
    }
    console.error('Shadow March API error:', error.message);
    return res.status(500).json({ ok: false, error: 'Database gagal diakses. Periksa MONGODB_URI dan Network Access MongoDB Atlas.' });
  }
}