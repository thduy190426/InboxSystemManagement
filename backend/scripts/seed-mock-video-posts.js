/* eslint-disable no-console */
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { spawn } = require('node:child_process')

require(path.resolve(__dirname, '../node_modules/dotenv')).config({
  path: path.resolve(__dirname, '../.env'),
})

const { pool } = require('../src/config/db')

const VIDEO_POST_PREFIX = '706f7374-2222-4000-9000-'
const VIDEO_COMMENT_PREFIX = '636d7400-2222-4000-9000-'
const VIDEO_MEDIA_PREFIX = 'mock-video-'
const UPLOADS_POSTS_DIR = path.resolve(__dirname, '../uploads/posts')

const postId = (n) => `${VIDEO_POST_PREFIX}${String(n).padStart(12, '0')}`
const commentId = (n) => `${VIDEO_COMMENT_PREFIX}${String(n).padStart(12, '0')}`

const VIDEO_POSTS = [
  {
    id: postId(301),
    userId: 1,
    privacy: 'public',
    minutesAgo: 2,
    file: 'mock-video-01-short-clip.webm',
    title: 'Quick Clip · 3s',
    subtitle: '480×270 · 16:9 · Light test clip',
    width: 480,
    height: 270,
    durationMs: 3000,
    bitrate: 450_000,
    fps: 24,
    c1: '#052e2b',
    c2: '#0f766e',
    accent: '#34d399',
    orb: '#5eead4',
    pattern: 'pulse',
    content:
      'Video ngắn siêu nhẹ (3 giây · 480×270 · ~99 KB) để kiểm thử phát nhanh, auto-play khi lướt Bảng tin và lặp video.\n\n#TestVideo #ShortClip #480p #InboxSystem',
    comment: {
      user: 2,
      content: 'Clip 3s mở lên là phát ngay tức thì, rất phù hợp để test auto-play.',
    },
    reactions: [
      [2, 'like'],
      [3, 'love'],
      [4, 'wow'],
    ],
  },
  {
    id: postId(302),
    userId: 2,
    privacy: 'public',
    minutesAgo: 5,
    file: 'mock-video-02-portrait-reel.webm',
    title: 'Vertical Reel · 7s',
    subtitle: '360×640 · 9:16 · Portrait mobile view',
    width: 360,
    height: 640,
    durationMs: 7000,
    bitrate: 900_000,
    fps: 24,
    c1: '#1e1b4b',
    c2: '#6d28d9',
    accent: '#c084fc',
    orb: '#f472b6',
    pattern: 'bars',
    content:
      'Video dọc tỉ lệ 9:16 (7 giây · 360×640 · ~528 KB) để kiểm thử hiển thị khung video dọc trên Feed, trong modal bình luận và trên điện thoại.\n\n#TestVideo #VerticalReel #Portrait #9x16',
    comment: {
      user: 1,
      content: 'Khung 9:16 hiển thị cân đối khi mở toàn màn hình trình xem media.',
    },
    reactions: [
      [1, 'love'],
      [4, 'like'],
      [202, 'wow'],
    ],
  },
  {
    id: postId(303),
    userId: 3,
    privacy: 'public',
    minutesAgo: 9,
    file: 'mock-video-03-square-demo.webm',
    title: 'Square Demo · 12s',
    subtitle: '600×600 · 1:1 · Balanced stream',
    width: 600,
    height: 600,
    durationMs: 12000,
    bitrate: 1_200_000,
    fps: 24,
    c1: '#431407',
    c2: '#ea580c',
    accent: '#fb923c',
    orb: '#fde047',
    pattern: 'orbit',
    content:
      'Video khung vuông 1:1 (12 giây · 600×600 · ~1.17 MB) phục vụ kiểm thử thanh tua tiến trình, lưu vị trí xem dở và chuyển đổi qua lại giữa bài viết & trình xem lớn.\n\n#TestVideo #SquareVideo #1x1 #SeekingTest',
    comment: {
      user: 5,
      content: 'Thanh thời gian 12s tua rất chuẩn xác, không bị khựng.',
    },
    reactions: [
      [1, 'like'],
      [2, 'haha'],
      [5, 'love'],
    ],
  },
  {
    id: postId(304),
    userId: 4,
    privacy: 'public',
    minutesAgo: 15,
    file: 'mock-video-04-standard-480p.webm',
    title: 'Ocean Breeze · 20s',
    subtitle: '854×480 · 16:9 · Standard bitrate',
    width: 854,
    height: 480,
    durationMs: 20000,
    bitrate: 1_600_000,
    fps: 24,
    c1: '#0c4a6e',
    c2: '#0284c7',
    accent: '#38bdf8',
    orb: '#a5f3fc',
    pattern: 'wave',
    content:
      'Video chuẩn 480p (20 giây · 854×480 · ~2.49 MB) có sóng động và đồng hồ đếm thời gian trực quan để kiểm thử tạm dừng/phát tiếp khi cuộn qua lại trên Bảng tin.\n\n#TestVideo #480p #MediumSize #Playback',
    comment: {
      user: 3,
      content: 'Đúng cỡ trung bình ~3–4 MB để test tải & giữ tiến độ phát.',
    },
    reactions: [
      [1, 'love'],
      [3, 'like'],
      [202, 'like'],
    ],
  },
  {
    id: postId(305),
    userId: 5,
    privacy: 'public',
    minutesAgo: 22,
    file: 'mock-video-05-720p-long.webm',
    title: 'Cyber City HD · 32s',
    subtitle: '1280×720 · 16:9 · High bitrate HD',
    width: 1280,
    height: 720,
    durationMs: 32000,
    bitrate: 2_200_000,
    fps: 24,
    c1: '#090d16',
    c2: '#1d4ed8',
    accent: '#22d3ee',
    orb: '#34d399',
    pattern: 'grid',
    content:
      'Video HD 720p thời lượng dài (32 giây · 1280×720 · ~5.48 MB) để kiểm thử khả năng tải blob media lớn, hiệu năng giải mã khung hình và chế độ phóng to.\n\n#TestVideo #720pHD #LongVideo #Performance',
    comment: {
      user: 4,
      content: 'Dung lượng gần chục MB, rất tốt để test tốc độ tải trên mạng chậm.',
    },
    reactions: [
      [1, 'wow'],
      [2, 'love'],
      [4, 'wow'],
      [202, 'love'],
    ],
  },
  {
    id: postId(306),
    userId: 202,
    privacy: 'public',
    minutesAgo: 30,
    file: 'mock-video-06-heavy-hd.webm',
    title: 'Amber Horizon HD · 45s',
    subtitle: '1280×720 · 16:9 · Heavy stress test',
    width: 1280,
    height: 720,
    durationMs: 45000,
    bitrate: 3_000_000,
    fps: 24,
    c1: '#1c1917',
    c2: '#b45309',
    accent: '#fbbf24',
    orb: '#fb7185',
    pattern: 'rings',
    content:
      'Video HD nặng nhất (45 giây · 1280×720 · ~10.57 MB) dùng để thực nghiệm giới hạn tải media, kiểm tra thanh tiến trình dài, bộ nhớ cache trình duyệt và độ mượt khi cuộn.\n\n#TestVideo #HeavyHD #45s #StressTest',
    comment: {
      user: 1,
      content: 'File nặng nhất trong bộ mock video, tiện kiểm thử cache và seek.',
    },
    reactions: [
      [1, 'wow'],
      [2, 'like'],
      [3, 'love'],
      [4, 'like'],
      [5, 'wow'],
    ],
  },
]

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean)
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin
  }
  return null
}

function isValidWebmFile(filePath) {
  if (!fs.existsSync(filePath)) return false
  const stat = fs.statSync(filePath)
  if (stat.size < 4096) return false
  const fd = fs.openSync(filePath, 'r')
  try {
    const head = Buffer.alloc(4)
    fs.readSync(fd, head, 0, 4, 0)
    return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
  } finally {
    fs.closeSync(fd)
  }
}

async function generateVideosWithHeadlessBrowser(specs) {
  const chromeBin = findChromeBinary()
  if (!chromeBin) {
    throw new Error('Could not find Chrome or Edge binary to synthesize playable WebM videos')
  }

  const payload = specs.map((s) => ({
    file: s.file,
    title: s.title,
    subtitle: s.subtitle,
    width: s.width,
    height: s.height,
    durationMs: s.durationMs,
    bitrate: s.bitrate,
    fps: s.fps,
    c1: s.c1,
    c2: s.c2,
    accent: s.accent,
    orb: s.orb,
    pattern: s.pattern,
  }))

  // Record in two parallel waves (short+medium wave, then long wave) for smooth 24fps and fast wall time.
  const html = `<!doctype html>
<html>
<body>
<div id="stage"></div>
<script>
const specs = ${JSON.stringify(payload)};
const stage = document.getElementById('stage');

function fmtTime(ms) {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec * 10) % 10);
  return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0') + '.' + tenths;
}

function drawFrame(ctx, c, s, t, elapsedMs) {
  const w = c.width;
  const h = c.height;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, s.c1);
  g.addColorStop(1, s.c2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const minDim = Math.min(w, h);
  const sec = elapsedMs / 1000;

  // Dynamic geometric pattern to create natural video compression entropy
  if (s.pattern === 'grid') {
    ctx.strokeStyle = 'rgba(34,211,238,0.16)';
    ctx.lineWidth = 1.5;
    const step = 48;
    const offset = (sec * 42) % step;
    for (let x = -step + offset; x < w + step; x += step) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = -step + offset; y < h + step; y += step) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
  } else if (s.pattern === 'bars') {
    const count = 14;
    const bw = w / (count + 4);
    for (let i = 0; i < count; i += 1) {
      const amp = 0.25 + 0.65 * Math.abs(Math.sin(sec * 2.4 + i * 0.55));
      const bh = h * 0.42 * amp;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(192,132,252,0.34)' : 'rgba(244,114,182,0.30)';
      ctx.fillRect(bw * 2 + i * bw, h * 0.64 - bh, bw * 0.68, bh);
    }
  } else if (s.pattern === 'wave') {
    for (let k = 0; k < 4; k += 1) {
      ctx.beginPath();
      const baseY = h * (0.48 + k * 0.08);
      for (let x = 0; x <= w; x += 12) {
        const y = baseY + Math.sin(x * 0.014 + sec * (1.8 + k * 0.4) + k) * (20 + k * 8);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
      ctx.fillStyle = k % 2 === 0 ? 'rgba(56,189,248,0.18)' : 'rgba(165,243,252,0.13)';
      ctx.fill();
    }
  } else if (s.pattern === 'rings') {
    for (let i = 0; i < 6; i += 1) {
      const phase = (sec * 0.65 + i / 6) % 1;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.44, phase * minDim * 0.62, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(251,191,36,' + (1 - phase) * 0.45 + ')';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  } else if (s.pattern === 'orbit') {
    for (let i = 0; i < 8; i += 1) {
      const angle = sec * (0.9 + (i % 3) * 0.35) + (i * Math.PI) / 4;
      const rad = minDim * (0.14 + (i % 4) * 0.085);
      const px = w * 0.5 + Math.cos(angle) * rad;
      const py = h * 0.44 + Math.sin(angle) * rad;
      ctx.fillStyle = i % 2 === 0 ? s.accent : s.orb;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(px, py, 14 + (i % 3) * 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Drifting glowing orbs across every clip for visual richness
  for (let i = 0; i < 5; i += 1) {
    const px = (0.12 + 0.76 * ((sec * 0.14 + i * 0.21) % 1)) * w;
    const py = (0.24 + 0.42 * Math.sin(sec * 1.1 + i * 1.35)) * h;
    const rad = minDim * 0.22;
    const rg = ctx.createRadialGradient(px, py, 4, px, py, rad);
    rg.addColorStop(0, i % 2 === 0 ? s.orb : s.accent);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Fine noise-like confetti dots so VP8 bitrate reflects realistic target sizes on heavy clips
  if (s.bitrate >= 1200000) {
    const dotCount = s.bitrate >= 2500000 ? 110 : 55;
    for (let i = 0; i < dotCount; i += 1) {
      const seed = i * 9301 + Math.floor(elapsedMs / 40) * 49297;
      const dx = ((seed * 17) % 1000) / 1000 * w;
      const dy = ((seed * 31) % 1000) / 1000 * h;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)';
      ctx.fillRect(dx, dy, 4, 4);
    }
  }

  // Dark bottom HUD gradient
  const hudH = Math.max(92, Math.round(h * 0.26));
  const bg = ctx.createLinearGradient(0, h - hudH, 0, h);
  bg.addColorStop(0, 'rgba(0,0,0,0)');
  bg.addColorStop(1, 'rgba(2,6,23,0.82)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, h - hudH, w, hudH);

  // Center live elapsed timer
  const timerFont = Math.max(22, Math.round(minDim * 0.095));
  ctx.font = '700 ' + timerFont + 'px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText(fmtTime(elapsedMs) + ' / ' + fmtTime(s.durationMs), w / 2, h * 0.48);

  // Bottom title, subtitle, and progress bar
  const pad = Math.max(16, Math.round(w * 0.04));
  const titleFont = Math.max(15, Math.round(minDim * 0.048));
  const subFont = Math.max(11, Math.round(minDim * 0.03));
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 ' + titleFont + 'px sans-serif';
  ctx.fillText(s.title, pad, h - pad - subFont - 16);
  ctx.fillStyle = 'rgba(226,232,240,0.88)';
  ctx.font = '500 ' + subFont + 'px sans-serif';
  ctx.fillText(s.subtitle, pad, h - pad - 10);

  // Top-right badge showing bitrate
  const badge = (s.bitrate / 1000000 >= 1 ? (s.bitrate / 1000000).toFixed(1) + ' Mbps' : Math.round(s.bitrate / 1000) + ' kbps');
  ctx.font = '700 ' + Math.max(10, Math.round(minDim * 0.028)) + 'px monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.fillText(badge, w - pad, pad + 14);

  // Progress bar
  const barW = w - pad * 2;
  const barY = h - pad + 2;
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(pad, barY, barW, 5);
  ctx.fillStyle = s.accent;
  ctx.fillRect(pad, barY, Math.round(barW * t), 5);
}

async function recordSpec(s) {
  const c = document.createElement('canvas');
  c.width = s.width;
  c.height = s.height;
  stage.appendChild(c);
  const ctx = c.getContext('2d');
  drawFrame(ctx, c, s, 0, 0);

  const stream = c.captureStream(s.fps);
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
    ? 'video/webm;codecs=vp8'
    : 'video/webm';
  const rec = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: s.bitrate,
  });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const done = new Promise((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
  });
  rec.start(250);

  const start = performance.now();
  const intervalMs = Math.round(1000 / s.fps);
  await new Promise((resolve) => {
    const tick = () => {
      const elapsed = performance.now() - start;
      const t = Math.min(1, elapsed / s.durationMs);
      drawFrame(ctx, c, s, t, Math.min(elapsed, s.durationMs));
      if (elapsed >= s.durationMs) {
        resolve();
        return;
      }
      setTimeout(tick, intervalMs);
    };
    tick();
  });

  rec.stop();
  const blob = await done;
  c.remove();
  await fetch('/upload?file=' + encodeURIComponent(s.file), { method: 'POST', body: blob });
}

(async () => {
  try {
    // Run up to 3 recorders concurrently so total runtime stays around ~50s
    const batch1 = specs.slice(0, 3);
    const batch2 = specs.slice(3);
    await Promise.all(batch1.map(recordSpec));
    await Promise.all(batch2.map(recordSpec));
    await fetch('/done?ok=1', { method: 'POST' });
  } catch (err) {
    await fetch('/done?ok=0&err=' + encodeURIComponent(String(err)), { method: 'POST' });
  }
})();
</script>
</body>
</html>`

  const maxBatchMs = Math.max(...specs.map((s) => s.durationMs)) + 60_000

  await new Promise((resolve, reject) => {
    let saved = 0
    let chrome = null
    let settled = false

    const finish = (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (chrome) {
        try { chrome.kill() } catch { /* ignore */ }
      }
      server.close()
      if (err) reject(err)
      else resolve()
    }

    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(html)
        return
      }
      if (url.pathname === '/upload' && req.method === 'POST') {
        const file = path.basename(url.searchParams.get('file') || '')
        const chunks = []
        req.on('data', (c) => chunks.push(c))
        req.on('end', () => {
          const buf = Buffer.concat(chunks)
          const target = path.join(UPLOADS_POSTS_DIR, file)
          fs.writeFileSync(target, buf)
          saved += 1
          console.log(`[seed-mock-video-posts] saved ${file} (${(buf.length / 1024).toFixed(1)} KB)`)
          res.writeHead(200)
          res.end('ok')
        })
        return
      }
      if (url.pathname === '/done') {
        const ok = url.searchParams.get('ok') === '1'
        const errMsg = url.searchParams.get('err') || ''
        res.writeHead(200)
        res.end('done')
        if (!ok) finish(new Error(`Browser recorder error: ${errMsg}`))
        else if (saved < specs.length) finish(new Error(`Expected ${specs.length} videos, saved ${saved}`))
        else finish()
        return
      }
      res.writeHead(404)
      res.end()
    })

    const timer = setTimeout(() => {
      finish(new Error(`Timed out generating WebM videos (saved ${saved}/${specs.length})`))
    }, maxBatchMs * 2)

    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      chrome = spawn(
        chromeBin,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-first-run',
          '--disable-background-timer-throttling',
          '--disable-renderer-backgrounding',
          '--autoplay-policy=no-user-gesture-required',
          `http://127.0.0.1:${port}/`,
        ],
        { stdio: 'ignore' },
      )
      chrome.on('error', (err) => finish(err))
    })
  })
}

async function ensureMockVideos(forceRegen = false) {
  fs.mkdirSync(UPLOADS_POSTS_DIR, { recursive: true })
  const missing = forceRegen
    ? VIDEO_POSTS
    : VIDEO_POSTS.filter((spec) => !isValidWebmFile(path.join(UPLOADS_POSTS_DIR, spec.file)))

  if (missing.length > 0) {
    console.log(`[seed-mock-video-posts] Generating ${missing.length} playable WebM video(s)...`)
    await generateVideosWithHeadlessBrowser(missing)
  }

  return VIDEO_POSTS.map((spec) => {
    const filePath = path.join(UPLOADS_POSTS_DIR, spec.file)
    const sizeBytes = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0
    return {
      file: spec.file,
      durationSec: +(spec.durationMs / 1000).toFixed(1),
      resolution: `${spec.width}x${spec.height}`,
      sizeBytes,
      sizeLabel:
        sizeBytes >= 1024 * 1024
          ? `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`
          : `${(sizeBytes / 1024).toFixed(1)} KB`,
    }
  })
}

function removeMockVideoAssets() {
  if (!fs.existsSync(UPLOADS_POSTS_DIR)) return 0
  let removed = 0
  for (const name of fs.readdirSync(UPLOADS_POSTS_DIR)) {
    if (name.startsWith(VIDEO_MEDIA_PREFIX) && name.endsWith('.webm')) {
      fs.unlinkSync(path.join(UPLOADS_POSTS_DIR, name))
      removed += 1
    }
  }
  return removed
}

async function cleanVideoPosts() {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [delRes] = await connection.query(
      'DELETE FROM profile_posts WHERE id LIKE ?',
      [`${VIDEO_POST_PREFIX}%`],
    )
    await connection.commit()
    const removedAssets = removeMockVideoAssets()
    console.log(JSON.stringify({ mode: 'clean', deletedPosts: delRes.affectedRows, removedAssets }, null, 2))
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function seedVideoPosts(forceRegen = false) {
  const videoMeta = await ensureMockVideos(forceRegen)
  const metaByFile = new Map(videoMeta.map((m) => [m.file, m]))

  const baseMs = Date.now()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    const [activeUsers] = await connection.query(
      `SELECT id, full_name FROM users
       WHERE is_active = 1 AND deleted_at IS NULL AND deactivated_at IS NULL
       ORDER BY id ASC`,
    )
    const userById = new Map(activeUsers.map((u) => [Number(u.id), u.full_name]))
    const activeIds = activeUsers.map((u) => Number(u.id))
    if (activeIds.length === 0) {
      throw new Error('No active users found in local database')
    }
    const resolveUserId = (preferred) =>
      userById.has(preferred) ? preferred : activeIds[preferred % activeIds.length]

    const summary = []
    for (let idx = 0; idx < VIDEO_POSTS.length; idx += 1) {
      const post = VIDEO_POSTS[idx]
      const authorId = resolveUserId(post.userId)
      const createdAt = new Date(baseMs - post.minutesAgo * 60 * 1000)
      const meta = metaByFile.get(post.file)

      await connection.execute(
        `INSERT INTO profile_posts (id, user_id, content, privacy, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)
         ON DUPLICATE KEY UPDATE
           user_id = VALUES(user_id),
           content = VALUES(content),
           privacy = VALUES(privacy),
           created_at = VALUES(created_at),
           updated_at = VALUES(updated_at),
           deleted_at = NULL`,
        [post.id, authorId, post.content, post.privacy, createdAt, createdAt],
      )

      await connection.execute('DELETE FROM profile_post_media WHERE post_id = ?', [post.id])
      await connection.execute(
        `INSERT INTO profile_post_media (post_id, media_url, media_public_id, media_type, order_index)
         VALUES (?, ?, ?, 'video', 0)`,
        [post.id, `/uploads/posts/${post.file}`, `local/posts/${post.file}`],
      )

      for (const [rawUserId, reaction] of post.reactions) {
        const reactorId = resolveUserId(rawUserId)
        await connection.execute(
          `INSERT INTO profile_post_likes (post_id, user_id, reaction)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE reaction = VALUES(reaction)`,
          [post.id, reactorId, reaction],
        )
      }

      if (post.comment) {
        const commenterId = resolveUserId(post.comment.user)
        const cDate = new Date(baseMs - Math.max(1, post.minutesAgo - 1) * 60 * 1000)
        await connection.execute(
          `INSERT INTO profile_post_comments (
             id, post_id, user_id, parent_comment_id, root_comment_id, reply_to_user_id, depth,
             content, created_at, updated_at, deleted_at
           ) VALUES (?, ?, ?, NULL, NULL, NULL, 0, ?, ?, ?, NULL)
           ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at = VALUES(updated_at), deleted_at = NULL`,
          [commentId(301 + idx), post.id, commenterId, post.comment.content, cDate, cDate],
        )
      }

      summary.push({
        postId: post.id,
        authorId,
        authorName: userById.get(authorId) || `#${authorId}`,
        file: post.file,
        duration: `${meta.durationSec}s`,
        resolution: meta.resolution,
        size: meta.sizeLabel,
      })
    }

    const allIds = VIDEO_POSTS.map((p) => p.id)
    await connection.query(
      `UPDATE profile_posts p
       SET likes_count = (SELECT COUNT(*) FROM profile_post_likes l WHERE l.post_id = p.id),
           comments_count = (SELECT COUNT(*) FROM profile_post_comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL)
       WHERE p.id IN (?)`,
      [allIds],
    )

    await connection.commit()
    console.log(JSON.stringify({ mode: 'seed', postsUpserted: VIDEO_POSTS.length, posts: summary }, null, 2))
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function main() {
  const args = new Set(process.argv.slice(2))
  if (process.env.NODE_ENV === 'production' && !args.has('--allow-production')) {
    throw new Error('Refusing to seed mock video posts when NODE_ENV=production')
  }
  if (args.has('--clean')) {
    await cleanVideoPosts()
  } else {
    await seedVideoPosts(args.has('--regen-videos'))
  }
}

main()
  .catch((error) => {
    console.error('[seed-mock-video-posts] Failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end().catch(() => {})
  })
