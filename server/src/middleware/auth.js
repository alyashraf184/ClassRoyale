import User from '../models/User.js';
import AdvisorMembership from '../models/AdvisorMembership.js';

export async function requireAuth(request, response, next) {
  if (!request.session.userId) {
    return response.status(401).json({ error: 'Authentication required.' });
  }

  const user = await User.findOne({
    _id: request.session.userId,
    isActive: true,
  }).select('_id role');

  if (!user) {
    request.session.destroy(() => {});
    return response.status(401).json({ error: 'Authentication required.' });
  }

  request.authenticatedUserId = user._id;
  request.authenticatedUserRole = user.role;
  return next();
}

export function requireRole(...roles) {
  return async (request, response, next) => {
    if (!roles.includes(request.authenticatedUserRole)) {
      return response.status(403).json({ error: 'You do not have permission to do this.' });
    }
    if (request.authenticatedUserRole === 'advisor') {
      const membership = await AdvisorMembership.exists({ advisor: request.authenticatedUserId, status: 'active' });
      if (!membership) {
        return response.status(403).json({ error: 'Active advising membership is required for this action.' });
      }
    }
    return next();
  };
}
