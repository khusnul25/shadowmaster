# Shadow March - Backend API (Vercel + MongoDB Atlas)

## Deploy
1. Upload isi folder ini ke repository GitHub backend yang terpisah.
2. Import repository tersebut ke Vercel. Framework preset: **Other**.
3. Di Vercel > Project > Settings > Environment Variables, tambahkan:
   - `MONGODB_URI` = connection string MongoDB Atlas lengkap.
   - `FRONTEND_ORIGIN` = domain Netlify frontend, contoh `https://shadowmaster.netlify.app`.
4. Deploy / redeploy.
5. Tes `https://NAMA-PROJECT.vercel.app/api/scores`. Jika database siap, respons GET berbentuk `{ "leaderboard": [] }`.
6. Tempel URL tersebut ke game > Pengaturan > Endpoint API > Terapkan URL.

`FRONTEND_ORIGIN` boleh berisi beberapa origin dipisahkan koma. Jangan gunakan `*` untuk deployment publik kecuali memang ingin membuka akses CORS ke semua situs.

## API
- `GET /api/scores` - ambil Top 10.
- `POST /api/scores` - simpan hasil permainan. Body JSON: `playerName`, `distance`, `kills`, `timestamp`.
- Score dihitung ulang di server sebagai `distance + kills * 25`.

Jangan commit `.env` atau membagikan `MONGODB_URI`. Gunakan Environment Variables Vercel.
