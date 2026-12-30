/* eslint-disable no-console */
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

require(path.resolve(__dirname, '../node_modules/dotenv')).config({
  path: path.resolve(__dirname, '../.env'),
})

const { pool } = require('../src/config/db')

const MOCK_POST_PREFIX = '706f7374-0000-4000-9000-'
const MOCK_COMMENT_PREFIX = '636d7400-0000-4000-9000-'
const MOCK_MEDIA_PREFIX = 'mock-post-'
const UPLOADS_POSTS_DIR = path.resolve(__dirname, '../uploads/posts')

const postId = (n) => `${MOCK_POST_PREFIX}${String(n).padStart(12, '0')}`
const commentId = (n) => `${MOCK_COMMENT_PREFIX}${String(n).padStart(12, '0')}`

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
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
  const { bgTop, bgBottom, accent, glow, style } = spec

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
        const wave = 0.52 + 0.14 * Math.sin(nx * Math.PI * 2.2) + 0.06 * Math.cos(nx * Math.PI * 4.5)
        const band = Math.exp(-Math.pow((ny - wave) / 0.18, 2))
        const dSun = Math.hypot((nx - 0.72) * 1.6, ny - 0.30)
        const sunGlow = Math.exp(-dSun * dSun * 9)
        r = lerp(r, glow[0], band * 0.55 + sunGlow * 0.45)
        g = lerp(g, glow[1], band * 0.55 + sunGlow * 0.45)
        b = lerp(b, glow[2], band * 0.55 + sunGlow * 0.45)
        if (ny > 0.72 + 0.05 * Math.sin(nx * Math.PI * 3.1)) {
          r = lerp(r, accent[0], 0.65)
          g = lerp(g, accent[1], 0.65)
          b = lerp(b, accent[2], 0.65)
        }
      } else if (style === 'mountains') {
        const sun = Math.hypot((nx - 0.5) * 1.6, ny - 0.36)
        const halo = Math.exp(-sun * sun * 10)
        r = lerp(r, glow[0], halo * 0.75)
        g = lerp(g, glow[1], halo * 0.75)
        b = lerp(b, glow[2], halo * 0.75)
        if (sun < 0.16) {
          r = lerp(r, 255, 0.78)
          g = lerp(g, 245, 0.78)
          b = lerp(b, 224, 0.78)
        }
        const ridge1 = 0.58 + 0.09 * Math.sin(nx * 5.2 + 0.6) + 0.04 * Math.sin(nx * 11.4)
        const ridge2 = 0.70 + 0.08 * Math.sin(nx * 4.1 + 2.4) + 0.03 * Math.cos(nx * 10.2)
        const ridge3 = 0.82 + 0.04 * Math.sin(nx * 6.0 + 1.1)
        if (ny > ridge1) {
          r = lerp(r, accent[0], 0.48)
          g = lerp(g, accent[1], 0.48)
          b = lerp(b, accent[2], 0.48)
        }
        if (ny > ridge2) {
          r = lerp(r, accent[0] * 0.62, 0.76)
          g = lerp(g, accent[1] * 0.62, 0.76)
          b = lerp(b, accent[2] * 0.62, 0.76)
        }
        if (ny > ridge3) {
          r = lerp(r, 15, 0.82)
          g = lerp(g, 23, 0.82)
          b = lerp(b, 42, 0.82)
        }
      } else if (style === 'grid') {
        const d1 = Math.hypot((nx - 0.25) * 1.6, ny - 0.35)
        const d2 = Math.hypot((nx - 0.78) * 1.6, ny - 0.65)
        const orb1 = Math.exp(-d1 * d1 * 5.5)
        const orb2 = Math.exp(-d2 * d2 * 6.0)
        r = lerp(r, glow[0], orb1 * 0.55)
        g = lerp(g, glow[1], orb1 * 0.55)
        b = lerp(b, glow[2], orb1 * 0.55)
        r = lerp(r, accent[0], orb2 * 0.50)
        g = lerp(g, accent[1], orb2 * 0.50)
        b = lerp(b, accent[2], orb2 * 0.50)
        const gx = x % 60 === 0 || y % 60 === 0
        if (gx) {
          r = lerp(r, 255, 0.08)
          g = lerp(g, 255, 0.08)
          b = lerp(b, 255, 0.08)
        }
        const inCard = nx > 0.14 && nx < 0.86 && ny > 0.18 && ny < 0.82
        const onBorder =
          inCard &&
          (Math.abs(nx - 0.14) < 0.004 || Math.abs(nx - 0.86) < 0.004 ||
            Math.abs(ny - 0.18) < 0.006 || Math.abs(ny - 0.82) < 0.006)
        if (inCard) {
          r = lerp(r, 255, 0.09)
          g = lerp(g, 255, 0.09)
          b = lerp(b, 255, 0.09)
        }
        if (onBorder) {
          r = lerp(r, 255, 0.28)
          g = lerp(g, 255, 0.28)
          b = lerp(b, 255, 0.28)
        }
      } else {
        const orbs = [
          { cx: 0.22, cy: 0.30, k: 7, c: glow, a: 0.65 },
          { cx: 0.78, cy: 0.28, k: 6, c: accent, a: 0.58 },
          { cx: 0.50, cy: 0.76, k: 4.5, c: glow, a: 0.42 },
        ]
        for (const orb of orbs) {
          const d = Math.hypot((nx - orb.cx) * 1.6, ny - orb.cy)
          const w = Math.exp(-d * d * orb.k) * orb.a
          r = lerp(r, orb.c[0], w)
          g = lerp(g, orb.c[1], w)
          b = lerp(b, orb.c[2], w)
        }
        const ring = Math.hypot((nx - 0.5) * 1.6, ny - 0.5)
        if (Math.abs(ring - 0.34) < 0.012) {
          r = lerp(r, 255, 0.28)
          g = lerp(g, 255, 0.28)
          b = lerp(b, 255, 0.28)
        }
        if (Math.abs(ring - 0.48) < 0.005) {
          r = lerp(r, 255, 0.16)
          g = lerp(g, 255, 0.16)
          b = lerp(b, 255, 0.16)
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
  { file: 'mock-post-01.png', style: 'grid', bgTop: [12, 34, 48], bgBottom: [15, 118, 110], glow: [56, 189, 248], accent: [20, 184, 166] },
  { file: 'mock-post-02.png', style: 'aurora', bgTop: [17, 24, 39], bgBottom: [30, 58, 138], glow: [45, 212, 191], accent: [15, 118, 110] },
  { file: 'mock-post-03.png', style: 'bokeh', bgTop: [30, 41, 59], bgBottom: [15, 118, 110], glow: [94, 234, 212], accent: [244, 114, 182] },
  { file: 'mock-post-04.png', style: 'mountains', bgTop: [30, 27, 75], bgBottom: [249, 115, 22], glow: [253, 186, 116], accent: [79, 70, 229] },
  { file: 'mock-post-05.png', style: 'mountains', bgTop: [12, 74, 110], bgBottom: [167, 243, 208], glow: [254, 240, 138], accent: [13, 148, 136] },
  { file: 'mock-post-06.png', style: 'bokeh', bgTop: [67, 20, 7], bgBottom: [180, 83, 9], glow: [253, 224, 71], accent: [251, 146, 60] },
  { file: 'mock-post-07.png', style: 'aurora', bgTop: [24, 24, 27], bgBottom: [17, 94, 89], glow: [34, 211, 238], accent: [52, 211, 153] },
  { file: 'mock-post-08.png', style: 'grid', bgTop: [49, 46, 129], bgBottom: [15, 118, 110], glow: [192, 132, 252], accent: [56, 189, 248] },
]

// Preserve existing accepted edges and keep 3 <-> 5 pending for request UX testing.
const FRIEND_PAIRS = [
  [1, 4],
  [1, 202],
  [2, 202],
  [2, 3],
]

const FOLLOW_EDGES = [
  [1, 2],
  [1, 3],
  [1, 4],
  [1, 202],
  [2, 3],
  [2, 4],
  [2, 5],
  [2, 202],
  [202, 1],
  [202, 2],
  [202, 3],
  [202, 4],
  [202, 5],
  [4, 1],
  [4, 2],
  [3, 1],
  [3, 2],
  [5, 2],
]

const POSTS = [
  {
    id: postId(101),
    userId: 202,
    privacy: 'public',
    minutesAgo: 25,
    content: 'Cập nhật giao diện Feed & bảo mật phiên đăng nhập tuần này đã hoàn tất. Cảm ơn mọi người đã góp ý để trải nghiệm mượt và rõ ràng hơn trên cả desktop lẫn mobile.\n\n#InboxSystem #CapNhat #SanPham #BaoMat',
    media: ['mock-post-01.png', 'mock-post-08.png'],
  },
  {
    id: postId(102),
    userId: 202,
    privacy: 'friends',
    minutesAgo: 180,
    content: 'Ghi chú nội bộ nhóm bạn thân: quý tới tụi mình ưu tiên tối ưu thông báo đẩy, lọc bài viết theo hashtag và đồng bộ chủ đề tối.\n\n#Roadmap #Team',
    media: [],
  },
  {
    id: postId(103),
    userId: 2,
    privacy: 'public',
    minutesAgo: 70,
    content: 'Gợi ý nhỏ cuối năm: bật xác thực 2 bước (2FA), rà soát danh sách thiết bị đang đăng nhập và đổi mật khẩu định kỳ để giữ tài khoản an toàn.\n\n#BaoMat #2FA #MeoHay',
    media: ['mock-post-07.png'],
  },
  {
    id: postId(104),
    userId: 2,
    privacy: 'friends',
    minutesAgo: 310,
    content: 'Cuối tuần gặp nhau làm ly cà phê đá, tổng kết lại những cột mốc đáng nhớ trong năm và lên kế hoạch cho dự án mới.\n\n#CafeCuoiTuan #SaiGon #DongNghiep',
    media: ['mock-post-03.png', 'mock-post-06.png', 'mock-post-02.png'],
  },
  {
    id: postId(105),
    userId: 1,
    privacy: 'public',
    minutesAgo: 45,
    content: 'Bộ ảnh màu sắc chuyến đi nghỉ cuối năm: ánh sáng bình minh, núi đồi sương nhẹ và buổi tối yên tĩnh. Bấm vào từng ảnh để xem trình chiếu toàn màn hình nhé.\n\n#DuLich #DaLat #NhiepAnh #CuoiTuan',
    media: ['mock-post-04.png', 'mock-post-05.png', 'mock-post-06.png', 'mock-post-02.png'],
  },
  {
    id: postId(106),
    userId: 1,
    privacy: 'friends',
    minutesAgo: 420,
    content: 'Tối nay hoàn thiện xong phần kiểm tra quyền xem bài viết và tối ưu giao diện trang cá nhân. Mọi người thử lướt Feed rồi cho mình xin cảm nhận nhé.\n\n#Frontend #TypeScript #UIUX',
    media: ['mock-post-01.png'],
  },
  {
    id: postId(107),
    userId: 1,
    privacy: 'only_me',
    minutesAgo: 540,
    content: 'Bản nháp cá nhân (chỉ mình tôi): kiểm tra lại checklist phát hành, dọn tệp tạm và rà soát bản dịch tiếng Anh / tiếng Việt.\n\n#Checklist #CaNhan',
    media: [],
  },
  {
    id: postId(108),
    userId: 3,
    privacy: 'public',
    minutesAgo: 120,
    content: 'Buổi sáng chạy nhẹ 5km quanh công viên rồi ghé quán quen uống ly bạc xỉu. Đầu óc nhẹ tênh để bắt đầu ngày làm việc mới.\n\n#ChayBo #BuoiSang #SucKhoe',
    media: ['mock-post-05.png'],
  },
  {
    id: postId(109),
    userId: 3,
    privacy: 'friends',
    minutesAgo: 620,
    content: 'Bài viết chế độ Bạn bè từ User Test 1: tài khoản nào chỉ Follow mà chưa kết bạn sẽ không thấy bài này trên Feed.\n\n#QuyenRiengTu #BanBe',
    media: [],
  },
  {
    id: postId(110),
    userId: 4,
    privacy: 'public',
    minutesAgo: 95,
    content: 'Góc đọc sách và làm việc sáng nay khá chill. Đang đọc lại chương về thiết kế hệ thống phân tán và ghi chú khá nhiều ý hay.\n\n#DocSach #GocLamViec #LapTrinh',
    media: ['mock-post-03.png', 'mock-post-08.png'],
  },
  {
    id: postId(111),
    userId: 4,
    privacy: 'friends',
    minutesAgo: 880,
    content: 'Cuối tuần này cả nhóm có ai rảnh đi ăn tối không? Nếu kịp mình đặt bàn trước lúc 19h ở trung tâm.\n\n#CuoiTuan #BanBe #GapMat',
    media: [],
  },
  {
    id: postId(112),
    userId: 5,
    privacy: 'public',
    minutesAgo: 260,
    content: 'Hoàng hôn hôm nay cam rực rất đẹp. Bài công khai này hiển thị cho bạn bè và người theo dõi của User Test 3.\n\n#HoangHon #CheckIn #ThuGian',
    media: ['mock-post-04.png'],
  },
]

const REACTIONS = [
  [101, 1, 'love'], [101, 2, 'wow'], [101, 3, 'like'], [101, 4, 'love'], [101, 5, 'like'],
  [102, 1, 'like'], [102, 2, 'love'],
  [103, 1, 'like'], [103, 3, 'wow'], [103, 4, 'like'], [103, 202, 'love'],
  [104, 1, 'haha'], [104, 3, 'love'], [104, 202, 'like'],
  [105, 2, 'wow'], [105, 3, 'love'], [105, 4, 'love'], [105, 202, 'like'],
  [106, 2, 'like'], [106, 4, 'love'], [106, 202, 'wow'],
  [108, 1, 'like'], [108, 2, 'love'], [108, 4, 'haha'],
  [109, 2, 'like'], [109, 4, 'sad'],
  [110, 1, 'love'], [110, 2, 'like'], [110, 3, 'wow'], [110, 5, 'like'], [110, 202, 'like'],
  [111, 1, 'love'], [111, 3, 'like'], [111, 5, 'haha'],
  [112, 2, 'wow'], [112, 4, 'love'], [112, 202, 'like'],
]

const COMMENTS = [
  { id: commentId(1), post: 101, user: 1, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 20, content: 'Giao diện mới gọn hơn hẳn, cuộn mượt cả trên màn hình nhỏ.' },
  { id: commentId(2), post: 101, user: 2, parent: commentId(1), root: commentId(1), replyTo: 1, depth: 1, minutesAgo: 17, content: 'Mình cũng thấy phần lọc hashtag dễ dùng hơn trước nhiều.' },
  { id: commentId(3), post: 101, user: 202, parent: commentId(2), root: commentId(1), replyTo: 2, depth: 2, minutesAgo: 14, content: 'Cảm ơn hai bạn nhé, có lỗi hiển thị nào cứ báo trực tiếp mình sửa ngay.' },
  { id: commentId(4), post: 101, user: 4, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 12, content: 'Rất thích phần phân biệt tab Bạn bè, Đang theo dõi và Đã lưu.' },
  { id: commentId(5), post: 102, user: 2, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 150, content: 'Đồng ý ưu tiên thông báo đẩy trước nhé.' },
  { id: commentId(6), post: 103, user: 1, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 55, content: 'Mình vừa bật 2FA xong, rất nhanh và yên tâm hơn.' },
  { id: commentId(7), post: 103, user: 202, parent: commentId(6), root: commentId(6), replyTo: 1, depth: 1, minutesAgo: 50, content: 'Chuẩn luôn, nhớ lưu mã dự phòng ở nơi an toàn nhé.' },
  { id: commentId(8), post: 104, user: 1, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 260, content: '3 tấm phối màu dịu mắt quá, lần sau cho mình tham gia với.' },
  { id: commentId(9), post: 105, user: 4, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 35, content: 'Lưới 4 ảnh hiển thị cân đối ghê, ảnh núi bình minh nhìn rất thư giãn.' },
  { id: commentId(10), post: 105, user: 2, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 30, content: 'Bấm phóng to xem nét mượt lắm.' },
  { id: commentId(11), post: 105, user: 1, parent: commentId(9), root: commentId(9), replyTo: 4, depth: 1, minutesAgo: 22, content: 'Cảm ơn Hai nhé, mình cũng thích tấm đó nhất.' },
  { id: commentId(12), post: 106, user: 202, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 360, content: 'Kiểm tra quyền xem giữa Follow-only và Friends chạy đúng thiết kế rồi.' },
  { id: commentId(13), post: 108, user: 1, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 90, content: 'Tinh thần thể thao sáng sớm đáng học hỏi quá.' },
  { id: commentId(14), post: 109, user: 4, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 500, content: 'Xác nhận bạn bè thấy bài này bình thường nha.' },
  { id: commentId(15), post: 110, user: 1, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 80, content: 'Khi nào đọc xong cho mình mượn ghi chú chương phân tán nhé.' },
  { id: commentId(16), post: 110, user: 4, parent: commentId(15), root: commentId(15), replyTo: 1, depth: 1, minutesAgo: 72, content: 'Ok Duy, mình tổng hợp xong sẽ gửi qua khung chat.' },
  { id: commentId(17), post: 111, user: 1, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 700, content: 'Mình đăng ký 1 chỗ nhé, 19h hợp lý đó.' },
  { id: commentId(18), post: 111, user: 5, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 680, content: 'Mình chốt luôn nha.' },
  { id: commentId(19), post: 112, user: 4, parent: null, root: null, replyTo: null, depth: 0, minutesAgo: 200, content: 'Màu trời chiều nay đỉnh thật sự.' },
]

const COMMENT_LIKES = [
  [1, 2], [1, 4], [1, 202],
  [2, 1], [3, 1], [3, 2],
  [6, 2], [9, 1], [9, 202],
  [10, 1], [15, 4], [17, 4],
]

const SAVES = [
  [1, 101], [1, 103], [1, 110],
  [2, 101], [2, 105],
  [202, 105], [202, 110],
  [4, 101], [4, 103],
]

function minutesAgoDate(baseMs, minutes) {
  return new Date(baseMs - minutes * 60 * 1000)
}

function writeMockImages() {
  fs.mkdirSync(UPLOADS_POSTS_DIR, { recursive: true })
  for (const spec of IMAGE_SPECS) {
    const filePath = path.join(UPLOADS_POSTS_DIR, spec.file)
    fs.writeFileSync(filePath, encodeScenePng(1200, 750, spec))
  }
}

function removeMockImages() {
  if (!fs.existsSync(UPLOADS_POSTS_DIR)) return 0
  let removed = 0
  for (const name of fs.readdirSync(UPLOADS_POSTS_DIR)) {
    if (name.startsWith(MOCK_MEDIA_PREFIX) && name.endsWith('.png')) {
      fs.unlinkSync(path.join(UPLOADS_POSTS_DIR, name))
      removed += 1
    }
  }
  return removed
}

async function cleanMockPosts() {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [delRes] = await connection.query(
      'DELETE FROM profile_posts WHERE id LIKE ?',
      [`${MOCK_POST_PREFIX}%`],
    )
    await connection.commit()
    const removedImages = removeMockImages()
    console.log(JSON.stringify({ mode: 'clean', deletedPosts: delRes.affectedRows, removedImages }, null, 2))
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function seedMockPosts() {
  writeMockImages()
  const baseMs = Date.now()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    const expectedUserIds = [...new Set([
      ...FRIEND_PAIRS.flat(),
      ...FOLLOW_EDGES.flat(),
      ...POSTS.map((p) => p.userId),
      ...REACTIONS.map((r) => r[1]),
      ...COMMENTS.map((c) => c.user),
      ...COMMENT_LIKES.map((c) => c[1]),
      ...SAVES.map((s) => s[0]),
    ])]
    const [existingUsers] = await connection.query(
      'SELECT id FROM users WHERE id IN (?) AND deleted_at IS NULL',
      [expectedUserIds],
    )
    const foundIds = new Set(existingUsers.map((row) => Number(row.id)))
    const missingIds = expectedUserIds.filter((id) => !foundIds.has(id))
    if (missingIds.length) {
      throw new Error(`Missing required local user IDs: ${missingIds.join(', ')}`)
    }

    for (const [a, b] of FRIEND_PAIRS) {
      await connection.execute(
        `INSERT INTO contacts (owner_user_id, contact_user_id, status, requested_by, accepted_at)
         VALUES (?, ?, 'accepted', ?, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE
           status = IF(status = 'blocked', status, 'accepted'),
           accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP)`,
        [a, b, a],
      )
      await connection.execute(
        `INSERT INTO contacts (owner_user_id, contact_user_id, status, requested_by, accepted_at)
         VALUES (?, ?, 'accepted', ?, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE
           status = IF(status = 'blocked', status, 'accepted'),
           accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP)`,
        [b, a, a],
      )
    }

    for (const [followerId, followingId] of FOLLOW_EDGES) {
      await connection.execute(
        `INSERT IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)`,
        [followerId, followingId],
      )
    }

    for (const post of POSTS) {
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
        [post.id, post.userId, post.content, post.privacy, createdAt, createdAt],
      )

      await connection.execute('DELETE FROM profile_post_media WHERE post_id = ?', [post.id])
      for (let i = 0; i < post.media.length; i += 1) {
        const fileName = post.media[i]
        await connection.execute(
          `INSERT INTO profile_post_media (post_id, media_url, media_public_id, media_type, order_index)
           VALUES (?, ?, ?, 'image', ?)`,
          [post.id, `/uploads/posts/${fileName}`, `local/posts/${fileName}`, i],
        )
      }
    }

    for (const [postNum, userId, reaction] of REACTIONS) {
      await connection.execute(
        `INSERT INTO profile_post_likes (post_id, user_id, reaction)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE reaction = VALUES(reaction)`,
        [postId(postNum), userId, reaction],
      )
    }

    for (const c of COMMENTS) {
      const createdAt = minutesAgoDate(baseMs, c.minutesAgo)
      await connection.execute(
        `INSERT INTO profile_post_comments (
           id, post_id, user_id, parent_comment_id, root_comment_id, reply_to_user_id, depth,
           content, created_at, updated_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
         ON DUPLICATE KEY UPDATE
           content = VALUES(content),
           parent_comment_id = VALUES(parent_comment_id),
           root_comment_id = VALUES(root_comment_id),
           reply_to_user_id = VALUES(reply_to_user_id),
           depth = VALUES(depth),
           created_at = VALUES(created_at),
           updated_at = VALUES(updated_at),
           deleted_at = NULL`,
        [c.id, postId(c.post), c.user, c.parent, c.root, c.replyTo, c.depth, c.content, createdAt, createdAt],
      )
    }

    for (const [commentNum, userId] of COMMENT_LIKES) {
      await connection.execute(
        `INSERT IGNORE INTO profile_post_comment_likes (comment_id, user_id) VALUES (?, ?)`,
        [commentId(commentNum), userId],
      )
    }

    for (const [userId, postNum] of SAVES) {
      await connection.execute(
        `INSERT IGNORE INTO profile_post_saves (post_id, user_id) VALUES (?, ?)`,
        [postId(postNum), userId],
      )
    }

    const allMockIds = POSTS.map((p) => p.id)
    await connection.query(
      `UPDATE profile_posts p
       SET likes_count = (SELECT COUNT(*) FROM profile_post_likes l WHERE l.post_id = p.id),
           comments_count = (SELECT COUNT(*) FROM profile_post_comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL)
       WHERE p.id IN (?)`,
      [allMockIds],
    )

    await connection.commit()
    console.log(JSON.stringify({
      mode: 'seed',
      imagesWritten: IMAGE_SPECS.length,
      friendPairsUpserted: FRIEND_PAIRS.length,
      followEdgesEnsured: FOLLOW_EDGES.length,
      postsUpserted: POSTS.length,
      reactionsUpserted: REACTIONS.length,
      commentsUpserted: COMMENTS.length,
      commentLikesEnsured: COMMENT_LIKES.length,
      savesEnsured: SAVES.length,
    }, null, 2))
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
    throw new Error('Refusing to seed mock posts when NODE_ENV=production')
  }
  if (args.has('--clean')) {
    await cleanMockPosts()
  } else {
    await seedMockPosts()
  }
}

main()
  .catch((error) => {
    console.error('[seed-mock-posts] Failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end().catch(() => {})
  })
