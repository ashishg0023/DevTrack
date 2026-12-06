const Project = require('../models/Project');
const Story = require('../models/Story');
const Epic = require('../models/Epic');

const WORK_ITEM_TYPES = ['story', 'task', 'bug'];

/**
 * Recalculate and persist project (and epic) progress from DevTrack stories.
 * Subtasks are intentionally excluded from project completion so one large
 * story with many subtasks does not dilute overall progress.
 */
const recalculateProjectProgress = async (projectId) => {
  if (!projectId) return null;

  const workItemFilter = { project: projectId, type: { $in: WORK_ITEM_TYPES } };
  const [totalStories, completedStories, inProgressStories] = await Promise.all([
    Story.countDocuments(workItemFilter),
    Story.countDocuments({ ...workItemFilter, status: 'done' }),
    Story.countDocuments({ ...workItemFilter, status: 'in_progress' }),
  ]);

  const completionPercentage = totalStories > 0
    ? Math.round((completedStories / totalStories) * 100)
    : 0;

  await Project.findByIdAndUpdate(projectId, {
    totalStories,
    completedStories,
    inProgressStories,
    completionPercentage,
  });

  // Keep a cached delivery snapshot in sync so project endpoints do not
  // override fresh progress with stale snapshot totals.
  const project = await Project.findById(projectId).select('deliverySnapshot');
  if (project?.deliverySnapshot?.totals) {
    project.deliverySnapshot.totals = {
      ...project.deliverySnapshot.totals,
      total: totalStories,
      done: completedStories,
      inProgress: inProgressStories,
      completionPct: completionPercentage,
    };
    project.markModified('deliverySnapshot');
    await project.save();
  }

  const epics = await Epic.find({ project: projectId }).select('_id');
  await Promise.all(epics.map(async (epic) => {
    const epicTotal = await Story.countDocuments({ epic: epic._id });
    const epicDone = await Story.countDocuments({ epic: epic._id, status: 'done' });
    await Epic.findByIdAndUpdate(epic._id, {
      totalStories: epicTotal,
      completedStories: epicDone,
      completionPercentage: epicTotal > 0 ? Math.round((epicDone / epicTotal) * 100) : 0,
    });
  }));

  return { totalStories, completedStories, inProgressStories, completionPercentage };
};

module.exports = {
  WORK_ITEM_TYPES,
  recalculateProjectProgress,
};
