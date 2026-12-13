const express = require('express')
const multer = require('multer')
const { avatarUpload, coverUpload } = require('../../config/upload')
const {
  changePasswordRateLimit,
  reportMessageRateLimit,
  updateProfileRateLimit,
  uploadAvatarRateLimit,
} = require('../../middleware/rateLimit.middleware')
const {
  blockUser,
  changePassword,
  deactivateAccount,
  deleteAccount,
  getProfile,
  getPublicProfile,
  listSessions,
  reportUser,
  revokeOtherSessions,
  revokeSession,
  unblockUser,
  updateAvatar,
  updateCover,
  updatePrivacy,
  updateProfile,
} = require('../../controllers/core/user.controller')
const timelineController = require('../../controllers/core/timeline.controller')

const ALLOWED_POST_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
])

const postMediaMulter = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase()
    const okExt = /\.(jpe?g|png|gif|webp|avif|mp4|webm|mov|m4v)$/i.test(name)
    if (!ALLOWED_POST_MIMES.has(file.mimetype) || !okExt) {
      const err = new Error('Chỉ hỗ trợ ảnh hoặc video hợp lệ cho bài viết!')
      err.statusCode = 422
      return cb(err)
    }
    cb(null, true)
  },
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
})

const router = express.Router()

router.get('/me', getProfile)
router.patch('/me', updateProfileRateLimit, updateProfile)
router.patch('/me/password', changePasswordRateLimit, changePassword)
router.patch('/me/privacy', updateProfileRateLimit, updatePrivacy)
router.patch('/me/avatar', uploadAvatarRateLimit, avatarUpload.single('avatar'), updateAvatar)
router.patch('/me/cover', uploadAvatarRateLimit, coverUpload.single('cover'), updateCover)
router.get('/me/sessions', listSessions)
router.delete('/me/sessions/others', revokeOtherSessions)
router.delete('/me/sessions/:sessionId', revokeSession)
router.post('/me/deactivate', changePasswordRateLimit, deactivateAccount)
router.delete('/me', changePasswordRateLimit, deleteAccount)

// Timeline posts & comments
router.post('/me/posts', updateProfileRateLimit, postMediaMulter.array('media', 10), timelineController.createPost)
router.get('/me/saved-posts', timelineController.listSavedPosts)
router.get('/posts/:postId/media/:mediaId/:kind', timelineController.getPostMedia)
router.patch('/posts/:postId', updateProfileRateLimit, postMediaMulter.array('media', 10), timelineController.updatePost)
router.delete('/posts/:postId', timelineController.deletePost)
router.post('/posts/:postId/react', timelineController.togglePostReaction)
router.post('/posts/:postId/save', timelineController.toggleSavePost)
router.post('/posts/:postId/comments', timelineController.addPostComment)
router.patch('/posts/:postId/comments/:commentId', timelineController.updatePostComment)
router.delete('/posts/:postId/comments/:commentId', timelineController.deletePostComment)

// Public profile, social lists, block & report
router.get('/:userId/posts', timelineController.listUserPosts)
router.get('/:userId/follow-stats', timelineController.getFollowStats)
router.post('/:userId/follow', timelineController.toggleFollow)
router.get('/:userId/followers', timelineController.listFollowers)
router.get('/:userId/following', timelineController.listFollowing)
router.get('/:userId/friends', timelineController.listUserFriends)
router.post('/:userId/block', blockUser)
router.delete('/:userId/block', unblockUser)
router.post('/:userId/report', reportMessageRateLimit, reportUser)
router.get('/:userId', getPublicProfile)

module.exports = router
