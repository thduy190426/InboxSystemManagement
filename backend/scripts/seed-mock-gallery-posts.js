/* eslint-disable no-console */
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const zlib = require('node:zlib')
const { spawn } = require('node:child_process')

require(path.resolve(__dirname, '../node_modules/dotenv')).config({
  path: path.resolve(__dirname, '../.env'),
})

const { pool } = require('../src/config/db')

const GALLERY_POST_PREFIX = '706f7374-1111-4000-9000-'
const GALLERY_COMMENT_PREFIX = '636d7400-1111-4000-9000-'
const GALLERY_MEDIA_COMMENT_PREFIX = '6d636d74-1111-4000-9000-'
const GALLERY_MEDIA_PREFIX = 'mock-gallery-'
const UPLOADS_POSTS_DIR = path.resolve(__dirname, '../uploads/posts')

const postId = (n) => `${GALLERY_POST_PREFIX}${String(n).padStart(12, '0')}`
const commentId = (n) => `${GALLERY_COMMENT_PREFIX}${String(n).padStart(12, '0')}`
const mediaCommentId = (n) => `${GALLERY_MEDIA_COMMENT_PREFIX}${String(n).padStart(12, '0')}`

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

const lerp = (a, b, t) => a + (b - a) * t
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)))

function encodeScenePng(width, height, spec) {
  const stride = 1 + width * 3
  const raw = Buffer.alloc(stride * height)
  const { bgTop, bgBottom, accent, glow, style, seed = 1 } = spec

  for (let y = 0; y < height; y += 1) {
    const ny = y / (height - 1)
    const rowStart = y * stride
    raw[rowStart] = 0
    for (let x = 0; x < width; x += 1) {
      const nx = x / (width - 1)
      let r = lerp(bgTop[0], bgBottom[0], ny)
      let g = lerp(bgTop[1], bgBottom[1], ny)
      let b = lerp(bgTop[2], bgBottom[2], ny)

      if (style === 'aurora') {
        const wave =
          0.48 +
          0.14 * Math.sin(nx * Math.PI * (2.0 + seed * 0.15) + seed) +
          0.06 * Math.cos(nx * Math.PI * 4.2)
        const band = Math.exp(-Math.pow((ny - wave) / 0.17, 2))
        const dSun = Math.hypot((nx - (0.25 + ((seed * 17) % 55) / 100)) * 1.6, ny - 0.3)
        const sunGlow = Math.exp(-dSun * dSun * 9)
        r = lerp(r, glow[0], band * 0.55 + sunGlow * 0.45)
        g = lerp(g, glow[1], band * 0.55 + sunGlow * 0.45)
        b = lerp(b, glow[2], band * 0.55 + sunGlow * 0.45)
        if (ny > 0.72 + 0.05 * Math.sin(nx * Math.PI * 3.1 + seed)) {
          r = lerp(r, accent[0], 0.65)
          g = lerp(g, accent[1], 0.65)
          b = lerp(b, accent[2], 0.65)
        }
      } else if (style === 'mountains') {
        const sunX = 0.25 + ((seed * 19) % 50) / 100
        const sun = Math.hypot((nx - sunX) * 1.6, ny - 0.34)
        const halo = Math.exp(-sun * sun * 10)
        r = lerp(r, glow[0], halo * 0.75)
        g = lerp(g, glow[1], halo * 0.75)
        b = lerp(b, glow[2], halo * 0.75)
        if (sun < 0.15) {
          r = lerp(r, 255, 0.8)
          g = lerp(g, 246, 0.8)
          b = lerp(b, 224, 0.8)
        }
        const ridge1 = 0.56 + 0.09 * Math.sin(nx * 5.0 + seed) + 0.04 * Math.sin(nx * 11.4)
        const ridge2 = 0.69 + 0.08 * Math.sin(nx * 4.1 + seed * 1.7) + 0.03 * Math.cos(nx * 9.8)
        const ridge3 = 0.82 + 0.04 * Math.sin(nx * 6.0 + seed * 0.5)
        if (ny > ridge1) {
          r = lerp(r, accent[0], 0.5)
          g = lerp(g, accent[1], 0.5)
          b = lerp(b, accent[2], 0.5)
        }
        if (ny > ridge2) {
          r = lerp(r, accent[0] * 0.62, 0.78)
          g = lerp(g, accent[1] * 0.62, 0.78)
          b = lerp(b, accent[2] * 0.62, 0.78)
        }
        if (ny > ridge3) {
          r = lerp(r, 15, 0.84)
          g = lerp(g, 23, 0.84)
          b = lerp(b, 42, 0.84)
        }
      } else if (style === 'ocean') {
        const sunX = 0.5 + 0.2 * Math.sin(seed)
        const sun = Math.hypot((nx - sunX) * 1.6, ny - 0.42)
        const halo = Math.exp(-sun * sun * 8)
        r = lerp(r, glow[0], halo * 0.7)
        g = lerp(g, glow[1], halo * 0.7)
        b = lerp(b, glow[2], halo * 0.7)
        if (ny > 0.54) {
          const shimmer = 0.5 + 0.5 * Math.sin(ny * 85 + nx * 16 + seed)
          const reflect = Math.exp(-Math.pow((nx - sunX) / 0.16, 2)) * shimmer * 0.55
          r = lerp(lerp(r, accent[0], 0.6), glow[0], reflect)
          g = lerp(lerp(g, accent[1], 0.6), glow[1], reflect)
          b = lerp(lerp(b, accent[2], 0.6), glow[2], reflect)
        }
      } else if (style === 'grid') {
        const d1 = Math.hypot((nx - 0.26) * 1.6, ny - 0.34)
        const d2 = Math.hypot((nx - 0.76) * 1.6, ny - 0.66)
        const orb1 = Math.exp(-d1 * d1 * 5.2)
        const orb2 = Math.exp(-d2 * d2 * 5.8)
        r = lerp(r, glow[0], orb1 * 0.58)
        g = lerp(g, glow[1], orb1 * 0.58)
        b = lerp(b, glow[2], orb1 * 0.58)
        r = lerp(r, accent[0], orb2 * 0.52)
        g = lerp(g, accent[1], orb2 * 0.52)
        b = lerp(b, accent[2], orb2 * 0.52)
        if (x % 56 === 0 || y % 56 === 0) {
          r = lerp(r, 255, 0.08)
          g = lerp(g, 255, 0.08)
          b = lerp(b, 255, 0.08)
        }
      } else {
        const orbs = [
          { cx: 0.22 + (seed % 3) * 0.05, cy: 0.28, k: 7, c: glow, a: 0.66 },
          { cx: 0.78 - (seed % 3) * 0.04, cy: 0.30, k: 6, c: accent, a: 0.58 },
          { cx: 0.50, cy: 0.74, k: 4.8, c: glow, a: 0.44 },
        ]
        for (const orb of orbs) {
          const d = Math.hypot((nx - orb.cx) * 1.6, ny - orb.cy)
          const w = Math.exp(-d * d * orb.k) * orb.a
          r = lerp(r, orb.c[0], w)
          g = lerp(g, orb.c[1], w)
          b = lerp(b, orb.c[2], w)
        }
        const ring = Math.hypot((nx - 0.5) * 1.6, ny - 0.5)
        if (Math.abs(ring - 0.34) < 0.011) {
          r = lerp(r, 255, 0.3)
          g = lerp(g, 255, 0.3)
          b = lerp(b, 255, 0.3)
        }
      }

      const idx = rowStart + 1 + x * 3
      raw[idx] = clampByte(r)
      raw[idx + 1] = clampByte(g)
      raw[idx + 2] = clampByte(b)
    }
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

const IMAGE_SPECS = [
  { file: 'mock-gallery-01.png', style: 'mountains', seed: 1, bgTop: [15, 23, 42], bgBottom: [249, 115, 22], glow: [253, 186, 116], accent: [79, 70, 229] },
  { file: 'mock-gallery-02.png', style: 'aurora', seed: 2, bgTop: [12, 34, 48], bgBottom: [15, 118, 110], glow: [45, 212, 191], accent: [56, 189, 248] },
  { file: 'mock-gallery-03.png', style: 'ocean', seed: 3, bgTop: [30, 58, 138], bgBottom: [14, 165, 233], glow: [254, 240, 138], accent: [12, 74, 110] },
  { file: 'mock-gallery-04.png', style: 'bokeh', seed: 4, bgTop: [76, 29, 149], bgBottom: [219, 39, 119], glow: [244, 114, 182], accent: [168, 85, 247] },
  { file: 'mock-gallery-05.png', style: 'grid', seed: 5, bgTop: [9, 14, 26], bgBottom: [17, 94, 89], glow: [52, 211, 153], accent: [34, 211, 238] },
  { file: 'mock-gallery-06.png', style: 'mountains', seed: 6, bgTop: [67, 20, 7], bgBottom: [217, 119, 6], glow: [253, 224, 71], accent: [154, 52, 18] },
  { file: 'mock-gallery-07.png', style: 'ocean', seed: 7, bgTop: [49, 46, 129], bgBottom: [236, 72, 153], glow: [251, 146, 60], accent: [88, 28, 135] },
  { file: 'mock-gallery-08.png', style: 'aurora', seed: 8, bgTop: [6, 78, 59], bgBottom: [13, 148, 136], glow: [167, 243, 208], accent: [5, 150, 105] },
  { file: 'mock-gallery-09.png', style: 'bokeh', seed: 9, bgTop: [30, 41, 59], bgBottom: [71, 85, 105], glow: [147, 197, 253], accent: [248, 113, 113] },
  { file: 'mock-gallery-10.png', style: 'grid', seed: 10, bgTop: [24, 24, 27], bgBottom: [63, 63, 70], glow: [250, 204, 21], accent: [56, 189, 248] },
  { file: 'mock-gallery-11.png', style: 'mountains', seed: 11, bgTop: [12, 74, 110], bgBottom: [186, 230, 253], glow: [254, 249, 195], accent: [2, 132, 199] },
  { file: 'mock-gallery-12.png', style: 'ocean', seed: 12, bgTop: [17, 24, 39], bgBottom: [15, 118, 110], glow: [94, 234, 212], accent: [30, 64, 175] },
  { file: 'mock-gallery-13.png', style: 'bokeh', seed: 13, bgTop: [127, 29, 29], bgBottom: [234, 88, 12], glow: [254, 215, 170], accent: [244, 63, 94] },
  { file: 'mock-gallery-14.png', style: 'aurora', seed: 14, bgTop: [23, 37, 84], bgBottom: [91, 33, 182], glow: [196, 181, 253], accent: [56, 189, 248] },
  { file: 'mock-gallery-15.png', style: 'grid', seed: 15, bgTop: [19, 78, 74], bgBottom: [4, 47, 46], glow: [45, 212, 191], accent: [244, 114, 182] },
]

const VIDEO_SPECS = [
  { file: 'mock-gallery-video-01.webm', title: 'Da Lat Sunrise Timelapse', c1: '#0f172a', c2: '#0f766e', orb: '#38bdf8' },
  { file: 'mock-gallery-video-02.webm', title: 'Ocean Sunset Highlight', c1: '#311042', c2: '#f97316', orb: '#fde047' },
  { file: 'mock-gallery-video-03.webm', title: 'Night City Lights Reel', c1: '#090d16', c2: '#1d4ed8', orb: '#34d399' },
]

const pickImages = (indices) =>
  indices.map((idx) => ({
    file: IMAGE_SPECS[idx - 1].file,
    type: 'image',
  }))

const pickVideo = (num) => ({
  file: VIDEO_SPECS[num - 1].file,
  type: 'video',
})

// 6 multi-media posts: each has 10 to 15 photos + 1 to 2 playable videos.
const GALLERY_POSTS = [
  {
    id: postId(201),
    userId: 202,
    privacy: 'public',
    minutesAgo: 6,
    content:
      'Album tổng hợp 10 hình ảnh thiết kế giao diện & 1 đoạn video demo nhanh luồng trình xem ảnh mới. Bấm vào bất kỳ ảnh nào hoặc ô +N để trải nghiệm vuốt, phóng to, bình luận và thả cảm xúc theo từng ảnh.\n\n#AlbumAnh #MultiMedia #Demo #InboxSystem',
    media: [
      ...pickImages([1, 2, 3, 4]),
      pickVideo(1),
      ...pickImages([5, 6, 7, 8, 9, 10]),
    ],
  },
  {
    id: postId(202),
    userId: 1,
    privacy: 'public',
    minutesAgo: 14,
    content:
      'Hành trình săn mây Đà Lạt cuối tuần: 12 khung hình bình minh trên đồi thông cùng clip timelapse ngắn. Trên điện thoại cuộn dọc xem từng tấm rất đã, trên máy tính mở trình chiếu chia đôi cực rõ.\n\n#DaLat #SanMay #DuLich #Timelapse',
    media: [
      ...pickImages([11, 1, 6, 2, 8]),
      pickVideo(1),
      ...pickImages([3, 4, 9, 12, 14, 15, 7]),
    ],
  },
  {
    id: postId(203),
    userId: 2,
    privacy: 'public',
    minutesAgo: 28,
    content:
      'Ghi lại trọn bộ 11 ảnh hậu trường và 2 video highlight buổi gặp mặt công nghệ cuối năm. Mọi người xem rồi thả cảm xúc vào tấm mình thích nhất nhé.\n\n#TechMeetup #Highlight #SuKien #CongNghe',
    media: [
      ...pickImages([5, 10, 15]),
      pickVideo(3),
      ...pickImages([2, 4, 9, 14, 1]),
      pickVideo(2),
      ...pickImages([6, 8, 12]),
    ],
  },
  {
    id: postId(204),
    userId: 4,
    privacy: 'public',
    minutesAgo: 42,
    content:
      'Bộ ảnh 14 tấm + 1 video ngắn dọc cung đường biển chiều hoàng hôn: từ góc quán cà phê nhỏ đến ánh nắng cuối ngày trên mặt nước.\n\n#HoangHon #BienXanh #CafeChieu #NhiepAnh',
    media: [
      ...pickImages([3, 7, 12, 13, 6]),
      pickVideo(2),
      ...pickImages([1, 2, 4, 5, 8, 9, 10, 11, 14]),
    ],
  },
  {
    id: postId(205),
    userId: 3,
    privacy: 'public',
    minutesAgo: 58,
    content:
      'Chuyến dã ngoại cuối tuần với 10 ảnh kỷ niệm và 2 video ngắn cực chill. Thử bấm vào menu ba chấm để lưu ảnh về máy hoặc sao chép liên kết đúng tấm ảnh đó nhé.\n\n#DaNgoai #CuoiTuan #BanBe #KyNiem',
    media: [
      ...pickImages([8, 11, 3, 6]),
      pickVideo(1),
      ...pickImages([12, 13, 2, 4, 9, 15]),
      pickVideo(2),
    ],
  },
  {
    id: postId(206),
    userId: 5,
    privacy: 'public',
    minutesAgo: 76,
    content:
      'Full bộ sưu tập 15 khung hình thành phố về đêm kèm 1 video reel ánh đèn. Đây là bài kiểm thử tối đa 16 media trong cùng một bài đăng để test lưới +11 và dải thumbnail.\n\n#CityLights #NightPhotography #BoSuuTap #Reel',
    media: [
      ...pickImages([14, 4, 5, 10, 15]),
      pickVideo(3),
      ...pickImages([1, 2, 3, 6, 7, 8, 9, 11, 12, 13]),
    ],
  },
]

const GALLERY_POST_REACTIONS = [
  [201, 1, 'love'], [201, 2, 'wow'], [201, 3, 'like'], [201, 4, 'love'], [201, 5, 'haha'],
  [202, 2, 'love'], [202, 3, 'wow'], [202, 4, 'love'], [202, 202, 'like'],
  [203, 1, 'wow'], [203, 3, 'like'], [203, 4, 'love'], [203, 202, 'love'],
  [204, 1, 'love'], [204, 2, 'like'], [204, 5, 'wow'], [204, 202, 'love'],
  [205, 1, 'haha'], [205, 2, 'like'], [205, 4, 'love'], [205, 202, 'like'],
  [206, 1, 'wow'], [206, 2, 'love'], [206, 3, 'like'], [206, 4, 'wow'], [206, 202, 'love'],
]

const GALLERY_POST_COMMENTS = [
  { id: commentId(201), post: 201, user: 1, minutesAgo: 4, content: 'Ô +6 ở ảnh cuối nhìn rất gọn, bấm vào mở trình xem mượt lắm.' },
  { id: commentId(202), post: 201, user: 4, minutesAgo: 2, content: 'Mình vừa thử chuyển qua lại giữa tab Ảnh này và Cả bài viết, hoạt động chuẩn luôn.' },
  { id: commentId(203), post: 202, user: 2, minutesAgo: 10, content: 'Video timelapse bình minh phát rất mượt trong trình xem.' },
  { id: commentId(204), post: 203, user: 1, minutesAgo: 20, content: 'Có tới 2 video xen kẽ ảnh mà chuyển slide vẫn rất nhanh.' },
  { id: commentId(205), post: 204, user: 202, minutesAgo: 35, content: 'Bộ 14 ảnh hoàng hôn màu chuyển đẹp thật sự.' },
  { id: commentId(206), post: 205, user: 4, minutesAgo: 48, content: 'Thử chức năng lưu ảnh và sao chép liên kết ảnh hoạt động ngon lành.' },
  { id: commentId(207), post: 206, user: 1, minutesAgo: 65, content: 'Test 15 ảnh + 1 video trên dải thumbnail cuộn cực mượt.' },
]

// Seed sample per-photo likes & comments on media index 0, 1, 4 (video), and 5 of each post
const PER_MEDIA_LIKES_TEMPLATE = [
  { orderIndex: 0, userId: 1, reaction: 'love' },
  { orderIndex: 0, userId: 2, reaction: 'like' },
  { orderIndex: 0, userId: 4, reaction: 'wow' },
  { orderIndex: 1, userId: 3, reaction: 'love' },
  { orderIndex: 1, userId: 202, reaction: 'like' },
  { orderIndex: 4, userId: 1, reaction: 'wow' },
  { orderIndex: 4, userId: 5, reaction: 'love' },
  { orderIndex: 5, userId: 2, reaction: 'haha' },
]

const PER_MEDIA_COMMENTS_TEMPLATE = [
  { orderIndex: 0, userId: 4, content: 'Tấm mở đầu này bố cục và màu sắc rất nổi bật.' },
  { orderIndex: 0, userId: 2, content: 'Phóng to lên xem vẫn rất rõ nét.' },
  { orderIndex: 1, userId: 1, content: 'Mình thích tông màu xanh của tấm số 2 này.' },
  { orderIndex: 4, userId: 202, content: 'Đoạn video ngắn phát rất mượt ngay trong trình xem ảnh.' },
  { orderIndex: 5, userId: 3, content: 'Ảnh nằm sau lớp phủ +N hiển thị đầy đủ khi mở album.' },
]

function minutesAgoDate(baseMs, minutes) {
  return new Date(baseMs - minutes * 60 * 1000)
}

function writeMockGalleryImages() {
  fs.mkdirSync(UPLOADS_POSTS_DIR, { recursive: true })
  let written = 0
  for (const spec of IMAGE_SPECS) {
    const filePath = path.join(UPLOADS_POSTS_DIR, spec.file)
    fs.writeFileSync(filePath, encodeScenePng(1200, 750, spec))
    written += 1
  }
  return written
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean)
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin
  }
  return null
}

function isValidWebmFile(filePath) {
  if (!fs.existsSync(filePath)) return false
  const stat = fs.statSync(filePath)
  if (stat.size < 1024) return false
  const fd = fs.openSync(filePath, 'r')
  try {
    const head = Buffer.alloc(4)
    fs.readSync(fd, head, 0, 4, 0)
    return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3
  } finally {
    fs.closeSync(fd)
  }
}

async function generateMockGalleryVideos(forceRegen = false) {
  fs.mkdirSync(UPLOADS_POSTS_DIR, { recursive: true })
  const missingSpecs = forceRegen
    ? VIDEO_SPECS
    : VIDEO_SPECS.filter((s) => !isValidWebmFile(path.join(UPLOADS_POSTS_DIR, s.file)))

  if (missingSpecs.length === 0) {
    return { generated: 0, reused: VIDEO_SPECS.length }
  }

  const chromeBin = findChromeBinary()
  if (!chromeBin) {
    throw new Error('Could not find Chrome or Edge binary to synthesize playable WebM videos')
  }

  const html = `<!doctype html>
<html>
<body>
<canvas id="c" width="640" height="360"></canvas>
<script>
const scenes = ${JSON.stringify(missingSpecs)};
async function recordScene(s) {
  const c = document.getElementById('c');
  const ctx = c.getContext('2d');
  const stream = c.captureStream(24);
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
    ? 'video/webm;codecs=vp8'
    : 'video/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 650000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const done = new Promise((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
  });
  rec.start(100);
  const start = performance.now();
  const duration = 2600;
  await new Promise((resolve) => {
    function frame(now) {
      const t = Math.min(1, (now - start) / duration);
      const g = ctx.createLinearGradient(0, 0, c.width, c.height);
      g.addColorStop(0, s.c1);
      g.addColorStop(1, s.c2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, c.width, c.height);
      for (let i = 0; i < 5; i += 1) {
        const px = (0.12 + 0.76 * ((t + i * 0.2) % 1)) * c.width;
        const py = (0.28 + 0.36 * Math.sin(t * Math.PI * 2 + i * 1.3)) * c.height;
        const rg = ctx.createRadialGradient(px, py, 8, px, py, 90);
        rg.addColorStop(0, s.orb);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(px, py, 90, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText(s.title, 28, 308);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(28, 324, 584, 6);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(28, 324, Math.round(584 * t), 6);
      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    }
    requestAnimationFrame(frame);
  });
  rec.stop();
  const blob = await done;
  await fetch('/upload?file=' + encodeURIComponent(s.file), { method: 'POST', body: blob });
}
(async () => {
  for (const s of scenes) {
    await recordScene(s);
  }
  await fetch('/done', { method: 'POST' });
})();
</script>
</body>
</html>`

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
          res.writeHead(200)
          res.end('ok')
        })
        return
      }
      if (url.pathname === '/done') {
        res.writeHead(200)
        res.end('done')
        if (saved >= missingSpecs.length) finish()
        else finish(new Error(`Expected ${missingSpecs.length} videos, saved ${saved}`))
        return
      }
      res.writeHead(404)
      res.end()
    })

    const timer = setTimeout(() => {
      finish(new Error(`Timed out generating WebM videos (saved ${saved}/${missingSpecs.length})`))
    }, 30000)

    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      chrome = spawn(
        chromeBin,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-first-run',
          '--autoplay-policy=no-user-gesture-required',
          `http://127.0.0.1:${port}/`,
        ],
        { stdio: 'ignore' },
      )
      chrome.on('error', (err) => finish(err))
    })
  })

  return { generated: missingSpecs.length, reused: VIDEO_SPECS.length - missingSpecs.length }
}

function removeMockGalleryAssets() {
  if (!fs.existsSync(UPLOADS_POSTS_DIR)) return 0
  let removed = 0
  for (const name of fs.readdirSync(UPLOADS_POSTS_DIR)) {
    if (name.startsWith(GALLERY_MEDIA_PREFIX) && (name.endsWith('.png') || name.endsWith('.webm'))) {
      fs.unlinkSync(path.join(UPLOADS_POSTS_DIR, name))
      removed += 1
    }
  }
  return removed
}

async function cleanGalleryPosts() {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [delRes] = await connection.query(
      'DELETE FROM profile_posts WHERE id LIKE ?',
      [`${GALLERY_POST_PREFIX}%`],
    )
    await connection.commit()
    const removedAssets = removeMockGalleryAssets()
    console.log(JSON.stringify({ mode: 'clean', deletedPosts: delRes.affectedRows, removedAssets }, null, 2))
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function seedGalleryPosts(forceRegenVideos = false) {
  const imagesWritten = writeMockGalleryImages()
  const videoStats = await generateMockGalleryVideos(forceRegenVideos)

  const baseMs = Date.now()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    const [activeUsers] = await connection.query(
      `SELECT id FROM users
       WHERE is_active = 1 AND deleted_at IS NULL AND deactivated_at IS NULL
       ORDER BY id ASC`,
    )
    const activeIds = activeUsers.map((r) => Number(r.id))
    if (activeIds.length === 0) {
      throw new Error('No active users found in local database')
    }
    const resolveUserId = (preferred) =>
      activeIds.includes(preferred) ? preferred : activeIds[preferred % activeIds.length]

    let totalMediaInserted = 0
    let totalMediaLikes = 0
    let totalMediaComments = 0
    let mediaCommentSeq = 1
    const summary = []

    for (const post of GALLERY_POSTS) {
      const authorId = resolveUserId(post.userId)
      const createdAt = minutesAgoDate(baseMs, post.minutesAgo)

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

      // Cascade cleans old media likes/comments for these deterministic mock posts on re-seed.
      await connection.execute('DELETE FROM profile_post_media WHERE post_id = ?', [post.id])

      const insertedMediaByOrder = new Map()
      let imageCount = 0
      let videoCount = 0

      for (let i = 0; i < post.media.length; i += 1) {
        const item = post.media[i]
        const [ins] = await connection.execute(
          `INSERT INTO profile_post_media (post_id, media_url, media_public_id, media_type, order_index)
           VALUES (?, ?, ?, ?, ?)`,
          [post.id, `/uploads/posts/${item.file}`, `local/posts/${item.file}`, item.type, i],
        )
        insertedMediaByOrder.set(i, Number(ins.insertId))
        totalMediaInserted += 1
        if (item.type === 'video') videoCount += 1
        else imageCount += 1
      }

      for (const likeSpec of PER_MEDIA_LIKES_TEMPLATE) {
        const mediaId = insertedMediaByOrder.get(likeSpec.orderIndex)
        if (!mediaId) continue
        const reactorId = resolveUserId(likeSpec.userId)
        await connection.execute(
          `INSERT INTO profile_post_media_likes (post_id, media_id, user_id, reaction)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE reaction = VALUES(reaction)`,
          [post.id, mediaId, reactorId, likeSpec.reaction],
        )
        totalMediaLikes += 1
      }

      for (const cSpec of PER_MEDIA_COMMENTS_TEMPLATE) {
        const mediaId = insertedMediaByOrder.get(cSpec.orderIndex)
        if (!mediaId) continue
        const commenterId = resolveUserId(cSpec.userId)
        const cDate = minutesAgoDate(baseMs, Math.max(1, post.minutesAgo - 2))
        await connection.execute(
          `INSERT INTO profile_post_media_comments (id, post_id, media_id, user_id, content, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
           ON DUPLICATE KEY UPDATE content = VALUES(content), deleted_at = NULL`,
          [mediaCommentId(mediaCommentSeq), post.id, mediaId, commenterId, cSpec.content, cDate, cDate],
        )
        mediaCommentSeq += 1
        totalMediaComments += 1
      }

      summary.push({
        postId: post.id,
        authorId,
        images: imageCount,
        videos: videoCount,
        totalMedia: post.media.length,
      })
    }

    for (const [postNum, rawUserId, reaction] of GALLERY_POST_REACTIONS) {
      await connection.execute(
        `INSERT INTO profile_post_likes (post_id, user_id, reaction)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE reaction = VALUES(reaction)`,
        [postId(postNum), resolveUserId(rawUserId), reaction],
      )
    }

    for (const c of GALLERY_POST_COMMENTS) {
      const createdAt = minutesAgoDate(baseMs, c.minutesAgo)
      await connection.execute(
        `INSERT INTO profile_post_comments (
           id, post_id, user_id, parent_comment_id, root_comment_id, reply_to_user_id, depth,
           content, created_at, updated_at, deleted_at
         ) VALUES (?, ?, ?, NULL, NULL, NULL, 0, ?, ?, ?, NULL)
         ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at = VALUES(updated_at), deleted_at = NULL`,
        [c.id, postId(c.post), resolveUserId(c.user), c.content, createdAt, createdAt],
      )
    }

    const allIds = GALLERY_POSTS.map((p) => p.id)
    await connection.query(
      `UPDATE profile_posts p
       SET likes_count = (SELECT COUNT(*) FROM profile_post_likes l WHERE l.post_id = p.id),
           comments_count = (SELECT COUNT(*) FROM profile_post_comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL)
       WHERE p.id IN (?)`,
      [allIds],
    )

    await connection.commit()
    console.log(
      JSON.stringify(
        {
          mode: 'seed',
          imagesWritten,
          videosGenerated: videoStats.generated,
          videosReused: videoStats.reused,
          postsUpserted: GALLERY_POSTS.length,
          totalMediaInserted,
          totalMediaLikes,
          totalMediaComments,
          posts: summary,
        },
        null,
        2,
      ),
    )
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
    throw new Error('Refusing to seed mock gallery posts when NODE_ENV=production')
  }
  if (args.has('--clean')) {
    await cleanGalleryPosts()
  } else {
    await seedGalleryPosts(args.has('--regen-videos'))
  }
}

main()
  .catch((error) => {
    console.error('[seed-mock-gallery-posts] Failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end().catch(() => {})
  })
