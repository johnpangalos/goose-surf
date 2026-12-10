import { randomBytes } from 'node:crypto';

export const newId = () => randomBytes(16).toString('hex').toUpperCase();
export const now = () => performance.now() / 1000;
export const safeDecode = s => { try { return decodeURIComponent(s); } catch { return s; } };
