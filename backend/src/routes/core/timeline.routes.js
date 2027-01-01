const express = require('express')
const { postMediaUpload } = require('../../middleware/upload.middleware')
const {
  commentRateLimit,
  contactMutationRateLimit,
  placesSearchRateLimit,
  reactionRateLimit,
  updateProfileRateLimit,
} = require('../../middleware/rateLimit.middleware')
const timelineController = require('../../controllers/core/timeline.controller')
const postMetaController = require('../../controllers/core/postMeta.controller')
const postCommentController = require('../../controllers/core/postComment.controller')
const postMediaInteractionController = require('../../controllers/core/postMediaInteraction.controller')
const followController = require('../../controllers/core/follow.controller')
const contentReportsController = require('../../controllers/system/contentReports.controller')

const router = express.Router()

router.get('/feed', timelineController.getSocialFeed)
router.get('/taggable', postMetaController.listTaggableUsers)
router.get('/places/search', placesSearchRateLimit, postMetaController.searchPlacesHandler)
router.post('/me/posts', updateProfileRateLimit, postMediaUpload.array('media', 10), timelineController.createPost)
router.get('/me/saved-posts', timelineController.listSavedPosts)
router.get('/me/tagged-posts', timelineController.listMyTaggedPosts)
router.get('/posts/:postId', timelineController.getPostById)
router.patch('/posts/:postId/tags/me', reactionRateLimit, timelineController.manageMyPostTag)
router.delete('/posts/:postId/tags/me', reactionRateLimit, timelineController.removeMyPostTag)
router.get('/posts/:postId/media-interactions', postMediaInteractionController.getPostMediaSummary)
router.get('/posts/:postId/media/:mediaId/interactions', postMediaInteractionController.getPostMediaInteractions)
router.get('/posts/:postId/media/:mediaId/:kind', timelineController.getPostMedia)
router.post('/posts/:postId/media/:mediaId/react', reactionRateLimit, postMediaInteractionController.togglePostMediaReaction)
router.post('/posts/:postId/media/:mediaId/comments', commentRateLimit, postMediaInteractionController.addPostMediaComment)
router.delete('/posts/:postId/media/:mediaId/comments/:commentId', commentRateLimit, postMediaInteractionController.deletePostMediaComment)
router.post('/posts/:postId/media/:mediaId/report', contactMutationRateLimit, contentReportsController.reportPostMedia)
router.patch('/posts/:postId', updateProfileRateLimit, postMediaUpload.array('media', 10), timelineController.updatePost)
router.delete('/posts/:postId', updateProfileRateLimit, timelineController.deletePost)
router.post('/posts/:postId/react', reactionRateLimit, timelineController.togglePostReaction)
router.get('/posts/:postId/reactions', timelineController.listPostReactions)
router.post('/posts/:postId/save', reactionRateLimit, timelineController.toggleSavePost)
router.post('/posts/:postId/report', contactMutationRateLimit, contentReportsController.reportPost)
router.get('/posts/:postId/comments', postCommentController.listPostComments)
router.post('/posts/:postId/comments', commentRateLimit, postCommentController.addPostComment)
router.post('/posts/:postId/comments/:commentId/like', reactionRateLimit, postCommentController.togglePostCommentLike)
router.post('/posts/:postId/comments/:commentId/report', contactMutationRateLimit, contentReportsController.reportPostComment)
router.patch('/posts/:postId/comments/:commentId', commentRateLimit, postCommentController.updatePostComment)
router.delete('/posts/:postId/comments/:commentId', commentRateLimit, postCommentController.deletePostComment)

router.get('/:userId/posts', timelineController.listUserPosts)
router.get('/:userId/follow-stats', followController.getFollowStats)
router.post('/:userId/follow', contactMutationRateLimit, followController.toggleFollow)
router.get('/:userId/followers', followController.listFollowers)
router.get('/:userId/following', followController.listFollowing)
router.get('/:userId/friends', followController.listUserFriends)

module.exports = router
