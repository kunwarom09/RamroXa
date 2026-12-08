import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { User, Session, VerificationToken } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import {
  generateAccessToken,
  generateRefreshToken,
  hashToken,
  REFRESH_TOKEN_EXPIRY_DAYS
} from '../utils/token.js';
import emailService from './email.service.js';

export async function register(data) {
  const { email, password, name, phone, receiverPhone, permanentAddress, temporaryAddress, redirect } = data;

  if (!email || !password || !name) {
    throw ApiError.badRequest('Email, password, and name are required.');
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    throw ApiError.badRequest('A valid email address is required.');
  }

  const passwordRegex = /^(?=.*[a-zA-Z])(?=.*\d)(?=.*[^a-zA-Z0-9]).{8,}$/;
  if (typeof password !== 'string' || !passwordRegex.test(password)) {
    throw ApiError.badRequest('Password must be at least 8 characters long and contain at least 1 alphabet, 1 number, and 1 special character.');
  }

  const existing = await User.findOne({ email: email.toLowerCase().trim() });
  if (existing) {
    throw ApiError.conflict('An account with this email already exists.');
  }

  const salt = await bcrypt.genSalt(12);
  const passwordHash = await bcrypt.hash(password, salt);

  const user = await User.create({
    email: email.toLowerCase().trim(),
    passwordHash,
    name: name.trim(),
    phone: (phone || '').trim(),
    receiverPhone: (receiverPhone || '').trim(),
    permanentAddress: (permanentAddress || '').trim(),
    temporaryAddress: (temporaryAddress || '').trim(),
    role: 'customer',
    isEmailVerified: false,
    isVerified: false,
    emailVerifiedAt: null,
    isActive: true,
    lastLoginAt: null
  });

  // Generate verification token (expires in 24 hours)
  const rawToken = crypto.randomBytes(32).toString('hex');
  const targetRedirect = redirect || '/checkout';
  await VerificationToken.create({
    user: user._id,
    token: rawToken,
    type: 'email_verification',
    redirect: targetRedirect,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
  });

  const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const verificationUrl = `${baseUrl}/verify-email?token=${rawToken}&redirect=${encodeURIComponent(targetRedirect)}`;

  // Send verification email
  let emailDeliveryResult = null;
  try {
    emailDeliveryResult = await emailService.sendVerificationEmail({
      user,
      token: rawToken,
      redirect: targetRedirect
    });
  } catch (emailErr) {
    console.error('❌ Failed to dispatch verification email:', emailErr.message);
    if (process.env.NODE_ENV === 'production') {
      await VerificationToken.deleteMany({ user: user._id });
      await User.deleteOne({ _id: user._id });
      throw ApiError.internal(`Could not send verification email: ${emailErr.message}`);
    }
    emailDeliveryResult = {
      success: false,
      error: emailErr.message,
      mode: 'FAILED'
    };
  }

  const isDelivered = Boolean(emailDeliveryResult?.success);

  return {
    user,
    emailVerificationSent: isDelivered,
    verificationToken: rawToken,
    verificationUrl,
    deliveryStatus: isDelivered ? (emailDeliveryResult.mode === 'LIVE_SMTP' ? 'sent' : 'preview') : 'failed',
    deliveryMode: emailDeliveryResult?.mode || 'UNKNOWN',
    deliveryError: isDelivered ? null : emailDeliveryResult?.error
  };
}

export async function verifyEmail({ token, redirect: requestedRedirect = null, userAgent = '', ip = '' }) {
  if (!token || typeof token !== 'string') {
    throw ApiError.badRequest('Verification token is required.');
  }

  const cleanToken = token.trim();
  let tokenDoc = await VerificationToken.findOne({
    token: cleanToken
  });

  let user = null;
  let finalRedirect = requestedRedirect || '/shop';

  if (tokenDoc) {
    finalRedirect = requestedRedirect || tokenDoc.redirect || '/shop';
    if (tokenDoc.expiresAt < new Date()) {
      await VerificationToken.deleteOne({ _id: tokenDoc._id });
      throw ApiError.badRequest('Email verification link has expired. Please request a new verification link.');
    }

    user = await User.findById(tokenDoc.user);
    if (!user || user.deletedAt) {
      throw ApiError.notFound('User account associated with this verification link was not found.');
    }

    // Mark token as used to allow seamless retry/reloads within TTL
    tokenDoc.isUsed = true;
    tokenDoc.usedAt = new Date();
    await tokenDoc.save();

    // Clean up older verification tokens for this user
    await VerificationToken.deleteMany({
      user: user._id,
      _id: { $ne: tokenDoc._id },
      type: 'email_verification'
    });
  }

  if (!user) {
    throw ApiError.badRequest('Invalid or expired email verification link. Please request a new link.');
  }

  // Mark verified (safe idempotent update)
  user.isEmailVerified = true;
  user.isVerified = true;
  if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date();
  user.isActive = true;
  user.lastLoginAt = new Date();
  await user.save();

  // Delete all verification tokens for this user upon completion
  await VerificationToken.deleteMany({ user: user._id });

  // Create active login session
  const rawRefreshToken = generateRefreshToken();
  const refreshTokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  const session = await Session.create({
    user: user._id,
    refreshTokenHash,
    userAgent,
    ip,
    expiresAt
  });

  const accessToken = generateAccessToken(user, session._id);

  return {
    user,
    accessToken,
    refreshToken: rawRefreshToken,
    sessionId: session._id,
    redirect: finalRedirect
  };
}

export async function resendVerificationEmail({ email, redirect = '/checkout' }) {
  if (!email) {
    throw ApiError.badRequest('Email address is required.');
  }

  const user = await User.findOne({ email: email.toLowerCase().trim(), deletedAt: null });
  if (!user) {
    // For security, do not confirm or deny account existence
    return { message: 'If an account exists with that email, a verification link has been sent.' };
  }

  if (user.isEmailVerified || user.isVerified) {
    return { message: 'Your email address is already verified. You may sign in to continue.' };
  }

  // Remove existing tokens
  await VerificationToken.deleteMany({ user: user._id, type: 'email_verification' });

  // Create fresh token
  const rawToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await VerificationToken.create({
    user: user._id,
    token: rawToken,
    type: 'email_verification',
    redirect: redirect || '/checkout',
    expiresAt
  });

  // Send verification email
  let emailDeliveryResult = null;
  try {
    emailDeliveryResult = await emailService.sendVerificationEmail({
      user,
      token: rawToken,
      redirect: redirect || '/checkout'
    });
  } catch (emailErr) {
    console.error('❌ Failed to resend verification email:', emailErr.message);
    if (process.env.NODE_ENV === 'production') {
      throw ApiError.internal(`Could not send verification email: ${emailErr.message}`);
    }
    emailDeliveryResult = {
      success: false,
      error: emailErr.message,
      mode: 'FAILED'
    };
  }

  const isDelivered = Boolean(emailDeliveryResult?.success);

  return {
    success: isDelivered,
    message: isDelivered
      ? 'A new verification link has been sent to your email address.'
      : `Verification email could not be delivered: ${emailDeliveryResult?.error || 'Provider rejected message'}`,
    deliveryStatus: isDelivered ? (emailDeliveryResult.mode === 'LIVE_SMTP' ? 'sent' : 'preview') : 'failed',
    deliveryMode: emailDeliveryResult?.mode || 'UNKNOWN',
    deliveryError: isDelivered ? null : emailDeliveryResult?.error
  };
}

export async function login({ email, password, userAgent = '', ip = '', requireAdminRole = false }) {
  if (!email || !password) {
    throw ApiError.badRequest('Email and password are required.');
  }

  const user = await User.findOne({ email: email.toLowerCase(), deletedAt: null });
  if (!user) {
    throw ApiError.unauthorized('Invalid email or password.');
  }

  if (!user.isActive) {
    throw ApiError.forbidden('This account has been deactivated.');
  }

  const isPasswordValid = await user.comparePassword(password);
  if (!isPasswordValid) {
    throw ApiError.unauthorized('Invalid email or password.');
  }

  // Block login for unverified customers
  if (!user.isEmailVerified && !user.isVerified && user.role !== 'admin') {
    const err = ApiError.forbidden('Please verify your email before logging in.');
    err.code = 'EMAIL_NOT_VERIFIED';
    throw err;
  }

  if (requireAdminRole && user.role !== 'admin' && user.role !== 'staff') {
    throw ApiError.forbidden('Administrative privileges required.');
  }

  // Create session
  const rawRefreshToken = generateRefreshToken();
  const refreshTokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  const session = await Session.create({
    user: user._id,
    refreshTokenHash,
    userAgent,
    ip,
    expiresAt
  });

  // Update last login
  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = generateAccessToken(user, session._id);

  return {
    user,
    accessToken,
    refreshToken: rawRefreshToken,
    sessionId: session._id
  };
}

export async function refreshTokens({ rawRefreshToken, userAgent = '', ip = '' }) {
  if (!rawRefreshToken) {
    throw ApiError.unauthorized('Refresh token is required.');
  }

  const tokenHash = hashToken(rawRefreshToken);

  // Look for the session matching this hash
  const session = await Session.findOne({ refreshTokenHash: tokenHash }).populate('user');

  if (!session) {
    throw ApiError.unauthorized('Invalid refresh session.');
  }

  // If token is already revoked, potential token theft -> revoke all sessions for this user!
  if (session.revokedAt) {
    await Session.updateMany({ user: session.user._id }, { revokedAt: new Date() });
    throw ApiError.unauthorized('Session compromise detected. Please sign in again.');
  }

  if (session.expiresAt < new Date()) {
    throw ApiError.unauthorized('Refresh session has expired. Please sign in again.');
  }

  const user = session.user;
  if (!user || !user.isActive || user.deletedAt) {
    throw ApiError.unauthorized('User account is no longer active.');
  }

  // Rotate refresh token (issue new refresh token and invalidate old one)
  const newRawRefreshToken = generateRefreshToken();
  const newRefreshTokenHash = hashToken(newRawRefreshToken);

  session.refreshTokenHash = newRefreshTokenHash;
  session.userAgent = userAgent || session.userAgent;
  session.ip = ip || session.ip;
  session.expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
  await session.save();

  const accessToken = generateAccessToken(user, session._id);

  return {
    user,
    accessToken,
    refreshToken: newRawRefreshToken
  };
}

export async function logout({ sessionId, rawRefreshToken }) {
  if (sessionId) {
    await Session.findByIdAndUpdate(sessionId, { revokedAt: new Date() });
  } else if (rawRefreshToken) {
    const tokenHash = hashToken(rawRefreshToken);
    await Session.findOneAndUpdate({ refreshTokenHash: tokenHash }, { revokedAt: new Date() });
  }
  return true;
}

export async function requestPasswordReset({ email, redirect = '/login' }) {
  if (!email || typeof email !== 'string') {
    throw ApiError.badRequest('Email address is required.');
  }

  const cleanEmail = email.toLowerCase().trim();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    throw ApiError.badRequest('A valid email address is required.');
  }

  const user = await User.findOne({ email: cleanEmail, deletedAt: null });
  if (!user) {
    // For security against user enumeration, return generic success message
    return {
      success: true,
      message: 'If an account exists with that email address, a password reset link has been sent.',
      deliveryStatus: 'sent'
    };
  }

  if (!user.isActive) {
    throw ApiError.forbidden('This account has been deactivated.');
  }

  // Remove previous password reset tokens for this user
  await VerificationToken.deleteMany({ user: user._id, type: 'password_reset' });

  // Generate secure random token (expires in 1 hour)
  const rawToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const targetRedirect = redirect || '/login';

  await VerificationToken.create({
    user: user._id,
    token: rawToken,
    type: 'password_reset',
    redirect: targetRedirect,
    expiresAt
  });

  const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const resetUrl = `${baseUrl}/reset-password?token=${rawToken}&redirect=${encodeURIComponent(targetRedirect)}`;

  let emailDeliveryResult = null;
  try {
    emailDeliveryResult = await emailService.sendPasswordResetEmail({
      user,
      token: rawToken,
      redirect: targetRedirect
    });
  } catch (emailErr) {
    console.error('❌ Failed to dispatch password reset email:', emailErr.message);
    if (process.env.NODE_ENV === 'production') {
      throw ApiError.internal(`Could not send password reset email: ${emailErr.message}`);
    }
    emailDeliveryResult = {
      success: false,
      error: emailErr.message,
      mode: 'FAILED'
    };
  }

  const isDelivered = Boolean(emailDeliveryResult?.success);

  return {
    success: isDelivered,
    message: 'If an account exists with that email address, a password reset link has been sent.',
    resetToken: rawToken,
    resetUrl,
    deliveryStatus: isDelivered ? (emailDeliveryResult.mode === 'LIVE_SMTP' ? 'sent' : 'preview') : 'failed',
    deliveryMode: emailDeliveryResult?.mode || 'UNKNOWN',
    deliveryError: isDelivered ? null : emailDeliveryResult?.error
  };
}

export async function resetPassword({ token, password, userAgent = '', ip = '' }) {
  if (!token || typeof token !== 'string') {
    throw ApiError.badRequest('Password reset token is required.');
  }

  if (!password) {
    throw ApiError.badRequest('New password is required.');
  }

  const passwordRegex = /^(?=.*[a-zA-Z])(?=.*\d)(?=.*[^a-zA-Z0-9]).{8,}$/;
  if (typeof password !== 'string' || !passwordRegex.test(password)) {
    throw ApiError.badRequest('Password must be at least 8 characters long and contain at least 1 alphabet, 1 number, and 1 special character.');
  }

  const cleanToken = token.trim();
  const tokenDoc = await VerificationToken.findOne({
    token: cleanToken,
    type: 'password_reset'
  });

  if (!tokenDoc) {
    throw ApiError.badRequest('Invalid or expired password reset link. Please request a new link.');
  }

  if (tokenDoc.expiresAt < new Date()) {
    await VerificationToken.deleteOne({ _id: tokenDoc._id });
    throw ApiError.badRequest('Password reset link has expired. Please request a new link.');
  }

  const user = await User.findById(tokenDoc.user);
  if (!user || user.deletedAt) {
    throw ApiError.notFound('User account associated with this reset link was not found.');
  }

  if (!user.isActive) {
    throw ApiError.forbidden('This account has been deactivated.');
  }

  // Update password
  const salt = await bcrypt.genSalt(12);
  user.passwordHash = await bcrypt.hash(password, salt);
  user.isEmailVerified = true;
  user.isVerified = true;
  if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date();
  user.lastLoginAt = new Date();
  await user.save();

  // Invalidate all previous sessions for this user (prevent hijack from old sessions)
  await Session.updateMany({ user: user._id }, { revokedAt: new Date() });

  // Delete password reset token
  await VerificationToken.deleteMany({ user: user._id, type: 'password_reset' });

  // Generate new login session
  const rawRefreshToken = generateRefreshToken();
  const refreshTokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  const session = await Session.create({
    user: user._id,
    refreshTokenHash,
    userAgent,
    ip,
    expiresAt
  });

  const accessToken = generateAccessToken(user, session._id);

  return {
    user,
    accessToken,
    refreshToken: rawRefreshToken,
    sessionId: session._id,
    redirect: tokenDoc.redirect || '/shop'
  };
}

export async function updateProfile(userId, data) {
  const { name, phone, receiverPhone, permanentAddress, temporaryAddress } = data;
  const user = await User.findById(userId);
  if (!user || user.deletedAt) {
    throw ApiError.notFound('User not found.');
  }

  if (name !== undefined && name.trim()) user.name = name.trim();
  if (phone !== undefined) user.phone = phone.trim();
  if (receiverPhone !== undefined) user.receiverPhone = receiverPhone.trim();
  if (permanentAddress !== undefined) user.permanentAddress = permanentAddress.trim();
  if (temporaryAddress !== undefined) user.temporaryAddress = temporaryAddress.trim();

  await user.save();
  return user;
}

export default { 
  register, 
  login, 
  verifyEmail,
  resendVerificationEmail,
  requestPasswordReset,
  resetPassword,
  refreshTokens, 
  logout,
  updateProfile 
};
