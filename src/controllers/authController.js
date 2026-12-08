import bcrypt from 'bcrypt';
import createHttpError from 'http-errors';
import { User } from '../models/user.js';
import { Session } from '../models/session.js';
import { createSession, setSessionCookies } from '../services/auth.js';
import jwt from 'jsonwebtoken';
import { sendEmail } from '../utils/sendMail.js';
import handlebars from 'handlebars';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const clearSessionCookies = (res) => {
  const cookieOptions = { httpOnly: true, secure: true, sameSite: 'none' };
  res.clearCookie('sessionId', cookieOptions);
  res.clearCookie('accessToken', cookieOptions);
  res.clearCookie('refreshToken', cookieOptions);
};

export const registerUser = async (req, res) => {
  const existingUser = await User.findOne({ email: req.body.email });
  if (existingUser) throw createHttpError(400, 'Email in use');

  const password = await bcrypt.hash(req.body.password, 10);
  const user = await User.create({ email: req.body.email, password });
  const session = await createSession(user._id);
  setSessionCookies(res, session);

  res.status(201).json(user);
};

export const loginUser = async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (!user || !(await bcrypt.compare(req.body.password, user.password))) {
    throw createHttpError(401, 'Invalid credentials');
  }

  await Session.deleteMany({ userId: user._id });
  const session = await createSession(user._id);
  setSessionCookies(res, session);
  res.status(200).json(user);
};

export const refreshUserSession = async (req, res) => {
  const { sessionId, refreshToken } = req.cookies ?? {};
  if (!sessionId || !refreshToken) {
    throw createHttpError(401, 'Session not found');
  }
  const session = await Session.findOne({ _id: sessionId, refreshToken });
  if (!session) throw createHttpError(401, 'Session not found');
  if (session.refreshTokenValidUntil <= new Date()) {
    await Session.deleteOne({ _id: session._id });
    clearSessionCookies(res);
    throw createHttpError(401, 'Session token expired');
  }

  await Session.deleteOne({ _id: session._id });
  const refreshedSession = await createSession(session.userId);
  setSessionCookies(res, refreshedSession);
  res.status(200).json({ message: 'Session refreshed' });
};

export const logoutUser = async (req, res) => {
  const { sessionId } = req.cookies ?? {};
  if (sessionId) await Session.deleteOne({ _id: sessionId });

  clearSessionCookies(res);
  res.status(204).end();
};

export const requestResetEmail = async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (user) {
    const token = jwt.sign(
      { email: user.email },
      process.env.JWT_SECRET,
      { subject: user._id.toString(), expiresIn: '15m' },
    );
    const resetUrl = `${process.env.FRONTEND_DOMAIN}/reset-password?token=${encodeURIComponent(token)}`;
    const templatePath = fileURLToPath(
      new URL('../templates/reset-password-email.html', import.meta.url),
    );
    const template = handlebars.compile(await readFile(templatePath, 'utf8'));
    try {
      await sendEmail({
        from: process.env.SMTP_FROM,
        to: user.email,
        subject: 'Password reset',
        html: template({ username: user.username ?? user.email, resetUrl, link: resetUrl }),
      });
    } catch {
      throw createHttpError(500, 'Failed to send the email, please try again later.');
    }
  }
  res.status(200).json({ message: 'Password reset email sent successfully' });
};

export const resetPassword = async (req, res) => {
  let payload;
  try {
    payload = jwt.verify(req.body.token, process.env.JWT_SECRET);
  } catch {
    throw createHttpError(401, 'Invalid or expired token');
  }
  const user = await User.findOne({ _id: payload.sub, email: payload.email });
  if (!user) throw createHttpError(404, 'User not found');
  user.password = await bcrypt.hash(req.body.password, 10);
  await user.save();
  res.status(200).json({ message: 'Password reset successfully' });
};
