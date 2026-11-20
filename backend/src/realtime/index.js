import { Server } from 'socket.io';
import { originCallback } from '../config/cors.js';
import { verifyAccessToken } from '../config/jwt.js';
import { User } from '../modules/users/user.model.js';
import { effectivePermissions } from '../modules/super-admin/effective-access.js';
import { Company } from '../modules/companies/company.model.js';
import { checkSession, onSessionsEnded } from '../modules/auth/auth-session.service.js';

let io = null;

/**
 * Attaches Socket.IO to the HTTP server. Clients authenticate with their access token
 * (`io(url, { auth: { token } })`) and are put in a private room per user and one per company.
 */
export function initRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: originCallback, credentials: true },
    path: '/socket.io',
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('unauthorized'));
      const payload = verifyAccessToken(token);
      // Same checks as requireAuth: a revoked session, a password change or a suspended company must not open a socket.
      if (payload.sid && !(await checkSession(payload.sid)).ok) return next(new Error('unauthorized'));
      socket.data.sessionId = payload.sid ?? null;
      const user = await User.findById(payload.sub)
        .select('companyId status teamId roleId passwordChangedAt')
        .populate({ path: 'roleId', select: 'key permissions dataScope' });
      if (!user || user.status !== 'active') return next(new Error('unauthorized'));
      if (user.passwordChangedAt && payload.iat && payload.iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) return next(new Error('unauthorized'));
      socket.data.userId = user._id.toString();
      socket.data.companyId = user.companyId.toString();
      // Read once per connection: used only to decide who receives dashboard refresh signals (which carry no data).
      socket.data.teamId = user.teamId?.toString() ?? null;
      const company = await Company.findById(user.companyId).select('status controls').lean();
      if (company?.status && company.status !== 'active' && user.roleId?.key !== 'super_admin') return next(new Error('unauthorized'));
      // An established socket does not outlive its access token: the client reconnects with a fresh one.
      socket.data.expiresAt = payload.exp ? payload.exp * 1000 : null;
      socket.data.permissions = effectivePermissions({
        roleKey: user.roleId?.key,
        rolePermissions: user.roleId?.permissions ?? [],
        restrictions: user.restrictions,
        disabledModules: company?.controls?.disabledModules,
      });
      socket.data.dataScope = user.roleId?.dataScope ?? 'own';
      return next();
    } catch {
      return next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    if (socket.data.expiresAt) {
      const timer = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expiresAt - Date.now()));
      timer.unref?.();
      socket.on('disconnect', () => clearTimeout(timer));
    }
    if (socket.data.sessionId) socket.join(`session:${socket.data.sessionId}`);
    socket.join(`user:${socket.data.userId}`);
    socket.join(`company:${socket.data.companyId}`);
  });

  // A session that ends (logout, revoke, timeout, password change) takes its live connections with it.
  onSessionsEnded((ids) => {
    for (const id of ids) io?.in(`session:${id}`).disconnectSockets(true);
  });

  return io;
}

export function getIo() {
  return io;
}

export async function closeRealtime() {
  if (!io) return;
  await new Promise((resolve) => io.close(resolve));
  io = null;
}

/** Safe no-ops when realtime is not running (tests, scripts). */
export function emitToUser(userId, event, payload) {
  io?.to(`user:${userId}`).emit(event, payload);
}

export function emitToCompany(companyId, event, payload) {
  io?.to(`company:${companyId}`).emit(event, payload);
}
