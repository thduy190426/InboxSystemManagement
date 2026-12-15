const {
  getMilestonePreferences,
  upsertMilestonePreferences,
  validateMilestonePreferencesPayload,
} = require('../../services/notifications/milestonePreferences.service')
const {
  getUpcomingMilestonesForUser,
} = require('../../services/notifications/milestoneScheduler.service')

async function getMyMilestonePreferences(request, response, next) {
  try {
    const preferences = await getMilestonePreferences(request.user.id)
    response.json({ preferences })
  } catch (error) {
    next(error)
  }
}

async function updateMyMilestonePreferences(request, response, next) {
  try {
    const validation = validateMilestonePreferencesPayload(request.body)
    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Thiết lập thông báo cột mốc không hợp lệ.',
        errors: validation.errors,
      })
    }

    const preferences = await upsertMilestonePreferences(request.user.id, validation.data)
    response.json({
      message: 'Đã lưu thiết lập thông báo sự kiện và cột mốc.',
      preferences,
    })
  } catch (error) {
    next(error)
  }
}

async function listUpcomingMilestones(request, response, next) {
  try {
    const rawDays = Number(request.query.days)
    const horizonDays = Number.isInteger(rawDays) && rawDays >= 1 && rawDays <= 90 ? rawDays : 30
    const milestones = await getUpcomingMilestonesForUser(request.user.id, { horizonDays })
    response.json({ milestones })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getMyMilestonePreferences,
  listUpcomingMilestones,
  updateMyMilestonePreferences,
}
