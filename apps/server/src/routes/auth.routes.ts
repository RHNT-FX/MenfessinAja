import { Hono } from 'hono';
import { AuthController } from '../controllers/auth.controller.js';
import { requireAuth } from '../middlewares/auth.middleware.js';

export const authRouter = new Hono();

// Publik
authRouter.post('/request-otp', AuthController.requestOtp);
authRouter.post('/register', AuthController.register);
authRouter.post('/login', AuthController.login);
authRouter.post('/forgot-password/request-otp', AuthController.requestPasswordResetOtp);
authRouter.post('/forgot-password/reset', AuthController.resetPassword);

// Terproteksi dengan JWT
authRouter.get('/me', requireAuth, AuthController.me);
authRouter.post('/profile/request-email-otp', requireAuth, AuthController.requestEmailChangeOtp);
authRouter.put('/profile', requireAuth, AuthController.updateProfile);
authRouter.put('/password', requireAuth, AuthController.updatePassword);
