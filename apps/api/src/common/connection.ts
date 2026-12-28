import type { Request } from 'express';

/** El último valor lo escribe el proxy del servidor; los anteriores los puede inventar el visitante */
export const connectionOf = (req: Request): string =>
  req.header('x-forwarded-for')?.split(',').at(-1)?.trim() || req.ip || '';
