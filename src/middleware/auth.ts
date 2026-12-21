import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export interface DbUser {
  id: number;
  uid: string;
  email: string;
  phoneNumber?: string | null;
  emailVerified?: boolean;
  signInProvider?: string | null;
  displayName: string | null;
  photoUrl: string | null;
  role: string;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUser;
}

export const INITIAL_ADMIN_EMAIL = 'varanragu334@gmail.com';

function extractTokenMetadata(token: DecodedIdToken) {
  const email = (token.email ?? '').toLowerCase();
  const phoneNumber = typeof token.phone_number === 'string' && token.phone_number.trim()
    ? token.phone_number.trim()
    : null;
  const emailVerified = Boolean(token.email_verified);
  const signInProvider =
    token.firebase && typeof token.firebase.sign_in_provider === 'string'
      ? token.firebase.sign_in_provider
      : null;
  const fallbackName = email
    ? email.split('@')[0]
    : phoneNumber
      ? phoneNumber
      : 'User';
  const displayName =
    typeof token.name === 'string' && token.name.trim()
      ? token.name.trim()
      : fallbackName;
  const photoUrl = typeof token.picture === 'string' ? token.picture : null;

  return { email, phoneNumber, emailVerified, signInProvider, displayName, photoUrl };
}

export async function upsertUserFromToken(token: DecodedIdToken): Promise<DbUser> {
  const { email, phoneNumber, emailVerified, signInProvider, displayName, photoUrl } =
    extractTokenMetadata(token);

  try {
    const existing = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        photoUrl: users.photoUrl,
        role: users.role,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.uid, token.uid))
      .limit(1);

    if (existing.length > 0) {
      const row = existing[0];
      const nextEmail = email || row.email || '';
      const shouldBeAdmin = nextEmail === INITIAL_ADMIN_EMAIL && emailVerified && row.role !== 'admin';
      const [updated] = await db
        .update(users)
        .set({
          email: nextEmail,
          displayName: row.displayName || displayName,
          photoUrl: photoUrl ?? row.photoUrl,
          role: shouldBeAdmin ? 'admin' : row.role,
          updatedAt: new Date(),
        })
        .where(eq(users.id, row.id))
        .returning({
          id: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          photoUrl: users.photoUrl,
          role: users.role,
          isActive: users.isActive,
        });
      return {
        ...updated,
        phoneNumber,
        emailVerified,
        signInProvider,
      };
    }

    const defaultRole = email === INITIAL_ADMIN_EMAIL && emailVerified ? 'admin' : 'user';
    const [created] = await db
      .insert(users)
      .values({
        uid: token.uid,
        email,
        displayName,
        photoUrl,
        role: defaultRole,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { updatedAt: new Date() },
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        photoUrl: users.photoUrl,
        role: users.role,
        isActive: users.isActive,
      });

    return {
      ...created,
      phoneNumber,
      emailVerified,
      signInProvider,
    };
  } catch (error) {
    console.error('User sync failed:', error);
    throw new Error('Failed to verify user account.', { cause: error });
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store');
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.', code: 'auth/missing-header' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is missing.', code: 'auth/missing-token' });
    return;
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
        ? (error as { code: string }).code
        : 'auth/invalid-token';
    console.warn('Token verification rejected:', { code, path: req.path });
    res.status(401).json({
      error: 'Invalid or expired authentication session. Please sign in again.',
      code: 'auth/invalid-token',
    });
    return;
  }

  try {
    req.firebaseUser = decoded;
    const dbUser = await upsertUserFromToken(decoded);
    if (!dbUser.isActive) {
      res.status(403).json({
        error: 'This account has been deactivated.',
        code: 'auth/account-deactivated',
      });
      return;
    }
    req.dbUser = dbUser;
    next();
  } catch (error) {
    console.error('User profile sync error:', error instanceof Error ? error.message : 'unknown');
    res.status(500).json({
      error: 'Unable to load your user account right now. Please retry.',
      code: 'auth/user-sync-failed',
    });
  }
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.dbUser || req.dbUser.role !== 'admin') {
    res.status(403).json({
      error: 'Administrator access required.',
      code: 'auth/admin-required',
    });
    return;
  }
  next();
};
