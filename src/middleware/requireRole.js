import { ApiError } from '../errors.js';

/** Dipasang setelah authenticate. Menolak pengguna dengan peran lain. */
export function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      throw new ApiError(
        403,
        'FORBIDDEN',
        `Fitur ini hanya untuk peran ${role}.`,
      );
    }
    next();
  };
}