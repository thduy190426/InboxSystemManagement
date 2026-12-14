const express = require('express')
const { postMediaUpload } = require('../../middleware/upload.middleware')
const { updateProfileRateLimit } = require('../../middleware/rateLimit.middleware')
const timelineController = require('../../controllers/core/timeline.controller')
const postCommentController = require('../../controllers/core/postComment.controller')
const followController = require('../../controllers/core/follow.controller')

const router = express.Router()

router.post('/me/posts', updateProfileRateLimit, postMediaUpload.array('media', 10), timelineController.createPost)
router.get('/me/saved-posts', timelineController.listSavedPosts)
router.get('/posts/:postId/media/:mediaId/:kind', timelineController.getPostMedia)
router.patch('/posts/:postId', updateProfileRateLimit, postMediaUpload.array('media', 10), timelineController.updatePost)
router.delete('/posts/:postId', timelineController.deletePost)
router.post('/posts/:postId/react', timelineController.togglePostReaction)
router.post('/posts/:postId/save', timelineController.toggleSavePost)
router.post('/posts/:postId/comments', postCommentController.addPostComment)
router.patch('/posts/:postId/comments/:commentId', postCommentController.updatePostComment)
router.delete('/posts/:postId/comments/:commentId', postCommentController.deletePostComment)

router.get('/:userId/posts', timelineController.listUserPosts)
router.get('/:userId/follow-stats', followController.getFollowStats)
router.post('/:userId/follow', followController.toggleFollow)
router.get('/:userId/followers', followController.listFollowers)
router.get('/:userId/following', followController.listFollowing)
router.get('/:userId/friends', followController.listUserFriends)

module.exports = router
